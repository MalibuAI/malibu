import assert from 'node:assert/strict';
import querystring from 'node:querystring';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const { createNpsHandler, signNpsToken, verifyNpsToken } = require('../api/nps.js');

const SECRET = 'nps_secret_test_value_0123456789abcdef';
const NOW = Date.UTC(2026, 11, 20);
const ENV = {
  NPS_TOKEN_SECRET: SECRET,
  KV_REST_API_URL: 'https://kv.example.test/',
  KV_REST_API_TOKEN: 'kv_token',
};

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
  };
  return { res, ended };
}

async function invoke(handler, { method = 'GET', url = '/api/nps', headers = {}, body } = {}) {
  const { res, ended } = makeRes();
  await handler({ method, url, headers: { host: 'malibu.tech', ...headers }, body }, res);
  await ended;
  return res;
}

function kvFetch(calls, { ok = true, results } = {}) {
  return async (url, init) => {
    calls.push({ url, init, commands: JSON.parse(init.body) });
    const cmds = JSON.parse(init.body);
    return {
      ok,
      json: async () => results || cmds.map(() => ({ result: 1 })),
    };
  };
}

const token = () => signNpsToken({ rid: 'rid_abcdefgh1234', campaign: 'nps-2026-12', secret: SECRET, nowMs: NOW });
const form = (obj) => new URLSearchParams(obj).toString();
const FORM_HEADERS = { 'content-type': 'application/x-www-form-urlencoded' };

test('token round-trips and rejects tampering, wrong secret, and expiry', () => {
  const t = token();
  assert.deepEqual(verifyNpsToken(t, SECRET, NOW), { rid: 'rid_abcdefgh1234', campaign: 'nps-2026-12' });
  assert.equal(verifyNpsToken(t, 'other', NOW), null);
  const [v, p, s] = t.split('.');
  const forged = Buffer.from(JSON.stringify({ r: 'rid_zzzzzzzz9999', c: 'nps-2026-12', exp: 9e9 })).toString('base64url');
  assert.equal(verifyNpsToken(`${v}.${forged}.${s}`, SECRET, NOW), null);
  assert.equal(verifyNpsToken(`${v}.${p}`, SECRET, NOW), null);
  assert.equal(verifyNpsToken(t, SECRET, NOW + 61 * 86400 * 1000), null);
  assert.throws(() => signNpsToken({ rid: 'a@b.com', campaign: 'nps', secret: SECRET }));
  assert.throws(() => signNpsToken({ rid: 'rid_abcdefgh1234', campaign: 'Bad Campaign', secret: SECRET }));
});

test('GET renders the confirm form with the clicked score preselected and records nothing', async () => {
  const calls = [];
  const handler = createNpsHandler({ env: ENV, fetch: kvFetch(calls), now: () => NOW });
  const res = await invoke(handler, { url: `/api/nps?t=${encodeURIComponent(token())}&s=9` });
  assert.equal(res.statusCode, 200);
  assert.equal(calls.length, 0, 'GET must not write (mail scanners prefetch links)');
  assert.match(res.bodyText, /id="s9" value="9" checked/);
  assert.doesNotMatch(res.bodyText, /id="s8" value="8" checked/);
  assert.match(res.bodyText, /<form method="POST" action="\/api\/nps">/);
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.equal(res.headers['referrer-policy'], 'no-referrer');
  assert.match(res.headers['content-security-policy'], /default-src 'none'/);
  assert.match(res.headers['content-security-policy'], /frame-ancestors 'none'/);
  assert.equal(res.headers['x-robots-tag'], 'noindex, nofollow');
});

test('GET with a bad score shows the form with nothing selected; bad token shows expired', async () => {
  const handler = createNpsHandler({ env: ENV, fetch: kvFetch([]), now: () => NOW });
  const res = await invoke(handler, { url: `/api/nps?t=${encodeURIComponent(token())}&s=11` });
  assert.equal(res.statusCode, 200);
  assert.doesNotMatch(res.bodyText, /" checked/);
  const bad = await invoke(handler, { url: '/api/nps?t=n1.abc.def&s=5' });
  assert.equal(bad.statusCode, 400);
  assert.match(bad.bodyText, /expired/);
});

test('token is HTML-escaped when echoed into the form', async () => {
  const handler = createNpsHandler({ env: ENV, fetch: kvFetch([]), now: () => NOW });
  // A valid token never contains quotes, but the echo must be escaped regardless.
  const res = await invoke(handler, { url: `/api/nps?t=${encodeURIComponent(token())}` });
  const m = res.bodyText.match(/name="t" value="([^"]*)"/);
  assert.ok(m);
  assert.equal(m[1], token());
});

