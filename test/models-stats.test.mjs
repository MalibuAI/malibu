import test from 'node:test';
import assert from 'node:assert/strict';

import {
  applyTelemetry,
  fetchModelStats,
  formatTelemetry,
  parseModelStats,
  renderTelemetryInner,
  renderTelemetryStrip,
  telemetryFor,
  telemetryStripRenderer,
} from '../src/models-stats.mjs';
import { renderModelCards, renderPricingTable } from '../src/models-data.mjs';

// Shape served by malibu-core#160 (gateway/internal/router/model_stats.go).
const LIVE = {
  window_seconds: 86400,
  updated_at: '2026-12-12T08:00:00Z',
  min_samples: { uptime: 5, percentiles: 10 },
  models: {
    'glm-5.3-flash': {
      ttft_p50_ms: 412,
      ttft_p95_ms: 1880,
      decode_tok_per_s_p50: 38.46,
      uptime_24h_pct: 99.7,
      cache_hit_rate_pct: 41.2,
      sample_count_24h: 1240,
    },
    'deepseek-v4.1-flash-uncensored': {
      ttft_p50_ms: null,
      ttft_p95_ms: null,
      decode_tok_per_s_p50: null,
      uptime_24h_pct: 100,
      cache_hit_rate_pct: 0,
      sample_count_24h: 7,
    },
    'deepseek-v4.1-flash-1214-uncensored-tee': {
      ttft_p50_ms: null,
      ttft_p95_ms: null,
      decode_tok_per_s_p50: null,
      uptime_24h_pct: null,
      cache_hit_rate_pct: null,
      sample_count_24h: 3,
    },
  },
};

// What the same path returned before the gateway repin: a routability-style array.
const PRE_DEPLOY = {
  generated_at: '2026-12-12T01:35:25Z',
  models: [{ model_id: 'Solstice-AI/GLM-5.3-Flash-UNCENSORED-mlx-oQ4e-DFlash2', slots_free: 4 }],
};

test('parseModelStats reads the #160 contract', () => {
  const s = parseModelStats(LIVE);
  assert.equal(s.windowSeconds, 86400);
  assert.equal(s.updatedAt, '2026-12-12T08:00:00Z');
  assert.deepEqual(s.minSamples, { uptime: 5, percentiles: 10 });
  assert.equal(s.models.size, 3);
  assert.deepEqual(s.models.get('glm-5.3-flash'), {
    ttftP50Ms: 412,
    ttftP95Ms: 1880,
    decodeTokPerSP50: 38.46,
    uptime24hPct: 99.7,
    cacheHitRatePct: 41.2,
    sampleCount24h: 1240,
  });
});

test('parseModelStats returns null for pre-deploy, empty, and junk payloads', () => {
  assert.equal(parseModelStats(PRE_DEPLOY), null);
  assert.equal(parseModelStats({ models: [] }), null);
  assert.equal(parseModelStats(null), null);
  assert.equal(parseModelStats('<html>'), null);
  assert.equal(parseModelStats([]), null);
  assert.equal(parseModelStats({}), null);
});

test('parseModelStats tolerates an empty map and missing envelope fields', () => {
  const s = parseModelStats({ models: {} });
  assert.equal(s.models.size, 0);
  assert.equal(s.windowSeconds, 86400);
  assert.deepEqual(s.minSamples, { uptime: 5, percentiles: 10 });
});

test('parseModelStats drops invalid metric values instead of throwing', () => {
  const s = parseModelStats({
    models: {
      'glm-5.3-flash': {
        ttft_p50_ms: 'Warming (<10 samples)',
        decode_tok_per_s_p50: -4,
        uptime_24h_pct: 140,
        cache_hit_rate_pct: Number.NaN,
      },
      'qwen3-8b': 'warming',
      'kimi-k3': null,
    },
  });
  assert.deepEqual(s.models.get('glm-5.3-flash'), {
    ttftP50Ms: null,
    ttftP95Ms: null,
    decodeTokPerSP50: null,
    uptime24hPct: null,
    cacheHitRatePct: null,
    sampleCount24h: 0,
  });
  assert.equal(s.models.has('qwen3-8b'), false);
  assert.equal(s.models.has('kimi-k3'), false);
  assert.equal(formatTelemetry(s.models.get('glm-5.3-flash')).state, 'none');
});

