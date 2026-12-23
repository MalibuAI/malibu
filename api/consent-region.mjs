import { EEA_UK_CH_REGIONS } from '../src/gtm-snippet.mjs';

export { EEA_UK_CH_REGIONS };

export const config = {
  runtime: 'edge',
};

const OPT_IN_REGIONS = new Set(EEA_UK_CH_REGIONS);
const ISO_COUNTRY_RE = /^[A-Z]{2}$/;
const UNKNOWN_COUNTRY_CODES = new Set(['XX', 'T1']);

const NO_STORE_HEADERS = Object.freeze({
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'private, no-store',
  'Vercel-CDN-Cache-Control': 'no-store',
  Vary: 'x-vercel-ip-country',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
});

function normalizeCountryHeader(rawCountry) {
  const val = Array.isArray(rawCountry) ? rawCountry[0] : rawCountry;
  return String(val ?? '').trim().toUpperCase();
}

/**
 * Returns true when explicit opt-in marketing consent is required (EEA, UK,
 * Switzerland, or missing/unknown country code — fail closed).
 */
export function isOptInRequiredForCountry(rawCountry, regionSet = OPT_IN_REGIONS) {
  const code = normalizeCountryHeader(rawCountry);
  if (!ISO_COUNTRY_RE.test(code) || UNKNOWN_COUNTRY_CODES.has(code)) {
    return true;
  }
  if (!regionSet || typeof regionSet.has !== 'function') {
    return true;
  }
  return regionSet.has(code);
}

export default function handler(request) {
  const method = String(request?.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return new Response(JSON.stringify({ error: 'method_not_allowed' }), {
      status: 405,
      headers: {
        ...NO_STORE_HEADERS,
        Allow: 'GET, HEAD',
      },
    });
  }

  let optInRequired = true;
  try {
    const rawCountry = request?.headers?.get?.('x-vercel-ip-country');
    optInRequired = isOptInRequiredForCountry(rawCountry, OPT_IN_REGIONS);
  } catch (err) {
    console.error('[api/consent-region] failed:', err);
    optInRequired = true;
  }

  return new Response(
    method === 'HEAD' ? null : JSON.stringify({ opt_in_required: optInRequired }),
    {
      status: 200,
      headers: NO_STORE_HEADERS,
    },
  );
}
