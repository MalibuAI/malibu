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
  MALIBU_STANDBY_COMPOSE_PATH,
  parseComposeProdMetadata,
  parseComposeStandbyMetadata,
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
    '../terms/index.html',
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

test('parseComposeProdMetadata and buildVerifyAppComposeCommand parse valid inputs', () => {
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

  assert.match(
    buildVerifyAppComposeCommand('d878c58b24cfca7e54a8c393289b98c687800b94'),
    /python3 -I -B deploy\/tee\/verify_app_compose\.py app_compose\.json --target prod --commit d878c58b24cfca7e54a8c393289b98c687800b94$/,
  );
  assert.doesNotMatch(buildVerifyAppComposeCommand('not-a-sha; rm -rf /'), /--commit/);
});

const SAMPLE_COMPOSE_PROD_ATTESTED = `
name: malibu-tee-prod
x-malibu-pin-state: pinned
services:
  gateway:
    # image-source-commit: 102cbce593ed0a777c45302a017eaf15e496f603
    # image-inputs-id: e8497bbc980614ccef2fd81f5b947c315159566fed6e42e746a44392b57de1ca
    image: &gateway_image ghcr.io/malibuai/malibu-core-gateway@sha256:1177ed8caf8077c8d8368f6e63f3c98ed438ccf7e033f835be5d04133da2be10
  tee-router:
    # attested-core-commit: 102cbce593ed0a777c45302a017eaf15e496f603
    # attested-overlay-commit: 3390127472d79b3deda42c69266d2a1e7347dd3b
    image: ghcr.io/malibuai/malibu-core-tee-router-attested@sha256:d11257ae5895e8b3e4ae5a2b6a19694f7df54c65c67d33c004d081ed1e9a444e
    environment:
      TEE_ROUTER_UPSTREAM_POLICY_SHA256: "bfe1c9f702531369e22f8ac2a30aa378b9e5d2383994c1d4c8636e3e54873ddb"
      TEE_ROUTER_CONFINEMENT_HASH: c01ac14c46d0058f8e4dfedd410f307f70db977216c51ec5fd372205103648ce
      TEE_ROUTER_BINARY_ZDR_PROOF_SHA256: 10ec8eff454f5f4b2b90c1951e0404f5aa4099abcabac8a1ef285695805256a0
`;

test('parseComposeProdMetadata parses attested tee-router images and keeps legacy compatibility', () => {
  const parsed = parseComposeProdMetadata(SAMPLE_COMPOSE_PROD_ATTESTED);
  assert.deepEqual(parsed, {
    pin_state: 'pinned',
    gateway_image_digest: 'sha256:1177ed8caf8077c8d8368f6e63f3c98ed438ccf7e033f835be5d04133da2be10',
    gateway_source_commit: '102cbce593ed0a777c45302a017eaf15e496f603',
    gateway_inputs_id: 'e8497bbc980614ccef2fd81f5b947c315159566fed6e42e746a44392b57de1ca',
    tee_router_image_digest: 'sha256:d11257ae5895e8b3e4ae5a2b6a19694f7df54c65c67d33c004d081ed1e9a444e',
    tee_router_source_commit: '102cbce593ed0a777c45302a017eaf15e496f603',
    tee_router_inputs_id: null,
    confinement_hash: 'c01ac14c46d0058f8e4dfedd410f307f70db977216c51ec5fd372205103648ce',
    binary_zdr_proof_sha256: '10ec8eff454f5f4b2b90c1951e0404f5aa4099abcabac8a1ef285695805256a0',
  });
  assert.equal(
    parseComposeProdMetadata(
      SAMPLE_COMPOSE_PROD_ATTESTED.replace('malibu-core-tee-router-attested', 'malibu-core-tee-router-other'),
    ),
    null,
  );
});

const SAMPLE_COMPOSE_STANDBY = `
x-malibu-pin-state: pinned
services:
  gateway:
    # image-source-commit: 8c99f7004e182ece71fd171d6e97c3e0f2a73d6a
    # image-inputs-id: 61c75da4597871c0a36d8bf641afa726706a2ca825dc4e9aef100536b8a4b65e
    image: &gateway_image ghcr.io/malibuai/malibu-core-gateway@sha256:a3c1810fe76ff0a4295ba550e284f568a791ea5fb738b2de26f7b702a30d9227
    environment:
      MACPROVIDER_GATEWAY_REPLICATION_ROLE: "standby"
`;

