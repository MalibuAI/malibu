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
  buildShareToXUrl,
  displayNodeName,
  filterGenesisNodes,
  formatCompactCount,
  formatPoints,
  formatRankDelta,
  formatSprintCountdown,
  formatTokRate,
  formatUSDC,
  genesisErrorView,
  hardwareClassLabel,
  normalizeGenesisPayload,
  normalizeHighlights,
  shouldShowUsdcBucket,
} from './network-genesis.mjs';
import {
  buildFlopShareToXUrl,
  displayFlopMinerName,
  filterFlopMiners,
  flopErrorView,
  formatGflops,
  formatPct,
  normalizeFlopHighlights,
  normalizeFlopPayload,
  requestFlopChallenge,
  shortenSs58,
  signWithInjectedWeb3,
  submitFlopClaim,
  submitFlopOptOut,
} from './network-flop.mjs';
import { mergeRouterStats } from './network-router.mjs';

const STATS_BASE = (import.meta.env.VITE_MACPROVIDER_STATS_BASE_URL || '').replace(/\/+$/, '');
const OVERVIEW_URL = STATS_BASE + '/v1/stats/overview';
const ROUTABILITY_URL = STATS_BASE + '/v1/stats/routability';
const GENESIS_LEADERBOARD_URL = STATS_BASE + '/v1/stats/genesis-leaderboard';
const FLOP_LEADERBOARD_URL = STATS_BASE + '/v1/stats/flop-leaderboard';
const ROUTER_STATS_URL = (import.meta.env.VITE_MALIBU_ROUTER_STATS_URL || (STATS_BASE + '/v1/stats/router.json')).trim();
const MP_KEY_STORAGE = 'malibu.mp.key';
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
  fetchFlopLeaderboard(opts);
}

