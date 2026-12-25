import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  BASE_USDC_PRESET_AMOUNTS,
  DEPOSIT_RAIL_BASE,
  DEPOSIT_RAIL_STRIPE,
  DEPOSIT_RAIL_TRON,
  STRIPE_PRESET_AMOUNTS,
  buildAutoRechargePatch,
  describeAcceptedDepositRails,
  formatStripeError,
  getStripeCardMeta,
  stripeRailBadge,
  cardPaymentsDisabledCopy,
  autoRechargePanelVisible,
  autoRechargeCardsOffNotice,
  getStripePresetAmounts,
  isSafeStripeCheckoutUrl,
  isStripeRailEnabled,
  normalizeAutoRechargeView,
  parsePlanParam,
  parseStripeReturnParam,
  parseWholeCentUsd,
  resolvePlanDepositPrefill,
  validateStripeTopupAmount,
} from '../console/views/balance-helpers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

test('isStripeRailEnabled gates Card Top-Up strictly on deposit_rails.includes("stripe_card")', () => {
  assert.equal(isStripeRailEnabled(null), false);
  assert.equal(isStripeRailEnabled({}), false);
  assert.equal(isStripeRailEnabled({ deposit_rails: [DEPOSIT_RAIL_BASE, DEPOSIT_RAIL_TRON] }), false);
  assert.equal(isStripeRailEnabled({ stripe_card: { enabled: true } }), false);
  assert.equal(isStripeRailEnabled({ deposit_rails: [DEPOSIT_RAIL_BASE, DEPOSIT_RAIL_STRIPE] }), true);
  assert.equal(isStripeRailEnabled({ deposit_rails: [DEPOSIT_RAIL_BASE, DEPOSIT_RAIL_TRON, DEPOSIT_RAIL_STRIPE] }), true);
});

test('getStripeCardMeta parses backend bounds, freeze state, and safe defaults', () => {
  assert.deepEqual(getStripeCardMeta({ deposit_rails: [DEPOSIT_RAIL_BASE, DEPOSIT_RAIL_TRON] }), {
    enabled: false,
    currency: 'USD',
    minTopupUsd: 10,
    maxTopupUsd: 500,
    autoRechargeSupported: true,
    disputeFrozen: false,
    accountDisabled: false,
    accountFrozen: false,
    clawbackOwedUsd: 0,
  });

  assert.deepEqual(
    getStripeCardMeta({
      deposit_rails: [DEPOSIT_RAIL_BASE, DEPOSIT_RAIL_STRIPE],
      stripe_card: {
        enabled: true,
        currency: 'usd',
        min_topup_usd: '15.000000',
        max_topup_usd: '750.500000',
        auto_recharge_supported: true,
      },
      stripe_dispute_frozen: true,
      stripe_clawback_owed_usd: '42.250000',
    }),
    {
      enabled: true,
      currency: 'USD',
      minTopupUsd: 15,
      maxTopupUsd: 750.5,
      autoRechargeSupported: true,
      disputeFrozen: true,
      accountDisabled: false,
      accountFrozen: false,
      clawbackOwedUsd: 42.25,
    },
  );
});

test('parseWholeCentUsd and validateStripeTopupAmount enforce whole cents and min/max bounds', () => {
  assert.equal(parseWholeCentUsd('25'), 25);
  assert.equal(parseWholeCentUsd('25.5'), 25.5);
  assert.equal(parseWholeCentUsd('25.50'), 25.5);
  for (const bad of ['', '0', '-10', '10.001', 'abc', '1e2']) {
    assert.throws(() => parseWholeCentUsd(bad), undefined, bad);
  }

  assert.equal(validateStripeTopupAmount('10', { minTopupUsd: 10, maxTopupUsd: 500 }), 10);
  assert.equal(validateStripeTopupAmount('500.00', { minTopupUsd: 10, maxTopupUsd: 500 }), 500);
  assert.throws(() => validateStripeTopupAmount('9.99', { minTopupUsd: 10, maxTopupUsd: 500 }));
  assert.throws(() => validateStripeTopupAmount('500.01', { minTopupUsd: 10, maxTopupUsd: 500 }));
});

