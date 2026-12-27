import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  REFERRAL_STORAGE_KEY,
  captureFirstTouchReferral,
  readStoredReferral,
  referralCodeForCheckout,
} from '../src/referral-attribution.mjs';
import {
  appendAttributionToBalanceHref,
  buildPlanCheckoutHref,
} from '../src/plans-page.mjs';
import { resolveCheckoutHref } from '../src/unlimited-config.mjs';

function memStorage(initial = {}) {
  const s = { ...initial };
  return {
    getItem: (k) => (k in s ? s[k] : null),
    setItem: (k, v) => { s[k] = String(v); },
    removeItem: (k) => { delete s[k]; },
  };
}

const NOW = Date.parse('2026-12-19T12:00:00Z');

test('fresh first-touch referral is sent on Unlimited checkout', () => {
  const storage = memStorage({
    [REFERRAL_STORAGE_KEY]: JSON.stringify({ code: 'bot-builder', firstClickAt: '2026-12-10T00:00:00Z', landingPath: '/unlimited/' }),
  });
  assert.equal(referralCodeForCheckout({ storage, cookieStr: '', nowMs: NOW }), 'bot-builder');
});

test('expired or missing referral sends nothing', () => {
  const old = memStorage({
    [REFERRAL_STORAGE_KEY]: JSON.stringify({ code: 'bot-builder', firstClickAt: '2026-08-01T00:00:00Z' }),
  });
  assert.equal(referralCodeForCheckout({ storage: old, cookieStr: '', nowMs: NOW }), '');
  assert.equal(referralCodeForCheckout({ storage: memStorage(), cookieStr: '', nowMs: NOW }), '');
});

test('referral from the cookie is used when storage is empty', () => {
  const cookieStr = `malibu_ref=${encodeURIComponent('bot-builder|2026-12-18T00:00:00Z')}`;
  assert.equal(referralCodeForCheckout({ storage: memStorage(), cookieStr, nowMs: NOW }), 'bot-builder');
});

test('invalid stored code is never sent', () => {
  const storage = memStorage({
    [REFERRAL_STORAGE_KEY]: JSON.stringify({ code: 'Bad Code!', firstClickAt: '2026-12-18T00:00:00Z' }),
  });
  assert.equal(referralCodeForCheckout({ storage, cookieStr: '', nowMs: NOW }), '');
});

test('Console Unlimited checkout passes referral_code from the first-touch referral', () => {
  const api = readFileSync(new URL('../console/api.js', import.meta.url), 'utf8');
  const fn = api.slice(api.indexOf('export function createUnlimitedCheckout'), api.indexOf('export function cancelUnlimitedSubscription'));
  assert.match(fn, /const referralCode = referralCodeForCheckout\(\);/);
  assert.match(fn, /\.\.\.\(referralCode \? \{ referral_code: referralCode \} : \{\}\)/);
});

test('Console Unlimited checkout forwards ad attribution and consent under the attribution key', () => {
  const api = readFileSync(new URL('../console/api.js', import.meta.url), 'utf8');
  const fn = api.slice(api.indexOf('export function createUnlimitedCheckout'), api.indexOf('export function cancelUnlimitedSubscription'));
  const ensureIdx = fn.indexOf('ensureMarketingConsentRegion()');
  const attrIdx = fn.indexOf('const attribution = adAttributionForCheckout();');
  assert.ok(ensureIdx >= 0 && attrIdx > ensureIdx, 'createUnlimitedCheckout must await ensureMarketingConsentRegion() before reading attribution');
  assert.match(fn, /const attribution = adAttributionForCheckout\(\);/);
  assert.match(fn, /\.\.\.\(attribution \? \{ attribution \} : \{\}\)/);
});

test('console/index.html captures first-touch referral before checking signed-in auth mode', () => {
  const html = readFileSync(new URL('../console/index.html', import.meta.url), 'utf8');
  const captureIdx = html.indexOf('captureFirstTouchReferral();');
  const refreshBadgeIdx = html.indexOf('function refreshAuthBadge()');
  const syncIdx = html.indexOf('syncStoredReferralIfNeeded();');
  assert.ok(captureIdx > 0, 'console/index.html must call captureFirstTouchReferral() on load');
  assert.ok(refreshBadgeIdx > captureIdx, 'captureFirstTouchReferral() must run before refreshAuthBadge()');
  assert.ok(syncIdx > refreshBadgeIdx, 'syncStoredReferralIfNeeded() must remain in the signed-in branch');
});

test('signed-out arrival on /console/?view=balance&ref=PARTNER1 captures ref and preserves ref/partner/promo across sign-in', async () => {
  const storage = memStorage();
  const doc = { cookie: '' };
  const search = '?view=balance&ref=PARTNER1&partner=Acme.Co&promo=LAUNCH-20';
  const saved = captureFirstTouchReferral({
    search,
    pathname: '/console/',
    nowMs: NOW,
    storage,
    doc,
    fetchFn: null,
  });
  assert.equal(saved?.code, 'partner1');

  const authSrc = readFileSync(new URL('../console/auth.js', import.meta.url), 'utf8');
  const { extractPreservedReturnQuery } = await import(
    `data:text/javascript,${encodeURIComponent(authSrc)}`
  );
  const preserved = new URLSearchParams(extractPreservedReturnQuery(search));
  assert.equal(preserved.get('view'), 'balance');
  assert.equal(preserved.get('ref'), 'partner1');
  assert.equal(preserved.get('partner'), 'acme.co');
  assert.equal(preserved.get('promo'), 'launch-20');

  const stored = readStoredReferral({ storage, cookieStr: doc.cookie, nowMs: NOW });
  assert.equal(stored?.code, 'partner1');
});

