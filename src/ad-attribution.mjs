export const AD_ATTRIBUTION_STORAGE_KEY = 'malibu.ad.attribution';
export const AD_ATTRIBUTION_COOKIE_NAME = 'malibu_ad_attr';
export const MARKETING_CONSENT_STORAGE_KEY = 'stcm.consent.marketing';
export const CONSENT_REGION_ENDPOINT = '/api/consent-region';
export const AD_ATTRIBUTION_WINDOW_DAYS = 90;
export const AD_ATTRIBUTION_WINDOW_MS = AD_ATTRIBUTION_WINDOW_DAYS * 24 * 60 * 60 * 1000;

let cachedOptInRequired = null;
let inFlightConsentRegion = null;

export function resetConsentRegionCache() {
  cachedOptInRequired = null;
  inFlightConsentRegion = null;
}

const AD_PARAM_KEYS = Object.freeze([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'utm_term',
  'gclid',
  'wbraid',
  'gbraid',
  'fbclid',
  'rdt_cid',
  'twclid',
]);

const MAX_PARAM_LEN = 256;
const MAX_PATH_LEN = 200;

function sanitizeValue(raw, maxLen = MAX_PARAM_LEN) {
  if (raw == null) return '';
  const cleaned = String(raw)
    .replace(/[\u0000-\u001f\u007f<>'";]/g, '')
    .trim();
  if (!cleaned) return '';
  return cleaned.slice(0, maxLen);
}

function readCookieValue(cookieStr, targetName) {
  if (!cookieStr || !targetName) return '';
  const parts = String(cookieStr).split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    if (name !== targetName) continue;
    try {
      return decodeURIComponent(part.slice(idx + 1).trim());
    } catch {
      return '';
    }
  }
  return '';
}

function isFreshRecord(rec, nowMs) {
  if (!rec || typeof rec !== 'object') return false;
  const ts = Number(rec.clicked_at_ms);
  if (!Number.isFinite(ts) || ts <= 0) return false;
  return nowMs - ts <= AD_ATTRIBUTION_WINDOW_MS;
}

function cleanRecord(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  for (const key of AD_PARAM_KEYS) {
    const v = sanitizeValue(raw[key]);
    if (v) out[key] = v;
  }
  const fbp = sanitizeValue(raw._fbp);
  if (fbp) out._fbp = fbp;
  const fbc = sanitizeValue(raw._fbc);
  if (fbc) out._fbc = fbc;
  const landingPath = sanitizeValue(raw.landing_path, MAX_PATH_LEN);
  if (landingPath) out.landing_path = landingPath;
  const ts = Number(raw.clicked_at_ms);
  if (Number.isFinite(ts) && ts > 0) out.clicked_at_ms = Math.floor(ts);
  return out;
}

export function extractAdParamsFromSearch(search = '') {
  const out = {};
  try {
    const params = new URLSearchParams(String(search || ''));
    for (const key of AD_PARAM_KEYS) {
      const val = sanitizeValue(params.get(key));
      if (val) out[key] = val;
    }
  } catch {
    return {};
  }
  return out;
}

export function readStoredAdAttribution({
  storage = typeof localStorage !== 'undefined' ? localStorage : null,
  cookieStr = typeof document !== 'undefined' ? document.cookie : '',
  nowMs = Date.now(),
} = {}) {
  try {
    const raw = storage?.getItem?.(AD_ATTRIBUTION_STORAGE_KEY);
    if (raw) {
      const parsed = cleanRecord(JSON.parse(raw));
      if (isFreshRecord(parsed, nowMs)) return parsed;
      storage?.removeItem?.(AD_ATTRIBUTION_STORAGE_KEY);
    }
  } catch {
    // ignore corrupted storage
  }
  try {
    const cookieVal = readCookieValue(cookieStr, AD_ATTRIBUTION_COOKIE_NAME);
    if (cookieVal) {
      const parsed = cleanRecord(JSON.parse(cookieVal));
      if (isFreshRecord(parsed, nowMs)) return parsed;
    }
  } catch {
    // ignore corrupted cookie
  }
  return null;
}

function persistAdAttribution(rec, {
  storage = typeof localStorage !== 'undefined' ? localStorage : null,
  doc = typeof document !== 'undefined' ? document : null,
  isHTTPS = typeof location !== 'undefined' ? location.protocol === 'https:' : true,
} = {}) {
  const cleaned = cleanRecord(rec);
  if (!cleaned || !cleaned.clicked_at_ms) return null;
  const json = JSON.stringify(cleaned);
  try {
    storage?.setItem?.(AD_ATTRIBUTION_STORAGE_KEY, json);
  } catch {
    // ignore storage quota errors
  }
  try {
    if (doc && typeof doc.cookie === 'string') {
      const encoded = encodeURIComponent(json);
      if (encoded.length <= 3500) {
        const maxAge = AD_ATTRIBUTION_WINDOW_DAYS * 86400;
        doc.cookie = `${AD_ATTRIBUTION_COOKIE_NAME}=${encoded}; max-age=${maxAge}; path=/; SameSite=Lax${isHTTPS ? '; Secure' : ''}`;
      }
    }
  } catch {
    // ignore cookie errors
  }
  return cleaned;
}

/**
 * Captures paid traffic UTM and click-ID parameters (last-click-wins on any
 * new ad param). Leaves first-touch affiliate referrals (malibu_ref) untouched.
 */
export function captureAdAttribution({
  search = typeof location !== 'undefined' ? location.search : '',
  pathname = typeof location !== 'undefined' ? location.pathname : '/',
  nowMs = Date.now(),
  storage = typeof localStorage !== 'undefined' ? localStorage : null,
  doc = typeof document !== 'undefined' ? document : null,
  isHTTPS = typeof location !== 'undefined' ? location.protocol === 'https:' : true,
} = {}) {
  const incoming = extractAdParamsFromSearch(search);
  const hasIncoming = Object.keys(incoming).length > 0;
  const cookieStr = doc?.cookie || '';
  const fbp = sanitizeValue(readCookieValue(cookieStr, '_fbp'));
  const existingFbc = sanitizeValue(readCookieValue(cookieStr, '_fbc'));
  const existing = readStoredAdAttribution({ storage, cookieStr, nowMs });

  if (!hasIncoming) {
    // Refresh _fbp/_fbc onto an existing fresh attribution record if newly available.
    if (existing && ((fbp && !existing._fbp) || (existingFbc && !existing._fbc))) {
      return persistAdAttribution(
        {
          ...existing,
          ...(fbp ? { _fbp: fbp } : {}),
          ...(existingFbc ? { _fbc: existingFbc } : {}),
        },
        { storage, doc, isHTTPS },
      );
    }
    return existing;
  }

  let fbc = existingFbc;
  if (incoming.fbclid) {
    if (!fbc || !fbc.endsWith(`.${incoming.fbclid}`)) {
      fbc = `fb.1.${Math.floor(nowMs)}.${incoming.fbclid}`;
    }
  }

  const record = {
    ...incoming,
    ...(fbp ? { _fbp: fbp } : {}),
    ...(fbc ? { _fbc: fbc } : {}),
    landing_path: sanitizeValue(pathname || '/', MAX_PATH_LEN) || '/',
    clicked_at_ms: Math.floor(nowMs),
  };

  return persistAdAttribution(record, { storage, doc, isHTTPS });
}

function normalizeConsentFlag(raw) {
  const v = String(raw ?? '').trim().toLowerCase();
  if (v === 'true' || v === '1' || v === 'granted') return true;
  if (v === 'false' || v === '0' || v === 'denied') return false;
  return null;
}

function safeLocalStorage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function safeDocumentCookie() {
  try {
    return typeof document !== 'undefined' ? document.cookie : '';
  } catch {
    return '';
  }
}

function safeDataLayer() {
  try {
    return typeof window !== 'undefined' ? window.dataLayer : null;
  } catch {
    return null;
  }
}

function safeNavigator() {
  try {
    return typeof navigator !== 'undefined' ? navigator : null;
  } catch {
    return null;
  }
}

function readGlobalPrivacyOptOut(navigatorObj) {
  try {
    const nav = navigatorObj === undefined ? safeNavigator() : navigatorObj;
    if (!nav) return false;
    return nav.globalPrivacyControl === true || nav.doNotTrack === '1';
  } catch {
    // Fail closed if reading privacy signals throws.
    return true;
  }
}

function readExplicitStoredMarketingConsent(storage) {
  try {
    const stored = normalizeConsentFlag(storage?.getItem?.(MARKETING_CONSENT_STORAGE_KEY));
    if (stored === true || stored === false) return stored;
  } catch {
    // ignore storage read errors
  }
  return null;
}

/**
 * Fetches whether explicit opt-in marketing consent is required for the
 * visitor's country. Caches valid responses per page load and fails closed
 * (`true`) on errors or timeouts without poisoning the cache.
 *
 * When an explicit stored choice (`stcm.consent.marketing`) already exists,
 * skips the network call and resolves to `cachedOptInRequired` (`null` if no
 * fetch has run yet).
 */
export function prefetchConsentRegion({
  storage,
  fetchFn,
  endpoint = CONSENT_REGION_ENDPOINT,
  timeoutMs = 1500,
} = {}) {
  const resolvedStorage = storage === undefined ? safeLocalStorage() : storage;
  if (readExplicitStoredMarketingConsent(resolvedStorage) !== null) {
    return Promise.resolve(cachedOptInRequired);
  }
  if (cachedOptInRequired !== null) {
    return Promise.resolve(cachedOptInRequired);
  }
  const useDefaultFlight = fetchFn === undefined && endpoint === CONSENT_REGION_ENDPOINT;
  if (useDefaultFlight && inFlightConsentRegion) {
    return inFlightConsentRegion;
  }
  const resolvedFetch = fetchFn === undefined ? (typeof fetch === 'function' ? fetch : null) : fetchFn;
  if (!resolvedFetch) {
    return Promise.resolve(true);
  }

  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let timer = null;
  if (controller && Number.isFinite(timeoutMs) && timeoutMs > 0) {
    timer = setTimeout(() => {
      try { controller.abort(); } catch {}
    }, timeoutMs);
  }

  const promise = Promise.resolve()
    .then(() => resolvedFetch(endpoint, {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      ...(controller ? { signal: controller.signal } : {}),
    }))
    .then(async (res) => {
      if (!res?.ok) return true;
      const data = await res.json();
      if (typeof data?.opt_in_required !== 'boolean') return true;
      cachedOptInRequired = data.opt_in_required;
      return data.opt_in_required;
    })
    .catch(() => true)
    .finally(() => {
      if (timer !== null) clearTimeout(timer);
      if (useDefaultFlight && inFlightConsentRegion === promise) {
        inFlightConsentRegion = null;
      }
    });

  if (useDefaultFlight) {
    inFlightConsentRegion = promise;
  }
  return promise;
}

export function ensureMarketingConsentRegion({ timeoutMs = 1500, ...rest } = {}) {
  return prefetchConsentRegion({ timeoutMs, ...rest });
}

/**
 * Resolves marketing consent matching Consent Mode v2 in `<head>` and `/privacy/`:
 * 1. Explicit stored Silktide choice (`stcm.consent.marketing`) always wins.
 * 2. Explicit Consent Mode v2 `consent`/`update` entries in `dataLayer` merge
 *    cumulatively across `ad_storage` and `ad_user_data`.
 * 3. With no explicit choice, opt-in regions (EEA/UK/CH or unknown region) fail
 *    closed (`false`); opt-out regions allow consent unless GPC or DNT is set.
 */
export function readMarketingConsent({ storage, dataLayer, navigatorObj, optInRequired } = {}) {
  const resolvedStorage = storage === undefined ? safeLocalStorage() : storage;
  const resolvedDataLayer = dataLayer === undefined ? safeDataLayer() : dataLayer;
  const stored = readExplicitStoredMarketingConsent(resolvedStorage);
  if (stored === true || stored === false) return stored;

  if (resolvedDataLayer && typeof resolvedDataLayer.length === 'number') {
    let adStorage = null;
    let adUserData = null;
    for (let i = 0; i < resolvedDataLayer.length; i += 1) {
      const entry = resolvedDataLayer[i];
      if (!entry || entry[0] !== 'consent' || entry[1] !== 'update' || !entry[2] || typeof entry[2] !== 'object') {
        continue;
      }
      const nextStorage = normalizeConsentFlag(entry[2].ad_storage);
      const nextUserData = normalizeConsentFlag(entry[2].ad_user_data);
      if (nextStorage !== null) adStorage = nextStorage;
      if (nextUserData !== null) adUserData = nextUserData;
    }
    if (adStorage === false || adUserData === false) return false;
    if (adStorage === true && adUserData === true) return true;
  }

  const resolvedOptIn = typeof optInRequired === 'boolean'
    ? optInRequired
    : (cachedOptInRequired === false ? false : true);
  if (resolvedOptIn) return false;
  return !readGlobalPrivacyOptOut(navigatorObj);
}

export function adAttributionForCheckout({
  storage,
  cookieStr,
  dataLayer,
  navigatorObj,
  optInRequired,
  nowMs = Date.now(),
} = {}) {
  const resolvedStorage = storage === undefined ? safeLocalStorage() : storage;
  const resolvedCookieStr = cookieStr === undefined ? safeDocumentCookie() : cookieStr;
  const resolvedDataLayer = dataLayer === undefined ? safeDataLayer() : dataLayer;
  const marketingConsent = readMarketingConsent({
    storage: resolvedStorage,
    dataLayer: resolvedDataLayer,
    navigatorObj,
    optInRequired,
  });
  if (!marketingConsent) {
    return { marketing_consent: false };
  }
  const stored = readStoredAdAttribution({
    storage: resolvedStorage,
    cookieStr: resolvedCookieStr,
    nowMs,
  });
  const fbp = stored?._fbp || sanitizeValue(readCookieValue(resolvedCookieStr, '_fbp'));
  const fbc = stored?._fbc || sanitizeValue(readCookieValue(resolvedCookieStr, '_fbc'));
  const out = { marketing_consent: true };
  for (const key of AD_PARAM_KEYS) {
    if (stored?.[key]) out[key] = stored[key];
  }
  if (fbp) out.fbp = fbp;
  if (fbc) out.fbc = fbc;
  if (stored?.landing_path) out.landing_path = stored.landing_path;
  if (Number.isFinite(stored?.clicked_at_ms) && stored.clicked_at_ms > 0) {
    out.clicked_at_ms = Math.floor(stored.clicked_at_ms);
  }
  return out;
}