test('normalizeAutoRechargeView normalizes SPEC-052-R008 auto-recharge payload fields', () => {
  const view = normalizeAutoRechargeView({
    enabled: true,
    trigger_usd: '5.000000',
    recharge_usd: '25.500000',
    monthly_cap_usd: '200.000000',
    monthly_spent_usd: '51.000000',
    monthly_period: '2026-12',
    has_payment_method: true,
    card_brand: 'visa',
    card_last4: '4242',
    circuit_open: true,
    consecutive_failures: 3,
    last_error_code: 'insufficient_funds',
    cooldown_until: '2026-12-11T22:00:00Z',
    last_recharged_at: '2026-12-10T18:00:00Z',
    dispute_frozen: false,
    clawback_owed_usd: '0.000000',
  });

  assert.deepEqual(view, {
    enabled: true,
    triggerUsd: '5',
    rechargeUsd: '25.50',
    monthlyCapUsd: '200',
    monthlySpentUsd: 51,
    monthlyPeriod: '2026-12',
    hasPaymentMethod: true,
    cardBrand: 'visa',
    cardLast4: '4242',
    circuitOpen: true,
    consecutiveFailures: 3,
    lastErrorCode: 'insufficient_funds',
    cooldownUntil: '2026-12-11T22:00:00Z',
    lastRechargedAt: '2026-12-10T18:00:00Z',
    disputeFrozen: false,
    clawbackOwedUsd: 0,
  });

  // Fallback defaults clamp to server-advertised min/max bounds.
  const clamped = normalizeAutoRechargeView({}, { minTopupUsd: 50, maxTopupUsd: 500 });
  assert.equal(clamped.rechargeUsd, '50');
  assert.equal(clamped.monthlyCapUsd, '200');
});

test('buildAutoRechargePatch validates trigger, recharge, and monthly cap bounds', () => {
  assert.deepEqual(
    buildAutoRechargePatch(
      { enabled: true, triggerUsd: '5', rechargeUsd: '25', monthlyCapUsd: '200' },
      { minTopupUsd: 10, maxTopupUsd: 500 },
    ),
    { enabled: true, trigger_usd: 5, recharge_usd: 25, monthly_cap_usd: 200 },
  );

  // Trigger below $1.00
  assert.throws(() => buildAutoRechargePatch({ enabled: true, triggerUsd: '0.99', rechargeUsd: '25', monthlyCapUsd: '200' }));
  // Recharge below min top-up
  assert.throws(() => buildAutoRechargePatch({ enabled: true, triggerUsd: '5', rechargeUsd: '5', monthlyCapUsd: '200' }, { minTopupUsd: 10, maxTopupUsd: 500 }));
  // Monthly cap below recharge
  assert.throws(() => buildAutoRechargePatch({ enabled: true, triggerUsd: '5', rechargeUsd: '50', monthlyCapUsd: '25' }, { minTopupUsd: 10, maxTopupUsd: 500 }));
  // Monthly cap above $10,000
  assert.throws(() => buildAutoRechargePatch({ enabled: true, triggerUsd: '5', rechargeUsd: '50', monthlyCapUsd: '10000.01' }));
});

test('parseStripeReturnParam and isSafeStripeCheckoutUrl guard query params and redirect URLs', () => {
  assert.equal(parseStripeReturnParam('?view=balance&stripe=success'), 'success');
  assert.equal(parseStripeReturnParam('?stripe=CANCEL'), 'cancel');
  assert.equal(parseStripeReturnParam('?stripe=other'), '');
  assert.equal(parseStripeReturnParam(''), '');

  assert.equal(isSafeStripeCheckoutUrl('https://checkout.stripe.com/c/pay/cs_test_123'), true);
  assert.equal(isSafeStripeCheckoutUrl('https://checkout.stripe.com/c/pay/cs_live_123'), true);
  assert.equal(isSafeStripeCheckoutUrl('https://evil.example/c/pay/cs_test_123'), false);
  assert.equal(isSafeStripeCheckoutUrl('https://checkout.stripe.com.evil.example/pay'), false);
  assert.equal(isSafeStripeCheckoutUrl('https://user:pass@checkout.stripe.com/pay'), false);
  assert.equal(isSafeStripeCheckoutUrl('http://checkout.stripe.com/c/pay/cs_test_123'), false);
  assert.equal(isSafeStripeCheckoutUrl('javascript:alert(1)'), false);
  assert.equal(isSafeStripeCheckoutUrl(''), false);
});

