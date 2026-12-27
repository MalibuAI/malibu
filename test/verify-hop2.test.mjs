import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { verifyDCAPQuoteWithRoot, parseRoot } from '../src/tdx-dcap-core.mjs';
import {
  verifyHop2Evidence,
  verifyHop2EvidenceWithTrust,
  HOP2_STATUS,
  HOP2_REFERENCE_PINS,
} from '../src/verify-hop2.mjs';
import { rawTopLevelMember, quoteTCBInputs, pckFieldsAgree } from '../src/hop2-collateral.mjs';
import { parseTDXQuote, parsePCKCert, pinnedIntelRootDER, INTEL_SGX_ROOT_CA_SHA256 } from '../src/tdx-dcap.mjs';
import { NVIDIA_NRAS_ROOT_KEYS_HEX } from '../src/hop2-nras.mjs';
import { parseCertificate, parseCRL, isSignedBy, OID } from '../src/hop2-x509.mjs';
import {
  NOW, makeEvidence, makeIntel, makeNvidia, makeCollateral, makeCert, name, keyPair, sha256, hex, b64, PLATFORM,
} from './hop2-synthetic.mjs';

// One synthetic Intel and NVIDIA side for the whole file (key generation is the slow part).
const intel = await makeIntel();
const nvidia = await makeNvidia();
const testRoot = await parseRoot(intel.rootDER);

function trust(ev) {
  return {
    dcapVerify: (raw, nowMs) => verifyDCAPQuoteWithRoot(raw, testRoot, nowMs),
    intelRootDER: ev.intel.rootDER,
    nrasRootKeysHex: ev.nvidia.rootKeysHex,
  };
}

async function run(ev, { sources = {}, opts = {} } = {}) {
  const src = {
    jwks: ev.nvidia.jwks,
    nrasRootCRL: ev.nvidia.rootCRL,
    collateral: async () => ev.collateral,
    ...sources,
  };
  return verifyHop2EvidenceWithTrust(ev.raw, ev.digest, src, { nowMs: NOW, ...opts }, trust(ev));
}

const evidence = (opts = {}) => makeEvidence({ intel, nvidia, ...opts });
const failedCheck = (r) => r.checks.find((c) => !c.passed && !c.advisory);

function assertInvalid(r, check, re) {
  assert.equal(r.status, HOP2_STATUS.INVALID, JSON.stringify(r.checks));
  const f = failedCheck(r);
  assert.equal(f?.name, check, JSON.stringify(r.checks));
  if (re) assert.match(f.detail, re);
}


test('legacy layout verifies, with honest claims', async () => {
  const ev = await evidence();
  const r = await run(ev);
  assert.equal(r.status, HOP2_STATUS.VERIFIED, JSON.stringify(r.checks));
  assert.equal(r.layout, 'legacy');
  assert.equal(r.image_digest_reported, null);
  assert.equal(r.gpus_bound_to_host, false);
  assert.equal(r.measurements_pinned, false);
  assert.equal(r.tcb.state, 'appraised');
  assert.equal(r.tcb.status, 'UpToDate');
  assert.equal(r.tcb.fmspc, '00a06f000000');
  assert.equal(r.gpus.length, 1);
  assert.equal(r.gpus[0].hwModel, 'SYNTHETIC GPU');
  assert.equal(r.gpu_host.mrtd, 'b'.repeat(96));
  const claims = r.claims.join(' ');
  assert.match(claims, /Genuine Intel TDX host and a genuine NVIDIA confidential-computing GPU attestation/);
  assert.match(claims, /Legacy layout/);
  assert.match(claims, /not yet bound to the host hardware/);
  assert.match(claims, /not matched to published reference values/);
  assert.match(claims, /checked by your app inside the encrypted stream, not here/);
});

test('workload layout verifies; the image digest is labelled as reported, not measured', async () => {
  const ev = await evidence({ layout: 'workload' });
  const r = await run(ev);
  assert.equal(r.status, HOP2_STATUS.VERIFIED, JSON.stringify(r.checks));
  assert.equal(r.layout, 'workload');
  assert.match(r.image_digest_reported, /^[0-9a-f]{64}$/);
  assert.equal(r.image_digest_pinned, false);
  assert.match(r.claims.join(' '), /reported by the GPU host, not independently measured/);
});

