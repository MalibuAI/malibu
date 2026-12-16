const crypto = require('node:crypto');

const TOKEN_VERSION = 'v1';
const TOKEN_DOMAIN = 'malibu-waitlist-unsub-v1';
const DEFAULT_TTL_DAYS = 400;
const RESEND_BASE_URL = 'https://api.resend.com';
const DEFAULT_TIMEOUT_MS = 8000;

function sendJSON(res, status, body, cacheControl = 'no-store') {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(JSON.stringify(body));
}

function readResendConfig(env = process.env) {
  return {
    apiKey: String(env.RESEND_API_KEY || '').trim(),
    audienceId: String(env.RESEND_WAITLIST_AUDIENCE_ID || '').trim(),
    from: String(env.RESEND_WAITLIST_FROM || 'Malibu <hello@mail.malibu.tech>').trim(),
    replyTo: String(env.RESEND_WAITLIST_REPLY_TO || 'hello@malibu.tech').trim(),
    unsubscribeSecret: String(env.WAITLIST_UNSUBSCRIBE_SECRET || '').trim(),
  };
}

async function resendRequest(fetchImpl, apiKey, path, opts = {}) {
  const { method = 'GET', body, idempotencyKey, timeoutMs = DEFAULT_TIMEOUT_MS } = opts;
  const headers = {
    Authorization: `Bearer ${apiKey}`,
    Accept: 'application/json',
  };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (idempotencyKey) {
    headers['Idempotency-Key'] = idempotencyKey;
  }
  return fetchImpl(`${RESEND_BASE_URL}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
  });
}

function hmacDigest(payloadB64, secret) {
  return crypto
    .createHmac('sha256', secret)
    .update(`${TOKEN_DOMAIN}:${payloadB64}`)
    .digest('base64url');
}

function signUnsubscribeToken({ email, campaign, secret, nowMs = Date.now(), ttlDays = DEFAULT_TTL_DAYS }) {
  if (!secret) throw new Error('missing unsubscribe secret');
  const exp = Math.floor(nowMs / 1000) + ttlDays * 86400;
  const payloadB64 = Buffer.from(JSON.stringify({ e: email, c: campaign, exp }), 'utf8').toString('base64url');
  const sig = hmacDigest(payloadB64, secret);
  return `${TOKEN_VERSION}.${payloadB64}.${sig}`;
}

function verifyUnsubscribeToken(token, secret, nowMs = Date.now()) {
  if (!token || !secret || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== TOKEN_VERSION) return null;
  const [, payloadB64, gotSig] = parts;
  if (!payloadB64 || !gotSig) return null;

  const wantSig = hmacDigest(payloadB64, secret);
  const gotBuf = Buffer.from(gotSig, 'utf8');
  const wantBuf = Buffer.from(wantSig, 'utf8');
  if (gotBuf.length !== wantBuf.length || !crypto.timingSafeEqual(gotBuf, wantBuf)) {
    return null;
  }

  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed.e !== 'string' || !parsed.e || typeof parsed.exp !== 'number') {
    return null;
  }
  if (parsed.exp <= Math.floor(nowMs / 1000)) {
    return null;
  }
  return { email: parsed.e, campaign: typeof parsed.c === 'string' ? parsed.c : '' };
}

function escapeHTML(str) {
  return String(str || '').replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
}

function vercelDeploymentHosts(env = process.env) {
  const hosts = new Set();
  for (const key of ['VERCEL_URL', 'VERCEL_BRANCH_URL']) {
    const raw = String((env && env[key]) || '')
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\/.*$/, '');
    if (raw && /^[a-z0-9.-]+$/.test(raw)) {
      hosts.add(raw);
    }
  }
  return hosts;
}

function isTrustedOrigin(origin, env = process.env) {
  if (typeof origin !== 'string' || !origin) return false;
  if (origin === 'https://malibu.tech' || origin === 'https://www.malibu.tech') return true;
  const isProd = String((env && env.VERCEL_ENV) || '').trim() === 'production';
  if (!isProd && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
  for (const host of vercelDeploymentHosts(env)) {
    if (origin === `https://${host}`) return true;
  }
  return false;
}

function parseTrustedPublicOrigin(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:') return '';
    if (u.username || u.password) return '';
    if (u.pathname !== '/' || u.search || u.hash) return '';
    return u.origin;
  } catch {
    return '';
  }
}

function resolvePublicBaseURL(req, env = process.env) {
  const configured = parseTrustedPublicOrigin(env && env.WAITLIST_PUBLIC_URL);
  if (configured) return configured;

  if (String((env && env.VERCEL_ENV) || '').trim() === 'production') {
    return 'https://malibu.tech';
  }

  const origin = req && req.headers && req.headers.origin;
  if (typeof origin === 'string' && isTrustedOrigin(origin, env)) {
    return origin;
  }
  const host = String((req && req.headers && req.headers.host) || '').trim().toLowerCase();
  if (host === 'malibu.tech' || host === 'www.malibu.tech' || vercelDeploymentHosts(env).has(host)) {
    return `https://${host}`;
  }
  return 'https://malibu.tech';
}

function readBoundedBody(req, maxBytes = 4096) {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      if (Buffer.byteLength(req.body) > maxBytes) {
        return Promise.reject(Object.assign(new Error('body too large'), { statusCode: 413, code: 'payload_too_large' }));
      }
      return Promise.resolve(req.body);
    }
    if (Buffer.isBuffer(req.body) || req.body instanceof Uint8Array) {
      if (req.body.byteLength > maxBytes) {
        return Promise.reject(Object.assign(new Error('body too large'), { statusCode: 413, code: 'payload_too_large' }));
      }
      return Promise.resolve(req.body);
    }
    if (typeof req.body === 'object') {
      if (Buffer.byteLength(JSON.stringify(req.body || {})) > maxBytes) {
        return Promise.reject(Object.assign(new Error('body too large'), { statusCode: 413, code: 'payload_too_large' }));
      }
      return Promise.resolve(req.body);
    }
  }
  return new Promise((resolve, reject) => {
    let raw = '';
    let totalBytes = 0;
    let settled = false;
    req.on('data', (chunk) => {
      if (settled) return;
      totalBytes += Buffer.isBuffer(chunk) || chunk instanceof Uint8Array
        ? chunk.byteLength
        : Buffer.byteLength(String(chunk));
      if (totalBytes > maxBytes) {
        settled = true;
        if (typeof req.pause === 'function') req.pause();
        reject(Object.assign(new Error('body too large'), { statusCode: 413, code: 'payload_too_large' }));
        return;
      }
      raw += Buffer.isBuffer(chunk) || chunk instanceof Uint8Array ? Buffer.from(chunk).toString('utf8') : chunk;
    });
    req.on('end', () => {
      if (!settled) {
        settled = true;
        resolve(raw);
      }
    });
    req.on('error', (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });
}

module.exports = {
  escapeHTML,
  isTrustedOrigin,
  readBoundedBody,
  readResendConfig,
  resendRequest,
  resolvePublicBaseURL,
  sendJSON,
  signUnsubscribeToken,
  verifyUnsubscribeToken,
};
