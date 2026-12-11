import assert from 'node:assert/strict';
import test from 'node:test';

import { buildChartSeries } from '../console/views/dashboard-helpers.mjs';

const RATE_CARD = {
  usd_per_million_credits: 1,
  rows: {
    'zai-org/glm-5.3-flash': {
      prompt_rate_per_mtok: 200_000,
      prompt_cache_hit_rate_per_mtok: 50_000,
      completion_rate_per_mtok: 800_000,
    },
  },
};

function estimateRowUsd(entry, rateCard) {
  const row = rateCard?.rows?.[entry?.model];
  if (!row) return 0;
  const p = Number(entry?.prompt_tokens) || 0;
  const c = Number(entry?.completion_tokens) || 0;
  return (p * row.prompt_rate_per_mtok + c * row.completion_rate_per_mtok) / 1e12;
}

test('buildChartSeries plots full-window timeseries across Spend, Req, and Tokens even when recent_requests are 20 zero-token errors', () => {
  const nowMs = Date.UTC(2026, 11, 10, 15, 30, 0, 0);
  // 20 newest requests are all 0-token 402 failures
  const recentRequests = Array.from({ length: 20 }, (_, i) => ({
    created_at: new Date(nowMs - (i + 1) * 60_000).toISOString(),
    model: 'zai-org/glm-5.3-flash',
    prompt_tokens: 0,
    completion_tokens: 0,
    result: 'failure',
    failure_reason: 'insufficient_balance',
  }));

  // Full-window timeseries retains an earlier paid bucket from 3 days ago + today's 25-req burst
  const timeseries = [
    {
      bucket_start: '2026-12-07T00:00:00Z',
      requests: 12,
      failed_requests: 0,
      prompt_tokens: 1_000_000,
      cached_prompt_tokens: 0,
      completion_tokens: 500_000,
      total_tokens: 1_500_000,
      models: [
        {
          model: 'zai-org/glm-5.3-flash',
          requests: 12,
          prompt_tokens: 1_000_000,
          cached_prompt_tokens: 0,
          completion_tokens: 500_000,
        },
      ],
    },
    {
      bucket_start: '2026-12-10T00:00:00Z',
      requests: 25,
      failed_requests: 25,
      prompt_tokens: 0,
      cached_prompt_tokens: 0,
      completion_tokens: 0,
      total_tokens: 0,
      models: [
        {
          model: 'zai-org/glm-5.3-flash',
          requests: 25,
          prompt_tokens: 0,
          cached_prompt_tokens: 0,
          completion_tokens: 0,
        },
      ],
    },
  ];

  const spend7d = buildChartSeries({ timeseries, recentRequests }, '7d', 'spend', RATE_CARD, { nowMs, estimateRowUsd });
  assert.equal(spend7d.usedTimeseries, true);
  assert.equal(spend7d.buckets.length, 7);
  const totalSpend = spend7d.buckets.reduce((acc, b) => acc + b.value, 0);
  // 1M * $0.20 + 0.5M * $0.80 = $0.60
  assert.ok(Math.abs(totalSpend - 0.6) < 1e-6, `expected $0.60 total spend, got ${totalSpend}`);

  const req7d = buildChartSeries({ timeseries, recentRequests }, '7d', 'requests', RATE_CARD, { nowMs, estimateRowUsd });
  assert.equal(req7d.buckets.reduce((acc, b) => acc + b.value, 0), 37);

  const tok30d = buildChartSeries({ timeseries, recentRequests }, '30d', 'tokens', RATE_CARD, { nowMs, estimateRowUsd });
  assert.equal(tok30d.buckets.length, 30);
  assert.equal(tok30d.buckets.reduce((acc, b) => acc + b.value, 0), 1_500_000);
});

test('buildChartSeries plots 24 hourly buckets for today and falls back to recent_requests when timeseries is absent', () => {
  const nowMs = Date.UTC(2026, 11, 10, 15, 30, 0, 0);
  const todayTs = [
    {
      bucket_start: '2026-12-10T09:00:00Z',
      requests: 4,
      prompt_tokens: 500_000,
      completion_tokens: 250_000,
      total_tokens: 750_000,
      models: [{ model: 'zai-org/glm-5.3-flash', prompt_tokens: 500_000, completion_tokens: 250_000 }],
    },
  ];
  const todaySeries = buildChartSeries({ timeseries: todayTs, recentRequests: [] }, 'today', 'tokens', RATE_CARD, { nowMs, estimateRowUsd });
  assert.equal(todaySeries.usedTimeseries, true);
  assert.equal(todaySeries.buckets.length, 24);
  assert.equal(todaySeries.buckets[9].value, 750_000);

  const fallback = buildChartSeries(
    {
      timeseries: null,
      recentRequests: [
        { created_at: new Date(nowMs - 3600_000).toISOString(), model: 'zai-org/glm-5.3-flash', prompt_tokens: 1000, completion_tokens: 500 },
      ],
    },
    '7d',
    'requests',
    RATE_CARD,
    { nowMs, estimateRowUsd },
  );
  assert.equal(fallback.usedTimeseries, false);
  assert.equal(fallback.buckets.reduce((acc, b) => acc + b.value, 0), 1);
});
