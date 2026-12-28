import { normalizeRoutabilityPayload, routabilityErrorView } from '../j/network-routability.mjs';
import { formatDay } from './network-daily.mjs';
import {
  buildDailyVolumeView,
  buildTopModelsLeaderboard,
  computeDailyChartGeometry,
  computeMarketShare,
  formatLongUtcDate,
  formatRankingsValue,
  formatSharePct,
  formatShortUtcDate,
} from './network-rankings.mjs';
import { formatTelemetry, parseModelStats } from './models-stats.mjs';
import { buildPricingCatalog, modelPageHref } from './models-data.mjs';
import { isFallbackRateCard, loadRateCard } from './rate-card-source.mjs';
import {
  buildShareToXUrl,
  DEFAULT_PAGE_SIZE,
  displayNodeName,
  estimateFlopTokens,
  extractAvailableModels,
  filterGenesisNodes,
  filterNetworkRows,
  filterSprintParticipants,
  formatCompactCount,
  formatPoints,
  formatRankDelta,
  formatSprintCountdown,
  formatSprintDateRange,
  formatTokRate,
  formatUSDC,
  genesisErrorView,
  hardwareClassLabel,
  matchesNetworkSearch,
  mergeUnifiedFlopMiners,
  normalizeGenesisPayload,
  normalizeHighlights,
  paginateRows,
  shouldShowUsdcBucket,
} from './network-genesis.mjs';
import {
  buildFlopDirectoryHighlights,
  buildFlopShareToXUrl,
  computeFlopDirectoryStats,
  deriveFlopCoverage,
  displayFlopMinerName,
  filterFlopDirectoryMiners,
  formatAggregateCapacity,
  formatFlopTokens,
  formatGn,
  formatPct,
  formatTflopsClean,
  normalizeFlopCatalogSnapshot,
  normalizeFlopPayload,
  requestFlopChallenge,
  resolveFlopEstimatedTokens,
  resolveNetworkInitialView,
  shortenSs58,
  signWithInjectedWeb3,
  sortFlopDirectoryMiners,
  submitFlopClaim,
  submitFlopOptOut,
} from './network-flop.mjs';
import { canonicalRouterSlug, countLiveModels, mergeRouterStats } from './network-router.mjs';

const STATS_BASE = (import.meta.env.VITE_MACPROVIDER_STATS_BASE_URL || '').replace(/\/+$/, '');
const OVERVIEW_URL = STATS_BASE + '/v1/stats/overview';
const ROUTABILITY_URL = STATS_BASE + '/v1/stats/routability';
const GENESIS_LEADERBOARD_URL = STATS_BASE + '/v1/stats/genesis-leaderboard';
const FLOP_LEADERBOARD_URL = STATS_BASE + '/v1/stats/flop-leaderboard';
const FLOP_CC0_CATALOG_URL = 'https://flop-catalog.firstset.xyz/v1/snapshot.json';
const FLOP_FALLBACK_CACHE_MS = 60000;
const PAGE_SIZE = DEFAULT_PAGE_SIZE;
const ROUTER_STATS_URL = (import.meta.env.VITE_MALIBU_ROUTER_STATS_URL || (STATS_BASE + '/v1/stats/router.json')).trim();
const LIVE_MODELS_URL = STATS_BASE + '/v1/models';
const MODEL_STATS_URL = STATS_BASE + '/v1/stats/models';
const MP_KEY_STORAGE = 'malibu.mp.key';
const POLL_MS = 20000;
const ROUTER_POLL_MS = 20000;
const RATE_CARD_POLL_MS = 60000;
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
let latestLiveModels = null;
let latestLiveModelsFetchedAt = 0;
let latestModelStats = null;
let latestModelStatsFetchedAt = 0;
let latestRateCard = null;
let latestRateCardFetchedAt = 0;
let latestHealth = null;
let latestRawRoutability = null;
let staleTimer = null;
let healthStaleTimer = null;

const rankingsState = {
  metric: (new URLSearchParams(window.location.search).get('metric') || '').trim().toLowerCase() === 'requests'
    ? 'requests'
    : 'tokens',
  windowDays: 30,
  hoveredDayIndex: null,
  hoveredDayIso: null,
  activeBarIso: null,
  shareGroupBy: 'family',
  shareWindow: '24h',
  focusedShareId: null,
  modelFilter: 'all',
  modelQuery: '',
  modelWindow: '24h',
  showAllModels: false,
};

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

function paintLiveModelsCounter(data = latestData) {
  const src = data || latestData;
  const n = src?.network || {};
  const router = src?.router || {};
  const { total: liveCount } = countLiveModels({
    overviewNetwork: n,
    router,
    healthModels: latestHealth?.models,
    liveModels: latestLiveModels,
  });
  const pricingCat = latestRateCard && !isFallbackRateCard(latestRateCard)
    ? buildPricingCatalog({
        routability: latestRawRoutability || latestHealth,
        routerStats: latestRouterStats || router,
        rateCard: latestRateCard,
        liveModels: latestLiveModels,
      })
    : null;
  const catCount = pricingCat && pricingCat.length > 0
    ? pricingCat.length
    : Number(n.models_catalog_count || 0);
  paintMetric('models_total_count', liveCount > 0 ? nfmt(liveCount) : '—');
  const splitSub = document.querySelector('[data-metric="models_split_sub"]');
  if (splitSub && liveCount > 0) {
    splitSub.textContent = catCount > liveCount
      ? `${nfmt(catCount)} in catalog`
      : 'Text, image & video';
  }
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
      ? '~' + nfmt(tok24 * 30) + '/mo · ' + formatRankingsValue(req24, 'requests') + ' req'
      : 'Live router velocity';
  }

  paintLiveModelsCounter(data);
  paintMetric('tokens_in_total', nfmt(n.tokens_in_total));
  paintMetric('tokens_out_total', nfmt(n.tokens_out_total));

  const reqSub = document.querySelector('[data-nr-requests-sub]');
  if (reqSub) {
    reqSub.textContent = req24 > 0
      ? `+${formatRankingsValue(req24, 'requests')} in 24h`
      : 'All-time completed prompts';
  }

  const today = router.today_utc;
  const todayPaceEl = document.querySelector('[data-nr-today-pace]');
  if (today && Number(today.tokens) > 0) {
    paintMetric('today_tokens_utc', nfmt(today.tokens));
    if (todayPaceEl) {
      todayPaceEl.textContent = today.projected_tokens
        ? `→ ${nfmt(today.projected_tokens)} pace · ${formatRankingsValue(today.requests, 'requests')} req`
        : `${formatRankingsValue(today.requests, 'requests')} req today`;
    }
  } else {
    paintMetric('today_tokens_utc', '—');
    if (todayPaceEl) {
      todayPaceEl.textContent = (today && Number(today.requests) > 0)
        ? `${formatRankingsValue(today.requests, 'requests')} req today`
        : 'Current UTC day';
    }
  }

  paintRankingsAll(data);
  renderPoolCapacity();
  renderRouterHealth();
}

let currentDailyView = null;
let currentDailyGeo = null;

function renderDailyBreakdown(dailyView, hoveredBar = null) {
  const host = document.querySelector('[data-nr-daily-breakdown]');
  if (!host || !dailyView) return;
  const metric = rankingsState.metric;
  const isReq = metric === 'requests';

  let items = [];
  if (hoveredBar) {
    const dayLabel = hoveredBar.isToday
      ? `${formatShortUtcDate(hoveredBar.t)} · live UTC`
      : `${formatShortUtcDate(hoveredBar.t)} · complete UTC day`;
    const totTok = hoveredBar.tokens || 0;
    const inShare = totTok > 0 ? (hoveredBar.inputTokens / totTok) * 100 : 0;
    const outShare = totTok > 0 ? (hoveredBar.outputTokens / totTok) * 100 : 0;
    const avgTokPerReq = hoveredBar.requests > 0 && totTok > 0
      ? Math.round(totTok / hoveredBar.requests)
      : 0;
    items = [
      {
        rank: '1.',
        monogram: 'IN',
        color: '#4BB8D0',
        name: 'Prompt (input) tokens',
        sub: dayLabel,
        val: formatRankingsValue(hoveredBar.inputTokens, 'tokens'),
        pct: formatSharePct(inShare),
      },
      {
        rank: '2.',
        monogram: 'OUT',
        color: '#FFC629',
        name: 'Completion (output) tokens',
        sub: dayLabel,
        val: formatRankingsValue(hoveredBar.outputTokens, 'tokens'),
        pct: formatSharePct(outShare),
      },
      {
        rank: '3.',
        monogram: 'REQ',
        color: hoveredBar.isToday ? '#F76B57' : '#60AB9A',
        name: 'Completed requests',
        sub: avgTokPerReq > 0 ? `${formatRankingsValue(avgTokPerReq, 'tokens')} avg tokens / req` : dayLabel,
        val: formatRankingsValue(hoveredBar.requests, 'requests'),
        pct: hoveredBar.isToday && hoveredBar.projectedRequests
          ? `→ ${formatRankingsValue(hoveredBar.projectedRequests, 'requests')}`
          : 'UTC day',
      },
      {
        rank: '4.',
        monogram: hoveredBar.isToday ? '24H' : 'TOT',
        color: '#F76B57',
        name: hoveredBar.isToday ? 'Projected UTC day close' : 'Day total tokens',
        sub: hoveredBar.isToday ? 'Extrapolated from elapsed UTC seconds' : 'Prompt + completion tokens',
        val: hoveredBar.isToday && hoveredBar.projectedTokens
          ? formatRankingsValue(hoveredBar.projectedTokens, 'tokens')
          : formatRankingsValue(totTok, 'tokens'),
        pct: hoveredBar.isToday ? '24h pace' : '100.0%',
      },
    ];
  } else {
    const t = dailyView.totals;
    const inShare = t.tokens > 0 ? (t.inputTokens / t.tokens) * 100 : 0;
    const outShare = t.tokens > 0 ? (t.outputTokens / t.tokens) * 100 : 0;
    const peak = isReq ? dailyView.peaks.requests : dailyView.peaks.tokens;
    const peakVal = peak ? (isReq ? peak.requests : peak.tokens) : 0;
    items = [
      {
        rank: '1.',
        monogram: 'IN',
        color: '#4BB8D0',
        name: 'Prompt (input) volume',
        sub: `${dailyView.bars.length}-day window sum`,
        val: formatRankingsValue(t.inputTokens, 'tokens'),
        pct: formatSharePct(inShare),
      },
      {
        rank: '2.',
        monogram: 'OUT',
        color: '#FFC629',
        name: 'Completion (output) volume',
        sub: `${dailyView.bars.length}-day window sum`,
        val: formatRankingsValue(t.outputTokens, 'tokens'),
        pct: formatSharePct(outShare),
      },
      {
        rank: '3.',
        monogram: 'AVG',
        color: '#60AB9A',
        name: isReq ? 'Daily average requests' : 'Daily average tokens',
        sub: `Across ${dailyView.completeCount} completed UTC ${dailyView.completeCount === 1 ? 'day' : 'days'}`,
        val: isReq
          ? formatRankingsValue(t.avgDailyRequests, 'requests')
          : formatRankingsValue(t.avgDailyTokens, 'tokens'),
        pct: 'per UTC day',
      },
      {
        rank: '4.',
        monogram: 'MAX',
        color: '#F76B57',
        name: peak ? `Peak UTC day (${peak.isToday ? 'Today' : formatShortUtcDate(peak.t)})` : 'Peak UTC day',
        sub: isReq ? 'Highest single-day request volume' : 'Highest single-day token volume',
        val: formatRankingsValue(peakVal, metric),
        pct: peak?.isToday ? 'live UTC' : 'complete',
      },
    ];
  }

  host.innerHTML = items.map((it) => `
    <div class="nr-breakdown-row">
      <div class="nr-breakdown-lead">
        <span class="nr-rank-num">${escHtml(it.rank)}</span>
        <span class="nr-logo-well" style="font-size:0.68rem;letter-spacing:0.02em;">${escHtml(it.monogram)}</span>
        <span class="nr-breakdown-titles">
          <span class="nr-breakdown-name">${escHtml(it.name)}</span>
          <span class="nr-breakdown-sub">${escHtml(it.sub)}</span>
        </span>
      </div>
      <div class="nr-breakdown-trail">
        <span class="nr-series-dot" style="background:${escHtml(it.color)};"></span>
        <span class="nr-breakdown-nums">
          <span class="nr-breakdown-val">${escHtml(it.val)}</span>
          <span class="nr-breakdown-pct">${escHtml(it.pct)}</span>
        </span>
      </div>
    </div>
  `).join('');
}

function showDailyTooltip(index) {
  const stage = document.querySelector('[data-nr-chart-stage]');
  const tooltip = document.querySelector('[data-nr-tooltip]');
  const dateEl = document.querySelector('[data-nr-tooltip-date]');
  const bodyEl = document.querySelector('[data-nr-tooltip-body]');
  const svg = document.querySelector('[data-nr-daily-svg]');
  if (!stage || !tooltip || !dateEl || !bodyEl || !svg || !currentDailyView || !currentDailyGeo) return;

  const item = currentDailyGeo.items[index];
  if (!item) {
    hideDailyTooltip();
    return;
  }

  rankingsState.hoveredDayIndex = index;
  rankingsState.hoveredDayIso = item.bar.t;
  rankingsState.activeBarIso = item.bar.t;
  svg.querySelectorAll('.nr-bar-group').forEach((g, idx) => {
    g.classList.toggle('is-hovered', idx === index);
    const hitEl = g.querySelector('.nr-bar-hit');
    if (hitEl) hitEl.setAttribute('tabindex', idx === index ? '0' : '-1');
  });

  const b = item.bar;
  dateEl.textContent = b.isToday
    ? `${formatLongUtcDate(b.t)} · Today (live UTC)`
    : formatLongUtcDate(b.t);

  const rows = [];
  if (rankingsState.metric === 'requests') {
    rows.push({ color: b.isToday ? '#F76B57' : '#4BB8D0', label: 'Routed requests', val: formatRankingsValue(b.requests, 'requests') });
    if (b.isToday && b.projectedRequests) {
      rows.push({ color: 'rgba(247, 107, 87, 0.55)', label: '24h projected pace', val: formatRankingsValue(b.projectedRequests, 'requests') });
    }
    rows.push({ divider: true });
    rows.push({ color: '#FFC629', label: 'Routed tokens', val: formatRankingsValue(b.tokens, 'tokens') });
  } else {
    rows.push({ color: '#4BB8D0', label: 'Prompt (input)', val: formatRankingsValue(b.inputTokens, 'tokens') });
    rows.push({ color: '#FFC629', label: 'Completion (output)', val: formatRankingsValue(b.outputTokens, 'tokens') });
    rows.push({ divider: true });
    rows.push({ color: b.isToday ? '#F76B57' : '#FAFBFF', label: 'Total tokens', val: formatRankingsValue(b.tokens, 'tokens') });
    if (b.isToday && b.projectedTokens) {
      rows.push({ color: 'rgba(247, 107, 87, 0.65)', label: '24h projected pace', val: formatRankingsValue(b.projectedTokens, 'tokens') });
    }
    rows.push({ color: '#60AB9A', label: 'Requests', val: formatRankingsValue(b.requests, 'requests') });
  }

  bodyEl.innerHTML = rows.map((r) => (r.divider
    ? '<div class="nr-tooltip-divider"></div>'
    : `<div class="nr-tooltip-row">
         <span class="nr-tooltip-key"><span class="nr-tooltip-swatch" style="background:${escHtml(r.color)};"></span>${escHtml(r.label)}</span>
         <span class="nr-tooltip-val">${escHtml(r.val)}</span>
       </div>`
  )).join('');

  tooltip.hidden = false;
  const stageRect = stage.getBoundingClientRect();
  const svgRect = svg.getBoundingClientRect();
  const scaleX = currentDailyGeo.width > 0 ? (svgRect.width / currentDailyGeo.width) : 1;
  const relCenterX = (svgRect.left - stageRect.left) + item.centerX * scaleX;
  const ttWidth = tooltip.offsetWidth || 240;
  let tx = relCenterX - ttWidth / 2;
  tx = Math.max(12, Math.min(stageRect.width - ttWidth - 12, tx));
  tooltip.style.setProperty('--tt-x', `${Math.round(tx)}px`);

  renderDailyBreakdown(currentDailyView, b);
}

function hideDailyTooltip() {
  rankingsState.hoveredDayIndex = null;
  rankingsState.hoveredDayIso = null;
  const tooltip = document.querySelector('[data-nr-tooltip]');
  const svg = document.querySelector('[data-nr-daily-svg]');
  if (tooltip) tooltip.hidden = true;
  if (svg) {
    svg.querySelectorAll('.nr-bar-group.is-hovered').forEach((g) => g.classList.remove('is-hovered'));
  }
  if (currentDailyView) renderDailyBreakdown(currentDailyView, null);
}

