import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { verifyDCAPQuoteWithRoot, parseRoot } from '../src/tdx-dcap-core.mjs';
import { verifyHop2EvidenceWithTrust, HOP2_STATUS } from '../src/verify-hop2.mjs';
import { parseReceipt, compareReceipt, receiptUncheckedFields, COMPARED_HOP2_FIELDS, UNCHECKED_HOP2_FIELDS } from '../src/verify-hop2-receipt.mjs';
import { parseEvidenceDigest, parseEvidenceParam, verifyURLFor } from '../src/verify-hop2-link.mjs';
import { badgeFor, receiptRowView, verifyWithNvidiaRetry } from '../src/verify-hop2-view.mjs';
import { NOW, makeEvidence, makeIntel, makeNvidia, keyPair, GPU_CLAIMS } from './hop2-synthetic.mjs';

const intel = await makeIntel();
const nvidia = await makeNvidia();
const testRoot = await parseRoot(intel.rootDER);
const evidence = () => makeEvidence({ intel, nvidia });
const run = (ev, collateral = ev.collateral) => verifyHop2EvidenceWithTrust(ev.raw, ev.digest, {
  jwks: ev.nvidia.jwks,
  nrasRootCRL: ev.nvidia.rootCRL,
  collateral: async () => collateral,
}, { nowMs: NOW }, {
  dcapVerify: (raw, nowMs) => verifyDCAPQuoteWithRoot(raw, testRoot, nowMs),
  intelRootDER: ev.intel.rootDER,
  nrasRootKeysHex: ev.nvidia.rootKeysHex,
});

test('evidence digests are exactly sha256:<64 lowercase hex>', () => {
  const h = 'ab'.repeat(32);
  assert.equal(parseEvidenceDigest(`sha256:${h}`), h);
  for (const bad of [h, `sha256:${h.toUpperCase()}`, `SHA256:${h}`, `sha256:${h}0`, `sha256:${h.slice(2)}`, ` sha256:${h}`, `sha256:${h}\n`, `sha256:${'g'.repeat(64)}`, null, 42]) {
    assert.equal(parseEvidenceDigest(bad), null, String(bad));
  }
});

test('deep link ?evidence= is read once and strictly', () => {
  const h = 'cd'.repeat(32);
  assert.deepEqual(parseEvidenceParam(`?evidence=sha256:${h}`), { digest: h });
  assert.deepEqual(parseEvidenceParam(`?evidence=sha256%3A${h}`), { digest: h });
  assert.deepEqual(parseEvidenceParam(''), {});
  assert.ok(parseEvidenceParam(`?evidence=sha256:${h}&evidence=sha256:${h}`).error);
  assert.ok(parseEvidenceParam(`?evidence=${h}`).error);
  assert.ok(parseEvidenceParam(`?evidence=sha256:${h.toUpperCase()}`).error);
  assert.equal(verifyURLFor(h), `https://malibu.tech/verify/?evidence=sha256:${h}`);
  assert.equal(verifyURLFor('xyz'), null);
});

const FIXTURE = (f) => fs.readFileSync(new URL(`./fixtures/hop2/${f}`, import.meta.url), 'utf8');
const RECEIPT = JSON.parse(FIXTURE('receipt-v1.example.json'));
const RECEIPT_ENCLAVE_ONLY = FIXTURE('receipt-v1.enclave-only.example.json');