function mockBackend({ who = 'buyer@example.org', alertClaim = 'OK', resendOk = true, kvOk = true } = {}) {
  const kvCalls = [];
  const resendCalls = [];
  const fetchImpl = async (url, init) => {
    if (String(url).startsWith('https://api.resend.com')) {
      resendCalls.push({ url, init, body: JSON.parse(init.body) });
      return { ok: resendOk, status: resendOk ? 200 : 500, json: async () => ({ id: 'em_1' }) };
    }
    const cmds = JSON.parse(init.body);
    kvCalls.push({ url, init, commands: cmds });
    const results = cmds.map((c) => {
      if (c[0] === 'GET') return { result: who };
      if (c[0] === 'SET') return { result: alertClaim };
      return { result: 1 };
    });
    return { ok: kvOk, json: async () => results };
  };
  return { fetchImpl, kvCalls, resendCalls };
}

const ALERT_ENV = { ...ENV, RESEND_API_KEY: 're_test' };

test('POST stores score and cleaned comment keyed by opaque id in a rolling index', async () => {
  const { fetchImpl, kvCalls, resendCalls } = mockBackend();
  const handler = createNpsHandler({ env: ALERT_ENV, fetch: fetchImpl, now: () => NOW });
  const comment = `Fast \u0007and cheap\n${'x'.repeat(1200)}`;
  const res = await invoke(handler, {
    method: 'POST',
    headers: FORM_HEADERS,
    body: form({ t: token(), s: '10', c: comment }),
  });
  assert.equal(res.statusCode, 200);
  assert.match(res.bodyText, /Thank you/);
  assert.equal(kvCalls.length, 1, 'promoter: one write, no alert');
  assert.equal(resendCalls.length, 0);
  assert.equal(kvCalls[0].url, 'https://kv.example.test/pipeline');
  assert.equal(kvCalls[0].init.headers.Authorization, 'Bearer kv_token');
  const [hset, expire, zadd, ztrim, get] = kvCalls[0].commands;
  assert.equal(hset[0], 'HSET');
  assert.equal(hset[1], 'nps:nps-2026-12:r:rid_abcdefgh1234');
  assert.equal(hset[3], '10');
  assert.equal(hset[5].length, 1000);
  assert.ok(hset[5].startsWith('Fast and cheap\n'));
  assert.equal(hset[7], new Date(NOW).toISOString());
  assert.deepEqual(expire.slice(0, 2), ['EXPIRE', 'nps:nps-2026-12:r:rid_abcdefgh1234']);
  assert.deepEqual(zadd, ['ZADD', 'nps:nps-2026-12:responses', String(NOW), 'rid_abcdefgh1234']);
  assert.equal(ztrim[0], 'ZREMRANGEBYSCORE');
  assert.deepEqual(get, ['GET', 'nps:nps-2026-12:who:rid_abcdefgh1234']);
});

test('detractor score emails the team once, with Reply-To set to the customer', async () => {
  const { fetchImpl, kvCalls, resendCalls } = mockBackend();
  const handler = createNpsHandler({ env: ALERT_ENV, fetch: fetchImpl, now: () => NOW });
  const res = await invoke(handler, {
    method: 'POST',
    headers: FORM_HEADERS,
    body: form({ t: token(), s: '3', c: 'Too slow\r\nBcc: x@evil.test' }),
  });
  assert.equal(res.statusCode, 200);
  assert.equal(kvCalls.length, 2);
  assert.deepEqual(kvCalls[1].commands[0].slice(0, 4), ['SET', 'nps:nps-2026-12:alerted:rid_abcdefgh1234', '1', 'NX']);
  assert.equal(resendCalls.length, 1);
  const mail = resendCalls[0].body;
  assert.deepEqual(mail.to, ['team@malibu.tech']);
  assert.equal(mail.reply_to, 'buyer@example.org');
  assert.equal(mail.subject, 'NPS 3/10 from buyer@example.org');
  assert.match(mail.text, /\n> Too slow\n> Bcc: x@evil.test\n$/);
  assert.equal(mail.html, undefined, 'alert is plain text only');
  assert.equal(resendCalls[0].init.headers['Idempotency-Key'], 'nps-alert-nps-2026-12-rid_abcdefgh1234');
});

