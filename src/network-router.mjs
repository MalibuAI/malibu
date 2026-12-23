// Combines public network overview counters and daily history with Malibu
// router volume. /v1/stats/overview may already include direct routed traffic
// (indicated by non-zero routed_tokens_in_total, routed_tokens_out_total, or
// routed_requests_total), while /v1/stats/router.json reports total relay
// traffic (direct + wholesale), so overlapping routed counts are deduplicated
// rather than summed twice. When the router feed is unavailable or malformed,
// the base overview snapshot is returned unchanged.

export const DEFAULT_ROUTER_STATS_URL = 'https://api.malibu.tech/v1/stats/router.json';
export const DEFAULT_LIVE_MODELS_URL = 'https://api.malibu.tech/v1/models';

function nonNegativeInt(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : 0;
}

function isIsoDay(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

const ALLOWED_MODALITIES = new Set(['text', 'image', 'video']);

export function normalizeRouterModels(models) {
  if (!Array.isArray(models)) return [];
  const out = [];
  const seen = new Set();
  for (const item of models) {
    if (!item || typeof item !== 'object') continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const seenKey = id.toLowerCase();
    if (!id || seen.has(seenKey)) continue;
    seen.add(seenKey);
    const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim() : id;
    const modality = ALLOWED_MODALITIES.has(item.modality) ? item.modality : 'text';
    const entry = {
      id,
      name,
      modality,
      uncensored: Boolean(item.uncensored),
      tee: Boolean(item.tee) || /-tee$/i.test(id),
      tokens_24h: nonNegativeInt(item.tokens_24h),
      requests_24h: nonNegativeInt(item.requests_24h),
      tokens_total: nonNegativeInt(item.tokens_total),
      requests_total: nonNegativeInt(item.requests_total),
    };
    const demandRank = nonNegativeInt(item.demand_rank);
    if (demandRank > 0) entry.demand_rank = demandRank;
    const ctxLen = nonNegativeInt(item.context_length ?? item.max_context_tokens);
    const maxOut = nonNegativeInt(item.max_output_tokens);
    if (ctxLen > 0) entry.context_length = ctxLen;
    if (maxOut > 0) entry.max_output_tokens = maxOut;
    if (item.capabilities && typeof item.capabilities === 'object') {
      entry.capabilities = item.capabilities;
    }
    out.push(entry);
  }
  return out;
}

export function todayPaceSummary(todayUtc) {
  if (!todayUtc || typeof todayUtc !== 'object' || !isIsoDay(todayUtc.t)) return null;
  const input = nonNegativeInt(todayUtc.input_tokens);
  const output = nonNegativeInt(todayUtc.output_tokens);
  const tokens = nonNegativeInt(todayUtc.tokens) || (input + output);
  const requests = nonNegativeInt(todayUtc.requests);
  const elapsedSeconds = nonNegativeInt(todayUtc.elapsed_seconds);
  if (tokens <= 0 && requests <= 0) return null;
  // Only project a 24h pace once at least 30 minutes of the UTC day have elapsed.
  const projectedTokens = elapsedSeconds >= 1800 && tokens > 0
    ? Math.round((tokens / elapsedSeconds) * 86400)
    : null;
  return {
    t: todayUtc.t,
    tokens,
    input_tokens: input,
    output_tokens: output,
    requests,
    elapsed_seconds: elapsedSeconds,
    projected_tokens: projectedTokens,
  };
}

function mergeDailySeries(baseSeries, routerSeries, { overlapRouted = false } = {}) {
  const basePoints = baseSeries && Array.isArray(baseSeries.points) ? baseSeries.points : [];
  const routerPoints = routerSeries && Array.isArray(routerSeries.points) ? routerSeries.points : [];
  if (!routerPoints.length) return baseSeries;

  const byDay = new Map();
  for (const pt of basePoints) {
    if (!pt || !isIsoDay(pt.t)) continue;
    byDay.set(pt.t, {
      t: pt.t,
      requests: nonNegativeInt(pt.requests),
      input_tokens: nonNegativeInt(pt.input_tokens),
      output_tokens: nonNegativeInt(pt.output_tokens),
    });
  }

  for (const pt of routerPoints) {
    if (!pt || !isIsoDay(pt.t)) continue;
    const prev = byDay.get(pt.t);
    if (prev) {
      if (overlapRouted) {
        prev.requests = Math.max(prev.requests, nonNegativeInt(pt.requests));
        prev.input_tokens = Math.max(prev.input_tokens, nonNegativeInt(pt.input_tokens));
        prev.output_tokens = Math.max(prev.output_tokens, nonNegativeInt(pt.output_tokens));
      } else {
        prev.requests += nonNegativeInt(pt.requests);
        prev.input_tokens += nonNegativeInt(pt.input_tokens);
        prev.output_tokens += nonNegativeInt(pt.output_tokens);
      }
    } else {
      byDay.set(pt.t, {
        t: pt.t,
        requests: nonNegativeInt(pt.requests),
        input_tokens: nonNegativeInt(pt.input_tokens),
        output_tokens: nonNegativeInt(pt.output_tokens),
      });
    }
  }

  const merged = [...byDay.values()].sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
  return { ...(baseSeries || {}), points: merged };
}

export function mergeRouterStats(overview, routerStats) {
  if (!overview || typeof overview !== 'object') return overview;
  if (!routerStats || typeof routerStats !== 'object') return overview;

  const extraIn = nonNegativeInt(routerStats.tokens_in_total);
  const extraOut = nonNegativeInt(routerStats.tokens_out_total);
  const extraTotal = nonNegativeInt(routerStats.tokens_total) || (extraIn + extraOut);
  const extraReqs = nonNegativeInt(routerStats.requests_total);
  const tokens24h = nonNegativeInt(routerStats.tokens_24h);
  const requests24h = nonNegativeInt(routerStats.requests_24h);
  const today = todayPaceSummary(routerStats.today_utc);
  const models = normalizeRouterModels(routerStats.models);
  const hasDaily = Boolean(
    routerStats.daily_90d &&
    Array.isArray(routerStats.daily_90d.points) &&
    routerStats.daily_90d.points.length > 0,
  );

  if (!extraIn && !extraOut && !extraTotal && !extraReqs && !tokens24h && !requests24h && !today && !models.length && !hasDaily) {
    return overview;
  }

  const baseNet = overview.network && typeof overview.network === 'object' ? overview.network : {};
  const network = { ...baseNet };

  const baseRoutedIn = nonNegativeInt(baseNet.routed_tokens_in_total);
  const baseRoutedOut = nonNegativeInt(baseNet.routed_tokens_out_total);
  const baseRoutedTotal = baseRoutedIn + baseRoutedOut;
  const baseRoutedReqs = nonNegativeInt(baseNet.routed_requests_total);
  const overlapRouted = baseRoutedTotal > 0 || baseRoutedReqs > 0;

  if (extraTotal > 0 || 'tokens_served_total' in baseNet) {
    const poolTotal = Math.max(0, nonNegativeInt(baseNet.tokens_served_total) - baseRoutedTotal);
    network.tokens_served_total = poolTotal + Math.max(baseRoutedTotal, extraTotal);
  }
  if (extraIn > 0 || 'tokens_in_total' in baseNet) {
    const poolIn = Math.max(0, nonNegativeInt(baseNet.tokens_in_total) - baseRoutedIn);
    network.tokens_in_total = poolIn + Math.max(baseRoutedIn, extraIn);
  }
  if (extraOut > 0 || 'tokens_out_total' in baseNet) {
    const poolOut = Math.max(0, nonNegativeInt(baseNet.tokens_out_total) - baseRoutedOut);
    network.tokens_out_total = poolOut + Math.max(baseRoutedOut, extraOut);
  }
  if (extraReqs > 0 || 'requests_total' in baseNet) {
    const poolReqs = Math.max(0, nonNegativeInt(baseNet.requests_total) - baseRoutedReqs);
    network.requests_total = poolReqs + Math.max(baseRoutedReqs, extraReqs);
  }
  if (tokens24h > 0) {
    network.tokens_24h = tokens24h;
  }
  if (requests24h > 0) {
    network.requests_24h = requests24h;
  }
  if (models.length > 0 || 'models_serving' in baseNet) {
    network.models_total_count = nonNegativeInt(baseNet.models_serving) + models.length;
  }

  const baseTs = overview.timeseries && typeof overview.timeseries === 'object' ? overview.timeseries : null;
  const mergedDaily = hasDaily
    ? mergeDailySeries(baseTs ? baseTs.daily_90d : null, routerStats.daily_90d, { overlapRouted })
    : (baseTs ? baseTs.daily_90d : undefined);

  const timeseries = baseTs || mergedDaily
    ? { ...(baseTs || {}), ...(mergedDaily ? { daily_90d: mergedDaily } : {}) }
    : undefined;

  return {
    ...overview,
    network,
    router: {
      tokens_total: extraTotal,
      requests_total: extraReqs,
      tokens_24h: tokens24h,
      requests_24h: requests24h,
      today_utc: today,
      models,
    },
    ...(timeseries ? { timeseries } : {}),
  };
}

function isLiveModelEntry(model) {
  if (!model || typeof model !== 'object') return false;
  const state = typeof model.state === 'string' ? model.state.trim().toLowerCase() : '';
  return state !== 'offline' && state !== 'off' && state !== 'unknown';
}

export function countLiveModels({ overviewNetwork = {}, router = {}, healthModels = null } = {}) {
  const routerModels = Array.isArray(router?.models) ? router.models : [];
  const routerCount = routerModels.filter(isLiveModelEntry).length;
  const hasHealthModels = Array.isArray(healthModels) && healthModels.length > 0;
  const macCount = hasHealthModels
    ? healthModels.filter(isLiveModelEntry).length
    : nonNegativeInt(overviewNetwork?.models_serving);
  const serverTotal = nonNegativeInt(overviewNetwork?.models_total_count);
  const total = hasHealthModels
    ? (macCount + routerCount)
    : (serverTotal || (macCount + routerCount));
  return { total, macCount, routerCount };
}
