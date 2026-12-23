const ISO_COUNTRY_RE = /^[A-Z]{2}$/;
const UNKNOWN_COUNTRY_CODES = new Set(['XX', 'T1']);

let cachedRegionSet = null;

async function getOptInRegionSet() {
  if (cachedRegionSet) return cachedRegionSet;
  const mod = await import('../src/gtm-snippet.mjs');
  cachedRegionSet = new Set(Array.isArray(mod.EEA_UK_CH_REGIONS) ? mod.EEA_UK_CH_REGIONS : []);
  return cachedRegionSet;
}

function normalizeCountryHeader(rawCountry) {
  const val = Array.isArray(rawCountry) ? rawCountry[0] : rawCountry;
  return String(val ?? '').trim().toUpperCase();
}

/**
 * Returns true when explicit opt-in marketing consent is required (EEA, UK,
 * Switzerland, or missing/unknown country code — fail closed).
 */
function isOptInRequiredForCountry(rawCountry, regionSet) {
  const code = normalizeCountryHeader(rawCountry);
  if (!ISO_COUNTRY_RE.test(code) || UNKNOWN_COUNTRY_CODES.has(code)) {
    return true;
  }
  if (!regionSet || typeof regionSet.has !== 'function') {
    return true;
  }
  return regionSet.has(code);
}

function setNoStoreHeaders(res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Vercel-CDN-Cache-Control', 'no-store');
  res.setHeader('Vary', 'x-vercel-ip-country');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('X-Content-Type-Options', 'nosniff');
}

async function handler(req, res) {
  const method = String(req?.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    res.statusCode = 405;
    res.setHeader('Allow', 'GET, HEAD');
    setNoStoreHeaders(res);
    res.end(JSON.stringify({ error: 'method_not_allowed' }));
    return;
  }

  let optInRequired = true;
  try {
    const regionSet = await getOptInRegionSet();
    optInRequired = isOptInRequiredForCountry(req?.headers?.['x-vercel-ip-country'], regionSet);
  } catch (err) {
    console.error('[api/consent-region] failed:', err);
    optInRequired = true;
  }

  res.statusCode = 200;
  setNoStoreHeaders(res);
  res.end(method === 'HEAD' ? '' : JSON.stringify({ opt_in_required: optInRequired }));
}

module.exports = handler;
module.exports.isOptInRequiredForCountry = isOptInRequiredForCountry;
