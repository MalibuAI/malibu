import { modelDisplayName } from '../j/network-routability.mjs';
import { buildBaseDepositIntentPayload, buildBaseDepositTxFields } from './views/balance-helpers.mjs';
import { canonicalCatalogId, isTeeModelId } from '../src/models-data.mjs';
import { CANONICAL_SNIPPET_MODELS } from './keys-snippets.mjs';
import {
  createThinkingContentFilter,
  sanitizeStoredThread,
  sanitizeStoredThreads,
  shouldFilterThinkingContent,
  withQwenNoThinkDirective,
} from '../j/thinking-filter.mjs';
import {
  gatewayErrorCode,
  isInvalidLocalCredential,
  publicCredentialErrorMessage,
  shouldClearInvalidKeyAfterUsageFailure,
} from './credential-state.mjs';
import {
  captureFirstTouchReferral,
  markReferralAttributed,
  readStoredReferral,
  referralCodeForCheckout,
} from '../src/referral-attribution.mjs';
import { adAttributionForCheckout, ensureMarketingConsentRegion } from '../src/ad-attribution.mjs';
import { mediaModelsAuthHeaders } from './catalog-helpers.mjs';
import { extractPaidAlternative } from './free-access-helpers.mjs';
import { createSharedFetch, sessionCacheKey } from './shared-fetch.mjs';
import { loadRateCard } from '../src/rate-card-source.mjs';
import { loadDisplayRateCard } from '../src/member-display-prices.mjs';
import {
  DEMO_MAX_REPLY_TOKENS,
  DEFAULT_REPLY_TOKENS,
  MAX_REPLY_TOKENS,
  resolveEffectiveReplyTokens,
} from './chat-reply-helpers.mjs';

export { DEMO_MAX_REPLY_TOKENS, DEFAULT_REPLY_TOKENS, MAX_REPLY_TOKENS };

const BASE = '/api/mp';
const sharedFetch = createSharedFetch();
const KEY_STORAGE = 'malibu.mp.key';
const DEMO_STORAGE = 'malibu.demo.token';
const THREADS_STORAGE = 'malibu.threads';
const SETTINGS_STORAGE = 'malibu.settings';
const MAX_THREADS = 40;

const DEFAULT_SETTINGS = {
  defaultModel: '',
  maxTokens: DEFAULT_REPLY_TOKENS,
  alertThresholds: [50, 80, 100],
  softSpendLimitUsd: null,
  lastAlertPct: 0,
  chatMode: 'chat',
  agentAutoApprove: false,
  mcpServerUrl: '',
  modelPolicy: 'all',
  allowedModels: [],
  blockedModels: [],
  threadSyncEnabled: false,
};

function clampReplyTokens(value) {
  return resolveEffectiveReplyTokens({ requested: value, isDemo: false });
}

export function loadKey() {
  try { return localStorage.getItem(KEY_STORAGE) || ''; } catch { return ''; }
}

export function saveKey(key) {
  try {
    // An account deletion ticket belongs to the account it was issued for:
    // drop it whenever the key changes or the user signs out.
    try {
      sessionStorage.removeItem('malibu.account.delete_ticket');
      sessionStorage.removeItem('malibu.account.delete_state');
      sessionStorage.removeItem('malibu.account.delete_error');
      sessionStorage.removeItem('malibu.account.deleted');
      // malibu.earn.*: left behind by the retired seller sign-in.
      for (const k of Object.keys(sessionStorage)) if (/^malibu\.(?:survey|earn)\./.test(k)) sessionStorage.removeItem(k);
    } catch { /* noop */ }
    localStorage.removeItem('malibu.auth.wallet');
    if (key) {
      localStorage.setItem(KEY_STORAGE, key);
      return localStorage.getItem(KEY_STORAGE) === key;
    }
    localStorage.removeItem(KEY_STORAGE);
    return !localStorage.getItem(KEY_STORAGE);
  } catch {
    return false;
  }
}

export function loadDemoToken() {
  try { return sessionStorage.getItem(DEMO_STORAGE) || ''; } catch { return ''; }
}

export const SESSION_CHANGED_EVENT = 'malibu:session-changed';

// The header chip and sidebar read authMode() when they paint. A demo session
// is usually created after that first paint, so tell them to repaint.
function announceSessionChange() {
  try { window.dispatchEvent(new CustomEvent(SESSION_CHANGED_EVENT, { detail: { mode: authMode() } })); } catch { /* no window */ }
}

export function saveDemoToken(token) {
  let ok = false;
  try {
    if (token) {
      sessionStorage.setItem(DEMO_STORAGE, token);
      ok = sessionStorage.getItem(DEMO_STORAGE) === token;
    } else {
      sessionStorage.removeItem(DEMO_STORAGE);
      ok = !sessionStorage.getItem(DEMO_STORAGE);
    }
  } catch {
    return false;
  }
  announceSessionChange();
  return ok;
}

export function authMode() {
  if (loadKey()) return 'key';
  if (loadDemoToken()) return 'demo';
  return 'anonymous';
}

function authHeaders({ useDemo = false } = {}) {
  const key = useDemo ? '' : loadKey();
  if (key) return { Authorization: `Bearer ${key}` };
  const demo = loadDemoToken();
  if (demo) return { 'X-Demo-Token': demo };
  return {};
}

let demoMintPromise = null;

export async function ensureDemoToken({ force = false } = {}) {
  if (!force && loadKey()) return null;
  const existing = loadDemoToken();
  if (existing) return existing;
  if (!demoMintPromise) {
    demoMintPromise = fetch(`${BASE}/auth/demo-session`, { method: 'POST' })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j?.error?.message || `demo ${r.status}`);
        const token = j.demo_token;
        if (!token) throw new Error('demo token missing');
        saveDemoToken(token);
        return token;
      })
      .catch((e) => {
        demoMintPromise = null;
        throw e;
      });
  }
  return demoMintPromise;
}

