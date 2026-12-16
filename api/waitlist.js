const crypto = require('node:crypto');
const {
  isTrustedOrigin,
  readResendConfig,
  resendRequest,
  resolvePublicBaseURL,
  sendJSON,
  signUnsubscribeToken,
} = require('./_waitlist-shared');

const MAX_BODY_BYTES = 4096;
const RATE_WINDOW_MS = 3600 * 1000;
const RATE_LIMIT_PER_IP = 5;
const MAX_RATE_KEYS = 2048;

// Keep disposable domains consistent with gateway signup validation.
const THROWAWAY_DOMAINS = new Set([
  '10minutemail.com',
  '10minutemail.net',
  'dispostable.com',
  'fakeinbox.com',
  'getnada.com',
  'guerrillamail.biz',
  'guerrillamail.com',
  'guerrillamail.de',
  'guerrillamail.net',
  'guerrillamail.org',
  'maildrop.cc',
  'mailinator.com',
  'mailnesia.com',
  'mintemail.com',
  'sharklasers.com',
  'temp-mail.org',
  'tempail.com',
  'tempmail.com',
  'tempmail.net',
  'throwaway.email',
  'trashmail.com',
  'trashmail.net',
  'yopmail.com',
  'yopmail.fr',
]);

function readBody(req) {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      if (Buffer.byteLength(req.body) > MAX_BODY_BYTES) {
        return Promise.reject(Object.assign(new Error('body too large'), { statusCode: 413, code: 'payload_too_large' }));
      }
      return Promise.resolve(req.body);
    }
    if (Buffer.isBuffer(req.body) || req.body instanceof Uint8Array) {
      if (req.body.byteLength > MAX_BODY_BYTES) {
        return Promise.reject(Object.assign(new Error('body too large'), { statusCode: 413, code: 'payload_too_large' }));
      }
      return Promise.resolve(req.body);
    }
    if (typeof req.body === 'object') {
      if (Buffer.byteLength(JSON.stringify(req.body || {})) > MAX_BODY_BYTES) {
        return Promise.reject(Object.assign(new Error('body too large'), { statusCode: 413, code: 'payload_too_large' }));
      }
      return Promise.resolve(req.body);
    }
  }
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (Buffer.byteLength(raw) > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('body too large'), { statusCode: 413, code: 'payload_too_large' }));
        req.destroy();
      }
    });
    req.on('end', () => resolve(raw));
    req.on('error', reject);
  });
}

function parseJSONObject(rawBody) {
  let body;
  try {
    if (typeof rawBody === 'string') body = JSON.parse(rawBody || '{}');
    else if (Buffer.isBuffer(rawBody) || rawBody instanceof Uint8Array) body = JSON.parse(Buffer.from(rawBody).toString('utf8') || '{}');
    else body = rawBody;
  } catch {
    throw Object.assign(new Error('invalid json'), { statusCode: 400, code: 'invalid_json' });
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw Object.assign(new Error('body must be a JSON object'), { statusCode: 400, code: 'invalid_request' });
  }
  return body;
}

function normalizeEmail(raw) {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  if (!email || email.length > 254 || /[\s\x00-\x1f\x7f<>]/.test(email)) return null;
  const at = email.indexOf('@');
  if (at <= 0 || at !== email.lastIndexOf('@')) return null;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (local.length > 64 || domain.length > 253) return null;
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return null;
  if (domain.startsWith('.') || domain.endsWith('.') || domain.includes('..') || !domain.includes('.')) return null;
  const labels = domain.split('.');
  if (labels.some((l) => !l || l.length > 63 || l.startsWith('-') || l.endsWith('-') || !/^[a-z0-9-]+$/.test(l))) {
    return null;
  }
  const tld = labels[labels.length - 1];
  if (!/^[a-z]{2,}$/.test(tld)) return null;
  return { email, domain };
}

function clientIP(req) {
  // Prefer headers overwritten by Vercel's edge proxy; never trust client-set
  // x-forwarded-for which can be spoofed to bypass per-IP limits.
  const vercelFwd = req && req.headers && req.headers['x-vercel-forwarded-for'];
  if (typeof vercelFwd === 'string' && vercelFwd.trim()) {
    return vercelFwd.split(',')[0].trim();
  }
  const real = req && req.headers && req.headers['x-real-ip'];
  if (typeof real === 'string' && real.trim()) return real.trim();
  return (req && req.socket && req.socket.remoteAddress) || 'unknown';
}

function readRateLimitStoreConfig(env) {
  const url = String((env && (env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL)) || '')
    .trim()
    .replace(/\/+$/, '');
  const token = String((env && (env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN)) || '').trim();
  return url && token ? { url, token } : null;
}

