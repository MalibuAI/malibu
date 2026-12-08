// Malibu Wholesale Pass v3 — canonical tier, rate card, and token calculator data.

export const WHOLESALE_TIERS = Object.freeze([
  {
    id: 'starter',
    name: 'Starter Pass',
    shortName: 'Starter',
    priceUsd: 9,
    creditsUsd: 9,
    rateTier: 't1',
    rateTierLabel: 'Wholesale Tier 1',
    dailyBonusTokens: 2_000_000,
    dailyBonusLabel: '2M/day',
    recommended: false,
    badge: 'Tier 1 Rates',
    headlineTokens: '1.23B',
    summary: 'Keep $9 in non-expiring universal credits plus Tier 1 wholesale rates and 2M/day bonus uncensored tokens.',
    highlights: [
      '$9 non-expiring universal credits',
      'Wholesale Tier 1 rates (uncapped on overage)',
      'DeepSeek V4.1 Flash $0.016 / $0.110 ($0.0035 cached)',
      '2M/day bonus uncensored pool',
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
    dailyBonusTokens: 3_000_000,
    dailyBonusLabel: '3M/day',
    recommended: true,
    badge: 'Most Popular',
    headlineTokens: '2.87B',
    summary: 'Keep $19 in non-expiring universal credits and unlock lowest Tier 2 wholesale rates across open-weight and uncensored models.',
    highlights: [
      '$19 non-expiring universal credits',
      'Wholesale Tier 2 rates (lowest member rates)',
      'DeepSeek V4.1 Flash $0.014 / $0.105 ($0.003 cached)',
      'DeepSeek V4.1 Uncensored $0.080 / $0.420 · Qwen4-35B $0.082 / $0.280',
      '3M/day bonus uncensored pool',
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
    dailyBonusTokens: 5_000_000,
    dailyBonusLabel: '5M/day',
    recommended: false,
    badge: 'Priority + TEE',
    headlineTokens: '7.41B',
    summary: 'Keep $49 in non-expiring universal credits with Tier 2 wholesale rates, priority routing, and higher TEE concurrency.',
    highlights: [
      '$49 non-expiring universal credits',
      'Wholesale Tier 2 rates (uncapped on overage)',
      'Priority routing & TEE concurrency',
      '5M/day bonus uncensored pool',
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
    dailyBonusTokens: 5_000_000,
    dailyBonusLabel: '5M/day',
    recommended: false,
    badge: 'Highest Priority',
    headlineTokens: '22.5B',
    summary: 'Keep $149 in non-expiring universal credits with Tier 2 wholesale rates, highest queue priority, and direct founder support.',
    highlights: [
      '$149 non-expiring universal credits',
      'Wholesale Tier 2 rates (uncapped on overage)',
      'Highest routing priority & TEE concurrency',
      'Direct founder support + 5M/day bonus pool',
    ],
  },
]);

export const WORKLOAD_PRESETS = Object.freeze({
  agentic: {
    id: 'agentic',
    label: 'Agentic Coding',
    shortLabel: 'Agentic (92% cached)',
    cachedPct: 0.92,
    uncachedPct: 0.05,
    outputPct: 0.03,
    mixText: '92% cached input / 5% uncached input / 3% output',
  },
  chat: {
    id: 'chat',
    label: 'Standard Chat',
    shortLabel: 'Chat (0% cache)',
    cachedPct: 0,
    uncachedPct: 0.75,
    outputPct: 0.25,
    mixText: '75% uncached input / 25% output (0% cache)',
  },
});

export const WHOLESALE_MODELS = Object.freeze([
  {
    id: 'deepseek-v4.1-flash',
    name: 'DeepSeek V4.1 Flash',
    apiId: 'deepseek/deepseek-v4.1-flash',
    payg: { in: 0.020, out: 0.120, cached: 0.005 },
    t1: { in: 0.016, out: 0.110, cached: 0.0035 },
    t2: { in: 0.014, out: 0.105, cached: 0.003 },
    boundless: { in: 0.240, out: 0.960, cached: 0.060 },
    boundlessNote: 'Published $0.24/$0.96 PAYG',
  },
  {
    id: 'deepseek-v4.1-flash-uncensored',
    name: 'DeepSeek V4.1 Uncensored',
    apiId: 'deepseek/deepseek-v4.1-flash-uncensored',
    payg: { in: 0.120, out: 0.480, cached: 0.030 },
    t1: { in: 0.095, out: 0.450, cached: 0.024 },
    t2: { in: 0.080, out: 0.420, cached: 0.020 },
    boundless: { in: 0.240, out: 0.960, cached: 0.060 },
    boundlessNote: 'Application-gated $0.24/$0.96 PAYG',
  },
  {
    id: 'qwen4-35b-uncensored',
    name: 'Qwen4-35B Uncensored',
    apiId: 'qwen/qwen4-35b-a3b-uncensored',
    payg: { in: 0.120, out: 0.720, cached: 0.030 },
    t1: { in: 0.096, out: 0.360, cached: 0.024 },
    t2: { in: 0.082, out: 0.280, cached: 0.0205 },
    boundless: { in: 0.072, out: 0.432, cached: 0.018 },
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
  return WORKLOAD_PRESETS[workloadId] || WORKLOAD_PRESETS.agentic;
}

/**
 * Computes blended USD cost per 1M tokens for a given rate object and workload mix.
 * @param {{ in: number, out: number, cached: number }} rates
 * @param {{ cachedPct: number, uncachedPct: number, outputPct: number }} workload
 * @returns {number}
 */
export function blendedRatePerMillion(rates, workload) {
  const cached = Number(rates?.cached ?? 0);
  const uncached = Number(rates?.in ?? 0);
  const out = Number(rates?.out ?? 0);
  return (
    workload.cachedPct * cached +
    workload.uncachedPct * uncached +
    workload.outputPct * out
  );
}

/**
 * Pure calculator for Malibu Wholesale Pass token power vs Boundless PAYG.
 */
export function computeTokenPower({
  tierId = 'builder',
  modelId = 'deepseek-v4.1-flash',
  workloadId = 'agentic',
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
