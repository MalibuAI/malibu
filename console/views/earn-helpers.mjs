// Pure, unit-tested helpers for the Earn view (SPEC-056). No DOM access.

import { challengeRequiresBaseChain, ensureEvmBaseChain } from '../../src/wallet-auth.mjs';

export const OFFER_STATUS = Object.freeze({
  ACTIVE: 'active',
  INACTIVE: 'inactive',
  RETIRED: 'system:chronic_failure',
});

// SPEC-056 pricing: buyback pays the rate card's provider_share_bps;
// cost_multiplier lets the seller pick a share in [0.50, 0.95].
export const BUYBACK_FACTOR = 0.9;
export const MIN_COST_MULTIPLIER = 0.5;
export const MAX_COST_MULTIPLIER = 0.95;
export const MAX_ACTIVE_OFFERS = 50;
// SPEC-056 discount pricing: a whole-number percent off Malibu's rate card,
// bounded dynamically by GET /v1/seller/providers (5..50% on older Gateways,
// 30..95% on current Gateways, pre-filled at 50%). The seller is paid
// (100 - discount)% of the buyer price.
export const MIN_DISCOUNT_PERCENT = 5;
export const MAX_DISCOUNT_PERCENT = 95;
export const DEFAULT_DISCOUNT_PERCENT = 50;
// Older Gateways advertise only min/max_multiplier; their floor is 0.50.
export const LEGACY_MAX_DISCOUNT_PERCENT = 50;
// Wallet RPC timeout for eth_requestAccounts and personal_sign.
export const WALLET_REQUEST_TIMEOUT_MS = 60_000;
// Seller ledger (SPEC-005 Appendix H): $1.00 minimum withdrawal. Partners have
// no hold; open-track sellers have a hold that follows their trust level.
export const MIN_WITHDRAW_USDC = 1;
export const MIN_CONVERT_CREDITS_USD = 0.01;

// Simulated data only on local hosts and Vercel branch previews
// (*-git-*.vercel.app); never production aliases or malibu.tech.
export function isPreviewHostname(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/\.$/, '');
  if (!h) return false;
  if (h === 'malibu.tech' || h.endsWith('.malibu.tech')) return false;
  if (h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '::1') return true;
  return h.endsWith('.vercel.app') && h.slice(0, -'.vercel.app'.length).includes('-git-');
}

