import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const handler = require('../api/tee-collateral.js');

// A fake upstream: counts fetches per URL and answers 200 unless told otherwise.
let calls = [];
let failing = false;
globalThis.fetch = async (url) => {
  calls.push(String(url));
  if (failing) return new Response('no', { status: 503 });
  const headers = { 'TCB-Info-Issuer-Chain': 'chain', 'SGX-Enclave-Identity-Issuer-Chain': 'chain' };
  return new Response(new TextEncoder().encode(`body:${url}`), { status: 200, headers });
};

async function call(query, ip = '203.0.113.1') {
  const res = {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    end(b = '') { this.body = b; },
  };
  await handler({ method: 'GET', url: `/api/tee-collateral${query}`, headers: { 'x-real-ip': ip } }, res);
  return { ...res, json: res.body ? JSON.parse(res.body) : null };
}

const reset = () => {
  handler._resetForTests();
  calls = [];
  failing = false;
};

test('only source, fmspc, ca (and fresh for nvidia) are accepted, each once', async () => {
  reset();
  for (const q of ['?source=nvidia&x=1', '?source=nvidia&source=nvidia', '?source=nvidia&fmspc=00a06f000000',
    '?source=intel&fmspc=00a06f000000&ca=platform&fresh=1', '?source=intel&fmspc=00A06F000000&ca=platform',
    '?source=intel&fmspc=00a06f000000&ca=other', '?source=nvidia&fresh=yes', '?source=other', '', '?cb=123&source=nvidia']) {
    const r = await call(q);
    assert.equal(r.statusCode, 400, q);
    assert.equal(r.json.error, 'invalid_request', q);
  }
  assert.equal(calls.length, 0);
});

test('a valid query in another order is redirected to the canonical one', async () => {
  reset();
  const r = await call('?ca=platform&fmspc=00a06f000000&source=intel');
  assert.equal(r.statusCode, 308);
  assert.equal(r.headers.location, '/api/tee-collateral?source=intel&fmspc=00a06f000000&ca=platform');
  assert.equal((await call('?fresh=1&source=nvidia')).headers.location, '/api/tee-collateral?source=nvidia&fresh=1');
  // The Location path is fixed, whatever path the request came in on.
  const res = { headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end() {} };
  await handler({ method: 'GET', url: '//evil.example/x?fresh=1&source=nvidia', headers: {} }, res);
  assert.equal(res.statusCode, 308);
  assert.equal(res.headers.location, '/api/tee-collateral?source=nvidia&fresh=1');
  assert.equal(calls.length, 0);
});

test('platform-independent Intel pieces are fetched once across FMSPCs; TCB Info per FMSPC', async () => {
  reset();
  const a = await call('?source=intel&fmspc=00a06f000000&ca=platform');
  const b = await call('?source=intel&fmspc=00a06f000001&ca=platform');
  assert.equal(a.json.status, 'OK');
  assert.equal(b.json.status, 'OK');
  assert.equal(a.headers['cache-control'], 'public, max-age=300, s-maxage=3600');
  const count = (re) => calls.filter((u) => re.test(u)).length;
  assert.equal(count(/\/tcb\?fmspc=/), 2);
  assert.equal(count(/qe\/identity/), 1);
  assert.equal(count(/pckcrl\?ca=platform/), 1);
  assert.equal(count(/IntelSGXRootCA/), 1);
  assert.equal(Buffer.from(b.json.tcb_info_base64, 'base64').toString(), 'body:https://api.trustedservices.intel.com/tdx/certification/v4/tcb?fmspc=00a06f000001');
});

// A controllable clock for the cache windows.
const realNow = Date.now;
let clock = 0;
const useClock = (t = realNow()) => { clock = t; Date.now = () => clock; };
test.afterEach(() => { Date.now = realNow; });

test('fresh=1 refetches only a copy older than a minute and is never cached downstream', async () => {
  reset();
  useClock();
  await call('?source=nvidia');
  await call('?source=nvidia');
  assert.equal(calls.length, 2);
  const early = await call('?source=nvidia&fresh=1');
  assert.equal(early.json.status, 'OK');
  assert.equal(early.headers['cache-control'], 'no-store');
  assert.equal(calls.length, 2, 'a copy under a minute old is answered as is');
  clock += 61 * 1000;
  const f = await call('?source=nvidia&fresh=1');
  assert.equal(f.json.status, 'OK');
  assert.equal(calls.length, 4);
});

