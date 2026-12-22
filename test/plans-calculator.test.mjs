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
  renderMemberRateRowsHtml,
  sortMemberModelsByDemand,
} from '../src/plans-page.mjs';

test('exact rate card and model ID parity with billing rate table', () => {
  const byApiId = Object.fromEntries(WHOLESALE_MODELS.map((m) => [m.apiId, m]));

  assert.deepEqual(Object.keys(byApiId).sort(), [
    'deepseek-v4.1-flash',
    'deepseek-v4.1-flash-uncensored',
    'qwen-4-35b-uncensored',
  ]);

  assert.deepEqual(byApiId['deepseek-v4.1-flash'].payg, { in: 0.042, out: 0.175, cached: 0.0025 });
  assert.deepEqual(byApiId['deepseek-v4.1-flash'].t1, { in: 0.016, out: 0.110, cached: 0.0025 });
  assert.deepEqual(byApiId['deepseek-v4.1-flash'].t2, { in: 0.014, out: 0.105, cached: 0.0025 });

  assert.deepEqual(byApiId['deepseek-v4.1-flash-uncensored'].payg, { in: 0.150, out: 0.560, cached: 0.030 });
  assert.deepEqual(byApiId['deepseek-v4.1-flash-uncensored'].t1, { in: 0.135, out: 0.510, cached: 0.030 });
  assert.deepEqual(byApiId['deepseek-v4.1-flash-uncensored'].t2, { in: 0.128, out: 0.485, cached: 0.030 });

  assert.deepEqual(byApiId['qwen-4-35b-uncensored'].payg, { in: 0.120, out: 0.720, cached: 0.030 });
  assert.deepEqual(byApiId['qwen-4-35b-uncensored'].t1, { in: 0.095, out: 0.450, cached: 0.030 });
  assert.deepEqual(byApiId['qwen-4-35b-uncensored'].t2, { in: 0.082, out: 0.280, cached: 0.030 });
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

test('tiers, models, workloads, and SSR calculator parity invariants hold', async () => {
  const { MEMBER_COVERED_MODELS, MEMBER_TIERS, computeMemberSavings } = await import('../src/plans-data.mjs');
  const { MEMBER_RATE_CARD_SNAPSHOT } = await import('../src/plans-page.mjs');
  assert.equal(WHOLESALE_TIERS.length, 4);
  assert.deepEqual(WHOLESALE_TIERS.map((t) => t.priceUsd), [9, 19, 49, 149]);
  assert.equal(MEMBER_TIERS.length, 4);
  assert.deepEqual(MEMBER_TIERS.map((t) => t.discountBps), [500, 800, 1000, 1200]);
  assert.equal(MEMBER_COVERED_MODELS.length, 11);
  for (const w of Object.values(WORKLOAD_PRESETS)) {
    assert.ok(Math.abs(w.promptPct + w.completionPct - 1) < 1e-9);
  }
  assert.ok(
    Math.abs(blendedRatePerMillion({ in: 0.1, out: 0.4 }, WORKLOAD_PRESETS.standard) - 0.175) < 1e-12,
  );

  // Verify static SSR numbers in plans/index.html match initial computeMemberSavings() output (zero hydration flash).
  const html = readFileSync(join(process.cwd(), 'plans/index.html'), 'utf8');
  const initial = computeMemberSavings({
    tierId: 'builder',
    modelId: 'deepseek/deepseek-v4.1-flash-1214',
    workloadId: 'coding',
    paygRates: MEMBER_RATE_CARD_SNAPSHOT['deepseek/deepseek-v4.1-flash-1214'],
  });
  assert.ok(html.includes(`${formatCompactTokens(initial.memberTokens)} tokens`));
  assert.ok(html.includes(`${formatCompactTokens(initial.paygTokens)} tokens`));
  assert.ok(html.includes(`${initial.discountLabel} off live PAYG`));
  assert.ok(html.includes(`${formatBlendedUsd(initial.memberBlendedPerM)} / 1M blended`));
  assert.ok(html.includes(`${formatBlendedUsd(initial.paygBlendedPerM)} / 1M blended`));
  assert.ok(html.includes(`$${initial.budgetUsd} non-expiring universal credits`));
  assert.ok(html.includes(`$${initial.paygEquivUsd.toFixed(2)} of tokens for $${initial.budgetUsd}`));
  assert.ok(html.includes(`+${formatCompactTokens(initial.extraTokens)} extra tokens (+$${initial.savedValueUsd.toFixed(2)} value)`));
  assert.ok(html.includes('qwen-4-35b-a3b-uncensored'));
  assert.ok(html.includes('deepseek-v4.1-flash-1214-uncensored-tee'));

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

  // Verify CRO mental accounting flip and progressive disclosure of API slugs.
  assert.ok(html.includes('Effective membership fee: $0'));
  assert.ok(html.includes('100% kept as credits · Never expires · Nothing extra to buy'));
  const heroSection = html.split('<section id="calculator"')[0];
  for (const m of MEMBER_COVERED_MODELS) {
    assert.ok(!heroSection.includes(m.apiId), `Raw API slug "${m.apiId}" should not appear in hero/cards`);
    assert.ok(html.includes(m.apiId), `Expected covered model "${m.apiId}" in plans/index.html`);
  }

  // Verify /plans/ routes all tier CTAs cleanly to /console/balance/?plan=<id> without direct POST subscribe.
  for (const tier of MEMBER_TIERS) {
    assert.ok(html.includes(`/console/balance/?plan=${tier.id}`));
  }
  assert.ok(!pageJs.includes('/v1/plans/subscribe'));

  // Verify console balance handles server-returned tier, 409 conflicts, and 410 plans_replaced_by_member_tiers.
  const balanceJs = readFileSync(join(process.cwd(), 'console/views/balance.js'), 'utf8');
  const balanceHelpersJs = readFileSync(join(process.cwd(), 'console/views/balance-helpers.mjs'), 'utf8');
  assert.ok(balanceJs.includes('res?.subscription?.tier'));
  assert.ok(balanceHelpersJs.includes('plan_idempotency_conflict') && balanceJs.includes('formatPlanSubscribeError'));
  assert.ok(balanceHelpersJs.includes('plans_replaced_by_member_tiers'));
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

test('uncensored legacy plan models remain flagged as no open-access market rate', () => {
  const closed = WHOLESALE_MODELS.filter((m) => m.openMarket === false).map((m) => m.id).sort();
  assert.deepEqual(closed, ['deepseek-v4.1-flash-uncensored', 'qwen4-35b-uncensored']);
  const flash = WHOLESALE_MODELS.find((m) => m.id === 'deepseek-v4.1-flash');
  assert.notEqual(flash.openMarket, false);
});

test('sortMemberModelsByDemand and renderMemberRateRowsHtml follow demand_rank with excluded row pinned last', async () => {
  const { MEMBER_COVERED_MODELS, MEMBER_TIERS } = await import('../src/plans-data.mjs');
  const routerStats = {
    models: [
      { id: 'qwen-4-35b-a3b-abliterated', demand_rank: 1 },
      { id: 'z-ai/glm-5.3', demand_rank: 2 },
      { id: 'deepseek-v4.1-flash-1214-uncensored', demand_rank: 3 },
      { id: 'grok-4-7', demand_rank: 4 },
    ],
  };
  const sorted = sortMemberModelsByDemand(MEMBER_COVERED_MODELS, routerStats);
  assert.deepEqual(sorted.slice(0, 4).map((m) => m.slug), [
    'qwen-4-35b-uncensored',
    'glm-5.3',
    'deepseek-v4.1-flash-1214-uncensored',
    'grok-4.7',
  ]);
  assert.equal(sorted.length, MEMBER_COVERED_MODELS.length);

  const html = renderMemberRateRowsHtml(MEMBER_COVERED_MODELS, MEMBER_TIERS, routerStats);
  const qwenPos = html.indexOf('qwen-4-35b-uncensored');
  const glmPos = html.indexOf('/models/glm-5.3/');
  const excludedPos = html.indexOf('plans-rate-row-excluded');
  assert.ok(qwenPos >= 0 && qwenPos < glmPos && glmPos < excludedPos);
  assert.ok(html.lastIndexOf('<tr') === html.lastIndexOf('<tr class="plans-rate-row-excluded"'));

  // Null routerStats preserves the original order cleanly.
  assert.deepEqual(
    sortMemberModelsByDemand(MEMBER_COVERED_MODELS, null).map((m) => m.apiId),
    MEMBER_COVERED_MODELS.map((m) => m.apiId),
  );
  // Keep /plans/ bundle lightweight and cycle-free: never import models-data.mjs.
  const plansPageSrc = readFileSync(join(process.cwd(), 'src/plans-page.mjs'), 'utf8');
  assert.equal(plansPageSrc.includes('models-data.mjs'), false);
});

test('transformLiveHtml aligns all 4 tier cards, calculator select, and rate table on /plans/ to demand_rank', async () => {
  const { transformLiveHtml } = await import('../scripts/prerender-live.mjs');
  const html = readFileSync(join(process.cwd(), 'plans/index.html'), 'utf8');
  const routerStats = {
    models: [
      { id: 'x-ai/grok-4.7', demand_rank: 1 },
      { id: 'z-ai/glm-5.3', demand_rank: 2 },
    ],
  };
  const out = transformLiveHtml(html, {
    routability: { generated_at: '2026-12-22T00:00:00Z', models: [] },
    rateCard: { models: [] },
    overview: {},
    routerStats,
    plansCatalog: null,
  });

  // 1) All 4 tier card regions place Grok 4.7 first and GLM 5.3 second.
  const cardRegions = [...out.matchAll(/<!--live:member-tier-models-->([\s\S]*?)<!--\/live:member-tier-models-->/g)];
  assert.equal(cardRegions.length, 4, 'Expected 4 tier card model regions');
  for (const [, region] of cardRegions) {
    const names = [...region.matchAll(/<li>[\s\S]*?<span>([\s\S]*?)<\/span>\s*<\/li>/g)].map((m) => m[1].replace(/<[^>]+>/g, '').trim());
    assert.equal(names[0], 'Grok 4.7');
    assert.equal(names[1], 'GLM 5.3');
    assert.equal(names.length, 11);
  }

  // 2) Calculator select options place Grok 4.7 first and GLM 5.3 second.
  const selectMatch = out.match(/<!--live:member-calc-options-->([\s\S]*?)<!--\/live:member-calc-options-->/);
  assert.ok(selectMatch, 'Expected member-calc-options region');
  const optionVals = [...selectMatch[1].matchAll(/<option value="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(optionVals[0], 'x-ai/grok-4.7');
  assert.equal(optionVals[1], 'z-ai/glm-5.3');
  assert.equal(optionVals.length, 11);

  // 3) Rate table tbody places Grok 4.7 first, GLM 5.3 second, and Claude/TEE excluded row last.
  const tbodyMatch = out.match(/<!--live:member-rate-rows-->([\s\S]*?)<!--\/live:member-rate-rows-->/);
  assert.ok(tbodyMatch, 'Expected member-rate-rows region');
  const tbody = tbodyMatch[1];
  const grokPos = tbody.indexOf('/models/grok-4.7/');
  const glmPos = tbody.indexOf('/models/glm-5.3/');
  const excludedPos = tbody.indexOf('plans-rate-row-excluded');
  assert.ok(grokPos >= 0 && grokPos < glmPos && glmPos < excludedPos);
  assert.ok(tbody.lastIndexOf('<tr') === tbody.lastIndexOf('<tr class="plans-rate-row-excluded"'));
});

test('sortMemberModelsByDemand resolves realistic router.json IDs for all 11 covered models', async () => {
  const { MEMBER_COVERED_MODELS } = await import('../src/plans-data.mjs');
  const routerStats = {
    models: [
      { id: 'gpt-6-astra', demand_rank: 1 },
      { id: 'gpt-6-1-sol', demand_rank: 2 },
      { id: 'gpt-6-2-sol', demand_rank: 3 },
      { id: 'deepseek/deepseek-v4-pro-0813', demand_rank: 4 },
      { id: 'x-ai/grok-4-7', demand_rank: 5 },
      { id: 'gpt-6-2-astra', demand_rank: 6 },
      { id: 'zai-org/glm-5-3-abliterated', demand_rank: 7 },
      { id: 'qwen-4-35b-a3b-abliterated', demand_rank: 8 },
      { id: 'z-ai/glm-5-3', demand_rank: 9 },
      { id: 'deepseek/deepseek-v4-1-flash-1214', demand_rank: 10 },
      { id: 'deepseek/deepseek-v4-1-flash-1214-abliterated', demand_rank: 11 },
    ],
  };
  const sorted = sortMemberModelsByDemand(MEMBER_COVERED_MODELS, routerStats);
  assert.deepEqual(
    sorted.map((m) => m.apiId),
    [
      'gpt-6-astra',
      'gpt-6.1-sol',
      'gpt-6.2-sol',
      'deepseek/deepseek-v4-pro-0813',
      'x-ai/grok-4.7',
      'gpt-6.2-astra',
      'zai-org/glm-5.3-uncensored',
      'qwen-4-35b-a3b-uncensored',
      'z-ai/glm-5.3',
      'deepseek/deepseek-v4.1-flash-1214',
      'deepseek/deepseek-v4.1-flash-1214-uncensored',
    ],
  );
});

test('cache-aware legacy plan math matches agent cache mixes', async () => {
  const { computeCachedTokenRange, AGENT_CACHE_MIXES } = await import('../src/plans-data.mjs');
  assert.deepEqual({ ...AGENT_CACHE_MIXES.low }, { promptPct: 0.97, completionPct: 0.03, cachedPct: 0.95 });
  assert.deepEqual({ ...AGENT_CACHE_MIXES.high }, { promptPct: 0.99, completionPct: 0.01, cachedPct: 0.97 });
  for (const tier of WHOLESALE_TIERS) {
    const { low, high } = computeCachedTokenRange(tier.id);
    const expected = `${formatCompactTokens(low)} to ${formatCompactTokens(high)}`;
    assert.equal(tier.headlineTokensCached, expected, `${tier.id} cached headline`);
    assert.ok(high > low && low > computeTokenPower({ tierId: tier.id }).malibuTokens);
  }
  assert.equal(WHOLESALE_TIERS.find((t) => t.id === 'builder').headlineTokensCached, '3.27B to 5.06B');
});

test('cached input bills at the lower of cached and input rate; no cached rate means no comparison', () => {
  const agent = WORKLOAD_PRESETS.agent;
  assert.equal(agent.cachedPct, 0.95);
  const flash = WHOLESALE_MODELS.find((m) => m.id === 'deepseek-v4.1-flash');
  for (const key of ['payg', 't1', 't2']) assert.equal(flash[key].cached, 0.0025);
  const t2 = blendedRatePerMillion(flash.t2, agent);
  assert.ok(Math.abs(t2 - (0.95 * 0.0025 + 0.02 * 0.014 + 0.03 * 0.105)) < 1e-12);
  assert.ok(Number.isNaN(blendedRatePerMillion(flash.boundless, agent)));
  assert.equal(blendedRatePerMillion({ in: 0.01, out: 0.1, cached: 0.05 }, agent),
    0.95 * 0.01 + 0.02 * 0.01 + 0.03 * 0.1);
  const res = computeTokenPower({ tierId: 'builder', workloadId: 'agent' });
  assert.equal(res.boundlessTokens, 0);
  assert.equal(res.multiplier, 0);
  assert.equal(formatCompactTokens(res.malibuTokens), '3.27B');
  // Non-cached presets are unchanged.
  assert.equal(formatCompactTokens(computeTokenPower({ tierId: 'builder' }).malibuTokens), '823M');
});

test('console plan cards show the cache-aware range with the zero-cache floor', async () => {
  const { formatTierTokensLine } = await import('../console/views/balance-helpers.mjs');
  const builder = WHOLESALE_TIERS.find((t) => t.id === 'builder');
  assert.equal(formatTierTokensLine(builder), '3.27B to 5.06B Flash tokens with caching · 823M without');
  assert.equal(formatTierTokensLine({ headlineTokens: '1B' }), '1B Flash tokens');
});

const LIVE_CARD = {
  usd_per_million_credits: 1,
  rows: {
    'z-ai/glm-5.3': { prompt_rate_per_mtok: 600000, completion_rate_per_mtok: 2200000, prompt_cache_hit_rate_per_mtok: 700000 },
    'x-ai/grok-4.7': { prompt_rate_per_mtok: 0, completion_rate_per_mtok: 7490000 },
  },
};

test('withLivePayg prices models from the live rate card and never keeps an old price for a missing row', async () => {
  const { markFallbackRateCard } = await import('../src/rate-card-source.mjs');
  const { withLivePayg, renderMemberRateRowsHtml: rows } = await import('../src/plans-page.mjs');
  const { MEMBER_COVERED_MODELS } = await import('../src/plans-data.mjs');
  const priced = new Map(withLivePayg(MEMBER_COVERED_MODELS, LIVE_CARD).map((m) => [m.apiId, m.payg]));
  assert.deepEqual(priced.get('z-ai/glm-5.3'), { in: 0.6, out: 2.2, cached: 0.6 }, 'cache hits never cost more than the prompt rate');
  assert.equal(priced.get('x-ai/grok-4.7'), null, 'a free or unset leg is not a price');
  assert.equal(priced.get('gpt-6-astra'), null);

  const html = rows(withLivePayg(MEMBER_COVERED_MODELS, LIVE_CARD));
  assert.match(html, /\$0\.600 \/ \$2\.200/);
  assert.doesNotMatch(html, /\$4\.190/, 'a model missing from the live card must not show the fallback price');

  // The plain fallback card lists no routed models: those keep their price.
  const partial = withLivePayg(MEMBER_COVERED_MODELS, markFallbackRateCard({ ...LIVE_CARD }));
  assert.equal(partial.find((m) => m.apiId === 'z-ai/glm-5.3').payg.in, 0.6);
  assert.equal(partial.find((m) => m.apiId === 'gpt-6-astra').payg, undefined);

  const unrelated = { rows: { 'some/other-model': LIVE_CARD.rows['z-ai/glm-5.3'] } };
  for (const card of [null, {}, { rows: {} }, unrelated, { ...LIVE_CARD, usd_per_million_credits: 0 }]) {
    assert.equal(withLivePayg(MEMBER_COVERED_MODELS, card), MEMBER_COVERED_MODELS);
  }
});

test('the build writes live prices into the /plans/ table and calculator options', async () => {
  const { transformLiveHtml } = await import('../scripts/prerender-live.mjs');
  const out = transformLiveHtml(readFileSync(join(process.cwd(), 'plans/index.html'), 'utf8'), {
    routability: { generated_at: '2026-12-22T00:00:00Z', models: [] }, rateCard: LIVE_CARD, overview: {}, plansCatalog: null,
  });
  const region = (name) => out.split(`<!--live:${name}-->`)[1].split(`<!--/live:${name}-->`)[0];
  assert.match(region('member-rate-rows'), /\$0\.600 \/ \$2\.200/);
  assert.match(region('member-calc-options'), /<option value="z-ai\/glm-5\.3" data-payg="0\.6,2\.2,0\.6">GLM 5\.3 \(\$0\.600 \/ \$2\.200\)</);
});