export async function getStatus() {
  const r = await fetch(`${BASE}/v1/status`, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error(`status ${r.status}`);
  return r.json();
}

/**
 * GET /v1/models for the image and video studios. Demo and wallet sessions
 * discover models anonymously because the gateway leaves routed media
 * models out of their listing (see mediaModelsAuthHeaders).
 */
export async function listMediaModels() {
  const r = await fetch(`${BASE}/v1/models`, {
    headers: { Accept: 'application/json', ...mediaModelsAuthHeaders(loadKey()) },
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not load models.');
  return j;
}

export async function listModels() {
  // A demo session that is still being created would make this call go out
  // without a token and then again with one; wait for it instead.
  if (!loadKey() && !loadDemoToken() && demoMintPromise) await demoMintPromise.catch(() => null);
  const headers = { Accept: 'application/json', ...authHeaders() };
  return sharedFetch(`models ${sessionCacheKey(headers.Authorization || headers['X-Demo-Token'] || '')}`, async () => {
    let r = await fetch(`${BASE}/v1/models`, { headers });
    // A demo session can expire, or stop working when another tab starts one.
    // Load the public list instead of a new session: tabs share one session
    // cookie, so each new session would break the other tab's.
    if (r.status === 401 && headers['X-Demo-Token']) {
      r = await fetch(`${BASE}/v1/models`, { headers: { Accept: 'application/json' } });
    }
    const j = await readJSON(r);
    if (!r.ok) throwGatewayError(r, j, 'Could not load models.');
    return j;
  });
}

/**
 * The public model list, without the visitor's session. A demo session only
 * lists the models it can call, which is too few for the Frontier chart.
 */
export async function listPublicModels() {
  return sharedFetch('models public', async () => {
    const r = await fetch(`${BASE}/v1/models`, { headers: { Accept: 'application/json' }, credentials: 'omit' });
    if (!r.ok) throw new Error(`models ${r.status}`);
    return r.json();
  });
}

/**
 * Sends a minimal 1-token-prompt smoke request using the active device API key.
 * Returns structured status without throwing on 402/401/5xx so Console Keys
 * can render inline activation feedback and Malibu Plans upgrade links.
 */
export async function testApiKey({ model = CANONICAL_SNIPPET_MODELS.smokeTest, signal } = {}) {
  const started = performance.now();
  const [modelsResp, usageResp, smokeResp] = await Promise.all([
    fetch(`${BASE}/v1/models`, { headers: { Accept: 'application/json', ...authHeaders() }, signal }).catch(() => null),
    fetch(`${BASE}/v1/usage?window=today`, { headers: { Accept: 'application/json', ...authHeaders() }, signal }).catch(() => null),
    fetch(`${BASE}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...authHeaders(),
      },
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'Reply with ok.' }],
        max_tokens: 1,
        stream: false,
      }),
      signal,
    }),
  ]);
  const [modelsJson, usageJson, j] = await Promise.all([
    modelsResp?.ok ? readJSON(modelsResp) : Promise.resolve(null),
    usageResp?.ok ? readJSON(usageResp) : Promise.resolve(null),
    readJSON(smokeResp),
  ]);
  const latencyMs = Math.round(performance.now() - started);
  const code = gatewayErrorCode(j);
  const message = smokeResp.ok
    ? ''
    : publicCredentialErrorMessage(smokeResp.status, j, `Request failed with HTTP ${smokeResp.status}.`);
  const modelCount = Array.isArray(modelsJson?.data) ? modelsJson.data.length : 0;
  const plan = usageJson ? inferPlan(usageJson) : null;
  const q = usageJson?.quota || {};
  const rawLimit = Number(q.daily_tokens_limit);
  const rawUsed = Number(q.daily_tokens_used);
  const rawReserved = Number(q.daily_tokens_reserved);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : 0;
  const used = Number.isFinite(rawUsed) && rawUsed > 0 ? rawUsed : 0;
  const reserved = Number.isFinite(rawReserved) && rawReserved > 0 ? rawReserved : 0;
  const quotaLabel = limit > 0
    ? `${formatTokenCount(Math.max(0, limit - used - reserved))} / ${formatTokenCount(limit)} daily`
    : '';

  return {
    ok: smokeResp.ok,
    status: smokeResp.status,
    latencyMs,
    model: j?.model || model,
    code,
    message,
    usage: j?.usage || null,
    modelCount,
    planLabel: plan?.label || '',
    quotaLabel,
  };
}

async function readJSON(r) {
  return r.json().catch(() => ({}));
}

function throwGatewayError(r, payload, fallback) {
  const err = new Error(publicCredentialErrorMessage(r.status, payload, fallback));
  err.status = r.status;
  err.body = payload;
  err.code = gatewayErrorCode(payload);
  throw err;
}

export { isInvalidLocalCredential, shouldClearInvalidKeyAfterUsageFailure };

export async function getUsage(window = 'today') {
  const qs = window ? `?window=${encodeURIComponent(window)}` : '';
  const r = await fetch(`${BASE}/v1/usage${qs}`, {
    headers: { Accept: 'application/json', ...authHeaders() },
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not load usage.');
  return j;
}

// SPEC-006 §5.5.2 (R034): Paginated request inspector across fleet, routed/TEE,
// and image/video jobs. Returns metadata only.
export async function getActivity({ window = '24h', status = 'all', model = '', keyId = '', limit = 25, cursor = '' } = {}) {
  const params = new URLSearchParams();
  if (window) params.set('window', window);
  if (status) params.set('status', status);
  if (model) params.set('model', model);
  if (keyId) params.set('key_id', keyId);
  if (limit != null) params.set('limit', String(limit));
  if (cursor) params.set('cursor', cursor);
  const qs = params.toString();
  const r = await fetch(`${BASE}/v1/activity${qs ? `?${qs}` : ''}`, {
    headers: { Accept: 'application/json', ...authHeaders() },
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not load request activity.');
  return j;
}

// First-party Support Tickets & Chat (/v1/tickets*).
export async function listTickets({ status = '' } = {}) {
  const qs = status ? `?status=${encodeURIComponent(status)}` : '';
  const r = await fetch(`${BASE}/v1/tickets${qs}`, {
    headers: { Accept: 'application/json', ...authHeaders() },
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not load support tickets.');
  return j;
}

export async function getTicket(ticketId) {
  const r = await fetch(`${BASE}/v1/tickets/${encodeURIComponent(ticketId)}`, {
    headers: { Accept: 'application/json', ...authHeaders() },
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not load ticket.');
  return j;
}

export async function createTicket({ channel = 'console_ticket', category = 'general', subject = '', message = '', request_id = '', source_page = '/console/tickets/' } = {}) {
  const r = await fetch(`${BASE}/v1/tickets`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ channel, category, subject, message, request_id, source_page }),
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not create ticket.');
  return j;
}

export async function postTicketMessage(ticketId, message) {
  const r = await fetch(`${BASE}/v1/tickets/${encodeURIComponent(ticketId)}/messages`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ message }),
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not send reply.');
  return j;
}

export async function closeTicket(ticketId) {
  const r = await fetch(`${BASE}/v1/tickets/${encodeURIComponent(ticketId)}/close`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({}),
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not close ticket.');
  return j;
}

export async function claimVisitorTicket(ticketId, visitorToken) {
  const r = await fetch(`${BASE}/v1/tickets/claim`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'X-Support-Visitor-Token': visitorToken,
      ...authHeaders(),
    },
    body: JSON.stringify({ ticket_id: ticketId }),
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not link chat to your account.');
  return j;
}

// The product survey is served by this site (/api/survey), not the gateway.
async function surveyRequest(init = {}, apiKey = loadKey()) {
  const r = await fetch('/api/survey', { ...init, headers: { Accept: 'application/json', ...init.headers, Authorization: `Bearer ${apiKey}` } });
  const j = await r.json().catch(() => null);
  if (r.ok && j) return j;
  throw Object.assign(new Error(j?.error?.message || 'Something went wrong. Please try again.'), { code: j?.error?.code || '' });
}

export const getSurveyStatus = () => surveyRequest();

export const deleteSurveyAnswers = (apiKey) => surveyRequest({ method: 'DELETE' }, apiKey);

export const submitSurvey = (body) => surveyRequest({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export async function getBalance() {
  const r = await fetch(`${BASE}/v1/balance`, {
    headers: { Accept: 'application/json', ...authHeaders() },
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not load the balance.');
  return j;
}

export async function getStake() {
  const r = await fetch(`${BASE}/v1/stake`, {
    headers: { Accept: 'application/json', ...authHeaders() },
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not load stake allowance.');
  return j;
}

export async function getPlansCatalog() {
  const r = await fetch(`${BASE}/v1/plans/catalog`, {
    headers: { Accept: 'application/json' },
  });
  if (r.status === 404) return { unavailable: true };
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not load pricing catalog.');
  return j;
}

export async function getMyPlan() {
  const r = await fetch(`${BASE}/v1/plans/me`, {
    headers: { Accept: 'application/json', ...authHeaders() },
  });
  if (r.status === 404) return { unavailable: true };
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not load tier status.');
  return j;
}

export async function subscribePlan(tier, options = {}) {
  const opts = typeof options === 'boolean' ? { autoRenew: options } : (options || {});
  const autoRenew = opts.autoRenew ?? true;
  const idempotencyKey = opts.idempotencyKey ? String(opts.idempotencyKey).trim() : '';
  const r = await fetch(`${BASE}/v1/plans/subscribe`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...authHeaders(),
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: JSON.stringify({ tier, auto_renew: Boolean(autoRenew), ...(opts.agents > 0 ? { agents: opts.agents } : {}) }),
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not activate plan.');
  return j;
}

export async function cancelPlanAutoRenew() {
  const r = await fetch(`${BASE}/v1/plans/cancel`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({}),
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not update plan auto-renew.');
  return j;
}

// Unlimited Plan card subscriptions (Stripe). Console calls these only while
// features.cardSubscriptionEnabled is on in src/unlimited-config.mjs.
async function postUnlimited(path, body, fallbackMessage, idempotencyKey = '') {
  const key = idempotencyKey ? String(idempotencyKey).trim() : '';
  const r = await fetch(`${BASE}/v1/plans/unlimited/${path}`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...authHeaders(),
      ...(key ? { 'Idempotency-Key': key } : {}),
    },
    body: JSON.stringify(body || {}),
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, fallbackMessage);
  return j;
}

/**
 * mode: 'trial' | 'monthly' | 'annual'. Returns { checkout_url, session_id, mode, seats }.
 * successUrl / cancelUrl must be https://malibu.tech/... (the API refuses any
 * other origin); omit them to get the API's /console/balance/ defaults.
 */
export function createUnlimitedCheckout({ mode, seats = 1, src = '', promoCode = '', successUrl = '', cancelUrl = '', idempotencyKey = '' }) {
  const referralCode = referralCodeForCheckout();
  return ensureMarketingConsentRegion().then(() => {
    const attribution = adAttributionForCheckout();
    return postUnlimited('checkout', {
      mode,
      seats: Number(seats) || 1,
      ...(src ? { src } : {}),
      ...(promoCode ? { promo_code: promoCode } : {}),
      ...(referralCode ? { referral_code: referralCode } : {}),
      ...(attribution ? { attribution } : {}),
      ...(successUrl ? { success_url: successUrl } : {}),
      ...(cancelUrl ? { cancel_url: cancelUrl } : {}),
    }, 'Could not start Unlimited Plan checkout.', idempotencyKey);
  });
}

/** Sets cancel_at_period_end; returns the GET /v1/plans/me body. */
export function cancelUnlimitedSubscription() {
  return postUnlimited('cancel', {}, 'Could not cancel the Unlimited Plan.');
}

/** Clears cancel_at_period_end so the plan renews again; same response as cancel. */
export function resumeUnlimitedSubscription() {
  return postUnlimited('resume', {}, 'Could not turn renewal back on.');
}

/**
 * Seat change. More seats: charged prorated now, applied once paid. Fewer
 * seats: from the next renewal. Returns { seats_status, plans }.
 */
export function updateUnlimitedSeats(seats, { idempotencyKey = '' } = {}) {
  return postUnlimited('seats', { seats: Number(seats) }, 'Could not change Unlimited Plan seats.', idempotencyKey);
}

/** Returns { portal_url } for the Stripe Billing Portal. */
export function createUnlimitedPortalSession({ returnUrl = '' } = {}) {
  return postUnlimited('portal', returnUrl ? { return_url: returnUrl } : {}, 'Could not open the billing portal.');
}

// Malibu Pass ($4.99) & Malibu Pass Plus ($9.99) monthly card subscriptions.
async function callPassApi(path, { method = 'POST', body = undefined, headers = {}, fallbackMessage = 'Pass request failed.' } = {}) {
  const init = {
    method,
    headers: {
      Accept: 'application/json',
      ...(method === 'POST' || method === 'PUT' ? { 'Content-Type': 'application/json' } : {}),
      ...authHeaders(),
      ...headers,
    },
  };
  if (method === 'POST' || method === 'PUT') {
    init.body = JSON.stringify(body ?? {});
  }
  const r = await fetch(`${BASE}/v1/plans/pass/${path}`, init);
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, fallbackMessage);
  return j;
}

/** Returns PassStatus for the signed-in account. */
export function getPassStatus() {
  return callPassApi('status', { method: 'GET', fallbackMessage: 'Could not load Malibu Pass status.' });
}

/**
 * Starts Stripe checkout for tier: 'pass' | 'pass_plus'.
 * Sends invite code via X-Malibu-Invite-Code header and JSON body for gateway
 * and coordinator compatibility.
 */
export function createPassCheckout({ tier, inviteCode = '', successUrl = '', cancelUrl = '', idempotencyKey = '' } = {}) {
  const cleanInvite = String(inviteCode || '').trim();
  const cleanIdem = String(idempotencyKey || '').trim();
  return callPassApi('checkout', {
    method: 'POST',
    headers: {
      ...(cleanInvite ? { 'X-Malibu-Invite-Code': cleanInvite } : {}),
      ...(cleanIdem ? { 'Idempotency-Key': cleanIdem } : {}),
    },
    body: {
      tier: String(tier || '').trim().toLowerCase(),
      ...(cleanInvite ? { invite_code: cleanInvite } : {}),
      ...(successUrl ? { success_url: successUrl } : {}),
      ...(cancelUrl ? { cancel_url: cancelUrl } : {}),
    },
    fallbackMessage: 'Could not start Malibu Pass checkout.',
  });
}

/** Opt-in PAYG overflow toggle (default OFF). Sends { enabled: true/false }. */
export function setPassPaygFallback(enabled) {
  return callPassApi('payg-fallback', {
    method: 'POST',
    body: { enabled: Boolean(enabled) },
    fallbackMessage: 'Could not update PAYG overflow setting.',
  });
}

/** Sets cancel_at_period_end on the active Pass subscription. */
export function cancelPassSubscription() {
  return callPassApi('cancel', {
    method: 'POST',
    body: {},
    fallbackMessage: 'Could not cancel Malibu Pass.',
  });
}

/** The account's place in the Pass waitlist. An API that predates the route answers 405. */
export function getPassWaitlist() {
  return callPassApi('waitlist', { method: 'GET', fallbackMessage: 'Could not load your place in the waitlist.' });
}

/** Joins the Round 2 waitlist for tier: 'pass' | 'pass_plus'. */
export function joinPassWaitlist({ tier, email = '' } = {}) {
  const cleanEmail = String(email || '').trim();
  return callPassApi('waitlist', {
    method: 'POST',
    body: {
      tier: String(tier || '').trim().toLowerCase(),
      ...(cleanEmail ? { email: cleanEmail } : {}),
    },
    fallbackMessage: 'Could not join the Malibu Pass waitlist.',
  });
}

/**
 * Unlimited busy behavior (what a covered request does when every slot is
 * busy). Returns { busy_behavior: 'wait' | 'fail_fast' | 'payg_overflow',
 * slow_lane_overflow }. An API that predates the route answers 405.
 */
export async function getUnlimitedBusyBehavior() {
  const r = await fetch(`${BASE}/v1/plans/unlimited/busy-behavior`, {
    headers: { Accept: 'application/json', ...authHeaders() },
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not load the busy behavior.');
  return j;
}

/** body: { busy_behavior, slow_lane_overflow? } (slow_lane_overflow only with payg_overflow). */
export async function updateUnlimitedBusyBehavior(body) {
  const r = await fetch(`${BASE}/v1/plans/unlimited/busy-behavior`, {
    method: 'PUT',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(body || {}),
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not save the busy behavior.');
  return j;
}

export async function createPrepaidAccount() {
  const ref = readStoredReferral();
  const opts = {
    method: 'POST',
    headers: { Accept: 'application/json', ...(ref ? { 'Content-Type': 'application/json' } : {}) },
    ...(ref ? { body: JSON.stringify({ ref: ref.code, first_click_at: ref.firstClickAt }) } : {}),
  };
  const r = await fetch(`${BASE}/v1/balance/account`, opts);
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, typeof j.error === 'string' ? { error: { message: j.error } } : j, 'Could not create prepaid account.');
  if (ref) markReferralAttributed();
  return j;
}

/** Without a payment, returns the payment terms. With one, returns the new balance. */
export async function topUpBalance(amount, payment) {
  const r = await fetch(`${BASE}/v1/balance/topup?amount=${encodeURIComponent(amount)}`, {
    method: 'POST',
    headers: { Accept: 'application/json', ...authHeaders(), ...(payment && { 'PAYMENT-SIGNATURE': payment }) },
  });
  const j = await readJSON(r);
  if (!payment && r.status === 402 && j.accepts?.length) return j;
  if (!r.ok) throwGatewayError(r, typeof j.error === 'string' ? { error: { message: j.error } } : j, 'The payment failed.');
  return j;
}

export async function createDepositIntent({ rail = 'base_usdc', mode = 'address', senderAddress = '', amount = '10', omitAmount = false, senderSignature = '', tsUtc = 0 } = {}) {
  const normalizedRail = String(rail || 'base_usdc').trim().toLowerCase();
  const payload = normalizedRail === 'tron_trc20'
    ? { rail: 'tron_trc20' }
    : buildBaseDepositIntentPayload({ rail: normalizedRail, mode, senderAddress, amount, omitAmount, senderSignature, tsUtc });
  const r = await fetch(`${BASE}/v1/balance/deposit-intent`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(payload),
  });
  const j = await readJSON(r);
  if (!r.ok) {
    throwGatewayError(
      r,
      j,
      normalizedRail === 'tron_trc20' ? 'Could not prepare Tron USDT deposit.' : 'Could not prepare Base USDC deposit.',
    );
  }
  return j;
}

export async function submitDepositTx({ rail = '', intentId = '', txHash, signature = '', tsUtc = 0 }) {
  const normalizedRail = String(rail || '').trim().toLowerCase();
  const r = await fetch(`${BASE}/v1/balance/deposit-tx`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({
      ...(normalizedRail ? { rail: normalizedRail } : {}),
      ...buildBaseDepositTxFields({ intentId, txHash, signature, tsUtc }),
    }),
  });
  const j = await readJSON(r);
  if (!r.ok && r.status !== 202) {
    throwGatewayError(
      r,
      j,
      normalizedRail === 'tron_trc20' ? 'Could not verify Tron USDT deposit.' : 'Could not verify Base USDC deposit.',
    );
  }
  return { ...j, pending: r.status === 202 };
}

// SPEC-052-R008: Opt-in Stripe card top-up and auto-recharge.
export async function createStripeCheckout({ amountUsd, savePaymentMethod = false, promoCode = '', idempotencyKey = '' }) {
  const key = String(idempotencyKey || '').trim();
  const cleanPromo = String(promoCode || '').trim().toUpperCase();
  const r = await fetch(`${BASE}/v1/balance/stripe/checkout`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...authHeaders(),
      ...(key ? { 'Idempotency-Key': key } : {}),
    },
    body: JSON.stringify({
      amount_usd: Number(amountUsd),
      save_payment_method: Boolean(savePaymentMethod),
      ...(cleanPromo ? { promo_code: cleanPromo } : {}),
    }),
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not start Stripe Checkout.');
  return j;
}

/**
 * Stripe Checkout for one 30-day Unlimited period, paid once by Alipay or
 * WeChat Pay. The server sets the price from the seats. wallet: 'alipay' | 'wechat_pay'.
 */
export async function createUnlimitedWalletCheckout({ wallet, seats = 1, idempotencyKey = '' } = {}) {
  const key = String(idempotencyKey || '').trim();
  const r = await fetch(`${BASE}/v1/balance/stripe/checkout`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...authHeaders(),
      ...(key ? { 'Idempotency-Key': key } : {}),
    },
    body: JSON.stringify({ plan: 'unlimited', wallet, seats }),
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not start checkout.');
  return j;
}

// Promo codes (Phase 1 Unlimited Stripe coupons + Phase 2 PAYG bonus credits).
export async function validatePromoCode({
  code,
  appliesTo = 'unlimited',
  mode = '',
  seats = 1,
  rail = '',
  amountUsd = '',
  amountCredits = null,
} = {}) {
  const body = {
    code: String(code || '').trim().toUpperCase(),
    applies_to: appliesTo,
  };
  if (appliesTo === 'unlimited') {
    if (mode) body.mode = mode;
    body.seats = Number(seats) || 1;
  } else {
    if (rail) body.rail = rail;
    if (amountCredits != null && Number.isFinite(Number(amountCredits)) && Number(amountCredits) > 0) {
      body.amount_credits = Math.floor(Number(amountCredits));
    } else if (String(amountUsd || '').trim() !== '') {
      body.amount_usd = String(amountUsd).trim();
    }
  }
  const r = await fetch(`${BASE}/v1/promos/validate`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(body),
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not validate promo code.');
  return j;
}

export async function claimCryptoPromo({ code, rail }) {
  const r = await fetch(`${BASE}/v1/promos/claim`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({
      code: String(code || '').trim().toUpperCase(),
      rail: String(rail || '').trim().toLowerCase(),
    }),
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not activate promo code.');
  return j;
}

export async function getActivePromos() {
  const r = await fetch(`${BASE}/v1/promos/active`, {
    headers: { Accept: 'application/json', ...authHeaders() },
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not load active promos.');
  return j;
}

export async function cancelCryptoPromoClaim(claimId) {
  const r = await fetch(`${BASE}/v1/promos/claim/${encodeURIComponent(String(claimId || '').trim())}`, {
    method: 'DELETE',
    headers: { Accept: 'application/json', ...authHeaders() },
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not cancel promo claim.');
  return j;
}

export async function getAutoRecharge() {
  const r = await fetch(`${BASE}/v1/balance/auto-recharge`, {
    headers: { Accept: 'application/json', ...authHeaders() },
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not load auto-recharge settings.');
  return j;
}

export async function updateAutoRecharge(patch) {
  const r = await fetch(`${BASE}/v1/balance/auto-recharge`, {
    method: 'PATCH',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(patch),
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not update auto-recharge settings.');
  return j;
}

export async function getPayoutSummary() {
  const r = await fetch(`${BASE}/v1/payout/summary`, {
    headers: { Accept: 'application/json', ...authHeaders() },
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not load payout eligibility.');
  return j;
}

export async function createPayoutWalletChallenge(wallet) {
  const r = await fetch(`${BASE}/v1/payout/wallet-challenge`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ wallet }),
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not create wallet binding challenge.');
  return j;
}

export async function bindPayoutWallet({ wallet, chain = 'base-mainnet', nonce, tsUtc, signature }) {
  const r = await fetch(`${BASE}/v1/payout/wallet`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ wallet, chain, nonce, ts_utc: tsUtc, signature }),
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not bind Base payout wallet.');
  return j;
}

export async function requestUSDCWithdrawal(amount = '') {
  const r = await fetch(`${BASE}/v1/payout/withdraw`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(amount ? { amount: String(amount) } : {}),
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not submit Base USDC withdrawal.');
  return j;
}

export async function getAffiliateDashboard() {
  const r = await fetch(`${BASE}/v1/affiliate/me`, {
    headers: { Accept: 'application/json', ...authHeaders() },
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not load affiliate dashboard.');
  return j;
}

/** Gifts for buyers who joined through an affiliate link. Null where the API has none. */
export async function getBuyerGifts() {
  const r = await fetch(`${BASE}/v1/affiliate/gifts`, {
    headers: { Accept: 'application/json', ...authHeaders() },
  });
  if (r.status === 404) return null;
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not load your gifts.');
  return j;
}

export async function claimAffiliateVanityCode(code) {
  const r = await fetch(`${BASE}/v1/affiliate/claim-code`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ code }),
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not claim vanity link.');
  return j;
}

export async function convertAffiliateToCredit(amount = '') {
  const r = await fetch(`${BASE}/v1/affiliate/convert-to-credit`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(amount ? { amount: String(amount) } : {}),
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not convert affiliate balance.');
  return j;
}

export async function getAffiliateProgramMe() {
  const r = await fetch(`${BASE}/v1/affiliate/program/me`, {
    headers: { Accept: 'application/json', ...authHeaders() },
  });
  if (r.status === 404) return null;
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not load affiliate program profile.');
  return j;
}

/** The account's program applications and whether new ones are open. */
export async function getPartnerProgram() {
  const r = await fetch(`${BASE}/v1/affiliate/program/application`, {
    headers: { Accept: 'application/json', ...authHeaders() },
  });
  if (r.status === 404) return { open: false, terms_version: '', applications: [] };
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not load your program status.');
  return j;
}

export async function submitPartnerApplication(application) {
  const r = await fetch(`${BASE}/v1/affiliate/program/application`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(application),
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not send your application.');
  return j;
}

export async function getAffiliateProgramSummary() {
  const r = await fetch(`${BASE}/v1/affiliate/program/summary`, {
    headers: { Accept: 'application/json', ...authHeaders() },
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not load affiliate program summary.');
  return j;
}

export async function getAffiliateProgramStatements(month = '') {
  const m = String(month || '').trim();
  const qs = m ? `?month=${encodeURIComponent(m)}` : '';
  const r = await fetch(`${BASE}/v1/affiliate/program/statements${qs}`, {
    headers: { Accept: 'application/json', ...authHeaders() },
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not load affiliate program statements.');
  return j;
}

export async function getAffiliateProgramTimeseries({ granularity = 'day', days = 30 } = {}) {
  const g = granularity === 'week' ? 'week' : 'day';
  const d = Math.max(1, Math.min(365, Number.isFinite(Number(days)) ? Math.round(Number(days)) : 30));
  const qs = `?granularity=${encodeURIComponent(g)}&days=${encodeURIComponent(d)}`;
  const r = await fetch(`${BASE}/v1/affiliate/program/timeseries${qs}`, {
    headers: { Accept: 'application/json', ...authHeaders() },
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not load affiliate program activity.');
  return j;
}

export async function syncStoredReferralIfNeeded(source = 'console_sync') {
  captureFirstTouchReferral();
  if (!loadKey()) return null;
  const ref = readStoredReferral();
  if (!ref || ref.attributed) return null;
  const cleanSource = typeof source === 'string' && source.trim() ? source.trim() : 'console_sync';
  try {
    const r = await fetch(`${BASE}/v1/affiliate/attribute`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({
        code: ref.code,
        first_click_at: ref.firstClickAt,
        source: cleanSource,
      }),
    });
    if (r.ok || r.status === 403 || r.status === 404) {
      markReferralAttributed();
    }
    return r.ok ? r.json().catch(() => null) : null;
  } catch {
    return null;
  }
}

export async function getRateCard() {
  return sharedFetch('rate-card', async () => {
    return loadRateCard(async (url) => {
      const r = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error(`rate-card ${r.status}`);
      return r.json();
    }, BASE);
  });
}

// getDisplayRateCard is the rate card for shown prices only (the models table
// and the chat model picker): member models at the top member tier price, like
// the public /models/ page (src/member-display-prices.mjs). Spend estimates
// and limits keep getRateCard (pay-as-you-go).
export async function getDisplayRateCard() {
  return sharedFetch('display-rate-card', async () => {
    return loadDisplayRateCard(async (url) => {
      const r = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!r.ok) throw new Error(`rate-card ${r.status}`);
      return r.json();
    }, BASE);
  });
}

export async function exchangeHandoff(handoff) {
  const ref = readStoredReferral();
  const r = await fetch(`${BASE}/auth/handoff/exchange`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      handoff,
      ...(ref ? { ref: ref.code, first_click_at: ref.firstClickAt } : {}),
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error?.message || `handoff ${r.status}`);
  if (ref) markReferralAttributed();
  return j;
}

export async function createApiKey() {
  const r = await fetch(`${BASE}/auth/api-keys`, {
    method: 'POST',
    headers: { Accept: 'application/json', ...authHeaders() },
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not rotate key.');
  return j;
}

export async function revokeApiKey(keyId) {
  const r = await fetch(`${BASE}/auth/api-keys/${encodeURIComponent(keyId)}/revoke`, {
    method: 'POST',
    headers: { Accept: 'application/json', ...authHeaders() },
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not revoke key.');
  return j;
}

// Device sign-in (SPEC-006 §6.6a). These go straight from the browser to the
// gateway, never through the /api/mp proxy: the gateway counts wrong codes
// per client address, and through the proxy every buyer would share one.
export const DEVICE_AUTH_ORIGIN = 'https://api.malibu.tech';

async function deviceAuthCall(path, body, fallback) {
  const r = await fetch(`${DEVICE_AUTH_ORIGIN}/v1/auth/device/${path}`, {
    method: 'POST',
    mode: 'cors',
    credentials: 'omit',
    cache: 'no-store',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(body),
  });
  const j = await readJSON(r);
  if (!r.ok) {
    const err = new Error(j?.error?.message || fallback);
    err.status = r.status;
    err.body = j;
    err.code = gatewayErrorCode(j);
    err.retryAfter = Number(r.headers.get('Retry-After')) || 0;
    throw err;
  }
  return j;
}

// Permanent account deletion (SPEC-006 §5.16): what is lost and what blocks
// it, the wallet or email proof, and the deletion itself. Straight to the
// gateway, for the same reason: it limits codes and challenges per client.
async function accountDeletionCall(path, body, fallback, apiKey = '') {
  const auth = apiKey ? { Authorization: `Bearer ${apiKey}` } : authHeaders();
  const r = await fetch(`${DEVICE_AUTH_ORIGIN}/v1/account/deletion${path}`, {
    method: body ? 'POST' : 'GET',
    mode: 'cors',
    credentials: 'omit',
    cache: 'no-store',
    headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...auth },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!r.ok) {
    const j = await readJSON(r);
    throwGatewayError(r, j, fallback);
  }
  let j;
  try {
    j = await r.json();
  } catch {
    const err = new Error(fallback);
    err.status = r.status;
    err.body = { error: { code: 'account_deletion_unknown' } };
    throw err;
  }
  if (!j || typeof j !== 'object' || Array.isArray(j)) {
    const err = new Error(fallback);
    err.status = r.status;
    err.body = { error: { code: 'account_deletion_unknown' } };
    throw err;
  }
  return j;
}

export function getAccountDeletion(apiKey = '') {
  return accountDeletionCall('', null, 'Could not check your account.', apiKey);
}

export function createDeletionWalletChallenge({ chain, address }, apiKey = '') {
  return accountDeletionCall('/wallet/challenge', { chain, address }, 'Could not start the wallet check.', apiKey);
}

export function verifyDeletionWallet({ chain, address, nonce, signature }, apiKey = '') {
  return accountDeletionCall('/wallet/verify', { chain, address, nonce, signature }, 'Could not check the wallet signature.', apiKey);
}

export function sendDeletionCode(apiKey = '') {
  return accountDeletionCall('/email/start', {}, 'Could not send the code.', apiKey);
}

export function verifyDeletionCode({ challengeId, code }, apiKey = '') {
  return accountDeletionCall('/email/verify', { challenge_id: challengeId, code }, 'Could not check the code.', apiKey);
}

// shown is what the owner was told they lose; the gateway deletes nothing when
// it is more by now. waive is the unpaid referral amount they give up, or ''.
export function deleteAccount(ticket, shown, waive = '', apiKey = '') {
  return accountDeletionCall('', { confirm: 'DELETE', ticket, shown, ...(waive ? { waive_referral_earnings: waive } : {}) }, 'Could not delete your account.', apiKey);
}

// lookupDeviceAuthorization returns {user_code, client_name, requested_at,
// requested_from_network, expires_in} for a pending code.
export function lookupDeviceAuthorization(userCode) {
  return deviceAuthCall('lookup', { user_code: userCode }, 'Could not look up this code.');
}

// decideDeviceAuthorization approves or denies a pending code.
export function decideDeviceAuthorization(userCode, decision) {
  return deviceAuthCall('approve', { user_code: userCode, decision }, 'Could not record your decision.');
}

// listApiKeys returns GET /v1/keys: the account's keys with budget and spend
// (SPEC-052-R006). A gateway without the route answers 404.
export async function listApiKeys() {
  const r = await fetch(`${BASE}/v1/keys`, {
    headers: { Accept: 'application/json', ...authHeaders() },
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not load key budgets.');
  return j;
}

// setKeyBudget sends PATCH /v1/keys/{key_id} with {budget_credits, reset_spent}
// or {reset_spent: true}.
export async function setKeyBudget(keyId, body) {
  const r = await fetch(`${BASE}/v1/keys/${encodeURIComponent(keyId)}`, {
    method: 'PATCH',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(body),
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not save the budget.');
  return j;
}

// updateKeyPolicy sends PATCH /v1/keys/{key_id} for budgets, rolling reset
// intervals, allowed_models allowlists, and spend-alert webhooks (SPEC-052-R006).
export async function updateKeyPolicy(keyId, body) {
  const r = await fetch(`${BASE}/v1/keys/${encodeURIComponent(keyId)}`, {
    method: 'PATCH',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(body),
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not save key controls.');
  return j;
}

// getBalanceAlert, saveBalanceAlert and testBalanceAlert use
// /v1/balance/alerts (SPEC-052-R007).
export async function getBalanceAlert() {
  const r = await fetch(`${BASE}/v1/balance/alerts`, {
    headers: { Accept: 'application/json', ...authHeaders() },
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not load the balance alert.');
  return j;
}

export async function saveBalanceAlert(body) {
  const r = await fetch(`${BASE}/v1/balance/alerts`, {
    method: 'PUT',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(body),
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not save the balance alert.');
  return j;
}

export async function testBalanceAlert() {
  const r = await fetch(`${BASE}/v1/balance/alerts/test`, {
    method: 'POST',
    headers: { Accept: 'application/json', ...authHeaders() },
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not send a test alert.');
  return j;
}

export function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const settings = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    if (settings.chatMode === 'json') settings.chatMode = 'chat';
    settings.maxTokens = clampReplyTokens(settings.maxTokens);
    return settings;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(patch) {
  const next = { ...loadSettings(), ...patch };
  next.maxTokens = clampReplyTokens(next.maxTokens);
  try {
    localStorage.setItem(SETTINGS_STORAGE, JSON.stringify(next));
    return next;
  } catch {
    return loadSettings();
  }
}

export function normalizeModelKey(model) {
  let key = String(model || '').toLowerCase().trim();
  let namespace = '';
  const slash = key.indexOf('/');
  if (slash >= 0) {
    namespace = key.slice(0, slash);
    const known = ['mlx-community', 'openai', 'google', 'meta-llama', 'nvidia', 'qwen'].includes(namespace);
    if (known) key = key.slice(slash + 1);
  }
  for (const suffix of ['-mxfp4-q8', '-4bit', '-8bit']) {
    if (key.endsWith(suffix)) key = key.slice(0, -suffix.length);
  }
  if (namespace === 'meta-llama' && key.startsWith('llama-')) return `meta-llama/${key}`;
  if (key.startsWith('meta-llama-')) return `meta-llama/${key.slice('meta-'.length)}`;
  if (key.startsWith('gpt-oss-')) return `openai/${key}`;
  return key;
}

export function lookupModelRate(modelId, rateCard) {
  const rows = rateCard?.rows || {};
  const raw = String(modelId || '').trim();
  const lower = raw.toLowerCase();
  if (rows[raw]) return rows[raw];
  if (rows[lower]) return rows[lower];
  const key = normalizeModelKey(modelId);
  if (rows[key]) return rows[key];
  const canon = canonicalCatalogId(lower);
  const wantTee = isTeeModelId(lower);
  if (canon && rows[canon]) return rows[canon];
  if (canon) {
    const canonMatch = Object.keys(rows).find(
      (row) => row !== 'default' && isTeeModelId(row) === wantTee && canonicalCatalogId(row) === canon,
    );
    if (canonMatch) return rows[canonMatch];
  }
  // Served ids name the packaged weights; the rate card names the model.
  const name = modelDisplayName(modelId);
  const match = Object.keys(rows).find((row) => isTeeModelId(row) === wantTee && modelDisplayName(row) === name);
  return match ? rows[match] : null;
}

export function creditsToUsd(credits, usdPerMillion = 1) {
  const n = Number(credits);
  if (!Number.isFinite(n)) return null;
  return (n / 1e6) * Number(usdPerMillion || 1);
}

export function formatUsd(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '—';
  if (v >= 1) return '$' + v.toFixed(2);
  if (v >= 0.01) return '$' + v.toFixed(3);
  return '$' + v.toFixed(4);
}

export function formatMicroUsd(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '—';
  if (v === 0) return '$0.00';
  if (v >= 1) return '$' + v.toFixed(2);
  if (v >= 0.01) return '$' + v.toFixed(4);
  return '$' + v.toFixed(6).replace(/0+$/, '').replace(/\.$/, '.00');
}

export function estimateUsageRowUsd(entry, rateCard) {
  if (!entry || !rateCard) return null;
  if (entry.cost_usd != null && Number.isFinite(Number(entry.cost_usd))) {
    return Number(entry.cost_usd);
  }
  const row = lookupModelRate(entry.model, rateCard);
  if (!row) return null;
  const usd = rateCard?.usd_per_million_credits ?? 1;
  const prompt = Number(entry.prompt_tokens) || 0;
  const cached = Math.min(prompt, Number(entry.cached_prompt_tokens) || 0);
  const uncached = Math.max(0, prompt - cached);
  const completion = Number(entry.completion_tokens) || 0;
  const inpRate = (creditsToUsd(row.prompt_rate_per_mtok, usd) || 0) / 1e6;
  const cachedRawRate = row.prompt_cache_hit_rate_per_mtok
    ?? row.cached_prompt_rate_per_mtok
    ?? row.cached_input_rate_per_mtok;
  const cachedRate = cachedRawRate != null
    ? (creditsToUsd(cachedRawRate, usd) || 0) / 1e6
    : inpRate * 0.25;
  const outRate = (creditsToUsd(row.completion_rate_per_mtok, usd) || 0) / 1e6;
  return (uncached * inpRate) + (cached * cachedRate) + (completion * outRate);
}

export function formatModelPrice(modelId, rateCard) {
  const row = lookupModelRate(modelId, rateCard);
  if (!row) return '';
  const usd = rateCard?.usd_per_million_credits ?? 1;
  const out = creditsToUsd(row.completion_rate_per_mtok, usd);
  const inp = creditsToUsd(row.prompt_rate_per_mtok, usd);
  if (!out && !inp) return '';
  return `${formatUsd(inp)}/${formatUsd(out)} per M`;
}

export function isModelAllowed(modelId, settings = loadSettings()) {
  const id = String(modelId || '');
  if (!id) return false;
  const policy = settings.modelPolicy || 'all';
  const allowed = settings.allowedModels || [];
  const blocked = settings.blockedModels || [];
  if (policy === 'allowlist') return allowed.length ? allowed.includes(id) : true;
  if (policy === 'blocklist') return !blocked.includes(id);
  return true;
}

export function filterPoolModels(models, settings = loadSettings()) {
  const list = Array.isArray(models) ? models : [];
  return list.filter((m) => isModelAllowed(m.id, settings));
}

export function exportThreadsBundle() {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    threads: loadThreads(),
    settings: loadSettings(),
  };
}

export function importThreadsBundle(raw, { merge = true } = {}) {
  const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!data || !Array.isArray(data.threads)) throw new Error('Invalid thread export');
  const incoming = sanitizeStoredThreads(data.threads).slice(0, MAX_THREADS);
  if (!merge) saveThreads(incoming);
  else {
    const byId = new Map(loadThreads().map((t) => [t.id, t]));
    for (const t of incoming) byId.set(t.id, t);
    saveThreads([...byId.values()].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)));
  }
  return loadThreads().length;
}

export function inferMessageSurface(msg, thread = {}) {
  if (msg?.surface) return msg.surface;
  if (msg?.role === 'tool' || msg?.tool_calls?.length) return 'agent';
  return thread.lastSurface || 'chat';
}

export function malibuCreditsFromUsage(usage) {
  const w = usage?.wallet || usage?.malibu || {};
  const bal = w.malibu_balance ?? w.balance ?? usage?.malibu_credits ?? usage?.malibu_balance;
  return bal == null ? null : Number(bal);
}

export async function fetchNetworkOverview() {
  try {
    const r = await fetch('/v1/stats/overview', { headers: { Accept: 'application/json' } });
    if (!r.ok) return null;
    return r.json();
  } catch {
    return null;
  }
}

export function inferPlan(usage) {
  const rawLimit = usage?.quota?.daily_tokens_limit;
  const limit = rawLimit !== undefined && rawLimit !== null && Number.isFinite(Number(rawLimit))
    ? Number(rawLimit)
    : 1000000;
  const tier = Number(usage?.capacity?.tier) || 0;
  if (tier >= 1) return { id: 'capacity', label: 'Capacity tier', hint: 'Signup paused on network' };
  if (limit === 0 || usage?.billing_class === 'prepaid') {
    return { id: 'prepaid', label: 'Prepaid USDC', hint: 'Pay-as-you-go balance (deposit $1+ on a wallet, or use Google, GitHub, or an active wallet for 1M free tokens/day)' };
  }
  if (limit > 1000000) return { id: 'pro', label: 'Pro', hint: `${formatTokenCount(limit)} tokens/day` };
  return { id: 'free', label: 'Free', hint: `${formatTokenCount(limit)} tokens/day` };
}

export function aggregateLocalUsage(days = 30) {
  const cutoff = Date.now() - days * 86400000;
  const totals = {
    requests: 0,
    tokens: 0,
    cached: 0,
    prompt: 0,
    completion: 0,
    byModel: {},
    byDay: {},
    bySurface: { chat: { requests: 0, tokens: 0 }, agent: { requests: 0, tokens: 0 }, api: { requests: 0, tokens: 0 } },
    byProvider: {},
  };
  for (const thread of loadThreads()) {
    const ts = thread.updatedAt || 0;
    if (ts < cutoff) continue;
    const day = new Date(ts).toISOString().slice(0, 10);
    for (const msg of thread.messages || []) {
      if (msg.role !== 'assistant' || !msg.usage) continue;
      totals.requests += 1;
      const u = msg.usage;
      const total = Number(u.total_tokens) || 0;
      const cached = Number(u.cached_prompt_tokens) || 0;
      const prompt = Number(u.prompt_tokens) || 0;
      const completion = Number(u.completion_tokens) || 0;
      totals.tokens += total;
      totals.cached += cached;
      totals.prompt += prompt;
      totals.completion += completion;
      const model = thread.model || msg.model || 'unknown';
      if (!totals.byModel[model]) totals.byModel[model] = { requests: 0, tokens: 0, cached: 0 };
      totals.byModel[model].requests += 1;
      totals.byModel[model].tokens += total;
      totals.byModel[model].cached += cached;
      const surface = inferMessageSurface(msg, thread);
      if (!totals.bySurface[surface]) totals.bySurface[surface] = { requests: 0, tokens: 0 };
      totals.bySurface[surface].requests += 1;
      totals.bySurface[surface].tokens += total;
      const provider = msg.meta?.provider || '';
      if (provider) {
        if (!totals.byProvider[provider]) totals.byProvider[provider] = { requests: 0, tokens: 0 };
        totals.byProvider[provider].requests += 1;
        totals.byProvider[provider].tokens += total;
      }
      if (!totals.byDay[day]) totals.byDay[day] = { requests: 0, tokens: 0 };
      totals.byDay[day].requests += 1;
      totals.byDay[day].tokens += total;
    }
  }
  return totals;
}

export function estimateMessageUsd({ usage, model }, rateCard) {
  if (!usage || !rateCard) return 0;
  const row = lookupModelRate(model, rateCard);
  if (!row) return 0;
  const usdPerM = rateCard.usd_per_million_credits ?? 1;
  const prompt = Number(usage.prompt_tokens) || 0;
  const completion = Number(usage.completion_tokens) || 0;
  const cached = Number(usage.cached_prompt_tokens) || 0;
  const promptBillable = Math.max(0, prompt - cached);
  const promptCredits = (promptBillable * row.prompt_rate_per_mtok + cached * row.prompt_cache_hit_rate_per_mtok) / 1e6;
  const completionCredits = (completion * row.completion_rate_per_mtok) / 1e6;
  return creditsToUsd(promptCredits + completionCredits, usdPerM) || 0;
}

export function estimateLocalSpendUsd(days, rateCard) {
  const cutoff = Date.now() - days * 86400000;
  let usd = 0;
  for (const thread of loadThreads()) {
    if ((thread.updatedAt || 0) < cutoff) continue;
    const model = thread.model || 'unknown';
    for (const msg of thread.messages || []) {
      if (msg.role !== 'assistant' || !msg.usage) continue;
      usd += estimateMessageUsd({ usage: msg.usage, model: msg.model || model }, rateCard);
    }
  }
  return usd;
}

export function quotaPct(usage) {
  const q = usage?.quota || {};
  const used = Number(q.daily_tokens_used) || 0;
  const reserved = Number(q.daily_tokens_reserved) || 0;
  const rawLimit = q.daily_tokens_limit;
  const limit = rawLimit == null ? 1000000 : Number(rawLimit);
  if (!Number.isFinite(limit) || limit <= 0) return 0;
  return Math.min(100, ((used + reserved) / limit) * 100);
}

export function checkQuotaAlert(usage, settings = loadSettings()) {
  const pct = quotaPct(usage);
  const thresholds = settings.alertThresholds || [50, 80, 100];
  const last = settings.lastAlertPct || 0;
  let hit = null;
  for (const t of thresholds) {
    if (pct >= t && last < t) hit = t;
  }
  if (hit != null) saveSettings({ lastAlertPct: hit });
  return hit;
}

export function resetQuotaAlert() {
  saveSettings({ lastAlertPct: 0 });
}

export function createThreadId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return `thread_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function loadThreads() {
  try {
    const raw = localStorage.getItem(THREADS_STORAGE);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const sanitized = sanitizeStoredThreads(parsed);
    if (JSON.stringify(sanitized) !== raw) {
      localStorage.setItem(THREADS_STORAGE, JSON.stringify(sanitized.slice(0, MAX_THREADS)));
    }
    return sanitized;
  } catch {
    return [];
  }
}

export function saveThreads(threads) {
  try {
    localStorage.setItem(THREADS_STORAGE, JSON.stringify(sanitizeStoredThreads(threads).slice(0, MAX_THREADS)));
    return true;
  } catch {
    return false;
  }
}

export function upsertThread(thread) {
  const normalized = sanitizeStoredThread(thread);
  const threads = loadThreads().filter((t) => t.id !== normalized.id);
  threads.unshift(normalized);
  saveThreads(threads);
  return threads;
}

export function getThread(id) {
  return loadThreads().find((t) => t.id === id) || null;
}

export function deleteThread(id) {
  const threads = loadThreads().filter((t) => t.id !== id);
  saveThreads(threads);
  return threads;
}

function readResponseMeta(headers) {
  return {
    provider: headers.get('X-MacProvider-Provider') || '',
    receipt: headers.get('X-MacProvider-Receipt') || '',
    settlement: headers.get('X-MacProvider-Settlement-Outcome') || headers.get('X-MacProvider-Settlement-Mode') || '',
    rateLimitRemaining: headers.get('X-RateLimit-Remaining-Requests') || '',
    requestId: headers.get('X-Request-ID') || '',
  };
}

function mergeToolDelta(acc, deltaToolCalls) {
  for (const tc of deltaToolCalls || []) {
    const i = tc.index ?? 0;
    if (!acc[i]) acc[i] = { index: i, id: '', type: 'function', function: { name: '', arguments: '' } };
    if (tc.id) acc[i].id = tc.id;
    if (tc.type) acc[i].type = tc.type;
    if (tc.function?.name) acc[i].function.name += tc.function.name;
    if (tc.function?.arguments != null) acc[i].function.arguments += tc.function.arguments;
  }
}

function toolList(acc) {
  return Object.keys(acc)
    .sort((a, b) => Number(a) - Number(b))
    .map((k) => {
      const { index, ...rest } = acc[k];
      return rest;
    });
}

function chatErrorCode(text) {
  try {
    return JSON.parse(text)?.error?.code || '';
  } catch {
    const match = String(text || '').match(/"code"\s*:\s*"([^"]+)"/);
    return match?.[1] || '';
  }
}

function isRetryableChatError(status, text) {
  if (status === 503 || status === 502) return true;
  if (status !== 500) return false;
  const code = chatErrorCode(text);
  if (code === 'route_snapshot_failed') return true;
  try {
    return JSON.parse(text)?.error?.retryable === true;
  } catch {
    return /"retryable"\s*:\s*true/.test(String(text || ''));
  }
}

async function fetchChatCompletions({ headers, body, signal }) {
  const payload = JSON.stringify(body);
  let lastStatus = 0;
  let lastText = '';
  let lastHeaders = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const r = await fetch(`${BASE}/v1/chat/completions`, {
      method: 'POST',
      signal,
      headers,
      body: payload,
    });
    if (r.ok) return r;
    lastStatus = r.status;
    lastHeaders = r.headers;
    lastText = await r.text().catch(() => '');
    if (attempt === 0 && isRetryableChatError(r.status, lastText)) {
      await new Promise((resolve) => setTimeout(resolve, 400));
      continue;
    }
    break;
  }
  const errCode = chatErrorCode(lastText);
  if (lastStatus === 401 && errCode === 'invalid_demo_token') {
    saveDemoToken('');
    demoMintPromise = null;
  }
  let parsedBody = null;
  if (lastText) {
    try { parsedBody = JSON.parse(lastText); } catch { /* non-JSON error body */ }
  }
  const err = new Error(`chat ${lastStatus}: ${lastText.slice(0, 200)}`);
  err.status = lastStatus;
  err.code = errCode;
  err.paidAlternative = extractPaidAlternative({ headers: lastHeaders, body: parsedBody });
  throw err;
}

/**
 * Stream a chat completion.
 * Yields { type: 'reasoning', text }, { type: 'delta', text }, { type: 'tool_delta', toolCalls },
 * then { type: 'done', content, usage, meta, toolCalls, finishReason }.
 */
export async function* chatStream({
  model,
  messages,
  maxTokens = DEFAULT_REPLY_TOKENS,
  signal,
  conversationId,
  tools,
  toolChoice,
  responseFormat,
  reasoningEffort,
  // Use the free demo session even when a Console API key is saved, so the
  // public demo widget never spends key credits without opt-in.
  useDemo = false,
}) {
  await ensureDemoToken({ force: useDemo });

  const headers = {
    'Content-Type': 'application/json',
    Accept: 'text/event-stream',
    ...authHeaders({ useDemo }),
  };
  if (conversationId) headers['X-MacProvider-Conversation'] = conversationId;

  const effort = typeof reasoningEffort === 'string' ? reasoningEffort.trim().toLowerCase() : '';
  const isDemoSession = Boolean(useDemo || !loadKey());
  const effectiveMaxTokens = resolveEffectiveReplyTokens({ requested: maxTokens, isDemo: isDemoSession });
  const outgoingMessages = tools?.length ? messages : withQwenNoThinkDirective(model, messages);
  const body = { model, messages: effort ? messages : outgoingMessages, stream: true, max_tokens: effectiveMaxTokens };
  if (effort) body.reasoning_effort = effort;
  if (tools?.length) {
    body.tools = tools;
    if (toolChoice) body.tool_choice = toolChoice;
  }
  if (responseFormat) body.response_format = responseFormat;

  const r = await fetchChatCompletions({ headers, body, signal });
  const meta = readResponseMeta(r.headers);

  const reader = r.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let usage = null;
  let content = '';
  let finishReason = '';
  const toolAcc = {};
  const thinkingFilter = shouldFilterThinkingContent(model) ? createThinkingContentFilter() : null;
  // Decode-window timing so the console can show the per-request speed the user
  // actually felt on this stream: tokens ÷ (first content token → last content
  // token), which excludes queue + prompt + TTFT. It is client-observed
  // delivery (includes network relay between chunks), not pure model decode.
  let firstTokenAt = null;
  let lastTokenAt = null;

  const parseSSEBuffer = function* parseSSEBuffer() {
    let idx;
    while ((idx = buf.indexOf('\n\n')) !== -1) {
      const frame = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      for (const line of frame.split('\n')) {
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        try {
          const obj = JSON.parse(payload);
          const choice = obj?.choices?.[0];
          const delta = choice?.delta;
          if (choice?.finish_reason) finishReason = choice.finish_reason;
          const reasoningText = delta?.reasoning_content ?? delta?.reasoning;
          if (typeof reasoningText === 'string' && reasoningText.length > 0) {
            yield { type: 'reasoning', text: reasoningText };
          }
          if (delta?.content) {
            const visibleText = thinkingFilter ? thinkingFilter.push(delta.content) : delta.content;
            if (visibleText) {
              const now = performance.now();
              if (firstTokenAt == null) firstTokenAt = now;
              lastTokenAt = now;
              content += visibleText;
              yield { type: 'delta', text: visibleText };
            }
          }
          if (delta?.tool_calls) {
            mergeToolDelta(toolAcc, delta.tool_calls);
            yield { type: 'tool_delta', toolCalls: toolList(toolAcc) };
          }
          if (choice?.message?.tool_calls) {
            mergeToolDelta(toolAcc, choice.message.tool_calls.map((tc, i) => ({ ...tc, index: i })));
          }
          if (obj?.usage) usage = obj.usage;
        } catch {}
      }
    }
  };

  while (true) {
    if (signal?.aborted) {
      await reader.cancel().catch(() => {});
      throw new DOMException('Aborted', 'AbortError');
    }
    const { value, done } = await reader.read();
    if (value) buf = (buf + decoder.decode(value, { stream: !done })).replace(/\r\n/g, '\n');
    yield* parseSSEBuffer();
    if (done) {
      buf = (buf + decoder.decode()).replace(/\r\n/g, '\n');
      if (buf.trim()) buf += '\n\n';
      yield* parseSSEBuffer();
      break;
    }
  }

  const finalContent = content + (thinkingFilter ? thinkingFilter.flush() : '');

  yield {
    type: 'done',
    content: finalContent,
    usage,
    meta,
    finishReason,
    maxTokens: effectiveMaxTokens,
    isDemo: isDemoSession,
    toolCalls: toolList(toolAcc),
    timing: {
      decodeMs: firstTokenAt != null && lastTokenAt != null ? lastTokenAt - firstTokenAt : null,
      redactedContent: !!thinkingFilter?.redacted,
    },
  };
}

export function formatTokenCount(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return '—';
  if (num >= 1e9) return (num / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B';
  if (num >= 1e6) return (num / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
  if (num >= 1e4) return Math.round(num).toLocaleString();
  if (num >= 1000) return (num / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
  return String(Math.round(num));
}

function normalizedTotalTokens(usage) {
  if (!usage) return 0;
  const total = Number(usage.total_tokens);
  if (Number.isFinite(total) && total > 0) return total;
  const prompt = Number(usage.prompt_tokens) || 0;
  const completion = Number(usage.completion_tokens) || 0;
  return prompt + completion > 0 ? prompt + completion : 0;
}

function formatLatency(latencyMs) {
  const ms = Number(latencyMs);
  if (!Number.isFinite(ms) || ms <= 0) return '';
  if (ms >= 10_000) return `${(ms / 1000).toFixed(1).replace(/\.0$/, '')}s`;
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.round(ms)}ms`;
}

// Speed the user felt on this stream: completion tokens over the decode window
// (first content token → last), excluding queue/prompt/TTFT. Client-observed
// delivery, not pure model decode. Gated on a real window and enough tokens so
// a tiny reply can't show a wild rate; omitted rather than shown when unsafe.
function formatDecodeSpeed(usage, timing) {
  if (timing?.redactedContent) return '';
  const completion = Number(usage?.completion_tokens) || 0;
  const decodeMs = Number(timing?.decodeMs);
  if (completion < 8 || !Number.isFinite(decodeMs) || decodeMs < 200) return '';
  // (completion − 1) inter-token gaps span the measured window.
  const toks = (completion - 1) / (decodeMs / 1000);
  if (!Number.isFinite(toks) || toks <= 0) return '';
  return `${Math.round(toks)} tok/s`;
}

export function formatBillMeta({ usage, meta, latencyMs, timing }) {
  const parts = [];
  const totalTokens = normalizedTotalTokens(usage);
  if (totalTokens > 0) parts.push(`${formatTokenCount(totalTokens)} tokens`);
  if (usage?.cached_prompt_tokens) parts.push(`${formatTokenCount(usage.cached_prompt_tokens)} cached`);
  const decode = formatDecodeSpeed(usage, timing);
  if (decode) parts.push(decode);
  const latency = formatLatency(latencyMs);
  if (latency) parts.push(latency);
  if (meta?.settlement) parts.push(meta.settlement);
  else if (meta?.receipt) parts.push('verified');
  if (meta?.provider) parts.push(meta.provider);
  return parts.length ? parts.join(' · ') : 'complete';
}

export async function generateImages(payload, { signal } = {}) {
  const r = await fetch(`${BASE}/v1/images/generations`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...authHeaders(),
    },
    body: JSON.stringify(payload),
    signal,
  });
  const j = await readJSON(r);
  const requestId = r.headers.get('X-Request-ID') || j?.error?.request_id || j?.request_id || '';
  if (!r.ok) {
    try {
      throwGatewayError(r, j, `Image generation failed (HTTP ${r.status}).`);
    } catch (err) {
      err.requestId = requestId;
      throw err;
    }
  }
  return { ...j, requestId };
}

export async function editImages(formData, { signal } = {}) {
  const r = await fetch(`${BASE}/v1/images/edits`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      ...authHeaders(),
    },
    body: formData,
    signal,
  });
  const j = await readJSON(r);
  const requestId = r.headers.get('X-Request-ID') || j?.error?.request_id || j?.request_id || '';
  if (!r.ok) {
    try {
      throwGatewayError(r, j, `Image edit failed (HTTP ${r.status}).`);
    } catch (err) {
      err.requestId = requestId;
      throw err;
    }
  }
  return { ...j, requestId };
}

export async function getMediaCharges({ limit = 20 } = {}) {
  const r = await fetch(`${BASE}/v1/media/charges?limit=${encodeURIComponent(limit)}`, {
    headers: { Accept: 'application/json', ...authHeaders() },
  });
  const j = await readJSON(r);
  if (!r.ok) throwGatewayError(r, j, 'Could not load media charges.');
  return j;
}

// SPEC-006-R033: asynchronous video jobs. Every route needs an API key
// bearer; content downloads are authenticated by the same key, so playback
// fetches a Blob instead of pointing <video src> at the API.
async function videoRequest(path, { method = 'GET', body, signal, fallback } = {}) {
  const headers = { Accept: 'application/json', ...authHeaders() };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  const j = await readJSON(r);
  const requestId = r.headers.get('X-Request-ID') || j?.error?.request_id || '';
  if (!r.ok) {
    try {
      throwGatewayError(r, j, fallback || `Video request failed (HTTP ${r.status}).`);
    } catch (err) {
      err.requestId = requestId;
      throw err;
    }
  }
  return j;
}

export async function createVideo({ model, prompt, size, seconds, startFrame, signal } = {}) {
  if (startFrame) {
    const form = new FormData();
    form.append('model', model);
    form.append('prompt', prompt);
    if (size) form.append('size', size);
    if (seconds !== undefined && seconds !== null && seconds !== '') form.append('seconds', String(seconds));
    form.append('input_reference', startFrame, startFrame.name || 'start-frame');
    const r = await fetch(`${BASE}/v1/videos`, {
      method: 'POST',
      headers: { Accept: 'application/json', ...authHeaders() },
      body: form,
      signal,
    });
    const j = await readJSON(r);
    const requestId = r.headers.get('X-Request-ID') || j?.error?.request_id || '';
    if (!r.ok) {
      try {
        throwGatewayError(r, j, 'Video job could not be created.');
      } catch (err) {
        err.requestId = requestId;
        throw err;
      }
    }
    return j;
  }
  const body = { model, prompt };
  if (size) body.size = size;
  if (seconds !== undefined && seconds !== null && seconds !== '') body.seconds = String(seconds);
  return videoRequest('/v1/videos', { method: 'POST', body, signal, fallback: 'Video job could not be created.' });
}

export async function listVideos({ after = '', limit = 20, signal } = {}) {
  const params = new URLSearchParams();
  if (limit) params.set('limit', String(limit));
  if (after) params.set('after', after);
  return videoRequest(`/v1/videos?${params.toString()}`, { signal, fallback: 'Could not load video jobs.' });
}

export async function getVideo(videoId, { signal } = {}) {
  return videoRequest(`/v1/videos/${encodeURIComponent(videoId)}`, { signal, fallback: 'Could not load the video job.' });
}

export async function cancelVideo(videoId) {
  return videoRequest(`/v1/videos/${encodeURIComponent(videoId)}/cancel`, { method: 'POST', fallback: 'Could not cancel the video job.' });
}

export async function deleteVideo(videoId) {
  return videoRequest(`/v1/videos/${encodeURIComponent(videoId)}`, { method: 'DELETE', fallback: 'Could not delete the video.' });
}

export async function fetchVideoContent(videoId, { variant = 'video', signal } = {}) {
  const qs = variant && variant !== 'video' ? `?variant=${encodeURIComponent(variant)}` : '';
  const r = await fetch(`${BASE}/v1/videos/${encodeURIComponent(videoId)}/content${qs}`, {
    headers: { ...authHeaders() },
    signal,
  });
  if (!r.ok) {
    const j = await readJSON(r);
    throwGatewayError(r, j, 'Could not download the video.');
  }
  return r.blob();
}
