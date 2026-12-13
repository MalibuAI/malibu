// Pure helpers for the Earn (seller onboarding) view. No DOM access, so the
// rules here are unit tested in test/console-earn.test.mjs.
// Contract: SPEC-056 (Seller API-Key & Quota Marketplace).

export const OFFER_STATUS = Object.freeze({
  ACTIVE: 'active',
  INACTIVE: 'inactive',
  RETIRED: 'system:chronic_failure',
});

// SPEC-056 pricing: buyback pays a fixed 0.90 of the buyer price; the
// cost_multiplier mode lets the seller pick a share in [0.50, 0.95].
export const BUYBACK_FACTOR = 0.9;
export const MIN_COST_MULTIPLIER = 0.5;
export const MAX_COST_MULTIPLIER = 0.95;
export const MAX_ACTIVE_OFFERS = 50;

// Preview (simulated data) is allowed only on local and Vercel preview hosts.
// It is never available on malibu.tech, whatever the query string says.
export function isPreviewHostname(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/\.$/, '');
  if (!h) return false;
  if (h === 'malibu.tech' || h.endsWith('.malibu.tech')) return false;
  if (h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '::1') return true;
  return h.endsWith('.vercel.app') && h.length > '.vercel.app'.length;
}

// Error codes the seller API returns, mapped to plain, actionable copy.
export const ERROR_COPY = Object.freeze({
  invalid_key: 'The provider rejected this key. Check that it is active and copied in full.',
  vendor_not_supported: "That provider isn't on the supported list yet.",
  provider_protocol_unsupported: 'Direct Anthropic /v1/messages keys are not supported yet. Use an AWS Bedrock, GCP Vertex or OpenRouter key for Anthropic models.',
  no_servable_models: "This key can't call any model Malibu sells right now.",
  rate_limited: 'Your provider is rate-limiting this key. Try again in a minute.',
  duplicate_offer_for_credential: 'This key already has an active offer for that model.',
  provider_probe_failed: 'The provider did not return a valid completion for this model.',
  github_identity_required: 'Seller onboarding needs a GitHub sign-in. Sign in with GitHub, then try again.',
  seller_console_auth_required: 'Seller onboarding needs a GitHub sign-in. Wallet sessions, prepaid-only keys and budgeted sub-keys cannot manage seller offers.',
  seller_management_key_forbidden: 'This key cannot manage seller offers. Sign in with GitHub and use your main Console session.',
  seller_probe_rate_limited: 'Too many key checks in the last minute. Wait a minute, then try again.',
  min_payout_not_met: 'You need at least $0.01 USDC available before you can withdraw.',
  payout_cap_exceeded: 'This withdrawal is over the payout limit for now. Try a smaller amount later, or wait for the daily limit to reset.',
  payout_address_required: 'Add a Base payout address before going live.',
  payouts_not_configured: 'Payouts are not switched on yet. Your earnings are safe and you can withdraw once they are.',
  seller_marketplace_unavailable: 'Seller onboarding is not available right now. Try again later.',
  payout_address_mismatch: 'Your seller account already has a locked payout address, and payouts can only go there. Go live with that address instead.',
  invalid_payout_address: 'Enter a valid Base address: 0x followed by 40 hex characters.',
  offer_not_found: 'That offer no longer exists. Refresh to see your current offers.',
  network_error: 'Could not reach api.malibu.tech. Check your connection and try again.',
});

export const AUTH_ERROR_CODES = Object.freeze(new Set([
  'github_identity_required',
  'seller_console_auth_required',
  'seller_management_key_forbidden',
  'missing_bearer_token',
]));

export function isAuthErrorCode(code) {
  return AUTH_ERROR_CODES.has(String(code || ''));
}

export function errorMessage(code, serverMessage, fallback = 'Something went wrong. Try again.') {
  const c = String(code || '');
  if (Object.prototype.hasOwnProperty.call(ERROR_COPY, c)) return ERROR_COPY[c];
  const m = String(serverMessage || '').trim();
  return m || fallback;
}

// Read { error: { code, message } } from a seller API response without throwing.
export async function readApiError(res, fallbackCode = 'request_failed') {
  let data = null;
  try { data = await res.json(); } catch { /* non-JSON body */ }
  const code = data?.error?.code || fallbackCode;
  return { code, message: errorMessage(code, data?.error?.message), data };
}

// Payout factor sent to and applied by the backend: the seller's share of
// the buyer price for every token their key serves.
export function clampCostMultiplier(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return BUYBACK_FACTOR;
  const clamped = Math.min(MAX_COST_MULTIPLIER, Math.max(MIN_COST_MULTIPLIER, n));
  return Math.round(clamped * 100) / 100;
}

