import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  PLANS_BANNER_BUILDER_HREF,
  PLANS_BANNER_COPY,
  PLANS_BANNER_CTA_LABEL,
  PLANS_BANNER_DISMISSED_KEY,
  PLANS_BANNER_PLANS_HREF,
  PLANS_BANNER_SECONDARY_LABEL,
  PLANS_BANNER_STARTER_CTA_LABEL,
  PLANS_BANNER_STARTER_HREF,
  PAST_DUE_BANNER_COPY,
  PAST_DUE_BANNER_CTA_LABEL,
  dismissPlansBanner,
  hasActiveWholesalePass,
  hasPastDueUnlimited,
  isPlansBannerDismissed,
  mountPastDueBanner,
  mountPlansBanner,
  renderPastDueBannerHtml,
  renderPlansBannerHtml,
  renderUnlimitedBannerHtml,
  resolvePlansBanner,
  UNLIMITED_BANNER_HREFS,
} from '../console/plans-banner.mjs';

import { UNLIMITED_FUNNEL_CONFIG } from '../src/unlimited-config.mjs';

const CARD_OFF = { ...UNLIMITED_FUNNEL_CONFIG.features, cardSubscriptionEnabled: false };
const visibleText = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&times;/g, '×').replace(/\s+/g, ' ').trim();
const tick = () => new Promise((r) => setTimeout(r, 0));
const kindOf = (planData, opts = {}) => resolvePlansBanner(planData, { signedIn: true, ...opts })?.id ?? null;
const FUTURE = '2027-01-19T21:39:49Z';
const NOW = Date.parse('2026-12-24T00:00:00Z');

const FORBIDDEN = /\b(partner|partners|upstream|reseller|third-party|third parties)\b/i;

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
  };
}

function createSlotStub() {
  const listeners = new Map();
  let html = '';
  return {
    get innerHTML() { return html; },
    set innerHTML(v) { html = String(v); },
    querySelector(sel) {
      if (sel === '[data-plans-banner]' && html.includes('data-plans-banner')) {
        return { dataset: {} };
      }
      return null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    clickDismiss() {
      let prevented = false;
      const event = {
        preventDefault() { prevented = true; },
        target: {
          closest(sel) {
            return sel === '[data-plans-banner-dismiss]' ? { dataset: {} } : null;
          },
        },
      };
      for (const fn of listeners.get('click') || []) fn(event);
      return prevented;
    },
    listenerCount(type) {
      return listeners.get(type)?.size || 0;
    },
  };
}

test('banner markup includes exact ledger-accurate copy, links, dismiss control, and zero em dashes or forbidden terms', () => {
  assert.equal(PLANS_BANNER_DISMISSED_KEY, 'malibu_plans_banner_dismissed_v1');
  assert.equal(PLANS_BANNER_STARTER_HREF, '/console/balance/?plan=starter');
  assert.equal(PLANS_BANNER_BUILDER_HREF, '/console/balance/?plan=builder');
  assert.equal(PLANS_BANNER_PLANS_HREF, '/plans/');

  const html = renderPlansBannerHtml();
  assert.ok(html.includes(PLANS_BANNER_COPY));
  assert.ok(
    html.includes('Deposit $9 to $149 over 30 days to unlock 5% to 12% off 11 covered models automatically. 100% stays spendable as non-expiring credits.'),
  );
  assert.ok(html.includes(`href="/console/balance/?plan=starter"`));
  assert.ok(html.includes(PLANS_BANNER_STARTER_CTA_LABEL));
  assert.ok(html.includes(`href="/console/balance/?plan=builder"`));
  assert.ok(html.includes(PLANS_BANNER_CTA_LABEL));
  assert.ok(html.includes(`href="/plans/"`));
  assert.ok(html.includes(PLANS_BANNER_SECONDARY_LABEL));
  assert.match(html, /data-plans-banner-dismiss[^>]*>&times;<\/button>/);

  assert.equal(html.match(/[—–]/), null, 'Banner HTML must not contain em/en dashes');
  assert.equal(FORBIDDEN.test(html), false, 'Banner HTML must not contain forbidden terms');
  assert.equal(
    visibleText(html),
    'Deposit $9 to $149 over 30 days to unlock 5% to 12% off 11 covered models automatically. 100% stays spendable as non-expiring credits. Starter ($9) Builder ($19) → See pricing ×',
  );
});

test('dismiss storage key persists and handles failing storage safely', () => {
  const storage = memoryStorage();
  assert.equal(isPlansBannerDismissed(storage), false);
  assert.equal(dismissPlansBanner(storage), true);
  assert.equal(storage.getItem('malibu_plans_banner_dismissed_v1'), '1');
  assert.equal(isPlansBannerDismissed(storage), true);

  const brokenStorage = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
  };
  assert.equal(isPlansBannerDismissed(brokenStorage), false);
  assert.equal(dismissPlansBanner(brokenStorage), false);
});

