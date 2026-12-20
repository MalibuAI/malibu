// NPS survey landing endpoint (/api/nps).
//
// The NPS email links each 0-10 score to GET /api/nps?t=<token>&s=<score>.
// GET never records anything: mail scanners prefetch every link in an email,
// so a GET-records design would log all 11 scores. GET renders a confirm page
// with the clicked score preselected and an optional "why" box; the score is
// stored only on the POST from that page.
//
// Tokens are HMAC-signed by the local sender script and carry an opaque
// recipient id, never an email address, so emails stay out of URLs and logs.
// The sender stores rid -> email in Redis (nps:<campaign>:who:<rid>) so a
// score of 0-6 can email the team an alert they can reply to directly.
//
// SENDER CONTRACT: the out-of-repo sender script (nps-survey/lib.mjs) must
// match this file. Change both sides together; test/nps-api.test.mjs pins a
// token the sender produced.
//   token     n1.<base64url JSON {r, c, exp}>.<base64url HMAC-SHA256(secret,
//             "malibu-nps-v1:" + payload)>, secret = NPS_TOKEN_SECRET (32+ chars)
//   r (rid)   /^[A-Za-z0-9_-]{8,64}$/   c (campaign) /^[a-z0-9][a-z0-9-]{0,47}$/
//   sender writes   nps:<c>:who:<rid> = email, EX <= 400 days, before mailing
//   endpoint writes nps:<c>:r:<rid> (hash score/comment/ts), nps:<c>:responses
//                   (zset rid by ms), nps:<c>:alerted:<rid>; all 400-day TTL
// Alerts send from NPS_ALERT_FROM (falls back to RESEND_WAITLIST_FROM) to
// NPS_ALERT_TO (comma-separated, default team@malibu.tech).

const crypto = require('node:crypto');
const { escapeHTML, readBoundedBody, readResendConfig, resendRequest, sendJSON } = require('./_waitlist-shared');

const TOKEN_VERSION = 'n1';
const TOKEN_DOMAIN = 'malibu-nps-v1';
const MAX_COMMENT_CHARS = 1000;
// 1000 chars of CJK/emoji percent-encode to ~9 bytes each, plus the token.
const MAX_BODY_BYTES = 16384;
const MIN_SECRET_CHARS = 32;
const RESPONSE_TTL_SECONDS = 400 * 86400;
const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const CAMPAIGN_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;
const DETRACTOR_MAX = 6;
const EMAIL_RE = /^[^\s@<>"`,;]{1,64}@[A-Za-z0-9.-]{1,190}\.(?:[A-Za-z]{2,24}|xn--[A-Za-z0-9-]{1,59})$/;

function readNpsConfig(env = process.env) {
  const url = String((env && (env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL)) || '')
    .trim()
    .replace(/\/+$/, '');
  const token = String((env && (env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN)) || '').trim();
  const resend = readResendConfig(env);
  return {
    secret: (() => {
      const v = String((env && env.NPS_TOKEN_SECRET) || '').trim();
      return v.length >= MIN_SECRET_CHARS ? v : '';
    })(),
    kv: url && token ? { url, token } : null,
    resendKey: resend.apiKey,
    alertFrom: String((env && env.NPS_ALERT_FROM) || resend.from).trim(),
    alertTo: String((env && env.NPS_ALERT_TO) || 'team@malibu.tech')
      .split(',')
      .map((a) => a.trim())
      .filter(Boolean),
  };
}

function hmacDigest(payloadB64, secret) {
  return crypto.createHmac('sha256', secret).update(`${TOKEN_DOMAIN}:${payloadB64}`).digest('base64url');
}

function signNpsToken({ rid, campaign, secret, nowMs = Date.now(), ttlDays = 60 }) {
  if (!secret) throw new Error('missing NPS secret');
  if (!ID_RE.test(String(rid || ''))) throw new Error('invalid recipient id');
  if (!CAMPAIGN_RE.test(String(campaign || ''))) throw new Error('invalid campaign');
  const exp = Math.floor(nowMs / 1000) + ttlDays * 86400;
  const payloadB64 = Buffer.from(JSON.stringify({ r: rid, c: campaign, exp }), 'utf8').toString('base64url');
  return `${TOKEN_VERSION}.${payloadB64}.${hmacDigest(payloadB64, secret)}`;
}

function verifyNpsToken(token, secret, nowMs = Date.now()) {
  if (!token || !secret || typeof token !== 'string' || token.length > 512) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== TOKEN_VERSION || !parts[1] || !parts[2]) return null;
  const [, payloadB64, gotSig] = parts;
  const gotBuf = Buffer.from(gotSig, 'utf8');
  const wantBuf = Buffer.from(hmacDigest(payloadB64, secret), 'utf8');
  if (gotBuf.length !== wantBuf.length || !crypto.timingSafeEqual(gotBuf, wantBuf)) return null;
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  if (typeof parsed.r !== 'string' || !ID_RE.test(parsed.r)) return null;
  if (typeof parsed.c !== 'string' || !CAMPAIGN_RE.test(parsed.c)) return null;
  if (typeof parsed.exp !== 'number' || parsed.exp <= Math.floor(nowMs / 1000)) return null;
  return { rid: parsed.r, campaign: parsed.c };
}

