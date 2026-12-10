import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { verifyDCAPQuote, verifyPCKChain, parseTDXQuote, DCAPError, INTEL_SGX_ROOT_CA_SHA256 } from '../src/tdx-dcap.mjs';
import { verifyDCAPQuoteWithRoot, pinnedIntelRoot, parseRoot } from '../src/tdx-dcap-core.mjs';
import { verifyAttestationBundle, bytesToHex } from '../src/verify-tee.mjs';

const NOW = Date.UTC(2026, 11, 10);

// Real Intel TDX quotes from google/go-tdx-guest (Apache-2.0); see test/fixtures/dcap/README.md.
// Trimmed to the signed length: the upstream v4 vector carries an unsigned test marker.
function loadQuote(name) {
  const raw = new Uint8Array(fs.readFileSync(new URL(`./fixtures/dcap/${name}`, import.meta.url)));
  const dv = new DataView(raw.buffer, raw.byteOffset);
  const signed = dv.getUint16(0, true) === 5 ? 48 + 6 + dv.getUint32(50, true) : 48 + 584;
  return raw.slice(0, signed + 4 + dv.getUint32(signed, true));
}

test('verifyDCAPQuote verifies real TDX v4 and v5 quotes to the pinned Intel root', async () => {
  for (const [file, version] of [['tdx_v4_quote.dat', 4], ['tdx_v5_quote.dat', 5]]) {
    const res = await verifyDCAPQuote(loadQuote(file), NOW);
    assert.equal(res.version, version);
    assert.equal(res.rootSha256, INTEL_SGX_ROOT_CA_SHA256);
    for (const k of ['mrtd', 'rtmr0', 'rtmr1', 'rtmr2', 'rtmr3', 'mrconfigid', 'mrowner', 'mrownerconfig']) assert.equal(res.measurements[k].length, 96, k);
  }
  const v5 = await verifyDCAPQuote(loadQuote('tdx_v5_quote.dat'), NOW);
  // Same MRTD the Go verifier (malibu-core verify/internal/tee) extracts, compared in full.
  assert.equal(v5.measurements.mrtd, '7348651a34b2d2d3462822e3a750ec6110125f36757c78480bbfc69cc0d21fb001a1ced3ee19747dda8f750c3bc8f876');
  assert.equal(v5.measurements.td_attributes, '0000001000000000');
});

test('verifyDCAPQuote rejects tampering in every signed region', async () => {
  const base = loadQuote('tdx_v4_quote.dat');
  const sigStart = 48 + 584 + 4;
  const certStart = sigStart + 64 + 64 + 6;
  const pemAt = new TextDecoder('latin1').decode(base).indexOf('-----BEGIN CERTIFICATE-----');
  // Same offsets and expected codes as Go's TestVerifyDCAPQuoteRejectsTampering.
  const flips = {
    report_data: [48 + 520, 'quote_signature'],
    mrtd: [48 + 136, 'quote_signature'],
    header_qe_vendor: [12, 'qe_identity'],
    quote_signature: [sigStart, 'quote_signature'],
    attestation_key: [sigStart + 64 + 5, 'qe_binding'],
    qe_report: [certStart + 10, 'qe_signature'],
    qe_report_sig: [certStart + 384 + 3, 'qe_signature'],
    pck_pem: [pemAt + 40, 'chain'],
    tee_type: [4, 'parse'],
  };
  const rejectsWith = (p, code, name) =>
    assert.rejects(p, (err) => {
      assert.ok(err instanceof DCAPError, `${name}: ${err}`);
      assert.equal(err.code, code, `${name}: ${err.message}`);
      return true;
    });
  for (const [name, [off, code]] of Object.entries(flips)) {
    const q = base.slice();
    q[off] ^= 1;
    await rejectsWith(verifyDCAPQuote(q, NOW), code, name);
  }
  await rejectsWith(verifyDCAPQuote(base.slice(0, base.length - 10), NOW), 'parse', 'truncated');
  for (const bad of [Number.NaN, '2050-01-01', Infinity]) {
    await rejectsWith(verifyDCAPQuote(base, bad), 'chain', `now=${bad}`);
  }
  const trailing = new Uint8Array(base.length + 1);
  trailing.set(base);
  trailing[base.length] = 1;
  await assert.rejects(verifyDCAPQuote(trailing, NOW), /trailing/);
  const padded = new Uint8Array(base.length + 64);
  padded.set(base);
  await verifyDCAPQuote(padded, NOW);
  const full = new Uint8Array(fs.readFileSync(new URL('./fixtures/dcap/tdx_v4_quote.dat', import.meta.url)));
  await assert.rejects(verifyDCAPQuote(full, NOW), /trailing/);
});

