// Every Unlimited payment comes from a signed-in Console account
// with a recoverable login (GitHub, Google, or wallet). Keyless prepaid_ and
// instant-signup acct_inst_ keys cannot start checkout; keyless PAYG stays.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  UNLIMITED_FUNNEL_CONFIG,
  resolveCheckoutHref,
  resolveUnlimitedFeatures,
} from '../src/unlimited-config.mjs';
import {
  UNLIMITED_CHECKOUT_SUCCESS_MESSAGE,
  UNLIMITED_IN_APP_BROWSER_HINT,
  formatUnlimitedSubscriptionError,
  isInAppBrowser,
  parseUnlimitedSubscription,
  renderUnlimitedOfferHtml,
  renderUnlimitedSignedOutCardHtml,
  renderUnlimitedSignedOutPanelHtml,
  renderUnlimitedSubscriptionHtml,
  unlimitedNeedsSignIn,
  unlimitedOfferNeedsSignIn,
  unlimitedSignedOutOptions,
} from '../console/views/unlimited-subscription.mjs';
import { renderSignedOutHtml } from '../console/views/balance-helpers.mjs';

const ROOT = process.cwd();
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const ALL_ON = Object.freeze({
  cardSubscriptionEnabled: true,
  trialEnabled: true,
  annualEnabled: true,
  cryptoPayEnabled: true,
});

test('signed-out Unlimited panels offer only Sign in, never a keyless key', () => {
  const panels = [];
  for (const kind of ['trial', 'monthly', 'annual']) {
    panels.push(renderUnlimitedSignedOutPanelHtml({ kind, seats: 2 }));
    panels.push(renderUnlimitedSignedOutPanelHtml({ kind, inAppBrowser: true }));
  }
  for (const search of ['?plan=unlimited', '?plan=unlimited&mode=trial&go=checkout', '?plan=unlimited&billing=annual&seats=3&go=checkout']) {
    const opts = unlimitedSignedOutOptions(ALL_ON, search);
    panels.push(renderSignedOutHtml('unlimited', undefined, opts));
  }
  // Card subscriptions off: the legacy 30-day Unlimited panel.
  panels.push(renderSignedOutHtml('unlimited'));
  panels.push(renderUnlimitedSignedOutCardHtml());
  for (const html of panels) {
    assert.match(html, /data-account/);
    assert.doesNotMatch(html, /data-prepaid/);
    assert.doesNotMatch(html, /keyless/i);
  }
});

test('no signed-out path reaches checkout.stripe.com', () => {
  // Signed-out markup has no checkout trigger and no Stripe link.
  for (const kind of ['trial', 'monthly', 'annual']) {
    const html = renderUnlimitedSignedOutPanelHtml({ kind });
    assert.doesNotMatch(html, /checkout\.stripe\.com|data-unl-checkout|data-pass-subscribe/);
  }
  const general = renderSignedOutHtml('', undefined, unlimitedSignedOutOptions(ALL_ON, ''));
  assert.doesNotMatch(general, /checkout\.stripe\.com|data-unl-checkout/);

  // The signed-out branch of the Plans & Billing view only opens sign-in (or
  // the keyless PAYG key, which then lands in the signed-in view).
  const bal = read('console/views/balance.js');
  const start = bal.indexOf('  if (!signedIn) {');
  const end = bal.indexOf('\n  }\n', start);
  assert.ok(start > 0 && end > start, 'signed-out branch found');
  const branch = bal.slice(start, end);
  assert.doesNotMatch(branch, /createUnlimitedCheckout|location\.assign|checkout_url|data-unl-checkout/);

  // /unlimited/ CTAs go through the Console, never straight to Stripe.
  for (const mode of ['trial', 'monthly', 'annual', 'crypto', 'balance']) {
    const href = resolveCheckoutHref(mode, { features: resolveUnlimitedFeatures({ hostname: 'malibu.tech' }) });
    assert.match(href, /^\/console\/balance\/\?plan=unlimited/, `${mode} -> ${href}`);
  }
  for (const v of Object.values(UNLIMITED_FUNNEL_CONFIG.endpoints)) {
    assert.doesNotMatch(String(v), /stripe\.com/);
  }
  assert.doesNotMatch(read('unlimited/index.html'), /checkout\.stripe\.com|buy\.stripe\.com/);
});

