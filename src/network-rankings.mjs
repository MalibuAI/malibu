// Pure analytics, market-share aggregation, daily bar chart geometry, and
// leaderboard ranking helpers for /network/ (Live Network Stats & Rankings).

import {
  canonicalRouterSlug,
  canonicalizeRouterModels,
  isGatewayModelAvailable,
  isLiveModelEntry,
  isVirtualOrQuotaWrapperEntry,
} from './network-router.mjs';

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export const RANKINGS_WINDOWS = [7, 30, 90];
export const DEFAULT_RANKINGS_DAYS = 30;

// Malibu brand-compliant palette (Primary + Secondary from Brand Style Guide, zero violet).
export const FAMILY_REGISTRY = Object.freeze([
  {
    id: 'deepseek',
    label: 'DeepSeek',
    author: 'deepseek',
    searchKey: 'deepseek',
    color: '#4BB8D0',
    logo: '/images/logos/models/deepseek.svg',
    match: /deepseek/i,
  },
  {
    id: 'glm',
    label: 'Z.ai GLM',
    author: 'z-ai',
    searchKey: 'glm',
    color: '#F76B57',
    logo: '/images/logos/models/glm.svg',
    logoLift: true,
    match: /\bglm\b|zai-org|z-ai/i,
  },
  {
    id: 'qwen',
    label: 'Alibaba Qwen',
    author: 'qwen',
    searchKey: 'qwen',
    color: '#FFC629',
    logo: '/images/logos/models/qwen.svg',
    logoLift: true,
    match: /qwen/i,
  },
  {
    id: 'kimi',
    label: 'Moonshot Kimi',
    author: 'moonshotai',
    searchKey: 'kimi',
    color: '#60AB9A',
    logo: '/images/logos/models/kimi.svg',
    match: /kimi|moonshot/i,
  },
  {
    id: 'claude',
    label: 'Anthropic Claude',
    author: 'anthropic',
    searchKey: 'claude',
    color: '#F49D37',
    logo: '/images/logos/models/claude.svg',
    match: /claude|anthropic|fable/i,
  },
  {
    id: 'openai',
    label: 'OpenAI GPT',
    author: 'openai',
    searchKey: 'gpt',
    color: '#7FD4E6',
    logo: '/images/logos/models/openai.svg',
    match: /\bgpt\b|gpt-|openai/i,
  },
  {
    id: 'google',
    label: 'Google Gemini & Gemma',
    author: 'google',
    searchKey: 'google',
    color: '#E9DFC8',
    logo: '/images/logos/models/gemini.svg',
    match: /gemini|gemma|veo|nano-banana|google/i,
  },
  {
    id: 'xai',
    label: 'xAI Grok',
    author: 'x-ai',
    searchKey: 'grok',
    color: '#8FD6C8',
    logo: '/images/logos/models/grok.svg',
    match: /grok|x-ai/i,
  },
  {
    id: 'minimax',
    label: 'MiniMax',
    author: 'minimax',
    searchKey: 'minimax',
    color: '#FF9A88',
    logo: '/images/logos/models/minimax.svg',
    match: /minimax/i,
  },
  {
    id: 'xiaomi',
    label: 'Xiaomi MiMo',
    author: 'xiaomi',
    searchKey: 'mimo',
    color: '#FFD978',
    logo: '/images/logos/models/xiaomi.svg',
    match: /mimo|xiaomi/i,
  },
  {
    id: 'meta',
    label: 'Meta Llama',
    author: 'meta',
    searchKey: 'llama',
    color: '#5CA4B8',
    logo: '/images/logos/models/meta.svg',
    match: /llama|meta-llama/i,
  },
  {
    id: 'nvidia',
    label: 'NVIDIA Nemotron',
    author: 'nvidia',
    searchKey: 'nemotron',
    color: '#82C885',
    logo: '/images/logos/models/nvidia.svg',
    match: /nemotron|nvidia/i,
  },
  {
    id: 'tencent',
    label: 'Tencent Hunyuan',
    author: 'tencent',
    searchKey: 'hy4.1',
    color: '#5EC2D6',
    logo: null,
    match: /\bhy4\.1\b|\bhunyuan\b|tencent/i,
  },
  {
    id: 'studio-media',
    label: 'Studio Media',
    author: 'studio',
    searchKey: '',
    color: '#D7B98E',
    logo: '/images/logos/models/bytedance.svg',
    match: /seedance|kling|wan-|wan\b|flux|ltx-|happyhorse|happywan/i,
  },
]);