test('no GPU host reference values are pinned yet', () => {
  for (const v of Object.values(HOP2_REFERENCE_PINS)) assert.deepEqual(v, []);
});

test('several GPUs verify, sorted by name', async () => {
  const ev = await evidence({ gpuCount: 3 });
  const r = await run(ev);
  assert.equal(r.status, HOP2_STATUS.VERIFIED, JSON.stringify(r.checks));
  assert.deepEqual(r.gpus.map((g) => g.name), ['GPU-0', 'GPU-1', 'GPU-2']);
});

test('an x5c chain that includes the self-signed root verifies', async () => {
  const nv = await makeNvidia({ withRoot: true });
  const ev = await makeEvidence({ intel, nvidia: nv });
  assert.equal((await run(ev)).status, HOP2_STATUS.VERIFIED);
});

test('an RSA intermediate that signs the leaf with RSA verifies (NVIDIA\u2019s real chain shape)', async () => {
  const nv = await makeNvidia({ rsaIntermediate: true });
  assert.equal((await run(await makeEvidence({ intel, nvidia: nv }))).status, HOP2_STATUS.VERIFIED);
});

test('a server-reported tcb_status is ignored', async () => {
  const ev = await evidence({ mutate: (e) => { e.cpu.tcb_status = 'Revoked'; } });
  assert.equal((await run(ev)).status, HOP2_STATUS.VERIFIED);
  const ev2 = await evidence({ collateralOpts: { platformTdxSvn2: 3 }, mutate: (e) => { e.cpu.tcb_status = 'UpToDate'; } });
  assert.equal((await run(ev2)).status, HOP2_STATUS.INVALID);
});


test('digest is checked before parsing', async () => {
  const ev = await evidence();
  const tampered = Uint8Array.from(ev.raw);
  tampered[tampered.length - 2] ^= 1;
  const r = await verifyHop2EvidenceWithTrust(tampered, ev.digest, {}, { nowMs: NOW }, trust(ev));
  assertInvalid(r, 'evidence_digest', /does not match/);
  assertInvalid(await verifyHop2Evidence(ev.raw, ev.digest.toUpperCase(), {}, { nowMs: NOW }), 'evidence_digest');
  assertInvalid(await verifyHop2Evidence(new Uint8Array(0), ev.digest, {}, { nowMs: NOW }), 'evidence_digest');
  const big = new Uint8Array((1 << 20) + 1);
  assertInvalid(await verifyHop2Evidence(big, hex(await sha256(big)), {}, { nowMs: NOW }), 'evidence_digest', /1 MiB/);
});

test('envelope rules', async () => {
  const cases = [
    [(e) => { e.v = 2; }, 'envelope', /version 2/],
    [(e) => { e.policy_sha256 = 'A'.repeat(64); }, 'envelope', /policy_sha256/],
    [(e) => { e.instance_id = '  '; }, 'envelope', /instance_id/],
    [(e) => { e.cpu.type = 'amd-sev'; }, 'envelope', /intel-tdx/],
    [(e) => { e.cpu.quote = 'not base64!'; }, 'envelope', /base64/],
    [(e) => { e.gpu.push({ type: 'nvidia-eat', token: e.gpu[0].token }); }, 'envelope', /1 nvidia-eat/],
    [(e) => { e.gpu = e.gpu.slice(0, 1); }, 'envelope', /at least 1 nvidia-eat-gpu/],
    [(e) => { e.gpu.push({ type: 'other', token: 'x' }); }, 'envelope'],
    [(e) => { delete e.binding.gpu_count; }, 'report_data_binding', /gpu_count is required/],
    [(e) => { e.binding.gpu_count = '1'; }, 'envelope'],
    [(e) => { e.nonce = 5; }, 'envelope'],
  ];
  for (const [mutate, check, re] of cases) {
    assertInvalid(await run(await evidence({ mutate })), check, re);
  }
});

