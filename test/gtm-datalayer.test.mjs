import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  EEA_UK_CH_REGIONS,
  GTM_CONTAINER_ID,
  GTM_HEAD_SNIPPET,
  injectGtmSnippets,
  shouldInjectGtm,
} from '../src/gtm-snippet.mjs';
import { normalizePendingChat, PENDING_CHAT_KEY } from '../console/pending-chat.mjs';
import {
  AD_ATTRIBUTION_COOKIE_NAME,
  AD_ATTRIBUTION_STORAGE_KEY,
  AD_ATTRIBUTION_WINDOW_MS,
  CONSENT_REGION_ENDPOINT,
  MARKETING_CONSENT_STORAGE_KEY,
  adAttributionForCheckout,
  captureAdAttribution,
  ensureMarketingConsentRegion,
  prefetchConsentRegion,
  readMarketingConsent,
  readStoredAdAttribution,
  resetConsentRegionCache,
} from '../src/ad-attribution.mjs';
import consentRegionHandler, {
  config as consentRegionConfig,
  EEA_UK_CH_REGIONS as apiRegions,
  isOptInRequiredForCountry,
} from '../api/consent-region.mjs';
import {
  DL_PENDING_PURCHASE_KEY,
  DL_PURCHASES_KEY,
  clearPendingPurchase,
  consumePendingPurchaseAndTrack,
  savePendingPurchase,
  track,
  trackAuthComplete,
  trackBeginCheckout,
  trackDirectPurchase,
  trackPlanActivated,
  unlimitedItemForMode,
} from '../src/datalayer.mjs';

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(k, String(v)); },
    removeItem(k) { map.delete(k); },
  };
}

function fakeDoc(initialCookie = '') {
  const jar = new Map();
  if (initialCookie) {
    for (const part of initialCookie.split(';')) {
      const idx = part.indexOf('=');
      if (idx > 0) jar.set(part.slice(0, idx).trim(), part.slice(idx + 1).trim());
    }
  }
  return {
    get cookie() {
      return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    },
    set cookie(str) {
      const first = String(str).split(';')[0];
      const idx = first.indexOf('=');
      if (idx > 0) jar.set(first.slice(0, idx).trim(), first.slice(idx + 1).trim());
    },
  };
}

test('shouldInjectGtm includes marketing pages and console/index.html only, excluding strict-CSP and stub routes', () => {
  for (const allowed of [
    '/index.html',
    'index.html',
    '/unlimited/index.html',
    '/plans/index.html',
    '/models/index.html',
    '/models/detail/index.html',
    '/uncensored/shell/index.html',
    '/privacy/index.html',
    '/blog/index.html',
    '/blog/some-post/index.html',
    '/vs/openrouter/index.html',
    '/console/index.html',
    '/Users/runner/work/malibu/malibu/console/index.html',
    '/Users/runner/work/malibu/malibu/unlimited/index.html',
  ]) {
    assert.equal(shouldInjectGtm(allowed), true, `expected GTM on ${allowed}`);
  }

  for (const excluded of [
    '/j/index.html',
    'j/index.html',
    '/antseed/index.html',
    'antseed/index.html',
    '/docs/index.html',
    'docs/getting-started/introduction.html',
    '/verify/index.html',
    '/trust/index.html',
    '/console/auth/callback.html',
    '/console/balance/index.html',
    '/console/keys/index.html',
    '/console/chat/index.html',
    '/console/dashboard/index.html',
    '/Users/runner/work/malibu/malibu/j/index.html',
    '/Users/runner/work/malibu/malibu/console/balance/index.html',
    '',
  ]) {
    assert.equal(shouldInjectGtm(excluded), false, `expected NO GTM on ${excluded}`);
  }
});

test('injectGtmSnippets injects Consent Mode v2 default before gtm.js, reads stcm keys, and is idempotent', () => {
  assert.equal(GTM_CONTAINER_ID, 'GTM-P5RGC2CV');
  assert.ok(EEA_UK_CH_REGIONS.includes('LT'));
  assert.ok(EEA_UK_CH_REGIONS.includes('GB'));
  assert.ok(EEA_UK_CH_REGIONS.includes('CH'));
  assert.ok(GTM_HEAD_SNIPPET.includes("localStorage.getItem('stcm.consent.analytics')"));
  assert.equal(GTM_HEAD_SNIPPET.includes("localStorage.getItem('stcm.consent.marketing')"), true);
  assert.ok(GTM_HEAD_SNIPPET.includes('navigator.globalPrivacyControl===true'));
  assert.ok(GTM_HEAD_SNIPPET.includes("navigator.doNotTrack==='1'"));
  assert.ok(GTM_HEAD_SNIPPET.includes("catch(e){}try{gpc="), 'GPC/DNT must be read in its own try block separate from localStorage');
  assert.ok(GTM_HEAD_SNIPPET.includes("v==='granted'") && GTM_HEAD_SNIPPET.includes("v==='denied'"));
  assert.equal(GTM_HEAD_SNIPPET.includes('setItem'), false, 'must never write stcm consent keys');
  assert.ok(GTM_HEAD_SNIPPET.indexOf("gtag('consent','default'") < GTM_HEAD_SNIPPET.indexOf('gtm.js'));

  const baseHtml = '<!doctype html><html><head><title>Test</title></head><body class="dark"><h1>Hi</h1></body></html>';
  const injected = injectGtmSnippets(baseHtml, '/unlimited/index.html');
  assert.ok(injected.includes(GTM_CONTAINER_ID));
  assert.ok(injected.includes('https://www.googletagmanager.com/ns.html?id=GTM-P5RGC2CV'));
  assert.equal(injectGtmSnippets(injected, '/unlimited/index.html'), injected, 'injection must be idempotent');

  const proseHtml = '<!doctype html><html><head><title>Privacy</title></head><body><p>Uses GTM-P5RGC2CV.</p></body></html>';
  const proseInjected = injectGtmSnippets(proseHtml, '/privacy/index.html');
  assert.ok(proseInjected.includes('gtm.js'), 'prose mentioning container ID must still receive GTM loader');
  assert.ok(proseInjected.includes('ns.html?id=GTM-P5RGC2CV'));
  assert.equal(injectGtmSnippets(proseInjected, '/privacy/index.html'), proseInjected);

  assert.equal(injectGtmSnippets(baseHtml, '/j/index.html'), baseHtml);
  assert.equal(injectGtmSnippets(baseHtml, '/verify/index.html'), baseHtml);
  assert.equal(injectGtmSnippets(baseHtml, '/trust/index.html'), baseHtml);
  assert.equal(injectGtmSnippets(baseHtml, '/console/balance/index.html'), baseHtml);
});