test('each account state gets its own banner', () => {
  assert.equal(hasActiveWholesalePass(null), false);
  assert.equal(hasActiveWholesalePass({ unavailable: true }), false);
  assert.equal(hasActiveWholesalePass({ active: true, subscription: { tier: 'builder' } }), true);
  assert.equal(hasActiveWholesalePass({ active: false, unlimited: { active: true } }), true);
  assert.equal(hasActiveWholesalePass({ active: false, member: { tier: 'starter' } }), true);
  assert.equal(hasActiveWholesalePass({ active: false, pass: { active: true } }), true);
  assert.equal(hasActiveWholesalePass({ active: false, pass: { active: false } }), false);

  // Offers.
  assert.equal(resolvePlansBanner(null, { signedIn: false }).id, 'trial');
  assert.equal(kindOf({ unlimited: { active: false, trial_eligible: true } }), 'trial');
  assert.equal(kindOf({ unlimited: { active: false, trial_eligible: false } }), 'monthly');
  // Plan unknown: no offer to someone who may already have it.
  assert.equal(kindOf({ unavailable: true }), null);
  assert.equal(kindOf(null), null);
  assert.equal(kindOf({ unlimited: { active: false, subscription_status: 'canceled', subscription_mode: 'trial' } }), 'ended');
  assert.equal(kindOf({ unlimited: { active: false, subscription_status: 'canceled', subscription_mode: 'trial', trial_eligible: false } }), 'ended');
  // The API reports a first payment that never went through as canceled too.
  // The account can still take the trial, so nothing ended.
  const neverPaid = (mode) => ({ unlimited: { active: false, subscription_status: 'canceled', subscription_mode: mode, trial_eligible: true } });
  assert.equal(kindOf(neverPaid('trial')), 'trial');
  assert.equal(kindOf(neverPaid('monthly')), 'monthly');

  // No banner.
  assert.equal(kindOf({ unlimited: { active: true, subscription_status: 'active' } }), null);
  assert.equal(kindOf({ unlimited: { active: true } }), null, 'plan paid from the balance');
  assert.equal(kindOf({ unlimited: { active: false, subscription_status: 'past_due' } }), null);
  assert.equal(kindOf({ unlimited: { active: false, subscription_status: 'active' } }), null, 'payment pending');
  assert.equal(kindOf({ member: { tier: 'starter' }, unlimited: { active: false, trial_eligible: true } }), null);

  // Renewal off: shown to members too, never once the period is over or unpaid.
  const off = { active: true, subscription_status: 'active', cancel_at_period_end: true, renewal_date_utc: FUTURE };
  assert.equal(kindOf({ unlimited: off }, { nowMs: NOW }), `renewal-off:${Date.parse(FUTURE)}`);
  assert.equal(kindOf({ member: { tier: 'pro' }, unlimited: off }, { nowMs: NOW }), `renewal-off:${Date.parse(FUTURE)}`);
  assert.equal(kindOf({ unlimited: off }, { nowMs: Date.parse(FUTURE) + 1 }), null);
  assert.equal(kindOf({ unlimited: { ...off, active: false } }, { nowMs: NOW }), null);

  // Flags: no trial offer while trials are off, the deposit banner while cards are off.
  const noTrial = { ...UNLIMITED_FUNNEL_CONFIG.features, trialEnabled: false };
  assert.equal(resolvePlansBanner(null, { features: noTrial }).id, 'monthly');
  assert.equal(resolvePlansBanner(null, { features: CARD_OFF }).html, renderPlansBannerHtml());
  assert.equal(resolvePlansBanner({ member: { tier: 'pro' } }, { signedIn: true, features: CARD_OFF }), null);
});

