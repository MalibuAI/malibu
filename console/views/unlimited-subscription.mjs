// Unlimited Plan card subscriptions in Console (Plans & Billing).
//
// Pure helpers: funnel params, checkout intent, renewal disclosure, status
// parsing, and the offer / active-subscription card markup. balance.js wires
// them to the API, and only while features.cardSubscriptionEnabled is on in
// src/unlimited-config.mjs. With the flag off, Console keeps today's 30-day
// balance activation exactly as it was.

import { UNLIMITED_FUNNEL_CONFIG, unlimitedStandardModel } from '../../src/unlimited-config.mjs';
import { UNLIMITED_PLAN } from '../../src/plans-data.mjs';
import { creatorHint } from '../../src/affiliate-share.mjs';
import { OFFICIAL_MODEL_BENCHMARKS, formatBenchmarkUsd } from '../../src/pricing-benchmarks.mjs';
import {
  formatCentsUsd,
  formatPromoError,
  formatUnlimitedPromoSummary,
  normalizePromoInput,
} from './promo-helpers.mjs';
import { cardPaymentsPausedCopy } from './balance-helpers.mjs';

/** One sentence on image input when the flag is on, else ''. Text from constants only. */
export function unlimitedImageInputNote(features = UNLIMITED_FUNNEL_CONFIG.features) {
  return features?.imageInputEnabled ? ' Reads screenshots and images (PNG, JPEG, WebP, GIF) at no extra charge.' : '';
}

const PRICING = UNLIMITED_FUNNEL_CONFIG.pricing;

export const UNLIMITED_RETURN_PATHS = Object.freeze({
  checkoutSuccess: '/console/balance/?plan=unlimited&checkout=success',
  checkoutCancel: '/console/balance/?plan=unlimited&checkout=cancel',
  portal: '/console/balance/',
});

// The API accepts redirect URLs on this origin only, so previews and local
// dev also return to production Console after Stripe.
export const UNLIMITED_RETURN_ORIGIN = 'https://malibu.tech';

