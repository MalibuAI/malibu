import { PASS_PLANS } from './plans-data.mjs';
import { OFFICIAL_MODEL_BENCHMARKS } from './pricing-benchmarks.mjs';

// What /passes/ shows for each state of the live plan catalog. No DOM here, so tests can run it.

/** Splits seats into rows like a small cinema: the middle rows are the widest. */
export function seatRows(total) {
  if (total <= 10) return [Math.ceil(total / 2), Math.floor(total / 2)].filter(Boolean);
  const rows = [Math.floor(total / 3), 0, Math.floor(total / 3)];
  rows[1] = total - rows[0] - rows[2];
  return rows;
}

/**
 * 'open' when at least one Pass can be bought, 'sold' when every Pass is sold out and a waitlist is open,
 * 'sale' when people on the waitlist can buy and others can join it, 'members' when nobody can join, 'full' when every Pass is sold out without a waitlist, else 'soon'.
 */
export function passPageState(catalog) {
  const tiers = catalog?.tiers || [];
  if (tiers.some((t) => t.ctaMode === 'buy')) return 'open';
  if (tiers.some((t) => t.sale?.waitlistOnly)) return tiers.some((t) => t.ctaMode === 'waitlist') ? 'sale' : 'members';
  if (tiers.length === PASS_PLANS.length && tiers.every((t) => t.soldOut && (t.salesEnabled || t.waitlistEnabled))) {
    return tiers.some((t) => t.waitlistEnabled) ? 'sold' : 'full';
  }
  return 'soon';
}

/** Seats left, only when the API sends a real count. The page never makes one up. */
function liveSeats(rawTier) {
  const total = rawTier?.seats_total;
  const left = rawTier?.seats_left;
  if (!Number.isInteger(total) || !Number.isInteger(left) || total < 1) return null;
  return { total, left: Math.min(Math.max(left, 0), total) };
}

/** Only the waitlist can buy: the seats kept for it are shown, and the way in is to join. */
function waitlistSaleView(plan, sale, canJoin) {
  const { waitlistSeats: total, waitlistSeatsLeft: left } = sale;
  const chairs = Math.min(total, MAX_CHAIRS);
  return {
    total,
    chairs,
    soldOut: false,
    waitlistOnly: true,
    taken: total ? Math.floor(((total - left) / total) * chairs) : 0,
    countNumber: String(left),
    countLabel: 'waitlist seats left',
    seatsText: `${left} of ${total} waitlist seats left`,
    lotLabel: canJoin ? 'Join the waitlist' : 'For the waitlist',
    ctaLabel: canJoin ? 'Join the waitlist' : 'On the waitlist? Sign in',
    href: `/console/balance/?plan=${plan.id}&${canJoin ? 'waitlist' : 'seat'}=1`,
  };
}

/** The most chairs drawn for one Pass; larger rounds are drawn to scale. */
export const MAX_CHAIRS = 60;

export function passTierView(plan, catalog, rawCatalog) {
  const tier = catalog?.tiers?.find((t) => t.id === plan.id);
  const mode = tier?.ctaMode || 'hidden';
  const soldOut = Boolean(tier?.soldOut && (tier.salesEnabled || tier.waitlistEnabled));
  const rawTiers = rawCatalog?.pass?.tiers;
  const seats = tier?.salesEnabled && Array.isArray(rawTiers)
    ? liveSeats(rawTiers.find((t) => t?.tier === plan.id))
    : null;
  const total = (mode === 'buy' && tier?.sale?.seats) || seats?.total || tier?.batchSeats || plan.batchSeats;
  if (tier?.sale?.waitlistOnly && mode !== 'buy') return waitlistSaleView(plan, tier.sale, mode === 'waitlist');
  const chairs = Math.min(total, MAX_CHAIRS);
  const left = soldOut ? 0 : seats?.left;
  const counted = Number.isInteger(left) && left > 0;
  const base = `/console/balance/?plan=${plan.id}`;
  return {
    total,
    chairs,
    soldOut,
    taken: soldOut ? chairs : (counted ? Math.floor(((total - left) / total) * chairs) : 0),
    countNumber: soldOut ? 'Sold out' : String(counted ? left : total),
    countLabel: soldOut ? '' : (counted ? `of ${total} left` : 'seats'),
    seatsText: soldOut ? 'Sold out' : (counted ? `${left} of ${total} seats left` : `${total} seats`),
    lotLabel: mode === 'buy' ? `Take a ${plan.shortName} seat`
      : (mode === 'waitlist' ? 'Join the waitlist' : `See the ${plan.shortName}`),
    ctaLabel: mode === 'buy' ? `Get ${plan.shortName}`
      : (mode === 'waitlist' ? 'Join the waitlist' : (soldOut ? 'Sold out' : 'Opens soon')),
    // go=checkout: the Console opens the card page right after sign-in.
    href: mode === 'buy' ? `${base}&go=checkout` : (mode === 'waitlist' ? `${base}&waitlist=1` : ''),
  };
}

/** DeepSeek's own peak list price in USD per 1M tokens. A Pass counts usage at these prices. */
const DEEPSEEK = OFFICIAL_MODEL_BENCHMARKS['deepseek-v4.1-flash'];
export const DEEPSEEK_PEAK_USD = Object.freeze({ input: DEEPSEEK.in, cached: DEEPSEEK.cached, output: DEEPSEEK.out });
const DEEPSEEK_OFF_PEAK_USD = Object.freeze({ input: DEEPSEEK.offPeak.in, cached: DEEPSEEK.offPeak.cached, output: DEEPSEEK.offPeak.out });

function monthCost(tokens, rates) {
  return Object.entries(rates).reduce((sum, [kind, usd]) => sum + tokens[kind] * usd, 0);
}

/** Prices a month of tokens (in millions) and picks the smallest Pass that covers it; no plan means Unlimited. */
export function fitMonth(tokens, plans) {
  const peakUsd = monthCost(tokens, DEEPSEEK_PEAK_USD);
  const plan = plans.find((p) => peakUsd <= p.peakValueUsd + 1e-9) || null;
  return { peakUsd, offPeakUsd: monthCost(tokens, DEEPSEEK_OFF_PEAK_USD), plan, share: plan ? Math.round((peakUsd / plan.peakValueUsd) * 100) : null };
}

export function tokenLabel(millions) {
  return millions >= 1000 ? `${Number((millions / 1000).toFixed(2))}B` : `${millions}M`;
}