test('Unlimited banner copy, buttons, and links', () => {
  const offer = 'DeepSeek V4.1 Flash 1214 for $29/month, no monthly token cap.';
  const payg = 'Or pay as you go: deposit $9 or more in 30 days for 5% to 12% off 11 models';
  const cases = [
    [{ kind: 'trial' }, `Unlimited: ${offer} Try it for $1 for 24 hours, then it renews at $29/month unless you cancel. ${payg} Start $1 trial ×`, UNLIMITED_BANNER_HREFS.trial],
    [{ kind: 'monthly' }, `Unlimited: ${offer} ${payg} Get Unlimited, $29/mo ×`, UNLIMITED_BANNER_HREFS.monthly],
    [{ kind: 'ended', trialEnded: true }, `Your Unlimited trial has ended. Keep ${offer} ${payg} Continue for $29/mo ×`, UNLIMITED_BANNER_HREFS.monthly],
    [{ kind: 'ended' }, `Your Unlimited plan has ended. Get back ${offer} ${payg} Continue for $29/mo ×`, UNLIMITED_BANNER_HREFS.monthly],
    [{ kind: 'renewal-off', endsIso: FUTURE }, 'Your Unlimited plan ends on Jan 19, 2027 UTC and will not renew. Turn renewal back on ×', UNLIMITED_BANNER_HREFS.manage],
    [{ kind: 'renewal-off', endsIso: FUTURE, trialActive: true }, 'Your Unlimited trial ends on Jan 19, 2027, 21:39 UTC and will not renew. Turn renewal back on ×', UNLIMITED_BANNER_HREFS.manage],
    [{ kind: 'renewal-off', endsIso: 'bad' }, 'Your Unlimited plan ends at the end of this period and will not renew. Turn renewal back on ×', UNLIMITED_BANNER_HREFS.manage],
  ];
  for (const [state, text, href] of cases) {
    const html = renderUnlimitedBannerHtml(state);
    assert.equal(visibleText(html), text);
    assert.ok(html.includes(`href="${href}"`));
    assert.equal(html.match(/[—–]/), null);
    assert.equal(FORBIDDEN.test(html), false);
  }
  // The renewal terms are read on Billing first, so nothing opens Stripe directly.
  for (const href of Object.values(UNLIMITED_BANNER_HREFS)) assert.doesNotMatch(href, /go=checkout/);
});

