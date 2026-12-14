// Verified official API and published market PAYG benchmarks per 1M tokens (USD).
// Sources: public/announcements.json, vs/cloud-apis/index.html,
// vs/boundless/index.html, docs/guides/pi-provider.mdx, and
// docs/guides/pricing-comparison.mdx.

export const OFFICIAL_MODEL_BENCHMARKS = Object.freeze({
  'deepseek-v4.1-flash': {
    in: 0.30,
    out: 1.20,
    label: 'DeepSeek API',
    planBest: { in: 0.014, out: 0.105, tier: 'Builder Plan' },
  },
  'deepseek-v4.1-flash-uncensored': {
    in: 0.30,
    out: 1.20,
    label: 'DeepSeek API',
    planBest: { in: 0.128, out: 0.485, tier: 'Builder Plan' },
  },
  'qwen-4-35b-uncensored': {
    in: null,
    out: null,
    label: null,
    planBest: { in: 0.082, out: 0.280, tier: 'Builder Plan' },
  },
  'claude-sonnet-5.5': { in: 2.00, out: 10.00, label: 'Official API' },
  'claude-opus-5.5': { in: 4.00, out: 20.00, label: 'Official API' },
  'claude-fable-5.2': { in: 8.00, out: 40.00, label: 'Official API' },
  'gpt-6.2-astra': { in: 8.00, out: 40.00, label: 'Official API' },
  'gemini-4-neon': { in: 3.00, out: 15.00, label: 'Official API' },
  'kimi-k3.1-pro': { in: 1.70, out: 8.50, label: 'Market PAYG' },
  'kimi-k3.1-pro-uncensored': { in: 3.00, out: 12.00, label: 'Market PAYG' },
  'glm-5.3-flash-uncensored': { in: 0.15, out: 0.50, label: 'Market PAYG' },
  'llama-3.2-3b-instruct': { in: 0.05, out: 0.33, label: 'Market PAYG' },
  'ripple-65b-preview': { in: 0.20, out: 0.60, label: 'Market PAYG' },
  'qwen3-coder-30b': { in: 0.15, out: 0.60, label: 'Market PAYG' },
  'glm-4.5-air': { in: 0.20, out: 1.10, label: 'Market PAYG' },
  'gpt-oss-120b': { in: 0.15, out: 0.60, label: 'Market PAYG' },
  'qwen3.5-27b': { in: 0.26, out: 2.60, label: 'Market PAYG' },
  'qwen3-30b-a3b-instruct-2507': { in: 0.10, out: 0.30, label: 'Market PAYG' },
  'qwen3.6-27b': { in: 0.32, out: 3.20, label: 'Market PAYG' },
  'qwen3.6-35b': { in: 0.10, out: 0.90, label: 'Market PAYG' },
  'qwen3.5-35b-a3b': { in: 0.14, out: 1.00, label: 'Market PAYG' },
  'gpt-oss-20b': { in: 0.03, out: 0.13, label: 'Market PAYG' },
  'qwen3.8-27b': { in: 0.15, out: 1.875, label: 'Market PAYG' },
});

export function parseUsdPrice(value) {
  if (value === null || value === undefined || value === '') return NaN;
  const n = Number(String(value).trim().replace(/^\$/, ''));
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}

export function blendedCost(promptRate, completionRate) {
  if (!Number.isFinite(promptRate) || !Number.isFinite(completionRate)) return NaN;
  return promptRate + 0.5 * completionRate;
}

export function calcBlendedSavingsPct(refIn, refOut, curIn, curOut) {
  const refBlend = blendedCost(refIn, refOut);
  const curBlend = blendedCost(curIn, curOut);
  if (!Number.isFinite(refBlend) || !Number.isFinite(curBlend) || refBlend <= 0 || curBlend >= refBlend) {
    return 0;
  }
  return Math.round(Number((((refBlend - curBlend) / refBlend) * 100).toFixed(6)));
}

export function formatBenchmarkUsd(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  if (n >= 0.01) {
    const fixed2 = n.toFixed(2);
    const exact = Number(n.toPrecision(4)).toString();
    return '$' + (exact.length > fixed2.length ? exact : fixed2);
  }
  return '$' + Number(n.toPrecision(3)).toString();
}

function lookupBenchmark(raw, canonical, bare) {
  const rawIsTee = /-tee$/i.test(raw) || /-tee$/i.test(bare);
  for (const key of [canonical, raw, bare]) {
    if (!key) continue;
    // Never allow a -tee SKU to inherit a non-TEE base model's benchmark or Plan tier rates.
    if (/-tee$/i.test(key) !== rawIsTee) continue;
    if (OFFICIAL_MODEL_BENCHMARKS[key]) return OFFICIAL_MODEL_BENCHMARKS[key];
  }
  return null;
}

/**
 * Resolves official/market strikethrough comparison and discount percentages
 * for a catalog model without mutating listPrice() shape.
 */
export function resolvePriceComparison(slug, price, canonicalize = null) {
  const raw = String(slug || '').trim().toLowerCase();
  const canonical = typeof canonicalize === 'function' ? String(canonicalize(raw) || raw).toLowerCase() : raw;
  const bare = canonical.replace(/^[^/]+\//, '');
  const bench = lookupBenchmark(raw, canonical, bare);

  const curIn = parseUsdPrice(price?.prompt);
  const curOut = parseUsdPrice(price?.completion);

  let officialPrompt = price?.originalPrompt || null;
  let officialCompletion = price?.originalCompletion || null;
  let benchmarkLabel = (officialPrompt || officialCompletion) ? 'List rate' : null;
  let discountPct = Number.isFinite(Number(price?.discountPct)) && Number(price.discountPct) > 0
    ? Math.round(Number(price.discountPct))
    : 0;

  if (!officialPrompt && !officialCompletion && bench && bench.in != null && bench.out != null) {
    if (Number.isFinite(curIn) && Number.isFinite(curOut) && bench.in > curIn && bench.out > curOut) {
      officialPrompt = formatBenchmarkUsd(bench.in);
      officialCompletion = formatBenchmarkUsd(bench.out);
      benchmarkLabel = bench.label || 'Official API';
      discountPct = calcBlendedSavingsPct(bench.in, bench.out, curIn, curOut);
    }
  } else if (discountPct <= 0 && officialPrompt && officialCompletion && Number.isFinite(curIn) && Number.isFinite(curOut)) {
    discountPct = calcBlendedSavingsPct(
      parseUsdPrice(officialPrompt),
      parseUsdPrice(officialCompletion),
      curIn,
      curOut,
    );
  }

  let planBestPrompt = null;
  let planBestCompletion = null;
  let planTier = null;
  let planDiscountPct = 0;

  if (bench?.planBest) {
    planBestPrompt = formatBenchmarkUsd(bench.planBest.in);
    planBestCompletion = formatBenchmarkUsd(bench.planBest.out);
    planTier = bench.planBest.tier || 'Builder Plan';
    if (bench.in != null && bench.in > bench.planBest.in) {
      planDiscountPct = Math.round(((bench.in - bench.planBest.in) / bench.in) * 100);
    } else if (Number.isFinite(curOut) && curOut > bench.planBest.out) {
      planDiscountPct = Math.round(((curOut - bench.planBest.out) / curOut) * 100);
    }
  }

  return {
    officialPrompt,
    officialCompletion,
    benchmarkLabel,
    discountPct,
    planBest: Boolean(bench?.planBest),
    planBestPrompt,
    planBestCompletion,
    planTier,
    planDiscountPct,
  };
}