const FALLBACK_FAMILY = Object.freeze({
  id: 'other',
  label: 'Other Open Weights',
  author: 'open-weights',
  searchKey: '',
  color: '#86AEB9',
  logo: null,
});

export const ROUTE_CLASSES = Object.freeze({
  uncensored: {
    id: 'uncensored',
    label: 'Uncensored Open-Weight',
    author: 'abliterated & refusal-free routes',
    color: '#F76B57',
  },
  standard: {
    id: 'standard',
    label: 'Frontier & Standard Text',
    author: 'official-parity chat & coding routes',
    color: '#4BB8D0',
  },
  tee: {
    id: 'tee',
    label: 'Hardware TEE Enclave',
    author: 'Intel TDX & NVIDIA confidential compute',
    color: '#FFC629',
  },
  media: {
    id: 'media',
    label: 'Image & Video Studio',
    author: 'multimodal generation routes',
    color: '#60AB9A',
  },
});

function nonNeg(v) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export function classifyModelFamily(modelOrId) {
  const text = typeof modelOrId === 'string'
    ? modelOrId
    : `${modelOrId?.id || ''} ${modelOrId?.name || ''}`;
  for (const fam of FAMILY_REGISTRY) {
    if (fam.match.test(text)) return fam;
  }
  if (typeof modelOrId === 'object' && (modelOrId?.modality === 'image' || modelOrId?.modality === 'video')) {
    return FAMILY_REGISTRY.find((f) => f.id === 'studio-media') || FALLBACK_FAMILY;
  }
  return FALLBACK_FAMILY;
}

export function classifyRouteClass(model) {
  const modality = model?.modality || 'text';
  if (modality === 'image' || modality === 'video') return ROUTE_CLASSES.media;
  if (model?.tee || /-tee$/i.test(String(model?.id || ''))) return ROUTE_CLASSES.tee;
  if (model?.uncensored || /uncensored|abliterated|dolphin/i.test(String(model?.id || ''))) {
    return ROUTE_CLASSES.uncensored;
  }
  return ROUTE_CLASSES.standard;
}

export function formatShortUtcDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return String(iso || '');
  const month = MONTHS_SHORT[Number(m[2]) - 1];
  return month ? `${month} ${Number(m[3])}` : String(iso);
}

export function formatLongUtcDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m) return String(iso || '');
  const month = MONTHS_LONG[Number(m[2]) - 1];
  return month ? `${month} ${Number(m[3])}, ${m[1]}` : String(iso);
}

export function formatRankingsValue(n, metric = 'tokens') {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '—';
  const num = Number(n);
  if (!Number.isFinite(num)) return '—';
  const abs = Math.abs(num);
  const trim = (v, digits = 2) => v.toFixed(digits).replace(/\.?0+$/, '');
  if (abs >= 1e12) return `${trim(num / 1e12)}T`;
  if (abs >= 1e9) return `${trim(num / 1e9)}B`;
  if (abs >= 1e6) return `${trim(num / 1e6)}M`;
  if (metric === 'requests' && abs >= 1e3) {
    return `${trim(num / 1e3, abs >= 1e4 ? 1 : 2)}K`;
  }
  if (abs >= 1e4) return Math.round(num).toLocaleString('en-US');
  return Math.round(num).toLocaleString('en-US');
}

export function formatSharePct(pct) {
  const n = Number(pct);
  if (!Number.isFinite(n) || n <= 0) return '0.0%';
  if (n >= 99.95 && n < 100) return '99.9%';
  if (n < 0.1) return '<0.1%';
  return `${n.toFixed(1)}%`;
}

/**
 * Builds the windowed daily bar series (7d / 30d / 90d complete UTC days +
 * optional live today_utc bar) and exact period-over-period comparison stats.
 */
