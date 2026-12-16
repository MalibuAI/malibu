import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { createWaitlistHandler } = require('../api/waitlist.js');
const { createUnsubscribeHandler } = require('../api/waitlist-unsubscribe.js');
const { signUnsubscribeToken, verifyUnsubscribeToken } = require('../api/_waitlist-shared.js');

function makeRes() {
  const headers = {};
  let resolveEnd;
  const ended = new Promise((r) => {
    resolveEnd = r;
  });
  const res = {
    statusCode: 200,
    headers,
    bodyText: '',
    setHeader(k, v) {
      headers[k.toLowerCase()] = String(v);
    },
    end(chunk = '') {
      res.bodyText += String(chunk);
      resolveEnd();
    },
    json() {
      return JSON.parse(res.bodyText || '{}');
    },
  };
  return { res, ended };
}

async function invoke(handler, { method = 'POST', url = '/api/waitlist', headers = {}, body } = {}) {
  const { res, ended } = makeRes();
  const req = {
    method,
    url,
    headers: { host: 'malibu.tech', 'x-real-ip': '198.51.100.10', ...headers },
    body,
    socket: { remoteAddress: '198.51.100.10' },
  };
  await handler(req, res);
  await ended;
  return res;
}

const BASE_ENV = {
  RESEND_API_KEY: 're_test_key',
  RESEND_WAITLIST_AUDIENCE_ID: 'aud_123',
  WAITLIST_UNSUBSCRIBE_SECRET: 'unsub_secret_test_value',
  VERCEL_URL: 'malibu-preview-123.vercel.app',
};

test('waitlist rejects non-POST, forbidden/wildcard-vercel origins, invalid JSON, oversized payload, invalid email, disposable domain, and bad campaign', async () => {
  const calls = [];
  const handler = createWaitlistHandler({
    env: BASE_ENV,
    fetch: async (url) => {
      calls.push(url);
      throw new Error('fetch should not be called');
    },
  });

  const getRes = await invoke(handler, { method: 'GET' });
  assert.equal(getRes.statusCode, 405);
  assert.equal(getRes.headers.allow, 'POST');
  assert.equal(getRes.headers['cache-control'], 'no-store');

  const badOrigin = await invoke(handler, {
    headers: { origin: 'https://evil.example' },
    body: { email: 'alice@example.com', campaign: 'unlimited-pilot' },
  });
  assert.equal(badOrigin.statusCode, 403);
  assert.equal(badOrigin.json().error.code, 'forbidden_origin');

  const wildcardVercelOrigin = await invoke(handler, {
    headers: { origin: 'https://unrelated-attacker.vercel.app' },
    body: { email: 'alice@example.com', campaign: 'unlimited-pilot' },
  });
  assert.equal(wildcardVercelOrigin.statusCode, 403);
  assert.equal(wildcardVercelOrigin.json().error.code, 'forbidden_origin');

  const badJSON = await invoke(handler, {
    headers: { origin: 'https://malibu.tech' },
    body: '{bad json',
  });
  assert.equal(badJSON.statusCode, 400);
  assert.equal(badJSON.json().error.code, 'invalid_json');

  const bigBody = await invoke(handler, {
    headers: { origin: 'https://malibu.tech' },
    body: JSON.stringify({ email: 'a@example.com', campaign: 'unlimited-pilot', pad: 'x'.repeat(5000) }),
  });
  assert.equal(bigBody.statusCode, 413);
  assert.equal(bigBody.json().error.code, 'payload_too_large');

  const badEmail = await invoke(handler, {
    headers: { origin: 'https://malibu.tech' },
    body: { email: 'not-an-email', campaign: 'unlimited-pilot' },
  });
  assert.equal(badEmail.statusCode, 400);
  assert.equal(badEmail.json().error.code, 'invalid_email');

  const throwaway = await invoke(handler, {
    headers: { origin: 'https://malibu.tech' },
    body: { email: 'spam@mailinator.com', campaign: 'unlimited-pilot' },
  });
  assert.equal(throwaway.statusCode, 400);
  assert.equal(throwaway.json().error.code, 'email_not_accepted');

  const badCampaign = await invoke(handler, {
    headers: { origin: 'https://malibu.tech' },
    body: { email: 'alice@example.com', campaign: 'other-campaign' },
  });
  assert.equal(badCampaign.statusCode, 400);
  assert.equal(badCampaign.json().error.code, 'invalid_campaign');

  assert.equal(calls.length, 0);
});

