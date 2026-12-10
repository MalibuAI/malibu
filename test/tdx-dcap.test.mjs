import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { verifyDCAPQuote, verifyPCKChain, parseTDXQuote, DCAPError, INTEL_SGX_ROOT_CA_SHA256 } from '../src/tdx-dcap.mjs';
import { verifyDCAPQuoteWithRoot, pinnedIntelRoot, parseRoot } from '../src/tdx-dcap-core.mjs';
import { verifyAttestationBundle, parseAttestationBundle, trimASCII, bytesToHex } from '../src/verify-tee.mjs';

const NOW = Date.UTC(2026, 11, 10);

// Real Intel TDX quotes from google/go-tdx-guest (Apache-2.0); see test/fixtures/dcap/README.md.
// Trimmed to the signed length: the upstream v4 vector carries an unsigned test marker.
// Binary fixtures are stored as "<file>.hex" (lowercase hex, wrapped) so they stay reviewable text.
//
// The synthetic/ and adversarial/ vectors are not committed: malibu-core
// generates them, freshly signed, on every run and its corpus test exports
// them. The "Verify DCAP parity" workflow points DCAP_GENERATED_DIR at that
// export; without it, the tests that need them are skipped.
const GENERATED = process.env.DCAP_GENERATED_DIR || '';
const isGenerated = (name) => /^(synthetic|adversarial)\//.test(name);
const needsGenerated = GENERATED ? {} : { skip: 'set DCAP_GENERATED_DIR to the vectors malibu-core generates (test/fixtures/dcap/README.md)' };

function readFixture(name) {
  const data = isGenerated(name)
    ? fs.readFileSync(path.join(GENERATED, name))
    : fs.readFileSync(new URL(`./fixtures/dcap/${name}`, import.meta.url));
  if (!name.endsWith('.hex')) return new Uint8Array(data);
  const hex = data.toString('utf8').replace(/\s+/g, '');
  // Buffer.from(…, 'hex') silently stops at the first bad character; fail instead (as Go does).
  if (!/^(?:[0-9a-f]{2})*$/.test(hex)) throw new Error(`${name}: not lowercase hex`);
  return new Uint8Array(Buffer.from(hex, 'hex'));
}

function loadQuote(name) {
  const raw = readFixture(name);
  const dv = new DataView(raw.buffer, raw.byteOffset);
  const signed = dv.getUint16(0, true) === 5 ? 48 + 6 + dv.getUint32(50, true) : 48 + 584;
  return raw.slice(0, signed + 4 + dv.getUint32(signed, true));
}

test('verifyDCAPQuote verifies real TDX v4 and v5 quotes to the pinned Intel root', async () => {
  for (const [file, version] of [['tdx_v4_quote.dat.hex', 4], ['tdx_v5_quote.dat.hex', 5]]) {
    const res = await verifyDCAPQuote(loadQuote(file), NOW);
    assert.equal(res.version, version);
    assert.equal(res.rootSha256, INTEL_SGX_ROOT_CA_SHA256);
    for (const k of ['mrtd', 'rtmr0', 'rtmr1', 'rtmr2', 'rtmr3', 'mrconfigid', 'mrowner', 'mrownerconfig']) assert.equal(res.measurements[k].length, 96, k);
  }
  const v5 = await verifyDCAPQuote(loadQuote('tdx_v5_quote.dat.hex'), NOW);
  // Same MRTD the Go verifier (malibu-core verify/internal/tee) extracts, compared in full.
  assert.equal(v5.measurements.mrtd, '7348651a34b2d2d3462822e3a750ec6110125f36757c78480bbfc69cc0d21fb001a1ced3ee19747dda8f750c3bc8f876');
  assert.equal(v5.measurements.td_attributes, '0000001000000000');
});

test('verifyDCAPQuote rejects tampering in every signed region', async () => {
  const base = loadQuote('tdx_v4_quote.dat.hex');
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
  const full = readFixture('tdx_v4_quote.dat.hex');
  await assert.rejects(verifyDCAPQuote(full, NOW), /trailing/);
});