test('many fresh requests from many IPs share one upstream fetch per key per minute', async () => {
  reset();
  useClock();
  let release;
  const gate = new Promise((r) => { release = r; });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => { await gate; return realFetch(url); };
  try {
    const pending = [];
    for (let i = 0; i < 50; i++) pending.push(call('?source=nvidia&fresh=1', `203.0.113.${i + 10}`));
    release();
    const all = await Promise.all(pending);
    assert.ok(all.every((r) => r.json.status === 'OK'));
    assert.equal(calls.length, 2, 'one JWKS and one CRL fetch for 50 concurrent fresh requests');
    clock += 30 * 1000;
    for (let i = 0; i < 50; i++) await call('?source=nvidia&fresh=1', `198.51.100.${i + 10}`);
    assert.equal(calls.length, 2, 'later fresh requests within the minute are answered from the cache');
    clock += 31 * 1000;
    await Promise.all([1, 2, 3].map((i) => call('?source=nvidia&fresh=1', `192.0.2.${i}`)));
    assert.equal(calls.length, 4);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('a failed fresh fetch keeps serving the good cached copy and caches nothing', async () => {
  reset();
  useClock();
  const good = await call('?source=nvidia');
  assert.equal(good.json.status, 'OK');
  clock += 61 * 1000;
  failing = true;
  const f = await call('?source=nvidia&fresh=1');
  assert.equal(f.json.status, 'OK');
  assert.equal(f.json.jwks_base64, good.json.jwks_base64);
  assert.equal(f.headers['cache-control'], 'no-store');
  assert.equal(calls.length, 4);
  // The failure did not replace the good copy, and the next fresh request
  // within the minute does not reach upstream again.
  const after = await call('?source=nvidia');
  assert.equal(after.json.status, 'OK');
  assert.equal(after.headers['cache-control'], 'public, max-age=300, s-maxage=3600');
  await call('?source=nvidia&fresh=1');
  assert.equal(calls.length, 4);
});

test('a failed fresh fetch with no good copy answers UNAVAILABLE, not cached downstream', async () => {
  reset();
  useClock();
  failing = true;
  const f = await call('?source=nvidia&fresh=1');
  assert.equal(f.json.status, 'UNAVAILABLE');
  assert.equal(f.headers['cache-control'], 'no-store');
  assert.equal(calls.length, 2);
  // Within the minute another fresh request is an ordinary one: one more
  // fetch, whose failure is then cached briefly.
  await call('?source=nvidia&fresh=1');
  await call('?source=nvidia&fresh=1');
  assert.equal(calls.length, 4);
});

test('the cache is bounded and drops expired entries', async () => {
  reset();
  useClock();
  for (let i = 0; i < 600; i++) {
    const fmspc = i.toString(16).padStart(12, '0');
    await call(`?source=intel&fmspc=${fmspc}&ca=platform`, `203.0.113.${i % 200}`);
  }
  assert.ok(handler._cacheSizeForTests() <= 512, String(handler._cacheSizeForTests()));
  clock += 11 * 60 * 1000;
  await call('?source=nvidia');
  for (let i = 0; i < 520; i++) {
    await call(`?source=intel&fmspc=${(10000 + i).toString(16).padStart(12, '0')}&ca=processor`, `198.51.100.${i % 200}`);
  }
  assert.ok(handler._cacheSizeForTests() <= 512);
});

test('failures are cached briefly and answered UNAVAILABLE', async () => {
  reset();
  failing = true;
  const r = await call('?source=nvidia');
  assert.equal(r.statusCode, 200);
  assert.equal(r.json.status, 'UNAVAILABLE');
  assert.equal(r.headers['cache-control'], 'public, max-age=30, s-maxage=30');
  const n = calls.length;
  failing = false;
  assert.equal((await call('?source=nvidia')).json.status, 'UNAVAILABLE');
  assert.equal(calls.length, n);
});

test('each IP is rate limited', async () => {
  reset();
  let last;
  for (let i = 0; i < 31; i++) last = await call('?source=nvidia', '198.51.100.7');
  assert.equal(last.statusCode, 429);
  assert.equal(last.headers['retry-after'], '60');
  assert.equal((await call('?source=nvidia', '198.51.100.8')).statusCode, 200);
});

test('non-GET is refused', async () => {
  reset();
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(b) { this.body = b; } };
  await handler({ method: 'POST', url: '/api/tee-collateral?source=nvidia', headers: {} }, res);
  assert.equal(res.statusCode, 405);
});

test('a full rate-limit table drops the oldest windows, not every live limit', async () => {
  reset();
  useClock();
  const doc = (i) => `2001:db8::${i.toString(16)}`; // IPv6 documentation range
  for (let i = 0; i < 10000; i++) await call('?source=nvidia', doc(i));
  for (let i = 0; i < 31; i++) await call('?source=nvidia', '198.51.100.9');
  assert.equal((await call('?source=nvidia', '198.51.100.9')).statusCode, 429);
  // More new addresses evict the oldest windows; the newer limited one stays limited.
  for (let i = 10000; i < 10100; i++) await call('?source=nvidia', doc(i));
  assert.equal((await call('?source=nvidia', '198.51.100.9')).statusCode, 429);
});
