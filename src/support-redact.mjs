// Shared client-side secret scrubber for support chat and Console tickets.
// The gateway also enforces redaction server-side before persistence.

const SECRET_PATTERNS = [
  /"?authorization"?\s*[:=]\s*"?bearer\s+[A-Za-z0-9._~+/=-]{8,}"?/gi,
  /"?x-api-key"?\s*[:=]\s*"?[A-Za-z0-9._~+/=-]{8,}"?/gi,
  /(?:^|[^A-Za-z0-9])bearer\s+[A-Za-z0-9._~+/=-]{16,}/gi,
  /ml_seller_[A-Za-z0-9_-]{8,}/gi,
  /mps_[A-Za-z0-9_-]{12,}/gi,
  /mp_[A-Za-z0-9_-]{12,}/gi,
  /sk-[A-Za-z0-9_-]{16,}/gi,
  /mv_[A-Fa-f0-9]{24,}/gi,
  /sv_[A-Fa-f0-9]{24,}/gi,
  /ghp_[A-Za-z0-9]{20,}/gi,
  /github_pat_[A-Za-z0-9_]{20,}/gi,
  /whsec_[A-Za-z0-9+/=_-]{16,}/gi,
  /\bre_[A-Za-z0-9_]{20,}/gi,
  /-----BEGIN\s+[A-Z0-9 ]*PRIVATE KEY(?:\s+BLOCK)?-----[\s\S]*?(?:-----END\s+[A-Z0-9 ]*PRIVATE KEY(?:\s+BLOCK)?-----|$)/gi,
];

export const REDACTED_MARKER = '[redacted secret]';

export function redactSupportSecrets(input) {
  let text = String(input ?? '');
  let redacted = false;
  for (const re of SECRET_PATTERNS) {
    re.lastIndex = 0;
    if (re.test(text)) {
      re.lastIndex = 0;
      text = text.replace(re, REDACTED_MARKER);
      redacted = true;
    }
  }
  return { text, redacted };
}

export function looksLikeSecret(input) {
  const s = String(input ?? '');
  return SECRET_PATTERNS.some((re) => {
    re.lastIndex = 0;
    return re.test(s);
  });
}