test('an account limited to crypto shows cards as not available, never as coming soon', () => {
  const meta = getStripeCardMeta({ deposit_rails: [DEPOSIT_RAIL_BASE, DEPOSIT_RAIL_TRON], card_payments_disabled: true });
  assert.equal(meta.enabled, false);
  assert.equal(meta.accountDisabled, true);
  assert.equal(stripeRailBadge(meta), 'Card · Not available');
  // The flag wins even if the card rail is still listed.
  assert.equal(getStripeCardMeta({ deposit_rails: [DEPOSIT_RAIL_STRIPE], card_payments_disabled: true }).enabled, false);
  assert.equal(stripeRailBadge(getStripeCardMeta({ deposit_rails: [DEPOSIT_RAIL_BASE] })), 'Card · Coming soon');
  assert.equal(stripeRailBadge(getStripeCardMeta({ deposit_rails: [DEPOSIT_RAIL_STRIPE] })), 'Card · Stripe');
  const src = fs.readFileSync(path.join(rootDir, 'console/views/balance.js'), 'utf8');
  assert.match(src, /stripeSoonPill\.hidden = stripeMeta\.enabled \|\| stripeMeta\.accountDisabled/);
  assert.match(src, /stripeMeta\.accountDisabled \? cardPaymentsDisabledCopy\(stripeMeta\) : stripeSoonText/);
  assert.match(src, /unlimitedCheckoutUnavailableReason\(u, \{ cardsDisabled: stripeMeta\.accountDisabled \}\)/);
  assert.match(cardPaymentsDisabledCopy(meta), /Top up with USDC/);
  const owing = getStripeCardMeta({ card_payments_disabled: true, stripe_clawback_owed_usd: '20.000000' });
  assert.match(cardPaymentsDisabledCopy(getStripeCardMeta({ card_payments_disabled: true, account_frozen: true })), /Contact support/);
  assert.match(cardPaymentsDisabledCopy(owing), /cannot be spent.*\$20\.00.*Contact support/);
});

test('auto-recharge with cards off can only be turned off', () => {
  // Every paint, after a load or a save, decides again whether the panel shows.
  const paint = fs.readFileSync(path.join(rootDir, 'console/views/balance.js'), 'utf8').match(/function paintAutoRecharge\(payload\) \{[\s\S]*?\n  \}\n/)[0];
  assert.match(paint, /paintCardsOffNotice\(\);[\s\S]*showAutoRechargePanel\(\);\n  \}\n$/);
  const off = getStripeCardMeta({ card_payments_disabled: true });
  const live = getStripeCardMeta({ deposit_rails: [DEPOSIT_RAIL_STRIPE] });
  const none = getStripeCardMeta({ deposit_rails: [DEPOSIT_RAIL_BASE] });
  assert.equal(autoRechargePanelVisible(off, { enabled: true }), true);
  assert.equal(autoRechargePanelVisible(off, { enabled: false }), false);
  assert.equal(autoRechargePanelVisible(live, { enabled: false }), true);
  assert.equal(autoRechargePanelVisible(live, { unavailable: true }), false);
  assert.equal(autoRechargePanelVisible(none, { enabled: true }), false);
  assert.match(autoRechargeCardsOffNotice(off, { enabled: true }), /paused\. Untick it/);
  assert.doesNotMatch(autoRechargeCardsOffNotice(off, { enabled: true, editable: false }), /Untick/);
  assert.equal(autoRechargeCardsOffNotice(off, { enabled: false }), '');
  assert.equal(autoRechargeCardsOffNotice(live, { enabled: true }), '');
  assert.deepEqual(buildAutoRechargePatch({ enabled: false, triggerUsd: '', rechargeUsd: '' }, off), { enabled: false });
  assert.throws(() => buildAutoRechargePatch({ enabled: true }, off), /not available for this account/);
});

test('formatStripeError maps all SPEC-052-R008 error codes clearly', () => {
  const codes = [
    'key_budget_locked',
    'stripe_account_frozen',
    'card_payments_disabled',
    'card_payments_paused',
    'no_payment_method',
    'invalid_amount',
    'invalid_auto_recharge',
    'stripe_unavailable',
    'stripe_upstream_error',
  ];
  for (const code of codes) {
    const bodyErr = formatStripeError({ body: { error: { code } } });
    const gatewayErr = formatStripeError(Object.assign(new Error('raw'), { code, status: 400 }));
    assert.equal(gatewayErr, bodyErr, `both err.code and err.body.error.code map identically for ${code}`);
    assert.ok(bodyErr.length > 20, `expected readable message for ${code}`);
    assert.equal(bodyErr.includes('\u2014'), false, `no em dash in ${code} message`);
  }
});

test('a card pause names its end in local time and the crypto alternative', () => {
  const message = 'Too many card payments failed. You can pay by card again after 2026-12-25 14:05 UTC. Crypto top-ups still work';
  const local = new Date('2026-12-25T14:05:00Z').toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
  for (const err of [
    { body: { error: { code: 'card_payments_paused', message } } },
    Object.assign(new Error(message), { code: 'card_payments_paused', status: 403 }),
  ]) {
    assert.equal(formatStripeError(err), `Too many card payments failed, so new card payments are paused. You can pay by card again after ${local}. Crypto top-ups still work.`);
  }
  for (const bad of ['', 'after 2026-99-99 14:05 UTC', 'Last failed at 2026-12-24 14:05 UTC']) {
    assert.match(formatStripeError({ code: 'card_payments_paused', message: bad }), /again within 24 hours\. Crypto/);
  }
});

