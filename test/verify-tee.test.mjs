import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

import {
  verifyAttestationBundle,
  parseTDXQuoteReportData,
  bytesToHex,
} from '../src/verify-tee.mjs';

const require = createRequire(import.meta.url);
const teeHandler = require('../api/tee-attestation.js');

function makeSyntheticQuoteHex(version, teeType, bodyType, bodySize, reportData) {
  let raw;
  if (version === 5) {
    raw = new Uint8Array(48 + 6 + bodySize);
    const dv = new DataView(raw.buffer);
    dv.setUint16(0, version, true);
    dv.setUint32(4, teeType, true);
    dv.setUint16(48, bodyType, true);
    dv.setUint32(50, bodySize, true);
    if (bodySize >= 520 + 64) raw.set(reportData, 48 + 6 + 520);
  } else {
    raw = new Uint8Array(48 + 584);
    const dv = new DataView(raw.buffer);
    dv.setUint16(0, version, true);
    dv.setUint32(4, teeType, true);
    raw.set(reportData, 48 + 520);
  }
  return bytesToHex(raw);
}

test('verifyAttestationBundle passes valid TDX v4 and v5 bundles with confinement hash', async () => {
  const keys = new Uint8Array([0x00, 0x2d, 0x01, 0x00, 0x20, 0x11, 0x22, 0x33]);
  const keySum = new Uint8Array(crypto.createHash('sha256').update(keys).digest());
  const confSum = new Uint8Array(crypto.createHash('sha256').update('seccomp-v1').digest());
  const rd = new Uint8Array(64);
  rd.set(keySum, 0);
  rd.set(confSum, 32);

  for (const [ver, bodyType, bodySize] of [[4, 0, 584], [5, 2, 584], [5, 3, 648]]) {
    const bundle = {
      key_id: 'ehbp-verify-test',
      ohttp_keys_sha256: bytesToHex(keySum),
      report_data_hex: bytesToHex(rd),
      confinement_hash: bytesToHex(confSum),
      boundary: 'tee',
      ram_only_key: true,
      attested: true,
      quote: makeSyntheticQuoteHex(ver, 0x00000081, bodyType, bodySize, rd),
    };
    const res = await verifyAttestationBundle(keys, bundle, {
      expectedConfinementHash: bytesToHex(confSum),
      requireAttested: true,
      requireRAMOnlyKey: true,
      requireQuoteSignature: false,
    });
    assert.equal(res.valid, true, `expected valid for TDX v${ver}: ${JSON.stringify(res)}`);
    // Unsigned synthetic quote: every required check passes, but no hardware attestation.
    assert.equal(res.status, 'PARTIAL');
    assert.deepEqual(res.limitations, ['quote_not_dcap_verified']);
    assert.equal(res.quote_signature_verified, false);
    assert.equal(res.quote_version, ver);
  }
});

test('verifyAttestationBundle rejects SGX tee_type, v5 SGX body, proxy boundary, and truthy string coercion', async () => {
  const keys = new TextEncoder().encode('ohttp-keys-sample');
  const keySum = new Uint8Array(crypto.createHash('sha256').update(keys).digest());
  const confSum = new Uint8Array(crypto.createHash('sha256').update('profile-good').digest());
  const rd = new Uint8Array(64);
  rd.set(keySum, 0);
  rd.set(confSum, 32);

  assert.ok(parseTDXQuoteReportData(makeSyntheticQuoteHex(4, 0x00000000, 0, 584, rd)).error);
  assert.ok(parseTDXQuoteReportData(makeSyntheticQuoteHex(5, 0x00000081, 1, 384, rd)).error);

  const validQuote = makeSyntheticQuoteHex(4, 0x00000081, 0, 584, rd);

  const proxyRes = await verifyAttestationBundle(keys, {
    key_id: 'ehbp-proxy',
    ohttp_keys_sha256: bytesToHex(keySum),
    report_data_hex: bytesToHex(rd),
    confinement_hash: bytesToHex(confSum),
    boundary: 'proxy',
    ram_only_key: true,
    attested: true,
    quote: validQuote,
  }, { requireAttested: true, requireRAMOnlyKey: true });
  assert.equal(proxyRes.valid, false);

  const coercedRes = await verifyAttestationBundle(keys, {
    key_id: 'ehbp-coerce',
    ohttp_keys_sha256: bytesToHex(keySum),
    report_data_hex: bytesToHex(rd),
    confinement_hash: bytesToHex(confSum),
    boundary: 'tee',
    ram_only_key: 'false',
    attested: 'false',
    quote: validQuote,
  }, { requireAttested: true, requireRAMOnlyKey: true });
  assert.equal(coercedRes.valid, false);
});

