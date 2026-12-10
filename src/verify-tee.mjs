/**
 * Client- and server-side Intel TDX + EHBP (SPEC-054) attestation verifier.
 *
 * Scope: verifies the Intel DCAP ECDSA-P256 quote signature, Intel TD Quoting
 * Enclave identity, PCK certificate chain against a pinned Intel SGX Root CA,
 * and non-debug TD policy (see tdx-dcap.mjs; SPEC-054-R006), constant-time
 * Web Crypto `report_data` binding (`SHA256(ohttp-keys) || confinement_hash`),
 * and optional MRTD / RTMR0-3 pins. `quote_signature_verified` is true only
 * when the full DCAP chain verified. TCB level, QE Identity TCB levels, and
 * PCK CRL collateral are not evaluated (`tcb_status: "not_evaluated"`).
 */

import {
  verifyDCAPQuote,
  parseTDXQuoteBody,
  MEASUREMENT_HEX_LENGTH,
  TCB_STATUS_NOT_EVALUATED,
} from './tdx-dcap.mjs';

export const REPORT_DATA_SIZE = 64;

/** Trims ASCII whitespace only (space, tab, CR, LF), the same set as Go's trimASCII. */
export function trimASCII(s) {
  return s.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
}

const BUNDLE_KEYS = [
  'key_id', 'ohttp_keys_sha256', 'report_data_hex', 'confinement_hash', 'model_weight_root_hash',
  'binary_zdr_proof_sha256', 'boundary', 'ram_only_key', 'attested', 'quote', 'event_log',
];

/**
 * Go's encoding/json matches keys case-insensitively and JSON.parse does not,
 * so a key that differs from a bundle field only in case would read
 * differently in the CLI and here. Both verifiers reject such bundles.
 */
function caseVariantKey(bundle) {
  if (!bundle || typeof bundle !== 'object') return '';
  for (const key of Object.keys(bundle)) {
    // Go's EqualFold also folds U+017F (long s) to s and U+212A (Kelvin) to k.
    const folded = key.replace(/\u017f/g, 's').toLowerCase();
    const field = BUNDLE_KEYS.find((f) => f !== key && f === folded);
    if (field) return `attestation JSON key "${key}" differs from field "${field}" only in case`;
  }
  return '';
}

/** Result statuses (same as Go): PARTIAL = every required check passed, but see limitations. */
export const STATUS = Object.freeze({ VALID: 'VALID', PARTIAL: 'PARTIAL', INVALID: 'INVALID' });
export const LIMITATION = Object.freeze({
  NO_DCAP_QUOTE: 'quote_not_dcap_verified',
  CODE_NOT_PINNED: 'code_identity_not_pinned',
  TCB_NOT_EVALUATED: 'tcb_not_evaluated',
});
// Pins that together identify the TD image and app.
const CODE_IDENTITY_PINS = ['expected_mrtd', 'expected_rtmr0', 'expected_rtmr1', 'expected_rtmr2', 'expected_rtmr3'];
const TDX_BODY_REPORT_DATA_OFFSET = 520;

