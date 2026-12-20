// Pure helpers for the device sign-in approval view (SPEC-006 §6.6a,
// RFC 8628). Kept free of DOM and fetch so node --test can cover them.
import { UNLIMITED_PLAN } from '../../src/plans-data.mjs';

const VALID_CONNECT_INTENTS = new Set(['payg', 'plans', 'unlimited']);

// The gateway's user-code alphabet: no vowels (no words), no 0/O or 1/I.
export const USER_CODE_ALPHABET = 'BCDFGHJKLMNPQRSTVWXZ';
const USER_CODE_LEN = 8;

// normalizeUserCode mirrors the gateway: case-insensitive, dashes and spaces
// ignored. Returns "XXXX-XXXX", or '' when the input cannot be a code, so a
// mistyped code is caught here and never charged to the account's
// wrong-code allowance.
export function normalizeUserCode(raw) {
  let out = '';
  for (const ch of String(raw ?? '').toUpperCase()) {
    if (ch === '-' || ch === ' ') continue;
    if (!USER_CODE_ALPHABET.includes(ch)) return '';
    out += ch;
  }
  if (out.length !== USER_CODE_LEN) return '';
  return `${out.slice(0, 4)}-${out.slice(4)}`;
}

// formatCodeInput tidies what the buyer types: uppercase, the alphabet only,
// a dash after four characters.
export function formatCodeInput(raw) {
  let chars = '';
  for (const ch of String(raw ?? '').toUpperCase()) {
    if (USER_CODE_ALPHABET.includes(ch)) chars += ch;
    if (chars.length === USER_CODE_LEN) break;
  }
  return chars.length > 4 ? `${chars.slice(0, 4)}-${chars.slice(4)}` : chars;
}

// codeFromSearch reads ?code= from the verification_uri_complete link.
export function codeFromSearch(search) {
  try {
    return formatCodeInput(new URLSearchParams(search || '').get('code') || '');
  } catch {
    return '';
  }
}

