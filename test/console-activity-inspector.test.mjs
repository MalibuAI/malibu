import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  aggregateActivitySummary,
  buildActivityCsv,
  classifyActivityStatus,
  extractActivityErrorCode,
  filterActivityRequests,
  formatActivityError,
  formatCacheSavingsMicros,
  formatDecodeSpeed,
  formatLatencyMs,
  rowExactCostUsd,
} from '../console/views/activity-helpers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const SAMPLE_ROWS = [
  {
    request_id: 'req_fleet_1',
    created_at: '2026-12-12T11:00:00Z',
    kind: 'text',
    model: 'glm-5.3-flash',
    key_id: 'key_1',
    key_prefix: 'mp_live_ab12',
    ttft_ms: 211,
    total_latency_ms: 1234,
    decode_tok_per_s: 125.0,
    prompt_tokens: 2000,
    cached_prompt_tokens: 1000,
    completion_tokens: 500,
    cost_usd_micros: 2750,
    cache_savings_usd_micros: 750,
    status: 'ok',
    http_status: 200,
    failure_reason: null,
  },
  {
    request_id: 'req_routed_2',
    created_at: '2026-12-12T10:50:00Z',
    kind: 'text',
    model: 'deepseek-v4.1-flash-1214-uncensored-tee',
    key_id: 'key_2',
    key_prefix: 'mp_live_cd34',
    ttft_ms: null,
    total_latency_ms: 900,
    decode_tok_per_s: null,
    prompt_tokens: 1500,
    cached_prompt_tokens: 0,
    completion_tokens: 300,
    cost_usd_micros: null,
    cache_savings_usd_micros: null,
    status: 'ok',
    http_status: null,
    failure_reason: null,
  },
  {
    request_id: 'req_img_3',
    created_at: '2026-12-12T10:40:00Z',
    kind: 'image',
    model: 'qwen-image',
    key_id: 'key_1',
    key_prefix: 'mp_live_ab12',
    ttft_ms: null,
    total_latency_ms: 3400,
    decode_tok_per_s: null,
    prompt_tokens: null,
    cached_prompt_tokens: null,
    completion_tokens: null,
    cost_usd_micros: 0,
    cache_savings_usd_micros: null,
    status: 'error',
    http_status: null,
    failure_reason: 'insufficient_balance',
  },
];

test('/v1/activity rows classify cleanly with null http_status and failure_reason', () => {
  const c0 = classifyActivityStatus(SAMPLE_ROWS[0]);
  assert.equal(c0.isError, false);
  assert.equal(c0.is402, false);
  assert.equal(c0.label, '200 ok');

  const c1 = classifyActivityStatus(SAMPLE_ROWS[1]);
  assert.equal(c1.isError, false);
  assert.equal(c1.label, 'ok');

  const c2 = classifyActivityStatus(SAMPLE_ROWS[2]);
  assert.equal(c2.isError, true);
  assert.equal(c2.is402, true);
  assert.equal(c2.label, '402 insufficient_balance');
});

test('filterActivityRequests filters by kindFilter, statusFilter, and key/failure queries', () => {
  assert.equal(filterActivityRequests(SAMPLE_ROWS, { kindFilter: 'image' }).length, 1);
  assert.equal(filterActivityRequests(SAMPLE_ROWS, { kindFilter: 'text' }).length, 2);
  assert.equal(filterActivityRequests([{ kind: 'routed', model: 'glm-5.3-flash' }], { kindFilter: 'text' }).length, 1);
  assert.equal(filterActivityRequests(SAMPLE_ROWS, { statusFilter: 'ok' }).length, 2);
  assert.equal(filterActivityRequests(SAMPLE_ROWS, { statusFilter: '402' }).length, 1);
  assert.equal(filterActivityRequests(SAMPLE_ROWS, { query: 'mp_live_cd34' }).length, 1);
  assert.equal(filterActivityRequests(SAMPLE_ROWS, { query: 'insufficient_balance' }).length, 1);
});

