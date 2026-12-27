// Token-mix calculator for the model landing pages and the /uncensored/ hub.
// The build fills the data from the live catalog (scripts/build-model-landing.mjs);
// this module only does the math, so the page shows the same numbers before and
// after its script loads. No token rate is written here.

export const TOKEN_MIX_DEFAULTS = Object.freeze({ input: 20, cached: 80, output: 8 });

// Slider ranges in millions of tokens per 30 days.
export const TOKEN_MIX_RANGES = Object.freeze({
  input: Object.freeze({ min: 0, max: 500, step: 1 }),
  cached: Object.freeze({ min: 0, max: 2000, step: 5 }),
  output: Object.freeze({ min: 0, max: 200, step: 1 }),
});

function rate(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function millions(value, key) {
  const n = Number(value);
  const { max } = TOKEN_MIX_RANGES[key];
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(n, max);
}

/** Clamped mix in millions of tokens: { input, cached, output }. */
export function normalizeMix(mix = {}) {
  return {
    input: millions(mix.input, 'input'),
    cached: millions(mix.cached, 'cached'),
    output: millions(mix.output, 'output'),
  };
}

/**
 * Cost in USD of a mix at per-1M rates { in, cached, out }. Without a cached
 * rate, cached tokens are billed at the input rate. Null without in/out rates.
 */
export function mixCost(rates, mix) {
  const inRate = rate(rates?.in);
  const outRate = rate(rates?.out);
  if (inRate === null || outRate === null) return null;
  const cachedRate = rate(rates?.cached) ?? inRate;
  const m = normalizeMix(mix);
  return m.input * inRate + m.cached * cachedRate + m.output * outRate;
}

function discounted(rates, bps) {
  const f = 1 - bps / 10_000;
  return {
    in: rates.in * f,
    cached: rate(rates.cached) === null ? null : rates.cached * f,
    out: rates.out * f,
  };
}

/**
 * Rows for one model and mix:
 * - payg: Malibu pay-as-you-go
 * - tier: one per Member Tier, only when the model is covered
 * - bench: an outside price list (official API or market PAYG), with the saving
 * - unlimited: the flat Unlimited Plan seat, for the model it covers
 */
export function computeTokenMix(data, modelId, mix) {
  const models = Array.isArray(data?.models) ? data.models : [];
  const model = models.find((m) => m.id === modelId) || models[0];
  if (!model) return { model: null, rows: [] };
  const payg = mixCost(model.payg, mix);
  const rows = [{ kind: 'payg', label: 'Malibu pay-as-you-go', cost: payg }];
  if (model.covered) {
    for (const tier of Array.isArray(data.tiers) ? data.tiers : []) {
      const bps = Number(tier.discountBps);
      if (!(bps > 0)) continue;
      rows.push({
        kind: 'tier',
        id: tier.id,
        label: `${tier.name} member, ${tier.discountLabel} off`,
        note: `after $${tier.priceUsd} deposited in ${data.tierWindowDays || 30} days; deposits stay as credits`,
        cost: mixCost(discounted(model.payg, bps), mix),
      });
    }
  }
  for (const bench of Array.isArray(model.benchmarks) ? model.benchmarks : []) {
    const cost = mixCost(bench, mix);
    if (cost === null) continue;
    // No saving is claimed against a price list without a cache price: pricing
    // cached tokens at its input rate would overstate the gap.
    const comparable = rate(bench.cached) !== null || normalizeMix(mix).cached === 0;
    const savingPct = comparable && cost > 0 && payg !== null && payg < cost ? Math.round((1 - payg / cost) * 100) : 0;
    rows.push({ kind: 'bench', label: bench.label, note: bench.note || '', cost, savingPct });
  }
  if (data?.unlimited && Number(data.unlimited.priceUsd) > 0) {
    rows.push({
      kind: 'unlimited',
      label: `Unlimited Plan, $${data.unlimited.priceUsd} per seat`,
      note: `flat per ${data.unlimited.days} days for ${data.unlimited.modelName} only (not uncensored), slower lane past the daily allowance`,
      cost: Number(data.unlimited.priceUsd),
    });
  }
  return { model, rows };
}

/** $1,234.56 for 100 and up, $12.34 below, $0.0123 under a dollar. */
export function formatMixUsd(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  if (n >= 100) return `$${n.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
  if (n >= 1) return `$${n.toFixed(2)}`;
  if (n === 0) return '$0';
  return `$${Number(n.toPrecision(2))}`;
}

/** Stable key for a cost row, so the page can keep a row's (translated) label across repaints. */
export function mixRowKey(row) {
  return `${row.kind}:${row.id || row.label}`;
}
