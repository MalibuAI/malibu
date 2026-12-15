function parseTimestampMs(raw) {
  if (typeof raw === 'number') return raw > 1e12 ? raw : raw * 1000;
  if (typeof raw === 'string') {
    const t = Date.parse(raw);
    if (Number.isFinite(t)) return t;
  }
  return 0;
}

export function reqTimestamp(r) {
  return parseTimestampMs(r?.created_at ?? r?.timestamp ?? r?.ts ?? r?.time);
}

function estimateBucketSpendUsd(bucket, rateCard, estimateRowUsd) {
  if (typeof estimateRowUsd !== 'function') return 0;
  if (Array.isArray(bucket?.models) && bucket.models.length > 0) {
    let sum = 0;
    for (const m of bucket.models) {
      const c = estimateRowUsd(m, rateCard);
      if (c != null && Number.isFinite(c)) sum += c;
    }
    return sum;
  }
  const c = estimateRowUsd(bucket, rateCard);
  return c != null && Number.isFinite(c) ? c : 0;
}

/**
 * Builds the Usage over time chart series for Today (hourly), 7d (daily), or
 * 30d (daily). Prefers full-window aggregated `timeseries` buckets from
 * GET /v1/usage so >20-request bursts and 0-token error bursts never hide
 * earlier spend; falls back to `recentRequests` on older gateways.
 */
export function buildChartSeries(source, windowKey, metric, rateCard, { nowMs = Date.now(), estimateRowUsd = null } = {}) {
  const timeseries = Array.isArray(source?.timeseries) ? source.timeseries : null;
  const recentRequests = Array.isArray(source)
    ? source
    : (Array.isArray(source?.recentRequests) ? source.recentRequests : []);

  if (timeseries && timeseries.length > 0) {
    const d = new Date(nowMs);
    const utcMidnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0);
    const bucketCount = windowKey === 'today' ? 24 : (windowKey === '7d' ? 7 : 30);
    const step = windowKey === 'today' ? 3600_000 : 86400_000;
    const start = windowKey === 'today'
      ? utcMidnight
      : utcMidnight - (bucketCount - 1) * 86400_000;

    const buckets = Array.from({ length: bucketCount }, (_, i) => ({
      start: start + i * step,
      value: 0,
    }));

    for (const b of timeseries) {
      const t = parseTimestampMs(b?.bucket_start ?? b?.created_at ?? b?.timestamp);
      if (!t || t < start) continue;
      const idx = Math.min(bucketCount - 1, Math.max(0, Math.floor((t - start) / step)));
      if (metric === 'requests') {
        buckets[idx].value += Number(b?.requests) || 0;
      } else if (metric === 'tokens') {
        const tot = Number(b?.total_tokens) || ((Number(b?.prompt_tokens) || 0) + (Number(b?.completion_tokens) || 0));
        buckets[idx].value += tot;
      } else {
        buckets[idx].value += estimateBucketSpendUsd(b, rateCard, estimateRowUsd);
      }
    }
    return { buckets, start, now: nowMs, usedTimeseries: true };
  }

  const bucketCount = windowKey === 'today' ? 12 : (windowKey === '7d' ? 7 : 10);
  const spanMs = windowKey === 'today'
    ? 24 * 3600_000
    : (windowKey === '7d' ? 7 * 86400_000 : 30 * 86400_000);
  const start = nowMs - spanMs;
  const step = spanMs / bucketCount;
  const buckets = Array.from({ length: bucketCount }, (_, i) => ({
    start: start + i * step,
    value: 0,
  }));

  for (const r of recentRequests) {
    const t = reqTimestamp(r);
    if (!t || t < start) continue;
    const idx = Math.min(bucketCount - 1, Math.max(0, Math.floor((t - start) / step)));
    if (metric === 'requests') {
      buckets[idx].value += 1;
    } else if (metric === 'tokens') {
      const tot = Number(r?.total_tokens) || ((Number(r?.prompt_tokens) || 0) + (Number(r?.completion_tokens) || 0));
      buckets[idx].value += tot;
    } else {
      const cost = typeof estimateRowUsd === 'function' ? estimateRowUsd(r, rateCard) : 0;
      buckets[idx].value += cost != null && Number.isFinite(cost) ? cost : 0;
    }
  }
  return { buckets, start, now: nowMs, usedTimeseries: false };
}

/**
 * Summarizes live model counts from GET /v1/models, deduplicated by lowercase id.
 * Excludes -tee enclave SKUs from the uncensored open-weight count so TEE routes
 * are not double-counted as non-TEE community routes.
 */
export function summarizeLiveModels(modelsResp, status, network) {
  const list = Array.isArray(modelsResp?.data) ? modelsResp.data : [];
  const seen = new Set();
  const ids = [];
  for (const m of list) {
    const id = String(m?.id || '').trim().toLowerCase();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  const total = ids.length > 0
    ? ids.length
    : (Array.isArray(status?.models) ? status.models.length : (network?.network?.models_live ?? '—'));
  const tee = ids.filter((id) => id.endsWith('-tee')).length;
  const uncensored = ids.filter((id) => id.includes('uncensored') && !id.endsWith('-tee')).length;
  return { total, uncensored, tee };
}

/**
 * Builds the payment rail badges for signed-out overview vs signed-in balance.
 * Signed-in strips gate each optional rail strictly on backend balance metadata
 * so neither view makes contradictory Live claims.
 */
export function buildPaymentRailPills({
  balance = null,
  signedOut = false,
  isTronEnabled = () => false,
  getStripeMeta = () => null,
} = {}) {
  if (signedOut) {
    return [
      { label: 'Card (Stripe)', cls: '' },
      { label: 'USDC (Base)', cls: '' },
      { label: 'USDT (Tron)', cls: '' },
      { label: 'Keyless Prepaid API', cls: '' },
    ];
  }
  const pills = [{ label: '● USDC (Base)', cls: 'live' }];
  if (Boolean(isTronEnabled(balance))) {
    pills.push({ label: '● USDT (Tron)', cls: 'live' });
  }
  if (Boolean(getStripeMeta(balance)?.enabled)) {
    pills.push({ label: '● Card (Stripe)', cls: 'live' });
  }
  return pills;
}
