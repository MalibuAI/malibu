import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { createWaitlistHandler } = require('../api/waitlist.js');
const { createUnsubscribeHandler } = require('../api/waitlist-unsubscribe.js');
const { resolvePublicBaseURL, signUnsubscribeToken, verifyUnsubscribeToken } = require('../api/_waitlist-shared.js');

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

  for (const spamAddr of ['spam@mailinator.com', 'spam@sub.mailinator.com', 'alias@inbox.yopmail.com']) {
    const throwaway = await invoke(handler, {
      headers: { origin: 'https://malibu.tech' },
      body: { email: spamAddr, campaign: 'unlimited-pilot' },
    });
    assert.equal(throwaway.statusCode, 400);
    assert.equal(throwaway.json().error.code, 'email_not_accepted');
  }

  // Streaming >4 KB payload pauses without destroying socket so 413 reaches the client.
  const streamReq = new EventEmitter();
  streamReq.method = 'POST';
  streamReq.url = '/api/waitlist';
  streamReq.headers = { host: 'malibu.tech', origin: 'https://malibu.tech', 'x-real-ip': '198.51.100.10' };
  streamReq.socket = { remoteAddress: '198.51.100.10' };
  let paused = false;
  let destroyed = false;
  streamReq.pause = () => {
    paused = true;
  };
  streamReq.destroy = () => {
    destroyed = true;
  };
  const { res: streamRes, ended: streamEnded } = makeRes();
  const streamDone = handler(streamReq, streamRes);
  streamReq.emit('data', Buffer.from('{"email":"a@example.com","pad":"' + 'x'.repeat(5000)));
  streamReq.emit('data', Buffer.from('trailing"}'));
  streamReq.emit('end');
  await streamDone;
  await streamEnded;
  assert.equal(streamRes.statusCode, 413);
  assert.equal(streamRes.json().error.code, 'payload_too_large');
  assert.equal(paused, true);
  assert.equal(destroyed, false);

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