export function hexToBytes(hex) {
  if (typeof hex !== 'string') return null;
  const clean = trimASCII(hex).toLowerCase();
  if (!clean || clean.length % 2 !== 0 || !/^[0-9a-f]+$/.test(clean)) {
    return null;
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function constantTimeEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function sha256Bytes(data) {
  const buf = await globalThis.crypto.subtle.digest('SHA-256', data);
  return new Uint8Array(buf);
}

/**
 * Extracts 64-byte report_data and quote version (4 or 5) from a hex-encoded
 * Intel TDX quote (structural only; layout owned by parseTDXQuoteBody).
 */
export function parseTDXQuoteReportData(quoteHex) {
  const raw = hexToBytes(quoteHex);
  if (!raw) return { error: 'TDX quote is empty or invalid hex' };
  try {
    const { version, body } = parseTDXQuoteBody(raw);
    return { version, reportData: body.slice(TDX_BODY_REPORT_DATA_OFFSET, TDX_BODY_REPORT_DATA_OFFSET + REPORT_DATA_SIZE) };
  } catch (err) {
    return { error: err?.message || String(err), version: err?.version };
  }
}

/**
 * Verifies cryptographic binding between RFC 9458 ohttp-keys bytes and a
 * Malibu /v1/ehbp/attestation JSON bundle.
 */
export async function verifyAttestationBundle(ohttpKeysBytes, bundle, opts = {}) {
  const {
    expectedConfinementHash = '',
    requireAttested = true,
    requireRAMOnlyKey = true,
    requireQuoteSignature = true,
    expectedMRTD = '',
    expectedRTMR = [],
    expectedMRConfigID = '',
    expectedMROwner = '',
    expectedMROwnerConfig = '',
    nowMs = Date.now(),
    // Tests only: verifies quotes under a test root. Production callers never set it.
    dcapVerifyForTesting = null,
  } = opts;

  const boundary = typeof bundle?.boundary === 'string' ? trimASCII(bundle.boundary).toLowerCase() : '';
  const ramOnlyKey = bundle?.ram_only_key === true;
  const attested = bundle?.attested === true;
  const keyId = typeof bundle?.key_id === 'string' ? bundle.key_id : '';
  const confinementHash = typeof bundle?.confinement_hash === 'string' ? trimASCII(bundle.confinement_hash).toLowerCase() : '';

  const checks = [];
  const reasons = [];
  const caseVariant = caseVariantKey(bundle);
  const pass = (name, detail) => checks.push({ name, passed: true, detail });
  const fail = (name, reason) => {
    checks.push({ name, passed: false, detail: reason });
    reasons.push(reason);
  };

  let computedKeysHex = '';
  let reportDataHex = '';
  let quoteVersion = null;
  let quoteSignatureVerified = false;
  let tdxMeasurements = null;
  let pckRootSha256 = '';
  let tcbStatus = '';

  if (!ohttpKeysBytes || ohttpKeysBytes.length === 0) {
    fail('ohttp_keys_present', 'ohttp-keys payload is empty');
  } else {
    const keySum = await sha256Bytes(ohttpKeysBytes);
    computedKeysHex = bytesToHex(keySum);

    const claimedKeys = hexToBytes(bundle?.ohttp_keys_sha256);
    if (!claimedKeys || claimedKeys.length !== 32 || !constantTimeEqual(keySum, claimedKeys)) {
      fail('ohttp_keys_sha256', 'bundle ohttp_keys_sha256 does not match SHA256(ohttp-keys)');
    } else {
      pass('ohttp_keys_sha256', computedKeysHex);
    }

    const rdBytes = hexToBytes(bundle?.report_data_hex);
    if (!rdBytes || rdBytes.length !== REPORT_DATA_SIZE) {
      fail('report_data_format', 'report_data_hex must be 128 hex characters (64 bytes)');
    } else {
      reportDataHex = bytesToHex(rdBytes);
      if (!constantTimeEqual(keySum, rdBytes.slice(0, 32))) {
        fail('report_data_keys_binding', 'report_data[0:32] does not match SHA256(ohttp-keys)');
      } else {
        pass('report_data_keys_binding', 'report_data[0:32] == SHA256(ohttp-keys)');
      }

      const zero32 = new Uint8Array(32);
      if (confinementHash) {
        const confBytes = hexToBytes(confinementHash);
        if (!confBytes || confBytes.length !== 32) {
          fail('confinement_hash_format', 'confinement_hash must be 64 hex characters');
        } else if (!constantTimeEqual(confBytes, rdBytes.slice(32, 64))) {
          fail('report_data_confinement_binding', 'report_data[32:64] does not match confinement_hash');
        } else {
          pass('report_data_confinement_binding', bytesToHex(confBytes));
        }
      } else if (!constantTimeEqual(zero32, rdBytes.slice(32, 64))) {
        fail('report_data_confinement_binding', 'report_data[32:64] is non-zero without confinement_hash');
      } else {
        pass('report_data_confinement_binding', 'zeroed (no confinement profile hash declared)');
      }

      const wantConf = typeof expectedConfinementHash === 'string' ? trimASCII(expectedConfinementHash) : '';
      if (wantConf) {
        const wantBytes = hexToBytes(wantConf);
        if (!wantBytes || wantBytes.length !== 32 || !constantTimeEqual(wantBytes, rdBytes.slice(32, 64))) {
          fail('expected_confinement_hash', 'report_data[32:64] does not match pinned confinement hash');
        } else {
          pass('expected_confinement_hash', bytesToHex(wantBytes));
        }
      }

      if (requireAttested) {
        if (boundary !== 'tee' && boundary !== 'enclave') {
          fail('enclave_boundary', `boundary "${boundary}" is not a hardware enclave (want "tee" or "enclave")`);
        } else {
          pass('enclave_boundary', boundary);
        }
      }

      const hasQuote = typeof bundle?.quote === 'string' && trimASCII(bundle.quote).length > 0;
      if (attested || requireAttested || hasQuote) {
        if (!attested || !hasQuote) {
          fail('tdx_quote_present', 'TDX hardware attestation quote is missing or unattested');
        } else {
          let quotedRD = null;
          const rawQuote = hexToBytes(bundle.quote);
          if (!rawQuote) {
            fail('tdx_quote_parse', 'tdx quote is not valid hex');
          } else try {
            const dcap = await (dcapVerifyForTesting || verifyDCAPQuote)(rawQuote, nowMs);
            quoteSignatureVerified = true;
            pckRootSha256 = dcap.rootSha256;
            tcbStatus = TCB_STATUS_NOT_EVALUATED; // Intel PCS TCB collateral is not evaluated yet
            tdxMeasurements = dcap.measurements;
            quoteVersion = dcap.version;
            quotedRD = dcap.reportData;
            pass('tdx_quote_dcap_signature', `TDX v${dcap.version} quote: ECDSA-P256 signature, Intel TD QE identity, PCK chain to pinned Intel SGX Root CA, non-debug TD (TCB status not evaluated)`);
          } catch (err) {
            const msg = `Intel DCAP verification failed: ${err?.message || err}`;
            if (requireQuoteSignature) {
              fail('tdx_quote_dcap_signature', msg);
            } else {
              checks.push({ name: 'tdx_quote_dcap_signature', passed: false, advisory: true, detail: `not required (advisory); ${msg}` });
            }
            const parsed = parseTDXQuoteReportData(bundle.quote);
            if (parsed.version !== undefined) quoteVersion = parsed.version;
            if (parsed.error) {
              fail('tdx_quote_parse', parsed.error);
            } else {
              quotedRD = parsed.reportData;
            }
          }
          if (quotedRD) {
            if (!constantTimeEqual(quotedRD, rdBytes)) {
              fail('tdx_quote_report_data_binding', 'TDX quote embedded report_data does not match report_data_hex');
            } else {
              pass('tdx_quote_report_data_binding', `TDX v${quoteVersion} report_data binding matches${quoteSignatureVerified ? '' : ' (structural only; Intel DCAP signature not verified)'}`);
            }
          }
        }
      }
    }
  }

  // Pins in a fixed order (same as Go's measurementPins).
  const rtmrPins = Array.isArray(expectedRTMR) ? expectedRTMR : [];
  const pins = [
    ['expected_mrtd', 'mrtd', expectedMRTD],
    ...[0, 1, 2, 3].map((i) => [`expected_rtmr${i}`, `rtmr${i}`, rtmrPins[i]]),
    ['expected_mrconfigid', 'mrconfigid', expectedMRConfigID],
    ['expected_mrowner', 'mrowner', expectedMROwner],
    ['expected_mrownerconfig', 'mrownerconfig', expectedMROwnerConfig],
  ];
  const matched = new Set();
  for (const [name, field, want] of pins) {
    if (typeof want !== 'string' || !trimASCII(want)) continue;
    const wantBytes = hexToBytes(want);
    if (!wantBytes || wantBytes.length * 2 !== MEASUREMENT_HEX_LENGTH) {
      fail(name, `${name} pin must be ${MEASUREMENT_HEX_LENGTH} hex characters`);
    } else if (!quoteSignatureVerified || !tdxMeasurements) {
      fail(name, 'measurement pins require a DCAP-verified TDX quote');
    } else if (!constantTimeEqual(wantBytes, hexToBytes(tdxMeasurements[field]))) {
      fail(name, `${field} does not match DCAP-verified quote measurement`);
    } else {
      matched.add(name);
      pass(name, bytesToHex(wantBytes));
    }
  }
  const codeIdentityPinned = quoteSignatureVerified && CODE_IDENTITY_PINS.every((n) => matched.has(n));

  if (requireRAMOnlyKey) {
    if (!ramOnlyKey) {
      fail('ram_only_key', 'enclave does not report ram_only_key=true');
    } else {
      pass('ram_only_key', 'ephemeral RAM-only HPKE keypair');
    }
  }

  if (caseVariant) fail('bundle_keys', caseVariant);

  const valid = reasons.length === 0;
  const limitations = [];
  if (valid) {
    if (!quoteSignatureVerified) {
      limitations.push(LIMITATION.NO_DCAP_QUOTE);
    } else {
      if (!codeIdentityPinned) limitations.push(LIMITATION.CODE_NOT_PINNED);
      if (tcbStatus === TCB_STATUS_NOT_EVALUATED) limitations.push(LIMITATION.TCB_NOT_EVALUATED);
    }
  }
  return {
    valid,
    status: !valid ? STATUS.INVALID : limitations.length ? STATUS.PARTIAL : STATUS.VALID,
    quote_signature_verified: quoteSignatureVerified,
    key_id: keyId,
    ohttp_keys_sha256: computedKeysHex,
    report_data_hex: reportDataHex,
    confinement_hash: confinementHash,
    boundary,
    ram_only_key: ramOnlyKey,
    attested,
    quote_version: quoteVersion,
    // Omitted (like Go's omitempty) unless the quote is DCAP-verified.
    ...(quoteSignatureVerified
      ? { tdx_measurements: tdxMeasurements, pck_root_sha256: pckRootSha256, tcb_status: tcbStatus }
      : {}),
    code_identity_pinned: codeIdentityPinned,
    ...(limitations.length ? { limitations } : {}),
    checks,
    reasons,
  };
}
