/**
 * The one top-up amount Console prompts suggest. The amount stays editable on
 * the balance page, down to the live card minimum.
 */
import {
  DEFAULT_MEMBER_TIERS_CATALOG,
  MEMBER_TIERS,
  MEMBER_TIER_WINDOW_DAYS,
  normalizeMemberTiersCatalog,
} from '../src/plans-data.mjs';
import { canonicalCatalogId } from '../src/models-data.mjs';
import { defaultWorkload, topupValue } from '../src/tier-value.mjs';
import { liveTierValue, parseUnlimitedPlanSummary } from './views/balance-helpers.mjs';
import { parseUnlimitedSubscription, unlimitedBillingContext } from './views/unlimited-subscription.mjs';

export const SUGGESTED_TOPUP_USD = 25;
export const SUGGESTED_TOPUP_HREF = `/console/balance/?topup=${SUGGESTED_TOPUP_USD}`;
export const SUGGESTED_TOPUP_LABEL = `Add $${SUGGESTED_TOPUP_USD}`;

// The highest Member Tier the suggested amount reaches on its own.
export const SUGGESTED_TOPUP_TIER = MEMBER_TIERS.filter((t) => t.priceUsd <= SUGGESTED_TOPUP_USD).at(-1);
export const SUGGESTED_TOPUP_BENEFIT =
  `${SUGGESTED_TOPUP_TIER.discountLabel} off member models for ${MEMBER_TIER_WINDOW_DAYS} days. Credits never expire.`;

let context = { rateCard: null, signedIn: false, plan: null };

/**
 * What the suggested amount buys: tokens next to the maker's own price once
 * live prices are in, the discount until then. A signed-in account also waits
 * for its plan, because Unlimited already covers one of the models. `modelId`
 * is the model the prompt is about, used when it has a price comparison.
 */
export function suggestedTopupBenefit({ rateCard, signedIn, plan } = context, modelId = '') {
  const discountOnly = { text: SUGGESTED_TOPUP_BENEFIT, note: '' };
  if (!rateCard || (signedIn && !plan)) return discountOnly;
  const unlimited = parseUnlimitedPlanSummary(plan);
  const { running } = unlimitedBillingContext({ sub: parseUnlimitedSubscription(plan), legacy: unlimited });
  const value = liveTierValue(
    normalizeMemberTiersCatalog(DEFAULT_MEMBER_TIERS_CATALOG), rateCard, null, running ? unlimited.model : '',
  );
  const asked = modelId && value?.choices.find((m) => canonicalCatalogId(m.apiId) === canonicalCatalogId(modelId));
  const shown = asked ? { ...value, model: asked, workloadId: defaultWorkload(asked, value.tiers) } : value;
  return (shown && topupValue(shown, SUGGESTED_TOPUP_USD, SUGGESTED_TOPUP_TIER.id)) || discountOnly;
}

const escapeText = (value) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

function benefitInnerHtml(modelId) {
  const { text, note } = suggestedTopupBenefit(context, modelId);
  return `${escapeText(text)}${note ? `<small class="topup-note">${escapeText(note)}</small>` : ''}`;
}

export function suggestedTopupBenefitHtml(modelId = '') {
  return `<span data-topup-benefit="${escapeText(modelId)}">${benefitInnerHtml(modelId)}</span>`;
}

/** The Console shell passes live prices and the account's plan; prompts already on screen follow. */
export function setTopupContext(patch) {
  context = { ...context, ...patch };
  for (const node of document.querySelectorAll('[data-topup-benefit]')) {
    const html = benefitInnerHtml(node.dataset.topupBenefit);
    if (node.innerHTML !== html) node.innerHTML = html;
  }
}
