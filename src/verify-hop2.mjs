/**
 * Hop-2 (GPU model host) evidence verifier for malibu.tech/verify.
 *
 * Malibu's enclave (Hop 1) names, inside the encrypted reply stream, the
 * SHA-256 of a Hop-2 evidence bundle for the GPU machine that ran the model.
 * This module checks such a bundle in the browser with Web Crypto, with the
 * same rules as the Malibu app:
 *
 * 1. SHA-256(raw body) equals the expected digest, before anything is parsed.
 * 2. Envelope v1: policy hash, instance id, nonce, a validity window of at
 *    most 30 minutes, one Intel TDX quote, one overall and at least one
 *    per-GPU NVIDIA EAT token, and the bound GPU count.
 * 3. The GPU host's Intel TDX quote, verified by src/tdx-dcap.mjs (pinned
 *    Intel SGX Root CA; the Go-parity verifier, reused unchanged).
 * 4. REPORT_DATA binding: [32:64] = spki_sha256; [0:32] = the nonce
 *    commitment (legacy layout) or the workload commitment over the image
 *    digest, workload ids and raw GPU / NVSwitch evidence hashes (workload).
 * 5. NVIDIA NRAS EAT ES384 JWTs (src/hop2-nras.mjs).
 * 6. Intel TCB appraisal from Intel's signed collateral (src/hop2-collateral.mjs);
 *    any TCB status the server reports is ignored.
 *
 * What it proves, and no more: a genuine Intel TDX host and a genuine NVIDIA
 * confidential-computing GPU attestation. The container image digest is
 * reported by the GPU host, not independently measured, unless the host
 * measurements and the digest match pinned reference values (none are
 * pinned yet). The GPU tokens share the quote's nonce but are not yet bound
 * to the host hardware.
 */
import { verifyDCAPQuote, parseTDXQuote, INTEL_SGX_ROOT_CA_SHA256 } from './tdx-dcap.mjs';
import { verifyNRAS, verifyNRASRootCRL, parseJWKS, NVIDIA_NRAS_ROOT_KEYS_HEX } from './hop2-nras.mjs';
import { appraiseTCB, quoteTCBInputs, pckCAKind, TCBRejected, tcbStatusSummary } from './hop2-collateral.mjs';
import { fromLowerHex, strictBase64, equalBytes, concatBytes, toHex, CLOCK_SKEW_MS } from './hop2-x509.mjs';

export const MAX_EVIDENCE_BYTES = 1 << 20;
export const MAX_EVIDENCE_TTL_MS = 30 * 60 * 1000;
export const EVIDENCE_PATH_PREFIX = '/v1/ehbp/upstream-evidence/';
export const VERIFY_PAGE_URL = 'https://malibu.tech/verify/';

/** Hop-2 result statuses. */
export const HOP2_STATUS = Object.freeze({
  VERIFIED: 'VERIFIED', // every check passed, including Intel's patch level
  PARTIAL: 'PARTIAL', // every check passed, but Intel's patch level was not checked
  INCOMPLETE: 'INCOMPLETE', // a source needed for a check could not be fetched
  INVALID: 'INVALID', // a check failed
});

/**
 * GPU host reference values. Empty: until Malibu publishes GPU host
 * measurements, only genuine hardware is claimed (same default as the app).
 */
export const HOP2_REFERENCE_PINS = Object.freeze({
  gpu_host_mrtd: Object.freeze([]),
  gpu_host_rtmr0_2: Object.freeze([]),
  policy_sha256: Object.freeze([]),
  image_digests: Object.freeze([]),
});