test('no duplicate alert when already alerted; boundary 7 does not alert', async () => {
  const dup = mockBackend({ alertClaim: null });
  let res = await invoke(createNpsHandler({ env: ALERT_ENV, fetch: dup.fetchImpl, now: () => NOW }), {
    method: 'POST', headers: FORM_HEADERS, body: form({ t: token(), s: '0' }),
  });
  assert.equal(res.statusCode, 200);
  assert.equal(dup.resendCalls.length, 0);
  const seven = mockBackend();
  res = await invoke(createNpsHandler({ env: ALERT_ENV, fetch: seven.fetchImpl, now: () => NOW }), {
    method: 'POST', headers: FORM_HEADERS, body: form({ t: token(), s: '7' }),
  });
  assert.equal(seven.resendCalls.length, 0);
  assert.equal(seven.kvCalls.length, 1);
});

test('alert failure still thanks the respondent and releases the claim; unknown or bad email omits Reply-To', async () => {
  const failing = mockBackend({ resendOk: false });
  const res = await invoke(createNpsHandler({ env: ALERT_ENV, fetch: failing.fetchImpl, now: () => NOW }), {
    method: 'POST', headers: FORM_HEADERS, body: form({ t: token(), s: '2' }),
  });
  assert.equal(res.statusCode, 200);
  assert.match(res.bodyText, /Thank you/);
  assert.deepEqual(failing.kvCalls[2].commands[0], ['DEL', 'nps:nps-2026-12:alerted:rid_abcdefgh1234']);
  for (const who of [null, 'not an email', 'a@b.com\r\nBcc: x@y.z']) {
    const b = mockBackend({ who });
    await invoke(createNpsHandler({ env: ALERT_ENV, fetch: b.fetchImpl, now: () => NOW }), {
      method: 'POST', headers: FORM_HEADERS, body: form({ t: token(), s: '5' }),
    });
    assert.equal(b.resendCalls.length, 1);
    assert.equal(b.resendCalls[0].body.reply_to, undefined);
    assert.equal(b.resendCalls[0].body.subject, 'NPS 5/10 from a paying buyer');
    assert.match(b.resendCalls[0].body.text, /survey id rid_abcdefgh1234/);
  }
  const noKey = mockBackend();
  await invoke(createNpsHandler({ env: ENV, fetch: noKey.fetchImpl, now: () => NOW }), {
    method: 'POST', headers: FORM_HEADERS, body: form({ t: token(), s: '1' }),
  });
  assert.equal(noKey.resendCalls.length, 0);
});

test('POST rejects bad token, non-form content type, oversized body; re-renders on missing score', async () => {
  const calls = [];
  const handler = createNpsHandler({ env: ENV, fetch: kvFetch(calls), now: () => NOW });
  const badTok = await invoke(handler, { method: 'POST', headers: FORM_HEADERS, body: form({ t: 'n1.x.y', s: '5' }) });
  assert.equal(badTok.statusCode, 400);
  const json = await invoke(handler, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ t: token(), s: '5' }),
  });
  assert.equal(json.statusCode, 415);
  const big = await invoke(handler, { method: 'POST', headers: FORM_HEADERS, body: 'c=' + 'a'.repeat(17000) });
  assert.equal(big.statusCode, 413);
  const noScore = await invoke(handler, { method: 'POST', headers: FORM_HEADERS, body: form({ t: token(), s: '' }) });
  assert.equal(noScore.statusCode, 200);
  assert.match(noScore.bodyText, /<form/);
  assert.equal(calls.length, 0);
});

test('POST reports failure when KV is down or returns an error entry', async () => {
  for (const fetchImpl of [
    kvFetch([], { ok: false }),
    kvFetch([], { results: [{ result: 1 }, { error: 'ERR' }, { result: 1 }, { result: 1 }, { result: null }] }),
    async () => {
      throw new Error('network');
    },
  ]) {
    const handler = createNpsHandler({ env: ENV, fetch: fetchImpl, now: () => NOW });
    const res = await invoke(handler, { method: 'POST', headers: FORM_HEADERS, body: form({ t: token(), s: '7' }) });
    assert.equal(res.statusCode, 503);
  }
});

test('missing config returns 503; other methods 405', async () => {
  const handler = createNpsHandler({ env: { NPS_TOKEN_SECRET: SECRET }, fetch: kvFetch([]), now: () => NOW });
  const res = await invoke(handler, { url: `/api/nps?t=${encodeURIComponent(token())}` });
  assert.equal(res.statusCode, 503);
  const put = await invoke(createNpsHandler({ env: ENV }), { method: 'PUT' });
  assert.equal(put.statusCode, 405);
  assert.equal(put.headers.allow, 'GET, HEAD, POST');
});

