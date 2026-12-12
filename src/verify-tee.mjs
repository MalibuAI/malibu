/**
 * Client- and server-side Intel TDX + EHBP (SPEC-054) attestation verifier.
 *
 * Scope: verifies the Intel DCAP ECDSA-P256 quote signature, Intel TD Quoting
 * Enclave identity, PCK certificate chain against a pinned Intel SGX Root CA,
 * and TD policy (see tdx-dcap.mjs; SPEC-054-R006), constant-time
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
  const ws = (c) => c === 0x20 || c === 0x09 || c === 0x0d || c === 0x0a;
  let a = 0;
  let b = s.length;
  while (a < b && ws(s.charCodeAt(a))) a++;
  while (b > a && ws(s.charCodeAt(b - 1))) b--;
  return s.slice(a, b);
}

const BUNDLE_STRING_FIELDS = [
  'key_id', 'ohttp_keys_sha256', 'report_data_hex', 'confinement_hash', 'model_weight_root_hash',
  'binary_zdr_proof_sha256', 'boundary', 'quote', 'event_log',
];
const BUNDLE_BOOL_FIELDS = ['ram_only_key', 'attested'];
const BUNDLE_FIELDS = [...BUNDLE_STRING_FIELDS, ...BUNDLE_BOOL_FIELDS];

/**
 * Checks a parsed bundle object the way Go's ParseAttestationBundle does: a
 * plain object, no key that differs from a bundle field only in letter case
 * (Go's encoding/json matches keys case-insensitively; JSON.parse does not),
 * and bundle fields of the right JSON type (null means absent). Unknown keys
 * are ignored. Returns an error message or ''.
 */
function bundleObjectError(bundle) {
  if (!bundle || typeof bundle !== 'object' || Array.isArray(bundle)) return 'attestation bundle is not a JSON object';
  for (const key of Object.keys(bundle)) {
    // Go's EqualFold also folds U+017F (long s) to s and U+212A (Kelvin) to k.
    const folded = key.replace(/\u017f/g, 's').toLowerCase();
    const field = BUNDLE_FIELDS.find((f) => f !== key && f === folded);
    if (field) return `attestation bundle key "${key}" differs from field "${field}" only in case`;
  }
  for (const f of BUNDLE_FIELDS) {
    const v = bundle[f];
    if (v === undefined || v === null) continue;
    const want = BUNDLE_BOOL_FIELDS.includes(f) ? 'boolean' : 'string';
    if (typeof v !== want) return `attestation bundle field "${f}" has the wrong JSON type (${Array.isArray(v) ? 'array' : typeof v})`;
  }
  return '';
}

// Go's encoding/json limit: nesting deeper than this (the top-level object counts as 1) is rejected.
const MAX_JSON_DEPTH = 10000;

/**
 * Lone UTF-16 surrogates become U+FFFD, as encoding/json does for unpaired
 * \\uD800-\\uDFFF escapes, so keys and values compare as they do in Go.
 */
function wellFormed(s) {
  return s.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD');
}

/**
 * Scans a JSON object text that already parses. Returns { duplicate } with the
 * first duplicate top-level key (compared after wellFormed, as Go does), or
 * { tooDeep: true }, or {}.
 */
function scanTopLevel(text) {
  const seen = new Set();
  let depth = 0;
  let expectKey = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      if (depth === 1 && expectKey) {
        const key = wellFormed(JSON.parse(text.slice(i, j + 1)));
        if (seen.has(key)) return { duplicate: key };
        seen.add(key);
        expectKey = false;
      }
      i = j;
    } else if (c === '{' || c === '[') {
      depth++;
      if (depth > MAX_JSON_DEPTH) return { tooDeep: true };
      if (depth === 1) expectKey = true;
    } else if (c === '}' || c === ']') {
      depth--;
    } else if (c === ',' && depth === 1) {
      expectKey = true;
    }
  }
  return {};
}

/**
 * Strictly parses an attestation bundle body (string or bytes), matching Go's
 * ParseAttestationBundle: a single JSON object (a leading byte-order mark is
 * rejected), no duplicate top-level keys, no case-variant keys, and bundle
 * fields of the right JSON type. Returns { bundle } or { error }.
 */
