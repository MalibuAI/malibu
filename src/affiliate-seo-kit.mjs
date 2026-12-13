import { FREE_DAILY_TOKENS, WHOLESALE_TIERS } from './plans-data.mjs';
import { normalizeReferralSlug } from './referral-attribution.mjs';

const SITE = 'https://malibu.tech';
const PUBLIC_PLAN_NAMES = new Set(['Starter Plan', 'Builder Plan', 'Pro Plan', 'Max Plan']);

export function escapeAttrHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function normalizeRefCode(raw) {
  return normalizeReferralSlug(String(raw ?? '').trim().toLowerCase());
}

/**
 * Generates sanitized HTML badge and Markdown comparison snippets anchored
 * directly on malibu.tech with ?ref=<code> attribution and rel="sponsored noopener noreferrer".
 */
export function buildAffiliateSeoSnippets(rawCode) {
  const cleanCode = normalizeRefCode(rawCode);
  const handle = cleanCode || 'your-handle';
  const refQuery = `?ref=${encodeURIComponent(handle)}`;
  const uncensoredUrl = `${SITE}/uncensored/${refQuery}`;
  const modelsUrl = `${SITE}/models/${refQuery}`;
  const plansUrl = `${SITE}/plans/${refQuery}`;
  const verifyUrl = `${SITE}/verify/`;
  const pricingFeedUrl = `${SITE}/pricing-index.json`;
  const freeQuotaFormatted = FREE_DAILY_TOKENS.toLocaleString('en-US');
  const publicPlans = WHOLESALE_TIERS.filter((t) => PUBLIC_PLAN_NAMES.has(t.name));
  const minPlanUsd = Math.min(...publicPlans.map((t) => t.priceUsd));
  const maxPlanUsd = Math.max(...publicPlans.map((t) => t.priceUsd));

  const htmlBadge = `<a href="${escapeAttrHtml(uncensoredUrl)}" target="_blank" rel="sponsored noopener noreferrer">Run Uncensored AI Models on Malibu (${freeQuotaFormatted} free tokens/day)</a>`;

  const markdownSnippet = [
    `Compare uncensored open-weight models and hardware TEE routes on [Malibu Uncensored AI](${uncensoredUrl}):`,
    '',
    `- **Free daily API quota:** ${freeQuotaFormatted} tokens/day on eligible Apple Silicon pool models including [GLM 5.3 Flash Uncensored](${modelsUrl})`,
    `- **Dedicated uncensored & TEE routes (separate pricing):** [DeepSeek V4.1 Flash Uncensored and Intel TDX TEE routes](${modelsUrl}) ([inspect verification](${verifyUrl}))`,
    `- **Malibu Plans ($${minPlanUsd} to $${maxPlanUsd}):** 100% spendable as non-expiring Base USDC universal credits ([compare plans](${plansUrl}))`,
    `- **Live machine price feed:** [malibu.tech/pricing-index.json](${pricingFeedUrl})`,
  ].join('\n');

  return {
    handle,
    isCustom: Boolean(cleanCode),
    uncensoredUrl,
    modelsUrl,
    plansUrl,
    pricingFeedUrl,
    htmlBadge,
    markdownSnippet,
  };
}
