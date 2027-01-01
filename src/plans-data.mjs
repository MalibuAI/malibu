import { normalizePassSale } from './pass-sale.mjs';

// Malibu Plans canonical tier, rate card, and token calculator data.
// Rates and model IDs match the published catalog and rate card.

export const FREE_DAILY_TOKENS = 1_000_000;

// Single source of truth for the Unlimited Plan seat price. The /unlimited
// funnel config, the console checkout, and the 30d balance activation all
// derive from this value; the landing page copy is checked against it in
// test/unlimited-funnel.test.mjs.
export const UNLIMITED_SEAT_PRICE_USD = 29;

// True once the backend bills Unlimited against DeepSeek V4.1 Flash 1214.
// The /unlimited funnel reads it as features.model1214Live, so the plan
// model, excluded variants and overage rates all switch together.
export const UNLIMITED_MODEL_1214_LIVE = true;

// Models Unlimited can cover, with pay-as-you-go rates in USD per 1M tokens
// (GET https://api.malibu.tech/v1/rate-card, 1,000,000 credits per USD).
// Unlimited never bills these for the covered model: past the daily allowance
// requests move to a slower lane. Other models on the same key bill at their own rates.
export const UNLIMITED_MODEL_CHOICES = Object.freeze({
  current: Object.freeze({
    id: 'deepseek-v4.1-flash',
    name: 'DeepSeek V4.1 Flash',
    payg: Object.freeze({ cached: 0.0025, in: 0.042, out: 0.175 }),
  }),
  live1214: Object.freeze({
    id: 'deepseek-v4.1-flash-1214',
    name: 'DeepSeek V4.1 Flash 1214',
    payg: Object.freeze({ cached: 0.002, in: 0.099, out: 0.395 }),
  }),
});

const UNLIMITED_VARIANTS = Object.freeze(['-1214', '-uncensored', '-tee', ':fast']);

/** The model Unlimited covers: { id, name, payg }. */
export function unlimitedPlanModel(model1214Live = UNLIMITED_MODEL_1214_LIVE) {
  return model1214Live ? UNLIMITED_MODEL_CHOICES.live1214 : UNLIMITED_MODEL_CHOICES.current;
}

/** Model variants Unlimited does not cover; -1214 is covered once it is live. */
export function unlimitedExcludedVariants(model1214Live = UNLIMITED_MODEL_1214_LIVE) {
  return Object.freeze(model1214Live ? UNLIMITED_VARIANTS.filter((v) => v !== '-1214') : [...UNLIMITED_VARIANTS]);
}

const UNLIMITED_MODEL = unlimitedPlanModel();
const UNLIMITED_MAX_SEATS = 5;
const UNLIMITED_STREAMS_PER_SEAT = 5;
const UNLIMITED_FAIR_USE_UNITS_PER_DAY = 8_000_000;
const UNLIMITED_SLOW_LANE_START_UNITS_PER_HOUR = 400_000;
const UNLIMITED_SLOW_LANE_FLOOR_UNITS_PER_HOUR = 200_000;
const UNLIMITED_FAIR_USE_WEIGHTS = Object.freeze({ cached: 0.005, uncached: 0.25, output: 1 });

function formatCompactUnits(n) {
  if (n >= 1_000_000 && n % 1_000_000 === 0) return `${n / 1_000_000}M`;
  if (n >= 1_000 && n % 1_000 === 0) return `${n / 1_000}k`;
  return String(n);
}

export const UNLIMITED_PLAN = Object.freeze({
  id: 'unlimited',
  name: 'Unlimited Plan',
  shortName: 'Unlimited',
  billingMode: 'subscription_fee',
  priceUsd: UNLIMITED_SEAT_PRICE_USD,
  priceCredits: UNLIMITED_SEAT_PRICE_USD * 1_000_000,
  durationDays: 30,
  maxConcurrentSlots: UNLIMITED_STREAMS_PER_SEAT,
  maxSeats: UNLIMITED_MAX_SEATS,
  model: UNLIMITED_MODEL.id,
  modelName: UNLIMITED_MODEL.name,
  // context_length of the model in GET /v1/models.
  contextLength: 1_048_576,
  // Balance purchases only; the card subscription renews automatically.
  autoRenew: false,
  // No monthly token cap. Past fairUseUnitsPerDay weighted units in a rolling
  // 24 hours, requests run in a slower lane (slowLaneStartUnitsPerHour, easing to
  // slowLaneFloorUnitsPerHour) until the rolling total drops back under it.
  fairUseUnitsPerPeriod: 0,
  fairUseUnitsPerDay: UNLIMITED_FAIR_USE_UNITS_PER_DAY,
  slowLaneStartUnitsPerHour: UNLIMITED_SLOW_LANE_START_UNITS_PER_HOUR,
  slowLaneFloorUnitsPerHour: UNLIMITED_SLOW_LANE_FLOOR_UNITS_PER_HOUR,
  fairUseWeights: UNLIMITED_FAIR_USE_WEIGHTS,
  newSignups: true,
  excludedVariants: unlimitedExcludedVariants(),
  summary: `Flat-rate $${UNLIMITED_SEAT_PRICE_USD}/month per seat subscription fee (stackable up to ${UNLIMITED_MAX_SEATS} seats, $${UNLIMITED_SEAT_PRICE_USD * UNLIMITED_MAX_SEATS}/mo, on one account) for ${UNLIMITED_MODEL.name} coding-agent calls across ${UNLIMITED_STREAMS_PER_SEAT} concurrent streams per seat. Includes ${formatCompactUnits(UNLIMITED_FAIR_USE_UNITS_PER_DAY)} weighted full-speed units per rolling 24 hours per seat (${UNLIMITED_FAIR_USE_WEIGHTS.output}x output and reasoning, ${UNLIMITED_FAIR_USE_WEIGHTS.uncached}x uncached input, ${UNLIMITED_FAIR_USE_WEIGHTS.cached}x cached input) with no monthly token cap; past that allowance, requests queue server-side in a slower lane (${formatCompactUnits(UNLIMITED_SLOW_LANE_START_UNITS_PER_HOUR)} to ${formatCompactUnits(UNLIMITED_SLOW_LANE_FLOOR_UNITS_PER_HOUR)} units/hr per seat) and return a retryable HTTP 429 (Retry-After + X-Should-Retry: true) when heavy sustained MAX-reasoning load exceeds the buffer. Never billed extra for the covered model. Consumed on activation (does not stay as credits); card subscriptions renew automatically, balance purchases renew by hand; stackable with Starter to Max Member Tiers.`,
});

