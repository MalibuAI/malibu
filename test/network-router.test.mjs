import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ROUTER_SLUG_ALIASES,
  canonicalizeRouterModels,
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

test('mergeRouterStats deduplicates overlapping routed totals and daily points when overview includes routed counters', () => {
  const base = {
    generated_at: '2026-12-23T09:40:00Z',
    network: {
      tokens_served_total: 65_000_000_000,
      tokens_in_total: 63_700_000_000,
      tokens_out_total: 1_300_000_000,
      requests_total: 3_000_000,
      routed_tokens_in_total: 61_500_000_000,
      routed_tokens_out_total: 500_000_000,
      routed_requests_total: 600_000,
      nodes_online: 3,
      models_serving: 2,
    },
    timeseries: {
      daily_90d: {
        points: [
          { t: '2026-12-08', requests: 20_000, input_tokens: 15_000_000, output_tokens: 1_000_000 },
          { t: '2026-12-14', requests: 33_000, input_tokens: 270_000_000, output_tokens: 12_000_000 },
          { t: '2026-12-22', requests: 178_000, input_tokens: 15_500_000_000, output_tokens: 200_000_000 },
        ],
      },
    },
  };

  const router = {
    generated_at: '2026-12-23T09:41:00Z',
    tokens_in_total: 66_800_000_000,
    tokens_out_total: 600_000_000,
    tokens_total: 67_400_000_000,
    requests_total: 900_000,
    daily_90d: {
      points: [
        { t: '2026-12-14', requests: 19_000, input_tokens: 90_000_000, output_tokens: 3_000_000 },
        { t: '2026-12-22', requests: 204_000, input_tokens: 17_100_000_000, output_tokens: 140_000_000 },
        { t: '2026-12-23', requests: 47_000, input_tokens: 4_000_000_000, output_tokens: 25_000_000 },
      ],
    },
  };

  const merged = mergeRouterStats(base, router);
  assert.equal(merged.network.tokens_served_total, 70_400_000_000);
  assert.equal(merged.network.tokens_in_total, 69_000_000_000);
  assert.equal(merged.network.tokens_out_total, 1_400_000_000);
  assert.equal(merged.network.requests_total, 3_300_000);

  assert.deepEqual(merged.timeseries.daily_90d.points, [
    { t: '2026-12-08', requests: 20_000, input_tokens: 15_000_000, output_tokens: 1_000_000 },
    { t: '2026-12-14', requests: 33_000, input_tokens: 270_000_000, output_tokens: 12_000_000 },
    { t: '2026-12-22', requests: 204_000, input_tokens: 17_100_000_000, output_tokens: 200_000_000 },
    { t: '2026-12-23', requests: 47_000, input_tokens: 4_000_000_000, output_tokens: 25_000_000 },
  ]);
});

test('mergeRouterStats never drops totals below overview when router snapshot lags behind overview routed counters', () => {
  const base = {
    network: {
      tokens_served_total: 15_000,
      tokens_in_total: 12_000,
      tokens_out_total: 3_000,
      requests_total: 60,
      routed_tokens_in_total: 10_000,
      routed_tokens_out_total: 2_000,
      routed_requests_total: 50,
    },
  };
  const laggingRouter = {
    tokens_total: 8_000,
    tokens_in_total: 7_000,
    tokens_out_total: 1_000,
    requests_total: 30,
  };

  const merged = mergeRouterStats(base, laggingRouter);
  assert.equal(merged.network.tokens_served_total, 15_000);
  assert.equal(merged.network.tokens_in_total, 12_000);
  assert.equal(merged.network.tokens_out_total, 3_000);
  assert.equal(merged.network.requests_total, 60);
});

