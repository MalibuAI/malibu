// Shared by the /affiliate/ page and the Console affiliate view.
import { UNLIMITED_PLAN } from './plans-data.mjs';
import { normalizeReferralSlug, readStoredReferral } from './referral-attribution.mjs';

export const UNLIMITED_COMMISSION_PCT = 22;
export const COMMISSION_MONTHS = 12;
export const WANTED_NAME_KEY = 'malibu.affiliate.wantedName';

// The promo code every affiliate link carries: $5 off the first Unlimited month,
// by card. It must match the code in billing. Change it here only.
export const SHARED_CODE = 'MALIBU5';
export const SHARED_CODE_OFF_USD = 5;
export const FIRST_MONTH_USD = UNLIMITED_PLAN.priceUsd - SHARED_CODE_OFF_USD;

// Launch switch for pages that cannot ask the API: the time in
// affiliate.new_terms_since_utc. Before it, no link, post or plan page shows the code.
export const OFFER_SINCE_UTC = '2027-01-01T16:00:00Z';

// Choosing a link name on /affiliate/. Turn it on once every affiliate can claim one.
export const LINK_NAMES_ON = false;

export function offerStarted(since = OFFER_SINCE_UTC, nowMs = Date.now()) {
  const start = Date.parse(since || '');
  return Number.isFinite(start) && start <= nowMs;
}

export const CREATOR_HINT = 'New here from a creator? Open their link first to also get a bonus on your first top-up.';

function hasStoredReferral() {
  try {
    return Boolean(readStoredReferral());
  } catch {
    return false; // storage blocked
  }
}

/** The line by the code box for a visitor who did not come through a link, or ''. */
export function creatorHint({ referred = hasStoredReferral(), started = offerStarted() } = {}) {
  return started && !referred ? CREATOR_HINT : '';
}

/** The affiliate's link. Once the offer started it opens the plan with the code filled in. */
export function shareUrl(name, started = offerStarted()) {
  const ref = normalizeReferralSlug(name) || 'yourcode';
  return started
    ? `https://malibu.tech/unlimited/?ref=${ref}&promo=${SHARED_CODE}`
    : `https://malibu.tech/?ref=${ref}`;
}

export function estimateUnlimitedEarnings(people) {
  const n = Math.max(0, Math.floor(Number(people) || 0));
  const share = (usd) => Math.round(n * usd * UNLIMITED_COMMISSION_PCT) / 100;
  const first = share(FIRST_MONTH_USD);
  const monthly = share(UNLIMITED_PLAN.priceUsd);
  return { first, monthly, yearly: Math.round((first + monthly * (COMMISSION_MONTHS - 1)) * 100) / 100 };
}

const price = `$${UNLIMITED_PLAN.priceUsd}`;
const deal = `the first month is $${FIRST_MONTH_USD} by card, and your first top-up gets a bonus of up to $15`;

export const SHARE_POSTS = {
  X: (url) => `I found a flat price for running my coding agent.\n\nMalibu Unlimited: DeepSeek V4.1 Flash for ${price} a month, no token bill.\n\nWith my link, ${deal}.\n\n${url}`,
  Telegram: (url) => `If you use a coding agent, look at Malibu Unlimited.\n\nIt is DeepSeek V4.1 Flash at a flat price: ${price} a month. Cancel anytime.\n\nWith my link, ${deal}.\n\n${url}`,
  YouTube: (url) => `Try Malibu Unlimited: ${url}\n\nDeepSeek V4.1 Flash for your coding agent, ${price} a month. With my link, ${deal}.`,
  Discord: (url) => `For anyone running coding agents: Malibu Unlimited gives you DeepSeek V4.1 Flash at a flat price: ${price} a month.\n\nWith my link, ${deal}.\n\n${url}`,
};

// The name typed on /affiliate/ before signing in, so the Console can offer it.
export function rememberWantedName(name, storage) {
  try {
    const store = storage || localStorage;
    const slug = normalizeReferralSlug(name);
    if (slug) store.setItem(WANTED_NAME_KEY, slug);
    else store.removeItem(WANTED_NAME_KEY);
  } catch { /* storage blocked */ }
}

export function readWantedName(storage) {
  try {
    return normalizeReferralSlug((storage || localStorage).getItem(WANTED_NAME_KEY));
  } catch {
    return '';
  }
}
