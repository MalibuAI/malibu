/**
 * The one top-up amount Console prompts suggest. The amount stays editable on
 * the balance page, down to the live card minimum.
 */
import { MEMBER_TIERS, MEMBER_TIER_WINDOW_DAYS } from '../src/plans-data.mjs';

export const SUGGESTED_TOPUP_USD = 25;
export const SUGGESTED_TOPUP_HREF = `/console/balance/?topup=${SUGGESTED_TOPUP_USD}`;
export const SUGGESTED_TOPUP_LABEL = `Add $${SUGGESTED_TOPUP_USD}`;

// The highest Member Tier the suggested amount reaches on its own.
export const SUGGESTED_TOPUP_TIER = MEMBER_TIERS.filter((t) => t.priceUsd <= SUGGESTED_TOPUP_USD).at(-1);
export const SUGGESTED_TOPUP_BENEFIT =
  `${SUGGESTED_TOPUP_TIER.discountLabel} off member models for ${MEMBER_TIER_WINDOW_DAYS} days. Credits never expire.`;