// Error codes the seller API returns, mapped to plain, actionable copy.
export const ERROR_COPY = Object.freeze({
  invalid_key: 'The provider rejected this key. Check that it is active and copied in full.',
  vendor_not_supported: "That provider isn't on the supported list yet.",
  provider_protocol_unsupported: 'Direct Anthropic /v1/messages keys are not supported yet. Use an AWS Bedrock, GCP Vertex or OpenRouter key for Anthropic models.',
  no_servable_models: "This key can't call any model Malibu sells right now.",
  rate_limited: 'Your provider is rate-limiting this key. Try again in a minute.',
  provider_quota_exhausted: 'Your provider account is out of credit or hit its spend limit. Add credit or raise your spend limit at your provider, then check again.',
  credential_reported: 'This key cannot be listed on Malibu. Rotate the key at your provider or use a different key.',
  duplicate_offer_for_credential: 'This key already has an active offer for that model.',
  provider_probe_failed: 'The provider did not return a valid completion for this model.',
  github_identity_required: 'Selling needs a seller sign-in. Sign in with your wallet, Google, or GitHub, then try again.',
  seller_console_auth_required: 'Selling needs a seller sign-in. Sign in with your wallet, Google, or GitHub. Prepaid-only keys and budgeted sub-keys cannot manage seller offers.',
  missing_bearer_token: 'Your sign-in has expired. Sign in again to continue.',
  seller_management_key_forbidden: 'This key cannot manage seller offers. Sign in with your wallet, Google, or GitHub instead.',
  invalid_seller_key: 'Your seller sign-in is no longer valid. Sign in again to continue.',
  too_many_seller_keys: 'This wallet has reached the limit of 20 active seller sign-ins. Contact support to clear the old ones.',
  seller_account_deleted: 'This seller account was deleted and cannot be opened again. To sell again, use a different sign-in.',
  invalid_wallet_address: 'Your wallet did not give a valid Base address. Select an account in your wallet and try again.',
  wallet_not_found: 'No browser EVM wallet found. Open this page in a browser with a wallet such as Phantom, MetaMask, Coinbase Wallet, or Rabby, or sign in with Google or GitHub.',
  wallet_connect_failed: 'Your wallet did not connect. Unlock it and try again.',
  wallet_connect_rejected: 'Wallet connection was cancelled.',
  seller_frozen: 'Payouts are paused while Malibu reviews your account. Earnings keep accruing during the review. Contact support to ask for a review.',
  seller_payout_self_dealing: 'This payout wallet is not eligible. Contact support.',
  seller_session_storage_blocked: 'This browser blocked session storage, so the sign-in could not be kept. Allow site data for malibu.tech, or sign in with Google or GitHub.',
  seller_probe_rate_limited: 'Too many key checks in the last minute. Wait a minute, then try again.',
  min_payout_not_met: 'Withdrawals start at $1.00 USDC available.',
  seller_payout_minimum_not_met: 'Withdrawals start at $1.00 USDC available.',
  seller_payout_insufficient_available: 'That is more than your available balance. Refresh and try again.',
  seller_payout_already_in_flight: 'A payout is already on its way. Wait for it to land, then withdraw again.',
  seller_payout_velocity_exceeded: 'You have reached the payout limit for the last 24 hours. Try again later.',
  seller_payout_wallet_required: 'Bind your Base payout wallet with a wallet signature first.',
  seller_payout_wallet_mismatch: 'Payouts can only go to the locked address on your seller account.',
  seller_transfer_verifier_unavailable: 'Payouts are not switched on yet. Your earnings are safe and you can withdraw once they are.',
  seller_terms_ack_required: 'Tick both boxes about your provider\'s terms before listing this key.',
  invalid_pricing: 'That discount is outside the allowed range. Pick a whole number in the range shown.',
  seller_ledger_unavailable: 'Earnings are not available right now. Your balance is safe. Try again in a few minutes.',
  payout_cap_exceeded: 'This withdrawal is over the payout limit for now. Try a smaller amount later, or wait for the daily limit to reset.',
  payout_address_required: 'Add a Base payout address before going live.',
  payouts_not_configured: 'Payouts are not switched on yet. Your earnings are safe and you can withdraw once they are.',
  seller_marketplace_unavailable: 'Seller onboarding is not available right now. Try again later.',
  seller_self_serve_closed: 'Listing new keys is invite-only for now. If you already have offers or earnings here, you can still pause offers and withdraw.',
  payout_address_mismatch: 'Your seller account already has a locked payout address, and payouts can only go there. Go live with that address instead.',
  invalid_payout_address: 'Enter a valid Base address: 0x followed by 40 hex characters.',
  offer_not_found: 'That offer no longer exists. Refresh to see your current offers.',
  seller_fresh_signin_required: 'Binding a payout wallet needs a fresh Console sign-in. Sign in with Google or GitHub again, then sign with your wallet.',
  seller_bind_ticket_failed: 'Console sign-in finished, but Malibu could not confirm it. Sign in with Google or GitHub again.',
  seller_bind_other_account: 'That sign-in belongs to a different Malibu account. Sign in with the Google or GitHub account you use here.',
  seller_auth_unavailable: 'Malibu could not check your sign-in just now. Try again in a moment.',
  payout_wallet_signature_required: 'Sign the message in your wallet to bind it as your payout wallet.',
  payout_wallet_locked: 'Your seller account already has a locked payout wallet. Payouts go there, and it cannot be changed here.',
  siwe_verification_failed: 'The wallet signature did not check out. Sign again with the same wallet.',
  seller_challenge_rate_limited: 'Too many signing requests in the last minute. Wait a minute, then try again.',
  popup_blocked: 'The sign-in window could not open here. Continue in this tab instead; you will add your provider key again.',
  seller_bind_signin_timeout: 'Console sign-in did not finish. Try again, or continue in this tab; you will add your provider key again.',
  wallet_sign_failed: 'Your wallet could not sign. Unlock it, select the account shown here, and sign again.',
  wallet_timeout: 'No response from your wallet. Look for its window, or try again.',
  challenge_mismatch: 'The message to sign did not match this wallet. Nothing was signed. Try again.',
  payout_wallet_in_use: 'This wallet is already the payout wallet of another seller account. Connect a different wallet.',
  wallet_signature_rejected: 'The signature was cancelled in your wallet. Sign again to bind it.',
  seller_key_not_for_inference: 'Seller keys only work on seller pages. Use your Malibu API key for model requests.',
  seller_withdraw_rate_limited: 'Too many withdrawals in the last minute. Wait a minute, then try again.',
  seller_credit_convert_requires_console_account: 'Sign in with a Malibu Console account to convert earnings into API credits. Wallet-only sessions withdraw to Base USDC.',
  seller_credit_convert_minimum_not_met: 'Credit conversions start at $0.01 available.',
  seller_credit_convert_idempotency_conflict: 'That conversion request was already used for a different amount. Refresh and try again.',
  network_error: 'Could not reach api.malibu.tech. Check your connection and try again.',
});

export const AUTH_ERROR_CODES = Object.freeze(new Set([
  'github_identity_required',
  'seller_console_auth_required',
  'seller_management_key_forbidden',
  'missing_bearer_token',
  'invalid_seller_key',
]));

