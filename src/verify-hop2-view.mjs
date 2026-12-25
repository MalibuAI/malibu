// Pure presentation rules for the Hop-2 card (no DOM), shared by the page and tests.
import { HOP2_STATUS } from './verify-hop2.mjs';

/** The badge for a result: never a plain "verified" while the host software is not pinned. */
export function badgeFor(r) {
  let b;
  if (r.status === HOP2_STATUS.VERIFIED) {
    b = r.measurements_pinned ? ['HOP 2 VERIFIED', 'is-pass'] : ['GENUINE HARDWARE · SOFTWARE NOT PINNED', 'is-pass'];
  } else if (r.status === HOP2_STATUS.PARTIAL) {
    b = ['PARTIAL · PCK REVOCATION AND PATCH LEVEL NOT CHECKED', 'is-warn'];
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