// The /pilot/ waitlist now points at the launched plan on /unlimited/.
export const UNLIMITED_PILOT = Object.freeze({
  url: '/unlimited/',
  name: 'Unlimited Plan',
  plannedPriceUsd: UNLIMITED_SEAT_PRICE_USD,
  seats: 50,
  model: UNLIMITED_MODEL_CHOICES.live1214.id,
  modelName: UNLIMITED_MODEL_CHOICES.live1214.name,
});

export const WHOLESALE_TIERS = Object.freeze([
  {
    id: 'starter',
    name: 'Starter Plan',
    shortName: 'Starter',
    priceUsd: 9,
    creditsUsd: 9,
    rateTier: 't1',
    rateTierLabel: 'Tier 1 member rate',
    recommended: false,
    badge: 'Tier 1 Rates',
    headlineTokens: '354M',
    headlineTokensCached: '1.50B to 2.34B',
    summary: 'Commit a fresh $9 Base USDC deposit to unlock Tier 1 member rates for 30 days on the 3 covered models. 100% remains spendable as non-expiring universal credits across all Malibu models.',
    highlights: [
      '$9 non-expiring universal credits across all Malibu models',
      'Tier 1 member rates on the 3 covered models (30 days)',
      'DeepSeek V4.1 Flash $0.016 / $0.110 per 1M',
      'DeepSeek V4.1 Uncensored $0.135 / $0.510 · Qwen4-35B $0.095 / $0.450',
    ],
  },
  {
    id: 'builder',
    name: 'Builder Plan',
    shortName: 'Builder',
    priceUsd: 19,
    creditsUsd: 19,
    rateTier: 't2',
    rateTierLabel: 'Tier 2 member rate',
    recommended: true,
    badge: 'Most Popular',
    headlineTokens: '823M',
    headlineTokensCached: '3.27B to 5.06B',
    summary: 'Commit a fresh $19 Base USDC deposit to unlock Tier 2 member rates for 30 days on the 3 covered models. 100% remains spendable as non-expiring universal credits across all Malibu models.',
    highlights: [
      '$19 non-expiring universal credits across all Malibu models',
      'Tier 2 member rates on the 3 covered models (30 days)',
      'DeepSeek V4.1 Flash $0.014 / $0.105 per 1M',
      'DeepSeek V4.1 Uncensored $0.128 / $0.485 · Qwen4-35B $0.082 / $0.280',
    ],
  },
  {
    id: 'pro',
    name: 'Pro Plan',
    shortName: 'Pro',
    priceUsd: 49,
    creditsUsd: 49,
    rateTier: 't2',
    rateTierLabel: 'Tier 2 member rate',
    recommended: false,
    badge: 'High Volume',
    headlineTokens: '2.12B',
    headlineTokensCached: '8.44B to 13.0B',
    summary: 'Commit a fresh $49 Base USDC deposit to unlock Tier 2 member rates for 30 days on the 3 covered models. 100% remains spendable as non-expiring universal credits across all Malibu models.',
    highlights: [
      'All Builder Tier 2 rates',
      '$49 non-expiring universal credits (2.6x Builder)',
      '8.44B to 13.0B Flash tokens at agent cache rates (2.12B uncached) · zero mid-month top-ups',
    ],
  },
  {
    id: 'max',
    name: 'Max Plan',
    shortName: 'Max',
    priceUsd: 149,
    creditsUsd: 149,
    rateTier: 't2',
    rateTierLabel: 'Tier 2 member rate',
    recommended: false,
    badge: 'High Volume',
    headlineTokens: '6.45B',
    headlineTokensCached: '25.7B to 39.7B',
    summary: 'Commit a fresh $149 Base USDC deposit to unlock Tier 2 member rates for 30 days on the 3 covered models. 100% remains spendable as non-expiring universal credits.',
    highlights: [
      '$149 non-expiring universal credits (7.8x Builder)',
      '25.7B to 39.7B Flash tokens at agent cache rates (6.45B uncached) · single Base USDC tx for 24/7 swarms',
    ],
  },
]);

