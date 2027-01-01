import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import {
  FAMILY_REGISTRY,
  buildDailyVolumeView,
  buildTopModelsLeaderboard,
  classifyModelFamily,
  classifyRouteClass,
  computeDailyChartGeometry,
  computeMarketShare,
  formatRankingsValue,
  formatSharePct,
} from '../src/network-rankings.mjs';

test('buildDailyVolumeView computes exact window sums, averages over completed UTC days, and today projection bars', () => {
  const series = {
    points: [
      { t: '2026-12-25', requests: 100_000, input_tokens: 10_000_000_000, output_tokens: 500_000_000 },
      { t: '2026-12-26', requests: 150_000, input_tokens: 18_000_000_000, output_tokens: 1_000_000_000 },
      { t: '2026-12-27', requests: 200_000, input_tokens: 21_000_000_000, output_tokens: 1_500_000_000 },
    ],
  };
  const todayUtc = {
    t: '2026-12-28',
    requests: 120_000,
    input_tokens: 14_000_000_000,
    output_tokens: 800_000_000,
    tokens: 14_800_000_000,
    elapsed_seconds: 43_200,
    projected_tokens: 29_600_000_000,
    projected_requests: 240_000,
  };

  const view = buildDailyVolumeView(series, todayUtc, 7);
  assert.equal(view.bars.length, 4);
  assert.equal(view.completeCount, 3);
  assert.equal(view.hasToday, true);
  assert.equal(view.totals.inputTokens, 63_000_000_000);
  assert.equal(view.totals.outputTokens, 3_800_000_000);
  assert.equal(view.totals.tokens, 66_800_000_000);
  assert.equal(view.totals.requests, 570_000);
  // Daily average is over the 3 completed UTC days: (10.5B + 19B + 22.5B) / 3 = 17.33B
  assert.equal(view.totals.avgDailyTokens, Math.round(52_000_000_000 / 3));

  const geo = computeDailyChartGeometry(view.bars, { metric: 'tokens' });
  assert.equal(geo.items.length, 4);
  assert.ok(geo.maxVal >= 29_600_000_000);
  assert.ok(geo.items[3].projY !== null);
  assert.equal(geo.xTicks.at(-1).label, 'Today');
});

test('computeMarketShare aggregates canonicalized families and route classes summing to 100%', () => {
  const models = [
    { id: 'deepseek-v4-1-flash-1214-uncensored', name: 'DeepSeek V4 1 Flash 1214 Uncensored', modality: 'text', uncensored: true, tokens_24h: 12_000_000_000, requests_24h: 80_000 },
    { id: 'deepseek-v4.1-flash-1214-uncensored', name: 'DeepSeek V4.1 Flash 1214 Uncensored', modality: 'text', uncensored: true, tokens_24h: 3_000_000_000, requests_24h: 50_000 },
    { id: 'deepseek-v4.1-flash-1214', name: 'DeepSeek V4.1 Flash 1214', modality: 'text', uncensored: false, tokens_24h: 15_000_000_000, requests_24h: 90_000 },
    { id: 'glm-5.3-uncensored', name: 'GLM 5.3 Uncensored', modality: 'text', uncensored: true, tokens_24h: 6_000_000_000, requests_24h: 20_000 },
    { id: 'deepseek-v4.1-flash-1214-uncensored-tee', name: 'DeepSeek V4.1 Flash 1214 Uncensored TEE', modality: 'text', uncensored: true, tee: true, tokens_24h: 4_000_000_000, requests_24h: 10_000 },
  ];

  const byFamily = computeMarketShare(models, { metric: 'tokens', window: '24h', groupBy: 'family' });
  assert.equal(byFamily.total, 40_000_000_000);
  assert.equal(byFamily.rows.length, 2);
  assert.equal(byFamily.rows[0].id, 'deepseek');
  assert.equal(byFamily.rows[0].modelCount, 3); // 2 aliases merged + 1 stock + 1 TEE = 3 canonical models
  assert.equal(byFamily.rows[0].sharePct, 85);
  assert.equal(byFamily.rows[1].id, 'glm');
  assert.equal(byFamily.rows[1].sharePct, 15);

  const byRoute = computeMarketShare(models, { metric: 'tokens', window: '24h', groupBy: 'route' });
  const pctSum = byRoute.rows.reduce((s, r) => s + r.sharePct, 0);
  assert.ok(Math.abs(pctSum - 100) < 1e-6);
  assert.equal(byRoute.rows[0].id, 'uncensored'); // 15B + 6B = 21B (52.5%)
  assert.equal(byRoute.rows[1].id, 'standard');   // 15B (37.5%)
  assert.equal(byRoute.rows[2].id, 'tee');        // 4B (10.0%)
});

