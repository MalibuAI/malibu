/**
 * Contextual Malibu Plans upgrade prompt for low-balance (< $2) and high
 * free-quota (>= 80%) states on Console Home and Console Billing.
 */
import { UNLIMITED_FUNNEL_CONFIG, currentUnlimitedFeatures, unlimitedStandardModel } from '../../src/unlimited-config.mjs';
import { hasActiveWholesalePass } from '../plans-banner.mjs';
import { hasUnpaidUnlimited, isUnlimitedPurchaseOffer, unlimitedOfferState } from './unlimited-subscription.mjs';

export const LOW_BALANCE_THRESHOLD_USD = 2;
export const HIGH_QUOTA_THRESHOLD_PCT = 80;
export const UPGRADE_STARTER_HREF = '/console/balance/?plan=starter';
export const UPGRADE_BUILDER_HREF = '/console/balance/?plan=builder';
export const UPGRADE_PLANS_HREF = '/plans/';
export const UPGRADE_UNLIMITED_HREF = '/console/balance/?plan=unlimited&billing=monthly&src=console-low-balance';

function escapeText(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    '\'': '&#39;',
  }[ch]));
}

export function evaluateUpgradePromptState({
  availableUsd = null,
  quotaPercent = 0,
  dailyTokensLimit = 0,
  planData = null,
} = {}) {
  if (hasActiveWholesalePass(planData)) {
    return { show: false, lowBalance: false, highQuota: false, reason: 'active_plan' };
  }
  // A deposit does not restart an unpaid Unlimited plan, so do not offer one
  // next to the payment notice.
  if (hasUnpaidUnlimited(planData)) {
    return { show: false, lowBalance: false, highQuota: false, reason: 'unlimited_unpaid' };
  }
  const availNum = (availableUsd === '' || availableUsd == null || typeof availableUsd === 'boolean')
    ? NaN
    : Number(availableUsd);
  const lowBalance = Number.isFinite(availNum) && availNum < LOW_BALANCE_THRESHOLD_USD;

  const limitNum = Number(dailyTokensLimit) || 0;
  const pctNum = Number(quotaPercent) || 0;
  const highQuota = limitNum > 0 && pctNum >= HIGH_QUOTA_THRESHOLD_PCT;

  if (!lowBalance && !highQuota) {
    return { show: false, lowBalance: false, highQuota: false, reason: 'healthy' };
  }
  return {
    show: true,
    lowBalance,
    highQuota,
    availableUsd: lowBalance ? Math.max(0, availNum) : null,
    quotaPercent: highQuota ? Math.min(100, Math.round(pctNum)) : 0,
    // Same rule as the banner and sidebar: never to a subscriber, or while the
    // plan is unknown. The prompt only shows for signed-in accounts.
    offerUnlimited: isUnlimitedPurchaseOffer(unlimitedOfferState(planData, { signedIn: true })),
    reason: lowBalance && highQuota ? 'both' : (lowBalance ? 'low_balance' : 'high_quota'),
  };
}

export function renderUpgradePromptHtml(state, { surface = 'home', esc = escapeText, features = currentUnlimitedFeatures() } = {}) {
  if (!state?.show) return '';

  let headline = '';
  if (state.lowBalance && state.highQuota) {
    headline = `Low balance ($${state.availableUsd.toFixed(2)}) and ${state.quotaPercent}% of daily free quota used.`;
  } else if (state.lowBalance) {
    headline = `Balance is below $2 ($${state.availableUsd.toFixed(2)} remaining).`;
  } else {
    headline = `${state.quotaPercent}% of your daily free quota is used.`;
  }

  const unlimitedOn = Boolean(features.cardSubscriptionEnabled && state.offerUnlimited);
  const priceUsd = UNLIMITED_FUNNEL_CONFIG.pricing.monthlyUsd;
  const body = unlimitedOn
    ? `Add credits for any model, or get ${unlimitedStandardModel(features).name} for a flat $${priceUsd}/month with no monthly token cap.`
    : 'Deposit over 30 days to unlock automatic Member Tier discounts (5% Starter at $9, 8% Builder at $19, 10% Pro at $49, 12% Max at $149) on 11 covered models including GLM 5.3 Uncensored and DeepSeek V4.1 Flash 1214. 100% stays spendable as non-expiring universal credits.';

  const unlimitedCta = unlimitedOn
    ? `<a class="btn sm" href="${UPGRADE_UNLIMITED_HREF}" data-upgrade-unlimited-link>Get Unlimited, $${priceUsd}/mo</a>
       `
    : '';
  // One primary button: Unlimited when it is offered, Builder otherwise.
  const builderClass = unlimitedOn ? 'btn ghost sm' : 'btn sm';
  const actions = surface === 'billing'
    ? `<button class="btn ghost sm" type="button" data-upgrade-pick-starter>Select Starter ($9)</button>
       <button class="${builderClass}" type="button" data-upgrade-pick-builder>Select Builder ($19)</button>
       <a class="btn ghost sm" href="${UPGRADE_PLANS_HREF}">See pricing</a>`
    : `<a class="btn ghost sm" href="${UPGRADE_STARTER_HREF}" data-upgrade-starter-link>Starter ($9) →</a>
       <a class="${builderClass}" href="${UPGRADE_BUILDER_HREF}" data-upgrade-builder-link>Builder ($19) →</a>
       <a class="btn ghost sm" href="${UPGRADE_PLANS_HREF}">See pricing</a>`;

  return `
    <div class="upgrade-callout" data-upgrade-prompt data-upgrade-reason="${esc(state.reason)}" role="region" aria-label="Plan upgrade prompt">
      <div class="upgrade-callout-copy">
        <strong>${esc(headline)}</strong>
        <p>${esc(body)}</p>
      </div>
      <div class="upgrade-callout-actions">${unlimitedCta}${actions}</div>
    </div>`;
}
