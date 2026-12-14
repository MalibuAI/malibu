// GET /api/model-verify[?model=<slug>]
//
// Live Ed25519-signed model verification receipts (malibu-verify-bundle/v1).
// Reads the dedicated feed first and falls back to the copy embedded in the
// router stats feed. Every value is re-validated by shape before it is served;
// signed payloads pass through unchanged so clients can verify them.

const { API_ORIGIN } = require('./_catalog');

const SOURCES = [
  { name: 'verify_models', url: `${API_ORIGIN}/v1/verify/models.json`, pick: (j) => j },
  { name: 'router_stats', url: `${API_ORIGIN}/v1/stats/router.json`, pick: (j) => j && j.verify_bundle },
];
const MAX_BYTES = 4 * 1024 * 1024;
const CACHE_OK = 'public, s-maxage=60, stale-while-revalidate=300';

async function fetchJsonBounded(url, timeoutMs = 4500) {
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
  const len = Number(res.headers.get('content-length') || 0);
  if (len > MAX_BYTES) throw new Error('body too large');
  // Stream with a byte cap: Content-Length may be absent.
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) {
      try { await reader.cancel(); } catch {}
      throw new Error('body too large');
    }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8'));
}

function privateForbiddenTerms() {
  return String(process.env.MALIBU_VERIFY_EXTRA_FORBIDDEN || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
}

/** First source that yields a bundle passing validation, or null. */
async function loadVerifiedBundle({ fetchJson, sanitize, excludedRe, forbidden, timeoutMs = 4500 }) {
  const get = fetchJson || ((url) => fetchJsonBounded(url, timeoutMs));
  for (const src of SOURCES) {
    try {
      const raw = src.pick(await get(src.url));
      if (!raw) continue;
      return { bundle: await sanitize(raw, { excludedRe, forbidden }), source: src.name };
    } catch (err) {
      console.warn(`[api/model-verify] ${src.name} rejected: ${err && err.message}`);
    }
  }
  return null;
}

function send(res, status, body, cacheControl, head = false) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex, follow');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.end(head ? '' : JSON.stringify(body));
}

async function handler(req, res, deps = {}) {
  const head = req.method === 'HEAD';
  if (req.method !== 'GET' && !head) {
    res.setHeader('Allow', 'GET, HEAD');
    return send(res, 405, { error: 'method_not_allowed' }, 'no-store');
  }

  const url = new URL(req.url || '/', 'https://malibu.tech');
  const [mv, { DOCS_EXCLUDED_TERM }] = await Promise.all([
    import('../src/model-verify.mjs'),
    import('../scripts/sync-verified-catalog.mjs'),
  ]);
  const modelParam = url.searchParams.get('model');
  const slug = modelParam === null ? null : mv.normalizeSlug(modelParam);
  if (modelParam !== null && !slug) {
    return send(res, 400, { error: 'invalid_model' }, 'public, s-maxage=300', head);
  }

  const loaded = await loadVerifiedBundle({
    fetchJson: deps.fetchJson,
    sanitize: mv.sanitizeVerifyBundle,
    excludedRe: DOCS_EXCLUDED_TERM,
    forbidden: privateForbiddenTerms(),
  });
  if (!loaded) {
    return send(res, 502, { error: 'model_verify_unavailable' }, 'public, s-maxage=15', head);
  }

  const { dropped_receipts, ...bundle } = loaded.bundle;
  const body = slug ? mv.filterBundle(bundle, slug) : bundle;
  if (!body) {
    return send(res, 404, { error: 'model_not_found', model: slug, verify_url: mv.VERIFY_PAGE_URL }, CACHE_OK, head);
  }
  return send(res, 200, {
    ...body,
    source: loaded.source,
    verify_url: slug ? mv.verifyUrlFor(slug) : mv.VERIFY_PAGE_URL,
  }, CACHE_OK, head);
}

module.exports = handler;
module.exports.loadVerifiedBundle = loadVerifiedBundle;
module.exports.SOURCES = SOURCES;
module.exports.privateForbiddenTerms = privateForbiddenTerms;