test('waitlist rejects non-empty company_url with 400 without calling Resend or burning NAT rate-limit slots', async () => {
  const calls = [];
  const handler = createWaitlistHandler({
    env: BASE_ENV,
    fetch: async (url) => {
      calls.push(url);
      return { ok: true, status: 200 };
    },
  });

  for (let i = 0; i < 6; i++) {
    const res = await invoke(handler, {
      headers: { origin: 'https://malibu-preview-123.vercel.app', 'x-vercel-forwarded-for': '198.51.100.77' },
      body: {
        email: `bot${i}@example.com`,
        campaign: 'unlimited-pilot',
        company_url: 'https://spam.example',
      },
    });
    assert.equal(res.statusCode, 400);
    assert.equal(res.json().error.code, 'invalid_request');
  }
  assert.equal(calls.length, 0);

  // Real user behind the same IP still has full rate budget.
  const realRes = await invoke(handler, {
    headers: { origin: 'https://malibu-preview-123.vercel.app', 'x-vercel-forwarded-for': '198.51.100.77' },
    body: { email: 'real@example.com', campaign: 'unlimited-pilot' },
  });
  assert.equal(realRes.statusCode, 202);
  assert.equal(calls.length, 1);
});

test('waitlist sends confirmation email before storing contact, returns 503 if send fails, and uses List-Unsubscribe + Idempotency-Key', async () => {
  const calls = [];
  const handler = createWaitlistHandler({
    env: BASE_ENV,
    now: () => 1_765_000_000_000,
    fetch: async (url, init) => {
      calls.push({ url, method: init.method, headers: init.headers, body: init.body ? JSON.parse(init.body) : null });
      if (init.method === 'GET') {
        return { ok: false, status: 404 };
      }
      if (url.endsWith('/emails')) {
        return { ok: true, status: 200 };
      }
      if (url.endsWith('/contacts')) {
        return { ok: true, status: 201 };
      }
      return { ok: true, status: 200 };
    },
  });

  const res = await invoke(handler, {
    headers: { origin: 'https://malibu.tech' },
    body: { email: '  Alice+Test@Example.COM ', campaign: 'unlimited-pilot', source: 'x.com!' },
  });
  assert.equal(res.statusCode, 202);
  assert.deepEqual(res.json(), { status: 'ok' });

  assert.equal(calls.length, 3);
  assert.equal(
    calls[0].url,
    'https://api.resend.com/audiences/aud_123/contacts/alice%2Btest%40example.com',
  );
  const mailCall = calls[1];
  assert.equal(mailCall.url, 'https://api.resend.com/emails');
  assert.match(mailCall.headers['Idempotency-Key'], /^waitlist-unlimited-pilot-[0-9a-f]{24}$/);
  assert.deepEqual(mailCall.body.to, ['alice+test@example.com']);
  const unsubHeader = mailCall.body.headers['List-Unsubscribe'];
  assert.match(unsubHeader, /^<https:\/\/malibu\.tech\/api\/waitlist-unsubscribe\?token=v1\..+>$/);
  assert.equal(mailCall.body.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');

  assert.equal(calls[2].url, 'https://api.resend.com/audiences/aud_123/contacts');
  assert.deepEqual(calls[2].body, {
    email: 'alice+test@example.com',
    first_name: 'other',
    last_name: 'unlimited-pilot',
    unsubscribed: false,
  });

  const token = new URL(unsubHeader.slice(1, -1)).searchParams.get('token');
  const verified = verifyUnsubscribeToken(token, BASE_ENV.WAITLIST_UNSUBSCRIBE_SECRET, 1_765_000_000_000);
  assert.deepEqual(verified, { email: 'alice+test@example.com', campaign: 'unlimited-pilot' });

  // Preview-mode HTML-escaping of WAITLIST_PUBLIC_URL in email href attribute.
  let escapedMailHTML = '';
  const escapedHandler = createWaitlistHandler({
    env: { ...BASE_ENV, WAITLIST_PUBLIC_URL: 'https://malibu.tech/?a=1&b="2"' },
    now: () => 1_765_000_000_000,
    fetch: async (url, init) => {
      if (init.method === 'GET') return { ok: false, status: 404 };
      if (url.endsWith('/emails')) {
        escapedMailHTML = JSON.parse(init.body).html;
        return { ok: true, status: 200 };
      }
      return { ok: true, status: 201 };
    },
  });
  const escRes = await invoke(escapedHandler, {
    headers: { origin: 'https://malibu.tech' },
    body: { email: 'escape@example.com', campaign: 'unlimited-pilot' },
  });
  assert.equal(escRes.statusCode, 202);
  assert.match(escapedMailHTML, /href="https:\/\/malibu\.tech\/\?a=1&amp;b=&quot;2&quot;\/api\/waitlist-unsubscribe\?token=/);

  // Email failure returns 503 and does not create an orphaned contact.
  const failCalls = [];
  const failingMail = createWaitlistHandler({
    env: BASE_ENV,
    fetch: async (url, init) => {
      failCalls.push({ url, method: init.method });
      if (init.method === 'GET') return { ok: false, status: 404 };
      if (url.endsWith('/emails')) return { ok: false, status: 502 };
      throw new Error('contacts should not be created after email failure');
    },
  });
  const failRes = await invoke(failingMail, {
    headers: { origin: 'https://malibu.tech' },
    body: { email: 'retry@example.com', campaign: 'unlimited-pilot' },
  });
  assert.equal(failRes.statusCode, 503);
  assert.equal(failRes.json().error.code, 'waitlist_unavailable');
  assert.equal(failCalls.length, 2);
});

test('waitlist is idempotent for existing or unsubscribed contacts (202 without re-create or email)', async () => {
  const calls = [];
  const handler = createWaitlistHandler({
    env: BASE_ENV,
    fetch: async (url, init) => {
      calls.push({ url, method: init.method });
      return { ok: true, status: 200 };
    },
  });

  const res = await invoke(handler, {
    headers: { origin: 'http://localhost:5173' },
    body: { email: 'existing@example.com', campaign: 'unlimited-pilot', source: 'x.com' },
  });
  assert.equal(res.statusCode, 202);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, 'GET');
});

test('waitlist resists spoofed x-forwarded-for and enforces both in-memory and shared KV rate limits', async () => {
  const unconfigured = createWaitlistHandler({ env: {} });
  const res503 = await invoke(unconfigured, {
    body: { email: 'alice@example.com', campaign: 'unlimited-pilot' },
  });
  assert.equal(res503.statusCode, 503);
  assert.equal(res503.json().error.code, 'waitlist_unavailable');

  // Spoofed x-forwarded-for rotation cannot bypass x-vercel-forwarded-for limit.
  let clockMs = 1_765_000_000_000;
  const limitedHandler = createWaitlistHandler({
    env: BASE_ENV,
    now: () => clockMs,
    fetch: async () => ({ ok: true, status: 200 }),
  });

  for (let i = 0; i < 3; i++) {
    const okRes = await invoke(limitedHandler, {
      headers: {
        'x-vercel-forwarded-for': '203.0.113.5',
        'x-forwarded-for': `198.51.100.${i + 1}`,
      },
      body: { email: `user${i}@example.com`, campaign: 'unlimited-pilot' },
    });
    assert.equal(okRes.statusCode, 202);
  }
  const blocked = await invoke(limitedHandler, {
    headers: {
      'x-vercel-forwarded-for': '203.0.113.5',
      'x-forwarded-for': '198.51.100.99',
    },
    body: { email: 'user6@example.com', campaign: 'unlimited-pilot' },
  });
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.headers['retry-after'], '3600');
  assert.equal(blocked.json().error.code, 'waitlist_rate_limited');

  // Durable KV REST pipeline shares limits across independent cold-started instances.
  const kvCounts = new Map();
  let lastRlExpireCmd = null;
  const sharedFetch = async (url, init) => {
    if (url.startsWith('https://kv.example/pipeline')) {
      const cmds = JSON.parse(init.body);
      const op = cmds[0][0];
      const key = cmds[0][1];
      if (op === 'DECR') {
        const next = Math.max(0, (kvCounts.get(key) || 0) - 1);
        kvCounts.set(key, next);
        return { ok: true, status: 200, json: async () => [{ result: next }] };
      }
      if (key.startsWith('waitlist:rl:')) lastRlExpireCmd = cmds[1];
      const next = (kvCounts.get(key) || 0) + 1;
      kvCounts.set(key, next);
      return { ok: true, status: 200, json: async () => [{ result: next }, { result: 1 }] };
    }
    return { ok: true, status: 200 };
  };
  const kvEnv = { ...BASE_ENV, VERCEL_ENV: 'production', KV_REST_API_URL: 'https://kv.example', KV_REST_API_TOKEN: 'kv_tok' };
  for (let i = 0; i < 3; i++) {
    const inst = createWaitlistHandler({ env: kvEnv, now: () => 1_765_000_000_000, fetch: sharedFetch });
    const r = await invoke(inst, {
      headers: { 'x-vercel-forwarded-for': '203.0.113.88' },
      body: { email: `kv${i}@example.com`, campaign: 'unlimited-pilot' },
    });
    assert.equal(r.statusCode, 202);
  }
  assert.equal(lastRlExpireCmd[0], 'EXPIRE');
  assert.match(lastRlExpireCmd[1], /^waitlist:rl:\d+:[0-9a-f]{24}$/);
  assert.equal(lastRlExpireCmd[2], '7200');
  assert.equal(lastRlExpireCmd.length, 3);

  const freshInst = createWaitlistHandler({ env: kvEnv, now: () => 1_765_000_000_000, fetch: sharedFetch });
  const kvBlocked = await invoke(freshInst, {
    headers: { 'x-vercel-forwarded-for': '203.0.113.88' },
    body: { email: 'kv5@example.com', campaign: 'unlimited-pilot' },
  });
  assert.equal(kvBlocked.statusCode, 429);
  assert.equal(kvBlocked.json().error.code, 'waitlist_rate_limited');

  // Atomic INCR/DECR global daily KV cap + 30-day per-email KV send dedupe:
  // - releases daily slot on existing contacts, failed email sends, and failed contact creates
  // - releases per-email slot ONLY if POST /emails failed (so failed contact-create retries send 0 duplicate emails)
  // - forces https://malibu.tech for unsubscribe links in production even when Origin/Host is a preview URL
  // - stops all Resend API calls (GET or POST) once the daily cap is reached
  const nowMs = 1_765_000_000_000;
  const dayKey = `waitlist:day:${new Date(nowMs).toISOString().slice(0, 10)}`;
  const dayEnv = { ...kvEnv, WAITLIST_GLOBAL_DAILY_CAP: '3' };
  let failEmailNext = false;
  let failCreateNext = false;
  let existingLookupNext = false;
  const resendRequests = [];
  const dayFetch = async (url, init) => {
    if (url.startsWith('https://kv.example/pipeline')) {
      const cmds = JSON.parse(init.body);
      const op = cmds[0][0];
      const key = cmds[0][1];
      if (op === 'DECR') {
        const next = Math.max(0, (kvCounts.get(key) || 0) - 1);
        kvCounts.set(key, next);
        return { ok: true, status: 200, json: async () => [{ result: next }] };
      }
      const next = (kvCounts.get(key) || 0) + 1;
      kvCounts.set(key, next);
      return { ok: true, status: 200, json: async () => [{ result: next }, { result: 1 }] };
    }
    resendRequests.push({
      url,
      method: (init && init.method) || 'GET',
      body: init && init.body ? JSON.parse(init.body) : null,
    });
    if (url.endsWith('/emails')) {
      if (failEmailNext) return { ok: false, status: 502 };
      return { ok: true, status: 200 };
    }
    if (url.endsWith('/contacts') && init && init.method === 'POST') {
      if (failCreateNext) return { ok: false, status: 502 };
      return { ok: true, status: 201 };
    }
    if (init && init.method === 'GET') {
      return existingLookupNext ? { ok: true, status: 200 } : { ok: false, status: 404 };
    }
    return { ok: true, status: 200 };
  };

  existingLookupNext = true;
  const existingInst = createWaitlistHandler({ env: dayEnv, now: () => nowMs, fetch: dayFetch });
  const existingRes = await invoke(existingInst, {
    headers: { 'x-vercel-forwarded-for': '203.0.113.98' },
    body: { email: 'already@example.com', campaign: 'unlimited-pilot' },
  });
  assert.equal(existingRes.statusCode, 202);
  assert.equal(kvCounts.get(dayKey) || 0, 0);
  existingLookupNext = false;

  // Failed POST /emails releases BOTH daily slot and per-email dedupe slot so retry sends mail.
  failEmailNext = true;
  const failedEmailInst = createWaitlistHandler({ env: dayEnv, now: () => nowMs, fetch: dayFetch });
  const failedEmailRes = await invoke(failedEmailInst, {
    headers: { 'x-vercel-forwarded-for': '203.0.113.99' },
    body: { email: 'failmail@example.com', campaign: 'unlimited-pilot' },
  });
  assert.equal(failedEmailRes.statusCode, 503);
  assert.equal(failedEmailRes.json().error.code, 'waitlist_unavailable');
  assert.equal(kvCounts.get(dayKey) || 0, 0);
  failEmailNext = false;

  const retryMailRes = await invoke(createWaitlistHandler({ env: dayEnv, now: () => nowMs, fetch: dayFetch }), {
    headers: { 'x-vercel-forwarded-for': '203.0.113.100' },
    body: { email: 'failmail@example.com', campaign: 'unlimited-pilot' },
  });
  assert.equal(retryMailRes.statusCode, 202);
  assert.equal(kvCounts.get(dayKey), 1);

  // Failed POST /contacts releases daily slot back to 1, keeps per-email dedupe slot,
  // and retry from another IP completes POST /contacts with 0 additional /emails calls.
  failCreateNext = true;
  const failedCreateInst = createWaitlistHandler({ env: dayEnv, now: () => nowMs, fetch: dayFetch });
  const failedCreateRes = await invoke(failedCreateInst, {
    headers: { 'x-vercel-forwarded-for': '203.0.113.108' },
    body: { email: 'failcreate@example.com', campaign: 'unlimited-pilot' },
  });
  assert.equal(failedCreateRes.statusCode, 503);
  assert.equal(failedCreateRes.json().error.code, 'waitlist_unavailable');
  assert.equal(kvCounts.get(dayKey), 1);
  failCreateNext = false;

  const emailsBeforeRetryCreate = resendRequests.filter((r) => r.url.endsWith('/emails')).length;
  const retryCreateRes = await invoke(createWaitlistHandler({ env: dayEnv, now: () => nowMs, fetch: dayFetch }), {
    headers: { 'x-vercel-forwarded-for': '203.0.113.107' },
    body: { email: 'failcreate@example.com', campaign: 'unlimited-pilot' },
  });
  assert.equal(retryCreateRes.statusCode, 202);
  assert.equal(kvCounts.get(dayKey), 2);
  assert.equal(resendRequests.filter((r) => r.url.endsWith('/emails')).length, emailsBeforeRetryCreate);

  const previewInst = createWaitlistHandler({ env: dayEnv, now: () => nowMs, fetch: dayFetch });
  const previewOriginRes = await invoke(previewInst, {
    headers: {
      origin: 'https://malibu-preview-123.vercel.app',
      host: 'malibu-preview-123.vercel.app',
      'x-vercel-forwarded-for': '203.0.113.101',
    },
    body: { email: 'day0@example.com', campaign: 'unlimited-pilot' },
  });
  assert.equal(previewOriginRes.statusCode, 202);
  const prodMail = resendRequests.find((r) => r.url.endsWith('/emails') && r.body.to[0] === 'day0@example.com');
  assert.match(prodMail.body.headers['List-Unsubscribe'], /^<https:\/\/malibu\.tech\/api\/waitlist-unsubscribe\?token=v1\..+>$/);
  assert.equal(kvCounts.get(dayKey), 3);
  const resendCallsBeforeCap = resendRequests.length;

  const dayCapInst = createWaitlistHandler({ env: dayEnv, now: () => nowMs, fetch: dayFetch });
  const dayCapBlocked = await invoke(dayCapInst, {
    headers: { 'x-vercel-forwarded-for': '203.0.113.109' },
    body: { email: 'day2@example.com', campaign: 'unlimited-pilot' },
  });
  assert.equal(dayCapBlocked.statusCode, 503);
  assert.equal(dayCapBlocked.json().error.code, 'waitlist_unavailable');
  assert.equal(kvCounts.get(dayKey), 3);
  assert.equal(resendRequests.length, resendCallsBeforeCap);

  // Production rejects localhost origins even though previews allow them.
  const prodLocalhost = await invoke(dayCapInst, {
    headers: { origin: 'http://localhost:5173', 'x-vercel-forwarded-for': '203.0.113.111' },
    body: { email: 'local@example.com', campaign: 'unlimited-pilot' },
  });
  assert.equal(prodLocalhost.statusCode, 403);
  assert.equal(prodLocalhost.json().error.code, 'forbidden_origin');

  // Production fails closed without KV (even if memory mode requested) unless vercel_waf is set.
  for (const extra of [{}, { WAITLIST_RATE_LIMIT_MODE: 'memory' }]) {
    const prodNoKV = createWaitlistHandler({
      env: { ...BASE_ENV, VERCEL_ENV: 'production', ...extra },
      fetch: async () => ({ ok: true, status: 200 }),
    });
    const noKVRes = await invoke(prodNoKV, {
      body: { email: 'alice@example.com', campaign: 'unlimited-pilot' },
    });
    assert.equal(noKVRes.statusCode, 503);
    assert.equal(noKVRes.json().error.code, 'waitlist_unavailable');
  }

  // Configured KV always fails closed when unreachable/non-OK, even outside production.
  const previewBrokenKV = createWaitlistHandler({
    env: { ...BASE_ENV, VERCEL_ENV: 'preview', KV_REST_API_URL: 'https://kv.example', KV_REST_API_TOKEN: 'kv_tok' },
    fetch: async () => ({ ok: false, status: 500 }),
  });
  const brokenKVRes = await invoke(previewBrokenKV, {
    body: { email: 'alice@example.com', campaign: 'unlimited-pilot' },
  });
  assert.equal(brokenKVRes.statusCode, 503);
  assert.equal(brokenKVRes.json().error.code, 'waitlist_unavailable');

  const prodWAF = createWaitlistHandler({
    env: { ...BASE_ENV, VERCEL_ENV: 'production', WAITLIST_RATE_LIMIT_MODE: 'vercel_waf' },
    fetch: async () => ({ ok: true, status: 200 }),
  });
  const wafRes = await invoke(prodWAF, {
    body: { email: 'alice@example.com', campaign: 'unlimited-pilot' },
  });
  assert.equal(wafRes.statusCode, 202);
});