test('verifyPCKChain enforces validity and the pinned root', async () => {
  const q = parseTDXQuote(loadQuote('tdx_v4_quote.dat.hex'));
  await assert.rejects(verifyPCKChain(q.pckChainPEM, Date.UTC(2050, 0, 1)));
  const text = new TextDecoder().decode(q.pckChainPEM).replace(/\0+$/, '');
  const pems = text.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g);
  const enc = (s) => new TextEncoder().encode(s);
  await assert.rejects(verifyPCKChain(enc(pems[0] + '\n' + pems[2]), NOW), /chain/);
  await assert.rejects(verifyPCKChain(enc(pems[0]), NOW));
  await verifyPCKChain(q.pckChainPEM, NOW);
});

test('verifyAttestationBundle reports DCAP status and enforces MRTD/RTMR pins', needsGenerated, async () => {
  const root = await parseRoot(readFixture('synthetic/test_root.der.hex'));
  const hook = { nowMs: NOW, dcapVerifyForTesting: (q, now) => verifyDCAPQuoteWithRoot(q, root, now) };
  const { raw, bundle } = await syntheticBundle('good.dat.hex');
  const m = (await verifyDCAPQuoteWithRoot(raw, root, NOW)).measurements;
  const res = await verifyAttestationBundle(SYNTH_KEYS, bundle, {
    ...hook,
    expectedMRTD: m.mrtd,
    expectedRTMR: [m.rtmr0, '', m.rtmr2, m.rtmr3.toUpperCase()],
  });
  assert.equal(res.quote_signature_verified, true);
  assert.equal(res.tcb_status, 'not_evaluated');
  assert.deepEqual(res.tdx_measurements, m);
  for (const name of ['tdx_quote_dcap_signature', 'tdx_quote_report_data_binding', 'expected_mrtd', 'expected_rtmr0', 'expected_rtmr2', 'expected_rtmr3']) {
    assert.equal(res.checks.find((c) => c.name === name)?.passed, true, name);
  }
  assert.equal(res.status, 'PARTIAL');

  const wrong = await verifyAttestationBundle(SYNTH_KEYS, bundle, { ...hook, expectedRTMR: ['', '00'.repeat(48)] });
  assert.equal(wrong.checks.find((c) => c.name === 'expected_rtmr1')?.passed, false);
  const malformed = await verifyAttestationBundle(SYNTH_KEYS, bundle, { ...hook, expectedMRTD: 'abcd' });
  assert.equal(malformed.checks.find((c) => c.name === 'expected_mrtd')?.passed, false);
});

// testdata/dcap/vectors.json is shared with malibu-core (verify/internal/tee/dcap_test.go);
// both verifiers must agree on every entry.
test('verifyDCAPQuote agrees with the Go verifier on the shared vector manifest', async () => {
  const fixture = readFixture;
  const manifest = JSON.parse(fs.readFileSync(new URL('./fixtures/dcap/vectors.json', import.meta.url), 'utf8'));
  const now = Date.parse(manifest.now);
  const roots = { intel: await pinnedIntelRoot() };
  for (const [name, file] of Object.entries(manifest.roots)) {
    if (file && (GENERATED || !isGenerated(file))) roots[name] = await parseRoot(fixture(file));
  }
  // Without the generated vectors only the committed (real Intel) entries run.
  const vectors = manifest.vectors.filter((v) => GENERATED || !isGenerated(v.file));
  assert.ok(vectors.length >= 4);
  for (const v of vectors) {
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
      else if (e.name.endsWith('.hex') || e.name === 'vectors.json') actual.push(p);
    }
  };
  walk('');
  assert.deepEqual(actual.sort(), [...listed.keys()].sort());
  for (const [file, sum] of listed) {
    const got = Buffer.from(await crypto.subtle.digest('SHA-256', fs.readFileSync(new URL(file, dir)))).toString('hex');
    assert.equal(got, sum, file);
  }
});