export const WORKLOAD_PRESETS = Object.freeze({
  coding: {
    id: 'coding',
    label: 'High-Input 9:1 Coding',
    shortLabel: 'Coding (9:1 in/out)',
    promptPct: 0.90,
    completionPct: 0.10,
    mixText: '90% prompt input / 10% completion output (9:1 coding context)',
  },
  standard: {
    id: 'standard',
    label: 'Standard 3:1 Chat',
    shortLabel: 'Standard (3:1 in/out)',
    promptPct: 0.75,
    completionPct: 0.25,
    mixText: '75% prompt input / 25% completion output (3:1 standard)',
  },
  agent: {
    id: 'agent',
    label: 'Coding Agent (cached)',
    shortLabel: 'Agent (98% cached)',
    promptPct: 0.99,
    completionPct: 0.01,
    cachedPct: 0.98,
    mixText: '98% cached input / 1% uncached input / 1% output (coding agent with conversation caching)',
  },
});

// Coding-agent cache mixes behind the cache-aware plan headlines. Same
// assumptions as UNLIMITED_PLAN.codingTokensRange: 95% to 97% cached input,
// 2% uncached input, 1% to 3% output. Cached input bills at the lower of the
// model's cached rate and the member input rate (malibu-core
// applyWholesaleRateOverride / effectiveRoutedCacheRate).
export const AGENT_CACHE_MIXES = Object.freeze({
  low: Object.freeze({ promptPct: 0.97, completionPct: 0.03, cachedPct: 0.95 }),
  high: Object.freeze({ promptPct: 0.99, completionPct: 0.01, cachedPct: 0.97 }),
});

export const WHOLESALE_MODELS = Object.freeze([
  {
    id: 'deepseek-v4.1-flash',
    name: 'DeepSeek V4.1 Flash',
    apiId: 'deepseek-v4.1-flash',
    payg: { in: 0.042, out: 0.175, cached: 0.0025 },
    t1: { in: 0.016, out: 0.110, cached: 0.0025 },
    t2: { in: 0.014, out: 0.105, cached: 0.0025 },
    boundless: { in: 0.240, out: 0.960 },
    boundlessNote: 'Published $0.24/$0.96 PAYG',
  },
  {
    id: 'deepseek-v4.1-flash-uncensored',
    name: 'DeepSeek V4.1 Uncensored',
    apiId: 'deepseek-v4.1-flash-uncensored',
    payg: { in: 0.150, out: 0.560, cached: 0.030 },
    t1: { in: 0.135, out: 0.510, cached: 0.030 },
    t2: { in: 0.128, out: 0.485, cached: 0.030 },
    boundless: { in: 0.240, out: 0.960 },
    boundlessNote: 'Application-only offer $0.24/$0.96 PAYG',
    openMarket: false,
  },
  {
    id: 'qwen4-35b-uncensored',
    name: 'Qwen4-35B Uncensored',
    apiId: 'qwen-4-35b-uncensored',
    payg: { in: 0.120, out: 0.720, cached: 0.030 },
    t1: { in: 0.095, out: 0.450, cached: 0.030 },
    t2: { in: 0.082, out: 0.280, cached: 0.030 },
    boundless: { in: 0.072, out: 0.432 },
    boundlessNote: 'Application-only offer $0.072/$0.432 PAYG',
    openMarket: false,
  },
]);

export function getTierById(tierId) {
  return WHOLESALE_TIERS.find((t) => t.id === tierId) || WHOLESALE_TIERS[1];
}

export function getModelById(modelId) {
  return WHOLESALE_MODELS.find((m) => m.id === modelId) || WHOLESALE_MODELS[0];
}

export function getWorkloadById(workloadId) {
  return WORKLOAD_PRESETS[workloadId] || WORKLOAD_PRESETS.coding;
}

/**
 * Computes blended USD cost per 1M tokens for a given rate object and workload mix.
 * `workload.cachedPct` (part of promptPct) bills at `rates.cached`, capped at the
 * uncached input rate. Returns NaN when the mix has cached input but the rate
 * object publishes no cached rate (no like-for-like comparison possible).
 * @param {{ in: number, out: number, cached?: number }} rates
 * @param {{ promptPct: number, completionPct: number, cachedPct?: number }} workload
 * @returns {number}
 */
export function blendedRatePerMillion(rates, workload) {
  const prompt = Number(rates?.in ?? 0);
  const completion = Number(rates?.out ?? 0);
  const cachedPct = Number(workload.cachedPct ?? 0);
  if (cachedPct <= 0) {
    return workload.promptPct * prompt + workload.completionPct * completion;
  }
  const cachedRate = Number(rates?.cached ?? NaN);
  if (!Number.isFinite(cachedRate) || cachedRate < 0) return Number.NaN;
  const effectiveCached = Math.min(cachedRate, prompt);
  return cachedPct * effectiveCached
    + (workload.promptPct - cachedPct) * prompt
    + workload.completionPct * completion;
}