// Intel SGX Root CA (DER); its SHA-256 must equal the fingerprint src/tdx-dcap.mjs pins.
const INTEL_SGX_ROOT_CA_DER_B64 = 'MIICjzCCAjSgAwIBAgIUImUM1lqdNInzg7SVUr9QGzknBqwwCgYIKoZIzj0EAwIwaDEaMBgGA1UEAwwRSW50ZWwgU0dYIFJvb3QgQ0ExGjAYBgNVBAoMEUludGVsIENvcnBvcmF0aW9uMRQwEgYDVQQHDAtTYW50YSBDbGFyYTELMAkGA1UECAwCQ0ExCzAJBgNVBAYTAlVTMB4XDTE4MDUyMTEwNDUxMFoXDTQ5MTIzMTIzNTk1OVowaDEaMBgGA1UEAwwRSW50ZWwgU0dYIFJvb3QgQ0ExGjAYBgNVBAoMEUludGVsIENvcnBvcmF0aW9uMRQwEgYDVQQHDAtTYW50YSBDbGFyYTELMAkGA1UECAwCQ0ExCzAJBgNVBAYTAlVTMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEC6nEwMDIYZOj/iPWsCzaEKi71OiOSLRFhWGjbnBVJfVnkY4u3IjkDYYL0MxO4mqsyYjlBalTVYxFP2sJBK5zlKOBuzCBuDAfBgNVHSMEGDAWgBQiZQzWWp00ifODtJVSv1AbOScGrDBSBgNVHR8ESzBJMEegRaBDhkFodHRwczovL2NlcnRpZmljYXRlcy50cnVzdGVkc2VydmljZXMuaW50ZWwuY29tL0ludGVsU0dYUm9vdENBLmRlcjAdBgNVHQ4EFgQUImUM1lqdNInzg7SVUr9QGzknBqwwDgYDVR0PAQH/BAQDAgEGMBIGA1UdEwEB/wQIMAYBAf8CAQEwCgYIKoZIzj0EAwIDSQAwRgIhAOW/5QkR+S9CiSDcNoowLuPRLsWGf/Yi7GSX94BgwTwgAiEA4J0lrHoMs+Xo5o/sX6O9QWxHRAvZUGOdRQ7cvqRXaqI=';

let intelRootPromise;
async function pinnedIntelRootDER() {
  if (!intelRootPromise) {
    intelRootPromise = (async () => {
      const der = strictBase64(INTEL_SGX_ROOT_CA_DER_B64);
      const sum = toHex(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', der)));
      if (sum !== INTEL_SGX_ROOT_CA_SHA256) throw new Error('embedded Intel SGX Root CA fingerprint mismatch');
      return der;
    })();
    intelRootPromise.catch(() => {
      intelRootPromise = undefined;
    });
  }
  return intelRootPromise;
}

const DIGEST_RE = /^sha256:([0-9a-f]{64})$/;

/** `sha256:<64 lowercase hex>` to the 64 hex characters, else null. Nothing else is accepted. */
export function parseEvidenceDigest(value) {
  if (typeof value !== 'string') return null;
  const m = DIGEST_RE.exec(value);
  return m ? m[1] : null;
}

/**
 * Reads the deep link `?evidence=sha256:<hex>` (the format the Malibu app's
 * MalibuConfig.verifyURL emits). The parameter must appear exactly once;
 * returns { digest } , { error } , or {} when absent.
 */
export function parseEvidenceParam(search) {
  let params;
  try {
    params = new URLSearchParams(typeof search === 'string' ? search : '');
  } catch {
    return { error: 'The page address could not be read.' };
  }
  const values = params.getAll('evidence');
  if (values.length === 0) return {};
  if (values.length > 1) return { error: 'The link names more than one evidence digest.' };
  const digest = parseEvidenceDigest(values[0]);
  return digest ? { digest } : { error: 'The evidence digest in the link must be sha256: followed by 64 lowercase hex characters.' };
}

export function verifyURLFor(digestHex) {
  return fromLowerHex(digestHex, 32) ? `${VERIFY_PAGE_URL}?evidence=sha256:${digestHex}` : null;
}

// ISO 8601 internet date-time, optionally with fractional seconds.
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
export function parseISOTime(s) {
  return typeof s === 'string' && ISO_RE.test(s) ? Date.parse(s) : NaN;
}

export const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const optStr = (v) => v === undefined || v === null || typeof v === 'string';
const BINDING_STRINGS = [
  'scheme', 'workload_id', 'workload_config_id', 'e2e_pubkey_b64', 'report_data_layout', 'nras_nonce_hex',
  'spki_sha256', 'mrtd', 'rtmr3', 'image_digest', 'gpu_evidence_raw_sha256', 'nvswitch_evidence_raw_sha256',
];

class Hop2Failure extends Error {
  constructor(check, message, kind = 'invalid') {
    super(message);
    this.check = check;
    this.kind = kind; // 'invalid' | 'unavailable'
  }
}
const fail = (check, msg, kind) => {
  throw new Hop2Failure(check, msg, kind);
};

/** Decodes and shape-checks the envelope (the same fields the app's decoder requires). */
function parseEnvelope(raw) {
  let env;
  try {
    env = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
  } catch {
    fail('envelope', 'malformed JSON envelope');
  }
  const shapeOK = isObj(env) && Number.isInteger(env.v)
    && ['policy_sha256', 'instance_id', 'nonce', 'verified_at', 'expires_at'].every((k) => typeof env[k] === 'string')
    && isObj(env.cpu) && typeof env.cpu.type === 'string' && typeof env.cpu.quote === 'string'
    && Array.isArray(env.gpu) && env.gpu.every((g) => isObj(g) && typeof g.type === 'string' && typeof g.token === 'string')
    && isObj(env.binding) && BINDING_STRINGS.every((k) => optStr(env.binding[k]))
    && (env.binding.gpu_count === undefined || env.binding.gpu_count === null || Number.isInteger(env.binding.gpu_count));
  if (!shapeOK) fail('envelope', 'malformed JSON envelope');
  return env;
}

async function sha256(bytes) {
  return new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes));
}
const utf8 = (s) => new TextEncoder().encode(s);

