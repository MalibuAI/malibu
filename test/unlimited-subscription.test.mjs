import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  UNLIMITED_FUNNEL_CONFIG,
  effectiveCheckoutMode,
  isFeaturePreviewHost,
  resolveCheckoutHref,
  resolveUnlimitedFeatures,
} from '../src/unlimited-config.mjs';
import { UNLIMITED_PLAN, UNLIMITED_SEAT_PRICE_USD } from '../src/plans-data.mjs';
import {
  UNLIMITED_RETURN_PATHS,
  buildRenewalDisclosure,
  clampSeats,
  formatUnlimitedSubscriptionError,
  formatUtc,
  isSafeStripePortalUrl,
  parseUnlimitedFunnelParams,
  parseUnlimitedSubscription,
  unlimitedCancelledMessage,
  closeRefusedTrial,
  refusedTrialClosedMessage,
  renderUnlimitedOfferHtml,
  unlimitedPayMethods,
  pickPayMethod,
  initialBillingTab,
  billingPlanLine,
  isUnlimitedDeepLink,
  renderUnlimitedPointerCardHtml,
  renderBillingPointerCardHtml,
  unlimitedCheckoutUnavailableReason,
  unlimitedAutoCheckoutDecision,
  unlimitedTrialUsedNoticeHtml,
  renderUnlimitedSubscriptionHtml,
  calculateUnlimitedSavings,
  renderUnlimitedSavingsHtml,
  unlimitedRailPill,
  unlimitedBillingContext,
  resolveUnlimitedCheckoutIntent,
  canResumeUnlimited,
  unlimitedOfferState,
} from '../console/views/unlimited-subscription.mjs';

// console/*.js is browser ESM without a package "type"; load it as a data: module.
const { extractPreservedReturnQuery, sanitizeConsoleReturnPath } = await import(
  `data:text/javascript,${encodeURIComponent(await readFile(new URL('../console/auth.js', import.meta.url), 'utf8'))}`
);
import { parseUnlimitedPlanSummary, resolveUnlimitedCardView } from '../console/views/balance-helpers.mjs';

const ROOT = process.cwd();
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const ALL_ON = Object.freeze({
  cardSubscriptionEnabled: true,
  trialEnabled: true,
  annualEnabled: true,
  cryptoPayEnabled: true,
});

test('shipped flags match what is live: card, trial and annual on; speed and Wave 2 off; crypto on', () => {
  const f = UNLIMITED_FUNNEL_CONFIG.features;
  assert.equal(f.cardSubscriptionEnabled, true);
  assert.equal(f.trialEnabled, true);
  assert.equal(f.annualEnabled, true);
  assert.equal(f.liveSpeedEnabled, false);
  assert.equal(f.cryptoPayEnabled, true);
  for (const k of ['proTierEnabled', 'accountMcpEnabled', 'hostedSearchEnabled', 'wildcardAliasingEnabled']) {
    assert.equal(f[k], false, `${k} must stay off until Wave 2 deploys`);
  }
});