test('telemetryFor matches strictly by canonical public ID and keeps TEE separate', () => {
  const s = parseModelStats(LIVE);
  assert.equal(telemetryFor(s, 'glm-5.3-flash').sampleCount24h, 1240);
  assert.equal(telemetryFor(s, { id: 'GLM-5.3-Flash' }).sampleCount24h, 1240);
  assert.equal(telemetryFor(s, 'deepseek-v4.1-flash-uncensored').sampleCount24h, 7);
  assert.equal(telemetryFor(s, 'deepseek-v4.1-flash-1214-uncensored-tee').sampleCount24h, 3);
  // A sibling model never borrows another's numbers.
  assert.equal(telemetryFor(s, 'glm-5.3-flash-uncensored'), null);
  assert.equal(telemetryFor(s, 'glm-5.3'), null);
  assert.equal(telemetryFor(null, 'glm-5.3-flash'), null);
  assert.equal(telemetryFor(s, ''), null);
});

test('vendor-prefixed and legacy alias keys canonicalise onto the catalog ID', () => {
  const s = parseModelStats({
    models: {
      'deepseek/deepseek-v4.1-flash-uncensored': { uptime_24h_pct: 98, sample_count_24h: 20 },
      'deepseek/deepseek-v4.1-flash-1214-uncensored-tee': { uptime_24h_pct: 97, sample_count_24h: 9 },
    },
  });
  assert.equal(telemetryFor(s, 'deepseek-v4.1-flash-uncensored').uptime24hPct, 98);
  assert.equal(telemetryFor(s, 'deepseek-v4.1-flash-1214-uncensored-tee').uptime24hPct, 97);
});

test('formatTelemetry: live, partial (below percentile threshold), warming, none', () => {
  const s = parseModelStats(LIVE);
  const live = formatTelemetry(telemetryFor(s, 'glm-5.3-flash'));
  assert.equal(live.state, 'live');
  assert.equal(live.ttft, '412 ms');
  assert.equal(live.ttftP95, '1.9 s');
  assert.equal(live.tps, '38.5');
  assert.equal(live.uptime, '99.7%');
  assert.equal(live.cache, '41.2%');

  const partial = formatTelemetry(telemetryFor(s, 'deepseek-v4.1-flash-uncensored'));
  assert.equal(partial.state, 'live');
  assert.equal(partial.ttft, '—');
  assert.equal(partial.tps, '—');
  assert.equal(partial.uptime, '100%');
  assert.equal(partial.cache, '0%');

  assert.equal(formatTelemetry(telemetryFor(s, 'deepseek-v4.1-flash-1214-uncensored-tee')).state, 'warming');
  assert.equal(formatTelemetry(null).state, 'none');
  assert.equal(formatTelemetry(undefined).ttft, '—');
});

test('formatTelemetry does not round 99.96% up to 100%', () => {
  assert.equal(formatTelemetry({ uptime24hPct: 99.96, sampleCount24h: 50 }).uptime, '99.9%');
});

test('renderTelemetryInner shows numbers, Warming, or a dash', () => {
  const s = parseModelStats(LIVE);
  const live = renderTelemetryInner(telemetryFor(s, 'glm-5.3-flash'));
  assert.match(live, /412 ms<\/span> TTFT/);
  assert.match(live, /38\.5<\/span> tok\/s/);
  assert.match(live, /99\.7%<\/span> uptime/);
  assert.match(live, /41\.2%<\/span> cache/);
  assert.match(renderTelemetryInner(telemetryFor(s, 'deepseek-v4.1-flash-1214-uncensored-tee')), />Warming</);
  assert.match(renderTelemetryInner(null), />—</);
});