export function isAuthErrorCode(code) {
  return AUTH_ERROR_CODES.has(String(code || ''));
}

// "Not open yet" (routes not deployed, payouts off): a banner, not an error.
const NOT_OPEN_CODES = new Set([
  'payouts_not_configured',
  'seller_transfer_verifier_unavailable',
  'seller_ledger_unavailable',
  'seller_marketplace_unavailable',
]);

export function isNotOpenYet(status, code) {
  if (NOT_OPEN_CODES.has(String(code || ''))) return true;
  return status === 404 || status === 503;
}

// Look up the non-supply-disclosing cheapest active discount for modelId from
// GET /v1/seller/providers market_summary, clamped to the allowed discount bounds.
export function marketBestDiscount(summary, modelId, bounds) {
  const b = bounds || discountBounds();
  if (!summary || typeof summary !== 'object' || !modelId) return { bestDiscount: null, band: 'none' };
  let entry = summary[modelId];
  if (!entry) {
    const key = String(modelId).trim().toLowerCase();
    for (const [k, v] of Object.entries(summary)) {
      if (String(k).trim().toLowerCase() === key) { entry = v; break; }
    }
  }
  if (!entry || typeof entry !== 'object') return { bestDiscount: null, band: 'none' };
  const raw = Number(entry.best_discount_percent);
  if (!Number.isFinite(raw)) return { bestDiscount: null, band: 'none' };
  const band = entry.competition_band === 'active' ? 'active' : (entry.competition_band === 'low' ? 'low' : 'none');
  return { bestDiscount: clampDiscount(raw, b), band };
}

// Format one demand_by_model row from GET /v1/seller/earnings for the Live tab.
export function formatDemandRow(row) {
  const won = Math.max(0, Number(row?.requests_won) || 0);
  const outbid = Math.max(0, Number(row?.skipped_price) || 0);
  const backoff = Math.max(0, Number(row?.skipped_backoff) || 0);
  const capped = Math.max(0, Number(row?.skipped_cap) || 0);
  const concurrency = Math.max(0, Number(row?.skipped_concurrency) || 0);
  const total = won + outbid + backoff + capped + concurrency;
  const pct = row?.win_rate_pct != null && Number.isFinite(Number(row.win_rate_pct))
    ? Math.round(Number(row.win_rate_pct))
    : (total > 0 ? Math.round((won * 100) / total) : null);
  const parts = [];
  if (won > 0) parts.push(`${won} won`);
  if (outbid > 0) parts.push(`${outbid} outbid`);
  if (backoff > 0) parts.push(`${backoff} backed off`);
  if (capped > 0) parts.push(`${capped} hit cap`);
  if (concurrency > 0) parts.push(`${concurrency} at concurrency limit`);
  const detail = parts.length > 0 ? parts.join(' · ') : 'No traffic yet today';
  const tone = pct === null ? 'neutral' : (pct >= 50 ? 'good' : (pct > 0 ? 'warn' : 'bad'));
  return {
    model: String(row?.model || ''),
    won,
    total,
    winRatePct: pct,
    winRateText: pct === null ? 'No traffic' : `${pct}% win rate`,
    detail,
    tone,
  };
}

// Hide providers with live_routing_supported === false.
export function routableProviders(list) {
  return (Array.isArray(list) ? list : []).filter((p) => p && p.id && p.live_routing_supported !== false);
}

// Filter and group routable providers for the searchable Step 2 combobox.
// Verified providers sort ahead of unverified providers within each group.
export function filterProviders(list, query = '') {
  const q = String(query || '').trim().toLowerCase();
  const base = routableProviders(list).filter((p) => {
    if (!q) return true;
    const hay = `${p.name || ''} ${p.id || ''}`.toLowerCase();
    return hay.includes(q);
  });
  const sortGroup = (arr) => [...arr].sort((a, b) => {
    const va = a.verified ? 1 : 0;
    const vb = b.verified ? 1 : 0;
    if (va !== vb) return vb - va;
    return String(a.name || a.id).localeCompare(String(b.name || b.id));
  });
  const direct = sortGroup(base.filter((p) => p.category === 'direct_lab'));
  const aggregators = sortGroup(base.filter((p) => p.category !== 'direct_lab'));
  return { direct, aggregators, flat: [...direct, ...aggregators] };
}

// Only mapped copy is shown, never server text: provider errors can echo a key.
export function errorMessage(code, _serverMessage, fallback = 'Something went wrong. Try again.') {
  const c = String(code || '');
  if (Object.prototype.hasOwnProperty.call(ERROR_COPY, c)) return ERROR_COPY[c];
  return fallback;
}

