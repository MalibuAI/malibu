import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { verifyDCAPQuoteWithRoot, parseRoot } from '../src/tdx-dcap-core.mjs';
import { verifyHop2Evidence, HOP2_STATUS } from '../src/verify-hop2.mjs';
import { parseReceipt, compareReceipt, receiptUncheckedFields } from '../src/verify-hop2-receipt.mjs';
import { NOW, makeEvidence, makeIntel, makeNvidia, GPU_CLAIMS } from './hop2-synthetic.mjs';

const intel = await makeIntel();
const nvidia = await makeNvidia();
const testRoot = await parseRoot(intel.rootDER);
const evidence = () => makeEvidence({ intel, nvidia });
const run = (ev) => verifyHop2Evidence(ev.raw, ev.digest, {
  jwks: ev.nvidia.jwks,
  nrasRootCRL: ev.nvidia.rootCRL,
  collateral: async () => ev.collateral,
}, {
  nowMs: NOW,
  trustForTesting: {
    dcapVerify: (raw, nowMs) => verifyDCAPQuoteWithRoot(raw, testRoot, nowMs),
    intelRootDER: ev.intel.rootDER,
    nrasRootKeysHex: ev.nvidia.rootKeysHex,
  },
});

// ---------------------------------------------------------------------------
// Receipts
// ---------------------------------------------------------------------------

const RECEIPT = JSON.parse(fs.readFileSync(new URL('./fixtures/hop2/receipt-v1.synthetic.json', import.meta.url), 'utf8'));
const RECEIPT_ENCLAVE_ONLY = fs.readFileSync(new URL('./fixtures/hop2/receipt-v1.enclave-only.synthetic.json', import.meta.url), 'utf8');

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
  const lying = compareReceipt({ ...receipt, hop2: { ...receipt.hop2, layout: 'workload', gpus_bound_to_host: true } }, r);
  assert.deepEqual(lying.filter((x) => !x.match).map((x) => x.field), ['hop2.layout', 'hop2.gpus_bound_to_host']);
  assert.deepEqual(compareReceipt(receipt, { status: HOP2_STATUS.INVALID }), []);
});

// ---------------------------------------------------------------------------
// Page wiring
// ---------------------------------------------------------------------------

test('the page passes fixed literal options to the verifier', () => {
  const page = fs.readFileSync(new URL('../src/verify-hop2-page.mjs', import.meta.url), 'utf8');
  const calls = page.match(/verifyHop2Evidence\([^;]*\)/g) || [];
  assert.ok(calls.length >= 1);
  for (const c of calls) assert.match(c, /\{ nowMs: Date\.now\(\), asOfEvidenceTime: (?:true|false|asOf) \}/);
});

