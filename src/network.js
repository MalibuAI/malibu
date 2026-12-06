import { normalizeRoutabilityPayload, routabilityErrorView } from '../j/network-routability.mjs';
import {
  compareText,
  cumulativeTokens,
  DEFAULT_GROWTH_DAYS,
  formatCompact,
  formatDay,
  growthChartGeometry,
  growthWindow,
  sumTokens,
} from './network-daily.mjs';
import { mergeRouterStats } from './network-router.mjs';

const STATS_BASE = (import.meta.env.VITE_MACPROVIDER_STATS_BASE_URL || '').replace(/\/+$/, '');
const OVERVIEW_URL = STATS_BASE + '/v1/stats/overview';
const ROUTABILITY_URL = STATS_BASE + '/v1/stats/routability';
const ROUTER_STATS_URL = (import.meta.env.VITE_MALIBU_ROUTER_STATS_URL || (STATS_BASE + '/v1/stats/router.json')).trim();
const POLL_MS = 20000;
const ROUTER_POLL_MS = 60000;
const HEALTH_POLL_MS = 30000;
const MIN_MANUAL_MS = 3000;

const els = {
  statusPill: document.querySelector('[data-net-status-pill]'),
  statusDot: document.querySelector('[data-net-status-dot]'),
  statusLabel: document.querySelector('[data-net-status-label]'),
  updated: document.querySelector('[data-net-updated]'),
  refresh: document.querySelector('[data-net-refresh]'),
  banner: document.querySelector('[data-net-banner]'),
  bannerText: document.querySelector('[data-net-banner-text]'),
  healthPanel: document.querySelector('[data-health-panel]'),
  healthStatus: document.querySelector('[data-health-status]'),
  healthState: document.querySelector('[data-health-state]'),
  healthRoutable: document.querySelector('[data-health-routable]'),
  healthFreshness: document.querySelector('[data-health-freshness]'),
  healthModels: document.querySelector('[data-health-models]'),
  healthModelsEmpty: document.querySelector('[data-health-models-empty]'),
  healthMethodVersion: document.querySelector('[data-health-method-version]'),
  healthMethodCopy: document.querySelector('[data-health-method-copy]'),
};

let currentAbort = null;
let currentHealthAbort = null;
let pollTimer = null;
let healthPollTimer = null;
let lastFetchAt = 0;
let lastHealthFetchAt = 0;
let latestData = null;
let latestFetchedAt = 0;
let latestRouterStats = null;
let latestRouterFetchedAt = 0;
let latestRouterEtag = '';
let latestHealth = null;
let staleTimer = null;
let healthStaleTimer = null;
let growthDays = 30;
let activeModelFilter = 'all';

