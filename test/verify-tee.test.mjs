import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

import {
  verifyAttestationBundle,
  parseTDXQuoteReportData,
  bytesToHex,
} from '../src/verify-tee.mjs';
import {
  parseComposeProdMetadata,
  extractComposeHashFromMRConfigID,
  buildVerifyAppComposeCommand,
} from '../src/tee-reference.mjs';

const require = createRequire(import.meta.url);
const teeHandler = require('../api/tee-attestation.js');
const teeReferenceHandler = require('../api/tee-reference.js');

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
    'ref-confinement-hash',
    'pin-reference-btn',
    'release-provenance-heading',
    'live-release-rtmr3',
    'live-release-mrconfigid',
    'live-release-compose-hash',
    'release-compose-fields',
    'compose-cmd-text',
    'copy-compose-cmd-btn',
    'copy-live-rtmr3-btn',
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
  // RTMR3 must NOT be statically hardcoded in verify/index.html (changes on every gateway deploy).
  assert.doesNotMatch(html, /id="ref-rtmr3"/, 'RTMR3 must not be hardcoded as a static pin in verify/index.html');
  for (const [id, len] of [
    ['ref-mrtd', 96],
    ['ref-rtmr0', 96],
    ['ref-rtmr1', 96],
    ['ref-rtmr2', 96],
    ['ref-confinement-hash', 64],
  ]) {
    const m = html.match(new RegExp(`id="${id}">([0-9a-f]+)<`, 'i'));
    assert.ok(m && m[1].length === len, `${id} must contain a ${len}-char hex digest`);
  }
  assert.match(js, /wirePinReference/);
  assert.match(js, /loadReleaseProvenance/);
  assert.match(js, /\/api\/tee-reference/);
  assert.doesNotMatch(js, /ref-rtmr3/, 'wirePinReference must not read a hardcoded ref-rtmr3');
});

const SAMPLE_COMPOSE_PROD = `
name: malibu-tee-prod
x-malibu-pin-state: pinned
services:
  gateway:
    # image-source-commit: 8c99f7004e182ece71fd171d6e97c3e0f2a73d6a
    # image-inputs-id: 61c75da4597871c0a36d8bf641afa726706a2ca825dc4e9aef100536b8a4b65e
    image: &gateway_image ghcr.io/malibuai/malibu-core-gateway@sha256:a3c1810fe76ff0a4295ba550e284f568a791ea5fb738b2de26f7b702a30d9227
  tee-router:
    # image-source-commit: 8c99f7004e182ece71fd171d6e97c3e0f2a73d6a
    # image-inputs-id: 61c75da4597871c0a36d8bf641afa726706a2ca825dc4e9aef100536b8a4b65e
    image: ghcr.io/malibuai/malibu-core-tee-router@sha256:052efef5566820fc068d54fa6c1665bc25dec33396597b33d3f2c51170a284aa
    environment:
      TEE_ROUTER_CONFINEMENT_HASH: c01ac14c46d0058f8e4dfedd410f307f70db977216c51ec5fd372205103648ce
      TEE_ROUTER_BINARY_ZDR_PROOF_SHA256: e0f8eb2e5810282e75cafad87c519335ea3c606b78c226bf0e0130b8ddc4a724
`;

test('parseComposeProdMetadata, extractComposeHashFromMRConfigID, and buildVerifyAppComposeCommand parse valid inputs', () => {
  const parsed = parseComposeProdMetadata(SAMPLE_COMPOSE_PROD);
  assert.deepEqual(parsed, {
    pin_state: 'pinned',
    gateway_image_digest: 'sha256:a3c1810fe76ff0a4295ba550e284f568a791ea5fb738b2de26f7b702a30d9227',
    gateway_source_commit: '8c99f7004e182ece71fd171d6e97c3e0f2a73d6a',
    gateway_inputs_id: '61c75da4597871c0a36d8bf641afa726706a2ca825dc4e9aef100536b8a4b65e',
    tee_router_image_digest: 'sha256:052efef5566820fc068d54fa6c1665bc25dec33396597b33d3f2c51170a284aa',
    tee_router_source_commit: '8c99f7004e182ece71fd171d6e97c3e0f2a73d6a',
    tee_router_inputs_id: '61c75da4597871c0a36d8bf641afa726706a2ca825dc4e9aef100536b8a4b65e',
    confinement_hash: 'c01ac14c46d0058f8e4dfedd410f307f70db977216c51ec5fd372205103648ce',
    binary_zdr_proof_sha256: 'e0f8eb2e5810282e75cafad87c519335ea3c606b78c226bf0e0130b8ddc4a724',
  });
  assert.equal(parseComposeProdMetadata('services:\n  gateway:\n    image: unpinned:latest\n'), null);

  const mrconfigid = '030d8b72d9f8c98ab913505461fdcfce28e7f29da2771f5fd3bd9e432e16a58503000000000000000000000000000000';
  assert.equal(
    extractComposeHashFromMRConfigID(mrconfigid),
    '0d8b72d9f8c98ab913505461fdcfce28e7f29da2771f5fd3bd9e432e16a58503',
  );
  assert.equal(extractComposeHashFromMRConfigID('02' + 'aa'.repeat(32) + '00'.repeat(15)), null);
  assert.equal(extractComposeHashFromMRConfigID('short'), null);

  assert.match(
    buildVerifyAppComposeCommand('d878c58b24cfca7e54a8c393289b98c687800b94'),
    /verify_app_compose\.py app_compose\.json --commit d878c58b24cfca7e54a8c393289b98c687800b94$/,
  );
  assert.doesNotMatch(buildVerifyAppComposeCommand('not-a-sha; rm -rf /'), /--commit/);
});