test('evidence window: expired evidence fails now, and can be checked as of its issue time', async () => {
  const ev = await evidence({ verifiedAt: NOW - 3 * 3600 * 1000, tokenIssuedAt: NOW - 3 * 3600 * 1000 - 60 * 1000 });
  const now = await run(ev);
  assertInvalid(now, 'evidence_window', /expired/);
  assert.equal(now.expired, true);
  const hist = await run(ev, { opts: { asOfEvidenceTime: true } });
  assert.equal(hist.status, HOP2_STATUS.VERIFIED, JSON.stringify(hist.checks));
  assert.match(hist.claims.join(' '), /Historical check/);
  assertInvalid(await run(await evidence({ ttl: 31 * 60 * 1000 })), 'evidence_window');
  assertInvalid(await run(await evidence({ verifiedAt: NOW + 10 * 60 * 1000 })), 'evidence_window', /future/);
  // A historical check still refuses evidence from the future.
  const future = await evidence({ verifiedAt: NOW + 10 * 60 * 1000, tokenIssuedAt: NOW + 9 * 60 * 1000 });
  assertInvalid(await run(future, { opts: { asOfEvidenceTime: true } }), 'evidence_window', /future/);
});


test('a tampered or foreign-root quote fails', async () => {
  const ev = await evidence({
    mutate: (e) => {
      const q = Buffer.from(e.cpu.quote, 'base64');
      q[200] ^= 1; // inside the signed TD report body
      e.cpu.quote = q.toString('base64');
    },
  });
  assertInvalid(await run(ev), 'gpu_host_tdx_quote', /signature/);
  // Production trust (the pinned Intel root) refuses the synthetic root.
  const ok = await evidence();
  const r = await verifyHop2Evidence(ok.raw, ok.digest, {}, { nowMs: NOW });
  assertInvalid(r, 'gpu_host_tdx_quote');
});

test('TD attributes outside the allowlist fail', async () => {
  const ev = await evidence({ tdAttributes: [0, 0, 0, 0x10, 0x01, 0, 0, 0] });
  assertInvalid(await run(ev), 'gpu_host_tdx_quote', /disallowed attribute/);
});

test('binding rules', async () => {
  const other = hex(await sha256('other'));
  const cases = [
    [{ mutate: (e) => { e.binding.spki_sha256 = other; } }, /REPORT_DATA\[32:64\]/],
    [{ mutate: (e) => { e.binding.nras_nonce_hex = other; } }, /nras_nonce_hex/],
    [{ mutate: (e) => { e.binding.e2e_pubkey_b64 = b64(new Uint8Array(32)); } }, /nras_nonce_hex/],
    [{ mutate: (e) => { e.nonce = other; } }, /nras_nonce_hex/],
    [{ mutate: (e) => { e.binding.mrtd = '0'.repeat(96); } }, /binding.mrtd/],
    [{ mutate: (e) => { e.binding.rtmr3 = '0'.repeat(96); } }, /binding.rtmr3/],
    [{ mutate: (e) => { e.binding.report_data_layout = 'workload'; } }, /workload layout missing/],
    [{ mutate: (e) => { e.binding.report_data_layout = 'other'; } }, /unsupported report_data_layout/],
    [{ layout: 'workload', mutate: (e) => { e.binding.image_digest = other; } }, /workload commitment/],
    [{ layout: 'workload', mutate: (e) => { e.binding.workload_id = 'x'; } }, /workload commitment/],
    [{ layout: 'workload', mutate: (e) => { e.binding.report_data_layout = 'legacy'; } }, /legacy nonce commitment/],
    [{ layout: 'workload', mutate: (e) => { delete e.binding.nvswitch_evidence_raw_sha256; } }, /workload layout missing/],
  ];
  for (const [opts, re] of cases) assertInvalid(await run(await evidence(opts)), 'report_data_binding', re);
});


test('missing NVIDIA sources leave Hop 2 incomplete, never verified', async () => {
  const ev = await evidence();
  for (const sources of [{ jwks: null }, { nrasRootCRL: null }]) {
    const r = await run(ev, { sources });
    assert.equal(r.status, HOP2_STATUS.INCOMPLETE);
    assert.match(r.claims.join(' '), /Not verified/);
  }
});