test('captureAdAttribution captures UTM/click IDs, synthesizes _fbc, uses last-click-wins, and leaves malibu_ref untouched', () => {
  const storage = memoryStorage({ 'malibu.referral.attribution': '{"code":"friend1"}' });
  const doc = fakeDoc('_fbp=fb.1.1700000000.12345; malibu_ref=friend1|2026-12-01T00:00:00Z');
  const t1 = 1_700_000_000_000;

  const first = captureAdAttribution({
    search: '?utm_source=google&utm_medium=cpc&utm_campaign=unl_trial&gclid=Cj0KCQ123&fbclid=fbclick99',
    pathname: '/unlimited/',
    nowMs: t1,
    storage,
    doc,
    isHTTPS: true,
  });

  assert.equal(first.utm_source, 'google');
  assert.equal(first.gclid, 'Cj0KCQ123');
  assert.equal(first._fbp, 'fb.1.1700000000.12345');
  assert.equal(first._fbc, `fb.1.${t1}.fbclick99`);
  assert.equal(first.landing_path, '/unlimited/');
  assert.ok(doc.cookie.includes(`${AD_ATTRIBUTION_COOKIE_NAME}=`));
  assert.ok(doc.cookie.includes('malibu_ref=friend1|2026-12-01T00:00:00Z'));
  assert.equal(storage.getItem('malibu.referral.attribution'), '{"code":"friend1"}');

  // No incoming params preserves existing record.
  const preserved = captureAdAttribution({
    search: '',
    pathname: '/plans/',
    nowMs: t1 + 60_000,
    storage,
    doc,
  });
  assert.equal(preserved.gclid, 'Cj0KCQ123');

  // New paid click wins (last-click-wins).
  const second = captureAdAttribution({
    search: '?utm_source=reddit&rdt_cid=rdt_abc',
    pathname: '/unlimited/',
    nowMs: t1 + 120_000,
    storage,
    doc,
  });
  assert.equal(second.utm_source, 'reddit');
  assert.equal(second.rdt_cid, 'rdt_abc');
  assert.equal(second.gclid, undefined);

  // Expiry after 90 days.
  const expired = readStoredAdAttribution({
    storage,
    cookieStr: '',
    nowMs: t1 + 120_000 + AD_ATTRIBUTION_WINDOW_MS + 10_000,
  });
  assert.equal(expired, null);
  assert.equal(storage.getItem(AD_ATTRIBUTION_STORAGE_KEY), null);
});

function toArguments() {
  return arguments;
}

test('readMarketingConsent fails closed, normalizes stored flags, and falls back to dataLayer updates', () => {
  assert.equal(readMarketingConsent({ storage: memoryStorage(), dataLayer: [] }), false);
  assert.equal(readMarketingConsent({ storage: null, dataLayer: null }), false);

  for (const granted of ['true', 'TRUE', ' 1 ', 'Granted']) {
    assert.equal(
      readMarketingConsent({ storage: memoryStorage({ [MARKETING_CONSENT_STORAGE_KEY]: granted }), dataLayer: [] }),
      true,
      `expected true for ${granted}`,
    );
  }
  for (const denied of ['false', 'FALSE', ' 0 ', 'Denied']) {
    assert.equal(
      readMarketingConsent({ storage: memoryStorage({ [MARKETING_CONSENT_STORAGE_KEY]: denied }), dataLayer: [] }),
      false,
      `expected false for ${denied}`,
    );
  }

  // Falls back to Consent Mode v2 Arguments entries in dataLayer when storage is empty.
  const dlGrant = [toArguments('consent', 'update', { ad_storage: 'granted', ad_user_data: 'granted' })];
  assert.equal(readMarketingConsent({ storage: memoryStorage(), dataLayer: dlGrant }), true);

  // Storage read error also falls through to dataLayer.
  const throwingStorage = { getItem() { throw new Error('blocked'); } };
  assert.equal(readMarketingConsent({ storage: throwingStorage, dataLayer: dlGrant }), true);

  // Latest update merges per field: partial ad_storage grant must not clear ad_user_data denial.
  const dlDenied = [
    toArguments('consent', 'update', { ad_storage: 'granted', ad_user_data: 'granted' }),
    toArguments('consent', 'update', { ad_storage: 'granted', ad_user_data: 'denied' }),
  ];
  assert.equal(readMarketingConsent({ storage: memoryStorage(), dataLayer: dlDenied }), false);

  const dlPartialGrant = [
    ...dlDenied,
    ['consent', 'update', { ad_storage: 'granted' }],
  ];
  assert.equal(readMarketingConsent({ storage: memoryStorage(), dataLayer: dlPartialGrant }), false);

  // Only ad_storage without ad_user_data also stays fail-closed.
  assert.equal(
    readMarketingConsent({ storage: memoryStorage(), dataLayer: [['consent', 'update', { ad_storage: 'granted' }]] }),
    false,
  );

  // Full grant across merged updates enables consent.
  const dlRegrant = [
    ...dlDenied,
    ['consent', 'update', { ad_user_data: 'granted' }],
  ];
  assert.equal(readMarketingConsent({ storage: memoryStorage(), dataLayer: dlRegrant }), true);

  // Blocked global localStorage/document getters never throw during checkout attribution lookup.
  const origLS = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const origDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
  try {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('SecurityError'); } });
    Object.defineProperty(globalThis, 'document', { configurable: true, get() { throw new Error('SecurityError'); } });
    assert.deepEqual(adAttributionForCheckout({ dataLayer: [] }), { marketing_consent: false });
  } finally {
    if (origLS) Object.defineProperty(globalThis, 'localStorage', origLS);
    else delete globalThis.localStorage;
    if (origDoc) Object.defineProperty(globalThis, 'document', origDoc);
    else delete globalThis.document;
  }

  // Explicit stored false overrides a dataLayer grant.
  assert.equal(
    readMarketingConsent({ storage: memoryStorage({ [MARKETING_CONSENT_STORAGE_KEY]: 'false' }), dataLayer: dlGrant }),
    false,
  );
});