test('renderTelemetryStrip keys the element by canonical ID and escapes it', () => {
  const html = renderTelemetryStrip({ id: 'GLM-5.3-Flash' }, parseModelStats(LIVE), 'pricing-telemetry');
  assert.match(html, /data-telemetry-for="glm-5\.3-flash"/);
  assert.match(html, /data-telemetry-state="live"/);
  assert.match(html, /class="model-telemetry pricing-telemetry"/);
  const hostile = renderTelemetryStrip({ id: '"><img src=x>' }, null);
  assert.doesNotMatch(hostile, /<img/);
  assert.match(renderTelemetryStrip({ id: 'qwen3-8b' }, null), /title="Live 24h stats unavailable"/);
});

test('applyTelemetry patches every strip in place', () => {
  const els = ['glm-5.3-flash', 'qwen3-8b'].map((id) => {
    const attrs = { 'data-telemetry-for': id };
    return {
      innerHTML: '',
      getAttribute: (k) => attrs[k],
      setAttribute: (k, v) => { attrs[k] = v; },
      attrs,
    };
  });
  const root = { querySelectorAll: () => els };
  assert.equal(applyTelemetry(root, parseModelStats(LIVE)), 2);
  assert.match(els[0].innerHTML, /412 ms/);
  assert.equal(els[0].attrs['data-telemetry-state'], 'live');
  assert.match(els[1].innerHTML, /—/);
  assert.equal(els[1].attrs.title, 'No requests in the last 24 hours');
  assert.equal(applyTelemetry(null, null), 0);
});

test('fetchModelStats resolves null on HTTP errors, bad JSON, throws, and timeouts', async () => {
  const ok = await fetchModelStats({ fetchImpl: async () => ({ ok: true, json: async () => LIVE }) });
  assert.equal(ok.models.size, 3);
  assert.equal(await fetchModelStats({ fetchImpl: async () => ({ ok: false, status: 404 }) }), null);
  assert.equal(await fetchModelStats({ fetchImpl: async () => ({ ok: true, json: async () => PRE_DEPLOY }) }), null);
  assert.equal(await fetchModelStats({ fetchImpl: async () => ({ ok: true, json: async () => { throw new SyntaxError('x'); } }) }), null);
  assert.equal(await fetchModelStats({ fetchImpl: async () => { throw new TypeError('offline'); } }), null);
  assert.equal(await fetchModelStats({ fetchImpl: null }), null);
  const hang = (_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('aborted')));
  });
  const started = Date.now();
  assert.equal(await fetchModelStats({ fetchImpl: hang, timeoutMs: 30 }), null);
  assert.ok(Date.now() - started < 1000);
});

test('/models/ table and cards render a telemetry strip per row', () => {
  const stats = parseModelStats(LIVE);
  const table = renderPricingTable(null, null, null, null, telemetryStripRenderer(stats));
  assert.match(table, /data-telemetry-for="deepseek-v4\.1-flash-uncensored" data-telemetry-state="live"/);
  assert.match(table, /data-telemetry-for="deepseek-v4\.1-flash-1214-uncensored-tee" data-telemetry-state="warming"/);
  assert.match(table, /data-telemetry-for="glm-5\.3-uncensored" data-telemetry-state="none"/);
  const cards = renderModelCards(null, null, null, null, telemetryStripRenderer(stats));
  assert.match(cards, /<dt>24h speed<\/dt>/);
  assert.match(cards, /data-telemetry-for="deepseek-v4\.1-flash-uncensored"/);
  // Without the feed every row still renders the same box with a dash.
  const placeholder = renderPricingTable(null, null, null, null, telemetryStripRenderer(null));
  assert.doesNotMatch(placeholder, /data-telemetry-state="(live|warming)"/);
  assert.match(placeholder, /data-telemetry-for="deepseek-v4\.1-flash-uncensored" data-telemetry-state="none"/);
});

test('renderers omit the strip when no renderer is passed (home ledger, legacy callers)', () => {
  assert.doesNotMatch(renderPricingTable(null, null, null, null), /data-telemetry-for/);
  assert.doesNotMatch(renderModelCards(null, null, null, null), /24h speed/);
});
