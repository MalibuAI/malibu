import { normalizeReferralSlug } from './referral-attribution.mjs';

const SITE = 'https://malibu.tech';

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
  const pricingFeedUrl = `${SITE}/pricing-index.json`;

  const htmlBadge = `<a href="${escapeAttrHtml(uncensoredUrl)}" target="_blank" rel="sponsored noopener noreferrer">Run Uncensored AI Models on Malibu (1M free tokens/day)</a>`;

  const markdownSnippet = [
    `Compare uncensored open-weight models and verified hardware TEE routes on [Malibu Uncensored AI](${uncensoredUrl}):`,
    '',
    `- **Free daily API quota:** 1,000,000 tokens/day on eligible Apple Silicon pool models including [GLM 5.3 Flash Uncensored](${modelsUrl})`,
    `- **DeepSeek V4.1 Flash Uncensored & TEE:** [$0.12/$0.48 per 1M PAYG, or $0.080/$0.420 on Builder Plan](${modelsUrl})`,
    `- **Live price & health JSON:** [malibu.tech/pricing-index.json](${pricingFeedUrl})`,
  ].join('\n');

  return {
    handle,
    isCustom: Boolean(cleanCode),
    uncensoredUrl,
    modelsUrl,
    pricingFeedUrl,
    htmlBadge,
    markdownSnippet,
  };
}
