// Wallet-first seller session (SPEC-056 R003). A wallet signature mints a
// scoped ml_seller_ key; the Console keeps it in sessionStorage only, so it
// lives in this tab, ends when the tab closes, and is cleared on sign-out.
// Never localStorage, cookies or the URL.

export const SELLER_SESSION_KEY = 'malibu.earn.seller_session';
export const SELLER_KEY_PREFIX = 'ml_seller_';

const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;

function store(storage) {
  if (storage) return storage;
  try { return globalThis.sessionStorage || null; } catch { return null; }
}

export function isSellerKey(key) {
  const k = String(key || '');
  return k.startsWith(SELLER_KEY_PREFIX) && k.length > SELLER_KEY_PREFIX.length && !/\s/.test(k);
}

// { key, wallet, payoutBound } or null when absent or malformed.
export function loadSellerSession(storage) {
  const s = store(storage);
  if (!s) return null;
  let rec = null;
  try { rec = JSON.parse(s.getItem(SELLER_SESSION_KEY) || 'null'); } catch { rec = null; }
  if (!rec || !isSellerKey(rec.key) || !EVM_ADDRESS.test(String(rec.wallet || ''))) return null;
  return { key: rec.key, wallet: rec.wallet, payoutBound: rec.payoutBound === true };
}

// Stores the session from a POST /v1/seller/auth/keys response. Returns the
// saved record, or null when the response is unusable or storage refused it.
export function saveSellerSession(mintResponse, storage) {
  const s = store(storage);
  const key = mintResponse?.api_key;
  const wallet = mintResponse?.wallet_address;
  if (!s || !isSellerKey(key) || !EVM_ADDRESS.test(String(wallet || ''))) return null;
  const rec = { key, wallet, payoutBound: mintResponse.payout_wallet_bound === true };
  try {
    s.setItem(SELLER_SESSION_KEY, JSON.stringify(rec));
    return loadSellerSession(s) ? rec : null;
  } catch {
    return null;
  }
}

// Revokes the seller key on the Gateway when the seller signs out
// (DELETE /v1/seller/auth/keys/current). Best effort: it never throws and
// never blocks sign-out. A Gateway without the route answers 404, and an
// already expired or revoked key answers 401; both are fine to ignore.
export async function revokeSellerKey(key, base = '/api/mp/v1/seller', fetchImpl = globalThis.fetch) {
  if (!isSellerKey(key) || typeof fetchImpl !== 'function') return false;
  try {
    const res = await fetchImpl(`${base}/auth/keys/current`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${key}` },
      keepalive: true,
    });
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

export function clearSellerSession(storage) {
  const s = store(storage);
  try { s?.removeItem(SELLER_SESSION_KEY); } catch { /* noop */ }
}

// Seller-facing account status from GET /v1/seller/earnings (SPEC-056 R007,
// R009). Fields an older Gateway does not send stay null, and the view hides
// them. The operator's free-text freeze reason is never read or shown.
const LEVEL_LABELS = { new: 'New', established: 'Established', trusted: 'Trusted' };

export function sellerAccountStatus(earnings) {
  const e = earnings || {};
  const track = e.track === 'partner' || e.track === 'open' ? e.track : null;
  // The ledger treats an open account with no level recorded as new.
  const level = track === 'open' ? (LEVEL_LABELS[e.trust_level] ? e.trust_level : (e.trust_level == null || e.trust_level === '' ? 'new' : null)) : null;
  // null or "" is unknown, not a zero-hour hold.
  const hours = e.hold_window_hours === null || e.hold_window_hours === '' ? NaN : Number(e.hold_window_hours);
  const holdHours = Number.isFinite(hours) && hours >= 0 ? hours : null;
  const pending = Number(e.pending_usdc);
  const voided = Number(e.voided_usdc);
  const mature = e.next_mature_at_utc ? new Date(e.next_mature_at_utc) : null;
  return {
    track,
    trackLabel: track === 'partner' ? 'Partner' : (track === 'open' ? 'Open' : null),
    level,
    levelLabel: level ? LEVEL_LABELS[level] : null,
    holdHours,
    pendingUSDC: Number.isFinite(pending) && pending > 0 ? pending : 0,
    voidedUSDC: Number.isFinite(voided) && voided > 0 ? voided : 0,
    nextMatureAt: mature && !Number.isNaN(mature.getTime()) ? mature.toISOString() : null,
    frozen: e.frozen === true,
  };
}

// "72 hours", "24 hours", "None"; null when the Gateway did not say.
export function holdLabel(holdHours) {
  if (holdHours === null || holdHours === undefined) return null;
  if (holdHours === 0) return 'None';
  return `${holdHours} hour${holdHours === 1 ? '' : 's'}`;
}