function tokensForBudget(budgetUsd, blendedPerM) {
  return Number.isFinite(blendedPerM) && blendedPerM > 0 ? (budgetUsd / blendedPerM) * 1_000_000 : 0;
}

/**
 * Tokens a plan's credits buy at member rates across AGENT_CACHE_MIXES.
 * @returns {{ low: number, high: number }}
 */
export function computeCachedTokenRange(tierId, modelId = 'deepseek-v4.1-flash') {
  const tier = getTierById(tierId);
  const model = getModelById(modelId);
  const rates = tier.rateTier === 't1' ? model.t1 : model.t2;
  return {
    low: tokensForBudget(tier.creditsUsd, blendedRatePerMillion(rates, AGENT_CACHE_MIXES.low)),
    high: tokensForBudget(tier.creditsUsd, blendedRatePerMillion(rates, AGENT_CACHE_MIXES.high)),
  };
}

/**
 * Pure calculator for Malibu Plans token power vs Boundless PAYG.
 */
export function computeTokenPower({
  tierId = 'builder',
  modelId = 'deepseek-v4.1-flash',
  workloadId = 'coding',
} = {}) {
  const tier = getTierById(tierId);
  const model = getModelById(modelId);
  const workload = getWorkloadById(workloadId);

  const malibuRates = tier.rateTier === 't1' ? model.t1 : model.t2;
  const malibuBlendedPerM = blendedRatePerMillion(malibuRates, workload);
  const boundlessBlendedPerM = blendedRatePerMillion(model.boundless, workload);
  const paygBlendedPerM = blendedRatePerMillion(model.payg, workload);

  const budgetUsd = tier.creditsUsd;
  const malibuTokens = tokensForBudget(budgetUsd, malibuBlendedPerM);
  const boundlessTokens = tokensForBudget(budgetUsd, boundlessBlendedPerM);
  const paygTokens = tokensForBudget(budgetUsd, paygBlendedPerM);

  const hasBoundless = boundlessTokens > 0;
  const multiplier = hasBoundless ? malibuTokens / boundlessTokens : 0;
  const savingsPct = hasBoundless
    ? ((boundlessBlendedPerM - malibuBlendedPerM) / boundlessBlendedPerM) * 100
    : 0;
  const boundlessEquivUsd = hasBoundless
    ? (malibuTokens / 1_000_000) * boundlessBlendedPerM
    : 0;

  return {
    tier,
    model,
    workload,
    budgetUsd,
    malibuRates,
    malibuBlendedPerM,
    boundlessBlendedPerM,
    paygBlendedPerM,
    malibuTokens,
    boundlessTokens,
    paygTokens,
    multiplier,
    savingsPct,
    boundlessEquivUsd,
  };
}

export function formatCompactTokens(tokens) {
  const n = Number(tokens);
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1_000_000_000) {
    const b = n / 1_000_000_000;
    return `${b >= 10 ? b.toFixed(1) : b.toFixed(2)}B`;
  }
  if (n >= 1_000_000) {
    const m = n / 1_000_000;
    return `${m >= 100 ? Math.round(m) : m.toFixed(1)}M`;
  }
  if (n >= 1_000) {
    return `${Math.round(n / 1_000)}K`;
  }
  return String(Math.round(n));
}

export function formatBlendedUsd(usdPerMillion) {
  const n = Number(usdPerMillion);
  if (!Number.isFinite(n)) return '$0.00';
  if (n < 0.01) return `$${n.toFixed(5)}`;
  if (n < 0.1) return `$${n.toFixed(4)}`;
  return `$${n.toFixed(3)}`;
}

// Member Tiers.
// Paid deposits (Stripe card, Base USDC, Tron USDT) in the last 30 days unlock
// tiers automatically; 100% stays spendable as non-expiring universal credits.
export const MEMBER_TIER_WINDOW_DAYS = 30;

export const MEMBER_TIERS = Object.freeze([
  Object.freeze({
    id: 'starter',
    tier: 'starter',
    name: 'Starter',
    shortName: 'Starter',
    priceUsd: 9,
    minDepositCredits: 9_000_000,
    discountBps: 500,
    discountPct: 5,
    discountLabel: '5%',
    recommended: false,
    badge: '5% off',
    icp: 'Weekend builds and light daily traffic.',
  }),
  Object.freeze({
    id: 'builder',
    tier: 'builder',
    name: 'Builder',
    shortName: 'Builder',
    priceUsd: 19,
    minDepositCredits: 19_000_000,
    discountBps: 800,
    discountPct: 8,
    discountLabel: '8%',
    recommended: true,
    badge: 'Most popular',
    icp: 'Daily coding agents and active shipping.',
  }),
  Object.freeze({
    id: 'pro',
    tier: 'pro',
    name: 'Pro',
    shortName: 'Pro',
    priceUsd: 49,
    minDepositCredits: 49_000_000,
    discountBps: 1000,
    discountPct: 10,
    discountLabel: '10%',
    recommended: false,
    badge: '10% off',
    icp: 'Production apps and team workflows.',
  }),
  Object.freeze({
    id: 'max',
    tier: 'max',
    name: 'Max',
    shortName: 'Max',
    priceUsd: 149,
    minDepositCredits: 149_000_000,
    discountBps: 1200,
    discountPct: 12,
    discountLabel: '12%',
    recommended: false,
    badge: '12% off',
    icp: '24/7 swarms and high-volume fleets.',
  }),
]);