test('adAttributionForCheckout enforces consent and emits only canonical Coordinator keys', () => {
  const ALLOWED_KEYS = new Set([
    'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term',
    'gclid', 'wbraid', 'gbraid', 'fbclid', 'rdt_cid', 'twclid',
    'fbp', 'fbc', 'landing_path', 'clicked_at_ms', 'marketing_consent',
  ]);
  const t1 = 1_700_000_000_000;
  const storage = memoryStorage();
  const doc = fakeDoc('_fbp=fb.1.1700000000.12345; _fbc=fb.1.1700000000.fbclick99');

  captureAdAttribution({
    search: '?utm_source=google&utm_medium=cpc&utm_campaign=unl&utm_content=ad1&utm_term=ai&gclid=g123&wbraid=w1&gbraid=gb1&fbclid=fb1&rdt_cid=r1&twclid=t1',
    pathname: '/unlimited/',
    nowMs: t1,
    storage,
    doc,
    isHTTPS: true,
  });

  // Unset consent: fail closed, explicit marketing_consent: false, zero tracking fields.
  assert.deepEqual(
    adAttributionForCheckout({ storage, cookieStr: doc.cookie, dataLayer: [], nowMs: t1 + 1000 }),
    { marketing_consent: false },
  );

  // Explicitly denied consent: same minimal withdrawal payload.
  storage.setItem(MARKETING_CONSENT_STORAGE_KEY, 'false');
  assert.deepEqual(
    adAttributionForCheckout({ storage, cookieStr: doc.cookie, dataLayer: [], nowMs: t1 + 1000 }),
    { marketing_consent: false },
  );

  // Granted consent: sends stored fields with canonical fbp/fbc (never _fbp/_fbc).
  storage.setItem(MARKETING_CONSENT_STORAGE_KEY, 'true');
  const payload = adAttributionForCheckout({ storage, cookieStr: doc.cookie, dataLayer: [], nowMs: t1 + 1000 });
  assert.equal(payload.marketing_consent, true);
  assert.equal(payload.gclid, 'g123');
  assert.equal(payload.wbraid, 'w1');
  assert.equal(payload.gbraid, 'gb1');
  assert.equal(payload.utm_source, 'google');
  assert.equal(payload.fbp, 'fb.1.1700000000.12345');
  assert.equal(payload.fbc, `fb.1.${t1}.fb1`);
  assert.equal('_fbp' in payload, false);
  assert.equal('_fbc' in payload, false);
  assert.equal(payload.landing_path, '/unlimited/');
  assert.equal(payload.clicked_at_ms, t1);
  for (const key of Object.keys(payload)) {
    assert.ok(ALLOWED_KEYS.has(key), `unexpected checkout attribution key: ${key}`);
  }

  // Granted consent with no stored UTM record still picks up live _fbp/_fbc cookies.
  const emptyStorage = memoryStorage({ [MARKETING_CONSENT_STORAGE_KEY]: 'granted' });
  const cookieOnly = adAttributionForCheckout({
    storage: emptyStorage,
    cookieStr: '_fbp=fb.1.1700000000.live; _fbc=fb.1.1700000000.liveclick',
    dataLayer: [],
    nowMs: t1 + 1000,
  });
  assert.deepEqual(cookieOnly, {
    marketing_consent: true,
    fbp: 'fb.1.1700000000.live',
    fbc: 'fb.1.1700000000.liveclick',
  });
});

