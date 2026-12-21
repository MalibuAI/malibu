const { API_ORIGIN, loadCatalogInputs } = require('./_catalog');

const SITE = 'https://malibu.tech';
const PUBLIC_PLAN_NAMES = new Set(['Starter', 'Builder', 'Pro', 'Max', 'Starter Plan', 'Builder Plan', 'Pro Plan', 'Max Plan']);

function parseUsdNum(str) {
  if (!str) return null;
  const n = Number(String(str).replace(/^\$/, ''));
  return Number.isFinite(n) ? n : null;
}

function csvCell(val) {
  let s = val == null ? '' : String(val);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function formatPricingIndexPayload({
  catalog,
  plans,
  modelPageSlug,
  freeDailyTokens = 1_000_000,
  excludedRe = null,
  generatedAt = new Date().toISOString(),
}) {
  const seen = new Set();
  const models = [];
  for (const item of Array.isArray(catalog) ? catalog : []) {
    if (!item || !item.id || item.id === 'default') continue;
    if (excludedRe && (excludedRe.test(item.id) || excludedRe.test(item.name || ''))) continue;
    const slug = modelPageSlug(item.id);
    if (!slug || slug === 'detail' || seen.has(slug)) continue;
    seen.add(slug);
    models.push({
      id: item.id,
      slug,
      url: `${SITE}/models/${encodeURIComponent(slug)}/`,
      name: item.name,
      uncensored: item.kind === 'uncensored',
      tee: Boolean(item.tee),
      tier: item.source === 'apple_silicon' ? 'apple_silicon' : (item.tee ? 'tee' : 'router'),
      status: item.status || 'off',
      input_usd_per_mtok: parseUsdNum(item.price?.prompt),
      output_usd_per_mtok: parseUsdNum(item.price?.completion),
      cached_usd_per_mtok: parseUsdNum(item.price?.cached),
      context_window: item.liveCaps?.contextLength || item.maxContextTokens || null,
      max_output_tokens: item.liveCaps?.maxOutputTokens || item.maxOutputTokens || null,
    });
  }
  return {
    generated_at: generatedAt,
    api_base_url: `${API_ORIGIN}/v1`,
    free_daily_tokens: freeDailyTokens,
    active_models_count: models.filter((m) => m.status !== 'off').length,
    total_models_count: models.length,
    plans: (Array.isArray(plans) ? plans : [])
      .filter((t) => PUBLIC_PLAN_NAMES.has(t?.name))
      .map((t) => ({
        id: t.id,
        name: t.name,
        price_usd: t.priceUsd,
        credits_usd: t.creditsUsd,
        rate_tier: t.rateTierLabel || null,
      })),
    models,
  };
}

function formatPricingIndexCsv(payload) {
  const headers = [
    'id',
    'slug',
    'url',
    'name',
    'uncensored',
    'tee',
    'tier',
    'status',
    'input_usd_per_mtok',
    'output_usd_per_mtok',
    'cached_usd_per_mtok',
    'context_window',
    'max_output_tokens',
  ];
  const rows = [headers.join(',')];
  for (const m of payload.models || []) {
    rows.push([
      m.id,
      m.slug,
      m.url,
      m.name,
      m.uncensored,
      m.tee,
      m.tier,
      m.status,
      m.input_usd_per_mtok ?? '',
      m.output_usd_per_mtok ?? '',
      m.cached_usd_per_mtok ?? '',
      m.context_window ?? '',
      m.max_output_tokens ?? '',
    ].map(csvCell).join(','));
  }
  return `${rows.join('\n')}\n`;
}

function parseRequestedFormat(req) {
  const url = new URL(req.url || '/api/pricing-index', SITE);
  const rawQuery = req.query?.format;
  const candidate = Array.isArray(rawQuery)
    ? rawQuery[0]
    : (rawQuery ?? url.searchParams.get('format') ?? 'json');
  const norm = typeof candidate === 'string' ? candidate.trim().toLowerCase() : 'json';
  return norm === 'csv' ? 'csv' : 'json';
}

async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    res.statusCode = 405;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'method_not_allowed' }));
    return;
  }

  try {
    const format = parseRequestedFormat(req);
    const [{ buildPricingCatalog, modelPageSlug }, { WHOLESALE_TIERS, FREE_DAILY_TOKENS }, { DOCS_EXCLUDED_TERM }, inputs] = await Promise.all([
      import('../src/models-data.mjs'),
      import('../src/plans-data.mjs'),
      import('../scripts/sync-verified-catalog.mjs'),
      loadCatalogInputs(),
    ]);
    const catalog = buildPricingCatalog(inputs);
    const payload = formatPricingIndexPayload({
      catalog,
      plans: WHOLESALE_TIERS,
      modelPageSlug,
      freeDailyTokens: FREE_DAILY_TOKENS,
      excludedRe: DOCS_EXCLUDED_TERM,
    });

    res.statusCode = 200;
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=3600');
    res.setHeader('X-Robots-Tag', 'noindex, follow');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    if (format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.end(req.method === 'HEAD' ? '' : formatPricingIndexCsv(payload));
      return;
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(req.method === 'HEAD' ? '' : JSON.stringify(payload));
  } catch (err) {
    console.error('[api/pricing-index] failed:', err);
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ error: 'pricing_index_unavailable' }));
  }
}

module.exports = handler;
module.exports.formatPricingIndexPayload = formatPricingIndexPayload;
module.exports.formatPricingIndexCsv = formatPricingIndexCsv;
module.exports.parseRequestedFormat = parseRequestedFormat;