// Canonical 11 covered models (Claude models and -tee routes stay on PAYG).
// Live PAYG rates are owned by the server rate card; member discounts apply
// directly to those live rates without duplicating dollar prices in Console.
export const MEMBER_COVERED_MODELS = Object.freeze([
  Object.freeze({
    apiId: 'deepseek/deepseek-v4.1-flash-1214',
    slug: 'deepseek-v4.1-flash-1214',
    name: 'DeepSeek V4.1 Flash 1214',
    category: 'Coding',
  }),
  Object.freeze({
    apiId: 'deepseek/deepseek-v4.1-flash-1214-uncensored',
    slug: 'deepseek-v4.1-flash-1214-uncensored',
    name: 'DeepSeek V4.1 Flash 1214 Uncensored',
    category: 'Uncensored',
  }),
  Object.freeze({
    apiId: 'z-ai/glm-5.3',
    slug: 'glm-5.3',
    name: 'GLM 5.3',
    category: 'General',
  }),
  Object.freeze({
    apiId: 'zai-org/glm-5.3-uncensored',
    slug: 'glm-5.3-uncensored',
    name: 'GLM 5.3 Uncensored',
    category: 'Uncensored',
  }),
  Object.freeze({
    apiId: 'qwen-4-35b-a3b-uncensored',
    slug: 'qwen-4-35b-uncensored',
    name: 'Qwen 4 35B Uncensored',
    category: 'Uncensored',
  }),
  Object.freeze({
    apiId: 'deepseek/deepseek-v4-pro-0813',
    slug: 'deepseek-v4-pro-0813',
    name: 'DeepSeek V4 Pro 0813',
    category: 'Reasoning',
  }),
  Object.freeze({
    apiId: 'gpt-6-astra',
    slug: 'gpt-6-astra',
    name: 'GPT-6 Astra',
    category: 'Frontier',
  }),
  Object.freeze({
    apiId: 'gpt-6.2-astra',
    slug: 'gpt-6.2-astra',
    name: 'GPT-6.2 Astra',
    category: 'Frontier',
  }),
  Object.freeze({
    apiId: 'gpt-6.1-sol',
    slug: 'gpt-6.1-sol',
    name: 'GPT-6.1 Sol',
    category: 'Frontier',
  }),
  Object.freeze({
    apiId: 'gpt-6.2-sol',
    slug: 'gpt-6.2-sol',
    name: 'GPT-6.2 Sol',
    category: 'Frontier',
  }),
  Object.freeze({
    apiId: 'x-ai/grok-4.7',
    slug: 'grok-4.7',
    name: 'Grok 4.7',
    category: 'Frontier',
  }),
]);