function paintDailyVolumeSection(data) {
  const svg = document.querySelector('[data-nr-daily-svg]');
  if (!svg) return;
  const metric = rankingsState.metric;
  const isReq = metric === 'requests';
  const series = data?.timeseries?.daily_90d || null;
  const todayUtc = data?.router?.today_utc || null;

  const titleEl = document.querySelector('[data-nr-daily-title]');
  const subEl = document.querySelector('[data-nr-daily-sub]');
  const legendEl = document.querySelector('[data-nr-daily-legend]');
  if (titleEl) titleEl.textContent = isReq ? 'Daily Routed Requests' : 'Daily Routed Tokens';
  if (subEl) {
    subEl.textContent = isReq
      ? 'Completed API requests routed across Malibu each UTC day, with today hatched live.'
      : 'Daily prompt and completion tokens routed across Malibu by UTC day, with today hatched live.';
  }
  if (legendEl) {
    legendEl.innerHTML = isReq
      ? `<span class="nr-legend-item"><span class="nr-legend-swatch" style="background: #4BB8D0;"></span><span>Completed UTC day</span></span>
         <span class="nr-legend-item"><span class="nr-legend-swatch nr-legend-swatch--hatched"></span><span>Today (live UTC + 24h pace outline)</span></span>`
      : `<span class="nr-legend-item"><span class="nr-legend-swatch" style="background: #4BB8D0;"></span><span>Prompt (input)</span></span>
         <span class="nr-legend-item"><span class="nr-legend-swatch" style="background: #FFC629;"></span><span>Completion (output)</span></span>
         <span class="nr-legend-item"><span class="nr-legend-swatch nr-legend-swatch--hatched"></span><span>Today (live UTC + 24h pace outline)</span></span>`;
  }

  const view = buildDailyVolumeView(series, todayUtc, rankingsState.windowDays);
  const geo = computeDailyChartGeometry(view.bars, { metric });
  currentDailyView = view;
  currentDailyGeo = geo;

  const totalEl = document.querySelector('[data-nr-window-total]');
  const capEl = document.querySelector('[data-nr-window-caption]');
  const deltaEl = document.querySelector('[data-nr-window-delta]');
  const winVal = isReq ? view.totals.requests : view.totals.tokens;
  if (totalEl) totalEl.textContent = view.bars.length ? formatRankingsValue(winVal, metric) : '—';
  if (capEl) {
    capEl.textContent = view.bars.length
      ? `${view.completeCount} completed UTC ${view.completeCount === 1 ? 'day' : 'days'}${view.hasToday ? ' + today live' : ''} (${view.windowDays}d window)`
      : 'No daily history in snapshot';
  }
  if (deltaEl) {
    deltaEl.textContent = isReq ? view.comparison.requests.label : view.comparison.tokens.label;
  }

  const gridG = svg.querySelector('[data-nr-daily-grid]');
  const barsG = svg.querySelector('[data-nr-daily-bars]');
  const axisG = svg.querySelector('[data-nr-daily-axis]');
  if (!gridG || !barsG || !axisG) return;
  const hadBarFocus = barsG.contains(document.activeElement);
  gridG.replaceChildren();
  barsG.replaceChildren();
  axisG.replaceChildren();

  const ns = 'http://www.w3.org/2000/svg';
  const plotRight = geo.width - geo.padR;

  for (const tick of geo.yTicks) {
    const line = document.createElementNS(ns, 'line');
    line.setAttribute('x1', String(geo.padL));
    line.setAttribute('x2', String(plotRight));
    line.setAttribute('y1', tick.y.toFixed(1));
    line.setAttribute('y2', tick.y.toFixed(1));
    line.setAttribute('stroke', tick.value === 0 ? 'rgba(250, 251, 255, 0.16)' : 'rgba(250, 251, 255, 0.06)');
    line.setAttribute('stroke-width', '1');
    gridG.appendChild(line);

    const lbl = document.createElementNS(ns, 'text');
    lbl.setAttribute('x', String(geo.padL - 10));
    lbl.setAttribute('y', (tick.y + 4).toFixed(1));
    lbl.setAttribute('text-anchor', 'end');
    lbl.textContent = tick.label;
    axisG.appendChild(lbl);
  }

  for (const xt of geo.xTicks) {
    const lbl = document.createElementNS(ns, 'text');
    lbl.setAttribute('x', xt.x.toFixed(1));
    lbl.setAttribute('y', String(geo.height - 8));
    lbl.setAttribute('text-anchor', xt.index === 0 ? 'start' : xt.index === geo.items.length - 1 ? 'end' : 'middle');
    lbl.textContent = xt.label;
    axisG.appendChild(lbl);
  }

  geo.items.forEach((it) => {
    const g = document.createElementNS(ns, 'g');
    g.setAttribute('class', 'nr-bar-group');

    const slotBg = document.createElementNS(ns, 'rect');
    slotBg.setAttribute('class', 'nr-bar-slot-bg');
    slotBg.setAttribute('x', it.slotX.toFixed(1));
    slotBg.setAttribute('y', String(geo.padT));
    slotBg.setAttribute('width', it.slotW.toFixed(1));
    slotBg.setAttribute('height', String(geo.innerH));
    slotBg.setAttribute('rx', '4');
    g.appendChild(slotBg);

    const rx = String(Math.min(3, it.barW / 2));

    if (it.projY !== null && it.projH > 0) {
      const projRect = document.createElementNS(ns, 'rect');
      projRect.setAttribute('x', it.barX.toFixed(1));
      projRect.setAttribute('y', it.projY.toFixed(1));
      projRect.setAttribute('width', it.barW.toFixed(1));
      projRect.setAttribute('height', it.projH.toFixed(1));
      projRect.setAttribute('rx', rx);
      projRect.setAttribute('fill', 'rgba(247, 107, 87, 0.08)');
      projRect.setAttribute('stroke', 'rgba(247, 107, 87, 0.48)');
      projRect.setAttribute('stroke-width', '1');
      projRect.setAttribute('stroke-dasharray', '3 2');
      g.appendChild(projRect);
    }

    if (it.bar.isToday) {
      if (it.totalH > 0) {
        const rect = document.createElementNS(ns, 'rect');
        rect.setAttribute('x', it.barX.toFixed(1));
        rect.setAttribute('y', it.totalY.toFixed(1));
        rect.setAttribute('width', it.barW.toFixed(1));
        rect.setAttribute('height', it.totalH.toFixed(1));
        rect.setAttribute('rx', rx);
        rect.setAttribute('fill', 'url(#nr-today-hatch)');
        rect.setAttribute('stroke', '#F76B57');
        rect.setAttribute('stroke-width', '1');
        g.appendChild(rect);
      }
    } else if (isReq) {
      if (it.totalH > 0) {
        const rect = document.createElementNS(ns, 'rect');
        rect.setAttribute('x', it.barX.toFixed(1));
        rect.setAttribute('y', it.totalY.toFixed(1));
        rect.setAttribute('width', it.barW.toFixed(1));
        rect.setAttribute('height', it.totalH.toFixed(1));
        rect.setAttribute('rx', rx);
        rect.setAttribute('fill', '#4BB8D0');
        g.appendChild(rect);
      }
    } else {
      if (it.primaryH > 0) {
        const inRect = document.createElementNS(ns, 'rect');
        inRect.setAttribute('x', it.barX.toFixed(1));
        inRect.setAttribute('y', it.primaryY.toFixed(1));
        inRect.setAttribute('width', it.barW.toFixed(1));
        inRect.setAttribute('height', it.primaryH.toFixed(1));
        inRect.setAttribute('rx', it.secondaryH > 0 ? '1' : rx);
        inRect.setAttribute('fill', '#4BB8D0');
        g.appendChild(inRect);
      }
      if (it.secondaryH > 0) {
        const outRect = document.createElementNS(ns, 'rect');
        outRect.setAttribute('x', it.barX.toFixed(1));
        outRect.setAttribute('y', it.secondaryY.toFixed(1));
        outRect.setAttribute('width', it.barW.toFixed(1));
        outRect.setAttribute('height', it.secondaryH.toFixed(1));
        outRect.setAttribute('rx', '1');
        outRect.setAttribute('fill', '#FFC629');
        g.appendChild(outRect);
      }
    }

    const hit = document.createElementNS(ns, 'rect');
    hit.setAttribute('class', 'nr-bar-hit');
    hit.setAttribute('role', 'graphics-symbol');
    hit.setAttribute('x', it.slotX.toFixed(1));
    hit.setAttribute('y', String(geo.padT));
    hit.setAttribute('width', it.slotW.toFixed(1));
    hit.setAttribute('height', String(geo.innerH));
    hit.setAttribute('fill', 'transparent');
    const defaultActiveIso = rankingsState.activeBarIso && geo.items.some((x) => x.bar.t === rankingsState.activeBarIso)
      ? rankingsState.activeBarIso
      : geo.items[geo.items.length - 1]?.bar.t;
    hit.setAttribute('tabindex', it.bar.t === defaultActiveIso ? '0' : '-1');
    const ariaVal = isReq
      ? `${formatRankingsValue(it.bar.requests, 'requests')} requests`
      : `${formatRankingsValue(it.bar.tokens, 'tokens')} tokens`;
    hit.setAttribute('aria-label', `${formatLongUtcDate(it.bar.t)}: ${ariaVal}`);
    hit.addEventListener('mouseenter', () => showDailyTooltip(it.index));
    hit.addEventListener('focus', () => showDailyTooltip(it.index));
    hit.addEventListener('blur', hideDailyTooltip);
    hit.addEventListener('keydown', (ev) => {
      let nextIdx = -1;
      if (ev.key === 'ArrowLeft') nextIdx = Math.max(0, it.index - 1);
      else if (ev.key === 'ArrowRight') nextIdx = Math.min(geo.items.length - 1, it.index + 1);
      else if (ev.key === 'Home') nextIdx = 0;
      else if (ev.key === 'End') nextIdx = geo.items.length - 1;
      if (nextIdx >= 0 && nextIdx !== it.index) {
        ev.preventDefault();
        const hits = barsG.querySelectorAll('.nr-bar-hit');
        hits[nextIdx]?.focus();
      }
    });
    g.appendChild(hit);

    barsG.appendChild(g);
  });

  const preservedIdx = rankingsState.hoveredDayIso
    ? geo.items.findIndex((it) => it.bar.t === rankingsState.hoveredDayIso)
    : -1;
  if (preservedIdx >= 0) {
    showDailyTooltip(preservedIdx);
  } else {
    hideDailyTooltip();
  }
  if (hadBarFocus) {
    barsG.querySelector('.nr-bar-hit[tabindex="0"]')?.focus({ preventScroll: true });
  }
}

function setFocusedShareSeries(seriesId) {
  rankingsState.focusedShareId = seriesId || null;
  const bar = document.querySelector('[data-nr-share-bar]');
  const legend = document.querySelector('[data-nr-share-legend]');
  const active = Boolean(rankingsState.focusedShareId);
  if (bar) {
    bar.classList.toggle('has-hover', active);
    bar.querySelectorAll('[data-share-id]').forEach((el) => {
      el.classList.toggle('is-focused', el.dataset.shareId === rankingsState.focusedShareId);
    });
  }
  if (legend) {
    legend.classList.toggle('has-hover', active);
    legend.querySelectorAll('[data-share-id]').forEach((el) => {
      el.classList.toggle('is-focused', el.dataset.shareId === rankingsState.focusedShareId);
    });
  }
}

function renderLogoWellHtml(family) {
  if (family?.logo) {
    const cls = family.logoLift ? ' class="is-lifted"' : '';
    return `<span class="nr-logo-well"><img src="${escHtml(family.logo)}" alt="" width="17" height="17" loading="lazy" decoding="async"${cls} /></span>`;
  }
  const ch = String(family?.label || 'M').trim().charAt(0).toUpperCase() || 'M';
  return `<span class="nr-logo-well">${escHtml(ch)}</span>`;
}

