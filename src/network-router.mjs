// Combines public network overview counters and daily history with Malibu
// router volume. Both feeds are disjoint by design; when the router feed is
// unavailable or malformed, the base overview snapshot is returned unchanged.

export const DEFAULT_ROUTER_STATS_URL = 'https://x402.malibu.tech/v1/router-stats.json';

function nonNegativeInt(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : 0;
}

function isIsoDay(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function mergeDailySeries(baseSeries, routerSeries) {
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
      prev.requests += nonNegativeInt(pt.requests);
      prev.input_tokens += nonNegativeInt(pt.input_tokens);
      prev.output_tokens += nonNegativeInt(pt.output_tokens);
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
  const hasDaily = Boolean(
    routerStats.daily_90d &&
    Array.isArray(routerStats.daily_90d.points) &&
    routerStats.daily_90d.points.length > 0,
  );

  if (!extraIn && !extraOut && !extraTotal && !extraReqs && !hasDaily) {
    return overview;
  }

  const baseNet = overview.network && typeof overview.network === 'object' ? overview.network : {};
  const network = { ...baseNet };

  if (extraTotal > 0 || 'tokens_served_total' in baseNet) {
    network.tokens_served_total = nonNegativeInt(baseNet.tokens_served_total) + extraTotal;
  }
  if (extraIn > 0 || 'tokens_in_total' in baseNet) {
    network.tokens_in_total = nonNegativeInt(baseNet.tokens_in_total) + extraIn;
  }
  if (extraOut > 0 || 'tokens_out_total' in baseNet) {
    network.tokens_out_total = nonNegativeInt(baseNet.tokens_out_total) + extraOut;
  }
  if (extraReqs > 0 || 'requests_total' in baseNet) {
    network.requests_total = nonNegativeInt(baseNet.requests_total) + extraReqs;
  }

  const baseTs = overview.timeseries && typeof overview.timeseries === 'object' ? overview.timeseries : null;
  const mergedDaily = hasDaily
    ? mergeDailySeries(baseTs ? baseTs.daily_90d : null, routerStats.daily_90d)
    : (baseTs ? baseTs.daily_90d : undefined);

  const timeseries = baseTs || mergedDaily
    ? { ...(baseTs || {}), ...(mergedDaily ? { daily_90d: mergedDaily } : {}) }
    : undefined;

  return {
    ...overview,
    network,
    ...(timeseries ? { timeseries } : {}),
  };
}
