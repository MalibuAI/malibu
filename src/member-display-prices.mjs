// Display prices at the top member tier.
//
// Public model price lists (the /models/ table and cards, the homepage rows,
// the model pages, /uncensored/ and /vs/) and the Console models table and
// chat picker show each member model at the price a member on the highest tier
// pays, marked with a small "*" and explained by a muted note. The /models/
// estimator stays at pay-as-you-go.
// The member list and the tier discounts come from the live public catalog, GET /v1/plans/catalog -> member_tiers, parsed by
// normalizeMemberTiersCatalog (src/plans-data.mjs), so adding a model to the
// member list, removing one, or changing a discount changes the prices the
// pages refresh in the browser with no code change. Text built at deploy time
// (prerendered HTML) follows on the next build. While member_tiers is missing
// (tiers off) or the catalog can't be read, prices stay at pay-as-you-go.
//
// The display card reuses the rate-card field names for member prices, so it
// is for display only: billing views, machine-readable outputs (JSON-LD,
// pricing index, .md and llms text) and the committed snapshot keep the plain
// card or read price.payg.

import { formatDiscountBpsPct, normalizeMemberTiersCatalog } from './plans-data.mjs';
import { isFallbackRateCard, loadRateCard, markFallbackRateCard } from './rate-card-source.mjs';

// Same-origin path the site already forwards to the API (vercel.json and the
// Vite dev proxy, "/api/mp/:path*"); scripts pass the full API URL.
export const PLANS_CATALOG_BROWSER_URL = '/api/mp/v1/plans/catalog';
export const PLANS_CATALOG_API_PATH = '/v1/plans/catalog';

const CREDITS_PER_USD = 1_000_000;
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const RATE_FIELDS = [
  'prompt_rate_per_mtok',
  'prompt_cache_hit_rate_per_mtok',
  'completion_rate_per_mtok',
];

function cleanModelKey(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

// memberDisplayPolicy returns { tier, discountBps, minDepositUsd, windowDays,
// keys } for the tier with the largest discount, or null while member tiers
// are off or malformed.
export function memberDisplayPolicy(plansCatalog) {
  const live = normalizeMemberTiersCatalog(plansCatalog);
  if (!live) return null;
  let top = null;
  for (const t of live.tiers) {
    if (!(t.discountBps > 0)) continue;
    if (!top || t.discountBps > top.discountBps) top = t;
  }
  if (!top) return null;
  // Exact ids only: the coordinator's NormalizeModelKey keeps apart ids the
  // site's canonicalCatalogId merges (TEE twins, vendor prefixes), so a
  // looser match could show a member price on a model billed at
  // pay-as-you-go. Member-list entries are rate-card keys.
  const keys = new Set();
  for (const m of live.models) {
    const raw = cleanModelKey(m.apiId);
    if (!raw || UNSAFE_KEYS.has(raw)) continue;
    keys.add(raw);
  }
  if (!keys.size) return null;
  return {
    tier: top.id,
    discountBps: top.discountBps,
    minDepositUsd: top.minDepositCredits / CREDITS_PER_USD,
    windowDays: live.windowDays,
    keys,
  };
}

function isMemberKey(rowKey, keys) {
  const raw = cleanModelKey(rowKey);
  return Boolean(raw && raw !== 'default' && keys.has(raw));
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
// pay-as-you-go rates under payg_* and carries member_discount_bps. The card
// carries member_tiers_live whenever member tiers are on, and member_display
// { tier, discount_bps, min_deposit_usd, window_days } when at least one row
// is discounted. With member tiers off, rateCard is returned unchanged.
export function applyTopTierDisplayPrices(rateCard, plansCatalog) {
  const rows = rateCard?.rows;
  if (!rows || typeof rows !== 'object') return rateCard;
  // Already a display card: never discount twice.
  if (rateCard.member_tiers_live) return rateCard;
  const policy = memberDisplayPolicy(plansCatalog);
  if (!policy) return rateCard;

  let changed = 0;
  const outRows = {};
  for (const [key, row] of Object.entries(rows)) {
    if (UNSAFE_KEYS.has(key)) continue;
    if (!row || typeof row !== 'object' || !isMemberKey(key, policy.keys)) {
      outRows[key] = row;
      continue;
    }
    const prompt = Number(row.prompt_rate_per_mtok);
    const completion = Number(row.completion_rate_per_mtok);
    // The coordinator skips the discount when either leg is free or unset.
    if (!(prompt > 0) || !(completion > 0)) {
      outRows[key] = row;
      continue;
    }
    const next = { ...row, member_discount_bps: policy.discountBps };
    for (const field of RATE_FIELDS) {
      if (row[field] == null) continue;
      let base = Number(row[field]);
      if (!Number.isFinite(base)) continue;
      // The coordinator never bills a cache hit above the prompt rate.
      if (field === 'prompt_cache_hit_rate_per_mtok') base = Math.min(base, prompt);
      next[`payg_${field}`] = row[field];
      next[field] = discountCredits(base, policy.discountBps);
    }
    // A precomputed discount vs official prices no longer holds.
    delete next.discount_pct;
    outRows[key] = next;
    changed += 1;
  }
  const out = { ...rateCard, rows: outRows, member_tiers_live: true };
  if (changed) {
    out.member_display = {
      tier: policy.tier,
      discount_bps: policy.discountBps,
      min_deposit_usd: policy.minDepositUsd,
      window_days: policy.windowDays,
    };
  }
  return out;
}

// loadDisplayRateCard reads the rate card (merged view first, as
// loadRateCard) and the public plans catalog, and returns the display card.
// A plans catalog that can't be read leaves pay-as-you-go prices and marks
// the card as a fallback, so callers that cache it try again on the next poll.
export async function loadDisplayRateCard(getJson, base = '', plansCatalogUrl = PLANS_CATALOG_BROWSER_URL) {
  const [cardRes, plansRes] = await Promise.allSettled([
    loadRateCard(getJson, base),
    getJson(plansCatalogUrl),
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

function usdLabel(usd) {
  return Number.isInteger(usd) ? `$${usd}` : `$${usd.toFixed(2)}`;
}

// memberDisplayNoteText is the one-line note under a price list, or '' when
// no member price is shown.
export function memberDisplayNoteText(rateCard) {
  const md = rateCard?.member_display;
  const bps = Number(md?.discount_bps);
  if (!md || !Number.isInteger(bps) || bps < 1) return '';
  const raw = String(md.tier || '').trim();
  const tier = raw ? `${raw.charAt(0).toUpperCase()}${raw.slice(1)}` : 'Top tier';
  const deposit = Number.isFinite(md.min_deposit_usd) && md.min_deposit_usd > 0
    ? ` with ${usdLabel(md.min_deposit_usd)}+ deposited in the last ${md.window_days || 30} days`
    : '';
  return `* ${tier} member price: ${formatDiscountBpsPct(bps)} off pay-as-you-go${deposit}.`;
}