/** Absolute return URL for a path already checked by sanitizeConsoleReturnPath. */
export function unlimitedReturnUrl(safePath) {
  return safePath ? `${UNLIMITED_RETURN_ORIGIN}${safePath}` : '';
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function money(usd) {
  const n = Number(usd) || 0;
  return Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`;
}

export function clampSeats(raw, maxSeats = PRICING.maxSeats) {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(Math.max(1, Number(maxSeats) || 1), n);
}

/** Formats an ISO time as "Dec 18, 2026, 14:05 UTC" (always UTC). */
export function formatUtc(iso, { withTime = true } = {}) {
  const ms = Date.parse(String(iso || ''));
  if (!Number.isFinite(ms)) return '';
  const opts = { timeZone: 'UTC', year: 'numeric', month: 'short', day: 'numeric' };
  if (withTime) Object.assign(opts, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return `${new Date(ms).toLocaleString('en-US', opts)} UTC`;
}

function formatUtcClock(iso) {
  const ms = Date.parse(String(iso || ''));
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} UTC`;
}

function formatUnits(n) {
  const v = Math.max(0, Number(n) || 0);
  if (v >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(v >= 10_000_000_000 ? 1 : 2).replace(/\.?0+$/, '')}B`;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(v >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}M`;
  if (v >= 1_000) return `${Math.round(v / 1_000)}k`;
  return String(Math.round(v));
}

function moneyFixed(usd) {
  const n = Math.max(0, Number(usd) || 0);
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Formats the time left until targetIso/ms as "<1m", "45m", "2h", or "3h 20m". */
export function formatCountdown(target, nowMs = Date.now()) {
  const targetMs = typeof target === 'number' ? target : Date.parse(String(target || ''));
  if (!Number.isFinite(targetMs) || !Number.isFinite(nowMs)) return '';
  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) return '';
  const totalMin = Math.floor(diffMs / 60_000);
  if (totalMin < 1) return '<1m';
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

/**
 * Reads the Unlimited funnel params from a /console/balance/ query string.
 * Unknown or malformed values are dropped.
 */
export function parseUnlimitedFunnelParams(search = '', { maxSeats = PRICING.maxSeats } = {}) {
  let p;
  try {
    p = new URLSearchParams(search || '');
  } catch {
    p = new URLSearchParams();
  }
  const get = (k) => String(p.get(k) || '').trim().toLowerCase();
  const plan = get('plan') === 'unlimited' ? 'unlimited' : '';
  const mode = get('mode') === 'trial' ? 'trial' : '';
  const billingRaw = get('billing');
  const billing = billingRaw === 'monthly' || billingRaw === 'annual' ? billingRaw : '';
  const paymentRaw = get('payment');
  // wallet: back from an Alipay or WeChat Pay checkout.
  const payment = paymentRaw === 'crypto' || paymentRaw === 'wallet' ? paymentRaw : '';
  const seatsRaw = get('seats');
  const seats = /^[1-9][0-9]?$/.test(seatsRaw) ? clampSeats(seatsRaw, maxSeats) : 1;
  const srcRaw = get('src');
  const src = /^[a-z0-9][a-z0-9._-]{0,47}$/.test(srcRaw) ? srcRaw : '';
  const actionRaw = get('action');
  // unlimited-overflow: the long-wait email links to the busy-behavior panel.
  const action = actionRaw === 'cancel-unlimited' || actionRaw === 'unlimited-overflow' ? actionRaw : '';
  const checkoutRaw = get('checkout');
  const checkout = checkoutRaw === 'success' || checkoutRaw === 'cancel' ? checkoutRaw : '';
  const go = get('go') === 'checkout' ? 'checkout' : '';
  const promo = normalizePromoInput(p.get('promo') || '');
  return { plan, mode, billing, payment, seats, src, action, checkout, go, promo };
}

/**
 * True when a /console/balance/ query string targets the Unlimited funnel or
 * return flow, so existing links and Stripe redirects route directly to the
 * dedicated Unlimited view while preserving every query param.
 * Plain Add balance top-ups use `?stripe=success|cancel`, never `?checkout=`.
 */
export function isUnlimitedDeepLink(search = '') {
  const p = parseUnlimitedFunnelParams(search);
  let rawPlan = '';
  try {
    rawPlan = String(new URLSearchParams(search || '').get('plan') || '').trim().toLowerCase();
  } catch {}
  if (rawPlan && rawPlan !== 'unlimited') return false;
  if (p.plan === 'unlimited') return true;
  if (p.checkout === 'success' || p.checkout === 'cancel') return true;
  if (p.action === 'cancel-unlimited' || p.action === 'unlimited-overflow') return true;
  return false;
}

/**
 * The checkout a ?go=checkout link asks to open right away, or '' when the
 * link is not a direct-checkout link. Crypto and legacy never auto-start.
 */
export function unlimitedAutoCheckoutKind(params = {}) {
  if (params.go !== 'checkout' || params.plan !== 'unlimited' || params.payment === 'crypto') return '';
  if (params.mode === 'trial') return 'trial';
  if (params.billing === 'monthly' || params.billing === 'annual') return params.billing;
  return '';
}

// What a go=checkout visit does on this render:
// - 'none': nothing to do (no go=checkout, or the buyer already picked a plan
//   on the card).
// - 'wait': account state is not loaded yet (no plan data, plan or catalog
//   fetch failed, trial eligibility unknown). Keep go=checkout and decide on a
//   later render.
// - 'skip': decided not to start checkout (existing subscription, sold out,
//   paused, or the offer shown is not what was clicked, such as a used trial).
// - 'trial' | 'monthly' | 'annual': start that checkout.
export function unlimitedAutoCheckoutDecision({
  params = {}, planData = null, sub = null, intentKind = '', catalogKnown = false, blocked = false, chosenKind = '',
} = {}) {
  if (params.go !== 'checkout' || chosenKind) return 'none';
  if (!planData || planData.unavailable || !catalogKnown || !sub) return 'wait';
  const asked = unlimitedAutoCheckoutKind(params);
  if (!asked || sub.hasSubscription || blocked) return 'skip';
  if (asked === 'trial' && sub.trialEligible == null) return 'wait';
  if (intentKind !== asked) return 'skip';
  return asked;
}

/** Shown where the plan would be sold to an account Malibu does not renew it for. */
export const UNLIMITED_NOT_AVAILABLE_MESSAGE = 'The Unlimited Plan is not available for this account. Pay as you go still works.';

/** Shown where a plan would be sold to an account that can have no plan. */
export const SUBSCRIPTIONS_NOT_AVAILABLE_MESSAGE = 'Subscriptions are not available for this account. Questions: team@malibu.tech';

/**
 * Why Unlimited card checkout is off, or ''. It disables the card button and
 * ?go=checkout; paying from the balance is separate.
 */
export function unlimitedCheckoutUnavailableReason({ hasCatalog, salesEnabled, soldOut, renewalLocked, subscriptionsUnavailable } = {}, { cardsDisabled = false } = {}) {
  if (subscriptionsUnavailable) return SUBSCRIPTIONS_NOT_AVAILABLE_MESSAGE;
  if (renewalLocked) return UNLIMITED_NOT_AVAILABLE_MESSAGE;
  if (!hasCatalog) return 'Unlimited Plan availability could not be checked. Refresh in a moment.';
  if (!salesEnabled) return 'Unlimited Plan sales are paused right now.';
  if (soldOut) return 'Unlimited Plan capacity is temporarily full right now. Try again shortly.';
  if (cardsDisabled) return 'Card payments are not available for this account.';
  return '';
}

/** Funnel params that balance.js removes from the URL once handled. */
export const UNLIMITED_FUNNEL_PARAM_KEYS = Object.freeze(['billing', 'payment', 'seats', 'src', 'action', 'checkout', 'go']);

/**
 * The checkout the buyer asked for, after flags and trial eligibility.
 * kind: 'trial' | 'monthly' | 'annual' | 'crypto' | 'legacy'.
 * 'legacy' means card subscriptions are off: use today's 30d activation.
 */
export function resolveUnlimitedCheckoutIntent(params = {}, features = {}, status = null) {
  if (!features.cardSubscriptionEnabled) {
    return { kind: 'legacy', seats: 1, note: '' };
  }
  const seats = clampSeats(params.seats);
  if (params.payment === 'crypto' && features.cryptoPayEnabled) {
    return { kind: 'crypto', seats: 1, note: '' };
  }
  if (params.billing === 'annual') {
    return features.annualEnabled
      ? { kind: 'annual', seats, note: '' }
      : { kind: 'monthly', seats, note: 'Annual billing is not available yet, so this is the monthly plan.' };
  }
  const wantsTrial = params.mode === 'trial' || (!params.billing && !params.payment);
  if (wantsTrial && features.trialEnabled) {
    if (status && status.trialEligible === false) {
      return { kind: 'monthly', seats, note: 'This account or card already used its $1 trial, so checkout starts the monthly plan.' };
    }
    return { kind: 'trial', seats: 1, note: seats > 1 ? 'The $1 trial covers 1 seat. Add a second seat once the plan is active.' : '' };
  }
  if (params.mode === 'trial') {
    return { kind: 'monthly', seats, note: 'The $1 trial is not available right now, so this is the monthly plan.' };
  }
  return { kind: 'monthly', seats, note: '' };
}

/**
 * Notice for the top of Billing when a buyer pressed a $1 button but the
 * account already used its $1 day, so Stripe did not open. '' for everyone else.
 * mode: unlimitedCardMode(); trialSold: the plan catalog still sells the $1 day.
 */
export function unlimitedTrialUsedNoticeHtml({ params = {}, features = {}, sub = {}, mode = '', trialSold = false, blocked = false } = {}) {
  if (params.mode !== 'trial' || mode !== 'offer' || !trialSold || sub.trialEligible !== false || sub.trialCardRefused) return '';
  const intent = resolveUnlimitedCheckoutIntent(params, features, sub);
  if (!features.trialEnabled || intent.kind !== 'monthly') return '';
  return `<div class="billing-notice"><strong>You already used your ${money(PRICING.trialUsd)} day</strong><p>Each account gets one. Nothing was charged.${blocked ? '' : ` You can still get Unlimited for ${money(PRICING.monthlyUsd)} below.`}</p></div>`;
}

/** Use rules shown next to the checkout button; full text is in the Terms. */
export const UNLIMITED_USE_RULES = 'Each seat is for one person\u2019s own use. No reselling, no shared team keys and no production app backends.';
export const UNLIMITED_RULES_URL = '/terms/#unlimited';

function unlimitedRulesHtml() {
  return `<p data-unl-rules>${esc(UNLIMITED_USE_RULES)} <a href="${UNLIMITED_RULES_URL}" target="_blank" rel="noopener">Plan rules</a></p>`;
}

/**
 * Plain-language renewal terms shown next to the checkout button. The text
 * names today's charge, the first renewal date and amount, and how to cancel.
 */
export function buildRenewalDisclosure(kind, seats = 1, nowMs = Date.now(), promoValidation = null) {
  const n = clampSeats(seats);
  const seatLabel = `${n} seat${n === 1 ? '' : 's'}`;
  const monthly = PRICING.monthlyUsd * n;
  const annual = PRICING.annualUsd * n;
  const cancel = 'Cancel in 1 click under Pricing & Billing in Console. The plan keeps working until the end of the time you paid for.';
  const validPromo = promoValidation && promoValidation.valid === true
    && (promoValidation.mode === kind || !promoValidation.mode)
    && (!promoValidation.seats || Number(promoValidation.seats) === n);
  if (kind === 'trial') {
    const renewIso = new Date(nowMs + PRICING.trialHours * 3_600_000).toISOString();
    return {
      today: `${money(PRICING.trialUsd)} today for ${PRICING.trialHours} hours (1 seat).`,
      renewal: `Then ${money(PRICING.monthlyUsd)} a month, charged automatically to the same card from about ${formatUtc(renewIso)} and every month after, unless you cancel before then.`,
      cancel: `${cancel} One trial per card and account.`,
    };
  }
  if (kind === 'annual') {
    if (validPromo) {
      const firstUsd = formatCentsUsd(promoValidation.net_cents);
      const savedUsd = formatCentsUsd(promoValidation.discount_cents);
      const listUsd = formatCentsUsd(promoValidation.subtotal_cents);
      const code = normalizePromoInput(promoValidation.code);
      return {
        today: `${firstUsd} today for 1 year (${seatLabel}, ${code} saves ${savedUsd} off ${listUsd}).`,
        renewal: `Renews automatically every year at ${listUsd} until you cancel.`,
        cancel,
      };
    }
    return {
      today: `${money(annual)} today for 1 year (${seatLabel}).`,
      renewal: `Renews automatically every year at ${money(annual)} until you cancel.`,
      cancel,
    };
  }
  if (validPromo) {
    const firstUsd = formatCentsUsd(promoValidation.net_cents);
    const savedUsd = formatCentsUsd(promoValidation.discount_cents);
    const listUsd = formatCentsUsd(promoValidation.subtotal_cents);
    const code = normalizePromoInput(promoValidation.code);
    return {
      today: `${firstUsd} today for 1 month (${seatLabel}, ${code} saves ${savedUsd} off ${listUsd}).`,
      renewal: `Renews automatically every month at ${listUsd} until you cancel.`,
      cancel,
    };
  }
  return {
    today: `${money(monthly)} today for 1 month (${seatLabel}).`,
    renewal: `Renews automatically every month at ${money(monthly)} until you cancel.`,
    cancel,
  };
}

/** Normalizes the subscription fields of GET /v1/plans/me (planData.unlimited). */
export function parseUnlimitedSubscription(planData, nowMs = Date.now()) {
  const raw = planData?.unlimited || {};
  const status = String(raw.subscription_status || '').trim().toLowerCase();
  const hasSubscription = Boolean(status) && status !== 'canceled' && status !== 'incomplete_expired';
  // subscription_seats = seats on the card subscription (a decrease shows
  // here before it applies); agents = seats entitled right now.
  const seatsRaw = raw.subscription_seats ?? raw.agents ?? 1;
  const seats = clampSeats(seatsRaw, Math.max(PRICING.maxSeats, Number(seatsRaw) || 1));
  const entitledSeats = clampSeats(raw.agents ?? seatsRaw, Math.max(PRICING.maxSeats, Number(raw.agents) || 1));
  const perDay = Math.max(0, Number(raw.fair_use_units_per_day) || 0);
  const used24h = Math.max(0, Number(raw.fair_use_units_24h) || 0);
  const fastPct = perDay > 0 ? Math.min(100, Math.round((used24h / perDay) * 100)) : 0;
  const mode = String(raw.subscription_mode || '').trim().toLowerCase();
  const interval = mode === 'annual' ? 'year' : 'month';
  const lane = String(raw.lane || '').trim().toLowerCase();
  // subscription_mode stays 'trial' until the first monthly invoice is paid, so
  // only the status says whether the trial is still running.
  const trialActive = Boolean(raw.trial_active) || status === 'trialing';
  const pastDue = status === 'past_due' || status === 'unpaid';
  // A live subscription without a paid period: the payment failed (pastDue) or
  // is not in yet (Stripe can already report the subscription as active).
  const unpaid = hasSubscription && !trialActive && (pastDue ? !raw.active : raw.active === false);
  const trialCardRefused = Boolean(raw.trial_card_refused_utc);
  const trialEligibleKnown = typeof raw.trial_eligible === 'boolean';
  const renewalIso = String(raw.renewal_date_utc || raw.paid_through_utc || raw.period_end_utc || '').trim();
  const resetIsoRaw = String(raw.daily_reset_utc || '').trim();
  const resetIso = Number.isFinite(Date.parse(resetIsoRaw)) ? resetIsoRaw : '';
  const rawRolloff = Number(raw.daily_reset_rolloff_units);
  const resetRolloffUnits = resetIso && Number.isFinite(rawRolloff) && rawRolloff > 0 ? rawRolloff : 0;
  const nextAdmitIso = String(raw.next_admit_utc || '').trim();
  // Slow-lane backlog (deferred debt). The API sends it only in the slow lane
  // with backlog pacing on; slow_lane_deferred_max_units marks it as reported,
  // so an older API (no field) shows nothing.
  const backlogMax = Number(raw.slow_lane_deferred_max_units);
  const backlogReported = Number.isFinite(backlogMax) && backlogMax > 0;
  const rawBacklogPct = Number(raw.slow_lane_debt_pct);
  const rawInflight = Number(raw.slow_lane_inflight_limit);
  return {
    hasSubscription,
    status,
    active: Boolean(raw.active),
    pastDue,
    unpaid,
    trialActive,
    trialEnded: mode === 'trial' && !trialActive && status !== 'incomplete',
    trialEndsIso: String(raw.trial_ends_utc || '').trim(),
    trialEligible: trialEligibleKnown ? raw.trial_eligible : null,
    // Set for an hour after Stripe refused a trial payment on a used card.
    trialCardRefused,
    // The refused payment's own subscription, which Stripe keeps open until its
    // Checkout page ends. Nothing was charged and no plan started.
    refusedTrialOpen: unpaid && trialCardRefused && mode === 'trial' && status === 'incomplete',
    cancelAtPeriodEnd: Boolean(raw.cancel_at_period_end),
    // Malibu does not renew this plan. Without a running plan it cannot be bought.
    renewalLocked: raw.renewal_locked === true,
    // The account cannot start, resume or extend any plan.
    subscriptionsUnavailable: raw.subscriptions_unavailable === true,
    renewalIso,
    renewalPassed: Date.parse(renewalIso) <= nowMs,
    interval,
    seats,
    entitledSeats,
    streams: Math.max(1, Number(raw.max_concurrent_slots) || entitledSeats * PRICING.concurrentStreamsPerSeat),
    priceUsd: (interval === 'year' ? PRICING.annualUsd : PRICING.monthlyUsd) * seats,
    perDay,
    used24h,
    fastPct,
    slowLane: lane === 'slow' || (lane === '' && Boolean(raw.slow_lane)),
    metered: lane === 'metered',
    slowLaneUnitsPerHour: Math.max(0, Number(raw.slow_lane_units_per_hour) || 0),
    nextAdmitIso: Number.isFinite(Date.parse(nextAdmitIso)) && Date.parse(nextAdmitIso) > nowMs ? nextAdmitIso : '',
    resetIso,
    resetRolloffUnits,
    backlogReported,
    backlogPct: backlogReported && Number.isFinite(rawBacklogPct) ? Math.min(1000, Math.max(0, Math.floor(rawBacklogPct))) : 0,
    backlogWarning: backlogReported && raw.slow_lane_debt_warning === true,
    backlogInflight: backlogReported && Number.isFinite(rawInflight) && rawInflight > 0 ? Math.floor(rawInflight) : 0,
    requests: Math.max(0, Number(raw.requests) || 0),
    promptTokens: Math.max(0, Number(raw.prompt_tokens) || 0),
    cachedPromptTokens: Math.max(0, Number(raw.cached_prompt_tokens) || 0),
    completionTokens: Math.max(0, Number(raw.completion_tokens) || 0),
    periodStartIso: String(raw.period_start_utc || '').trim(),
  };
}

/**
 * Early warning when the slow-lane backlog nears its limit (empty unless the
 * API reports the warning). Says what happens to requests, that it clears by
 * itself, and offers PAYG overflow when it is off.
 */
export function slowLaneBacklogHtml(sub, { overflowActive = false } = {}) {
  if (!sub || !sub.slowLane || !sub.backlogWarning) return '';
  const atLimit = sub.backlogPct >= 100;
  const parallel = sub.backlogInflight > 0
    ? ` Requests now run ${sub.backlogInflight === 1 ? 'one at a time' : `up to ${sub.backlogInflight} at a time`}.`
    : '';
  const lead = atLimit
    ? 'Your paced-speed backlog is full, so new requests wait until part of it clears.'
    : `Your paced-speed backlog is at ${sub.backlogPct}% of its limit, so waits between requests are getting longer.`;
  const clears = ' It drains on its own over time, and sending fewer requests clears it sooner.';
  const action = overflowActive
    ? ''
    : ' <button type="button" class="unl-link-btn" data-unl-backlog-overflow>Run paced requests on PAYG credits</button>';
  return `<div class="unl-lane-cue unl-warn" role="status" data-unl-backlog>${esc(lead + parallel + clears)}${action}</div>`;
}

export function isSafeStripePortalUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || '').trim());
    if (u.protocol !== 'https:' || u.username || u.password) return false;
    return u.hostname.toLowerCase() === 'billing.stripe.com';
  } catch {
    return false;
  }
}