function parseScore(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!/^(10|[0-9])$/.test(s)) return null;
  return Number(s);
}

function cleanComment(raw) {
  const s = String(raw == null ? '' : raw)
    // Drop control chars (except newline/tab), bidi overrides and zero-width chars.
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F\u200B-\u200F\u2028-\u202E\u2060-\u2069\uFEFF]/g, '')
    .trim();
  return Array.from(s).slice(0, MAX_COMMENT_CHARS).join('');
}

function setPageHeaders(res, status) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
}

const PAGE_CSS =
  'body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0B1620;color:#FAFBFF;' +
  'font-family:system-ui,-apple-system,sans-serif;padding:24px}main{max-width:560px;width:100%}' +
  'h1{font-size:22px;line-height:1.35;margin:0 0 20px}p{color:#C9D3E0;line-height:1.5}a{color:#FF9A7A}' +
  'fieldset{border:0;padding:0;margin:0 0 8px}legend{position:absolute;left:-9999px}' +
  '.scale{display:grid;grid-template-columns:repeat(11,1fr);gap:6px}' +
  '.scale input{position:absolute;opacity:0;pointer-events:none}' +
  '.scale label{display:block;text-align:center;padding:12px 0;border:1px solid #2A3A4A;border-radius:8px;cursor:pointer;font-weight:600}' +
  '.scale input:checked+label{background:#FFC629;color:#101D29;border-color:#FFC629}' +
  '.scale input:focus-visible+label{outline:2px solid #FF9A7A;outline-offset:2px}' +
  '.ends{display:flex;justify-content:space-between;font-size:13px;color:#8FA0B3;margin:6px 0 22px}' +
  'textarea{width:100%;box-sizing:border-box;min-height:110px;padding:12px;border-radius:10px;border:1px solid #2A3A4A;' +
  'background:#101D29;color:#FAFBFF;font:inherit}label.q{display:block;margin-bottom:8px;font-weight:600}' +
  'button{margin-top:16px;padding:12px 22px;border:0;border-radius:10px;background:#FFC629;color:#101D29;font:inherit;font-weight:700;cursor:pointer}' +
  '@media (max-width:480px){.scale{grid-template-columns:repeat(6,1fr)}}';

function renderPage(res, status, title, innerHTML) {
  setPageHeaders(res, status);
  res.end(
    '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">' +
      `<title>${escapeHTML(title)}</title>` +
      '<meta name="viewport" content="width=device-width,initial-scale=1">' +
      `<style>${PAGE_CSS}</style></head><body><main>${innerHTML}` +
      '<p style="margin-top:28px"><a href="https://malibu.tech">Back to Malibu</a></p></main></body></html>',
  );
}

function renderMessage(res, status, title, message) {
  renderPage(res, status, title, `<h1>${escapeHTML(title)}</h1><p>${escapeHTML(message)}</p>`);
}