export function formatDiscountBpsPct(bps) {
  const n = Number(bps);
  if (!Number.isFinite(n) || n <= 0) return '0%';
  const pct = n / 100;
  return Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(1).replace(/\.0$/, '')}%`;
}

export function discountedRate(rate, discountBps) {
  const r = Number(rate);
  const bps = Number(discountBps);
  if (!Number.isFinite(r) || r <= 0) return 0;
  if (!Number.isFinite(bps) || bps <= 0) return r;
  const clampedBps = Math.min(5000, Math.max(0, Math.round(bps)));
  const micros = Math.round(r * 1_000_000);
  const discountedMicros = Math.round((micros * (10_000 - clampedBps)) / 10_000);
  return Math.min(r, Math.max(0, discountedMicros / 1_000_000));
}

export function formatMemberUsdRate(rate) {
  const n = Number(rate);
  if (!Number.isFinite(n) || n <= 0) return '$0.00';
  if (n >= 10) return `$${n.toFixed(2)}`;
  if (n >= 0.01) return `$${n.toFixed(3)}`;
  return `$${n.toFixed(4)}`;
}

const MEMBER_TIER_META_BY_ID = new Map(MEMBER_TIERS.map((t) => [t.id, t]));
const MEMBER_MODEL_BY_KEY = new Map();
for (const m of MEMBER_COVERED_MODELS) {
  MEMBER_MODEL_BY_KEY.set(m.apiId.toLowerCase(), m);
  MEMBER_MODEL_BY_KEY.set(m.slug.toLowerCase(), m);
}

/**
 * Resolves a raw API model ID from member_tiers.models to display metadata.
 * Never allows -tee SKUs to inherit a non-TEE base entry.
 */
export function resolveMemberModelDisplay(apiId) {
  const raw = String(apiId || '').trim();
  const lower = raw.toLowerCase();
  const bare = lower.replace(/^[^/]+\//, '');
  const exact = MEMBER_MODEL_BY_KEY.get(lower);
  if (exact) return exact;
  if (!/-tee$/i.test(lower)) {
    const byBare = MEMBER_MODEL_BY_KEY.get(bare);
    if (byBare) return byBare;
  }
  return {
    apiId: raw,
    slug: bare || lower,
    name: raw || 'Model',
    category: 'Covered',
    payg: null,
  };
}

/**
 * Normalizes a raw array of member tier entries from either server JSON
 * (`tier`, `min_deposit_credits`, `discount_bps`) or normalized client objects
 * (`id`, `minDepositCredits`, `discountBps`). Enforces id charset and bounds.
 */
export function normalizeMemberTierList(rawTiers) {
  if (!Array.isArray(rawTiers)) return [];
  return rawTiers
    .map((entry) => {
      const id = String(entry?.tier ?? entry?.id ?? '').trim().toLowerCase();
      const rawCredits = entry?.min_deposit_credits ?? entry?.minDepositCredits;
      const rawPrice = entry?.priceUsd;
      const rawBps = entry?.discount_bps ?? entry?.discountBps;
      const creditsFromField = (rawCredits === null || rawCredits === undefined || rawCredits === '')
        ? NaN
        : Number(rawCredits);
      const priceNum = (rawPrice === null || rawPrice === undefined || rawPrice === '')
        ? NaN
        : Number(rawPrice);
      const minDepositCredits = Number.isFinite(creditsFromField) && creditsFromField > 0
        ? creditsFromField
        : (Number.isFinite(priceNum) && priceNum > 0 ? Math.round(priceNum * 1_000_000) : NaN);
      const discountBps = (rawBps === null || rawBps === undefined || rawBps === '')
        ? NaN
        : Number(rawBps);
      if (!/^[a-z0-9_-]+$/.test(id) || !Number.isFinite(minDepositCredits) || minDepositCredits <= 0) return null;
      if (!Number.isFinite(discountBps) || discountBps < 0 || discountBps > 5000) return null;
      const meta = MEMBER_TIER_META_BY_ID.get(id);
      const priceUsd = Math.round((minDepositCredits / 1_000_000) * 100) / 100;
      const roundedBps = Math.round(discountBps);
      const discountLabel = formatDiscountBpsPct(roundedBps);
      return {
        id,
        tier: id,
        name: meta?.name || `${id.charAt(0).toUpperCase()}${id.slice(1)} Plan`,
        shortName: meta?.shortName || `${id.charAt(0).toUpperCase()}${id.slice(1)}`,
        priceUsd,
        minDepositCredits,
        discountBps: roundedBps,
        discountPct: roundedBps / 100,
        discountLabel,
        recommended: Boolean(meta?.recommended),
        badge: meta?.recommended ? 'Most popular' : `${discountLabel} off`,
        icp: meta?.icp || '',
      };
    })
    .filter(Boolean)
    .sort((a, b) => (a.minDepositCredits - b.minDepositCredits) || (a.discountBps - b.discountBps));
}

/**
 * Built-in member_tiers catalog in the GET /v1/plans/catalog shape, from the
 * frozen MEMBER_TIERS and MEMBER_COVERED_MODELS. The Console paints this before
 * the live catalog arrives, and uses it when the catalog fetch fails while
 * /v1/plans/me still reports member status, so buyers never see the retired
 * Tier 1 / Tier 2 plans while member tiers are on. The live catalog always
 * replaces it once fetched.
 */
export const DEFAULT_MEMBER_TIERS_CATALOG = Object.freeze({
  member_tiers: Object.freeze({
    window_days: MEMBER_TIER_WINDOW_DAYS,
    tiers: Object.freeze(MEMBER_TIERS.map((t) => Object.freeze({
      tier: t.id,
      min_deposit_credits: t.minDepositCredits,
      discount_bps: t.discountBps,
    }))),
    models: Object.freeze(MEMBER_COVERED_MODELS.map((m) => m.apiId)),
  }),
});

/**
 * Picks the catalog the Console uses for member-tier mode.
 * - A live catalog with valid member_tiers wins.
 * - A live catalog that lists legacy plans without member_tiers means member
 *   tiers are off: it is returned as-is (legacy mode), whatever /me says.
 * - Otherwise (catalog 404, fetch failure, empty or malformed body) the
 *   built-in default is used while /v1/plans/me reports member status.
 */
export function resolveMemberCatalog(lastPlanCatalog, planData) {
  if (normalizeMemberTiersCatalog(lastPlanCatalog)) return lastPlanCatalog;
  if (lastPlanCatalog && Array.isArray(lastPlanCatalog.plans)) return lastPlanCatalog;
  const hasMember = Boolean(planData && typeof planData === 'object'
    && planData.member && typeof planData.member === 'object');
  return hasMember ? DEFAULT_MEMBER_TIERS_CATALOG : lastPlanCatalog;
}

/**
 * Normalizes catalog.member_tiers from GET /v1/plans/catalog.
 * Returns null while member_tiers is disabled or malformed.
 */
export function normalizeMemberTiersCatalog(rawCatalog) {
  if (!rawCatalog || rawCatalog.unavailable) return null;
  const mt = rawCatalog.member_tiers;
  if (!mt || typeof mt !== 'object') return null;
  const rawModels = Array.isArray(mt.models) ? mt.models : [];
  const tiers = normalizeMemberTierList(mt.tiers);
  if (!tiers.length || !rawModels.length) return null;

  const seen = new Set();
  const models = [];
  for (const rawId of rawModels) {
    const clean = String(rawId || '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const meta = resolveMemberModelDisplay(clean);
    models.push({ ...meta, apiId: clean });
  }
  if (!models.length) return null;

  const windowRaw = Number(mt.window_days);
  const windowDays = Number.isFinite(windowRaw) && windowRaw > 0 ? Math.floor(windowRaw) : MEMBER_TIER_WINDOW_DAYS;

  return {
    windowDays,
    tiers,
    models,
  };
}

export function getMemberTierById(tierId, tiers = MEMBER_TIERS) {
  const id = String(tierId || '').trim().toLowerCase();
  const list = Array.isArray(tiers) && tiers.length ? tiers : MEMBER_TIERS;
  return list.find((t) => t.id === id) || list.find((t) => t.recommended) || list[0];
}

export function getMemberModelById(modelId) {
  const key = String(modelId || '').trim().toLowerCase();
  return MEMBER_COVERED_MODELS.find((m) => m.apiId.toLowerCase() === key || m.slug.toLowerCase() === key)
    || MEMBER_COVERED_MODELS[0];
}

/**
 * Pure savings calculator for Malibu Plans Member Tiers.
 * Compares supplied PAYG rates vs discounted member rates for a tier and workload mix.
 */
export function computeMemberSavings({
  tierId = 'builder',
  modelId = 'deepseek/deepseek-v4.1-flash-1214',
  workloadId = 'coding',
  tiers = MEMBER_TIERS,
  paygRates = null,
} = {}) {
  const tier = getMemberTierById(tierId, tiers);
  const model = getMemberModelById(modelId);
  const workload = getWorkloadById(workloadId);
  const discountBps = Number(tier?.discountBps ?? 0);
  const budgetUsd = Number(tier?.priceUsd ?? 0);

  const baseRates = paygRates || model.payg || null;
  if (!baseRates || typeof baseRates !== 'object') {
    throw new TypeError('computeMemberSavings requires paygRates');
  }
  const memberRates = {
    in: discountedRate(baseRates.in, discountBps),
    out: discountedRate(baseRates.out, discountBps),
    cached: discountedRate(baseRates.cached, discountBps),
  };

  const paygBlendedPerM = blendedRatePerMillion(baseRates, workload);
  const memberBlendedPerM = blendedRatePerMillion(memberRates, workload);

  const paygTokens = tokensForBudget(budgetUsd, paygBlendedPerM);
  const memberTokens = tokensForBudget(budgetUsd, memberBlendedPerM);
  const extraTokens = Math.max(0, memberTokens - paygTokens);
  const discountPct = discountBps / 100;
  const paygEquivUsd = paygTokens > 0 ? (memberTokens / 1_000_000) * paygBlendedPerM : budgetUsd;
  const savedValueUsd = Math.max(0, paygEquivUsd - budgetUsd);

  return {
    tier,
    model,
    workload,
    budgetUsd,
    discountBps,
    discountPct,
    discountLabel: formatDiscountBpsPct(discountBps),
    paygRates: baseRates,
    memberRates,
    paygBlendedPerM,
    memberBlendedPerM,
    paygTokens,
    memberTokens,
    extraTokens,
    paygEquivUsd,
    savedValueUsd,
  };
}

// Malibu Pass ($4.99/mo) & Malibu Pass Plus ($9.99/mo): hard-capped monthly
// card subscriptions. Never called "Unlimited". Internal caps, fraud rules,
// and processor filters stay strictly on the server.
export const PASS_PLANS = Object.freeze([
  Object.freeze({
    id: 'pass',
    tier: 'pass',
    name: 'Malibu Pass',
    shortName: 'Pass',
    priceUsd: 4.99,
    priceCents: 499,
    peakValueUsd: 125,
    unitsPerPeriod: 104_200_000,
    unitsLabel: '104.2M',
    maxConcurrentSlots: 3,
    rpmLimit: 30,
    batchSeats: 20,
    durationDays: 30,
    summary: 'Hard monthly cap for interactive coding. Use up to 20% of your month in any 24 hours. Stops at 100% unless you opt in to PAYG overflow.',
  }),
  Object.freeze({
    id: 'pass_plus',
    tier: 'pass_plus',
    name: 'Malibu Pass Plus',
    shortName: 'Pass Plus',
    priceUsd: 9.99,
    priceCents: 999,
    peakValueUsd: 260,
    unitsPerPeriod: 216_700_000,
    unitsLabel: '216.7M',
    maxConcurrentSlots: 4,
    rpmLimit: 60,
    batchSeats: 20,
    durationDays: 30,
    summary: 'Higher hard monthly cap for daily interactive coding. Use up to 20% of your month in any 24 hours. Stops at 100% unless you opt in to PAYG overflow.',
  }),
]);

export const PASS_BONUS_MODELS = Object.freeze([
  Object.freeze({ name: 'GPT-6 Luna Free', note: 'up to 100 free requests a day' }),
]);

export const PASS_DISCLOSURES = Object.freeze([
  'Renews every month until you cancel.',
  'Interactive coding only: no unattended 24/7 loops, batch jobs, or shared keys.',
  'Hard monthly cap with no rollover; stops at 100% unless you enable PAYG overflow.',
  'Pay by card, Apple Pay, Google Pay or Link (no prepaid cards or crypto).',
  'Peak-capacity requests may return retryable HTTP 429 or 503 with Retry-After.',
]);

export const PASS_ERROR_MESSAGES = Object.freeze({
  pass_reputation_required: 'To buy a Malibu Pass, sign in with a GitHub account at least 180 days old with a verified email, have $5 of past pay-as-you-go use with your first payment at least 14 days ago, or enter a valid invite code.',
  pass_sold_out: 'There is no seat of this Pass to buy right now. Join the waitlist and we will email you when seats open.',
  pass_sales_closed: 'Malibu Pass sales are currently closed.',
  pass_email_invalid: 'Enter a valid email address.',
  pass_waitlist_closed: 'The waitlist is closed now.',
  pass_already_active: 'Your account already has an active Malibu Pass subscription.',
  pass_invite_invalid: 'That invite code is invalid, expired, or already used.',
  plan_not_renewed: 'Malibu does not renew this plan for your account, so it cannot be bought again. Pay as you go still works.',
  subscriptions_unavailable: 'Subscriptions are not available for this account. Questions: team@malibu.tech',
  pass_not_found: 'No active Malibu Pass subscription was found on this account.',
  pass_checkout_rate_limited: 'Too many checkout attempts. Wait a moment and try again.',
  pass_checkout_unavailable: 'Malibu Pass card checkout is temporarily unavailable.',
  pass_revocation_disabled: 'Malibu Pass checkout is temporarily unavailable.',
  pass_slow_lane_paced: 'Request pacing is active on your Pass. Retry after the Retry-After window or enable PAYG overflow.',
  pass_capacity_unavailable: 'Peak Pass capacity is temporarily full. Retry shortly (HTTP 503) or enable PAYG overflow.',
  pass_rpm_exceeded: 'Your Pass requests-per-minute limit was reached. Retry shortly.',
  card_payments_disabled: 'Card payments are not available for this account.',
  card_payments_paused: 'Card payments are temporarily paused.',
  stripe_account_frozen: 'Card payments are suspended while this account is under payment review.',
});

export function getPassTierById(tierId) {
  const id = String(tierId || '').trim().toLowerCase();
  return PASS_PLANS.find((p) => p.id === id) || PASS_PLANS[0];
}

/**
 * Normalizes catalog.pass from GET /v1/plans/catalog into UI visibility state.
 * Never exposes buy buttons for sold-out or disabled tiers.
 */
export function normalizePassCatalog(rawCatalog) {
  const empty = { visible: false, model: '', durationDays: 30, salesEnabled: false, waitlistEnabled: false, waitlistLine: false, tiers: [] };
  if (!rawCatalog || rawCatalog.unavailable) return empty;
  const p = rawCatalog.pass;
  if (!p || typeof p !== 'object') return empty;
  const rawTiers = Array.isArray(p.tiers) ? p.tiers : [];
  const salesGlobal = p.sales_enabled === true;
  const waitlistGlobal = p.waitlist_enabled === true;
  const tiers = [];
  for (const spec of PASS_PLANS) {
    const match = rawTiers.find((t) => String(t?.tier || '').trim().toLowerCase() === spec.id);
    if (!match) continue;
    const salesEnabled = salesGlobal && match.sales_enabled !== false;
    const waitlistEnabled = waitlistGlobal && match.waitlist_enabled !== false;
    const soldOut = match.sold_out === true
      || (Number.isInteger(match.seats_left) && match.seats_left <= 0 && match.seats_total > 0);
    const priceCents = Number(match.price_cents);
    const priceUsd = Number.isFinite(priceCents) && priceCents > 0 ? Math.round(priceCents) / 100 : spec.priceUsd;
    const sale = p.waitlist_line === true && salesEnabled ? normalizePassSale(match.sale) : null;
    let ctaMode = 'hidden';
    if (salesEnabled && !soldOut) ctaMode = 'buy';
    else if (soldOut && waitlistEnabled) ctaMode = 'waitlist';
    else if (!salesEnabled && waitlistEnabled) ctaMode = 'waitlist';
    // Nobody can join the waitlist any more, but the people on it can buy.
    else if (sale?.waitlistOnly) ctaMode = 'sale';
    tiers.push({
      ...spec,
      batchSeats: Number.isInteger(match.seats_total) && match.seats_total > 0 ? match.seats_total : spec.batchSeats,
      priceUsd,
      priceCents: Number.isFinite(priceCents) && priceCents > 0 ? Math.round(priceCents) : spec.priceCents,
      salesEnabled,
      waitlistEnabled,
      soldOut,
      ctaMode,
      sale,
    });
  }
  const visible = tiers.some((t) => t.ctaMode !== 'hidden');
  return {
    visible,
    model: String(p.model || '').trim(),
    durationDays: Number.isFinite(Number(p.duration_days)) && Number(p.duration_days) > 0 ? Math.floor(Number(p.duration_days)) : 30,
    salesEnabled: salesGlobal,
    waitlistEnabled: waitlistGlobal,
    // Inviting friends moves people up the waitlist.
    waitlistLine: p.waitlist_line === true,
    tiers,
  };
}