// Account ids with no recoverable login: keyless prepaid accounts
// (POST /v1/balance/account) and instant-signup email keys. Their only key
// lives in one browser, so a lost key would strand a paid plan. Unlimited
// checkout needs a GitHub, Google or wallet sign-in instead; the gateway
// refuses these with unlimited_sign_in_required too. PAYG is unchanged.
const NO_RECOVERABLE_LOGIN_PREFIXES = Object.freeze(['prepaid_', 'acct_inst_']);

/** True when the account behind the current key cannot sign in again. */
export function unlimitedNeedsSignIn(accountId) {
  const id = String(accountId || '');
  return NO_RECOVERABLE_LOGIN_PREFIXES.some((p) => id.startsWith(p));
}

/**
 * Whether the offer card must ask for sign-in, from the GET /v1/balance body
 * (its top-level account_id, the same field the Base deposit flow signs).
 * Unknown (no balance yet) is false: the gateway still refuses the purchase.
 */
export function unlimitedOfferNeedsSignIn(balance) {
  return unlimitedNeedsSignIn(balance?.account_id);
}

// In-app browsers (Telegram, Instagram, Facebook, TikTok, LINE, WeChat, ...)
// often keep their own storage and drop it, so a Console sign-in made there
// can be lost after paying.
const IN_APP_BROWSER_RE = /\b(Telegram|Instagram|FBAN|FBAV|FB_IAB|musical_ly|BytedanceWebview|TikTok|\bLine\/\d|MicroMessenger|Snapchat|LinkedInApp|Pinterest)/i;

/** True when the user agent looks like an app's built-in browser. */
export function isInAppBrowser(userAgent = '') {
  return IN_APP_BROWSER_RE.test(String(userAgent || ''));
}

export const UNLIMITED_IN_APP_BROWSER_HINT = 'You are in an app\u2019s built-in browser, which can lose your sign-in. Open this page in Safari or Chrome before you pay.';

export const UNLIMITED_CHECKOUT_SUCCESS_MESSAGE = 'Checkout complete. Your Unlimited Plan turns on once Stripe confirms the payment, usually within a few seconds; refresh this page if it has not appeared. Your API key is in Console \u2192 Keys, tied to the GitHub, Google or wallet sign-in you used, so you can sign in on any browser to get it.';

export const UNLIMITED_WALLET_SUCCESS_MESSAGE = 'Payment complete. Your 30 days of the Unlimited Plan start once Stripe confirms it, usually within a few seconds; refresh this page if the plan has not appeared. If it could not start, the money is on your balance and you can use it to buy the plan. Your API key is in Console \u2192 Keys.';

export const UNLIMITED_TRIAL_CARD_REFUSED_MESSAGE = 'This card was already used for a trial. You can start the monthly plan or top up.';

function inAppHintHtml(show) {
  return show ? `<p class="hint unl-warn" data-unl-inapp>${esc(UNLIMITED_IN_APP_BROWSER_HINT)}</p>` : '';
}

/** Message for a failed checkout / cancel / seats / portal call. */
export function formatUnlimitedSubscriptionError(err, fallback) {
  const code = String(err?.body?.error?.code || err?.code || '').trim().toLowerCase();
  switch (code) {
    case 'trial_already_used':
      return 'This account or card already used its $1 trial. Start the monthly plan instead.';
    case 'plan_already_active':
      return 'You already have an active Unlimited Plan. Manage it below.';
    case 'plan_sold_out':
      return 'Unlimited Plan capacity is temporarily full right now. Try again shortly.';
    case 'plan_sales_closed':
      return 'Unlimited Plan sales are paused right now.';
    case 'mode_unavailable':
      return 'That billing option is not available right now. Choose monthly instead.';
    case 'plan_checkout_unavailable':
      return 'Card checkout for the Unlimited Plan is not available right now. Try again later or pay from your balance.';
    case 'seats_unavailable_in_trial':
      return 'Seats can change once the trial converts to the monthly plan.';
    case 'invalid_seats':
      return `Choose between 1 and ${PRICING.maxSeats} seats.`;
    case 'card_payments_disabled':
      return 'Card payments are not available for this account. Crypto top-ups still work.';
    case 'card_payments_paused':
      return `${cardPaymentsPausedCopy(err)} To start now, top up with crypto and pay from your balance.`;
    case 'stripe_account_frozen':
      return 'Card billing is paused on this account while a payment dispute is open.';
    case 'unlimited_sign_in_required':
      return 'Sign in with GitHub, Google, or a crypto wallet to subscribe. Keys created without signing in cannot buy the Unlimited Plan, because a lost key cannot be recovered.';
    case 'plan_not_found':
      return 'No card subscription was found on this account. Refresh the page.';
    case 'not_found':
      // The API does not serve this route (yet): its text says nothing useful.
      return fallback;
    case 'plan_not_resumable':
      return 'Renewal cannot be turned back on for this plan. Refresh the page to see its latest status.';
    case 'plan_not_renewed':
      return 'Malibu does not renew this plan for your account, so it cannot be turned back on or bought again. Pay as you go still works.';
    case 'subscriptions_unavailable':
      return SUBSCRIPTIONS_NOT_AVAILABLE_MESSAGE;
    case 'billing_portal_unavailable':
      return 'The billing portal is available after your first card payment.';
    case 'stripe_upstream_error':
      return 'Card billing is temporarily unavailable. Try again shortly.';
    case 'invalid_mode':
    case 'invalid_attribution':
    case 'invalid_redirect_url':
    case 'invalid_json':
      return 'Checkout could not start because of a Console error. Refresh the page and try again.';
    default:
      if (code.startsWith('promo_')) return formatPromoError(err, fallback);
      return err?.message || fallback;
  }
}

function seatStepperHtml({ seats, min = 1, max = PRICING.maxSeats, disabled = false, label = 'Seats' }) {
  const n = clampSeats(seats, max);
  return `<div class="unl-seats" role="group" aria-label="${esc(label)}">
      <span class="unl-seats-lbl">${esc(label)}</span>
      <button type="button" class="unl-seats-btn" data-unl-seat-step="-1" aria-label="Remove a seat" ${disabled || n <= min ? 'disabled' : ''}>&minus;</button>
      <output class="unl-seats-val" data-unl-seat-value aria-live="polite">${n}</output>
      <button type="button" class="unl-seats-btn" data-unl-seat-step="1" aria-label="Add a seat" ${disabled || n >= max ? 'disabled' : ''}>+</button>
      <span class="unl-seats-meta">${n * PRICING.concurrentStreamsPerSeat} concurrent streams</span>
    </div>`;
}

const payIcon = (body) => `<svg viewBox="0 0 24 18" fill="none" aria-hidden="true">${body}</svg>`;

/** Icons of the payment list. They sit on a white tile in both themes. */
export const PAY_ICONS = Object.freeze({
  card: payIcon('<rect x="2" y="2" width="20" height="14" rx="2.5" stroke="#22303e" stroke-width="1.6"/><path d="M2 6.6h20" stroke="#22303e" stroke-width="2.4"/>'),
  alipay: '<span style="color:#1677ff" aria-hidden="true">支</span>',
  wechat_pay: payIcon('<ellipse cx="9.5" cy="7" rx="7.5" ry="6" fill="#1aad19"/><ellipse cx="16.5" cy="11" rx="6" ry="5" fill="#1aad19" stroke="#fff" stroke-width="1.2"/>'),
  base_usdc: '<span style="color:#2775ca" aria-hidden="true">$</span>',
  tron_trc20: '<span style="color:#26a17b" aria-hidden="true">₮</span>',
  stripe_card: '<span style="color:#1677ff" aria-hidden="true">支</span>',
  balance: '<span style="color:#ba3c28" aria-hidden="true">M</span>',
});

const WALLET_METHODS = Object.freeze(['alipay', 'wechat_pay']);

/**
 * The ways to pay for Unlimited, in the order shown. Everything but the card
 * buys 30 days once. Alipay and WeChat Pay follow the plan catalog
 * (walletEnabled); until then they pay through a Stripe balance top-up
 * (stripeTopup). Crypto and the balance buy balanceSeats seats, which the API
 * sets, not the buyer.
 */
export function unlimitedPayMethods({
  kind = 'monthly', withCard = true, walletEnabled = false, cryptoEnabled = false, baseEnabled = true, tronEnabled = false,
  stripeTopup = false, balanceUsd = 0, balanceSeats = 1, cardsDisabled = false, phone = false,
} = {}) {
  const once = '30 days, no renewal';
  const rows = [];
  if (withCard) {
    rows.push({ id: 'card', name: 'Card', note: 'Also Apple Pay, Google Pay and Link', tag: kind === 'annual' ? 'Renews yearly' : kind === 'trial' ? `Then ${money(PRICING.monthlyUsd)} a month` : 'Renews monthly', disabled: cardsDisabled });
  }
  if (kind === 'trial') return rows;
  if (walletEnabled && !cardsDisabled) {
    rows.push({ id: 'alipay', name: 'Alipay 支付宝', note: 'Pay in the Alipay app', tag: once });
    rows.push({ id: 'wechat_pay', name: 'WeChat Pay 微信支付', note: phone ? 'Open this page on a computer to scan the code' : 'Scan a code with your phone. Mainland China only, with any VPN off', tag: once, disabled: phone });
  }
  if (cryptoEnabled) {
    const price = PRICING.monthlyUsd * balanceSeats;
    if (Number(balanceUsd) >= price) {
      rows.push({ id: 'balance', name: 'Your balance', note: `${formatCentsUsd(Math.floor(Number(balanceUsd) * 100))} ready to use`, tag: once });
    } else {
      if (stripeTopup && !walletEnabled && !cardsDisabled) rows.push({ id: 'stripe_card', name: 'Alipay or WeChat Pay', note: 'On the Stripe page, added to your balance first', tag: once });
      if (baseEnabled) rows.push({ id: 'base_usdc', name: 'USDC', note: 'On the Base network, added to your balance first', tag: once });
      if (tronEnabled) rows.push({ id: 'tron_trc20', name: 'USDT', note: 'On the Tron network, added to your balance first', tag: once });
    }
  }
  return rows;
}

/** The picked method if it can be used, else the first one that can. */
export function pickPayMethod(methods, wanted) {
  const open = methods.filter((m) => !m.disabled);
  // A balance that now covers the price replaces the crypto rows.
  const alias = !open.some((m) => m.id === wanted) && ['stripe_card', 'base_usdc', 'tron_trc20', 'balance'].includes(wanted)
    ? open.find((m) => ['balance', 'base_usdc'].includes(m.id)) : null;
  return (open.find((m) => m.id === wanted) || alias || open[0] || methods[0])?.id || '';
}

export function unlimitedPayListHtml(methods, picked, { disabled = false } = {}) {
  return `<fieldset class="pay-list">
      <legend>Pay with</legend>
      ${methods.map((m) => `<label class="pay-row ${m.disabled ? 'is-off' : ''}">
        <input type="radio" name="unl-pay-method" value="${esc(m.id)}" data-unl-method ${m.id === picked && !m.disabled ? 'checked' : ''} ${m.disabled || disabled ? 'disabled' : ''} />
        <span class="pay-ico">${PAY_ICONS[m.id] || ''}</span>
        <span class="pay-text"><strong>${esc(m.name)}</strong><small>${esc(m.note)}</small></span>
        <span class="pay-tag">${esc(m.tag)}</span>
      </label>`).join('')}
    </fieldset>`;
}