function paintMarketShareSection(data) {
  const barHost = document.querySelector('[data-nr-share-bar]');
  const legendHost = document.querySelector('[data-nr-share-legend]');
  const subEl = document.querySelector('[data-nr-share-sub]');
  if (!barHost || !legendHost) return;

  const models = Array.isArray(data?.router?.models) ? data.router.models : [];
  const metric = rankingsState.metric;
  const share = computeMarketShare(models, {
    metric,
    window: rankingsState.shareWindow,
    groupBy: rankingsState.shareGroupBy,
    maxGroups: 8,
  });

  if (subEl) {
    const metricNoun = metric === 'requests' ? 'routed requests' : 'routed tokens';
    const groupNoun = rankingsState.shareGroupBy === 'route' ? 'route class' : 'model family';
    const winNoun = rankingsState.shareWindow === 'total'
      ? 'all-time across Malibu Router endpoints'
      : 'over the last 24 hours across Malibu Router endpoints';
    subEl.textContent = `Share of ${metricNoun} by ${groupNoun} ${winNoun} (${formatRankingsValue(share.total, metric)} router total).`;
  }

  if (!share.rows.length || share.total <= 0) {
    setFocusedShareSeries(null);
    barHost.innerHTML = '';
    legendHost.innerHTML = '<div class="nr-empty-state" style="grid-column: 1 / -1;">No model traffic recorded in this window yet.</div>';
    return;
  }

  barHost.innerHTML = share.rows
    .filter((r) => r.value > 0)
    .map((r) => {
      const widthPct = Math.max(0.6, r.sharePct);
      const title = `${r.label}: ${formatRankingsValue(r.value, metric)} (${formatSharePct(r.sharePct)})`;
      return `<button type="button" class="nr-share-seg" data-share-id="${escHtml(r.id)}" style="width:${widthPct.toFixed(2)}%;background:${escHtml(r.color)};" title="${escHtml(title)}" aria-label="${escHtml(title)}"></button>`;
    })
    .join('');

  legendHost.innerHTML = share.rows.map((r) => {
    const subParts = [];
    if (r.author) subParts.push(r.author);
    subParts.push(`${r.modelCount} ${r.modelCount === 1 ? 'model' : 'models'}`);
    return `<button type="button" class="nr-breakdown-row" data-share-id="${escHtml(r.id)}">
      <span class="nr-breakdown-lead">
        <span class="nr-rank-num">${r.rank}.</span>
        ${renderLogoWellHtml(r)}
        <span class="nr-breakdown-titles">
          <span class="nr-breakdown-name">${escHtml(r.label)}</span>
          <span class="nr-breakdown-sub">${escHtml(subParts.join(' · '))}</span>
        </span>
      </span>
      <span class="nr-breakdown-trail">
        <span class="nr-series-dot" style="background:${escHtml(r.color)};"></span>
        <span class="nr-breakdown-nums">
          <span class="nr-breakdown-val">${escHtml(formatRankingsValue(r.value, metric))}</span>
          <span class="nr-breakdown-pct">${escHtml(formatSharePct(r.sharePct))}</span>
        </span>
      </span>
    </button>`;
  }).join('');

  const prevFocusedId = rankingsState.focusedShareId;
  [...barHost.querySelectorAll('[data-share-id]'), ...legendHost.querySelectorAll('[data-share-id]')].forEach((btn) => {
    const id = btn.dataset.shareId;
    btn.addEventListener('mouseenter', () => setFocusedShareSeries(id));
    btn.addEventListener('mouseleave', () => setFocusedShareSeries(null));
    btn.addEventListener('focus', () => setFocusedShareSeries(id));
    btn.addEventListener('blur', () => setFocusedShareSeries(null));
    btn.addEventListener('click', () => {
      if (rankingsState.shareGroupBy === 'route') {
        const map = { uncensored: 'uncensored', tee: 'tee', media: 'media', standard: 'text' };
        const nextFilter = map[id] || 'all';
        rankingsState.modelQuery = '';
        const input = document.querySelector('[data-nr-model-search]');
        if (input) input.value = '';
        setModelsFilter(nextFilter);
      } else if (id && id !== 'other-families' && id !== 'other') {
        const row = share.rows.find((x) => x.id === id);
        if (row) {
          rankingsState.modelFilter = 'all';
          rankingsState.showAllModels = false;
          document.querySelectorAll('[data-nr-model-filter]').forEach((pill) => {
            pill.setAttribute('aria-pressed', pill.dataset.nrModelFilter === 'all' ? 'true' : 'false');
          });
          rankingsState.modelQuery = row.searchKey || row.author || row.id;
          const input = document.querySelector('[data-nr-model-search]');
          if (input) input.value = rankingsState.modelQuery;
          paintTopModelsSection(latestData);
        }
      }
      document.getElementById('top-models')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
  setFocusedShareSeries(prevFocusedId && share.rows.some((r) => r.id === prevFocusedId) ? prevFocusedId : null);
}

function paintTopModelsSection(data) {
  const tbody = document.querySelector('[data-nr-models-tbody]');
  const moreWrap = document.querySelector('[data-nr-models-more-wrap]');
  const moreBtn = document.querySelector('[data-nr-models-more]');
  const primaryTh = document.querySelector('[data-nr-col-primary]');
  const secondaryTh = document.querySelector('[data-nr-col-secondary]');
  const subEl = document.querySelector('[data-nr-models-sub]');
  if (!tbody) return;

  const metric = rankingsState.metric;
  const isReq = metric === 'requests';
  const winLabel = rankingsState.modelWindow === 'total' ? 'all-time' : '24h';

  if (primaryTh) primaryTh.textContent = isReq ? `Routed requests (${winLabel})` : `Routed tokens (${winLabel})`;
  if (secondaryTh) secondaryTh.textContent = isReq ? `Tokens (${winLabel})` : `Requests (${winLabel})`;
  if (subEl) {
    subEl.textContent = isReq
      ? `Router endpoints ranked by ${winLabel === '24h' ? '24-hour' : 'all-time'} routed requests, share of router traffic, and enclave verification.`
      : `Router endpoints ranked by ${winLabel === '24h' ? '24-hour' : 'all-time'} routed tokens, share of router traffic, and enclave verification.`;
  }

  const models = Array.isArray(data?.router?.models) ? data.router.models : [];
  const validDetailHrefs = new Map();
  const hasCompleteRateCard = Boolean(latestRateCard && !isFallbackRateCard(latestRateCard));
  if (hasCompleteRateCard) {
    const cat = buildPricingCatalog({
      routability: latestRawRoutability || latestHealth,
      routerStats: latestRouterStats || data?.router,
      rateCard: latestRateCard,
      liveModels: latestLiveModels,
    });
    for (const item of cat) {
      if (!item?.id) continue;
      const href = modelPageHref(item);
      validDetailHrefs.set(item.id.toLowerCase(), href);
      const canon = canonicalRouterSlug(item.id).id;
      if (canon) validDetailHrefs.set(canon.toLowerCase(), href);
      if (Array.isArray(item.aliases)) {
        for (const al of item.aliases) {
          const alCanon = canonicalRouterSlug(al).id;
          if (alCanon && !validDetailHrefs.has(alCanon)) validDetailHrefs.set(alCanon, href);
        }
      }
    }
  }
  const board = buildTopModelsLeaderboard(models, {
    metric,
    window: rankingsState.modelWindow,
    filter: rankingsState.modelFilter,
    query: rankingsState.modelQuery,
    liveModels: latestLiveModels,
    modelStats: latestModelStats,
    verifyBundle: latestRouterStats?.verify_bundle || data?.router?.verify_bundle || null,
  });

  if (!board.rows.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="nr-empty-state">No models match the active filter.</td></tr>';
    if (moreWrap) moreWrap.hidden = true;
    return;
  }

  const DEFAULT_VISIBLE = 20;
  const visibleRows = rankingsState.showAllModels ? board.rows : board.rows.slice(0, DEFAULT_VISIBLE);
  if (moreWrap && moreBtn) {
    if (board.rows.length > DEFAULT_VISIBLE) {
      moreWrap.hidden = false;
      moreBtn.textContent = rankingsState.showAllModels
        ? `Show top ${DEFAULT_VISIBLE}`
        : `Show all ${board.rows.length} models`;
    } else {
      moreWrap.hidden = true;
    }
  }

  tbody.innerHTML = visibleRows.map((row) => {
    const rowIdLow = row.id.toLowerCase();
    const detailHref = hasCompleteRateCard
      ? (validDetailHrefs.get(rowIdLow) || null)
      : (row.available ? modelPageHref(row.id) : null);
    const titleHtml = detailHref
      ? `<a class="nr-model-link" href="${escHtml(detailHref)}">${escHtml(row.name)}</a>`
      : `<span class="nr-model-link">${escHtml(row.name)}</span>`;
    const tags = [];
    if (row.uncensored) tags.push('<span class="nr-tag nr-tag--uncensored">Uncensored</span>');
    if (row.tee) tags.push('<span class="nr-tag nr-tag--tee">TEE</span>');
    if (row.modality === 'image' || row.modality === 'video') {
      tags.push(`<span class="nr-tag nr-tag--media">${escHtml(row.modality)}</span>`);
    }

    const primaryStr = formatRankingsValue(row.primaryValue, metric);
    const altWindowVal = rankingsState.modelWindow === 'total'
      ? (isReq ? row.requests24h : row.tokens24h)
      : (isReq ? row.requestsTotal : row.tokensTotal);
    const altWindowLabel = rankingsState.modelWindow === 'total' ? '24h' : 'all-time';
    const secondaryVal = isReq ? row.tokens : row.requests;
    const secondaryMetric = isReq ? 'tokens' : 'requests';
    const secondaryStr = secondaryVal > 0 ? formatRankingsValue(secondaryVal, secondaryMetric) : '—';
    const avgSub = row.avgTokensPerReq ? `${formatRankingsValue(row.avgTokensPerReq, 'tokens')} tok/req` : row.modality;

    const tf = formatTelemetry(row.telemetry);
    let statusDotCls = row.available ? 'nr-status-dot' : 'nr-status-dot nr-status-dot--off';
    let statusText = row.available ? 'Live' : 'Standby';
    if (row.verifyStatus === 'VERIFIED' && row.available) {
      statusDotCls = 'nr-status-dot nr-status-dot--verified';
      statusText = 'KBF Verified';
    } else if (row.tee && row.available) {
      statusText = 'TEE Attested';
    }
    const perfLine = tf.state === 'live'
      ? [tf.ttft !== '—' ? `${tf.ttft} TTFT` : '', tf.tps !== '—' ? `${tf.tps} tok/s` : ''].filter(Boolean).join(' · ')
      : (row.contextLength ? `${nfmt(row.contextLength)} ctx` : '');

    return `<tr>
      <td class="nr-td-rank">${row.rank}</td>
      <td>
        <div class="nr-model-cell">
          ${renderLogoWellHtml(row.family)}
          <div class="nr-model-info">
            <div class="nr-model-title-line">
              ${titleHtml}
              ${tags.join('')}
            </div>
            <div class="nr-model-subline">
              <span>${escHtml(row.family.author || row.family.label)}</span>
              <span aria-hidden="true">·</span>
              <span>${escHtml(row.id)}</span>
            </div>
          </div>
        </div>
      </td>
      <td class="is-num">
        <div class="nr-num-primary">${escHtml(primaryStr)}</div>
        ${altWindowVal > 0 ? `<div class="nr-num-sub">${escHtml(formatRankingsValue(altWindowVal, metric))} ${altWindowLabel}</div>` : ''}
      </td>
      <td class="is-num">
        <div class="nr-share-cell">
          <span class="nr-num-primary">${escHtml(formatSharePct(row.sharePct))}</span>
          <span class="nr-mini-track" aria-hidden="true"><span class="nr-mini-fill" style="width:${Math.min(100, Math.max(0, row.sharePct)).toFixed(1)}%;background:${escHtml(row.family.color)};"></span></span>
        </div>
      </td>
      <td class="is-num">
        <div class="nr-num-primary">${escHtml(secondaryStr)}</div>
        <div class="nr-num-sub">${escHtml(avgSub)}</div>
      </td>
      <td class="is-num">
        <div class="nr-telemetry-cell">
          <span class="nr-status-pill"><span class="${statusDotCls}" aria-hidden="true"></span>${escHtml(statusText)}</span>
          ${perfLine ? `<span class="nr-num-sub">${escHtml(perfLine)}</span>` : ''}
        </div>
      </td>
    </tr>`;
  }).join('');
}

function paintRankingsAll(data) {
  if (!data) return;
  paintDailyVolumeSection(data);
  paintMarketShareSection(data);
  paintTopModelsSection(data);
}

function setModelsFilter(nextFilter) {
  rankingsState.modelFilter = nextFilter;
  rankingsState.showAllModels = false;
  document.querySelectorAll('[data-nr-model-filter]').forEach((btn) => {
    btn.setAttribute('aria-pressed', btn.dataset.nrModelFilter === nextFilter ? 'true' : 'false');
  });
  if (latestData) paintTopModelsSection(latestData);
}

function syncMetricButtons() {
  document.querySelectorAll('[data-nr-metric]').forEach((btn) => {
    btn.setAttribute('aria-pressed', btn.dataset.nrMetric === rankingsState.metric ? 'true' : 'false');
  });
}

function bindRankingsControls() {
  syncMetricButtons();

  document.querySelectorAll('[data-nr-metric]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.nrMetric === 'requests' ? 'requests' : 'tokens';
      if (rankingsState.metric === next) return;
      rankingsState.metric = next;
      syncMetricButtons();
      if (typeof history !== 'undefined' && history.replaceState) {
        const url = new URL(window.location.href);
        if (next === 'requests') url.searchParams.set('metric', 'requests');
        else url.searchParams.delete('metric');
        history.replaceState(null, '', url.toString());
      }
      if (latestData) paintRankingsAll(latestData);
    });
  });

  document.querySelectorAll('[data-nr-days]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = Number(btn.dataset.nrDays);
      if (next !== 7 && next !== 30 && next !== 90) return;
      rankingsState.windowDays = next;
      document.querySelectorAll('[data-nr-days]').forEach((other) => {
        other.setAttribute('aria-pressed', other === btn ? 'true' : 'false');
      });
      if (latestData) paintDailyVolumeSection(latestData);
    });
  });

  const chartStage = document.querySelector('[data-nr-chart-stage]');
  if (chartStage) {
    chartStage.addEventListener('mouseleave', hideDailyTooltip);
  }

  document.querySelectorAll('[data-nr-share-group]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.nrShareGroup === 'route' ? 'route' : 'family';
      rankingsState.shareGroupBy = next;
      rankingsState.focusedShareId = null;
      document.querySelectorAll('[data-nr-share-group]').forEach((other) => {
        other.setAttribute('aria-pressed', other === btn ? 'true' : 'false');
      });
      if (latestData) paintMarketShareSection(latestData);
    });
  });

  document.querySelectorAll('[data-nr-share-window]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.nrShareWindow === 'total' ? 'total' : '24h';
      rankingsState.shareWindow = next;
      rankingsState.focusedShareId = null;
      document.querySelectorAll('[data-nr-share-window]').forEach((other) => {
        other.setAttribute('aria-pressed', other === btn ? 'true' : 'false');
      });
      if (latestData) paintMarketShareSection(latestData);
    });
  });

  document.querySelectorAll('[data-nr-model-filter]').forEach((btn) => {
    btn.addEventListener('click', () => setModelsFilter(btn.dataset.nrModelFilter || 'all'));
  });

  const searchInput = document.querySelector('[data-nr-model-search]');
  if (searchInput) {
    searchInput.addEventListener('input', () => {
      rankingsState.modelQuery = searchInput.value || '';
      rankingsState.showAllModels = false;
      if (latestData) paintTopModelsSection(latestData);
    });
  }

  const windowSelect = document.querySelector('[data-nr-model-window]');
  if (windowSelect) {
    windowSelect.addEventListener('change', () => {
      rankingsState.modelWindow = windowSelect.value === 'total' ? 'total' : '24h';
      if (latestData) paintTopModelsSection(latestData);
    });
  }

  const moreBtn = document.querySelector('[data-nr-models-more]');
  if (moreBtn) {
    moreBtn.addEventListener('click', () => {
      rankingsState.showAllModels = !rankingsState.showAllModels;
      if (latestData) paintTopModelsSection(latestData);
    });
  }

  const navLinks = [...document.querySelectorAll('[data-nr-nav]')];
  if (navLinks.length && typeof IntersectionObserver !== 'undefined') {
    const sections = navLinks
      .map((a) => document.getElementById(a.dataset.nrNav))
      .filter(Boolean);
    const setActiveNav = (id) => {
      navLinks.forEach((a) => a.classList.toggle('is-active', a.dataset.nrNav === id));
    };
    const io = new IntersectionObserver((entries) => {
      const visible = entries
        .filter((e) => e.isIntersecting)
        .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
      if (visible[0]?.target?.id) {
        setActiveNav(visible[0].target.id);
      }
    }, { rootMargin: '-18% 0px -62% 0px', threshold: [0, 0.2] });
    sections.forEach((sec) => io.observe(sec));
    navLinks.forEach((a) => {
      a.addEventListener('click', () => setActiveNav(a.dataset.nrNav));
    });
  }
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

  paintLiveModelsCounter();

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

    const needAuxFetch = manual || !latestLiveModels || (now - latestLiveModelsFetchedAt >= ROUTER_POLL_MS);
    const liveModelsPromise = needAuxFetch
      ? fetch(LIVE_MODELS_URL, {
          signal: currentAbort.signal,
          headers: { 'Accept': 'application/json' },
          cache: 'no-cache',
          mode: 'cors',
          credentials: 'omit',
        }).then(async (r) => {
          if (!r.ok) return latestLiveModels;
          const parsed = await r.json();
          latestLiveModels = parsed;
          latestLiveModelsFetchedAt = Date.now();
          return parsed;
        }).catch(() => latestLiveModels)
      : Promise.resolve(latestLiveModels);

    const needModelStatsFetch = manual || !latestModelStats || (now - latestModelStatsFetchedAt >= ROUTER_POLL_MS);
    const modelStatsPromise = needModelStatsFetch
      ? fetch(MODEL_STATS_URL, {
          signal: currentAbort.signal,
          headers: { 'Accept': 'application/json' },
          cache: 'no-store',
          mode: 'cors',
          credentials: 'omit',
        }).then(async (r) => {
          if (!r.ok) return latestModelStats;
          const parsed = parseModelStats(await r.json());
          if (parsed) {
            latestModelStats = parsed;
            latestModelStatsFetchedAt = Date.now();
          }
          return latestModelStats;
        }).catch(() => latestModelStats)
      : Promise.resolve(latestModelStats);

    const needRateCardFetch = manual
      || !latestRateCard
      || isFallbackRateCard(latestRateCard)
      || (now - latestRateCardFetchedAt >= RATE_CARD_POLL_MS);
    const rateCardPromise = needRateCardFetch
      ? loadRateCard(
          (url) => fetch(url, {
            signal: currentAbort.signal,
            headers: { 'Accept': 'application/json' },
            cache: 'no-cache',
            mode: 'cors',
            credentials: 'omit',
          }).then((r) => {
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return r.json();
          }),
          STATS_BASE,
        ).then((parsed) => {
          if (parsed) {
            latestRateCard = parsed;
            if (!isFallbackRateCard(parsed)) latestRateCardFetchedAt = Date.now();
          }
          return latestRateCard;
        }).catch(() => latestRateCard)
      : Promise.resolve(latestRateCard);

    const res = await fetch(OVERVIEW_URL, {
      signal: currentAbort.signal,
      headers: { 'Accept': 'application/json' },
      cache: 'no-store',
      mode: 'cors',
      credentials: 'omit',
    });

    if (res.status === 503) {
      try { await res.json(); } catch { /* ignore */ }
      if (latestData) {
        setStatus('stale', 'Stale');
        showBanner('Coordinator is serving stale rollups. Showing the last good snapshot.');
      } else {
        const [routerStats, liveModels] = await Promise.all([
          routerPromise,
          liveModelsPromise,
          modelStatsPromise,
          rateCardPromise,
        ]);
        if (routerStats) {
          latestData = mergeRouterStats({ network: {} }, routerStats, { liveModels });
          latestFetchedAt = Date.now();
          paintOverview(latestData);
        }
        setStatus('error', 'Warming up');
        showBanner('Stats are warming up on the coordinator. Showing live router telemetry.');
      }
      return;
    }
    if (!res.ok) {
      throw new Error('HTTP ' + res.status);
    }

    const [rawOverview, routerStats, liveModels] = await Promise.all([
      res.json(),
      routerPromise,
      liveModelsPromise,
      modelStatsPromise,
      rateCardPromise,
    ]);
    const data = mergeRouterStats(rawOverview, routerStats, { liveModels });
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
    latestRawRoutability = data;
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
  viewTabs: Array.from(document.querySelectorAll('[data-net-view-tab]')),
  viewPanels: Array.from(document.querySelectorAll('[data-net-view-panel]')),
  countdown: document.querySelector('[data-genesis-countdown]'),
  sprintEyebrow: document.querySelector('[data-genesis-sprint-eyebrow]'),
  sprintSub: document.querySelector('[data-genesis-sprint-sub]'),
  raceEyebrow: document.querySelector('[data-genesis-race-eyebrow]'),
  openFlopClaimBtns: Array.from(document.querySelectorAll('[data-open-flop-claim]')),
  covStrip: document.querySelector('[data-flop-coverage-strip]'),
  covIndexed: document.querySelector('[data-cov-indexed]'),
  covSources: document.querySelector('[data-cov-sources]'),
  covSybil: document.querySelector('[data-cov-sybil]'),
  covSybilNote: document.querySelector('[data-cov-sybil-note]'),
  covEligible: document.querySelector('[data-cov-eligible]'),
  covUnverified: document.querySelector('[data-cov-unverified]'),
  covGn: document.querySelector('[data-cov-gn]'),
  covGnNote: document.querySelector('[data-cov-gn-note]'),
  covCapacity: document.querySelector('[data-cov-capacity]'),
  covCapacityNote: document.querySelector('[data-cov-capacity-note]'),
  covActive: document.querySelector('[data-cov-active]'),
  covActiveNote: document.querySelector('[data-cov-active-note]'),
  covRoutingBadge: document.querySelector('[data-cov-routing-badge]'),
  covMethod: document.querySelector('[data-cov-method]'),
  flopTabCount: document.querySelector('[data-flop-tab-count]'),
  sprintFlopCallout: document.querySelector('[data-sprint-flop-callout]'),
  sprintFlopCount: document.querySelector('[data-sprint-flop-count]'),
  sprintFlopCapacity: document.querySelector('[data-sprint-flop-capacity]'),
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
  modelSelect: document.querySelector('[data-genesis-model-select]'),
  sourcePills: Array.from(document.querySelectorAll('[data-net-source-filter]')),
  myNodeReadout: document.querySelector('[data-genesis-my-node], [data-genesis-mynode-readout]'),
  status: document.querySelector('[data-genesis-status]'),
  tableWrap: document.querySelector('[data-genesis-table-wrap]'),
  tbody: document.querySelector('[data-genesis-tbody]'),
  pagination: document.querySelector('[data-genesis-pagination]'),
  pagePrev: document.querySelector('[data-genesis-page-prev]'),
  pageNext: document.querySelector('[data-genesis-page-next]'),
  pageStatus: document.querySelector('[data-genesis-page-status]'),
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