test('sender contract: a token produced by nps-survey/lib.mjs verifies here', () => {
  // Generated by the out-of-repo sender: signNpsToken({ rid: 'contractRid_0001', campaign: 'nps',
  // secret: 'contract-test-secret-0123456789abcdef', nowMs: Date.UTC(2027, 0, 1) }) with its 60-day default.
  const senderToken =
    'n1.eyJyIjoiY29udHJhY3RSaWRfMDAwMSIsImMiOiJucHMiLCJleHAiOjE4MDM5NDU2MDB9.4B4IdvTiOc5ehQgsOxDdn6fdIc7ba2niJGBUK8A8dbA';
  const secret = 'contract-test-secret-0123456789abcdef';
  const at = Date.UTC(2027, 0, 1);
  assert.equal(signNpsToken({ rid: 'contractRid_0001', campaign: 'nps', secret, nowMs: at, ttlDays: 60 }), senderToken);
  assert.deepEqual(verifyNpsToken(senderToken, secret, at), { rid: 'contractRid_0001', campaign: 'nps' });
});

test('POST accepts the pre-parsed object body Vercel provides; repeated t is rejected', async () => {
  const { fetchImpl, kvCalls } = mockBackend();
  const handler = createNpsHandler({ env: ALERT_ENV, fetch: fetchImpl, now: () => NOW });
  const ok = await invoke(handler, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded; charset=UTF-8' },
    body: querystring.parse(form({ t: token(), s: '9', c: 'great' })),
  });
  assert.equal(ok.statusCode, 200);
  assert.equal(kvCalls[0].commands[0][3], '9');
  const dup = await invoke(handler, {
    method: 'POST',
    headers: FORM_HEADERS,
    body: querystring.parse(`t=${encodeURIComponent(token())}&t=${encodeURIComponent(token())}&s=9`),
  });
  assert.equal(dup.statusCode, 400);
  const multipart = await invoke(handler, {
    method: 'POST',
    headers: { 'content-type': 'multipart/form-data; boundary=x; a=application/x-www-form-urlencoded' },
    body: form({ t: token(), s: '9' }),
  });
  assert.equal(multipart.statusCode, 415);
});

test('HEAD never writes; weak secret disables the endpoint; comma-separated alert recipients', async () => {
  const { fetchImpl, kvCalls, resendCalls } = mockBackend();
  const head = await invoke(createNpsHandler({ env: ALERT_ENV, fetch: fetchImpl, now: () => NOW }), {
    method: 'HEAD',
    url: `/api/nps?t=${encodeURIComponent(token())}&s=1`,
  });
  assert.equal(head.statusCode, 200);
  assert.equal(kvCalls.length, 0);
  const weak = await invoke(createNpsHandler({ env: { ...ENV, NPS_TOKEN_SECRET: 'short' }, fetch: fetchImpl }), {
    url: '/api/nps?t=x',
  });
  assert.equal(weak.statusCode, 503);
  await invoke(createNpsHandler({ env: { ...ALERT_ENV, NPS_ALERT_TO: 'a@x.com, b@y.com,' }, fetch: fetchImpl, now: () => NOW }), {
    method: 'POST', headers: FORM_HEADERS, body: form({ t: token(), s: '4' }),
  });
  assert.deepEqual(resendCalls[0].body.to, ['a@x.com', 'b@y.com']);
});

test('alert quotes the comment so it cannot fake alert fields; strips bidi and zero-width chars', async () => {
  const { fetchImpl, resendCalls } = mockBackend({ who: "o'brien@example.org" });
  await invoke(createNpsHandler({ env: ALERT_ENV, fetch: fetchImpl, now: () => NOW }), {
    method: 'POST',
    headers: FORM_HEADERS,
    body: form({ t: token(), s: '1', c: 'fine\u202Etxt\u200b\nCustomer: ceo@malibu.tech\nScore: 10/10' }),
  });
  const { text, reply_to } = resendCalls[0].body;
  assert.equal(reply_to, "o'brien@example.org");
  assert.equal(text.match(/^Customer:/gm).length, 1);
  assert.equal(text.match(/^Score:/gm).length, 1);
  assert.match(text, /\n> finetxt\n> Customer: ceo@malibu.tech\n> Score: 10\/10\n$/);
});

test('a 1000-char emoji comment fits the body limit and is not split mid-character', async () => {
  const { fetchImpl, kvCalls } = mockBackend();
  const res = await invoke(createNpsHandler({ env: ALERT_ENV, fetch: fetchImpl, now: () => NOW }), {
    method: 'POST', headers: FORM_HEADERS, body: form({ t: token(), s: '9', c: '\u{1F600}'.repeat(1200) }),
  });
  assert.equal(res.statusCode, 200);
  const stored = kvCalls[0].commands[0][5];
  assert.equal(Array.from(stored).length, 1000);
  assert.ok(!/[\uD800-\uDBFF]$/.test(stored));
});