/**
 * The button for a one-time method. Alipay and WeChat Pay open Stripe; crypto
 * and the balance use the 30-day activation, with the deposit network picked.
 */
export function unlimitedOncePayButtonHtml({ method, seats = 1, balanceSeats = 1, disabled = false } = {}) {
  const off = disabled ? 'disabled' : '';
  if (WALLET_METHODS.includes(method)) {
    const name = method === 'alipay' ? 'Alipay' : 'WeChat Pay';
    return `<button type="button" class="btn" data-unl-wallet="${method}" data-unl-wallet-seats="${seats}" ${off}>${esc(`Pay ${money(PRICING.monthlyUsd * seats)} with ${name}`)}</button>`;
  }
  const names = { stripe_card: 'Alipay or WeChat Pay', base_usdc: 'USDC', tron_trc20: 'USDT', balance: 'your balance' };
  if (!names[method]) return '';
  const rail = method === 'balance' ? '' : `data-pass-rail="${method}"`;
  return `<button type="button" class="btn" data-pass-subscribe="${esc(UNLIMITED_PLAN.id)}" ${rail} ${off}>${esc(`Pay ${money(PRICING.monthlyUsd * balanceSeats)} with ${names[method]}`)}</button>`;
}

export const UNLIMITED_ONCE_TERMS = 'One payment for 30 days. It does not renew automatically. You can renew in the last 7 days.';

/**
 * The buy card while the account has no card subscription.
 * state: { kind, seats, note, features, busy, highlighted, unavailableReason,
 *          signInRequired, inAppBrowser, trialCardRefused, method,
 *          walletEnabled, baseEnabled, tronEnabled, stripeTopup, balanceUsd, cardsDisabled,
 *          saleClosed, phone }
 * signInRequired (a key with no recoverable login) swaps every way to pay for
 * a "Sign in to subscribe" button.
 */
export function renderUnlimitedOfferHtml(state = {}) {
  const f = state.features || {};
  const kind = state.cardsDisabled ? 'monthly' : state.kind === 'annual' || state.kind === 'trial' ? state.kind : 'monthly';
  const methods = unlimitedPayMethods({
    kind,
    walletEnabled: state.walletEnabled,
    cryptoEnabled: f.cryptoPayEnabled,
    baseEnabled: state.baseEnabled,
    tronEnabled: state.tronEnabled,
    stripeTopup: state.stripeTopup,
    balanceUsd: state.balanceUsd,
    cardsDisabled: state.cardsDisabled,
    phone: state.phone,
  });
  // A yearly plan renews, so only the card can pay for it.
  const method = kind === 'monthly' ? pickPayMethod(methods, state.method || 'card') : 'card';
  const byCard = method === 'card';
  const byWallet = WALLET_METHODS.includes(method);
  const seats = kind === 'trial' || !(byCard || byWallet) ? 1 : clampSeats(state.seats);
  const promo = state.promo && typeof state.promo === 'object' ? state.promo : null;
  const promoResult = promo?.result && promo.result.valid === true
    && kind !== 'trial'
    && (promo.result.mode === kind || !promo.result.mode)
    && (!promo.result.seats || Number(promo.result.seats) === seats)
    ? promo.result
    : null;
  const d = byCard
    ? buildRenewalDisclosure(kind, seats, state.nowMs ?? Date.now(), promoResult)
    : { today: `${money(PRICING.monthlyUsd * seats)} for 30 days (${seats} seat${seats === 1 ? '' : 's'}).`, renewal: UNLIMITED_ONCE_TERMS, cancel: '' };
  const priceMain = !byCard
    ? `${money(PRICING.monthlyUsd * seats)}<span> / 30 days</span>`
    : kind === 'annual'
    ? (promoResult
      ? `<s class="unl-price-was">${esc(formatCentsUsd(promoResult.subtotal_cents))}</s> ${esc(formatCentsUsd(promoResult.net_cents))}<span> / first yr</span>`
      : `${money(PRICING.annualUsd * seats)}<span> / year</span>`)
    : kind === 'trial'
      ? `${money(PRICING.trialUsd)}<span> for ${PRICING.trialHours}h, then ${money(PRICING.monthlyUsd)}/mo</span>`
      : (promoResult
        ? `<s class="unl-price-was">${esc(formatCentsUsd(promoResult.subtotal_cents))}</s> ${esc(formatCentsUsd(promoResult.net_cents))}<span> / first mo</span>`
        : `${money(PRICING.monthlyUsd * seats)}<span> / month</span>`);
  const blocked = Boolean(state.unavailableReason);
  const ctaLabel = kind === 'trial'
    ? `Start ${money(PRICING.trialUsd)} trial`
    : kind === 'annual'
      ? (promoResult ? `Subscribe (${formatCentsUsd(promoResult.net_cents)} first yr)` : `Subscribe (${money(PRICING.annualUsd * seats)}/yr)`)
      : (promoResult ? `Subscribe (${formatCentsUsd(promoResult.net_cents)} first mo)` : `Subscribe (${money(PRICING.monthlyUsd * seats)}/mo)`);
  const billingToggle = f.annualEnabled && kind !== 'trial' && byCard ? `<div class="unl-cycle" role="group" aria-label="Billing period">
        <button type="button" class="unl-cycle-btn" data-unl-kind="monthly" aria-pressed="${kind !== 'annual'}">Monthly</button>
        <button type="button" class="unl-cycle-btn" data-unl-kind="annual" aria-pressed="${kind === 'annual'}">Annual · ${PRICING.annualMonthsFree} months free</button>
      </div>` : '';
  // The $1 day or the plan itself. Without a trial there is nothing to pick.
  const trialOpen = f.trialEnabled && !state.cardsDisabled && state.trialEligible !== false && !promo?.code;
  const others = [(state.walletEnabled || (state.stripeTopup && f.cryptoPayEnabled)) && !state.cardsDisabled ? 'Alipay, WeChat Pay' : '', f.cryptoPayEnabled ? 'crypto' : ''].filter(Boolean);
  const paidWith = others.length ? `Card, ${others.join(' or ')}.`.replace('Card, crypto', 'Card or crypto') : 'By card.';
  const startHtml = trialOpen ? `<div class="unl-start" role="group" aria-label="How to start">
        <button type="button" class="unl-start-btn" data-unl-kind="trial" aria-pressed="${kind === 'trial'}"><b>${money(PRICING.trialUsd)} for a day</b><span>Card only. Then ${money(PRICING.monthlyUsd)} a month, cancel anytime.</span></button>
        <button type="button" class="unl-start-btn" data-unl-kind="monthly" aria-pressed="${kind !== 'trial'}"><b>${money(PRICING.monthlyUsd)}</b><span>${esc(paidWith)}</span></button>
      </div>` : '';

  // Money already on the balance must not be missed behind the $1 day.
  const fromBalanceHtml = kind === 'trial' && f.cryptoPayEnabled && !state.signInRequired && !state.saleClosed && Number(state.balanceUsd) >= PRICING.monthlyUsd
    ? `<p class="hint">You have ${formatCentsUsd(Math.floor(Number(state.balanceUsd) * 100))} on your balance. <button type="button" class="unl-link-btn" data-unl-kind="monthly" data-unl-from-balance ${state.busy ? 'disabled' : ''}>Use ${money(PRICING.monthlyUsd)} of it for 30 days</button></p>`
    : '';

  let promoHtml = '';
  if (!state.signInRequired && promo && byCard) {
    if (kind === 'trial') {
      promoHtml = promo.code
        ? `<p class="hint unl-promo-trial-note">Promo code <strong>${esc(promo.code)}</strong> applies to monthly or annual billing. <button type="button" class="unl-link-btn" data-unl-kind="monthly">Switch to Monthly</button></p>`
        : `<p class="hint unl-promo-trial-note"><button type="button" class="unl-link-btn" data-unl-promo-toggle>Have a promo code? Use on Monthly or Annual</button></p>`;
    } else if (!promo.open && !promo.code && !promo.error) {
      promoHtml = `<div class="unl-promo-box"><button type="button" class="unl-link-btn" data-unl-promo-toggle>Have a promo code?</button></div>`;
    } else {
      const statusText = promo.checking
        ? 'Checking code…'
        : promo.error
          ? promo.error
          : promoResult
            ? formatUnlimitedPromoSummary(promoResult, { mode: kind })
            : '';
      const hint = creatorHint(state.referred ? { referred: true } : {});
      promoHtml = `<div class="unl-promo-box" data-unl-promo-box>
        <div class="unl-promo-row">
          <input type="text" class="unl-promo-input" data-unl-promo-input maxlength="32" autocomplete="off" spellcheck="false" value="${esc(promo.code || '')}" placeholder="PROMO CODE" aria-label="Unlimited promo code" ${state.busy ? 'disabled' : ''} />
          <button type="button" class="btn ghost sm" data-unl-promo-apply ${state.busy || promo.checking ? 'disabled' : ''}>${promo.checking ? 'Checking…' : 'Apply'}</button>
          ${(promo.code || promoResult || promo.error) ? `<button type="button" class="btn ghost sm" data-unl-promo-clear ${state.busy ? 'disabled' : ''}>Clear</button>` : ''}
        </div>
        ${statusText ? `<p class="hint unl-promo-status${promo.error ? ' err' : promoResult ? ' ok' : ''}" role="status">${esc(statusText)}</p>` : ''}
        ${hint ? `<p class="hint">${hint}</p>` : ''}
      </div>`;
    }
  }

  const payButton = byCard
    ? `<button type="button" class="btn" data-unl-checkout="${esc(kind)}" ${state.busy || blocked ? 'disabled' : ''}>${esc(ctaLabel)}</button>`
    : unlimitedOncePayButtonHtml({ method, seats, disabled: state.busy || (state.saleClosed ?? blocked) });
  const payNote = byCard || byWallet
    ? 'Secure checkout by Stripe'
    : method === 'balance'
      ? 'You confirm before anything is charged'
      : method === 'stripe_card' ? 'Next, you add the money to your balance' : 'Next, you send the payment to your deposit address';
  return `<div class="pass-unlimited-card unl-offer ${state.highlighted ? 'is-requested' : ''}" data-unl-offer>
      <div class="unl-offer-main">
        <h2>Get ${esc(UNLIMITED_FUNNEL_CONFIG.brand.planName)}</h2>
        <p class="pass-unlimited-sub">${esc(unlimitedStandardModel().name)}, ${PRICING.concurrentStreamsPerSeat} concurrent streams per seat, no monthly token cap. Very heavy days move to a slower lane.</p>
        <details class="unl-specs"><summary>What is included</summary><p class="pass-unlimited-sub">${PRICING.concurrentStreamsPerSeat} concurrent streams per seat, stackable up to ${PRICING.maxSeats} seats (${money(PRICING.monthlyUsd * PRICING.maxSeats)}/mo) on one account, with no 5-hour or weekly resets. Each seat includes ${formatUnits(PRICING.fairUseUnitsPerDay)} weighted full-speed units per rolling 24 hours (1x output and reasoning, 0.25x uncached input, 0.005x cached input), then runs in a server-side queued slow lane (${formatUnits(PRICING.slowLaneStartUnitsPerHour)} to ${formatUnits(PRICING.slowLaneFloorUnitsPerHour)} units/hr per seat) with retryable HTTP 429 (Retry-After + X-Should-Retry: true) if heavy sustained MAX-reasoning load exceeds the buffer.${unlimitedImageInputNote({ ...UNLIMITED_FUNNEL_CONFIG.features, ...f })} <a href="/unlimited/" class="pass-unlimited-link">Plan details ↗</a></p></details>
        ${startHtml}
        ${state.signInRequired ? '' : unlimitedPayListHtml(methods, method, { disabled: state.busy })}
        ${fromBalanceHtml}
        ${kind === 'trial' ? '' : `<div class="unl-offer-controls">
          ${billingToggle}
          ${byCard || byWallet ? seatStepperHtml({ seats, disabled: state.busy }) : `<span class="unl-seats-meta">1 seat, ${PRICING.concurrentStreamsPerSeat} concurrent streams</span>`}
        </div>`}
        ${promoHtml}
      </div>
      <div class="unl-offer-side">
        <div class="pass-unlimited-price">${priceMain}</div>
        <div class="unl-terms" data-unl-terms>
          <p><strong>${esc(d.today)}</strong> ${esc(d.renewal)}</p>
          ${d.cancel ? `<p>${esc(d.cancel)}</p>` : ''}
          ${state.note ? `<p class="unl-terms-note">${esc(state.note)}</p>` : ''}
        </div>
        ${state.signInRequired ? `<div class="unl-offer-actions">
          <button type="button" class="btn" data-unl-signin>Sign in to subscribe</button>
        </div>
        <p class="hint" data-unl-signin-note>This key has no sign-in to recover it, so it cannot buy the Unlimited Plan. Sign in with GitHub, Google, or a crypto wallet; your plan choice carries through. The key keeps working for pay-as-you-go.</p>` : `<div class="unl-offer-actions">
          ${payButton}
          <span class="unl-offer-secure">${payNote}</span>
        </div>`}
        ${state.trialCardRefused ? `<p class="hint unl-warn" role="status" data-unl-card-refused>${esc(UNLIMITED_TRIAL_CARD_REFUSED_MESSAGE)}</p>` : ''}
        ${blocked ? `<p class="hint unl-warn">${esc(state.unavailableReason)}</p>` : ''}
        ${inAppHintHtml(state.inAppBrowser)}
        <div class="unl-rules">${unlimitedRulesHtml()}</div>
      </div>
    </div>`;
}