function nfmt(n) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  const num = Number(n);
  if (!Number.isFinite(num)) return '—';
  const abs = Math.abs(num);
  if (abs >= 1e12) return (num / 1e12).toFixed(2).replace(/\.?0+$/, '') + 'T';
  if (abs >= 1e9)  return (num / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B';
  if (abs >= 1e6)  return (num / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M';
  if (abs >= 1e4)  return num.toLocaleString('en-US', { maximumFractionDigits: 0 });
  return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function fmtDecimal(n, digits = 2) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '—';
  return Number(n).toLocaleString('en-US', { maximumFractionDigits: digits });
}

function relTime(fromMs) {
  const now = Date.now();
  const s = Math.max(0, Math.round((now - fromMs) / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return s + 's ago';
  const m = Math.floor(s / 60);
  if (m < 60) return m + 'm ago';
  const h = Math.floor(m / 60);
  return h + 'h ago';
}

function labelize(value) {
  if (value === null || value === undefined || value === '') return '—';
  return String(value).replace(/_/g, ' ');
}

function stateLabel(state) {
  switch (state) {
    case 'redundant':
    case 'operational':
      return 'Operational';
    case 'degraded':
      return 'Limited';
    case 'offline':
      return 'Offline';
    default:
      return 'Updating';
  }
}

function plural(value, singular, pluralLabel = singular + 's') {
  return nfmt(value) + ' ' + (value === 1 ? singular : pluralLabel);
}

function appendText(el, text) {
  el.appendChild(document.createTextNode(text));
}

function setStatus(kind, label) {
  const dot = els.statusDot;
  const map = {
    live:   { color: '#4FBFD4', pulse: true },
    stale:  { color: '#FFC629', pulse: true },
    error:  { color: '#FF6E5B', pulse: false },
    idle:   { color: 'rgba(255, 251, 242,0.35)', pulse: true },
  };
  const conf = map[kind] || map.idle;
  if (dot) {
    dot.style.background = conf.color;
    dot.style.animation = conf.pulse ? 'pillPulse 2.4s ease-in-out infinite' : 'none';
  }
  if (els.statusLabel) els.statusLabel.textContent = label;
  if (els.statusPill) els.statusPill.dataset.state = kind;
}

function showBanner(msg) {
  if (!els.banner || !els.bannerText) return;
  if (!msg) { els.banner.hidden = true; return; }
  els.bannerText.textContent = msg;
  els.banner.hidden = false;
}

function paintMetric(name, value) {
  document.querySelectorAll(`[data-metric="${name}"]`).forEach((el) => {
    el.textContent = value;
  });
}

// Hide the enclosing card for a metric when its value would read as broken or
// dishonest pre-beta (e.g. a "ready" percentage while no nodes are online).
function hideCardWhen(name, shouldHide) {
  document.querySelectorAll(`[data-metric="${name}"]`).forEach((el) => {
    const card = el.closest('.net-card, .net-counter');
    if (card) card.hidden = !!shouldHide;
  });
}

function paintOverview(data) {
  const n = data.network || {};
  const router = data.router || {};

  paintMetric('tokens_served_total', nfmt(n.tokens_served_total));
  paintMetric('requests_total', nfmt(n.requests_total));
  paintMetric('nodes_online', nfmt(n.nodes_online));
  paintMetric('bandwidth_gb_per_s', nfmt(n.bandwidth_gb_per_s));
  paintMetric('network_power_kw', n.network_power_kw != null ? fmtDecimal(n.network_power_kw, 2) : '—');

  paintMetric('gpu_cores_total', nfmt(n.gpu_cores_total));
  paintMetric('cpu_cores_total', nfmt(n.cpu_cores_total));
  paintMetric('unified_ram_gb_total', nfmt(n.unified_ram_gb_total));
  paintMetric('models_serving', nfmt(n.models_serving));

  const tok24 = Number(n.tokens_24h || router.tokens_24h || 0);
  const req24 = Number(n.requests_24h || router.requests_24h || 0);
  paintMetric('tokens_24h', tok24 > 0 ? nfmt(tok24) : '—');
  const pill24 = document.querySelector('[data-metric="tokens_24h_pill"]');
  if (pill24) {
    if (tok24 > 0) {
      pill24.textContent = '+' + nfmt(tok24) + ' / 24h';
      pill24.hidden = false;
    } else {
      pill24.hidden = true;
    }
  }
  const runRateSub = document.querySelector('[data-metric="run_rate_sub"]');
  if (runRateSub) {
    runRateSub.textContent = tok24 > 0
      ? '~' + nfmt(tok24 * 30) + '/mo pace · ' + nfmt(req24) + ' req'
      : 'Live router velocity';
  }

  const macModelsCount = latestHealth?.models?.length ?? Number(n.models_serving || 0);
  const routerModelsCount = Array.isArray(router.models) ? router.models.length : 0;
  const totalModels = Number(n.models_total_count || (macModelsCount + routerModelsCount));
  paintMetric('models_total_count', totalModels > 0 ? nfmt(totalModels) : '—');
  const splitSub = document.querySelector('[data-metric="models_split_sub"]');
  if (splitSub && (macModelsCount > 0 || routerModelsCount > 0)) {
    splitSub.textContent = nfmt(macModelsCount) + ' Apple Silicon · ' + nfmt(routerModelsCount) + ' Malibu Router';
  }

  paintMetric('tokens_in_total', nfmt(n.tokens_in_total));
  paintMetric('tokens_out_total', nfmt(n.tokens_out_total));

  const nodesOnline = Number(n.nodes_online);

  // Capacity headroom: the honest reframe of utilization is "how much of the
  // pool is ready right now" = 100 − utilization. But "100% ready" with zero
  // nodes online is a lie, so gate the card on a live pool (port of the
  // homepage zero-hiding discipline in src/main.js).
  // Guard explicitly: Number(null) and Number('') are 0, which would fake a
  // "100% ready" reading whenever the coordinator omits utilization.
  const rawUtil = n.network_utilization_pct;
  const util = rawUtil == null || rawUtil === '' ? NaN : Number(rawUtil);
  const capacityReady = Number.isFinite(util)
    ? Math.max(0, Math.min(100, 100 - util))
    : null;
  paintMetric('capacity_ready_pct', capacityReady == null ? '—' : nfmt(capacityReady));
  hideCardWhen('capacity_ready_pct', !(nodesOnline > 0) || capacityReady == null);
  const utilFill = document.querySelector('[data-util-fill]');
  if (utilFill) utilFill.style.width = (capacityReady == null ? 0 : capacityReady) + '%';

  // Token in/out ratio bar
  const tin = Number(n.tokens_in_total) || 0;
  const tout = Number(n.tokens_out_total) || 0;
  const total = tin + tout;
  const inPct = total > 0 ? (tin / total) * 100 : 0;
  const outPct = total > 0 ? (tout / total) * 100 : 0;
  const inBar = document.querySelector('[data-io-bar="in"]');
  const outBar = document.querySelector('[data-io-bar="out"]');
  if (inBar) inBar.style.width = inPct.toFixed(2) + '%';
  if (outBar) outBar.style.width = outPct.toFixed(2) + '%';
  const inPctEl = document.querySelector('[data-io-pct="in"]');
  const outPctEl = document.querySelector('[data-io-pct="out"]');
  if (inPctEl) inPctEl.textContent = total > 0 ? inPct.toFixed(1) + '% in' : '—';
  if (outPctEl) outPctEl.textContent = total > 0 ? outPct.toFixed(1) + '% out' : '—';

  // Charts
  paintDaily(data.timeseries && data.timeseries.daily_90d, router.today_utc || null);
  paintRpm(data.timeseries && data.timeseries.rpm_30m);
  paintTpm(data.timeseries && data.timeseries.tpm_30m);

  // Per-request decode speed (the single-stream number, opposite of aggregate).
  paintDecodeSpeed(n.decode_tok_s);

  // Unified models catalog (Apple Silicon + Malibu Router)
  renderUnifiedModels();
}

// Minimum decode samples before an honest median + range can be shown. Below
// this the distribution is noise, so the whole card stays hidden — the same
// pre-beta "hide until real data" discipline used for the Throughput chart,
// and the reason we do NOT synthesize a per-request speed from aggregates
// (that fabrication was removed in #49/#53).
const MIN_DECODE_SAMPLES = 20;

function humanWindow(seconds) {
  const s = Number(seconds);
  if (!Number.isFinite(s) || s <= 0) return '';
  if (s % 86400 === 0) return (s / 86400) + 'd';
  if (s % 3600 === 0) return (s / 3600) + 'h';
  if (s % 60 === 0) return (s / 60) + 'm';
  return Math.round(s) + 's';
}

// Expects network.decode_tok_s = { median, p10, p90, sample_count, window_seconds }
// measured server-side over the decode window (first→last token), NOT total
// request latency. Absent today; the card reveals itself when the coordinator
// ships the field with enough samples.
function paintDecodeSpeed(decode) {
  const card = document.querySelector('[data-chart-card="decode"]');
  if (!card) return;
  const d = decode || {};
  // Treat null/'' as missing: Number(null) and Number('') are 0, which is
  // finite and would slip a fake "0–0 tok/s" range past the gate (same footgun
  // guarded for utilization above).
  const num = (v) => (v == null || v === '' ? NaN : Number(v));
  const median = num(d.median);
  const p10 = num(d.p10);
  const p90 = num(d.p90);
  const samples = num(d.sample_count);
  // Honest gate: a well-formed distribution (positive, ordered p10 ≤ median ≤
  // p90) with enough samples to mean it. Anything malformed hides the card.
  const ok =
    Number.isFinite(median) && median > 0 &&
    Number.isFinite(p10) && p10 > 0 &&
    Number.isFinite(p90) && p90 > 0 &&
    p10 <= median && median <= p90 &&
    Number.isFinite(samples) && samples >= MIN_DECODE_SAMPLES;
  card.hidden = !ok;
  if (!ok) return;

  const medEl = card.querySelector('[data-decode-median]');
  const rangeEl = card.querySelector('[data-decode-range]');
  const samplesEl = card.querySelector('[data-decode-samples]');
  if (medEl) medEl.textContent = nfmt(Math.round(median));
  if (rangeEl) rangeEl.textContent = nfmt(Math.round(p10)) + '–' + nfmt(Math.round(p90)) + ' tok/s';
  if (samplesEl) {
    const win = humanWindow(d.window_seconds);
    samplesEl.textContent =
      'median over ' + nfmt(samples) + ' requests' + (win ? ' · last ' + win : '');
  }
}

function pointsToSeries(series, keys) {
  const points = (series && Array.isArray(series.points)) ? series.points : [];
  return points.map((p) => {
    const out = { t: p.t };
    for (const k of keys) {
      const v = p[k];
      out[k] = (v === null || v === undefined) ? null : Number(v);
    }
    return out;
  });
}

function chartPath(values, w, h, pad) {
  const n = values.length;
  if (n === 0) return { line: '', area: '' };
  const max = Math.max(1, ...values.map((v) => (v == null ? 0 : v)));
  const innerW = w - pad * 2;
  const innerH = h - pad * 2;
  const step = n === 1 ? 0 : innerW / (n - 1);
  let line = '';
  let last = null;
  const seg = [];
  values.forEach((v, i) => {
    if (v == null) return;
    const x = pad + step * i;
    const y = pad + innerH - (v / max) * innerH;
    seg.push({ x, y });
  });
  if (seg.length === 0) return { line: '', area: '' };
  seg.forEach((p, i) => {
    line += (i === 0 ? 'M' : 'L') + p.x.toFixed(1) + ' ' + p.y.toFixed(1) + ' ';
  });
  const first = seg[0];
  const lastP = seg[seg.length - 1];
  const area = line + 'L ' + lastP.x.toFixed(1) + ' ' + (pad + innerH) + ' L ' + first.x.toFixed(1) + ' ' + (pad + innerH) + ' Z';
  return { line: line.trim(), area };
}

function drawGrid(gridEl, w, h, pad, lines = 4) {
  if (!gridEl) return;
  gridEl.innerHTML = '';
  for (let i = 0; i <= lines; i++) {
    const y = pad + ((h - pad * 2) / lines) * i;
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    el.setAttribute('x1', String(pad));
    el.setAttribute('x2', String(w - pad));
    el.setAttribute('y1', y.toFixed(1));
    el.setAttribute('y2', y.toFixed(1));
    el.setAttribute('stroke', 'rgba(255, 251, 242, 0.06)');
    el.setAttribute('stroke-width', '1');
    gridEl.appendChild(el);
  }
}

function paintDaily(series, todayUtc = null) {
  const svg = document.querySelector('[data-growth-chart]');
  if (!svg) return;
  const view = growthWindow(series, growthDays);
  const pointsWithToday = view.current.map((pt) => ({ ...pt, isToday: false }));
  const hasToday = Boolean(todayUtc && todayUtc.t && Number(todayUtc.tokens) > 0);
  if (hasToday && !pointsWithToday.some((pt) => pt.t === todayUtc.t)) {
    pointsWithToday.push({
      t: todayUtc.t,
      requests: Number(todayUtc.requests || 0),
      tokens: Number(todayUtc.tokens || 0),
      isToday: true,
    });
  }

  const todayPill = document.querySelector('[data-growth-today]');
  const todayText = document.querySelector('[data-growth-today-text]');
  if (todayPill && todayText) {
    if (hasToday) {
      const pace = todayUtc.projected_tokens
        ? ' · → ' + formatCompact(todayUtc.projected_tokens) + ' at current pace'
        : '';
      todayText.textContent = 'Today (UTC): ' + formatCompact(todayUtc.tokens) + ' routed' + pace;
      todayPill.hidden = false;
    } else {
      todayPill.hidden = true;
    }
  }

  const dailyValues = pointsWithToday.map((point) => point.tokens);
  const cumulativeValues = cumulativeTokens(pointsWithToday);
  const count = dailyValues.length;
  const geo = growthChartGeometry(dailyValues, cumulativeValues);
  svg.setAttribute('viewBox', '0 0 ' + geo.width + ' ' + geo.height);

  const titleEl = document.querySelector('[data-growth-title]');
  const totalEl = document.querySelector('[data-growth-total]');
  const compareEl = document.querySelector('[data-growth-compare]');
  if (titleEl) titleEl.textContent = count
    ? 'Last ' + view.current.length + ' UTC days' + (hasToday ? ' + today live' : '')
    : 'Cumulative tokens routed';
  if (totalEl) totalEl.textContent = count ? formatCompact(sumTokens(pointsWithToday)) : '—';
  if (compareEl) compareEl.textContent = compareText(view);

  const bars = svg.querySelector('[data-growth-bars]');
  const line = svg.querySelector('[data-growth-line]');
  const area = svg.querySelector('[data-growth-area]');
  const end = svg.querySelector('[data-growth-end]');
  const endLabel = svg.querySelector('[data-growth-end-label]');
  const grid = svg.querySelector('[data-growth-grid]');
  const axis = svg.querySelector('[data-growth-axis]');
  if (!bars || !line || !area || !end || !endLabel || !grid || !axis) return;
  bars.replaceChildren();
  grid.replaceChildren();
  axis.replaceChildren();
  line.setAttribute('d', '');
  area.setAttribute('d', '');
  end.setAttribute('visibility', 'hidden');
  endLabel.textContent = '';
  endLabel.setAttribute('visibility', 'hidden');

  const first = pointsWithToday[0];
  const lastPoint = pointsWithToday[count - 1];
  const totalText = count ? formatCompact(sumTokens(pointsWithToday)) : '';
  svg.setAttribute(
    'aria-label',
    count
      ? 'Running total of ' + totalText + ' tokens from ' + formatDay(first.t) + ' to ' + formatDay(lastPoint.t) + '. The line is the running total. Bars below are each day on a separate scale.'
      : 'Cumulative token history is not in this snapshot.',
  );
  if (!count) return;

  const ns = 'http://www.w3.org/2000/svg';
  const plotRight = geo.width - geo.padR;
  const addLine = (y, stroke) => {
    const rule = document.createElementNS(ns, 'line');
    rule.setAttribute('x1', String(geo.padL));
    rule.setAttribute('x2', String(plotRight));
    rule.setAttribute('y1', y.toFixed(1));
    rule.setAttribute('y2', y.toFixed(1));
    rule.setAttribute('stroke', stroke);
    grid.appendChild(rule);
  };
  const addText = (text, x, y, attrs) => {
    const label = document.createElementNS(ns, 'text');
    label.setAttribute('x', String(x));
    label.setAttribute('y', typeof y === 'number' ? y.toFixed(1) : String(y));
    for (const [key, value] of Object.entries(attrs)) label.setAttribute(key, value);
    label.textContent = text;
    axis.appendChild(label);
  };

  for (const tick of geo.cumulativeGrid) {
    addLine(tick.y, tick.value === 0 ? 'rgba(255, 198, 41, 0.28)' : 'rgba(255, 198, 41, 0.14)');
    addText(tick.label, geo.padL - 8, tick.y + 4, {
      'text-anchor': 'end',
      'data-growth-scale': 'cumulative',
    });
  }
  for (const tick of geo.dailyGrid) {
    addLine(tick.y, tick.value === 0 ? 'rgba(75, 184, 208, 0.32)' : 'rgba(75, 184, 208, 0.14)');
    addText(tick.label, geo.padL - 8, tick.y + 4, {
      'text-anchor': 'end',
      'data-growth-scale': 'daily',
    });
  }
  addText('Cumulative', geo.padL, geo.cumulative.top - 8, {
    'data-growth-caption': 'cumulative',
  });
  addText('Each day', plotRight, geo.daily.top - 10, {
    'text-anchor': 'end',
    'data-growth-caption': 'daily',
  });

  const band = document.createElementNS(ns, 'rect');
  band.setAttribute('x', String(geo.padL));
  band.setAttribute('y', String(geo.daily.top));
  band.setAttribute('width', String(plotRight - geo.padL));
  band.setAttribute('height', String(geo.daily.height));
  band.setAttribute('rx', '8');
  band.setAttribute('fill', 'rgba(75, 184, 208, 0.06)');
  bars.appendChild(band);

  geo.points.forEach((point, i) => {
    const rect = document.createElementNS(ns, 'rect');
    rect.setAttribute('x', point.barX.toFixed(1));
    rect.setAttribute('y', point.barY.toFixed(1));
    rect.setAttribute('width', point.barWidth.toFixed(1));
    rect.setAttribute('height', point.barHeight.toFixed(1));
    rect.setAttribute('rx', String(Math.min(2, point.barWidth / 2)));
    rect.setAttribute('fill', pointsWithToday[i]?.isToday ? 'rgba(247, 107, 87, 0.92)' : 'rgba(75, 184, 208, 0.82)');
    bars.appendChild(rect);
  });

  const firstPoint = geo.points[0];
  const lastGeom = geo.points[geo.points.length - 1];
  const linePath = geo.points.map((point, i) => (i === 0 ? 'M' : 'L') + point.x.toFixed(1) + ' ' + point.cumulativeY.toFixed(1)).join(' ');
  const areaPath =
    'M' + firstPoint.x.toFixed(1) + ' ' + geo.cumulativeBase.toFixed(1) + ' ' +
    geo.points.map((point) => 'L' + point.x.toFixed(1) + ' ' + point.cumulativeY.toFixed(1)).join(' ') +
    ' L' + lastGeom.x.toFixed(1) + ' ' + geo.cumulativeBase.toFixed(1) + ' Z';
  area.setAttribute('d', areaPath);
  line.setAttribute('d', linePath);
  end.setAttribute('cx', lastGeom.x.toFixed(1));
  end.setAttribute('cy', lastGeom.cumulativeY.toFixed(1));
  end.setAttribute('visibility', 'visible');
  endLabel.setAttribute('x', geo.endLabel.x.toFixed(1));
  endLabel.setAttribute('y', geo.endLabel.y.toFixed(1));
  endLabel.setAttribute('text-anchor', geo.endLabel.anchor);
  endLabel.textContent = geo.endLabel.text;
  endLabel.setAttribute('visibility', 'visible');

  const tickIdx = [...new Set([0, Math.floor((count - 1) / 2), count - 1])];
  tickIdx.forEach((i, idx) => {
    const anchor = idx === 0 ? 'start' : idx === tickIdx.length - 1 ? 'end' : 'middle';
    const label = pointsWithToday[i]?.isToday ? 'Today' : formatDay(pointsWithToday[i].t);
    addText(label, geo.points[i].x, geo.axisY, { 'text-anchor': anchor });
  });
}

function bindLivePanel() {
  const btn = document.querySelector('[data-growth-live]');
  const panel = document.querySelector('[data-live-panel]');
  if (!btn || !panel) return;
  btn.addEventListener('click', () => {
    const open = panel.hasAttribute('hidden');
    if (open) panel.removeAttribute('hidden');
    else panel.setAttribute('hidden', '');
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.textContent = open ? 'Hide live' : 'Live · last 30 min';
  });
}

function bindGrowthWindows() {
  document.querySelectorAll('[data-growth-window]').forEach((btn) => {
    btn.setAttribute('aria-pressed', Number(btn.getAttribute('data-growth-window')) === growthDays ? 'true' : 'false');
    btn.addEventListener('click', () => {
      const next = Number(btn.getAttribute('data-growth-window'));
      if (next !== 7 && next !== 30 && next !== 90) return;
      growthDays = next;
      document.querySelectorAll('[data-growth-window]').forEach((other) => {
        other.setAttribute('aria-pressed', other === btn ? 'true' : 'false');
      });
      if (latestData) paintOverview(latestData);
    });
  });
}

function paintRpm(series) {
  const svg = document.querySelector('[data-chart="rpm"]');
  const empty = document.querySelector('[data-chart-empty="rpm"]');
  if (!svg) return;
  const points = pointsToSeries(series, ['value']);
  const values = points.map((p) => p.value);
  const anyData = values.some((v) => v != null && v > 0);
  if (empty) empty.hidden = anyData;
  drawGrid(svg.querySelector('[data-chart-grid]'), 600, 220, 12);
  const { line, area } = chartPath(values, 600, 220, 12);
  const lineEl = svg.querySelector('[data-chart-line]');
  const areaEl = svg.querySelector('[data-chart-area]');
  if (lineEl) lineEl.setAttribute('d', line);
  if (areaEl) areaEl.setAttribute('d', area);
  const peak = anyData ? Math.max(...values.filter((v) => v != null)) : 0;
  const now = anyData ? [...values].reverse().find((v) => v != null) ?? 0 : 0;
  const peakEl = document.querySelector('[data-chart-peak="rpm"]');
  const nowEl = document.querySelector('[data-chart-now="rpm"]');
  if (peakEl) peakEl.textContent = anyData ? nfmt(peak) + ' /min' : '—';
  if (nowEl) nowEl.textContent = anyData ? nfmt(now) + ' /min' : '—';
}

function paintTpm(series) {
  const svg = document.querySelector('[data-chart="tpm"]');
  const empty = document.querySelector('[data-chart-empty="tpm"]');
  if (!svg) return;
  const points = pointsToSeries(series, ['input_tokens', 'output_tokens']);
  const inVals = points.map((p) => p.input_tokens);
  const outVals = points.map((p) => p.output_tokens);
  const allVals = inVals.concat(outVals);
  const anyData = allVals.some((v) => v != null && v > 0);
  if (empty) empty.hidden = anyData;
  // Pre-beta, an empty throughput chart alongside the empty traffic chart reads
  // as broken. Hide the whole card until there is real throughput to plot.
  const card = document.querySelector('[data-chart-card="tpm"]');
  if (card) card.hidden = !anyData;
  drawGrid(svg.querySelector('[data-chart-grid]'), 600, 220, 12);

  const max = Math.max(1, ...allVals.map((v) => (v == null ? 0 : v)));
  const w = 600, h = 220, pad = 12;
  const build = (values) => chartPath(values.map((v) => (v == null ? null : (v / max) * max)), w, h, pad);
  // Use a shared max so both lines share y-scale.
  const scale = (values) => {
    const step = values.length <= 1 ? 0 : (w - pad * 2) / (values.length - 1);
    const innerH = h - pad * 2;
    let line = '';
    const seg = [];
    values.forEach((v, i) => {
      if (v == null) return;
      const x = pad + step * i;
      const y = pad + innerH - (v / max) * innerH;
      seg.push({ x, y });
    });
    if (seg.length === 0) return { line: '', area: '' };
    seg.forEach((p, i) => {
      line += (i === 0 ? 'M' : 'L') + p.x.toFixed(1) + ' ' + p.y.toFixed(1) + ' ';
    });
    const first = seg[0];
    const lastP = seg[seg.length - 1];
    const area = line + 'L ' + lastP.x.toFixed(1) + ' ' + (pad + innerH) + ' L ' + first.x.toFixed(1) + ' ' + (pad + innerH) + ' Z';
    return { line: line.trim(), area };
  };

  const inPath = scale(inVals);
  const outPath = scale(outVals);
  svg.querySelector('[data-chart-line-in]').setAttribute('d', inPath.line);
  svg.querySelector('[data-chart-area-in]').setAttribute('d', inPath.area);
  svg.querySelector('[data-chart-line-out]').setAttribute('d', outPath.line);
  svg.querySelector('[data-chart-area-out]').setAttribute('d', outPath.area);

  const inPeak = anyData ? Math.max(0, ...inVals.filter((v) => v != null)) : 0;
  const outPeak = anyData ? Math.max(0, ...outVals.filter((v) => v != null)) : 0;
  const inPeakEl = document.querySelector('[data-chart-peak="tpm-in"]');
  const outPeakEl = document.querySelector('[data-chart-peak="tpm-out"]');
  if (inPeakEl) inPeakEl.textContent = anyData ? nfmt(inPeak) + ' /min' : '—';
  if (outPeakEl) outPeakEl.textContent = anyData ? nfmt(outPeak) + ' /min' : '—';
}

function healthStatusText(view) {
  if (!view) return 'Loading health feed…';
  if (view.status === 'error') return 'Health feed unavailable';
  if (view.status === 'stale' && view.errorMessage) return 'Showing last health snapshot';
  if (view.isEmpty) return 'Health feed empty';
  return 'Health feed live';
}

function paintHealthSummary(view) {
  if (!view) return;
  const routerModelsCount = Array.isArray(latestData?.router_models) ? latestData.router_models.length : 0;
  const hasActiveRouterFeed = view.status === 'error' && routerModelsCount > 0;
  if (els.healthPanel) {
    els.healthPanel.dataset.state =
      hasActiveRouterFeed ? 'stale' :
      view.status === 'error' ? 'error' :
      view.status === 'stale' ? 'stale' :
      view.isEmpty ? 'empty' : 'live';
  }
  if (els.healthStatus) {
    els.healthStatus.textContent = hasActiveRouterFeed
      ? 'Apple Silicon feed unavailable'
      : healthStatusText(view);
  }
  if (els.healthState) {
    els.healthState.textContent = hasActiveRouterFeed ? 'Router live' : stateLabel(view.summary.state);
    els.healthState.dataset.state = hasActiveRouterFeed ? 'degraded' : view.summary.state;
  }
  if (els.healthRoutable) {
    els.healthRoutable.textContent = hasActiveRouterFeed
      ? plural(routerModelsCount, 'router model') + ' live now'
      : (view.summary.routable ? 'Ready for buyer requests' : 'No models available right now');
  }
  if (els.healthFreshness) {
    if (hasActiveRouterFeed) {
      els.healthFreshness.textContent = 'Apple Silicon routability feed paused; Malibu Router endpoints remain active.';
    } else if (view.status === 'error') {
      els.healthFreshness.textContent = 'No health snapshot loaded.';
    } else if (view.status === 'stale' && view.errorMessage) {
      els.healthFreshness.textContent = 'Refresh failed; counters continue independently.';
    } else {
      els.healthFreshness.textContent =
        plural(view.summary.modelsTotal, 'model') + ' published · availability updates live';
    }
  }
}

function stateChip(state) {
  const span = document.createElement('span');
  span.className = 'net-state-chip';
  span.dataset.state = state;
  span.textContent = stateLabel(state);
  return span;
}

function metricLine(label, value) {
  const span = document.createElement('span');
  const strong = document.createElement('strong');
  strong.textContent = value;
  appendText(span, label + ' ');
  span.appendChild(strong);
  return span;
}

function modelStatusLabel(model, view) {
  if (view?.status === 'stale') return 'Last snapshot';
  if (model.state === 'degraded') return 'Limited capacity';
  if (model.state === 'offline') return 'Unavailable';
  if (model.state === 'unknown') return 'Updating';
  return 'Available';
}

function routeBadge(text, variant) {
  const span = document.createElement('span');
  span.className = 'net-route-badge' + (variant ? ' net-route-badge--' + variant : '');
  span.textContent = text;
  return span;
}

function buildUnifiedModelList() {
  const macModels = (latestHealth?.models || []).map((model) => ({
    kind: 'apple_silicon',
    id: model.modelId,
    name: model.displayName || model.modelId,
    modality: 'text',
    uncensored: /uncensored|abliterated/i.test(model.modelId || ''),
    tee: false,
    state: model.state,
    slotsFree: model.slotsFree,
    slotsTotal: model.slotsTotal,
    maxContextTokens: model.maxContextTokens,
    routingMeaning: model.routingMeaning,
  }));

  const routerModels = (latestData?.router?.models || []).map((m) => ({
    kind: 'router',
    id: m.id,
    name: m.name || m.id,
    modality: m.modality || 'text',
    uncensored: Boolean(m.uncensored),
    tee: Boolean(m.tee),
    state: 'operational',
    tokens24h: Number(m.tokens_24h || 0),
    requests24h: Number(m.requests_24h || 0),
    tokensTotal: Number(m.tokens_total || 0),
  }));

  return [...macModels, ...routerModels];
}

function matchesModelFilter(item, filter) {
  if (filter === 'all') return true;
  if (filter === 'apple_silicon') return item.kind === 'apple_silicon';
  if (filter === 'router') return item.kind === 'router';
  if (filter === 'uncensored') return item.uncensored;
  if (filter === 'tee') return item.tee;
  return item.modality === filter;
}

function renderUnifiedModels() {
  if (!els.healthModels) return;
  const all = buildUnifiedModelList();

  const filters = ['all', 'apple_silicon', 'router', 'tee', 'text', 'image', 'video', 'uncensored'];
  for (const f of filters) {
    const countEl = document.querySelector(`[data-filter-count="${f}"]`);
    if (countEl) countEl.textContent = String(all.filter((m) => matchesModelFilter(m, f)).length);
  }

  const macCount = all.filter((m) => m.kind === 'apple_silicon').length;
  const routerCount = all.filter((m) => m.kind === 'router').length;
  if (all.length > 0) {
    paintMetric('models_total_count', nfmt(all.length));
    const splitSub = document.querySelector('[data-metric="models_split_sub"]');
    if (splitSub) splitSub.textContent = nfmt(macCount) + ' Apple Silicon · ' + nfmt(routerCount) + ' Malibu Router';
    if (els.healthFreshness && latestHealth?.status !== 'error') {
      els.healthFreshness.textContent =
        nfmt(all.length) + ' models live (' + nfmt(macCount) + ' Apple Silicon · ' + nfmt(routerCount) + ' Malibu Router)';
    }
  }

  const visible = all.filter((item) => matchesModelFilter(item, activeModelFilter));
  els.healthModels.innerHTML = '';
  if (els.healthModelsEmpty) els.healthModelsEmpty.hidden = visible.length > 0;

  for (const item of visible) {
    const card = document.createElement('article');
    card.className = 'net-model-card';
    card.dataset.state = item.state;

    const head = document.createElement('div');
    head.className = 'net-model-card-head';
    const titleRow = document.createElement('div');
    titleRow.className = 'net-model-title-row';
    const dot = document.createElement('span');
    dot.className = 'net-model-dot';
    dot.dataset.state = item.state;
    const title = document.createElement('h3');
    title.textContent = item.name;
    titleRow.appendChild(dot);
    titleRow.appendChild(title);
    head.appendChild(titleRow);
    head.appendChild(routeBadge(item.kind === 'apple_silicon' ? 'Apple Silicon' : 'Malibu Router', item.kind === 'apple_silicon' ? 'mac' : 'router'));
    card.appendChild(head);

    const badges = document.createElement('div');
    badges.className = 'net-badge-row';
    badges.appendChild(routeBadge(item.modality, ''));
    if (item.uncensored) badges.appendChild(routeBadge('Uncensored', 'uncensored'));
    if (item.tee) badges.appendChild(routeBadge('TEE', 'tee'));
    if (item.kind === 'apple_silicon' && item.maxContextTokens !== null) {
      badges.appendChild(routeBadge(nfmt(item.maxContextTokens) + ' ctx', ''));
    }
    card.appendChild(badges);

    if (item.kind === 'apple_silicon') {
      const metrics = document.createElement('div');
      metrics.className = 'net-model-metrics';
      metrics.appendChild(metricLine('slots', item.slotsFree === null && item.slotsTotal === null ? '—' : nfmt(item.slotsFree) + '/' + nfmt(item.slotsTotal)));
      card.appendChild(metrics);

      const load = document.createElement('div');
      load.className = 'net-model-capacity-bar';
      const total = Number(item.slotsTotal);
      const free = Number(item.slotsFree);
      const fillPct = Number.isFinite(total) && total > 0 && Number.isFinite(free)
        ? Math.max(0, Math.min(100, (free / total) * 100))
        : 0;
      load.style.setProperty('--capacity-pct', fillPct + '%');
      load.dataset.state = item.state;
      load.setAttribute('role', 'meter');
      load.setAttribute('aria-label', item.name + ' available capacity');
      if (Number.isFinite(total) && total > 0) {
        load.setAttribute('aria-valuemin', '0');
        load.setAttribute('aria-valuemax', String(total));
        load.setAttribute('aria-valuenow', Number.isFinite(free) ? String(Math.max(0, free)) : '0');
      }
      const fill = document.createElement('span');
      load.appendChild(fill);
      card.appendChild(load);
    }

    const foot = document.createElement('div');
    foot.className = 'net-model-foot';
    const vol = document.createElement('span');
    if (item.kind === 'router') {
      if (item.tokens24h > 0) {
        vol.textContent = '24h routed: ' + nfmt(item.tokens24h) + ' tok';
      } else if (item.requests24h > 0) {
        vol.textContent = '24h routed: ' + nfmt(item.requests24h) + ' req';
      } else {
        vol.textContent = 'Routed live';
      }
    } else {
      vol.textContent = item.routingMeaning || 'Available';
    }
    const link = document.createElement('a');
    link.href = '/console/?mode=agent';
    link.textContent = 'Console →';
    foot.appendChild(vol);
    foot.appendChild(link);
    card.appendChild(foot);

    els.healthModels.appendChild(card);
  }
}

function bindModelFilters() {
  document.querySelectorAll('[data-model-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeModelFilter = btn.getAttribute('data-model-filter') || 'all';
      document.querySelectorAll('[data-model-filter]').forEach((other) => {
        other.setAttribute('aria-pressed', other === btn ? 'true' : 'false');
      });
      renderUnifiedModels();
    });
  });
}

