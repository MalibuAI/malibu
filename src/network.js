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
import {
  filterGenesisNodes,
  formatCompactCount,
  formatPoints,
  formatSprintCountdown,
  formatTokRate,
  formatUSDC,
  genesisErrorView,
  hardwareClassLabel,
  normalizeGenesisPayload,
} from './network-genesis.mjs';
import { mergeRouterStats } from './network-router.mjs';

const STATS_BASE = (import.meta.env.VITE_MACPROVIDER_STATS_BASE_URL || '').replace(/\/+$/, '');
const OVERVIEW_URL = STATS_BASE + '/v1/stats/overview';
const ROUTABILITY_URL = STATS_BASE + '/v1/stats/routability';
const GENESIS_LEADERBOARD_URL = STATS_BASE + '/v1/stats/genesis-leaderboard';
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
  healthSlots: document.querySelector('[data-health-slots]'),
  healthSlotsList: document.querySelector('[data-health-slots-list]'),
  healthSlotsEmpty: document.querySelector('[data-health-slots-empty]'),
  routerHealth: document.querySelector('[data-router-health]'),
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

  // Live pool capacity & router health (without duplicating the full /models/ directory)
  renderPoolCapacity();
  renderRouterHealth();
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
        plural(view.summary.modelsTotal, 'model') + ' warm on Apple Silicon · live slots update every 20s';
    }
  }
  const providersTotal = Number(view.summary?.providersTotal);
  const providersRoutable = Number(view.summary?.providersRoutable);
  if (Number.isFinite(providersTotal) && providersTotal > 0 && Number.isFinite(providersRoutable)) {
    const busyCount = Math.max(0, providersTotal - providersRoutable);
    paintMetric('nodes_breakdown', busyCount > 0 ? `${nfmt(providersRoutable)} ready · ${nfmt(busyCount)} busy` : `${nfmt(providersRoutable)} ready`);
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

function renderPoolCapacity() {
  const macModels = Array.isArray(latestHealth?.models) ? latestHealth.models : [];
  const totalSlots = macModels.reduce((acc, m) => acc + (Number(m.slotsTotal) || 0), 0);
  const freeSlots = macModels.reduce((acc, m) => acc + Math.max(0, Number(m.slotsFree) || 0), 0);

  if (els.healthSlots) {
    els.healthSlots.textContent = totalSlots > 0
      ? `${nfmt(freeSlots)} / ${nfmt(totalSlots)} slots free`
      : '';
  }

  const macCount = macModels.length;
  const routerCount = Array.isArray(latestData?.router?.models) ? latestData.router.models.length : 0;
  const totalCount = macCount + routerCount;
  if (totalCount > 0) {
    paintMetric('models_total_count', nfmt(totalCount));
    const splitSub = document.querySelector('[data-metric="models_split_sub"]');
    if (splitSub) splitSub.textContent = nfmt(macCount) + ' Apple Silicon · ' + nfmt(routerCount) + ' Malibu Router';
  }

  if (!els.healthSlotsList) return;
  els.healthSlotsList.innerHTML = '';
  if (els.healthSlotsEmpty) els.healthSlotsEmpty.hidden = macModels.length > 0;

  for (const model of macModels) {
    const card = document.createElement('article');
    card.className = 'net-model-card';
    card.dataset.state = model.state;

    const head = document.createElement('div');
    head.className = 'net-model-card-head';
    const titleRow = document.createElement('div');
    titleRow.className = 'net-model-title-row';
    const dot = document.createElement('span');
    dot.className = 'net-model-dot';
    dot.dataset.state = model.state;
    const title = document.createElement('h3');
    title.textContent = model.displayName || model.modelId;
    titleRow.appendChild(dot);
    titleRow.appendChild(title);
    head.appendChild(titleRow);
    head.appendChild(stateChip(model.state));
    card.appendChild(head);

    const badges = document.createElement('div');
    badges.className = 'net-badge-row';
    if (/uncensored|abliterated/i.test(model.modelId || '')) {
      badges.appendChild(routeBadge('Uncensored', 'uncensored'));
    }
    if (model.maxContextTokens !== null) {
      badges.appendChild(routeBadge(nfmt(model.maxContextTokens) + ' ctx', ''));
    }
    if (model.providerCount > 0) {
      badges.appendChild(routeBadge(plural(model.providerCount, 'Mac'), 'mac'));
    }
    card.appendChild(badges);

    const metrics = document.createElement('div');
    metrics.className = 'net-model-metrics';
    metrics.appendChild(metricLine('slots free', model.slotsFree === null && model.slotsTotal === null ? '—' : nfmt(model.slotsFree) + '/' + nfmt(model.slotsTotal)));
    metrics.appendChild(metricLine('routable', `${nfmt(model.routableProviderCount)}/${nfmt(model.providerCount)}`));
    card.appendChild(metrics);

    const load = document.createElement('div');
    load.className = 'net-model-capacity-bar';
    const total = Number(model.slotsTotal);
    const free = Number(model.slotsFree);
    const fillPct = Number.isFinite(total) && total > 0 && Number.isFinite(free)
      ? Math.max(0, Math.min(100, (free / total) * 100))
      : 0;
    load.style.setProperty('--capacity-pct', fillPct + '%');
    load.dataset.state = model.state;
    load.setAttribute('role', 'meter');
    load.setAttribute('aria-label', (model.displayName || model.modelId) + ' slot availability');
    if (Number.isFinite(total) && total > 0) {
      load.setAttribute('aria-valuemin', '0');
      load.setAttribute('aria-valuemax', String(total));
      load.setAttribute('aria-valuenow', Number.isFinite(free) ? String(Math.max(0, free)) : '0');
    }
    load.appendChild(document.createElement('span'));
    card.appendChild(load);

    const foot = document.createElement('div');
    foot.className = 'net-model-foot';
    const msg = document.createElement('span');
    msg.textContent = model.routingMeaning || 'Available';
    foot.appendChild(msg);
    if (Number(model.slotsFree) > 0 && model.state !== 'offline') {
      const link = document.createElement('a');
      link.href = `/console/?model=${encodeURIComponent(model.modelId)}`;
      link.textContent = 'Chat →';
      foot.appendChild(link);
    } else {
      const link = document.createElement('a');
      link.href = '/models/';
      link.textContent = 'Catalog →';
      foot.appendChild(link);
    }
    card.appendChild(foot);
    els.healthSlotsList.appendChild(card);
  }
}

function renderRouterHealth() {
  const host = els.routerHealth;
  if (!host) return;
  const router = latestData?.router || {};
  const models = Array.isArray(router.models) ? router.models : [];
  if (!models.length) {
    host.innerHTML = '<div class="net-chart-eyebrow">Malibu Router &amp; TEE traffic</div>'
      + '<p style="margin:8px 0 0;font-size:13.5px;color:rgba(250,251,255,0.65);">Awaiting live router summary. <a href="/models/" style="color:#FFC629;text-decoration:underline;">View full catalog &amp; pricing →</a></p>';
    return;
  }

  const uncensoredCount = models.filter((m) => m.uncensored || /uncensored|abliterated/i.test(m.id || '')).length;
  const teeCount = models.filter((m) => m.tee).length;
  const textCount = models.filter((m) => (m.modality || 'text') === 'text').length;
  const imgCount = models.filter((m) => m.modality === 'image').length;
  const vidCount = models.filter((m) => m.modality === 'video').length;
  const top5 = [...models]
    .sort((a, b) => Number(b.tokens_24h || 0) - Number(a.tokens_24h || 0))
    .slice(0, 5);
  const maxTok = Math.max(1, Number(top5[0]?.tokens_24h || 1));

  host.innerHTML = '';

  const head = document.createElement('div');
  head.className = 'net-router-head';
  const eyebrow = document.createElement('div');
  eyebrow.className = 'net-chart-eyebrow';
  eyebrow.textContent = 'Malibu Router & TEE telemetry';
  const countBadge = routeBadge(`${nfmt(models.length)} endpoints`, 'router');
  head.append(eyebrow, countBadge);
  host.appendChild(head);

  const mix = document.createElement('div');
  mix.className = 'net-router-mix';
  const stats = [
    ['Uncensored', nfmt(uncensoredCount)],
    ['NVIDIA TEE', nfmt(teeCount)],
    ['Text', nfmt(textCount)],
    ['Image / Video', `${nfmt(imgCount)} / ${nfmt(vidCount)}`],
    ['24h Volume', router.tokens_24h > 0 ? `${nfmt(router.tokens_24h)} tok` : '—'],
    ['24h Requests', router.requests_24h > 0 ? nfmt(router.requests_24h) : '—'],
  ];
  for (const [label, val] of stats) {
    const cell = document.createElement('div');
    cell.className = 'net-router-mix-cell';
    const k = document.createElement('span');
    k.textContent = label;
    const v = document.createElement('strong');
    v.textContent = val;
    cell.append(k, v);
    mix.appendChild(cell);
  }
  host.appendChild(mix);

  const sub = document.createElement('div');
  sub.className = 'net-chart-eyebrow';
  sub.style.margin = '14px 0 8px';
  sub.textContent = 'Top routed endpoints (24h)';
  host.appendChild(sub);

  const list = document.createElement('ul');
  list.className = 'net-router-top-list';
  for (const m of top5) {
    const li = document.createElement('li');
    const top = document.createElement('div');
    top.className = 'net-router-top-row';
    const nameEl = document.createElement('span');
    nameEl.className = 'net-router-top-name';
    nameEl.textContent = m.name || m.id;
    const tokEl = document.createElement('span');
    tokEl.className = 'net-router-top-val';
    tokEl.textContent = Number(m.tokens_24h) > 0
      ? `${nfmt(m.tokens_24h)} tok`
      : (Number(m.requests_24h) > 0 ? `${nfmt(m.requests_24h)} req` : 'Live');
    top.append(nameEl, tokEl);

    const bar = document.createElement('div');
    bar.className = 'net-router-top-bar';
    const fill = document.createElement('span');
    const pct = Number(m.tokens_24h) > 0 ? Math.max(4, Math.min(100, (Number(m.tokens_24h) / maxTok) * 100)) : 4;
    fill.style.width = `${pct.toFixed(1)}%`;
    bar.appendChild(fill);
    li.append(top, bar);
    list.appendChild(li);
  }
  host.appendChild(list);

  const foot = document.createElement('div');
  foot.className = 'net-model-foot';
  foot.style.marginTop = '14px';
  const note = document.createElement('span');
  note.textContent = 'Full pricing, provenance & IDs live on Models';
  const link = document.createElement('a');
  link.href = '/models/';
  link.textContent = 'Browse all models & pricing →';
  foot.append(note, link);
  host.appendChild(foot);
}

function paintModelHealth() {
  renderPoolCapacity();
  renderRouterHealth();
}

function paintMethodology(view) {
  const method = view?.methodology || {};
  if (els.healthMethodVersion) {
    els.healthMethodVersion.textContent = method.version
      ? `${method.version} + Malibu Router feed`
      : 'SPEC-017 public projection + Malibu Router feed';
  }
  if (els.healthMethodCopy) {
    els.healthMethodCopy.textContent =
      'Apple Silicon slot availability reflects real-time coordinator capacity across warm Mac nodes. Router metrics summarize 24h traffic across text, image, and video endpoints.';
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
  fetchGenesisLeaderboard(opts);
}

function startPolling() {
  stopPolling();
  pollTimer = setInterval(() => {
    if (document.visibilityState === 'visible') {
      fetchOverview();
      fetchGenesisLeaderboard();
    }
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
    if (currentGenesisAbort) currentGenesisAbort.abort();
  }
});

if (els.refresh) {
  els.refresh.addEventListener('click', () => fetchAll({ manual: true }));
}

const genesisEls = {
  panel: document.querySelector('[data-genesis-panel]'),
  countdown: document.querySelector('[data-genesis-countdown]'),
  slots: document.querySelector('[data-genesis-metric="slots"]'),
  split: document.querySelector('[data-genesis-metric="split"]'),
  onlineSub: document.querySelector('[data-genesis-metric="online_sub"]'),
  tokens: document.querySelector('[data-genesis-metric="tokens"]'),
  tokens24hSub: document.querySelector('[data-genesis-metric="tokens_24h_sub"]'),
  usdc: document.querySelector('[data-genesis-metric="usdc"]'),
  pointsSub: document.querySelector('[data-genesis-metric="points_sub"]'),
  podium: document.querySelector('[data-genesis-podium]'),
  searchInput: document.querySelector('[data-genesis-search]'),
  myNodeReadout: document.querySelector('[data-genesis-mynode-readout]'),
  status: document.querySelector('[data-genesis-status]'),
  tableWrap: document.querySelector('[data-genesis-table-wrap]'),
  tbody: document.querySelector('[data-genesis-tbody]'),
  standbyWrap: document.querySelector('[data-genesis-standby-wrap]'),
  standbyToggle: document.querySelector('[data-genesis-standby-toggle]'),
  standbyTable: document.querySelector('[data-genesis-standby-table]'),
  standbyTbody: document.querySelector('[data-genesis-standby-tbody]'),
  empty: document.querySelector('[data-genesis-empty]'),
  windows: Array.from(document.querySelectorAll('[data-genesis-window]')),
  filters: Array.from(document.querySelectorAll('[data-genesis-filter]')),
  setupTabs: Array.from(document.querySelectorAll('[data-genesis-setup-tab]')),
  setupPanels: Array.from(document.querySelectorAll('[data-genesis-setup-panel]')),
  copyBtns: Array.from(document.querySelectorAll('[data-genesis-copy]')),
};

let currentGenesisAbort = null;
let lastGenesisFetchAt = 0;
let latestGenesisView = null;
let selectedGenesisFilter = 'all';
let selectedGenesisWindow = 'weekly';
let genesisSearchQuery = '';

function escHtml(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function shortModelName(modelId) {
  if (!modelId) return '';
  const parts = String(modelId).split('/');
  const leaf = parts[parts.length - 1] || modelId;
  return leaf.length > 26 ? leaf.slice(0, 24) + '…' : leaf;
}

function nodePointsForWindow(node) {
  return selectedGenesisWindow === 'weekly' ? node.weeklyPoints : node.genesisPoints;
}

function downloadRigCardPng(node, rank) {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 675;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const bg = ctx.createLinearGradient(0, 0, 1200, 675);
  bg.addColorStop(0, '#0C2B34');
  bg.addColorStop(1, '#143A45');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1200, 675);

  ctx.strokeStyle = 'rgba(255, 198, 41, 0.35)';
  ctx.lineWidth = 3;
  ctx.strokeRect(36, 36, 1128, 603);

  ctx.fillStyle = '#FFC629';
  ctx.font = '600 22px "JetBrains Mono", monospace';
  ctx.fillText('MALIBU HARDWARE BENCH · SEASON 1 · WEEK 1 $250 SPRINT', 72, 96);

  ctx.fillStyle = '#FAFBFF';
  ctx.font = '700 84px "Hanken Grotesk", sans-serif';
  ctx.fillText(`#${rank}  ${node.handle}`, 72, 200);

  ctx.fillStyle = '#4BB8D0';
  ctx.font = '500 34px "Hanken Grotesk", sans-serif';
  ctx.fillText(`${node.gpuTier}${node.warmModel ? '  ·  ' + shortModelName(node.warmModel) : ''}`, 72, 265);

  const pts = nodePointsForWindow(node);
  const stats = [
    ['POINTS', formatPoints(pts)],
    ['LIVE SPEED', formatTokRate(node.liveTokS)],
    ['SERVED TOKENS', formatCompactCount(node.tokensTotal)],
    ['STATUS', node.online ? 'ONLINE · LIVE' : (node.lastActiveBucket || 'STANDBY').toUpperCase()],
  ];
  stats.forEach(([label, val], idx) => {
    const x = 72 + idx * 270;
    ctx.fillStyle = 'rgba(250, 251, 255, 0.06)';
    ctx.fillRect(x, 330, 248, 150);
    ctx.fillStyle = 'rgba(250, 251, 255, 0.62)';
    ctx.font = '500 18px "JetBrains Mono", monospace';
    ctx.fillText(label, x + 20, 375);
    ctx.fillStyle = idx === 0 ? '#FFC629' : '#FAFBFF';
    ctx.font = '700 34px "JetBrains Mono", monospace';
    ctx.fillText(String(val), x + 20, 435);
  });

  ctx.fillStyle = 'rgba(250, 251, 255, 0.72)';
  ctx.font = '500 24px "JetBrains Mono", monospace';
  ctx.fillText('malibu.tech/network  ·  Uncensored AI Router on Apple Silicon & NVIDIA', 72, 590);

  const link = document.createElement('a');
  link.download = `malibu-rig-${node.handle}-rank${rank}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

function renderGenesisRowHtml(n, rank) {
  const hwBadgeClass = n.hardwareClass === 'nvidia' ? 'net-hw-nvidia' : 'net-hw-apple';
  const hwTag = hardwareClassLabel(n.hardwareClass);
  const badgeHtml = n.genesisBadge === '2x_genesis'
    ? `<span class="net-genesis-badge" title="Permanent Season 1 Slot #${n.genesisSlot || rank}">2×</span>`
    : '';
  const statusDotClass = n.online ? 'is-online' : 'is-offline';
  const statusLabel = n.online ? 'online' : escHtml(n.lastActiveBucket || 'offline');
  const refHtml = n.referralBonusPoints > 0
    ? `<div class="net-genesis-ref-sub">+${escHtml(formatPoints(n.referralBonusPoints))} ref</div>`
    : '';
  const slotMeta = n.genesisSlot > 0 ? `#${n.genesisSlot}` : `${n.multiplier}×`;
  const modelHtml = n.warmModel
    ? `<div class="net-genesis-meta-sub">${escHtml(shortModelName(n.warmModel))}${n.slotsTotal > 0 ? ` · ${n.slotsFree}/${n.slotsTotal} free` : ''}</div>`
    : '';
  const usdcDisplay = n.usdcEarned !== null ? formatUSDC(n.usdcEarned) : n.usdcBucket;
  const pts = nodePointsForWindow(n);
  const prizeBadge = selectedGenesisWindow === 'weekly' && rank <= 3
    ? `<span class="net-rank-prize">$${[125, 75, 50][rank - 1]}</span>`
    : '';

  return `<tr data-node-handle="${escHtml(n.handle)}">
    <td><span class="net-genesis-rank">#${escHtml(rank)}</span>${prizeBadge}</td>
    <td>
      <div class="net-genesis-node-cell">
        <span class="net-genesis-dot ${statusDotClass}" aria-hidden="true"></span>
        <span class="net-genesis-handle">${escHtml(n.handle)}</span>
        ${badgeHtml}
      </div>
      <div class="net-genesis-meta-sub">Slot ${escHtml(slotMeta)} · ${statusLabel}</div>
    </td>
    <td>
      <div class="net-genesis-hw-cell">
        <span class="net-hw-pill ${hwBadgeClass}">${escHtml(hwTag)}</span>
        <span>${escHtml(n.gpuTier)}</span>
      </div>
      ${modelHtml}
    </td>
    <td><span class="net-mono">${escHtml(formatTokRate(n.liveTokS))}</span></td>
    <td>
      <span class="net-mono">${escHtml(formatCompactCount(n.tokens24h))}</span>
      <span class="net-genesis-meta-inline">/ ${escHtml(formatCompactCount(n.tokensTotal))}</span>
    </td>
    <td><span class="net-mono">${escHtml(usdcDisplay)}</span></td>
    <td class="num">
      <div class="net-genesis-pts">${escHtml(formatPoints(pts))}</div>
      ${refHtml}
    </td>
    <td class="num">
      <button type="button" class="net-share-rig-btn" data-share-handle="${escHtml(n.handle)}" data-share-rank="${escHtml(rank)}" title="Download X Rig Card PNG">Share</button>
    </td>
  </tr>`;
}

function paintGenesisLeaderboard(view) {
  if (!genesisEls.panel) return;
  if (!view || view.status === 'error') {
    genesisEls.panel.dataset.state = 'error';
    if (genesisEls.status) genesisEls.status.textContent = view?.error || 'Live leaderboard temporarily unavailable';
    if (genesisEls.tableWrap) genesisEls.tableWrap.hidden = true;
    if (genesisEls.podium) genesisEls.podium.hidden = true;
    if (genesisEls.empty) {
      genesisEls.empty.hidden = false;
      genesisEls.empty.textContent = 'Season 1 Hardware Bench feed could not be reached. Please refresh shortly.';
    }
    return;
  }

  genesisEls.panel.dataset.state = view.freshness === 'stale' ? 'stale' : 'live';
  if (genesisEls.countdown && view.sprint) {
    genesisEls.countdown.textContent = `${view.sprint.name} · ${formatSprintCountdown(view.sprint.endsAt)}`;
  }

  const sum = view.summary || {};
  if (genesisEls.slots) genesisEls.slots.textContent = `${sum.genesisSlotsClaimed ?? 0} / ${sum.genesisSlotsTotal ?? 100}`;
  if (genesisEls.split) genesisEls.split.textContent = `${sum.appleNodes ?? 0} · ${sum.nvidiaNodes ?? 0}`;
  if (genesisEls.onlineSub) genesisEls.onlineSub.textContent = `${sum.nodesOnline ?? 0} online right now`;
  if (genesisEls.tokens) genesisEls.tokens.textContent = formatCompactCount(sum.tokensTotal ?? 0);
  if (genesisEls.tokens24hSub) genesisEls.tokens24hSub.textContent = `24h: ${formatCompactCount(sum.tokens24h ?? 0)}`;
  if (genesisEls.usdc) genesisEls.usdc.textContent = sum.usdcEarnedBucket || '$0';
  if (genesisEls.pointsSub) genesisEls.pointsSub.textContent = `Season 1 points: ${formatPoints(sum.totalGenesisPoints ?? 0)}`;

  let ranked = filterGenesisNodes(view.nodes, selectedGenesisFilter);
  if (selectedGenesisFilter !== 'speed') {
    ranked = ranked.slice().sort((a, b) => {
      const pa = nodePointsForWindow(a);
      const pb = nodePointsForWindow(b);
      if (pb !== pa) return pb - pa;
      if (b.online !== a.online) return Number(b.online) - Number(a.online);
      return b.tokensTotal - a.tokensTotal;
    });
  }

  // Update "My Node" readout
  if (genesisEls.myNodeReadout) {
    const q = genesisSearchQuery.trim().toLowerCase();
    if (!q) {
      const top1 = ranked[0];
      genesisEls.myNodeReadout.innerHTML = top1
        ? `<strong>#1 to beat:</strong> <code>${escHtml(top1.handle)}</code> (${escHtml(top1.gpuTier)}) · <strong>${escHtml(formatPoints(nodePointsForWindow(top1)))} pts</strong>${top1.liveTokS > 0 ? ` · ${escHtml(formatTokRate(top1.liveTokS))}` : ''}`
        : 'Enter your handle to see your rank and distance to Top 3 ($50+ USDC).';
    } else {
      const idx = ranked.findIndex((n) => n.handle.toLowerCase().includes(q));
      if (idx === -1) {
        genesisEls.myNodeReadout.textContent = `No node matching "${genesisSearchQuery}" in this view.`;
      } else {
        const mine = ranked[idx];
        const myRank = idx + 1;
        const myPts = nodePointsForWindow(mine);
        let gapCopy = myRank <= 3
          ? `In the Week 1 prize zone ($${[125, 75, 50][myRank - 1]} Base USDC)!`
          : '';
        if (myRank > 3 && ranked[2]) {
          const diff = Math.max(0, nodePointsForWindow(ranked[2]) - myPts);
          gapCopy = `${formatPoints(diff)} pts behind #3 ($50 USDC)`;
        }
        genesisEls.myNodeReadout.innerHTML = `<strong>#${myRank} ${escHtml(mine.handle)}</strong> · ${escHtml(formatPoints(myPts))} pts · ${escHtml(gapCopy)} <button type="button" class="net-share-rig-btn" data-share-handle="${escHtml(mine.handle)}" data-share-rank="${myRank}">Share Rig PNG</button>`;
      }
    }
  }

  // Render Top-3 Podium
  if (genesisEls.podium) {
    const podiumNodes = ranked.slice(0, 3);
    if (podiumNodes.length > 0) {
      genesisEls.podium.hidden = false;
      const prizes = view.sprint?.prizesUsdc || [125, 75, 50];
      const tiers = ['gold', 'silver', 'bronze'];
      genesisEls.podium.innerHTML = podiumNodes.map((n, i) => {
        const pts = nodePointsForWindow(n);
        const prizeTag = selectedGenesisWindow === 'weekly' && prizes[i]
          ? `<span class="net-podium-prize">$${prizes[i]} USDC</span>`
          : `<span class="net-podium-prize">#${i + 1}</span>`;
        const dotClass = n.online ? 'is-online' : 'is-offline';
        return `<article class="net-podium-card net-podium-${tiers[i]}">
          <div class="net-podium-top">
            <span class="net-podium-rank">#${i + 1}</span>
            ${prizeTag}
          </div>
          <div class="net-podium-handle">
            <span class="net-genesis-dot ${dotClass}" aria-hidden="true"></span>
            <strong>${escHtml(n.handle)}</strong>
            ${n.genesisBadge === '2x_genesis' ? '<span class="net-genesis-badge">2×</span>' : ''}
          </div>
          <div class="net-podium-hw">${escHtml(n.gpuTier)}</div>
          ${n.warmModel ? `<div class="net-podium-model">${escHtml(shortModelName(n.warmModel))}</div>` : ''}
          <div class="net-podium-metrics">
            <div><span>Points</span><strong class="net-podium-pts">${escHtml(formatPoints(pts))}</strong></div>
            <div><span>Speed</span><strong>${escHtml(formatTokRate(n.liveTokS))}</strong></div>
            <div><span>24h Tok</span><strong>${escHtml(formatCompactCount(n.tokens24h))}</strong></div>
          </div>
          <div class="net-podium-foot">
            <span>${n.online ? 'Live now' : escHtml(n.lastActiveBucket || 'Offline')}</span>
            <button type="button" class="net-share-rig-btn" data-share-handle="${escHtml(n.handle)}" data-share-rank="${i + 1}">Share Rig →</button>
          </div>
        </article>`;
      }).join('');
    } else {
      genesisEls.podium.hidden = true;
    }
  }

  const activeRows = ranked.filter((n) => n.online || nodePointsForWindow(n) > 0 || n.tokensTotal > 0);
  const standbyRows = ranked.filter((n) => !(n.online || nodePointsForWindow(n) > 0 || n.tokensTotal > 0));

  if (genesisEls.status) {
    const countCopy = `${activeRows.length} active · ${standbyRows.length} standby`;
    genesisEls.status.textContent = view.freshness === 'stale'
      ? `Stale snapshot · ${countCopy}`
      : `Live · ${countCopy}`;
  }

  if (!ranked.length) {
    if (genesisEls.tableWrap) genesisEls.tableWrap.hidden = true;
    if (genesisEls.standbyWrap) genesisEls.standbyWrap.hidden = true;
    if (genesisEls.empty) {
      genesisEls.empty.hidden = false;
      genesisEls.empty.textContent = view.nodes.length === 0
        ? 'No verified nodes registered yet — claim one of the first 100 2× Genesis slots below.'
        : 'No verified nodes match the current filter.';
    }
    return;
  }

  if (genesisEls.empty) genesisEls.empty.hidden = true;
  if (genesisEls.tableWrap) genesisEls.tableWrap.hidden = activeRows.length === 0;
  if (genesisEls.tbody) {
    genesisEls.tbody.innerHTML = activeRows.map((n, i) => renderGenesisRowHtml(n, i + 1)).join('');
  }
  if (genesisEls.standbyWrap && genesisEls.standbyToggle && genesisEls.standbyTbody) {
    if (standbyRows.length > 0) {
      genesisEls.standbyWrap.hidden = false;
      const expanded = genesisEls.standbyToggle.getAttribute('aria-expanded') === 'true';
      genesisEls.standbyToggle.textContent = expanded
        ? `Hide ${standbyRows.length} standby nodes`
        : `Show ${standbyRows.length} offline standby nodes`;
      genesisEls.standbyTbody.innerHTML = standbyRows
        .map((n, i) => renderGenesisRowHtml(n, activeRows.length + i + 1))
        .join('');
    } else {
      genesisEls.standbyWrap.hidden = true;
    }
  }
}

async function fetchGenesisLeaderboard({ manual = false } = {}) {
  if (!genesisEls.panel) return;
  const now = Date.now();
  if (manual && now - lastGenesisFetchAt < MIN_MANUAL_MS) return;
  lastGenesisFetchAt = now;

  if (currentGenesisAbort) currentGenesisAbort.abort();
  currentGenesisAbort = new AbortController();

  try {
    const res = await fetch(GENESIS_LEADERBOARD_URL, {
      cache: 'no-store',
      signal: currentGenesisAbort.signal,
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    const view = normalizeGenesisPayload(data);
    if (!view) throw new Error('Invalid genesis leaderboard payload');
    latestGenesisView = view;
    paintGenesisLeaderboard(latestGenesisView);
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    console.warn('[network genesis] fetch failed', err);
    latestGenesisView = genesisErrorView(err, latestGenesisView);
    paintGenesisLeaderboard(latestGenesisView);
  }
}

function bindGenesisControls() {
  for (const btn of genesisEls.windows) {
    btn.addEventListener('click', () => {
      selectedGenesisWindow = btn.dataset.genesisWindow || 'weekly';
      for (const b of genesisEls.windows) {
        b.setAttribute('aria-pressed', String(b === btn));
      }
      if (latestGenesisView) paintGenesisLeaderboard(latestGenesisView);
    });
  }

  for (const btn of genesisEls.filters) {
    btn.addEventListener('click', () => {
      selectedGenesisFilter = btn.dataset.genesisFilter || 'all';
      for (const b of genesisEls.filters) {
        b.setAttribute('aria-pressed', String(b === btn));
      }
      if (latestGenesisView) paintGenesisLeaderboard(latestGenesisView);
    });
  }

  if (genesisEls.searchInput) {
    genesisEls.searchInput.addEventListener('input', () => {
      genesisSearchQuery = genesisEls.searchInput.value || '';
      if (latestGenesisView) paintGenesisLeaderboard(latestGenesisView);
    });
  }

  if (genesisEls.standbyToggle && genesisEls.standbyTable) {
    genesisEls.standbyToggle.addEventListener('click', () => {
      const next = genesisEls.standbyToggle.getAttribute('aria-expanded') !== 'true';
      genesisEls.standbyToggle.setAttribute('aria-expanded', String(next));
      genesisEls.standbyTable.hidden = !next;
      if (latestGenesisView) paintGenesisLeaderboard(latestGenesisView);
    });
  }

  if (genesisEls.panel) {
    genesisEls.panel.addEventListener('click', (ev) => {
      const btn = ev.target && ev.target.closest ? ev.target.closest('[data-share-handle]') : null;
      if (!btn || !latestGenesisView) return;
      const handle = btn.dataset.shareHandle;
      const rank = Number(btn.dataset.shareRank) || 1;
      const node = latestGenesisView.nodes.find((n) => n.handle === handle);
      if (node) downloadRigCardPng(node, rank);
    });
  }

  for (const tab of genesisEls.setupTabs) {
    tab.addEventListener('click', () => {
      const target = tab.dataset.genesisSetupTab || 'apple';
      for (const t of genesisEls.setupTabs) {
        t.setAttribute('aria-selected', String(t === tab));
      }
      for (const panel of genesisEls.setupPanels) {
        panel.hidden = panel.dataset.genesisSetupPanel !== target;
      }
    });
  }

  for (const btn of genesisEls.copyBtns) {
    btn.addEventListener('click', async () => {
      const sel = btn.dataset.copyTarget;
      const target = sel ? document.querySelector(sel) : null;
      if (!target) return;
      try {
        await navigator.clipboard.writeText(target.textContent || '');
        const prev = btn.textContent;
        btn.textContent = 'Copied';
        setTimeout(() => { btn.textContent = prev; }, 1600);
      } catch {
        // Ignore clipboard denial on non-HTTPS previews.
      }
    });
  }
}

setInterval(updateUpdatedLabel, 15000);

bindGrowthWindows();
bindLivePanel();
bindGenesisControls();
fetchAll();
startPolling();