export function laneMeterHtml(sub, { nowMs = Date.now(), busyBehavior = null } = {}) {
  const isSlowOrMetered = Boolean(sub.slowLane || sub.metered);
  const rawPct = isSlowOrMetered ? 100 : Math.round(Number(sub.fastPct) || 0);
  const pct = Math.min(100, Math.max(0, rawPct));
  const pctLeft = Math.min(100, Math.max(0, 100 - pct));
  const clock = sub.resetIso ? formatUtcClock(sub.resetIso) : '';
  const cd = sub.resetIso ? formatCountdown(sub.resetIso, nowMs) : '';
  const freed = sub.resetRolloffUnits > 0 ? `+${formatUnits(sub.resetRolloffUnits)}` : '';

  let leftHtml = '';
  let rightHtml = '';
  let detailTimeNote = '';

  if (sub.metered) {
    leftHtml = '<strong>Daily allowance used</strong> <span class="unl-lane-muted">· PAYG active</span>';
    if (clock) {
      const rightText = cd ? `Full speed in ${cd}` : `Full speed at ${clock}`;
      const rightTitle = freed
        ? `Full speed returns at ${clock} (${freed} units freed)`
        : `Full speed returns at ${clock}`;
      rightHtml = `<span class="unl-lane-right" title="${esc(rightTitle)}">${esc(rightText)}</span>`;
      detailTimeNote = freed
        ? ` Full speed returns at ${clock} (${freed} units freed).`
        : ` Full speed returns at ${clock}.`;
    } else {
      rightHtml = '<span class="unl-lane-right">Billed at PAYG rates</span>';
    }
  } else if (sub.slowLane) {
    leftHtml = '<strong>Unlimited (paced speed)</strong> <span class="unl-lane-muted">· 24h full-speed used</span>';
    if (clock) {
      const rightText = cd ? `Full speed in ${cd}` : `Full speed at ${clock}`;
      const rightTitle = freed
        ? `Full speed returns at ${clock} (${freed} units freed)`
        : `Full speed returns at ${clock}`;
      rightHtml = `<span class="unl-lane-right" title="${esc(rightTitle)}">${esc(rightText)}</span>`;
      detailTimeNote = freed
        ? ` Full speed returns at ${clock} (${freed} units freed).`
        : ` Full speed returns at ${clock}.`;
    } else {
      rightHtml = '<span class="unl-lane-right">Paced speed</span>';
    }
  } else {
    const usageMeta = sub.perDay > 0
      ? ` <span class="unl-lane-muted">· ${esc(`${formatUnits(sub.used24h)} / ${formatUnits(sub.perDay)} units (24h)`)}</span>`
      : '';
    leftHtml = `<strong>Full speed</strong>${usageMeta}`;
    if (sub.perDay > 0) {
      if (clock && sub.used24h > 0) {
        const rightReset = freed
          ? (cd ? `${freed} frees in ${cd}` : `${freed} frees at ${clock}`)
          : (cd ? `refills in ${cd}` : `refills at ${clock}`);
        const rightTitle = freed
          ? `Next rolloff: ${freed} units at ${clock}`
          : `Next refill at ${clock}`;
        rightHtml = `<span class="unl-lane-right" title="${esc(rightTitle)}"><strong>${pctLeft}% left</strong> <span class="unl-lane-muted">· ${esc(rightReset)}</span></span>`;
        detailTimeNote = freed
          ? ` Next rolloff: ${freed} units at ${clock}.`
          : ` Next refill at ${clock}.`;
      } else {
        rightHtml = `<span class="unl-lane-right"><strong>${pctLeft}% left</strong></span>`;
        if (clock) detailTimeNote = ` Next refill at ${clock}.`;
      }
    } else {
      rightHtml = '<span class="unl-lane-right"><strong>Active</strong></span>';
    }
  }

  let nextAdmitPrefix = '';
  if (sub.slowLane && sub.nextAdmitIso) {
    const admitClock = formatUtcClock(sub.nextAdmitIso);
    const admitCd = formatCountdown(sub.nextAdmitIso, nowMs);
    nextAdmitPrefix = admitCd
      ? `Next request in ${admitCd} (${admitClock}). `
      : `Next request at ${admitClock}. `;
    detailTimeNote = ` ${admitCd ? `Next request in ${admitCd} (${admitClock}).` : `Next request at ${admitClock}.`}${detailTimeNote}`;
  }

  const overflowActive = Boolean(
    busyBehavior && busyBehavior.busyBehavior === 'payg_overflow' && busyBehavior.slowLaneOverflow,
  );
  const cueHtml = sub.slowLane
    ? `<div class="unl-lane-cue${overflowActive ? ' is-active' : ''}">${esc(overflowActive
      ? 'PAYG overflow is on: paced requests run at full speed on your credit balance.'
      : `${nextAdmitPrefix}Keep running at $0 extra, or turn on PAYG overflow below for full speed now.`)}</div>`
    : '';
  const backlogHtml = slowLaneBacklogHtml(sub, { overflowActive });
  const paceNote = sub.slowLane && sub.slowLaneUnitsPerHour > 0
    ? ` Paced at ${formatUnits(sub.slowLaneUnitsPerHour)} units/hr.`
    : '';
  const ratioNote = 'Output tokens count 1:1, fresh input is 4x cheaper, and cached input is 200x cheaper (a 100k cached turn with 1k output uses less than 0.02% of your full-speed allowance). Each hour of usage expires 24 hours later (idle hours have nothing to roll off).';
  const detailsHtml = `<details class="unl-lane-details">
        <summary>How usage is counted</summary>
        <p>${esc((sub.perDay > 0
          ? `${formatUnits(sub.used24h)} of ${formatUnits(sub.perDay)} units used in the last 24h.${paceNote} ${ratioNote}`
          : ratioNote) + detailTimeNote)}</p>
      </details>`;
  const fillStyle = !isSlowOrMetered && pct > 0
    ? `width:${pct}%;background-size:${Math.max(100, Math.round((100 / pct) * 100))}% 100%`
    : `width:${pct}%`;
  return `<div class="unl-lane ${isSlowOrMetered ? 'is-slow' : ''}" data-unl-lane>
      <div class="unl-lane-head">
        <span class="unl-lane-left">${leftHtml}</span>
        ${rightHtml}
      </div>
      <div class="unl-lane-track" role="meter" aria-label="Rolling 24-hour full-speed allowance used" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}">
        <div class="unl-lane-fill" style="${fillStyle}"></div>
      </div>
      ${cueHtml}
      ${backlogHtml}
      ${detailsHtml}
    </div>`;
}

/**
 * Card for a trial that Stripe refused because of a used card, while that
 * payment is still open. The button closes it and shows the monthly offer,
 * whose terms the buyer reads before paying.
 */
function renderRefusedTrialHtml(state) {
  return `<div class="pass-unlimited-card unl-sub" data-unl-refused-trial>
      <div class="pass-unlimited-top">
        <div>
          <div class="pass-unlimited-kicker">Flat-rate subscription · ${esc(unlimitedStandardModel().name)}</div>
          <div class="pass-unlimited-title-row"><strong>${esc(UNLIMITED_FUNNEL_CONFIG.brand.planName)}</strong><span class="badge">Card declined</span></div>
          <p class="pass-unlimited-sub unl-warn" role="status" data-unl-card-refused>${esc(UNLIMITED_TRIAL_CARD_REFUSED_MESSAGE)}</p>
        </div>
        <div class="pass-unlimited-action">
          <div class="pass-unlimited-price">${money(PRICING.monthlyUsd)}<span> / month</span></div>
        </div>
      </div>
      <div class="unl-sub-actions">
        <button type="button" class="btn" data-unl-refused-monthly ${state.busy ? 'disabled' : ''}>Start monthly plan</button>
      </div>
      <p class="hint">The trial did not start and nothing was charged. You see the full terms before you pay.</p>
    </div>`;
}

/** What Console says after a cancel. after: parseUnlimitedSubscription() of the answer. */
export function unlimitedCancelledMessage(after = {}) {
  // An unpaid subscription ends at once: it has no paid time left to run.
  if (!after.hasSubscription) return 'Plan cancelled. There are no further charges.';
  const endLabel = formatUtc(after.renewalIso);
  return `Renewal cancelled. No further charges; the plan keeps working until ${endLabel || 'the end of the paid period'}.`;
}

export async function loadPlan(getPlan) {
  const plan = await getPlan();
  if (!plan || plan.unavailable) throw new Error('Could not load your plan. Reload the page and try again.');
  return plan;
}

/**
 * Ends the open payment of a refused trial, which blocks a new checkout, and
 * returns the plan after it. The buyer may have paid with another card since
 * the page loaded, so ask again first and leave a plan that has started alone.
 * A payment too new for the plan to show it keeps its time: the API checks
 * Stripe and only turns the renewal off, which refusedTrialClosedMessage() says.
 */
export async function closeRefusedTrial({ getPlan, cancel }) {
  const plan = await loadPlan(getPlan);
  if (!parseUnlimitedSubscription(plan).refusedTrialOpen) return plan;
  try {
    const res = await cancel();
    return res?.unlimited ? res : await loadPlan(getPlan);
  } catch (err) {
    // Stripe ended it in the meantime, which is what the buyer needs.
    if (err?.body?.error?.code === 'plan_not_found') return loadPlan(getPlan);
    throw err;
  }
}

