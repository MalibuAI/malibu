// Live per-model telemetry from GET /v1/stats/models (rolling 24h window):
// p50/p95 time to first token, p50 decode speed, uptime, and prompt-cache hit
// rate, keyed by canonical public model ID.
//
// The feed is optional. Before the gateway serves the new shape, the same path
// can return an older payload (for example a `models: []` array), and models
// below `min_samples` report null metrics. Every function here tolerates that:
// unrecognised input yields null, never an exception, and the UI falls back to
// a neutral "—" or "Warming".
import { canonicalCatalogId, escapeHtml } from './models-data.mjs';

export const MODEL_STATS_URL = '/v1/stats/models';
export const MODEL_STATS_TIMEOUT_MS = 4000;

const DEFAULT_MIN_SAMPLES = { uptime: 5, percentiles: 10 };

function isPlainObject(v) {
  return v != null && typeof v === 'object' && !Array.isArray(v);
}

function nonNegative(v, max = Infinity) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > max) return null;
  return v;
}

function positiveInt(v, fallback) {
  return Number.isInteger(v) && v > 0 ? v : fallback;
}

function parseEntry(raw) {
  if (!isPlainObject(raw)) return null;
  const sampleCount = nonNegative(raw.sample_count_24h);
  return {
    ttftP50Ms: nonNegative(raw.ttft_p50_ms),
    ttftP95Ms: nonNegative(raw.ttft_p95_ms),
    decodeTokPerSP50: nonNegative(raw.decode_tok_per_s_p50),
    uptime24hPct: nonNegative(raw.uptime_24h_pct, 100),
    cacheHitRatePct: nonNegative(raw.cache_hit_rate_pct, 100),
    sampleCount24h: sampleCount == null ? 0 : Math.floor(sampleCount),
  };
}

/**
 * Validate a /v1/stats/models payload. Returns null for anything that is not
 * the per-model telemetry shape (pre-deploy routability arrays, HTML error
 * pages, null). Model keys are canonicalised so `zai-org/glm-5.3-flash` and
 * `glm-5.3-flash` land on the same catalog row; TEE IDs stay separate.
 */
export function parseModelStats(raw) {
  if (!isPlainObject(raw) || !isPlainObject(raw.models)) return null;
  const minRaw = isPlainObject(raw.min_samples) ? raw.min_samples : {};
  const models = new Map();
  for (const [key, value] of Object.entries(raw.models)) {
    const id = canonicalCatalogId(key);
    const entry = parseEntry(value);
    if (!id || !entry) continue;
    // If two raw keys canonicalise to one ID, keep the better-sampled one.
    const prev = models.get(id);
    if (!prev || entry.sampleCount24h > prev.sampleCount24h) models.set(id, entry);
  }
  return {
    windowSeconds: positiveInt(raw.window_seconds, 86400),
    updatedAt: typeof raw.updated_at === 'string' ? raw.updated_at : '',
    minSamples: {
      uptime: positiveInt(minRaw.uptime, DEFAULT_MIN_SAMPLES.uptime),
      percentiles: positiveInt(minRaw.percentiles, DEFAULT_MIN_SAMPLES.percentiles),
    },
    models,
  };
}

