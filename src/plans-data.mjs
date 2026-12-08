// Malibu Wholesale Pass canonical tier, rate card, and token calculator data.
// Rates and model IDs match coordinator/internal/billing/plans.go byte-for-byte.

export const DAILY_FREE_UNCENSORED_TOKENS = 1_000_000;

export const WHOLESALE_TIERS = Object.freeze([
  {
    id: 'starter',
    name: 'Starter Pass',
    shortName: 'Starter',
    priceUsd: 9,
    creditsUsd: 9,
    rateTier: 't1',
    rateTierLabel: 'Wholesale Tier 1',
    dailyBonusTokens: DAILY_FREE_UNCENSORED_TOKENS,
    dailyBonusLabel: '1M/day',
    recommended: false,
    badge: 'Tier 1 Rates',
    headlineTokens: '354M',
    summary: '100% of your $9 pass deposit remains spendable as non-expiring universal credits while unlocking Tier 1 wholesale rates for 30 days.',
    highlights: [
      '$9 non-expiring universal credits across 52+ models',
      'Wholesale Tier 1 rates (uncapped for 30 days)',
      'DeepSeek V4.1 Flash $0.016 / $0.110 per 1M',
      '1M free uncensored tokens/day included for all accounts',
    ],
  },
  {
    id: 'builder',
    name: 'Builder Pass',
    shortName: 'Builder',
    priceUsd: 19,
    creditsUsd: 19,
    rateTier: 't2',
    rateTierLabel: 'Wholesale Tier 2',
    dailyBonusTokens: DAILY_FREE_UNCENSORED_TOKENS,
    dailyBonusLabel: '1M/day',
    recommended: true,
    badge: 'Most Popular',
    headlineTokens: '823M',
    summary: '100% of your $19 pass deposit remains spendable as non-expiring universal credits while unlocking Tier 2 wholesale rates for 30 days.',
    highlights: [
      '$19 non-expiring universal credits across 52+ models',
      'Wholesale Tier 2 rates (lowest member rates, uncapped for 30 days)',
      'DeepSeek V4.1 Flash $0.014 / $0.105 per 1M',
      'DeepSeek V4.1 Uncensored $0.080 / $0.420 · Qwen4-35B $0.082 / $0.280',
      '1M free uncensored tokens/day included for all accounts',
    ],
  },
  {
    id: 'pro',
    name: 'Pro Pass',
    shortName: 'Pro',
    priceUsd: 49,
    creditsUsd: 49,
    rateTier: 't2',
    rateTierLabel: 'Wholesale Tier 2',
    dailyBonusTokens: DAILY_FREE_UNCENSORED_TOKENS,
    dailyBonusLabel: '1M/day',
    recommended: false,
    badge: 'High Volume',
    headlineTokens: '2.12B',
    summary: '100% of your $49 pass deposit remains spendable as non-expiring universal credits with uncapped Tier 2 wholesale rates for 30 days.',
    highlights: [
      '$49 non-expiring universal credits across 52+ models',
      'Wholesale Tier 2 rates (uncapped for 30 days)',
      'Covers sustained coding and uncensored workloads on one balance',
      '1M free uncensored tokens/day included for all accounts',
    ],
  },
  {
    id: 'max',
    name: 'Max Pass',
    shortName: 'Max',
    priceUsd: 149,
    creditsUsd: 149,
    rateTier: 't2',
    rateTierLabel: 'Wholesale Tier 2',
    dailyBonusTokens: DAILY_FREE_UNCENSORED_TOKENS,
    dailyBonusLabel: '1M/day',
    recommended: false,
    badge: 'Founder Support',
    headlineTokens: '6.45B',
    summary: '100% of your $149 pass deposit remains spendable as non-expiring universal credits with uncapped Tier 2 wholesale rates and direct founder support.',
    highlights: [
      '$149 non-expiring universal credits across 52+ models',
      'Wholesale Tier 2 rates (uncapped for 30 days)',
      'Direct founder support',
      '1M free uncensored tokens/day included for all accounts',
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
    apiId: 'deepseek/deepseek-v4.1-flash',
    payg: { in: 0.020, out: 0.120 },
    t1: { in: 0.016, out: 0.110 },
    t2: { in: 0.014, out: 0.105 },
    boundless: { in: 0.240, out: 0.960 },
    boundlessNote: 'Published $0.24/$0.96 PAYG',
  },
  {
    id: 'deepseek-v4.1-flash-uncensored',
    name: 'DeepSeek V4.1 Uncensored',
    apiId: 'deepseek/deepseek-v4.1-flash-uncensored',
    payg: { in: 0.120, out: 0.480 },
    t1: { in: 0.095, out: 0.440 },
    t2: { in: 0.080, out: 0.420 },
    boundless: { in: 0.240, out: 0.960 },
    boundlessNote: 'Application-gated $0.24/$0.96 PAYG',
  },
  {
    id: 'qwen4-35b-uncensored',
    name: 'Qwen4-35B Uncensored',
    apiId: 'qwen-4-35b-a3b-uncensored',
    payg: { in: 0.120, out: 0.720 },
    t1: { in: 0.095, out: 0.450 },
    t2: { in: 0.082, out: 0.280 },
    boundless: { in: 0.072, out: 0.432 },
    boundlessNote: 'Application-gated $0.072/$0.432 PAYG',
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
 * Pure calculator for Malibu Wholesale Pass token power vs Boundless PAYG.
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

  const bonusMonthlyTokens = tier.dailyBonusTokens * 30;
  const totalWithBonusTokens = malibuTokens + bonusMonthlyTokens;
  const multiplier = boundlessTokens > 0 ? malibuTokens / boundlessTokens : 0;
  const savingsPct = boundlessBlendedPerM > 0
    ? ((boundlessBlendedPerM - malibuBlendedPerM) / boundlessBlendedPerM) * 100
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
    bonusMonthlyTokens,
    totalWithBonusTokens,
    multiplier,
    savingsPct,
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