test('signed-out arrival on /console/?view=connect preserves code, ref, and intent across sign-in', async () => {
  const storage = memStorage();
  const doc = { cookie: '' };
  const search = '?view=connect&code=BCDF-GHJK&ref=PARTNER1&intent=unlimited';
  captureFirstTouchReferral({
    search,
    pathname: '/console/',
    nowMs: NOW,
    storage,
    doc,
    fetchFn: null,
  });
  assert.equal(readStoredReferral({ storage, cookieStr: doc.cookie, nowMs: NOW })?.code, 'partner1');

  const authSrc = readFileSync(new URL('../console/auth.js', import.meta.url), 'utf8');
  const { extractPreservedReturnQuery } = await import(
    `data:text/javascript,${encodeURIComponent(authSrc)}`
  );
  const preserved = new URLSearchParams(extractPreservedReturnQuery(search));
  assert.equal(preserved.get('view'), 'connect');
  assert.equal(preserved.get('code'), 'BCDF-GHJK');
  assert.equal(preserved.get('ref'), 'partner1');
  assert.equal(preserved.get('intent'), 'unlimited');
});

test('console/auth.js rejects invalid and XSS values for ref, partner, and promo', async () => {
  const authSrc = readFileSync(new URL('../console/auth.js', import.meta.url), 'utf8');
  const { extractPreservedReturnQuery } = await import(
    `data:text/javascript,${encodeURIComponent(authSrc)}`
  );
  const badValues = [
    '<script>alert(1)</script>',
    'javascript:alert(1)',
    'foo"bar',
    '../etc/passwd',
    'has space',
    'a',
    'bad--slug',
    'bad__slug',
    'x'.repeat(60),
  ];
  for (const bad of badValues) {
    const q = new URLSearchParams({ view: 'balance', ref: bad, partner: bad, promo: bad }).toString();
    const out = new URLSearchParams(extractPreservedReturnQuery(`?${q}`));
    assert.equal(out.get('ref'), null, `ref should reject ${bad}`);
    if (bad === 'bad--slug' || bad === 'bad__slug') continue;
    assert.equal(out.get('partner'), null, `partner should reject ${bad}`);
    assert.equal(out.get('promo'), null, `promo should reject ${bad}`);
  }
  // Reserved referral slugs must also be dropped, matching src/referral-attribution.mjs.
  for (const reserved of ['admin', 'console', 'billing', 'malibu']) {
    const out = new URLSearchParams(extractPreservedReturnQuery(`?view=balance&ref=${reserved}`));
    assert.equal(out.get('ref'), null, `ref should reject reserved slug ${reserved}`);
  }
});

test('plans-page and unlimited-config forward valid ref/partner/promo without clobbering checkout params', () => {
  const href = buildPlanCheckoutHref('builder', '?ref=PARTNER1&partner=acme&promo=SAVE20&plan=max');
  const u1 = new URL(href, 'https://malibu.tech');
  assert.equal(u1.pathname, '/console/balance/');
  assert.equal(u1.searchParams.get('plan'), 'builder');
  assert.equal(u1.searchParams.get('ref'), 'partner1');
  assert.equal(u1.searchParams.get('partner'), 'acme');
  assert.equal(u1.searchParams.get('promo'), 'save20');

  const existing = appendAttributionToBalanceHref(
    '/console/balance/?plan=unlimited&mode=trial&billing=monthly&payment=card&seats=2&src=hero&go=checkout',
    '?ref=PARTNER1&partner=acme&promo=SAVE20&plan=starter&go=other',
  );
  const u2 = new URL(existing, 'https://malibu.tech');
  assert.equal(u2.searchParams.get('plan'), 'unlimited');
  assert.equal(u2.searchParams.get('mode'), 'trial');
  assert.equal(u2.searchParams.get('billing'), 'monthly');
  assert.equal(u2.searchParams.get('payment'), 'card');
  assert.equal(u2.searchParams.get('seats'), '2');
  assert.equal(u2.searchParams.get('src'), 'hero');
  assert.equal(u2.searchParams.get('go'), 'checkout');
  assert.equal(u2.searchParams.get('ref'), 'partner1');
  assert.equal(u2.searchParams.get('partner'), 'acme');
  assert.equal(u2.searchParams.get('promo'), 'save20');

  const unlHref = resolveCheckoutHref('trial', {
    src: 'hero',
    seats: 2,
    search: '?ref=PARTNER1&partner=acme&promo=SAVE20&plan=starter&go=nope',
  });
  const u3 = new URL(unlHref, 'https://malibu.tech');
  assert.equal(u3.pathname, '/console/balance/');
  assert.equal(u3.searchParams.get('plan'), 'unlimited');
  assert.equal(u3.searchParams.get('mode'), 'trial');
  assert.equal(u3.searchParams.get('go'), 'checkout');
  assert.equal(u3.searchParams.get('src'), 'hero');
  assert.equal(u3.searchParams.get('seats'), '2');
  assert.equal(u3.searchParams.get('ref'), 'partner1');
  assert.equal(u3.searchParams.get('partner'), 'acme');
  assert.equal(u3.searchParams.get('promo'), 'save20');

  const xssHref = resolveCheckoutHref('trial', {
    ref: '<script>1</script>',
    partner: 'javascript:alert(1)',
    promo: '../bad',
  });
  assert.equal(xssHref, '/console/balance/?plan=unlimited&mode=trial&go=checkout');
});