// Read { error: { code, message } } from a seller API response without throwing.
export async function readApiError(res, fallbackCode = 'request_failed') {
  let data = null;
  try { data = await res.json(); } catch { /* non-JSON body */ }
  const code = data?.error?.code || fallbackCode;
  return { code, message: errorMessage(code, data?.error?.message), data };
}

const clampInt = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

// Discount bounds from GET /v1/seller/providers. A Gateway with
// seller_terms_version takes discount_percent and the resale
// acknowledgements (newApi); an older one refuses unknown JSON fields, so the
// Console sends it only pricing_mode + cost_multiplier inside its advertised
// multiplier range.
export function discountBounds(market = {}) {
  const m = market && typeof market === 'object' ? market : {};
  const terms = typeof m.seller_terms_version === 'string' ? m.seller_terms_version.trim() : '';
  const whole = (v) => (Number.isInteger(v) ? v : NaN);
  let min;
  let max;
  if (terms) {
    min = whole(m.min_discount_percent);
    max = whole(m.max_discount_percent);
  } else {
    const lo = Number(m.min_multiplier);
    const hi = Number(m.max_multiplier);
    // Round inward, so (100 - d) / 100 always stays inside the Gateway's
    // advertised [min_multiplier, max_multiplier]: never a multiplier it refuses.
    max = lo > 0 && lo <= 1 ? Math.floor((1 - lo) * 100 + 1e-9) : NaN;
    min = hi > 0 && hi <= 1 ? Math.ceil((1 - hi) * 100 - 1e-9) : NaN;
  }
  if (!Number.isFinite(min)) min = MIN_DISCOUNT_PERCENT;
  if (!Number.isFinite(max)) max = LEGACY_MAX_DISCOUNT_PERCENT;
  min = clampInt(min, MIN_DISCOUNT_PERCENT, MAX_DISCOUNT_PERCENT);
  max = clampInt(max, min, MAX_DISCOUNT_PERCENT);
  const def = terms && Number.isInteger(m.default_discount_percent) ? m.default_discount_percent : DEFAULT_DISCOUNT_PERCENT;
  return { min, max, def: clampInt(def, min, max), newApi: Boolean(terms), termsVersion: terms };
}

// A typed discount as a whole number inside bounds; blank or invalid gives
// fallback (the key default).
export function clampDiscount(value, bounds, fallback = bounds?.def ?? DEFAULT_DISCOUNT_PERCENT) {
  const b = bounds || discountBounds();
  const raw = typeof value === 'string' ? value.trim() : value;
  const n = raw === '' || raw === null || raw === undefined ? NaN : Math.round(Number(raw));
  return clampInt(Number.isFinite(n) ? n : fallback, b.min, b.max);
}

// Seller share of the buyer price for a discount, as cost_multiplier.
export function discountFactor(discountPct) {
  return Math.round(100 - Number(discountPct)) / 100;
}

// The discount an offer is priced at: discount_percent from a v0.4.8
// Gateway, else 1 - cost_multiplier.
export function offerDiscountPercent(offer) {
  const d = Number(offer?.discount_percent);
  if (offer && offer.discount_percent !== undefined && offer.discount_percent !== null && Number.isFinite(d)) return Math.round(d * 10) / 10;
  const f = Number(offer?.cost_multiplier);
  if (Number.isFinite(f) && f > 0 && f <= 1) return Math.round((1 - f) * 1000) / 10;
  return null;
}

// Exact USDC per 1M in/out tokens at a discount; null if unpriced.
export function sellerRatesAtDiscount(rate, discountPct) {
  if (!rate || !(rate.buyerInPerM > 0 || rate.buyerOutPerM > 0)) return null;
  const factor = discountFactor(discountPct);
  if (!(factor > 0)) return null;
  return { factor, inPerM: sellerPayoutPerM(rate.buyerInPerM, factor), outPerM: sellerPayoutPerM(rate.buyerOutPerM, factor) };
}

// Create-offer request bodies for the selected models. A v0.4.8 Gateway gets
// one bulk request with discount_percent, model_discounts and both
// acknowledgements. An older Gateway gets one legacy request per distinct
// discount (it has no per-model price), with no new fields. Returns [] when
// a model is missing or the acknowledgements are not both given.
export function buildOfferRequests({ bounds, defaultDiscount, modelDiscounts, models, acks, base = {} }) {
  const b = bounds || discountBounds();
  const list = Array.isArray(models) ? models.filter((m) => typeof m === 'string' && m) : [];
  if (list.length === 0 || !acks?.providerTerms || !acks?.persistsState) return [];
  const def = clampDiscount(defaultDiscount, b);
  const per = modelDiscounts instanceof Map ? modelDiscounts : new Map(Object.entries(modelDiscounts || {}));
  const priceOf = (m) => (per.has(m) ? clampDiscount(per.get(m), b, def) : def);
  if (b.newApi) {
    const overrides = {};
    for (const m of list) if (priceOf(m) !== def) overrides[m] = priceOf(m);
    return [{
      ...base,
      models: list,
      discount_percent: def,
      ...(Object.keys(overrides).length > 0 ? { model_discounts: overrides } : {}),
      ack_provider_terms: true,
      ack_persists_state: true,
    }];
  }
  const groups = new Map();
  for (const m of list) {
    const d = priceOf(m);
    if (!groups.has(d)) groups.set(d, []);
    groups.get(d).push(m);
  }
  const order = [...groups.keys()].sort((x, y) => (x === def ? -1 : y === def ? 1 : x - y));
  return order.map((d) => ({ ...base, models: groups.get(d), pricing_mode: 'cost_multiplier', cost_multiplier: discountFactor(d) }));
}