// TD attributes allowed besides those src/tdx-dcap.mjs already polices
// (same allowlist as the app): SEPT_VE_DISABLE, PKS, KL and PERFMON.
const TD_ATTRIBUTES_OFFSET = 120;
const TD_ATTRIBUTES_ALLOWED = [0, 0, 0, 0xd0, 0, 0, 0, 0x80];

function measurementsPinned(pins, mrtd, rtmr, policy) {
  if (!pins.gpu_host_mrtd.length || !pins.gpu_host_rtmr0_2.length || !pins.policy_sha256.length) return false;
  return pins.gpu_host_mrtd.map((s) => s.toLowerCase()).includes(mrtd)
    && pins.gpu_host_rtmr0_2.some((t) => Array.isArray(t) && t.length === 3 && t.every((v, i) => String(v).toLowerCase() === rtmr[i]))
    && pins.policy_sha256.map((s) => s.toLowerCase()).includes(policy);
}

/**
 * Verifies a Hop-2 evidence bundle.
 *
 * - `raw`: the body bytes exactly as fetched.
 * - `expectedDigest`: 64 lowercase hex.
 * - `sources.jwks`, `sources.nrasRootCRL`: bytes of NVIDIA's NRAS JWKS and
 *   root CRL (null when they could not be fetched).
 * - `sources.collateral(fmspc, ca)`: resolves to Intel collateral
 *   ({ tcbInfo, tcbInfoIssuerChain, qeIdentity, qeIdentityIssuerChain,
 *   pckCRL, rootCRL }) or null.
 * - `opts.nowMs`: the current time (revocation lists and Intel collateral
 *   must be current at it).
 * - `opts.asOfEvidenceTime`: check the evidence window, certificate validity
 *   and token times as of the evidence's own `verified_at` (a historical
 *   check of an expired bundle). Revocation and Intel collateral are still
 *   checked at `nowMs`.
 */
export async function verifyHop2Evidence(raw, expectedDigest, sources = {}, opts = {}) {
  // Only these options are read; the pinned Intel and NVIDIA roots cannot be changed here.
  return runHop2(raw, expectedDigest, sources, { nowMs: opts.nowMs, asOfEvidenceTime: opts.asOfEvidenceTime }, null);
}

