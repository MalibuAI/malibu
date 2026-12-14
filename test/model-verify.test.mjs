import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import {
  canonicalizeJCS,
  verifyReceipt,
  sanitizeVerifyBundle,
  filterBundle,
  receiptChips,
  serviceSummary,
  verifyUrlFor,
  checkBundle,
  isPinnedSigner,
  candidateSlugs,
} from '../src/model-verify.mjs';
import { DOCS_EXCLUDED_TERM } from '../scripts/sync-verified-catalog.mjs';

const require = createRequire(import.meta.url);
const modelVerifyHandler = require('../api/model-verify.js');
const { formatModelHealthPayload } = require('../api/model-health.js');

const NOW = Date.UTC(2026, 11, 14, 12, 0, 0);

function keypair() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const spki = publicKey.export({ format: 'der', type: 'spki' });
  const raw = spki.subarray(12);
  return { privateKey, publicKeyB64: raw.toString('base64'), keyId: crypto.createHash('sha256').update(spki).digest('hex').slice(0, 16) };
}

function payloadFor(slug, overrides = {}) {
  return {
    receipt_type: 'admission_canary_v1',
    issued_at: NOW - 600_000,
    expires_at: NOW + 3 * 3600_000,
    service_slug: slug,
    model_family: slug,
    modality: 'text',
    route_type: 'open_weight',
    pool_label: 'Text Pool A',
    route_fingerprint: 'a1b2c3d4e5f60718',
    tee_verified: false,
    trigger: 'canary_watchdog',
    verdict: 'PASS',
    violation_code: null,
    key_version: 'default',
    checks: {
      kbf_verdict: 'SAME',
      kbf_passed: true,
      assay_purity: 'PURE',
      assay_passed: true,
      prompt_bloat_passed: true,
      completion_billing_passed: true,
      stream_integrity_passed: true,
      tool_call_integrity_passed: true,
    },
    ...overrides,
  };
}

function sign(kp, payload) {
  const bytes = Buffer.from(canonicalizeJCS(payload), 'utf8');
  const digest = crypto.createHash('sha256').update(bytes).digest('hex');
  return {
    schema_version: 'malibu-verify-receipt/v1',
    receipt_id: `rcpt_${digest.slice(0, 20)}`,
    issued_at: payload.issued_at,
    key_id: kp.keyId,
    algorithm: 'Ed25519',
    canonicalization: 'RFC8785-JCS',
    public_key: kp.publicKeyB64,
    payload_sha256: digest,
    signature: crypto.sign(null, bytes, kp.privateKey).toString('base64'),
    payload,
  };
}

function bundleWith(kp, receiptsBySlug) {
  const services = Object.entries(receiptsBySlug).map(([slug, receipts]) => ({
    service_slug: slug,
    model_family: slug,
    status: receipts.length ? 'VERIFIED' : 'UNVERIFIED',
    verified_routes: receipts.length,
    failing_routes: 0,
    unverified_routes: receipts.length ? 0 : 1,
    receipts,
  }));
  const receipts = services.flatMap((s) => s.receipts);
  return {
    schema_version: 'malibu-verify-bundle/v1',
    generated_at: new Date(NOW).toISOString(),
    signer: { key_id: kp.keyId, algorithm: 'Ed25519', canonicalization: 'RFC8785-JCS', public_key: kp.publicKeyB64, public_key_spki_b64: 'MCowBQYDK2VwAyEA', ephemeral: false },
    aggregate: { admitted_routes: receipts.length, quarantined_routes: 0, unverified_routes: 0, signed_receipt_count: receipts.length },
    services,
    receipts,
  };
}

test('canonicalizeJCS sorts keys, drops undefined and has no whitespace', () => {
  assert.equal(canonicalizeJCS({ b: 1, a: [true, null, 'x'], c: undefined, d: { z: -0, y: 1.5 } }), '{"a":[true,null,"x"],"b":1,"d":{"y":1.5,"z":0}}');
});

test('verifyReceipt accepts a genuine receipt and names the first failed check otherwise', async () => {
  const kp = keypair();
  const good = sign(kp, payloadFor('kimi-k3.1-pro-uncensored'));
  assert.deepEqual(await verifyReceipt(good, kp.publicKeyB64, { now: NOW }), { valid: true, reason: '', expired: false });
  assert.equal((await verifyReceipt(good, kp.publicKeyB64, { now: NOW + 4 * 3600_000 })).expired, true);

  const tampered = structuredClone(good);
  tampered.payload.checks.kbf_verdict = 'MODEL_SWAP';
  assert.equal((await verifyReceipt(tampered, kp.publicKeyB64)).reason, 'payload_sha256_mismatch');

  const other = keypair();
  assert.equal((await verifyReceipt(good, other.publicKeyB64)).reason, 'signer_key_mismatch');

  // Re-hashed payload with the old signature: hash and id line up, signature does not.
  const forged = sign(kp, payloadFor('kimi-k3.1-pro-uncensored', { verdict: 'FAIL' }));
  forged.signature = good.signature;
  assert.equal((await verifyReceipt(forged, kp.publicKeyB64)).reason, 'signature_invalid');
});

