const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const API_ORIGIN = 'https://api.malibu.tech';
const SITE = 'https://malibu.tech';
const EXCLUDED_MODEL_RE = /\b(venice)\b/i;

function readSnapshot() {
  return JSON.parse(readFileSync(join(__dirname, '..', 'src', 'data', 'live-snapshot.json'), 'utf8'));
}

async function fetchJsonOrFallback(url, fallback, timeoutMs = 4500) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return fallback;
    return await res.json();
  } catch {
    return fallback;
  }
}

async function loadCatalogInputs() {
  const snapshot = readSnapshot();
  const [routability, routerStats, rateCard, liveModels] = await Promise.all([
    fetchJsonOrFallback(`${API_ORIGIN}/v1/stats/routability`, snapshot.routability),
    fetchJsonOrFallback(`${API_ORIGIN}/v1/stats/router.json`, snapshot.routerStats || null),
    fetchJsonOrFallback(`${API_ORIGIN}/v1/rate-card`, snapshot.rateCard),
    fetchJsonOrFallback(`${API_ORIGIN}/v1/models`, snapshot.liveModels || null),
  ]);
  return { routability, routerStats, rateCard, liveModels };
}

function formatModelHealthPayload({ catalog, modelPageSlug, generatedAt = new Date().toISOString() }) {
  const seen = new Set();
  const models = [];
  for (const item of Array.isArray(catalog) ? catalog : []) {
    if (!item || !item.id || item.id === 'default') continue;
    if (EXCLUDED_MODEL_RE.test(item.id) || EXCLUDED_MODEL_RE.test(item.name || '')) continue;
    const slug = modelPageSlug(item.id);
    if (!slug || slug === 'detail' || seen.has(slug)) continue;
    seen.add(slug);

    const caps = item.liveCaps || {};
    models.push({
      id: item.id,
      slug,
      url: `${SITE}/models/${encodeURIComponent(slug)}/`,
      name: item.name,
      uncensored: item.kind === 'uncensored',
      trust_tier: item.source === 'apple_silicon' ? 'apple_silicon' : (item.tee ? 'tee' : 'router'),
      status: item.status || 'off',
      available: item.status === 'live' || item.status === 'busy',
      context_window: caps.contextLength || item.maxContextTokens || null,
      max_output_tokens: caps.maxOutputTokens || item.maxOutputTokens || null,
      capabilities: {
        tools: Boolean(caps.tools || item.capabilities?.includes('tools')),
        vision: Boolean(caps.vision || item.vision),
        reasoning: Boolean(caps.reasoning || item.capabilities?.includes('reasoning')),
        reasoning_efforts: Array.isArray(caps.supportedReasoningEfforts) ? caps.supportedReasoningEfforts : [],
        response_format: Boolean(caps.responseFormat),
      },
      ...(item.tee ? { verify_url: `${SITE}/verify/` } : {}),
      ...(item.provenance?.weights || item.provenance?.mlx || item.provenance?.revision
        ? {
            provenance: {
              ...(item.provenance.weights ? { weights: item.provenance.weights } : {}),
              ...(item.provenance.mlx ? { mlx: item.provenance.mlx } : {}),
              ...(item.provenance.revision ? { revision: item.provenance.revision } : {}),
              ...(item.provenance.license ? { license: item.provenance.license } : {}),
            },
          }
        : {}),
    });
  }
  return {
    generated_at: generatedAt,
    api_base_url: `${API_ORIGIN}/v1`,
    verify_url: `${SITE}/verify/`,
    models,
  };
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
    const [{ buildPricingCatalog, modelPageSlug }, inputs] = await Promise.all([
      import('../src/models-data.mjs'),
      loadCatalogInputs(),
    ]);
    const catalog = buildPricingCatalog(inputs);
    const payload = formatModelHealthPayload({ catalog, modelPageSlug });

    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=3600');
    res.setHeader('X-Robots-Tag', 'noindex, follow');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(req.method === 'HEAD' ? '' : JSON.stringify(payload));
  } catch (err) {
    console.error('[api/model-health] failed:', err);
    res.statusCode = 502;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify({ error: 'model_health_unavailable' }));
  }
}

module.exports = handler;
module.exports.formatModelHealthPayload = formatModelHealthPayload;