/**
 * Tests only: the same checks with synthetic Intel and NVIDIA roots
 * (`trust` = { dcapVerify, intelRootDER, nrasRootKeysHex }) and optional
 * reference `pins`. Only the verifier and tests may name this function
 * (test/verify-hop2.test.mjs checks that).
 */
export async function verifyHop2EvidenceWithTrust(raw, expectedDigest, sources, opts, trust) {
  if (!trust || typeof trust !== 'object') throw new TypeError('trust is required');
  return runHop2(raw, expectedDigest, sources || {}, opts || {}, trust);
}

async function runHop2(raw, expectedDigest, sources, opts, testing) {
  const nowMs = Number.isFinite(opts.nowMs) ? opts.nowMs : Date.now();
  const pins = (testing && opts.pins) || HOP2_REFERENCE_PINS;
  const dcapVerify = testing?.dcapVerify || verifyDCAPQuote;
  const nrasRoots = testing?.nrasRootKeysHex || NVIDIA_NRAS_ROOT_KEYS_HEX;

  const checks = [];
  const pass = (name, detail) => checks.push({ name, passed: true, detail });
  const result = {
    status: HOP2_STATUS.INVALID,
    evidence_sha256: typeof expectedDigest === 'string' ? expectedDigest : '',
    checked_at: new Date(nowMs).toISOString(),
    as_of_evidence_time: Boolean(opts.asOfEvidenceTime),
    gpus_bound_to_host: false,
    measurements_pinned: false,
    image_digest_pinned: false,
    checks,
    reasons: [],
  };
  const finish = (status, failure) => {
    result.status = status;
    if (failure) {
      checks.push({ name: failure.check, passed: false, advisory: failure.kind === 'unavailable', detail: failure.message });
      result.reasons.push(failure.message);
    }
    result.claims = claimLines(result);
    return result;
  };

  try {
    // 1. Digest before parsing.
    const want = fromLowerHex(expectedDigest, 32);
    if (!want) fail('evidence_digest', 'evidence digest must be 64 lowercase hex characters');
    if (!(raw instanceof Uint8Array) || raw.length === 0 || raw.length > MAX_EVIDENCE_BYTES) {
      fail('evidence_digest', 'evidence is empty or larger than 1 MiB');
    }
    const body = Uint8Array.from(raw); // one private copy: verify and report from the same bytes
    if (!equalBytes(await sha256(body), want)) fail('evidence_digest', 'SHA-256 of the evidence does not match the digest');
    pass('evidence_digest', `SHA-256(evidence) == sha256:${expectedDigest}`);

    // 2. Envelope.
    const env = parseEnvelope(body);
    if (env.v !== 1) fail('envelope', `unsupported envelope version ${env.v}`);
    if (!fromLowerHex(env.policy_sha256, 32)) fail('envelope', 'policy_sha256 must be 64 lowercase hex');
    if (!env.instance_id.trim()) fail('envelope', 'instance_id is required');
    if (!fromLowerHex(env.nonce, 32)) fail('envelope', 'nonce must be 64 lowercase hex');
    if (env.cpu.type !== 'intel-tdx') fail('envelope', 'cpu.type must be intel-tdx');
    const quoteBytes = strictBase64(env.cpu.quote);
    if (!quoteBytes || quoteBytes.length === 0) fail('envelope', 'cpu.quote must be non-empty base64');
    const overallTokens = env.gpu.filter((g) => g.type === 'nvidia-eat').map((g) => g.token);
    const gpuTokens = env.gpu.filter((g) => g.type === 'nvidia-eat-gpu').map((g) => g.token);
    if (overallTokens.length !== 1 || gpuTokens.length === 0
      || !env.gpu.every((g) => (g.type === 'nvidia-eat' || g.type === 'nvidia-eat-gpu') && g.token)) {
      fail('envelope', 'gpu must contain 1 nvidia-eat and at least 1 nvidia-eat-gpu token');
    }
    const gpuCount = env.binding.gpu_count;
    if (!Number.isInteger(gpuCount) || gpuCount <= 0) fail('report_data_binding', 'binding.gpu_count is required');
    result.policy_sha256 = env.policy_sha256;
    result.instance_id = env.instance_id;
    pass('envelope', 'envelope v1: policy, instance, nonce, one Intel TDX quote, NVIDIA EAT tokens, bound GPU count');

    // Evidence window (at most 30 minutes).
    const verifiedAt = parseISOTime(env.verified_at);
    const expiresAt = parseISOTime(env.expires_at);
    if (!(expiresAt > verifiedAt) || expiresAt - verifiedAt > MAX_EVIDENCE_TTL_MS) {
      fail('evidence_window', 'invalid verified_at / expires_at window');
    }
    result.verified_at = new Date(verifiedAt).toISOString();
    result.expires_at = new Date(expiresAt).toISOString();
    const evalMs = opts.asOfEvidenceTime ? verifiedAt : nowMs;
    result.evaluated_at = new Date(evalMs).toISOString();
    if (verifiedAt > evalMs + CLOCK_SKEW_MS) fail('evidence_window', 'evidence verified_at is in the future');
    if (evalMs > expiresAt + CLOCK_SKEW_MS) {
      result.expired = true;
      fail('evidence_window', `evidence expired at ${result.expires_at}; it can still be checked as of the time it was issued`);
    }
    pass('evidence_window', opts.asOfEvidenceTime
      ? `historical check as of ${result.verified_at} (evidence window ${result.verified_at} to ${result.expires_at})`
      : `current until ${result.expires_at}`);

    // 3. GPU host Intel TDX quote (src/tdx-dcap.mjs, pinned Intel SGX Root CA).
    let dcap;
    try {
      dcap = await dcapVerify(quoteBytes, evalMs);
    } catch (err) {
      fail('gpu_host_tdx_quote', `GPU host Intel TDX quote failed: ${err?.message || err}`);
    }
    const parsedQuote = parseTDXQuote(quoteBytes);
    const attrs = parsedQuote.tdBody.subarray(TD_ATTRIBUTES_OFFSET, TD_ATTRIBUTES_OFFSET + 8);
    if (attrs.some((b, i) => (b & ~TD_ATTRIBUTES_ALLOWED[i]) !== 0)) {
      fail('gpu_host_tdx_quote', 'GPU host Intel TDX quote failed: TD has a disallowed attribute bit');
    }
    const m = dcap.measurements;
    const rtmr = [m.rtmr0, m.rtmr1, m.rtmr2, m.rtmr3];
    result.gpu_host = { mrtd: m.mrtd, rtmr, td_attributes: m.td_attributes, quote_version: dcap.version };
    pass('gpu_host_tdx_quote', `TDX v${dcap.version} quote: ECDSA-P256 signature, Intel TD QE identity, PCK chain to the pinned Intel SGX Root CA, TD policy (non-debug, non-migratable, Intel-signed TDX module, allowed attributes only)`);

    // 4. REPORT_DATA binding.
    const b = env.binding;
    const rd = dcap.reportData;
    if (typeof b.e2e_pubkey_b64 !== 'string' || !b.e2e_pubkey_b64) fail('report_data_binding', 'missing e2e_pubkey_b64');
    const n = await sha256(concatBytes(utf8(env.nonce), utf8(b.e2e_pubkey_b64)));
    const nHex = toHex(n);
    if (typeof b.nras_nonce_hex !== 'string' || b.nras_nonce_hex.toLowerCase() !== nHex) {
      fail('report_data_binding', 'nras_nonce_hex does not match SHA256(nonce || e2e_pubkey_b64)');
    }
    if (b.mrtd && b.mrtd.toLowerCase() !== m.mrtd) fail('report_data_binding', 'binding.mrtd does not match quote MRTD');
    if (b.rtmr3 && b.rtmr3.toLowerCase() !== m.rtmr3) fail('report_data_binding', 'binding.rtmr3 does not match quote RTMR3');
    const spki = fromLowerHex(b.spki_sha256 ?? '', 32);
    if (!spki || !equalBytes(rd.subarray(32, 64), spki)) fail('report_data_binding', 'REPORT_DATA[32:64] does not match spki_sha256');
    let layout;
    if (b.report_data_layout === 'workload') {
      const img = fromLowerHex(b.image_digest ?? '', 32);
      const gpuRaw = fromLowerHex(b.gpu_evidence_raw_sha256 ?? '', 32);
      const nvsRaw = fromLowerHex(b.nvswitch_evidence_raw_sha256 ?? '', 32);
      if (!img || !b.workload_id || !b.workload_config_id || !gpuRaw || !nvsRaw) {
        fail('report_data_binding', 'workload layout missing required binding fields');
      }
      const commitment = await sha256(concatBytes(n, img, await sha256(utf8(b.workload_id)), await sha256(utf8(b.workload_config_id)), gpuRaw, nvsRaw));
      if (!equalBytes(rd.subarray(0, 32), commitment)) fail('report_data_binding', 'REPORT_DATA[0:32] does not match workload commitment');
      layout = 'workload';
      result.image_digest_reported = b.image_digest;
    } else if (b.report_data_layout === 'legacy') {
      if (!equalBytes(rd.subarray(0, 32), n)) fail('report_data_binding', 'REPORT_DATA[0:32] does not match legacy nonce commitment');
      layout = 'legacy';
      result.image_digest_reported = null;
    } else {
      fail('report_data_binding', 'unsupported report_data_layout');
    }
    result.layout = layout;
    result.spki_sha256 = b.spki_sha256;
    result.gpu_count = gpuCount;
    pass('report_data_binding', layout === 'workload'
      ? 'REPORT_DATA = SHA256(N || image_digest || SHA256(workload_id) || SHA256(workload_config_id) || GPU || NVSwitch evidence hashes) || spki_sha256, N = SHA256(nonce || e2e_pubkey_b64)'
      : 'REPORT_DATA = N || spki_sha256, N = SHA256(nonce || e2e_pubkey_b64)');

    // 5. NVIDIA NRAS tokens.
    if (!sources.jwks || !sources.nrasRootCRL) {
      fail('nvidia_nras', 'NVIDIA’s signing keys or revocation list could not be fetched; the GPU attestation was not checked', 'unavailable');
    }
    let jwks;
    let rootCRL;
    let nras;
    try {
      jwks = parseJWKS(sources.jwks);
      rootCRL = await verifyNRASRootCRL(sources.nrasRootCRL, nowMs, nrasRoots);
      nras = await verifyNRAS({
        overallToken: overallTokens[0], gpuTokens, expectedNonceHex: nHex, expectedGPUCount: gpuCount,
        jwks, nowMs: evalMs, rootKeysHex: nrasRoots, rootCRL,
      });
    } catch (err) {
      fail('nvidia_nras', `NVIDIA GPU attestation failed: ${err?.message || err}`);
    }
    result.gpus = nras.gpus;
    pass('nvidia_nras', `${nras.gpus.length} GPU token(s) plus the overall one, with ES384 signatures chained to the pinned NVIDIA root key, root CRL, issuer, times, eat_nonce == N, submods digests, per-GPU claims`);

    // Pins (none published yet).
    result.measurements_pinned = measurementsPinned(pins, m.mrtd, rtmr, env.policy_sha256);
    result.image_digest_pinned = result.measurements_pinned && layout === 'workload'
      && pins.image_digests.map((s) => s.toLowerCase()).includes(String(b.image_digest).toLowerCase());

    // 6. Intel TCB appraisal.
    const inputs = quoteTCBInputs(parsedQuote);
    const ca = pckCAKind(inputs.pckCA);
    let collateral = null;
    if (ca && typeof sources.collateral === 'function') {
      try {
        collateral = await sources.collateral(inputs.pck.fmspc, ca);
      } catch {
        collateral = null;
      }
    }
    if (!collateral) {
      result.tcb = { state: 'unavailable', detail: 'Intel’s collateral could not be fetched, so the GPU host’s patch level and revocation status were not checked in this browser.' };
      checks.push({ name: 'gpu_host_intel_tcb', passed: false, advisory: true, detail: result.tcb.detail });
      return finish(HOP2_STATUS.PARTIAL);
    }
    try {
      const rootDER = testing?.intelRootDER || (await pinnedIntelRootDER());
      const tcb = await appraiseTCB(inputs, collateral, nowMs, rootDER);
      result.tcb = { state: 'appraised', ...tcb, detail: tcbStatusSummary(tcb.status) };
      pass('gpu_host_intel_tcb', `Intel TCB ${tcb.status} (evaluation ${tcb.tcbEvaluationDataNumber}), computed here from Intel-signed TCB Info, QE Identity, PCK CRL and root CRL`);
    } catch (err) {
      if (err instanceof TCBRejected) {
        result.tcb = { state: 'rejected', status: err.status, detail: err.message };
        fail('gpu_host_intel_tcb', `GPU host Intel patch level refused: ${err.message}`);
      }
      result.tcb = { state: 'unavailable', detail: `Intel’s patch level could not be checked (${err?.message || err}).` };
      checks.push({ name: 'gpu_host_intel_tcb', passed: false, advisory: true, detail: result.tcb.detail });
      return finish(HOP2_STATUS.PARTIAL);
    }
    return finish(HOP2_STATUS.VERIFIED);
  } catch (err) {
    if (err instanceof Hop2Failure) return finish(err.kind === 'unavailable' ? HOP2_STATUS.INCOMPLETE : HOP2_STATUS.INVALID, err);
    return finish(HOP2_STATUS.INVALID, new Hop2Failure('verification_error', err?.message || String(err)));
  }
}