// PATCH body that reprices one offer to a discount.
export function discountPatchBody(discountPct, bounds) {
  const b = bounds || discountBounds();
  const d = clampDiscount(discountPct, b);
  return b.newApi ? { discount_percent: d } : { pricing_mode: 'cost_multiplier', cost_multiplier: discountFactor(d) };
}

// Seller share of the buyer price sent as cost_multiplier.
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

// GET /v1/rate-card to USD per 1M tokens, the same conversion /models/ and
// console/api.js use (credits / 1e6 x usd_per_million_credits);
// provider_share_bps is the buyback share.
export function parseRateCard(rc) {
  const out = { version: '', updated: '', byModel: {} };
  if (!rc || typeof rc !== 'object') return out;
  out.version = String(rc.policy_version || rc.version || '');
  out.updated = String(rc.generated_at || rc.updated_at || '');
  // Fail closed: a row missing any field stays unpriced.
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
  const usdPerMillion = num(rc.usd_per_million_credits);
  if (!(usdPerMillion > 0)) return out;
  const rows = rc.rows && typeof rc.rows === 'object' && !Array.isArray(rc.rows) ? rc.rows : {};
  for (const [id, r] of Object.entries(rows)) {
    if (!r || typeof r !== 'object') continue;
    const bps = num(r.provider_share_bps);
    const pIn = num(r.prompt_rate_per_mtok);
    const pOut = num(r.completion_rate_per_mtok);
    if (!(bps > 0 && bps <= 10000) || !(pIn >= 0) || !(pOut >= 0)) continue;
    const scale = usdPerMillion / 1e6;
    out.byModel[id.toLowerCase()] = { buyerInPerM: pIn * scale, buyerOutPerM: pOut * scale, buybackFactor: bps / 10000 };
  }
  return out;
}

// GET /v1/models lists each model's id plus its aliases. Map every name
// (lowercased) to the whole group, so a seller listing such as
// "google/gemini-4-neon" can find the rate card row "gemini-4-neon".
export function buildModelAliasMap(modelsPayload) {
  const map = new Map();
  const rows = Array.isArray(modelsPayload?.data) ? modelsPayload.data : [];
  for (const m of rows) {
    if (!m || typeof m.id !== 'string' || !m.id) continue;
    const names = [m.id, ...(Array.isArray(m.aliases) ? m.aliases : [])]
      .filter((n) => typeof n === 'string' && n)
      .map((n) => n.toLowerCase());
    const group = [...new Set(names)];
    for (const n of group) {
      const prev = map.get(n);
      map.set(n, prev ? [...new Set([...prev, ...group])] : group);
    }
  }
  return map;
}

// The rate card row for a seller model id, or null. Tries, in order: the id
// itself, its /v1/models aliases, then the id without its vendor prefix
// (everything after the first "/") and that name's aliases.
export function resolveModelRate(modelId, byModel, aliasMap) {
  const rows = byModel || {};
  const id = String(modelId || '').trim().toLowerCase();
  if (!id) return null;
  const lookup = (name) => {
    if (Object.prototype.hasOwnProperty.call(rows, name)) return rows[name];
    for (const alias of aliasMap?.get?.(name) || []) {
      if (Object.prototype.hasOwnProperty.call(rows, alias)) return rows[alias];
    }
    return null;
  };
  const direct = lookup(id);
  if (direct) return direct;
  const slash = id.indexOf('/');
  if (slash > 0 && slash < id.length - 1) return lookup(id.slice(slash + 1));
  return null;
}

// Exact USDC per 1M in/out tokens for a row and mode; null if unpriced.
export function sellerRates(rate, mode, sharePct) {
  if (!rate || !(rate.buyerInPerM > 0 || rate.buyerOutPerM > 0)) return null;
  const factor = mode === 'cost_multiplier' ? sharePctToMultiplier(sharePct) : rate.buybackFactor;
  if (!(factor > 0)) return null;
  return { factor, inPerM: sellerPayoutPerM(rate.buyerInPerM, factor), outPerM: sellerPayoutPerM(rate.buyerOutPerM, factor) };
}

