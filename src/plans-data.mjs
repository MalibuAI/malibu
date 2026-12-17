// Malibu Plans canonical tier, rate card, and token calculator data.
// Rates and model IDs match coordinator/internal/billing/plans.go byte-for-byte.

export const FREE_DAILY_TOKENS = 1_000_000;

// Single source of truth for the Unlimited Plan seat price. The /unlimited
// funnel config, the console checkout, and the 30d balance activation all
// derive from this value; the landing page copy is checked against it in
// test/unlimited-funnel.test.mjs.
export const UNLIMITED_SEAT_PRICE_USD = 25;

// True once the backend bills Unlimited against DeepSeek V4.1 Flash 1214.
// The /unlimited funnel reads it as features.model1214Live, so the plan
// model, excluded variants and overage rates all switch together.
export const UNLIMITED_MODEL_1214_LIVE = false;

// Models Unlimited can cover, with pay-as-you-go rates in USD per 1M tokens
// (GET https://api.malibu.tech/v1/rate-card, 1,000,000 credits per USD).
// Usage past the fair-use allowance bills at these rates.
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
  autoRenew: false,
  betaCap: 50,
  fairUseUnitsPerPeriod: 100_000_000,
  fairUseUnitsPerDay: 15_000_000,
  codingTokensRange: '1.7B to 2.5B+',
  excludedVariants: unlimitedExcludedVariants(),
  summary: `Flat-rate $${UNLIMITED_SEAT_PRICE_USD}/30d subscription fee for ${UNLIMITED_MODEL.name} coding-agent calls across 2 concurrent slots with zero 5-hour or weekly lockouts (100M output-equivalent units/30d with a 15M rolling 24-hour pace cap: 0.025x cached input, 0.25x uncached input, 1x output, roughly 1.7B to 2.5B+ coding tokens assuming 95% to 97% cached input, 2% uncached input, and 1% to 3% output, up to 4B cached). Consumed on activation (does not stay as credits), manual renewal, and stackable with Starter to Max Malibu Plans.`,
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
    summary: 'Commit a fresh $49 Base USDC deposit to unlock Tier 2 member rates for 30 days on the 3 covered models. 100% remains spendable as non-expiring universal credits across all Malibu models.',
    highlights: [
      'All Builder Tier 2 rates',
      '$49 non-expiring universal credits (2.6x Builder)',
      '2.12B Flash tokens · zero mid-month top-ups',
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
    summary: 'Commit a fresh $149 Base USDC deposit to unlock Tier 2 member rates for 30 days on the 3 covered models. 100% remains spendable as non-expiring universal credits.',
    highlights: [
      '$149 non-expiring universal credits (7.8x Builder)',
      '6.45B Flash tokens · single Base USDC tx for 24/7 swarms',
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
});

export const WHOLESALE_MODELS = Object.freeze([
  {
    id: 'deepseek-v4.1-flash',
    name: 'DeepSeek V4.1 Flash',
    apiId: 'deepseek-v4.1-flash',
    payg: { in: 0.042, out: 0.175 },
    t1: { in: 0.016, out: 0.110 },
    t2: { in: 0.014, out: 0.105 },
    boundless: { in: 0.240, out: 0.960 },
    boundlessNote: 'Published $0.24/$0.96 PAYG',
  },
  {
    id: 'deepseek-v4.1-flash-uncensored',
    name: 'DeepSeek V4.1 Uncensored',
    apiId: 'deepseek-v4.1-flash-uncensored',
    payg: { in: 0.150, out: 0.550 },
    t1: { in: 0.135, out: 0.510 },
    t2: { in: 0.128, out: 0.485 },
    boundless: { in: 0.240, out: 0.960 },
    boundlessNote: 'Application-only offer $0.24/$0.96 PAYG',
    openMarket: false,
  },
  {
    id: 'qwen4-35b-uncensored',
    name: 'Qwen4-35B Uncensored',
    apiId: 'qwen-4-35b-uncensored',
    payg: { in: 0.120, out: 0.720 },
    t1: { in: 0.095, out: 0.450 },
    t2: { in: 0.082, out: 0.280 },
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
 * Computes blended USD cost per 1M tokens for a given prompt/completion rate object and workload mix.
 * @param {{ in: number, out: number }} rates
 * @param {{ promptPct: number, completionPct: number }} workload
 * @returns {number}
 */
export function blendedRatePerMillion(rates, workload) {
  const prompt = Number(rates?.in ?? 0);
  const completion = Number(rates?.out ?? 0);
  return workload.promptPct * prompt + workload.completionPct * completion;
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
  const malibuTokens = malibuBlendedPerM > 0 ? (budgetUsd / malibuBlendedPerM) * 1_000_000 : 0;
  const boundlessTokens = boundlessBlendedPerM > 0 ? (budgetUsd / boundlessBlendedPerM) * 1_000_000 : 0;
  const paygTokens = paygBlendedPerM > 0 ? (budgetUsd / paygBlendedPerM) * 1_000_000 : 0;

  const multiplier = boundlessTokens > 0 ? malibuTokens / boundlessTokens : 0;
  const savingsPct = boundlessBlendedPerM > 0
    ? ((boundlessBlendedPerM - malibuBlendedPerM) / boundlessBlendedPerM) * 100
    : 0;
  const boundlessEquivUsd = boundlessBlendedPerM > 0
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