/** What Console says after closeRefusedTrial(). now: the parsed plan. */
export function refusedTrialClosedMessage(now = {}) {
  if (!now.hasSubscription) return '';
  // Stripe already had a payment with another card that the plan did not show
  // yet, so the cancel turned off the renewal of a plan that runs.
  if (now.cancelAtPeriodEnd) return `Your plan started with another card and its renewal is now off.${now.renewalLocked || now.subscriptionsUnavailable ? '' : ' You can turn it back on here.'}`;
  return 'Your plan has changed. See its latest status here.';
}

/**
 * The card for an account with a card subscription.
 * state: { sub, pendingSeats, busy, highlightCancel, features }
 */
export function renderUnlimitedSubscriptionHtml(state = {}) {
  const sub = state.sub;
  if (!sub) return '';
  if (sub.refusedTrialOpen) return renderRefusedTrialHtml(state);
  // An account can hold more seats than the funnel sells (portal or
  // backend grant). Never clamp below what it has, so no change is
  // suggested until the buyer moves the stepper.
  const seatMax = Math.max(PRICING.maxSeats, sub.seats);
  const pending = clampSeats(state.pendingSeats ?? sub.seats, seatMax);
  const seatsChanged = pending !== sub.seats;
  const unit = sub.interval === 'year' ? 'yr' : 'mo';
  const seatUnit = sub.interval === 'year' ? PRICING.annualUsd : PRICING.monthlyUsd;
  let badgeText = 'Active';
  let badgeClass = 'pro';
  if (sub.pastDue) { badgeText = 'Payment failed'; badgeClass = ''; }
  else if (sub.unpaid) { badgeText = sub.status === 'paused' ? 'Paused' : 'Payment pending'; badgeClass = ''; }
  else if (sub.cancelAtPeriodEnd) { badgeText = 'Cancels at period end'; badgeClass = ''; }
  else if (sub.trialActive) { badgeText = 'Trial · Active'; }

  const renewDate = formatUtc(sub.renewalIso);
  const rows = [];
  if (sub.unpaid) {
    // The stored renewal date is the end of the unpaid month: never show it.
    rows.push(sub.trialEnded ? ['Trial', 'Ended'] : ['Plan', 'Paused until paid']);
    if (sub.cancelAtPeriodEnd) rows.push(['Renewal', 'Off']);
    else if (sub.status === 'incomplete') rows.push(['Payment', 'Not completed']);
    else rows.push(['Payment due', `${money(sub.priceUsd)}/${unit}`]);
  } else if (sub.trialActive && !sub.cancelAtPeriodEnd) {
    rows.push(['Trial ends', formatUtc(sub.trialEndsIso || sub.renewalIso) || '—']);
    rows.push(['Then', `${money(sub.priceUsd)}/${unit}, charged automatically`]);
  } else if (sub.cancelAtPeriodEnd) {
    rows.push(['Plan ends', renewDate || '—']);
    rows.push(['Renewal', 'Off, no further charges']);
  } else {
    rows.push(['Renews', renewDate || '—']);
    rows.push(['Next charge', `${money(sub.priceUsd)}/${unit}`]);
  }
  rows.push(['Seats', `${sub.seats} · ${sub.streams} concurrent streams`]);

  const seatLocked = state.busy || sub.cancelAtPeriodEnd || sub.trialActive || sub.pastDue || sub.unpaid;
  const seatHint = sub.trialActive
    ? 'Seats can change once the trial converts.'
    : sub.unpaid
    ? 'Seats can change once the payment goes through.'
    : sub.cancelAtPeriodEnd
      ? 'Seats are fixed while the plan is set to end.'
      : seatsChanged
        ? (pending > sub.seats
          ? `New total ${money(seatUnit * pending)}/${unit}. The prorated difference is charged now and the seat is added once it is paid.`
          : `New total ${money(seatUnit * pending)}/${unit} from your next renewal. This period keeps its current seats.`)
        : sub.entitledSeats !== sub.seats
          ? `${sub.entitledSeats} seat${sub.entitledSeats === 1 ? '' : 's'} until the next renewal, then ${sub.seats}.`
          : `${money(seatUnit)}/${unit} per seat (${PRICING.concurrentStreamsPerSeat} streams and ${formatUnits(PRICING.fairUseUnitsPerDay)} full-speed units/24h each), stackable on this account and API key.`;

  // Resuming agrees to a later charge, so the terms sit next to the button.
  // An unpaid period has nothing to resume (the API refuses it too).
  const canResume = canResumeUnlimited(sub);
  const resumeTerms = `Turn renewal back on to keep the plan. Nothing is charged now. ${money(sub.priceUsd)} is charged to your saved card ${renewDate ? `on ${renewDate}` : 'at the end of this period'} and every ${sub.interval} after, until you cancel.`;

  const notRenewedText = `Malibu does not renew this plan. It works until ${renewDate || 'the end of this period'}, and you will not be charged for it again. After that you can still use pay as you go.`;

  const over = sub.trialEnded ? 'Your trial has ended' : 'Your paid period has ended';
  const bill = `${money(sub.priceUsd)} payment`;
  let notice = '';
  if (sub.unpaid && sub.status === 'incomplete') {
    notice = 'Your first payment is not complete, so the plan has not started.';
  } else if (sub.unpaid && sub.status === 'paused') {
    notice = `${over} and no payment was made, so the plan is paused. Check your card in the billing portal.`;
  } else if (sub.unpaid && sub.cancelAtPeriodEnd) {
    notice = `${over} and the ${bill} ${sub.pastDue ? 'failed' : 'has not cleared'}. The plan is paused and renewal is off.`;
  } else if (sub.unpaid && sub.pastDue) {
    notice = `${over} and the ${bill} failed, so the plan is paused. Update your card in the billing portal. The plan restarts once the payment goes through.`;
  } else if (sub.unpaid) {
    notice = `${over} and the ${bill} has not cleared yet, so the plan is paused. It restarts once the payment clears. Some banks take about a day.`;
  } else if (sub.pastDue) {
    notice = 'Your last payment failed. Update the card in the billing portal to keep the plan.';
  }

  return `<div class="pass-unlimited-card is-active unl-sub ${state.highlightCancel ? 'is-requested' : ''}" data-unl-sub>
      <div class="pass-unlimited-top">
        <div>
          <div class="pass-unlimited-kicker">Your subscription · ${esc(unlimitedStandardModel().name)}</div>
          <div class="pass-unlimited-title-row"><strong>${esc(UNLIMITED_FUNNEL_CONFIG.brand.planName)}</strong><span class="badge ${badgeClass}">${esc(badgeText)}</span></div>
          ${notice ? `<p class="pass-unlimited-sub unl-warn">${esc(notice)}</p>` : ''}
        </div>
        <div class="pass-unlimited-action">
          <div class="pass-unlimited-price">${money(sub.priceUsd)}<span> / ${sub.interval === 'year' ? 'year' : 'month'}</span></div>
        </div>
      </div>
      <dl class="unl-sub-rows">
        ${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}
      </dl>
      ${sub.unpaid ? '' : laneMeterHtml(sub, { nowMs: state.nowMs, busyBehavior: state.busyBehavior })}
      <div class="unl-sub-seats">
        ${seatStepperHtml({ seats: pending, max: seatMax, disabled: seatLocked })}
        ${seatsChanged && !seatLocked ? `<button type="button" class="btn sm" data-unl-seats-save>Change to ${pending} seat${pending === 1 ? '' : 's'}</button>` : ''}
        <p class="hint">${esc(seatHint)}</p>
      </div>
      <p class="hint" data-unl-key-home>${sub.unpaid ? '' : `Call model <code>${esc(unlimitedStandardModel().id)}</code>. `}Your API key is in <a href="/console/keys/">Console \u2192 Keys</a>. Sign in with the same GitHub, Google, or wallet login on any browser to get it.</p>
      <div class="unl-sub-actions">
        ${canResume ? `<button type="button" class="btn sm" data-unl-resume ${state.busy ? 'disabled' : ''}>Turn renewal back on</button>` : ''}
        <button type="button" class="btn ghost sm" data-unl-portal ${state.busy ? 'disabled' : ''}>Billing portal ↗</button>
        ${sub.cancelAtPeriodEnd ? '' : `<button type="button" class="btn ghost sm unl-cancel-btn" data-unl-cancel ${state.busy ? 'disabled' : ''}>Cancel plan</button>`}
      </div>
      ${canResume ? `<p class="hint">${esc(resumeTerms)}</p>` : ''}
      ${sub.renewalLocked && sub.cancelAtPeriodEnd && !sub.unpaid ? `<p class="hint" data-unl-not-renewed>${esc(notRenewedText)}</p>` : ''}
      ${state.highlightCancel && !sub.cancelAtPeriodEnd ? `<p class="hint">One click cancels renewal.${sub.unpaid ? '' : ` The plan keeps working until ${esc(renewDate || 'the end of the paid period')}.`}</p>` : ''}
    </div>`;
}

/**
 * Signed-out panel for ?plan=unlimited while card subscriptions are on.
 * Replaces the 30-day "consumed fee, manual renewal" wording.
 */
export function renderUnlimitedSignedOutPanelHtml({ kind = 'monthly', seats = 1, note = '', nowMs = Date.now(), inAppBrowser = false, features = UNLIMITED_FUNNEL_CONFIG.features } = {}) {
  const k = kind === 'trial' || kind === 'annual' ? kind : 'monthly';
  const n = k === 'trial' ? 1 : clampSeats(seats);
  const d = buildRenewalDisclosure(k, n, nowMs);
  const price = k === 'annual'
    ? `${money(PRICING.annualUsd * n)} a year`
    : k === 'trial'
      ? `${money(PRICING.trialUsd)} for ${PRICING.trialHours} hours, then ${money(PRICING.monthlyUsd)} a month`
      : `${money(PRICING.monthlyUsd * n)} a month`;
  return `<div class="panel" style="margin-top:0;">
      <h2>Sign in to start the ${esc(UNLIMITED_FUNNEL_CONFIG.brand.planName)} (${esc(price)})</h2>
      <p class="hint">Sign in with Google, GitHub, or a crypto wallet. Your plan choice carries through sign-in, and nothing is charged until you confirm in Stripe checkout. Your API key stays in Console \u2192 Keys, so you can sign in on any browser to get it.</p>
      ${inAppHintHtml(inAppBrowser)}
      <div class="row"><button class="btn" type="button" data-account>Sign in</button></div>
    </div>
    <div class="panel" style="margin-top:14px;">
      <div class="billing-col-head"><h2>What you get</h2><a href="/unlimited/" class="btn ghost sm">Plan details ↗</a></div>
      <p class="hint" style="margin:0;">${esc(unlimitedStandardModel().name)} across ${n * PRICING.concurrentStreamsPerSeat} concurrent streams (${PRICING.concurrentStreamsPerSeat} per seat, stackable up to ${PRICING.maxSeats} seats / ${money(PRICING.monthlyUsd * PRICING.maxSeats)}/mo on one account), with no 5-hour or weekly resets. Each seat includes ${formatUnits(PRICING.fairUseUnitsPerDay)} weighted full-speed units per rolling 24 hours (1x output and reasoning, 0.25x uncached input, 0.005x cached input), then runs in a server-side queued slow lane (${formatUnits(PRICING.slowLaneStartUnitsPerHour)} to ${formatUnits(PRICING.slowLaneFloorUnitsPerHour)} units/hr per seat) with retryable HTTP 429 (Retry-After + X-Should-Retry: true) when heavy sustained MAX-reasoning load exceeds the buffer.${unlimitedImageInputNote(features)}</p>
      <div class="unl-terms">
        <p><strong>${esc(d.today)}</strong> ${esc(d.renewal)}</p>
        <p>${esc(d.cancel)}</p>
        ${unlimitedRulesHtml()}
        ${note ? `<p class="unl-terms-note">${esc(note)}</p>` : ''}
      </div>
    </div>`;
}