// Four decimals under $0.10 so cheap models never show $0.00.
export function formatRate(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 'n/a';
  return `$${n.toFixed(n < 0.1 ? 4 : 2)}`;
}

// Minimum withdrawal from the payouts response, else the ledger's $1.00.
export function minWithdrawUSDC(payouts) {
  const usd = Number(payouts?.min_payout_usdc);
  if (Number.isFinite(usd) && usd > 0) return usd;
  const credits = Number(payouts?.min_payout_credits);
  if (Number.isFinite(credits) && credits > 0) return credits / 1e6;
  return MIN_WITHDRAW_USDC;
}

export function canWithdraw(payouts) {
  const available = Number(payouts?.available_usdc || 0);
  return available > 0 && available >= minWithdrawUSDC(payouts);
}

// Matured earnings can convert to non-withdrawable API credits on Console
// buyer-capable accounts (wallet-only sessions withdraw to Base USDC).
export function canConvertCredits(payouts, { frozen = false, walletOnly = false } = {}) {
  if (frozen || walletOnly) return false;
  return Number(payouts?.available_usdc || 0) >= MIN_CONVERT_CREDITS_USD;
}

export function formatUSD(value, decimals = 2) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 'n/a';
  return `$${n.toFixed(decimals)}`;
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
    reprice: status === OFFER_STATUS.ACTIVE || status === OFFER_STATUS.INACTIVE,
    remove: Boolean(offer?.id),
  };
}

export function offerActionRequest(action, offerId, opts = {}) {
  const id = String(offerId || '');
  if (!id) return null;
  const path = `/offers/${encodeURIComponent(id)}`;
  switch (action) {
    case 'pause': return { path, method: 'PATCH', body: { status: OFFER_STATUS.INACTIVE } };
    case 'resume': return { path, method: 'PATCH', body: { status: OFFER_STATUS.ACTIVE } };
    case 'check-again': return { path: `${path}/check-again`, method: 'POST', body: null };
    case 'remove': return { path, method: 'DELETE', body: null };
    case 'reprice': return { path, method: 'PATCH', body: discountPatchBody(opts.discount, opts.bounds) };
    default: return null;
  }
}

const ACTION_KEY = { pause: 'pause', resume: 'resume', 'check-again': 'checkAgain', reprice: 'reprice', remove: 'remove' };

// Reports success only on a 2xx.
export async function performOfferAction({ fetchFn, apiBase, headers, action, offer, discount, bounds }) {
  const allowedKey = ACTION_KEY[action];
  if (!allowedKey || !offerActions(offer)[allowedKey]) {
    return { ok: false, code: 'action_not_allowed', message: action === 'resume' && offer?.status === OFFER_STATUS.RETIRED
      ? 'This offer was retired after repeated failures. Use Check again to re-test it.'
      : 'That action is not available for this offer.' };
  }
  const req = offerActionRequest(action, offer.id, { discount, bounds });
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
  const counts = { total: list.length, live: 0, backingOff: 0, paused: 0, retired: 0, other: 0 };
  for (const o of list) {
    if (o?.status === OFFER_STATUS.RETIRED) counts.retired += 1;
    else if (o?.status === OFFER_STATUS.INACTIVE) counts.paused += 1;
    else if (o?.status !== OFFER_STATUS.ACTIVE) counts.other += 1;
    else if (o?.healthy === false) counts.backingOff += 1;
    else counts.live += 1;
  }
  let state = 'none';
  if (counts.live > 0) state = 'live';
  else if (counts.backingOff > 0) state = 'backing_off';
  else if (counts.paused > 0) state = 'paused';
  else if (counts.retired > 0) state = 'retired';
  else if (counts.other > 0) state = 'other';
  return { ...counts, state };
}

export function offerStatusLabel(offer) {
  if (offer?.status === OFFER_STATUS.RETIRED) return 'Retired';
  if (offer?.status === OFFER_STATUS.INACTIVE) return 'Paused';
  if (offer?.status !== OFFER_STATUS.ACTIVE) return 'Updating';
  if (offer?.healthy === false) return 'Backing off';
  return 'Live';
}

// The earnings feed holds at most the newest 50 paid requests.
export const RECENT_REQUESTS_CAP = 50;

export function recentRequestsLabel(n) {
  const v = Math.max(0, Math.floor(Number(n) || 0));
  return v >= RECENT_REQUESTS_CAP ? `${RECENT_REQUESTS_CAP}+` : String(v);
}