// formatCountdown renders seconds left as m:ss.
export function formatCountdown(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// formatRequestedAgo describes requested_at relative to now.
export function formatRequestedAgo(requestedAt, now = Date.now()) {
  const t = Date.parse(requestedAt);
  if (!Number.isFinite(t)) return '';
  const secs = Math.max(0, Math.round((now - t) / 1000));
  if (secs < 45) return 'just now';
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins} minute${mins === 1 ? '' : 's'} ago`;
  const hours = Math.round(mins / 60);
  return `${hours} hour${hours === 1 ? '' : 's'} ago`;
}

// waitText turns Retry-After into words. The gateway does not expose
// Retry-After to cross-origin scripts, so it usually reads 0; then the
// stated fallback is used rather than a made-up number.
function waitText(retryAfter, fallback) {
  const secs = Number(retryAfter) || 0;
  if (secs <= 0) return fallback;
  const mins = Math.max(1, Math.ceil(secs / 60));
  return `${mins} minute${mins === 1 ? '' : 's'}`;
}

// deviceErrorView maps a gateway error to what the buyer should read and do.
// kind: 'code' (start over in the app), 'wait', 'keys' (fix keys first),
// 'signin', 'unavailable', 'retry'.
export function deviceErrorView({ status, code, retryAfter } = {}) {
  switch (code) {
    case 'device_code_not_found':
      return {
        kind: 'code',
        title: 'This code is wrong or has expired',
        body: 'Check the code in your app. Codes last 10 minutes and work once; if it has expired, start sign-in again in the app to get a new one.',
      };
    case 'device_code_attempts_exceeded':
      return {
        kind: 'wait',
        title: 'Too many wrong codes',
        body: `Codes are locked for this account for ${waitText(retryAfter, 'up to an hour')}. If you did not enter these codes, someone may be trying to connect to your account.`,
      };
    case 'rate_limited':
      return { kind: 'wait', title: 'Too many requests', body: `Try again in ${waitText(retryAfter, 'a minute')}.` };
    case 'device_approve_restricted_key':
      return {
        kind: 'keys',
        title: 'This browser’s key cannot approve apps',
        body: 'The key you are signed in with has a spend limit, budget, model list or trust tier set. Sign in with a key that has no limits to approve, or remove the limits in API keys.',
      };
    case 'seller_key_not_for_inference':
      return {
        kind: 'keys',
        title: 'Seller keys cannot approve apps',
        body: 'Sign in with your buyer account’s API key to approve this code.',
      };
    case 'too_many_api_keys':
      return {
        kind: 'keys',
        title: 'Your account has the most API keys it can hold',
        body: 'Revoke a key you no longer use in API keys, then approve again.',
      };
    case 'key_budgets_unavailable':
    case 'device_auth_busy':
    case 'device_auth_failed':
      return { kind: 'retry', title: 'Malibu could not finish this right now', body: 'Nothing was approved. Try again in a moment.' };
    case 'invalid_api_key':
    case 'authentication_error':
      return { kind: 'signin', title: 'Sign in again', body: 'Your Console session has ended. Sign in, then approve the code.' };
    default:
      break;
  }
  if (status === 401) {
    return { kind: 'signin', title: 'Sign in again', body: 'Your Console session has ended. Sign in, then approve the code.' };
  }
  if (status === 404) {
    return { kind: 'unavailable', title: 'Connecting apps is not available yet', body: 'Use an API key from API keys for now.' };
  }
  return { kind: 'retry', title: 'Something went wrong', body: 'Nothing was approved. Try again in a moment.' };
}

export function normalizeConnectIntent(raw) {
  const val = String(raw ?? '').trim().toLowerCase();
  return VALID_CONNECT_INTENTS.has(val) ? val : '';
}

export function intentFromSearch(search) {
  try {
    return normalizeConnectIntent(new URLSearchParams(search || '').get('intent') || '');
  } catch {
    return '';
  }
}

export function buildPostConnectCta({ clientName = 'your app', intent = '', planSummary = null } = {}) {
  const name = String(clientName || '').trim() || 'your app';
  const normalizedIntent = normalizeConnectIntent(intent);
  const summary = planSummary && !planSummary.unavailable ? planSummary : null;
  const unlimitedActive = Boolean(summary?.unlimited?.active);
  const planTier = summary?.active && summary?.subscription?.tier
    ? String(summary.subscription.tier).trim().toLowerCase()
    : '';
  const hasBalance = Number(summary?.available_credits || 0) > 0
    || Number(summary?.uncommitted_deposit_credits || 0) > 0;

  let ready = false;
  if (normalizedIntent === 'unlimited') {
    ready = unlimitedActive;
  } else if (normalizedIntent === 'plans') {
    ready = Boolean(planTier) || unlimitedActive;
  } else {
    ready = unlimitedActive || Boolean(planTier) || hasBalance;
  }

  if (ready) {
    return {
      ready: true,
      heading: `${name} is connected`,
      body: `Your account is active and ready to run requests. You can close this tab and return to ${name}.`,
      primaryAction: null,
      secondaryAction: { label: 'Open API keys', view: 'keys' },
    };
  }

  if (normalizedIntent === 'unlimited') {
    return {
      ready: false,
      heading: `${name} is connected`,
      body: `Activate the ${UNLIMITED_PLAN.name} ($${UNLIMITED_PLAN.priceUsd}/${UNLIMITED_PLAN.durationDays}d) to start coding with ${UNLIMITED_PLAN.modelName} across ${UNLIMITED_PLAN.maxConcurrentSlots} concurrent slots.`,
      primaryAction: { label: `Activate ${UNLIMITED_PLAN.name}`, view: 'balance', plan: 'unlimited' },
      secondaryAction: { label: 'Add PAYG balance instead', view: 'balance', plan: '' },
    };
  }

  if (normalizedIntent === 'plans') {
    return {
      ready: false,
      heading: `${name} is connected`,
      body: 'Choose a Starter Plan, Builder Plan, Pro Plan, or Max Plan to unlock member rates while keeping 100% of your deposit as spendable credits.',
      primaryAction: { label: 'Explore Malibu Plans', href: '/plans/' },
      secondaryAction: { label: 'Open Balance in Console', view: 'balance', plan: '' },
    };
  }

  return {
    ready: false,
    heading: `${name} is connected`,
    body: 'Add balance with Base USDC, Tron USDT, or card so your app can send paid requests right away.',
    primaryAction: { label: 'Add balance', view: 'balance', plan: '' },
    secondaryAction: { label: 'Compare Malibu Plans', href: '/plans/' },
  };
}
