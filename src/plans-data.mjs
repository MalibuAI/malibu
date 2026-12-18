// Malibu Plans canonical tier, rate card, and token calculator data.
// Rates and model IDs match coordinator/internal/billing/plans.go byte-for-byte.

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

export const UNLIMITED_PLAN = Object.freeze({
  id: 'unlimited',
  name: 'Unlimited Plan',
  shortName: 'Unlimited',
  billingMode: 'subscription_fee',
  priceUsd: UNLIMITED_SEAT_PRICE_USD,
  priceCredits: UNLIMITED_SEAT_PRICE_USD * 1_000_000,
  durationDays: 30,
  maxConcurrentSlots: 2,
  model: UNLIMITED_MODEL.id,
  modelName: UNLIMITED_MODEL.name,
  // Balance purchases only; the card subscription renews automatically.
  autoRenew: false,
  betaCap: 50,
  // No monthly token cap. Past fairUseUnitsPerDay weighted units in a rolling
  // 24 hours, requests run in a slower lane (slowLaneStartUnitsPerHour, easing to
  // slowLaneFloorUnitsPerHour) until the rolling total drops back under it.
  fairUseUnitsPerPeriod: 0,
  fairUseUnitsPerDay: 8_000_000,
  slowLaneStartUnitsPerHour: 400_000,
  slowLaneFloorUnitsPerHour: 200_000,
  fairUseWeights: Object.freeze({ cached: 0.005, uncached: 0.25, output: 1 }),
  codingTokensPerDayRange: '200M to 400M',
  newSignups: true,
  excludedVariants: unlimitedExcludedVariants(),
  summary: `Flat-rate $${UNLIMITED_SEAT_PRICE_USD}/month per seat subscription fee for ${UNLIMITED_MODEL.name} coding-agent calls across 2 concurrent slots per seat. No monthly token cap. Each rolling 24 hours runs at full speed up to 8M output-equivalent units (0.005x cached input, 0.25x uncached input, 1x output: roughly 200M to 400M coding tokens at a 95% to 97% cached agent mix); past that, requests keep running in a slower lane (400k units/hour, easing to 200k) until the rolling total drops back under 8M. Never billed extra for the covered model. Consumed on activation (does not stay as credits); card subscriptions renew automatically, balance purchases renew by hand; stackable with Starter to Max Malibu Plans.`,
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
    shortLabel: 'Agent (95% cached)',
    promptPct: 0.97,
    completionPct: 0.03,
    cachedPct: 0.95,
    mixText: '95% cached input / 2% uncached input / 3% output (coding agent with conversation caching)',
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
    payg: { in: 0.150, out: 0.550, cached: 0.030 },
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
  const cachedRate = Number(rates?.cached);
  if (!Number.isFinite(cachedRate) || cachedRate <= 0) return Number.NaN;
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