test('NRAS token rules', async () => {
  const otherKey = await keyPair('P-384');
  const cases = [
    [{ gpuClaims: { measres: 'fail' } }, /measres/],
    [{ gpuClaims: { dbgstat: 'enabled' } }, /debug status/],
    [{ gpuClaims: { secboot: 1 } }, /secure boot/],
    [{ gpuClaims: { 'x-nvidia-gpu-arch-check': false } }, /arch-check is false/],
    [{ gpuClaims: { 'x-nvidia-attestation-warning': 'x' } }, /warning/],
    [{ gpuClaims: { hwmodel: '' } }, /hwmodel/],
    [{ gpuClaims: { eat_nonce: 'ab'.repeat(32) } }, /eat_nonce/],
    [{ gpuClaims: { iss: 'https://example.invalid' } }, /issuer/],
    [{ gpuClaims: { iat: true } }, /iat/],
    [{ gpuClaims: { exp: Math.floor(NOW / 1000) - 3600 } }, /expired/],
    [{ gpuClaims: { nbf: Math.floor(NOW / 1000) + 3600 } }, /not yet valid/],
    [{ tokenIssuedAt: NOW - 45 * 60 * 1000 }, /too old/],
    [{ overallClaims: { 'x-nvidia-overall-att-result': 'true' } }, /overall NVIDIA attestation result/],
    [{ overallClaims: { submods: { 'GPU-0': ['DIGEST', ['SHA256', 'ab'.repeat(32)]] } } }, /submods/],
    [{ boundGPUCount: 2 }, /gpu_count 2/],
    [{ gpuJwtOpts: { key: otherKey } }, /signature verification failed/],
    [{ gpuJwtOpts: { alg: 'ES256' } }, /alg=ES384/],
  ];
  for (const [opts, re] of cases) assertInvalid(await run(await evidence(opts)), 'nvidia_nras', re);
});

test('an unknown kid or a stale root CRL leaves Hop 2 incomplete and flags NVIDIA sources stale', async () => {
  const stale = await makeNvidia({ crlNextUpdate: NOW - 24 * 3600 * 1000 });
  for (const [ev, unknownKid] of [[await evidence({ gpuJwtOpts: { kid: 'unknown-kid' } }), true], [await makeEvidence({ intel, nvidia: stale }), undefined]]) {
    const r = await run(ev);
    assert.equal(r.status, HOP2_STATUS.INCOMPLETE, JSON.stringify(r.checks));
    assert.equal(r.nvidia_stale, true);
    assert.equal(r.nvidia_unknown_kid, unknownKid);
  }
  const forged = await run(await evidence({ gpuJwtOpts: { key: await keyPair('P-384') } }));
  assertInvalid(forged, 'nvidia_nras', /signature verification failed/);
  assert.equal(forged.nvidia_stale, undefined);
});

test('NRAS leaf must be a signing end-entity, and pathLenConstraint holds', async () => {
  for (const nv of [await makeNvidia({ leafCA: true }), await makeNvidia({ leafKU: 0x04 })]) {
    assertInvalid(await run(await makeEvidence({ intel, nvidia: nv })), 'nvidia_nras', /end-entity/);
  }
  const ok = await makeNvidia({ intPathLen: 0, withRoot: true, rootPathLen: 1 });
  assert.equal((await run(await makeEvidence({ intel, nvidia: ok }))).status, HOP2_STATUS.VERIFIED);
  const tight = await makeNvidia({ withRoot: true, rootPathLen: 0 });
  assertInvalid(await run(await makeEvidence({ intel, nvidia: tight })), 'nvidia_nras', /does not chain/);
});

test('certificate versions: extensions only in v3', async () => {
  const k = await keyPair();
  const base = { serial: '01', issuer: name('X'), subject: name('X'), notBefore: NOW - 1000, notAfter: NOW + 1000, point: k.point, signer: k };
  assert.equal(parseCertificate(await makeCert(base)).version, 3);
  const certs = [await makeCert({ ...base, version: 0 }), await makeCert({ ...base, version: 1 })];
  for (const version of [0, 1]) assert.throws(() => parseCertificate(certs[version]), /certificate version/);
});