export function buildDailyVolumeView(dailySeries, todayUtc = null, windowDays = DEFAULT_RANKINGS_DAYS) {
  const days = RANKINGS_WINDOWS.includes(Number(windowDays)) ? Number(windowDays) : DEFAULT_RANKINGS_DAYS;
  const rawPoints = Array.isArray(dailySeries?.points) ? dailySeries.points : [];
  const complete = [];
  for (const pt of rawPoints) {
    if (!pt || typeof pt.t !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(pt.t)) continue;
    const inputTokens = Math.trunc(nonNeg(pt.input_tokens));
    const outputTokens = Math.trunc(nonNeg(pt.output_tokens));
    const requests = Math.trunc(nonNeg(pt.requests));
    complete.push({
      t: pt.t,
      inputTokens,
      outputTokens,
      tokens: inputTokens + outputTokens,
      requests,
      isToday: false,
      projectedTokens: null,
      projectedRequests: null,
    });
  }
  complete.sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));

  const currentComplete = complete.slice(-days);
  const priorComplete = complete.slice(-days * 2, -days);
  const comparable = currentComplete.length === days && priorComplete.length === days;

  const bars = currentComplete.map((b) => ({ ...b }));
  const hasToday = Boolean(
    todayUtc &&
    typeof todayUtc.t === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(todayUtc.t) &&
    (nonNeg(todayUtc.tokens) > 0 || nonNeg(todayUtc.requests) > 0) &&
    !bars.some((b) => b.t === todayUtc.t),
  );

  let todayBar = null;
  if (hasToday) {
    const outTok = Math.trunc(nonNeg(todayUtc.output_tokens));
    const rawInTok = Math.trunc(nonNeg(todayUtc.input_tokens));
    const rawTot = Math.trunc(nonNeg(todayUtc.tokens));
    const totTok = Math.max(rawTot, rawInTok + outTok);
    todayBar = {
      t: todayUtc.t,
      inputTokens: rawInTok,
      outputTokens: outTok,
      tokens: totTok,
      requests: Math.trunc(nonNeg(todayUtc.requests)),
      isToday: true,
      elapsedSeconds: Math.trunc(nonNeg(todayUtc.elapsed_seconds)),
      projectedTokens: todayUtc.projected_tokens ? Math.trunc(nonNeg(todayUtc.projected_tokens)) : null,
      projectedRequests: todayUtc.projected_requests ? Math.trunc(nonNeg(todayUtc.projected_requests)) : null,
    };
    bars.push(todayBar);
  }

  const sumBy = (arr, key) => arr.reduce((acc, item) => acc + (item[key] || 0), 0);
  const windowInputTokens = sumBy(bars, 'inputTokens');
  const windowOutputTokens = sumBy(bars, 'outputTokens');
  const windowTokens = Math.max(windowInputTokens + windowOutputTokens, sumBy(bars, 'tokens'));
  const windowRequests = sumBy(bars, 'requests');

  const completeCount = currentComplete.length;
  const avgDailyTokens = completeCount > 0 ? Math.round(sumBy(currentComplete, 'tokens') / completeCount) : 0;
  const avgDailyRequests = completeCount > 0 ? Math.round(sumBy(currentComplete, 'requests') / completeCount) : 0;

  let peakTokensBar = null;
  let peakRequestsBar = null;
  for (const bar of bars) {
    if (!peakTokensBar || bar.tokens > peakTokensBar.tokens) peakTokensBar = bar;
    if (!peakRequestsBar || bar.requests > peakRequestsBar.requests) peakRequestsBar = bar;
  }

  const buildComparison = (key, noun) => {
    if (!completeCount && !hasToday) return { label: 'No daily history in snapshot', delta: 0, multiple: null };
    let curSum = sumBy(currentComplete, key);
    let priSum = sumBy(priorComplete, key);
    let periodLabel = `prior ${days}d`;
    if (!comparable && currentComplete.length >= 60) {
      curSum = sumBy(currentComplete.slice(-30), key);
      priSum = sumBy(currentComplete.slice(-60, -30), key);
      periodLabel = 'prior 30d';
    } else if (!comparable) {
      return {
        label: `${completeCount} complete UTC ${completeCount === 1 ? 'day' : 'days'}${hasToday ? ' + today live' : ''}`,
        delta: curSum,
        multiple: null,
      };
    }
    const delta = curSum - priSum;
    const sign = delta > 0 ? '+' : delta < 0 ? '−' : '';
    if (priSum <= 0) {
      return {
        label: curSum > 0 ? `New activity · +${formatRankingsValue(curSum, key)} ${noun}` : `No ${noun} in window`,
        delta,
        multiple: null,
      };
    }
    const mult = curSum / priSum;
    const multStr = mult >= 2
      ? `${mult.toLocaleString('en-US', { minimumFractionDigits: mult < 10 ? 1 : 0, maximumFractionDigits: mult < 10 ? 1 : 0 })}×`
      : `${delta >= 0 ? '+' : '−'}${Math.abs(((curSum - priSum) / priSum) * 100).toFixed(1)}%`;
    return {
      label: `${multStr} vs ${periodLabel} (${sign}${formatRankingsValue(Math.abs(delta), key)})`,
      delta,
      multiple: mult,
    };
  };

  return {
    windowDays: days,
    bars,
    completeCount,
    hasToday,
    todayBar,
    totals: {
      tokens: windowTokens,
      inputTokens: windowInputTokens,
      outputTokens: windowOutputTokens,
      requests: windowRequests,
      avgDailyTokens,
      avgDailyRequests,
    },
    peaks: {
      tokens: peakTokensBar,
      requests: peakRequestsBar,
    },
    comparison: {
      tokens: buildComparison('tokens', 'tokens'),
      requests: buildComparison('requests', 'requests'),
    },
  };
}

