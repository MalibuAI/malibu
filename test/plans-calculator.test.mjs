import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  WHOLESALE_MODELS,
  WHOLESALE_TIERS,
  WORKLOAD_PRESETS,
  blendedRatePerMillion,
  computeTokenPower,
  formatCompactTokens,
} from '../src/plans-page.mjs';

test('agentic coding DeepSeek V4.1 Flash blended rates and token counts for Starter, Builder, Pro, Max', () => {
  const starter = computeTokenPower({
    tierId: 'starter',
    modelId: 'deepseek-v4.1-flash',
    workloadId: 'agentic',
  });
  // 0.92 * 0.0035 + 0.05 * 0.016 + 0.03 * 0.110 = 0.00732 / 1M
  assert.ok(Math.abs(starter.malibuBlendedPerM - 0.00732) < 1e-9);
  assert.ok(Math.abs(starter.malibuTokens - (9 / 0.00732) * 1e6) < 1);
  assert.equal(formatCompactTokens(starter.malibuTokens), '1.23B');
  assert.equal(starter.bonusMonthlyTokens, 60_000_000);

  const builder = computeTokenPower({
    tierId: 'builder',
    modelId: 'deepseek-v4.1-flash',
    workloadId: 'agentic',
  });
  // 0.92 * 0.003 + 0.05 * 0.014 + 0.03 * 0.105 = 0.00661 / 1M
  assert.ok(Math.abs(builder.malibuBlendedPerM - 0.00661) < 1e-9);
  assert.ok(Math.abs(builder.malibuTokens - (19 / 0.00661) * 1e6) < 1);
  assert.equal(formatCompactTokens(builder.malibuTokens), '2.87B');
  assert.equal(builder.bonusMonthlyTokens, 90_000_000);
  assert.equal(formatCompactTokens(builder.totalWithBonusTokens), '2.96B');

  const pro = computeTokenPower({
    tierId: 'pro',
    modelId: 'deepseek-v4.1-flash',
    workloadId: 'agentic',
  });
  assert.ok(Math.abs(pro.malibuBlendedPerM - 0.00661) < 1e-9);
  assert.ok(Math.abs(pro.malibuTokens - (49 / 0.00661) * 1e6) < 1);
  assert.equal(formatCompactTokens(pro.malibuTokens), '7.41B');
  assert.equal(pro.bonusMonthlyTokens, 150_000_000);
  assert.equal(formatCompactTokens(pro.totalWithBonusTokens), '7.56B');

  const max = computeTokenPower({
    tierId: 'max',
    modelId: 'deepseek-v4.1-flash',
    workloadId: 'agentic',
  });
  assert.ok(Math.abs(max.malibuBlendedPerM - 0.00661) < 1e-9);
  assert.ok(Math.abs(max.malibuTokens - (149 / 0.00661) * 1e6) < 1);
  assert.equal(formatCompactTokens(max.malibuTokens), '22.5B');
  assert.equal(max.bonusMonthlyTokens, 150_000_000);
  assert.equal(formatCompactTokens(max.totalWithBonusTokens), '22.7B');

  // Boundless PAYG on DeepSeek V4.1 Flash agentic:
  // 0.92 * 0.060 + 0.05 * 0.240 + 0.03 * 0.960 = 0.096 / 1M
  assert.ok(Math.abs(builder.boundlessBlendedPerM - 0.096) < 1e-9);
  assert.ok(builder.multiplier > 14 && builder.multiplier < 15);
});

test('standard chat (75% in / 25% out, 0% cache) token counts across all models and tiers', () => {
  const starterFlash = computeTokenPower({
    tierId: 'starter',
    modelId: 'deepseek-v4.1-flash',
    workloadId: 'chat',
  });
  // 0.75 * 0.016 + 0.25 * 0.110 = 0.0395 / 1M
  assert.ok(Math.abs(starterFlash.malibuBlendedPerM - 0.0395) < 1e-9);
  assert.ok(Math.abs(starterFlash.malibuTokens - (9 / 0.0395) * 1e6) < 1);
  assert.equal(formatCompactTokens(starterFlash.malibuTokens), '228M');

  const builderUnc = computeTokenPower({
    tierId: 'builder',
    modelId: 'deepseek-v4.1-flash-uncensored',
    workloadId: 'chat',
  });
  // 0.75 * 0.080 + 0.25 * 0.420 = 0.165 / 1M
  assert.ok(Math.abs(builderUnc.malibuBlendedPerM - 0.165) < 1e-9);
  assert.ok(Math.abs(builderUnc.malibuTokens - (19 / 0.165) * 1e6) < 1);
  assert.equal(formatCompactTokens(builderUnc.malibuTokens), '115M');
  // Boundless PAYG: 0.75 * 0.240 + 0.25 * 0.960 = 0.420 / 1M
  assert.ok(Math.abs(builderUnc.boundlessBlendedPerM - 0.420) < 1e-9);
  assert.ok(builderUnc.multiplier > 2.5);

  const proQwen = computeTokenPower({
    tierId: 'pro',
    modelId: 'qwen4-35b-uncensored',
    workloadId: 'chat',
  });
  // 0.75 * 0.082 + 0.25 * 0.280 = 0.1315 / 1M
  assert.ok(Math.abs(proQwen.malibuBlendedPerM - 0.1315) < 1e-9);
  assert.ok(Math.abs(proQwen.malibuTokens - (49 / 0.1315) * 1e6) < 1);
  // Boundless PAYG: 0.75 * 0.072 + 0.25 * 0.432 = 0.162 / 1M (Malibu T2 beats Boundless on chat!)
  assert.ok(Math.abs(proQwen.boundlessBlendedPerM - 0.162) < 1e-9);
  assert.ok(proQwen.multiplier > 1.2);
});

test('tiers, models, and workloads invariants hold', () => {
  assert.equal(WHOLESALE_TIERS.length, 4);
  assert.deepEqual(WHOLESALE_TIERS.map((t) => t.priceUsd), [9, 19, 49, 149]);
  assert.equal(WHOLESALE_MODELS.length, 3);
  for (const w of Object.values(WORKLOAD_PRESETS)) {
    assert.ok(Math.abs(w.cachedPct + w.uncachedPct + w.outputPct - 1) < 1e-9);
  }
  assert.ok(
    Math.abs(blendedRatePerMillion({ in: 0.1, out: 0.4, cached: 0.02 }, WORKLOAD_PRESETS.chat) - 0.175) < 1e-12,
  );
});

test('Wholesale Pass page and modules contain zero forbidden supplier terms', () => {
  const forbidden = /\b(partner|partners|upstream|reseller|third-party|third parties|openrouter|chutes|phala|venice)\b/i;
  const files = [
    'plans/index.html',
    'src/plans.css',
    'src/plans-data.mjs',
    'src/plans-page.mjs',
  ];
  for (const rel of files) {
    const content = readFileSync(join(process.cwd(), rel), 'utf8');
    const match = content.match(forbidden);
    assert.equal(match, null, `Found forbidden term "${match?.[0]}" in ${rel}`);
  }
});
