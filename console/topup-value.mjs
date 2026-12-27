/**
 * Token value of the suggested top-up, from the same logic as the Member Tier
 * cards. Only the Console shell loads this; prompts read it through
 * topup-suggestion.mjs.
 */
import { canonicalCatalogId } from '../src/models-data.mjs';
import { DEFAULT_MEMBER_TIERS_CATALOG, normalizeMemberTiersCatalog } from '../src/plans-data.mjs';
import { defaultWorkload, topupValue } from '../src/tier-value.mjs';
import { SUGGESTED_TOPUP_TIER, SUGGESTED_TOPUP_USD, setTopupValue } from './topup-suggestion.mjs';
import { liveTierValue, parseUnlimitedPlanSummary } from './views/balance-helpers.mjs';
import { parseUnlimitedSubscription, unlimitedBillingContext } from './views/unlimited-subscription.mjs';

/**
 * Null without live prices, or while a signed-in account's plan is unknown,
 * because Unlimited already covers one of the models.
 */
export function suggestedTopupValue({ rateCard, signedIn, plan }, { modelId = '', excludeModel = '' } = {}) {
  if (!rateCard || (signedIn && !plan)) return null;
  const unlimited = parseUnlimitedPlanSummary(plan);
  const { running } = unlimitedBillingContext({ sub: parseUnlimitedSubscription(plan), legacy: unlimited });
  const value = liveTierValue(
    normalizeMemberTiersCatalog(DEFAULT_MEMBER_TIERS_CATALOG), rateCard, null, running ? unlimited.model : excludeModel,
  );
  if (!value) return null;
  const id = canonicalCatalogId(modelId);
  const asked = id && value.choices.find((m) => canonicalCatalogId(m.apiId) === id);
  const shown = asked ? { ...value, model: asked, workloadId: defaultWorkload(asked, value.tiers) } : value;
  const bought = topupValue(shown, SUGGESTED_TOPUP_USD, SUGGESTED_TOPUP_TIER.id);
  // Another model's figures are only an example of what the credits buy.
  return bought && id && !asked
    ? { ...bought, text: `credits for any paid model, for example ${bought.text}` }
    : bought;
}

let context = { rateCard: null, signedIn: false, plan: null };

/** The Console shell passes live prices and the account's plan. */
export function setTopupContext(patch) {
  context = { ...context, ...patch };
  setTopupValue((prompt) => suggestedTopupValue(context, prompt));
}
