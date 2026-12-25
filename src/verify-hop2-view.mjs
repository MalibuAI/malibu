// Pure presentation rules for the Hop-2 card (no DOM), shared by the page and tests.
import { HOP2_STATUS } from './verify-hop2.mjs';

/** The badge for a result: never a plain "verified" while the host software is not pinned. */
export function badgeFor(r) {
  let b;
  if (r.status === HOP2_STATUS.VERIFIED) {
    b = r.measurements_pinned ? ['HOP 2 VERIFIED', 'is-pass'] : ['GENUINE HARDWARE · SOFTWARE NOT PINNED', 'is-pass'];
  } else if (r.status === HOP2_STATUS.PARTIAL) {
    b = ['PARTIAL · PCK REVOCATION AND PATCH LEVEL NOT CHECKED', 'is-warn'];
  } else if (r.status === HOP2_STATUS.INCOMPLETE && r.nvidia_key_unknown) {
    // Still unknown after a fresh copy of NVIDIA's keys: not a source outage.
    b = ['NOT VERIFIED · NVIDIA SIGNING KEY UNKNOWN', 'is-fail'];
  } else if (r.status === HOP2_STATUS.INCOMPLETE) {
    b = ['NOT VERIFIED · SOURCE UNAVAILABLE', 'is-warn'];
  } else {
    b = ['VERIFICATION FAILED', 'is-fail'];
  }
  return r.as_of_evidence_time && r.status !== HOP2_STATUS.INVALID ? [`${b[0]} (HISTORICAL)`, b[1]] : b;
}

/** How a receipt row is shown: only a VERIFIED result gives a green match. */
export function receiptRowView(row, status) {
  if (!row.match) return { passed: false, detail: `receipt says ${JSON.stringify(row.claimed)}, evidence shows ${JSON.stringify(row.verified)}` };
  if (status === HOP2_STATUS.VERIFIED) return { passed: true, detail: 'matches the verified evidence' };
  return { passed: false, advisory: true, pill: 'MATCHES', detail: 'matches the evidence (not fully verified)' };
}

const KEY_UNKNOWN_CLAIM = 'Not verified: the GPU attestation is signed with a key that is not in NVIDIA’s published signing keys, even in a copy fetched fresh for this check. A forged attestation looks like this; nothing about the GPUs or the GPU host is claimed.';

/**
 * Runs `verifyWith(nvidiaSources)` once with NVIDIA's (possibly cached)
 * sources and, if the result says they may be stale, once more with a fresh
 * copy. A signing key still unknown after the fresh copy is marked
 * `nvidia_key_unknown` (shown as its own non-green badge, never as a source
 * outage); a fresh copy that cannot be fetched stays a source outage.
 */
export async function verifyWithNvidiaRetry(verifyWith, nvidiaSources) {
  const first = await verifyWith(await nvidiaSources(false));
  if (!first.nvidia_stale) return first;
  const fresh = await nvidiaSources(true);
  const second = await verifyWith(fresh);
  if (second.status === HOP2_STATUS.INCOMPLETE && second.nvidia_unknown_kid && fresh?.jwks) {
    return { ...second, nvidia_key_unknown: true, claims: [KEY_UNKNOWN_CLAIM] };
  }
  return second;
}