test('verifyPCKChain enforces validity and the pinned root', async () => {
  const q = parseTDXQuote(loadQuote('tdx_v4_quote.dat'));
  await assert.rejects(verifyPCKChain(q.pckChainPEM, Date.UTC(2050, 0, 1)));
  const text = new TextDecoder().decode(q.pckChainPEM).replace(/\0+$/, '');
  const pems = text.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g);
  const enc = (s) => new TextEncoder().encode(s);
  await assert.rejects(verifyPCKChain(enc(pems[0] + '\n' + pems[2]), NOW), /chain/);
  await assert.rejects(verifyPCKChain(enc(pems[0]), NOW));
  await verifyPCKChain(q.pckChainPEM, NOW);
});

test('verifyAttestationBundle reports DCAP status and enforces MRTD/RTMR pins', async () => {
  const raw = loadQuote('tdx_v5_quote.dat');
  const dcap = await verifyDCAPQuote(raw, NOW);
  const bundle = {
    report_data_hex: bytesToHex(dcap.reportData),
    boundary: 'tee',
    ram_only_key: true,
    attested: true,
    quote: bytesToHex(raw),
  };
  const m = dcap.measurements;
  const res = await verifyAttestationBundle(new Uint8Array([1]), bundle, {
    expectedMRTD: m.mrtd,
    expectedRTMR: [m.rtmr0, '', m.rtmr2, m.rtmr3.toUpperCase()],
    nowMs: NOW,
  });
  assert.equal(res.quote_signature_verified, true);
  assert.equal(res.tcb_status, 'not_evaluated');
  assert.deepEqual(res.tdx_measurements, m);
  for (const name of ['tdx_quote_dcap_signature', 'tdx_quote_report_data_binding', 'expected_mrtd', 'expected_rtmr0', 'expected_rtmr2', 'expected_rtmr3']) {
    assert.equal(res.checks.find((c) => c.name === name)?.passed, true, name);
  }
  // Synthetic keys cannot reproduce a real quote's report_data, so the bundle is INVALID overall.
  assert.equal(res.valid, false);

  const wrong = await verifyAttestationBundle(new Uint8Array([1]), bundle, { expectedRTMR: ['', '00'.repeat(48)], nowMs: NOW });
  assert.equal(wrong.checks.find((c) => c.name === 'expected_rtmr1')?.passed, false);
  const malformed = await verifyAttestationBundle(new Uint8Array([1]), bundle, { expectedMRTD: 'abcd', nowMs: NOW });
  assert.equal(malformed.checks.find((c) => c.name === 'expected_mrtd')?.passed, false);
});