export function parseAttestationBundle(input) {
  let text;
  try {
    // Invalid UTF-8 is rejected: encoding/json and TextDecoder replace it differently.
    text = typeof input === 'string' ? input : new TextDecoder('utf-8', { ignoreBOM: true, fatal: true }).decode(input);
  } catch {
    return { error: 'attestation bundle is not valid UTF-8' };
  }
  if (wellFormed(text) !== text) return { error: 'attestation bundle is not valid UTF-8' };
  let bundle;
  try {
    bundle = JSON.parse(text);
  } catch {
    return { error: 'attestation bundle is not valid JSON' };
  }
  const objErr = bundleObjectError(bundle);
  if (objErr) return { error: objErr };
  const scan = scanTopLevel(text);
  if (scan.tooDeep) return { error: 'attestation bundle exceeds the maximum JSON nesting depth' };
  if (scan.duplicate !== undefined) return { error: `attestation bundle has duplicate key ${JSON.stringify(scan.duplicate)}` };
  // String fields as Go decodes them (unpaired surrogate escapes become U+FFFD).
  for (const f of BUNDLE_STRING_FIELDS) if (typeof bundle[f] === 'string') bundle[f] = wellFormed(bundle[f]);
  return { bundle };
}

function bundleFormatResult(error) {
  return {
    valid: false,
    status: 'INVALID',
    quote_signature_verified: false,
    code_identity_pinned: false,
    checks: [{ name: 'bundle_format', passed: false, detail: error }],
    reasons: [error],
  };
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
  const clean = asciiLower(trimASCII(hex));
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

/** Lowercases ASCII letters only (as Go's verifier does), leaving other text unchanged. */
export function asciiLower(s) {
  return s.replace(/[A-Z]+/g, (m) => m.toLowerCase());
}

// Checks that run before the quote; all must pass, and
// report_data_keys_binding must be present, for a quote to vouch for the key.
const KEY_BINDING_CHECKS = new Set([
  'ohttp_keys_present', 'ohttp_keys_sha256', 'report_data_format',
  'report_data_keys_binding', 'confinement_hash_format', 'report_data_confinement_binding',
]);

function keyBindingPassed(checks) {
  let bound = false;
  for (const c of checks) {
    if (!KEY_BINDING_CHECKS.has(c.name)) continue;
    if (!c.passed) return false;
    if (c.name === 'report_data_keys_binding') bound = true;
  }
  return bound;
}

/**
 * Verifies cryptographic binding between RFC 9458 ohttp-keys bytes and a
 * Malibu /v1/ehbp/attestation JSON bundle.
 */
export async function verifyAttestationBundle(ohttpKeysBytes, bundleInput, opts = {}) {
  // Raw JSON (string or bytes) is parsed strictly; an already-parsed object is
  // checked for the same field rules (duplicate keys are no longer visible then).
  const parsedBundle = typeof bundleInput === 'string' || bundleInput instanceof Uint8Array
    ? parseAttestationBundle(bundleInput)
    : { bundle: bundleInput, error: bundleObjectError(bundleInput) };
  if (parsedBundle.error) return bundleFormatResult(parsedBundle.error);
  const { bundle } = parsedBundle;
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
  } = opts;
  // Tests only: replaces Intel DCAP verification (used to verify quotes under
  // a test root). It is reachable through this exported options object, so
  // callers must never pass untrusted options; production callers in this
  // repository pass fixed literals (a test enforces that). Only an own
  // property counts, never one inherited through a prototype.
  const dcapVerifyForTesting = Object.hasOwn(opts, 'dcapVerifyForTesting') ? opts.dcapVerifyForTesting : null;

  const boundary = typeof bundle?.boundary === 'string' ? asciiLower(trimASCII(bundle.boundary)) : '';
  const ramOnlyKey = bundle?.ram_only_key === true;
  const attested = bundle?.attested === true;
  const keyId = typeof bundle?.key_id === 'string' ? bundle.key_id : '';
  const confinementHash = typeof bundle?.confinement_hash === 'string' ? asciiLower(trimASCII(bundle.confinement_hash)) : '';

  const checks = [];
  const reasons = [];
  const pass = (name, detail) => checks.push({ name, passed: true, detail });
  const fail = (name, reason) => {
    checks.push({ name, passed: false, detail: reason });
    reasons.push(reason);
  };
  if (expectedConfinementHash !== undefined && expectedConfinementHash !== null && typeof expectedConfinementHash !== 'string') {
    fail('expected_confinement_hash', 'expected confinement hash must be a hex string');
  }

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
          let dcap = null;
          const rawQuote = hexToBytes(bundle.quote);
          if (!rawQuote) {
            fail('tdx_quote_parse', 'tdx quote is not valid hex');
          } else try {
            dcap = await (dcapVerifyForTesting || verifyDCAPQuote)(rawQuote, nowMs);
            quoteVersion = dcap.version;
            quotedRD = dcap.reportData;
            pass('tdx_quote_dcap_signature', `TDX v${dcap.version} quote: ECDSA-P256 signature, Intel TD QE identity, PCK chain to pinned Intel SGX Root CA, TD policy (non-debug, non-migratable, no reserved TD-under-debug attribute bits, Intel-signed TDX module) (TCB status not evaluated)`);
          } catch (err) {
            dcap = null;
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
              if (dcap && keyBindingPassed(checks)) {
                // Only a DCAP-verified quote bound to the served key vouches for
                // it (same as Go): a genuine quote, or a whole genuine bundle,
                // replayed next to another key must not report as verified,
                // expose measurements, or pass pins.
                quoteSignatureVerified = true;
                pckRootSha256 = dcap.rootSha256;
                tcbStatus = TCB_STATUS_NOT_EVALUATED; // Intel PCS TCB collateral is not evaluated yet
                tdxMeasurements = dcap.measurements;
              }
              const note = quoteSignatureVerified ? ''
                : dcap ? ' (DCAP-verified quote, but not bound to the served key; it vouches for nothing)'
                  : ' (structural only; Intel DCAP signature not verified)';
              pass('tdx_quote_report_data_binding', `TDX v${quoteVersion} report_data binding matches${note}`);
            }
          }
        }
      }
    }
  }

  // Pins in a fixed order (same as Go's measurementPins). Go's typed options
  // cannot hold a non-string pin or more than four RTMRs; such options fail here.
  const rtmrPins = Array.isArray(expectedRTMR) ? expectedRTMR : [];
  if (expectedRTMR !== null && (!Array.isArray(expectedRTMR) || expectedRTMR.length > 4)) fail('expected_rtmr', 'expectedRTMR must be an array of at most 4 pins');
  const pins = [
    ['expected_mrtd', 'mrtd', expectedMRTD],
    ...[0, 1, 2, 3].map((i) => [`expected_rtmr${i}`, `rtmr${i}`, rtmrPins[i]]),
    ['expected_mrconfigid', 'mrconfigid', expectedMRConfigID],
    ['expected_mrowner', 'mrowner', expectedMROwner],
    ['expected_mrownerconfig', 'mrownerconfig', expectedMROwnerConfig],
  ];
  const matched = new Set();
  for (const [name, field, want] of pins) {
    if (want === undefined || want === null || want === '') continue;
    if (typeof want !== 'string') {
      fail(name, `${name} pin must be a hex string`);
      continue;
    }
    if (!trimASCII(want)) continue;
    const wantBytes = hexToBytes(want);
    if (!wantBytes || wantBytes.length * 2 !== MEASUREMENT_HEX_LENGTH) {
      fail(name, `${name} pin must be ${MEASUREMENT_HEX_LENGTH} hex characters`);
    } else if (!quoteSignatureVerified || !tdxMeasurements) {
      fail(name, 'measurement pins require a DCAP-verified TDX quote bound to the served key');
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

// ---------------------------------------------------------------------------
// dstack event log replay (RTMR0-3), compose_hash and MRCONFIGID binding.
//
// dstack extends each RTMR as RTMR_i = SHA-384(RTMR_i || digest), starting from
// 48 zero bytes. Runtime events in RTMR3 (event_type 0x08000001) carry
// digest = SHA-384(u32le(event_type) || ":" || event || ":" || payload), so the
// compose-hash, app-id, instance-id and key-provider values in the log are
// exactly what RTMR3 measured once the replay matches the DCAP-verified quote.
// Firmware events in RTMR0-2 are replayed but their digests are not recomputed.
// ---------------------------------------------------------------------------

export const DSTACK_RUNTIME_EVENT_TYPE = 0x08000001;
const MAX_EVENT_LOG_ENTRIES = 4096;
const RTMR_SIZE = 48;
const MR_CONFIG_V3_DOMAIN = 'dstack-mr-config-v3:';

export async function sha384Bytes(data) {
  const buf = await globalThis.crypto.subtle.digest('SHA-384', data);
  return new Uint8Array(buf);
}

function concatBytes(...parts) {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

const isLowerHex = (s, bytes) => typeof s === 'string' && /^[0-9a-f]*$/.test(s) && s.length % 2 === 0
  && (bytes === undefined || s.length === bytes * 2);

/**
 * Parses a dstack event log (the bundle's `event_log` JSON string, or an
 * already-parsed array). Returns { events } or { error }.
 */
export function parseEventLog(input) {
  let list = input;
  if (typeof input === 'string') {
    try {
      list = JSON.parse(input);
    } catch {
      return { error: 'event_log is not valid JSON' };
    }
  }
  if (!Array.isArray(list)) return { error: 'event_log is not a JSON array' };
  if (list.length === 0) return { error: 'event_log is empty' };
  if (list.length > MAX_EVENT_LOG_ENTRIES) return { error: `event_log has more than ${MAX_EVENT_LOG_ENTRIES} entries` };
  const events = [];
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e || typeof e !== 'object' || Array.isArray(e)) return { error: `event_log[${i}] is not an object` };
    const { imr, event_type: type, digest } = e;
    const event = e.event ?? '';
    const payload = e.event_payload ?? '';
    if (!Number.isInteger(imr) || imr < 0 || imr > 3) return { error: `event_log[${i}].imr must be 0-3` };
    if (!Number.isInteger(type) || type < 0 || type > 0xffffffff) return { error: `event_log[${i}].event_type must be a u32` };
    if (!isLowerHex(digest, RTMR_SIZE)) return { error: `event_log[${i}].digest must be 96 lowercase hex characters` };
    if (typeof event !== 'string') return { error: `event_log[${i}].event must be a string` };
    if (!isLowerHex(payload)) return { error: `event_log[${i}].event_payload must be lowercase hex` };
    events.push({ imr, event_type: type, digest, event, event_payload: payload });
  }
  return { events };
}

/** Replays parsed events into RTMR0-3 (hex strings). */
export async function replayEventLog(events) {
  const rtmr = [0, 1, 2, 3].map(() => new Uint8Array(RTMR_SIZE));
  for (const e of events) {
    rtmr[e.imr] = await sha384Bytes(concatBytes(rtmr[e.imr], hexToBytes(e.digest)));
  }
  return rtmr.map(bytesToHex);
}

/** SHA-384(u32le(event_type) || ":" || event || ":" || payload) for a dstack runtime event. */
export async function runtimeEventDigest(eventType, event, payloadHex) {
  const typeBytes = new Uint8Array(4);
  new DataView(typeBytes.buffer).setUint32(0, eventType, true);
  const enc = new TextEncoder();
  const colon = enc.encode(':');
  const payload = payloadHex ? hexToBytes(payloadHex) : new Uint8Array(0);
  return bytesToHex(await sha384Bytes(concatBytes(typeBytes, colon, enc.encode(event), colon, payload)));
}

/**
 * RFC 8785 (JCS) form of a dstack MrConfigV3 document. Every value here is a
 * lowercase hex string, a key-provider name, the integer version, an integer
 * app_epoch or an array of hex strings, so sorted keys and no whitespace is
 * the whole of JCS for it.
 */
export function canonicalMrConfigV3(doc) {
  const members = Object.keys(doc).sort().filter((k) => doc[k] !== undefined).map((k) => {
    const v = doc[k];
    return `${JSON.stringify(k)}:${Array.isArray(v) ? `[${v.map((x) => JSON.stringify(x)).join(',')}]` : JSON.stringify(v)}`;
  });
  return `{${members.join(',')}}`;
}

/** 0x03 || SHA-256("dstack-mr-config-v3:" || 0x00 || JCS(doc)) || 0^15, as hex. */
export async function mrConfigIdV3(doc) {
  const enc = new TextEncoder();
  const digest = await sha256Bytes(concatBytes(enc.encode(MR_CONFIG_V3_DOMAIN), new Uint8Array([0]), enc.encode(canonicalMrConfigV3(doc))));
  const out = new Uint8Array(48);
  out[0] = 3;
  out.set(digest, 1);
  return bytesToHex(out);
}

/**
 * The MrConfigV3 documents the measured RTMR3 values allow. dstack fills
 * app_id, compose_hash, key_provider, key_provider_id and instance_id from the
 * same values it measures in RTMR3; init_script_hashes ([] when the compose
 * declares no init scripts), gpu_policy_hash and app_epoch are optional, so
 * each combination is tried. Non-empty init_script_hashes are not in the
 * event log and cannot be rebuilt here.
 */
function mrConfigV3Candidates(values) {
  const base = { version: 3, compose_hash: values.compose_hash, key_provider: values.key_provider };
  if (values.app_id) base.app_id = values.app_id;
  if (values.key_provider_id) base.key_provider_id = values.key_provider_id;
  if (values.instance_id) base.instance_id = values.instance_id;
  const out = [];
  for (const init of [undefined, []]) {
    for (const gpu of values.gpu_policy_hash ? [undefined, values.gpu_policy_hash] : [undefined]) {
      for (const epoch of values.app_epoch !== undefined ? [undefined, values.app_epoch] : [undefined]) {
        out.push({ ...base, init_script_hashes: init, gpu_policy_hash: gpu, app_epoch: epoch });
      }
    }
  }
  return out;
}

/**
 * Verifies a dstack event log against DCAP-verified TDX measurements:
 * replays RTMR0-3, recomputes every RTMR3 runtime event digest, extracts the
 * measured compose_hash and rebuilds MRCONFIGID (dstack v1 or v3 layout).
 * `measurements` must come from a DCAP-verified quote bound to the served key
 * (verifyAttestationBundle's tdx_measurements); anything else vouches for nothing.
 */
export async function verifyEventLog(eventLogInput, measurements) {
  const checks = [];
  const reasons = [];
  const pass = (name, detail) => checks.push({ name, passed: true, detail });
  const fail = (name, reason) => {
    checks.push({ name, passed: false, detail: reason });
    reasons.push(reason);
  };
  const result = (extra = {}) => ({ valid: reasons.length === 0 && checks.length > 0, checks, reasons, ...extra });

  if (!measurements || typeof measurements !== 'object') {
    fail('event_log_measurements', 'event log replay needs measurements from a DCAP-verified quote');
    return result();
  }
  const parsed = parseEventLog(eventLogInput);
  if (parsed.error) {
    fail('event_log_format', parsed.error);
    return result();
  }
  const { events } = parsed;
  pass('event_log_format', `${events.length} events`);

  const replayed = await replayEventLog(events);
  let replayOK = true;
  for (let i = 0; i < 4; i++) {
    const want = hexToBytes(measurements[`rtmr${i}`]);
    if (!want || !constantTimeEqual(want, hexToBytes(replayed[i]))) {
      replayOK = false;
      fail(`event_log_replay_rtmr${i}`, `replayed RTMR${i} does not match the quoted RTMR${i}`);
    } else {
      pass(`event_log_replay_rtmr${i}`, `replayed RTMR${i} == quoted RTMR${i}`);
    }
  }

  const runtime = events.filter((e) => e.imr === 3);
  let digestsOK = runtime.length > 0;
  for (const e of runtime) {
    if (e.event_type !== DSTACK_RUNTIME_EVENT_TYPE || !e.event) {
      digestsOK = false;
      fail('event_log_rtmr3_digests', `RTMR3 event "${e.event}" is not a dstack runtime event (type 0x${e.event_type.toString(16)})`);
      break;
    }
    const want = await runtimeEventDigest(e.event_type, e.event, e.event_payload);
    if (want !== e.digest) {
      digestsOK = false;
      fail('event_log_rtmr3_digests', `RTMR3 event "${e.event}" digest is not SHA-384(type || ":" || event || ":" || payload)`);
      break;
    }
  }
  if (runtime.length === 0) fail('event_log_rtmr3_digests', 'event log has no RTMR3 runtime events');
  else if (digestsOK) pass('event_log_rtmr3_digests', `${runtime.length} RTMR3 events recomputed from their payloads`);

  // Values are trusted only when the replay and the digests both hold.
  if (!replayOK || !digestsOK) return result();

  // dstack records its boot values before "system-ready"; a value event after
  // it (or twice) is not one dstack measured at launch, so it is refused.
  const readyAt = runtime.findIndex((e) => e.event === 'system-ready');
  const single = (name) => {
    const found = runtime.map((e, i) => [e, i]).filter(([e]) => e.event === name);
    if (found.length > 1) return { error: `event log has ${found.length} "${name}" events` };
    if (found.length && readyAt !== -1 && found[0][1] > readyAt) return { error: `"${name}" event comes after system-ready` };
    return { value: found.length ? found[0][0].event_payload : undefined };
  };

  const compose = single('compose-hash');
  let composeHash = '';
  if (compose.error) fail('event_log_compose_hash', compose.error);
  else if (!isLowerHex(compose.value, 32)) fail('event_log_compose_hash', 'compose-hash event is missing or not 32 bytes');
  else {
    composeHash = compose.value;
    pass('event_log_compose_hash', composeHash);
  }

  const values = { compose_hash: composeHash };
  for (const [name, key, bytes] of [['app-id', 'app_id', 20], ['instance-id', 'instance_id', 20], ['gpu-policy-hash', 'gpu_policy_hash', 32]]) {
    const v = single(name);
    if (v.error) fail('event_log_values', v.error);
    else if (v.value && !isLowerHex(v.value, bytes)) fail('event_log_values', `${name} event is not ${bytes} bytes`);
    else values[key] = v.value || '';
  }
  const epoch = single('app-epoch');
  if (epoch.error) fail('event_log_values', epoch.error);
  else if (epoch.value && !isLowerHex(epoch.value, 4)) fail('event_log_values', 'app-epoch event is not 4 bytes');
  else if (epoch.value) values.app_epoch = new DataView(hexToBytes(epoch.value).buffer).getUint32(0, true);
  const kp = single('key-provider');
  if (kp.error) fail('event_log_values', kp.error);
  else if (kp.value) {
    try {
      const obj = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(hexToBytes(kp.value)));
      if (typeof obj?.name !== 'string' || (obj.id !== undefined && !isLowerHex(obj.id))) throw new Error('bad shape');
      values.key_provider = obj.name;
      values.key_provider_id = obj.id || '';
    } catch {
      fail('event_log_values', 'key-provider event payload is not {"name","id"} JSON');
    }
  } else {
    values.key_provider = 'none';
  }

  let mrconfigLayout = '';
  let mrconfigUnverified = false;
  let mrconfigDocument = '';
  const mrconfig = typeof measurements.mrconfigid === 'string' ? asciiLower(measurements.mrconfigid) : '';
  if (composeHash && reasons.length === 0) {
    mrconfigLayout = mrconfig.slice(0, 2);
    if (!/^[0-9a-f]{96}$/.test(mrconfig)) {
      fail('mrconfigid_binding', 'quoted MRCONFIGID is not 48 bytes');
    } else if (mrconfigLayout === '01') {
      const want = `01${composeHash}${'0'.repeat(30)}`;
      if (want === mrconfig) pass('mrconfigid_binding', 'dstack v1 MRCONFIGID: 0x01 || compose_hash');
      else fail('mrconfigid_binding', 'dstack v1 MRCONFIGID does not carry the measured compose_hash');
    } else if (mrconfigLayout === '03') {
      let matched = null;
      for (const doc of mrConfigV3Candidates(values)) {
        if (await mrConfigIdV3(doc) === mrconfig) {
          matched = doc;
          break;
        }
      }
      if (matched) {
        mrconfigDocument = canonicalMrConfigV3(matched);
        pass('mrconfigid_binding', 'dstack v3 MRCONFIGID == 0x03 || SHA-256("dstack-mr-config-v3:" || 0x00 || JCS(document)), document rebuilt from the RTMR3 values');
      } else {
        // A v3 document can hold fields the event log does not carry (non-empty
        // init_script_hashes), so a miss cannot tell a mismatch from a document
        // this page cannot rebuild. RTMR3 and compose_hash still stand on the
        // replay; the miss is reported, not counted as a failure.
        mrconfigUnverified = true;
        checks.push({
          name: 'mrconfigid_binding',
          passed: false,
          advisory: true,
          detail: 'could not rebuild the dstack v3 MRCONFIGID from the measured app-id, compose-hash, instance-id and key-provider (the launch document may hold init_script_hashes or other fields the event log does not carry)',
        });
      }
    } else {
      fail('mrconfigid_binding', `MRCONFIGID layout 0x${mrconfigLayout} is not supported here (dstack v1 0x01 or v3 0x03)`);
    }
  }

  return result({
    compose_hash: composeHash,
    app_id: values.app_id || '',
    instance_id: values.instance_id || '',
    key_provider: values.key_provider || '',
    mrconfigid_layout: mrconfigLayout,
    mrconfigid_unverified: mrconfigUnverified,
    mrconfigid_document: mrconfigDocument,
    replayed_rtmrs: replayed,
  });
}