test('waitlist-unsubscribe does not mutate on GET and updates Resend on POST (form body + RFC 8058 query)', async () => {
  const nowMs = 1_765_000_000_000;
  const token = signUnsubscribeToken({
    email: 'alice@example.com',
    campaign: 'unlimited-pilot',
    secret: BASE_ENV.WAITLIST_UNSUBSCRIBE_SECRET,
    nowMs,
  });

  const patches = [];
  const handler = createUnsubscribeHandler({
    env: BASE_ENV,
    now: () => nowMs + 60_000,
    fetch: async (url, init) => {
      patches.push({ url, method: init.method, body: JSON.parse(init.body) });
      return { ok: true, status: 200 };
    },
  });

  // GET renders an explicit POST form with hidden token, no-referrer header, and zero Resend PATCH calls.
  const getRes = await invoke(handler, {
    method: 'GET',
    url: `/api/waitlist-unsubscribe?token=${encodeURIComponent(token)}`,
  });
  assert.equal(getRes.statusCode, 200);
  assert.equal(getRes.headers['referrer-policy'], 'no-referrer');
  assert.match(getRes.headers['content-type'], /^text\/html/);
  assert.match(getRes.bodyText, /<form method="POST" action="\/api\/waitlist-unsubscribe">/i);
  assert.match(getRes.bodyText, /<input type="hidden" name="token"/i);
  assert.equal(patches.length, 0);

  // Browser form POST passes token in urlencoded body (no query param) and gets HTML.
  const browserPostRes = await invoke(handler, {
    method: 'POST',
    url: '/api/waitlist-unsubscribe',
    headers: { accept: 'text/html,application/xhtml+xml', 'content-type': 'application/x-www-form-urlencoded' },
    body: `token=${encodeURIComponent(token)}`,
  });
  assert.equal(browserPostRes.statusCode, 200);
  assert.match(browserPostRes.headers['content-type'], /^text\/html/);
  assert.match(browserPostRes.bodyText, /unsubscribed/i);

  // RFC 8058 mail client one-click POST passes token in query string + form body List-Unsubscribe=One-Click
  // with no Accept header and receives JSON.
  const postRes = await invoke(handler, {
    method: 'POST',
    url: `/api/waitlist-unsubscribe?token=${encodeURIComponent(token)}`,
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'List-Unsubscribe=One-Click',
  });
  assert.equal(postRes.statusCode, 200);
  assert.deepEqual(postRes.json(), { status: 'unsubscribed' });

  // Browser form POST with no Accept header still receives HTML on both 200 and 400 errors.
  const browserNoAcceptErrRes = await invoke(handler, {
    method: 'POST',
    url: '/api/waitlist-unsubscribe',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: `token=${encodeURIComponent(token)}tamper`,
  });
  assert.equal(browserNoAcceptErrRes.statusCode, 400);
  assert.match(browserNoAcceptErrRes.headers['content-type'], /^text\/html/);
  assert.match(browserNoAcceptErrRes.bodyText, /Invalid link/);

  assert.equal(patches.length, 2);
  assert.equal(
    patches[0].url,
    'https://api.resend.com/audiences/aud_123/contacts/alice%40example.com',
  );
  assert.equal(patches[0].method, 'PATCH');
  assert.deepEqual(patches[0].body, { unsubscribed: true });

  const badRes = await invoke(handler, {
    method: 'POST',
    url: `/api/waitlist-unsubscribe?token=${encodeURIComponent(token)}tamper`,
  });
  assert.equal(badRes.statusCode, 400);
  assert.equal(badRes.json().error.code, 'invalid_token');

  const expiredHandler = createUnsubscribeHandler({
    env: BASE_ENV,
    now: () => nowMs + 401 * 86400 * 1000,
    fetch: async () => ({ ok: true, status: 200 }),
  });
  const expiredRes = await invoke(expiredHandler, {
    method: 'POST',
    url: `/api/waitlist-unsubscribe?token=${encodeURIComponent(token)}`,
  });
  assert.equal(expiredRes.statusCode, 400);
});