test('sanitizeVerifyBundle keeps signed payloads intact and strips unlisted fields', async () => {
  const kp = keypair();
  const r = sign(kp, payloadFor('kimi-k3.1-pro-uncensored'));
  const raw = bundleWith(kp, { 'kimi-k3.1-pro-uncensored': [r] });
  raw.debug = { upstream: 'x' };
  raw.signer.note = 'x';
  raw.services[0].internal_note = 'x';
  raw.receipts[0].extra = 'x';
  const clean = await sanitizeVerifyBundle(raw);
  assert.equal(clean.debug, undefined);
  assert.equal(clean.signer.note, undefined);
  assert.equal(clean.services[0].internal_note, undefined);
  assert.equal(clean.receipts[0].extra, undefined);
  assert.equal((await verifyReceipt(clean.receipts[0], clean.signer.public_key, { now: NOW })).valid, true);
});

test('sanitizeVerifyBundle drops malformed receipts alone and rejects bad bundle-level values', async () => {
  const kp = keypair();
  const good = sign(kp, payloadFor('glm-5.3-uncensored'));
  const extraKey = sign(kp, { ...payloadFor('kimi-k3.1-pro-uncensored'), upstream_model: 'vendor/model' });
  const slashLabel = sign(kp, payloadFor('qwen4-35b', { pool_label: 'vendor/pool' }));
  const clean = await sanitizeVerifyBundle(bundleWith(kp, {
    'glm-5.3-uncensored': [good],
    'kimi-k3.1-pro-uncensored': [extraKey],
    'qwen4-35b': [slashLabel],
  }));
  assert.equal(clean.receipts.length, 1);
  assert.equal(clean.aggregate.signed_receipt_count, 1);
  assert.equal(clean.dropped_receipts, 2);
  const kimi = clean.services.find((s) => s.service_slug === 'kimi-k3.1-pro-uncensored');
  assert.deepEqual(kimi.receipts, []);
  assert.equal(kimi.status, 'UNVERIFIED', 'unsigned status may not stay green without a PASS receipt');

  // A changed payload that keeps a genuine receipt's id, hash and signature is dropped.
  const genuine = sign(kp, payloadFor('glm-5.3-uncensored', { verdict: 'FAIL' }));
  const forged = structuredClone(genuine);
  forged.payload.verdict = 'PASS';
  const forgedClean = await sanitizeVerifyBundle(bundleWith(kp, { 'glm-5.3-uncensored': [forged, genuine] }));
  assert.deepEqual(forgedClean.services[0].receipts.map((r) => r.payload.verdict), ['FAIL']);

  // Private terms are checked inside nested checks too, and across underscores.
  const nested = sign(kp, payloadFor('glm-5.3-uncensored', { checks: { ...payloadFor('x').checks, assay_purity: 'ACME_POOL' } }));
  assert.equal((await sanitizeVerifyBundle(bundleWith(kp, { 'glm-5.3-uncensored': [nested] }), { forbidden: ['acme'] })).receipts.length, 0);
  assert.equal((await sanitizeVerifyBundle(bundleWith(kp, { 'glm-5.3-uncensored': [nested] }), { forbidden: ['acme pool'] })).receipts.length, 0);
  const venice = sign(kp, payloadFor('glm-5.3-uncensored', { route_type: 'VENICE_POOL' }));
  assert.equal((await sanitizeVerifyBundle(bundleWith(kp, { 'glm-5.3-uncensored': [venice] }), { excludedRe: DOCS_EXCLUDED_TERM })).receipts.length, 0);

  const eph = bundleWith(kp, { 'glm-5.3-uncensored': [good] });
  eph.signer.ephemeral = true;
  await assert.rejects(() => sanitizeVerifyBundle(eph));

  const base = () => bundleWith(kp, { 'glm-5.3-uncensored': [good] });
  await assert.rejects(() => sanitizeVerifyBundle({ ...base(), schema_version: 'malibu-verify-bundle/v0' }));
  const badSlug = base();
  badSlug.services[0].service_slug = 'Vendor/Model';
  await assert.rejects(() => sanitizeVerifyBundle(badSlug), /every service row was malformed/);
  const oneBad = bundleWith(kp, { 'glm-5.3-uncensored': [good], 'kimi-k3': [] });
  oneBad.services[1].service_slug = 'Vendor/Model';
  oneBad.services[1].receipts = [sign(kp, payloadFor('kimi-k3'))];
  oneBad.receipts.push(oneBad.services[1].receipts[0]);
  const ob = await sanitizeVerifyBundle(oneBad);
  assert.deepEqual(ob.services.map((s) => s.service_slug), ['glm-5.3-uncensored']);
  assert.deepEqual(ob.receipts.map((r) => r.payload.service_slug), ['glm-5.3-uncensored'], 'receipts of a dropped row are dropped too');
  assert.equal(ob.aggregate.signed_receipt_count, 1);
  const excluded = base();
  excluded.services[0].service_slug = 'venice-x';
  excluded.services[0].model_family = 'venice-x';
  excluded.services[0].receipts = [];
  await assert.rejects(() => sanitizeVerifyBundle(excluded, { excludedRe: DOCS_EXCLUDED_TERM }));
  // Private terms come from the environment at runtime, never from this repo.
  const privateTerm = base();
  privateTerm.services[0].receipts = [];
  privateTerm.services[0].model_family = 'glm-acme-host';
  await assert.rejects(() => sanitizeVerifyBundle(privateTerm, { forbidden: ['acme'] }));
});