// "$0.12 of $25.00 daily cap", "$0.12 today, no daily cap", or "$0.12 today".
export function dailyCapText(e, fmt) {
  const today = fmt(e?.today_earned_usd, 4);
  if (e?.today_cap_unlimited) return `${today} today, no daily cap`;
  const cap = Number(e?.today_cap_usd);
  return cap > 0 ? `${today} of ${fmt(cap)} daily cap` : `${today} today`;
}

// Pre-sign-in copy on Step 1 (no auth needed): provider names from
// GET /v1/seller/providers, live-routed only, in the order served.
export function providerNamesLine(providers) {
  const names = routableProviders(providers)
    .filter((p) => !Array.isArray(p.supported_models) || p.supported_models.length > 0)
    .map((p) => String(p.name || p.id).trim())
    .filter(Boolean);
  if (names.length === 0) return '';
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

// One line of payout math from the providers response; falls back to the
// SPEC-056 launch values when a field is missing.
export function payoutMathLine(market = {}, minWithdraw = MIN_WITHDRAW_USDC) {
  const b = discountBounds(market);
  return `Buyers pay Malibu's list price. You set a discount from ${b.min}% to ${b.max}% off it and are paid the rest in USDC on Base, so a ${b.min}% discount pays you ${100 - b.min}%. Withdraw from ${formatUSD(minWithdraw)}.`;
}

// Sends offer requests one at a time and stops at the first refusal, so a
// failing key or auth error is not repeated. Returns the created offers, the
// first failure, and every model that was not listed: the failed request's
// models, any request not sent after it, and per-model failures inside a
// successful reply. isCurrent() false (the session ended) stops with
// stale: true and nothing applied.
export async function createOffersInSequence({ fetchFn, apiBase, headers, requests, isCurrent = () => true }) {
  const created = [];
  const notListed = [];
  let failure = null;
  for (const [i, body] of (requests || []).entries()) {
    const res = await fetchFn(`${apiBase}/offers/bulk`, { method: 'POST', headers, body: JSON.stringify(body) });
    let data = null;
    try { data = await res.json(); } catch { /* non-JSON body */ }
    if (!isCurrent()) return { stale: true, created: [], failure: null, notListed: [] };
    if (res.ok && Array.isArray(data?.offers) && data.offers.length > 0) {
      created.push(...data.offers);
      for (const f of Array.isArray(data.failures) ? data.failures : []) if (f?.model) notListed.push(String(f.model));
      continue;
    }
    const fail = data?.failures?.[0];
    failure = { code: fail?.code || data?.error?.code || 'provider_probe_failed', message: fail?.message || data?.error?.message };
    for (const rest of requests.slice(i)) notListed.push(...(rest.models || []));
    break;
  }
  const live = new Set(created.map((o) => o.model));
  return { stale: false, created, failure, notListed: [...new Set(notListed)].filter((m) => !live.has(m)) };
}

// Keep only installed EIP-1193 EVM wallets; Solana is excluded because seller
// payouts are USDC on Base.
export function filterEvmWallets(discovered) {
  const list = Array.isArray(discovered)
    ? discovered
    : (Array.isArray(discovered?.evm) ? discovered.evm : (Array.isArray(discovered?.detected) ? discovered.detected : []));
  return list.filter((w) => w && w.chain === 'evm' && w.installed !== false && w.provider && typeof w.provider.request === 'function');
}

// Friendly timeout copy when an extension never surfaces its prompt.
export function walletTimeoutMessage(walletName) {
  const name = String(walletName || '').trim() || 'your wallet';
  return `No response from ${name}. Look for its window, or try again.`;
}

// Races a wallet RPC promise against a timeout and clears the timer on settle.
export function withWalletTimeout(promise, { walletName = '', timeoutMs = WALLET_REQUEST_TIMEOUT_MS } = {}) {
  const ms = Number(timeoutMs) > 0 ? Number(timeoutMs) : WALLET_REQUEST_TIMEOUT_MS;
  let timer = null;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(walletTimeoutMessage(walletName));
      err.code = 'wallet_timeout';
      reject(err);
    }, ms);
  });
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

// Formats the Step 4 payout wallet chip with the wallet name (never a bare
// address alone when the wallet name is known or the wallet is unlocked).
export function formatWalletChipLabel({ walletName = '', address = '', locked = false } = {}) {
  const raw = String(address || '').trim();
  const short = raw.length < 12 ? raw : `${raw.slice(0, 6)}…${raw.slice(-4)}`;
  const name = String(walletName || '').trim() || 'Base wallet';
  return locked ? `${name} · ${short}` : `${name} · ${short} · not locked yet`;
}