test('dataLayer helpers emit spec events, reset ecommerce, dedupe purchases, block page_view, and exclude PII', () => {
  const win = { dataLayer: [] };
  const storage = memoryStorage();

  // Blocks page_view
  assert.equal(track('page_view', { path: '/' }, { win }), false);
  assert.equal(win.dataLayer.length, 0);

  // sign_up & login
  assert.equal(trackAuthComplete({ method: 'github', isNewAccount: true }, { win }), true);
  assert.equal(trackAuthComplete({ method: 'wallet', isNewAccount: false }, { win }), true);
  assert.deepEqual(win.dataLayer[0], { event: 'sign_up', method: 'github' });
  assert.deepEqual(win.dataLayer[1], { event: 'login', method: 'wallet' });

  // begin_checkout resets ecommerce and matches exact GTM spec schema
  const trialItem = unlimitedItemForMode('trial', 1);
  assert.deepEqual(trialItem, {
    item_id: 'unlimited_trial',
    item_name: 'Unlimited Plan - 1-day trial',
    item_category: 'unlimited',
    price: 1,
    quantity: 1,
  });
  const monthlyItem = unlimitedItemForMode('monthly', 2);
  assert.deepEqual(monthlyItem, {
    item_id: 'unlimited_monthly',
    item_name: 'Unlimited Plan - monthly',
    item_category: 'unlimited',
    price: 29,
    quantity: 2,
  });
  const annualItem = unlimitedItemForMode('annual', 1);
  assert.deepEqual(annualItem, {
    item_id: 'unlimited_annual',
    item_name: 'Unlimited Plan - annual',
    item_category: 'unlimited',
    price: 290,
    quantity: 1,
  });

  trackBeginCheckout({
    items: [trialItem],
    value: 1,
    paymentType: 'card',
  }, { win });
  assert.deepEqual(win.dataLayer[2], { ecommerce: null });
  assert.deepEqual(win.dataLayer[3], {
    event: 'begin_checkout',
    payment_type: 'card',
    ecommerce: {
      currency: 'USD',
      value: 1,
      items: [trialItem],
    },
  });
  assert.equal('billing_cycle' in win.dataLayer[3], false);
  assert.equal('is_trial' in win.dataLayer[3], false);
  assert.equal('coupon' in win.dataLayer[3].ecommerce, false);

  // Coupon included only when set
  trackBeginCheckout({
    items: [annualItem],
    value: 260,
    paymentType: 'card',
    coupon: 'WELCOME',
  }, { win });
  assert.equal(win.dataLayer[5].ecommerce.coupon, 'WELCOME');

  // Pending Stripe purchase -> saved_at ISO string -> consume once -> deduped on replay
  savePendingPurchase({
    transactionId: 'cs_test_123',
    items: [trialItem],
    value: 1,
    paymentType: 'card',
    coupon: 'WELCOME',
  }, { storage, nowMs: 1_700_000_000_000 });
  const savedPending = JSON.parse(storage.getItem(DL_PENDING_PURCHASE_KEY));
  assert.equal(savedPending.saved_at, '2023-11-14T22:13:20.000Z');
  assert.equal(savedPending.payment_type, 'card');
  assert.equal(savedPending.coupon, 'WELCOME');
  assert.equal(consumePendingPurchaseAndTrack({ storage, win, nowMs: 1_700_000_060_000 }), true);
  assert.equal(storage.getItem(DL_PENDING_PURCHASE_KEY), null);
  assert.deepEqual(win.dataLayer[6], { ecommerce: null });
  assert.deepEqual(win.dataLayer[7], {
    event: 'purchase',
    payment_type: 'card',
    ecommerce: {
      transaction_id: 'cs_test_123',
      currency: 'USD',
      value: 1,
      coupon: 'WELCOME',
      items: [trialItem],
    },
  });
  assert.equal('billing_cycle' in win.dataLayer[7], false);
  assert.equal('is_trial' in win.dataLayer[7], false);

  // Replaying same cs_test_123 is deduped
  savePendingPurchase({ transactionId: 'cs_test_123', items: [trialItem], value: 1 }, { storage });
  assert.equal(consumePendingPurchaseAndTrack({ storage, win }), false);

  // Cancel clears pending purchase
  savePendingPurchase({ transactionId: 'cs_cancel_1', itemId: 'balance_topup', value: 10 }, { storage });
  clearPendingPurchase({ storage });
  assert.equal(storage.getItem(DL_PENDING_PURCHASE_KEY), null);

  // Direct crypto purchase uses intentId, exact item_category/item_name, payment_type, and dedupes
  assert.equal(trackDirectPurchase({ transactionId: 'intent_42', value: 25, paymentType: 'base_usdc' }, { storage, win }), true);
  assert.equal(trackDirectPurchase({ transactionId: 'intent_42', value: 25, paymentType: 'base_usdc' }, { storage, win }), false);
  assert.deepEqual(win.dataLayer[win.dataLayer.length - 1], {
    event: 'purchase',
    payment_type: 'base_usdc',
    ecommerce: {
      transaction_id: 'intent_42',
      currency: 'USD',
      value: 25,
      items: [{
        item_id: 'balance_topup',
        item_name: 'Balance top-up',
        item_category: 'balance',
        price: 25,
        quantity: 1,
      }],
    },
  });
  assert.equal(trackDirectPurchase({ transactionId: 'intent_99', value: 15, paymentType: 'tron_usdt' }, { storage, win }), true);
  assert.equal(win.dataLayer[win.dataLayer.length - 1].payment_type, 'tron_usdt');
  const trackedIds = JSON.parse(storage.getItem(DL_PURCHASES_KEY));
  assert.deepEqual(trackedIds, ['cs_test_123', 'intent_42', 'intent_99']);

  // plan_activated includes plan_price + currency only when > 0, omits BOTH otherwise
  assert.equal(trackPlanActivated({ planId: 'unlimited', paymentType: 'balance', planPrice: 29 }, { win }), true);
  assert.deepEqual(win.dataLayer[win.dataLayer.length - 1], {
    event: 'plan_activated',
    plan_id: 'unlimited',
    payment_type: 'balance',
    plan_price: 29,
    currency: 'USD',
  });
  assert.equal(trackPlanActivated({ planId: 'starter', paymentType: 'balance', planPrice: 0 }, { win }), true);
  assert.deepEqual(win.dataLayer[win.dataLayer.length - 1], {
    event: 'plan_activated',
    plan_id: 'starter',
    payment_type: 'balance',
  });
  assert.equal('plan_price' in win.dataLayer[win.dataLayer.length - 1], false);
  assert.equal('currency' in win.dataLayer[win.dataLayer.length - 1], false);
});

