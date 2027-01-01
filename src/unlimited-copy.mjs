/**
 * Buy-flow copy for https://malibu.tech/unlimited/, keyed by feature flags.
 * DOM-free so it can be unit-tested; src/unlimited.js applies it to the page.
 * Every value interpolated here is a config constant: callers write
 * std-summary and standardSummary() with innerHTML, so never pass API or URL
 * data into these strings.
 */

import { FIRST_MONTH_USD } from './affiliate-share.mjs';
import { UNLIMITED_FUNNEL_CONFIG } from './unlimited-config.mjs';

const { pricing: PRICE } = UNLIMITED_FUNNEL_CONFIG;

// CTA labels for the flow a link really opens (see effectiveCheckoutMode).
export const CTA_LABELS = Object.freeze({
  trial: { full: `Try a day for $${PRICE.trialUsd}`, short: `Try for $${PRICE.trialUsd}` },
  monthly: { full: `Start at $${PRICE.monthlyUsd}/mo`, short: `$${PRICE.monthlyUsd}/mo` },
  // The $29 plan with the payment choice still open: Console shows the list.
  choose: { full: `Get Unlimited for $${PRICE.monthlyUsd}`, short: `Get it · $${PRICE.monthlyUsd}` },
  annual: { full: `Start annual ($${PRICE.annualUsd}/yr)`, short: `$${PRICE.annualUsd}/yr` },
  balance: { full: `Get 30 days for $${PRICE.monthlyUsd}`, short: `Get it · $${PRICE.monthlyUsd}` },
  crypto: { full: `Pay with Base USDC / Tron USDT ($${PRICE.monthlyUsd} / 30d)`, short: `$${PRICE.monthlyUsd} / 30d` },
});

// The monthly button and price unit while the affiliate links' code is filled in.
export const FIRST_MONTH_LABEL = Object.freeze({
  full: `Get the first month for $${FIRST_MONTH_USD}`, short: `First month $${FIRST_MONTH_USD}`, unit: '/first month',
});

// Copy for spots that describe how to buy, keyed by what is live. The static
// HTML carries the shipped-flags text; these strings replace it.
export function flagCopy(key, features) {
  const m = PRICE.monthlyUsd;
  const t = PRICE.trialUsd;
  const h = PRICE.trialHours;
  const s = PRICE.concurrentStreamsPerSeat;
  const card = features.cardSubscriptionEnabled;
  const trial = features.trialEnabled;
  const annual = features.annualEnabled;
  const balanceTerms = `$${m} for 30 days, paid from your Base USDC or Tron USDT balance. No auto-renew.`;
  const yearly = annual ? ` ($${PRICE.annualUsd}/yr)` : '';
  const copy = {
    'hero-micro': trial ? `$${t} day: card only, then $${m}/mo, cancel anytime.`
      : card ? `$${m}/mo per seat · cancel in 1 click anytime` : balanceTerms,
    // Alipay and WeChat Pay reach Unlimited through a balance top-up as well.
    'pay-ways': trial ? `$${m}: card${features.cryptoPayEnabled ? ', Alipay, WeChat Pay or crypto' : ''}.` : '',
    'pricing-intro': trial && annual ? `Start with a $${t} 1-day trial or save ${PRICE.annualMonthsFree} months with annual billing.`
      : trial ? `Start with a $${t} 1-day trial.`
        : annual ? `Save ${PRICE.annualMonthsFree} months with annual billing.`
          : card ? `$${m} a month per seat, cancel in 1 click.` : balanceTerms,
    closing: trial ? `${s} concurrent streams for $${m}/mo${yearly}. Start with a $${t} 1-day trial and cancel in 1 click anytime.`
      : card ? `${s} concurrent streams for $${m}/mo${yearly}. Cancel in 1 click anytime.`
        : `${s} concurrent streams for $${m} per 30 days.`,
    sticky: trial ? `$${t} for ${h}h · then $${m}/mo (${s} streams)` : card ? `$${m}/mo · ${s} streams` : `$${m} / 30 days · ${s} streams`,
    'std-summary': card
      ? `<strong>$${m}/mo auto-renew</strong> per seat. Cancel in 1 click anytime in Console; the plan runs to the end of the paid month.`
      : `<strong>$${m} for 30 days</strong>, paid from your Base USDC or Tron USDT balance. No auto-renew; renew from Console in the last 7 days.`,
  };
  return copy[key] ?? null;
}

/** Pricing-card summary for the chosen cycle under these flags (HTML from constants). */
export function standardSummary(cycle, features) {
  if (cycle === 'annual' && features.annualEnabled) {
    const perMonth = (PRICE.annualUsd / 12).toFixed(2);
    return `<strong>$${PRICE.annualUsd} billed yearly</strong> (equals $${perMonth}/mo, ${PRICE.annualMonthsFree} months free). Includes ${PRICE.concurrentStreamsPerSeat} concurrent streams per seat, no 5-hour or weekly resets. Renews automatically every year at $${PRICE.annualUsd} per seat; cancel in 1 click in Console.`;
  }
  if (features.trialEnabled) {
    return `<strong>$${PRICE.trialUsd} today for ${PRICE.trialHours}h trial</strong>, then $${PRICE.monthlyUsd}/mo auto-renew. Cancel in 1 click anytime in Console before ${PRICE.trialHours}h to pay nothing more.`;
  }
  return flagCopy('std-summary', features);
}