export function sharePctToMultiplier(pct) {
  return clampCostMultiplier(Number(pct) / 100);
}

export function payoutFactor(mode, sharePct) {
  return mode === 'cost_multiplier' ? sharePctToMultiplier(sharePct) : BUYBACK_FACTOR;
}

export function sharePctLabel(factor) {
  return `${Math.round(Number(factor) * 100)}%`;
}

// Seller USDC per 1M tokens for a buyer price per 1M tokens.
export function sellerPayoutPerM(buyerPerM, factor) {
  const b = Number(buyerPerM);
  const f = Number(factor);
  if (!Number.isFinite(b) || !Number.isFinite(f) || b <= 0 || f <= 0) return 0;
  return b * f;
}

export function formatUSD(value, decimals = 2) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 'n/a';
  return `$${n.toFixed(decimals)}`;
}

export function formatCashUSDC(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 'n/a';
  return `$${n.toFixed(n < 0.1 ? 4 : 2)} USDC`;
}

export function isValidEvmAddress(addr) {
  return /^0x[0-9a-fA-F]{40}$/.test(String(addr || '').trim());
}

// Offer actions. Each targets one offer by id; Resume never applies to a
// retired offer (SPEC-056 R002: it must pass check-again instead).
export function offerActions(offer) {
  const status = offer?.status;
  return {
    pause: status === OFFER_STATUS.ACTIVE,
    resume: status === OFFER_STATUS.INACTIVE,
    checkAgain: status === OFFER_STATUS.RETIRED,
    remove: Boolean(offer?.id),
  };
}

export function offerActionRequest(action, offerId) {
  const id = String(offerId || '');
  if (!id) return null;
  const path = `/offers/${encodeURIComponent(id)}`;
  switch (action) {
    case 'pause': return { path, method: 'PATCH', body: { status: OFFER_STATUS.INACTIVE } };
    case 'resume': return { path, method: 'PATCH', body: { status: OFFER_STATUS.ACTIVE } };
    case 'check-again': return { path: `${path}/check-again`, method: 'POST', body: null };
    case 'remove': return { path, method: 'DELETE', body: null };
    default: return null;
  }
}

const ACTION_KEY = { pause: 'pause', resume: 'resume', 'check-again': 'checkAgain', remove: 'remove' };

// Runs one offer action and reports the real outcome. Never reports success
// unless the server answered 2xx.
export async function performOfferAction({ fetchFn, apiBase, headers, action, offer }) {
  const allowedKey = ACTION_KEY[action];
  if (!allowedKey || !offerActions(offer)[allowedKey]) {
    return { ok: false, code: 'action_not_allowed', message: action === 'resume' && offer?.status === OFFER_STATUS.RETIRED
      ? 'This offer was retired after repeated failures. Use Check again to re-test it.'
      : 'That action is not available for this offer.' };
  }
  const req = offerActionRequest(action, offer.id);
  let res;
  try {
    res = await fetchFn(`${apiBase}${req.path}`, {
      method: req.method,
      headers,
      ...(req.body ? { body: JSON.stringify(req.body) } : {}),
    });
  } catch {
    return { ok: false, code: 'network_error', message: ERROR_COPY.network_error };
  }
  if (!res.ok) {
    const err = await readApiError(res);
    return { ok: false, code: err.code, message: err.message, status: res.status };
  }
  return { ok: true, status: res.status };
}

// Overall status across all offers, for the live dashboard header.
export function summarizeOffers(offers) {
  const list = Array.isArray(offers) ? offers : [];
  const counts = { total: list.length, live: 0, backingOff: 0, paused: 0, retired: 0 };
  for (const o of list) {
    if (o?.status === OFFER_STATUS.RETIRED) counts.retired += 1;
    else if (o?.status === OFFER_STATUS.INACTIVE) counts.paused += 1;
    else if (o?.healthy === false) counts.backingOff += 1;
    else counts.live += 1;
  }
  let state = 'none';
  if (counts.live > 0) state = 'live';
  else if (counts.backingOff > 0) state = 'backing_off';
  else if (counts.paused > 0) state = 'paused';
  else if (counts.retired > 0) state = 'retired';
  return { ...counts, state };
}

export function offerStatusLabel(offer) {
  if (offer?.status === OFFER_STATUS.RETIRED) return 'Retired';
  if (offer?.status === OFFER_STATUS.INACTIVE) return 'Paused';
  if (offer?.healthy === false) return 'Backing off';
  return 'Live';
}