async function allowDurableRateSlot(fetchImpl, env, ip, nowMs, memoryStore) {
  const kv = readRateLimitStoreConfig(env);
  if (kv) {
    const keyHash = crypto.createHash('sha256').update(ip).digest('hex').slice(0, 24);
    const key = `waitlist:rl:${keyHash}`;
    try {
      const res = await fetchImpl(`${kv.url}/pipeline`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${kv.token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify([
          ['INCR', key],
          ['EXPIRE', key, String(Math.floor(RATE_WINDOW_MS / 1000)), 'NX'],
        ]),
        signal: AbortSignal.timeout(2000),
      });
      if (res.ok) {
        const results = await res.json();
        const count = Number(results && results[0] && results[0].result);
        if (Number.isFinite(count) && count > 0) {
          return count <= RATE_LIMIT_PER_IP;
        }
      }
    } catch {
      // Fall back to bounded in-memory window if KV is transiently unreachable.
    }
  }
  return allowRateSlot(memoryStore, ip, nowMs);
}

function allowRateSlot(store, key, nowMs) {
  const cutoff = nowMs - RATE_WINDOW_MS;
  const prev = (store.get(key) || []).filter((ts) => ts > cutoff);
  if (prev.length >= RATE_LIMIT_PER_IP) {
    store.set(key, prev);
    return false;
  }
  if (!store.has(key) && store.size >= MAX_RATE_KEYS) {
    for (const [k, list] of store.entries()) {
      if (list.every((ts) => ts <= cutoff)) store.delete(k);
    }
    if (store.size >= MAX_RATE_KEYS) {
      const oldestKey = store.keys().next().value;
      if (oldestKey !== undefined) store.delete(oldestKey);
    }
  }
  prev.push(nowMs);
  store.set(key, prev);
  return true;
}

function allowedCampaigns(env) {
  const raw = String((env && env.WAITLIST_CAMPAIGNS) || 'unlimited-pilot');
  return new Set(raw.split(',').map((s) => s.trim()).filter(Boolean));
}

function sanitizeSource(raw) {
  if (typeof raw !== 'string') return 'direct';
  const s = raw.trim().toLowerCase();
  if (!s) return 'direct';
  return /^[a-z0-9._-]{1,64}$/.test(s) ? s : 'other';
}

function buildConfirmationEmail(unsubscribeURL) {
  const textLines = [
    "You're on the Malibu Unlimited pilot waitlist.",
    '',
    'We are opening 50 pilot seats ($29/month flat, DeepSeek V4.1 Flash 1214, no token cap). We will email you in signup order as soon as your seat is ready.',
  ];
  if (unsubscribeURL) {
    textLines.push('', `Unsubscribe: ${unsubscribeURL}`);
  }

  const unsubHTML = unsubscribeURL
    ? `<p style="margin-top:24px;font-size:13px;color:#8fa3b3;"><a href="${unsubscribeURL}" style="color:#8fa3b3;">Unsubscribe from waitlist emails</a></p>`
    : '';

  return {
    subject: "You're on the Malibu Unlimited pilot waitlist",
    text: textLines.join('\n'),
    html:
      '<div style="font-family:system-ui,-apple-system,sans-serif;max-width:520px;line-height:1.5;color:#101D29;">' +
      '<h2 style="margin:0 0 12px;">You\'re on the Malibu Unlimited pilot waitlist.</h2>' +
      '<p>We are opening 50 pilot seats ($29/month flat, DeepSeek V4.1 Flash 1214, no token cap). ' +
      'We will email you in signup order as soon as your seat is ready.</p>' +
      unsubHTML +
      '</div>',
  };
}