function niceAxisMax(maxVal) {
  if (!Number.isFinite(maxVal) || maxVal <= 0) return 100;
  const exp = Math.floor(Math.log10(maxVal));
  const base = 10 ** exp;
  const norm = maxVal / base;
  const step = norm <= 1.2 ? 1.2 : norm <= 1.5 ? 1.5 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 3 ? 3 : norm <= 4 ? 4 : norm <= 5 ? 5 : norm <= 6 ? 6 : norm <= 8 ? 8 : 10;
  return step * base;
}

/**
 * Computes responsive SVG stacked-bar geometry for Section 1 (stacked
 * vertical bar chart with Y-axis ticks, X-axis date ticks, and hatched Today bar).
 */
export function computeDailyChartGeometry(bars, {
  metric = 'tokens',
  width = 960,
  height = 292,
  padL = 56,
  padR = 16,
  padT = 18,
  padB = 34,
} = {}) {
  const list = Array.isArray(bars) ? bars : [];
  const count = list.length;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;
  const baseY = padT + innerH;

  const rawMax = list.reduce((mx, b) => {
    const val = metric === 'requests' ? b.requests : b.tokens;
    const proj = b.isToday
      ? (metric === 'requests' ? (b.projectedRequests || 0) : (b.projectedTokens || 0))
      : 0;
    return Math.max(mx, val, proj);
  }, 0);
  const maxVal = niceAxisMax(rawMax);

  const slotW = count > 0 ? innerW / count : innerW;
  const gap = count > 60 ? 2 : count > 20 ? 4 : 8;
  const barW = Math.max(2, Math.min(44, slotW - gap));

  const items = list.map((b, index) => {
    const slotX = padL + index * slotW;
    const barX = slotX + (slotW - barW) / 2;
    const totalVal = metric === 'requests' ? b.requests : b.tokens;
    const totalH = maxVal > 0 ? (totalVal / maxVal) * innerH : 0;
    const drawnTotalH = totalVal > 0 ? Math.max(1.5, totalH) : 0;

    let primaryH = drawnTotalH;
    let secondaryH = 0;
    if (metric === 'tokens' && totalVal > 0) {
      const outRatio = b.outputTokens / totalVal;
      secondaryH = b.outputTokens > 0 ? Math.max(1, drawnTotalH * outRatio) : 0;
      primaryH = Math.max(0, drawnTotalH - secondaryH);
    }

    const projVal = b.isToday
      ? (metric === 'requests' ? (b.projectedRequests || 0) : (b.projectedTokens || 0))
      : 0;
    const projH = projVal > totalVal && maxVal > 0 ? Math.min(innerH, (projVal / maxVal) * innerH) : 0;

    return {
      index,
      bar: b,
      slotX,
      slotW,
      barX,
      barW,
      centerX: slotX + slotW / 2,
      totalY: baseY - drawnTotalH,
      totalH: drawnTotalH,
      primaryY: baseY - primaryH,
      primaryH,
      secondaryY: baseY - primaryH - secondaryH,
      secondaryH,
      projY: projH > 0 ? baseY - projH : null,
      projH: projH > 0 ? projH : 0,
    };
  });

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => {
    const value = maxVal * f;
    return {
      value,
      y: baseY - innerH * f,
      label: value === 0 ? '0' : formatRankingsValue(value, metric),
    };
  });

  const xTickIndices = [];
  if (count === 1) {
    xTickIndices.push(0);
  } else if (count > 1) {
    const desired = count <= 7 ? count : count <= 31 ? 6 : 7;
    for (let i = 0; i < desired; i += 1) {
      const idx = Math.round((i * (count - 1)) / (desired - 1));
      if (!xTickIndices.includes(idx)) xTickIndices.push(idx);
    }
  }
  const xTicks = xTickIndices.map((idx) => ({
    index: idx,
    x: items[idx].centerX,
    label: list[idx].isToday ? 'Today' : formatShortUtcDate(list[idx].t),
  }));

  return {
    width,
    height,
    padL,
    padR,
    padT,
    padB,
    innerW,
    innerH,
    baseY,
    maxVal,
    items,
    yTicks,
    xTicks,
  };
}

