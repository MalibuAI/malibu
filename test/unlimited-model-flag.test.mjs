import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  UNLIMITED_MODEL_1214_LIVE,
  UNLIMITED_PLAN,
  UNLIMITED_SEAT_PRICE_USD,
  unlimitedPlanModel,
  unlimitedExcludedVariants,
} from '../src/plans-data.mjs';
import {
  UNLIMITED_FUNNEL_CONFIG,
  unlimitedStandardModel,
  unlimitedOverageRateText,
} from '../src/unlimited-config.mjs';

test('model1214Live comes from the plan data, so both switch together', () => {
  assert.equal(UNLIMITED_FUNNEL_CONFIG.features.model1214Live, UNLIMITED_MODEL_1214_LIVE);
  const shipped = unlimitedPlanModel();
  assert.equal(UNLIMITED_PLAN.model, shipped.id);
  assert.equal(UNLIMITED_PLAN.modelName, shipped.name);
  assert.deepEqual(UNLIMITED_PLAN.excludedVariants, unlimitedExcludedVariants());
  assert.ok(UNLIMITED_PLAN.summary.startsWith(`Flat-rate $${UNLIMITED_SEAT_PRICE_USD}/month per seat subscription fee (`));
  assert.ok(UNLIMITED_PLAN.summary.includes(`on one account) for ${shipped.name} coding-agent calls`));
});

test('flag off: v4.1 Flash at $0.042 / $0.175, and -1214 is excluded', () => {
  const m = unlimitedPlanModel(false);
  assert.equal(m.id, 'deepseek-v4.1-flash');
  assert.deepEqual({ ...m.payg }, { cached: 0.0025, in: 0.042, out: 0.175 });
  assert.deepEqual([...unlimitedExcludedVariants(false)], ['-1214', '-uncensored', '-tee', ':fast']);
  assert.equal(unlimitedOverageRateText({ model1214Live: false }), '$0.042 / $0.175 per 1M');
  assert.equal(unlimitedStandardModel({ model1214Live: false }).id, 'deepseek-v4.1-flash');
});

test('flag on: 1214 at $0.099 / $0.395, and -1214 is no longer excluded', () => {
  const m = unlimitedPlanModel(true);
  assert.equal(m.id, 'deepseek-v4.1-flash-1214');
  assert.equal(m.name, 'DeepSeek V4.1 Flash 1214');
  assert.deepEqual({ ...m.payg }, { cached: 0.002, in: 0.099, out: 0.395 });
  assert.deepEqual([...unlimitedExcludedVariants(true)], ['-uncensored', '-tee', ':fast']);
  assert.equal(unlimitedOverageRateText({ model1214Live: true }), '$0.099 / $0.395 per 1M');
  const s = unlimitedStandardModel({ model1214Live: true });
  assert.deepEqual([s.id, s.name, s.href], ['deepseek-v4.1-flash-1214', 'DeepSeek V4.1 Flash 1214', '/models/deepseek-v4.1-flash-1214/']);
});