test('a GPU token replaced after the overall token fails the submods check', async () => {
  const ev = await evidence({
    mutate: (e) => {
      const parts = e.gpu[1].token.split('.');
      e.gpu[1].token = `${parts[0]}.${parts[1]}.${parts[2].slice(0, -2)}${parts[2].endsWith('AA') ? 'BB' : 'AA'}`;
    },
  });
  assertInvalid(await run(ev), 'nvidia_nras', /submods/);
});

test('NVIDIA chain and CRL rules', async () => {
  const revoked = await makeNvidia({ revokeIntermediate: true });
  assertInvalid(await run(await makeEvidence({ intel, nvidia: revoked })), 'nvidia_nras', /revoked/);
  // Not anchored at the pinned key.
  const ev = await evidence();
  const foreign = { ...trust(ev), nrasRootKeysHex: [hex((await keyPair('P-384')).point)] };
  const r = await verifyHop2EvidenceWithTrust(ev.raw, ev.digest, { jwks: ev.nvidia.jwks, nrasRootCRL: ev.nvidia.rootCRL, collateral: async () => ev.collateral }, { nowMs: NOW }, foreign);
  assertInvalid(r, 'nvidia_nras', /pinned NVIDIA root/);
  // A CRL from another root.
  const other = await makeNvidia();
  assertInvalid(await run(ev, { sources: { nrasRootCRL: other.rootCRL } }), 'nvidia_nras', /root CRL is not signed/);
  // A leaf certificate outside its validity window.
  const stale = await makeNvidia({ leafNotAfter: NOW - 24 * 3600 * 1000 });
  assertInvalid(await run(await makeEvidence({ intel, nvidia: stale })), 'nvidia_nras', /does not chain/);
  // JWKS whose x5c holds only the leaf.
  const leafOnly = JSON.parse(new TextDecoder().decode(nvidia.jwks));
  leafOnly.keys[0].x5c = leafOnly.keys[0].x5c.slice(0, 1);
  assertInvalid(await run(ev, { sources: { jwks: new TextEncoder().encode(JSON.stringify(leafOnly)) } }), 'nvidia_nras', /2 to 4/);
});

test('the pinned NVIDIA root key is the app’s P-384 key', () => {
  assert.equal(NVIDIA_NRAS_ROOT_KEYS_HEX.length, 1);
  assert.match(NVIDIA_NRAS_ROOT_KEYS_HEX[0], /^04[0-9a-f]{192}$/);
});


test('no Intel collateral: every other check passes, but Hop 2 is only PARTIAL', async () => {
  const ev = await evidence({ collateral: null });
  const r = await run(ev, { sources: { collateral: async () => null } });
  assert.equal(r.status, HOP2_STATUS.PARTIAL);
  assert.equal(r.tcb.state, 'unavailable');
  assert.match(r.claims[0], /PCK certificate revocation and Intel patch level were NOT checked/);
  assert.doesNotMatch(r.claims[0], /^Genuine/);
  assert.match(r.claims.join(' '), /PCK revocation and the patch level for the GPU host were not checked/);
  const thrown = await run(ev, { sources: { collateral: async () => { throw new Error('offline'); } } });
  assert.equal(thrown.status, HOP2_STATUS.PARTIAL);
});

test('a PCK certificate only the stricter reader refuses leaves Hop 2 PARTIAL, not INVALID', async () => {
  const odd = await makeIntel({ platform: { ...PLATFORM, fmspc: null } });
  const ev = await makeEvidence({ intel: odd, nvidia, collateral: null });
  const oddRoot = await parseRoot(odd.rootDER);
  const r = await verifyHop2EvidenceWithTrust(ev.raw, ev.digest, { jwks: nvidia.jwks, nrasRootCRL: nvidia.rootCRL, collateral: async () => assert.fail('not fetched') }, { nowMs: NOW }, {
    ...trust(ev), dcapVerify: (raw, nowMs) => verifyDCAPQuoteWithRoot(raw, oddRoot, nowMs),
  });
  assert.equal(r.status, HOP2_STATUS.PARTIAL, JSON.stringify(r.checks));
  assert.match(r.tcb.detail, /could not be read/);
});