/**
 * Aggregates per-model traffic into ranked Market Share series (by Model Family
 * or Route Class) for 24h or All-Time windows.
 */
export function computeMarketShare(models, {
  metric = 'tokens',
  window = '24h',
  groupBy = 'family',
  maxGroups = 8,
} = {}) {
  const canonical = canonicalizeRouterModels(models);
  const field = window === 'total'
    ? (metric === 'requests' ? 'requests_total' : 'tokens_total')
    : (metric === 'requests' ? 'requests_24h' : 'tokens_24h');

  const groups = new Map();
  let grandTotal = 0;

  for (const m of canonical) {
    const val = nonNeg(m[field]);
    const meta = groupBy === 'route' ? classifyRouteClass(m) : classifyModelFamily(m);
    let g = groups.get(meta.id);
    if (!g) {
      g = {
        id: meta.id,
        label: meta.label,
        author: meta.author || '',
        color: meta.color,
        logo: meta.logo || null,
        logoLift: Boolean(meta.logoLift),
        value: 0,
        modelCount: 0,
        activeModelCount: 0,
        topModel: null,
        topModelValue: -1,
      };
      groups.set(meta.id, g);
    }
    g.value += val;
    g.modelCount += 1;
    if (val > 0) g.activeModelCount += 1;
    if (val > g.topModelValue) {
      g.topModelValue = val;
      g.topModel = m.name || m.id;
    }
    grandTotal += val;
  }

  let sorted = [...groups.values()]
    .filter((g) => g.value > 0 || grandTotal === 0)
    .sort((a, b) => (b.value - a.value) || (b.modelCount - a.modelCount) || a.label.localeCompare(b.label));

  if (groupBy === 'family' && sorted.length > maxGroups) {
    const head = sorted.slice(0, maxGroups - 1);
    const tail = sorted.slice(maxGroups - 1);
    const otherVal = tail.reduce((s, g) => s + g.value, 0);
    const otherModels = tail.reduce((s, g) => s + g.modelCount, 0);
    const otherActive = tail.reduce((s, g) => s + g.activeModelCount, 0);
    head.push({
      id: 'other-families',
      label: 'Other Families',
      author: `${tail.length} families`,
      color: '#86AEB9',
      logo: null,
      logoLift: false,
      value: otherVal,
      modelCount: otherModels,
      activeModelCount: otherActive,
      topModel: tail[0]?.topModel || null,
      topModelValue: tail[0]?.topModelValue || 0,
    });
    sorted = head;
  }

  const rows = sorted.map((g, idx) => ({
    ...g,
    rank: idx + 1,
    sharePct: grandTotal > 0 ? (g.value / grandTotal) * 100 : 0,
  }));

  return {
    metric,
    window,
    groupBy,
    total: grandTotal,
    rows,
  };
}