test('purchase tracking preserves pending/dedupe state on failed push, enforces 24h TTL, and rejects tx hashes', () => {
  const storage = memoryStorage();
  const win = { dataLayer: [] };
  const t0 = 1_700_000_000_000;

  // Failed track (no window) leaves pending purchase intact and un-deduped.
  savePendingPurchase({ transactionId: 'cs_retry_1', itemId: 'balance_topup', value: 10 }, { storage, nowMs: t0 });
  assert.equal(consumePendingPurchaseAndTrack({ storage, win: null, nowMs: t0 + 1000 }), false);
  assert.ok(storage.getItem(DL_PENDING_PURCHASE_KEY), 'pending purchase must stay until track succeeds');
  assert.equal(storage.getItem(DL_PURCHASES_KEY), null, 'dedupe set must not record failed push');

  // Subsequent successful call pushes, clears pending, and records dedupe ID.
  assert.equal(consumePendingPurchaseAndTrack({ storage, win, nowMs: t0 + 2000 }), true);
  assert.equal(storage.getItem(DL_PENDING_PURCHASE_KEY), null);
  assert.deepEqual(JSON.parse(storage.getItem(DL_PURCHASES_KEY)), ['cs_retry_1']);

  // Expired pending purchase (>24h) is cleared without emitting purchase.
  savePendingPurchase({ transactionId: 'cs_stale_1', itemId: 'balance_topup', value: 10 }, { storage, nowMs: t0 });
  const lenBefore = win.dataLayer.length;
  assert.equal(consumePendingPurchaseAndTrack({ storage, win, nowMs: t0 + 25 * 60 * 60 * 1000 }), false);
  assert.equal(storage.getItem(DL_PENDING_PURCHASE_KEY), null);
  assert.equal(win.dataLayer.length, lenBefore);

  // Direct purchase rejects EVM 0x hashes/addresses and 64-hex Tron tx hashes.
  assert.equal(trackDirectPurchase({ transactionId: '0x' + 'a'.repeat(64), value: 10, paymentType: 'base_usdc' }, { storage, win }), false);
  assert.equal(trackDirectPurchase({ transactionId: '0x' + 'b'.repeat(40), value: 10, paymentType: 'base_usdc' }, { storage, win }), false);
  assert.equal(trackDirectPurchase({ transactionId: 'c'.repeat(64), value: 10, paymentType: 'tron_usdt' }, { storage, win }), false);
  assert.equal(trackDirectPurchase({ transactionId: 'intent_safe_1', value: 10, paymentType: 'base_usdc' }, { storage, win: null }), false);
  assert.equal(trackDirectPurchase({ transactionId: 'intent_safe_1', value: 10, paymentType: 'base_usdc' }, { storage, win }), true);
});

test('every page that hides the cookie icon keeps a link that reopens cookie settings', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const pages = execFileSync('git', ['ls-files', '*.html'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean);
  let checked = 0;
  for (const page of pages) {
    const html = readFileSync(join(root, page), 'utf8');
    const out = injectGtmSnippets(html, page);
    // Pages without GTM have no banner; redirect stubs leave at once.
    if (out === html || /http-equiv="refresh"/i.test(html)) continue;
    assert.ok(out.includes('href="#cookie-settings"'), `${page} has no Cookie settings link`);
    checked += 1;
  }
  assert.ok(checked > 20, `only ${checked} pages checked`);
});