test('default requireQuoteSignature fails closed on an unsigned synthetic quote', async () => {
  const keys = new Uint8Array([1, 2, 3]);
  const keySum = new Uint8Array(crypto.createHash('sha256').update(keys).digest());
  const rd = new Uint8Array(64);
  rd.set(keySum, 0);
  const bundle = {
    ohttp_keys_sha256: bytesToHex(keySum),
    report_data_hex: bytesToHex(rd),
    boundary: 'tee',
    ram_only_key: true,
    attested: true,
    quote: makeSyntheticQuoteHex(4, 0x00000081, 0, 584, rd),
  };
  const res = await verifyAttestationBundle(keys, bundle, { requireAttested: true, requireRAMOnlyKey: true });
  assert.equal(res.valid, false);
  assert.equal(res.quote_signature_verified, false);
  const pinned = await verifyAttestationBundle(keys, bundle, {
    requireQuoteSignature: false,
    expectedMRTD: '00'.repeat(48),
  });
  assert.equal(pinned.valid, false, 'MRTD pin must not pass on an unverified quote');
});

test('api/tee-attestation rejects non-GET methods with 405', async () => {
  const headers = {};
  let body = '';
  const res = {
    statusCode: 0,
    setHeader(k, v) { headers[k] = v; },
    end(payload) { body = payload; },
  };
  await teeHandler({ method: 'POST' }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(headers.Allow, 'GET');
  assert.deepEqual(JSON.parse(body), { error: 'method_not_allowed' });
});

test('requireAttested=false accepts an unattested proxy bundle without a quote (PARTIAL)', async () => {
  const keys = new Uint8Array([7, 7, 7]);
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', keys));
  const rd = new Uint8Array(64);
  rd.set(sum);
  const res = await verifyAttestationBundle(keys, {
    ohttp_keys_sha256: bytesToHex(sum),
    report_data_hex: bytesToHex(rd),
    boundary: 'proxy',
  }, { requireAttested: false, requireRAMOnlyKey: false });
  assert.equal(res.valid, true, JSON.stringify(res));
  assert.equal(res.status, 'PARTIAL');
  assert.deepEqual(res.limitations, ['quote_not_dcap_verified']);
  assert.equal(res.checks.some((c) => c.name === 'tdx_quote_present'), false);
});

test('invalid quote hex records only tdx_quote_parse (same checks as Go)', async () => {
  const keys = new Uint8Array([1]);
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', keys));
  const rd = new Uint8Array(64);
  rd.set(sum);
  const res = await verifyAttestationBundle(keys, {
    ohttp_keys_sha256: bytesToHex(sum), report_data_hex: bytesToHex(rd), boundary: 'tee', attested: true, ram_only_key: true, quote: 'zz',
  });
  assert.deepEqual(res.checks.filter((c) => c.name.startsWith('tdx_quote')).map((c) => c.name), ['tdx_quote_parse']);
});

test('api/tee-attestation verifies and relays the attestation body bytes as served', async () => {
  const realFetch = globalThis.fetch;
  // Invalid UTF-8 inside a key: Go rejects it (bundle_format); decoding first would hide it.
  const body = new Uint8Array([...Buffer.from('{"key_id":"'), 0xff, ...Buffer.from('"}')]);
  globalThis.fetch = async (url) => new Response(url.endsWith('/hpke-keys') ? new Uint8Array([1]) : body, {
    status: 200,
    headers: { 'content-type': url.endsWith('/hpke-keys') ? 'application/ohttp-keys' : 'Application/JSON; charset' },
  });
  try {
    let payload = '';
    const res = { statusCode: 0, setHeader() {}, end(p) { payload = p; } };
    await teeHandler({ method: 'GET' }, res);
    const out = JSON.parse(payload);
    assert.equal(out.status, 'INVALID', payload);
    assert.deepEqual(out.verification.checks.map((c) => c.name), ['bundle_format']);
    assert.deepEqual(new Uint8Array(Buffer.from(out.bundle_base64, 'base64')), body);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('api/tee-attestation applies the CLI fetch rules (status, Content-Type, Content-Encoding)', async () => {
  const realFetch = globalThis.fetch;
  const run = async (att, keys = { body: new Uint8Array([1]), headers: { 'content-type': 'application/ohttp-keys' } }) => {
    globalThis.fetch = async (url, init) => {
      assert.equal(new Headers(init.headers).get('accept-encoding'), 'identity');
      const r = url.endsWith('/hpke-keys') ? keys : att;
      return new Response(r.body, { status: r.status || 200, headers: new Headers(r.headers) });
    };
    let payload = '';
    await teeHandler({ method: 'GET' }, { statusCode: 0, setHeader() {}, end(p) { payload = p; } });
    return JSON.parse(payload);
  };
  try {
    const body = new TextEncoder().encode('{}');
    const twoCT = new Headers();
    twoCT.append('content-type', 'application/json');
    twoCT.append('content-type', 'application/json');
    const paramFirst = new Headers();
    paramFirst.append('content-type', 'application/json; a=b');
    paramFirst.append('content-type', 'application/json');
    for (const [label, att] of [
      ['two Content-Type values, params first', { body, headers: paramFirst }],
      ['comma in one Content-Type value', { body, headers: { 'content-type': 'application/json; a="x,y"' } }],
      ['two Content-Type values', { body, headers: twoCT }],
      ['non-ASCII Content-Type', { body, headers: { 'content-type': 'application/jsoné' } }],
      ['deflate', { body, headers: { 'content-type': 'application/json', 'content-encoding': 'deflate' } }],
      ['HTTP 203', { body, status: 203, headers: { 'content-type': 'application/json' } }],
    ]) {
      const out = await run(att);
      assert.equal(out.status, 'UNAVAILABLE', label);
      // Refused by a fetch rule, not by an unrelated error.
      assert.match(out.detail, /content types|Content-Encoding|returned keys=/, label);
    }
    // An empty keys body is a verification result, not an outage.
    const empty = await run({ body, headers: { 'content-type': 'application/json' } }, { body: new Uint8Array(0), headers: { 'content-type': 'application/ohttp-keys' } });
    assert.equal(empty.status, 'INVALID');
    assert.equal(empty.ohttp_keys_base64, '');
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('bundle fields are lowercased ASCII-only, as in Go', async () => {
  const res = await verifyAttestationBundle(new Uint8Array([1]), { boundary: 'TEEΣ', confinement_hash: 'İA' }, { requireAttested: false, requireRAMOnlyKey: false });
  assert.equal(res.boundary, 'teeΣ');
  assert.equal(res.confinement_hash, 'İa');
});

test('verify/index.html and src/verify-page.mjs reflect live Intel TDX without stale cutover copy', async () => {
  const fs = await import('node:fs');
  const stalePattern = /pending\s+cutover|live\s+(?:intel\s+)?tdx\s+(?:enclave\s+)?cutover(?:\s+on\s+[^.;)]+)?\s+(?:is\s+)?pending|awaiting\s+live\s+tdx\s+enclave\s+cutover/is;
  for (const rel of [
    '../verify/index.html',
    '../src/verify-page.mjs',
    '../index.html',
    '../privacy/index.html',
    '../public/llms.txt',
    '../docs/status.mdx',
    '../docs/network/confined-zdr.mdx',
  ]) {
    const content = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.doesNotMatch(content, stalePattern, `stale cutover copy found in ${rel}`);
  }
  const html = fs.readFileSync(new URL('../verify/index.html', import.meta.url), 'utf8');
  const js = fs.readFileSync(new URL('../src/verify-page.mjs', import.meta.url), 'utf8');
  for (const id of [
    'ref-mrtd',
    'ref-rtmr0',
    'ref-rtmr1',
    'ref-rtmr2',
    'ref-rtmr3',
    'ref-confinement-hash',
    'pin-reference-btn',
    'manual-verify-form',
    'manual-expected-conf',
    'manual-expected-mrtd',
    'manual-expected-rtmr0',
    'manual-expected-rtmr1',
    'manual-expected-rtmr2',
    'manual-expected-rtmr3',
  ]) {
    assert.match(html, new RegExp(`id="${id}"`), `missing #${id} in verify/index.html`);
  }
  for (const [id, len] of [
    ['ref-mrtd', 96],
    ['ref-rtmr0', 96],
    ['ref-rtmr1', 96],
    ['ref-rtmr2', 96],
    ['ref-rtmr3', 96],
    ['ref-confinement-hash', 64],
  ]) {
    const m = html.match(new RegExp(`id="${id}">([0-9a-f]+)<`, 'i'));
    assert.ok(m && m[1].length === len, `${id} must contain a ${len}-char hex digest`);
  }
  assert.match(js, /wirePinReference/);
});
