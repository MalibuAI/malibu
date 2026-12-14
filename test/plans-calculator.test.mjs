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
  formatBlendedUsd,
  formatCompactTokens,
} from '../src/plans-page.mjs';

test('exact rate card and model ID parity with billing rate table', () => {
  const byApiId = Object.fromEntries(WHOLESALE_MODELS.map((m) => [m.apiId, m]));

  assert.deepEqual(Object.keys(byApiId).sort(), [
    'deepseek-v4.1-flash',
    'deepseek-v4.1-flash-uncensored',
    'qwen-4-35b-uncensored',
  ]);

  assert.deepEqual(byApiId['deepseek-v4.1-flash'].payg, { in: 0.042, out: 0.175 });
  assert.deepEqual(byApiId['deepseek-v4.1-flash'].t1, { in: 0.016, out: 0.110 });
  assert.deepEqual(byApiId['deepseek-v4.1-flash'].t2, { in: 0.014, out: 0.105 });

  assert.deepEqual(byApiId['deepseek-v4.1-flash-uncensored'].payg, { in: 0.150, out: 0.550 });
  assert.deepEqual(byApiId['deepseek-v4.1-flash-uncensored'].t1, { in: 0.135, out: 0.510 });
  assert.deepEqual(byApiId['deepseek-v4.1-flash-uncensored'].t2, { in: 0.128, out: 0.485 });

  assert.deepEqual(byApiId['qwen-4-35b-uncensored'].payg, { in: 0.120, out: 0.720 });
  assert.deepEqual(byApiId['qwen-4-35b-uncensored'].t1, { in: 0.095, out: 0.450 });
  assert.deepEqual(byApiId['qwen-4-35b-uncensored'].t2, { in: 0.082, out: 0.280 });
});

test('high-input 9:1 coding context DeepSeek V4.1 Flash credit-only token counts for Starter, Builder, Pro, Max', () => {
  const starter = computeTokenPower({
    tierId: 'starter',
    modelId: 'deepseek-v4.1-flash',
    workloadId: 'coding',
  });
  // 0.90 * 0.016 + 0.10 * 0.110 = 0.0254 / 1M
  assert.ok(Math.abs(starter.malibuBlendedPerM - 0.0254) < 1e-9);
  assert.ok(Math.abs(starter.malibuTokens - (9 / 0.0254) * 1e6) < 1);
  assert.equal(formatCompactTokens(starter.malibuTokens), '354M');
  assert.equal(starter.bonusMonthlyTokens, undefined);
  assert.equal(starter.totalWithBonusTokens, undefined);

  const builder = computeTokenPower({
    tierId: 'builder',
    modelId: 'deepseek-v4.1-flash',
    workloadId: 'coding',
  });
  // 0.90 * 0.014 + 0.10 * 0.105 = 0.0231 / 1M
  assert.ok(Math.abs(builder.malibuBlendedPerM - 0.0231) < 1e-9);
  assert.ok(Math.abs(builder.malibuTokens - (19 / 0.0231) * 1e6) < 1);
  assert.equal(formatCompactTokens(builder.malibuTokens), '823M');
  // Standard PAYG: 0.90 * 0.042 + 0.10 * 0.175 = 0.0553 / 1M
  assert.ok(Math.abs(builder.paygBlendedPerM - 0.0553) < 1e-9);
  assert.equal(formatCompactTokens(builder.paygTokens), '344M');

  const pro = computeTokenPower({
    tierId: 'pro',
    modelId: 'deepseek-v4.1-flash',
    workloadId: 'coding',
  });
  assert.ok(Math.abs(pro.malibuBlendedPerM - 0.0231) < 1e-9);
  assert.ok(Math.abs(pro.malibuTokens - (49 / 0.0231) * 1e6) < 1);
  assert.equal(formatCompactTokens(pro.malibuTokens), '2.12B');

  const max = computeTokenPower({
    tierId: 'max',
    modelId: 'deepseek-v4.1-flash',
    workloadId: 'coding',
  });
  assert.ok(Math.abs(max.malibuBlendedPerM - 0.0231) < 1e-9);
  assert.ok(Math.abs(max.malibuTokens - (149 / 0.0231) * 1e6) < 1);
  assert.equal(formatCompactTokens(max.malibuTokens), '6.45B');

  // Boundless PAYG on DeepSeek V4.1 Flash 9:1 coding:
  // 0.90 * 0.240 + 0.10 * 0.960 = 0.312 / 1M
  assert.ok(Math.abs(builder.boundlessBlendedPerM - 0.312) < 1e-9);
  assert.equal(formatCompactTokens(builder.boundlessTokens), '60.9M');
  assert.equal(builder.multiplier.toFixed(1), '13.5');
  assert.equal(Math.round(builder.boundlessEquivUsd), 257);
});

