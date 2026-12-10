import assert from 'node:assert/strict';
import test from 'node:test';

import {
  alertBody,
  alertView,
  budgetUsage,
  creditsToUsdc,
  describeAlertResult,
  featureUnavailable,
  isThisDeviceKey,
  keysView,
  parseTopupParam,
  usdcToCredits,
} from '../console/budget-alerts.mjs';

test('USDC amounts convert to exact integer credits and back', () => {
  assert.equal(usdcToCredits('12.5'), 12_500_000);
  assert.equal(usdcToCredits('0.000001'), 1);
  assert.equal(usdcToCredits('0'), 0);
  assert.equal(usdcToCredits(' 3 '), 3_000_000);
  for (const bad of ['', '-1', '1.0000001', '1e3', 'abc', '1,000', '99999999999']) {
    assert.throws(() => usdcToCredits(bad), undefined, bad);
  }
  assert.equal(creditsToUsdc(12_500_000), '12.50');
  assert.equal(creditsToUsdc(1), '0.000001');
  assert.equal(creditsToUsdc(0), '0.00');
  assert.equal(creditsToUsdc(1_234_000_000), '1234.00');
  assert.equal(usdcToCredits(creditsToUsdc(7_654_321)), 7_654_321);
});

test('budget usage drives the bar; a key without a budget has none', () => {
  assert.deepEqual(budgetUsage({ budget_credits: null, spent_credits: 5 }), { limited: false, spent: 5 });
  const half = budgetUsage({ budget_credits: 10_000_000, spent_credits: 5_000_000 });
  assert.equal(half.pct, 50);
  assert.equal(half.remaining, 5_000_000);
  assert.equal(half.warn, false);
  assert.equal(half.exhausted, false);
  const over = budgetUsage({ budget_credits: 10, spent_credits: 25 });
  assert.equal(over.pct, 100);
  assert.equal(over.remaining, 0);
  assert.equal(over.exhausted, true);
  assert.equal(over.warn, true);
  assert.equal(budgetUsage({ budget_credits: 0, spent_credits: 0 }).exhausted, true);
});

test('GET /v1/keys shows budgets only when the gateway can answer for them', () => {
  assert.deepEqual(keysView({ data: [{ key_id: 'k' }], budgets_available: true, current_key_locked: true }),
    { keys: [{ key_id: 'k' }], budgets: true, locked: true });
  assert.equal(keysView({ data: [], budgets_available: false }).budgets, false);
  assert.equal(keysView({}).budgets, false);
  assert.equal(featureUnavailable({ status: 404 }), true);
  assert.equal(featureUnavailable({ status: 503 }), true);
  assert.equal(featureUnavailable({ status: 403 }), false);
});

test('the device key matches by current, or by its 12-character prefix', () => {
  const local = 'mp_live_abcd1234567890';
  assert.equal(isThisDeviceKey({ current: true }, ''), true);
  assert.equal(isThisDeviceKey({ key_prefix: local.slice(0, 12) }, local), true);
  assert.equal(isThisDeviceKey({ key_prefix: 'mp_live_zzzz' }, local), false);
  assert.equal(isThisDeviceKey({ key_prefix: 'mp_' }, local), false, 'too short to identify a key');
});

test('?topup= accepts only deposit amounts the form accepts', () => {
  assert.equal(parseTopupParam('?view=balance&topup=25'), '25');
  assert.equal(parseTopupParam('?topup=12.5'), '12.5');
  assert.equal(parseTopupParam('?topup=0010'), '10');
  assert.equal(parseTopupParam('?topup=1000'), '1000');
  for (const bad of ['', '?topup=', '?topup=0', '?topup=0.5', '?topup=1001', '?topup=-5', '?topup=1e2',
    '?topup=12.345', '?topup=abc', '?topup=%3Cscript%3E', '?topup=25&topup=30x']) {
    if (bad === '?topup=25&topup=30x') {
      assert.equal(parseTopupParam(bad), '25', 'the first value wins');
      continue;
    }
    assert.equal(parseTopupParam(bad), '', bad);
  }
});

test('alert form values round-trip and refuse an incomplete enabled alert', () => {
  const view = alertView({
    threshold_credits: 5_000_000, webhook_url: 'https://example.com/hook', enabled: true,
    secret_set: true, last_result: 'http_204', last_sent_at: '2026-12-10T12:00:00Z',
  });
  assert.equal(view.thresholdUsdc, '5.00');
  assert.equal(view.masked, false);
  assert.deepEqual(alertBody({ thresholdUsdc: view.thresholdUsdc, webhookUrl: view.webhookUrl, enabled: true }),
    { threshold_credits: 5_000_000, webhook_url: 'https://example.com/hook', enabled: true });
  assert.deepEqual(alertBody({ thresholdUsdc: '', webhookUrl: '', enabled: false }),
    { threshold_credits: 0, webhook_url: null, enabled: false });
  assert.equal(alertBody({ thresholdUsdc: '5', webhookUrl: 'https://example.com/h', enabled: true, rotateSecret: true }).rotate_secret, true);
  assert.throws(() => alertBody({ thresholdUsdc: '5', webhookUrl: '', enabled: true }));
  assert.throws(() => alertBody({ thresholdUsdc: '0', webhookUrl: 'https://example.com/h', enabled: true }));
  assert.throws(() => alertBody({ thresholdUsdc: '5', webhookUrl: 'http://example.com/h', enabled: true }));
  assert.equal(alertView({ webhook_url: 'https://…', webhook_url_masked: true }).masked, true);
  assert.equal(alertView({}).enabled, false);
});

test('delivery results read as short text', () => {
  assert.equal(describeAlertResult('http_204'), 'HTTP 204');
  assert.equal(describeAlertResult('timeout'), 'timed out');
  assert.equal(describeAlertResult('connection_error'), 'could not connect');
  assert.equal(describeAlertResult(''), '');
});

test('limits: the 10^15 cap round-trips, larger is refused, non-integers never misformat', () => {
  assert.equal(creditsToUsdc(1e15), '1000000000.00');
  assert.equal(usdcToCredits('1000000000'), 1e15);
  assert.throws(() => usdcToCredits('1000000000.000001'));
  assert.throws(() => alertBody({ thresholdUsdc: '1000000001', webhookUrl: '', enabled: false }));
  assert.equal(creditsToUsdc(1_999_999.6), '1.999999');
  assert.equal(creditsToUsdc(1e300), '0.00');
  assert.equal(creditsToUsdc(-5), '0.00');
});

test('usage-shaped keys match by prefix, and missing budget fields mean no budget', () => {
  const local = 'mp_live_abcd1234567890';
  assert.equal(isThisDeviceKey({ prefix: local.slice(0, 12) }, local), true);
  const v = keysView({ data: [{ key_id: 'k', key_prefix: 'mp_live_abcd' }], budgets_available: true });
  assert.equal(budgetUsage(v.keys[0]).limited, false);
  assert.equal(alertView({ last_attempt_at: '2026-12-10T12:00:00Z' }).lastAttemptAt, '2026-12-10T12:00:00Z');
});
