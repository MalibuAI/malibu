export const REFERRAL_STORAGE_KEY = 'malibu.referral.attribution';
export const REFERRAL_COOKIE_NAME = 'malibu_ref';
export const REFERRAL_WINDOW_DAYS = 90;
export const REFERRAL_WINDOW_MS = REFERRAL_WINDOW_DAYS * 24 * 60 * 60 * 1000;

const REFERRAL_CODE_RE = /^[a-z0-9][a-z0-9_-]{1,30}[a-z0-9]$/;
const ATTRIBUTION_CODE_RE = /^[a-z0-9][a-z0-9._-]{1,47}$/;

const RESERVED_SLUGS = new Set([
  'admin', 'api', 'app', 'affiliate', 'affiliates', 'auth', 'balance', 'billing',
  'blog', 'cdn', 'console', 'dashboard', 'docs', 'ehbp', 'help', 'host', 'keys',
  'login', 'logout', 'mail', 'malibu', 'models', 'network', 'null', 'oauth',
  'pricing', 'privacy', 'root', 'settings', 'signup', 'status', 'support',
  'team', 'terms', 'undefined', 'v1', 'wallet', 'www',
]);

export function normalizeReferralSlug(raw) {
  const code = String(raw || '').trim().toLowerCase();
  if (!REFERRAL_CODE_RE.test(code)) return '';
  if (code.includes('--') || code.includes('__')) return '';
  if (RESERVED_SLUGS.has(code)) return '';
  return code;
}

export function normalizeAttributionCode(raw) {
  const code = String(raw || '').trim().toLowerCase();
  return ATTRIBUTION_CODE_RE.test(code) ? code : '';
}

export function extractAttributionParams(search = '') {
  try {
    const params = new URLSearchParams(String(search || ''));
    return {
      ref: normalizeReferralSlug(params.get('ref') || ''),
      partner: normalizeAttributionCode(params.get('partner') || ''),
      promo: normalizeAttributionCode(params.get('promo') || ''),
    };
  } catch {
    return { ref: '', partner: '', promo: '' };
  }
}

export function appendAttributionParams(href, search = '') {
  const raw = String(href || '');
  if (!raw) return raw;
  const { ref, partner, promo } = extractAttributionParams(search);
  if (!ref && !partner && !promo) return raw;
  const qIdx = raw.indexOf('?');
  const basePath = qIdx === -1 ? raw : raw.slice(0, qIdx);
  const params = new URLSearchParams(qIdx === -1 ? '' : raw.slice(qIdx + 1));
  if (ref && !params.has('ref')) params.set('ref', ref);
  if (partner && !params.has('partner')) params.set('partner', partner);
  if (promo && !params.has('promo')) params.set('promo', promo);
  const qs = params.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

export function extractRefFromSearch(search = '') {
  try {
    const params = new URLSearchParams(String(search || ''));
    return normalizeReferralSlug(params.get('ref') || '');
  } catch {
    return '';
  }
}

function readCookieRef(cookieStr) {
  if (!cookieStr) return null;
  const parts = String(cookieStr).split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    if (name !== REFERRAL_COOKIE_NAME) continue;
    try {
      const val = decodeURIComponent(part.slice(idx + 1).trim());
      if (val.includes('|')) {
        const [code, ts] = val.split('|');
        const clean = normalizeReferralSlug(code);
        if (clean && ts) return { code: clean, firstClickAt: ts };
      }
      const clean = normalizeReferralSlug(val);
      if (clean) return { code: clean, firstClickAt: '' };
    } catch {
      return null;
    }
  }
  return null;
}

function isFreshAttribution(rec, nowMs) {
  if (!rec || !normalizeReferralSlug(rec.code)) return false;
  if (!rec.firstClickAt) return true;
  const ts = Date.parse(rec.firstClickAt);
  if (!Number.isFinite(ts)) return false;
  return nowMs - ts <= REFERRAL_WINDOW_MS;
}