test('api/tee-reference rejects non-GET methods with 405', async () => {
  const headers = {};
  let body = '';
  const res = {
    statusCode: 0,
    setHeader(k, v) { headers[k] = v; },
    end(payload) { body = payload; },
  };
  await teeReferenceHandler({ method: 'POST' }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(headers.Allow, 'GET');
  assert.deepEqual(JSON.parse(body), { error: 'method_not_allowed' });
});

test('api/tee-reference returns parsed compose provenance at the exact main commit and handles commits API fallback', async () => {
  const realFetch = globalThis.fetch;
  const commitSha = 'd878c58b24cfca7e54a8c393289b98c687800b94';
  const expectedSha256 = crypto.createHash('sha256').update(SAMPLE_COMPOSE_PROD, 'utf8').digest('hex');

  try {
    // 1. Happy path: commits API + raw compose at exact commit SHA.
    const seenUrls = [];
    globalThis.fetch = async (url) => {
      seenUrls.push(String(url));
      if (String(url).startsWith('https://api.github.com/')) {
        return new Response(JSON.stringify([{
          sha: commitSha,
          commit: { committer: { date: '2026-12-11T11:21:55Z' } },
        }]), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(SAMPLE_COMPOSE_PROD, { status: 200, headers: { 'content-type': 'text/plain' } });
    };
    const headers = {};
    let payload = '';
    await teeReferenceHandler({ method: 'GET' }, {
      statusCode: 0,
      setHeader(k, v) { headers[k] = v; },
      end(p) { payload = p; },
    });
    const out = JSON.parse(payload);
    assert.equal(out.status, 'OK');
    assert.equal(out.compose_commit_sha, commitSha);
    assert.equal(out.compose_commit_url, `https://github.com/MalibuAI/malibu-core/commit/${commitSha}`);
    assert.equal(out.compose_file_url, `https://github.com/MalibuAI/malibu-core/blob/${commitSha}/deploy/tee/docker-compose.prod.yaml`);
    assert.equal(out.compose_file_sha256, expectedSha256);
    assert.equal(out.gateway_image_digest, 'sha256:a3c1810fe76ff0a4295ba550e284f568a791ea5fb738b2de26f7b702a30d9227');
    assert.equal(headers['Cache-Control'], 'public, s-maxage=300, stale-while-revalidate=3600');
    assert.ok(seenUrls[1].includes(`/${commitSha}/deploy/tee/docker-compose.prod.yaml`));

    // 2. Fallback when GitHub REST API is rate-limited (403): raw main still succeeds.
    globalThis.fetch = async (url) => {
      if (String(url).startsWith('https://api.github.com/')) {
        return new Response('rate limited', { status: 403 });
      }
      return new Response(SAMPLE_COMPOSE_PROD, { status: 200, headers: { 'content-type': 'text/plain' } });
    };
    payload = '';
    await teeReferenceHandler({ method: 'GET' }, {
      statusCode: 0,
      setHeader() {},
      end(p) { payload = p; },
    });
    const fallback = JSON.parse(payload);
    assert.equal(fallback.status, 'OK');
    assert.equal(fallback.compose_commit_sha, null);
    assert.equal(fallback.compose_file_url, 'https://github.com/MalibuAI/malibu-core/blob/main/deploy/tee/docker-compose.prod.yaml');

    // 3. Unavailable when raw compose fetch fails.
    globalThis.fetch = async () => new Response('down', { status: 503 });
    const errHeaders = {};
    payload = '';
    await teeReferenceHandler({ method: 'GET' }, {
      statusCode: 0,
      setHeader(k, v) { errHeaders[k] = v; },
      end(p) { payload = p; },
    });
    const errOut = JSON.parse(payload);
    assert.equal(errOut.status, 'UNAVAILABLE');
    assert.equal(errHeaders['Cache-Control'], 'no-store');
  } finally {
    globalThis.fetch = realFetch;
  }
});