function startPolling() {
  stopPolling();
  pollTimer = setInterval(() => {
    if (document.visibilityState === 'visible') {
      fetchOverview();
      fetchGenesisLeaderboard();
      fetchFlopLeaderboard();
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
    if (currentFlopAbort) currentFlopAbort.abort();
  }
});

if (els.refresh) {
  els.refresh.addEventListener('click', () => fetchAll({ manual: true }));
}

const genesisEls = {
  panel: document.querySelector('[data-genesis-panel]'),
  countdown: document.querySelector('[data-genesis-countdown]'),
  slots: Array.from(document.querySelectorAll('[data-genesis-metric="slots"]')),
  online: document.querySelector('[data-genesis-metric="online"]'),
  split: document.querySelector('[data-genesis-metric="split"]'),
  tokens: document.querySelector('[data-genesis-metric="tokens"]'),
  tokens24h: document.querySelector('[data-genesis-metric="tokens24h"]'),
  usdc: document.querySelector('[data-genesis-metric="usdc"]'),
  usdcCard: document.querySelector('[data-genesis-usdc-card]'),
  prizePool: document.querySelector('[data-genesis-metric="prize_pool"]'),
  pointsSub: document.querySelector('[data-genesis-metric="points_sub"]'),
  podium: document.querySelector('[data-genesis-podium]'),
  highlights: document.querySelector('[data-genesis-highlights]'),
  raceCard: document.querySelector('[data-genesis-race-card]'),
  raceSvg: document.querySelector('[data-genesis-race-svg]'),
  raceLegend: document.querySelector('[data-genesis-race-legend]'),
  raceMeta: document.querySelector('[data-genesis-race-meta]'),
  searchInput: document.querySelector('[data-genesis-search]'),
  myNodeReadout: document.querySelector('[data-genesis-my-node], [data-genesis-mynode-readout]'),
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
let pinnedRaceHandle = null;
let hoveredRaceHandle = null;

const RACE_COLORS = [
  '#FFC629',
  '#F76B57',
  '#4BB8D0',
  '#60AB9A',
  '#FFB347',
  '#A594F9',
  '#E87EA1',
  '#7CE8FF',
  '#B5E48C',
  '#F4A261',
];

const MEDAL_LABELS = {
  grandmaster: 'Grandmaster',
  master: 'Master',
  contributor: 'Contributor',
};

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

function sanitizeXHandle(xHandle) {
  const clean = String(xHandle || '').trim().replace(/^@+/, '');
  return /^[A-Za-z0-9_]{1,15}$/.test(clean) ? clean : '';
}

function renderXHandleLinkHtml(xHandle) {
  const clean = sanitizeXHandle(xHandle);
  if (!clean) return '';
  return `<a href="https://x.com/${encodeURIComponent(clean)}" target="_blank" rel="noopener noreferrer" class="net-x-handle">@${escHtml(clean)}</a>`;
}

function renderMedalPillHtml(medalTier) {
  const key = String(medalTier || '').toLowerCase();
  const label = MEDAL_LABELS[key];
  if (!label) return '';
  return `<span class="net-medal-pill net-medal-${key}">${label}</span>`;
}

function renderRankDeltaHtml(delta) {
  const info = formatRankDelta(delta);
  if (!info) return '';
  return `<span class="net-rank-delta is-${info.dir}" title="24h rank change">${escHtml(info.text)}</span>`;
}

function renderShareActionsHtml(node, rank, sprint) {
  const xUrl = buildShareToXUrl(node, rank, sprint);
  return `<div class="net-share-actions">
    <a href="${escHtml(xUrl)}" target="_blank" rel="noopener noreferrer" class="net-share-x-btn" title="Share rank on X">Share on X</a>
    <button type="button" class="net-share-rig-btn" data-share-handle="${escHtml(node.handle)}" data-share-rank="${escHtml(rank)}" title="Download Rig Card PNG">Rig PNG</button>
  </div>`;
}

function matchesGenesisSearch(node, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return false;
  const qClean = q.replace(/^@+/, '');
  const handle = String(node.handle || '').toLowerCase();
  const display = String(node.displayHandle || '').toLowerCase();
  const x = String(node.xHandle || '').toLowerCase();
  return handle.includes(q) || (display && display.includes(q)) || (qClean && x && x.includes(qClean));
}

function updateGenesisCountdown() {
  if (!genesisEls.countdown || !latestGenesisView?.sprint) return;
  genesisEls.countdown.textContent = `${latestGenesisView.sprint.name} · ${formatSprintCountdown(latestGenesisView.sprint.endsAt)}`;
}

function renderCanvasRigCard({ headerBadges, titleText, subParts, stats, footerText, filename }) {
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
  ctx.fillText(headerBadges, 72, 96);

  const titleSize = titleText.length > 22 ? 60 : titleText.length > 16 ? 70 : 82;
  ctx.fillStyle = '#FAFBFF';
  ctx.font = `700 ${titleSize}px "Hanken Grotesk", sans-serif`;
  ctx.fillText(titleText, 72, 196);

  ctx.fillStyle = '#4BB8D0';
  ctx.font = '500 30px "Hanken Grotesk", sans-serif';
  ctx.fillText(subParts, 72, 260);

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
  ctx.fillText(footerText, 72, 590);

  const link = document.createElement('a');
  link.download = filename;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

function downloadRigCardPng(node, rank) {
  const isGenesis = node.genesisBadge === '2x_genesis' || node.multiplier >= 2;
  const headerBadges = [
    'MALIBU HARDWARE BENCH · SEASON 1',
    isGenesis ? (node.genesisSlot > 0 ? `2× GENESIS #${node.genesisSlot}` : '2× GENESIS') : '',
    MEDAL_LABELS[String(node.medalTier || '').toLowerCase()] ? MEDAL_LABELS[String(node.medalTier).toLowerCase()].toUpperCase() : '',
  ].filter(Boolean).join(' · ');

  const name = displayNodeName(node) || node.handle;
  const cleanX = sanitizeXHandle(node.xHandle);
  const subParts = [
    cleanX ? `@${cleanX}` : '',
    node.gpuTier,
    node.warmModel ? shortModelName(node.warmModel) : '',
  ].filter(Boolean).join('  ·  ');

  const pts = nodePointsForWindow(node);
  const safeSlug = String(name).replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 32) || node.handle;
  renderCanvasRigCard({
    headerBadges,
    titleText: `#${rank}  ${name}`,
    subParts,
    stats: [
      ['POINTS', formatPoints(pts)],
      ['LIVE SPEED', formatTokRate(node.liveTokS)],
      ['SERVED TOKENS', formatCompactCount(node.tokensTotal)],
      ['STATUS', node.online ? 'ONLINE · LIVE' : (node.lastActiveBucket || 'STANDBY').toUpperCase()],
    ],
    footerText: 'malibu.tech/network/#genesis-leaderboard  ·  Apple Silicon & NVIDIA',
    filename: `malibu-rig-${safeSlug}-rank${rank}.png`,
  });
}

function downloadFlopRigCardPng(miner, rank) {
  const tier = miner.activeTier ? miner.activeTier.toUpperCase() : (miner.claimStatus === 'claimed' ? '5× ACTIVE' : 'UNCLAIMED');
  const headerBadges = [
    'MALIBU FLOP PIONEER POOL',
    miner.claimStatus === 'claimed' ? '2× ROUTING PRIORITY' : 'PUBLIC TESTNET INDEX',
    tier,
  ].filter(Boolean).join(' · ');

  const name = displayFlopMinerName(miner) || miner.ss58Short || miner.handle;
  const cleanX = sanitizeXHandle(miner.xHandle);
  const subParts = [
    cleanX ? `@${cleanX}` : '',
    miner.ss58Short || shortenSs58(miner.ss58Address),
    miner.model ? shortModelName(miner.model) : '',
  ].filter(Boolean).join('  ·  ');

  const safeSlug = String(name).replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 32) || 'flop-miner';
  renderCanvasRigCard({
    headerBadges,
    titleText: `#${rank}  ${name}`,
    subParts,
    stats: [
      ['TOTAL POINTS', formatPoints(miner.totalPoints)],
      ['CAPACITY', formatGflops(miner.capGflops)],
      ['24H READY', formatPct(miner.ready24h)],
      ['STATUS', miner.claimStatus === 'claimed' ? 'CLAIMED · 2×' : 'UNCLAIMED'],
    ],
    footerText: 'malibu.tech/network/flop/  ·  Claim for 2× routing & 5× active points',
    filename: `malibu-flop-${safeSlug}-rank${rank}.png`,
  });
}

function paintGenesisHighlights(view) {
  const host = genesisEls.highlights;
  if (!host) return;
  const highlights = view?.highlights || normalizeHighlights(null, view?.nodes || []);
  const cards = [
    {
      title: 'Fastest Live',
      kicker: 'tok/s',
      items: highlights.fastestLive || [],
      metricFn: (item) => formatTokRate(item.liveTokS),
      subFn: (item) => item.gpuTier,
    },
    {
      title: 'Heaviest Rigs Online',
      kicker: 'Memory',
      items: highlights.heaviestRigs || [],
      metricFn: (item) => (item.ramGb > 0 ? `${item.ramGb} GB` : '—'),
      subFn: (item) => item.gpuTier,
    },
    {
      title: 'Top 24h Volume',
      kicker: 'Tokens',
      items: highlights.topTokens24h || [],
      metricFn: (item) => `${formatCompactCount(item.tokens24h)} tok`,
      subFn: (item) => item.gpuTier,
    },
    {
      title: 'Apple Silicon Leaders',
      kicker: 'Points',
      items: highlights.topAppleSilicon || [],
      metricFn: (item) => `${formatPoints(nodePointsForWindow(item))} pts`,
      subFn: (item) => item.gpuTier,
    },
    {
      title: 'NVIDIA Leaders',
      kicker: 'Points',
      items: highlights.topNvidia || [],
      metricFn: (item) => `${formatPoints(nodePointsForWindow(item))} pts`,
      subFn: (item) => item.gpuTier,
    },
  ];

  const anyItems = cards.some((c) => c.items.length > 0);
  if (!anyItems) {
    host.hidden = true;
    host.innerHTML = '';
    return;
  }

  host.hidden = false;
  host.innerHTML = cards.map((card) => {
    const rowsHtml = card.items.length > 0
      ? `<ol class="net-highlight-list">${card.items.map((item, idx) => {
          const name = displayNodeName(item);
          const dotClass = item.online ? 'is-online' : 'is-offline';
          return `<li class="net-highlight-row">
            <span class="net-highlight-pos">#${idx + 1}</span>
            <span class="net-genesis-dot ${dotClass}" aria-hidden="true"></span>
            <div class="net-highlight-main">
              <strong title="${escHtml(name)}">${escHtml(name)}</strong>
              <span>${escHtml(card.subFn(item))}</span>
            </div>
            <span class="net-highlight-val">${escHtml(card.metricFn(item))}</span>
          </li>`;
        }).join('')}</ol>`
      : '<div class="net-highlight-empty">Awaiting active nodes</div>';

    return `<article class="net-highlight-card">
      <div class="net-highlight-head">
        <h4>${escHtml(card.title)}</h4>
        <span>${escHtml(card.kicker)}</span>
      </div>
      ${rowsHtml}
    </article>`;
  }).join('');
}

function renderRaceChart({ card, svg, legend, meta, race, activeHandle, pinnedHandle, getDisplayName }) {
  if (!card || !svg || !legend) return;

  if (!race || !Array.isArray(race.days) || !race.days.length || !Array.isArray(race.lines) || !race.lines.length) {
    card.hidden = true;
    return;
  }

  card.hidden = false;
  const days = race.days;
  const lines = race.lines;

  const w = 760;
  const h = 260;
  const padL = 56;
  const padR = 24;
  const padT = 22;
  const padB = 34;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;

  const maxPts = Math.max(1, ...lines.flatMap((line) => (line.points || []).map((v) => Number(v) || 0)));
  const ns = 'http://www.w3.org/2000/svg';
  svg.replaceChildren();

  const gridG = document.createElementNS(ns, 'g');
  const gridSteps = 4;
  for (let i = 0; i <= gridSteps; i++) {
    const val = (maxPts / gridSteps) * (gridSteps - i);
    const y = padT + (innerH / gridSteps) * i;
    const rule = document.createElementNS(ns, 'line');
    rule.setAttribute('x1', String(padL));
    rule.setAttribute('x2', String(w - padR));
    rule.setAttribute('y1', y.toFixed(1));
    rule.setAttribute('y2', y.toFixed(1));
    rule.setAttribute('stroke', i === gridSteps ? 'rgba(250, 251, 255, 0.16)' : 'rgba(250, 251, 255, 0.07)');
    rule.setAttribute('stroke-width', '1');
    gridG.appendChild(rule);

    const lbl = document.createElementNS(ns, 'text');
    lbl.setAttribute('x', String(padL - 8));
    lbl.setAttribute('y', (y + 4).toFixed(1));
    lbl.setAttribute('text-anchor', 'end');
    lbl.setAttribute('class', 'net-race-axis-label');
    lbl.textContent = val === 0 ? '0' : (val >= 1000 ? formatCompactCount(val) : String(Math.round(val)));
    gridG.appendChild(lbl);
  }

  const dayCount = days.length;
  const xAt = (idx) => (dayCount <= 1 ? padL + innerW / 2 : padL + (innerW / (dayCount - 1)) * idx);
  const yAt = (val) => padT + innerH - (Math.max(0, Number(val) || 0) / maxPts) * innerH;

  const dayStep = dayCount > 8 ? Math.ceil(dayCount / 7) : 1;
  days.forEach((day, idx) => {
    if (idx !== dayCount - 1 && idx % dayStep !== 0) return;
    const lbl = document.createElementNS(ns, 'text');
    lbl.setAttribute('x', xAt(idx).toFixed(1));
    lbl.setAttribute('y', String(h - 10));
    lbl.setAttribute('text-anchor', idx === 0 ? 'start' : idx === dayCount - 1 ? 'end' : 'middle');
    lbl.setAttribute('class', 'net-race-axis-label');
    lbl.textContent = formatDay(day);
    gridG.appendChild(lbl);
  });
  svg.appendChild(gridG);

  const ordered = lines.map((line, idx) => ({
    line,
    color: RACE_COLORS[idx % RACE_COLORS.length],
    isActive: activeHandle ? line.handle === activeHandle : false,
  }));
  ordered.sort((a, b) => Number(a.isActive) - Number(b.isActive));

  for (const { line, color, isActive } of ordered) {
    const pts = Array.isArray(line.points) ? line.points : [];
    if (!pts.length) continue;
    const coords = pts.map((v, idx) => ({
      x: xAt(Math.min(idx, dayCount - 1)),
      y: yAt(v),
    }));
    const d = coords.map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    const g = document.createElementNS(ns, 'g');
    const dimmed = Boolean(activeHandle && !isActive);
    const opacity = dimmed ? '0.18' : (isActive ? '1' : (line.rankNow <= 3 ? '0.95' : '0.68'));
    const width = isActive ? '3.5' : (line.rankNow <= 3 ? '2.6' : '1.75');

    const title = document.createElementNS(ns, 'title');
    const name = getDisplayName(line);
    title.textContent = `#${line.rankNow} ${name} · Best #${line.bestRank} · ${line.daysAtTop}d at #1`;
    g.appendChild(title);

    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', color);
    path.setAttribute('stroke-width', width);
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    path.setAttribute('opacity', opacity);
    g.appendChild(path);

    const lastPt = coords[coords.length - 1];
    const dot = document.createElementNS(ns, 'circle');
    dot.setAttribute('cx', lastPt.x.toFixed(1));
    dot.setAttribute('cy', lastPt.y.toFixed(1));
    dot.setAttribute('r', isActive ? '5' : (line.rankNow <= 3 ? '3.5' : '2.5'));
    dot.setAttribute('fill', color);
    dot.setAttribute('opacity', opacity);
    g.appendChild(dot);

    svg.appendChild(g);
  }

  legend.innerHTML = lines.map((line, idx) => {
    const color = RACE_COLORS[idx % RACE_COLORS.length];
    const name = getDisplayName(line);
    const pressed = pinnedHandle === line.handle;
    const active = activeHandle === line.handle;
    return `<button type="button" class="net-race-pill${active ? ' is-active' : ''}" data-race-handle="${escHtml(line.handle)}" aria-pressed="${pressed ? 'true' : 'false'}">
      <span class="net-race-pill-dot" style="background:${color};"></span>
      <span>#${escHtml(line.rankNow)} ${escHtml(name)}</span>
    </button>`;
  }).join('');

  if (meta) {
    const activeLine = activeHandle ? lines.find((l) => l.handle === activeHandle) : null;
    if (activeLine) {
      const lastPts = activeLine.points?.length ? activeLine.points[activeLine.points.length - 1] : 0;
      meta.textContent = `#${activeLine.rankNow} ${getDisplayName(activeLine)} · Best #${activeLine.bestRank} · ${activeLine.daysAtTop}d at #1 · ${formatPoints(lastPts)} pts`;
    } else {
      meta.textContent = `Top ${lines.length} contenders · Hover or click a pill to highlight`;
    }
  }
}

function paintGenesisRaceChart(view) {
  renderRaceChart({
    card: genesisEls.raceCard,
    svg: genesisEls.raceSvg,
    legend: genesisEls.raceLegend,
    meta: genesisEls.raceMeta,
    race: view?.race,
    activeHandle: hoveredRaceHandle || pinnedRaceHandle,
    pinnedHandle: pinnedRaceHandle,
    getDisplayName: displayNodeName,
  });
}

function renderGenesisRowHtml(n, rank, sprint, isMatched = false) {
  const statusDotClass = n.online ? 'is-online' : 'is-offline';
  const pts = nodePointsForWindow(n);
  const prizeBadge = selectedGenesisWindow === 'weekly' && rank <= 3 && (n.online || pts > 0)
    ? `<span class="net-rank-prize">$${[125, 75, 50][rank - 1]}</span>`
    : '';
  const deltaHtml = renderRankDeltaHtml(n.rankDelta24h);
  const name = displayNodeName(n);
  const xLinkHtml = renderXHandleLinkHtml(n.xHandle);
  const genesisBadgeHtml = n.genesisBadge === '2x_genesis'
    ? `<span class="net-genesis-badge" title="${n.genesisSlot > 0 ? `Permanent Genesis Slot #${n.genesisSlot}` : '2× Genesis Weight'}">2×</span>`
    : '';
  const medalHtml = renderMedalPillHtml(n.medalTier);
  const statusLabel = n.online ? 'online' : escHtml(n.lastActiveBucket || 'offline');
  const slotMeta = n.genesisSlot > 0 ? `Slot #${n.genesisSlot}` : `${n.multiplier}×`;

  const hwBadgeClass = n.hardwareClass === 'nvidia' ? 'net-hw-nvidia' : 'net-hw-apple';
  const hwTag = hardwareClassLabel(n.hardwareClass);
  const modelHtml = n.warmModel
    ? `<div class="net-genesis-meta-sub">${escHtml(shortModelName(n.warmModel))}${n.slotsTotal > 0 ? ` · ${n.slotsFree}/${n.slotsTotal} free` : ''}</div>`
    : '';

  const speedDisplay = formatTokRate(n.liveTokS);
  const servedDisplay = n.tokensTotal > 0 ? `${formatCompactCount(n.tokensTotal)} tok` : '—';
  const tok24Sub = n.tokens24h > 0 ? `24h: ${formatCompactCount(n.tokens24h)}` : '';
  const refHtml = n.referralBonusPoints > 0
    ? `<div class="net-genesis-ref-sub">+${escHtml(formatPoints(n.referralBonusPoints))} ref</div>`
    : '';

  return `<tr data-node-handle="${escHtml(n.handle)}"${isMatched ? ' class="is-matched"' : ''}>
    <td>
      <div class="net-genesis-rank-cell">
        <span class="net-genesis-rank">#${escHtml(rank)}</span>${prizeBadge}${deltaHtml}
      </div>
    </td>
    <td>
      <div class="net-genesis-node-cell">
        <span class="net-genesis-dot ${statusDotClass}" aria-hidden="true"></span>
        <span class="net-genesis-handle">${escHtml(name)}</span>
        ${xLinkHtml}
        ${genesisBadgeHtml}
        ${medalHtml}
      </div>
      <div class="net-genesis-meta-sub">${escHtml(slotMeta)} · ${statusLabel}</div>
    </td>
    <td>
      <div class="net-genesis-hw-cell">
        <span class="net-hw-pill ${hwBadgeClass}">${escHtml(hwTag)}</span>
        <span>${escHtml(n.gpuTier)}</span>
      </div>
      ${modelHtml}
    </td>
    <td>
      <div class="net-mono">${escHtml(speedDisplay)}</div>
      <div class="net-genesis-meta-sub">${escHtml(servedDisplay)}${tok24Sub ? ` · ${escHtml(tok24Sub)}` : ''}</div>
    </td>
    <td class="num">
      <div class="net-genesis-pts-col">
        <div class="net-genesis-pts">${escHtml(formatPoints(pts))}</div>
        ${refHtml}
        ${renderShareActionsHtml(n, rank, sprint)}
      </div>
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
    if (genesisEls.highlights) genesisEls.highlights.hidden = true;
    if (genesisEls.raceCard) genesisEls.raceCard.hidden = true;
    if (genesisEls.empty) {
      genesisEls.empty.hidden = false;
      genesisEls.empty.textContent = 'Season 1 Hardware Bench feed could not be reached. Please refresh shortly.';
    }
    return;
  }

  genesisEls.panel.dataset.state = view.freshness === 'stale' ? 'stale' : 'live';
  updateGenesisCountdown();

  const sum = view.summary || {};
  const slotsText = `${sum.genesisSlotsClaimed ?? 0} / ${sum.genesisSlotsTotal ?? 100}`;
  for (const slotEl of genesisEls.slots) {
    slotEl.textContent = slotsText;
  }
  if (genesisEls.online) genesisEls.online.textContent = nfmt(sum.nodesOnline ?? 0);
  if (genesisEls.split) genesisEls.split.textContent = `${sum.appleNodes ?? 0} Apple · ${sum.nvidiaNodes ?? 0} NVIDIA`;
  if (genesisEls.tokens) genesisEls.tokens.textContent = formatCompactCount(sum.tokensTotal ?? 0);
  if (genesisEls.tokens24h) genesisEls.tokens24h.textContent = formatCompactCount(sum.tokens24h ?? 0);
  if (genesisEls.prizePool) genesisEls.prizePool.textContent = `$${view.sprint?.prizePoolUsdc ?? 250} USDC`;
  if (genesisEls.pointsSub) genesisEls.pointsSub.textContent = `Season 1 points: ${formatPoints(sum.totalGenesisPoints ?? 0)}`;

  const showUsdc = shouldShowUsdcBucket(sum.usdcEarnedBucket, sum.usdcEarnedTotal);
  if (genesisEls.usdcCard) genesisEls.usdcCard.hidden = !showUsdc;
  if (genesisEls.usdc) {
    genesisEls.usdc.textContent = showUsdc ? (sum.usdcEarnedBucket || formatUSDC(sum.usdcEarnedTotal)) : '—';
  }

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

  let matchedHandle = null;
  if (genesisEls.myNodeReadout) {
    const q = genesisSearchQuery.trim();
    if (!q) {
      const top1 = ranked[0];
      genesisEls.myNodeReadout.innerHTML = top1
        ? `<strong>#1 to beat:</strong> <code>${escHtml(displayNodeName(top1))}</code> (${escHtml(top1.gpuTier)}) · <strong>${escHtml(formatPoints(nodePointsForWindow(top1)))} pts</strong>${top1.liveTokS > 0 ? ` · ${escHtml(formatTokRate(top1.liveTokS))}` : ''}`
        : 'Enter your handle or @x_handle to see your rank and distance to Top 3 ($50+ USDC).';
    } else {
      const idx = ranked.findIndex((n) => matchesGenesisSearch(n, q));
      if (idx === -1) {
        genesisEls.myNodeReadout.textContent = `No node matching "${genesisSearchQuery}" in this view.`;
      } else {
        const mine = ranked[idx];
        matchedHandle = mine.handle;
        const myRank = idx + 1;
        const myPts = nodePointsForWindow(mine);
        let gapCopy = myRank <= 3
          ? `In the Week 1 prize zone ($${[125, 75, 50][myRank - 1]} Base USDC)!`
          : '';
        if (myRank > 3 && ranked[2]) {
          const diff = Math.max(0, nodePointsForWindow(ranked[2]) - myPts);
          gapCopy = `${formatPoints(diff)} pts behind #3 ($50 USDC)`;
        }
        genesisEls.myNodeReadout.innerHTML = `<strong>#${myRank} ${escHtml(displayNodeName(mine))}</strong> · ${escHtml(formatPoints(myPts))} pts · ${escHtml(gapCopy)} ${renderShareActionsHtml(mine, myRank, view.sprint)}`;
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
        const rank = i + 1;
        const pts = nodePointsForWindow(n);
        const prizeTag = selectedGenesisWindow === 'weekly' && prizes[i]
          ? `<span class="net-podium-prize">$${prizes[i]} USDC</span>`
          : `<span class="net-podium-prize">#${rank}</span>`;
        const dotClass = n.online ? 'is-online' : 'is-offline';
        const deltaHtml = renderRankDeltaHtml(n.rankDelta24h);
        const xLinkHtml = renderXHandleLinkHtml(n.xHandle);
        const medalHtml = renderMedalPillHtml(n.medalTier);
        return `<article class="net-podium-card net-podium-${tiers[i]}">
          <div class="net-podium-top">
            <span class="net-podium-rank">#${rank} ${deltaHtml}</span>
            ${prizeTag}
          </div>
          <div class="net-podium-handle">
            <span class="net-genesis-dot ${dotClass}" aria-hidden="true"></span>
            <strong>${escHtml(displayNodeName(n))}</strong>
            ${xLinkHtml}
            ${n.genesisBadge === '2x_genesis' ? '<span class="net-genesis-badge">2×</span>' : ''}
            ${medalHtml}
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
            ${renderShareActionsHtml(n, rank, view.sprint)}
          </div>
        </article>`;
      }).join('');
    } else {
      genesisEls.podium.hidden = true;
    }
  }

  paintGenesisHighlights(view);
  paintGenesisRaceChart(view);

  const activeRows = ranked.filter((n) => n.online || nodePointsForWindow(n) > 0 || n.tokensTotal > 0);
  const standbyRows = ranked.filter((n) => !(n.online || nodePointsForWindow(n) > 0 || n.tokensTotal > 0));

  if (genesisEls.status) {
    const countdown = view.sprint ? formatSprintCountdown(view.sprint.endsAt) : '';
    const parts = [countdown, `${sum.nodesOnline ?? activeRows.length} online`].filter(Boolean);
    genesisEls.status.textContent = parts.join(' · ');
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
    genesisEls.tbody.innerHTML = activeRows
      .map((n, i) => renderGenesisRowHtml(n, i + 1, view.sprint, matchedHandle === n.handle))
      .join('');
  }
  if (genesisEls.standbyWrap && genesisEls.standbyToggle && genesisEls.standbyTbody) {
    if (standbyRows.length > 0) {
      genesisEls.standbyWrap.hidden = false;
      const expanded = genesisEls.standbyToggle.getAttribute('aria-expanded') === 'true';
      genesisEls.standbyToggle.textContent = expanded
        ? `Hide ${standbyRows.length} standby nodes`
        : `Show ${standbyRows.length} offline standby nodes`;
      genesisEls.standbyTbody.innerHTML = standbyRows
        .map((n, i) => renderGenesisRowHtml(n, activeRows.length + i + 1, view.sprint, matchedHandle === n.handle))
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

  if (genesisEls.raceLegend) {
    genesisEls.raceLegend.addEventListener('click', (ev) => {
      const btn = ev.target && ev.target.closest ? ev.target.closest('[data-race-handle]') : null;
      if (!btn || !latestGenesisView) return;
      const handle = btn.dataset.raceHandle || null;
      pinnedRaceHandle = pinnedRaceHandle === handle ? null : handle;
      paintGenesisRaceChart(latestGenesisView);
    });
    genesisEls.raceLegend.addEventListener('mouseover', (ev) => {
      const btn = ev.target && ev.target.closest ? ev.target.closest('[data-race-handle]') : null;
      if (!btn || !latestGenesisView) return;
      const handle = btn.dataset.raceHandle || null;
      if (hoveredRaceHandle !== handle) {
        hoveredRaceHandle = handle;
        paintGenesisRaceChart(latestGenesisView);
      }
    });
    genesisEls.raceLegend.addEventListener('mouseleave', () => {
      if (hoveredRaceHandle !== null && latestGenesisView) {
        hoveredRaceHandle = null;
        paintGenesisRaceChart(latestGenesisView);
      }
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
setInterval(updateGenesisCountdown, 30000);

// ============ UNIFIED 2-TAB SWITCHER & FLOP PIONEER POOL ============
const lbTabEls = {
  tabs: Array.from(document.querySelectorAll('[data-leaderboard-tab]')),
  panels: Array.from(document.querySelectorAll('[data-leaderboard-panel]')),
};

function resolveInitialLeaderboardTab() {
  const params = new URLSearchParams(window.location.search);
  const tabParam = (params.get('tab') || '').trim().toLowerCase();
  if (tabParam === 'flop' || tabParam === 'genesis') return tabParam;
  if (window.location.hash === '#flop-leaderboard') return 'flop';
  if (window.location.hash === '#genesis-leaderboard') return 'genesis';
  const bodyDefault = (document.body?.dataset?.defaultLeaderboardTab || '').trim().toLowerCase();
  if (bodyDefault === 'flop') return 'flop';
  if (window.location.pathname.startsWith('/network/flop')) return 'flop';
  return 'genesis';
}

function setActiveLeaderboardTab(tabId, { updateHash = false } = {}) {
  const next = tabId === 'flop' ? 'flop' : 'genesis';
  for (const btn of lbTabEls.tabs) {
    const active = btn.dataset.leaderboardTab === next;
    btn.setAttribute('aria-selected', String(active));
  }
  for (const panel of lbTabEls.panels) {
    panel.hidden = panel.dataset.leaderboardPanel !== next;
  }
  if (updateHash) {
    const hash = next === 'flop' ? '#flop-leaderboard' : '#genesis-leaderboard';
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('tab');
      url.hash = hash;
      history.replaceState({}, '', url.toString());
    } catch {
      // Ignore history errors in restricted contexts.
    }
  }
}

const flopEls = {
  panel: document.querySelector('[data-flop-panel]'),
  indexed: document.querySelector('[data-flop-metric="indexed"]'),
  eligible: document.querySelector('[data-flop-metric="eligible"]'),
  wash: document.querySelector('[data-flop-metric="wash"]'),
  eligibleCard: document.querySelector('[data-flop-metric="eligible_card"]'),
  indexedSub: document.querySelector('[data-flop-metric="indexed_sub"]'),
  claimedSplit: document.querySelector('[data-flop-metric="claimed_split"]'),
  passiveBudget: document.querySelector('[data-flop-metric="passive_budget"]'),
  season: document.querySelector('[data-flop-metric="season"]'),
  seasonEyebrow: document.querySelector('[data-flop-season-eyebrow]'),
  totalPoints: document.querySelector('[data-flop-metric="total_points"]'),
  pointsSplit: document.querySelector('[data-flop-metric="points_split"]'),
  highlights: document.querySelector('[data-flop-highlights]'),
  raceCard: document.querySelector('[data-flop-race-card]'),
  raceSvg: document.querySelector('[data-flop-race-svg]'),
  raceLegend: document.querySelector('[data-flop-race-legend]'),
  raceMeta: document.querySelector('[data-flop-race-meta]'),
  searchInput: document.querySelector('[data-flop-search]'),
  myMinerReadout: document.querySelector('[data-flop-my-miner]'),
  filters: Array.from(document.querySelectorAll('[data-flop-filter]')),
  modelFilter: document.querySelector('[data-flop-model-filter]'),
  status: document.querySelector('[data-flop-status]'),
  tableWrap: document.querySelector('[data-flop-table-wrap]'),
  tbody: document.querySelector('[data-flop-tbody]'),
  empty: document.querySelector('[data-flop-empty]'),
  focusClaimBtn: document.querySelector('[data-flop-focus-claim]'),
  methodVersion: document.querySelector('[data-flop-methodology-version]'),
  methodRules: document.querySelector('[data-flop-methodology-rules]'),
};

const claimModalEls = {
  backdrop: document.querySelector('[data-flop-claim-modal]'),
  target: document.querySelector('[data-flop-claim-target]'),
  authGate: document.querySelector('[data-flop-claim-auth-gate]'),
  recheckAuth: document.querySelector('[data-flop-recheck-auth]'),
  stepSign: document.querySelector('[data-flop-claim-step-sign]'),
  displayInput: document.querySelector('[data-flop-claim-display]'),
  xInput: document.querySelector('[data-flop-claim-x]'),
  messageEl: document.querySelector('[data-flop-claim-message]'),
  refreshChallengeBtn: document.querySelector('[data-flop-claim-refresh-challenge]'),
  web3Btn: document.querySelector('[data-flop-claim-web3]'),
  subkeyEl: document.querySelector('[data-flop-claim-subkey]'),
  copySubkeyBtn: document.querySelector('[data-flop-copy-subkey-claim]'),
  sigInput: document.querySelector('[data-flop-claim-signature]'),
  statusEl: document.querySelector('[data-flop-claim-status]'),
  submitBtn: document.querySelector('[data-flop-claim-submit]'),
  stepSuccess: document.querySelector('[data-flop-claim-step-success]'),
  successCopy: document.querySelector('[data-flop-claim-success-copy]'),
  shareXLink: document.querySelector('[data-flop-claim-share-x]'),
  shareRigBtn: document.querySelector('[data-flop-claim-share-rig]'),
  closeBtns: Array.from(document.querySelectorAll('[data-flop-claim-close]')),
};

const optOutModalEls = {
  backdrop: document.querySelector('[data-flop-optout-modal]'),
  target: document.querySelector('[data-flop-optout-target]'),
  messageEl: document.querySelector('[data-flop-optout-message]'),
  refreshChallengeBtn: document.querySelector('[data-flop-optout-refresh-challenge]'),
  web3Btn: document.querySelector('[data-flop-optout-web3]'),
  subkeyEl: document.querySelector('[data-flop-optout-subkey]'),
  copySubkeyBtn: document.querySelector('[data-flop-copy-subkey-optout]'),
  sigInput: document.querySelector('[data-flop-optout-signature]'),
  statusEl: document.querySelector('[data-flop-optout-status]'),
  submitBtn: document.querySelector('[data-flop-optout-submit]'),
  closeBtns: Array.from(document.querySelectorAll('[data-flop-optout-close]')),
};

let currentFlopAbort = null;
let lastFlopFetchAt = 0;
let latestFlopView = null;
let selectedFlopFilter = 'all';
let selectedFlopModel = 'all';
let flopSearchQuery = '';
let pinnedFlopRaceHandle = null;
let hoveredFlopRaceHandle = null;

let activeClaimState = { miner: null, rank: 1, challenge: null };
let activeOptOutState = { miner: null, challenge: null };

function readConsoleApiKey() {
  try {
    return (localStorage.getItem(MP_KEY_STORAGE) || '').trim();
  } catch {
    return '';
  }
}

function shellSingleQuote(str) {
  return `'${String(str || '').replace(/'/g, `'\\''`)}'`;
}

function formatSubkeyCommand(message) {
  return `echo -n ${shellSingleQuote(message)} | subkey sign --suri '//YourMnemonicOrUri'`;
}

async function copyTextSafe(text, buttonEl, label = 'Copied') {
  try {
    await navigator.clipboard.writeText(String(text || ''));
    if (buttonEl) {
      const prev = buttonEl.textContent;
      buttonEl.textContent = label;
      setTimeout(() => { buttonEl.textContent = prev; }, 1600);
    }
    return true;
  } catch {
    return false;
  }
}

function setModalStatus(el, msg, isError = false) {
  if (!el) return;
  el.textContent = msg || '';
  el.classList.toggle('is-error', Boolean(isError));
}

function paintFlopHighlights(view) {
  const host = flopEls.highlights;
  if (!host) return;
  const highlights = view?.highlights || normalizeFlopHighlights(null, view?.miners || []);
  const cards = [
    {
      title: 'Fastest / Highest Capacity',
      kicker: 'Compute',
      items: highlights.fastestRigs || [],
      metricFn: (item) => formatGflops(item.capGflops),
      subFn: (item) => item.model || item.ss58Short,
    },
    {
      title: 'Top Claimed',
      kicker: '2× Priority',
      items: highlights.topClaimed || [],
      metricFn: (item) => `${formatPoints(item.totalPoints)} pts`,
      subFn: (item) => [item.activeTier ? item.activeTier.toUpperCase() : '5×', item.model].filter(Boolean).join(' · '),
    },
    {
      title: 'Top Unclaimed',
      kicker: 'Claimable',
      items: highlights.topUnclaimed || [],
      metricFn: (item) => `${formatPoints(item.totalPoints)} pts`,
      subFn: (item) => [item.ss58Short, item.model].filter(Boolean).join(' · '),
    },
  ];

  const anyItems = cards.some((c) => c.items.length > 0);
  if (!anyItems) {
    host.hidden = true;
    host.innerHTML = '';
    return;
  }

  host.hidden = false;
  host.innerHTML = cards.map((card) => {
    const rowsHtml = card.items.length > 0
      ? `<ol class="net-highlight-list">${card.items.map((item, idx) => {
          const name = displayFlopMinerName(item);
          const dotClass = item.online ? 'is-online' : 'is-offline';
          return `<li class="net-highlight-row">
            <span class="net-highlight-pos">#${idx + 1}</span>
            <span class="net-genesis-dot ${dotClass}" aria-hidden="true"></span>
            <div class="net-highlight-main">
              <strong title="${escHtml(name)}">${escHtml(name)}</strong>
              <span>${escHtml(card.subFn(item))}</span>
            </div>
            <span class="net-highlight-val">${escHtml(card.metricFn(item))}</span>
          </li>`;
        }).join('')}</ol>`
      : '<div class="net-highlight-empty">Awaiting miners in this tier</div>';

    return `<article class="net-highlight-card">
      <div class="net-highlight-head">
        <h4>${escHtml(card.title)}</h4>
        <span>${escHtml(card.kicker)}</span>
      </div>
      ${rowsHtml}
    </article>`;
  }).join('');
}

function paintFlopRaceChart(view) {
  renderRaceChart({
    card: flopEls.raceCard,
    svg: flopEls.raceSvg,
    legend: flopEls.raceLegend,
    meta: flopEls.raceMeta,
    race: view?.race,
    activeHandle: hoveredFlopRaceHandle || pinnedFlopRaceHandle,
    pinnedHandle: pinnedFlopRaceHandle,
    getDisplayName: displayFlopMinerName,
  });
}

function syncFlopModelOptions(miners) {
  const select = flopEls.modelFilter;
  if (!select) return;
  const models = Array.from(
    new Set((miners || []).map((m) => m.model).filter(Boolean)),
  ).sort((a, b) => a.localeCompare(b));
  const current = selectedFlopModel;
  select.innerHTML = '<option value="all">All models</option>'
    + models.map((m) => `<option value="${escHtml(m)}">${escHtml(m)}</option>`).join('');
  if (current !== 'all' && models.some((m) => m.toLowerCase() === current.toLowerCase())) {
    select.value = models.find((m) => m.toLowerCase() === current.toLowerCase());
  } else {
    selectedFlopModel = 'all';
    select.value = 'all';
  }
}

function renderFlopRowHtml(m, rank, isMatched = false) {
  const name = displayFlopMinerName(m);
  const deltaHtml = renderRankDeltaHtml(m.rankDelta24h);
  const dotClass = m.online ? 'is-online' : 'is-offline';
  const xLinkHtml = renderXHandleLinkHtml(m.xHandle);
  const isClaimed = m.claimStatus === 'claimed';
  const claimBadge = isClaimed
    ? '<span class="net-flop-badge is-claimed">Claimed</span>'
    : '<span class="net-flop-badge is-unclaimed">Unclaimed</span>';
  const tierLabel = m.activeTier ? m.activeTier.toUpperCase() : (isClaimed ? '5×' : '');
  const tierBadge = tierLabel
    ? `<span class="net-genesis-badge">${escHtml(tierLabel)}</span>`
    : '';
  const ss58Short = m.ss58Short || shortenSs58(m.ss58Address);
  const copySs58Html = m.ss58Address
    ? `<button type="button" class="net-flop-copy-ss58" data-flop-copy-ss58="${escHtml(m.ss58Address)}" title="Copy full SS58 address: ${escHtml(m.ss58Address)}">${escHtml(ss58Short)} ⎘</button>`
    : (ss58Short ? `<span class="net-genesis-meta-inline">${escHtml(ss58Short)}</span>` : '');

  const modelTitle = m.model || 'Unassigned model';
  const capDisplay = formatGflops(m.capGflops);
  const routingBadge = isClaimed
    ? '<span class="net-flop-routing-pill">2.0× priority</span>'
    : '<span class="net-genesis-meta-sub">1.0× index</span>';

  const actionButtons = [];
  if (!isClaimed && m.ss58Address) {
    actionButtons.push(`<button type="button" class="net-flop-claim-btn" data-flop-claim-addr="${escHtml(m.ss58Address)}" data-flop-claim-rank="${escHtml(rank)}">Claim</button>`);
    actionButtons.push(`<button type="button" class="net-flop-optout-btn" data-flop-optout-addr="${escHtml(m.ss58Address)}">Opt Out</button>`);
  }
  const shareUrl = buildFlopShareToXUrl(m, rank);
  actionButtons.push(`<a href="${escHtml(shareUrl)}" target="_blank" rel="noopener noreferrer" class="net-share-x-btn" title="Share rank on X">Share</a>`);
  actionButtons.push(`<button type="button" class="net-share-rig-btn" data-flop-rig-addr="${escHtml(m.ss58Address || m.handle)}" data-flop-rig-rank="${escHtml(rank)}" title="Download Rig Card PNG">Rig PNG</button>`);

  return `<tr data-flop-addr="${escHtml(m.ss58Address || m.handle)}"${isMatched ? ' class="is-matched"' : ''}>
    <td>
      <div class="net-genesis-rank-cell">
        <span class="net-genesis-rank">#${escHtml(rank)}</span>${deltaHtml}
      </div>
    </td>
    <td>
      <div class="net-genesis-node-cell">
        <span class="net-genesis-dot ${dotClass}" aria-hidden="true"></span>
        <span class="net-genesis-handle">${escHtml(name)}</span>
        ${xLinkHtml}
        ${claimBadge}
        ${tierBadge}
      </div>
      <div class="net-genesis-meta-sub">${copySs58Html}</div>
    </td>
    <td>
      <div class="net-mono">${escHtml(shortModelName(modelTitle))}</div>
      <div class="net-genesis-meta-sub">${escHtml(capDisplay)}</div>
    </td>
    <td>
      <div class="net-mono">24h ${escHtml(formatPct(m.ready24h))} · 7d ${escHtml(formatPct(m.live7d))}</div>
      <div>${routingBadge}</div>
    </td>
    <td class="num">
      <div class="net-genesis-pts-col">
        <div class="net-genesis-pts">${escHtml(formatPoints(m.totalPoints))}</div>
        <div class="net-genesis-meta-sub">P: ${escHtml(formatPoints(m.passivePoints))} + A: ${escHtml(formatPoints(m.activePoints))}</div>
      </div>
    </td>
    <td class="num">
      <div class="net-share-actions" style="justify-content: flex-end;">
        ${actionButtons.join('')}
      </div>
    </td>
  </tr>`;
}

function paintFlopLeaderboard(view) {
  if (!flopEls.panel) return;
  if (!view || view.status === 'error') {
    flopEls.panel.dataset.state = 'error';
    if (flopEls.status) flopEls.status.textContent = view?.error || 'FLOP leaderboard unavailable';
    if (flopEls.tableWrap) flopEls.tableWrap.hidden = true;
    if (flopEls.highlights) flopEls.highlights.hidden = true;
    if (flopEls.raceCard) flopEls.raceCard.hidden = true;
    if (flopEls.empty) {
      flopEls.empty.hidden = false;
      flopEls.empty.textContent = 'FLOP Pioneer Pool feed could not be reached. Please refresh shortly.';
    }
    return;
  }

  flopEls.panel.dataset.state = view.freshness === 'stale' ? 'stale' : 'live';
  const sum = view.summary || {};

  if (flopEls.indexed) flopEls.indexed.textContent = nfmt(sum.indexedMiners ?? 0);
  if (flopEls.eligible) flopEls.eligible.textContent = nfmt(sum.eligibleMiners ?? 0);
  if (flopEls.wash) flopEls.wash.textContent = nfmt(sum.washExcludedMiners ?? 0);
  if (flopEls.eligibleCard) flopEls.eligibleCard.textContent = nfmt(sum.eligibleMiners ?? 0);
  if (flopEls.indexedSub) {
    flopEls.indexedSub.textContent = `${nfmt(sum.indexedMiners ?? 0)} indexed · ${nfmt(sum.washExcludedMiners ?? 0)} wash excluded`;
  }
  if (flopEls.claimedSplit) {
    flopEls.claimedSplit.textContent = `${nfmt(sum.claimedMiners ?? 0)} / ${nfmt(sum.unclaimedMiners ?? 0)}`;
  }
  if (flopEls.passiveBudget) {
    flopEls.passiveBudget.textContent = sum.dailyPassiveBudget > 0 ? `${formatCompactCount(sum.dailyPassiveBudget)} pts/d` : '—';
  }
  if (flopEls.season) flopEls.season.textContent = `Season: ${sum.season || 'Pioneer 1'}`;
  if (flopEls.seasonEyebrow) flopEls.seasonEyebrow.textContent = `FLOP Pioneer Pool · ${sum.season || 'Season 1'}`;
  const totalPts = (sum.totalPassivePoints || 0) + (sum.totalActivePoints || 0);
  if (flopEls.totalPoints) flopEls.totalPoints.textContent = formatCompactCount(totalPts);
  if (flopEls.pointsSplit) {
    flopEls.pointsSplit.textContent = `${formatCompactCount(sum.totalPassivePoints || 0)} passive · ${formatCompactCount(sum.totalActivePoints || 0)} active`;
  }

  if (view.methodology) {
    if (flopEls.methodVersion) {
      flopEls.methodVersion.textContent = `${view.methodology.version} · Anti-wash filtered testnet index`;
    }
    if (flopEls.methodRules && Array.isArray(view.methodology.rules) && view.methodology.rules.length > 0) {
      flopEls.methodRules.innerHTML = `<ul class="net-flop-method-list">${view.methodology.rules.map((r) => `<li>${escHtml(r)}</li>`).join('')}</ul>`;
    }
  }

  syncFlopModelOptions(view.miners);
  paintFlopHighlights(view);
  paintFlopRaceChart(view);

  const filtered = filterFlopMiners(view.miners, {
    filter: selectedFlopFilter,
    model: selectedFlopModel,
    query: flopSearchQuery,
  }).slice().sort((a, b) => {
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
    if (b.capGflops !== a.capGflops) return b.capGflops - a.capGflops;
    return (a.rank || 0) - (b.rank || 0);
  });

  let matchedKey = null;
  if (flopEls.myMinerReadout) {
    const q = flopSearchQuery.trim();
    if (!q) {
      const top1 = filtered[0];
      flopEls.myMinerReadout.innerHTML = top1
        ? `<strong>#1 FLOP Miner:</strong> <code>${escHtml(displayFlopMinerName(top1))}</code>${top1.model ? ` (${escHtml(shortModelName(top1.model))})` : ''} · <strong>${escHtml(formatPoints(top1.totalPoints))} pts</strong>`
        : 'Enter your ss58_address, handle, or @x_handle to locate your miner and claim 2× routing + 5× active points.';
    } else if (!filtered.length) {
      flopEls.myMinerReadout.textContent = `No FLOP miner matching "${flopSearchQuery}" in this view.`;
    } else {
      const mine = filtered[0];
      matchedKey = mine.ss58Address || mine.handle;
      const myRank = mine.rank || 1;
      const actionBtn = mine.claimStatus === 'unclaimed' && mine.ss58Address
        ? `<button type="button" class="net-flop-claim-btn" data-flop-claim-addr="${escHtml(mine.ss58Address)}" data-flop-claim-rank="${escHtml(myRank)}">Claim 2× + 5× →</button>`
        : `<a href="${escHtml(buildFlopShareToXUrl(mine, myRank))}" target="_blank" rel="noopener noreferrer" class="net-share-x-btn">Share on X</a>`;
      flopEls.myMinerReadout.innerHTML = `<strong>#${myRank} ${escHtml(displayFlopMinerName(mine))}</strong> · ${escHtml(formatPoints(mine.totalPoints))} pts · ${mine.claimStatus === 'claimed' ? 'Claimed (2×)' : 'Unclaimed'} ${actionBtn}`;
    }
  }

  if (flopEls.status) {
    flopEls.status.textContent = `${filtered.length} shown · ${sum.eligibleMiners ?? view.miners.length} eligible`;
  }

  if (!filtered.length) {
    if (flopEls.tableWrap) flopEls.tableWrap.hidden = true;
    if (flopEls.empty) {
      flopEls.empty.hidden = false;
      flopEls.empty.textContent = view.miners.length === 0
        ? 'Awaiting indexed FLOP testnet miners.'
        : 'No FLOP miners match the current filter or search.';
    }
    return;
  }

  if (flopEls.empty) flopEls.empty.hidden = true;
  if (flopEls.tableWrap) flopEls.tableWrap.hidden = false;
  if (flopEls.tbody) {
    flopEls.tbody.innerHTML = filtered
      .map((m, idx) => renderFlopRowHtml(m, m.rank || idx + 1, matchedKey && (m.ss58Address === matchedKey || m.handle === matchedKey)))
      .join('');
  }
}

async function fetchFlopLeaderboard({ manual = false } = {}) {
  if (!flopEls.panel) return;
  const now = Date.now();
  if (manual && now - lastFlopFetchAt < MIN_MANUAL_MS) return;
  lastFlopFetchAt = now;

  if (currentFlopAbort) currentFlopAbort.abort();
  currentFlopAbort = new AbortController();

  try {
    const res = await fetch(FLOP_LEADERBOARD_URL, {
      cache: 'no-store',
      signal: currentFlopAbort.signal,
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    const view = normalizeFlopPayload(data);
    if (!view) throw new Error('Invalid FLOP leaderboard payload');
    latestFlopView = view;
    paintFlopLeaderboard(latestFlopView);
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    console.warn('[network flop] fetch failed', err);
    latestFlopView = flopErrorView(err, latestFlopView);
    paintFlopLeaderboard(latestFlopView);
  }
}

async function loadClaimChallenge() {
  const { miner } = activeClaimState;
  const apiKey = readConsoleApiKey();
  if (!miner || !apiKey) return;

  setModalStatus(claimModalEls.statusEl, 'Requesting sr25519 challenge…');
  if (claimModalEls.messageEl) claimModalEls.messageEl.textContent = 'Requesting challenge…';
  if (claimModalEls.subkeyEl) claimModalEls.subkeyEl.textContent = 'Requesting challenge…';

  try {
    const ch = await requestFlopChallenge(STATS_BASE, {
      action: 'claim',
      ss58Address: miner.ss58Address,
      apiKey,
    });
    activeClaimState.challenge = ch;
    const msg = ch.message || '';
    if (claimModalEls.messageEl) claimModalEls.messageEl.textContent = msg;
    if (claimModalEls.subkeyEl) claimModalEls.subkeyEl.textContent = formatSubkeyCommand(msg);
    setModalStatus(claimModalEls.statusEl, 'Sign the challenge message with your sr25519 key.');
  } catch (err) {
    if (claimModalEls.messageEl) claimModalEls.messageEl.textContent = 'Unable to load challenge.';
    setModalStatus(claimModalEls.statusEl, err?.message || 'Failed to request claim challenge.', true);
  }
}

function syncClaimModalStep() {
  const apiKey = readConsoleApiKey();
  if (claimModalEls.stepSuccess) claimModalEls.stepSuccess.hidden = true;
  if (!apiKey) {
    if (claimModalEls.authGate) claimModalEls.authGate.hidden = false;
    if (claimModalEls.stepSign) claimModalEls.stepSign.hidden = true;
  } else {
    if (claimModalEls.authGate) claimModalEls.authGate.hidden = true;
    if (claimModalEls.stepSign) claimModalEls.stepSign.hidden = false;
    loadClaimChallenge();
  }
}

function openClaimModal(miner, rank) {
  if (!claimModalEls.backdrop || !miner) return;
  activeClaimState = { miner, rank: rank || miner.rank || 1, challenge: null };
  if (claimModalEls.target) {
    claimModalEls.target.innerHTML = `<strong>${escHtml(displayFlopMinerName(miner))}</strong> · <code>${escHtml(miner.ss58Address)}</code>${miner.model ? ` · ${escHtml(miner.model)}` : ''}`;
  }
  if (claimModalEls.displayInput) claimModalEls.displayInput.value = miner.displayHandle || '';
  if (claimModalEls.xInput) claimModalEls.xInput.value = miner.xHandle ? `@${miner.xHandle}` : '';
  if (claimModalEls.sigInput) claimModalEls.sigInput.value = '';
  setModalStatus(claimModalEls.statusEl, '');
  claimModalEls.backdrop.hidden = false;
  syncClaimModalStep();
}

function closeClaimModal() {
  if (claimModalEls.backdrop) claimModalEls.backdrop.hidden = true;
}

async function loadOptOutChallenge() {
  const { miner } = activeOptOutState;
  if (!miner) return;
  setModalStatus(optOutModalEls.statusEl, 'Requesting opt-out challenge…');
  if (optOutModalEls.messageEl) optOutModalEls.messageEl.textContent = 'Requesting challenge…';
  if (optOutModalEls.subkeyEl) optOutModalEls.subkeyEl.textContent = 'Requesting challenge…';

  try {
    const ch = await requestFlopChallenge(STATS_BASE, {
      action: 'opt_out',
      ss58Address: miner.ss58Address,
    });
    activeOptOutState.challenge = ch;
    const msg = ch.message || '';
    if (optOutModalEls.messageEl) optOutModalEls.messageEl.textContent = msg;
    if (optOutModalEls.subkeyEl) optOutModalEls.subkeyEl.textContent = formatSubkeyCommand(msg);
    setModalStatus(optOutModalEls.statusEl, 'Sign the message with your miner key to opt out.');
  } catch (err) {
    if (optOutModalEls.messageEl) optOutModalEls.messageEl.textContent = 'Unable to load challenge.';
    setModalStatus(optOutModalEls.statusEl, err?.message || 'Failed to request opt-out challenge.', true);
  }
}

function openOptOutModal(miner) {
  if (!optOutModalEls.backdrop || !miner) return;
  activeOptOutState = { miner, challenge: null };
  if (optOutModalEls.target) {
    optOutModalEls.target.innerHTML = `<strong>${escHtml(displayFlopMinerName(miner))}</strong> · <code>${escHtml(miner.ss58Address)}</code>`;
  }
  if (optOutModalEls.sigInput) optOutModalEls.sigInput.value = '';
  setModalStatus(optOutModalEls.statusEl, '');
  optOutModalEls.backdrop.hidden = false;
  loadOptOutChallenge();
}

function closeOptOutModal() {
  if (optOutModalEls.backdrop) optOutModalEls.backdrop.hidden = true;
}

function bindFlopControls() {
  for (const tabBtn of lbTabEls.tabs) {
    tabBtn.addEventListener('click', () => {
      setActiveLeaderboardTab(tabBtn.dataset.leaderboardTab, { updateHash: true });
    });
  }

  document.querySelectorAll('[data-jump-flop]').forEach((link) => {
    link.addEventListener('click', () => setActiveLeaderboardTab('flop', { updateHash: false }));
  });

  window.addEventListener('hashchange', () => {
    if (window.location.hash === '#flop-leaderboard') setActiveLeaderboardTab('flop');
    else if (window.location.hash === '#genesis-leaderboard') setActiveLeaderboardTab('genesis');
  });

  if (flopEls.focusClaimBtn && flopEls.searchInput) {
    flopEls.focusClaimBtn.addEventListener('click', () => {
      flopEls.searchInput.focus();
      flopEls.searchInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }

  for (const btn of flopEls.filters) {
    btn.addEventListener('click', () => {
      selectedFlopFilter = btn.dataset.flopFilter || 'all';
      for (const b of flopEls.filters) {
        b.setAttribute('aria-pressed', String(b === btn));
      }
      if (latestFlopView) paintFlopLeaderboard(latestFlopView);
    });
  }

  if (flopEls.modelFilter) {
    flopEls.modelFilter.addEventListener('change', () => {
      selectedFlopModel = flopEls.modelFilter.value || 'all';
      if (latestFlopView) paintFlopLeaderboard(latestFlopView);
    });
  }

  if (flopEls.searchInput) {
    flopEls.searchInput.addEventListener('input', () => {
      flopSearchQuery = flopEls.searchInput.value || '';
      if (latestFlopView) paintFlopLeaderboard(latestFlopView);
    });
  }

  if (flopEls.raceLegend) {
    flopEls.raceLegend.addEventListener('click', (ev) => {
      const btn = ev.target?.closest ? ev.target.closest('[data-race-handle]') : null;
      if (!btn || !latestFlopView) return;
      const handle = btn.dataset.raceHandle || null;
      pinnedFlopRaceHandle = pinnedFlopRaceHandle === handle ? null : handle;
      paintFlopRaceChart(latestFlopView);
    });
    flopEls.raceLegend.addEventListener('mouseover', (ev) => {
      const btn = ev.target?.closest ? ev.target.closest('[data-race-handle]') : null;
      if (!btn || !latestFlopView) return;
      const handle = btn.dataset.raceHandle || null;
      if (hoveredFlopRaceHandle !== handle) {
        hoveredFlopRaceHandle = handle;
        paintFlopRaceChart(latestFlopView);
      }
    });
    flopEls.raceLegend.addEventListener('mouseleave', () => {
      if (hoveredFlopRaceHandle !== null && latestFlopView) {
        hoveredFlopRaceHandle = null;
        paintFlopRaceChart(latestFlopView);
      }
    });
  }

  if (flopEls.panel) {
    flopEls.panel.addEventListener('click', (ev) => {
      const copyBtn = ev.target?.closest ? ev.target.closest('[data-flop-copy-ss58]') : null;
      if (copyBtn) {
        const addr = copyBtn.dataset.flopCopySs58 || '';
        const prev = copyBtn.textContent;
        copyTextSafe(addr, copyBtn, 'Copied ✓').then((ok) => {
          if (ok) setTimeout(() => { copyBtn.textContent = prev; }, 1600);
        });
        return;
      }

      const claimBtn = ev.target?.closest ? ev.target.closest('[data-flop-claim-addr]') : null;
      if (claimBtn && latestFlopView) {
        const addr = claimBtn.dataset.flopClaimAddr;
        const rank = Number(claimBtn.dataset.flopClaimRank) || 1;
        const miner = latestFlopView.miners.find((m) => m.ss58Address === addr);
        if (miner) openClaimModal(miner, rank);
        return;
      }

      const optOutBtn = ev.target?.closest ? ev.target.closest('[data-flop-optout-addr]') : null;
      if (optOutBtn && latestFlopView) {
        const addr = optOutBtn.dataset.flopOptoutAddr;
        const miner = latestFlopView.miners.find((m) => m.ss58Address === addr);
        if (miner) openOptOutModal(miner);
        return;
      }

      const rigBtn = ev.target?.closest ? ev.target.closest('[data-flop-rig-addr]') : null;
      if (rigBtn && latestFlopView) {
        const key = rigBtn.dataset.flopRigAddr;
        const rank = Number(rigBtn.dataset.flopRigRank) || 1;
        const miner = latestFlopView.miners.find((m) => m.ss58Address === key || m.handle === key);
        if (miner) downloadFlopRigCardPng(miner, rank);
      }
    });
  }

  // Claim modal wiring
  claimModalEls.closeBtns.forEach((b) => b.addEventListener('click', closeClaimModal));
  claimModalEls.backdrop?.addEventListener('click', (e) => {
    if (e.target === claimModalEls.backdrop) closeClaimModal();
  });
  claimModalEls.recheckAuth?.addEventListener('click', syncClaimModalStep);
  claimModalEls.refreshChallengeBtn?.addEventListener('click', loadClaimChallenge);
  claimModalEls.copySubkeyBtn?.addEventListener('click', () => {
    copyTextSafe(claimModalEls.subkeyEl?.textContent || '', claimModalEls.copySubkeyBtn);
  });
  claimModalEls.web3Btn?.addEventListener('click', async () => {
    const { miner, challenge } = activeClaimState;
    if (!miner || !challenge?.message) {
      setModalStatus(claimModalEls.statusEl, 'Challenge not loaded yet. Click Refresh challenge.', true);
      return;
    }
    claimModalEls.web3Btn.disabled = true;
    setModalStatus(claimModalEls.statusEl, 'Waiting for Polkadot wallet signature…');
    try {
      const signed = await signWithInjectedWeb3(miner.ss58Address, challenge.message);
      if (claimModalEls.sigInput) claimModalEls.sigInput.value = signed.signatureHex;
      setModalStatus(claimModalEls.statusEl, `Signed via ${signed.walletName}. Click Submit Claim to finish.`);
    } catch (err) {
      setModalStatus(claimModalEls.statusEl, err?.message || 'Wallet signing failed — use subkey sign CLI below.', true);
    } finally {
      claimModalEls.web3Btn.disabled = false;
    }
  });
  claimModalEls.submitBtn?.addEventListener('click', async () => {
    const { miner, rank, challenge } = activeClaimState;
    const apiKey = readConsoleApiKey();
    const signatureHex = (claimModalEls.sigInput?.value || '').trim();
    const displayHandle = (claimModalEls.displayInput?.value || '').trim();
    const xHandle = (claimModalEls.xInput?.value || '').trim();

    if (!apiKey) {
      syncClaimModalStep();
      return;
    }
    if (!challenge?.nonce) {
      setModalStatus(claimModalEls.statusEl, 'Challenge expired or missing. Refresh challenge first.', true);
      return;
    }
    if (!signatureHex) {
      setModalStatus(claimModalEls.statusEl, 'Paste or sign an sr25519 signature hex first.', true);
      return;
    }

    claimModalEls.submitBtn.disabled = true;
    setModalStatus(claimModalEls.statusEl, 'Verifying sr25519 signature…');
    try {
      await submitFlopClaim(STATS_BASE, {
        nonce: challenge.nonce,
        ss58Address: miner.ss58Address,
        signatureHex,
        displayHandle,
        xHandle,
        apiKey,
      });

      const updatedMiner = {
        ...miner,
        displayHandle: displayHandle || miner.displayHandle,
        xHandle: xHandle ? xHandle.replace(/^@+/, '') : miner.xHandle,
        claimStatus: 'claimed',
        activeTier: miner.activeTier || '5x',
      };
      if (claimModalEls.stepSign) claimModalEls.stepSign.hidden = true;
      if (claimModalEls.stepSuccess) claimModalEls.stepSuccess.hidden = false;
      if (claimModalEls.shareXLink) {
        claimModalEls.shareXLink.href = buildFlopShareToXUrl(updatedMiner, rank);
      }
      if (claimModalEls.shareRigBtn) {
        claimModalEls.shareRigBtn.onclick = () => downloadFlopRigCardPng(updatedMiner, rank);
      }
      fetchFlopLeaderboard({ manual: true });
    } catch (err) {
      setModalStatus(claimModalEls.statusEl, err?.message || 'Claim verification failed.', true);
    } finally {
      claimModalEls.submitBtn.disabled = false;
    }
  });

  // Opt-Out modal wiring
  optOutModalEls.closeBtns.forEach((b) => b.addEventListener('click', closeOptOutModal));
  optOutModalEls.backdrop?.addEventListener('click', (e) => {
    if (e.target === optOutModalEls.backdrop) closeOptOutModal();
  });
  optOutModalEls.refreshChallengeBtn?.addEventListener('click', loadOptOutChallenge);
  optOutModalEls.copySubkeyBtn?.addEventListener('click', () => {
    copyTextSafe(optOutModalEls.subkeyEl?.textContent || '', optOutModalEls.copySubkeyBtn);
  });
  optOutModalEls.web3Btn?.addEventListener('click', async () => {
    const { miner, challenge } = activeOptOutState;
    if (!miner || !challenge?.message) {
      setModalStatus(optOutModalEls.statusEl, 'Challenge not loaded yet.', true);
      return;
    }
    optOutModalEls.web3Btn.disabled = true;
    setModalStatus(optOutModalEls.statusEl, 'Waiting for Polkadot wallet signature…');
    try {
      const signed = await signWithInjectedWeb3(miner.ss58Address, challenge.message);
      if (optOutModalEls.sigInput) optOutModalEls.sigInput.value = signed.signatureHex;
      setModalStatus(optOutModalEls.statusEl, `Signed via ${signed.walletName}. Click Confirm Opt-Out.`);
    } catch (err) {
      setModalStatus(optOutModalEls.statusEl, err?.message || 'Wallet signing failed — use subkey sign CLI below.', true);
    } finally {
      optOutModalEls.web3Btn.disabled = false;
    }
  });
  optOutModalEls.submitBtn?.addEventListener('click', async () => {
    const { miner, challenge } = activeOptOutState;
    const signatureHex = (optOutModalEls.sigInput?.value || '').trim();
    if (!challenge?.nonce) {
      setModalStatus(optOutModalEls.statusEl, 'Challenge missing. Refresh challenge first.', true);
      return;
    }
    if (!signatureHex) {
      setModalStatus(optOutModalEls.statusEl, 'Paste or sign an sr25519 signature hex first.', true);
      return;
    }
    optOutModalEls.submitBtn.disabled = true;
    setModalStatus(optOutModalEls.statusEl, 'Submitting opt-out…');
    try {
      await submitFlopOptOut(STATS_BASE, {
        nonce: challenge.nonce,
        ss58Address: miner.ss58Address,
        signatureHex,
      });
      setModalStatus(optOutModalEls.statusEl, 'Miner opted out and removed from the public FLOP index.');
      await fetchFlopLeaderboard({ manual: true });
      setTimeout(closeOptOutModal, 1200);
    } catch (err) {
      setModalStatus(optOutModalEls.statusEl, err?.message || 'Opt-out failed.', true);
    } finally {
      optOutModalEls.submitBtn.disabled = false;
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (claimModalEls.backdrop && !claimModalEls.backdrop.hidden) closeClaimModal();
    if (optOutModalEls.backdrop && !optOutModalEls.backdrop.hidden) closeOptOutModal();
  });
}

bindGrowthWindows();
bindLivePanel();
bindGenesisControls();
bindFlopControls();
setActiveLeaderboardTab(resolveInitialLeaderboardTab(), { updateHash: false });
fetchAll();
startPolling();