test('both PCK parsers agree on the synthetic PCK leaf and CA', async () => {
  const ev = await evidence();
  const inputs = quoteTCBInputs(parseTDXQuote(ev.quote));
  assert.equal(inputs.pck.fmspc, PLATFORM.fmspc);
  for (const [ours, der] of [[inputs.pckLeaf, intel.leafDER], [inputs.pckCA, intel.caDER]]) {
    const core = parsePCKCert(der);
    for (const k of ['subjectCN', 'isCA', 'subject', 'issuer', 'tbs', 'point', 'notBefore', 'notAfter', 'hasSGXExt']) assert.notEqual(core[k], undefined, k);
    assert.equal(pckFieldsAgree(ours, core), true);
  }
  assert.equal(pckFieldsAgree(inputs.pckLeaf, parsePCKCert(intel.caDER)), false);
});

test('the Intel root comes from the Go-parity verifier, fingerprint-checked', async () => {
  assert.equal(hex(await sha256(await pinnedIntelRootDER())), INTEL_SGX_ROOT_CA_SHA256);
  assert.equal(parseCertificate(await pinnedIntelRootDER()).subjectCN, 'Intel SGX Root CA');
});

test('Intel statuses: refused and accepted', async () => {
  const refused = [
    [{ revokeLeaf: true }, /PCK certificate is revoked/],
    [{ revokeCA: true }, /PCK CA certificate is revoked/],
    [{ platformTdxSvn2: 3 }, /OutOfDate/],
    [{ moduleStatus: 'Revoked' }, /Revoked/],
    [{ qeStatus: 'OutOfDateConfigurationNeeded' }, /OutOfDateConfigurationNeeded/],
    [{ platformStatus: 'SomethingNew' }, /unknown TCB status/],
  ];
  for (const [collateralOpts, re] of refused) {
    const r = await run(await evidence({ collateralOpts }));
    assertInvalid(r, 'gpu_host_intel_tcb', re);
    assert.equal(r.tcb.state, 'rejected');
  }
  const sw = await run(await evidence({ collateralOpts: { platformStatus: 'SWHardeningNeeded', advisoryIDs: ['INTEL-SA-00001'] } }));
  assert.equal(sw.status, HOP2_STATUS.VERIFIED);
  assert.equal(sw.tcb.status, 'SWHardeningNeeded');
  assert.deepEqual(sw.tcb.advisoryIDs, ['INTEL-SA-00001']);
  assert.match(sw.claims.join(' '), /software hardening is needed/);
});

test('untrusted or stale Intel collateral leaves the patch level unchecked', async () => {
  const otherSigner = await keyPair();
  const cases = [
    [{ tcbEvaluationDataNumber: 19 }, /older Intel TCB evaluation/],
    [{ qeEvaluationDataNumber: 21, tcbEvaluationDataNumber: 22 }, /different Intel TCB evaluations/],
    [{ nextUpdate: NOW - 24 * 3600 * 1000 }, /expired/],
    [{ crlNextUpdate: NOW - 24 * 3600 * 1000 }, /CRL is not valid/],
    [{ fmspc: '00a06f000001' }, /different platform/],
    [{ tcbSigner: otherSigner }, /signature does not verify/],
  ];
  for (const [collateralOpts, re] of cases) {
    const r = await run(await evidence({ collateralOpts }));
    assert.equal(r.status, HOP2_STATUS.PARTIAL, JSON.stringify(r.checks));
    assert.match(r.tcb.detail, re);
  }
  // Collateral from another root.
  const otherIntel = await makeIntel();
  const ev = await evidence();
  const r = await run(ev, { sources: { collateral: async () => makeCollateral(otherIntel) } });
  assert.equal(r.status, HOP2_STATUS.PARTIAL);
  // A TCB Info body whose member appears twice is refused.
  const dup = { ...ev.collateral, tcbInfo: new TextEncoder().encode(new TextDecoder().decode(ev.collateral.tcbInfo).replace('{"tcbInfo":', '{"tcbInfo":{},"tcbInfo":')) };
  const r2 = await run(ev, { sources: { collateral: async () => dup } });
  assert.equal(r2.status, HOP2_STATUS.PARTIAL);
  assert.match(r2.tcb.detail, /malformed/);
});