/** Signed-out Unlimited card inside the general Plans preview. */
export function renderUnlimitedSignedOutCardHtml(features = UNLIMITED_FUNNEL_CONFIG.features) {
  return `<div class="pass-unlimited-card" style="margin-top:12px;">
      <div class="pass-unlimited-top">
        <div>
          <div class="pass-unlimited-kicker">Flat-rate subscription · ${esc(unlimitedStandardModel().name)}</div>
          <div class="pass-unlimited-title-row"><strong>${esc(UNLIMITED_FUNNEL_CONFIG.brand.planName)}</strong></div>
          <p class="pass-unlimited-sub">${PRICING.concurrentStreamsPerSeat} concurrent streams per seat (stackable up to ${PRICING.maxSeats} seats, ${money(PRICING.monthlyUsd * PRICING.maxSeats)}/mo), ${formatUnits(PRICING.fairUseUnitsPerDay)} weighted full-speed units per rolling 24 hours per seat (1x output and reasoning, 0.25x uncached input, 0.005x cached input), and a server-side queued slow lane (${formatUnits(PRICING.slowLaneStartUnitsPerHour)} to ${formatUnits(PRICING.slowLaneFloorUnitsPerHour)} units/hr per seat) with retryable HTTP 429 (Retry-After + X-Should-Retry: true) when heavy sustained MAX-reasoning load exceeds the buffer. Renews monthly until you cancel; cancel in 1 click.${unlimitedImageInputNote(features)} <a href="/unlimited/" class="pass-unlimited-link">Plan details ↗</a></p>
        </div>
        <div class="pass-unlimited-action">
          <div class="pass-unlimited-price">${money(PRICING.monthlyUsd)}<span> / month per seat</span></div>
          <button type="button" class="btn ghost sm" data-account>Sign in to subscribe</button>
        </div>
      </div>
    </div>`;
}

/**
 * Which Unlimited card Plans & Billing paints for a signed-in buyer:
 * 'legacy' (today's 30-day card, unchanged), 'subscription' or 'offer'.
 * With cardSubscriptionEnabled off it is always 'legacy'.
 */
export function unlimitedCardMode({ features = {}, sub = {}, legacyActive = false } = {}) {
  if (!features.cardSubscriptionEnabled) return 'legacy';
  if (sub.hasSubscription) return 'subscription';
  if (legacyActive) return 'legacy';
  return 'offer';
}

/**
 * How an existing Unlimited plan changes the rest of Plans & Billing.
 * sub: parseUnlimitedSubscription(); legacy: parseUnlimitedPlanSummary().
 * pinTop is true while there is a plan (also while a payment is due); the other
 * fields are empty unless the plan is running, so everyone else sees the
 * usual copy.
 */
export function unlimitedBillingContext({ sub = {}, legacy = {} } = {}) {
  const pinTop = Boolean(sub.hasSubscription || legacy.active);
  const running = pinTop && !sub.unpaid && Boolean(sub.active || legacy.active);
  // Past the allowance, covered requests do bill from the balance.
  const billsBalance = Boolean(sub.metered || legacy.fairUseExceeded || (legacy.fairUseDailyExceeded && !legacy.slowLane && !sub.slowLane));
  return {
    pinTop,
    running,
    balanceHint: running && !billsBalance ? 'Your Unlimited plan does not use this balance. It pays for other models.' : '',
    noTierBadge: running ? 'No tier (optional)' : '',
    noTierNote: running ? 'Your Unlimited plan is active. Member Tiers are an optional extra for other models. ' : '',
  };
}

/**
 * True when an Unlimited card subscription has no paid period: the payment
 * failed or has not cleared.
 */
export function hasUnpaidUnlimited(planData) {
  if (!planData || planData.unavailable) return false;
  return parseUnlimitedSubscription(planData).unpaid;
}

/** True when "Turn renewal back on" applies to a parseUnlimitedSubscription() result. */
export function canResumeUnlimited(sub = {}) {
  return Boolean(sub.cancelAtPeriodEnd && !sub.renewalLocked && !sub.subscriptionsUnavailable && !sub.unpaid && !sub.pastDue && !sub.renewalPassed);
}

/**
 * The tab Billing opens on: a top-up link, a Member Tier link or a finished
 * top-up lands on Add balance, everything else on Unlimited.
 */
export function initialBillingTab({ topup = '', planId = '', stripeReturn = '' } = {}) {
  if (topup) return 'add';
  if (planId === UNLIMITED_PLAN.id) return 'unlimited';
  return planId || stripeReturn ? 'add' : 'unlimited';
}

/** The plan line at the top of Billing. */
export function billingPlanLine({ sub = {}, legacy = {}, tierLabel = '', discountLabel = '' } = {}) {
  if (sub.hasSubscription) {
    const date = formatUtc(sub.trialActive ? sub.trialEndsIso || sub.renewalIso : sub.renewalIso, { withTime: false });
    if (sub.refusedTrialOpen) return { name: 'Pay as you go', note: 'The trial did not start' };
    if (sub.pastDue || sub.unpaid) return { name: 'Unlimited', note: 'Payment not completed' };
    if (sub.cancelAtPeriodEnd) return { name: 'Unlimited', note: date ? `Ends ${date}` : 'Renewal is off' };
    if (sub.trialActive) return { name: 'Unlimited', note: date ? `Trial until ${date}` : 'Trial active' };
    return { name: 'Unlimited', note: date ? `Renews ${date}` : 'Active' };
  }
  if (legacy.active) {
    const date = legacy.paidThroughDate || legacy.periodEndDate;
    return { name: 'Unlimited', note: date ? `Ends ${date}, does not renew` : 'Active, does not renew' };
  }
  if (tierLabel) return { name: tierLabel, note: discountLabel ? `${discountLabel} off, from your deposits` : 'Member Tier' };
  return { name: 'Pay as you go', note: 'No subscription' };
}

/**
 * Which Unlimited message fits an account outside Billing:
 * - 'renewal-off': the plan is running and ends at the period end.
 * - 'none': a running plan that renews, or a payment problem (those have
 *   their own notices), or a plan Malibu does not renew for this account.
 * - 'ended': the trial or plan is over (trialEnded says which).
 * - 'trial': the $1 trial is open to this visitor.
 * - 'monthly': no trial, or the account state could not be loaded.
 */
export function unlimitedOfferState(planData, { signedIn = false, features = UNLIMITED_FUNNEL_CONFIG.features, nowMs = Date.now() } = {}) {
  const base = { trialEnded: false, trialActive: false, endsIso: '' };
  if (!signedIn) return { ...base, kind: features.trialEnabled ? 'trial' : 'monthly' };
  // Not known yet: do not offer the plan to someone who may already have it.
  if (!planData || planData.unavailable) return { ...base, kind: 'none' };
  const sub = parseUnlimitedSubscription(planData, nowMs);
  if (sub.hasSubscription || sub.active) {
    return sub.hasSubscription && sub.active && canResumeUnlimited(sub)
      ? { ...base, kind: 'renewal-off', trialActive: sub.trialActive, endsIso: sub.renewalIso }
      : { ...base, kind: 'none' };
  }
  if (sub.renewalLocked || sub.subscriptionsUnavailable) return { ...base, kind: 'none' };
  if (sub.status === 'canceled') {
    // The API also reports 'canceled' when the first payment never went
    // through. An account that can still take the trial never had one, so do
    // not tell it that something ended.
    if (sub.trialEligible !== true) return { ...base, kind: 'ended', trialEnded: sub.trialEnded };
    if (!sub.trialEnded) return { ...base, kind: 'monthly' };
  }
  return { ...base, kind: features.trialEnabled && sub.trialEligible === true ? 'trial' : 'monthly' };
}

/** True when an unlimitedOfferState() result is an offer to buy the plan. */
export function isUnlimitedPurchaseOffer({ kind } = {}) {
  return kind === 'trial' || kind === 'monthly' || kind === 'ended';
}

/**
 * What a chat error may say about the plan: 'offer' to sell it, 'covered' for
 * an account that has it, '' while the plan is unknown or needs payment.
 */
export function unlimitedChatState(planData, { signedIn = false, features = UNLIMITED_FUNNEL_CONFIG.features, nowMs = Date.now() } = {}) {
  if (isUnlimitedPurchaseOffer(unlimitedOfferState(planData, { signedIn, features, nowMs }))) return 'offer';
  if (!signedIn || !planData || planData.unavailable) return '';
  const sub = parseUnlimitedSubscription(planData, nowMs);
  return sub.active && !sub.unpaid ? 'covered' : '';
}

/**
 * Sidebar status dot + pill for the primary Unlimited nav button, or null
 * when the flag is off or a signed-in account's plan is still loading.
 */
export function unlimitedRailBadge(planData, { signedIn = false, features = UNLIMITED_FUNNEL_CONFIG.features } = {}) {
  if (!features.cardSubscriptionEnabled) return null;
  if (signedIn && (!planData || planData.unavailable)) return null;
  if (signedIn) {
    const sub = parseUnlimitedSubscription(planData);
    if (sub.hasSubscription || sub.active) {
      if (sub.unpaid || sub.pastDue || sub.refusedTrialOpen) {
        const text = sub.pastDue ? 'Past due' : sub.refusedTrialOpen ? 'Declined' : sub.status === 'paused' ? 'Paused' : 'Pending';
        return { tone: 'warn', text };
      }
      if (sub.metered) return { tone: 'slow', text: 'PAYG' };
      if (sub.slowLane) return { tone: 'slow', text: 'Paced' };
      const pct = Math.min(100, Math.max(0, Math.round(Number(sub.fastPct) || 0)));
      const pctLeft = Math.min(100, Math.max(0, 100 - pct));
      return { tone: 'fast', text: sub.perDay > 0 ? `${pctLeft}% left` : 'Active' };
    }
  }
  const state = unlimitedOfferState(planData, { signedIn, features });
  if (!isUnlimitedPurchaseOffer(state)) return null;
  return {
    tone: 'offer',
    text: state.kind === 'trial' ? `${money(PRICING.trialUsd)} trial` : `${money(PRICING.monthlyUsd)}/mo`,
  };
}

/**
 * Sidebar link for accounts without the plan, or null. A signed-in account
 * gets it only once its plan has loaded, so a subscriber never sees it.
 */
