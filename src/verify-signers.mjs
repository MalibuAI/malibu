// Ed25519 public keys allowed to sign malibu-verify-receipt/v1 receipts.
//
// The /verify/ page and /api/model-health only call a receipt verified when
// its signer is listed here, so the feed cannot vouch for itself. A receipt
// signed by any other key shows as "signer not pinned".
//
// Entry: { key_id: sha256(SPKI DER) first 16 hex, public_key: raw 32-byte key, base64 }.
// Rotate by adding the new key first, then removing the old one after its
// receipts expire (4 h).
export const TRUSTED_SIGNERS = Object.freeze([
  // Relay receipt signer, pinned 2026-12-14.
  Object.freeze({ key_id: '7d9fe326c55dd3e5', public_key: '642msr2zT868ArNDH5fUgF8i4LFK/rlZGl7Gym183ls=' }),
]);