test('flag overrides work only on preview hosts, and trial/annual need card subscriptions', () => {
  assert.equal(isFeaturePreviewHost('malibu.tech'), false);
  assert.equal(isFeaturePreviewHost('www.malibu.tech'), false);
  assert.equal(isFeaturePreviewHost('malibu-git-x.vercel.app'), true);
  assert.equal(isFeaturePreviewHost('localhost'), true);

  const qs = '?unl_flags=cardSubscriptionEnabled,trialEnabled,bogus';
  const prod = resolveUnlimitedFeatures({ hostname: 'malibu.tech', search: '?unl_flags=liveSpeedEnabled,proTierEnabled,bogus' });
  assert.equal(prod.liveSpeedEnabled, false);
  assert.equal(prod.proTierEnabled, false);
  assert.equal('bogus' in prod, false);

  const preview = resolveUnlimitedFeatures({ hostname: 'malibu-abc.vercel.app', search: qs });
  assert.equal(preview.cardSubscriptionEnabled, true);
  assert.equal(preview.trialEnabled, true);

  // Trial and annual depend on card subscriptions: the resolver forces them off without it.
  assert.match(read('src/unlimited-config.mjs'), /if \(!out\.cardSubscriptionEnabled\) \{\s*out\.trialEnabled = false;\s*out\.annualEnabled = false;/);
});

test('CTAs fall back to the flow that is live', () => {
  const shipped = { ...UNLIMITED_FUNNEL_CONFIG.features, cardSubscriptionEnabled: false, trialEnabled: false, annualEnabled: false };
  assert.equal(effectiveCheckoutMode('trial', UNLIMITED_FUNNEL_CONFIG.features), 'trial');
  assert.equal(effectiveCheckoutMode('annual', UNLIMITED_FUNNEL_CONFIG.features), 'annual');
  assert.equal(effectiveCheckoutMode('trial', shipped), 'balance');
  assert.equal(effectiveCheckoutMode('annual', shipped), 'balance');
  assert.equal(effectiveCheckoutMode('crypto', shipped), 'crypto');
  assert.equal(effectiveCheckoutMode('pro', shipped), 'balance');
  assert.equal(resolveCheckoutHref('trial', { features: shipped, src: 'vs-baudwell' }), '/console/balance/?plan=unlimited&src=vs-baudwell');

  const cardOnly = { ...shipped, cardSubscriptionEnabled: true };
  assert.equal(effectiveCheckoutMode('trial', cardOnly), 'monthly');
  assert.equal(effectiveCheckoutMode('annual', cardOnly), 'monthly');
  assert.equal(effectiveCheckoutMode('trial', { ...cardOnly, trialEnabled: true }), 'trial');

  assert.equal(resolveCheckoutHref('monthly', { src: '"><script>' }), '/console/balance/?plan=unlimited&billing=monthly&go=checkout&src=script');
});

test('seat price has one source', () => {
  assert.equal(UNLIMITED_PLAN.priceUsd, UNLIMITED_SEAT_PRICE_USD);
  assert.equal(UNLIMITED_PLAN.priceCredits, UNLIMITED_SEAT_PRICE_USD * 1_000_000);
  assert.equal(UNLIMITED_FUNNEL_CONFIG.pricing.monthlyUsd, UNLIMITED_SEAT_PRICE_USD);
  assert.equal(UNLIMITED_FUNNEL_CONFIG.pricing.annualUsd, UNLIMITED_SEAT_PRICE_USD * 10);

});

test('speed telemetry goes through the /api/mp proxy to the API', async () => {
  const { UNLIMITED_FUNNEL_CONFIG } = await import('../src/unlimited-config.mjs');
  const cfg = JSON.parse(read('vercel.json'));
  const proxy = cfg.rewrites.find((r) => r.source === '/api/mp/:path*');
  assert.equal(proxy.destination, 'https://api.malibu.tech/:path*');
  assert.equal(UNLIMITED_FUNNEL_CONFIG.endpoints.speedTelemetry, '/api/mp/v1/speed');
  assert.equal(cfg.rewrites.some((r) => r.source === '/v1/speed'), false);
});

test('sign-in keeps the Unlimited funnel params and drops malformed values', () => {
  const kept = new URLSearchParams(extractPreservedReturnQuery(
    '?view=balance&plan=unlimited&mode=trial&billing=annual&payment=crypto&seats=2&src=vs-baudwell&action=cancel-unlimited',
  ));
  assert.equal(kept.get('plan'), 'unlimited');
  assert.equal(kept.get('mode'), 'trial');
  assert.equal(kept.get('billing'), 'annual');
  assert.equal(kept.get('payment'), 'crypto');
  assert.equal(kept.get('seats'), '2');
  assert.equal(kept.get('src'), 'vs-baudwell');
  assert.equal(kept.get('action'), 'cancel-unlimited');
  assert.equal(extractPreservedReturnQuery('?action=unlimited-overflow').includes('action=unlimited-overflow'), true);
  assert.equal(parseUnlimitedFunnelParams('?action=unlimited-overflow').action, 'unlimited-overflow');

  const bad = new URLSearchParams(extractPreservedReturnQuery(
    '?plan=unlimited&mode=evil&billing=weekly&payment=wire&seats=0&src=%3Cscript%3E&action=delete-account&return=https://evil.example',
  ));
  assert.equal(bad.get('plan'), 'unlimited');
  for (const k of ['billing', 'payment', 'seats', 'src', 'action', 'return']) {
    assert.equal(bad.has(k), false, `${k} should be dropped`);
  }
  // `mode` has no rule: any value passes sign-in unchanged, as before this PR.
  for (const v of ['agent', 'chat', 'trial', 'evil', 'Other']) {
    assert.equal(new URLSearchParams(extractPreservedReturnQuery(`?mode=${v}`)).get('mode'), v);
  }
});

test('return paths must be relative paths under /console/', () => {
  for (const ok of Object.values(UNLIMITED_RETURN_PATHS)) {
    assert.equal(sanitizeConsoleReturnPath(ok), ok);
  }
  for (const bad of [
    'https://malibu.tech/console/',
    '//evil.example/console/',
    '/\\evil.example',
    '/console/..//evil',
    '/console/../admin',
    '/console/%2f%2fevil.example',
    '/console/\nset-cookie',
    '/consolex/',
    'javascript:alert(1)',
    '',
    null,
  ]) {
    assert.equal(sanitizeConsoleReturnPath(bad), '', `should reject ${JSON.stringify(bad)}`);
  }
});

test('parseUnlimitedFunnelParams reads the funnel query strictly', () => {
  const p = parseUnlimitedFunnelParams('?plan=unlimited&mode=trial&billing=annual&payment=crypto&seats=9&src=X_1&action=cancel-unlimited&checkout=success&go=checkout');
  assert.deepEqual(p, {
    plan: 'unlimited', mode: 'trial', billing: 'annual', payment: 'crypto', seats: 5, src: 'x_1', action: 'cancel-unlimited', checkout: 'success', go: 'checkout', promo: '',
  });
  const junk = parseUnlimitedFunnelParams('?plan=pro&mode=x&seats=-1&src=../../');
  assert.equal(junk.plan, '');
  assert.equal(junk.mode, '');
  assert.equal(junk.seats, 1);
  assert.equal(junk.src, '');
  assert.equal(clampSeats(9), 5);
});

test('checkout intent applies flags and trial eligibility', () => {
  const trial = { plan: 'unlimited', mode: 'trial', seats: 1 };
  assert.equal(resolveUnlimitedCheckoutIntent(trial, { ...ALL_ON, cardSubscriptionEnabled: false }).kind, 'legacy');
  assert.equal(resolveUnlimitedCheckoutIntent(trial, UNLIMITED_FUNNEL_CONFIG.features).kind, 'trial');
  assert.equal(resolveUnlimitedCheckoutIntent(trial, ALL_ON).kind, 'trial');
  assert.equal(resolveUnlimitedCheckoutIntent(trial, { ...ALL_ON, trialEnabled: false }).kind, 'monthly');
  const used = resolveUnlimitedCheckoutIntent(trial, ALL_ON, { trialEligible: false });
  assert.equal(used.kind, 'monthly');
  assert.match(used.note, /already used/);
  assert.equal(resolveUnlimitedCheckoutIntent({ billing: 'annual', seats: 2 }, ALL_ON).kind, 'annual');
  assert.equal(resolveUnlimitedCheckoutIntent({ billing: 'annual' }, { ...ALL_ON, annualEnabled: false }).kind, 'monthly');
  assert.equal(resolveUnlimitedCheckoutIntent({ payment: 'crypto' }, ALL_ON).kind, 'crypto');
  assert.equal(resolveUnlimitedCheckoutIntent({ billing: 'monthly', seats: 2 }, ALL_ON).seats, 2);
  assert.equal(resolveUnlimitedCheckoutIntent({ mode: 'trial', seats: 2 }, ALL_ON).seats, 1);
});

test('Billing says at the top that the $1 day was already used, only to buyers who asked for it', () => {
  const base = { params: { mode: 'trial', seats: 1 }, features: ALL_ON, sub: { trialEligible: false }, mode: 'offer', trialSold: true };
  const html = unlimitedTrialUsedNoticeHtml(base);
  assert.match(html, /You already used your \$1 day/);
  assert.match(html, /Nothing was charged/);
  assert.match(html, /Unlimited for \$29 below/);
  assert.doesNotMatch(unlimitedTrialUsedNoticeHtml({ ...base, blocked: true }), /below/);
  for (const [why, over] of Object.entries({
    'did not press a $1 button': { params: { seats: 1 } },
    'asked for the yearly plan': { params: { mode: 'trial', billing: 'annual', seats: 1 } },
    'can still use the $1 day': { sub: { trialEligible: true } },
    'eligibility not known': { sub: { trialEligible: null } },
    'card refused for the trial has its own message': { sub: { trialEligible: false, trialCardRefused: true } },
    'already has a card plan': { mode: 'subscription' },
    'already has a 30-day plan': { mode: 'legacy' },
    'the $1 day is switched off for everyone': { trialSold: false },
    'trial flag off': { features: { ...ALL_ON, trialEnabled: false } },
  })) assert.equal(unlimitedTrialUsedNoticeHtml({ ...base, ...over }), '', why);
  assert.equal(parseUnlimitedPlanSummary({}, { unlimited: { trial_enabled: true } }).trialSold, true);
  assert.equal(parseUnlimitedPlanSummary({}, { unlimited: {} }).trialSold, false);
  const js = read('console/views/balance.js');
  assert.ok(js.indexOf('data-trial-used-slot') < js.indexOf('<div class="billing-stats">'), 'above everything else on the page');
});

test('renewal disclosure states today, the renewal date and amount, and how to cancel', () => {
  const now = Date.parse('2026-12-17T10:00:00Z');
  const t = buildRenewalDisclosure('trial', 1, now);
  assert.match(t.today, /^\$1 today for 24 hours/);
  assert.match(t.renewal, /\$29 a month/);
  assert.match(t.renewal, /Dec 18, 2026, 10:00 UTC/);
  assert.match(t.cancel, /Cancel in 1 click/);
  assert.match(t.cancel, /One trial per card/);
  const m = buildRenewalDisclosure('monthly', 2, now);
  assert.match(m.today, /\$58 today for 1 month \(2 seats\)/);
  assert.match(m.renewal, /every month at \$58/);
  const a = buildRenewalDisclosure('annual', 1, now);
  assert.match(a.today, /\$290 today for 1 year/);
  assert.match(a.renewal, /every year at \$290/);
  assert.equal(formatUtc('2026-12-18T00:05:00Z'), 'Dec 18, 2026, 00:05 UTC');
});

test('parseUnlimitedSubscription reads the extended /v1/plans/me fields', () => {
  const now = Date.parse('2026-12-17T10:00:00Z');
  const sub = parseUnlimitedSubscription({
    unlimited: {
      active: true,
      agents: 2,
      max_concurrent_slots: 10,
      subscription_status: 'active',
      renewal_date_utc: '2027-01-17T10:00:00Z',
      cancel_at_period_end: false,
      trial_active: false,
      trial_eligible: false,
      fair_use_units_24h: 1_250_000,
      fair_use_units_per_day: 5_000_000,
      slow_lane: false,
      daily_reset_utc: '2026-12-18T00:00:00Z',
      daily_reset_rolloff_units: 1_250_000,
    },
  }, now);
  assert.equal(sub.hasSubscription, true);
  assert.equal(sub.seats, 2);
  assert.equal(sub.streams, 10);
  assert.equal(sub.priceUsd, 58);
  assert.equal(sub.fastPct, 25);
  assert.equal(sub.trialEligible, false);
  assert.equal(sub.resetIso, '2026-12-18T00:00:00Z');
  assert.equal(sub.resetRolloffUnits, 1_250_000);
  // Invalid daily_reset_utc clears both resetIso and resetRolloffUnits.
  const badReset = parseUnlimitedSubscription({ unlimited: { daily_reset_utc: 'not-a-date', daily_reset_rolloff_units: 500_000 } }, now);
  assert.equal(badReset.resetIso, '');
  assert.equal(badReset.resetRolloffUnits, 0);

  // A 30-day balance purchase has no subscription_status: not a card subscription.
  assert.equal(parseUnlimitedSubscription({ unlimited: { active: true } }).hasSubscription, false);
  assert.equal(parseUnlimitedSubscription({ unlimited: { subscription_status: 'canceled' } }).hasSubscription, false);
  assert.equal(parseUnlimitedSubscription({}).trialEligible, null);
});

test('the offer says why when Stripe refused a used trial card', () => {
  const refused = parseUnlimitedSubscription({ unlimited: { trial_eligible: true, trial_card_refused_utc: '2026-12-24T10:00:00Z' } });
  assert.equal(refused.trialCardRefused, true);
  const offer = { seats: 1, features: ALL_ON, trialEligible: true };
  for (const kind of ['trial', 'monthly']) {
    const html = renderUnlimitedOfferHtml({ ...offer, kind, trialCardRefused: refused.trialCardRefused });
    assert.match(html, /This card was already used for a trial\. You can start the monthly plan or top up\./);
  }
  const plain = parseUnlimitedSubscription({ unlimited: { trial_eligible: true } });
  assert.equal(plain.trialCardRefused, false);
  assert.doesNotMatch(renderUnlimitedOfferHtml({ ...offer, kind: 'trial', trialCardRefused: plain.trialCardRefused }), /data-unl-card-refused/);
  const bal = readFileSync(new URL('../console/views/balance.js', import.meta.url), 'utf8');
  assert.match(bal, /trialCardRefused: sub\.trialCardRefused,/);
});

test('a refused trial that is still open says why and leads to the monthly plan', () => {
  const raw = { active: false, subscription_status: 'incomplete', subscription_mode: 'trial', trial_eligible: false, renewal_date_utc: '2026-12-26T06:30:06Z' };
  const plan = (extra) => ({ unlimited: { ...raw, ...extra } });
  const refusedPlan = plan({ trial_card_refused_utc: '2026-12-25T06:30:13Z' });
  const refused = parseUnlimitedSubscription(refusedPlan);
  assert.equal(refused.refusedTrialOpen, true);
  const html = renderUnlimitedSubscriptionHtml({ sub: refused });
  assert.match(html, /This card was already used for a trial\. You can start the monthly plan or top up\./);
  assert.match(html, /data-unl-refused-monthly[^>]*>Start monthly plan</);
  assert.match(html, /nothing was charged/);
  assert.doesNotMatch(html, /Payment pending|has not started|data-unl-seat-step|data-unl-cancel|data-unl-portal|Dec 26, 2026/);
  assert.match(renderUnlimitedSubscriptionHtml({ sub: refused, busy: true }), /data-unl-refused-monthly disabled/);
  assert.deepEqual([unlimitedRailPill(refusedPlan).label, unlimitedRailPill(refusedPlan).value], ['Unlimited', 'Card declined']);

  // Only the refused payment itself: not another unfinished payment, a trial
  // that started with another card, or a failed renewal.
  const refusedAt = { trial_card_refused_utc: '2026-12-25T06:30:13Z' };
  for (const other of [
    plan({}),
    plan({ ...refusedAt, subscription_mode: 'monthly' }),
    plan({ ...refusedAt, active: true, trial_active: true, subscription_status: 'trialing' }),
    plan({ ...refusedAt, subscription_status: 'past_due' }),
    plan({ ...refusedAt, subscription_status: 'canceled' }),
  ]) assert.equal(parseUnlimitedSubscription(other).refusedTrialOpen, false);
  assert.match(renderUnlimitedSubscriptionHtml({ sub: parseUnlimitedSubscription(plan({})) }), /Payment pending/);
});

test('the cancel message only promises time that was paid for', () => {
  const sub = (u) => parseUnlimitedSubscription({ unlimited: { renewal_date_utc: '2027-01-21T08:02:06Z', ...u } });
  const ended = unlimitedCancelledMessage(sub({ active: false, subscription_status: 'canceled' }));
  assert.equal(ended, 'Plan cancelled. There are no further charges.');
  const paid = unlimitedCancelledMessage(sub({ active: true, subscription_status: 'active', cancel_at_period_end: true }));
  assert.match(paid, /keeps working until Jan 21, 2027/);
});

test('after a cancel, Billing paints the answer before the message, and keeps its place', () => {
  const src = read('console/views/balance.js');
  const from = src.indexOf("closest('[data-unl-cancel]')");
  const handler = src.slice(from, src.indexOf("closest('[data-unl-resume]')", from));
  const order = ['loadPlan(getMyPlan)', 'paintPlan(res)', 'unlimitedCancelledMessage(after)', 'await refreshAll()'];
  const at = order.map((step) => handler.indexOf(step));
  assert.ok(at.every((n) => n > 0), String(at));
  assert.deepEqual(at, [...at].sort((a, b) => a - b));
});

test('leaving a refused trial cancels only that payment', async () => {
  const plan = (u) => ({ unlimited: { active: false, subscription_mode: 'trial', ...u } });
  const refused = plan({ subscription_status: 'incomplete', trial_card_refused_utc: '2026-12-25T06:30:13Z' });
  const ended = plan({ subscription_status: 'canceled' });
  const run = async (plans, cancel) => {
    const calls = [];
    const result = closeRefusedTrial({
      getPlan: async () => { calls.push('plan'); return plans.shift(); },
      cancel: async () => { calls.push('cancel'); return cancel(); },
    });
    return { calls, result: await result.catch((err) => err) };
  };
  const gone = () => { throw Object.assign(new Error('gone'), { body: { error: { code: 'plan_not_found' } } }); };

  assert.deepEqual(await run([refused], () => ended), { calls: ['plan', 'cancel'], result: ended });
  // Started with another card since the page loaded: never cancelled.
  const started = plan({ active: true, trial_active: true, subscription_status: 'trialing' });
  assert.deepEqual(await run([started], () => ended), { calls: ['plan'], result: started });
  // Ended by Stripe in the meantime, or an answer without the plan: ask again.
  assert.deepEqual(await run([refused, ended], gone), { calls: ['plan', 'cancel', 'plan'], result: ended });
  assert.deepEqual(await run([refused, ended], () => ({})), { calls: ['plan', 'cancel', 'plan'], result: ended });
  // An unknown plan is an error, never "no plan".
  assert.match((await run([{ unavailable: true }], () => ended)).result.message, /Could not load your plan/);
  assert.match((await run([refused, { unavailable: true }], gone)).result.message, /Could not load your plan/);
  assert.equal((await run([refused], () => { throw new Error('offline'); })).result.message, 'offline');

  assert.equal(refusedTrialClosedMessage(parseUnlimitedSubscription(ended)), '');
  assert.match(refusedTrialClosedMessage(parseUnlimitedSubscription(started)), /plan has changed/);
  const off = plan({ active: true, trial_active: true, subscription_status: 'trialing', cancel_at_period_end: true });
  assert.match(refusedTrialClosedMessage(parseUnlimitedSubscription(off)), /renewal is now off/);
});

test('offer card shows terms, the right CTA, and the $1 or $29 choice', () => {
  const html = renderUnlimitedOfferHtml({ kind: 'trial', seats: 2, features: ALL_ON, nowMs: Date.parse('2026-12-17T10:00:00Z') });
  assert.match(html, /data-unl-checkout="trial"/);
  assert.match(html, /Start \$1 trial/);
  assert.match(html, /Dec 18, 2026, 10:00 UTC/);
  assert.match(html, /data-unl-kind="monthly" aria-pressed="false"><b>\$29<\/b><span>Card or crypto\.</);
  assert.equal(html.match(/data-unl-method/g).length, 1, 'the $1 day is card only');
  assert.equal(UNLIMITED_PLAN.id, 'unlimited');
  const crypto = renderUnlimitedOfferHtml({ kind: 'monthly', seats: 3, method: 'tron_trc20', tronEnabled: true, features: ALL_ON });
  assert.match(crypto, /data-pass-subscribe="unlimited" data-pass-rail="tron_trc20" >Pay \$29 with USDT</);
  assert.doesNotMatch(crypto, /data-unl-seat-step|data-unl-kind="annual"|data-unl-checkout/, 'one seat for 30 days');
  assert.match(crypto, /does not renew automatically/);
  assert.doesNotMatch(html, /data-unl-seat-step/, 'trial is 1 seat, no stepper');

  const monthly = renderUnlimitedOfferHtml({ kind: 'monthly', seats: 2, features: { ...ALL_ON, annualEnabled: false } });
  assert.match(monthly, /Subscribe \(\$58\/mo\)/);
  assert.doesNotMatch(monthly, /data-unl-seat-step="1"[^>]*disabled/, 'below max seats the + button is enabled');
  assert.doesNotMatch(monthly, /data-unl-kind="annual"/);

  const maxed = renderUnlimitedOfferHtml({ kind: 'monthly', seats: 5, features: { ...ALL_ON, annualEnabled: false } });
  assert.match(maxed, /Subscribe \(\$145\/mo\)/);
  assert.match(maxed, /data-unl-seat-step="1"[^>]*disabled/, 'at max seats the + button is disabled');

  const paused = renderUnlimitedOfferHtml({ kind: 'monthly', features: ALL_ON, unavailableReason: 'Sales paused' });
  assert.match(paused, /data-unl-checkout="monthly" disabled/);
  assert.doesNotMatch(renderUnlimitedOfferHtml({ kind: 'monthly', features: ALL_ON, note: '<img src=x>' }), /<img/);
});

test('an account with cards off can pay from the balance, and ?go=checkout never starts a card checkout', () => {
  const open = { hasCatalog: true, salesEnabled: true, soldOut: false };
  const blockedReason = unlimitedCheckoutUnavailableReason(open, { cardsDisabled: true });
  assert.match(blockedReason, /Card payments are not available/);
  assert.equal(unlimitedCheckoutUnavailableReason(open, { cardsDisabled: false }), '');
  assert.match(unlimitedCheckoutUnavailableReason({ ...open, salesEnabled: false }, { cardsDisabled: true }), /paused/);
  const html = renderUnlimitedOfferHtml({ kind: 'trial', features: ALL_ON, unavailableReason: blockedReason, cardsDisabled: true, saleClosed: false, walletEnabled: true });
  assert.doesNotMatch(html, /data-unl-checkout|data-unl-wallet|data-unl-kind="trial"/);
  assert.match(html, /value="card" data-unl-method\s+disabled/);
  assert.match(renderUnlimitedOfferHtml({ kind: 'monthly', method: 'base_usdc', features: ALL_ON, unavailableReason: 'Sold out' }), /data-pass-rail="base_usdc" disabled/);
  const pay = html.match(/<button[^>]*data-pass-subscribe="unlimited"[^>]*>/)?.[0];
  assert.ok(pay, 'pay-from-balance button is shown');
  assert.doesNotMatch(pay, /disabled/);
  const go = { params: { go: 'checkout', plan: 'unlimited', billing: 'monthly' }, planData: {}, sub: { trialEligible: true }, intentKind: 'monthly', catalogKnown: true };
  const decide = (cardsDisabled) => unlimitedAutoCheckoutDecision({ ...go, blocked: Boolean(unlimitedCheckoutUnavailableReason(open, { cardsDisabled })) });
  assert.equal(decide(false), 'monthly');
  assert.equal(decide(true), 'skip');
});

test('subscription card has seat stepper, lane meter, UTC reset, cancel and portal', () => {
  const now = Date.parse('2026-12-17T10:00:00Z');
  const sub = parseUnlimitedSubscription({
    unlimited: {
      active: true, agents: 1, subscription_status: 'active', renewal_date_utc: '2027-01-17T10:00:00Z',
      fair_use_units_24h: 2_500_000, fair_use_units_per_day: 2_500_000, slow_lane: true,
      slow_lane_units_per_hour: 200_000, next_admit_utc: '2026-12-17T10:02:00Z', daily_reset_utc: '2026-12-18T00:00:00Z',
    },
  }, now);
  const html = renderUnlimitedSubscriptionHtml({ sub, pendingSeats: 2, highlightCancel: true, nowMs: now });
  assert.match(html, /data-unl-seat-step/);
  assert.match(html, /data-unl-seats-save/);
  assert.match(html, /Unlimited \(paced speed\)/);
  assert.match(html, /24h full-speed used/);
  assert.match(html, /title="Full speed returns at 00:00 UTC">Full speed in 14h<\/span>/);
  assert.match(html, /Next request in 2m \(10:02 UTC\)\. Keep running at \$0 extra, or turn on PAYG overflow below for full speed now\./);
  assert.match(html, /<details class="unl-lane-details">/);
  assert.match(html, /How usage is counted/);
  assert.match(html, /2\.5M of 2\.5M units used in the last 24h\. Paced at 200k units\/hr\. Output tokens count 1:1, fresh input is 4x cheaper, and cached input is 200x cheaper \(a 100k cached turn with 1k output uses less than 0\.02% of your full-speed allowance\)\. Each hour of usage expires 24 hours later \(idle hours have nothing to roll off\)\. Next request in 2m \(10:02 UTC\)\. Full speed returns at 00:00 UTC\./);
  assert.doesNotMatch(html, /0\.25x fresh input|0\.005x cached input/);
  const noCapSub = parseUnlimitedSubscription({
    unlimited: { active: true, agents: 1, subscription_status: 'active', renewal_date_utc: '2027-01-17T10:00:00Z', fair_use_units_per_day: 0 },
  }, now);
  const noCapHtml = renderUnlimitedSubscriptionHtml({ sub: noCapSub, nowMs: now });
  assert.match(noCapHtml, /How usage is counted/);
  assert.match(noCapHtml, /Output tokens count 1:1, fresh input is 4x cheaper, and cached input is 200x cheaper/);
  assert.doesNotMatch(noCapHtml, /of 0 units used|0\.25x|0\.005x/);
  assert.match(html, /data-unl-cancel/);
  assert.match(html, /data-unl-portal/);
  assert.match(html, /Jan 17, 2027, 10:00 UTC/);
  assert.match(html, /One click cancels renewal/);

  // Slow lane with PAYG overflow already on shows active cue.
  const slowOverflowOn = renderUnlimitedSubscriptionHtml({
    sub, nowMs: now, busyBehavior: { busyBehavior: 'payg_overflow', slowLaneOverflow: true },
  });
  assert.match(slowOverflowOn, /PAYG overflow is on: paced requests run at full speed on your credit balance\./);
  assert.match(slowOverflowOn, /unl-lane-cue is-active/);

  const fastSub = parseUnlimitedSubscription({
    unlimited: {
      active: true, agents: 1, subscription_status: 'active', renewal_date_utc: '2027-01-17T10:00:00Z',
      lane: 'fast', fair_use_units_24h: 6_600_000, fair_use_units_per_day: 8_000_000, slow_lane: false,
      daily_reset_utc: '2026-12-18T06:00:00Z',
    },
  }, now);
  const fastHtml = renderUnlimitedSubscriptionHtml({ sub: fastSub, nowMs: now });
  assert.match(fastHtml, /<strong>Full speed<\/strong> <span class="unl-lane-muted">· 6\.6M \/ 8M units \(24h\)<\/span>/);
  assert.match(fastHtml, /title="Next refill at 06:00 UTC"><strong>17% left<\/strong> <span class="unl-lane-muted">· refills in 20h<\/span>/);
  assert.match(fastHtml, /Next refill at 06:00 UTC\./);
  assert.match(fastHtml, /background-size:\d+% 100%/);
  assert.doesNotMatch(fastHtml, /Full speed returns|PAYG overflow below/);

  // Zero usage fast lane shows clean 100% left without empty reset copy.
  const zeroSub = parseUnlimitedSubscription({
    unlimited: {
      active: true, agents: 1, subscription_status: 'active', renewal_date_utc: '2027-01-17T10:00:00Z',
      lane: 'fast', fair_use_units_24h: 0, fair_use_units_per_day: 8_000_000, slow_lane: false,
    },
  }, now);
  const zeroHtml = renderUnlimitedSubscriptionHtml({ sub: zeroSub, nowMs: now });
  assert.match(zeroHtml, /<strong>100% left<\/strong><\/span>/);
  assert.doesNotMatch(zeroHtml, /refills in/);

  // Past timestamp falls back cleanly without negative countdown.
  const pastHtml = renderUnlimitedSubscriptionHtml({ sub: fastSub, nowMs: Date.parse('2026-12-18T06:05:00Z') });
  assert.match(pastHtml, /<strong>17% left<\/strong> <span class="unl-lane-muted">· refills at 06:00 UTC<\/span>/);

  const meteredSub = parseUnlimitedSubscription({
    unlimited: {
      active: true, agents: 1, subscription_status: 'active', renewal_date_utc: '2027-01-17T10:00:00Z',
      lane: 'metered', fair_use_units_24h: 8_000_000, fair_use_units_per_day: 8_000_000,
      daily_reset_utc: '2026-12-18T00:00:00Z',
    },
  }, now);
  const meteredHtml = renderUnlimitedSubscriptionHtml({ sub: meteredSub, nowMs: now });
  assert.match(meteredHtml, /<strong>Daily allowance used<\/strong> <span class="unl-lane-muted">· PAYG active<\/span>/);
  assert.match(meteredHtml, /title="Full speed returns at 00:00 UTC">Full speed in 14h<\/span>/);
  assert.match(meteredHtml, /Full speed returns at 00:00 UTC\./);
  assert.doesNotMatch(meteredHtml, /units freed/);

  const fastRolloffSub = parseUnlimitedSubscription({
    unlimited: {
      active: true, agents: 1, subscription_status: 'active', renewal_date_utc: '2027-01-17T10:00:00Z',
      lane: 'fast', fair_use_units_24h: 6_600_000, fair_use_units_per_day: 8_000_000, slow_lane: false,
      daily_reset_utc: '2026-12-17T10:45:00Z', daily_reset_rolloff_units: 1_500_000,
    },
  }, now);
  const fastRolloffHtml = renderUnlimitedSubscriptionHtml({ sub: fastRolloffSub, nowMs: now });
  assert.match(fastRolloffHtml, /title="Next rolloff: \+1\.5M units at 10:45 UTC"><strong>17% left<\/strong> <span class="unl-lane-muted">· \+1\.5M frees in 45m<\/span>/);
  assert.match(fastRolloffHtml, /Next rolloff: \+1\.5M units at 10:45 UTC\./);
  assert.doesNotMatch(fastRolloffHtml, /refills in/);

  const slowRolloffSub = parseUnlimitedSubscription({
    unlimited: {
      active: true, agents: 1, subscription_status: 'active', renewal_date_utc: '2027-01-17T10:00:00Z',
      lane: 'slow', fair_use_units_24h: 9_200_000, fair_use_units_per_day: 8_000_000, slow_lane: true,
      slow_lane_units_per_hour: 200_000, next_admit_utc: '2026-12-17T10:00:30Z',
      daily_reset_utc: '2026-12-17T13:20:00Z', daily_reset_rolloff_units: 2_700_000,
    },
  }, now);
  const slowRolloffHtml = renderUnlimitedSubscriptionHtml({ sub: slowRolloffSub, nowMs: now });
  assert.match(slowRolloffHtml, /Next request in &lt;1m \(10:00 UTC\)/);
  assert.match(slowRolloffHtml, /title="Full speed returns at 13:20 UTC \(\+2\.7M units freed\)">Full speed in 3h 20m<\/span>/);
  assert.match(slowRolloffHtml, /Full speed returns at 13:20 UTC \(\+2\.7M units freed\)\./);

  const meteredRolloffSub = parseUnlimitedSubscription({
    unlimited: {
      active: true, agents: 1, subscription_status: 'active', renewal_date_utc: '2027-01-17T10:00:00Z',
      lane: 'metered', fair_use_units_24h: 9_200_000, fair_use_units_per_day: 8_000_000,
      daily_reset_utc: '2026-12-17T13:20:00Z', daily_reset_rolloff_units: 2_700_000,
    },
  }, now);
  const meteredRolloffHtml = renderUnlimitedSubscriptionHtml({ sub: meteredRolloffSub, nowMs: now });
  assert.match(meteredRolloffHtml, /title="Full speed returns at 13:20 UTC \(\+2\.7M units freed\)">Full speed in 3h 20m<\/span>/);
  assert.match(meteredRolloffHtml, /Full speed returns at 13:20 UTC \(\+2\.7M units freed\)\./);

  const ending = renderUnlimitedSubscriptionHtml({ sub: { ...sub, cancelAtPeriodEnd: true } });
  assert.doesNotMatch(ending, /data-unl-cancel/);
  assert.match(ending, /Cancels at period end/);
  assert.match(ending, /Off, no further charges/);
  assert.match(ending, /data-unl-resume/);
  assert.match(ending, /Nothing is charged now\. \$29 is charged to your saved card on Jan 17, 2027, 10:00 UTC and every month after, until you cancel\./);
  assert.doesNotMatch(html, /data-unl-resume/, 'a renewing plan has nothing to resume');
  for (const state of [{ unpaid: true }, { pastDue: true }]) {
    assert.doesNotMatch(renderUnlimitedSubscriptionHtml({ sub: { ...sub, cancelAtPeriodEnd: true, ...state } }), /data-unl-resume/);
  }
  assert.match(renderUnlimitedSubscriptionHtml({ sub: { ...sub, cancelAtPeriodEnd: true }, busy: true }), /data-unl-resume disabled/);

  const endingWith = (raw) => renderUnlimitedSubscriptionHtml({ sub: parseUnlimitedSubscription({ unlimited: {
    active: true, agents: 1, subscription_status: 'active', cancel_at_period_end: true, renewal_date_utc: '2027-01-17T10:00:00Z', ...raw,
  } }, now) });
  assert.match(endingWith({ subscription_mode: 'annual', agents: 2, subscription_seats: 2 }), /\$580 is charged to your saved card on Jan 17, 2027, 10:00 UTC and every year after/);
  // A trial that ends today: the text must not say nothing is charged today.
  const trial = endingWith({ subscription_mode: 'trial', subscription_status: 'trialing', trial_active: true, renewal_date_utc: '2026-12-17T22:00:00Z' });
  assert.match(trial, /Nothing is charged now\. \$29 is charged to your saved card on Dec 17, 2026, 22:00 UTC/);
  assert.doesNotMatch(trial, /charged today/);
  assert.doesNotMatch(endingWith({ renewal_date_utc: '2026-12-17T09:00:00Z' }), /data-unl-resume/, 'no charge date in the past');
});

test('portal links must be Stripe billing portal URLs; error codes map to plain messages', () => {
  assert.equal(isSafeStripePortalUrl('https://billing.stripe.com/p/session/abc'), true);
  assert.equal(isSafeStripePortalUrl('https://billing.stripe.com.evil.example/'), false);
  assert.equal(isSafeStripePortalUrl('http://billing.stripe.com/x'), false);
  assert.match(formatUnlimitedSubscriptionError({ body: { error: { code: 'trial_already_used' } } }, 'x'), /already used its \$1 trial/);
  assert.equal(formatUnlimitedSubscriptionError({ message: 'boom' }, 'x'), 'boom');
  assert.equal(formatUnlimitedSubscriptionError({ message: 'Not Found', body: { error: { code: 'not_found' } } }, 'x'), 'x');
});

test('balance.js calls the subscription endpoints only behind cardSubscriptionEnabled', () => {
  const src = read('console/views/balance.js');
  const handler = src.slice(src.indexOf('function handleUnlimitedClick'), src.indexOf('const onRootClick'));
  assert.match(handler, /^function handleUnlimitedClick\(e\) \{\n\s+if \(!unlFeatures\.cardSubscriptionEnabled\) return false;/);
  for (const fn of ['createUnlimitedCheckout(', 'cancelUnlimitedSubscription(', 'resumeUnlimitedSubscription(', 'updateUnlimitedSeats(', 'createUnlimitedPortalSession(']) {
    const outside = src.replace(handler, '');
    assert.equal(outside.includes(fn), false, `${fn} must only be called inside handleUnlimitedClick`);
  }
  assert.doesNotMatch(src, /scrollUnlimitedIntoView\(['"]\[data-unl-cancel\]/, 'the cancel link must not focus the Cancel button');
  assert.match(src, /function paintUnlimitedSubscriptionCard\(planData, wrap\) \{\n\s+if \(!unlFeatures\.cardSubscriptionEnabled\) return false;/);

  const api = read('console/api.js');
  for (const path of ['checkout', 'cancel', 'resume', 'seats', 'portal']) {
    assert.match(api, new RegExp(`postUnlimited\\('${path}'`));
  }
  assert.match(api, /\/v1\/plans\/unlimited\/\$\{path\}/);
});

test('setup prompt follows the Wave 2 flags', async () => {
  const { buildAgentSetupPrompt } = await import('../src/unlimited-config.mjs');
  const off = buildAgentSetupPrompt('claude-code', 'messages', 'standard');
  assert.doesNotMatch(off, /mcp\/account/);
  assert.doesNotMatch(off, /Wildcard aliasing/);
  const on = buildAgentSetupPrompt('claude-code', 'messages', 'standard', { accountMcpEnabled: true, wildcardAliasingEnabled: true });
  assert.match(on, /claude mcp add --transport http malibu-account https:\/\/api\.malibu\.tech\/mcp\/account/);
  assert.match(on, /Wildcard aliasing/);

});

test('Console matches the PR 2B card API shapes', async () => {
  const mod = await import('../console/views/unlimited-subscription.mjs');
  // Redirects are absolute https://malibu.tech URLs built from checked paths.
  assert.equal(mod.unlimitedReturnUrl(sanitizeConsoleReturnPath(mod.UNLIMITED_RETURN_PATHS.checkoutSuccess)),
    'https://malibu.tech/console/balance/?plan=unlimited&checkout=success');
  assert.equal(mod.unlimitedReturnUrl(sanitizeConsoleReturnPath('//evil.example/')), '');

  const api = read('console/api.js');
  assert.match(api, /success_url: successUrl/);
  assert.match(api, /cancel_url: cancelUrl/);
  assert.match(api, /return_url: returnUrl/);
  assert.doesNotMatch(api, /success_path|cancel_path|return_path/);
  const bal = read('console/views/balance.js');
  assert.match(bal, /res\?\.checkout_url/);
  assert.match(bal, /res\?\.portal_url/);
  assert.match(bal, /res\?\.seats_status/);

  // /me fields: subscription_mode, subscription_seats, lane, daily_reset_utc.
  const annual = parseUnlimitedSubscription({ unlimited: {
    active: true, subscription_status: 'active', subscription_mode: 'annual', subscription_seats: 1, agents: 2,
    lane: 'metered', daily_reset_utc: '2026-12-18T00:00:00Z',
  } });
  assert.equal(annual.interval, 'year');
  assert.equal(annual.priceUsd, 290);
  assert.equal(annual.seats, 1);
  assert.equal(annual.entitledSeats, 2);
  assert.equal(annual.metered, true);
  assert.equal(annual.slowLane, false);
  const html = renderUnlimitedSubscriptionHtml({ sub: annual });
  assert.match(html, /<strong>Daily allowance used<\/strong> <span class="unl-lane-muted">· PAYG active<\/span>/);
  assert.match(html, /Full speed in|Full speed at/);
  assert.match(html, /2 seats until the next renewal, then 1/);
  assert.equal(parseUnlimitedSubscription({ unlimited: { lane: 'slow' } }).slowLane, true);
  // The mode stays 'trial' until the first monthly invoice is paid; only the status decides.
  assert.equal(parseUnlimitedSubscription({ unlimited: { subscription_status: 'active', subscription_mode: 'trial' } }).trialActive, false);
  assert.equal(parseUnlimitedSubscription({ unlimited: { subscription_status: 'trialing', subscription_mode: 'trial' } }).trialActive, true);

  // Seat copy: more seats now (prorated), fewer from next renewal.
  const one = parseUnlimitedSubscription({ unlimited: { active: true, subscription_status: 'active', subscription_seats: 1, agents: 1 } });
  assert.match(renderUnlimitedSubscriptionHtml({ sub: one, pendingSeats: 2 }), /charged now and the seat is added once it is paid/);
  const two = parseUnlimitedSubscription({ unlimited: { active: true, subscription_status: 'active', subscription_seats: 2, agents: 2 } });
  assert.match(renderUnlimitedSubscriptionHtml({ sub: two, pendingSeats: 1 }), /from your next renewal/);

  for (const code of ['plan_already_active', 'plan_sold_out', 'plan_sales_closed', 'mode_unavailable', 'plan_checkout_unavailable',
    'seats_unavailable_in_trial', 'stripe_account_frozen', 'card_payments_disabled', 'plan_not_found', 'billing_portal_unavailable', 'invalid_redirect_url']) {
    const msg = formatUnlimitedSubscriptionError({ body: { error: { code } }, message: 'RAW' }, 'x');
    assert.notEqual(msg, 'RAW', `${code} should map to Console copy`);
  }
  const paused = formatUnlimitedSubscriptionError({ body: { error: { code: 'card_payments_paused', message: 'Pay again after 2026-12-25 14:05 UTC. x' } } }, 'x');
  assert.match(paused, /paused\. You can pay by card again after Dec 2[56], 2026/);
  assert.match(paused, /top up with crypto and pay from your balance/);
});

test('an ended trial with an unpaid renewal never shows a future trial end', () => {
  const card = (over) => renderUnlimitedSubscriptionHtml({ highlightCancel: true, sub: parseUnlimitedSubscription({ unlimited: {
    active: false, trial_active: false, subscription_mode: 'trial', subscription_seats: 1, agents: 1,
    renewal_date_utc: '2027-01-21T08:02:06Z', ...over,
  } }) });

  const failed = card({ subscription_status: 'past_due' });
  assert.match(failed, /Payment failed/);
  assert.match(failed, /Your trial has ended and the \$29 payment failed/);
  const pending = card({ subscription_status: 'active' });
  assert.match(pending, /Payment pending/);
  assert.match(pending, /has not cleared yet/);
  for (const html of [failed, pending]) {
    assert.match(html, /<dt>Trial<\/dt><dd>Ended<\/dd>/);
    assert.match(html, /<dt>Payment due<\/dt><dd>\$29\/mo<\/dd>/);
    assert.doesNotMatch(html, /Trial ends|Renews|charged automatically|Jan 21, 2027|data-unl-lane/);
  }

  for (const [status, badge] of [['active', /Payment pending/], ['past_due', /Payment failed/]]) {
    const canceling = card({ subscription_status: status, cancel_at_period_end: true });
    assert.match(canceling, badge);
    assert.match(canceling, /<dt>Renewal<\/dt><dd>Off<\/dd>/);
    assert.match(canceling, /paused and renewal is off/);
    assert.doesNotMatch(canceling, /Cancels at period end|restarts/);
  }
  const paused = card({ subscription_status: 'paused' });
  assert.match(paused, /<dt>Trial<\/dt><dd>Ended<\/dd>/);
  assert.match(paused, />Paused<\/span>/);
  assert.match(paused, /no payment was made, so the plan is paused/);
  assert.doesNotMatch(paused, /Payment pending|restarts|about a day/);
  // Ended subscriptions never reach this card: the page shows the offer instead.
  for (const status of ['canceled', 'incomplete_expired']) {
    const ended = parseUnlimitedSubscription({ unlimited: { active: false, subscription_mode: 'trial', subscription_status: status } });
    assert.equal(ended.hasSubscription, false);
    assert.equal(ended.unpaid, false);
  }
  const incomplete = card({ subscription_status: 'incomplete' });
  assert.match(incomplete, /has not started/);
  for (const html of [paused, incomplete]) assert.doesNotMatch(html, /Renews|Jan 21, 2027/);

  // A failed monthly renewal is paused too, without trial wording.
  const monthly = card({ subscription_status: 'past_due', subscription_mode: 'monthly' });
  assert.match(monthly, /Your paid period has ended/);
  assert.doesNotMatch(monthly, /trial|Jan 21, 2027/i);

  // Unchanged: a running trial, and a paid month.
  const trial = card({ active: true, trial_active: true, subscription_status: 'trialing', trial_ends_utc: '2026-12-23T08:02:06Z' });
  assert.match(trial, /<dt>Trial ends<\/dt><dd>Dec 23, 2026/);
  const paid = card({ active: true, subscription_status: 'active', subscription_mode: 'monthly' });
  assert.match(paid, /<dt>Renews<\/dt><dd>Jan 21, 2027/);
  assert.doesNotMatch(paid, /Trial|Payment/);
});

test('an existing Unlimited plan leads Plans & Billing and explains the balance', async () => {
  const { parseUnlimitedPlanSummary } = await import('../console/views/balance-helpers.mjs');
  const ctx = (raw, legacy = {}) => unlimitedBillingContext({ sub: parseUnlimitedSubscription({ unlimited: raw }), legacy });
  for (const raw of [
    { active: true, trial_active: true, subscription_mode: 'trial', subscription_status: 'trialing' },
    { active: true, subscription_mode: 'monthly', subscription_status: 'active' },
    { active: true, subscription_mode: 'monthly', subscription_status: 'active', lane: 'slow' },
  ]) {
    const c = ctx(raw);
    assert.equal(c.pinTop, true);
    assert.match(c.balanceHint, /does not use this balance/);
    assert.equal(c.noTierBadge, 'No tier (optional)');
    assert.match(c.noTierNote, /Your Unlimited plan is active/);
  }
  // A plan paid from balance is an existing plan too.
  assert.equal(ctx({}, { active: true }).pinTop, true);
  // Unpaid: still first, but never called active.
  const unpaid = ctx({ active: false, subscription_mode: 'trial', subscription_status: 'past_due' });
  assert.deepEqual(unpaid, { pinTop: true, running: false, balanceHint: '', noTierBadge: '', noTierNote: '' });
  // Past the allowance on pay-as-you-go: the balance is used, so no hint.
  assert.equal(ctx({ active: true, subscription_status: 'active', lane: 'metered' }).balanceHint, '');
  // Same for a plan paid from balance, read by the page's own parser.
  const fromBalance = (over) => {
    const raw = { active: true, fair_use_units_per_day: 100, ...over };
    return unlimitedBillingContext({ sub: parseUnlimitedSubscription({ unlimited: raw }), legacy: parseUnlimitedPlanSummary({ unlimited: raw }) });
  };
  assert.match(fromBalance({}).balanceHint, /does not use this balance/);
  assert.match(fromBalance({ fair_use_daily_exceeded: true, slow_lane: true }).balanceHint, /does not use this balance/);
  assert.equal(fromBalance({ fair_use_daily_exceeded: true }).balanceHint, '');
  assert.equal(fromBalance({ fair_use_exceeded: true }).balanceHint, '');
  // A failed refresh keeps the painted card on screen.
  const page = read('console/views/balance.js');
  const start = page.indexOf('function paintPlan(planData');
  assert.match(page.slice(start, page.indexOf('lastPlan = planData', start)), /if \(!lastPlan\) \{\n\s*el\('unlimited-wrap'\)/);
  // No plan, or an ended one: the page stays as it was.
  for (const raw of [{}, { active: false, subscription_status: 'canceled', subscription_mode: 'monthly' }]) {
    assert.deepEqual(ctx(raw), { pinTop: false, running: false, balanceHint: '', noTierBadge: '', noTierNote: '' });
  }

  const card = renderUnlimitedSubscriptionHtml({ sub: parseUnlimitedSubscription({ unlimited: { active: true, trial_active: true, subscription_mode: 'trial', subscription_status: 'trialing' } }) });
  assert.match(card, /Trial · Active/);
  assert.match(card, /Call model <code>deepseek-v4\.1-flash-1214<\/code>/);
});

test('the sidebar names the Unlimited plan and unpaid plans get no deposit offer', async () => {
  const { evaluateUpgradePromptState } = await import('../console/views/upgrade-prompt.mjs');
  const plan = (unlimited) => ({ active: false, unlimited });
  const trial = plan({ active: true, trial_active: true, subscription_mode: 'trial', subscription_status: 'trialing' });
  const paid = plan({ active: true, subscription_mode: 'monthly', subscription_status: 'active' });
  const failed = plan({ active: false, subscription_mode: 'trial', subscription_status: 'past_due' });
  const pending = plan({ active: false, subscription_mode: 'trial', subscription_status: 'active' });
  const none = plan({ active: false });
  const ended = plan({ active: false, subscription_mode: 'monthly', subscription_status: 'canceled' });

  const pill = unlimitedRailPill(trial, '$0.00');
  assert.deepEqual([pill.label, pill.value, pill.sub], ['Balance', '$0.00', 'Unlimited · Trial active']);
  const paidPill = unlimitedRailPill(paid, '$14.72');
  assert.deepEqual([paidPill.label, paidPill.value, paidPill.sub], ['Balance', '$14.72', 'Unlimited · Active']);
  assert.deepEqual([unlimitedRailPill(plan({ active: true })).label, unlimitedRailPill(plan({ active: true })).value], ['Balance', '$0.00']);
  assert.equal(unlimitedRailPill(failed).value, 'Payment failed');
  assert.equal(unlimitedRailPill(pending).value, 'Payment pending');
  for (const other of [none, ended, null, { unavailable: true }]) assert.equal(unlimitedRailPill(other, '$5.00'), null);

  const prompt = (planData) => evaluateUpgradePromptState({ availableUsd: 0, quotaPercent: 95, dailyTokensLimit: 1_000_000, planData });
  for (const p of [failed, pending, trial, paid]) assert.equal(prompt(p).show, false);
  for (const p of [none, ended, null]) assert.equal(prompt(p).show, true);

  const html = read('console/index.html');
  assert.match(html, /fetchPlan: fetchPlanForRail/);
  assert.match(html, /import \{[^}]*unlimitedRailPill[^}]*\} from '\.\/views\/unlimited-subscription\.mjs'/);
});

test('the sidebar offers Unlimited only to accounts known not to have it', async () => {
  const { unlimitedRailOffer } = await import('../console/views/unlimited-subscription.mjs');
  const offer = (unlimited) => unlimitedRailOffer({ unlimited }, { signedIn: true });
  const link = { label: 'Unlimited · $29/mo', href: '/console/unlimited/?plan=unlimited&billing=monthly&src=console-sidebar' };
  const trialLink = { ...link, href: '/console/unlimited/?plan=unlimited&mode=trial&src=console-sidebar' };

  assert.deepEqual(unlimitedRailOffer(null, { signedIn: false }), trialLink);
  assert.deepEqual(offer({ active: false, trial_eligible: true }), trialLink);
  assert.deepEqual(offer({ active: false, trial_eligible: false }), link);
  assert.deepEqual(offer({ active: false, subscription_status: 'canceled', subscription_mode: 'trial' }), link);
  assert.deepEqual(unlimitedRailOffer({ member: { tier: 'pro' }, unlimited: { active: false } }, { signedIn: true }), link);

  for (const planData of [null, { unavailable: true }]) assert.equal(unlimitedRailOffer(planData, { signedIn: true }), null);
  assert.equal(offer({ active: true, subscription_status: 'active' }), null);
  assert.equal(offer({ active: true, subscription_status: 'active', cancel_at_period_end: true, renewal_date_utc: '2999-01-01T00:00:00Z' }), null);
  assert.equal(offer({ active: false, subscription_status: 'past_due' }), null);
  assert.equal(unlimitedRailOffer(null, { signedIn: false, features: { cardSubscriptionEnabled: false } }), null);

  const { unlimitedRailBadge } = await import('../console/views/unlimited-subscription.mjs');
  const html = read('console/index.html');
  assert.doesNotMatch(html, /class="rail-unlimited"/);
  assert.doesNotMatch(html, /data-rail-unlimited(?![a-z-])/);
  assert.match(html, /class="item rail-item-unlimited"[^>]*data-workspace="unlimited"[^>]*data-rail-unlimited-item/);
  assert.match(html, /data-rail-unl-meta hidden/);
  assert.match(html, /unlimitedRailBadge\(rail\.plan, \{ signedIn/);
  assert.deepEqual(unlimitedRailBadge(null, { signedIn: false }), { tone: 'offer', text: '$1 trial' });
  assert.deepEqual(unlimitedRailBadge(null, { signedIn: false, features: { cardSubscriptionEnabled: true, trialEnabled: false } }), { tone: 'offer', text: '$29/mo' });
  assert.equal(unlimitedRailBadge(null, { signedIn: false, features: { cardSubscriptionEnabled: false } }), null);
  assert.equal(unlimitedRailBadge(null, { signedIn: true }), null);
  assert.equal(unlimitedRailBadge({ unavailable: true }, { signedIn: true }), null);
  assert.deepEqual(unlimitedRailBadge({ unlimited: { active: false, trial_eligible: true } }, { signedIn: true }), { tone: 'offer', text: '$1 trial' });
  assert.deepEqual(unlimitedRailBadge({ unlimited: { active: false, trial_eligible: false } }, { signedIn: true }), { tone: 'offer', text: '$29/mo' });
  assert.deepEqual(unlimitedRailBadge({ unlimited: { active: true, subscription_status: 'active', fair_use_units_24h: 5_100_000, fair_use_units_per_day: 8_000_000 } }, { signedIn: true }), { tone: 'fast', text: '36% left' });
  assert.deepEqual(unlimitedRailBadge({ unlimited: { active: true, subscription_status: 'active', fair_use_units_per_day: 0 } }, { signedIn: true }), { tone: 'fast', text: 'Active' });
  assert.deepEqual(unlimitedRailBadge({ unlimited: { active: true, subscription_status: 'active', lane: 'slow', slow_lane: true } }, { signedIn: true }), { tone: 'slow', text: 'Paced' });
  assert.deepEqual(unlimitedRailBadge({ unlimited: { active: true, subscription_status: 'active', lane: 'metered' } }, { signedIn: true }), { tone: 'slow', text: 'PAYG' });
  assert.deepEqual(unlimitedRailBadge({ unlimited: { active: false, subscription_status: 'past_due' } }, { signedIn: true }), { tone: 'warn', text: 'Past due' });

  // A link to the offer lands on its tab, and checkout messages show there.
  const balance = read('console/views/balance.js');
  assert.match(balance, /sayUnlimited\('Opening secure checkout…'\)/);
  for (const o of [{}, { planId: 'unlimited' }, { planId: 'unlimited', stripeReturn: 'success' }]) assert.equal(initialBillingTab(o), 'unlimited');
  for (const o of [{ topup: '25' }, { topup: '25', planId: 'unlimited' }, { planId: 'starter' }, { stripeReturn: 'success' }]) assert.equal(initialBillingTab(o), 'add');

  // Billing hands each new plan answer to the sidebar, so a purchase removes
  // the offer without a reload.
  assert.match(balance, /if \(planData !== lastPlan && forKey === loadKey\(\)\) onPlanLoaded\?\.\(planData\);/);
  // Paying from the balance brings the confirm step into view once painted.
  assert.match(balance, /paintConfirmBar\(\);\n\s*if \(tierId === UNLIMITED_PLAN\.id\) showUnlimitedConfirmBar\(\);/);
  assert.match(read('console/workspace.js'), /onAuthChanged,\n\s*onPlanLoaded,\n\s*selectModel/);
  assert.match(html, /onPlanLoaded: \(plan\) => \{\n\s*syncRailKey\(\);\n\s*rail\.plan = plan;\n\s*paintRailPill\(\);/);
});

test('signed-out copy follows card subscriptions when they are on', async () => {
  const mod = await import('../console/views/unlimited-subscription.mjs');
  const { renderSignedOutHtml } = await import('../console/views/balance-helpers.mjs');
  const legacy = renderSignedOutHtml('unlimited');
  assert.match(legacy, /\/ 30d/, 'default stays the 30-day wording while the flag is off');

  const now = Date.parse('2026-12-17T10:00:00Z');
  const panel = mod.renderUnlimitedSignedOutPanelHtml({ kind: 'trial', seats: 2, nowMs: now });
  const html = renderSignedOutHtml('unlimited', undefined, { unlimitedPanelHtml: panel });
  assert.match(html, /Sign in to start the Unlimited Plan \(\$1 for 24 hours, then \$29 a month\)/);
  assert.match(html, /Dec 18, 2026, 10:00 UTC/);
  assert.match(html, /data-account/);
  // No keyless key on the Unlimited panel; sign-in is the only way.
  assert.doesNotMatch(html, /data-prepaid|keyless/i);
  assert.doesNotMatch(html, /manual renewal|30d|Consumed/i);

  const general = renderSignedOutHtml('', undefined, { unlimitedCardHtml: mod.renderUnlimitedSignedOutCardHtml() });
  assert.match(general, /Renews monthly until you cancel/);
  assert.doesNotMatch(general, /Flat-rate subscription fee · Consumed/);

  const monthly = mod.renderUnlimitedSignedOutPanelHtml({ kind: 'monthly', seats: 2 });
  assert.match(monthly, /\$58 a month/);
  assert.match(monthly, /10 concurrent streams/);
});

test('model1214Live picks the 1214 model', async () => {
  const { UNLIMITED_FUNNEL_CONFIG, unlimitedStandardModel, resolveUnlimitedFeatures } = await import('../src/unlimited-config.mjs');
  assert.equal(UNLIMITED_FUNNEL_CONFIG.features.model1214Live, true);
  const { id, name, href } = unlimitedStandardModel(resolveUnlimitedFeatures());
  assert.deepEqual({ id, name, href }, { id: 'deepseek-v4.1-flash-1214', name: 'DeepSeek V4.1 Flash 1214', href: '/models/deepseek-v4.1-flash-1214/' });
  assert.equal(unlimitedStandardModel({ model1214Live: false }).id, 'deepseek-v4.1-flash');
  assert.equal(unlimitedStandardModel({ model1214Live: true }).id, 'deepseek-v4.1-flash-1214');

});

test('Stripe checkout URL guard is imported', () => {
  const balance = read('console/views/balance.js');
  const importBlock = balance.slice(0, balance.indexOf("from './balance-helpers.mjs'"));
  assert.match(importBlock, /\bisSafeStripeCheckoutUrl,/);
  assert.match(read('console/views/balance-helpers.mjs'), /export function isSafeStripeCheckoutUrl\(/);

});

test('with cardSubscriptionEnabled off, Plans & Billing renders exactly as before', async () => {
  const mod = await import('../console/views/unlimited-subscription.mjs');
  const { renderSignedOutHtml } = await import('../console/views/balance-helpers.mjs');
  const shipped = { ...resolveUnlimitedFeatures({ hostname: 'malibu.tech' }), cardSubscriptionEnabled: false, trialEnabled: false, annualEnabled: false };

  // Signed out: no options, so the output equals the call without options.
  for (const search of ['', '?plan=unlimited', '?plan=unlimited&mode=trial&billing=annual&seats=2', '?plan=unlimited&payment=crypto']) {
    const opts = mod.unlimitedSignedOutOptions(shipped, search);
    assert.deepEqual(opts, {});
    for (const plan of ['', 'unlimited', 'starter']) {
      assert.equal(renderSignedOutHtml(plan, undefined, opts), renderSignedOutHtml(plan), `${plan} ${search}`);
    }
  }

  // Signed in: always the legacy 30-day card, even if /v1/plans/me reports a subscription.
  const activeSub = parseUnlimitedSubscription({ unlimited: { active: true, subscription_status: 'active', subscription_seats: 1, agents: 1 } });
  assert.equal(activeSub.hasSubscription, true);
  for (const args of [
    { sub: activeSub },
    { sub: {}, legacyActive: false },
    { sub: {}, params: { payment: 'card', billing: 'annual' } },
  ]) {
    assert.equal(mod.unlimitedCardMode({ features: shipped, ...args }), 'legacy');
  }

  // With the flag on, the same inputs pick the new cards.
  const on = { ...shipped, cardSubscriptionEnabled: true };
  assert.equal(mod.unlimitedCardMode({ features: on, sub: activeSub }), 'subscription');
  assert.equal(mod.unlimitedCardMode({ features: on, sub: {}, legacyActive: true }), 'legacy');
  assert.equal(mod.unlimitedCardMode({ features: on, sub: {} }), 'offer');
  assert.ok(mod.unlimitedSignedOutOptions(on, '?plan=unlimited').unlimitedPanelHtml);

  // balance.js uses these functions, and every success path checks for teardown.
  const bal = read('console/views/balance.js');
  assert.match(bal, /const mode = unlimitedCardMode\(\{/);
  assert.match(bal, /const signedOutOpts = unlimitedSignedOutOptions\(currentUnlimitedFeatures\(\), window\.location\.search, \{ inAppBrowser \}\);/);
  const handler = bal.slice(bal.indexOf('function handleUnlimitedClick'), bal.indexOf('const onRootClick'));
  const thens = handler.match(/\.then\((async )?\(res\) => \{\n\s+if \(closed\) return;/g) || [];
  assert.equal(thens.length, 6, 'checkout, wallet checkout, seats, cancel, resume and portal success paths check closed');
});

test('checkout mode resolution is idempotent, so a CTA resolved once keeps its URL', () => {
  const MODES = ['trial', 'monthly', 'annual', 'pro', 'crypto', 'balance', 'bogus'];
  const KEYS = ['cardSubscriptionEnabled', 'trialEnabled', 'annualEnabled', 'cryptoPayEnabled', 'proTierEnabled'];
  for (let bits = 0; bits < 1 << KEYS.length; bits += 1) {
    const features = Object.fromEntries(KEYS.map((k, i) => [k, Boolean(bits & (1 << i))]));
    for (const mode of MODES) {
      const once = effectiveCheckoutMode(mode, features);
      assert.equal(effectiveCheckoutMode(once, features), once, `${mode} with ${JSON.stringify(features)}`);
      assert.equal(resolveCheckoutHref(once, { features }), resolveCheckoutHref(mode, { features }));
    }
  }
  const cardOn = { cardSubscriptionEnabled: true, cryptoPayEnabled: false };
  assert.equal(effectiveCheckoutMode('balance', cardOn), 'balance');
  assert.equal(resolveCheckoutHref('crypto', { features: cardOn }), '/console/balance/?plan=unlimited');
});

test('a failed refresh after a successful seat change, cancel or resume is not reported as a failure', () => {
  const balance = read('console/views/balance.js');
  for (const [start, end] of [['updateUnlimitedSeats(seats', 'Could not change seats.'], ['cancelUnlimitedSubscription()', 'Could not cancel.'], ['resumeUnlimitedSubscription()', 'Could not confirm the change.']]) {
    const block = balance.slice(balance.indexOf(start), balance.indexOf(end));
    assert.match(block, /try \{[^}]*await refreshAll\(\);\s*\} catch \{/, start);
  }
});

test('seat stepper re-seeds when the server seat count changes, and a definite error drops the seat key', () => {
  const balance = read('console/views/balance.js');
  assert.match(balance, /if \(unlState\.pendingSeats === null \|\| unlState\.seatsSeed !== sub\.seats\) \{\s*unlState\.pendingSeats = sub\.seats;\s*unlState\.seatsSeed = sub\.seats;/);
  const catchBlock = balance.slice(balance.indexOf("updateUnlimitedSeats(seats"), balance.indexOf("'Could not change seats.'"));
  assert.match(catchBlock, /if \(err\?\.status && err\.status < 500\) unlState\.seatsKey = '';/);
});

test('checkout and seat keys survive a network error or 5xx and are dropped after a 4xx', () => {
  const balance = read('console/views/balance.js');
  const checkout = balance.slice(balance.indexOf('idempotencyKey: unlState.checkoutKey'), balance.indexOf("'Could not start checkout.'"));
  assert.match(checkout, /if \(err\?\.status && err\.status < 500\) unlState\.checkoutKey = '';/);
  assert.doesNotMatch(checkout, /^\s*unlState\.checkoutKey = '';$/m);
});

test('any mode except trial still opens chat, as before this PR', () => {
  assert.match(read('console/workspace.js'), /\|\| \(params\.has\('mode'\) && params\.get\('mode'\) !== 'trial'\)/);
  const index = read('console/index.html');
  const reads = index.match(/modeParam\b[^;\n]*/g) || [];
  assert.ok(reads.length > 0);
  for (const r of reads) assert.doesNotMatch(r, /=== '(?!agent')/, r);
  assert.match(index, /setChatMode\(modeParam === 'agent' \? 'agent' : /);
});

test('Unlimited overage rates match the model catalog entry, so the two cannot drift', async () => {
  const { UNLIMITED_MODEL_CHOICES, WHOLESALE_MODELS } = await import('../src/plans-data.mjs');
  for (const choice of Object.values(UNLIMITED_MODEL_CHOICES)) {
    const row = WHOLESALE_MODELS.find((m) => m.id === choice.id || m.apiId === choice.id);
    // Models not in the Plans calculator catalog (1214 today) have no second copy.
    if (!row) continue;
    assert.deepEqual({ in: choice.payg.in, out: choice.payg.out }, { in: row.payg.in, out: row.payg.out }, choice.id);
  }
  assert.ok(WHOLESALE_MODELS.some((m) => m.id === UNLIMITED_MODEL_CHOICES.current.id), 'today\'s model is in the catalog');
});

test('Unlimited handlers rely on helpers and an error shape that main already provides', () => {
  const balance = read('console/views/balance.js');
  assert.match(balance, /const nextIdempotencyKey = \(\) =>/);
  const api = read('console/api.js');
  const thrower = api.slice(api.indexOf('function throwGatewayError('), api.indexOf('function throwGatewayError(') + 400);
  assert.match(thrower, /err\.status = r\.status;/);
  assert.match(thrower, /err\.body = payload;/);
  assert.match(api, /throwGatewayError\(r, j, /);
});

test('a page restored from the back-forward cache after checkout is not left busy', () => {
  const balance = read('console/views/balance.js');
  assert.match(balance, /const onPageShow = \(e\) => \{\s*if \(!e\.persisted \|\| closed\) return;\s*if \(unlState\.busy\) setUnlimitedBusy\(false\);/);
  assert.match(balance, /window\.addEventListener\('pageshow', onPageShow\);/);
  assert.match(balance, /closed = true;\s*removeAutoCheckoutOverlay\(\);\s*window\.removeEventListener\('pageshow', onPageShow\);/);
});

test('pay-from-balance keeps the deposit-then-confirm flow when card checkout is on', () => {
  const balance = read('console/views/balance.js');
  const guard = balance.slice(balance.indexOf('const unlCardFlow ='), balance.indexOf('if (unlCardFlow) {'));
  assert.match(guard, /&& !unlState\.balanceIntent/);
  const start = balance.indexOf("const subBtn = e.target.closest('[data-pass-subscribe]');");
  const click = balance.slice(start, balance.indexOf('computeShortfallUsd(tierObj.priceUsd', start));
  assert.match(click, /if \(tierId === UNLIMITED_PLAN\.id\) unlState\.balanceIntent = true;/);
  // The intent lasts only until the pending plan is consumed or dropped.
  assert.match(balance, /if \(!keepPending\) \{[^}]*prefilledPlanShortfallKey = '';\s*unlState\.balanceIntent = false;\s*clearRequestedPlan\(\);/);
  // A reload while the money is on its way, or before confirming, resumes it.
  assert.match(balance, /const deposit = takeUnlimitedDeposit\(\);[\s\S]{0,400}?fromStorage === UNLIMITED_PLAN\.id[\s\S]{0,200}?unlState\.balanceIntent = true;/);
  assert.match(balance, /rememberUnlimitedDeposit\(passRail\);/);
  assert.match(balance, /if \(toConfirm\) \{[\s\S]{0,200}?savePendingPlan\(UNLIMITED_PLAN\.id\);\s*rememberUnlimitedDeposit\('balance'\);/);
  assert.match(balance, /setInterval\(checkForDeposit, 20_000\)/);
  assert.match(balance, /clearInterval\(depositTimer\)/);
});

test('the confirm bar asks for the network minimum and never for a second payment', () => {
  const balance = read('console/views/balance.js');
  const bar = balance.slice(balance.indexOf('const settling = '), balance.indexOf('submitBtn.hidden = !mode.showConfirm;'));
  assert.match(bar, /Add \$\{formatUsd\(picked\.amountUsd\)\} below\./);
  assert.match(bar, /picked\.note/);
  // Only a Stripe payment for this purchase counts as on its way, and only
  // until the paid balance rises.
  assert.match(bar, /const settling = forUnlimited && unlState\.paidBase !== null;/);
  assert.match(balance, /if \(uncommittedUsd <= unlState\.paidBase \+ 0\.005\) return;\s*unlState\.paidBase = null;/);
  assert.match(bar, /\(settling \|\| picked \? \[\] : railActions\)/);
  assert.match(bar, /settling \|\| picked \|\| stripeSuccessPending/, 'a refresh button is always there');
});

test('money already on the balance is offered beside the $1 day', () => {
  const offer = (o) => renderUnlimitedOfferHtml({ kind: 'trial', features: ALL_ON, balanceUsd: 40, ...o });
  assert.match(offer({}), /You have \$40(?:\.00)? on your balance\.[^<]*<button[^>]*data-unl-kind="monthly" data-unl-from-balance/);
  for (const o of [{ balanceUsd: 28.99 }, { signInRequired: true }, { saleClosed: true }, { kind: 'monthly' }]) {
    assert.doesNotMatch(offer(o), /data-unl-from-balance/, JSON.stringify(o));
  }
  assert.ok(!unlimitedPayMethods({ cryptoEnabled: true, baseEnabled: false }).some((m) => m.id === 'base_usdc'), 'Base off hides USDC');
});

test('an account with more seats than the funnel sells shows no unprompted change', async () => {
  const { renderUnlimitedSubscriptionHtml, parseUnlimitedSubscription } = await import('../console/views/unlimited-subscription.mjs');
  const sub = parseUnlimitedSubscription({
    unlimited: { active: true, billing_mode: 'card_subscription', subscription_status: 'active', subscription_seats: 6, subscription_interval: 'month', renewal_date_utc: '2027-01-15T00:00:00Z' },
  });
  assert.equal(sub.seats, 6);
  const html = renderUnlimitedSubscriptionHtml({ sub, pendingSeats: null, busy: false, features: { cardSubscriptionEnabled: true } });
  assert.doesNotMatch(html, /Change to 5 seats/);
  assert.doesNotMatch(html, /data-unl-seats-save(?![^>]*\bdisabled\b)[^>]*>/);
  const balance = read('console/views/balance.js');
  assert.match(balance, /clampSeats\(\(unlState\.pendingSeats \?\? 1\) \+ delta, seatMax\)/);
  assert.doesNotMatch(balance, /if \(!closed\) refreshAll\(\);/);
});

test('the seats-updated toast fires only when the change was applied', () => {
  const balance = read('console/views/balance.js');
  assert.match(balance, /if \(status === 'applied'\) toast\?\.\('Unlimited Plan seats updated\.'\);/);
  assert.doesNotMatch(balance, /\n\s*toast\?\.\('Unlimited Plan seats updated\.'\);/);
});

test('a card subscriber on ?plan=unlimited gets the manage card, no checkout and no balance-renewal bar', async () => {
  const mod = await import('../console/views/unlimited-subscription.mjs');
  // The live trial shape from /v1/plans/me.
  const sub = mod.parseUnlimitedSubscription({ unlimited: {
    active: true, subscription_mode: 'trial', subscription_status: 'trialing', trial_active: true,
    agents: 1, subscription_seats: 1, max_concurrent_slots: 5, trial_eligible: false,
    period_end_utc: '2026-12-19T09:39:25Z', fair_use_units_per_day: 8000000, fair_use_units_24h: 17,
  } });
  assert.equal(sub.hasSubscription, true);
  const on = { cardSubscriptionEnabled: true, trialEnabled: true, annualEnabled: true };
  for (const params of [{ plan: 'unlimited' }, { plan: 'unlimited', mode: 'trial' }, { plan: 'unlimited', billing: 'annual' }]) {
    assert.equal(mod.unlimitedCardMode({ features: on, sub, legacyActive: true, params }), 'subscription');
  }
  const html = mod.renderUnlimitedSubscriptionHtml({ sub, pendingSeats: 1, busy: false });
  assert.match(html, /data-unl-portal/);
  assert.match(html, /data-unl-cancel/);
  assert.doesNotMatch(html, /data-unl-checkout/);
  // The ?plan=unlimited handler skips the balance confirm bar for it.
  const src = readFileSync(new URL('../console/views/balance.js', import.meta.url), 'utf8');
  const branch = src.match(/const unlHasCardSub = reqTier\?\.id === 'unlimited'\s*&& parseUnlimitedSubscription\(planRes\.value\)\.hasSubscription;\s*if \(unlCardFlow \|\| unlHasCardSub\) \{([\s\S]*?)\} else if/);
  assert.ok(branch, 'card-subscriber branch present');
  assert.doesNotMatch(branch[1], /pendingConfirmTierId|paintConfirmBar|savePendingPlan|applyDepositPrefill/);
});

test('go=checkout links open Stripe for exactly the plan clicked, and survive sign-in', async () => {
  const mod = await import('../console/views/unlimited-subscription.mjs');
  const kind = (q) => mod.unlimitedAutoCheckoutKind(mod.parseUnlimitedFunnelParams(q));
  assert.equal(kind('?plan=unlimited&mode=trial&go=checkout'), 'trial');
  assert.equal(kind('?plan=unlimited&billing=monthly&go=checkout'), 'monthly');
  assert.equal(kind('?plan=unlimited&billing=annual&go=checkout'), 'annual');
  assert.equal(kind('?plan=unlimited&mode=trial'), '');
  assert.equal(kind('?plan=unlimited&go=checkout&payment=crypto'), '');
  assert.equal(kind('?plan=unlimited&go=other&mode=trial'), '');
  assert.equal(kind('?go=checkout&mode=trial'), '');
  const { UNLIMITED_FUNNEL_CONFIG: C } = await import('../src/unlimited-config.mjs');
  for (const k of ['checkoutTrial', 'checkoutMonthly', 'checkoutAnnual']) assert.match(C.endpoints[k], /&go=checkout$/);
  assert.doesNotMatch(C.endpoints.checkoutCrypto, /go=checkout/);
  const auth = readFileSync(new URL('../console/auth.js', import.meta.url), 'utf8');
  assert.match(auth, /PRESERVED_RETURN_PARAMS = \[[\s\S]*?'checkout', 'go',[\s\S]*?\];/);
  assert.match(auth, /go: \(v\) => \(v === 'checkout' \? v : ''\),/);
  const balance = readFileSync(new URL('../console/views/balance.js', import.meta.url), 'utf8');
  const fn = balance.slice(balance.indexOf('function maybeAutoStartUnlimitedCheckout'), balance.indexOf('function scrollUnlimitedIntoView'));
  // The single attempt is spent (and go removed) only once a decision is made.
  const waitIdx = fn.indexOf("if (decision === 'none' || decision === 'wait') return;");
  assert.ok(waitIdx > 0 && waitIdx < fn.indexOf('unlState.autoCheckoutTried = true;'));
  assert.ok(fn.indexOf('unlState.autoCheckoutTried = true;') < fn.indexOf("searchParams.delete('go')"));
  // No plan is pre-picked on mount, so a go=checkout visit is not a no-op.
  const stateInit = balance.slice(balance.indexOf('const unlState = {'), balance.indexOf('};', balance.indexOf('const unlState = {')));
  assert.match(stateInit, /\n\s*kind: '',/);
  assert.match(stateInit, /\n\s*autoCheckoutTried: false,/);
});

test('go=checkout waits for account state, then starts only the exact plan clicked', async () => {
  const mod = await import('../console/views/unlimited-subscription.mjs');
  const { resolveUnlimitedCheckoutIntent: intentFor, parseUnlimitedFunnelParams: parse, parseUnlimitedSubscription: parseSub } = mod;
  const { UNLIMITED_FUNNEL_CONFIG: C } = await import('../src/unlimited-config.mjs');
  const decide = (q, planData, extra = {}) => {
    const params = parse(q);
    const sub = planData && !planData.unavailable ? parseSub(planData) : null;
    const intentKind = sub ? intentFor(params, C.features, sub).kind : '';
    return mod.unlimitedAutoCheckoutDecision({ params, planData, sub, intentKind, catalogKnown: true, ...extra });
  };
  const trialQ = '?plan=unlimited&mode=trial&go=checkout';
  const fresh = { unlimited: { trial_eligible: true } };
  const usedTrial = { unlimited: { trial_eligible: false } };
  // Signed out or still loading: keep waiting, never start or spend the attempt.
  assert.equal(decide(trialQ, null), 'wait');
  assert.equal(decide(trialQ, { unavailable: true }), 'wait');
  assert.equal(decide(trialQ, fresh, { catalogKnown: false }), 'wait');
  assert.equal(decide(trialQ, { unlimited: {} }), 'wait'); // trial eligibility unknown
  // Signed in, fresh account: start exactly what was clicked.
  assert.equal(decide(trialQ, fresh), 'trial');
  assert.equal(decide('?plan=unlimited&billing=monthly&go=checkout', usedTrial), 'monthly');
  assert.equal(decide('?plan=unlimited&billing=annual&go=checkout', fresh), 'annual');
  // Used trial: the offer is not what was clicked, so nothing starts.
  assert.equal(decide(trialQ, usedTrial), 'skip');
  // Existing subscription, sold out or paused: nothing starts.
  assert.equal(decide(trialQ, { unlimited: { trial_eligible: false, subscription_status: 'active' } }), 'skip');
  assert.equal(decide(trialQ, fresh, { blocked: true }), 'skip');
  // No go=checkout, or the buyer already picked on the card: no-op.
  assert.equal(decide('?plan=unlimited&mode=trial', fresh), 'none');
  assert.equal(decide(trialQ, fresh, { chosenKind: 'annual' }), 'none');
});

test('/unlimited/ static checkout hrefs carry go=checkout like the runtime hrefs', () => {
  const html = readFileSync(new URL('../unlimited/index.html', import.meta.url), 'utf8');
  const hrefs = [...html.matchAll(/href="(\/console\/balance\/\?plan=unlimited&amp;(?:mode=trial|billing=(?:monthly|annual))[^"]*)"/g)].map((m) => m[1]);
  assert.ok(hrefs.length >= 6, String(hrefs.length));
  // "Get Unlimited for $29" leaves the way to pay open, so it only opens Console.
  const choose = hrefs.filter((h) => h === '/console/balance/?plan=unlimited&amp;billing=monthly');
  assert.equal(choose.length, 3);
  for (const h of hrefs) if (!choose.includes(h)) assert.match(h, /&amp;go=checkout$/, h);
});

test('go=checkout covers the Console with an opening-checkout screen until Stripe or a decision', () => {
  const balance = readFileSync(new URL('../console/views/balance.js', import.meta.url), 'utf8');
  assert.match(balance, /const autoCheckoutOverlay = \(\(\) => \{\n\s*const asked = isUnlimitedMode \? unlimitedAutoCheckoutKind\(parseUnlimitedFunnelParams\(window\.location\.search\)\) : '';/);
  assert.ok(balance.indexOf('const autoCheckoutOverlay') < balance.indexOf('<div class="billing-stats">'));
  assert.match(balance, /if \(decision === 'skip'\) \{ removeAutoCheckoutOverlay\(\); return; \}/);
  assert.match(balance, /removeAutoCheckoutOverlay\(\);\n\s*sayUnlimited\(formatUnlimitedSubscriptionError\(err, 'Could not start checkout\.'\), true\);/);
  assert.match(balance, /if \(unlState\.scrolled \|\| \(autoCheckoutOverlay && autoCheckoutOverlay\.isConnected\)\) return;/);
  assert.match(balance, /closed = true;\n\s*removeAutoCheckoutOverlay\(\);/);
});

test('Console Unlimited cards render exact 24h allowance, slow-lane pace, seat cap, and 429 retry headers without NaN', async () => {
  const { renderUnlimitedOfferHtml, renderUnlimitedSignedOutPanelHtml, renderUnlimitedSignedOutCardHtml } = await import(
    '../console/views/unlimited-subscription.mjs'
  );
  const { UNLIMITED_FUNNEL_CONFIG } = await import('../src/unlimited-config.mjs');
  const offerHtml = renderUnlimitedOfferHtml({ kind: 'monthly', seats: 1, features: UNLIMITED_FUNNEL_CONFIG.features });
  const gateHtml = renderUnlimitedSignedOutPanelHtml({ kind: 'monthly', seats: 1, features: UNLIMITED_FUNNEL_CONFIG.features });
  const signedOutHtml = renderUnlimitedSignedOutCardHtml(UNLIMITED_FUNNEL_CONFIG.features);
  for (const [label, html] of [
    ['offer', offerHtml],
    ['signInGate', gateHtml],
    ['signedOut', signedOutHtml],
  ]) {
    assert.equal(/\bNaN\b|\bundefined\b/.test(html), false, `${label} must not contain NaN or undefined`);
    assert.equal(/[—–]/.test(html), false, `${label} must not contain em/en dashes`);
    for (const snippet of [
      '5 seats',
      '$145/mo',
      '8M weighted full-speed units',
      '1x output and reasoning, 0.25x uncached input, 0.005x cached input',
      '400k to 200k units/hr per seat',
      'Retry-After + X-Should-Retry: true',
    ]) {
      assert.ok(html.includes(snippet), `${label} must include ${snippet}`);
    }
  }
  const five = renderUnlimitedSignedOutPanelHtml({ kind: 'monthly', seats: 5, features: UNLIMITED_FUNNEL_CONFIG.features });
  assert.match(five, /\$145 a month/);
  assert.match(five, /25 concurrent streams/);
  const { clampSeats } = await import('../console/views/unlimited-subscription.mjs');
  assert.equal(clampSeats(5), 5);
  assert.equal(clampSeats(6), 5);
});

test('Alipay and WeChat Pay: only when the catalog offers them, priced by seats, never on annual or without sign-in', () => {
  const offer = (state) => renderUnlimitedOfferHtml({ kind: 'monthly', seats: 2, features: ALL_ON, walletEnabled: true, method: 'alipay', ...state });
  assert.doesNotMatch(offer({ walletEnabled: false }), /data-unl-wallet|value="alipay"/);
  assert.match(offer({}), /data-unl-wallet="alipay" data-unl-wallet-seats="2" >Pay \$58 with Alipay</);
  assert.match(offer({ method: 'wechat_pay' }), /data-unl-wallet="wechat_pay" data-unl-wallet-seats="2" >Pay \$58 with WeChat Pay</);
  assert.match(offer({}), /does not renew automatically/);
  assert.match(offer({ busy: true }), /data-unl-wallet-seats="2" disabled/);
  for (const state of [{ kind: 'trial' }, { kind: 'annual' }, { signInRequired: true }]) assert.doesNotMatch(offer(state), /data-unl-wallet/);
  // The code is on the same phone, so WeChat Pay cannot be picked there.
  assert.match(offer({ method: 'wechat_pay', phone: true }), /data-unl-checkout="monthly"/);
});

test('payment list: each way to pay follows what the account can use', () => {
  const ids = (o) => unlimitedPayMethods({ cryptoEnabled: true, ...o }).map((m) => m.id);
  assert.deepEqual(ids({ kind: 'trial', walletEnabled: true }), ['card']);
  assert.deepEqual(ids({ walletEnabled: true, tronEnabled: true, stripeTopup: true }), ['card', 'alipay', 'wechat_pay', 'base_usdc', 'tron_trc20']);
  // Until the catalog offers the wallets, they pay through a top-up.
  assert.deepEqual(ids({ stripeTopup: true }), ['card', 'stripe_card', 'base_usdc']);
  assert.deepEqual(ids({ stripeTopup: true, balanceUsd: 29 }), ['card', 'balance']);
  assert.deepEqual(ids({ balanceUsd: 29, balanceSeats: 2 }), ['card', 'base_usdc']);
  assert.deepEqual(ids({ withCard: false, walletEnabled: true, cardsDisabled: true }), ['base_usdc']);
  const funded = unlimitedPayMethods({ cryptoEnabled: true, balanceUsd: 40 });
  assert.equal(pickPayMethod(funded, 'base_usdc'), 'balance');
  assert.equal(pickPayMethod(funded, ''), 'card');
  assert.equal(pickPayMethod(unlimitedPayMethods({ cryptoEnabled: true, cardsDisabled: true }), 'card'), 'base_usdc');
  assert.equal(pickPayMethod([], 'card'), '');
});

test('the plan line at the top of Billing says when the plan renews or ends', () => {
  const line = (raw) => billingPlanLine({ sub: parseUnlimitedSubscription({ unlimited: raw }) });
  const active = { active: true, subscription_status: 'active', renewal_date_utc: '2027-01-20T00:00:00Z' };
  assert.deepEqual(line(active), { name: 'Unlimited', note: 'Renews Jan 20, 2027 UTC' });
  assert.equal(line({ ...active, cancel_at_period_end: true }).note, 'Ends Jan 20, 2027 UTC');
  assert.equal(line({ active: false, subscription_status: 'past_due' }).note, 'Payment not completed');
  assert.match(billingPlanLine({ legacy: { active: true, paidThroughDate: 'Jan 5, 2027' } }).note, /Ends Jan 5, 2027, does not renew/);
  assert.equal(billingPlanLine({ tierLabel: 'Pro', discountLabel: '10%' }).name, 'Pro');
  assert.equal(billingPlanLine().name, 'Pay as you go');
});

test('the wallet payment sends only the plan, the wallet and the seats', () => {
  const src = read('console/api.js');
  const body = src.slice(src.indexOf('export async function createUnlimitedWalletCheckout'));
  assert.match(body, /plan: 'unlimited', wallet, seats \}/);
});

test('the plan catalog alone turns the wallet payment on, with the seats of the current plan', () => {
  const plan = { unlimited: { active: true, agents: 3 } };
  assert.equal(parseUnlimitedPlanSummary(plan, { unlimited: { wallet_enabled: true } }).walletEnabled, true);
  assert.equal(parseUnlimitedPlanSummary(plan, { unlimited: { wallet_enabled: true } }).agents, 3);
  assert.equal(parseUnlimitedPlanSummary(plan, { unlimited: {} }).walletEnabled, false);
  assert.equal(parseUnlimitedPlanSummary(plan, null).walletEnabled, false);
  assert.equal(parseUnlimitedPlanSummary({}, null).agents, 1);
  // Paying from the balance costs the same as the wallet: all seats.
  const soon = parseUnlimitedPlanSummary({ unlimited: { active: true, agents: 2, renewable_from_utc: '2026-01-01T00:00:00Z' } }, { unlimited: { price_credits: 29_000_000, sales_enabled: true } });
  assert.equal(soon.priceUsd, 58);
  assert.match(resolveUnlimitedCardView(soon).ctaLabel, /Renew \(\$58 \/ 30d\)/);
});

test('the return from a wallet payment is recognised', () => {
  assert.equal(parseUnlimitedFunnelParams('?plan=unlimited&checkout=success&payment=wallet').payment, 'wallet');
  assert.equal(parseUnlimitedFunnelParams('?payment=other').payment, '');
  assert.equal(new URLSearchParams(extractPreservedReturnQuery('?plan=unlimited&payment=wallet')).get('payment'), 'wallet', 'kept through sign-in');
});

test('dedicated Unlimited route, Pricing & Billing hierarchy, and balance/?plan=unlimited backwards compatibility', async () => {
  const stub = read('console/unlimited/index.html');
  assert.match(stub, /url=\/console\/\?view=unlimited"/);
  assert.match(stub, /params\.set\('view', 'unlimited'\)/);
  assert.match(stub, /location\.replace\('\/console\/\?' \+ params\.toString\(\)\)/);

  const vite = read('vite.config.js');
  assert.match(vite, /consoleUnlimited:\s*resolve\(__dirname,\s*'console\/unlimited\/index\.html'\)/);

  const unlView = read('console/views/unlimited.js');
  assert.match(unlView, /export const title = 'Unlimited';/);
  assert.match(unlView, /mountBalance\(root,\s*\{\s*\.\.\.ctx,\s*pageMode:\s*'unlimited'\s*\}\)/);

  const ws = read('console/workspace.js');
  assert.match(ws, /import \* as unlimited from '\.\/views\/unlimited\.js';/);
  assert.match(ws, /const VIEWS = \{[\s\S]*?\bunlimited,/);
  assert.match(ws, /const initialUnlimitedDeepLink = isUnlimitedDeepLink\(location\.search\);/);
  assert.match(ws, /if \(viewParam === 'balance' && initialUnlimitedDeepLink\) open\('unlimited'\);/);

  // Deep-link classifier routes Unlimited funnel/return queries and leaves PAYG/Member Tiers on Billing.
  for (const q of [
    '?plan=unlimited',
    '?plan=unlimited&mode=trial&go=checkout',
    '?plan=unlimited&billing=monthly',
    '?plan=unlimited&payment=crypto',
    '?plan=unlimited&payment=wallet&checkout=success',
    '?plan=unlimited&checkout=cancel',
    '?plan=unlimited&stripe=success',
    '?action=cancel-unlimited',
    '?action=unlimited-overflow',
  ]) {
    assert.equal(isUnlimitedDeepLink(q), true, `expected Unlimited deep link: ${q}`);
  }
  for (const q of ['', '?topup=25', '?plan=starter', '?plan=builder', '?plan=starter&checkout=success', '?stripe=success', '?view=balance']) {
    assert.equal(isUnlimitedDeepLink(q), false, `expected Billing view: ${q}`);
  }

  // Pointer cards use clean copy and no em/en dashes.
  const toUnl = renderUnlimitedPointerCardHtml();
  assert.match(toUnl, /data-open-unlimited/);
  assert.match(toUnl, /Open Unlimited/);
  assert.equal(/[—–]/.test(toUnl), false);
  const toUnlActive = renderUnlimitedPointerCardHtml({ active: true });
  assert.match(toUnlActive, /Manage Unlimited/);
  assert.equal(/[—–]/.test(toUnlActive), false);
  const toBil = renderBillingPointerCardHtml();
  assert.match(toBil, /data-open-billing/);
  assert.match(toBil, /Pricing &amp; Billing/);
  assert.equal(/[—–]/.test(toBil), false);

  // balance.js separates Unlimited mode from Pricing & Billing without tabs.
  const bal = read('console/views/balance.js');
  assert.doesNotMatch(bal, /class="billing-tabs"/);
  assert.match(bal, /root\.innerHTML = `\$\{trialUsedSlotHtml\}\$\{sharedConfirmHtml\}\$\{unlimitedSectionHtml\}\$\{renderBillingPointerCardHtml\(\)\}`;/);
  assert.ok(bal.indexOf('data-unlimited-savings') < bal.indexOf('data-unlimited-shell'), 'savings card sits above the Unlimited plan block');
  assert.match(bal, /\$\{addBalanceSectionHtml\}.*\$\{memberTiersHtml\}\$\{includedRatesStripHtml\}<div data-unlimited-pointer-slot>\$\{renderUnlimitedPointerCardHtml\(\)\}<\/div>\$\{billingExtrasHtml\}/);
  assert.match(bal, /const urlPlanId = !isUnlimitedMode && rawUrlPlanId === UNLIMITED_PLAN\.id \? '' : rawUrlPlanId;/);
});

test('calculateUnlimitedSavings and renderUnlimitedSavingsHtml cover empty, below break-even, profit, trial, and annual', () => {
  assert.equal(renderUnlimitedSavingsHtml(null), '');
  assert.equal(renderUnlimitedSavingsHtml({ active: false, unpaid: false }), '');
  assert.equal(renderUnlimitedSavingsHtml({ active: true, unpaid: true }), '');

  const zeroHtml = renderUnlimitedSavingsHtml({ active: true, unpaid: false, requests: 0, promptTokens: 0, cachedPromptTokens: 0, completionTokens: 0 });
  assert.match(zeroHtml, /Value this billing period/);
  assert.match(zeroHtml, /Send requests to <code>deepseek-v4\.1-flash-1214<\/code>/);

  const below = {
    active: true, unpaid: false, interval: 'month', seats: 1, priceUsd: 29,
    requests: 42, promptTokens: 10_000_000, cachedPromptTokens: 2_000_000, completionTokens: 8_000_000,
  };
  const belowCalc = calculateUnlimitedSavings(below);
  assert.equal(belowCalc.inProfit, false);
  assert.equal(belowCalc.savedUsd, 0);
  const belowHtml = renderUnlimitedSavingsHtml(below);
  assert.match(belowHtml, /API value this period/);
  assert.match(belowHtml, /\$12\.01/);
  assert.match(belowHtml, /in official API value so far/);
  assert.doesNotMatch(belowHtml, /Saved \$|-\$|-16/);

  const profit = {
    active: true, unpaid: false, interval: 'month', seats: 1, priceUsd: 29,
    requests: 420, promptTokens: 120_000_000, cachedPromptTokens: 80_000_000, completionTokens: 40_000_000,
    periodStartIso: '2026-12-21T08:22:00Z',
  };
  const profitCalc = calculateUnlimitedSavings(profit);
  assert.equal(profitCalc.inProfit, true);
  assert.ok(profitCalc.savedUsd > 30);
  const profitHtml = renderUnlimitedSavingsHtml(profit);
  assert.match(profitHtml, /Money saved this period/);
  assert.match(profitHtml, /saved vs\. official API rates/);
  assert.match(profitHtml, /2\.1x value/);
  assert.match(profitHtml, /Since Dec 21, 2026 UTC\./);
  assert.match(profitHtml, /\$0\.30\/1M fresh input, \$0\.006\/1M cached, \$1\.20\/1M output/);
  assert.equal(/[—–]/.test(profitHtml), false);

  const trialCalc = calculateUnlimitedSavings({
    active: true, unpaid: false, trialActive: true, interval: 'month', seats: 1, priceUsd: 29,
    requests: 10, promptTokens: 5_000_000, cachedPromptTokens: 0, completionTokens: 2_000_000,
  });
  assert.equal(trialCalc.planCostUsd, 1);
  assert.equal(trialCalc.inProfit, true);

  const annualCalc = calculateUnlimitedSavings({
    active: true, unpaid: false, trialActive: false, interval: 'year', seats: 2, priceUsd: 580,
    requests: 10, promptTokens: 0, cachedPromptTokens: 0, completionTokens: 0,
  });
  assert.equal(Number(annualCalc.planCostUsd.toFixed(2)), Number(((290 / 12) * 2).toFixed(2)));
});

test('createWorkspace boots into the right view for Unlimited deep links, return params, and normal Billing', async () => {
  const unlSubUrl = new URL('../console/views/unlimited-subscription.mjs', import.meta.url).href;
  const groupsUrl = new URL('../console/workspace-groups.mjs', import.meta.url).href;
  const stubViewUrl = `data:text/javascript,${encodeURIComponent('export const title = "Stub"; export function mount() { return () => {}; }')}`;
  const rewritten = read('console/workspace.js')
    .replaceAll("'./views/unlimited-subscription.mjs'", JSON.stringify(unlSubUrl))
    .replaceAll("'./workspace-groups.mjs'", JSON.stringify(groupsUrl))
    .replace(/from '\.\/views\/[^']+\.js'/g, `from ${JSON.stringify(stubViewUrl)}`);
  const { createWorkspace } = await import(`data:text/javascript,${encodeURIComponent(rewritten)}`);

  const prevLocation = globalThis.location;
  const prevHistory = globalThis.history;
  const prevDocument = globalThis.document;
  try {
    const boot = (search) => {
      let currentUrl = `/console/${search}`;
      const locationMock = {
        origin: 'https://malibu.tech',
        get pathname() { return currentUrl.split('?')[0]; },
        get search() {
          const i = currentUrl.indexOf('?');
          return i >= 0 ? currentUrl.slice(i) : '';
        },
      };
      const historyMock = {
        replaceState(_s, _t, next) { currentUrl = String(next); },
      };
      const classSet = new Set();
      const panelEl = { classList: { add: (c) => classSet.add(c), remove: (c) => classSet.delete(c) }, dataset: {} };
      const titleEl = { textContent: '' };
      const contentEl = { innerHTML: '' };
      const listeners = [];
      const railUnlimitedBtn = {
        dataset: { workspace: 'unlimited' },
        href: 'https://malibu.tech/console/unlimited/?plan=unlimited&mode=trial&src=console-sidebar',
        hasAttribute: (name) => name === 'data-rail-unlimited' || name === 'data-rail-nav-ignore',
        addEventListener: (type, fn) => { if (type === 'click') listeners.push(fn); },
        classList: { toggle() {} },
        setAttribute() {},
        removeAttribute() {},
      };
      const billingListeners = [];
      const railBillingBtn = {
        dataset: { workspace: 'balance' },
        hasAttribute: () => false,
        addEventListener: (type, fn) => { if (type === 'click') billingListeners.push(fn); },
        classList: { toggle() {} },
        setAttribute() {},
        removeAttribute() {},
      };
      const railEl = {
        querySelectorAll: (sel) => (sel === '[data-workspace]' ? [railUnlimitedBtn, railBillingBtn] : []),
      };
      globalThis.location = locationMock;
      globalThis.history = historyMock;
      globalThis.document = { hidden: false };
      const ws = createWorkspace({
        panelEl,
        workspaceContentEl: contentEl,
        workspaceTitleEl: titleEl,
        railEl,
      });
      return {
        active: ws.activeView(),
        url: currentUrl,
        clickRailUnlimited: () => listeners[0]?.({ preventDefault() {} }),
        clickRailBilling: () => billingListeners[0]?.({ preventDefault() {} }),
        ws,
      };
    };

    const cases = [
      ['?view=balance&plan=unlimited&mode=trial&go=checkout', 'unlimited', 'plan=unlimited'],
      ['?view=balance&plan=unlimited&checkout=success', 'unlimited', 'checkout=success'],
      ['?checkout=success', 'unlimited', 'checkout=success'],
      ['?checkout=cancel', 'unlimited', 'checkout=cancel'],
      ['?action=cancel-unlimited', 'unlimited', 'action=cancel-unlimited'],
      ['?action=unlimited-overflow', 'unlimited', 'action=unlimited-overflow'],
      ['?plan=unlimited', 'unlimited', 'plan=unlimited'],
      ['?view=unlimited', 'unlimited', 'view=unlimited'],
      ['?view=balance', 'balance', 'view=balance'],
      ['?view=balance&topup=25', 'balance', 'topup=25'],
      ['?plan=starter', 'balance', 'plan=starter'],
      ['?view=models&checkout=success', 'models', 'checkout=success'],
      ['?model=deepseek-v4.1-flash', null, 'model=deepseek-v4.1-flash'],
      ['?mode=agent', null, 'mode=agent'],
      ['', 'dashboard', '/console/'],
    ];
    for (const [search, expectedView, expectedSubstr] of cases) {
      const res = boot(search);
      assert.equal(res.active, expectedView, `search=${search}`);
      assert.ok(res.url.includes(expectedSubstr), `expected ${res.url} to include ${expectedSubstr}`);
    }

    // Clicking .rail-unlimited keeps existing referral params and clears stale go/checkout/payment/billing.
    const fromRef = boot('?view=models&ref=PARTNER1&billing=monthly&go=checkout&checkout=success&payment=crypto');
    fromRef.clickRailUnlimited();
    assert.equal(fromRef.ws.activeView(), 'unlimited');
    const merged = new URLSearchParams(globalThis.location.search);
    assert.equal(merged.get('ref'), 'PARTNER1');
    assert.equal(merged.get('plan'), 'unlimited');
    assert.equal(merged.get('mode'), 'trial');
    assert.equal(merged.get('src'), 'console-sidebar');
    for (const cleared of ['billing', 'go', 'checkout', 'payment']) {
      assert.equal(merged.has(cleared), false, `expected stale ${cleared} to be cleared on rail-unlimited click`);
    }
    assert.equal(merged.get('view'), 'unlimited');

    // Switching from Unlimited to Pricing & Billing drops stale Unlimited funnel params while keeping ref.
    fromRef.clickRailBilling();
    assert.equal(fromRef.ws.activeView(), 'balance');
    const afterBilling = new URLSearchParams(globalThis.location.search);
    assert.equal(afterBilling.get('ref'), 'PARTNER1');
    assert.equal(afterBilling.get('view'), 'balance');
    for (const stale of ['plan', 'mode', 'billing', 'payment', 'go', 'src']) {
      assert.equal(afterBilling.has(stale), false, `expected stale ${stale} to be cleared`);
    }

    // All Unlimited-to-Billing handoffs go through handoffUnlimitedToBalance (persisting pending plan + deposit rail).
    const bal = read('console/views/balance.js');
    assert.match(bal, /function handoffUnlimitedToBalance\(rail = ''\) \{\s*savePendingPlan\(UNLIMITED_PLAN\.id\);\s*rememberUnlimitedDeposit\(rail \|\| unlState\.depositRail \|\| activeDepositRail\);/);
    assert.ok((bal.match(/handoffUnlimitedToBalance\(/g) || []).length >= 4);
  } finally {
    globalThis.location = prevLocation;
    globalThis.history = prevHistory;
    globalThis.document = prevDocument;
  }
});

test('balance.js mounts cleanly in unlimited mode (signed-out and signed-in) without Billing-only DOM', async () => {
  let signedIn = false;
  let savedPending = [];
  const noopAsync = async () => ({});
  const stubApis = `
    export const authMode = () => globalThis.__testSignedIn ? 'key' : 'none';
    export const loadKey = () => globalThis.__testSignedIn ? 'mp_test_key' : '';
    export const saveKey = () => {};
    export const bindPayoutWallet = async () => ({});
    export const cancelPlanAutoRenew = async () => ({});
    export const createDepositIntent = async () => ({});
    export const createPayoutWalletChallenge = async () => ({});
    export const createPrepaidAccount = async () => ({});
    export const createStripeCheckout = async () => ({});
    export const formatTokenCount = (n) => String(n || 0);
    export const getAutoRecharge = async () => ({});
    export const getBalance = async () => ({ account_id: 'acct_123', credit_balance: 0, usdc_available: '0', held: '0', deposit_rails: ['base_usdc', 'stripe_card'], stripe_card: { enabled: true, min_topup_usd: 10, max_topup_usd: 500 } });
    export const getBuyerGifts = async () => null;
    export const getMyPlan = async () => globalThis.__pass?.plan || globalThis.__testPlan || ({ active: false, unlimited: { active: true, subscription_status: 'active', subscription_mode: 'monthly', subscription_seats: 1, agents: 1, max_concurrent_slots: 5, fair_use_units_per_day: 8000000, fair_use_units_24h: 120000, renewal_date_utc: '2027-02-01T00:00:00Z' } });
    export const getPayoutSummary = async () => { throw new Error('should not fetch payout summary in unlimited mode'); };
    export const getPlansCatalog = async () => globalThis.__pass?.catalog ?? ({ unlimited: { sales_enabled: true, sold_out: false, trial_enabled: true } });
    export const getRateCard = async () => ({ models: [] });
    export const getStake = async () => ({ daily_tokens_limit: 1000000 });
    export const getUsage = async () => ({ quota: { daily_tokens_limit: 1000000, used: 0 } });
    export const quotaPct = () => 0;
    export const requestUSDCWithdrawal = async () => ({});
    export const submitDepositTx = async () => ({});
    export const subscribePlan = async () => ({});
    export const updateAutoRecharge = async () => ({});
    export const getBalanceAlert = async () => { throw new Error('should not fetch alerts in unlimited mode'); };
    export const saveBalanceAlert = async () => ({});
    export const testBalanceAlert = async () => ({});
    export const listApiKeys = async () => [];
    export const createUnlimitedCheckout = async () => ({});
    export const createUnlimitedWalletCheckout = async () => ({});
    export const cancelUnlimitedSubscription = async () => ({});
    export const resumeUnlimitedSubscription = async () => ({});
    export const updateUnlimitedSeats = async () => ({});
    export const createUnlimitedPortalSession = async () => ({});
    export const validatePromoCode = async () => ({});
    export const claimCryptoPromo = async () => ({});
    export const getActivePromos = async () => ({ claims: [], pending_grants: [] });
    export const cancelCryptoPromoClaim = async () => ({});
    export const getUnlimitedBusyBehavior = async () => ({ busy_behavior: 'wait', slow_lane_overflow: false });
    export const updateUnlimitedBusyBehavior = async () => ({ busy_behavior: 'wait', slow_lane_overflow: false });
    export const getPassStatus = async () => globalThis.__pass?.status() ?? ({ active: false });
    export const getPassWaitlist = async () => ({});
    export const createPassCheckout = async (args) => globalThis.__pass?.checkout(args) ?? ({});
    export const setPassPaygFallback = async () => ({ active: false });
    export const cancelPassSubscription = async () => ({ active: false });
    export const joinPassWaitlist = async () => ({ joined: true, tier: 'pass' });
  `;
  const stubAuth = `
    export const clearPendingPlan = () => { globalThis.__savedPending?.push('cleared'); };
    export const peekPendingPlan = () => '';
    export const sanitizeConsoleReturnPath = (p) => p;
    export const savePendingPlan = (p) => { globalThis.__savedPending.push(p); };
    export const startGitHubSignIn = (opts) => { globalThis.__githubSignIn = opts; };
    export const takePendingPlan = () => globalThis.__testPendingPlan || '';
  `;
  const abs = (rel) => JSON.stringify(new URL(`../${rel}`, import.meta.url).href);
  const rewritten = read('console/views/balance.js')
    .replace("'../api.js'", JSON.stringify(`data:text/javascript,${encodeURIComponent(stubApis)}`))
    .replace("'../auth.js'", JSON.stringify(`data:text/javascript,${encodeURIComponent(stubAuth)}`))
    .replace("'../no-login-key.mjs'", abs('console/no-login-key.mjs'))
    .replace("'./promo-helpers.mjs'", abs('console/views/promo-helpers.mjs'))
    .replace("'../budget-alerts.mjs'", abs('console/budget-alerts.mjs'))
    .replace("'./buyer-gifts.mjs'", abs('console/views/buyer-gifts.mjs'))
    .replace("'../../src/affiliate-share.mjs'", abs('src/affiliate-share.mjs'))
    .replace("'../../src/plans-data.mjs'", abs('src/plans-data.mjs'))
    .replace("'../../src/qr-svg.mjs'", abs('src/qr-svg.mjs'))
    .replace("'../../src/pass-signin.mjs'", abs('src/pass-signin.mjs'))
    .replace("'../../src/wallet-auth.mjs'", abs('src/wallet-auth.mjs'))
    .replace("'../../src/unlimited-config.mjs'", abs('src/unlimited-config.mjs'))
    .replace("'../../src/datalayer.mjs'", abs('src/datalayer.mjs'))
    .replace("'./unlimited-subscription.mjs'", abs('console/views/unlimited-subscription.mjs'))
    .replace("'./balance-helpers.mjs'", abs('console/views/balance-helpers.mjs'))
    .replace("'./deposit-panel.mjs'", abs('console/views/deposit-panel.mjs'))
    .replace("'./upgrade-prompt.mjs'", abs('console/views/upgrade-prompt.mjs'))
    .replace("'./unlimited-busy-behavior.mjs'", abs('console/views/unlimited-busy-behavior.mjs'))
    .replace("'./pass-panel.mjs'", abs('console/views/pass-panel.mjs'))
    .replace("'../topup-suggestion.mjs'", abs('console/topup-suggestion.mjs'))
    .replace("'../../src/tier-value.mjs'", abs('src/tier-value.mjs'));
  const { mount } = await import(`data:text/javascript,${encodeURIComponent(rewritten)}`);

  const makeEl = (tag) => {
    const cls = new Set();
    return {
      tag,
      hidden: false,
      disabled: false,
      textContent: '',
      innerHTML: '',
      value: '',
      dataset: {},
      style: {},
      classList: {
        add: (c) => cls.add(c),
        remove: (c) => cls.delete(c),
        toggle: (c, force) => { if (force === undefined ? !cls.has(c) : force) cls.add(c); else cls.delete(c); },
        contains: (c) => cls.has(c),
      },
      on: {},
      addEventListener(type, fn) { (this.on[type] ||= []).push(fn); },
      removeEventListener() {},
      setAttribute() {},
      removeAttribute() {},
      replaceChildren() { this.innerHTML = ''; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
      focus() {},
      scrollIntoView() {},
      contains() { return false; },
    };
  };
  const makeRoot = () => {
    const els = new Map();
    const listeners = {};
    let html = '';
    const getOrNull = (sel) => {
      const m = sel.match(/^\[data-([a-z0-9-]+)\]$/);
      if (!m) return null;
      const attr = `data-${m[1]}`;
      if (!html.includes(attr)) return null;
      if (!els.has(sel)) els.set(sel, makeEl(attr));
      return els.get(sel);
    };
    return {
      get innerHTML() { return html; },
      set innerHTML(v) { html = String(v); els.clear(); },
      querySelector: getOrNull,
      querySelectorAll: () => [],
      addEventListener: (t, fn) => { listeners[t] = fn; },
      removeEventListener: (t) => { delete listeners[t]; },
      contains: () => false,
      fire: (t, e) => listeners[t]?.(e),
    };
  };

  const prev = {
    window: globalThis.window,
    document: globalThis.document,
    location: globalThis.location,
    signedIn: globalThis.__testSignedIn,
    savedPending: globalThis.__savedPending,
    sessionStorage: Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage'),
  };
  const visits = [];
  try {
    globalThis.location = { origin: 'https://malibu.tech', search: '', href: 'https://malibu.tech/console/?view=unlimited' };
    globalThis.window = {
      location: globalThis.location,
      history: { replaceState() {} },
      addEventListener() {},
      removeEventListener() {},
    };
    globalThis.document = {
      hidden: false,
      activeElement: null,
      addEventListener() {},
      removeEventListener() {},
      createElement: () => makeEl('div'),
      body: { appendChild() {} },
    };
    globalThis.__savedPending = savedPending;

    // 1. Signed-out Unlimited mode: no pending plan saved merely by viewing; saved on explicit Sign in click.
    globalThis.__testSignedIn = false;
    const outRoot = makeRoot();
    const outCleanup = mount(outRoot, { pageMode: 'unlimited', openAccount() {} });
    assert.deepEqual(savedPending, []);
    assert.ok(outRoot.innerHTML.includes('data-billing-pointer'));
    assert.equal(outRoot.innerHTML.includes('data-pass-panel'), false);
    assert.equal(outRoot.innerHTML.includes('id="billing-panel-add"'), false);
    outRoot.fire('click', { target: { closest: (sel) => (sel === '[data-account]' ? {} : null) } });
    assert.deepEqual(savedPending, ['unlimited']);
    outCleanup?.();

    // 2. Signed-in Unlimited mode: mounts cleanly without Add balance, Member Tiers, payout summary, or alerts.
    globalThis.__testSignedIn = true;
    const inRoot = makeRoot();
    const inCleanup = mount(inRoot, { pageMode: 'unlimited', navigate() {} });
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(inRoot.innerHTML.includes('data-unlimited-wrap'));
    assert.ok(inRoot.innerHTML.includes('data-unlimited-busy'));
    assert.ok(inRoot.innerHTML.includes('data-billing-pointer'));
    assert.equal(inRoot.innerHTML.includes('id="billing-panel-add"'), false);
    assert.equal(inRoot.innerHTML.includes('data-pass-panel'), false);
    assert.ok(inRoot.querySelector('[data-unlimited-wrap]').innerHTML.includes('data-unl-sub'));
    assert.ok(inRoot.querySelector('[data-unlimited-wrap]').innerHTML.includes('Output tokens count 1:1'));
    inCleanup?.();

    // 3. The confirm bar follows the plan answer: an account that cannot have
    // the plan is never asked to confirm, renew or fund it.
    const confirmBar = async (testPlan, { search = '?plan=unlimited', session = null, pending = '' } = {}) => {
      globalThis.__testPlan = testPlan;
      globalThis.__testPendingPlan = pending;
      globalThis.location.search = search;
      const store = new Map(session ? [['malibu.unlimited_deposit', JSON.stringify(session)]] : []);
      globalThis.sessionStorage = {
        getItem: (k) => store.get(k) ?? null,
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      };
      savedPending.length = 0;
      const barRoot = makeRoot();
      const cleanup = mount(barRoot, { pageMode: 'unlimited', navigate() {} });
      await new Promise((r) => setTimeout(r, 40));
      const out = {
        hidden: barRoot.querySelector('[data-pass-confirm]').hidden,
        status: barRoot.querySelector('[data-pass-status]').textContent,
        saved: savedPending.filter((entry) => entry !== 'cleared'),
        deposit: store.get('malibu.unlimited_deposit'),
      };
      cleanup?.();
      return out;
    };
    const noPlan = { agents: 1, max_concurrent_slots: 5, trial_eligible: false };
    const balancePlan = { ...noPlan, active: true, renewable_from_utc: '2026-01-01T00:00:00Z', period_end_utc: '2099-01-03T00:00:00Z', paid_through_utc: '2099-01-03T00:00:00Z' };
    const summary = (unlimited, usd) => ({ active: false, uncommitted_deposit_credits: usd * 1e6, unlimited });
    const NONE = { hidden: true, status: '', saved: [], deposit: undefined };
    assert.equal((await confirmBar(summary(balancePlan, 50))).hidden, false, 'an ordinary renewal still asks to confirm');
    assert.equal((await confirmBar(summary(balancePlan, 0))).hidden, false, 'an ordinary renewal still asks for the deposit');
    for (const usd of [50, 0]) {
      assert.deepEqual(await confirmBar(summary({ ...balancePlan, renewal_locked: true }, usd)), NONE);
      assert.deepEqual(await confirmBar(summary({ ...balancePlan, renewal_locked: true, subscriptions_unavailable: true }, usd)), NONE);
    }
    // Back from a deposit made for the plan: it is not resumed.
    const resumed = { search: '?stripe=success', session: { rail: 'stripe_card', base: 0, paid: true }, pending: 'unlimited' };
    assert.equal((await confirmBar(summary({ ...noPlan, active: false }, 50), resumed)).hidden, false, 'an ordinary deposit goes on to the confirm step');
    const banned = await confirmBar(summary({ ...noPlan, active: false, renewal_locked: true, subscriptions_unavailable: true }, 50), resumed);
    assert.equal(banned.hidden, true);
    assert.equal(banned.status, 'Subscriptions are not available for this account. Questions: team@malibu.tech');
    assert.equal(banned.deposit, undefined);

    const bal = read('console/views/balance.js');
    assert.match(bal, /function handoffUnlimitedToBalance\(rail = ''\) \{\s*savePendingPlan\(UNLIMITED_PLAN\.id\);\s*rememberUnlimitedDeposit\(rail \|\| unlState\.depositRail \|\| activeDepositRail\);/);
    assert.ok((bal.match(/handoffUnlimitedToBalance\(/g) || []).length >= 4);

    // A Pass link while signed out leads with the Pass, not with deposits.
    delete globalThis.__testPlan;
    delete globalThis.__testPendingPlan;
    globalThis.__testSignedIn = false;
    globalThis.__savedPending = [];
    globalThis.location.search = '?plan=pass_plus';
    const passRoot = makeRoot();
    let accountOpened = 0;
    const unmountPass = mount(passRoot, { pageMode: 'balance', openAccount: () => { accountOpened += 1; } });
    assert.match(passRoot.innerHTML, /Malibu Pass Plus[\s\S]*Checking seats/);
    await new Promise((r) => setTimeout(r, 0));
    assert.match(passRoot.innerHTML, /Malibu Pass Plus is not on sale right now/);
    assert.doesNotMatch(passRoot.innerHTML, /data-prepaid|Member Tiers|Sign in to add funds/);
    passRoot.fire('click', { target: { closest: (sel) => (sel === '[data-account]' ? {} : null) } });
    assert.equal(accountOpened, 1);
    passRoot.fire('click', { target: { closest: (sel) => (sel === '[data-pass-add-credits]' ? {} : null) } });
    assert.deepEqual(globalThis.__savedPending, ['pass_plus', 'cleared']);
    unmountPass?.();

    // Signed in, a buy link opens Stripe once; coming back from Stripe says what happened.
    globalThis.__testSignedIn = true;
    const appended = [];
    globalThis.document.createElement = (tag) => {
      const node = makeEl(tag);
      node.remove = () => { node.isConnected = false; };
      return node;
    };
    globalThis.document.body = { appendChild: (node) => { node.isConnected = true; appended.push(node); }, contains: () => false };
    const settle = () => new Promise((r) => setTimeout(r, 30));
    const visit = async (search, { status = { active: false }, unlimited = { active: false }, checkout } = {}) => {
      const log = { checkouts: [], went: [], urls: [], statusCalls: 0 };
      globalThis.__pass = {
        plan: { active: false, unlimited },
        catalog: { plans: [], pass: { sales_enabled: true, waitlist_enabled: true, tiers: [{ tier: 'pass', price_cents: 499 }, { tier: 'pass_plus', price_cents: 999 }] } },
        status: () => { log.statusCalls += 1; return status; },
        checkout: (args) => { log.checkouts.push(args); return checkout(args); },
      };
      Object.assign(globalThis.location, { search, href: `https://malibu.tech/console/balance/${search}`, assign: (to) => log.went.push(to) });
      globalThis.window.history.replaceState = (_s, _t, to) => log.urls.push(to);
      const pageRoot = makeRoot();
      const slotHtml = () => pageRoot.querySelector('[data-pass-panel-slot]')?.innerHTML || '';
      const windowOn = {};
      globalThis.window.addEventListener = (type, fn) => { windowOn[type] = fn; };
      const stop = mount(pageRoot, { pageMode: 'balance', navigate() {} });
      visits.push(stop);
      await settle();
      const buy = async (tier) => {
        const btn = { disabled: false, dataset: { passCheckout: tier } };
        const target = { closest: (sel) => (sel === '[data-pass-checkout]' ? btn : null) };
        for (const fn of pageRoot.querySelector('[data-pass-panel-slot]').on.click) await fn({ target, preventDefault() {} });
      };
      return { log, html: slotHtml(), slotHtml, buy, windowOn, stop };
    };
    const STRIPE = 'https://checkout.stripe.com/c/pay/cs_test_1';

    const bought = await visit('?plan=pass_plus&go=checkout', { checkout: () => ({ checkout_url: STRIPE }) });
    assert.deepEqual(bought.log.went, [STRIPE]);
    assert.equal(bought.log.checkouts.length, 1);
    assert.equal(bought.log.checkouts[0].tier, 'pass_plus');
    assert.ok(bought.log.checkouts[0].idempotencyKey);
    assert.match(bought.log.checkouts[0].successUrl, /plan=pass_plus&checkout=success$/);
    assert.ok(bought.log.urls.some((to) => !/go=checkout/.test(to)), 'go=checkout leaves the address');
    // Back from Stripe with the page restored: the screen is gone, and a second try is a new checkout.
    bought.windowOn.pageshow({ persisted: true });
    assert.equal(appended.at(-1).isConnected, false, 'the opening screen is gone after Back');
    await settle();
    await bought.buy('pass_plus');
    assert.equal(bought.log.checkouts.length, 2);
    assert.notEqual(bought.log.checkouts[0].idempotencyKey, bought.log.checkouts[1].idempotencyKey);
    bought.stop?.();

    // Ready only after the opening screen timed out: no surprise redirect, and the next click opens it.
    let answer;
    const slow = await visit('?plan=pass&go=checkout', { checkout: () => new Promise((r) => { answer = r; }) });
    assert.equal(slow.log.checkouts.length, 1);
    appended.at(-1).remove();
    answer({ checkout_url: STRIPE });
    await settle();
    assert.deepEqual(slow.log.went, []);
    assert.match(slow.slotHtml(), /Your checkout is ready/);
    await slow.buy('pass');
    assert.deepEqual(slow.log.went, [STRIPE]);
    assert.equal(slow.log.checkouts.length, 1);
    slow.stop?.();

    // The prepared checkout is only for the same Pass, and only while Stripe still keeps it.
    for (const change of ['tier', 'time']) {
      const kept = await visit('?plan=pass&go=checkout', { checkout: () => new Promise((r) => { answer = r; }) });
      appended.at(-1).remove();
      answer({ checkout_url: STRIPE });
      await settle();
      const realNow = Date.now;
      if (change === 'time') Date.now = () => realNow() + 26 * 60_000;
      const again = kept.buy(change === 'tier' ? 'pass_plus' : 'pass');
      Date.now = realNow;
      answer({ checkout_url: `${STRIPE}_new` });
      await again;
      assert.deepEqual(kept.log.went, [`${STRIPE}_new`], change);
      assert.equal(kept.log.checkouts.length, 2, change);
      kept.stop?.();
    }

    const refused = await visit('?plan=pass&go=checkout', { checkout: () => { throw Object.assign(new Error('no'), { code: 'pass_reputation_required' }); } });
    assert.deepEqual(refused.log.went, []);
    assert.equal(appended.filter((n) => n.className === 'unl-autocheckout').at(-1).isConnected, false, 'the opening screen is gone');
    const popup = appended.at(-1);
    assert.equal(popup.className, 'pass-pop');
    assert.equal(popup.isConnected, true);
    assert.match(popup.innerHTML, /This account can't buy a Pass yet[\s\S]*180 days old[\s\S]*Nothing was charged/);
    const press = (node, hit) => node.on.click.forEach((fn) => fn({ target: { closest: (sel) => (sel === hit ? {} : null) } }));
    press(popup, '[data-pass-github]');
    assert.equal(globalThis.__githubSignIn, undefined, 'first the buyer can save the current key');
    const saveKeyStep = appended.at(-1);
    assert.match(saveKeyStep.innerHTML, /Save your current key first[\s\S]*Copy current key[\s\S]*Continue with GitHub/);
    globalThis.location.search = '?view=balance&ref=friend';
    press(saveKeyStep, '[data-pass-github-switch]');
    assert.deepEqual(globalThis.__githubSignIn, { search: '?view=balance&ref=friend&plan=pass&go=checkout' });
    delete globalThis.__githubSignIn;
    refused.stop?.();

    const odd = await visit('?plan=pass&go=checkout', { checkout: () => ({ checkout_url: 'https://example.com/pay' }) });
    assert.deepEqual(odd.log.went, [], 'only Stripe checkout links are opened');
    assert.match(odd.html, /unexpected link\. Nothing was charged/);
    odd.stop?.();

    const holder = await visit('?plan=pass&go=checkout', { status: { active: true, tier: 'pass' }, checkout: () => ({ checkout_url: STRIPE }) });
    assert.equal(holder.log.checkouts.length, 0);
    holder.stop?.();

    const covered = await visit('?plan=pass&go=checkout', { unlimited: { active: true }, checkout: () => ({ checkout_url: STRIPE }) });
    assert.equal(covered.log.checkouts.length, 0);
    assert.match(covered.html, /You already have Unlimited/);
    covered.stop?.();

    const overdue = await visit('?plan=pass&go=checkout', { unlimited: { active: false, subscription_status: 'past_due' }, checkout: () => ({ checkout_url: STRIPE }) });
    assert.equal(overdue.log.checkouts.length, 0);
    assert.match(overdue.html, /without a completed payment/);
    assert.doesNotMatch(overdue.html, /You already have Unlimited/);
    overdue.stop?.();

    const paid = await visit('?plan=pass&checkout=success', { checkout: () => ({}) });
    assert.match(paid.html, /Checkout complete\. Refreshing your Malibu Pass status/);
    assert.equal(paid.log.checkouts.length, 0);
    assert.ok(paid.log.urls.some((to) => !/checkout=/.test(to)), 'checkout=success leaves the address');
    paid.stop?.();

    const cancelled = await visit('?plan=pass&checkout=cancel', { checkout: () => ({}) });
    assert.match(cancelled.html, /Checkout cancelled\. Nothing was charged/);
    cancelled.stop?.();
  } finally {
    // A failed check must not leave a page polling, or the test run would hang.
    visits.forEach((stop) => stop?.());
    delete globalThis.__pass;
    globalThis.window = prev.window;
    globalThis.document = prev.document;
    globalThis.location = prev.location;
    globalThis.__testSignedIn = prev.signedIn;
    globalThis.__savedPending = prev.savedPending;
    delete globalThis.__testPlan;
    delete globalThis.__testPendingPlan;
    if (prev.sessionStorage) Object.defineProperty(globalThis, 'sessionStorage', prev.sessionStorage);
    else delete globalThis.sessionStorage;
  }
});

test('a plan Malibu does not renew: no resume button, no offer, plain explanation', () => {
  const now = Date.parse('2026-12-17T10:00:00Z');
  const parse = (raw) => parseUnlimitedSubscription({ unlimited: raw }, now);
  const running = { active: true, agents: 1, subscription_status: 'active', cancel_at_period_end: true, renewal_date_utc: '2027-01-17T10:00:00Z' };
  assert.equal(parse(running).renewalLocked, false, 'an API without the field changes nothing');
  assert.equal(canResumeUnlimited(parse(running)), true);

  const locked = parse({ ...running, renewal_locked: true });
  assert.equal(canResumeUnlimited(locked), false);
  const html = renderUnlimitedSubscriptionHtml({ sub: locked, nowMs: now });
  assert.doesNotMatch(html, /data-unl-resume|Turn renewal back on/);
  assert.match(html, /Malibu does not renew this plan\. It works until Jan 17, 2027, 10:00 UTC, and you will not be charged for it again\./);
  assert.match(html, /data-unl-portal/);
  // Renewal not off yet: never promise there is no further charge.
  assert.doesNotMatch(renderUnlimitedSubscriptionHtml({ sub: { ...locked, cancelAtPeriodEnd: false }, nowMs: now }), /data-unl-not-renewed/);

  assert.equal(canResumeUnlimited(parse({ ...running, subscriptions_unavailable: true })), false);

  const state = (raw) => unlimitedOfferState({ unlimited: raw }, { signedIn: true, nowMs: now }).kind;
  assert.equal(state(running), 'renewal-off');
  assert.equal(state({ ...running, renewal_locked: true }), 'none');
  assert.equal(state({ active: false, subscription_status: 'canceled', trial_eligible: false, renewal_locked: true }), 'none');
  assert.equal(state({ active: false, trial_eligible: true, subscriptions_unavailable: true }), 'none');

  const catalog = { unlimited: { sales_enabled: true, sold_out: false } };
  const over = parseUnlimitedPlanSummary({ unlimited: { active: false, renewal_locked: true } }, catalog);
  assert.match(unlimitedCheckoutUnavailableReason(over), /not available for this account/);
  const banned = parseUnlimitedPlanSummary({ unlimited: { active: false, renewal_locked: true, subscriptions_unavailable: true } }, catalog);
  assert.equal(unlimitedCheckoutUnavailableReason(banned), 'Subscriptions are not available for this account. Questions: team@malibu.tech');
  assert.equal(resolveUnlimitedCardView(banned).ctaDisabled, true);
  assert.match(formatUnlimitedSubscriptionError({ body: { error: { code: 'subscriptions_unavailable' } } }, 'x'), /^Subscriptions are not available/);
  assert.deepEqual(resolveUnlimitedCardView(over), { badgeText: 'Not available', badgeClass: '', ctaLabel: 'Not available', ctaDisabled: true });
  const paid = parseUnlimitedPlanSummary({ unlimited: { active: true, renewal_locked: true, renewable_from_utc: '2026-01-01T00:00:00Z' } }, catalog);
  assert.equal(resolveUnlimitedCardView(paid).ctaLabel, 'Does not renew');
  assert.equal(resolveUnlimitedCardView(paid).ctaDisabled, true);

  assert.match(formatUnlimitedSubscriptionError({ body: { error: { code: 'plan_not_renewed' } } }, 'x'), /does not renew this plan/);
  assert.doesNotMatch(refusedTrialClosedMessage(locked), /turn it back on/);
});