/** What a result proves, and no more (plain words, same claims as the app's summary). */
export function claimLines(r) {
  if (r.status === HOP2_STATUS.INVALID) return ['This evidence did not verify. Nothing about the model machine is claimed.'];
  if (r.status === HOP2_STATUS.INCOMPLETE) {
    return ['Not verified: a source this check needs could not be fetched. The GPU host checks that ran are listed below; nothing more is claimed.'];
  }
  const lines = ['Genuine Intel TDX host and a genuine NVIDIA confidential-computing GPU attestation, in the evidence that matches this digest.'];
  if (r.measurements_pinned) lines.push('The GPU host runs software that matches a measurement Malibu pinned.');
  else lines.push('The GPU host’s software measurements are shown but not matched to published reference values.');
  if (r.layout === 'workload') {
    lines.push(r.image_digest_pinned
      ? 'Workload layout: the container image digest is bound in the quote and matches a pinned value.'
      : 'Workload layout: the container image digest is bound in the quote, but it is reported by the GPU host, not independently measured.');
  } else if (r.layout === 'legacy') {
    lines.push('Legacy layout: the quote binds the hardware and the end-to-end key, not a container image digest.');
  }
  if (!r.gpus_bound_to_host) lines.push('The GPU attestation shares this check’s nonce but is not yet bound to the host hardware.');
  if (r.tcb?.state === 'appraised') {
    if (r.tcb.status !== 'UpToDate') lines.push(r.tcb.detail);
  } else {
    lines.push('Not fully verified: Intel’s patch level for the GPU host was not checked in this browser.');
  }
  if (r.as_of_evidence_time) {
    lines.push(`Historical check: signatures, certificates and token times were checked as of ${r.verified_at}; revocation lists and Intel collateral are current ones.`);
  }
  lines.push('This page sees only the evidence that matches the digest. That Malibu’s enclave named this digest for a reply is checked by your app inside the encrypted stream, not here.');
  return lines;
}
