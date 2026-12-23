// Must stay in exact sync with EEA_UK_CH_REGIONS in src/gtm-snippet.mjs
// (verified by test/gtm-datalayer.test.mjs). Kept static here so this CommonJS
// Vercel function needs no dynamic ESM import or extra file tracing.
const EEA_UK_CH_REGIONS = Object.freeze([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR',
  'DE', 'GR', 'HU', 'IS', 'IE', 'IT', 'LV', 'LI', 'LT', 'LU',
  'MT', 'NL', 'NO', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE',
  'GB', 'CH',
]);
const OPT_IN_REGIONS = new Set(EEA_UK_CH_REGIONS);
const ISO_COUNTRY_RE = /^[A-Z]{2}$/;
const UNKNOWN_COUNTRY_CODES = new Set(['XX', 'T1']);

function normalizeCountryHeader(rawCountry) {
  const val = Array.isArray(rawCountry) ? rawCountry[0] : rawCountry;
  return String(val ?? '').trim().toUpperCase();
}

/**
 * Returns true when explicit opt-in marketing consent is required (EEA, UK,
 * Switzerland, or missing/unknown country code — fail closed).
 */
function isOptInRequiredForCountry(rawCountry, regionSet = OPT_IN_REGIONS) {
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

function handler(req, res) {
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
    optInRequired = isOptInRequiredForCountry(req?.headers?.['x-vercel-ip-country'], OPT_IN_REGIONS);
  } catch (err) {
    console.error('[api/consent-region] failed:', err);
    optInRequired = true;
  }

  res.statusCode = 200;
  setNoStoreHeaders(res);
  res.end(method === 'HEAD' ? '' : JSON.stringify({ opt_in_required: optInRequired }));
}

module.exports = handler;
module.exports.EEA_UK_CH_REGIONS = EEA_UK_CH_REGIONS;
module.exports.isOptInRequiredForCountry = isOptInRequiredForCountry;
