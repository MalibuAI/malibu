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
  shouldShowPlansBanner,
} from '../console/plans-banner.mjs';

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
  const visibleText = html.replace(/<[^>]+>/g, ' ').replace(/&times;/g, '×').replace(/\s+/g, ' ').trim();
  assert.equal(
    visibleText,
    'Deposit $9 to $149 over 30 days to unlock 5% to 12% off 11 covered models automatically. 100% stays spendable as non-expiring credits. Starter Plan ($9) Builder Plan ($19) → See plans ×',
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

test('hasActiveWholesalePass and shouldShowPlansBanner handle active, inactive, unavailable, and dismissed states', () => {
  assert.equal(hasActiveWholesalePass(null), false);
  assert.equal(hasActiveWholesalePass({ unavailable: true }), false);
  assert.equal(hasActiveWholesalePass({ active: false, subscription: null }), false);
  assert.equal(hasActiveWholesalePass({ active: true, subscription: { tier: 'builder' } }), true);
  assert.equal(hasActiveWholesalePass({ active: false, unlimited: { active: true } }), true);
  assert.equal(hasActiveWholesalePass({ active: false, member: { tier: 'starter' } }), true);

  assert.equal(shouldShowPlansBanner({ dismissed: false, planData: null }), true);
  assert.equal(shouldShowPlansBanner({ dismissed: false, planData: { unavailable: true } }), true);
  assert.equal(shouldShowPlansBanner({ dismissed: false, planData: { active: false } }), true);
  assert.equal(shouldShowPlansBanner({ dismissed: true, planData: { active: false } }), false);
  assert.equal(shouldShowPlansBanner({ dismissed: false, planData: { active: true, subscription: { tier: 'starter' } } }), false);
  assert.equal(shouldShowPlansBanner({ dismissed: false, planData: { active: false, unlimited: { active: true } } }), false);
});

test('mountPlansBanner renders immediately (fail-open), hides on active pass or dismiss, and cleans up listener', async () => {
  // 1. Active Wholesale Pass hides banner asynchronously after non-blocking initial render
  const slotActive = createSlotStub();
  const storage1 = memoryStorage();
  let resolvePlan;
  const planPromise = new Promise((r) => { resolvePlan = r; });

  const dispose1 = mountPlansBanner(slotActive, {
    isSignedIn: () => true,
    fetchPlan: () => planPromise,
    storage: storage1,
  });

  // Visible immediately before getMyPlan() resolves
  assert.ok(slotActive.innerHTML.includes('data-plans-banner'));
  resolvePlan({ active: true, subscription: { tier: 'builder' } });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(slotActive.innerHTML, '');
  dispose1();
  assert.equal(slotActive.listenerCount('click'), 0);

  // 2. Plan fetch rejection fails open (keeps banner visible) and dismiss persists to storage
  const slotFailOpen = createSlotStub();
  const storage2 = memoryStorage();
  const dispose2 = mountPlansBanner(slotFailOpen, {
    isSignedIn: () => true,
    fetchPlan: () => Promise.reject(new Error('network error')),
    storage: storage2,
  });
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(slotFailOpen.innerHTML.includes('/console/balance/?plan=builder'));
  assert.equal(slotFailOpen.clickDismiss(), true);
  assert.equal(slotFailOpen.innerHTML, '');
  assert.equal(storage2.getItem('malibu_plans_banner_dismissed_v1'), '1');
  dispose2();

  // 3. Previously dismissed stays hidden on subsequent mount without calling fetchPlan
  const slotDismissed = createSlotStub();
  let fetchCalled = false;
  const dispose3 = mountPlansBanner(slotDismissed, {
    isSignedIn: () => true,
    fetchPlan: () => { fetchCalled = true; return Promise.resolve({ active: false }); },
    storage: storage2,
  });
  assert.equal(slotDismissed.innerHTML, '');
  assert.equal(fetchCalled, false);
  dispose3();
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

  assert.match(cssSrc, /\.plans-banner\s*\{[^}]*background:\s*#0A2F38/s);
  assert.match(cssSrc, /\.past-due-banner-cta\s*\{[^}]*background:\s*#F76B57/s);
});

test('past_due alert banner is non-dismissible, hides promo banner, and triggers portal callback', async () => {
  assert.equal(hasPastDueUnlimited(null), false);
  assert.equal(hasPastDueUnlimited({ unavailable: true, unlimited: { subscription_status: 'past_due' } }), false);
  assert.equal(hasPastDueUnlimited({ unlimited: { subscription_status: 'active' } }), false);
  assert.equal(hasPastDueUnlimited({ unlimited: { subscription_status: 'past_due' } }), true);
  assert.equal(hasPastDueUnlimited({ unlimited: { subscription_status: 'unpaid' } }), true);
  assert.equal(shouldShowPlansBanner({ dismissed: false, planData: { unlimited: { subscription_status: 'past_due' } } }), false);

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