test('parseComposeStandbyMetadata and dual-compose verify command', () => {
  const parsed = parseComposeStandbyMetadata(SAMPLE_COMPOSE_STANDBY);
  assert.deepEqual(parsed, {
    pin_state: 'pinned',
    replication_role: 'standby',
    gateway_image_digest: 'sha256:a3c1810fe76ff0a4295ba550e284f568a791ea5fb738b2de26f7b702a30d9227',
    gateway_source_commit: '8c99f7004e182ece71fd171d6e97c3e0f2a73d6a',
    gateway_inputs_id: '61c75da4597871c0a36d8bf641afa726706a2ca825dc4e9aef100536b8a4b65e',
  });
  assert.equal(parseComposeStandbyMetadata('services:\n  gateway:\n    image: unpinned:latest\n'), null);
  assert.match(
    buildVerifyAppComposeCommand('d878c58b24cfca7e54a8c393289b98c687800b94', 'standby'),
    /python3 -I -B deploy\/tee\/verify_app_compose\.py app_compose\.json --target standby --commit d878c58b24cfca7e54a8c393289b98c687800b94$/,
  );
  assert.match(buildVerifyAppComposeCommand(null, 'other'), /--target prod$/);
});

test('api/tee-reference includes standby metadata and authorized_compose_files', async () => {
  const realFetch = globalThis.fetch;
  const prodSha = 'd878c58b24cfca7e54a8c393289b98c687800b94';
  const standbySha = '1111111111111111111111111111111111111111';
  const expectedStandbySha256 = crypto.createHash('sha256').update(SAMPLE_COMPOSE_STANDBY, 'utf8').digest('hex');

  try {
    globalThis.fetch = async (url) => {
      const s = String(url);
      if (s.startsWith('https://api.github.com/')) {
        const isStandby = s.includes(encodeURIComponent(MALIBU_STANDBY_COMPOSE_PATH));
        return new Response(JSON.stringify([{
          sha: isStandby ? standbySha : prodSha,
          commit: { committer: { date: '2026-12-21T00:00:00Z' } },
        }]), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (s.includes(MALIBU_STANDBY_COMPOSE_PATH)) {
        return new Response(SAMPLE_COMPOSE_STANDBY, { status: 200, headers: { 'content-type': 'text/plain' } });
      }
      return new Response(SAMPLE_COMPOSE_PROD, { status: 200, headers: { 'content-type': 'text/plain' } });
    };
    let payload = '';
    await teeReferenceHandler({ method: 'GET' }, {
      statusCode: 0,
      setHeader() {},
      end(p) { payload = p; },
    });
    const out = JSON.parse(payload);
    assert.equal(out.status, 'OK');
    assert.equal(out.standby.compose_path, MALIBU_STANDBY_COMPOSE_PATH);
    assert.equal(out.standby.compose_commit_sha, standbySha);
    assert.equal(out.standby.compose_file_sha256, expectedStandbySha256);
    assert.equal(out.standby.replication_role, 'standby');
    assert.equal(out.authorized_compose_files.length, 2);
    assert.deepEqual(out.authorized_compose_files.map((x) => x.target), ['prod', 'standby']);

    // Standby fetch failure/timeout never breaks prod output.
    globalThis.fetch = async (url) => {
      const s = String(url);
      if (s.includes(MALIBU_STANDBY_COMPOSE_PATH) || s.includes(encodeURIComponent(MALIBU_STANDBY_COMPOSE_PATH))) {
        const err = new Error('aborted');
        err.name = 'AbortError';
        throw err;
      }
      if (s.startsWith('https://api.github.com/')) {
        return new Response(JSON.stringify([{
          sha: prodSha,
          commit: { committer: { date: '2026-12-21T00:00:00Z' } },
        }]), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(SAMPLE_COMPOSE_PROD, { status: 200, headers: { 'content-type': 'text/plain' } });
    };
    payload = '';
    await teeReferenceHandler({ method: 'GET' }, {
      statusCode: 0,
      setHeader() {},
      end(p) { payload = p; },
    });
    const fallbackOut = JSON.parse(payload);
    assert.equal(fallbackOut.status, 'OK');
    assert.equal(fallbackOut.standby, null);
    assert.equal(fallbackOut.authorized_compose_files.length, 1);
  } finally {
    globalThis.fetch = realFetch;
  }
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

// ---------------------------------------------------------------------------
// Live api.malibu.tech capture: DCAP + static pins + event log replay.
// ---------------------------------------------------------------------------

const LIVE_NOW = Date.UTC(2026, 11, 27);
const LIVE_COMPOSE_HASH = '863059ca586f6adb6417f3e745b164548b79f2a7bb509d146ee5f9716fcee350';

async function liveFixture() {
  const fs = await import('node:fs');
  const keysHex = fs.readFileSync(new URL('./fixtures/tee-live/ohttp-keys.hex', import.meta.url), 'utf8');
  const bundleBytes = new Uint8Array(fs.readFileSync(new URL('./fixtures/tee-live/attestation.json', import.meta.url)));
  const html = fs.readFileSync(new URL('../verify/index.html', import.meta.url), 'utf8');
  const pin = (id) => html.match(new RegExp(`id="${id}">([0-9a-f]+)<`))[1];
  return {
    keys: Uint8Array.from(Buffer.from(keysHex.trim(), 'hex')),
    bundleBytes,
    bundle: JSON.parse(new TextDecoder().decode(bundleBytes)),
    pins: {
      mrtd: pin('ref-mrtd'), rtmr0: pin('ref-rtmr0'), rtmr1: pin('ref-rtmr1'), rtmr2: pin('ref-rtmr2'),
      confinement_hash: pin('ref-confinement-hash'),
    },
  };
}

async function verifyLive(fx, bundleInput = fx.bundleBytes) {
  return verifyAttestationBundle(fx.keys, bundleInput, {
    expectedMRTD: fx.pins.mrtd,
    expectedRTMR: [fx.pins.rtmr0, fx.pins.rtmr1, fx.pins.rtmr2],
    expectedConfinementHash: fx.pins.confinement_hash,
    requireAttested: true,
    requireRAMOnlyKey: true,
    nowMs: LIVE_NOW,
  });
}

test('live capture: DCAP verifies and the five static pins on /verify/ pass', async () => {
  const fx = await liveFixture();
  const res = await verifyLive(fx);
  assert.equal(res.valid, true, JSON.stringify(res.reasons));
  assert.equal(res.quote_signature_verified, true);
  for (const name of ['expected_mrtd', 'expected_rtmr0', 'expected_rtmr1', 'expected_rtmr2', 'expected_confinement_hash']) {
    assert.ok(res.checks.some((c) => c.name === name && c.passed), `${name} must pass`);
  }
  // Only RTMR3 is unpinned, so the Go-parity status stays PARTIAL.
  assert.deepEqual(res.limitations, ['code_identity_not_pinned', 'tcb_not_evaluated']);
});

test('event log replays to the DCAP-verified RTMR0-3 and yields the real compose_hash and v3 MRCONFIGID', async () => {
  const { verifyEventLog } = await import('../src/verify-tee.mjs');
  const fx = await liveFixture();
  const res = await verifyLive(fx);
  const ev = await verifyEventLog(fx.bundle.event_log, res.tdx_measurements);
  assert.equal(ev.valid, true, JSON.stringify(ev.reasons));
  for (const name of ['event_log_replay_rtmr0', 'event_log_replay_rtmr1', 'event_log_replay_rtmr2', 'event_log_replay_rtmr3', 'event_log_rtmr3_digests', 'event_log_compose_hash', 'mrconfigid_binding']) {
    assert.ok(ev.checks.some((c) => c.name === name && c.passed), `${name} must pass`);
  }
  assert.equal(ev.compose_hash, LIVE_COMPOSE_HASH);
  assert.equal(ev.mrconfigid_layout, '03');
  assert.match(ev.mrconfigid_document, /^\{"app_id":"[0-9a-f]{40}","compose_hash":"863059ca[0-9a-f]{56}","init_script_hashes":\[\],"instance_id":"[0-9a-f]{40}","key_provider":"kms","key_provider_id":"[0-9a-f]+","version":3\}$/);
  // The old MRCONFIGID[1..33] slice is NOT the compose_hash on dstack v3.
  assert.notEqual(res.tdx_measurements.mrconfigid.slice(2, 66), LIVE_COMPOSE_HASH);
});

test('event log tampering fails: payload, digest, duplicate compose-hash, MRCONFIGID and unverified measurements', async () => {
  const { verifyEventLog, replayEventLog } = await import('../src/verify-tee.mjs');
  const fx = await liveFixture();
  const res = await verifyLive(fx);
  const events = JSON.parse(fx.bundle.event_log);
  const idx = events.findIndex((e) => e.event === 'compose-hash');
  const failed = (ev, name) => ev.valid === false && ev.checks.some((c) => c.name === name && !c.passed);

  // A different compose-hash payload no longer matches its recorded digest.
  const payloadSwap = structuredClone(events);
  payloadSwap[idx].event_payload = 'aa'.repeat(32);
  assert.ok(failed(await verifyEventLog(JSON.stringify(payloadSwap), res.tdx_measurements), 'event_log_rtmr3_digests'));

  // Recomputing the digest for a forged payload breaks the RTMR3 replay.
  const { runtimeEventDigest } = await import('../src/verify-tee.mjs');
  const forged = structuredClone(payloadSwap);
  forged[idx].digest = await runtimeEventDigest(forged[idx].event_type, 'compose-hash', forged[idx].event_payload);
  const forgedRes = await verifyEventLog(JSON.stringify(forged), res.tdx_measurements);
  assert.ok(failed(forgedRes, 'event_log_replay_rtmr3'));
  assert.equal(forgedRes.compose_hash, undefined);

  // A value event after system-ready, or a second app-epoch, is refused.
  const ready = events.findIndex((e) => e.event === 'system-ready');
  const late = structuredClone(events);
  const [moved] = late.splice(idx, 1);
  late.splice(ready, 0, moved); // compose-hash now sits after system-ready
  const lateRes = await verifyEventLog(JSON.stringify(late), (await (async () => {
    const r = await replayEventLog(late.map((e) => ({ ...e })));
    return { ...res.tdx_measurements, rtmr0: r[0], rtmr1: r[1], rtmr2: r[2], rtmr3: r[3] };
  })()));
  assert.ok(failed(lateRes, 'event_log_values') || failed(lateRes, 'event_log_compose_hash'));
  assert.ok(!lateRes.compose_hash);
  assert.equal(lateRes.valid, false);

  // A v3 MRCONFIGID this page cannot rebuild is advisory: replay and compose_hash
  // still stand, but the pinned badge is withheld.
  const wrongMR = { ...res.tdx_measurements, mrconfigid: `03${'11'.repeat(32)}${'0'.repeat(30)}` };
  const mrRes = await verifyEventLog(fx.bundle.event_log, wrongMR);
  assert.equal(mrRes.valid, true);
  assert.equal(mrRes.mrconfigid_unverified, true);
  assert.equal(mrRes.compose_hash, LIVE_COMPOSE_HASH);
  assert.ok(mrRes.checks.some((c) => c.name === 'mrconfigid_binding' && !c.passed && c.advisory));
  const { summarizeVerification, BADGE } = await import('../src/verify-summary.mjs');
  assert.deepEqual(summarizeVerification(res, mrRes), BADGE.LIMITED);
  // A v1 MRCONFIGID that does not carry the compose_hash is a hard failure.
  assert.ok(failed(await verifyEventLog(fx.bundle.event_log, { ...res.tdx_measurements, mrconfigid: `01${'11'.repeat(32)}${'0'.repeat(30)}` }), 'mrconfigid_binding'));

  // No measurements, or not JSON.
  assert.equal((await verifyEventLog(fx.bundle.event_log, null)).valid, false);
  assert.ok(failed(await verifyEventLog('not json', res.tdx_measurements), 'event_log_format'));
});

test('dstack MRCONFIGID v1 and v3 encodings', async () => {
  const { mrConfigIdV3, canonicalMrConfigV3, verifyEventLog, runtimeEventDigest, replayEventLog } = await import('../src/verify-tee.mjs');
  const doc = { version: 3, compose_hash: 'ab'.repeat(32), key_provider: 'none' };
  assert.equal(canonicalMrConfigV3(doc), `{"compose_hash":"${'ab'.repeat(32)}","key_provider":"none","version":3}`);
  const want = crypto.createHash('sha256').update(Buffer.concat([Buffer.from('dstack-mr-config-v3:'), Buffer.from([0]), Buffer.from(canonicalMrConfigV3(doc))])).digest('hex');
  assert.equal(await mrConfigIdV3(doc), `03${want}${'0'.repeat(30)}`);

  // A v1 MRCONFIGID carries compose_hash directly.
  const composeHash = 'cd'.repeat(32);
  const type = 0x08000001;
  const events = [{ imr: 3, event_type: type, event: 'compose-hash', event_payload: composeHash, digest: await runtimeEventDigest(type, 'compose-hash', composeHash) }];
  const rtmrs = await replayEventLog(events);
  const m = { rtmr0: rtmrs[0], rtmr1: rtmrs[1], rtmr2: rtmrs[2], rtmr3: rtmrs[3], mrconfigid: `01${composeHash}${'0'.repeat(30)}` };
  const ev = await verifyEventLog(JSON.stringify(events), m);
  assert.equal(ev.valid, true, JSON.stringify(ev.reasons));
  assert.equal(ev.compose_hash, composeHash);
  assert.equal((await verifyEventLog(JSON.stringify(events), { ...m, mrconfigid: `02${composeHash}${'0'.repeat(30)}` })).valid, false);
});

test('release cross-check compares compose pins with the live quote and bundle', async () => {
  const { crossCheckRelease } = await import('../src/tee-reference.mjs');
  const fx = await liveFixture();
  const res = await verifyLive(fx);
  const reference = parseComposeProdMetadata(SAMPLE_COMPOSE_PROD_ATTESTED);
  const live = { quoteVerified: true, reportDataHex: res.report_data_hex, binaryZdrProofSha256: fx.bundle.binary_zdr_proof_sha256 };
  const ok = crossCheckRelease(reference, live);
  assert.deepEqual(ok.map((c) => [c.name, c.passed]), [['compose_confinement_hash_vs_quote', true], ['binary_zdr_proof_sha256', true]]);

  const bad = crossCheckRelease({ ...reference, binary_zdr_proof_sha256: 'ff'.repeat(32), confinement_hash: 'ee'.repeat(32) }, live);
  assert.deepEqual(bad.map((c) => c.passed), [false, false]);
  // A pin main does not declare is advisory, not a failure.
  const undeclared = crossCheckRelease({ ...reference, confinement_hash: null, binary_zdr_proof_sha256: null }, live);
  assert.ok(undeclared.every((c) => !c.passed && c.advisory));
  // The confinement comparison needs a DCAP-verified quote.
  assert.equal(crossCheckRelease(reference, { ...live, quoteVerified: false })[0].passed, false);
  // Dual-compose standby gateway image pin parity check (mismatch is advisory during rolling deploys).
  const standbyOk = crossCheckRelease({ ...reference, standby: { gateway_image_digest: reference.gateway_image_digest } }, live);
  assert.ok(standbyOk.some((c) => c.name === 'standby_gateway_pin_parity' && c.passed));
  const standbyMismatch = crossCheckRelease({ ...reference, standby: { gateway_image_digest: `sha256:${'00'.repeat(32)}` } }, live);
  assert.ok(standbyMismatch.some((c) => c.name === 'standby_gateway_pin_parity' && !c.passed && c.advisory === true));
});

test('badge and limitation text match what was actually verified', async () => {
  const { verifyEventLog } = await import('../src/verify-tee.mjs');
  const { summarizeVerification, limitationLines, BADGE } = await import('../src/verify-summary.mjs');
  const fx = await liveFixture();
  const res = await verifyLive(fx);
  const ev = await verifyEventLog(fx.bundle.event_log, res.tdx_measurements);
  assert.deepEqual(summarizeVerification(res, ev), BADGE.PINS_VERIFIED);
  const lines = limitationLines(res, ev).join(' ');
  assert.match(lines, /RTMR3 is unpinned because it changes with every deploy, so this check alone does not show which app is running/);
  assert.match(lines, /confinement hash is reported by the app itself/);
  // The pinned-but-release-unchecked state is never the green pass style.
  assert.notEqual(BADGE.PINS_VERIFIED[1], 'is-pass');
  assert.deepEqual(summarizeVerification(res, ev, { customPins: true }), BADGE.CUSTOM_PINS_VERIFIED);
  assert.doesNotMatch(lines, /not matched against reference values/);
  for (const [text] of Object.values(BADGE)) assert.doesNotMatch(text, /[—–]/);

  // Without the event log or pins the badge stays limited; any failure is FAILED.
  assert.deepEqual(summarizeVerification(res, null), BADGE.LIMITED);
  assert.match(limitationLines(res, null).join(' '), /RTMR3 was not checked: the bundle has no event log/);
  assert.match(limitationLines(res, { ...ev, valid: false }).join(' '), /RTMR3 was not checked: the event log did not verify/);
  const unpinned = await verifyAttestationBundle(fx.keys, fx.bundleBytes, { nowMs: LIVE_NOW });
  assert.deepEqual(summarizeVerification(unpinned, ev), BADGE.LIMITED);
  assert.match(limitationLines(unpinned, ev).join(' '), /Code identity is not pinned/);
  assert.deepEqual(summarizeVerification(res, { ...ev, valid: false }), BADGE.FAILED);
  assert.deepEqual(summarizeVerification({ ...res, valid: false }, ev), BADGE.FAILED);
});

test('CLI and compose commands are runnable as printed', async () => {
  const { buildCliVerifyCommand } = await import('../src/tee-reference.mjs');
  const fx = await liveFixture();
  const cli = buildCliVerifyCommand(fx.pins);
  assert.match(cli, /^git clone https:\/\/github\.com\/MalibuAI\/malibu-core\.git && cd malibu-core\/verify\n/);
  assert.match(cli, /go run \.\/cmd\/macprovider-verify tee --url https:\/\/api\.malibu\.tech/);
  assert.match(cli, new RegExp(`--expected-mrtd ${fx.pins.mrtd}`));
  assert.match(cli, new RegExp(`--expected-confinement-hash ${fx.pins.confinement_hash}`));
  assert.doesNotMatch(cli, /\.\/malibu-verify/);
  assert.doesNotMatch(buildCliVerifyCommand({ mrtd: 'x; rm -rf /' }), /rm -rf/);
  assert.match(buildVerifyAppComposeCommand(null), /--target prod$/);
  const fs = await import('node:fs');
  const js = fs.readFileSync(new URL('../src/verify-page.mjs', import.meta.url), 'utf8');
  // The page never guesses the deployed commit: verify_app_compose.py lists candidates.
  assert.match(js, /buildVerifyAppComposeCommand\(\)/);
  const html = fs.readFileSync(new URL('../verify/index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /8090/);
  // The npx proof card command is shown verbatim and has a working copy button.
  assert.match(html, /<code id="sdk-cmd-text">npx @malibu-ai\/sdk verify<\/code>/);
  assert.match(js, /wireCopyButton\('copy-sdk-btn', 'sdk-cmd-text'\)/);
});

test('/verify/ auto-pins live checks, dedupes fetches and tries api.malibu.tech first', async () => {
  const fs = await import('node:fs');
  const js = fs.readFileSync(new URL('../src/verify-page.mjs', import.meta.url), 'utf8');
  const vercel = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.match(js, /expectedMRTD: pins\.mrtd/);
  assert.match(js, /verifyAll\(fetched\.keys, fetched\.bundle, pinOptions\(pins\)\)/);
  assert.match(js, /if \(inFlight\) return inFlight;/);
  // Offline runs report thrown errors instead of failing silently.
  assert.match(js, /makeCheckRow\(false, 'verification_error'/);
  assert.equal((js.match(/refreshAll\(\);/g) || []).length, 1, 'one initial load');
  assert.doesNotMatch(js, /loadLiveAttestation\(\);\s*\n\s*loadReleaseProvenance\(\);/);
  assert.ok(js.indexOf("`${API_ORIGIN}/.well-known/hpke-keys`") < js.indexOf("fetch('/api/tee-attestation'"));
  assert.doesNotMatch(js, /extractComposeHashFromMRConfigID/);
  for (const source of ['/verify', '/verify/']) {
    const csp = vercel.headers.find((h) => h.source === source).headers.find((h) => h.key === 'Content-Security-Policy').value;
    assert.match(csp, /connect-src 'self' https:\/\/api\.malibu\.tech;/);
    assert.match(csp, /img-src 'self';/);
  }
});

test('/verify/ copy: no em dashes, no tier jargon, honest trust boundary, plain headings', async () => {
  const fs = await import('node:fs');
  const html = fs.readFileSync(new URL('../verify/index.html', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../src/verify.css', import.meta.url), 'utf8');
  const js = fs.readFileSync(new URL('../src/verify-page.mjs', import.meta.url), 'utf8');
  const summary = fs.readFileSync(new URL('../src/verify-summary.mjs', import.meta.url), 'utf8');
  for (const [name, text] of [['html', html], ['page js', js], ['summary js', summary]]) {
    assert.doesNotMatch(text, /—|&mdash;/, `em dash in ${name}`);
  }
  const htmlWithoutBannerText = html.replace(/<span class="news-banner-text" data-news-text>[^<]*<\/span>/, '');
  assert.notEqual(htmlWithoutBannerText, html, 'verify/index.html should contain the news-banner-text span');
  assert.doesNotMatch(htmlWithoutBannerText, /Tier\s*[123]|TIER/i);
  assert.doesNotMatch(html, /Public Verification Center/);
  assert.match(html, /<h1 class="verify-title">Verify Malibu&rsquo;s TEE<\/h1>/);
  for (const camel of ['NoPersistence', 'HPKEChannelBinding', 'SessionKVIsolation', 'ZeroizedLeavesNoPlaintextInRAM']) {
    assert.doesNotMatch(html, new RegExp(`<h3>${camel}</h3>`));
  }
  // Status pills only for real results: no static pass badge in the markup.
  assert.doesNotMatch(html, /class="verify-badge is-pass"/);
  // CSP img-src 'self' blocks data: images; the grain layer is gone from /verify/.
  assert.doesNotMatch(html, /section-grain/);
  assert.doesNotMatch(css, /data:image/);
  // break-all only on hex.
  assert.deepEqual(css.match(/^[^{\n]+(?=\{[^}]*word-break:\s*break-all)/gm).map((s) => s.trim()), ['.verify-hex']);
  // Four invariant cards render as a 2x2 grid.
  assert.match(css, /\.verify-grid-2 \{ display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  // The TD policy sentence appears once at most in the page.
  assert.ok((html.match(/no reserved TD-under-debug attribute bits/g) || []).length <= 1);
  // Trust boundary: no Landlock/prctl claimed inside the enclave; disclose what leaves it.
  assert.match(html, /Linux provider nodes can turn on Landlock and <code>prctl<\/code> hardening\. It is not part of this enclave/);
  // The macOS Seatbelt profile exists in malibu-apple but no launcher uses it.
  assert.doesNotMatch(html, /Seatbelt/);
  assert.match(html, /forwards the decrypted request over TLS to the model&rsquo;s inference endpoint, which runs outside this enclave/);
  assert.match(html, /<code>gateway\.db<\/code>/);
  // Each RTMR input has its own label.
  for (const i of [0, 1, 2, 3]) assert.match(html, new RegExp(`<label for="manual-expected-rtmr${i}">`));
  // compose hash vs compose file hash are labeled apart.
  assert.match(js, /docker-compose\.prod\.yaml SHA-256 \(not compose_hash\)/);
});

test('confined-zdr docs no longer list shipped /verify/ reference pins as planned', async () => {
  const fs = await import('node:fs');
  const doc = fs.readFileSync(new URL('../docs/network/confined-zdr.mdx', import.meta.url), 'utf8');
  const planned = doc.slice(doc.indexOf('Planned (Not Yet Shipped)'));
  assert.doesNotMatch(planned, /reference MRTD|MRTD\/RTMR values inside/);
  assert.doesNotMatch(doc, /—/);
});

test('"Load live quote" copies the raw bundle bytes, not the parsed object', async () => {
  const fs = await import('node:fs');
  const js = fs.readFileSync(new URL('../src/verify-page.mjs', import.meta.url), 'utf8');
  assert.match(js, /bundleBytes: fetched\.bundle/);
  assert.match(js, /new TextDecoder\(\)\.decode\(live\.bundleBytes\)/);
});