test('standard 3:1 chat (75% prompt / 25% completion) token counts across all models and tiers', () => {
  const starterFlash = computeTokenPower({
    tierId: 'starter',
    modelId: 'deepseek-v4.1-flash',
    workloadId: 'standard',
  });
  // 0.75 * 0.016 + 0.25 * 0.110 = 0.0395 / 1M
  assert.ok(Math.abs(starterFlash.malibuBlendedPerM - 0.0395) < 1e-9);
  assert.ok(Math.abs(starterFlash.malibuTokens - (9 / 0.0395) * 1e6) < 1);
  assert.equal(formatCompactTokens(starterFlash.malibuTokens), '228M');

  const starterUnc = computeTokenPower({
    tierId: 'starter',
    modelId: 'deepseek-v4.1-flash-uncensored',
    workloadId: 'standard',
  });
  // 0.75 * 0.135 + 0.25 * 0.510 = 0.22875 / 1M
  assert.ok(Math.abs(starterUnc.malibuBlendedPerM - 0.22875) < 1e-9);

  const builderUnc = computeTokenPower({
    tierId: 'builder',
    modelId: 'deepseek-v4.1-flash-uncensored',
    workloadId: 'standard',
  });
  // 0.75 * 0.128 + 0.25 * 0.485 = 0.21725 / 1M
  assert.ok(Math.abs(builderUnc.malibuBlendedPerM - 0.21725) < 1e-9);
  assert.ok(Math.abs(builderUnc.malibuTokens - (19 / 0.21725) * 1e6) < 1);
  assert.equal(formatCompactTokens(builderUnc.malibuTokens), '87.5M');
  // Boundless PAYG: 0.75 * 0.240 + 0.25 * 0.960 = 0.420 / 1M
  assert.ok(Math.abs(builderUnc.boundlessBlendedPerM - 0.420) < 1e-9);
  assert.ok(builderUnc.multiplier > 1.9);

  const starterQwen = computeTokenPower({
    tierId: 'starter',
    modelId: 'qwen4-35b-uncensored',
    workloadId: 'standard',
  });
  // 0.75 * 0.095 + 0.25 * 0.450 = 0.18375 / 1M
  assert.ok(Math.abs(starterQwen.malibuBlendedPerM - 0.18375) < 1e-9);

  const proQwen = computeTokenPower({
    tierId: 'pro',
    modelId: 'qwen4-35b-uncensored',
    workloadId: 'standard',
  });
  // 0.75 * 0.082 + 0.25 * 0.280 = 0.1315 / 1M
  assert.ok(Math.abs(proQwen.malibuBlendedPerM - 0.1315) < 1e-9);
  assert.ok(Math.abs(proQwen.malibuTokens - (49 / 0.1315) * 1e6) < 1);
  // Boundless PAYG: 0.75 * 0.072 + 0.25 * 0.432 = 0.162 / 1M
  assert.ok(Math.abs(proQwen.boundlessBlendedPerM - 0.162) < 1e-9);
  assert.ok(proQwen.multiplier > 1.2);
});

