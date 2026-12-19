// Shared client-side secret scrubber for support chat and Console tickets.
// The gateway also enforces redaction server-side before persistence.

const SECRET_PATTERNS = [
  { re: /"?authorization"?\s*[:=]\s*"?bearer\s+[A-Za-z0-9._~+/=-]{8,}"?/gi },
  { re: /"?x-api-key"?\s*[:=]\s*"?[A-Za-z0-9._~+/=-]{8,}"?/gi },
  { re: /(^|[^A-Za-z0-9])bearer\s+[A-Za-z0-9._~+/=-]{16,}/gi, preservePrefix: true },
  { re: /ml_seller_[A-Za-z0-9_-]{8,}/gi },
  { re: /mps_[A-Za-z0-9_-]{12,}/gi },
  { re: /mp_[A-Za-z0-9_-]{12,}/gi },
  { re: /sk-[A-Za-z0-9_-]{16,}/gi },
  { re: /mv_[A-Fa-f0-9]{24,}/gi },
  { re: /sv_[A-Fa-f0-9]{24,}/gi },
  { re: /ghp_[A-Za-z0-9]{20,}/gi },
  { re: /github_pat_[A-Za-z0-9_]{20,}/gi },
  { re: /whsec_[A-Za-z0-9+/=_-]{16,}/gi },
  { re: /\bre_[A-Za-z0-9_]{20,}/gi },
  { re: /-----BEGIN\s+[A-Z0-9 ]*PRIVATE KEY(?:\s+BLOCK)?-----[\s\S]*?(?:-----END\s+[A-Z0-9 ]*PRIVATE KEY(?:\s+BLOCK)?-----|$)/gi },
];

export const REDACTED_MARKER = '[redacted secret]';

export function redactSupportSecrets(input) {
  let text = String(input ?? '');
  let redacted = false;
  for (const { re, preservePrefix } of SECRET_PATTERNS) {
    re.lastIndex = 0;
    if (re.test(text)) {
      re.lastIndex = 0;
      text = preservePrefix
        ? text.replace(re, (_, prefix) => `${prefix}${REDACTED_MARKER}`)
        : text.replace(re, REDACTED_MARKER);
      redacted = true;
    }
  }
  return { text, redacted };
}

export function looksLikeSecret(input) {
  const s = String(input ?? '');
  return SECRET_PATTERNS.some(({ re }) => {
    re.lastIndex = 0;
    return re.test(s);
  });
}