test('buildTopModelsLeaderboard deduplicates aliases, sorts by metric, filters by category/search, and attaches KBF & telemetry', () => {
  const models = [
    { id: 'deepseek-v4-1-flash-1214-uncensored', tokens_24h: 12_000, requests_24h: 80, tokens_total: 40_000, requests_total: 200, uncensored: true },
    { id: 'deepseek-v4.1-flash-1214-uncensored', tokens_24h: 3_000, requests_24h: 50, tokens_total: 10_000, requests_total: 100, uncensored: true },
    { id: 'deepseek-v4.1-flash-1214', tokens_24h: 14_500, requests_24h: 200, tokens_total: 60_000, requests_total: 500, uncensored: false },
    { id: 'seedance-2.5', modality: 'video', tokens_24h: 0, requests_24h: 45, tokens_total: 0, requests_total: 300 },
  ];
  const verifyBundle = {
    services: [
      { service_slug: 'deepseek-v4-1-flash-1214-uncensored', status: 'VERIFIED' },
    ],
  };

  const byTokens = buildTopModelsLeaderboard(models, { metric: 'tokens', window: '24h', verifyBundle });
  assert.equal(byTokens.rows.length, 3);
  assert.equal(byTokens.rows[0].id, 'deepseek-v4.1-flash-1214-uncensored');
  assert.equal(byTokens.rows[0].tokens, 15_000);
  assert.equal(byTokens.rows[0].verifyStatus, 'VERIFIED');
  assert.equal(byTokens.rows[1].id, 'deepseek-v4.1-flash-1214');

  const byRequests = buildTopModelsLeaderboard(models, { metric: 'requests', window: '24h' });
  assert.equal(byRequests.rows[0].id, 'deepseek-v4.1-flash-1214');
  assert.equal(byRequests.rows[0].requests, 200);
  assert.equal(byRequests.rows[1].id, 'deepseek-v4.1-flash-1214-uncensored');
  assert.equal(byRequests.rows[1].requests, 130);

  const mediaOnly = buildTopModelsLeaderboard(models, { metric: 'requests', window: '24h', filter: 'media' });
  assert.equal(mediaOnly.rows.length, 1);
  assert.equal(mediaOnly.rows[0].id, 'seedance-2.5');

  assert.equal(classifyModelFamily('claude-sonnet-5.5').id, 'claude');
  assert.equal(classifyModelFamily('veo-3.1-fast').id, 'google');
  assert.equal(classifyModelFamily('nano-banana-pro').id, 'google');
  assert.equal(classifyModelFamily('gpt-image-2').id, 'openai');
  assert.equal(classifyModelFamily('seedance-2.5').id, 'studio-media');
  assert.equal(classifyModelFamily('kling-3').id, 'studio-media');
  assert.equal(classifyModelFamily('kling-4.5-preview').id, 'studio-media');
  assert.equal(classifyModelFamily('xiaomi/mimo-v2.6-pro').id, 'xiaomi');
  assert.equal(classifyModelFamily('qwen-4-35b-uncensored').id, 'qwen');
  assert.equal(classifyRouteClass({ id: 'x-tee', tee: true, modality: 'text' }).id, 'tee');
  assert.equal(formatRankingsValue(15_220_000_000, 'tokens'), '15.22B');
  assert.equal(formatRankingsValue(276_432, 'requests'), '276.4K');
  assert.equal(formatSharePct(47.84), '47.8%');

  for (const fam of FAMILY_REGISTRY) {
    if (fam.logo) {
      assert.equal(existsSync(join(process.cwd(), 'public', fam.logo)), true, `missing logo ${fam.logo}`);
    }
  }

  // Empty liveModels payload falls back to m.state instead of marking every model Standby;
  // provider_count: 0 marks offline; canonicalized telemetry joins across vendor-prefixed keys.
  const telemetryMap = new Map([
    ['tencent/hy4.1-flash', { state: 'live', ttftMedianMs: 420, tokPerSecMedian: 85 }],
  ]);
  const emptyLiveBoard = buildTopModelsLeaderboard(
    [
      { id: 'tencent/hy4.1-flash', tokens_24h: 1000, requests_24h: 10 },
      { id: 'retired-v1', state: 'offline', tokens_24h: 0, requests_24h: 0, tokens_total: 500, requests_total: 5 },
    ],
    {
      liveModels: { data: [] },
      modelStats: { models: telemetryMap },
    },
  );
  assert.equal(emptyLiveBoard.rows[0].id, 'hy4.1-flash');
  assert.equal(emptyLiveBoard.rows[0].available, true);
  assert.equal(emptyLiveBoard.rows[0].telemetry?.ttftMedianMs, 420);
  assert.equal(emptyLiveBoard.rows[1].available, false);

  const provZeroBoard = buildTopModelsLeaderboard(
    [{ id: 'hy4.1-flash', tokens_24h: 1000, requests_24h: 10 }],
    { liveModels: { data: [{ id: 'hy4.1-flash', provider_count: 0 }] } },
  );
  assert.equal(provZeroBoard.rows[0].available, false);

  // Extra reasoning tokens in today_utc do not inflate bar.inputTokens
  const reasoningView = buildDailyVolumeView(
    { points: [] },
    { t: '2026-12-28', input_tokens: 10_000, output_tokens: 5_000, tokens: 35_000, requests: 5 },
    30,
  );
  assert.equal(reasoningView.todayBar.inputTokens, 10_000);
  assert.equal(reasoningView.todayBar.outputTokens, 5_000);
  assert.equal(reasoningView.todayBar.tokens, 35_000);
  assert.equal(reasoningView.totals.tokens, 35_000);
});