function fakeRes() {
  const headers = {};
  return {
    headers,
    statusCode: 0,
    body: '',
    setHeader(k, v) { headers[k.toLowerCase()] = v; },
    end(b) { this.body = b; },
  };
}

test('GET /api/model-verify falls back to router stats and filters by model', async () => {
  const kp = keypair();
  const bundle = bundleWith(kp, {
    'kimi-k3.1-pro-uncensored': [sign(kp, payloadFor('kimi-k3.1-pro-uncensored'))],
    'glm-5.3-uncensored': [sign(kp, payloadFor('glm-5.3-uncensored'))],
  });
  const seen = [];
  const fetchJson = async (url) => {
    seen.push(url);
    if (url.endsWith('/v1/verify/models.json')) throw new Error('HTTP 404');
    // router.json embeds each receipt once, under services[] only.
    return { generated_at: 'x', models: [], verify_bundle: { ...bundle, receipts: [] } };
  };

  const res = fakeRes();
  await modelVerifyHandler({ method: 'GET', url: '/api/model-verify?model=Kimi-K3.1-Pro-Uncensored' }, res, { fetchJson });
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['cache-control'], 'public, s-maxage=60, stale-while-revalidate=300');
  const body = JSON.parse(res.body);
  assert.equal(body.source, 'router_stats');
  assert.equal(body.verify_url, 'https://malibu.tech/verify/#kimi-k3.1-pro-uncensored');
  assert.deepEqual(body.services.map((s) => s.service_slug), ['kimi-k3.1-pro-uncensored']);
  assert.equal(body.receipts.length, 1);
  assert.equal(body.dropped_receipts, undefined);
  assert.equal((await verifyReceipt(body.receipts[0], body.signer.public_key, { now: NOW })).valid, true);
  assert.deepEqual(seen.map((u) => new URL(u).pathname), ['/v1/verify/models.json', '/v1/stats/router.json']);

  const missing = fakeRes();
  await modelVerifyHandler({ method: 'GET', url: '/api/model-verify?model=nope' }, missing, { fetchJson });
  assert.equal(missing.statusCode, 404);

  const invalid = fakeRes();
  await modelVerifyHandler({ method: 'GET', url: '/api/model-verify?model=..%2Fetc' }, invalid, { fetchJson });
  assert.equal(invalid.statusCode, 400);

  const down = fakeRes();
  await modelVerifyHandler({ method: 'GET', url: '/api/model-verify' }, down, { fetchJson: async () => { throw new Error('down'); } });
  assert.equal(down.statusCode, 502);

  const post = fakeRes();
  await modelVerifyHandler({ method: 'POST', url: '/api/model-verify' }, post, { fetchJson });
  assert.equal(post.statusCode, 405);
});

