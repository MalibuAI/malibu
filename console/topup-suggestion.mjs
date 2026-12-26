/**
 * The one top-up amount Console prompts suggest. The amount stays editable on
 * the balance page, down to the live card minimum.
 *
 * api.js loads this file through keys-snippets.mjs, also on public pages, so it
 * must not import pricing or view code. That part is in topup-value.mjs.
 */
import { MEMBER_TIERS, MEMBER_TIER_WINDOW_DAYS } from '../src/plans-data.mjs';

export const SUGGESTED_TOPUP_USD = 25;
export const SUGGESTED_TOPUP_HREF = `/console/balance/?topup=${SUGGESTED_TOPUP_USD}`;
export const SUGGESTED_TOPUP_LABEL = `Add $${SUGGESTED_TOPUP_USD}`;

// The highest Member Tier the suggested amount reaches on its own.
export const SUGGESTED_TOPUP_TIER = MEMBER_TIERS.filter((t) => t.priceUsd <= SUGGESTED_TOPUP_USD).at(-1);
export const SUGGESTED_TOPUP_BENEFIT =
  `${SUGGESTED_TOPUP_TIER.discountLabel} off member models for ${MEMBER_TIER_WINDOW_DAYS} days. Credits never expire.`;

let valueFor = () => null;

const escapeText = (value) => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

function benefitInnerHtml(modelId, excludeModel) {
  const value = valueFor({ modelId, excludeModel });
  if (!value) return escapeText(SUGGESTED_TOPUP_BENEFIT);
  return `${escapeText(value.text)}<small class="topup-note">${escapeText(value.note)}</small>`;
}

/**
 * What the suggested amount buys, or the discount while that is not known.
 * `modelId` is the model the prompt is about; `excludeModel` is one the prompt
 * already offers another way.
 */
export function suggestedTopupBenefitHtml({ modelId = '', excludeModel = '' } = {}) {
  return `<span data-topup-benefit="${escapeText(modelId)}" data-topup-exclude="${escapeText(excludeModel)}">${benefitInnerHtml(modelId, excludeModel)}</span>`;
}

/** Sets how the value is worked out, and updates the prompts already on screen. */
export function setTopupValue(fn) {
  valueFor = fn;
  for (const node of document.querySelectorAll('[data-topup-benefit]')) {
    const html = benefitInnerHtml(node.dataset.topupBenefit, node.dataset.topupExclude);
    if (node.innerHTML !== html) node.innerHTML = html;
  }
}