test('the shared app receipt vectors parse, and record their source', () => {
  assert.match(FIXTURE('SOURCE'), /malibu-ios[\s\S]*449825078bbd0293271a8b3d297140d74774bbba/);
  const full = parseReceipt(FIXTURE('receipt-v1.example.json'));
  assert.equal(full.digest, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.deepEqual(full.problems, []);
  const enclaveOnly = parseReceipt(RECEIPT_ENCLAVE_ONLY);
  assert.equal(enclaveOnly.digest, null);
  assert.deepEqual(enclaveOnly.problems, []);
});

test('receipt key sets: both vectors share the v1 keys, and every hop2 key is compared or listed as unchecked', () => {
  const enclaveOnly = JSON.parse(RECEIPT_ENCLAVE_ONLY);
  const keys = (o) => Object.keys(o).sort();
  assert.deepEqual(keys(RECEIPT), ['claims', 'hop1', 'hop2', 'kind', 'note', 'schema', 'verify_url']);
  assert.deepEqual(keys(enclaveOnly), keys(RECEIPT));
  assert.deepEqual(keys(enclaveOnly.hop1), keys(RECEIPT.hop1));
  const covered = [...COMPARED_HOP2_FIELDS, ...UNCHECKED_HOP2_FIELDS, 'evidence_sha256'].sort();
  assert.deepEqual(keys(RECEIPT.hop2), covered);
});

test('receipt with Hop 2 yields its evidence digest; other fields stay claims', () => {
  const p = parseReceipt(JSON.stringify(RECEIPT));
  assert.equal(p.error, undefined);
  assert.equal(p.digest, RECEIPT.hop2.evidence_sha256.slice(7));
  assert.deepEqual(p.problems, []);
  const unchecked = receiptUncheckedFields(p.receipt).join(' ');
  assert.match(unchecked, /hop1/);
  assert.match(unchecked, /note and claims/);
});

test('enclave-only receipt names no evidence', () => {
  const p = parseReceipt(RECEIPT_ENCLAVE_ONLY);
  assert.equal(p.digest, null);
  assert.deepEqual(p.problems, []);
});

test('receipt problems and errors', () => {
  assert.ok(parseReceipt('not json').error);
  assert.ok(parseReceipt('{"schema":"other"}').error);
  assert.ok(parseReceipt(JSON.stringify({ ...RECEIPT, hop2: { ...RECEIPT.hop2, evidence_sha256: 'sha256:ABC' } })).error);
  const p = parseReceipt(JSON.stringify({ ...RECEIPT, verify_url: 'https://example.invalid/?evidence=x' }));
  assert.match(p.problems.join(' '), /verify_url/);
  assert.ok(parseReceipt('x'.repeat(70 * 1024)).error);
});

test('receipt claims are compared with the verified evidence', async () => {
  const ev = await evidence();
  const r = await run(ev);
  const receipt = {
    ...RECEIPT,
    hop2: {
      ...RECEIPT.hop2,
      evidence_sha256: `sha256:${ev.digest}`,
      policy_sha256: `sha256:${'a'.repeat(64)}`,
      gpu_host_mrtd: 'b'.repeat(96),
      gpu_host_rtmr: ['c', 'd', 'e', 'f'].map((c) => c.repeat(96)),
      evidence_verified_at: r.verified_at,
      evidence_expires_at: r.expires_at,
      gpus: [{ name: 'GPU-0', hwmodel: GPU_CLAIMS.hwmodel, driver: '1.0.0', measres: 'success', dbgstat: 'disabled', secboot: true }],
    },
  };
  const rows = compareReceipt(receipt, r);
  assert.ok(rows.length >= 10);
  assert.deepEqual(rows.filter((x) => !x.match).map((x) => x.field), []);
  // Go emits fractional (up to nanosecond) times and the app whole seconds: compared at whole seconds.
  const frac = (iso) => iso.replace(/(\.\d+)?Z$/, '.123456789Z');
  const nano = compareReceipt({ ...receipt, hop2: { ...receipt.hop2, evidence_verified_at: frac(r.verified_at) } }, r);
  assert.deepEqual(nano.filter((x) => !x.match).map((x) => x.field), []);
  const offBySecond = new Date(Date.parse(r.verified_at) + 1000).toISOString();
  assert.deepEqual(compareReceipt({ ...receipt, hop2: { ...receipt.hop2, evidence_verified_at: offBySecond } }, r).filter((x) => !x.match).map((x) => x.field), ['hop2.evidence_verified_at']);
  const lying = compareReceipt({ ...receipt, hop2: { ...receipt.hop2, layout: 'workload', gpus_bound_to_host: true } }, r);
  assert.deepEqual(lying.filter((x) => !x.match).map((x) => x.field), ['hop2.layout', 'hop2.gpus_bound_to_host']);
  assert.deepEqual(compareReceipt(receipt, { status: HOP2_STATUS.INVALID }), []);
  assert.deepEqual(compareReceipt(receipt, { ...r, status: HOP2_STATUS.INCOMPLETE }), []);
  // Against a PARTIAL result rows are compared but never shown as a green pass.
  const partial = await run(ev, null);
  assert.equal(partial.status, HOP2_STATUS.PARTIAL);
  const prow = compareReceipt(receipt, partial).find((x) => x.field === 'hop2.layout');
  assert.equal(prow.match, true);
  assert.deepEqual(receiptRowView(prow, partial.status), { passed: false, advisory: true, pill: 'MATCHES', detail: 'matches the evidence (not fully verified)' });
  assert.equal(receiptRowView(prow, HOP2_STATUS.VERIFIED).passed, true);
});

test('badges never say plain verified while software is unpinned, and mark historical checks', () => {
  const S = HOP2_STATUS;
  assert.deepEqual(badgeFor({ status: S.VERIFIED, measurements_pinned: false }), ['GENUINE HARDWARE · SOFTWARE NOT PINNED', 'is-pass']);
  assert.deepEqual(badgeFor({ status: S.VERIFIED, measurements_pinned: true }), ['HOP 2 VERIFIED', 'is-pass']);
  assert.match(badgeFor({ status: S.PARTIAL })[0], /PCK REVOCATION AND PATCH LEVEL NOT CHECKED/);
  assert.equal(badgeFor({ status: S.PARTIAL })[1], 'is-warn');
  assert.match(badgeFor({ status: S.VERIFIED, as_of_evidence_time: true })[0], /\(HISTORICAL\)$/);
  assert.deepEqual(badgeFor({ status: S.INVALID, as_of_evidence_time: true }), ['VERIFICATION FAILED', 'is-fail']);
});

test('the page passes fixed literal options to the verifier', () => {
  const page = fs.readFileSync(new URL('../src/verify-hop2-page.mjs', import.meta.url), 'utf8');
  const calls = page.match(/verifyHop2Evidence\([^;]*\)/g) || [];
  assert.ok(calls.length >= 1);
  for (const c of calls) assert.match(c, /\{ nowMs: Date\.now\(\), asOfEvidenceTime: (?:true|false|asOf) \}/);
});


test('an NVIDIA signing key still unknown after a fresh copy gets its own non-green badge', async () => {
  const ev = await makeEvidence({ intel, nvidia, gpuJwtOpts: { kid: 'unknown-kid' } });
  const fetched = [];
  const sources = async (fresh) => {
    fetched.push(fresh);
    return { jwks: ev.nvidia.jwks, nrasRootCRL: ev.nvidia.rootCRL };
  };
  const r = await verifyWithNvidiaRetry((nv) => run({ ...ev, nvidia: { ...ev.nvidia, jwks: nv.jwks, rootCRL: nv.nrasRootCRL } }), sources);
  assert.deepEqual(fetched, [false, true]);
  assert.equal(r.status, HOP2_STATUS.INCOMPLETE);
  assert.equal(r.nvidia_key_unknown, true);
  assert.deepEqual(badgeFor(r), ['NOT VERIFIED · NVIDIA SIGNING KEY UNKNOWN', 'is-fail']);
  assert.match(r.claims.join(' '), /not in NVIDIA’s published signing keys/);
  // A fresh copy that cannot be fetched is a source outage, not an unknown key.
  const outage = await verifyWithNvidiaRetry(
    (nv) => run({ ...ev, nvidia: { ...ev.nvidia, jwks: nv.jwks, rootCRL: nv.nrasRootCRL } }),
    async (fresh) => (fresh ? { jwks: null, nrasRootCRL: null } : { jwks: ev.nvidia.jwks, nrasRootCRL: ev.nvidia.rootCRL }),
  );
  assert.equal(outage.nvidia_key_unknown, undefined);
  assert.deepEqual(badgeFor(outage), ['NOT VERIFIED · SOURCE UNAVAILABLE', 'is-warn']);
  // A bad signature stays INVALID, without a retry.
  const forged = await makeEvidence({ intel, nvidia, gpuJwtOpts: { key: await keyPair('P-384') } });
  const seen = [];
  const bad = await verifyWithNvidiaRetry(() => run(forged), async (f) => { seen.push(f); return {}; });
  assert.deepEqual(seen, [false]);
  assert.equal(bad.status, HOP2_STATUS.INVALID);
  assert.deepEqual(badgeFor(bad), ['VERIFICATION FAILED', 'is-fail']);
});

test('a key found in the fresh copy verifies; a result that is not stale is not retried', async () => {
  const ev = await evidence();
  const seen = [];
  const ok = await verifyWithNvidiaRetry(() => run(ev), async (f) => { seen.push(f); return {}; });
  assert.deepEqual(seen, [false]);
  assert.equal(ok.status, HOP2_STATUS.VERIFIED);
  const unknown = await makeEvidence({ intel, nvidia, gpuJwtOpts: { kid: 'unknown-kid' } });
  let n = 0;
  const healed = await verifyWithNvidiaRetry(() => (n++ === 0 ? run(unknown) : run(ev)), async () => ({ jwks: ev.nvidia.jwks }));
  assert.equal(n, 2);
  assert.equal(healed.status, HOP2_STATUS.VERIFIED);
  assert.equal(healed.nvidia_key_unknown, undefined);
});

test('the Hop-2 card is the same on /verify and /network, and asks for an API key only on /verify', () => {
  const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const verifyHtml = read('verify/index.html');
  const networkHtml = read('network/index.html');
  const KEY_BLOCK = /<!-- hop2-key:start -->[\s\S]*?<!-- hop2-key:end -->/g;
  const keyBlocks = (html) => html.match(KEY_BLOCK) || [];
  assert.equal(keyBlocks(verifyHtml).length, 1);
  assert.match(keyBlocks(verifyHtml)[0], /id="hop2-api-key"[^>]*type="password"/);
  assert.equal((verifyHtml.match(/hop2-api-key/g) || []).length, keyBlocks(verifyHtml)[0].match(/hop2-api-key/g).length, 'the key input lives only in the marked block');
  assert.equal(keyBlocks(networkHtml).length, 1);
  assert.doesNotMatch(networkHtml, /hop2-api-key|type="password"/);
  assert.match(keyBlocks(networkHtml)[0], /href="\/verify\/#hop2"/);
  const card = (html) => {
    const m = html.replace(KEY_BLOCK, '').match(/<section class="verify-card" id="hop2"[\s\S]*?<\/section>/);
    assert.ok(m, 'hop2 card present');
    return m[0].replace(/\s+/g, ' ').trim();
  };
  assert.equal(card(networkHtml), card(verifyHtml));
});
