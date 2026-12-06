import assert from 'node:assert/strict';
import test from 'node:test';

import { mergeRouterStats } from '../src/network-router.mjs';

test('mergeRouterStats returns overview unchanged when router feed is missing or empty', () => {
  const base = {
    generated_at: '2026-12-06T05:00:00Z',
    network: {
      tokens_served_total: 1_850_000_000,
      tokens_in_total: 1_800_000_000,
      tokens_out_total: 50_000_000,
      requests_total: 2_070_000,
      nodes_online: 5,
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

test('mergeRouterStats adds routed totals and merges overlapping and new daily points', () => {
  const base = {
    generated_at: '2026-12-06T05:00:00Z',
    network: {
      tokens_served_total: 1_850_000_000,
      tokens_in_total: 1_800_000_000,
      tokens_out_total: 50_000_000,
      requests_total: 2_070_000,
      nodes_online: 5,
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
  assert.equal(merged.network.nodes_online, 5);

  assert.deepEqual(merged.timeseries.daily_90d.points, [
    { t: '2026-12-03', requests: 50, input_tokens: 500_000, output_tokens: 10_000 },
    { t: '2026-12-04', requests: 350, input_tokens: 7_000_000, output_tokens: 60_000 },
    { t: '2026-12-05', requests: 1_200, input_tokens: 170_000_000, output_tokens: 1_300_000 },
  ]);

  // Does not mutate the original snapshot.
  assert.equal(base.network.tokens_served_total, 1_850_000_000);
  assert.equal(base.timeseries.daily_90d.points.length, 2);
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