test('readMarketingConsent and adAttributionForCheckout apply region defaults matching <head> and /privacy/', () => {
  resetConsentRegionCache();
  const empty = memoryStorage();
  const t1 = 1_700_000_000_000;
  const doc = fakeDoc('');
  const gpcOn = { globalPrivacyControl: true, doNotTrack: '0' };
  const dntOn = { globalPrivacyControl: false, doNotTrack: '1' };
  const noOptOut = { globalPrivacyControl: false, doNotTrack: '0' };
  const throwingNav = {};
  Object.defineProperty(throwingNav, 'globalPrivacyControl', { get() { throw new Error('blocked'); } });

  // Opt-in region (EEA/UK/CH) or unknown/uncached region stays fail-closed.
  assert.equal(readMarketingConsent({ storage: empty, dataLayer: [], navigatorObj: noOptOut, optInRequired: true }), false);
  assert.equal(readMarketingConsent({ storage: empty, dataLayer: [], navigatorObj: noOptOut }), false);

  // Opt-out region (US/SG/IN) grants by default when no choice and no GPC/DNT.
  assert.equal(readMarketingConsent({ storage: empty, dataLayer: [], navigatorObj: noOptOut, optInRequired: false }), true);
  assert.equal(readMarketingConsent({ storage: empty, dataLayer: [], navigatorObj: gpcOn, optInRequired: false }), false);
  assert.equal(readMarketingConsent({ storage: empty, dataLayer: [], navigatorObj: dntOn, optInRequired: false }), false);
  assert.equal(readMarketingConsent({ storage: empty, dataLayer: [], navigatorObj: throwingNav, optInRequired: false }), false);

  // Explicit banner choice always overrides region default and GPC/DNT.
  const explicitGrant = memoryStorage({ [MARKETING_CONSENT_STORAGE_KEY]: 'true' });
  assert.equal(readMarketingConsent({ storage: explicitGrant, dataLayer: [], navigatorObj: gpcOn, optInRequired: false }), true);
  assert.equal(readMarketingConsent({ storage: explicitGrant, dataLayer: [], navigatorObj: dntOn, optInRequired: true }), true);
  const explicitDeny = memoryStorage({ [MARKETING_CONSENT_STORAGE_KEY]: 'false' });
  assert.equal(readMarketingConsent({ storage: explicitDeny, dataLayer: [], navigatorObj: noOptOut, optInRequired: false }), false);

  // Explicit dataLayer denial overrides opt-out region default.
  const dlDeny = [toArguments('consent', 'update', { ad_storage: 'granted', ad_user_data: 'denied' })];
  assert.equal(readMarketingConsent({ storage: empty, dataLayer: dlDeny, navigatorObj: noOptOut, optInRequired: false }), false);

  // Checkout attribution captures gclid in opt-out regions without banner click,
  // and suppresses it in opt-in regions or when GPC/DNT is set.
  captureAdAttribution({
    search: '?utm_source=google&gclid=g_us_123',
    pathname: '/unlimited/',
    nowMs: t1,
    storage: empty,
    doc,
    isHTTPS: true,
  });
  const usPayload = adAttributionForCheckout({
    storage: empty,
    cookieStr: doc.cookie,
    dataLayer: [],
    navigatorObj: noOptOut,
    optInRequired: false,
    nowMs: t1 + 1000,
  });
  assert.equal(usPayload.marketing_consent, true);
  assert.equal(usPayload.gclid, 'g_us_123');
  assert.deepEqual(
    adAttributionForCheckout({ storage: empty, cookieStr: doc.cookie, dataLayer: [], navigatorObj: noOptOut, optInRequired: true, nowMs: t1 + 1000 }),
    { marketing_consent: false },
  );
  assert.deepEqual(
    adAttributionForCheckout({ storage: empty, cookieStr: doc.cookie, dataLayer: [], navigatorObj: gpcOn, optInRequired: false, nowMs: t1 + 1000 }),
    { marketing_consent: false },
  );
});

test('prefetchConsentRegion and ensureMarketingConsentRegion cache valid values and fail closed without poisoning cache', async () => {
  resetConsentRegionCache();
  let calls = 0;

  // Skips fetch when explicit stored consent already exists (returns null before any fetch).
  const stored = memoryStorage({ [MARKETING_CONSENT_STORAGE_KEY]: 'true' });
  const skipped = await prefetchConsentRegion({
    storage: stored,
    fetchFn: async () => { calls += 1; return { ok: true, json: async () => ({ opt_in_required: false }) }; },
  });
  assert.equal(skipped, null);
  assert.equal(calls, 0);

  // HTTP 500, network error, and malformed JSON fail closed without caching.
  const empty = memoryStorage();
  assert.equal(await ensureMarketingConsentRegion({
    storage: empty,
    fetchFn: async () => { calls += 1; return { ok: false, status: 500, json: async () => ({ opt_in_required: false }) }; },
  }), true);
  assert.equal(await ensureMarketingConsentRegion({
    storage: empty,
    fetchFn: async () => { calls += 1; throw new Error('offline'); },
  }), true);
  assert.equal(await ensureMarketingConsentRegion({
    storage: empty,
    fetchFn: async () => { calls += 1; return { ok: true, json: async () => ({ opt_in_required: 'no' }) }; },
  }), true);
  assert.equal(calls, 3);
  assert.equal(readMarketingConsent({ storage: empty, dataLayer: [], navigatorObj: { globalPrivacyControl: false, doNotTrack: '0' } }), false);

  // Timeout aborts and fails closed without poisoning cache.
  assert.equal(await ensureMarketingConsentRegion({
    storage: empty,
    timeoutMs: 15,
    fetchFn: (_url, opts) => new Promise((_resolve, reject) => {
      opts.signal.addEventListener('abort', () => reject(new Error('aborted')));
    }),
  }), true);

  // Valid response caches opt_in_required: false and avoids duplicate fetches.
  let okCalls = 0;
  const fetchOk = async (url, opts) => {
    okCalls += 1;
    assert.equal(url, CONSENT_REGION_ENDPOINT);
    assert.equal(opts.cache, 'no-store');
    return { ok: true, json: async () => ({ opt_in_required: false }) };
  };
  assert.equal(await prefetchConsentRegion({ storage: empty, fetchFn: fetchOk }), false);
  assert.equal(await ensureMarketingConsentRegion({ storage: empty, fetchFn: fetchOk }), false);
  assert.equal(okCalls, 1);
  assert.equal(readMarketingConsent({ storage: empty, dataLayer: [], navigatorObj: { globalPrivacyControl: false, doNotTrack: '0' } }), true);
  resetConsentRegionCache();
});