test('rawTopLevelMember returns exact member bytes once', () => {
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  assert.equal(dec.decode(rawTopLevelMember(enc.encode('{"a" : {"b":"}"} , "c":1}'), 'a')), '{"b":"}"}');
  assert.equal(dec.decode(rawTopLevelMember(enc.encode('{"a":[1,{"x":"\\""}],"b":2}'), 'a')), '[1,{"x":"\\""}]');
  assert.equal(rawTopLevelMember(enc.encode('{"a":1,"a":2}'), 'a'), null);
  assert.equal(rawTopLevelMember(enc.encode('[1]'), 'a'), null);
  assert.equal(rawTopLevelMember(enc.encode('{"b":1}'), 'a'), null);
});

test('certificate and CRL parsers read the synthetic profile', async () => {
  assert.equal(parseCertificate(intel.leafDER).serial, intel.leafSerial);
  const coll = await makeCollateral(intel, { revokeLeaf: true });
  assert.ok(parseCRL(coll.pckCRL).revokedSerials.has(intel.leafSerial));
});


test('the test trust entry is named only by the verifier, and the public entry ignores trust options', async () => {
  const offenders = [];
  const walk = (rel) => {
    for (const e of fs.readdirSync(new URL(`../${rel}/`, import.meta.url), { withFileTypes: true })) {
      const p = `${rel}/${e.name}`;
      if (e.isDirectory()) {
        if (!['node_modules', 'dist', '.git', 'test'].includes(e.name)) walk(p);
      } else if (/\.(mjs|js|cjs|html)$/.test(p) && p !== 'src/verify-hop2.mjs') {
        const text = fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
        if (text.includes('verifyHop2EvidenceWithTrust') || text.includes('trustForTesting')) offenders.push(p);
      }
    }
  };
  for (const d of ['src', 'api', 'verify', 'network', 'console', 'scripts', 'public']) {
    if (fs.existsSync(new URL(`../${d}/`, import.meta.url))) walk(d);
  }
  assert.deepEqual(offenders, []);
  // Synthetic roots passed to the public entry are ignored: the quote fails against the pinned Intel root.
  const ev = await evidence();
  const r = await verifyHop2Evidence(ev.raw, ev.digest, {}, { nowMs: NOW, trustForTesting: trust(ev), trust: trust(ev), pins: {} });
  assertInvalid(r, 'gpu_host_tdx_quote');
});

test('signature algorithm must match the issuer key type and curve', async () => {
  const leaf = parseCertificate(intel.leafDER);
  const ca = parseCertificate(intel.caDER);
  assert.equal(await isSignedBy(leaf, ca), true);
  assert.equal(ca.keyCurve, OID.prime256v1);
  // An EC issuer with a P-256 point but another curve OID, or a non-EC key type.
  assert.equal(await isSignedBy(leaf, { ...ca, keyCurve: OID.secp384r1 }), false);
  assert.equal(await isSignedBy(leaf, { ...ca, keyAlgorithm: OID.rsaEncryption }), false);
  // An EC issuer with an RSA signature OID.
  assert.equal(await isSignedBy({ ...leaf, signatureAlgorithm: OID.sha256WithRSA }, ca), false);
  // An RSA issuer with an ECDSA signature OID.
  const nv = await makeNvidia({ rsaIntermediate: true });
  const x5c = JSON.parse(new TextDecoder().decode(nv.jwks)).keys[0].x5c.map((c) => parseCertificate(Uint8Array.from(atob(c), (x) => x.charCodeAt(0))));
  assert.equal(x5c[1].keyAlgorithm, OID.rsaEncryption);
  assert.equal(await isSignedBy(x5c[0], x5c[1]), true);
  assert.equal(await isSignedBy({ ...x5c[0], signatureAlgorithm: OID.ecdsaWithSHA384 }, x5c[1]), false);
});