test('console/api.js, console/views/balance.js, and console/views/keys.js wire SPEC-052-R008 and R006 cleanly', () => {
  const apiSrc = fs.readFileSync(path.join(rootDir, 'console/api.js'), 'utf8');
  assert.match(apiSrc, /\/v1\/balance\/stripe\/checkout/);
  assert.match(apiSrc, /\/v1\/balance\/auto-recharge/);
  assert.match(apiSrc, /method:\s*'PATCH'/);

  const balSrc = fs.readFileSync(path.join(rootDir, 'console/views/balance.js'), 'utf8');
  assert.match(balSrc, /data-rail-tab="stripe_card"/);
  assert.match(balSrc, /data-rail-panel="stripe_card"/);
  assert.match(balSrc, /data-stripe-coming-soon/);
  assert.match(balSrc, /data-stripe-save-pm/);
  assert.match(balSrc, /data-stripe-frozen-banner/);
  assert.match(balSrc, /data-auto-recharge-panel/);
  assert.match(balSrc, /data-ar-dispute-banner/);
  assert.match(balSrc, /data-ar-circuit-banner/);
  assert.match(balSrc, /parseStripeReturnParam/);

  const keysSrc = fs.readFileSync(path.join(rootDir, 'console/views/keys.js'), 'utf8');
  assert.match(keysSrc, /data-budget-edit/);
  assert.match(keysSrc, /data-budget-reset/);
  assert.match(keysSrc, /data-budget-remove/);
  assert.match(keysSrc, /data-revoke-locked/);
  assert.match(keysSrc, /data-key-locked-hint/);
  assert.match(keysSrc, /setKeyBudget/);

  const cssSrc = fs.readFileSync(path.join(rootDir, 'console/console.css'), 'utf8');
  assert.match(cssSrc, /\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/);
  assert.match(cssSrc, /\.deposit-rail-tab\[hidden\]/);
  assert.match(cssSrc, /\.rail-soon-pill\[hidden\]/);
});

test('plan prefill presets ($9 starter, $19 builder) and rail descriptions respect active rails', () => {
  assert.ok(BASE_USDC_PRESET_AMOUNTS.includes(9));
  assert.ok(BASE_USDC_PRESET_AMOUNTS.includes(19));
  assert.equal(STRIPE_PRESET_AMOUNTS.includes(9), false, 'default Stripe preset chips remain >= $10 min');
  assert.ok(STRIPE_PRESET_AMOUNTS.includes(19));
  assert.equal(getStripePresetAmounts({ minTopupUsd: 10, maxTopupUsd: 500 }).includes(9), false);
  assert.equal(getStripePresetAmounts({ minTopupUsd: 9, maxTopupUsd: 500 }).includes(9), true);
  assert.equal(parsePlanParam('?plan=STARTER'), 'starter');
  assert.equal(parsePlanParam('?plan=unknown'), '');

  assert.deepEqual(
    resolvePlanDepositPrefill({ shortfallUsd: 9, stripeMeta: { minTopupUsd: 10, maxTopupUsd: 500 } }),
    { depositAmount: '9.00', stripeAmount: '10', stripeClampedToMin: true },
  );
  assert.deepEqual(
    resolvePlanDepositPrefill({ shortfallUsd: 19, stripeMeta: { minTopupUsd: 10, maxTopupUsd: 500 } }),
    { depositAmount: '19.00', stripeAmount: '19', stripeClampedToMin: false },
  );
  assert.deepEqual(
    resolvePlanDepositPrefill({ shortfallUsd: 9, stripeMeta: { minTopupUsd: 5, maxTopupUsd: 500 } }),
    { depositAmount: '9.00', stripeAmount: '9', stripeClampedToMin: false },
  );

  assert.equal(describeAcceptedDepositRails(null), 'Base USDC');
  assert.equal(
    describeAcceptedDepositRails({ deposit_rails: [DEPOSIT_RAIL_BASE, DEPOSIT_RAIL_TRON] }),
    'Base USDC or Tron USDT',
  );
  assert.equal(
    describeAcceptedDepositRails({ deposit_rails: [DEPOSIT_RAIL_BASE, DEPOSIT_RAIL_STRIPE] }),
    'Card or Base USDC',
  );
  assert.equal(
    describeAcceptedDepositRails({ deposit_rails: [DEPOSIT_RAIL_BASE, DEPOSIT_RAIL_TRON, DEPOSIT_RAIL_STRIPE] }),
    'Card, Base USDC, or Tron USDT',
  );
  assert.equal(
    describeAcceptedDepositRails({ deposit_rails: [DEPOSIT_RAIL_STRIPE] }),
    'Card',
  );
  assert.equal(
    describeAcceptedDepositRails({ deposit_rails: [] }),
    'deposited credits',
  );
});