test('api/consent-region classifies EEA/UK/CH and unknown countries as opt-in and sets no-store headers', async () => {
  assert.equal(consentRegionConfig.runtime, 'edge');
  assert.strictEqual(apiRegions, EEA_UK_CH_REGIONS);

  const callApi = async (method, countryHeader) => {
    const reqHeaders = new Headers();
    if (countryHeader !== undefined) {
      reqHeaders.set('x-vercel-ip-country', countryHeader);
    }
    const req = new Request('https://malibu.tech/api/consent-region', {
      method,
      headers: reqHeaders,
    });
    const res = await consentRegionHandler(req);
    const body = await res.text();
    const headers = Object.fromEntries(res.headers.entries());
    return { statusCode: res.status, headers, body };
  };

  for (const cc of ['US', 'us', 'SG', 'IN', 'CA', 'AU']) {
    const r = await callApi('GET', cc);
    assert.equal(r.statusCode, 200);
    assert.deepEqual(JSON.parse(r.body), { opt_in_required: false }, `expected false for ${cc}`);
    assert.equal(r.headers['cache-control'], 'private, no-store');
    assert.equal(r.headers['vercel-cdn-cache-control'], 'no-store');
    assert.equal(r.headers.vary, 'x-vercel-ip-country');
  }

  for (const cc of EEA_UK_CH_REGIONS) {
    const r = await callApi('GET', cc);
    assert.equal(r.statusCode, 200);
    assert.deepEqual(JSON.parse(r.body), { opt_in_required: true }, `expected true for ${cc}`);
  }

  for (const cc of [undefined, '', 'XX', 'T1', 'USA', '12', 'DE, US']) {
    const r = await callApi('GET', cc);
    assert.equal(r.statusCode, 200);
    assert.deepEqual(JSON.parse(r.body), { opt_in_required: true }, `expected fail-closed true for ${String(cc)}`);
  }

  assert.equal(isOptInRequiredForCountry(['DE', 'US']), true);

  const headRes = await callApi('HEAD', 'US');
  assert.equal(headRes.statusCode, 200);
  assert.equal(headRes.body, '');

  const postRes = await callApi('POST', 'US');
  assert.equal(postRes.statusCode, 405);
  assert.equal(postRes.headers.allow, 'GET, HEAD');
});

function runInlineScrubber(scriptCode, { href, storage, state = { kept: true } }) {
  const url = new URL(href);
  const replaced = [];
  const locationObj = {
    pathname: url.pathname,
    search: url.search,
    hash: url.hash,
  };
  const historyObj = {
    state,
    replaceState(s, _title, nextUrl) {
      replaced.push({ state: s, url: nextUrl });
      const updated = new URL(nextUrl, url.origin);
      locationObj.pathname = updated.pathname;
      locationObj.search = updated.search;
      locationObj.hash = updated.hash;
    },
  };
  const fn = new Function('location', 'history', 'sessionStorage', 'URLSearchParams', 'Date', scriptCode);
  fn(locationObj, historyObj, storage, URLSearchParams, Date);
  return { replaced, location: locationObj };
}

test('console pre-GTM scrubber injects only on console/index.html strictly before gtm.js and is idempotent', () => {
  const baseHtml = '<!doctype html><html><head><title>Console</title></head><body><h1>Hi</h1></body></html>';
  const consoleOut = injectGtmSnippets(baseHtml, '/console/index.html');
  const scrubIdx = consoleOut.indexOf('Scrub private Console params before GTM loads');
  const gtmIdx = consoleOut.indexOf('https://www.googletagmanager.com/gtm.js');
  assert.ok(scrubIdx > 0, 'scrubber must be injected on console/index.html');
  assert.ok(gtmIdx > scrubIdx, 'scrubber must run strictly before gtm.js');
  assert.equal(injectGtmSnippets(consoleOut, '/console/index.html'), consoleOut, 'console injection must be idempotent');

  for (const other of ['/index.html', '/unlimited/index.html', '/plans/index.html', '/privacy/index.html']) {
    const out = injectGtmSnippets(baseHtml, other);
    assert.equal(out.includes('Scrub private Console params before GTM loads'), false, `scrubber must not be injected on ${other}`);
  }
});