test('test-root paths are unreachable from production code', () => {
  // The root-injectable core is imported only by src/tdx-dcap.mjs, and the
  // test DCAP hook is named only where verify-tee.mjs defines it.
  const rules = [
    ['tdx-dcap-core', new Set(['src/tdx-dcap.mjs', 'src/tdx-dcap-core.mjs'])],
    ['dcapVerifyForTesting', new Set(['src/verify-tee.mjs'])],
  ];
  const offenders = [];
  const scan = (p) => {
    if (!/\.(mjs|js|html)$/.test(p)) return;
    const text = fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
    for (const [needle, allowed] of rules) if (!allowed.has(p) && text.includes(needle)) offenders.push(`${p}: ${needle}`);
  };
  const walk = (rel) => {
    for (const e of fs.readdirSync(new URL(`../${rel}/`, import.meta.url), { withFileTypes: true })) {
      const p = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else scan(p);
    }
  };
  for (const e of fs.readdirSync(new URL('../', import.meta.url), { withFileTypes: true })) {
    if (e.isDirectory() && !['node_modules', 'dist', 'test', '.git', 'scripts'].includes(e.name)) walk(e.name);
    else if (e.isFile()) scan(e.name);
  }
  assert.deepEqual(offenders, []);
});

// Synthetic quotes carry report_data = SHA256(SYNTH_KEYS) || 0^32 (see
// malibu-core verify/internal/tee/internal/dcapgen/synthetic), so they bind to known key bytes.
const SYNTH_KEYS = new TextEncoder().encode('malibu dcap synthetic ohttp-keys');
async function syntheticBundle(file) {
  const raw = readFixture(`synthetic/${file}`);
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

test('bundle verdicts with a DCAP-verified quote match Go (PARTIAL, limitations, pins)', needsGenerated, async () => {
  const root = await parseRoot(readFixture('synthetic/test_root.der.hex'));
  const opts = { nowMs: NOW, dcapVerifyForTesting: (raw, now) => verifyDCAPQuoteWithRoot(raw, root, now) };
  const { raw, bundle } = await syntheticBundle('good.dat.hex');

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
  assertOnlyDCAPFailure('tampered', res, 'quote_signature');

  const debug = await syntheticBundle('td_debug.dat.hex');
  res = await verifyAttestationBundle(SYNTH_KEYS, debug.bundle, opts);
  assert.equal(res.status, 'INVALID');
  assertOnlyDCAPFailure('debug TD', res, 'td_policy');
});

// Same as Go's assertOnlyDCAPFailure: the case fails for the reason it names.
function assertOnlyDCAPFailure(name, res, code) {
  const failed = res.checks.filter((c) => !c.passed);
  assert.equal(failed.length, 1, `${name}: ${JSON.stringify(failed)}`);
  assert.equal(failed[0].name, 'tdx_quote_dcap_signature', name);
  assert.match(failed[0].detail, new RegExp(`${code}:|${code}\\b`), name);
}

test('bundle fields trim ASCII whitespace only, and malformed bundles are bundle_format (as in Go)', needsGenerated, async () => {
  const { bundle } = await syntheticBundle('good.dat.hex');
  const opts = { requireQuoteSignature: false, nowMs: NOW };
  let res = await verifyAttestationBundle(SYNTH_KEYS, { ...bundle, report_data_hex: ` \t${bundle.report_data_hex}\r\n` }, opts);
  assert.equal(res.valid, true, JSON.stringify(res.reasons));
  for (const ws of ['\ufeff', '\u0085']) {
    res = await verifyAttestationBundle(SYNTH_KEYS, { ...bundle, report_data_hex: ws + bundle.report_data_hex }, opts);
    assert.equal(res.status, 'INVALID', JSON.stringify(ws));
  }
  const json = JSON.stringify(bundle);
  res = await verifyAttestationBundle(SYNTH_KEYS, json, opts);
  assert.equal(res.valid, true, JSON.stringify(res.reasons));
  res = await verifyAttestationBundle(SYNTH_KEYS, new TextEncoder().encode(` \n${json}\n`), opts);
  assert.equal(res.valid, true, JSON.stringify(res.reasons));
  // The same inputs Go's TestParseAttestationBundleIsStrict rejects.
  const bad = [
    { ...bundle, Boundary: 'none' }, { ...bundle, ATTESTED: false }, { ...bundle, Quote: '00' }, { ...bundle, 'ohttp_key\u017f_sha256': '' },
    { ...bundle, key_id: 123 }, { ...bundle, event_log: { a: 1 } }, { ...bundle, attested: 'true' }, { ...bundle, confinement_hash: [] },
    [], null, 'x',
  ];
  for (const b of bad) {
    for (const input of [b, JSON.stringify(b)]) {
      res = await verifyAttestationBundle(SYNTH_KEYS, input, opts);
      assert.equal(res.status, 'INVALID', JSON.stringify(input));
      assert.deepEqual(res.checks.map((c) => c.name), ['bundle_format'], JSON.stringify(input));
    }
  }
  const rawBad = [
    json.replace(/}$/, ',"ram_only_key":null}'),
    json.replace(/}$/, ',"bound\\u0061ry":"tee"}'),
    '\ufeff' + json, `${json} {}`, json.slice(0, -1), '',
    '{"":1,"":2}', '{"\\ud800":1,"\\udbff":2}', '{"\\ud800":1,"\ufffd":2}', '{"a":"\ud800"}',
    `{"x":${'['.repeat(10000)}${']'.repeat(10000)}}`,
  ];
  for (const text of rawBad) {
    res = await verifyAttestationBundle(SYNTH_KEYS, text, opts);
    assert.deepEqual(res.checks.map((c) => c.name), ['bundle_format'], text.slice(-40));
  }
  assert.equal(parseAttestationBundle(new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(json)])).error, 'attestation bundle is not valid JSON');
  // Invalid UTF-8 is rejected (Go: utf8.Valid), and nesting up to Go's limit is accepted.
  const enc = (t) => new TextEncoder().encode(t);
  for (const bytes of [new Uint8Array([...enc('{"'), 0xe2, 0x82, ...enc('":1}')]), new Uint8Array([...enc('{"key_id":"'), 0xff, ...enc('"}')])]) {
    assert.equal(parseAttestationBundle(bytes).error, 'attestation bundle is not valid UTF-8');
  }
  assert.ok(parseAttestationBundle(`{"x":${'['.repeat(9999)}${']'.repeat(9999)}}`).bundle);
  assert.equal(parseAttestationBundle('{"key_id":"\\ud800"}').bundle.key_id, '\ufffd');
  assert.ok(parseAttestationBundle('{"a":{"boundary":1,"boundary":2},"b":["boundary","boundary"]}').bundle, 'nested duplicates are not top-level');
});