function paintModelHealth() {
  renderUnifiedModels();
}

function paintMethodology(view) {
  const method = view?.methodology || {};
  if (els.healthMethodVersion) {
    els.healthMethodVersion.textContent = method.version || 'SPEC-017 public projection';
  }
  if (els.healthMethodCopy) {
    els.healthMethodCopy.textContent =
      'Availability combines the public coordinator snapshot, recent success, capacity, and freshness. If capacity is tight or the snapshot is stale, the model may be shown as limited until the next fresh update.';
  }
}

function paintRoutability(view) {
  if (!view) return;
  paintHealthSummary(view);
  paintModelHealth(view);
  paintMethodology(view);
}

function scheduleStaleCheck() {
  if (staleTimer) clearTimeout(staleTimer);
  staleTimer = null;
}

function scheduleHealthStaleCheck() {
  if (healthStaleTimer) clearTimeout(healthStaleTimer);
  healthStaleTimer = null;
}

function updateUpdatedLabel() {
  if (!els.updated) return;
  if (!latestFetchedAt) { els.updated.textContent = '—'; return; }
  els.updated.textContent = 'Updated ' + relTime(latestFetchedAt);
}

async function fetchOverview({ manual } = {}) {
  const now = Date.now();
  if (manual && now - lastFetchAt < MIN_MANUAL_MS) return;
  lastFetchAt = now;

  if (currentAbort) currentAbort.abort();
  currentAbort = new AbortController();

  if (!latestData) setStatus('idle', 'Connecting…');

  try {
    const needRouterFetch =
      ROUTER_STATS_URL &&
      (manual || !latestRouterStats || (now - latestRouterFetchedAt >= ROUTER_POLL_MS));

    const routerPromise = needRouterFetch
      ? fetch(ROUTER_STATS_URL, {
          signal: currentAbort.signal,
          headers: {
            'Accept': 'application/json',
            ...(latestRouterEtag ? { 'If-None-Match': latestRouterEtag } : {}),
          },
          cache: 'no-cache',
          mode: 'cors',
          credentials: 'omit',
        }).then(async (r) => {
          if (r.status === 304) {
            latestRouterFetchedAt = Date.now();
            return latestRouterStats;
          }
          if (!r.ok) return latestRouterStats;
          const etag = r.headers.get('etag');
          if (etag) latestRouterEtag = etag;
          const parsed = await r.json();
          latestRouterStats = parsed;
          latestRouterFetchedAt = Date.now();
          return parsed;
        }).catch(() => latestRouterStats)
      : Promise.resolve(latestRouterStats);

    const res = await fetch(OVERVIEW_URL, {
      signal: currentAbort.signal,
      headers: { 'Accept': 'application/json' },
      cache: 'no-store',
      mode: 'cors',
      credentials: 'omit',
    });

    if (res.status === 503) {
      let body = null;
      try { body = await res.json(); } catch { /* ignore */ }
      if (latestData) {
        setStatus('stale', 'Stale');
        showBanner('Coordinator is serving stale rollups. Showing the last good snapshot.');
      } else {
        setStatus('error', 'Warming up');
        showBanner('Stats are warming up on the coordinator. Try again in a moment.');
      }
      return;
    }
    if (!res.ok) {
      throw new Error('HTTP ' + res.status);
    }

    const [rawOverview, routerStats] = await Promise.all([res.json(), routerPromise]);
    const data = mergeRouterStats(rawOverview, routerStats);
    latestData = data;
    latestFetchedAt = Date.now();
    paintOverview(data);
    if (latestHealth) paintHealthSummary(latestHealth);
    setStatus('live', 'Live');
    showBanner('');
    updateUpdatedLabel();

    const staleAt = data.stale_after ? Date.parse(data.stale_after) : NaN;
    scheduleStaleCheck(staleAt);
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    console.warn('[network stats] fetch failed', err);
    if (latestData) {
      setStatus('stale', 'Retrying');
      showBanner('Could not reach the stats service. Showing the last snapshot.');
    } else {
      setStatus('error', 'Offline');
      showBanner('Could not reach the stats service (' + (STATS_BASE || 'unknown') + '). We\'ll keep trying.');
    }
  }
}