test('console pre-GTM scrubber moves private params to sessionStorage and keeps benign params', () => {
  const baseHtml = '<!doctype html><html><head><title>Console</title></head><body></body></html>';
  const consoleOut = injectGtmSnippets(baseHtml, 'console/index.html');
  const match = consoleOut.match(/<!-- Scrub private Console params before GTM loads -->\s*<script>([\s\S]*?)<\/script>/);
  assert.ok(match, 'expected inline scrubber script');
  const scriptCode = match[1];

  // Strips q, thread, ticket from query and thread/ticket from hash, preserves benign params.
  const store1 = memoryStorage();
  const res1 = runInlineScrubber(scriptCode, {
    href: 'https://malibu.tech/console/?q=hello%20world&thread=thread_abc&ticket=tkt_123&model=deepseek-v4.1-flash&plan=starter&mode=trial&billing=monthly&payment=card&seats=1&go=1&checkout=1&utm_source=google&gclid=g1&wbraid=w1&gbraid=gb1&fbclid=fb1&rdt_cid=r1&twclid=t1&ref=friend&partner=p1&promo=SAVE&src=nav#foo=bar&thread=thread_hash&ticket=tkt_hash',
    storage: store1,
  });
  assert.equal(res1.replaced.length, 1);
  assert.deepEqual(res1.replaced[0].state, { kept: true });
  const rawPending = store1.getItem(PENDING_CHAT_KEY);
  const parsedPending = normalizePendingChat(rawPending);
  assert.ok(parsedPending, 'scrubber pending_chat payload must satisfy normalizePendingChat()');
  assert.equal(parsedPending.prompt, 'hello world');
  assert.equal(parsedPending.model, 'deepseek-v4.1-flash');
  assert.ok(Number.isFinite(parsedPending.ts) && parsedPending.ts > 0);
  assert.equal(store1.getItem('malibu.console.active_thread'), 'thread_abc');
  assert.equal(store1.getItem('malibu.console.pending_ticket'), 'tkt_123');
  assert.equal(res1.location.search.includes('q='), false);
  assert.equal(res1.location.search.includes('thread='), false);
  assert.equal(res1.location.search.includes('ticket='), false);
  assert.equal(res1.location.hash, '#foo=bar');
  const outParams = new URLSearchParams(res1.location.search);
  assert.equal(outParams.get('view'), 'tickets');
  for (const [k, v] of Object.entries({
    model: 'deepseek-v4.1-flash',
    plan: 'starter',
    mode: 'trial',
    billing: 'monthly',
    payment: 'card',
    seats: '1',
    go: '1',
    checkout: '1',
    utm_source: 'google',
    gclid: 'g1',
    wbraid: 'w1',
    gbraid: 'gb1',
    fbclid: 'fb1',
    rdt_cid: 'r1',
    twclid: 't1',
    ref: 'friend',
    partner: 'p1',
    promo: 'SAVE',
    src: 'nav',
  })) {
    assert.equal(outParams.get(k), v, `expected benign param ${k} preserved`);
  }

  // Does not clobber a fresher valid pending_chat record.
  const existingRecord = JSON.stringify({ model: 'glm-5.3-flash-uncensored', prompt: 'existing prompt', ts: Date.now() });
  const store2 = memoryStorage({ 'malibu.console.pending_chat': existingRecord });
  const res2 = runInlineScrubber(scriptCode, {
    href: 'https://malibu.tech/console/?q=older%20url%20prompt',
    storage: store2,
  });
  assert.equal(store2.getItem('malibu.console.pending_chat'), existingRecord);
  assert.equal(res2.location.search, '?view=chat');

  // Hash-only ticket sets view=tickets and scrubs hash; preserves plain anchor hash.
  const store3 = memoryStorage();
  const res3 = runInlineScrubber(scriptCode, {
    href: 'https://malibu.tech/console/#ticket=tkt_hash_99',
    storage: store3,
  });
  assert.equal(store3.getItem('malibu.console.pending_ticket'), 'tkt_hash_99');
  assert.equal(res3.location.search, '?view=tickets');
  assert.equal(res3.location.hash, '');

  // Throwing sessionStorage still scrubs URL before GTM loads.
  const throwingStorage = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
  };
  const res4 = runInlineScrubber(scriptCode, {
    href: 'https://malibu.tech/console/?q=secret&thread=th_1&ticket=tkt_1#thread=th_2&ticket=tkt_2',
    storage: throwingStorage,
  });
  assert.equal(res4.location.search.includes('q='), false);
  assert.equal(res4.location.search.includes('thread='), false);
  assert.equal(res4.location.search.includes('ticket='), false);
  assert.equal(res4.location.hash, '');

  // Benign URLs are untouched (no replaceState call).
  const res5 = runInlineScrubber(scriptCode, {
    href: 'https://malibu.tech/console/?view=balance&plan=starter#section1',
    storage: memoryStorage(),
  });
  assert.equal(res5.replaced.length, 0);
});

test('console sources no longer read or write q, thread, or ticket in the query string', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const indexHtml = readFileSync(join(root, 'console/index.html'), 'utf8');
  const workspaceJs = readFileSync(join(root, 'console/workspace.js'), 'utf8');
  const ticketsJs = readFileSync(join(root, 'console/views/tickets.js'), 'utf8');

  for (const [name, src] of [
    ['console/index.html', indexHtml],
    ['console/workspace.js', workspaceJs],
    ['console/views/tickets.js', ticketsJs],
  ]) {
    assert.doesNotMatch(src, /params\.(?:get|set|has)\('(?:q|thread|ticket)'\)/, `${name} must not read/write q/thread/ticket in query params`);
    assert.doesNotMatch(src, /URLSearchParams\([^)]*\)\.get\('(?:q|thread|ticket)'\)/, `${name} must not read q/thread/ticket via URLSearchParams`);
    assert.doesNotMatch(src, /\?(?:q|thread|ticket)=/, `${name} must not construct ?q=/?thread=/?ticket= URLs`);
  }

  assert.match(indexHtml, /malibu\.console\.active_thread/);
  assert.match(indexHtml, /malibu\.console\.pending_ticket/);
  assert.match(indexHtml, /const pending = takePendingChat\(\)/);
  assert.match(indexHtml, /restorePendingChat\(\)/);
  assert.match(indexHtml, /initialPendingChat\?\.prompt/);
  assert.match(indexHtml, /sessionStorage\.removeItem\('malibu\.console\.active_thread'\)/);
  assert.match(indexHtml, /loadThread\(threadParam,\s*\{\s*persist:\s*false\s*\}\)/);
  assert.match(ticketsJs, /malibu\.console\.pending_ticket/);

  for (const stub of ['console/tickets/index.html', 'console/support/index.html']) {
    const html = readFileSync(join(root, stub), 'utf8');
    assert.match(html, /malibu\.console\.pending_ticket/);
    assert.match(html, /params\.delete\('ticket'\)/);
  }
});