test('mountPlansBanner waits for the plan, dismisses per offer, and cleans up', async () => {
  const ended = { unlimited: { active: false, subscription_status: 'canceled', subscription_mode: 'trial' } };
  const mount = (slot, storage, fetchPlan, signedIn = true) => mountPlansBanner(slot, { isSignedIn: () => signedIn, fetchPlan, storage });

  // Signed out: shows at once, without a plan request.
  const outSlot = createSlotStub();
  mount(outSlot, memoryStorage(), () => assert.fail('no plan request when signed out'), false);
  assert.match(outSlot.innerHTML, /data-unlimited-banner="trial"/);

  // Signed in: nothing until the plan is known, so a subscriber sees no offer.
  const slot = createSlotStub();
  const storage = memoryStorage({ [PLANS_BANNER_DISMISSED_KEY]: '1' });
  let plan = { unlimited: { active: true, subscription_status: 'active' } };
  const dispose = mount(slot, storage, () => Promise.resolve(plan));
  assert.equal(slot.innerHTML, '');
  await tick();
  assert.equal(slot.innerHTML, '');

  // The old deposit-banner dismissal does not hide the new offer.
  plan = ended;
  await dispose.refresh();
  assert.match(slot.innerHTML, /data-unlimited-banner="ended"/);

  // suppress() wins over a request in flight; refresh() brings it back.
  const pending = dispose.refresh();
  dispose.suppress();
  await pending;
  assert.equal(slot.innerHTML, '');
  await dispose.refresh();
  assert.match(slot.innerHTML, /data-unlimited-banner="ended"/);

  // Dismissing one offer keeps it hidden but leaves other messages alone.
  assert.equal(slot.clickDismiss(), true);
  assert.equal(slot.innerHTML, '');
  await dispose.refresh();
  assert.equal(slot.innerHTML, '');
  plan = { unlimited: { active: true, subscription_status: 'active', cancel_at_period_end: true, renewal_date_utc: new Date(Date.now() + 86_400_000).toISOString() } };
  await dispose.refresh();
  assert.match(slot.innerHTML, /data-unlimited-banner="renewal-off"/);
  dispose();
  assert.equal(slot.listenerCount('click'), 0);

  // No offer while the plan could not load; a later failure keeps what is on
  // screen.
  const failSlot = createSlotStub();
  let answer = () => Promise.reject(new Error('network error'));
  const disposeFail = mount(failSlot, memoryStorage(), () => answer());
  await tick();
  assert.equal(failSlot.innerHTML, '');
  answer = () => Promise.resolve(ended);
  await disposeFail.refresh();
  answer = () => Promise.reject(new Error('network error'));
  await disposeFail.refresh();
  assert.match(failSlot.innerHTML, /data-unlimited-banner="ended"/);
  disposeFail();

  // A subscriber keeps "no banner" through a failed poll, and a new key never
  // inherits the last account's answer.
  const subSlot = createSlotStub();
  let key = 'key-a';
  let reply = () => Promise.resolve({ unlimited: { active: true, subscription_status: 'active' } });
  const disposeSub = mountPlansBanner(subSlot, { isSignedIn: () => true, fetchPlan: () => reply(), getKey: () => key, storage: memoryStorage() });
  await tick();
  reply = () => Promise.reject(new Error('network error'));
  await disposeSub.refresh();
  assert.equal(subSlot.innerHTML, '');
  reply = () => Promise.resolve(plan);
  await disposeSub.refresh();
  assert.match(subSlot.innerHTML, /data-unlimited-banner="renewal-off"/);
  key = 'key-b';
  reply = () => Promise.reject(new Error('network error'));
  await disposeSub.refresh();
  assert.equal(subSlot.innerHTML, '');

  // The key changes while a plan request is in flight: the old account's
  // answer is dropped and the new account is asked.
  let answerOld;
  reply = () => new Promise((resolve) => { answerOld = resolve; });
  const inFlight = disposeSub.refresh();
  key = 'key-c';
  reply = () => Promise.resolve(ended);
  answerOld(plan);
  await inFlight;
  assert.match(subSlot.innerHTML, /data-unlimited-banner="ended"/);
  disposeSub();
});