test('rowExactCostUsd preserves exact micro-USD, $0 refunded media, and null allowance costs without fabricating estimates', () => {
  const fakeEstimate = () => 999;
  assert.equal(rowExactCostUsd(SAMPLE_ROWS[0], null, fakeEstimate), 0.00275);
  assert.equal(rowExactCostUsd(SAMPLE_ROWS[1], null, fakeEstimate), null);
  assert.equal(rowExactCostUsd(SAMPLE_ROWS[2], null, fakeEstimate), 0);
  // Legacy /v1/usage row without cost_usd_micros still falls back to estimateUsdFn
  assert.equal(rowExactCostUsd({ model: 'glm-5.3-flash', prompt_tokens: 10 }, {}, fakeEstimate), 999);
});

test('aggregateActivitySummary, formatting helpers, and buildActivityCsv compute accurate inspector outputs', () => {
  const summary = aggregateActivitySummary(SAMPLE_ROWS);
  assert.equal(summary.totalRequests, 3);
  assert.equal(summary.okCount, 2);
  assert.equal(summary.errorCount, 1);
  assert.equal(summary.billedCount, 2);
  assert.ok(Math.abs(summary.billedUsd - 0.00275) < 1e-9);
  assert.ok(Math.abs(summary.cacheSavingsUsd - 0.00075) < 1e-9);
  assert.equal(summary.medianTtftMs, 211);
  assert.equal(summary.medianLatencyMs, 1234);
  assert.equal(summary.medianDecodeTokPerS, 125.0);
  assert.deepEqual(summary.kinds, { text: 2, image: 1, video: 0 });

  assert.equal(formatLatencyMs(211), '211 ms');
  assert.equal(formatLatencyMs(1234), '1.23 s');
  assert.equal(formatLatencyMs(null), '—');
  assert.equal(formatDecodeSpeed(125), '125.0 tok/s');
  assert.equal(formatDecodeSpeed(null), '—');
  assert.equal(formatCacheSavingsMicros(750), '$0.00075');
  assert.equal(formatCacheSavingsMicros(0), '');

  const csv = buildActivityCsv(SAMPLE_ROWS);
  const lines = csv.split('\n');
  assert.equal(lines.length, 4);
  assert.match(lines[0], /request_id,kind,model,key_id,key_prefix,status,http_status,failure_reason/);
  assert.match(lines[1], /"req_fleet_1","text","glm-5\.3-flash"/);
  assert.match(lines[3], /"req_img_3","image","qwen-image","key_1","mp_live_ab12","error","","insufficient_balance"/);
});

test('formatActivityError and Console Activity view wire /v1/activity inspector and cursor pagination', () => {
  assert.equal(extractActivityErrorCode({ code: 'invalid_cursor' }), 'invalid_cursor');
  assert.equal(extractActivityErrorCode({ body: { error: { code: 'invalid_cursor' } } }), 'invalid_cursor');

  for (const code of ['activity_rate_limited', 'invalid_cursor', 'key_budget_locked', 'ambiguous_key_id', 'activity_unavailable']) {
    const msg = formatActivityError({ body: { error: { code } } });
    assert.ok(msg.length > 15, code);
    assert.equal(/[—–]/.test(msg), false, `no em dash in ${code}`);
  }

  const apiSrc = fs.readFileSync(path.join(rootDir, 'console/api.js'), 'utf8');
  assert.match(apiSrc, /export async function getActivity/);
  assert.match(apiSrc, /\/v1\/activity/);

  const actSrc = fs.readFileSync(path.join(rootDir, 'console/views/activity.js'), 'utf8');
  assert.match(actSrc, /data-kind-filter/);
  assert.match(actSrc, /data-key-filter/);
  assert.match(actSrc, /data-inspector-row/);
  assert.match(actSrc, /data-inspector-detail/);
  assert.match(actSrc, /data-load-more/);
  assert.match(actSrc, /data-copy-req/);
  assert.match(actSrc, /extractActivityErrorCode\(e\) === 'invalid_cursor'/);
});
