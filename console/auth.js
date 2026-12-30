/** GitHub OAuth entrypoint for Malibu console (gateway handoff flow). */

// OAuth must start on the gateway host: GitHub callbacks land on
// api.malibu.tech, and mp_oauth_session is scoped to that origin.
// Starting via malibu.tech/auth/* sets the cookie on the wrong domain.
export const OAUTH_ORIGIN = 'https://api.malibu.tech';

export function authCallbackUrl() {
  return `${location.origin}/console/auth/callback.html`;
}

const RETURN_VIEW = 'malibu.signin.view';
const RETURN_QUERY = 'malibu.signin.query';
const PENDING_PLAN = 'malibu.pending.plan';
const PRESERVED_RETURN_PARAMS = [
  'view', 'plan', 'topup', 'model', 'mode', 'q', 'thread', 'demo', 'embed',
  // Unlimited funnel: /console/balance/?plan=unlimited&mode=trial&billing=...
  'billing', 'payment', 'seats', 'src', 'action', 'checkout', 'go',
  // Device Auth onboarding hint: /console/connect/?code=...&intent=unlimited
  'intent',
  // Partner page: /console/partner/?apply=resell|unlimited
  'apply',
  // Referral, partner, and promo attribution preserved across sign-in
  'ref', 'partner', 'promo',
];
// A device sign-in code (?code=XXXX-XXXX on /console/connect) survives
// sign-in only on the connect view and only in the device-code alphabet, so
// an OAuth authorization code (also ?code=, with digits) is never carried.
const DEVICE_CODE_RE = /^[BCDFGHJKLMNPQRSTVWXZ]{4}-?[BCDFGHJKLMNPQRSTVWXZ]{4}$/;
const VALID_PLAN_IDS = new Set(['starter', 'builder', 'pro', 'max', 'unlimited', 'pass', 'pass_plus']);
// Mirrors RESERVED_SLUGS in src/referral-attribution.mjs (console/auth.js stays
// dependency-free so standalone data-URL ESM tests can import it directly).
const RESERVED_REF_SLUGS = new Set([
  'admin', 'api', 'app', 'affiliate', 'affiliates', 'auth', 'balance', 'billing',
  'blog', 'cdn', 'console', 'dashboard', 'docs', 'ehbp', 'help', 'host', 'keys',
  'login', 'logout', 'mail', 'malibu', 'models', 'network', 'null', 'oauth',
  'pricing', 'privacy', 'root', 'settings', 'signup', 'status', 'support',
  'team', 'terms', 'undefined', 'v1', 'wallet', 'www',
]);

export function normalizePlanId(raw) {
  const id = String(raw || '').trim().toLowerCase();
  return VALID_PLAN_IDS.has(id) ? id : '';
}

// Allowlists for the funnel params carried through sign-in. normalizeReturnParam
// trims and lowercases raw values before calling each rule; any value that does
// not match is dropped, never passed on.
const RETURN_PARAM_RULES = {
  plan: (v) => normalizePlanId(v),
  billing: (v) => (v === 'monthly' || v === 'annual' ? v : ''),
  payment: (v) => (v === 'crypto' || v === 'card' || v === 'wallet' ? v : ''),
  seats: (v) => (/^[1-9][0-9]?$/.test(v) ? v : ''),
  src: (v) => (/^[a-z0-9][a-z0-9._-]{0,47}$/.test(v) ? v : ''),
  action: (v) => (v === 'cancel-unlimited' || v === 'unlimited-overflow' ? v : ''),
  checkout: (v) => (v === 'success' || v === 'cancel' ? v : ''),
  go: (v) => (v === 'checkout' ? v : ''),
  intent: (v) => (v === 'payg' || v === 'plans' || v === 'unlimited' ? v : ''),
  apply: (v) => (v === 'resell' || v === 'unlimited' ? v : ''),
  ref: (v) => (/^[a-z0-9][a-z0-9_-]{1,30}[a-z0-9]$/.test(v) && !v.includes('--') && !v.includes('__') && !RESERVED_REF_SLUGS.has(v) ? v : ''),
  partner: (v) => (/^[a-z0-9][a-z0-9._-]{1,47}$/.test(v) ? v : ''),
  promo: (v) => (/^[a-z0-9][a-z0-9._-]{1,47}$/.test(v) ? v : ''),
};

function normalizeReturnParam(key, raw) {
  const rule = RETURN_PARAM_RULES[key];
  if (!rule) return raw;
  return rule(String(raw || '').trim().toLowerCase());
}