test('Home (dashboard.js), API Keys (keys.js), CSS, and module sources integrate banner cleanly without forbidden terms', async () => {
  const [bannerSrc, dashboardSrc, keysSrc, cssSrc] = await Promise.all([
    readFile(new URL('../console/plans-banner.mjs', import.meta.url), 'utf8'),
    readFile(new URL('../console/views/dashboard.js', import.meta.url), 'utf8'),
    readFile(new URL('../console/views/keys.js', import.meta.url), 'utf8'),
    readFile(new URL('../console/console.css', import.meta.url), 'utf8'),
  ]);

  assert.equal(bannerSrc.match(/[—–]/), null, 'console/plans-banner.mjs must not contain em/en dashes');
  assert.equal(FORBIDDEN.test(bannerSrc), false, 'console/plans-banner.mjs must not contain forbidden terms');

  assert.match(dashboardSrc, /mountPlansBanner/);
  assert.match(dashboardSrc, /getMyPlan/);
  assert.ok(dashboardSrc.indexOf('data-plans-banner-slot') < dashboardSrc.indexOf('home-top-bar'));

  assert.match(keysSrc, /mountPlansBanner/);
  assert.match(keysSrc, /getMyPlan/);
  assert.ok(keysSrc.indexOf('data-plans-banner-slot') < keysSrc.indexOf('<p class="sub">'));

  assert.match(cssSrc, /\.plans-banner\s*\{[^}]*background:\s*var\(--color-(?:surface|inset)\)/s);
  assert.match(cssSrc, /\.past-due-banner-cta\s*\{[^}]*background:\s*var\(--color-accent\)[^}]*color:\s*var\(--color-on-accent\)/s);
});

test('past_due alert banner is non-dismissible, hides promo banner, and triggers portal callback', async () => {
  assert.equal(hasPastDueUnlimited(null), false);
  assert.equal(hasPastDueUnlimited({ unavailable: true, unlimited: { subscription_status: 'past_due' } }), false);
  assert.equal(hasPastDueUnlimited({ unlimited: { subscription_status: 'active' } }), false);
  assert.equal(hasPastDueUnlimited({ unlimited: { subscription_status: 'past_due' } }), true);
  assert.equal(hasPastDueUnlimited({ unlimited: { subscription_status: 'unpaid' } }), true);
  assert.equal(resolvePlansBanner({ unlimited: { subscription_status: 'past_due' } }, { signedIn: true }), null);

  const html = renderPastDueBannerHtml();
  assert.ok(html.includes(PAST_DUE_BANNER_COPY));
  assert.ok(html.includes(PAST_DUE_BANNER_CTA_LABEL));
  assert.equal(html.includes('data-plans-banner-dismiss'), false, 'past_due banner must not be dismissible');
  assert.equal(html.match(/[—–]/), null, 'past_due banner must not contain em/en dashes');

  const listeners = new Map();
  let slotHtml = '';
  const slot = {
    get innerHTML() { return slotHtml; },
    set innerHTML(v) { slotHtml = String(v); },
    querySelector(sel) {
      return sel === '[data-past-due-banner]' && slotHtml.includes('data-past-due-banner') ? {} : null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
  };

  let portalCalls = 0;
  const dispose = mountPastDueBanner(slot, {
    isSignedIn: () => true,
    fetchPlan: async () => ({ unlimited: { subscription_status: 'past_due' } }),
    onUpdateCard: async () => { portalCalls += 1; },
  });
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(slot.innerHTML.includes('data-past-due-banner'));

  const fakeBtn = { disabled: false };
  for (const fn of listeners.get('click') || []) {
    await fn({
      preventDefault() {},
      target: { closest(sel) { return sel === '[data-past-due-portal]' ? fakeBtn : null; } },
    });
  }
  assert.equal(portalCalls, 1);
  assert.equal(fakeBtn.disabled, false);
  dispose();

  // Stale fetch race: sign-out while fetchPlan is in flight must not render past_due banner.
  slotHtml = '';
  let signedIn = true;
  let resolveStale;
  const staleSlot = {
    get innerHTML() { return slotHtml; },
    set innerHTML(v) { slotHtml = String(v); },
    querySelector(sel) {
      return sel === '[data-past-due-banner]' && slotHtml.includes('data-past-due-banner') ? {} : null;
    },
    addEventListener() {},
    removeEventListener() {},
  };
  const disposeStale = mountPastDueBanner(staleSlot, {
    isSignedIn: () => signedIn,
    fetchPlan: () => new Promise((r) => { resolveStale = r; }),
  });
  signedIn = false;
  await disposeStale.refresh();
  resolveStale({ unlimited: { subscription_status: 'past_due' } });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(staleSlot.innerHTML, '', 'stale pre-sign-out response must not show past_due banner');
  disposeStale();
});
