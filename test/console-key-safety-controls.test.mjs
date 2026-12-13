import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  MAX_KEY_ALLOWED_MODELS,
  buildKeyAllowedModelsPatch,
  buildKeyBudgetPatch,
  buildKeySpendAlertPatch,
  formatBudgetIntervalLabel,
  formatBudgetIntervalShort,
  formatBudgetPeriodStart,
  formatKeyPolicyError,
  normalizeKeyControls,
  parseSpendAlertThresholds,
  validateKeyWebhookUrl,
} from '../console/budget-alerts.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

test('normalizeKeyControls parses rolling budgets, model allowlists, masked webhooks, and secret state', () => {
  const ctrl = normalizeKeyControls({
    budget_credits: 25_000_000,
    budget_interval: 'weekly',
    budget_period_start: '2026-12-07T00:00:00Z',
    allowed_models: ['glm-5.3-flash-uncensored', 'deepseek-v4.1-flash'],
    spend_alert_webhook_url: 'https://…',
    spend_alert_thresholds_pct: [100, 50, 80, 80],
    spend_alert_secret_set: true,
  });

  assert.equal(ctrl.interval, 'weekly');
  assert.equal(ctrl.periodStart, '2026-12-07T00:00:00Z');
  assert.deepEqual(ctrl.allowedModels, ['glm-5.3-flash-uncensored', 'deepseek-v4.1-flash']);
  assert.equal(ctrl.webhookUrl, 'https://…');
  assert.equal(ctrl.webhookMasked, true);
  assert.deepEqual(ctrl.thresholdsPct, [50, 80, 100]);
  assert.equal(ctrl.secretSet, true);
  assert.equal(ctrl.hasSafetyControl, true);
  assert.equal(formatBudgetIntervalShort('daily'), 'Daily UTC');
  assert.match(formatBudgetIntervalLabel('monthly'), /Monthly reset/);
  assert.equal(formatBudgetPeriodStart('2026-12-07T00:00:00Z', 'weekly'), 'Period since 2026-12-07 00:00 UTC');
  assert.equal(formatBudgetPeriodStart('2026-12-07T00:00:00Z', 'none'), '');
});

test('buildKeyBudgetPatch builds rolling budget payloads cleanly', () => {
  assert.deepEqual(buildKeyBudgetPatch({ budgetUsdc: '25.5', interval: 'daily' }), {
    budget_credits: 25_500_000,
    budget_interval: 'daily',
    reset_spent: false,
  });
  assert.deepEqual(buildKeyBudgetPatch({ budgetUsdc: '', interval: 'monthly' }), {
    budget_credits: null,
    budget_interval: 'monthly',
    reset_spent: false,
  });
  assert.throws(() => buildKeyBudgetPatch({ budgetUsdc: '10', interval: 'hourly' }));
  assert.throws(() => buildKeyBudgetPatch({ budgetUsdc: '-5', interval: 'daily' }));
});

test('buildKeyAllowedModelsPatch trims, deduplicates, and caps at 50 models', () => {
  assert.deepEqual(
    buildKeyAllowedModelsPatch([' glm-5.3-flash ', 'GLM-5.3-FLASH', 'deepseek-v4.1-flash', '']),
    { allowed_models: ['glm-5.3-flash', 'deepseek-v4.1-flash'] },
  );
  assert.deepEqual(buildKeyAllowedModelsPatch([]), { allowed_models: [] });

  const tooMany = Array.from({ length: MAX_KEY_ALLOWED_MODELS + 1 }, (_, i) => `model-${i}`);
  assert.throws(() => buildKeyAllowedModelsPatch(tooMany));
});

test('validateKeyWebhookUrl, parseSpendAlertThresholds, and buildKeySpendAlertPatch validate strictly', () => {
  assert.equal(validateKeyWebhookUrl('  '), null);
  assert.equal(validateKeyWebhookUrl('https://hooks.example.com:443/malibu'), 'https://hooks.example.com:443/malibu');
  assert.equal(validateKeyWebhookUrl('https://fda.gov/hooks/malibu'), 'https://fda.gov/hooks/malibu');
  assert.equal(validateKeyWebhookUrl('https://fc2.com/hooks/malibu'), 'https://fc2.com/hooks/malibu');
  for (const bad of [
    'http://hooks.example.com/malibu',
    'https://user:pass@hooks.example.com/malibu',
    'https://hooks.example.com/malibu#frag',
    'https://hooks.example.com:8443/malibu',
    'https://localhost/malibu',
    'https://localhost./malibu',
    'https://127.0.0.1/malibu',
    'https://10.0.0.5/malibu',
    'https://192.168.1.10/malibu',
    'https://169.254.169.254/latest',
    'https://[::1]/malibu',
    'https://[::ffff:7f00:1]/malibu',
    'https://[fd00::1]/malibu',
    'https://[fe80::1]/malibu',
    'not-a-url',
  ]) {
    assert.throws(() => validateKeyWebhookUrl(bad), undefined, bad);
  }

  assert.deepEqual(parseSpendAlertThresholds('90, 50, 90, 100'), [50, 90, 100]);
  assert.deepEqual(parseSpendAlertThresholds(''), []);
  assert.throws(() => parseSpendAlertThresholds('0, 50'));
  assert.throws(() => parseSpendAlertThresholds('50, 101'));
  assert.throws(() => parseSpendAlertThresholds('50.5'));

  assert.deepEqual(
    buildKeySpendAlertPatch({
      webhookUrl: 'https://hooks.example.com/malibu',
      thresholdsRaw: [100, 50, 80],
      rotateSecret: true,
    }),
    {
      spend_alert_webhook_url: 'https://hooks.example.com/malibu',
      spend_alert_thresholds_pct: [50, 80, 100],
      rotate_spend_alert_secret: true,
    },
  );
  assert.deepEqual(buildKeySpendAlertPatch({ webhookUrl: '', thresholdsRaw: [80] }), {
    spend_alert_webhook_url: null,
    spend_alert_thresholds_pct: [],
  });
  assert.throws(() => buildKeySpendAlertPatch({ webhookUrl: '', thresholdsRaw: [], rotateSecret: true }));
  assert.throws(() => buildKeySpendAlertPatch({ webhookUrl: 'https://hooks.example.com/malibu', thresholdsRaw: [] }));
});

test('formatKeyPolicyError and Console Keys sources wire SPEC-052-R006 controls cleanly', () => {
  for (const code of [
    'invalid_budget',
    'invalid_allowed_models',
    'invalid_budget_interval',
    'invalid_webhook_url',
    'invalid_spend_alert',
    'key_budget_locked',
    'key_budgets_unavailable',
    'api_key_not_found',
  ]) {
    const msg = formatKeyPolicyError({ code });
    assert.ok(msg.length > 12, code);
    assert.equal(/[—–]/.test(msg), false, `no em dash in ${code}`);
  }

  const apiSrc = fs.readFileSync(path.join(rootDir, 'console/api.js'), 'utf8');
  assert.match(apiSrc, /export async function updateKeyPolicy/);

  const keysSrc = fs.readFileSync(path.join(rootDir, 'console/views/keys.js'), 'utf8');
  assert.match(keysSrc, /data-budget-interval/);
  assert.match(keysSrc, /data-models-form/);
  assert.match(keysSrc, /data-models-filter/);
  assert.match(keysSrc, /data-webhook-form/);
  assert.match(keysSrc, /data-key-webhook-secret/);
  assert.match(keysSrc, /updateKeyPolicy/);
});