test('waitlist stores contact, sends confirmation email with List-Unsubscribe + Idempotency-Key, and rolls back contact on email failure', async () => {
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
  assert.equal(calls[0].method, 'GET');

  assert.equal(calls[1].url, 'https://api.resend.com/audiences/aud_123/contacts');
  assert.equal(calls[1].method, 'POST');
  assert.deepEqual(calls[1].body, {
    email: 'alice+test@example.com',
    first_name: 'other',
    last_name: 'unlimited-pilot',
    unsubscribed: false,
  });

  const mailCall = calls[2];
  assert.equal(mailCall.url, 'https://api.resend.com/emails');
  assert.equal(mailCall.method, 'POST');
  assert.match(mailCall.headers['Idempotency-Key'], /^waitlist-unlimited-pilot-[0-9a-f]{24}$/);
  assert.deepEqual(mailCall.body.to, ['alice+test@example.com']);
  const unsubHeader = mailCall.body.headers['List-Unsubscribe'];
  assert.match(unsubHeader, /^<https:\/\/malibu\.tech\/api\/waitlist-unsubscribe\?token=v1\..+>$/);
  assert.equal(mailCall.body.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');

  const token = new URL(unsubHeader.slice(1, -1)).searchParams.get('token');
  const verified = verifyUnsubscribeToken(token, BASE_ENV.WAITLIST_UNSUBSCRIBE_SECRET, 1_765_000_000_000);
  assert.deepEqual(verified, { email: 'alice+test@example.com', campaign: 'unlimited-pilot' });

  // WAITLIST_PUBLIC_URL rejects non-origin paths/queries/quotes and non-HTTPS schemes,
  // falling back cleanly to https://malibu.tech while accepting valid HTTPS origins.
  assert.equal(resolvePublicBaseURL({}, { WAITLIST_PUBLIC_URL: 'https://malibu.tech/?a=1&b="2"' }), 'https://malibu.tech');
  assert.equal(resolvePublicBaseURL({}, { WAITLIST_PUBLIC_URL: 'http://evil.example' }), 'https://malibu.tech');
  assert.equal(resolvePublicBaseURL({}, { WAITLIST_PUBLIC_URL: 'https://custom.malibu.tech/' }), 'https://custom.malibu.tech');

  // Email failure returns 503 and rolls back the just-created contact via DELETE.
  const failCalls = [];
  const failingMail = createWaitlistHandler({
    env: BASE_ENV,
    fetch: async (url, init) => {
      failCalls.push({ url, method: init.method });
      if (init.method === 'GET') return { ok: false, status: 404 };
      if (url.endsWith('/contacts') && init.method === 'POST') return { ok: true, status: 201 };
      if (url.endsWith('/emails')) return { ok: false, status: 502 };
      if (init.method === 'DELETE') return { ok: true, status: 200 };
      throw new Error('unexpected request');
    },
  });
  const failRes = await invoke(failingMail, {
    headers: { origin: 'https://malibu.tech' },
    body: { email: 'retry@example.com', campaign: 'unlimited-pilot' },
  });
  assert.equal(failRes.statusCode, 503);
  assert.equal(failRes.json().error.code, 'waitlist_unavailable');
  assert.equal(failCalls.length, 4);
  assert.equal(failCalls[3].method, 'DELETE');
  assert.equal(failCalls[3].url, 'https://api.resend.com/audiences/aud_123/contacts/retry%40example.com');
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

  // Durable KV REST pipeline shares limits across independent cold-started instances
  // and sets TTL only once at creation (repeat increments never refresh the window).
  const kvStore = new Map();
  const kvTTLs = new Map();
  const kvSetLog = [];
  function runKvPipeline(bodyText) {
    const cmds = JSON.parse(bodyText);
    const out = [];
    for (const cmd of cmds) {
      const op = cmd[0];
      const key = cmd[1];
      if (op === 'SET') {
        const val = cmd[2];
        const exIdx = cmd.indexOf('EX');
        const ttl = exIdx >= 0 ? Number(cmd[exIdx + 1]) : null;
        const nx = cmd.includes('NX');
        if (nx && kvStore.has(key)) {
          out.push({ result: null });
        } else {
          kvStore.set(key, val);
          if (ttl !== null) kvTTLs.set(key, ttl);
          kvSetLog.push({ key, val, ttl, nx });
          out.push({ result: 'OK' });
        }
      } else if (op === 'INCR') {
        const next = Number(kvStore.get(key) || 0) + 1;
        kvStore.set(key, String(next));
        out.push({ result: next });
      } else if (op === 'GET') {
        out.push({ result: kvStore.has(key) ? kvStore.get(key) : null });
      } else if (op === 'DEL') {
        kvStore.delete(key);
        kvTTLs.delete(key);
        out.push({ result: 1 });
      } else if (op === 'EVAL') {
        const evalKey = cmd[3];
        const cur = Number(kvStore.get(evalKey));
        if (Number.isFinite(cur) && cur > 0) {
          const next = cur - 1;
          kvStore.set(evalKey, String(next));
          out.push({ result: next });
        } else {
          out.push({ result: 0 });
        }
      }
    }
    return { ok: true, status: 200, json: async () => out };
  }

  const sharedFetch = async (url, init) => {
    if (url.startsWith('https://kv.example/pipeline')) {
      return runKvPipeline(init.body);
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
  const rlCreates = kvSetLog.filter((entry) => entry.key.startsWith('waitlist:rl:'));
  assert.equal(rlCreates.length, 1);
  assert.equal(rlCreates[0].nx, true);
  assert.equal(rlCreates[0].ttl, 7200);

  const freshInst = createWaitlistHandler({ env: kvEnv, now: () => 1_765_000_000_000, fetch: sharedFetch });
  const kvBlocked = await invoke(freshInst, {
    headers: { 'x-vercel-forwarded-for': '203.0.113.88' },
    body: { email: 'kv5@example.com', campaign: 'unlimited-pilot' },
  });
  assert.equal(kvBlocked.statusCode, 429);
  assert.equal(kvBlocked.json().error.code, 'waitlist_rate_limited');

  // 2-phase per-email KV claim + safe atomic daily cap:
  // - claims `pending` with short 120s NX TTL before POST /emails, upgrades to `sent` (30d) only after mailRes.ok
  // - deletes `pending` if POST /emails fails so retry sends mail
  // - blocks concurrent `pending` requests cleanly (503) without duplicate sends
  // - releases daily slot cleanly via safe EVAL decrement without touching expired keys
  // - retry after failed POST /contacts skips /emails without resetting the 30d TTL
  // - forces https://malibu.tech for unsubscribe links in production and stops all Resend calls when capped
  const nowMs = 1_765_000_000_000;
  const dayKey = `waitlist:day:${new Date(nowMs).toISOString().slice(0, 10)}`;
  const dayEnv = { ...kvEnv, WAITLIST_GLOBAL_DAILY_CAP: '3' };
  let failEmailNext = false;
  let failCreateNext = false;
  let existingLookupNext = false;
  let concurrentOverlapOnce = false;
  const resendRequests = [];
  const dayFetch = async (url, init) => {
    if (url.startsWith('https://kv.example/pipeline')) {
      return runKvPipeline(init.body);
    }
    resendRequests.push({
      url,
      method: (init && init.method) || 'GET',
      body: init && init.body ? JSON.parse(init.body) : null,
    });
    if (url.endsWith('/emails')) {
      if (concurrentOverlapOnce) {
        concurrentOverlapOnce = false;
        const overlapRes = await invoke(createWaitlistHandler({ env: dayEnv, now: () => nowMs, fetch: dayFetch }), {
          headers: { 'x-vercel-forwarded-for': '203.0.113.105' },
          body: { email: 'failcreate@example.com', campaign: 'unlimited-pilot' },
        });
        assert.equal(overlapRes.statusCode, 503);
      }
      if (failEmailNext) return { ok: false, status: 502 };
      return { ok: true, status: 200 };
    }
    if (url.endsWith('/contacts') && init && init.method === 'POST') {
      if (failCreateNext) return { ok: false, status: 502 };
      return { ok: true, status: 201 };
    }
    if (init && init.method === 'DELETE') {
      return { ok: true, status: 200 };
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
  assert.equal(Number(kvStore.get(dayKey) || 0), 0);
  existingLookupNext = false;

  // Failed POST /contacts never calls POST /emails, deletes `pending`, and releases daily slot.
  failCreateNext = true;
  const emailsBeforeFailCreate = resendRequests.filter((r) => r.url.endsWith('/emails')).length;
  const failedCreateRes = await invoke(createWaitlistHandler({ env: dayEnv, now: () => nowMs, fetch: dayFetch }), {
    headers: { 'x-vercel-forwarded-for': '203.0.113.108' },
    body: { email: 'failcreate@example.com', campaign: 'unlimited-pilot' },
  });
  assert.equal(failedCreateRes.statusCode, 503);
  assert.equal(Number(kvStore.get(dayKey) || 0), 0);
  assert.equal(resendRequests.filter((r) => r.url.endsWith('/emails')).length, emailsBeforeFailCreate);
  failCreateNext = false;

  // Failed POST /emails rolls back via DELETE /contacts/{email}, deletes `pending`, and releases daily slot;
  // overlapping concurrent `pending` request gets 503 without double-sending; retry then succeeds cleanly.
  failEmailNext = true;
  concurrentOverlapOnce = true;
  const failedEmailRes = await invoke(createWaitlistHandler({ env: dayEnv, now: () => nowMs, fetch: dayFetch }), {
    headers: { 'x-vercel-forwarded-for': '203.0.113.99' },
    body: { email: 'failcreate@example.com', campaign: 'unlimited-pilot' },
  });
  assert.equal(failedEmailRes.statusCode, 503);
  assert.equal(failedEmailRes.json().error.code, 'waitlist_unavailable');
  assert.equal(Number(kvStore.get(dayKey) || 0), 0);
  assert.ok(resendRequests.some((r) => r.method === 'DELETE' && r.url.endsWith('/contacts/failcreate%40example.com')));
  failEmailNext = false;

  const retryMailRes = await invoke(createWaitlistHandler({ env: dayEnv, now: () => nowMs, fetch: dayFetch }), {
    headers: { 'x-vercel-forwarded-for': '203.0.113.100' },
    body: { email: 'failcreate@example.com', campaign: 'unlimited-pilot' },
  });
  assert.equal(retryMailRes.statusCode, 202);
  assert.equal(Number(kvStore.get(dayKey)), 1);

  // Deleted/re-added contact within 30d (`sent` key present) stores contact without re-sending email or resetting TTL.
  const sentHash = crypto.createHash('sha256').update('unlimited-pilot:deleted@example.com').digest('hex').slice(0, 24);
  kvStore.set(`waitlist:em:${sentHash}`, 'sent');
  kvTTLs.set(`waitlist:em:${sentHash}`, 12345);
  const setLogBeforeSent = kvSetLog.length;
  const emailsBeforeSentSkip = resendRequests.filter((r) => r.url.endsWith('/emails')).length;
  const sentSkipRes = await invoke(createWaitlistHandler({ env: dayEnv, now: () => nowMs, fetch: dayFetch }), {
    headers: { 'x-vercel-forwarded-for': '203.0.113.107' },
    body: { email: 'deleted@example.com', campaign: 'unlimited-pilot' },
  });
  assert.equal(sentSkipRes.statusCode, 202);
  assert.equal(Number(kvStore.get(dayKey)), 2);
  assert.equal(kvTTLs.get(`waitlist:em:${sentHash}`), 12345);
  assert.equal(resendRequests.filter((r) => r.url.endsWith('/emails')).length, emailsBeforeSentSkip);
  assert.equal(kvSetLog.slice(setLogBeforeSent).filter((e) => e.key.startsWith('waitlist:em:')).length, 0);

  // Verify vercel.json does not shadow or rewrite /api/waitlist routes.
  const vercelCfg = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const shadowingRules = [...(vercelCfg.rewrites || []), ...(vercelCfg.redirects || [])].filter((r) =>
    /^\/api\/waitlist/.test(r.source || ''),
  );
  assert.deepEqual(shadowingRules, []);

  const previewOriginRes = await invoke(createWaitlistHandler({ env: dayEnv, now: () => nowMs, fetch: dayFetch }), {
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
  assert.equal(Number(kvStore.get(dayKey)), 3);
  const resendCallsBeforeCap = resendRequests.length;

  const dayCapInst = createWaitlistHandler({ env: dayEnv, now: () => nowMs, fetch: dayFetch });
  const dayCapBlocked = await invoke(dayCapInst, {
    headers: { 'x-vercel-forwarded-for': '203.0.113.109' },
    body: { email: 'day2@example.com', campaign: 'unlimited-pilot' },
  });
  assert.equal(dayCapBlocked.statusCode, 503);
  assert.equal(dayCapBlocked.json().error.code, 'waitlist_unavailable');
  assert.equal(Number(kvStore.get(dayKey)), 3);
  assert.equal(resendRequests.length, resendCallsBeforeCap);

  // Production rejects localhost origins even though previews allow them.
  const prodLocalhost = await invoke(dayCapInst, {
    headers: { origin: 'http://localhost:5173', 'x-vercel-forwarded-for': '203.0.113.111' },
    body: { email: 'local@example.com', campaign: 'unlimited-pilot' },
  });
  assert.equal(prodLocalhost.statusCode, 403);
  assert.equal(prodLocalhost.json().error.code, 'forbidden_origin');

  // Production fails closed without KV unconditionally (even if WAITLIST_RATE_LIMIT_MODE=vercel_waf).
  for (const extra of [{}, { WAITLIST_RATE_LIMIT_MODE: 'memory' }, { WAITLIST_RATE_LIMIT_MODE: 'vercel_waf' }]) {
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

  // GET renders an explicit POST form with hidden token, strict CSP + no-referrer, and zero Resend PATCH calls.
  const getRes = await invoke(handler, {
    method: 'GET',
    url: `/api/waitlist-unsubscribe?token=${encodeURIComponent(token)}`,
  });
  assert.equal(getRes.statusCode, 200);
  assert.equal(getRes.headers['referrer-policy'], 'no-referrer');
  assert.match(getRes.headers['content-security-policy'], /form-action 'self'/);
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

  // Unknown Resend contact (404 on PATCH) still resolves idempotently with 200.
  const notFoundHandler = createUnsubscribeHandler({
    env: BASE_ENV,
    now: () => nowMs + 60_000,
    fetch: async () => ({ ok: false, status: 404 }),
  });
  const notFoundRes = await invoke(notFoundHandler, {
    method: 'POST',
    url: `/api/waitlist-unsubscribe?token=${encodeURIComponent(token)}`,
  });
  assert.equal(notFoundRes.statusCode, 200);
  assert.deepEqual(notFoundRes.json(), { status: 'unsubscribed' });
});

test('waitlist confirmation email describes the launched plan, not a pilot', async () => {
  const src = fs.readFileSync(new URL('../api/waitlist.js', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('function buildConfirmationEmail'), src.indexOf('function createWaitlistHandler'));
  assert.doesNotMatch(fn, /pilot|as soon as your seat is ready/i);
  assert.match(fn, /\$29\/month flat on DeepSeek V4\.1 Flash 1214/);
  assert.match(fn, /signup order when one opens/);
});

test('/pilot stays live as the Unlimited waitlist and matches the launched plan', () => {
  const vercel = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.equal(vercel.redirects.some((r) => r.source === '/pilot' || r.source === '/pilot/'), false, '/pilot must not redirect');
  const vite = fs.readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8');
  assert.match(vite, /pilot: resolve\(__dirname, 'pilot\/index\.html'\)/);
  const pilotHTML = fs.readFileSync(new URL('../pilot/index.html', import.meta.url), 'utf8');
  assert.match(pilotHTML, /<form id="waitlist"/);
  assert.match(pilotHTML, /const WAITLIST_ENDPOINT = '\/api\/waitlist'/);
  assert.match(pilotHTML, /campaign: 'unlimited-pilot'/);
  for (const fact of ['$29', 'DeepSeek V4.1 Flash 1214', 'slower lane']) {
    assert.ok(pilotHTML.includes(fact), `pilot/index.html missing ${fact}`);
  }
  assert.doesNotMatch(pilotHTML, /planned|\$25|15M \/ 24h|00:00 UTC|0\.042|\b8M\b|output-equivalent|rolling 24/i);
  const plansHTML = fs.readFileSync(new URL('../plans/index.html', import.meta.url), 'utf8');
  for (const planFact of ['$29', 'DeepSeek V4.1 Flash 1214', 'href="/unlimited/"']) {
    assert.ok(plansHTML.includes(planFact), `plans/index.html missing ${planFact}`);
  }
});