test('mergeRouterStats reconciles all-time totals so 30d/90d + today UTC never exceeds all-time when router.json raw history is pruned', () => {
  // Mirrors the real Dec 28 discrepancy: overview has 90d history (126.9B) + partial today (10.5B) = 137.4B,
  // while router.json has only 7d raw history (107.2B) + today live (15.0B) = 122.2B (< baseRoutedTotal 134.0B),
  // yet Dec 22-27 in router.json had +17.3B more wholesale traffic than overview.
  const base = {
    network: {
      tokens_served_total: 137_400_000_000,
      tokens_in_total: 135_500_000_000,
      tokens_out_total: 1_900_000_000,
      requests_total: 3_650_000,
      routed_tokens_in_total: 133_000_000_000,
      routed_tokens_out_total: 1_000_000_000,
      routed_requests_total: 1_150_000,
      models_serving: 0,
    },
    timeseries: {
      daily_90d: {
        points: [
          { t: '2026-12-19', requests: 125_000, input_tokens: 13_000_000_000, output_tokens: 100_000_000 },
          { t: '2026-12-20', requests: 138_000, input_tokens: 14_600_000_000, output_tokens: 100_000_000 },
          { t: '2026-12-21', requests: 130_000, input_tokens: 11_600_000_000, output_tokens: 100_000_000 },
          { t: '2026-12-26', requests: 123_000, input_tokens: 43_000_000_000, output_tokens: 800_000_000 },
          { t: '2026-12-27', requests: 88_000, input_tokens: 43_000_000_000, output_tokens: 600_000_000 },
        ],
      },
    },
  };
  const router = {
    tokens_in_total: 121_000_000_000,
    tokens_out_total: 1_200_000_000,
    tokens_total: 122_200_000_000,
    requests_total: 1_210_000,
    tokens_24h: 31_650_000_000,
    requests_24h: 276_073,
    today_utc: {
      t: '2026-12-28',
      requests: 150_000,
      input_tokens: 14_900_000_000,
      output_tokens: 120_000_000,
      tokens: 15_020_000_000,
      elapsed_seconds: 39_000,
    },
    daily_90d: {
      points: [
        { t: '2026-12-26', requests: 182_000, input_tokens: 51_000_000_000, output_tokens: 900_000_000 },
        { t: '2026-12-27', requests: 180_000, input_tokens: 52_000_000_000, output_tokens: 700_000_000 },
      ],
    },
  };

  const merged = mergeRouterStats(base, router);
  const windowSum = merged.timeseries.daily_90d.points.reduce(
    (s, p) => s + p.input_tokens + p.output_tokens,
    0,
  ) + merged.router.today_utc.tokens;

  assert.ok(
    merged.network.tokens_served_total >= windowSum,
    `expected all-time (${merged.network.tokens_served_total}) >= 90d+today (${windowSum})`,
  );
  assert.equal(
    merged.network.tokens_in_total + merged.network.tokens_out_total,
    merged.network.tokens_served_total,
  );
});