export function unlimitedRailOffer(planData, { signedIn = false, features = UNLIMITED_FUNNEL_CONFIG.features } = {}) {
  if (!features.cardSubscriptionEnabled) return null;
  const state = unlimitedOfferState(planData, { signedIn, features });
  if (!isUnlimitedPurchaseOffer(state)) return null;
  return {
    label: `Unlimited \u00b7 ${money(PRICING.monthlyUsd)}/mo`,
    // Same choice as the banner. No go=checkout: Unlimited shows the terms first.
    href: `/console/unlimited/?plan=unlimited&${state.kind === 'trial' ? 'mode=trial' : 'billing=monthly'}&src=console-sidebar`,
  };
}

/** Compact 1-row pointer on Pricing & Billing linking to the Unlimited page. */
export function renderUnlimitedPointerCardHtml({ active = false } = {}) {
  const title = active ? `Your ${UNLIMITED_FUNNEL_CONFIG.brand.planName}` : UNLIMITED_FUNNEL_CONFIG.brand.planName;
  const copy = active
    ? 'Manage seats, your rolling 24h allowance, and PAYG overflow on the Unlimited page.'
    : `Flat-rate ${unlimitedStandardModel().name} (${money(PRICING.monthlyUsd)}/mo per seat, ${PRICING.concurrentStreamsPerSeat} concurrent streams, no monthly token cap).`;
  const cta = active ? 'Manage Unlimited \u2192' : 'Open Unlimited \u2192';
  return `<div class="billing-pointer" data-unlimited-pointer>
      <div class="billing-pointer-copy">
        <strong>${esc(title)}</strong>
        <span>${esc(copy)}</span>
      </div>
      <button type="button" class="btn ghost sm" data-open-unlimited>${esc(cta)}</button>
    </div>`;
}

/** Subtle 1-row pointer on Unlimited linking to Pricing & Billing. */
export function renderBillingPointerCardHtml() {
  return `<div class="billing-pointer is-subtle" data-billing-pointer>
      <div class="billing-pointer-copy">
        <strong>Need PAYG credits or Member Tiers?</strong>
        <span>Top up by Card, Base USDC, or Tron USDT, and unlock deposit discounts for other models.</span>
      </div>
      <button type="button" class="btn ghost sm" data-open-billing>Pricing &amp; Billing \u2192</button>
    </div>`;
}

/**
 * Period savings estimate against DeepSeek API peak reference rates.
 */
export function calculateUnlimitedSavings(sub = {}) {
  const bench = OFFICIAL_MODEL_BENCHMARKS['deepseek-v4.1-flash'];
  const requests = Math.max(0, Number(sub?.requests) || 0);
  const promptTokens = Math.max(0, Number(sub?.promptTokens) || 0);
  const cachedPromptTokens = Math.min(promptTokens, Math.max(0, Number(sub?.cachedPromptTokens) || 0));
  const completionTokens = Math.max(0, Number(sub?.completionTokens) || 0);
  const freshPromptTokens = Math.max(0, promptTokens - cachedPromptTokens);
  const totalTokens = promptTokens + completionTokens;
  const officialUsd = ((freshPromptTokens / 1e6) * bench.in)
    + ((cachedPromptTokens / 1e6) * bench.cached)
    + ((completionTokens / 1e6) * bench.out);
  const seats = Math.max(1, Number(sub?.seats) || 1);
  const planCostUsd = sub?.trialActive
    ? PRICING.trialUsd
    : sub?.interval === 'year'
      ? (PRICING.annualUsd / 12) * seats
      : Number.isFinite(Number(sub?.priceUsd)) && Number(sub.priceUsd) > 0
        ? Number(sub.priceUsd)
        : PRICING.monthlyUsd * seats;
  const savedUsd = Math.max(0, officialUsd - planCostUsd);
  const multiple = planCostUsd > 0 ? officialUsd / planCostUsd : 0;
  return {
    requests,
    promptTokens,
    cachedPromptTokens,
    freshPromptTokens,
    completionTokens,
    totalTokens,
    officialUsd,
    planCostUsd,
    savedUsd,
    multiple,
    inProfit: officialUsd > planCostUsd,
    hasUsage: totalTokens > 0 || requests > 0,
    bench,
  };
}

/**
 * Renders the period value / savings comparison card beneath the Unlimited card.
 */
export function renderUnlimitedSavingsHtml(sub = {}) {
  if (!sub || !sub.active || sub.unpaid) return '';
  const s = calculateUnlimitedSavings(sub);
  const modelId = unlimitedStandardModel().id;
  const periodStartLabel = sub.periodStartIso ? formatUtc(sub.periodStartIso, { withTime: false }) : '';
  const periodPrefix = periodStartLabel ? `Since ${periodStartLabel}. ` : '';
  const inRate = formatBenchmarkUsd(s.bench.in) || `$${s.bench.in.toFixed(2)}`;
  const cachedRate = formatBenchmarkUsd(s.bench.cached) || `$${s.bench.cached.toFixed(3)}`;
  const outRate = formatBenchmarkUsd(s.bench.out) || `$${s.bench.out.toFixed(2)}`;
  const footNote = `${periodPrefix}Estimated from your current period tokens against DeepSeek API peak rates (${inRate}/1M fresh input, ${cachedRate}/1M cached, ${outRate}/1M output).`;

  if (!s.hasUsage) {
    return `<section class="panel unl-savings is-empty" data-unl-savings aria-labelledby="unl-savings-title">
      <div class="unl-savings-head">
        <strong id="unl-savings-title">Value this billing period</strong>
        <span class="badge">Period to date</span>
      </div>
      <p class="unl-savings-empty">Send requests to <code>${esc(modelId)}</code> to track your token usage and savings against official API rates.</p>
    </section>`;
  }

  const reqLabel = `${s.requests.toLocaleString('en-US')} ${s.requests === 1 ? 'request' : 'requests'}`;
  const usageMeta = `${formatUnits(s.totalTokens)} tokens · ${reqLabel}`;
  const planLabel = sub.trialActive
    ? 'Malibu Unlimited (trial)'
    : sub.interval === 'year'
      ? 'Malibu Unlimited (annual eq.)'
      : 'Malibu Unlimited';
  const planCostText = sub.interval === 'year' && !sub.trialActive
    ? `${moneyFixed(s.planCostUsd)}/mo`
    : moneyFixed(s.planCostUsd);

  if (s.inProfit) {
    const badgeText = s.multiple >= 1.5
      ? `${s.multiple.toFixed(1)}x value`
      : `Saved ${moneyFixed(s.savedUsd)}`;
    const oursPct = Math.max(8, Math.min(100, Math.round((s.planCostUsd / s.officialUsd) * 100)));
    return `<section class="panel unl-savings is-profit" data-unl-savings aria-labelledby="unl-savings-title">
      <div class="unl-savings-head">
        <strong id="unl-savings-title">Money saved this period</strong>
        <span class="badge pro">${esc(badgeText)}</span>
      </div>
      <div class="unl-savings-hero">
        <div class="unl-savings-figure">
          <strong class="unl-savings-amount is-positive">${esc(moneyFixed(s.savedUsd))}</strong>
          <span>saved vs. official API rates</span>
        </div>
        <span class="unl-savings-meta">${esc(usageMeta)}</span>
      </div>
      <div class="unl-savings-bars">
        <div class="unl-savings-bar is-ours">
          <div class="unl-savings-bar-label"><span>${esc(planLabel)}</span><strong>${esc(planCostText)}</strong></div>
          <div class="unl-savings-track"><div class="unl-savings-fill is-positive" style="width:${oursPct}%"></div></div>
        </div>
        <div class="unl-savings-bar is-ref">
          <div class="unl-savings-bar-label"><span>At DeepSeek API rates</span><strong>${esc(moneyFixed(s.officialUsd))}</strong></div>
          <div class="unl-savings-track"><div class="unl-savings-fill is-ref" style="width:100%"></div></div>
        </div>
      </div>
      <p class="unl-savings-foot">${esc(footNote)}</p>
    </section>`;
  }

  const refPct = Math.max(4, Math.min(100, s.planCostUsd > 0 ? Math.round((s.officialUsd / s.planCostUsd) * 100) : 0));
  return `<section class="panel unl-savings" data-unl-savings aria-labelledby="unl-savings-title">
      <div class="unl-savings-head">
        <strong id="unl-savings-title">API value this period</strong>
        <span class="badge">Period to date</span>
      </div>
      <div class="unl-savings-hero">
        <div class="unl-savings-figure">
          <strong class="unl-savings-amount">${esc(moneyFixed(s.officialUsd))}</strong>
          <span>in official API value so far</span>
        </div>
        <span class="unl-savings-meta">${esc(usageMeta)}</span>
      </div>
      <div class="unl-savings-bars">
        <div class="unl-savings-bar is-ours">
          <div class="unl-savings-bar-label"><span>${esc(planLabel)}</span><strong>${esc(planCostText)}</strong></div>
          <div class="unl-savings-track"><div class="unl-savings-fill is-accent" style="width:100%"></div></div>
        </div>
        <div class="unl-savings-bar is-ref">
          <div class="unl-savings-bar-label"><span>Official API value so far</span><strong>${esc(moneyFixed(s.officialUsd))}</strong></div>
          <div class="unl-savings-track"><div class="unl-savings-fill is-muted" style="width:${refPct}%"></div></div>
        </div>
      </div>
      <p class="unl-savings-foot">${esc(footNote)}</p>
    </section>`;
}

/**
 * Sidebar pill for an account with an Unlimited plan, or null for everyone
 * else (the usual balance pill). balanceText is '' until it has loaded.
 */
export function unlimitedRailPill(planData, balanceText = '') {
  if (!planData || planData.unavailable) return null;
  const sub = parseUnlimitedSubscription(planData);
  if (!sub.hasSubscription && !sub.active) return null;
  let status = 'Active';
  if (sub.pastDue) status = 'Payment failed';
  else if (sub.status === 'paused') status = 'Paused';
  else if (sub.refusedTrialOpen) status = 'Card declined';
  else if (sub.unpaid) status = 'Payment pending';
  else if (sub.trialActive) status = 'Trial active';
  if (sub.pastDue || sub.unpaid || sub.refusedTrialOpen) {
    return {
      label: 'Unlimited',
      value: status,
      sub: balanceText ? `Balance ${balanceText}` : '',
      ariaLabel: `Unlimited Plan, ${status.toLowerCase()}, open Billing`,
    };
  }
  return {
    label: 'Balance',
    value: balanceText || '$0.00',
    sub: `Unlimited · ${status}`,
    ariaLabel: `Balance ${balanceText || '$0.00'}, Unlimited Plan ${status.toLowerCase()}, open Billing`,
  };
}

/**
 * Options for renderSignedOutHtml. Empty while cardSubscriptionEnabled is
 * off, so the signed-out page renders exactly as it does today.
 */
export function unlimitedSignedOutOptions(features = {}, search = '', { inAppBrowser = false } = {}) {
  if (!features.cardSubscriptionEnabled) return {};
  const params = parseUnlimitedFunnelParams(search);
  const intent = resolveUnlimitedCheckoutIntent(params, features, null);
  return {
    unlimitedCardHtml: renderUnlimitedSignedOutCardHtml({ ...UNLIMITED_FUNNEL_CONFIG.features, ...features }),
    ...(intent.kind === 'crypto' ? {} : {
      unlimitedPanelHtml: renderUnlimitedSignedOutPanelHtml({ kind: intent.kind, seats: intent.seats, note: intent.note, inAppBrowser, features: { ...UNLIMITED_FUNNEL_CONFIG.features, ...features } }),
    }),
  };
}
