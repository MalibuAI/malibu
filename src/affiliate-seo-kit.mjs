import { MODEL_CATALOG } from './models-data.mjs';
import { FREE_DAILY_TOKENS, WHOLESALE_TIERS } from './plans-data.mjs';
import { normalizeReferralSlug } from './referral-attribution.mjs';

const SITE = 'https://malibu.tech';
const PUBLIC_TIER_NAMES = new Set(['Starter', 'Builder', 'Pro', 'Max', 'Starter Plan', 'Builder Plan', 'Pro Plan', 'Max Plan']);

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

export function pickFeaturedPoolModel(catalog = MODEL_CATALOG) {
  return (Array.isArray(catalog) ? catalog : []).find(
    (m) =>
      m &&
      m.kind === 'uncensored' &&
      !String(m.slug || '').endsWith('-tee') &&
      !/\btee\b/i.test(String(m.name || '')),
  ) || null;
}

/**
 * Generates sanitized HTML badge and Markdown comparison snippets anchored
 * directly on malibu.tech with ?ref=<code> attribution and rel="sponsored noopener noreferrer".
 */
export function buildAffiliateSeoSnippets(rawCode, { plans = WHOLESALE_TIERS, catalog = MODEL_CATALOG } = {}) {
  const cleanCode = normalizeRefCode(rawCode);
  const handle = cleanCode || 'your-handle';
  const refQuery = cleanCode ? `?ref=${encodeURIComponent(cleanCode)}` : '';
  const uncensoredUrl = `${SITE}/uncensored/${refQuery}`;
  const modelsUrl = `${SITE}/models/${refQuery}`;
  const plansUrl = `${SITE}/plans/${refQuery}`;
  const verifyUrl = `${SITE}/verify/`;
  const pricingFeedUrl = `${SITE}/pricing-index.json`;
  const freeQuotaFormatted = FREE_DAILY_TOKENS.toLocaleString('en-US');

  const featuredPoolModel = pickFeaturedPoolModel(catalog);
  const featuredModelUrl = featuredPoolModel?.slug
    ? `${SITE}/models/${encodeURIComponent(featuredPoolModel.slug)}/${refQuery}`
    : modelsUrl;
  const publicPlans = (Array.isArray(plans) ? plans : []).filter(
    (t) => PUBLIC_TIER_NAMES.has(t?.name) && Number.isFinite(t.priceUsd),
  );

  const htmlBadge = `<a href="${escapeAttrHtml(uncensoredUrl)}" target="_blank" rel="sponsored noopener noreferrer">Run Uncensored AI Models on Malibu (${freeQuotaFormatted} free daily tokens on eligible pool models)</a>`;

  const lines = [
    `Compare uncensored open-weight models and hardware TEE routes on [Malibu Uncensored AI](${uncensoredUrl}):`,
    '',
    `- **Free daily API quota:** ${freeQuotaFormatted} tokens/day on eligible Apple Silicon pool models${featuredPoolModel ? ` including [${featuredPoolModel.name}](${featuredModelUrl})` : ''}`,
    `- **Dedicated uncensored & hardware TEE routes (separate pricing):** [Browse live uncensored and Intel TDX TEE SKUs](${modelsUrl}) ([inspect verification](${verifyUrl}))`,
  ];

  if (publicPlans.length) {
    const minPlanUsd = Math.min(...publicPlans.map((t) => t.priceUsd));
    const maxPlanUsd = Math.max(...publicPlans.map((t) => t.priceUsd));
    const hasSpendableCopy = publicPlans.every((t) =>
      /100% remains spendable as non-expiring universal credits/i.test(String(t.summary || '')),
    );
    const hasBaseUsdcCopy = publicPlans.every((t) => /Base USDC/i.test(String(t.summary || '')));
    const creditParts = [
      hasBaseUsdcCopy ? 'Base USDC deposit' : '',
      hasSpendableCopy ? '100% spendable as non-expiring universal credits' : '',
    ].filter(Boolean);
    const planDetails = creditParts.length ? `${creditParts.join(', ')} ` : '';
    lines.push(`- **Member Tiers ($${minPlanUsd} to $${maxPlanUsd}):** ${planDetails}with automatic 5% to 12% off 11 covered models over 30 days ([see pricing](${plansUrl}))`);
  }

  lines.push(`- **Live machine price feed:** [malibu.tech/pricing-index.json](${pricingFeedUrl})`);

  return {
    handle,
    isCustom: Boolean(cleanCode),
    uncensoredUrl,
    modelsUrl,
    plansUrl,
    pricingFeedUrl,
    htmlBadge,
    markdownSnippet: lines.join('\n'),
  };
}