test('canonicalizeRouterModels merges hyphen/dot/vendor aliases while keeping TEE SKUs distinct and countLiveModels respects /v1/models availability', () => {
  const raw = [
    { id: 'deepseek-v4-1-flash-1214-uncensored', name: 'DeepSeek V4 1 Flash 1214 Uncensored', tokens_24h: 12_000, requests_24h: 80, tokens_total: 20_000, requests_total: 100, uncensored: true, demand_rank: 1 },
    { id: 'deepseek-v4.1-flash-1214-uncensored', name: 'DeepSeek V4.1 Flash 1214 Uncensored', tokens_24h: 3_000, requests_24h: 50, tokens_total: 30_000, requests_total: 200, uncensored: true, demand_rank: 1 },
    { id: 'deepseek-v4.1-flash-1214-uncensored-tee', name: 'DeepSeek V4.1 Flash 1214 Uncensored TEE', tokens_24h: 500, requests_24h: 5, tokens_total: 1_000, requests_total: 10, uncensored: true, tee: true },
    { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5 5', tokens_24h: 100, requests_24h: 4, tokens_total: 400, requests_total: 10 },
    { id: 'claude-sonnet-5.5', name: 'Claude Sonnet 5.5', tokens_24h: 50, requests_24h: 2, tokens_total: 100, requests_total: 5 },
    { id: 'offline-legacy-slug', name: 'Offline Legacy', tokens_24h: 0, requests_24h: 0, tokens_total: 0, requests_total: 0 },
  ];

  const canon = canonicalizeRouterModels(raw);
  assert.equal(canon.length, 4);
  const ds = canon.find((m) => m.id === 'deepseek-v4.1-flash-1214-uncensored');
  assert.equal(ds.name, 'DeepSeek V4.1 Flash 1214 Uncensored');
  assert.equal(ds.tokens_24h, 15_000);
  assert.equal(ds.tokens_total, 50_000);
  assert.equal(ds.requests_24h, 130);
  assert.equal(ds.tee, false);

  const dsTee = canon.find((m) => m.id === 'deepseek-v4.1-flash-1214-uncensored-tee');
  assert.ok(dsTee);
  assert.equal(dsTee.tee, true);

  const claude = canon.find((m) => m.id === 'claude-sonnet-5.5');
  assert.equal(claude.name, 'Claude Sonnet 5.5');
  assert.equal(claude.tokens_24h, 150);

  const counted = countLiveModels({
    overviewNetwork: { models_serving: 0 },
    router: {
      models: [
        ...raw,
        { id: 'tencent/hy4.1-flash', name: 'Tencent HY4.1 Flash', tokens_24h: 10, requests_24h: 1, tokens_total: 10, requests_total: 1 },
        { id: 'hy4.1-flash', name: 'HY4.1 Flash', tokens_24h: 20, requests_24h: 2, tokens_total: 20, requests_total: 2 },
        { id: 'minimax/h3-max/image-to-video', name: 'MiniMax H3 Max Image-to-Video', tokens_24h: 5, requests_24h: 1, tokens_total: 5, requests_total: 1 },
        { id: 'minimax-h3-max-image-to-video', name: 'MiniMax H3 Max Image-to-Video', tokens_24h: 15, requests_24h: 2, tokens_total: 15, requests_total: 2 },
        { id: 'qwen-3.8-27b', name: 'Qwen 3.8 27B', tee: true, tokens_24h: 8, requests_24h: 1, tokens_total: 8, requests_total: 1 },
        { id: 'qwen-3-8-27b', name: 'Qwen 3 8 27B', tee: true, tokens_24h: 4, requests_24h: 1, tokens_total: 4, requests_total: 1 },
        { id: 'qwen3.8-27b', name: 'Qwen 3.8 27B', tee: true, tokens_24h: 12, requests_24h: 2, tokens_total: 12, requests_total: 2 },
      ],
    },
    healthModels: [
      { model_id: 'Solstice-AI/GLM-5.3-Flash-UNCENSORED-mlx-oQ4e-DFlash2', state: 'operational' },
    ],
    liveModels: {
      data: [
        { id: 'malibu/auto', available: true },
        { id: 'deepseek-v4.1-flash-1214-uncensored', available: true },
        { id: 'deepseek-v4.1-flash-1214-uncensored-free', available: true, free_access: { quota_group: 'free_1m_daily' } },
        { id: 'deepseek-v4.1-flash-1214-uncensored-tee', available: true },
        { id: 'claude-sonnet-5.5', available: true },
        { id: 'hy4.1-flash', available: true },
        { id: 'minimax-h3-max-image-to-video', available: true, pricing: { unit: 'second' } },
        { id: 'qwen3.8-27b', available: true },
        { id: 'offline-legacy-slug', available: false },
      ],
    },
  });
  // Excludes malibu/auto, -free quota wrapper, available:false, and does not double-count healthModels MLX ID -> 6 distinct live models.
  assert.deepEqual(counted, { total: 6, macCount: 1, routerCount: 5 });

  const vendorCanon = canonicalizeRouterModels([
    { id: 'tencent/hy4.1-flash', tokens_24h: 10 },
    { id: 'hy4.1-flash', tokens_24h: 20 },
    { id: 'minimax/h3-max/image-to-video', tokens_24h: 5 },
    { id: 'minimax-h3-max-image-to-video', tokens_24h: 15 },
    { id: 'qwen-3-8-27b', tee: true, tokens_24h: 4 },
    { id: 'qwen-3.8-27b', tee: true, tokens_24h: 8 },
    { id: 'qwen3.8-27b', tee: true, tokens_24h: 12 },
  ]);
  assert.equal(vendorCanon.length, 3);
  assert.equal(vendorCanon.find((m) => m.id === 'hy4.1-flash')?.tokens_24h, 30);
  assert.equal(vendorCanon.find((m) => m.id === 'minimax-h3-max-image-to-video')?.tokens_24h, 20);
  const mergedQwen = vendorCanon.find((m) => m.id === 'qwen3.8-27b');
  assert.equal(mergedQwen?.tokens_24h, 24);
  assert.equal(mergedQwen?.tee, true);

  // Distinct -tee SKUs and unstripped org/model IDs never merge with one another.
  const distinctTee = canonicalizeRouterModels([
    { id: 'deepseek-v4.1-flash-1214-uncensored-tee', tee: true, tokens_24h: 100 },
    { id: 'nousresearch/hermes-4-405b-tee', tee: true, tokens_24h: 250 },
  ]);
  assert.equal(distinctTee.length, 2);
  assert.equal(distinctTee[0].id, 'deepseek-v4.1-flash-1214-uncensored-tee');
  assert.equal(distinctTee[1].id, 'nousresearch/hermes-4-405b-tee');
});

test('mergeRouterStats avoids UTC midnight double-counting, floors empty daily_90d against today_utc, and keeps extra reasoning tokens off tokens_in_total', () => {
  // 1. UTC midnight skew: overview still at 2026-12-27T23:59:50Z (tokens_served_total=1,700M includes 500M on 12-27,
  // while daily_90d ends at 12-26 with 1,000M and pre-90d=200M), router.json at 2026-12-28T00:00:10Z (daily_90d has 12-27=500M, today_utc 12-28=1M).
  const ovMidnight = {
    generated_at: '2026-12-27T23:59:50Z',
    network: {
      tokens_served_total: 1_700_000_000,
      tokens_in_total: 1_400_000_000,
      tokens_out_total: 300_000_000,
      requests_total: 1_700,
      routed_tokens_in_total: 1_400_000_000,
      routed_tokens_out_total: 300_000_000,
      routed_requests_total: 1_700,
    },
    timeseries: {
      daily_90d: {
        points: [
          { t: '2026-12-26', requests: 1_000, input_tokens: 800_000_000, output_tokens: 200_000_000 },
        ],
      },
    },
  };
  const routerMidnight = {
    generated_at: '2026-12-28T00:00:10Z',
    tokens_total: 1_701_000_000,
    tokens_in_total: 1_400_800_000,
    tokens_out_total: 300_200_000,
    requests_total: 1_710,
    daily_90d: {
      points: [
        { t: '2026-12-27', requests: 500, input_tokens: 400_000_000, output_tokens: 100_000_000 },
      ],
    },
    today_utc: {
      t: '2026-12-28',
      requests: 10,
      input_tokens: 800_000,
      output_tokens: 200_000,
      tokens: 1_000_000,
      elapsed_seconds: 10,
    },
  };
  const mergedMidnight = mergeRouterStats(ovMidnight, routerMidnight);
  assert.equal(mergedMidnight.network.tokens_served_total, 1_701_000_000);
  assert.equal(mergedMidnight.network.requests_total, 1_710);

  // 2. Empty daily_90d with non-zero today_utc: all-time must never fall below today_utc,
  // and extra reasoning tokens (tokens > input + output) must not inflate tokens_in_total.
  const ovEmptyDaily = {
    network: {
      tokens_served_total: 100_000,
      tokens_in_total: 80_000,
      tokens_out_total: 20_000,
      requests_total: 50,
      routed_tokens_in_total: 80_000,
      routed_tokens_out_total: 20_000,
      routed_requests_total: 50,
    },
    timeseries: { daily_90d: { points: [] } },
  };
  const routerTodayOnly = {
    tokens_total: 200_000,
    tokens_in_total: 160_000,
    tokens_out_total: 40_000,
    requests_total: 100,
    daily_90d: { points: [] },
    today_utc: {
      t: '2026-12-28',
      requests: 180,
      input_tokens: 300_000,
      output_tokens: 50_000,
      tokens: 400_000, // +50k extra reasoning tokens beyond in+out
      elapsed_seconds: 3600,
    },
  };
  const mergedEmpty = mergeRouterStats(ovEmptyDaily, routerTodayOnly);
  assert.equal(mergedEmpty.network.tokens_served_total, 400_000);
  assert.equal(mergedEmpty.network.tokens_in_total, 300_000);
  assert.equal(mergedEmpty.network.tokens_out_total, 50_000);
  assert.equal(mergedEmpty.network.requests_total, 180);
});

test('TEE verification isolation, non-TEE mixed alias safety, and pool-only overview without generated_at', async () => {
  const { buildTopModelsLeaderboard } = await import('../src/network-rankings.mjs');
  // Non-TEE row must never inherit a TEE service's VERIFIED status, and unknown verify statuses sanitize to UNVERIFIED.
  const teeVerifyBoard = buildTopModelsLeaderboard(
    [
      { id: 'deepseek-v4.1-flash-1214-uncensored', tokens_24h: 1000, requests_24h: 10 },
      { id: 'deepseek-v4.1-flash-1214-uncensored-tee', tee: true, tokens_24h: 500, requests_24h: 5 },
    ],
    {
      verifyBundle: {
        services: [
          { service_slug: 'deepseek-v4.1-flash-1214-uncensored-tee', status: 'VERIFIED' },
          { service_slug: 'deepseek-v4.1-flash-1214-uncensored', status: '<script>bad</script>' },
        ],
      },
    },
  );
  assert.equal(teeVerifyBoard.rows[0].verifyStatus, 'UNVERIFIED');
  assert.equal(teeVerifyBoard.rows[1].verifyStatus, 'VERIFIED');

  // Mixed tee=false + tee=true on a non-'-tee' slug must never contaminate the merged row with tee=true.
  const mixedNonTee = canonicalizeRouterModels([
    { id: 'qwen-3.8-27b', tee: false, tokens_24h: 90 },
    { id: 'qwen3.8-27b', tee: true, tokens_24h: 10 },
  ]);
  assert.equal(mixedNonTee.length, 1);
  assert.equal(mixedNonTee[0].tee, false);
  assert.equal(mixedNonTee[0].tokens_24h, 100);

  // Every alias key in ROUTER_SLUG_ALIASES preserves -tee parity and never maps one -tee SKU onto a different -tee SKU.
  for (const [aliasKey, target] of Object.entries(ROUTER_SLUG_ALIASES)) {
    assert.equal(/-tee$/i.test(aliasKey), /-tee$/i.test(target.id), `TEE parity mismatch on ${aliasKey}`);
    if (/-tee$/i.test(aliasKey)) {
      assert.equal(aliasKey.replace(/^[^/]+\//, ''), target.id, `cross-SKU TEE alias on ${aliasKey}`);
    }
  }

  // Vendor-prefixed and hyphenated -tee slugs resolve identically on router & gateway sides, and non-TEE gateway entries never join TEE router rows.
  const teeMerged = mergeRouterStats(
    { network: { models_serving: 0 } },
    {
      models: [
        { id: 'deepseek/deepseek-v4-1-flash-1214-uncensored-tee', tee: true, tokens_24h: 500 },
        { id: 'deepseek-v4.1-flash-1214-uncensored-tee', tee: true, tokens_24h: 200 },
      ],
    },
    {
      liveModels: {
        data: [
          { id: 'deepseek/deepseek-v4.1-flash-1214-uncensored-tee', available: true },
          { id: 'deepseek-v4.1-flash-1214-uncensored', available: true },
        ],
      },
    },
  );
  assert.equal(teeMerged.router.models.length, 1);
  assert.equal(teeMerged.router.models[0].id, 'deepseek-v4.1-flash-1214-uncensored-tee');
  assert.equal(teeMerged.router.models[0].tokens_24h, 700);
  assert.equal(teeMerged.network.models_total_count, 2);
  assert.equal(teeMerged.network.models_catalog_count, 2);

  const nonTeeOnlyGw = buildTopModelsLeaderboard(
    [{ id: 'deepseek-v4.1-flash-1214-uncensored-tee', tee: true, tokens_24h: 500 }],
    { liveModels: { data: [{ id: 'deepseek-v4.1-flash-1214-uncensored', available: true }] } },
  );
  assert.equal(nonTeeOnlyGw.rows[0].available, false);

  // Pool-only overview (!overlapRouted) without generated_at and without today_utc never overcounts pre-90d.
  const poolOnly = mergeRouterStats(
    {
      network: {
        tokens_served_total: 500_000,
        tokens_in_total: 400_000,
        tokens_out_total: 100_000,
        requests_total: 50,
      },
      timeseries: {
        daily_90d: {
          points: [{ t: '2026-12-26', requests: 20, input_tokens: 150_000, output_tokens: 50_000 }],
        },
      },
    },
    {
      tokens_total: 1_000_000,
      tokens_in_total: 800_000,
      tokens_out_total: 200_000,
      requests_total: 100,
      daily_90d: {
        points: [{ t: '2026-12-26', requests: 100, input_tokens: 800_000, output_tokens: 200_000 }],
      },
    },
  );
  assert.equal(poolOnly.network.tokens_served_total, 1_500_000);
  assert.equal(poolOnly.network.requests_total, 150);
});
