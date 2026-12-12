/**
 * Turns verifyAttestationBundle + verifyEventLog results into the badge and
 * limitation lines shown on /verify/. Pure, so tests can run it in Node.
 */

// Pins this page hardcodes and passes into every live check.
export const STATIC_PIN_CHECKS = ['expected_mrtd', 'expected_rtmr0', 'expected_rtmr1', 'expected_rtmr2', 'expected_confinement_hash'];

export const BADGE = Object.freeze({
  VERIFIED: ['VERIFIED', 'is-pass'],
  // Hardware and OS pinned, release (RTMR3 / compose_hash) and TCB not: neutral, not green.
  PINS_VERIFIED: ['DCAP + PINS VERIFIED · RELEASE UNPINNED', 'is-info'],
  CUSTOM_PINS_VERIFIED: ['DCAP + YOUR PINS VERIFIED · RELEASE UNPINNED', 'is-info'],
  LIMITED: ['PASSED WITH LIMITATIONS', 'is-warn'],
  FAILED: ['VERIFICATION FAILED', 'is-fail'],
});

function passed(result, name) {
  return Array.isArray(result?.checks) && result.checks.some((c) => c.name === name && c.passed === true);
}

/** True when MRTD, RTMR0-2 and the confinement hash were pinned and matched. */
export function staticPinsPassed(result) {
  return STATIC_PIN_CHECKS.every((n) => passed(result, n));
}

/**
 * Picks the badge. eventLog is verifyEventLog's result, or null when the
 * bundle carried no event log. customPins marks pins typed by the user rather
 * than the ones built into the page.
 */
export function summarizeVerification(result, eventLog, { customPins = false } = {}) {
  if (!result?.valid || (eventLog && !eventLog.valid)) return BADGE.FAILED;
  if (result.status === 'VALID') return BADGE.VERIFIED;
  const onlyKnownGaps = (result.limitations || []).every((l) => l === 'code_identity_not_pinned' || l === 'tcb_not_evaluated');
  if (result.quote_signature_verified && staticPinsPassed(result) && eventLog?.valid && !eventLog.mrconfigid_unverified && onlyKnownGaps) {
    return customPins ? BADGE.CUSTOM_PINS_VERIFIED : BADGE.PINS_VERIFIED;
  }
  return BADGE.LIMITED;
}

/** Plain-language limitation lines, matched to what was actually checked. */
export function limitationLines(result, eventLog) {
  const lines = [];
  for (const l of result?.limitations || []) {
    if (l === 'quote_not_dcap_verified') {
      lines.push('No Intel DCAP-verified TDX quote, so hardware attestation is not established.');
    } else if (l === 'code_identity_not_pinned') {
      const hwPinned = ['expected_mrtd', 'expected_rtmr0', 'expected_rtmr1', 'expected_rtmr2'].every((n) => passed(result, n));
      if (hwPinned && eventLog?.valid) {
        lines.push('RTMR3 is unpinned because it changes with every deploy, so this check alone does not show which app is running. MRTD and RTMR0 to RTMR2 matched the pins, and the event log replays to the quoted RTMR3. The confinement hash is reported by the app itself and is only as trustworthy as the release, so check the compose_hash RTMR3 measures against reviewed source with verify_app_compose.py.');
      } else if (hwPinned) {
        lines.push(`MRTD and RTMR0 to RTMR2 matched the pins, but RTMR3 was not checked: ${eventLog ? 'the event log did not verify' : 'the bundle has no event log'}, so the running release is unknown.`);
      } else {
        lines.push('Code identity is not pinned: MRTD and RTMR0 to RTMR3 are shown but not matched against reference values, so any genuine Intel TDX enclave holding this key would pass.');
      }
    } else if (l === 'tcb_not_evaluated') {
      if (eventLog?.mrconfigid_unverified) lines.push('MRCONFIGID could not be rebuilt from the event log, so it is not checked.');
      lines.push('TCB level and PCK revocation are not checked against Intel PCS collateral.');
    } else {
      lines.push(l);
    }
  }
  return lines;
}
