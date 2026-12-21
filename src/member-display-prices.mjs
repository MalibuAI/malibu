// Display prices at the top member tier.
//
// Public price surfaces (the /models/ table and cards, the homepage rows, the
// cost estimator and the model pages) show each member model at the price a
// member on the highest tier pays. Everything comes from the live public
// catalog, GET /v1/plans/catalog -> member_tiers:
//
//   { window_days, tiers: [{ tier, min_deposit_credits, discount_bps }], models: [...] }
//
// so adding a model to, or removing it from, the member list, or changing a
// tier's discount, changes the displayed prices with no site release. While
// member_tiers is missing (tiers switched off) or the catalog can't be read,
// prices stay at pay-as-you-go.
//
// Only display surfaces use this. Billing views in the Console (activity,
// dashboard, earnings) keep reading the plain card through loadRateCard.

import { canonicalCatalogId } from './models-data.mjs';
import { isFallbackRateCard, loadRateCard, markFallbackRateCard } from './rate-card-source.mjs';

export const PLANS_CATALOG_PATH = '/v1/plans/catalog';

// Mirrors the coordinator's MaxMemberDiscountBps bound: a discount must leave
// something to pay.
const MAX_DISCOUNT_BPS = 9999;
const CREDITS_PER_USD = 1_000_000;

const RATE_FIELDS = [
  'prompt_rate_per_mtok',
  'prompt_cache_hit_rate_per_mtok',
  'completion_rate_per_mtok',
];

function cleanModelKey(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

// topMemberTier returns the tier with the largest valid discount, or null.
export function topMemberTier(memberTiers) {
  const tiers = Array.isArray(memberTiers?.tiers) ? memberTiers.tiers : [];
  let best = null;
  for (const t of tiers) {
    const bps = typeof t?.discount_bps === 'number' ? t.discount_bps : NaN;
    const tier = typeof t?.tier === 'string' ? t.tier.trim() : '';
    if (!tier || !Number.isInteger(bps) || bps < 1 || bps > MAX_DISCOUNT_BPS) continue;
    if (!best || bps > best.discountBps) {
      const minCredits = Number(t?.min_deposit_credits);
      best = {
        tier,
        discountBps: bps,
        minDepositUsd: Number.isFinite(minCredits) && minCredits > 0 ? minCredits / CREDITS_PER_USD : null,
        windowDays: Number.isInteger(memberTiers?.window_days) && memberTiers.window_days > 0 ? memberTiers.window_days : null,
      };
    }
  }
  return best;
}

// memberModelKeys returns the set of lowercased and canonical ids of the
// member models, so rate-card keys match the way the coordinator matches them
// (raw key or normalized key).
export function memberModelKeys(memberTiers) {
  const keys = new Set();
  const models = Array.isArray(memberTiers?.models) ? memberTiers.models : [];
  for (const m of models) {
    const raw = cleanModelKey(m);
    if (!raw) continue;
    keys.add(raw);
    const canon = canonicalCatalogId(raw);
    if (canon) keys.add(canon);
  }
  return keys;
}

function isMemberKey(rowKey, keys) {
  const raw = cleanModelKey(rowKey);
  if (!raw || raw === 'default') return false;
  if (keys.has(raw)) return true;
  const canon = canonicalCatalogId(raw);
  return Boolean(canon && keys.has(canon));
}

// discountCredits keeps (10000 - bps)/10000 of a rate, rounding down and
// never below 1 for a non-zero rate: the coordinator's rounding.
export function discountCredits(rate, discountBps) {
  const n = Number(rate);
  if (!Number.isFinite(n) || n <= 0) return rate;
  const keep = 10_000 - discountBps;
  return Math.max(Math.floor((n * keep) / 10_000), 1);
}

// applyTopTierDisplayPrices returns a copy of rateCard with every member
// model's rates at the top tier's discount. Each discounted row keeps its
// pay-as-you-go rates under payg_* and carries member_discount_bps; the card
// carries member_display { tier, discount_bps, min_deposit_usd, window_days }.
// With no member tiers, or no member model on the card, rateCard is returned
// unchanged.
export function applyTopTierDisplayPrices(rateCard, plansCatalog) {
  const rows = rateCard?.rows;
  if (!rows || typeof rows !== 'object') return rateCard;
  const memberTiers = plansCatalog?.member_tiers;
  const top = topMemberTier(memberTiers);
  if (!top) return rateCard;
  const keys = memberModelKeys(memberTiers);
  if (!keys.size) return rateCard;

  let changed = 0;
  const outRows = {};
  for (const [key, row] of Object.entries(rows)) {
    if (!row || typeof row !== 'object' || !isMemberKey(key, keys)) {
      outRows[key] = row;
      continue;
    }
    const next = { ...row, member_discount_bps: top.discountBps };
    const prompt = Number(row.prompt_rate_per_mtok);
    for (const field of RATE_FIELDS) {
      if (row[field] == null) continue;
      let base = Number(row[field]);
      if (!Number.isFinite(base)) continue;
      // The coordinator never bills a cache hit above the prompt rate.
      if (field === 'prompt_cache_hit_rate_per_mtok' && Number.isFinite(prompt)) base = Math.min(base, prompt);
      next[`payg_${field}`] = row[field];
      next[field] = discountCredits(base, top.discountBps);
    }
    // A precomputed discount vs official prices no longer holds.
    delete next.discount_pct;
    outRows[key] = next;
    changed += 1;
  }
  if (!changed) return rateCard;
  return {
    ...rateCard,
    rows: outRows,
    member_display: {
      tier: top.tier,
      discount_bps: top.discountBps,
      min_deposit_usd: top.minDepositUsd,
      window_days: top.windowDays,
    },
  };
}

// loadDisplayRateCard reads the rate card (merged view first, as
// loadRateCard) and the public plans catalog, and returns the card with
// member models at the top tier's price. A plans catalog that can't be read
// leaves pay-as-you-go prices and marks the card as a fallback, so callers
// that cache it try again on the next poll.
export async function loadDisplayRateCard(getJson, base = '') {
  const [cardRes, plansRes] = await Promise.allSettled([
    loadRateCard(getJson, base),
    getJson(`${base}${PLANS_CATALOG_PATH}`),
  ]);
  if (cardRes.status === 'rejected') throw cardRes.reason;
  const card = cardRes.value;
  if (plansRes.status === 'rejected' || !plansRes.value || typeof plansRes.value !== 'object') {
    return markFallbackRateCard(card);
  }
  const out = applyTopTierDisplayPrices(card, plansRes.value);
  if (out !== card && isFallbackRateCard(card)) markFallbackRateCard(out);
  return out;
}

function pctLabel(bps) {
  return `${Number((bps / 100).toFixed(2))}%`;
}

function usdLabel(usd) {
  return Number.isInteger(usd) ? `$${usd}` : `$${usd.toFixed(2)}`;
}

function titleCase(s) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

// memberDisplayNoteText is the one-line note under a price list, or '' when
// no member price is shown.
export function memberDisplayNoteText(rateCard) {
  const md = rateCard?.member_display;
  const bps = Number(md?.discount_bps);
  if (!md || !Number.isInteger(bps) || bps < 1) return '';
  const tier = titleCase(String(md.tier || '').trim()) || 'Top tier';
  const deposit = Number.isFinite(md.min_deposit_usd) && md.min_deposit_usd > 0
    ? ` with ${usdLabel(md.min_deposit_usd)}+ deposited in the last ${md.window_days || 30} days`
    : '';
  return `* ${tier} member price: ${pctLabel(bps)} off pay-as-you-go${deposit}.`;
}