test('keyless and instant-signup keys need a sign-in for Unlimited', () => {
  for (const id of ['prepaid_abc', 'acct_inst_abc']) assert.equal(unlimitedNeedsSignIn(id), true, id);
  for (const id of ['acct_abc', 'acct_instx', 'acct_', '', null, undefined, 'xprepaid_abc']) {
    assert.equal(unlimitedNeedsSignIn(id), false, String(id));
  }
});

test('the offer card swaps every way to pay for Sign in to subscribe', () => {
  const base = { kind: 'trial', features: ALL_ON, trialEligible: true };
  const open = renderUnlimitedOfferHtml(base);
  assert.match(open, /data-unl-checkout="trial"/);
  assert.match(renderUnlimitedOfferHtml({ ...base, kind: 'monthly', method: 'base_usdc' }), /data-pass-subscribe=/, 'crypto shown to signed-in accounts');
  assert.doesNotMatch(open, /data-unl-signin/);

  for (const kind of ['trial', 'monthly', 'annual']) {
    const html = renderUnlimitedOfferHtml({ ...base, kind, method: 'base_usdc', walletEnabled: true, signInRequired: true });
    assert.doesNotMatch(html, /data-unl-method|data-unl-wallet/);
    assert.doesNotMatch(html, /data-unl-checkout|data-pass-subscribe|data-unl-kind="(trial|monthly)"[^>]*class="unl-link-btn"|Secure checkout by Stripe/);
    assert.match(html, /<button[^>]*data-unl-signin[^>]*>Sign in to subscribe<\/button>/);
    // One handler only: the shell's data-account handling must not also fire.
    assert.doesNotMatch(html, /data-account/);
    assert.match(html, /keeps working for pay-as-you-go/);
  }
});

