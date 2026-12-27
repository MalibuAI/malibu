// Verifiable receipt v1: the summary a Malibu app copies from a reply. Only
// the Hop-2 evidence digest is used to verify anything; every other field
// is a claim by the device that wrote the receipt.
import { HOP2_STATUS, parseISOTime, isObj } from './verify-hop2.mjs';
import { verifyURLFor } from './verify-hop2-link.mjs';

export const RECEIPT_SCHEMA = 'malibu.verifiable-receipt.v1';

const SHA_FIELD_RE = /^sha256:[0-9a-f]{64}$/;
const HEX96_RE = /^[0-9a-f]{96}$/;

/**
 * Parses a pasted malibu.verifiable-receipt.v1 summary. Only the evidence
 * digest is used for verification; every other field is a claim made by the
 * device that wrote it. Returns { receipt, digest (hex or null), problems[] } or { error }.
 */
export function parseReceipt(text) {
  if (typeof text !== 'string' || text.length === 0 || text.length > 64 * 1024) return { error: 'Paste a receipt of at most 64 KiB.' };
  let r;
  try {
    r = JSON.parse(text);
  } catch {
    return { error: 'The receipt is not valid JSON.' };
  }
  if (!isObj(r) || r.schema !== RECEIPT_SCHEMA) return { error: `This is not a ${RECEIPT_SCHEMA} receipt.` };
  const problems = [];
  if (r.kind !== 'summary') problems.push('kind is not "summary"');
  for (const k of ['note', 'claims']) if (typeof r[k] !== 'string') problems.push(`${k} is missing`);
  for (const k of ['verify_url', 'hop1', 'hop2']) if (!Object.hasOwn(r, k)) problems.push(`${k} is missing (v1 writes every key)`);
  if (r.hop2 === null || r.hop2 === undefined) {
    if (r.verify_url !== null && r.verify_url !== undefined) problems.push('verify_url is set but hop2 is null');
    return { receipt: r, digest: null, problems };
  }
  if (!isObj(r.hop2)) return { error: 'hop2 must be an object or null.' };
  if (!SHA_FIELD_RE.test(r.hop2.evidence_sha256 ?? '')) return { error: 'hop2.evidence_sha256 must be sha256: followed by 64 lowercase hex characters.' };
  const digest = r.hop2.evidence_sha256.slice(7);
  if (r.verify_url !== verifyURLFor(digest)) problems.push('verify_url does not name the same evidence digest (it was not followed)');
  return { receipt: r, digest, problems };
}

/**
 * Compares a receipt's Hop-2 claims with a result, only when the result is
 * VERIFIED or PARTIAL (rows against a PARTIAL result are not fully
 * verified; the page labels them so). Each row is
 * { field, claimed, verified, match }; fields this page cannot check are
 * listed by receiptUncheckedFields.
 */
export function compareReceipt(receipt, result) {
  const h = receipt?.hop2;
  if (!isObj(h) || !result || !result.gpu_host) return [];
  if (result.status !== HOP2_STATUS.VERIFIED && result.status !== HOP2_STATUS.PARTIAL) return [];
  const rows = [];
  const add = (field, claimed, verified) => rows.push({ field, claimed, verified, match: JSON.stringify(claimed) === JSON.stringify(verified) });
  add('hop2.layout', h.layout, result.layout);
  add('hop2.policy_sha256', h.policy_sha256, `sha256:${result.policy_sha256}`);
  add('hop2.gpu_host_mrtd', h.gpu_host_mrtd, result.gpu_host.mrtd);
  add('hop2.gpu_host_rtmr', h.gpu_host_rtmr, result.gpu_host.rtmr);
  add('hop2.image_digest_reported', h.image_digest_reported, result.image_digest_reported ? `sha256:${result.image_digest_reported}` : null);
  add('hop2.gpus_bound_to_host', h.gpus_bound_to_host, result.gpus_bound_to_host);
  add('hop2.gpu_host_measurements_pinned', h.gpu_host_measurements_pinned, result.measurements_pinned);
  add('hop2.image_digest_pinned', h.image_digest_pinned, result.image_digest_pinned);
  add('hop2.evidence_verified_at', wholeSecond(h.evidence_verified_at), wholeSecond(result.verified_at));
  add('hop2.evidence_expires_at', wholeSecond(h.evidence_expires_at), wholeSecond(result.expires_at));
  if (Array.isArray(result.gpus)) {
    add('hop2.gpu_count', h.gpu_count, result.gpus.length);
    add('hop2.gpus', Array.isArray(h.gpus) ? h.gpus.map(gpuKey) : h.gpus, result.gpus.map((g) => gpuKey({ name: g.name, hwmodel: g.hwModel, driver: g.driver, measres: g.measres, dbgstat: g.dbgstat, secboot: g.secboot })));
  }
  return rows;
}

/** The fields compareReceipt checks; with receiptUncheckedFields they cover every hop2 key a v1 receipt writes. */
export const COMPARED_HOP2_FIELDS = Object.freeze([
  'layout', 'policy_sha256', 'gpu_host_mrtd', 'gpu_host_rtmr', 'image_digest_reported', 'gpus_bound_to_host',
  'gpu_host_measurements_pinned', 'image_digest_pinned', 'evidence_verified_at', 'evidence_expires_at', 'gpu_count', 'gpus',
]);
export const UNCHECKED_HOP2_FIELDS = Object.freeze(['gpu_host_intel_tcb_status', 'gpu_host_intel_advisory_ids']);

/**
 * ISO time at whole-second precision (the evidence may carry nanoseconds,
 * the app writes whole seconds), else the raw value.
 */
function wholeSecond(v) {
  const t = parseISOTime(v);
  return Number.isNaN(t) ? v : new Date(Math.floor(t / 1000) * 1000).toISOString().replace('.000Z', 'Z');
}

function gpuKey(g) {
  if (!isObj(g)) return g;
  return { name: g.name, hwmodel: g.hwmodel, driver: g.driver, measres: g.measres, dbgstat: g.dbgstat, secboot: g.secboot };
}

/** Receipt fields this page does not verify (claims by the device that wrote the receipt). */
export function receiptUncheckedFields(receipt) {
  const out = [];
  if (isObj(receipt?.hop1)) {
    out.push('hop1 (the Malibu enclave this device checked: compose hash, key, measurements, confinement hash, Intel status). The live enclave is checked separately in the "Live enclave attestation" card, which may be a later release.');
  }
  if (isObj(receipt?.hop2)) {
    out.push('hop2.gpu_host_intel_tcb_status and gpu_host_intel_advisory_ids (the device’s own Intel appraisal; this page computes its own, shown above)');
  }
  out.push('note and claims (text written by the device)');
  return out;
}