test('non-string pins and over-long RTMR arrays fail instead of being skipped', needsGenerated, async () => {
  const { bundle } = await syntheticBundle('good.dat.hex');
  const opts = { requireQuoteSignature: false, nowMs: NOW };
  for (const [extra, check] of [
    [{ expectedMRTD: 123 }, 'expected_mrtd'],
    [{ expectedRTMR: [7] }, 'expected_rtmr0'],
    [{ expectedRTMR: ['', '', '', '', 'zz'] }, 'expected_rtmr'],
    [{ expectedMROwner: {} }, 'expected_mrowner'],
    [{ expectedConfinementHash: 5 }, 'expected_confinement_hash'],
  ]) {
    const res = await verifyAttestationBundle(SYNTH_KEYS, bundle, { ...opts, ...extra });
    assert.equal(res.status, 'INVALID', check);
    assert.ok(res.checks.some((c) => c.name === check && !c.passed), check);
  }
});

test('trimASCII is linear on long whitespace runs', () => {
  const s = `a${' \t'.repeat(200000)}a`;
  const t0 = performance.now();
  assert.equal(trimASCII(s), s);
  assert.equal(trimASCII(`  ${s}\n`), s);
  assert.ok(performance.now() - t0 < 500);
});

test('a genuine quote replayed next to another key does not vouch for it (as in Go)', async () => {
  const raw = loadQuote('tdx_v5_quote.dat.hex');
  const genuine = await verifyDCAPQuote(raw, NOW);
  const keys = new TextEncoder().encode('attacker hpke keys');
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', keys));
  const rd = new Uint8Array(64);
  rd.set(sum);
  const m = genuine.measurements;
  const res = await verifyAttestationBundle(keys, {
    ohttp_keys_sha256: bytesToHex(sum), report_data_hex: bytesToHex(rd), boundary: 'tee', attested: true, ram_only_key: true, quote: bytesToHex(raw),
  }, { nowMs: NOW, expectedMRTD: m.mrtd, expectedRTMR: [m.rtmr0, m.rtmr1, m.rtmr2, m.rtmr3] });
  assert.equal(res.status, 'INVALID');
  assert.equal(res.quote_signature_verified, false);
  assert.equal(res.code_identity_pinned, false);
  assert.equal(res.tdx_measurements, undefined);
  for (const name of ['tdx_quote_report_data_binding', 'expected_mrtd', 'expected_rtmr0', 'expected_rtmr3']) {
    assert.ok(res.checks.some((c) => c.name === name && !c.passed), name);
  }
  // The whole genuine bundle copied unchanged (report_data_hex matches the
  // quote) and served next to other keys, with or without their real hash.
  for (const keysSha of [bytesToHex(genuine.reportData.slice(0, 32)), bytesToHex(sum)]) {
    const copied = await verifyAttestationBundle(keys, {
      ohttp_keys_sha256: keysSha, report_data_hex: bytesToHex(genuine.reportData), boundary: 'tee', attested: true, ram_only_key: true, quote: bytesToHex(raw),
    }, { nowMs: NOW, expectedMRTD: m.mrtd, expectedRTMR: [m.rtmr0, m.rtmr1, m.rtmr2, m.rtmr3] });
    assert.equal(copied.status, 'INVALID');
    assert.equal(copied.quote_signature_verified, false);
    assert.equal(copied.code_identity_pinned, false);
    assert.equal(copied.tdx_measurements, undefined);
    assert.equal(copied.pck_root_sha256, undefined);
    for (const name of ['report_data_keys_binding', 'expected_mrtd', 'expected_rtmr0', 'expected_rtmr3']) {
      assert.ok(copied.checks.some((c) => c.name === name && !c.passed), `copied ${name}`);
    }
    assert.match(copied.checks.find((c) => c.name === 'tdx_quote_report_data_binding').detail, /not bound to the served key/);
  }
  // Only an own dcapVerifyForTesting property is honoured.
  const inherited = await verifyAttestationBundle(keys, {
    ohttp_keys_sha256: bytesToHex(sum), report_data_hex: bytesToHex(rd), boundary: 'tee', attested: true, ram_only_key: true, quote: bytesToHex(raw),
  }, Object.create({ dcapVerifyForTesting: async () => { throw new Error('inherited hook used'); } }, { nowMs: { value: NOW, enumerable: true } }));
  assert.ok(!JSON.stringify(inherited.checks).includes('inherited hook used'));
  const nullRTMR = await verifyAttestationBundle(keys, { ohttp_keys_sha256: bytesToHex(sum), report_data_hex: bytesToHex(rd) }, { requireAttested: false, requireRAMOnlyKey: false, expectedRTMR: null });
  assert.equal(nullRTMR.checks.some((c) => c.name === 'expected_rtmr'), false);
});