async function fetchRoutability({ manual } = {}) {
  const now = Date.now();
  if (manual && now - lastHealthFetchAt < MIN_MANUAL_MS) return;
  lastHealthFetchAt = now;

  if (currentHealthAbort) currentHealthAbort.abort();
  currentHealthAbort = new AbortController();

  try {
    const res = await fetch(ROUTABILITY_URL, {
      signal: currentHealthAbort.signal,
      headers: { 'Accept': 'application/json' },
      cache: 'no-store',
      mode: 'cors',
      credentials: 'omit',
    });

    if (!res.ok) {
      throw new Error('HTTP ' + res.status);
    }

    const data = await res.json();
    latestHealth = normalizeRoutabilityPayload(data);
    paintRoutability(latestHealth);
    scheduleHealthStaleCheck(latestHealth.staleAfterMs);
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    console.warn('[network routability] fetch failed', err);
    latestHealth = routabilityErrorView(err, latestHealth);
    paintRoutability(latestHealth);
  }
}

function fetchAll(opts) {
  fetchOverview(opts);
  fetchRoutability(opts);
}

function startPolling() {
  stopPolling();
  pollTimer = setInterval(() => {
    if (document.visibilityState === 'visible') fetchOverview();
  }, POLL_MS);
  healthPollTimer = setInterval(() => {
    if (document.visibilityState === 'visible') fetchRoutability();
  }, HEALTH_POLL_MS);
}

function stopPolling() {
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  if (healthPollTimer) { clearInterval(healthPollTimer); healthPollTimer = null; }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    fetchAll();
    startPolling();
  } else {
    stopPolling();
    if (currentAbort) currentAbort.abort();
    if (currentHealthAbort) currentHealthAbort.abort();
  }
});

if (els.refresh) {
  els.refresh.addEventListener('click', () => fetchAll({ manual: true }));
}

setInterval(updateUpdatedLabel, 15000);

bindGrowthWindows();
bindLivePanel();
bindModelFilters();
fetchAll();
startPolling();