function indexGatewayAvailability(liveModels) {
  const list = Array.isArray(liveModels)
    ? liveModels
    : (Array.isArray(liveModels?.data) ? liveModels.data : []);
  if (!list.length) return null;
  const byKey = new Map();
  const putKey = (idStr, available, ctxLen) => {
    const trimmed = String(idStr || '').trim();
    if (!trimmed) return;
    const canonId = canonicalRouterSlug(trimmed).id || trimmed.toLowerCase();
    const isTee = /-tee$/i.test(trimmed) || /-tee$/i.test(canonId);
    const key = `${isTee ? 'tee' : 'std'}:${canonId}`;
    const prev = byKey.get(key);
    byKey.set(key, {
      available: Boolean(prev?.available || available),
      contextLength: nonNeg(ctxLen || prev?.contextLength),
    });
  };
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const rawId = String(entry.id || '').trim();
    if (!rawId || isVirtualOrQuotaWrapperEntry(entry, rawId)) continue;
    const available = isGatewayModelAvailable(entry);
    const ctxLen = nonNeg(entry.context_length || entry.max_context_tokens);
    putKey(rawId, available, ctxLen);
    if (Array.isArray(entry.aliases)) {
      for (const al of entry.aliases) {
        if (typeof al === 'string' && !isVirtualOrQuotaWrapperEntry(null, al)) {
          putKey(al, available, ctxLen);
        }
      }
    }
  }
  return byKey.size > 0 ? byKey : null;
}

function indexCanonicalTelemetry(modelStats) {
  const src = modelStats?.models instanceof Map ? modelStats.models : null;
  if (!src || src.size === 0) return null;
  const byCanon = new Map();
  for (const [k, val] of src.entries()) {
    const raw = String(k || '').trim().toLowerCase();
    if (!raw || !val) continue;
    byCanon.set(raw, val);
    const canon = canonicalRouterSlug(raw).id;
    if (canon && !byCanon.has(canon)) byCanon.set(canon, val);
  }
  return byCanon;
}

const ALLOWED_VERIFY_STATUSES = new Set(['VERIFIED', 'DEGRADED', 'UNVERIFIED', 'QUARANTINED']);

function indexVerifyStatuses(verifyBundle) {
  const services = Array.isArray(verifyBundle?.services) ? verifyBundle.services : [];
  const bySlug = new Map();
  const rank = { VERIFIED: 3, DEGRADED: 2, UNVERIFIED: 1, QUARANTINED: 0 };
  for (const svc of services) {
    if (!svc || typeof svc !== 'object') continue;
    const raw = String(svc.service_slug || '').trim();
    if (!raw || !/^[a-z0-9][a-z0-9./_-]{0,127}$/i.test(raw)) continue;
    const canon = canonicalRouterSlug(raw).id || raw.toLowerCase();
    const isTee = /-tee$/i.test(raw) || /-tee$/i.test(canon);
    const key = `${isTee ? 'tee' : 'std'}:${canon}`;
    const rawStatus = String(svc.status || 'UNVERIFIED').trim().toUpperCase();
    const status = ALLOWED_VERIFY_STATUSES.has(rawStatus) ? rawStatus : 'UNVERIFIED';
    const prev = bySlug.get(key);
    if (!prev || (rank[status] ?? -1) > (rank[prev] ?? -1)) {
      bySlug.set(key, status);
    }
  }
  return bySlug;
}

/**
 * Builds the ranked Top Models leaderboard with canonicalized volumes, % share,
 * family metadata, live availability, 24h telemetry, and KBF verification state.
 */