// testdata/dcap/vectors.json is shared with malibu-core (verify/internal/tee/dcap_test.go);
// both verifiers must agree on every entry.
test('verifyDCAPQuote agrees with the Go verifier on the shared vector manifest', async () => {
  const fixture = (name) => new Uint8Array(fs.readFileSync(new URL(`./fixtures/dcap/${name}`, import.meta.url)));
  const manifest = JSON.parse(fs.readFileSync(new URL('./fixtures/dcap/vectors.json', import.meta.url), 'utf8'));
  const now = Date.parse(manifest.now);
  const roots = { intel: await pinnedIntelRoot() };
  for (const [name, path] of Object.entries(manifest.roots)) {
    if (path) roots[name] = await parseRoot(fixture(path));
  }
  for (const v of manifest.vectors) {
    let name = `${v.file}@${v.root}`;
    let raw = v.trim_to_signed ? loadQuote(v.file) : fixture(v.file);
    if (v.flip !== undefined) {
      raw = raw.slice();
      raw[v.flip] ^= 0x01;
      name += `^${v.flip}`;
    }
    assert.ok(roots[v.root], `${name}: unknown root`);
    const run = verifyDCAPQuoteWithRoot(raw, roots[v.root], now);
    if (v.valid) {
      const res = await run;
      assert.equal(res.version, v.version, name);
    } else {
      await assert.rejects(run, (err) => {
        assert.ok(err instanceof DCAPError, `${name}: ${err}`);
        assert.equal(err.code, v.error, `${name}: ${err.message}`);
        return true;
      });
    }
  }
});

// test/fixtures/dcap is a copy of verify/internal/tee/testdata/dcap in
// MalibuAI/malibu-core. SHA256SUMS is copied with it; a vector added or edited
// on one side without the other fails here (and in core's TestDCAPFixtureSums).
test('DCAP fixtures match the SHA256SUMS copied from malibu-core', async () => {
  const dir = new URL('./fixtures/dcap/', import.meta.url);
  const listed = new Map();
  for (const line of fs.readFileSync(new URL('SHA256SUMS', dir), 'utf8').trim().split('\n')) {
    const [sum, file] = line.split(/\s+/);
    listed.set(file, sum);
  }
  const actual = [];
  const walk = (rel) => {
    for (const e of fs.readdirSync(new URL(rel || '.', dir), { withFileTypes: true })) {
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(p);
      else if (/\.(dat|der)$/.test(e.name) || e.name === 'vectors.json') actual.push(p);
    }
  };
  walk('');
  assert.deepEqual(actual.sort(), [...listed.keys()].sort());
  for (const [file, sum] of listed) {
    const got = Buffer.from(await crypto.subtle.digest('SHA-256', fs.readFileSync(new URL(file, dir)))).toString('hex');
    assert.equal(got, sum, file);
  }
});

test('only src/tdx-dcap.mjs (and tests/scripts) import the root-injectable DCAP core', () => {
  const offenders = [];
  const walk = (rel) => {
    for (const e of fs.readdirSync(new URL(`../${rel}/`, import.meta.url), { withFileTypes: true })) {
      const p = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (/\.(mjs|js|html)$/.test(e.name) && p !== 'src/tdx-dcap.mjs' && p !== 'src/tdx-dcap-core.mjs'
        && fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').includes('tdx-dcap-core')) {
        offenders.push(p);
      }
    }
  };
  for (const e of fs.readdirSync(new URL('../', import.meta.url), { withFileTypes: true })) {
    if (e.isDirectory() && !['node_modules', 'dist', 'test', '.git', 'scripts'].includes(e.name)) walk(e.name);
    else if (/\.(mjs|js|html)$/.test(e.name) && fs.readFileSync(new URL(`../${e.name}`, import.meta.url), 'utf8').includes('tdx-dcap-core')) offenders.push(e.name);
  }
  assert.deepEqual(offenders, []);
});

// Synthetic quotes carry report_data = SHA256(SYNTH_KEYS) || 0^32 (see
// malibu-core testdata/dcap/gen/main.go), so they bind to known key bytes.
const SYNTH_KEYS = new TextEncoder().encode('malibu dcap synthetic ohttp-keys');
async function syntheticBundle(file) {
  const raw = new Uint8Array(fs.readFileSync(new URL(`./fixtures/dcap/synthetic/${file}`, import.meta.url)));
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', SYNTH_KEYS));
  const rd = new Uint8Array(64);
  rd.set(sum);
  return {
    raw,
    bundle: {
      ohttp_keys_sha256: bytesToHex(sum), report_data_hex: bytesToHex(rd), boundary: 'tee',
      ram_only_key: true, attested: true, quote: bytesToHex(raw),
    },
  };
}