test('model-health adds kbf_status and kbf_verify_url only when the feed loaded', async () => {
  const kp = keypair();
  const bundle = await sanitizeVerifyBundle(bundleWith(kp, { 'kimi-k3.1-pro-uncensored': [sign(kp, payloadFor('kimi-k3.1-pro-uncensored'))] }));
  const catalog = [
    { id: 'kimi-k3.1-pro-uncensored', name: 'Kimi', status: 'live' },
    { id: 'other-model', name: 'Other', status: 'live' },
  ];
  const slugOf = (id) => id;
  const trusted = [{ key_id: kp.keyId, public_key: kp.publicKeyB64 }];
  const opts = async (now, t = trusted) => ({
    catalog, modelPageSlug: slugOf, verifyBundle: bundle, now, candidateSlugs, serviceSummary,
    verifyCheck: await checkBundle(bundle, { now, trusted: t }),
  });
  const withFeed = formatModelHealthPayload(await opts(NOW));
  const kimi = withFeed.models.find((m) => m.slug === 'kimi-k3.1-pro-uncensored');
  assert.equal(kimi.kbf_status, 'verified');
  assert.equal(kimi.kbf_verify_url, 'https://malibu.tech/verify/#kimi-k3.1-pro-uncensored');
  assert.equal(kimi.kbf_checked_at, new Date(NOW - 600_000).toISOString());
  assert.equal(withFeed.models.find((m) => m.slug === 'other-model').kbf_status, 'not_tracked');
  assert.equal(kimi.kbf_signer_pinned, true);
  assert.equal(formatModelHealthPayload(await opts(NOW + 4 * 3600_000)).models[0].kbf_status, 'expired');
  // Unpinned signer: never reported as verified.
  assert.equal(formatModelHealthPayload(await opts(NOW, [])).models[0].kbf_status, 'unverified');

  const noFeed = formatModelHealthPayload({ catalog, modelPageSlug: slugOf });
  assert.equal(noFeed.models[0].kbf_status, undefined);
});

test('presentation helpers render the issue chip set and deep links', async () => {
  const chips = receiptChips(payloadFor('x'));
  assert.deepEqual(chips.map((c) => `${c.label}: ${c.value}`), [
    'KBF: SAME', 'Prompt Bloat: PASS', 'Stream Integrity: PASS', 'Tool Calls: PASS', 'Billing: PASS', 'Assay: PURE', 'Pool: Text Pool A',
  ]);
  const pass = { issued_at: 1, payload: { expires_at: NOW + 1, verdict: 'PASS', checks: { kbf_passed: true } } };
  const fail = { issued_at: 2, payload: { expires_at: NOW + 1, verdict: 'FAIL', checks: { kbf_passed: false } } };
  pass.payload.service_slug = 'x';
  fail.payload.service_slug = 'x';
  assert.equal(serviceSummary({ service_slug: 'x', status: 'VERIFIED', receipts: [pass] }, { now: NOW, genuine: () => true }).label, 'KBF Verified');
  assert.equal(serviceSummary({ service_slug: 'y', status: 'VERIFIED', receipts: [pass] }, { now: NOW, genuine: () => true }).state, 'unverified', 'a receipt for another model never counts');
  assert.equal(serviceSummary({ service_slug: 'x', status: 'VERIFIED', receipts: [pass] }, { now: NOW }).state, 'unverified', 'nothing genuine, nothing green');
  assert.equal(serviceSummary({ service_slug: 'x', status: 'VERIFIED', receipts: [pass, fail] }, { now: NOW, genuine: () => true }).state, 'quarantined', 'newest signed verdict wins over status');
  assert.deepEqual(candidateSlugs('minimax/h3/text-to-video'), ['minimax-h3-text-to-video', 'h3-text-to-video']);
  assert.equal(verifyUrlFor('Kimi-K3.1-Pro-Uncensored'), 'https://malibu.tech/verify/#kimi-k3.1-pro-uncensored');
  const kp = keypair();
  const one = filterBundle(await sanitizeVerifyBundle(bundleWith(kp, { a1: [], b2: [] })), 'b2');
  assert.deepEqual(one.services.map((s) => s.service_slug), ['b2']);
});

test('checkBundle only marks receipts genuine under a pinned signer, by object identity', async () => {
  const kp = keypair();
  const good = sign(kp, payloadFor('glm-5.3-uncensored', { verdict: 'FAIL' }));
  const forged = structuredClone(good);
  forged.payload.verdict = 'PASS'; // same receipt_id, different payload
  const bundle = bundleWith(kp, { 'glm-5.3-uncensored': [forged, good] });
  const trusted = [{ key_id: kp.keyId, public_key: kp.publicKeyB64 }];
  const check = await checkBundle(bundle, { now: NOW, trusted });
  assert.equal(check.pinned, true);
  assert.equal(check.genuine(good), true);
  assert.equal(check.genuine(forged), false);
  assert.equal((await checkBundle(bundle, { now: NOW, trusted: [] })).genuine(good), false);
  assert.equal(await isPinnedSigner({ ...bundle.signer, key_id: '0000000000000000' }, { trusted: [{ ...trusted[0], key_id: '0000000000000000' }] }), false, 'key_id must match sha256(spki)');
});

test('new verify copy has no em or en dashes', () => {
  for (const f of ['verify/index.html', 'src/verify-models.mjs', 'src/model-verify.mjs', 'api/model-verify.js']) {
    const text = fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.ok(!/[\u2013\u2014]/.test(text), `${f} contains an em or en dash`);
  }
});