function renderForm(res, token, score) {
  const radios = [];
  for (let i = 0; i <= 10; i++) {
    const checked = i === score ? ' checked' : '';
    radios.push(
      `<input type="radio" name="s" id="s${i}" value="${i}"${checked} required><label for="s${i}">${i}</label>`,
    );
  }
  renderPage(
    res,
    200,
    'Malibu feedback',
    '<h1>How likely are you to recommend Malibu to a friend or colleague?</h1>' +
      '<form method="POST" action="/api/nps">' +
      `<input type="hidden" name="t" value="${escapeHTML(token)}">` +
      '<fieldset><legend>Score from 0 to 10</legend>' +
      `<div class="scale">${radios.join('')}</div></fieldset>` +
      '<div class="ends"><span>0 · Not likely</span><span>10 · Very likely</span></div>' +
      '<label class="q" for="c">What is the main reason for your score? (optional)</label>' +
      `<textarea id="c" name="c" maxlength="${MAX_COMMENT_CHARS}"></textarea>` +
      '<button type="submit">Send feedback</button>' +
      '</form>',
  );
}

async function kvPipeline(fetchImpl, kv, commands) {
  try {
    const res = await fetchImpl(`${kv.url}/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${kv.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(commands),
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    const results = await res.json();
    if (!Array.isArray(results) || results.some((r) => !r || r.error)) return null;
    return results;
  } catch {
    return null;
  }
}

// Emails the team once per survey answer that scores 0-6. Never blocks or
// fails the respondent's submission: a lost alert still shows up in the
// out-of-repo weekly digest, which lists every answer from the past week.
async function alertDetractor(fetchImpl, cfg, { base, rid, campaign, email, score, comment }) {
  if (!cfg.resendKey || !cfg.alertTo.length) return false;
  const claimed = await kvPipeline(fetchImpl, cfg.kv, [
    ['SET', `${base}:alerted:${rid}`, '1', 'NX', 'EX', String(RESPONSE_TTL_SECONDS)],
  ]);
  if (!claimed || claimed[0].result !== 'OK') return false;
  const who = EMAIL_RE.test(email) ? email : '';
  // The customer's comment goes last, every line quoted with "> ", so it can
  // never pass for one of the alert's own fields.
  const quoted = comment ? comment.split('\n').map((l) => `> ${l}`).join('\n') : '> (no comment)';
  const text =
    `A paying buyer gave Malibu ${score}/10 in the NPS survey.\n\n` +
    `Customer: ${who || `unknown (survey id ${rid})`}\n` +
    `Score: ${score}/10\n` +
    `Campaign: ${campaign}\n` +
    (who ? 'Reply to this email to answer the customer directly.\n' : 'Look up the survey id in the sender log to find who it was.\n') +
    `\nTheir reason, as typed by the customer:\n${quoted}\n`;
  try {
    const res = await resendRequest(fetchImpl, cfg.resendKey, '/emails', {
      method: 'POST',
      idempotencyKey: `nps-alert-${campaign}-${rid}`,
      timeoutMs: 4000,
      body: {
        from: cfg.alertFrom,
        to: cfg.alertTo,
        ...(who ? { reply_to: who } : {}),
        subject: `NPS ${score}/10 from ${who || 'a paying buyer'}`,
        text,
        tags: [{ name: 'type', value: 'nps-alert' }],
      },
    });
    if (!res.ok) throw new Error(`resend ${res.status}`);
    return true;
  } catch {
    // Release the claim so a re-submission can retry the alert.
    await kvPipeline(fetchImpl, cfg.kv, [['DEL', `${base}:alerted:${rid}`]]);
    return false;
  }
}

function parseFormBody(raw) {
  if (raw && typeof raw === 'object' && !Buffer.isBuffer(raw) && !(raw instanceof Uint8Array)) {
    return { t: raw.t, s: raw.s, c: raw.c };
  }
  const str = Buffer.isBuffer(raw) || raw instanceof Uint8Array ? Buffer.from(raw).toString('utf8') : String(raw || '');
  const params = new URLSearchParams(str);
  return { t: params.get('t'), s: params.get('s'), c: params.get('c') };
}

function createNpsHandler(deps = {}) {
  const fetchImpl = deps.fetch || globalThis.fetch;
  const env = deps.env || process.env;
  const now = deps.now || (() => Date.now());

  return async function handler(req, res) {
    const isGet = req.method === 'GET' || req.method === 'HEAD';
    const isPost = req.method === 'POST';
    if (!isGet && !isPost) {
      res.setHeader('Allow', 'GET, HEAD, POST');
      sendJSON(res, 405, { error: { code: 'method_not_allowed', message: 'Use GET or POST.' } });
      return;
    }

    const cfg = readNpsConfig(env);
    if (!cfg.secret || !cfg.kv) {
      renderMessage(res, 503, 'Feedback is unavailable', 'Please try again later, or just reply to the email.');
      return;
    }

    if (isGet) {
      const url = new URL(req.url || '/', 'https://malibu.tech');
      const claims = verifyNpsToken(url.searchParams.get('t'), cfg.secret, now());
      if (!claims) {
        renderMessage(res, 400, 'This link has expired', 'You can still reply to the email with your score and we will read it.');
        return;
      }
      renderForm(res, url.searchParams.get('t'), parseScore(url.searchParams.get('s')));
      return;
    }

    const mime = String((req.headers && req.headers['content-type']) || '').split(';')[0].trim().toLowerCase();
    if (mime !== 'application/x-www-form-urlencoded') {
      renderMessage(res, 415, 'Something went wrong', 'Please submit the form from the feedback page.');
      return;
    }
    let raw;
    try {
      raw = await readBoundedBody(req, MAX_BODY_BYTES);
    } catch (err) {
      if (err && err.statusCode === 413) {
        renderMessage(res, 413, 'Something went wrong', 'Your feedback was too long to send. Please shorten it and try again.');
      } else {
        renderMessage(res, 400, 'Something went wrong', 'Please try again, or just reply to the email.');
      }
      return;
    }
    const body = parseFormBody(raw);
    const claims = verifyNpsToken(typeof body.t === 'string' ? body.t : '', cfg.secret, now());
    if (!claims) {
      renderMessage(res, 400, 'This link has expired', 'You can still reply to the email with your score and we will read it.');
      return;
    }
    const score = parseScore(body.s);
    if (score === null) {
      renderForm(res, body.t, null);
      return;
    }
    const comment = cleanComment(body.c);
    const nowMs = now();
    const base = `nps:${claims.campaign}`;
    const key = `${base}:r:${claims.rid}`;
    const ttl = String(RESPONSE_TTL_SECONDS);
    // The sender stores rid -> email at `${base}:who:<rid>` before mailing, so
    // the email address never travels in a URL.
    const saved = await kvPipeline(fetchImpl, cfg.kv, [
      ['HSET', key, 'score', String(score), 'comment', comment, 'ts', new Date(nowMs).toISOString()],
      ['EXPIRE', key, ttl],
      ['ZADD', `${base}:responses`, String(nowMs), claims.rid],
      ['ZREMRANGEBYSCORE', `${base}:responses`, '-inf', String(nowMs - RESPONSE_TTL_SECONDS * 1000)],
      ['GET', `${base}:who:${claims.rid}`],
    ]);
    if (!saved) {
      renderMessage(res, 503, 'We could not save that', 'Please try again in a minute, or just reply to the email.');
      return;
    }
    if (score <= DETRACTOR_MAX) {
      await alertDetractor(fetchImpl, cfg, {
        base,
        rid: claims.rid,
        campaign: claims.campaign,
        email: typeof saved[4].result === 'string' ? saved[4].result : '',
        score,
        comment,
      });
    }
    renderMessage(res, 200, 'Thank you!', 'Your feedback reached the Malibu team. If you want to say more, just reply to the email.');
  };
}

module.exports = createNpsHandler();
module.exports.createNpsHandler = createNpsHandler;
module.exports.signNpsToken = signNpsToken;
module.exports.verifyNpsToken = verifyNpsToken;