test('bundle verdicts with a DCAP-verified quote match Go (PARTIAL, limitations, pins)', async () => {
  const root = await parseRoot(new Uint8Array(fs.readFileSync(new URL('./fixtures/dcap/synthetic/test_root.der', import.meta.url))));
  const opts = { nowMs: NOW, dcapVerifyForTesting: (raw, now) => verifyDCAPQuoteWithRoot(raw, root, now) };
  const { raw, bundle } = await syntheticBundle('good.dat');

  let res = await verifyAttestationBundle(SYNTH_KEYS, bundle, opts);
  assert.equal(res.status, 'PARTIAL', JSON.stringify(res.reasons));
  assert.equal(res.valid, true);
  assert.equal(res.quote_signature_verified, true);
  assert.equal(res.code_identity_pinned, false);
  assert.deepEqual(res.limitations, ['code_identity_not_pinned', 'tcb_not_evaluated']);
  assert.equal(res.tcb_status, 'not_evaluated');

  const m = res.tdx_measurements;
  const pinned = { ...opts, expectedMRTD: m.mrtd, expectedRTMR: [m.rtmr0, m.rtmr1, m.rtmr2, m.rtmr3] };
  res = await verifyAttestationBundle(SYNTH_KEYS, bundle, pinned);
  assert.equal(res.status, 'PARTIAL');
  assert.equal(res.code_identity_pinned, true);
  assert.deepEqual(res.limitations, ['tcb_not_evaluated']);

  res = await verifyAttestationBundle(SYNTH_KEYS, bundle, { ...pinned, expectedRTMR: [m.rtmr0, m.rtmr1, '00'.repeat(48), m.rtmr3] });
  assert.equal(res.status, 'INVALID');
  assert.equal(res.code_identity_pinned, false);

  const tampered = raw.slice();
  tampered[48 + 136] ^= 1;
  res = await verifyAttestationBundle(SYNTH_KEYS, { ...bundle, quote: bytesToHex(tampered) }, opts);
  assert.equal(res.status, 'INVALID');
  assert.equal(res.quote_signature_verified, false);

  const debug = await syntheticBundle('td_debug.dat');
  res = await verifyAttestationBundle(SYNTH_KEYS, debug.bundle, opts);
  assert.equal(res.status, 'INVALID');
});

test('bundle fields trim ASCII whitespace only, and case-variant keys are rejected (as in Go)', async () => {
  const { bundle } = await syntheticBundle('good.dat');
  const opts = { requireQuoteSignature: false, nowMs: NOW };
  let res = await verifyAttestationBundle(SYNTH_KEYS, { ...bundle, report_data_hex: ` \t${bundle.report_data_hex}\r\n` }, opts);
  assert.equal(res.valid, true, JSON.stringify(res.reasons));
  for (const ws of ['\ufeff', '\u0085']) {
    res = await verifyAttestationBundle(SYNTH_KEYS, { ...bundle, report_data_hex: ws + bundle.report_data_hex }, opts);
    assert.equal(res.status, 'INVALID', JSON.stringify(ws));
  }
  for (const extra of [{ Boundary: 'none' }, { ATTESTED: false }, { Quote: '00' }, { ohttp_key\u017f_sha256: '' }]) {
    res = await verifyAttestationBundle(SYNTH_KEYS, { ...bundle, ...extra }, opts);
    assert.equal(res.status, 'INVALID', Object.keys(extra)[0]);
    assert.ok(res.checks.some((c) => c.name === 'bundle_keys' && !c.passed));
  }
});
