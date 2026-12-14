const { API_ORIGIN, loadCatalogInputs } = require('./_catalog');
const { loadVerifiedBundle, privateForbiddenTerms } = require('./model-verify');

const SITE = 'https://malibu.tech';

function formatModelHealthPayload({
  catalog,
  modelPageSlug,
  excludedRe = null,
  generatedAt = new Date().toISOString(),
  verifyBundle = null,
  verifyCheck = null,
  candidateSlugs = (id) => [id],
  serviceSummary = null,
  now = Date.now(),
}) {
  const verifyBySlug = new Map((verifyBundle?.services || []).map((svc) => [svc.service_slug, svc]));
  const kbfFor = (id) => {
    if (!verifyBundle || !verifyCheck || !serviceSummary) return {};
    const match = candidateSlugs(id).map((c) => verifyBySlug.get(c)).find(Boolean);
    if (!match) return { kbf_status: 'not_tracked' };
    const sum = serviceSummary(match, { now, genuine: verifyCheck.genuine });
    return {
      kbf_status: sum.state,
      kbf_signer_pinned: verifyCheck.pinned,
      kbf_verify_url: `${SITE}/verify/#${encodeURIComponent(match.service_slug)}`,
      ...(sum.checkedAt ? { kbf_checked_at: new Date(sum.checkedAt).toISOString() } : {}),
    };
  };
  const seen = new Set();
  const models = [];
  for (const item of Array.isArray(catalog) ? catalog : []) {
    if (!item || !item.id || item.id === 'default') continue;
    if (excludedRe && (excludedRe.test(item.id) || excludedRe.test(item.name || ''))) continue;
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
      ...kbfFor(item.id),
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
    active_models_count: models.filter((m) => m.status !== 'off').length,
    total_models_count: models.length,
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
    const [{ buildPricingCatalog, modelPageSlug }, { DOCS_EXCLUDED_TERM }, mv] = await Promise.all([
      import('../src/models-data.mjs'),
      import('../scripts/sync-verified-catalog.mjs'),
      import('../src/model-verify.mjs'),
    ]);
    // KBF receipts are optional and load alongside the catalog with a short
    // timeout: a slow or missing feed only drops the kbf_* fields.
    const [inputs, verified] = await Promise.all([
      loadCatalogInputs(),
      loadVerifiedBundle({
        sanitize: mv.sanitizeVerifyBundle,
        excludedRe: DOCS_EXCLUDED_TERM,
        forbidden: privateForbiddenTerms(),
        timeoutMs: 2000,
      }).catch(() => null),
    ]);
    const verifyBundle = verified?.bundle || null;
    const catalog = buildPricingCatalog(inputs);
    const payload = formatModelHealthPayload({
      catalog,
      modelPageSlug,
      excludedRe: DOCS_EXCLUDED_TERM,
      verifyBundle,
      verifyCheck: verifyBundle ? await mv.checkBundle(verifyBundle) : null,
      candidateSlugs: mv.candidateSlugs,
      serviceSummary: mv.serviceSummary,
    });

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