// Default payout-wallet shortcut when the Console session signed in with an
// EVM wallet. GitHub (null) and Solana sessions return null and use the picker.
export function evmSignInShortcut(walletSession, detectedEvmWallets = []) {
  if (!walletSession || walletSession.chain !== 'evm' || !isValidEvmAddress(walletSession.address)) return null;
  const evmList = filterEvmWallets(detectedEvmWallets);
  const byId = walletSession.walletId ? evmList.find((w) => w.id === walletSession.walletId) : null;
  const byName = !byId && walletSession.walletName
    ? evmList.find((w) => String(w.name || '').toLowerCase() === String(walletSession.walletName).toLowerCase())
    : null;
  const matched = byId || byName || null;
  return {
    address: walletSession.address.trim(),
    walletId: matched?.id || walletSession.walletId || '',
    walletName: matched?.name || walletSession.walletName || 'EVM wallet',
    matchedWallet: matched,
  };
}

// Normalizes user-rejection errors across EIP-1193 wallets (4001, ethers
// ACTION_REJECTED, nested cause, or standard rejection/cancellation messages).
export function isWalletUserRejection(err) {
  const code = err?.code ?? err?.cause?.code ?? err?.data?.originalError?.code;
  if (code === 4001 || code === 'ACTION_REJECTED') return true;
  const msg = String(err?.message || err?.cause?.message || '');
  return /user rejected|user denied|rejected the request|request rejected|user cancel|cancelled|canceled|declined|aborted/i.test(msg);
}

// Retries alternate EIP-191 parameter shapes only on clear invalid-parameter or
// encoding errors (-32602 / -32600 / hex/param message), never on unrelated errors.
export function isRetryableSignParamError(err) {
  if (!err || err?.code === 'wallet_timeout' || isWalletUserRejection(err)) return false;
  const code = err?.code ?? err?.cause?.code ?? err?.data?.originalError?.code;
  if (code === -32602 || code === -32600) return true;
  const msg = String(err?.message || err?.cause?.message || '');
  return /invalid params|invalid input|invalid hex|expected.*hex|non-hex|hex string/i.test(msg);
}

// Formats a client-side wallet personal_sign failure with a sanitized RPC error
// code and short reason while keeping plain recovery guidance.
export function formatWalletSignFailure(walletName, err) {
  const base = ERROR_COPY.wallet_sign_failed;
  const name = String(walletName || '').trim() || 'Wallet';
  const rawCode = err?.code ?? err?.cause?.code ?? err?.data?.originalError?.code;
  const codeStr = (rawCode !== undefined && rawCode !== null && String(rawCode).trim() !== '')
    ? String(rawCode).trim().replace(/[^\x20-\x7E]/g, '').slice(0, 32)
    : '';
  const rawMsg = String(err?.shortMessage || err?.message || err?.cause?.message || '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  if (!codeStr && !rawMsg) return base;
  const detail = codeStr && rawMsg
    ? `${name} returned code ${codeStr}: ${rawMsg}`
    : (codeStr ? `${name} returned code ${codeStr}.` : `${name}: ${rawMsg}`);
  return `${base} (${detail})`;
}

// Executes EIP-191 personal_sign on the chosen provider with ordered parameter
// variants so wallets requiring checksummed address + hex message or UTF-8
// fallback work reliably. Never retries user rejections or timeouts.
export async function requestEvmPersonalSign({
  provider,
  message,
  activeAddress,
  challengeAddress = '',
  chainId = null,
  walletName = '',
  encodeHex,
  timeoutMs = WALLET_REQUEST_TIMEOUT_MS,
} = {}) {
  const msg = String(message || '');
  const hex = typeof encodeHex === 'function' ? encodeHex(msg) : msg;
  const primaryAddr = isValidEvmAddress(challengeAddress) ? challengeAddress.trim() : String(activeAddress || '').trim();
  const activeAddr = isValidEvmAddress(activeAddress) ? activeAddress.trim() : primaryAddr;

  if (challengeRequiresBaseChain(msg, chainId)) {
    await ensureEvmBaseChain(provider, {
      wrap: (p) => withWalletTimeout(p, { walletName, timeoutMs }),
    });
  }

  const candidates = [];
  const seen = new Set();
  const push = (payload, addr) => {
    if (!payload || !addr) return;
    const k = `${payload}::${addr}`;
    if (seen.has(k)) return;
    seen.add(k);
    candidates.push([payload, addr]);
  };
  push(hex, primaryAddr);
  push(hex, activeAddr);
  push(msg, activeAddr);

  let firstErr = null;
  for (const params of candidates) {
    try {
      const sig = await withWalletTimeout(
        provider.request({ method: 'personal_sign', params }),
        { walletName, timeoutMs },
      );
      if (typeof sig === 'string' && sig.trim()) return sig.trim();
      throw new Error('Wallet returned an empty signature.');
    } catch (err) {
      if (!firstErr) firstErr = err;
      if (!isRetryableSignParamError(err)) throw err;
    }
  }
  throw firstErr || new Error('Wallet signing failed.');
}

