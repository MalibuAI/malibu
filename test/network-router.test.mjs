import assert from 'node:assert/strict';
import test from 'node:test';

import {
  countLiveModels,
  mergeRouterStats,
  normalizeRouterModels,
  todayPaceSummary,
} from '../src/network-router.mjs';

test('mergeRouterStats returns overview unchanged when router feed is missing or empty', () => {
  const base = {
    generated_at: '2026-12-06T05:00:00Z',
    network: {
      tokens_served_total: 1_850_000_000,
      tokens_in_total: 1_800_000_000,
      tokens_out_total: 50_000_000,
      requests_total: 2_070_000,
      nodes_online: 5,
      models_serving: 4,
    },
    timeseries: {
      daily_90d: {
        points: [
          { t: '2026-12-04', requests: 100, input_tokens: 1_000_000, output_tokens: 20_000 },
        ],
      },
    },
  };

  assert.equal(mergeRouterStats(base, null), base);
  assert.equal(mergeRouterStats(base, undefined), base);
  assert.equal(mergeRouterStats(base, {}), base);
});

test('mergeRouterStats adds routed totals, 24h velocity, models count, and merges daily points', () => {
  const base = {
    generated_at: '2026-12-06T05:00:00Z',
    network: {
      tokens_served_total: 1_850_000_000,
      tokens_in_total: 1_800_000_000,
      tokens_out_total: 50_000_000,
      requests_total: 2_070_000,
      nodes_online: 5,
      models_serving: 4,
    },
    timeseries: {
      daily_90d: {
        points: [
          { t: '2026-12-03', requests: 50, input_tokens: 500_000, output_tokens: 10_000 },
          { t: '2026-12-04', requests: 100, input_tokens: 1_000_000, output_tokens: 20_000 },
        ],
      },
    },
  };

  const router = {
    generated_at: '2026-12-06T05:01:00Z',
    tokens_in_total: 500_000_000,
    tokens_out_total: 2_000_000,
    tokens_total: 502_000_000,
    requests_total: 2_500,
    tokens_24h: 465_000_000,
    requests_24h: 2_100,
    today_utc: {
      t: '2026-12-06',
      tokens: 320_000_000,
      input_tokens: 319_000_000,
      output_tokens: 1_000_000,
      requests: 1_050,
      elapsed_seconds: 21_600,
    },
    models: [
      { id: 'deepseek-v4.1-flash-uncensored', name: 'DeepSeek V4.1 Flash Uncensored', modality: 'text', uncensored: true, tee: false, tokens_24h: 400_000_000, requests_24h: 1_800 },
      { id: 'seedance-2.5', name: 'Seedance 2.5', modality: 'video', uncensored: false, tee: false, tokens_24h: 0, requests_24h: 12 },
    ],
    daily_90d: {
      points: [
        { t: '2026-12-04', requests: 250, input_tokens: 6_000_000, output_tokens: 40_000 },
        { t: '2026-12-05', requests: 1_200, input_tokens: 170_000_000, output_tokens: 1_300_000 },
      ],
    },
  };

  const merged = mergeRouterStats(base, router);
  assert.equal(merged.network.tokens_served_total, 2_352_000_000);
  assert.equal(merged.network.tokens_in_total, 2_300_000_000);
  assert.equal(merged.network.tokens_out_total, 52_000_000);
  assert.equal(merged.network.requests_total, 2_072_500);
  assert.equal(merged.network.tokens_24h, 465_000_000);
  assert.equal(merged.network.requests_24h, 2_100);
  assert.equal(merged.network.models_total_count, 6);
  assert.equal(merged.network.nodes_online, 5);
  assert.equal(merged.router.models.length, 2);
  assert.equal(merged.router.today_utc.projected_tokens, 1_280_000_000);

  assert.deepEqual(merged.timeseries.daily_90d.points, [
    { t: '2026-12-03', requests: 50, input_tokens: 500_000, output_tokens: 10_000 },
    { t: '2026-12-04', requests: 350, input_tokens: 7_000_000, output_tokens: 60_000 },
    { t: '2026-12-05', requests: 1_200, input_tokens: 170_000_000, output_tokens: 1_300_000 },
  ]);

  assert.equal(base.network.tokens_served_total, 1_850_000_000);
  assert.equal(base.timeseries.daily_90d.points.length, 2);
});