const flopDirEls = {
  panel: document.querySelector('[data-flop-dir-panel]'),
  podium: document.querySelector('[data-flop-dir-podium]'),
  highlights: document.querySelector('[data-flop-dir-highlights]'),
  sortBtns: Array.from(document.querySelectorAll('[data-flop-dir-sort]')),
  filterBtns: Array.from(document.querySelectorAll('[data-flop-dir-filter]')),
  searchInput: document.querySelector('[data-flop-dir-search]'),
  modelSelect: document.querySelector('[data-flop-dir-model-select]'),
  status: document.querySelector('[data-flop-dir-status]'),
  match: document.querySelector('[data-flop-dir-match]'),
  tableWrap: document.querySelector('[data-flop-dir-table-wrap]'),
  tbody: document.querySelector('[data-flop-dir-tbody]'),
  pagination: document.querySelector('[data-flop-dir-pagination]'),
  pagePrev: document.querySelector('[data-flop-dir-page-prev]'),
  pageNext: document.querySelector('[data-flop-dir-page-next]'),
  pageStatus: document.querySelector('[data-flop-dir-page-status]'),
  empty: document.querySelector('[data-flop-dir-empty]'),
};

let currentGenesisAbort = null;
let lastGenesisFetchAt = 0;
let latestGenesisView = null;
let latestFlopView = null;
let cachedFlopFallbackView = null;
let cachedFlopFallbackAt = 0;
let currentPage = 1;
let selectedGenesisFilter = 'all';
let selectedSourceFilter = 'all';
let selectedModelFilter = 'all';
let selectedGenesisWindow = 'weekly';
let genesisSearchQuery = '';
let cachedModelOptionsKey = '';
let flopDirSort = 'tokens';
let flopDirFilter = 'all';
let flopDirModel = 'all';
let flopDirQuery = '';
let flopDirPage = 1;
let cachedFlopModelOptionsKey = '';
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
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function shortModelName(modelId) {
  if (!modelId) return '';
  const parts = String(modelId).split('/');
  const leaf = parts[parts.length - 1] || modelId;
  return leaf.length > 26 ? leaf.slice(0, 24) + '…' : leaf;
}