/** Fetch and parse the feed. Resolves to null on timeout, HTTP error, or bad shape. */
export async function fetchModelStats({
  url = MODEL_STATS_URL,
  timeoutMs = MODEL_STATS_TIMEOUT_MS,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (typeof fetchImpl !== 'function') return null;
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    const res = await fetchImpl(url, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      ...(ctrl ? { signal: ctrl.signal } : {}),
    });
    if (!res || !res.ok) return null;
    return parseModelStats(await res.json());
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Telemetry entry for a catalog item or ID, matched by canonical public ID. */
export function telemetryFor(stats, itemOrId) {
  if (!stats?.models) return null;
  const raw = typeof itemOrId === 'string' ? itemOrId : itemOrId?.id;
  const id = canonicalCatalogId(raw);
  return id ? stats.models.get(id) || null : null;
}

function fmtMs(ms) {
  if (ms == null) return '—';
  if (ms >= 10000) return `${Math.round(ms / 1000)} s`;
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.round(ms)} ms`;
}

function fmtTps(tps) {
  if (tps == null) return '—';
  return tps >= 100 ? String(Math.round(tps)) : tps.toFixed(1).replace(/\.0$/, '');
}

function fmtPct(pct) {
  if (pct == null) return '—';
  if (pct >= 99.95 && pct < 100) return '99.9%';
  if (pct === 100 || pct === 0) return `${pct}%`;
  return pct >= 10 ? `${pct.toFixed(1).replace(/\.0$/, '')}%` : `${pct.toFixed(1)}%`;
}

/**
 * Display strings for one model.
 * state: 'live' (at least one metric), 'warming' (traffic seen, all metrics
 * still below min_samples), or 'none' (no feed, or no traffic in the window).
 */
export function formatTelemetry(entry) {
  const out = {
    state: 'none',
    ttft: fmtMs(entry?.ttftP50Ms ?? null),
    ttftP95: fmtMs(entry?.ttftP95Ms ?? null),
    tps: fmtTps(entry?.decodeTokPerSP50 ?? null),
    uptime: fmtPct(entry?.uptime24hPct ?? null),
    cache: fmtPct(entry?.cacheHitRatePct ?? null),
    samples: entry?.sampleCount24h || 0,
  };
  if (!entry) return out;
  const hasMetric = [entry.ttftP50Ms, entry.decodeTokPerSP50, entry.uptime24hPct, entry.cacheHitRatePct]
    .some((v) => v != null);
  if (hasMetric) out.state = 'live';
  else if (entry.sampleCount24h > 0) out.state = 'warming';
  return out;
}

function telemetryTitle(f, stats) {
  if (f.state === 'none') {
    return stats ? 'No requests in the last 24 hours' : 'Live 24h stats unavailable';
  }
  const min = stats?.minSamples || DEFAULT_MIN_SAMPLES;
  if (f.state === 'warming') {
    return `${f.samples} request${f.samples === 1 ? '' : 's'} in 24h; uptime shows after ${min.uptime}, speed after ${min.percentiles}`;
  }
  return `Last 24h, ${f.samples} requests${f.ttftP95 === '—' ? '' : `; p95 TTFT ${f.ttftP95}`}`;
}

/**
 * Inner HTML of a telemetry strip. Always one line of the same height, so
 * swapping the placeholder for live numbers does not move the layout.
 */
export function renderTelemetryInner(entry, stats = null) {
  const f = formatTelemetry(entry);
  if (f.state === 'live') {
    const metric = (value, unit) => `<span class="mt-metric"><span class="mt-val">${escapeHtml(value)}</span> ${escapeHtml(unit)}</span>`;
    return metric(f.ttft, 'TTFT')
      + metric(f.tps, 'tok/s')
      + metric(f.uptime, 'uptime')
      + metric(f.cache, 'cache');
  }
  if (f.state === 'warming') return '<span class="mt-muted">Warming</span>';
  return '<span class="mt-muted">—</span>';
}

/** Full strip element, keyed by canonical ID for later in-place updates. */
export function renderTelemetryStrip(item, stats = null, extraClass = '') {
  const id = canonicalCatalogId(typeof item === 'string' ? item : item?.id);
  const entry = telemetryFor(stats, id);
  const f = formatTelemetry(entry);
  return `<span class="model-telemetry${extraClass ? ` ${escapeHtml(extraClass)}` : ''}"`
    + ` data-telemetry-for="${escapeHtml(id)}" data-telemetry-state="${f.state}"`
    + ` title="${escapeHtml(telemetryTitle(f, stats))}">`
    + renderTelemetryInner(entry, stats)
    + '</span>';
}

/** Strip renderer bound to a stats snapshot, for renderPricingTable/renderModelCards. */
export function telemetryStripRenderer(stats = null) {
  return (item, extraClass = '') => renderTelemetryStrip(item, stats, extraClass);
}

/** Patch every `[data-telemetry-for]` strip under `root` in place. */
export function applyTelemetry(root, stats) {
  if (!root?.querySelectorAll) return 0;
  let updated = 0;
  root.querySelectorAll('[data-telemetry-for]').forEach((el) => {
    const entry = telemetryFor(stats, el.getAttribute('data-telemetry-for'));
    const f = formatTelemetry(entry);
    el.innerHTML = renderTelemetryInner(entry, stats);
    el.setAttribute('data-telemetry-state', f.state);
    el.setAttribute('title', telemetryTitle(f, stats));
    updated += 1;
  });
  return updated;
}