test('todayPaceSummary suppresses pace extrapolation in the first 30 minutes of UTC day', () => {
  const early = todayPaceSummary({ t: '2026-12-06', tokens: 5_000_000, requests: 20, elapsed_seconds: 900 });
  assert.equal(early.tokens, 5_000_000);
  assert.equal(early.projected_tokens, null);

  const later = todayPaceSummary({ t: '2026-12-06', tokens: 100_000_000, requests: 200, elapsed_seconds: 21_600 });
  assert.equal(later.projected_tokens, 400_000_000);
});

test('normalizeRouterModels deduplicates and defaults invalid modalities to text', () => {
  const models = normalizeRouterModels([
    { id: 'm1', name: 'Model One', modality: 'unknown', uncensored: true, tee: false, tokens_24h: 1000 },
    { id: 'm1', name: 'Duplicate', modality: 'video' },
    { id: '', name: 'Empty' },
  ]);
  assert.equal(models.length, 1);
  assert.equal(models[0].modality, 'text');
  assert.equal(models[0].uncensored, true);
});

test('mergeRouterStats ignores negative or invalid router numbers', () => {
  const base = {
    network: {
      tokens_served_total: 100,
      tokens_in_total: 80,
      tokens_out_total: 20,
      requests_total: 10,
    },
  };
  const bad = {
    tokens_total: -500,
    tokens_in_total: 'NaN',
    tokens_out_total: null,
    requests_total: -1,
    daily_90d: { points: [{ t: 'not-a-date', requests: 5, input_tokens: 10, output_tokens: 2 }] },
  };
  const merged = mergeRouterStats(base, bad);
  assert.equal(merged.network.tokens_served_total, 100);
  assert.equal(merged.network.requests_total, 10);
  assert.deepEqual(merged.timeseries.daily_90d.points, []);
});

test('countLiveModels filters offline/unknown Mac and router entries and falls back cleanly on empty health', () => {
  const router = {
    models: [
      { id: 'deepseek-v4.1-flash' },
      { id: 'glm-5.3-flash-uncensored', state: 'operational' },
      { id: 'stale-router', state: 'offline' },
      { id: 'unknown-router', state: 'unknown' },
    ],
  };
  const healthModels = [
    { modelId: 'm1', state: 'operational' },
    { modelId: 'm2', state: 'redundant' },
    { modelId: 'm3', state: 'offline' },
  ];

  // Live health excludes offline Mac (2) + excludes offline/unknown router (2) = 4, overriding stale server total.
  const live = countLiveModels({
    overviewNetwork: { models_serving: 2, models_total_count: 99 },
    router,
    healthModels,
  });
  assert.deepEqual(live, { total: 4, macCount: 2, routerCount: 2 });

  // Empty health array falls back to server models_total_count so transient empty payloads do not drop count.
  const emptyHealth = countLiveModels({
    overviewNetwork: { models_serving: 2, models_total_count: 77 },
    router,
    healthModels: [],
  });
  assert.deepEqual(emptyHealth, { total: 77, macCount: 2, routerCount: 2 });

  // Without healthModels (homepage), falls back to models_total_count or models_serving + filtered routerCount.
  const noHealth = countLiveModels({
    overviewNetwork: { models_serving: 2 },
    router,
  });
  assert.deepEqual(noHealth, { total: 4, macCount: 2, routerCount: 2 });
});

test('normalizeRouterModels passes through positive integer demand_rank and dedupes case-insensitively', () => {
  const models = normalizeRouterModels([
    { id: 'DeepSeek-V4.1-Flash', name: 'DeepSeek V4.1 Flash', demand_rank: 2, tokens_24h: 100 },
    { id: 'deepseek-v4.1-flash', name: 'Duplicate Lowercase', demand_rank: 1, tokens_24h: 999 },
    { id: 'glm-5.3', name: 'GLM 5.3', demand_rank: 0 },
    { id: 'gpt-6.2-astra', name: 'GPT-6.2 Astra', demand_rank: -3 },
    { id: 'gemini-4-neon', name: 'Gemini 4 Neon', demand_rank: 'not-a-number' },
    { id: 'kimi-k3', name: 'Kimi K3', demand_rank: 3.9 },
  ]);
  assert.equal(models.length, 5);
  assert.equal(models[0].id, 'DeepSeek-V4.1-Flash');
  assert.equal(models[0].demand_rank, 2);
  assert.equal('demand_rank' in models[1], false);
  assert.equal('demand_rank' in models[2], false);
  assert.equal('demand_rank' in models[3], false);
  assert.equal(models[4].demand_rank, 3);
});