/**
 * Returns `raw` if it is a same-origin relative path under /console/, else ''.
 * Rejects absolute and protocol-relative URLs, backslashes, control
 * characters, `..` segments, and encoded slashes so a stored or posted return
 * path can never send the buyer off malibu.tech.
 */
export function sanitizeConsoleReturnPath(raw) {
  const path = String(raw ?? '');
  if (!path || path.length > 512) return '';
  if (!path.startsWith('/console/')) return '';
  if (path.startsWith('//') || path.includes('\\')) return '';
  if (/[\u0000-\u001f\u007f\s]/.test(path)) return '';
  if (/%(2f|5c|2e)/i.test(path)) return '';
  const pathname = path.split(/[?#]/, 1)[0];
  if (pathname.split('/').some((seg) => seg === '..' || seg === '.')) return '';
  try {
    const u = new URL(path, 'https://malibu.tech');
    if (u.origin !== 'https://malibu.tech' || !u.pathname.startsWith('/console/')) return '';
  } catch {
    return '';
  }
  return path;
}

export function extractPreservedReturnQuery(search = '') {
  try {
    const incoming = new URLSearchParams(search || '');
    const out = new URLSearchParams();
    for (const key of PRESERVED_RETURN_PARAMS) {
      const val = incoming.get(key);
      if (val !== null && val !== '') {
        const normalized = normalizeReturnParam(key, val);
        if (normalized) out.set(key, normalized);
      }
    }
    const deviceCode = String(incoming.get('code') || '').toUpperCase();
    if (incoming.get('view') === 'connect' && DEVICE_CODE_RE.test(deviceCode)) {
      out.set('code', deviceCode);
    }
    return out.toString();
  } catch {
    return '';
  }
}

const resolveStore = (s) => { try { return s || globalThis.sessionStorage || null; } catch { return null; } };

export function savePendingPlan(planId, storage) {
  const normalized = normalizePlanId(planId);
  if (!normalized) return '';
  try { resolveStore(storage)?.setItem?.(PENDING_PLAN, normalized); } catch {}
  return normalized;
}

export function takePendingPlan(storage) {
  try {
    const store = resolveStore(storage);
    const raw = store?.getItem?.(PENDING_PLAN);
    store?.removeItem?.(PENDING_PLAN);
    return normalizePlanId(raw);
  } catch { return ''; }
}

export function peekPendingPlan(storage) {
  try { return normalizePlanId(resolveStore(storage)?.getItem?.(PENDING_PLAN)); } catch { return ''; }
}

export function clearPendingPlan(storage) {
  try { resolveStore(storage)?.removeItem?.(PENDING_PLAN); } catch {}
}

// The console view the buyer signed in from, read once.
export function takeReturnView() {
  try {
    const view = sessionStorage.getItem(RETURN_VIEW);
    sessionStorage.removeItem(RETURN_VIEW);
    return view;
  } catch { return null; }
}

// Restores preserved return params (view, plan, topup, model, etc.) stored
// before OAuth sign-in, read once.
export function takeReturnParams() {
  const view = takeReturnView();
  let query = '';
  try {
    // Re-validate on the way out: storage is not trusted input.
    query = extractPreservedReturnQuery(sessionStorage.getItem(RETURN_QUERY) || '');
    sessionStorage.removeItem(RETURN_QUERY);
  } catch { query = ''; }
  const params = new URLSearchParams(query);
  if (view && !params.get('view')) params.set('view', view);
  if (!params.get('plan')) {
    const pending = takePendingPlan();
    // A top-up link is the newer choice: an earlier plan does not come back.
    if (pending && !params.get('topup')) {
      params.set('plan', pending);
      if (!params.get('view')) params.set('view', 'balance');
    }
  }
  return {
    view: params.get('view') || view || '',
    plan: normalizePlanId(params.get('plan') || ''),
    query: params.toString(),
  };
}

const SIGNIN_STATE = 'malibu.signin.state';
const SIGNIN_PROVIDER = 'malibu.signin.provider';

// True only for the sign-in this tab started, once. Without it, someone else's
// callback link could sign the buyer in to that person's account.
export function takeSignInState(state) {
  try {
    const started = sessionStorage.getItem(SIGNIN_STATE);
    sessionStorage.removeItem(SIGNIN_STATE);
    return Boolean(started) && started === state;
  } catch { return false; }
}

function normalizeProvider(raw) {
  return raw === 'google' ? 'google' : 'github';
}

export function peekSignInProvider() {
  try { return normalizeProvider(sessionStorage.getItem(SIGNIN_PROVIDER)); } catch { return 'github'; }
}

export function takeSignInProvider() {
  try {
    const raw = sessionStorage.getItem(SIGNIN_PROVIDER);
    sessionStorage.removeItem(SIGNIN_PROVIDER);
    return normalizeProvider(raw);
  } catch { return 'github'; }
}

function startOAuthSignIn(provider, search = location.search) {
  const normalized = normalizeProvider(provider);
  const state = crypto.randomUUID();
  try {
    sessionStorage.setItem(SIGNIN_STATE, state);
    sessionStorage.setItem(SIGNIN_PROVIDER, normalized);
    const searchParams = new URLSearchParams(search);
    sessionStorage.setItem(RETURN_VIEW, searchParams.get('view') || '');
    const preserved = extractPreservedReturnQuery(search);
    if (preserved) sessionStorage.setItem(RETURN_QUERY, preserved);
    else sessionStorage.removeItem(RETURN_QUERY);
    const plan = normalizePlanId(searchParams.get('plan') || '');
    if (plan) savePendingPlan(plan);
  } catch { /* the callback page explains that storage is blocked */ }
  const params = new URLSearchParams({
    return_to: `${authCallbackUrl()}?signin=${state}`,
    action: 'mint',
  });
  location.assign(`${OAUTH_ORIGIN}/auth/${normalized}/start?${params}`);
}

/** `search` replaces the page's own query when the buyer returns, e.g. from a pop-up on /passes/. */
export function startGitHubSignIn({ search } = {}) {
  startOAuthSignIn('github', search);
}

export function startGoogleSignIn() {
  startOAuthSignIn('google');
}

function emailOtpErrorMessage(status, data, fallback) {
  const code = data?.error?.code || '';
  switch (code) {
    case 'invalid_email': return 'Enter a valid email address.';
    case 'email_not_accepted': return 'Use a permanent email address.';
    case 'email_auth_rate_limited': return 'Too many attempts. Wait a bit and try again.';
    case 'email_send_failed': return 'Could not send the sign-in email. Try again.';
    case 'email_auth_disabled': return 'Email sign-in is temporarily unavailable.';
    case 'email_code_invalid': return 'That code is not right. Check your email and try again.';
    case 'email_code_expired': return 'That code expired. Request a new one.';
    case 'email_code_locked': return 'Too many wrong codes. Request a new one.';
    case 'account_inactive': return 'This account is not active.';
    case 'account_link_ambiguous': return 'Multiple accounts match this email. Sign in with your original method.';
    case 'capacity_signup_closed': return 'New sign-ups are paused briefly. Existing accounts still work.';
    case 'signup_rate_limited': return 'Too many sign-ups right now. Try again later.';
    default:
      return fallback;
  }
}

export async function startEmailOtpSignIn(email, { fetchImpl = globalThis.fetch, origin = OAUTH_ORIGIN } = {}) {
  const normalized = String(email || '').trim().toLowerCase();
  if (!normalized || !normalized.includes('@')) {
    throw new Error('Enter a valid email address.');
  }
  const res = await fetchImpl(`${origin}/v1/auth/email/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: normalized }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.challenge_id) {
    const err = new Error(emailOtpErrorMessage(res.status, data, 'Could not send sign-in code. Try again.'));
    err.code = data?.error?.code || 'email_start_failed';
    err.status = res.status;
    throw err;
  }
  return {
    challengeId: String(data.challenge_id),
    expiresIn: Number(data.expires_in) || 600,
    email: normalized,
  };
}

export async function verifyEmailOtpSignIn(
  { challengeId, email, code, ref = '', firstClickAt = '' },
  { fetchImpl = globalThis.fetch, origin = OAUTH_ORIGIN } = {},
) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanCode = String(code || '').replace(/\D+/g, '');
  if (!challengeId || !cleanEmail.includes('@') || cleanCode.length !== 6) {
    throw new Error('Enter the 6-digit code from your email.');
  }
  const payload = {
    challenge_id: String(challengeId),
    email: cleanEmail,
    code: cleanCode,
  };
  if (ref) payload.ref = String(ref);
  if (firstClickAt) payload.first_click_at = String(firstClickAt);
  const res = await fetchImpl(`${origin}/v1/auth/email/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.api_key) {
    const err = new Error(emailOtpErrorMessage(res.status, data, 'Could not verify code. Try again.'));
    err.code = data?.error?.code || 'email_verify_failed';
    err.status = res.status;
    throw err;
  }
  return data;
}