function cleanModelLabel(modelId) {
  if (!modelId) return '';
  const parts = String(modelId).split('/');
  let leaf = (parts[parts.length - 1] || modelId).trim();
  leaf = leaf
    .replace(/-(instruct|chat|uncensored|abliterated|oq4e|mtp|[3468]bit|fp8|fp16|bf16|q4_k_m|1017)(?=$|[-_.])/gi, '')
    .replace(/-(instruct|chat|uncensored|abliterated|oq4e|mtp|[3468]bit|fp8|fp16|bf16|q4_k_m|1017).*$/i, '')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  leaf = leaf
    .replace(/\bqwen(\d*)/gi, (_, d) => `Qwen${d}`)
    .replace(/\bdeepseek\b/gi, 'DeepSeek')
    .replace(/\bllama\b/gi, 'Llama')
    .replace(/\b(\d+)b\b/gi, (_, n) => `${n}B`)
    .replace(/\bv(\d+(?:\.\d+)?)\b/gi, (_, v) => `V${v}`)
    .replace(/\ba(\d+)b\b/gi, (_, n) => `A${n}B`);
  return leaf.length > 28 ? leaf.slice(0, 26) + '…' : leaf;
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

function formatNodeTokRate(node) {
  const base = formatTokRate(node?.liveTokS);
  if (base === '—') return base;
  return node?.speedEstimated ? `~${base}` : base;
}

function renderShareActionsHtml(node, rank, sprint, { compact = false } = {}) {
  const xUrl = buildShareToXUrl(node, rank, sprint);
  if (compact) {
    return `<div class="net-share-actions">
      <a href="${escHtml(xUrl)}" target="_blank" rel="noopener noreferrer" class="net-share-x-btn" title="Share rank on X">Share</a>
    </div>`;
  }
  return `<div class="net-share-actions">
    <a href="${escHtml(xUrl)}" target="_blank" rel="noopener noreferrer" class="net-share-x-btn" title="Share rank on X">Share on X</a>
    <button type="button" class="net-share-rig-btn" data-share-handle="${escHtml(node.handle)}" data-share-rank="${escHtml(rank)}" title="Download Rig Card PNG">Rig PNG</button>
  </div>`;
}

function matchesGenesisSearch(node, query) {
  if (!String(query || '').trim()) return false;
  return matchesNetworkSearch(node, query);
}

const SOURCE_LABELS = {
  firstset: 'Firstset',
  directory: 'Directory',
  flopmesh_miners: 'FLOPMesh',
  flopmesh_network_map: 'FLOPMesh map',
};

function paintSprintFlopCallout(flopView, genesisView) {
  const cov = deriveFlopCoverage(flopView, genesisView);
  const stats = flopView && flopView.status === 'success'
    ? computeFlopDirectoryStats(flopView.miners)
    : null;
  const eligibleCount = cov.eligibleCount || stats?.totalMiners || 0;
  const capLabel = stats ? formatAggregateCapacity(stats.totalCapGflops) : '—';

  if (genesisEls.sprintFlopCount) {
    genesisEls.sprintFlopCount.textContent = eligibleCount > 0 ? nfmt(eligibleCount) : '—';
  }
  if (genesisEls.sprintFlopCapacity) {
    genesisEls.sprintFlopCapacity.textContent = capLabel;
  }
  if (genesisEls.flopTabCount) {
    if (eligibleCount > 0) {
      genesisEls.flopTabCount.textContent = formatCompactCount(eligibleCount);
      genesisEls.flopTabCount.hidden = false;
    } else {
      genesisEls.flopTabCount.hidden = true;
    }
  }
}

function paintFlopCoverage(flopView, genesisView) {
  paintSprintFlopCallout(flopView, genesisView);
  if (!genesisEls.covStrip) return;
  const cov = deriveFlopCoverage(flopView, genesisView);
  const stats = flopView && flopView.status === 'success'
    ? computeFlopDirectoryStats(flopView.miners)
    : null;

  if (!cov.available) {
    if (genesisEls.covIndexed) genesisEls.covIndexed.textContent = '—';
    if (genesisEls.covSources) genesisEls.covSources.textContent = 'FLOPMesh + Firstset';
    if (genesisEls.covSybil) genesisEls.covSybil.textContent = '—';
    if (genesisEls.covSybilNote) {
      genesisEls.covSybilNote.textContent = 'Duplicate clusters excluded';
    }
    if (genesisEls.covEligible) genesisEls.covEligible.textContent = '—';
    if (genesisEls.covUnverified) genesisEls.covUnverified.textContent = 'Verified and ranked';
    if (genesisEls.covGn) genesisEls.covGn.textContent = '—';
    if (genesisEls.covCapacity) genesisEls.covCapacity.textContent = '—';
    if (genesisEls.covActive) genesisEls.covActive.textContent = '—';
    if (genesisEls.covActiveNote) genesisEls.covActiveNote.textContent = 'Routed via Malibu';
    if (genesisEls.covMethod) genesisEls.covMethod.textContent = 'Unavailable';
    return;
  }

  if (genesisEls.covIndexed) genesisEls.covIndexed.textContent = nfmt(cov.totalIndexed);
  if (genesisEls.covSources) {
    if (cov.minerSources.length > 0) {
      const parts = cov.minerSources.map((s) => {
        const label = SOURCE_LABELS[s.name] || s.name;
        const suffix = s.fallback ? ' (fallback)' : (s.ok ? '' : ' (offline)');
        return `${label}: ${nfmt(s.count)}${suffix}`;
      });
      genesisEls.covSources.textContent = parts.join(' · ');
    } else {
      genesisEls.covSources.textContent = 'FLOPMesh + Firstset';
    }
  }

  if (genesisEls.covEligible) genesisEls.covEligible.textContent = nfmt(cov.eligibleCount);
  if (genesisEls.covSybil) genesisEls.covSybil.textContent = nfmt(cov.sybilFiltered);
  if (genesisEls.covSybilNote) {
    const sybilText = cov.sybilMapOperatorsExcluded > 0
      ? `${nfmt(cov.sybilFiltered)} Sybil filtered (${nfmt(cov.sybilMapOperatorsExcluded)} mapped)`
      : `${nfmt(cov.sybilFiltered)} Sybil filtered`;
    genesisEls.covSybilNote.textContent = cov.externalUnverifiedCount > 0
      ? `${sybilText} · ${nfmt(cov.externalUnverifiedCount)} ext. offers`
      : sybilText;
  }
  if (genesisEls.covUnverified) {
    genesisEls.covUnverified.textContent = cov.externalUnverifiedCount > 0
      ? `Incl. ${nfmt(cov.externalUnverifiedCount)} external offers`
      : 'Verified and ranked';
  }

  if (genesisEls.covGn) {
    genesisEls.covGn.textContent = stats ? formatFlopTokens(stats.totalEstimatedTokens) : '—';
    if (stats && stats.totalSettledGn > 0) {
      genesisEls.covGn.setAttribute('title', `Derived from ${formatGn(stats.totalSettledGn)} verified on-chain`);
    } else {
      genesisEls.covGn.removeAttribute('title');
    }
  }
  if (genesisEls.covGnNote) {
    genesisEls.covGnNote.textContent = stats && stats.totalSessions > 0
      ? `${formatCompactCount(stats.totalSessions)} verified jobs`
      : 'Verified jobs';
  }
  if (genesisEls.covCapacity) {
    genesisEls.covCapacity.textContent = stats ? formatTflopsClean(stats.totalCapGflops) : '—';
  }

  if (genesisEls.covActive) genesisEls.covActive.textContent = nfmt(cov.activeBridgeCount);
  if (genesisEls.covActiveNote) {
    genesisEls.covActiveNote.textContent = cov.claimedMiners > 0
      ? `${nfmt(cov.claimedMiners)} claimed · routed via Malibu`
      : 'Routed via Malibu';
  }

  if (genesisEls.covMethod) {
    genesisEls.covMethod.textContent = cov.methodologyVersion || 'flop-pioneer-v2';
  }
}

function paintSprintHeader(sprint) {
  if (!sprint) return;
  const dateRange = formatSprintDateRange(sprint.startsAt, sprint.endsAt);
  const prizePool = sprint.prizePoolUsdc ?? 250;
  const prizes = Array.isArray(sprint.prizesUsdc) && sprint.prizesUsdc.length >= 3
    ? sprint.prizesUsdc
    : [125, 75, 50];

  if (genesisEls.sprintEyebrow) {
    if (sprint.rolledFallback) {
      genesisEls.sprintEyebrow.textContent = dateRange
        ? `Season 1 · Estimated rolling window · ${dateRange}`
        : 'Season 1 · Estimated rolling window';
    } else {
      genesisEls.sprintEyebrow.textContent = dateRange
        ? `Season 1 · ${sprint.name} · ${dateRange}`
        : `Season 1 · ${sprint.name}`;
    }
  }
  if (genesisEls.sprintSub) {
    genesisEls.sprintSub.replaceChildren();
    if (sprint.rolledFallback) {
      genesisEls.sprintSub.appendChild(document.createTextNode(
        'Estimated rolling 7-day window anchored from Dec 8 UTC. Prize amounts and exact cutoff times are confirmed when the live sprint payload refreshes.',
      ));
    } else {
      genesisEls.sprintSub.appendChild(document.createTextNode('Top 3 in '));
      const strongName = document.createElement('strong');
      strongName.textContent = sprint.name;
      genesisEls.sprintSub.appendChild(strongName);
      genesisEls.sprintSub.appendChild(document.createTextNode(' split '));
      const strongPool = document.createElement('strong');
      strongPool.textContent = `$${prizePool} Base USDC`;
      genesisEls.sprintSub.appendChild(strongPool);
      genesisEls.sprintSub.appendChild(document.createTextNode(` ($${prizes[0]} / $${prizes[1]} / $${prizes[2]}).`));
    }
  }
  if (genesisEls.raceEyebrow) {
    genesisEls.raceEyebrow.textContent = sprint.rolledFallback
      ? 'Estimated 7-day cumulative race'
      : (dateRange
        ? `${sprint.name} · ${dateRange} cumulative race`
        : `${sprint.name} · 7-day cumulative race`);
  }
  for (const btn of genesisEls.windows) {
    if (btn.dataset.genesisWindow === 'weekly') {
      btn.textContent = sprint.rolledFallback ? 'Current Window (est.)' : sprint.name;
    }
  }
}

function syncModelDropdown(nodes) {
  const select = genesisEls.modelSelect;
  if (!select) return;
  const models = extractAvailableModels(nodes);
  const key = models.map((m) => `${m.value}:${m.count}`).join('|');
  if (key === cachedModelOptionsKey) return;
  cachedModelOptionsKey = key;

  const prevValue = selectedModelFilter;
  const frag = document.createDocumentFragment();
  const allOpt = document.createElement('option');
  allOpt.value = 'all';
  allOpt.textContent = 'All models';
  frag.appendChild(allOpt);
  for (const m of models) {
    const opt = document.createElement('option');
    opt.value = m.value;
    const label = cleanModelLabel(m.value) || m.value;
    opt.textContent = `${label} (${m.count})`;
    frag.appendChild(opt);
  }
  select.replaceChildren(frag);
  if (prevValue !== 'all' && models.some((m) => m.value.toLowerCase() === prevValue.toLowerCase())) {
    const match = models.find((m) => m.value.toLowerCase() === prevValue.toLowerCase());
    select.value = match.value;
    selectedModelFilter = match.value;
  } else {
    select.value = 'all';
    selectedModelFilter = 'all';
  }
}

function updateGenesisCountdown() {
  if (!genesisEls.countdown || !latestGenesisView?.sprint) return;
  const s = latestGenesisView.sprint;
  const prefix = s.rolledFallback ? `${s.name} (est.)` : s.name;
  genesisEls.countdown.textContent = `${prefix} · ${formatSprintCountdown(s.endsAt)}`;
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
  const isGenesis = node.genesisBadge === '2x_genesis' || (node.hardwareClass !== 'flop' && node.multiplier >= 2);
  const headerBadges = [
    'MALIBU SEASON 1 BENCHMARK',
    isGenesis ? (node.genesisSlot > 0 ? `2× GENESIS #${node.genesisSlot}` : '2× GENESIS') : '',
    node.hardwareClass === 'flop' ? (node.claimStatus === 'claimed' ? 'FLOP CLAIMED · 2× ROUTING' : 'FLOP MINER') : '',
  ].filter(Boolean).join(' · ');

  const name = displayNodeName(node) || node.handle;
  const cleanX = sanitizeXHandle(node.xHandle);
  const subParts = [
    cleanX ? `@${cleanX}` : '',
    node.gpuTier,
    node.warmModel ? shortModelName(node.warmModel) : '',
  ].filter(Boolean).join('  ·  ');

  const pts = nodePointsForWindow(node);
  const estTok = node.estimatedTokens > 0 ? node.estimatedTokens : estimateFlopTokens(node.settledGn, node.warmModel, node.gflopsPerToken);
  const volLabel = node.hardwareClass === 'flop' && !(node.tokensTotal > 0) && estTok > 0
    ? ['EST. TOKENS', `~${formatCompactCount(estTok)} tok`]
    : ['SERVED TOKENS', formatCompactCount(node.tokensTotal)];
  const safeSlug = String(name).replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 32) || node.handle;
  renderCanvasRigCard({
    headerBadges,
    titleText: `#${rank}  ${name}`,
    subParts,
    stats: [
      ['POINTS', formatPoints(pts)],
      ['SPEED', formatNodeTokRate(node)],
      volLabel,
      ['STATUS', node.online ? 'ONLINE · LIVE' : (node.lastActiveBucket || 'STANDBY').toUpperCase()],
    ],
    footerText: 'malibu.tech/network/#genesis-leaderboard  ·  Apple Silicon, NVIDIA & FLOP',
    filename: `malibu-rig-${safeSlug}-rank${rank}.png`,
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
      metricFn: (item) => formatNodeTokRate(item),
      subFn: (item) => item.gpuTier,
    },
    {
      title: 'Heaviest Rigs',
      kicker: 'Memory',
      items: highlights.heaviestRigs || [],
      metricFn: (item) => {
        if (!(item.ramGb > 0)) return '—';
        return item.hardwareClass === 'flop' ? `${item.ramGb} GB+` : `${item.ramGb} GB`;
      },
      subFn: (item) => item.gpuTier,
    },
    {
      title: 'Top Volume',
      kicker: 'Tokens',
      items: highlights.topTokens24h || [],
      metricFn: (item) => {
        if (item.tokens24h > 0) return `${formatCompactCount(item.tokens24h)} tok`;
        const estTok = item.estimatedTokens > 0 ? item.estimatedTokens : estimateFlopTokens(item.settledGn, item.warmModel, item.gflopsPerToken);
        return estTok > 0 ? `~${formatCompactCount(estTok)} tok` : '—';
      },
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
          return `<li class="net-highlight-row">
            <span class="net-highlight-pos">#${idx + 1}</span>
            <strong class="net-highlight-name" title="${escHtml(name)}">${escHtml(name)}</strong>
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

function toFlopModalMiner(n) {
  if (!n) return null;
  return {
    ss58Address: n.ss58Address,
    ss58Short: n.ss58Short || shortenSs58(n.ss58Address),
    handle: n.handle,
    displayHandle: n.displayHandle || '',
    xHandle: n.xHandle || '',
    model: n.warmModel || '',
    gpuTier: n.gpuTier || 'FLOP GPU',
    capGflops: n.capGflops || 0,
    ready24h: 1,
    totalPoints: nodePointsForWindow(n),
    claimStatus: n.claimStatus || 'unclaimed',
    activeTier: n.activeTier || '',
  };
}

function renderGenesisRowHtml(n, rank, sprint, isMatched = false, showPrizeBadge = true) {
  const statusDotClass = n.online ? 'is-online' : 'is-offline';
  const isFlop = n.hardwareClass === 'flop';
  const isUnclaimedFlop = isFlop && n.claimStatus !== 'claimed';
  const pts = nodePointsForWindow(n);
  const sprintPrizes = Array.isArray(sprint?.prizesUsdc) && sprint.prizesUsdc.length >= 3
    ? sprint.prizesUsdc
    : [125, 75, 50];
  const prizeBadge = showPrizeBadge && selectedGenesisWindow === 'weekly' && !sprint?.rolledFallback && rank <= sprintPrizes.length && (n.online || pts > 0)
    ? `<span class="net-rank-prize">$${sprintPrizes[rank - 1]}</span>`
    : '';
  const deltaHtml = renderRankDeltaHtml(n.rankDelta24h);
  const name = displayNodeName(n);
  const xLinkHtml = renderXHandleLinkHtml(n.xHandle);

  let statusPillHtml = '';
  if (n.genesisBadge === '2x_genesis') {
    statusPillHtml = `<span class="net-genesis-badge" title="${n.genesisSlot > 0 ? `Permanent Genesis Slot #${n.genesisSlot}` : '2× Genesis Weight'}">2×</span>`;
  } else if (isFlop) {
    statusPillHtml = isUnclaimedFlop
      ? '<span class="net-claim-pill is-unclaimed">Unclaimed</span>'
      : '<span class="net-claim-pill is-claimed">Claimed</span>';
    if (n.externalUnverified) {
      statusPillHtml += '<span class="net-unverified-pill" title="FLOPMesh-only signed offer shown with neutral 0.80 defaults and 0 passive ledger points.">External offer</span>';
    }
  }

  const nameHtml = isFlop && n.ss58Address
    ? `<button type="button" class="net-genesis-handle net-flop-handle-copy" data-flop-copy-ss58="${escHtml(n.ss58Address)}" title="Click to copy full SS58: ${escHtml(n.ss58Address)}">${escHtml(name)}</button>`
    : `<span class="net-genesis-handle">${escHtml(name)}</span>`;

  const ss58Short = n.ss58Short || shortenSs58(n.ss58Address);
  const offlineSuffix = n.online ? '' : ` · ${escHtml(n.lastActiveBucket || 'offline')}`;
  let metaSubHtml = '';
  if (isFlop) {
    const hasCustomName = Boolean(n.displayHandle && n.displayHandle !== ss58Short);
    metaSubHtml = `FLOP${hasCustomName && ss58Short ? ` · ${escHtml(ss58Short)}` : ''}${offlineSuffix}`;
  } else {
    const originLabel = n.genesisSlot > 0 ? `Genesis #${n.genesisSlot}` : 'Malibu';
    metaSubHtml = `${escHtml(originLabel)}${offlineSuffix}`;
  }

  const hwDotClass = isFlop ? 'is-flop' : (n.hardwareClass === 'nvidia' ? 'is-nvidia' : 'is-apple');
  const cleanModel = cleanModelLabel(n.warmModel);
  const modelHtml = cleanModel
    ? `<div class="net-genesis-meta-sub" title="${escHtml(n.warmModel)}">${escHtml(cleanModel)}</div>`
    : '';

  const speedDisplay = formatNodeTokRate(n);
  const speedTitle = n.speedEstimated ? ' title="Calibrated from FLOP benchmark"' : '';
  let volumeSub = '—';
  let volumeTitle = '';
  if (n.tokensTotal > 0) {
    volumeSub = `${formatCompactCount(n.tokensTotal)} tok`;
    if (n.tokens24h > 0) {
      volumeTitle = ` title="24h routed: ${formatCompactCount(n.tokens24h)} tok"`;
    }
  } else if (isFlop && n.settledGn > 0) {
    const estTok = n.estimatedTokens > 0 ? n.estimatedTokens : estimateFlopTokens(n.settledGn, n.warmModel, n.gflopsPerToken);
    volumeSub = estTok > 0 ? `~${formatCompactCount(estTok)} tok` : '—';
    const settledNote = n.requestsTotal > 0 ? ` across ${n.requestsTotal.toLocaleString('en-US')} settled` : '';
    volumeTitle = ` title="Estimated from ${formatCompactCount(n.settledGn)} settled FLOP GN${settledNote}"`;
  } else if (isFlop && n.requestsTotal > 0) {
    volumeSub = `${n.requestsTotal.toLocaleString('en-US')} settled`;
  }

  const refHtml = n.referralBonusPoints > 0
    ? `<div class="net-genesis-ref-sub">+${escHtml(formatPoints(n.referralBonusPoints))} ref</div>`
    : '';

  const rowActionHtml = isUnclaimedFlop && n.ss58Address
    ? `<button type="button" class="net-row-claim-btn" data-flop-claim-addr="${escHtml(n.ss58Address)}" data-flop-claim-rank="${escHtml(rank)}">Claim</button>`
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
        ${nameHtml}
        ${xLinkHtml}
        ${statusPillHtml}
      </div>
      <div class="net-genesis-meta-sub">${metaSubHtml}</div>
    </td>
    <td>
      <div class="net-genesis-hw-cell">
        <span class="net-hw-dot ${hwDotClass}" aria-hidden="true" title="${escHtml(hardwareClassLabel(n.hardwareClass))}"></span>
        <span>${escHtml(n.gpuTier)}</span>
      </div>
      ${modelHtml}
    </td>
    <td>
      <div class="net-mono"${speedTitle}>${escHtml(speedDisplay)}</div>
      <div class="net-genesis-meta-sub"${volumeTitle}>${escHtml(volumeSub)}</div>
    </td>
    <td class="num">
      <div class="net-genesis-pts-col">
        <div class="net-genesis-pts">${escHtml(formatPoints(pts))}</div>
        ${refHtml}
        ${rowActionHtml}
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
      genesisEls.empty.textContent = 'Season 1 Leaderboard feed could not be reached. Please refresh shortly.';
    }
    return;
  }

  genesisEls.panel.dataset.state = view.freshness === 'stale' ? 'stale' : 'live';
  paintSprintHeader(view.sprint);
  updateGenesisCountdown();
  paintFlopCoverage(latestFlopView, view);

  const sprintNodes = filterSprintParticipants(view.nodes);
  syncModelDropdown(sprintNodes);

  const sum = view.summary || {};
  const slotsText = `${sum.genesisSlotsClaimed ?? 0} / ${sum.genesisSlotsTotal ?? 100}`;
  for (const slotEl of genesisEls.slots) {
    slotEl.textContent = slotsText;
  }
  const onlineNodes = sprintNodes.filter((n) => n.online);
  const onlineApple = onlineNodes.filter((n) => n.hardwareClass === 'apple_silicon').length;
  const onlineNvidia = onlineNodes.filter((n) => n.hardwareClass === 'nvidia').length;
  const onlineFlop = onlineNodes.filter((n) => n.hardwareClass === 'flop').length;
  const onlineTotal = onlineNodes.length;

  if (genesisEls.online) {
    genesisEls.online.textContent = nfmt(sprintNodes.length > 0 ? onlineTotal : (sum.nodesOnline ?? 0));
  }
  if (genesisEls.split) {
    if (sprintNodes.length > 0) {
      const splitParts = [];
      if (onlineApple > 0) splitParts.push(`${nfmt(onlineApple)} Apple`);
      if (onlineNvidia > 0) splitParts.push(`${nfmt(onlineNvidia)} NVIDIA`);
      if (onlineFlop > 0) splitParts.push(`${nfmt(onlineFlop)} FLOP`);
      genesisEls.split.textContent = splitParts.length ? `(${splitParts.join(' · ')})` : '';
    } else {
      genesisEls.split.textContent = `(${sum.appleNodes ?? 0} Apple · ${sum.nvidiaNodes ?? 0} NVIDIA)`;
    }
  }
  if (genesisEls.tokens) genesisEls.tokens.textContent = formatCompactCount(sum.tokensTotal ?? 0);
  if (genesisEls.tokens24h) genesisEls.tokens24h.textContent = formatCompactCount(sum.tokens24h ?? 0);
  if (genesisEls.prizePool) genesisEls.prizePool.textContent = `$${view.sprint?.prizePoolUsdc ?? 250} USDC`;
  if (genesisEls.pointsSub) genesisEls.pointsSub.textContent = `Season 1 points: ${formatPoints(sum.totalGenesisPoints ?? 0)}`;

  const showUsdc = shouldShowUsdcBucket(sum.usdcEarnedBucket, sum.usdcEarnedTotal);
  if (genesisEls.usdcCard) genesisEls.usdcCard.hidden = !showUsdc;
  if (genesisEls.usdc) {
    genesisEls.usdc.textContent = showUsdc ? (sum.usdcEarnedBucket || formatUSDC(sum.usdcEarnedTotal)) : '—';
  }

  const sortByWindow = (a, b) => {
    const pa = nodePointsForWindow(a);
    const pb = nodePointsForWindow(b);
    if (pb !== pa) return pb - pa;
    if (b.online !== a.online) return Number(b.online) - Number(a.online);
    return b.tokensTotal - a.tokensTotal || (b.settledGn || 0) - (a.settledGn || 0);
  };

  const allRanked = filterGenesisNodes(sprintNodes, selectedGenesisFilter).slice().sort(sortByWindow);
  let ranked = filterNetworkRows(allRanked, {
    source: selectedSourceFilter,
    model: selectedModelFilter,
    query: genesisSearchQuery,
  });
  if (selectedGenesisFilter !== 'speed') {
    ranked = ranked.slice().sort(sortByWindow);
  }

  const sprintPrizes = Array.isArray(view.sprint?.prizesUsdc) && view.sprint.prizesUsdc.length >= 3
    ? view.sprint.prizesUsdc
    : [125, 75, 50];

  let matchedHandle = null;
  if (genesisEls.myNodeReadout) {
    const q = genesisSearchQuery.trim();
    if (!q) {
      genesisEls.myNodeReadout.hidden = true;
      genesisEls.myNodeReadout.innerHTML = '';
    } else {
      genesisEls.myNodeReadout.hidden = false;
      const globalIdx = allRanked.findIndex((n) => matchesGenesisSearch(n, q));
      if (globalIdx === -1) {
        const dirMiners = Array.isArray(latestFlopView?.miners) ? latestFlopView.miners : [];
        const dirMatches = filterFlopDirectoryMiners(dirMiners, { query: q });
        if (dirMatches.length > 0) {
          const hit = dirMatches[0];
          const hitTok = resolveFlopEstimatedTokens(hit);
          const hitMetrics = [
            hitTok > 0 ? `${formatFlopTokens(hitTok)} est.` : '',
            hit.capGflops > 0 ? formatTflopsClean(hit.capGflops) : '',
          ].filter(Boolean).join(' · ');
          const claimBtn = hit.claimStatus !== 'claimed' && hit.ss58Address
            ? `<button type="button" class="net-row-claim-btn" data-flop-claim-addr="${escHtml(hit.ss58Address)}" data-flop-claim-rank="${escHtml(hit.rank || 1)}">Claim for 5× pts →</button>`
            : '';
          const moreNote = dirMatches.length > 1 ? ` (+${dirMatches.length - 1} more)` : '';
          genesisEls.myNodeReadout.innerHTML = `<span>Found in FLOP Network Directory: <strong>${escHtml(displayFlopMinerName(hit))}</strong>${moreNote}${hitMetrics ? ` · ${escHtml(hitMetrics)}` : ''}</span> <button type="button" class="net-btn-secondary net-btn-secondary--pill net-inline-switch-btn" data-switch-net-tab="flop" data-flop-jump-query="${escHtml(q)}">View in FLOP Directory →</button> ${claimBtn}`;
        } else {
          genesisEls.myNodeReadout.textContent = `No active sprint competitor matching "${genesisSearchQuery}".`;
        }
      } else {
        const mine = allRanked[globalIdx];
        matchedHandle = mine.handle;
        const myRank = globalIdx + 1;
        const myPts = nodePointsForWindow(mine);
        const sprintLabel = view.sprint?.name || 'current sprint';
        let gapCopy = '';
        if (myRank <= sprintPrizes.length && !view.sprint?.rolledFallback) {
          const prizeAmt = sprintPrizes[myRank - 1];
          gapCopy = mine.hardwareClass === 'flop' && mine.claimStatus !== 'claimed'
            ? `In prize zone ($${prizeAmt} USDC). Claim to unlock payout.`
            : `In ${sprintLabel} prize zone ($${prizeAmt} Base USDC)`;
        } else if (myRank <= sprintPrizes.length && view.sprint?.rolledFallback) {
          gapCopy = `Ranked top ${sprintPrizes.length} overall (waiting for live sprint sync)`;
        } else if (allRanked[sprintPrizes.length - 1]) {
          const cutoffPrize = sprintPrizes[sprintPrizes.length - 1];
          const diff = Math.max(0, nodePointsForWindow(allRanked[sprintPrizes.length - 1]) - myPts);
          gapCopy = `${formatPoints(diff)} pts behind #${sprintPrizes.length} ($${cutoffPrize} USDC)`;
        }
        const claimAction = mine.hardwareClass === 'flop' && mine.claimStatus !== 'claimed' && mine.ss58Address
          ? `<button type="button" class="net-row-claim-btn" data-flop-claim-addr="${escHtml(mine.ss58Address)}" data-flop-claim-rank="${escHtml(myRank)}">Claim 5× pts →</button>`
          : '';
        genesisEls.myNodeReadout.innerHTML = `<strong>#${myRank} ${escHtml(displayNodeName(mine))}</strong> · ${escHtml(formatPoints(myPts))} pts · ${escHtml(gapCopy)} ${claimAction}`;
      }
    }
  }

  // Render Top-3 Podium
  const isFilteredView = selectedSourceFilter !== 'all' || selectedModelFilter !== 'all' || Boolean(genesisSearchQuery.trim());
  if (genesisEls.podium) {
    const podiumNodes = ranked.slice(0, 3);
    if (podiumNodes.length > 0) {
      genesisEls.podium.hidden = false;
      const prizes = sprintPrizes;
      const tiers = ['gold', 'silver', 'bronze'];
      genesisEls.podium.innerHTML = podiumNodes.map((n, i) => {
        const rank = i + 1;
        const pts = nodePointsForWindow(n);
        const isFlop = n.hardwareClass === 'flop';
        const isUnclaimedFlop = isFlop && n.claimStatus !== 'claimed';
        const prizeTag = selectedGenesisWindow === 'weekly' && !isFilteredView && !view.sprint?.rolledFallback && prizes[i]
          ? `<span class="net-podium-prize">$${prizes[i]} USDC</span>`
          : `<span class="net-podium-prize">#${rank}</span>`;
        const dotClass = n.online ? 'is-online' : 'is-offline';
        const deltaHtml = renderRankDeltaHtml(n.rankDelta24h);
        const xLinkHtml = renderXHandleLinkHtml(n.xHandle);
        const badgeHtml = n.genesisBadge === '2x_genesis'
          ? '<span class="net-genesis-badge">2×</span>'
          : (isFlop
            ? (isUnclaimedFlop
              ? '<span class="net-claim-pill is-unclaimed">Unclaimed</span>'
              : '<span class="net-claim-pill is-claimed">Claimed</span>')
            : '');
        const estTok = n.estimatedTokens > 0 ? n.estimatedTokens : estimateFlopTokens(n.settledGn, n.warmModel, n.gflopsPerToken);
        const tokStat = n.tokensTotal > 0
          ? `${formatCompactCount(n.tokensTotal)} tok`
          : (n.tokens24h > 0
            ? `${formatCompactCount(n.tokens24h)} tok`
            : (estTok > 0 ? `~${formatCompactCount(estTok)} tok` : ''));
        const hwLine = [n.gpuTier, cleanModelLabel(n.warmModel)].filter(Boolean).join(' · ');
        const speedStat = formatNodeTokRate(n);
        const subMetricParts = [
          speedStat !== '—' ? speedStat : '',
          tokStat,
        ].filter(Boolean);
        const actionHtml = isUnclaimedFlop && n.ss58Address
          ? `<button type="button" class="net-row-claim-btn" data-flop-claim-addr="${escHtml(n.ss58Address)}" data-flop-claim-rank="${escHtml(rank)}">Claim prize →</button>`
          : `<a href="${escHtml(buildShareToXUrl(n, rank, view.sprint))}" target="_blank" rel="noopener noreferrer" class="net-podium-share">Share ↗</a>`;
        return `<article class="net-podium-card net-podium-${tiers[i]}">
          <div class="net-podium-top">
            <span class="net-podium-rank">#${rank} ${deltaHtml}</span>
            ${prizeTag}
          </div>
          <div class="net-podium-identity">
            <div class="net-podium-handle">
              <span class="net-genesis-dot ${dotClass}" aria-hidden="true"></span>
              <strong>${escHtml(displayNodeName(n))}</strong>
              ${xLinkHtml}
              ${badgeHtml}
            </div>
            <div class="net-podium-hw">${escHtml(hwLine)}</div>
          </div>
          <div class="net-podium-score-block">
            <div class="net-podium-pts">${escHtml(formatPoints(pts))} <span>pts</span></div>
            ${subMetricParts.length ? `<div class="net-podium-submetrics">${escHtml(subMetricParts.join(' · '))}</div>` : ''}
          </div>
          <div class="net-podium-foot">
            ${actionHtml}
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
    genesisEls.status.textContent = `${ranked.length.toLocaleString('en-US')} matching`;
  }

  if (!ranked.length) {
    if (genesisEls.tableWrap) genesisEls.tableWrap.hidden = true;
    if (genesisEls.pagination) genesisEls.pagination.hidden = true;
    if (genesisEls.standbyWrap) genesisEls.standbyWrap.hidden = true;
    if (genesisEls.empty) {
      genesisEls.empty.hidden = false;
      genesisEls.empty.textContent = view.nodes.length === 0
        ? 'No verified nodes registered yet. Join in 2 lines below.'
        : 'No nodes or FLOP miners match this filter.';
    }
    return;
  }

  if (genesisEls.empty) genesisEls.empty.hidden = true;
  if (genesisEls.tableWrap) genesisEls.tableWrap.hidden = activeRows.length === 0;

  const isSearching = Boolean(genesisSearchQuery.trim());
  const startIdx = (!isSearching && activeRows.length > 3) ? 3 : 0;
  const tablePool = activeRows.slice(startIdx);
  const pageData = paginateRows(tablePool, { page: currentPage, pageSize: PAGE_SIZE });
  currentPage = pageData.page;

  if (genesisEls.tbody) {
    genesisEls.tbody.innerHTML = pageData.items
      .map((n, i) => renderGenesisRowHtml(n, startIdx + pageData.startIndex + i + 1, view.sprint, matchedHandle === n.handle, !isFilteredView))
      .join('');
  }
  if (genesisEls.pagination) {
    if (pageData.totalItems > 0 && pageData.totalPages > 1) {
      genesisEls.pagination.hidden = false;
      if (genesisEls.pagePrev) genesisEls.pagePrev.disabled = !pageData.hasPrev;
      if (genesisEls.pageNext) genesisEls.pageNext.disabled = !pageData.hasNext;
      if (genesisEls.pageStatus) {
        const rangeStart = pageData.startIndex + 1;
        const rangeEnd = pageData.endIndex;
        const rankStart = startIdx + pageData.startIndex + 1;
        const rankEnd = startIdx + pageData.endIndex;
        genesisEls.pageStatus.textContent = startIdx > 0
          ? `Page ${pageData.page} of ${pageData.totalPages} · Rows ${rangeStart.toLocaleString('en-US')}–${rangeEnd.toLocaleString('en-US')} of ${pageData.totalItems.toLocaleString('en-US')} (#${rankStart.toLocaleString('en-US')}–#${rankEnd.toLocaleString('en-US')}, podium above)`
          : `Page ${pageData.page} of ${pageData.totalPages} · Showing #${rankStart.toLocaleString('en-US')}–#${rankEnd.toLocaleString('en-US')} of ${pageData.totalItems.toLocaleString('en-US')}`;
      }
    } else {
      genesisEls.pagination.hidden = true;
    }
  }
  if (genesisEls.standbyWrap && genesisEls.standbyToggle && genesisEls.standbyTbody) {
    if (standbyRows.length > 0) {
      genesisEls.standbyWrap.hidden = false;
      const expanded = genesisEls.standbyToggle.getAttribute('aria-expanded') === 'true';
      const visibleStandby = standbyRows.slice(0, PAGE_SIZE);
      const isCapped = standbyRows.length > PAGE_SIZE;
      genesisEls.standbyToggle.textContent = expanded
        ? (isCapped
          ? `Hide offline standby nodes (showing first ${PAGE_SIZE} of ${standbyRows.length.toLocaleString('en-US')}; search to find others)`
          : `Hide ${standbyRows.length.toLocaleString('en-US')} offline standby nodes`)
        : (isCapped
          ? `Show offline standby nodes (first ${PAGE_SIZE} of ${standbyRows.length.toLocaleString('en-US')})`
          : `Show ${standbyRows.length.toLocaleString('en-US')} offline standby nodes`);
      genesisEls.standbyTbody.innerHTML = visibleStandby
        .map((n, i) => renderGenesisRowHtml(n, activeRows.length + i + 1, view.sprint, matchedHandle === n.handle, !isFilteredView))
        .join('');
    } else {
      genesisEls.standbyWrap.hidden = true;
    }
  }
}

async function fetchFlopLeaderboardOnly(signal) {
  try {
    const flopRes = await fetch(FLOP_LEADERBOARD_URL, {
      cache: 'no-store',
      signal,
    });
    if (flopRes.ok) {
      const flopJson = await flopRes.json();
      const flopView = normalizeFlopPayload(flopJson);
      if (flopView) return flopView;
    }
  } catch (flopErr) {
    if (flopErr && flopErr.name === 'AbortError') throw flopErr;
  }
  return null;
}

async function fetchFallbackFlopView(signal, { manual = false, allowCc0Fallback = true } = {}) {
  const primary = await fetchFlopLeaderboardOnly(signal);
  if (primary) return primary;
  if (!allowCc0Fallback) return cachedFlopFallbackView;

  // Fallback 2: read directly from the public CC0 FLOP catalog snapshot (CORS: *)
  // while coordinator deployment rolls out genesis-s1-v4 / flop-leaderboard.
  const now = Date.now();
  if (!manual && cachedFlopFallbackView && (now - cachedFlopFallbackAt) < FLOP_FALLBACK_CACHE_MS) {
    return cachedFlopFallbackView;
  }
  try {
    const cc0Res = await fetch(FLOP_CC0_CATALOG_URL, {
      cache: 'default',
      mode: 'cors',
      credentials: 'omit',
      signal,
    });
    if (cc0Res.ok) {
      const rawSnap = await cc0Res.json();
      const flopView = normalizeFlopCatalogSnapshot(rawSnap);
      if (flopView && flopView.miners.length > 0) {
        cachedFlopFallbackView = flopView;
        cachedFlopFallbackAt = now;
        return flopView;
      }
    }
  } catch (cc0Err) {
    if (cc0Err && cc0Err.name === 'AbortError') throw cc0Err;
  }
  return cachedFlopFallbackView;
}

async function fetchGenesisLeaderboard({ manual = false } = {}) {
  if (!genesisEls.panel && !flopDirEls.panel) return;
  const now = Date.now();
  if (manual && now - lastGenesisFetchAt < MIN_MANUAL_MS) return;
  lastGenesisFetchAt = now;

  if (currentGenesisAbort) currentGenesisAbort.abort();
  currentGenesisAbort = new AbortController();
  const abortSignal = currentGenesisAbort.signal;

  try {
    const flopPromise = fetchFlopLeaderboardOnly(abortSignal).catch(() => null);

    const genesisRes = await fetch(GENESIS_LEADERBOARD_URL, {
      cache: 'no-store',
      signal: abortSignal,
    });
    if (!genesisRes.ok) throw new Error('HTTP ' + genesisRes.status);
    const data = await genesisRes.json();
    if (abortSignal.aborted) return;
    let view = normalizeGenesisPayload(data);
    if (!view) throw new Error('Invalid genesis leaderboard payload');

    const hasFlopInGenesis = view.nodes.some((n) => n.hardwareClass === 'flop');
    if (hasFlopInGenesis) {
      if (latestFlopView) {
        view = mergeUnifiedFlopMiners(view, latestFlopView);
      }
      latestGenesisView = view;
      paintGenesisLeaderboard(latestGenesisView);
      let flopView = await flopPromise;
      if (abortSignal.aborted) return;
      if (!flopView) {
        flopView = await fetchFallbackFlopView(abortSignal, { manual, allowCc0Fallback: true });
      }
      if (abortSignal.aborted) return;
      if (flopView) {
        latestFlopView = flopView;
        latestGenesisView = mergeUnifiedFlopMiners(view, flopView);
        paintGenesisLeaderboard(latestGenesisView);
        paintFlopDirectory(latestFlopView);
      } else {
        paintFlopDirectory(latestFlopView);
      }
      return;
    }

    let flopView = await flopPromise;
    if (abortSignal.aborted) return;
    if (!flopView) {
      flopView = await fetchFallbackFlopView(abortSignal, { manual, allowCc0Fallback: true });
    }
    if (abortSignal.aborted) return;
    if (flopView) {
      latestFlopView = flopView;
      view = mergeUnifiedFlopMiners(view, flopView);
    }

    latestGenesisView = view;
    paintGenesisLeaderboard(latestGenesisView);
    paintFlopDirectory(latestFlopView);
  } catch (err) {
    if (abortSignal.aborted || (err && err.name === 'AbortError')) return;
    console.warn('[network genesis] fetch failed', err);
    latestGenesisView = genesisErrorView(err, latestGenesisView);
    paintGenesisLeaderboard(latestGenesisView);
    if (!latestFlopView) {
      try {
        const fallback = await fetchFallbackFlopView(abortSignal, { manual, allowCc0Fallback: true });
        if (!abortSignal.aborted && fallback) {
          latestFlopView = fallback;
          paintFlopDirectory(latestFlopView);
          paintSprintFlopCallout(latestFlopView, latestGenesisView);
          return;
        }
      } catch {
        // Ignore secondary fallback failure and surface error state below.
      }
    }
    paintFlopDirectory(latestFlopView);
  }
}

function syncFlopModelDropdown(miners) {
  const select = flopDirEls.modelSelect;
  if (!select) return;
  const stats = computeFlopDirectoryStats(miners);
  const models = Object.entries(stats.modelCounts)
    .map(([value, count]) => ({ value, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
  const key = models.map((m) => `${m.value}:${m.count}`).join('|');
  if (key === cachedFlopModelOptionsKey) return;
  cachedFlopModelOptionsKey = key;

  const prevValue = flopDirModel;
  const frag = document.createDocumentFragment();
  const allOpt = document.createElement('option');
  allOpt.value = 'all';
  allOpt.textContent = 'All models';
  frag.appendChild(allOpt);
  for (const m of models) {
    const opt = document.createElement('option');
    opt.value = m.value;
    const label = cleanModelLabel(m.value) || m.value;
    opt.textContent = `${label} (${m.count})`;
    frag.appendChild(opt);
  }
  select.replaceChildren(frag);
  if (prevValue !== 'all' && models.some((m) => m.value.toLowerCase() === prevValue.toLowerCase())) {
    const match = models.find((m) => m.value.toLowerCase() === prevValue.toLowerCase());
    select.value = match.value;
    flopDirModel = match.value;
  } else {
    select.value = 'all';
    flopDirModel = 'all';
  }
}

function paintFlopDirHighlights(miners) {
  const host = flopDirEls.highlights;
  if (!host) return;
  const hl = buildFlopDirectoryHighlights(miners);
  const cards = [
    {
      title: 'Most Tokens Served',
      kicker: 'Tokens',
      items: hl.topTokens,
      metricFn: (m) => formatFlopTokens(resolveFlopEstimatedTokens(m)),
    },
    {
      title: 'Fastest GPU Rigs',
      kicker: 'TFLOPS',
      items: hl.fastestRigs,
      metricFn: (m) => formatTflopsClean(m.capGflops),
    },
    {
      title: 'Most Verified Jobs',
      kicker: 'Jobs',
      items: hl.topSessions,
      metricFn: (m) => `${formatCompactCount(m.settledCount)}`,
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
          return `<li class="net-highlight-row">
            <span class="net-highlight-pos">#${idx + 1}</span>
            <strong class="net-highlight-name" title="${escHtml(name)}">${escHtml(name)}</strong>
            <span class="net-highlight-val">${escHtml(card.metricFn(item))}</span>
          </li>`;
        }).join('')}</ol>`
      : '<div class="net-highlight-empty">No miners indexed yet</div>';

    return `<article class="net-highlight-card">
      <div class="net-highlight-head">
        <h4>${escHtml(card.title)}</h4>
        <span>${escHtml(card.kicker)}</span>
      </div>
      ${rowsHtml}
    </article>`;
  }).join('');
}

function flopStatusPillHtml(m) {
  const isRouted = Boolean(
    m.activeBridge
    || m.activePoints > 0
    || m.activeTier === '5x'
    || m.activeTier === '10x'
    || m.activeTier === '5x_bridge'
    || m.activeTier === '10x_native',
  );
  const routedCount = Number.isFinite(Number(m.routedCount)) && Number(m.routedCount) > 0
    ? Math.round(Number(m.routedCount))
    : 0;
  let html = '';
  if (isRouted) {
    const routedTitle = routedCount > 0
      ? ` title="${escHtml(`Routed via Malibu (${routedCount.toLocaleString('en-US')} verified ${routedCount === 1 ? 'turn' : 'turns'})`)}"`
      : '';
    html += `<span class="net-claim-pill is-claimed"${routedTitle}>Active</span>`;
  } else if (m.claimStatus === 'claimed') {
    html += '<span class="net-claim-pill is-claimed">Claimed</span>';
  } else {
    html += '<span class="net-claim-pill is-unclaimed">Unclaimed</span>';
  }
  if (m.externalUnverified) {
    html += '<span class="net-unverified-pill" title="FLOPMesh-only signed offer shown with neutral 0.80 defaults.">External offer</span>';
  }
  return html;
}

function splitFlopMetric(formatted) {
  const str = String(formatted || '').trim();
  if (!str || str === '—') return { value: '—', unit: '' };
  const idx = str.indexOf(' ');
  if (idx === -1) return { value: str, unit: '' };
  return { value: str.slice(0, idx), unit: str.slice(idx + 1) };
}

function flopPrimaryMetricDisplay(m) {
  const tok = resolveFlopEstimatedTokens(m);
  const tflops = m.capGflops > 0 ? formatTflopsClean(m.capGflops) : '';
  const tokStr = tok > 0 ? formatFlopTokens(tok) : '';
  const uptimeStr = m.ready24h > 0 ? `${formatPct(m.ready24h)} uptime` : '';
  const derivedTitle = m.settledGn > 0 ? `Derived from ${formatGn(m.settledGn)} verified on-chain` : '';

  if (flopDirSort === 'capacity') {
    const { value, unit } = splitFlopMetric(formatTflopsClean(m.capGflops));
    return {
      value,
      unit,
      title: '',
      subMetrics: [tokStr, uptimeStr].filter(Boolean),
    };
  }
  if (flopDirSort === 'sessions') {
    return {
      value: m.settledCount > 0 ? formatCompactCount(m.settledCount) : '—',
      unit: m.settledCount > 0 ? 'jobs' : '',
      title: '',
      subMetrics: [tflops, uptimeStr].filter(Boolean),
    };
  }
  if (flopDirSort === 'uptime') {
    return {
      value: m.ready24h > 0 ? formatPct(m.ready24h) : '—',
      unit: m.ready24h > 0 ? 'uptime' : '',
      title: '',
      subMetrics: [tflops, tokStr].filter(Boolean),
    };
  }
  return {
    value: tok > 0 ? formatFlopTokens(tok, { unit: '' }) : '—',
    unit: tok > 0 ? 'tokens' : '',
    title: derivedTitle,
    subMetrics: [tflops, uptimeStr].filter(Boolean),
  };
}

function renderFlopDirRowHtml(m, rank, isMatched = false) {
  const name = displayFlopMinerName(m);
  const ss58Short = m.ss58Short || shortenSs58(m.ss58Address);
  const hasCustomName = Boolean(m.displayHandle && m.displayHandle !== ss58Short);
  const xLinkHtml = renderXHandleLinkHtml(m.xHandle);
  const statusPills = flopStatusPillHtml(m);
  const dotClass = m.online !== false ? 'is-online' : 'is-offline';

  const nameHtml = m.ss58Address
    ? `<button type="button" class="net-genesis-handle net-flop-handle-copy" data-flop-copy-ss58="${escHtml(m.ss58Address)}" title="Click to copy full SS58: ${escHtml(m.ss58Address)}">${escHtml(name)}</button>`
    : `<span class="net-genesis-handle">${escHtml(name)}</span>`;

  const subParts = [];
  if (hasCustomName && ss58Short) subParts.push(ss58Short);
  if (m.operator) subParts.push(m.operator);
  if (!subParts.length) subParts.push('FLOP miner');

  const cleanModel = cleanModelLabel(m.model) || m.model || 'Unknown model';
  const rigParts = [
    m.capGflops > 0 ? formatTflopsClean(m.capGflops) : '',
    m.estimatedVramGb > 0 ? `${m.estimatedVramGb} GB` : '',
  ].filter(Boolean);
  const rigTitle = m.estimatedVramGb > 0 ? ' title="Estimated VRAM from model and calibrated speed"' : '';

  const relTop = m.ready24h > 0 ? `${formatPct(m.ready24h)} 24h` : '—';
  const relSubParts = [];
  if (m.settleRate > 0) relSubParts.push(`${formatPct(m.settleRate)} settle`);
  if (m.latencyMs > 0) relSubParts.push(`${nfmt(m.latencyMs)} ms`);

  const estTok = resolveFlopEstimatedTokens(m);
  const computeTitle = m.settledGn > 0
    ? ` title="Derived from ${escHtml(formatGn(m.settledGn))} verified on-chain"`
    : '';
  const jobsSub = m.settledCount > 0 ? `${nfmt(m.settledCount)} jobs` : (m.live7d > 0 ? `${formatPct(m.live7d)} 7d live` : '—');

  const claimBtn = m.claimStatus !== 'claimed' && m.ss58Address
    ? `<button type="button" class="net-row-claim-btn" data-flop-claim-addr="${escHtml(m.ss58Address)}" data-flop-claim-rank="${escHtml(rank)}">Claim</button>`
    : '';

  return `<tr data-flop-addr="${escHtml(m.ss58Address || m.handle)}"${isMatched ? ' class="is-matched"' : ''}>
    <td>
      <div class="net-genesis-rank-cell">
        <span class="net-genesis-rank">#${escHtml(rank)}</span>
      </div>
    </td>
    <td>
      <div class="net-genesis-node-cell">
        <span class="net-genesis-dot ${dotClass}" aria-hidden="true"></span>
        ${nameHtml}
        ${xLinkHtml}
        ${statusPills}
      </div>
      <div class="net-genesis-meta-sub">${escHtml(subParts.join(' · '))}</div>
    </td>
    <td>
      <div class="net-genesis-hw-cell">
        <span class="net-hw-dot is-flop" aria-hidden="true" title="FLOP GPU"></span>
        <span title="${escHtml(m.model)}">${escHtml(cleanModel)}</span>
      </div>
      ${rigParts.length ? `<div class="net-genesis-meta-sub"${rigTitle}>${escHtml(rigParts.join(' · '))}</div>` : ''}
    </td>
    <td>
      <div class="net-mono">${escHtml(relTop)}</div>
      <div class="net-genesis-meta-sub">${escHtml(relSubParts.join(' · ') || '—')}</div>
    </td>
    <td class="num">
      <div class="net-genesis-pts-col">
        <div class="net-genesis-pts"${computeTitle}>${escHtml(formatFlopTokens(estTok))}</div>
        <div class="net-genesis-meta-sub">${escHtml(jobsSub)}</div>
        ${claimBtn}
      </div>
    </td>
  </tr>`;
}

function paintFlopDirectory(flopView) {
  if (!flopDirEls.panel) return;
  paintFlopCoverage(flopView, latestGenesisView);

  if (!flopView || flopView.status === 'error') {
    flopDirEls.panel.dataset.state = 'error';
    if (flopDirEls.status) flopDirEls.status.textContent = flopView?.error || 'FLOP directory temporarily unavailable';
    if (flopDirEls.podium) flopDirEls.podium.hidden = true;
    if (flopDirEls.highlights) flopDirEls.highlights.hidden = true;
    if (flopDirEls.tableWrap) flopDirEls.tableWrap.hidden = true;
    if (flopDirEls.pagination) flopDirEls.pagination.hidden = true;
    if (flopDirEls.empty) {
      flopDirEls.empty.hidden = false;
      flopDirEls.empty.textContent = 'FLOP Network Directory feed could not be reached. Please refresh shortly.';
    }
    return;
  }

  flopDirEls.panel.dataset.state = flopView.freshness === 'stale' ? 'stale' : 'live';
  const miners = Array.isArray(flopView.miners) ? flopView.miners : [];
  syncFlopModelDropdown(miners);

  const allSorted = sortFlopDirectoryMiners(miners, flopDirSort);
  const rows = filterFlopDirectoryMiners(allSorted, {
    filter: flopDirFilter,
    model: flopDirModel,
    query: flopDirQuery,
  });

  // Search match banner
  let matchedAddr = null;
  if (flopDirEls.match) {
    const q = flopDirQuery.trim();
    if (!q) {
      flopDirEls.match.hidden = true;
      flopDirEls.match.innerHTML = '';
    } else {
      flopDirEls.match.hidden = false;
      const globalIdx = allSorted.findIndex((m) => filterFlopDirectoryMiners([m], { query: q }).length > 0);
      if (globalIdx === -1) {
        flopDirEls.match.textContent = `No FLOP miner matching "${flopDirQuery}".`;
      } else {
        const hit = allSorted[globalIdx];
        matchedAddr = hit.ss58Address || hit.handle;
        const rank = globalIdx + 1;
        const hitTok = resolveFlopEstimatedTokens(hit);
        const metrics = [
          hitTok > 0 ? formatFlopTokens(hitTok) : '',
          hit.capGflops > 0 ? formatTflopsClean(hit.capGflops) : '',
          hit.settledCount > 0 ? `${nfmt(hit.settledCount)} jobs` : '',
        ].filter(Boolean).join(' · ');
        const claimAction = hit.claimStatus !== 'claimed' && hit.ss58Address
          ? `<button type="button" class="net-row-claim-btn" data-flop-claim-addr="${escHtml(hit.ss58Address)}" data-flop-claim-rank="${escHtml(rank)}">Claim 5× pts →</button>`
          : '';
        flopDirEls.match.innerHTML = `<strong>#${rank} ${escHtml(displayFlopMinerName(hit))}</strong>${metrics ? ` · ${escHtml(metrics)}` : ''} ${claimAction}`;
      }
    }
  }

  // Top-3 Native FLOP Podium (NO sprint prize tags)
  if (flopDirEls.podium) {
    const top3 = rows.slice(0, 3);
    if (top3.length > 0) {
      flopDirEls.podium.hidden = false;
      const tiers = ['gold', 'silver', 'bronze'];
      flopDirEls.podium.innerHTML = top3.map((m, i) => {
        const rank = i + 1;
        const primary = flopPrimaryMetricDisplay(m);
        const dotClass = m.online !== false ? 'is-online' : 'is-offline';
        const hwLine = [cleanModelLabel(m.model) || m.model, m.estimatedVramGb > 0 ? `${m.estimatedVramGb} GB` : ''].filter(Boolean).join(' · ');
        const hwTitle = m.estimatedVramGb > 0 ? ' title="Estimated VRAM from model and calibrated speed"' : '';
        const subMetrics = primary.subMetrics || [];
        const scoreTitle = primary.title ? ` title="${escHtml(primary.title)}"` : '';
        const actionHtml = m.claimStatus !== 'claimed' && m.ss58Address
          ? `<button type="button" class="net-row-claim-btn" data-flop-claim-addr="${escHtml(m.ss58Address)}" data-flop-claim-rank="${escHtml(rank)}">Claim →</button>`
          : `<a href="${escHtml(buildFlopShareToXUrl(m, rank))}" target="_blank" rel="noopener noreferrer" class="net-podium-share">Share ↗</a>`;

        return `<article class="net-podium-card net-podium-${tiers[i]}">
          <div class="net-podium-top">
            <span class="net-podium-rank">#${rank}</span>
            <span class="net-podium-prize">Directory #${rank}</span>
          </div>
          <div class="net-podium-identity">
            <div class="net-podium-handle">
              <span class="net-genesis-dot ${dotClass}" aria-hidden="true"></span>
              <strong>${escHtml(displayFlopMinerName(m))}</strong>
              ${renderXHandleLinkHtml(m.xHandle)}
              ${flopStatusPillHtml(m)}
            </div>
            <div class="net-podium-hw"${hwTitle}>${escHtml(hwLine || 'FLOP GPU')}</div>
          </div>
          <div class="net-podium-score-block">
            <div class="net-podium-pts"${scoreTitle}>${escHtml(primary.value)}${primary.unit ? ` <span>${escHtml(primary.unit)}</span>` : ''}</div>
            ${subMetrics.length ? `<div class="net-podium-submetrics">${escHtml(subMetrics.join(' · '))}</div>` : ''}
          </div>
          <div class="net-podium-foot">
            ${actionHtml}
          </div>
        </article>`;
      }).join('');
    } else {
      flopDirEls.podium.hidden = true;
      flopDirEls.podium.innerHTML = '';
    }
  }

  paintFlopDirHighlights(miners);

  if (flopDirEls.status) {
    flopDirEls.status.textContent = `${rows.length.toLocaleString('en-US')} matching`;
  }

  if (!rows.length) {
    if (flopDirEls.tableWrap) flopDirEls.tableWrap.hidden = true;
    if (flopDirEls.pagination) flopDirEls.pagination.hidden = true;
    if (flopDirEls.empty) {
      flopDirEls.empty.hidden = false;
      flopDirEls.empty.textContent = miners.length === 0
        ? 'No eligible FLOP miners indexed yet.'
        : 'No FLOP miners match this filter.';
    }
    return;
  }

  if (flopDirEls.empty) flopDirEls.empty.hidden = true;
  if (flopDirEls.tableWrap) flopDirEls.tableWrap.hidden = false;

  const isSearching = Boolean(flopDirQuery.trim());
  const startIdx = (!isSearching && rows.length > 3) ? 3 : 0;
  const tablePool = rows.slice(startIdx);
  const pageData = paginateRows(tablePool, { page: flopDirPage, pageSize: PAGE_SIZE });
  flopDirPage = pageData.page;

  if (flopDirEls.tbody) {
    flopDirEls.tbody.innerHTML = pageData.items
      .map((m, i) => renderFlopDirRowHtml(m, startIdx + pageData.startIndex + i + 1, matchedAddr === (m.ss58Address || m.handle)))
      .join('');
  }
  if (flopDirEls.pagination) {
    if (pageData.totalItems > 0 && pageData.totalPages > 1) {
      flopDirEls.pagination.hidden = false;
      if (flopDirEls.pagePrev) flopDirEls.pagePrev.disabled = !pageData.hasPrev;
      if (flopDirEls.pageNext) flopDirEls.pageNext.disabled = !pageData.hasNext;
      if (flopDirEls.pageStatus) {
        const rangeStart = pageData.startIndex + 1;
        const rangeEnd = pageData.endIndex;
        const rankStart = startIdx + pageData.startIndex + 1;
        const rankEnd = startIdx + pageData.endIndex;
        flopDirEls.pageStatus.textContent = startIdx > 0
          ? `Page ${pageData.page} of ${pageData.totalPages} · Rows ${rangeStart.toLocaleString('en-US')}–${rangeEnd.toLocaleString('en-US')} of ${pageData.totalItems.toLocaleString('en-US')} (#${rankStart.toLocaleString('en-US')}–#${rankEnd.toLocaleString('en-US')}, podium above)`
          : `Page ${pageData.page} of ${pageData.totalPages} · Showing #${rankStart.toLocaleString('en-US')}–#${rankEnd.toLocaleString('en-US')} of ${pageData.totalItems.toLocaleString('en-US')}`;
      }
    } else {
      flopDirEls.pagination.hidden = true;
    }
  }
}