test('balance.js gates the offer on the account and keeps the plan through sign-in', () => {
  const bal = read('console/views/balance.js');
  assert.match(bal, /signInRequired: unlimitedOfferNeedsSignIn\(lastBalance\),/);
  // The same top-level field the Base deposit flow already signs.
  assert.match(bal, /const accountId = lastBalance\?\.account_id;/);
  assert.match(bal, /function paintBalance\(b\) \{\n\s+const addedUsd = depositAddedUsd\(lastBalance, b\);\n\s+lastBalance = b;/);
  const handler = bal.slice(bal.indexOf('function handleUnlimitedClick'), bal.indexOf('const onRootClick'));
  assert.match(handler, /closest\('\[data-unl-signin\]'\)\) \{\n\s+\/\/[^\n]*\n\s+savePendingPlan\('unlimited'\);\n\s+\(openSignIn \|\| openAccount\)\?\.\(\);/);
  assert.match(bal, /sayPass\(.*UNLIMITED_CHECKOUT_SUCCESS_MESSAGE\)/);
  // Keyless PAYG is unchanged: the general signed-out panel and the agent-key
  // card still offer the keyless key.
  assert.match(renderSignedOutHtml(''), /data-prepaid/);
  assert.match(bal, /data-prepaid>\$\{CREATE_KEY_LABEL\}/);
});

test('the API refusal maps to sign-in copy', () => {
  const msg = formatUnlimitedSubscriptionError({ body: { error: { code: 'unlimited_sign_in_required' } }, message: 'RAW' }, 'x');
  assert.match(msg, /Sign in with GitHub, Google, or a crypto wallet/);
});

test('checkout success and the subscription card say where the key lives', () => {
  assert.match(UNLIMITED_CHECKOUT_SUCCESS_MESSAGE, /Console \u2192 Keys/);
  const sub = parseUnlimitedSubscription({ unlimited: { active: true, subscription_status: 'trialing', subscription_seats: 1, agents: 1 } });
  const html = renderUnlimitedSubscriptionHtml({ sub });
  assert.match(html, /data-unl-key-home/);
  assert.match(html, /<a href="\/console\/keys\/">Console \u2192 Keys<\/a>/);
});

test('in-app browsers get an Open in Safari or Chrome hint', () => {
  const inApp = [
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0',
    'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36 Telegram-Android/11.5.0',
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/480.0]',
    'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36 musical_ly_2023',
    'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile/15E148 MicroMessenger/8.0.50',
  ];
  const browsers = [
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
    // Google app and X app webviews share no reliable token; not flagged.
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/350.0 Mobile/15E148 Safari/604.1',
    '',
  ];
  for (const ua of inApp) assert.equal(isInAppBrowser(ua), true, ua);
  for (const ua of browsers) assert.equal(isInAppBrowser(ua), false, ua);

  const hint = /data-unl-inapp/;
  assert.match(renderUnlimitedOfferHtml({ kind: 'monthly', features: ALL_ON, inAppBrowser: true }), hint);
  assert.doesNotMatch(renderUnlimitedOfferHtml({ kind: 'monthly', features: ALL_ON }), hint);
  assert.match(renderUnlimitedSignedOutPanelHtml({ kind: 'trial', inAppBrowser: true }), hint);
  assert.doesNotMatch(renderUnlimitedSignedOutPanelHtml({ kind: 'trial' }), hint);
  assert.match(unlimitedSignedOutOptions(ALL_ON, '?plan=unlimited', { inAppBrowser: true }).unlimitedPanelHtml, hint);
  assert.match(UNLIMITED_IN_APP_BROWSER_HINT, /Safari or Chrome/);
});

test('the Console shell passes openSignIn to views', () => {
  const ws = read('console/workspace.js');
  const mountCall = ws.slice(ws.lastIndexOf('mount(', ws.indexOf('openSignIn,\n      onAuthChanged')), ws.indexOf('selectModel: onSelectModel'));
  assert.match(mountCall, /openAccount,\n\s+openSignIn,/);
  assert.match(read('console/index.html'), /openSignIn,\n/);
});

test('a realistic /v1/balance body drives the offer card swap', () => {
  // Shape of GET /v1/balance (top-level account_id next to the balances).
  const balance = (account_id) => ({
    account_id,
    credit_balance: 0,
    usdc_available: '0',
    held: '0',
    deposit_address: '0x0000000000000000000000000000000000000001',
    verifying_contract: '0x0000000000000000000000000000000000000002',
  });
  const render = (b) => renderUnlimitedOfferHtml({
    kind: 'monthly', features: ALL_ON, trialEligible: true, signInRequired: unlimitedOfferNeedsSignIn(b),
  });
  for (const id of ['prepaid_7f3a', 'acct_inst_91bc']) {
    const html = render(balance(id));
    assert.match(html, /data-unl-signin/, id);
    assert.doesNotMatch(html, /data-unl-checkout|data-pass-subscribe/, id);
  }
  for (const b of [balance('acct_5d2e'), null, undefined, {}]) {
    const html = render(b);
    assert.match(html, /data-unl-checkout="monthly"/, JSON.stringify(b));
    assert.doesNotMatch(html, /data-unl-signin/, JSON.stringify(b));
  }
});

test('every checkout panel states the seat rules and links the Terms section', () => {
  const offers = ['trial', 'monthly', 'annual'].flatMap((kind) => [
    renderUnlimitedOfferHtml({ kind, features: ALL_ON }),
    renderUnlimitedSignedOutPanelHtml({ kind }),
  ]);
  for (const html of offers) {
    assert.match(html, /<p data-unl-rules>Each seat is for one person[^<]*No reselling[^<]* <a href="\/terms\/#unlimited"/);
  }
});