function createWaitlistHandler(deps = {}) {
  const fetchImpl = deps.fetch || globalThis.fetch;
  const env = deps.env || process.env;
  const now = deps.now || (() => Date.now());
  const rateStore = deps.rateLimitStore || new Map();

  return async function handler(req, res) {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      sendJSON(res, 405, { error: { code: 'method_not_allowed', message: 'Use POST.' } });
      return;
    }

    const origin = req.headers && req.headers.origin;
    if (origin !== undefined && !isTrustedOrigin(origin, env)) {
      sendJSON(res, 403, { error: { code: 'forbidden_origin', message: 'Origin is not allowed.' } });
      return;
    }

    let body;
    try {
      const raw = await readBody(req);
      body = parseJSONObject(raw);
    } catch (err) {
      sendJSON(res, err.statusCode || 400, { error: { code: err.code || 'invalid_request', message: err.message } });
      return;
    }

    // Honeypot: accept silently without touching Resend or consuming NAT IP budget.
    if (typeof body.company_url === 'string' && body.company_url.trim() !== '') {
      sendJSON(res, 202, { status: 'ok' });
      return;
    }

    const parsedEmail = normalizeEmail(body.email);
    if (!parsedEmail) {
      sendJSON(res, 400, { error: { code: 'invalid_email', message: 'Invalid email address.' } });
      return;
    }
    if (THROWAWAY_DOMAINS.has(parsedEmail.domain)) {
      sendJSON(res, 400, { error: { code: 'email_not_accepted', message: 'Disposable emails are not accepted.' } });
      return;
    }

    const campaign = typeof body.campaign === 'string' ? body.campaign.trim() : '';
    if (!allowedCampaigns(env).has(campaign)) {
      sendJSON(res, 400, { error: { code: 'invalid_campaign', message: 'Unknown waitlist campaign.' } });
      return;
    }
    const source = sanitizeSource(body.source);

    const cfg = readResendConfig(env);
    if (!cfg.apiKey || !cfg.audienceId) {
      sendJSON(res, 503, { error: { code: 'waitlist_unavailable', message: 'Waitlist is temporarily unavailable.' } });
      return;
    }

    const nowMs = now();
    if (!(await allowDurableRateSlot(fetchImpl, env, clientIP(req), nowMs, rateStore))) {
      res.setHeader('Retry-After', '3600');
      sendJSON(res, 429, { error: { code: 'waitlist_rate_limited', message: 'Too many signups from this network.' } });
      return;
    }

    const audPath = `/audiences/${encodeURIComponent(cfg.audienceId)}`;
    const contactPath = `${audPath}/contacts/${encodeURIComponent(parsedEmail.email)}`;

    let checkRes;
    try {
      checkRes = await resendRequest(fetchImpl, cfg.apiKey, contactPath);
    } catch {
      sendJSON(res, 503, { error: { code: 'waitlist_unavailable', message: 'Waitlist is temporarily unavailable.' } });
      return;
    }
    if (checkRes.ok) {
      // Existing or unsubscribed contact: keep state untouched and return idempotent 202.
      sendJSON(res, 202, { status: 'ok' });
      return;
    }
    if (checkRes.status !== 404) {
      sendJSON(res, 503, { error: { code: 'waitlist_unavailable', message: 'Waitlist is temporarily unavailable.' } });
      return;
    }

    let createRes;
    try {
      createRes = await resendRequest(fetchImpl, cfg.apiKey, `${audPath}/contacts`, {
        method: 'POST',
        body: {
          email: parsedEmail.email,
          first_name: source,
          last_name: campaign,
          unsubscribed: false,
        },
      });
    } catch {
      sendJSON(res, 503, { error: { code: 'waitlist_unavailable', message: 'Waitlist is temporarily unavailable.' } });
      return;
    }
    if (!createRes.ok) {
      sendJSON(res, 503, { error: { code: 'waitlist_unavailable', message: 'Waitlist is temporarily unavailable.' } });
      return;
    }

    let unsubscribeURL = '';
    if (cfg.unsubscribeSecret) {
      const token = signUnsubscribeToken({
        email: parsedEmail.email,
        campaign,
        secret: cfg.unsubscribeSecret,
        nowMs,
      });
      unsubscribeURL = `${resolvePublicBaseURL(req, env)}/api/waitlist-unsubscribe?token=${encodeURIComponent(token)}`;
    }

    const content = buildConfirmationEmail(unsubscribeURL);
    const idempotencyHash = crypto
      .createHash('sha256')
      .update(`${campaign}:${parsedEmail.email}`)
      .digest('hex')
      .slice(0, 24);
    const emailPayload = {
      from: cfg.from,
      reply_to: cfg.replyTo,
      to: [parsedEmail.email],
      subject: content.subject,
      text: content.text,
      html: content.html,
    };
    if (unsubscribeURL) {
      emailPayload.headers = {
        'List-Unsubscribe': `<${unsubscribeURL}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
      };
    }

    try {
      const mailRes = await resendRequest(fetchImpl, cfg.apiKey, '/emails', {
        method: 'POST',
        body: emailPayload,
        idempotencyKey: `waitlist-${campaign}-${idempotencyHash}`,
      });
      if (!mailRes.ok) {
        console.warn(`waitlist confirmation send returned status=${mailRes.status}`);
      }
    } catch {
      console.warn('waitlist confirmation send failed');
    }

    sendJSON(res, 202, { status: 'ok' });
  };
}

module.exports = createWaitlistHandler();
module.exports.createWaitlistHandler = createWaitlistHandler;