export function readStoredReferral({
  storage = typeof localStorage !== 'undefined' ? localStorage : null,
  cookieStr = typeof document !== 'undefined' ? document.cookie : '',
  nowMs = Date.now(),
} = {}) {
  try {
    const raw = storage?.getItem(REFERRAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (isFreshAttribution(parsed, nowMs)) {
        return {
          code: normalizeReferralSlug(parsed.code),
          firstClickAt: parsed.firstClickAt || '',
          landingPath: parsed.landingPath || '/',
          attributed: Boolean(parsed.attributed),
        };
      }
      storage?.removeItem?.(REFERRAL_STORAGE_KEY);
    }
  } catch {
    // ignore corrupted storage
  }
  const fromCookie = readCookieRef(cookieStr);
  if (fromCookie && isFreshAttribution(fromCookie, nowMs)) {
    return {
      code: fromCookie.code,
      firstClickAt: fromCookie.firstClickAt,
      landingPath: '/',
      attributed: false,
    };
  }
  return null;
}

export function persistFirstTouchReferral(rec, {
  storage = typeof localStorage !== 'undefined' ? localStorage : null,
  doc = typeof document !== 'undefined' ? document : null,
  isHTTPS = typeof location !== 'undefined' ? location.protocol === 'https:' : true,
} = {}) {
  const payload = {
    code: normalizeReferralSlug(rec.code),
    firstClickAt: rec.firstClickAt,
    landingPath: rec.landingPath || '/',
    attributed: Boolean(rec.attributed),
  };
  if (!payload.code) return null;
  try {
    storage?.setItem(REFERRAL_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
  try {
    if (doc && typeof doc.cookie === 'string') {
      const val = encodeURIComponent(`${payload.code}|${payload.firstClickAt}`);
      const maxAge = REFERRAL_WINDOW_DAYS * 86400;
      doc.cookie = `${REFERRAL_COOKIE_NAME}=${val}; max-age=${maxAge}; path=/; SameSite=Lax${isHTTPS ? '; Secure' : ''}`;
    }
  } catch {
    // ignore cookie errors
  }
  return payload;
}

/**
 * Referral code to send as `referral_code` on Unlimited checkout: the fresh
 * first-touch code (90-day window) or '' when there is none, so a
 * malibu.tech/unlimited/?ref=<code> link stays attributed through checkout.
 */
export function referralCodeForCheckout(opts = {}) {
  const rec = readStoredReferral(opts);
  return rec && rec.code ? rec.code : '';
}

export function markReferralAttributed(opts = {}) {
  const existing = readStoredReferral(opts);
  if (!existing) return null;
  return persistFirstTouchReferral({ ...existing, attributed: true }, opts);
}

export function captureFirstTouchReferral({
  search = typeof location !== 'undefined' ? location.search : '',
  pathname = typeof location !== 'undefined' ? location.pathname : '/',
  nowMs = Date.now(),
  storage = typeof localStorage !== 'undefined' ? localStorage : null,
  doc = typeof document !== 'undefined' ? document : null,
  fetchFn = typeof fetch === 'function' ? fetch : null,
} = {}) {
  const incomingCode = extractRefFromSearch(search);
  const existing = readStoredReferral({ storage, cookieStr: doc?.cookie || '', nowMs });
  // Strict 90-day first-touch attribution: keep an active earlier referral intact.
  if (existing) return existing;
  if (!incomingCode) return null;

  const firstClickAt = new Date(nowMs).toISOString();
  const saved = persistFirstTouchReferral(
    { code: incomingCode, firstClickAt, landingPath: pathname || '/', attributed: false },
    { storage, doc },
  );
  if (saved && fetchFn) {
    try {
      Promise.resolve(
        fetchFn('/api/mp/v1/affiliate/click', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: incomingCode }),
          keepalive: true,
        }),
      ).catch(() => {});
    } catch {
      // non-fatal best-effort click ping
    }
  }
  return saved;
}
