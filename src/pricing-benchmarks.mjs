// Verified official API and published market PAYG benchmarks per 1M tokens (USD).
// Sources: public/announcements.json, vs/cloud-apis/index.html,
// vs/boundless/index.html, vs/index.html, and
// docs/guides/pricing-comparison.mdx.
import { MEMBER_COVERED_MODELS, WHOLESALE_MODELS, discountedRate } from './plans-data.mjs';

// DeepSeek charges half price outside its peak hours. Savings are measured
// against the peak, uncached price, and pages that show them say so. `offPeak`
// feeds the detail page comparison, the tier cards (src/tier-value.mjs) and the
// Console's legacy plan rows. No saving is shown if off-peak is not above ours.
// Checked 2026-12-22: https://api-docs.deepseek.com/quick_start/pricing
export const DEEPSEEK_BENCHMARK_CHECKED_DATE = 'December 22, 2026';

export const OFFICIAL_MODEL_BENCHMARKS = Object.freeze({
  'deepseek-v4.1-flash': {
    in: 0.30,
    out: 1.20,
    cached: 0.006,
    label: 'DeepSeek API peak',
    basis: 'DeepSeek API, peak, uncached',
    offPeak: {
      in: 0.15,
      out: 0.60,
      cached: 0.003,
      refLabel: 'DeepSeek off-peak',
      basis: 'DeepSeek API, off-peak, uncached',
    },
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

const WHOLESALE_BY_API_ID = new Map(WHOLESALE_MODELS.map((m) => [m.apiId, m]));
const MEMBER_MODEL_BY_KEY = new Map();
for (const m of MEMBER_COVERED_MODELS) {
  MEMBER_MODEL_BY_KEY.set(m.apiId.toLowerCase(), m);
  MEMBER_MODEL_BY_KEY.set(m.slug.toLowerCase(), m);
}
const MAX_MEMBER_DISCOUNT_BPS = 1200;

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

function lookupByKeys(mapOrObj, raw, canonical, bare) {
  const rawIsTee = /-tee$/i.test(raw) || /-tee$/i.test(bare);
  for (const key of [canonical, raw, bare]) {
    if (!key) continue;
    // Never allow a -tee SKU to inherit a non-TEE base model's benchmark or Plan tier rates.
    if (/-tee$/i.test(key) !== rawIsTee) continue;
    const hit = mapOrObj instanceof Map ? mapOrObj.get(key) : mapOrObj[key];
    if (hit) return hit;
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
  const planModel = lookupByKeys(WHOLESALE_BY_API_ID, raw, canonical, bare);
  const rawBench = lookupByKeys(OFFICIAL_MODEL_BENCHMARKS, raw, canonical, bare);
  const bench = planModel?.openMarket === false ? null : rawBench;

  const curIn = parseUsdPrice(price?.prompt);
  const curOut = parseUsdPrice(price?.completion);

  let officialPrompt = price?.originalPrompt || null;
  let officialCompletion = price?.originalCompletion || null;
  let benchmarkLabel = (officialPrompt || officialCompletion) ? 'List rate' : null;
  let benchmarkBasis = benchmarkLabel;
  let discountPct = Number.isFinite(Number(price?.discountPct)) && Number(price.discountPct) > 0
    ? Math.round(Number(price.discountPct))
    : 0;

  if (!officialPrompt && !officialCompletion && bench && bench.in != null && bench.out != null) {
    const lowest = bench.offPeak || bench;
    if (Number.isFinite(curIn) && Number.isFinite(curOut) && lowest.in > curIn && lowest.out > curOut) {
      officialPrompt = formatBenchmarkUsd(bench.in);
      officialCompletion = formatBenchmarkUsd(bench.out);
      benchmarkLabel = bench.label || 'Official API';
      benchmarkBasis = bench.basis || benchmarkLabel;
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
  let planBaseline = null;
  let planDiscountPct = 0;

  // With member tiers live, the price lists show the live top member tier
  // price (src/member-display-prices.mjs), so neither the hardcoded member
  // offer nor the legacy plan rates are added on top.
  const memberTiersLive = Boolean(price?.memberTiersLive);
  const memberModel = memberTiersLive ? null : lookupByKeys(MEMBER_MODEL_BY_KEY, raw, canonical, bare);
  const hasLivePrice = Number.isFinite(curIn) && curIn > 0 && Number.isFinite(curOut) && curOut > 0;
  if (memberModel && hasLivePrice) {
    const baseIn = curIn;
    const baseOut = curOut;
    const bestIn = discountedRate(baseIn, MAX_MEMBER_DISCOUNT_BPS);
    const bestOut = discountedRate(baseOut, MAX_MEMBER_DISCOUNT_BPS);
    planBestPrompt = formatBenchmarkUsd(bestIn);
    planBestCompletion = formatBenchmarkUsd(bestOut);
    planTier = 'Max';
    if (bench?.in != null && bench?.out != null && bench.in > bestIn && bench.out > bestOut) {
      planBaseline = bench.label || 'Official API';
      planDiscountPct = calcBlendedSavingsPct(bench.in, bench.out, bestIn, bestOut);
    } else {
      planBaseline = 'Malibu PAYG';
      planDiscountPct = Math.round(MAX_MEMBER_DISCOUNT_BPS / 100);
    }
  }

  return {
    officialPrompt,
    officialCompletion,
    benchmarkLabel,
    benchmarkBasis,
    discountPct,
    planBest: Boolean(memberModel && hasLivePrice),
    planBestPrompt,
    planBestCompletion,
    planTier,
    planBaseline,
    planDiscountPct,
  };
}

export const DEEPSEEK_PEAK_HOURS_NOTE = 'DeepSeek charges peak prices from 01:00 to 04:00 and 06:00 to 10:00 UTC, Monday to Friday, except Chinese public holidays. All other hours are off-peak.';

/**
 * Per-token comparison with DeepSeek's off-peak and peak prices, including
 * cached input. Empty for models without an off-peak price or a full live price.
 */
export function deepseekComparisonHtml(item) {
  const bench = OFFICIAL_MODEL_BENCHMARKS[String(item?.id || '').toLowerCase().replace(/^deepseek\//, '')];
  if (!bench?.offPeak) return '';
  const rows = [
    ['Input, uncached', item.price?.prompt, bench.offPeak.in, bench.in],
    ['Input, cached', item.price?.cached, bench.offPeak.cached, bench.cached],
    ['Output', item.price?.completion, bench.offPeak.out, bench.out],
  ].map(([label, live, offPeak, peak]) => ({ label, now: parseUsdPrice(live), offPeak, peak }));
  if (rows.some((row) => !(row.now > 0))) return '';
  const cell = (ref, now) => {
    const pct = Math.round((1 - now / ref) * 100);
    return `<span>${formatBenchmarkUsd(ref)}${pct > 0 ? ` <span class="pricing-discount-pill">-${pct}%</span>` : ''}</span>`;
  };
  return `
    <section class="model-detail-section" aria-label="Price compared with the DeepSeek API">
      <h2>Compared with the DeepSeek API</h2>
      <p class="hint" style="margin:0 0 12px;">USD per 1M tokens. ${DEEPSEEK_PEAK_HOURS_NOTE} <a href="https://api-docs.deepseek.com/quick_start/pricing" target="_blank" rel="noopener" style="color:#FFC629;">DeepSeek prices</a>, checked ${DEEPSEEK_BENCHMARK_CHECKED_DATE}.</p>
      <div class="pricing-table-wrap">
        <table class="pricing-table">
          <thead>
            <tr>
              <th scope="col">Tokens</th>
              <th scope="col" class="pricing-th-num">Malibu</th>
              <th scope="col" class="pricing-th-num">DeepSeek off-peak</th>
              <th scope="col" class="pricing-th-num">DeepSeek peak</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((row) => `<tr class="pricing-row" style="cursor:default;"><td class="pricing-cell-model">${row.label}</td><td class="pricing-cell-num" data-label="Malibu">${formatBenchmarkUsd(row.now)}</td><td class="pricing-cell-num" data-label="DeepSeek off-peak">${cell(row.offPeak, row.now)}</td><td class="pricing-cell-num" data-label="DeepSeek peak">${cell(row.peak, row.now)}</td></tr>`).join('\n            ')}
          </tbody>
        </table>
      </div>
    </section>`;
}
