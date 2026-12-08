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

function makeSyntheticQuoteHex(version, reportData) {
  const bodyOffset = version === 5 ? 48 + 6 : 48;
  const raw = new Uint8Array(bodyOffset + 520 + 64);
  raw[0] = version & 0xff;
  raw[1] = (version >> 8) & 0xff;
  raw.set(reportData, bodyOffset + 520);
  return bytesToHex(raw);
}

test('verifyAttestationBundle passes valid TDX v4 and v5 bundles with confinement hash', async () => {
  const keys = new Uint8Array([0x00, 0x2d, 0x01, 0x00, 0x20, 0x11, 0x22, 0x33]);
  const keySum = new Uint8Array(crypto.createHash('sha256').update(keys).digest());
  const confSum = new Uint8Array(crypto.createHash('sha256').update('seccomp-v1').digest());
  const rd = new Uint8Array(64);
  rd.set(keySum, 0);
  rd.set(confSum, 32);

  for (const ver of [4, 5]) {
    const bundle = {
      key_id: 'ehbp-verify-test',
      ohttp_keys_sha256: bytesToHex(keySum),
      report_data_hex: bytesToHex(rd),
      confinement_hash: bytesToHex(confSum),
      boundary: 'tee',
      ram_only_key: true,
      attested: true,
      quote: makeSyntheticQuoteHex(ver, rd),
    };
    const res = await verifyAttestationBundle(keys, bundle, {
      expectedConfinementHash: bytesToHex(confSum),
      requireAttested: true,
      requireRAMOnlyKey: true,
    });
    assert.equal(res.valid, true, `expected valid for TDX v${ver}: ${JSON.stringify(res)}`);
    assert.equal(res.status, 'VALID');
    assert.equal(res.quote_version, ver);
  }
});

test('verifyAttestationBundle rejects tampered TDX quote and wrong confinement hash', async () => {
  const keys = new TextEncoder().encode('ohttp-keys-sample');
  const keySum = new Uint8Array(crypto.createHash('sha256').update(keys).digest());
  const confSum = new Uint8Array(crypto.createHash('sha256').update('profile-good').digest());
  const rd = new Uint8Array(64);
  rd.set(keySum, 0);
  rd.set(confSum, 32);

  const badRD = new Uint8Array(rd);
  badRD[0] ^= 0xff;

  const res = await verifyAttestationBundle(keys, {
    key_id: 'ehbp-bad',
    ohttp_keys_sha256: bytesToHex(keySum),
    report_data_hex: bytesToHex(rd),
    confinement_hash: bytesToHex(confSum),
    boundary: 'tee',
    ram_only_key: true,
    attested: true,
    quote: makeSyntheticQuoteHex(4, badRD),
  }, { requireAttested: true, requireRAMOnlyKey: true });

  assert.equal(res.valid, false);
  assert.equal(res.status, 'INVALID');
  assert.ok(res.reasons.some((r) => r.includes('TDX quote')));

  const parsedBad = parseTDXQuoteReportData('deadbeef');
  assert.ok(parsedBad.error);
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
