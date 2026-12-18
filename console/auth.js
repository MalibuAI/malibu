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
const PRESERVED_RETURN_PARAMS = ['view', 'plan', 'topup', 'model', 'mode', 'q', 'thread', 'demo', 'embed'];
// A device sign-in code (?code=XXXX-XXXX on /console/connect) survives
// sign-in only on the connect view and only in the device-code alphabet, so
// an OAuth authorization code (also ?code=, with digits) is never carried.
const DEVICE_CODE_RE = /^[BCDFGHJKLMNPQRSTVWXZ]{4}-?[BCDFGHJKLMNPQRSTVWXZ]{4}$/;
const VALID_PLAN_IDS = new Set(['starter', 'builder', 'pro', 'max', 'unlimited']);

export function normalizePlanId(raw) {
  const id = String(raw || '').trim().toLowerCase();
  return VALID_PLAN_IDS.has(id) ? id : '';
}

export function extractPreservedReturnQuery(search = '') {
  try {
    const incoming = new URLSearchParams(search || '');
    const out = new URLSearchParams();
    for (const key of PRESERVED_RETURN_PARAMS) {
      const val = incoming.get(key);
      if (val !== null && val !== '') {
        if (key === 'plan') {
          const plan = normalizePlanId(val);
          if (plan) out.set('plan', plan);
        } else {
          out.set(key, val);
        }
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
    query = sessionStorage.getItem(RETURN_QUERY) || '';
    sessionStorage.removeItem(RETURN_QUERY);
  } catch { query = ''; }
  const params = new URLSearchParams(query);
  if (view && !params.get('view')) params.set('view', view);
  if (!params.get('plan')) {
    const pending = takePendingPlan();
    if (pending) {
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

function startOAuthSignIn(provider) {
  const normalized = normalizeProvider(provider);
  const state = crypto.randomUUID();
  try {
    sessionStorage.setItem(SIGNIN_STATE, state);
    sessionStorage.setItem(SIGNIN_PROVIDER, normalized);
    const searchParams = new URLSearchParams(location.search);
    sessionStorage.setItem(RETURN_VIEW, searchParams.get('view') || '');
    const preserved = extractPreservedReturnQuery(location.search);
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

export function startGitHubSignIn() {
  startOAuthSignIn('github');
}

export function startGoogleSignIn() {
  startOAuthSignIn('google');
}