export function buildTopModelsLeaderboard(models, {
  metric = 'tokens',
  window = '24h',
  filter = 'all',
  query = '',
  liveModels = null,
  modelStats = null,
  verifyBundle = null,
} = {}) {
  const canonical = canonicalizeRouterModels(models);
  const availIndex = liveModels ? indexGatewayAvailability(liveModels) : null;
  const verifyIndex = indexVerifyStatuses(verifyBundle);
  const telemetryMap = indexCanonicalTelemetry(modelStats);

  const is24h = window !== 'total';
  const tokKey = is24h ? 'tokens_24h' : 'tokens_total';
  const reqKey = is24h ? 'requests_24h' : 'requests_total';
  const primaryKey = metric === 'requests' ? reqKey : tokKey;

  const networkPrimaryTotal = canonical.reduce((acc, m) => acc + nonNeg(m[primaryKey]), 0);
  const q = String(query || '').trim().toLowerCase();

  const enriched = [];
  for (const m of canonical) {
    const family = classifyModelFamily(m);
    const routeClass = classifyRouteClass(m);
    const isTee = Boolean(m.tee) || /-tee$/i.test(m.id);
    const isUncensored = Boolean(m.uncensored) || /uncensored|abliterated/i.test(m.id);
    const isMedia = m.modality === 'image' || m.modality === 'video';

    if (filter === 'uncensored' && !isUncensored) continue;
    if (filter === 'tee' && !isTee) continue;
    if (filter === 'text' && isMedia) continue;
    if (filter === 'media' && !isMedia) continue;

    if (q) {
      const hay = `${m.id} ${m.name} ${family.label} ${family.author} ${m.modality} ${(m.aliases || []).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }

    const slugIsTee = /-tee$/i.test(m.id);
    const availInfo = availIndex ? availIndex.get(`${slugIsTee ? 'tee' : 'std'}:${m.id.toLowerCase()}`) : null;
    const isAvailable = availIndex ? Boolean(availInfo?.available) : isLiveModelEntry(m);
    let telemetry = telemetryMap ? (telemetryMap.get(m.id.toLowerCase()) || null) : null;
    if (!telemetry && telemetryMap && Array.isArray(m.aliases)) {
      for (const al of m.aliases) {
        const hit = telemetryMap.get(String(al || '').toLowerCase());
        if (hit) {
          telemetry = hit;
          break;
        }
      }
    }
    const verifyStatus = verifyIndex.get(`${slugIsTee ? 'tee' : 'std'}:${m.id.toLowerCase()}`) || null;

    const tokens = nonNeg(m[tokKey]);
    const requests = nonNeg(m[reqKey]);
    const primaryValue = metric === 'requests' ? requests : tokens;
    const sharePct = networkPrimaryTotal > 0 ? (primaryValue / networkPrimaryTotal) * 100 : 0;
    const avgTokensPerReq = requests > 0 && tokens > 0 ? Math.round(tokens / requests) : null;

    enriched.push({
      id: m.id,
      name: m.name,
      modality: m.modality || 'text',
      uncensored: isUncensored,
      tee: isTee,
      demandRank: m.demand_rank || null,
      family,
      routeClass,
      tokens,
      requests,
      tokens24h: nonNeg(m.tokens_24h),
      requests24h: nonNeg(m.requests_24h),
      tokensTotal: nonNeg(m.tokens_total),
      requestsTotal: nonNeg(m.requests_total),
      primaryValue,
      sharePct,
      avgTokensPerReq,
      available: isAvailable,
      contextLength: m.context_length || availInfo?.contextLength || null,
      telemetry,
      verifyStatus,
    });
  }

  enriched.sort((a, b) => {
    if (b.primaryValue !== a.primaryValue) return b.primaryValue - a.primaryValue;
    const secA = metric === 'requests' ? a.tokens : a.requests;
    const secB = metric === 'requests' ? b.tokens : b.requests;
    if (secB !== secA) return secB - secA;
    if (a.available !== b.available) return a.available ? -1 : 1;
    const drA = a.demandRank || 1e9;
    const drB = b.demandRank || 1e9;
    if (drA !== drB) return drA - drB;
    return a.name.localeCompare(b.name);
  });

  const rows = enriched.map((item, idx) => ({
    ...item,
    rank: idx + 1,
  }));

  return {
    metric,
    window,
    filter,
    totalNetworkVolume: networkPrimaryTotal,
    totalMatched: rows.length,
    rows,
  };
}