test('tiers, models, workloads, and SSR calculator parity invariants hold', () => {
  assert.equal(WHOLESALE_TIERS.length, 4);
  assert.deepEqual(WHOLESALE_TIERS.map((t) => t.priceUsd), [9, 19, 49, 149]);
  assert.equal(WHOLESALE_MODELS.length, 3);
  for (const w of Object.values(WORKLOAD_PRESETS)) {
    assert.ok(Math.abs(w.promptPct + w.completionPct - 1) < 1e-9);
  }
  assert.ok(
    Math.abs(blendedRatePerMillion({ in: 0.1, out: 0.4 }, WORKLOAD_PRESETS.standard) - 0.175) < 1e-12,
  );

  // Verify static SSR numbers in plans/index.html match initial computeTokenPower() output (zero hydration flash).
  const html = readFileSync(join(process.cwd(), 'plans/index.html'), 'utf8');
  const initial = computeTokenPower({
    tierId: 'builder',
    modelId: 'deepseek-v4.1-flash',
    workloadId: 'coding',
  });
  assert.ok(html.includes(`${formatCompactTokens(initial.malibuTokens)} tokens`));
  assert.ok(html.includes(`${formatCompactTokens(initial.boundlessTokens)} tokens`));
  assert.ok(html.includes(`${initial.multiplier.toFixed(1)}x more tokens on Malibu`));
  assert.ok(html.includes(`${formatBlendedUsd(initial.malibuBlendedPerM)} / 1M blended`));
  assert.ok(html.includes(`${formatBlendedUsd(initial.boundlessBlendedPerM)} / 1M blended`));
  assert.ok(html.includes(`$${initial.budgetUsd} non-expiring universal credits`));
  assert.ok(html.includes(`$${Math.round(initial.boundlessEquivUsd)} worth at market PAYG for $${initial.budgetUsd}`));
  assert.ok(html.includes('$257 worth at market PAYG for $19'));
  assert.ok(html.includes(`${formatCompactTokens(initial.paygTokens)} tokens (${formatBlendedUsd(initial.paygBlendedPerM)} / 1M blended)`));
  assert.ok(!html.includes('+30.0M'));
  assert.ok(!html.includes('853M total tokens'));
  assert.ok(!html.includes('1M/day free pool'));
  assert.ok(!html.includes('every Base USDC top-up'));
  assert.ok(!html.includes('all open-weight models'));
  assert.ok(html.includes('qwen-4-35b-uncensored'));
  assert.ok(html.includes('deepseek-v4.1-flash-uncensored-tee'));
  assert.ok(!html.includes('qwen/qwen4-35b-a3b-uncensored'));

  // Verify zero em/en dashes in plans/index.html and src/plans-page.mjs.
  assert.equal(html.match(/[—–]/), null, 'Found em/en dash in plans/index.html');
  const pageJs = readFileSync(join(process.cwd(), 'src/plans-page.mjs'), 'utf8');
  assert.equal(pageJs.match(/[—–]/), null, 'Found em/en dash in src/plans-page.mjs');

  // Verify zero visible "Boundless" or "Wholesale" copy in plans/index.html (and head metadata).
  const visibleText = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<[^>]+>/g, ' ');
  assert.equal(visibleText.match(/boundless/i), null, 'Found "Boundless" in visible plans/index.html text');
  assert.equal(visibleText.match(/wholesale/i), null, 'Found "Wholesale" in visible plans/index.html text');
  const headSection = html.split('</head>')[0];
  assert.equal(headSection.match(/boundless|wholesale/i), null, 'Found "Boundless" or "Wholesale" in plans/index.html <head>');

  // Verify CRO mental accounting flip, Builder risk-reversal microcopy, and progressive disclosure of API slugs.
  assert.ok(html.includes('Effective membership fee: $0'));
  assert.ok(html.includes('100% kept as credits · Never expires · Auto-renew optional'));
  assert.ok(!html.includes('Extra top-ups also bill at Tier 2 while active'));
  const heroSection = html.split('<section id="calculator"')[0];
  for (const slug of [
    'deepseek-v4.1-flash',
    'deepseek-v4.1-flash-uncensored',
    'qwen-4-35b-uncensored',
    'deepseek-v4.1-flash-uncensored-tee',
  ]) {
    assert.ok(!heroSection.includes(slug), `Raw API slug "${slug}" should not appear in hero/cards`);
  }

  // Verify /plans/ routes all tier CTAs cleanly to /console/balance/?plan=<id> without direct POST subscribe.
  for (const tier of WHOLESALE_TIERS) {
    assert.ok(html.includes(`/console/balance/?plan=${tier.id}`));
  }
  assert.ok(!pageJs.includes('/v1/plans/subscribe'));

  // Verify console balance handles server-returned tier and 409 idempotency conflicts.
  const balanceJs = readFileSync(join(process.cwd(), 'console/views/balance.js'), 'utf8');
  const balanceHelpersJs = readFileSync(join(process.cwd(), 'console/views/balance-helpers.mjs'), 'utf8');
  assert.ok(balanceJs.includes('res?.subscription?.tier'));
  assert.ok(balanceHelpersJs.includes('plan_idempotency_conflict') && balanceJs.includes('formatPlanSubscribeError'));
});

test('Malibu Plans page and modules contain zero forbidden supplier terms', () => {
  const forbidden = /\b(partner|partners|upstream|reseller|third-party|third parties|openrouter|chutes|phala|venice)\b/i;
  const files = [
    'plans/index.html',
    'src/plans.css',
    'src/plans-data.mjs',
    'src/plans-page.mjs',
    'console/views/balance.js',
    'console/api.js',
  ];
  for (const rel of files) {
    const content = readFileSync(join(process.cwd(), rel), 'utf8');
    const match = content.match(forbidden);
    assert.equal(match, null, `Found forbidden term "${match?.[0]}" in ${rel}`);
  }
});

test('uncensored plan models have no open-access market rate', () => {
  const closed = WHOLESALE_MODELS.filter((m) => m.openMarket === false).map((m) => m.id).sort();
  assert.deepEqual(closed, ['deepseek-v4.1-flash-uncensored', 'qwen4-35b-uncensored']);
  const flash = WHOLESALE_MODELS.find((m) => m.id === 'deepseek-v4.1-flash');
  assert.notEqual(flash.openMarket, false);
  const pageJs = readFileSync(join(process.cwd(), 'src/plans-page.mjs'), 'utf8');
  assert.ok(pageJs.includes('No open-access PAYG rate for this uncensored model'));
  assert.ok(pageJs.includes('Instant uncensored access, no application'));
  const html = readFileSync(join(process.cwd(), 'plans/index.html'), 'utf8');
  assert.equal(html.match(/No open-access PAYG<\/span>/g)?.length, 2);
});