function bindFlopDirectoryControls() {
  if (!flopDirEls.panel) return;

  for (const btn of flopDirEls.sortBtns) {
    btn.addEventListener('click', () => {
      flopDirSort = btn.dataset.flopDirSort || 'tokens';
      flopDirPage = 1;
      for (const b of flopDirEls.sortBtns) {
        b.setAttribute('aria-pressed', String(b === btn));
      }
      if (latestFlopView) paintFlopDirectory(latestFlopView);
    });
  }

  for (const btn of flopDirEls.filterBtns) {
    btn.addEventListener('click', () => {
      flopDirFilter = btn.dataset.flopDirFilter || 'all';
      flopDirPage = 1;
      for (const b of flopDirEls.filterBtns) {
        b.setAttribute('aria-pressed', String(b === btn));
      }
      if (latestFlopView) paintFlopDirectory(latestFlopView);
    });
  }

  if (flopDirEls.modelSelect) {
    flopDirEls.modelSelect.addEventListener('change', () => {
      flopDirModel = flopDirEls.modelSelect.value || 'all';
      flopDirPage = 1;
      if (latestFlopView) paintFlopDirectory(latestFlopView);
    });
  }

  if (flopDirEls.searchInput) {
    flopDirEls.searchInput.addEventListener('input', () => {
      flopDirQuery = flopDirEls.searchInput.value || '';
      flopDirPage = 1;
      if (latestFlopView) paintFlopDirectory(latestFlopView);
    });
  }

  if (flopDirEls.pagePrev) {
    flopDirEls.pagePrev.addEventListener('click', () => {
      if (flopDirPage > 1) {
        flopDirPage -= 1;
        if (latestFlopView) {
          paintFlopDirectory(latestFlopView);
          flopDirEls.tableWrap?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }
    });
  }

  if (flopDirEls.pageNext) {
    flopDirEls.pageNext.addEventListener('click', () => {
      flopDirPage += 1;
      if (latestFlopView) {
        paintFlopDirectory(latestFlopView);
        flopDirEls.tableWrap?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  }

  flopDirEls.panel.addEventListener('click', (ev) => {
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
    if (claimBtn) {
      const addr = claimBtn.dataset.flopClaimAddr;
      const rank = Number(claimBtn.dataset.flopClaimRank) || 1;
      const flopMiners = Array.isArray(latestFlopView?.miners) ? latestFlopView.miners : [];
      const foundFlop = flopMiners.find((m) => m.ss58Address === addr);
      if (foundFlop) {
        openClaimModal(normalizeFlopModalMiner(foundFlop), rank);
        return;
      }
      const foundNode = latestGenesisView?.nodes?.find((n) => n.ss58Address === addr);
      if (foundNode) openClaimModal(toFlopModalMiner(foundNode), rank);
      return;
    }

    const optOutBtn = ev.target?.closest ? ev.target.closest('[data-flop-optout-addr]') : null;
    if (optOutBtn) {
      const addr = optOutBtn.dataset.flopOptoutAddr;
      const flopMiners = Array.isArray(latestFlopView?.miners) ? latestFlopView.miners : [];
      const foundFlop = flopMiners.find((m) => m.ss58Address === addr);
      if (foundFlop) {
        openOptOutModal(normalizeFlopModalMiner(foundFlop));
        return;
      }
      const foundNode = latestGenesisView?.nodes?.find((n) => n.ss58Address === addr);
      if (foundNode) openOptOutModal(toFlopModalMiner(foundNode));
    }
  });
}

function bindGenesisControls() {
  selectedGenesisFilter = 'all';

  for (const btn of genesisEls.windows) {
    btn.addEventListener('click', () => {
      selectedGenesisWindow = btn.dataset.genesisWindow || 'weekly';
      currentPage = 1;
      for (const b of genesisEls.windows) {
        b.setAttribute('aria-pressed', String(b === btn));
      }
      if (latestGenesisView) paintGenesisLeaderboard(latestGenesisView);
    });
  }

  for (const pill of genesisEls.sourcePills) {
    pill.addEventListener('click', () => {
      selectedSourceFilter = pill.dataset.netSourceFilter || 'all';
      currentPage = 1;
      for (const p of genesisEls.sourcePills) {
        p.setAttribute('aria-pressed', String(p === pill));
      }
      if (latestGenesisView) paintGenesisLeaderboard(latestGenesisView);
    });
  }

  if (genesisEls.modelSelect) {
    genesisEls.modelSelect.addEventListener('change', () => {
      selectedModelFilter = genesisEls.modelSelect.value || 'all';
      currentPage = 1;
      if (latestGenesisView) paintGenesisLeaderboard(latestGenesisView);
    });
  }

  if (genesisEls.searchInput) {
    genesisEls.searchInput.addEventListener('input', () => {
      genesisSearchQuery = genesisEls.searchInput.value || '';
      currentPage = 1;
      if (latestGenesisView) paintGenesisLeaderboard(latestGenesisView);
    });
  }

  if (genesisEls.pagePrev) {
    genesisEls.pagePrev.addEventListener('click', () => {
      if (currentPage > 1) {
        currentPage -= 1;
        if (latestGenesisView) {
          paintGenesisLeaderboard(latestGenesisView);
          genesisEls.tableWrap?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }
    });
  }

  if (genesisEls.pageNext) {
    genesisEls.pageNext.addEventListener('click', () => {
      currentPage += 1;
      if (latestGenesisView) {
        paintGenesisLeaderboard(latestGenesisView);
        genesisEls.tableWrap?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  }

  for (const btn of genesisEls.openFlopClaimBtns) {
    btn.addEventListener('click', () => openClaimLookupModal());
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
      if (claimBtn) {
        const addr = claimBtn.dataset.flopClaimAddr;
        const rank = Number(claimBtn.dataset.flopClaimRank) || 1;
        const found = latestGenesisView?.nodes?.find((n) => n.ss58Address === addr);
        if (found) {
          openClaimModal(toFlopModalMiner(found), rank);
          return;
        }
        const flopHit = latestFlopView?.miners?.find((m) => m.ss58Address === addr);
        if (flopHit) openClaimModal(normalizeFlopModalMiner(flopHit), rank);
        return;
      }

      const optOutBtn = ev.target?.closest ? ev.target.closest('[data-flop-optout-addr]') : null;
      if (optOutBtn && latestGenesisView) {
        const addr = optOutBtn.dataset.flopOptoutAddr;
        const found = latestGenesisView.nodes.find((n) => n.ss58Address === addr);
        if (found) openOptOutModal(toFlopModalMiner(found));
        return;
      }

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

// ============ UNIFIED FLOP CLAIM & OPT-OUT MODALS ============
const claimModalEls = {
  backdrop: document.querySelector('[data-flop-claim-modal]'),
  lookupStep: document.querySelector('[data-flop-claim-lookup-step]'),
  lookupInput: document.querySelector('[data-flop-claim-lookup-input]'),
  lookupStatus: document.querySelector('[data-flop-claim-lookup-status]'),
  lookupContinue: document.querySelector('[data-flop-claim-lookup-continue]'),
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
  modalOptOutBtn: document.querySelector('[data-flop-modal-optout]'),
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

async function loadClaimChallenge() {
  const { miner } = activeClaimState;
  const apiKey = readConsoleApiKey();
  if (!miner || !apiKey) return;

  activeClaimState.challenge = null;
  if (claimModalEls.web3Btn) claimModalEls.web3Btn.disabled = true;
  if (claimModalEls.submitBtn) claimModalEls.submitBtn.disabled = true;
  if (claimModalEls.copySubkeyBtn) claimModalEls.copySubkeyBtn.disabled = true;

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
    if (claimModalEls.web3Btn) claimModalEls.web3Btn.disabled = false;
    if (claimModalEls.submitBtn) claimModalEls.submitBtn.disabled = false;
    if (claimModalEls.copySubkeyBtn) claimModalEls.copySubkeyBtn.disabled = false;
    setModalStatus(claimModalEls.statusEl, 'Sign the challenge message with your sr25519 key.');
  } catch (err) {
    if (claimModalEls.web3Btn) claimModalEls.web3Btn.disabled = true;
    if (claimModalEls.submitBtn) claimModalEls.submitBtn.disabled = true;
    if (claimModalEls.copySubkeyBtn) claimModalEls.copySubkeyBtn.disabled = true;
    const is404 = err?.status === 404;
    if (claimModalEls.messageEl) {
      claimModalEls.messageEl.textContent = is404
        ? 'Claiming opens as soon as the coordinator upgrade finishes rolling out.'
        : 'Unable to load challenge right now.';
    }
    if (claimModalEls.subkeyEl) {
      claimModalEls.subkeyEl.textContent = is404
        ? 'Waiting for claim challenge endpoint…'
        : 'Challenge unavailable.';
    }
    const msg = is404
      ? 'Your miner points are already tracked live on the leaderboard. Once claiming opens, sign here with sr25519 to unlock 2x routing priority and Base USDC payouts.'
      : (err?.message || 'Failed to request claim challenge.');
    setModalStatus(claimModalEls.statusEl, msg, true);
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

function openClaimLookupModal() {
  if (!claimModalEls.backdrop) return;
  activeClaimState = { miner: null, rank: 1, challenge: null };
  if (claimModalEls.lookupStep) claimModalEls.lookupStep.hidden = false;
  if (claimModalEls.target) claimModalEls.target.hidden = true;
  if (claimModalEls.authGate) claimModalEls.authGate.hidden = true;
  if (claimModalEls.stepSign) claimModalEls.stepSign.hidden = true;
  if (claimModalEls.stepSuccess) claimModalEls.stepSuccess.hidden = true;
  if (claimModalEls.lookupInput) claimModalEls.lookupInput.value = '';
  setModalStatus(claimModalEls.lookupStatus, '');
  setModalStatus(claimModalEls.statusEl, '');
  claimModalEls.backdrop.hidden = false;
  claimModalEls.lookupInput?.focus();
}

function normalizeFlopModalMiner(m) {
  if (!m) return null;
  return {
    ss58Address: m.ss58Address || '',
    ss58Short: m.ss58Short || shortenSs58(m.ss58Address),
    handle: m.handle || '',
    displayHandle: m.displayHandle || '',
    xHandle: m.xHandle || '',
    model: m.model || m.warmModel || '',
    gpuTier: m.gpuTier || 'FLOP GPU',
    capGflops: m.capGflops || 0,
    ready24h: m.ready24h ?? 1,
    totalPoints: m.totalPoints ?? 0,
    claimStatus: m.claimStatus || 'unclaimed',
    activeTier: m.activeTier || '',
  };
}

function submitClaimLookup() {
  const addr = (claimModalEls.lookupInput?.value || '').trim();
  if (!addr || addr.length < 35 || addr.length > 60 || !/^[1-9A-HJ-NP-Za-km-z]+$/.test(addr)) {
    setModalStatus(claimModalEls.lookupStatus, 'Enter a valid SS58 address (35 to 60 Base58 characters). Ownership is verified server-side via sr25519.', true);
    return;
  }
  const nodes = Array.isArray(latestGenesisView?.nodes) ? latestGenesisView.nodes : [];
  const idx = nodes.findIndex((n) => n.ss58Address === addr);
  if (idx !== -1) {
    openClaimModal(toFlopModalMiner(nodes[idx]), idx + 1);
    return;
  }
  const flopMiners = Array.isArray(latestFlopView?.miners) ? latestFlopView.miners : [];
  const flopIdx = flopMiners.findIndex((m) => m.ss58Address === addr);
  if (flopIdx !== -1) {
    openClaimModal(normalizeFlopModalMiner(flopMiners[flopIdx]), flopMiners[flopIdx].rank || flopIdx + 1);
    return;
  }
  setModalStatus(
    claimModalEls.lookupStatus,
    'Address not found in the indexed leaderboard yet. Check for typos or wait for the next index refresh.',
    true,
  );
}

function openClaimModal(miner, rank) {
  if (!claimModalEls.backdrop || !miner) return;
  activeClaimState = { miner, rank: rank || miner.rank || 1, challenge: null };
  if (claimModalEls.lookupStep) claimModalEls.lookupStep.hidden = true;
  if (claimModalEls.target) {
    claimModalEls.target.hidden = false;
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
  if (claimModalEls.lookupStep) claimModalEls.lookupStep.hidden = true;
  if (claimModalEls.target) claimModalEls.target.hidden = false;
  setModalStatus(claimModalEls.lookupStatus, '');
}

async function loadOptOutChallenge() {
  const { miner } = activeOptOutState;
  if (!miner) return;
  activeOptOutState.challenge = null;
  if (optOutModalEls.web3Btn) optOutModalEls.web3Btn.disabled = true;
  if (optOutModalEls.submitBtn) optOutModalEls.submitBtn.disabled = true;
  if (optOutModalEls.copySubkeyBtn) optOutModalEls.copySubkeyBtn.disabled = true;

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
    if (optOutModalEls.web3Btn) optOutModalEls.web3Btn.disabled = false;
    if (optOutModalEls.submitBtn) optOutModalEls.submitBtn.disabled = false;
    if (optOutModalEls.copySubkeyBtn) optOutModalEls.copySubkeyBtn.disabled = false;
    setModalStatus(optOutModalEls.statusEl, 'Sign the message with your miner key to opt out.');
  } catch (err) {
    if (optOutModalEls.web3Btn) optOutModalEls.web3Btn.disabled = true;
    if (optOutModalEls.submitBtn) optOutModalEls.submitBtn.disabled = true;
    if (optOutModalEls.copySubkeyBtn) optOutModalEls.copySubkeyBtn.disabled = true;
    const is404 = err?.status === 404;
    if (optOutModalEls.messageEl) {
      optOutModalEls.messageEl.textContent = is404
        ? 'Opt-out opens once the coordinator upgrade finishes rolling out.'
        : 'Unable to load challenge right now.';
    }
    if (optOutModalEls.subkeyEl) {
      optOutModalEls.subkeyEl.textContent = is404
        ? 'Waiting for opt-out challenge endpoint…'
        : 'Challenge unavailable.';
    }
    const msg = is404
      ? 'sr25519 opt-out unlocks once the coordinator upgrade finishes rolling out.'
      : (err?.message || 'Failed to request opt-out challenge.');
    setModalStatus(optOutModalEls.statusEl, msg, true);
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

function bindFlopModals() {
  claimModalEls.closeBtns.forEach((b) => b.addEventListener('click', closeClaimModal));
  claimModalEls.backdrop?.addEventListener('click', (e) => {
    if (e.target === claimModalEls.backdrop) closeClaimModal();
  });
  claimModalEls.lookupContinue?.addEventListener('click', submitClaimLookup);
  claimModalEls.lookupInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitClaimLookup();
    }
  });
  claimModalEls.recheckAuth?.addEventListener('click', syncClaimModalStep);
  claimModalEls.refreshChallengeBtn?.addEventListener('click', loadClaimChallenge);
  claimModalEls.copySubkeyBtn?.addEventListener('click', () => {
    copyTextSafe(claimModalEls.subkeyEl?.textContent || '', claimModalEls.copySubkeyBtn);
  });
  claimModalEls.modalOptOutBtn?.addEventListener('click', () => {
    const miner = activeClaimState.miner;
    closeClaimModal();
    if (miner) openOptOutModal(miner);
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
      setModalStatus(claimModalEls.statusEl, err?.message || 'Wallet signing failed. Use subkey sign CLI below.', true);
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

      const updatedNode = {
        ...miner,
        displayHandle: displayHandle || miner.displayHandle,
        xHandle: xHandle ? xHandle.replace(/^@+/, '') : miner.xHandle,
        hardwareClass: 'flop',
        gpuTier: miner.gpuTier || 'FLOP GPU',
        claimStatus: 'claimed',
        activeTier: miner.activeTier || '5x',
        liveTokS: 0,
        tokensTotal: 0,
        warmModel: miner.model || '',
        online: true,
      };
      if (claimModalEls.stepSign) claimModalEls.stepSign.hidden = true;
      if (claimModalEls.stepSuccess) claimModalEls.stepSuccess.hidden = false;
      if (claimModalEls.shareXLink) {
        claimModalEls.shareXLink.href = buildShareToXUrl(updatedNode, rank, latestGenesisView?.sprint);
      }
      if (claimModalEls.shareRigBtn) {
        claimModalEls.shareRigBtn.onclick = () => downloadRigCardPng(updatedNode, rank);
      }
      fetchGenesisLeaderboard({ manual: true });
    } catch (err) {
      setModalStatus(claimModalEls.statusEl, err?.message || 'Claim verification failed.', true);
    } finally {
      claimModalEls.submitBtn.disabled = false;
    }
  });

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
      setModalStatus(optOutModalEls.statusEl, err?.message || 'Wallet signing failed. Use subkey sign CLI below.', true);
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
      await fetchGenesisLeaderboard({ manual: true });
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

function bindNetViewTabs() {
  if (!genesisEls.viewTabs.length || !genesisEls.viewPanels.length) return;
  let verifyBooted = false;
  const bootVerifyIfNeeded = () => {
    if (verifyBooted) return;
    verifyBooted = true;
    void import('./verify-page.mjs').catch(() => {});
    void import('./verify-models.mjs').catch(() => {});
    void import('./verify-hop2-page.mjs').catch(() => {});
  };
  const STATS_SECTION_HASHES = ['#daily-volume', '#market-share', '#top-models', '#router-tokens'];
  const normalizeView = (v) => (v === 'stats' || v === 'verify' || v === 'leaderboard' || v === 'flop' ? v : 'flop');
  const setView = (viewName, { updateUrl = true } = {}) => {
    const active = normalizeView(viewName);
    for (const tab of genesisEls.viewTabs) {
      tab.setAttribute('aria-selected', String(!tab.hidden && tab.dataset.netViewTab === active));
    }
    for (const panel of genesisEls.viewPanels) {
      panel.hidden = panel.dataset.netViewPanel !== active;
    }
    if (active === 'verify') bootVerifyIfNeeded();
    if (active === 'flop' && latestFlopView) paintFlopDirectory(latestFlopView);
    if (updateUrl && typeof history !== 'undefined' && history.replaceState) {
      const url = new URL(window.location.href);
      if (active === 'stats' || active === 'verify' || active === 'leaderboard') url.searchParams.set('tab', active);
      else url.searchParams.delete('tab');
      if (active !== 'stats') url.searchParams.delete('metric');
      const currentHash = url.hash.toLowerCase();
      const tabHashes = [
        '#stats', '#rankings', '#daily-volume', '#market-share', '#top-models', '#router-tokens',
        '#verify', '#flop-directory', '#flop', '#genesis-leaderboard', '#join-genesis',
      ];
      const keepSprintHash = active === 'leaderboard' && (currentHash === '#genesis-leaderboard' || currentHash === '#join-genesis');
      const keepStatsSectionHash = active === 'stats' && STATS_SECTION_HASHES.includes(currentHash);
      if (tabHashes.includes(currentHash) && !keepSprintHash && !keepStatsSectionHash) url.hash = '';
      history.replaceState(null, '', url.toString());
    }
  };

  const resolveInitialView = () => resolveNetworkInitialView(window.location.search, window.location.hash);
  const scrollToActiveSectionHash = (behavior = 'auto') => {
    const h = (window.location.hash || '').toLowerCase();
    if (h === '#join-genesis' || h === '#genesis-leaderboard') {
      const target = document.getElementById(h.slice(1));
      if (target && typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({ behavior, block: 'start' });
      }
      return;
    }
    if (STATS_SECTION_HASHES.includes(h)) {
      const targetId = h === '#router-tokens' ? 'top-models' : h.slice(1);
      requestAnimationFrame(() => {
        const target = document.getElementById(targetId);
        if (target && typeof target.scrollIntoView === 'function') {
          target.scrollIntoView({ behavior, block: 'start' });
        }
      });
    }
  };
  setView(resolveInitialView(), { updateUrl: false });
  scrollToActiveSectionHash('auto');

  window.addEventListener('hashchange', () => {
    const next = resolveInitialView();
    setView(next, { updateUrl: false });
    if (next === 'leaderboard' || next === 'stats') scrollToActiveSectionHash('smooth');
  });

  for (const tab of genesisEls.viewTabs) {
    tab.addEventListener('click', () => setView(tab.dataset.netViewTab || 'flop'));
  }

  document.addEventListener('click', (ev) => {
    const switchBtn = ev.target?.closest ? ev.target.closest('[data-switch-net-tab]') : null;
    if (switchBtn) {
      const targetTab = switchBtn.dataset.switchNetTab || 'flop';
      const jumpQuery = switchBtn.dataset.flopJumpQuery;
      if (targetTab === 'flop' && jumpQuery !== undefined) {
        flopDirQuery = jumpQuery;
        flopDirPage = 1;
        if (flopDirEls.searchInput) flopDirEls.searchInput.value = jumpQuery;
      }
      setView(targetTab);
      if (targetTab === 'flop') {
        flopDirEls.panel?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      return;
    }

    const link = ev.target?.closest ? ev.target.closest('a[href^="#"]') : null;
    if (!link) return;
    const hash = (link.getAttribute('href') || '').toLowerCase();
    if (hash === '#genesis-leaderboard' || hash === '#join-genesis') {
      setView('leaderboard', { updateUrl: false });
    } else if (hash === '#flop-directory' || hash === '#flop') {
      setView('flop', { updateUrl: false });
    } else if (hash === '#stats' || hash === '#rankings' || STATS_SECTION_HASHES.includes(hash)) {
      setView('stats', { updateUrl: false });
      if (STATS_SECTION_HASHES.includes(hash)) {
        const targetId = hash === '#router-tokens' ? 'top-models' : hash.slice(1);
        requestAnimationFrame(() => {
          document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      }
    } else if (hash === '#verify') {
      setView('verify', { updateUrl: false });
    }
  });
}

bindRankingsControls();
bindNetViewTabs();
bindGenesisControls();
bindFlopDirectoryControls();
bindFlopModals();
fetchAll();
startPolling();
