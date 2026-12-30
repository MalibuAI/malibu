// Product survey endpoint (/api/survey), used by the Console survey view.
//   GET   -> { answered }           whether this account already answered
//   POST  { survey, answers, email? } -> 201, or 409 when already answered
//   DELETE -> { deleted }           used when the owner deletes their account
//
// All need the Console's API key. It is only sent on to api.malibu.tech to
// learn the account id, and is never stored or logged. Each account answers once:
//   survey:<id>:answers   hash, account id -> JSON { answers, email?, ts }
// Read the results with scripts/survey-results.mjs.

const crypto = require('node:crypto');
const { isTrustedOrigin, readBoundedBody, sendJSON } = require('./_waitlist-shared');

const BALANCE_URL = 'https://api.malibu.tech/v1/balance';
const MAX_BODY_BYTES = 16384;
const TTL_SECONDS = 400 * 86400;
const RATE_LIMIT_PER_HOUR = 10;
const EMAIL_RE = /^[^\s@<>"`,;\u0000-\u001F\u007F-\u009F]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z0-9-]{2,60}$/;

// Saves an account's first answers and restarts the expiry only then, so a
// refused repeat cannot extend how long everyone's answers are kept.
const SAVE_ONCE = "if redis.call('HSETNX', KEYS[1], ARGV[1], ARGV[2]) == 0 then return 0 end; redis.call('EXPIRE', KEYS[1], ARGV[3]); return 1";

const fail = (res, status, code, message) => sendJSON(res, status, { error: { code, message } });

function readKv(env) {
  const url = String(env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
  const token = String(env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  return url && token ? { url, token } : null;
}

async function kvPipeline(fetchImpl, kv, commands) {
  try {
    const r = await fetchImpl(`${kv.url}/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${kv.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(commands),
      signal: AbortSignal.timeout(3000),
    });
    const out = r.ok ? await r.json() : null;
    return Array.isArray(out) && out.length === commands.length && out.every((x) => x && !x.error) ? out.map((x) => x.result) : null;
  } catch {
    return null;
  }
}

// { id } for a valid key, { denied } for a refused one, {} when the API is unreachable.
async function lookUpAccount(fetchImpl, authorization) {
  try {
    const r = await fetchImpl(BALANCE_URL, {
      headers: { Authorization: authorization, Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(6000),
    });
    if (r.status === 401 || r.status === 403) return { denied: true };
    const id = r.ok ? (await r.json()).account_id : '';
    return typeof id === 'string' && /^[\x21-\x7e]{1,200}$/.test(id) ? { id } : {};
  } catch {
    return {};
  }
}

function clientIP(req) {
  // Set by Vercel's edge; x-forwarded-for can be spoofed.
  const h = req.headers || {};
  return String(h['x-vercel-forwarded-for'] || h['x-real-ip'] || 'unknown').split(',')[0].trim();
}

function createSurveyHandler(deps = {}) {
  const fetchImpl = deps.fetch || globalThis.fetch;
  const env = deps.env || process.env;
  const now = deps.now || Date.now;

  return async function handler(req, res) {
    if (!['GET', 'POST', 'DELETE'].includes(req.method)) {
      res.setHeader('Allow', 'GET, POST, DELETE');
      return fail(res, 405, 'method_not_allowed', 'Use GET, POST or DELETE.');
    }
    const headers = req.headers || {};
    if (headers.origin !== undefined && !isTrustedOrigin(headers.origin, env)) {
      return fail(res, 403, 'forbidden_origin', 'Origin is not allowed.');
    }
    const kv = readKv(env);
    if (!kv) return fail(res, 503, 'survey_unavailable', 'The survey is not available right now.');
    const authorization = String(headers.authorization || '');
    if (!/^Bearer [\x21-\x7e]{8,512}$/.test(authorization)) {
      return fail(res, 401, 'sign_in_required', 'Sign in to answer the survey.');
    }

    const { SURVEY, SURVEY_IDS, readSubmission } = await import('../src/product-survey.mjs');
    let submission = null;
    let email = '';
    if (req.method === 'POST') {
      let body;
      try {
        const raw = await readBoundedBody(req, MAX_BODY_BYTES);
        body = typeof raw === 'string' || raw instanceof Uint8Array ? JSON.parse(Buffer.from(raw).toString('utf8')) : raw;
      } catch (err) {
        return err.statusCode === 413
          ? fail(res, 413, 'payload_too_large', 'Your answers are too long.')
          : fail(res, 400, 'invalid_json', 'The request is not valid JSON.');
      }
      if (body?.survey !== SURVEY.id) return fail(res, 409, 'survey_changed', 'This survey has changed. Reload the page.');
      submission = readSubmission(body.answers);
      if (!submission.ok) return fail(res, 400, 'invalid_answers', 'Some answers are missing. Please check them.');
      email = typeof body.email === 'string' ? body.email.trim() : '';
      if (email && !EMAIL_RE.test(email)) return fail(res, 400, 'invalid_email', 'Check the email address.');

      const nowMs = now();
      const ip = crypto.createHash('sha256').update(clientIP(req)).digest('hex').slice(0, 24);
      const rateKey = `survey:rl:${Math.floor(nowMs / 3600000)}:${ip}`;
      const rate = await kvPipeline(fetchImpl, kv, [['SET', rateKey, '0', 'EX', '7200', 'NX'], ['INCR', rateKey]]);
      if (!rate) return fail(res, 503, 'survey_unavailable', 'We could not save your answers. Please try again.');
      if (rate[1] > RATE_LIMIT_PER_HOUR) {
        res.setHeader('Retry-After', '3600');
        return fail(res, 429, 'rate_limited', 'Too many tries from this network. Please try again in an hour.');
      }
    }

    const account = await lookUpAccount(fetchImpl, authorization);
    if (account.denied) return fail(res, 401, 'sign_in_required', 'Sign in again to answer the survey.');
    if (!account.id) return fail(res, 503, 'survey_unavailable', 'We could not check your account. Please try again.');

    if (req.method === 'DELETE') {
      const out = await kvPipeline(fetchImpl, kv, SURVEY_IDS.map((id) => ['HDEL', `survey:${id}:answers`, account.id]));
      if (!out) return fail(res, 503, 'survey_unavailable', 'We could not delete your answers. Please try again.');
      return sendJSON(res, 200, { deleted: out.includes(1) });
    }
    const key = `survey:${SURVEY.id}:answers`;
    if (!submission) {
      const out = await kvPipeline(fetchImpl, kv, [['HEXISTS', key, account.id]]);
      if (!out) return fail(res, 503, 'survey_unavailable', 'The survey is not available right now.');
      return sendJSON(res, 200, { answered: out[0] === 1 });
    }
    const record = JSON.stringify({ answers: submission.answers, ...(email ? { email } : {}), ts: new Date(now()).toISOString() });
    const out = await kvPipeline(fetchImpl, kv, [['EVAL', SAVE_ONCE, '1', key, account.id, record, String(TTL_SECONDS)]]);
    if (!out) return fail(res, 503, 'survey_unavailable', 'We could not save your answers. Please try again.');
    if (out[0] !== 1) return fail(res, 409, 'already_answered', 'You have already answered. Thank you.');
    return sendJSON(res, 201, { answered: true });
  };
}

module.exports = createSurveyHandler();
module.exports.createSurveyHandler = createSurveyHandler;
