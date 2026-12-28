import {
  computeFlopUnifiedPoints,
  deriveFlopTokS,
  deriveFlopVramGb,
  estimateFlopTokens,
  formatCompactCount,
  formatPoints,
  formatRankDelta,
} from './network-genesis.mjs';

export { formatCompactCount, formatPoints, formatRankDelta };

function toNonNegNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function toInt(value) {
  return Math.round(toNonNegNumber(value));
}

function toNullableSignedInt(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

function cleanXHandle(value) {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/^@+/, '');
}

export function shortenSs58(address) {
  if (typeof address !== 'string') return '';
  const s = address.trim();
  if (s.length <= 12) return s;
  return `${s.slice(0, 5)}…${s.slice(-4)}`;
}

function normalizeClaimStatus(value) {
  const s = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return s === 'claimed' ? 'claimed' : 'unclaimed';
}

function normalizeActiveTier(value) {
  const s = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (s === '10x' || s === '10x_native') return '10x';
  if (s === '5x' || s === '5x_bridge') return '5x';
  return '';
}

export function displayFlopMinerName(miner) {
  if (!miner || typeof miner !== 'object') return '';
  const display = typeof (miner.displayHandle ?? miner.display_handle) === 'string'
    ? (miner.displayHandle ?? miner.display_handle).trim()
    : '';
  const ss58Short = typeof (miner.ss58Short ?? miner.ss58_short) === 'string'
    ? (miner.ss58Short ?? miner.ss58_short).trim()
    : '';
  const handle = typeof miner.handle === 'string' ? miner.handle.trim() : '';
  return display || ss58Short || handle;
}

export function formatGflops(gflops) {
  const num = Number(gflops);
  if (!Number.isFinite(num) || num <= 0) return '—';
  if (num >= 1000) return `${(num / 1000).toFixed(2).replace(/\.?0+$/, '')} TFLOPS`;
  return `${num.toLocaleString('en-US', { maximumFractionDigits: 1 })} GFLOPS`;
}

export function formatTflopsClean(gflops) {
  const num = Number(gflops);
  if (!Number.isFinite(num) || num <= 0) return '—';
  if (num >= 100000) return `${Math.round(num / 1000).toLocaleString('en-US')} TFLOPS`;
  if (num >= 1000) return `${(num / 1000).toFixed(1).replace(/\.0$/, '')} TFLOPS`;
  return `${Math.round(num).toLocaleString('en-US')} GFLOPS`;
}

export function formatFlopTokens(tokens, { approx = false, unit = 'tok' } = {}) {
  const num = Number(tokens);
  if (!Number.isFinite(num) || num <= 0) return '—';
  let body = '';
  if (num >= 1e12) {
    const v = num / 1e12;
    body = `${v >= 100 ? Math.round(v) : v >= 10 ? v.toFixed(1) : v.toFixed(2)}T`;
  } else if (num >= 1e9) {
    const v = num / 1e9;
    body = `${v >= 100 ? Math.round(v) : v >= 10 ? v.toFixed(1) : v.toFixed(2)}B`;
  } else if (num >= 1e6) {
    const v = num / 1e6;
    body = `${v >= 100 ? Math.round(v) : v >= 10 ? v.toFixed(1) : v.toFixed(2)}M`;
  } else if (num >= 1e3) {
    const v = num / 1e3;
    body = `${v >= 10 ? Math.round(v) : v.toFixed(1)}K`;
  } else {
    body = Math.round(num).toLocaleString('en-US');
  }
  const prefix = approx ? '~' : '';
  const suffix = unit ? ` ${unit}` : '';
  return `${prefix}${body}${suffix}`;
}

export function resolveFlopEstimatedTokens(miner) {
  if (!miner || typeof miner !== 'object') return 0;
  const direct = toNonNegNumber(miner.estimatedTokens);
  if (direct > 0) return Math.round(direct);
  return estimateFlopTokens(toNonNegNumber(miner.settledGn), miner.model, toNonNegNumber(miner.gflopsPerToken));
}

export function resolveNetworkInitialView(search = '', hash = '') {
  const params = new URLSearchParams(String(search || ''));
  const tabParam = params.get('tab');
  const t = tabParam ? tabParam.trim().toLowerCase() : '';
  if (t === 'stats' || t === 'rankings') return 'stats';
  if (t === 'verify') return 'verify';
  if (t === 'leaderboard' || t === 'sprint') return 'leaderboard';
  if (t === 'flop') return 'flop';
  const metricParam = (params.get('metric') || '').trim().toLowerCase();
  if (metricParam === 'tokens' || metricParam === 'requests') return 'stats';
  const h = String(hash || '').trim().toLowerCase();
  if (
    h === '#stats' ||
    h === '#rankings' ||
    h === '#daily-volume' ||
    h === '#market-share' ||
    h === '#top-models' ||
    h === '#router-tokens'
  ) return 'stats';
  if (h === '#verify') return 'verify';
  if (h === '#genesis-leaderboard' || h === '#join-genesis') return 'leaderboard';
  return 'flop';
}

export function formatPct(val) {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return '—';
  const pct = num > 0 && num <= 1 ? num * 100 : num;
  return `${pct.toFixed(pct >= 99.5 || pct === 0 ? 0 : 1)}%`;
}

export function formatGn(gn) {
  const num = Number(gn);
  if (!Number.isFinite(num) || num <= 0) return '—';
  if (num >= 1e12) return `${(num / 1e12).toFixed(2).replace(/\.?0+$/, '')}T G_n`;
  if (num >= 1e9) return `${(num / 1e9).toFixed(2).replace(/\.?0+$/, '')}B G_n`;
  if (num >= 1e6) return `${(num / 1e6).toFixed(2).replace(/\.?0+$/, '')}M G_n`;
  if (num >= 1e3) return `${(num / 1e3).toFixed(1).replace(/\.0$/, '')}K G_n`;
  return `${Math.round(num).toLocaleString('en-US')} G_n`;
}

export function formatAggregateCapacity(totalGflops) {
  const num = Number(totalGflops);
  if (!Number.isFinite(num) || num <= 0) return '—';
  if (num >= 1e6) return `${(num / 1e6).toFixed(2).replace(/\.?0+$/, '')} PF/s`;
  if (num >= 1e3) return `${(num / 1e3).toFixed(1).replace(/\.0$/, '')} TF/s`;
  return `${Math.round(num).toLocaleString('en-US')} GF/s`;
}

export function normalizeFlopMiner(raw, idx = 0) {
  if (!raw || typeof raw !== 'object') return null;
  const ss58Address = typeof (raw.ss58_address ?? raw.ss58Address) === 'string'
    ? (raw.ss58_address ?? raw.ss58Address).trim()
    : '';
  const rawShort = typeof (raw.ss58_short ?? raw.ss58Short) === 'string'
    ? (raw.ss58_short ?? raw.ss58Short).trim()
    : '';
  const ss58Short = rawShort || shortenSs58(ss58Address);
  const rawHandle = typeof raw.handle === 'string' ? raw.handle.trim() : '';
  const handle = rawHandle || ss58Short || ss58Address || `miner-${idx + 1}`;
  const displayHandle = typeof (raw.display_handle ?? raw.displayHandle) === 'string'
    ? (raw.display_handle ?? raw.displayHandle).trim()
    : '';
  const xHandle = cleanXHandle(raw.x_handle ?? raw.xHandle);
  const model = typeof (raw.model ?? raw.primary_model ?? raw.warm_model) === 'string'
    ? (raw.model ?? raw.primary_model ?? raw.warm_model).trim()
    : '';
  const operator = typeof (raw.operator ?? raw.operator_name ?? raw.operator_id ?? raw.operator_handle) === 'string'
    ? (raw.operator ?? raw.operator_name ?? raw.operator_id ?? raw.operator_handle).trim()
    : '';
  const passivePoints = toNonNegNumber(raw.passive_points ?? raw.passivePoints);
  const activePoints = toNonNegNumber(raw.active_points ?? raw.activePoints);
  const rawTotal = raw.total_points ?? raw.totalPoints;
  const totalPoints = rawTotal !== undefined && rawTotal !== null && rawTotal !== ''
    ? toNonNegNumber(rawTotal)
    : toNonNegNumber(passivePoints + activePoints);
  const activeTier = normalizeActiveTier(raw.active_tier ?? raw.activeTier);
  const externalUnverified = Boolean(raw.external_unverified ?? raw.externalUnverified);
  const routedCount = toInt(raw.routed_count ?? raw.routedCount);
  const routedGn = toNonNegNumber(raw.routed_gn ?? raw.routedGn);
  const rawActiveBridge = raw.active_bridge ?? raw.activeBridge ?? raw.bridge_active ?? raw.bridgeActive ?? raw.routed;
  const activeBridge = rawActiveBridge !== undefined
    ? Boolean(rawActiveBridge)
    : (routedCount > 0 || activePoints > 0 || activeTier === '5x' || activeTier === '10x');

  return {
    rank: toInt(raw.rank) || idx + 1,
    ss58Address,
    ss58Short,
    handle,
    displayHandle,
    xHandle,
    operator,
    model,
    capGflops: toNonNegNumber(raw.cap_gflops_per_sec ?? raw.cap_gflops ?? raw.capGflops),
    settledCount: toInt(raw.settled_count ?? raw.settledCount),
    settledGn: toNonNegNumber(raw.settled_gn ?? raw.settledGn),
    routedCount,
    routedGn,
    gflopsPerToken: toNonNegNumber(raw.gflops_per_token ?? raw.gflopsPerToken),
    estimatedTokens: toInt(raw.estimated_tokens ?? raw.estimatedTokens)
      || estimateFlopTokens(toNonNegNumber(raw.settled_gn ?? raw.settledGn), model, toNonNegNumber(raw.gflops_per_token ?? raw.gflopsPerToken)),
    estimatedVramGb: toInt(raw.estimated_vram_gb ?? raw.estimatedVramGb),
    estimatedTokS: toNonNegNumber(raw.estimated_tok_s ?? raw.estimatedTokS),
    ready24h: toNonNegNumber(raw.ready_24h ?? raw.ready24h),
    live7d: toNonNegNumber(raw.live_7d ?? raw.live7d),
    settleRate: toNonNegNumber(raw.settle_rate ?? raw.settleRate),
    claimStatus: normalizeClaimStatus(raw.claim_status ?? raw.claimStatus),
    passivePoints,
    activePoints,
    totalPoints,
    activeTier,
    activeMultiplier: toInt(raw.active_multiplier ?? raw.activeMultiplier),
    externalUnverified,
    activeBridge,
    latencyMs: toInt(raw.latency_ms ?? raw.latencyMs),
    totalStakeFlop: toNonNegNumber(raw.total_stake_flop ?? raw.totalStakeFlop),
    rankDelta24h: toNullableSignedInt(raw.rank_delta_24h ?? raw.rankDelta24h),
    online: raw.online !== undefined ? Boolean(raw.online) : true,
  };
}

function normalizeHighlightItem(item, minersByAddr, minersByHandle) {
  if (!item || typeof item !== 'object') return null;
  const addr = typeof (item.ss58_address ?? item.ss58Address) === 'string'
    ? (item.ss58_address ?? item.ss58Address).trim()
    : '';
  const handle = typeof item.handle === 'string' ? item.handle.trim() : '';
  const fallback = (addr && minersByAddr.get(addr)) || (handle && minersByHandle.get(handle)) || null;
  const merged = { ...(fallback || {}), ...item };
  if (fallback && !merged.ss58_address && !merged.ss58Address) merged.ss58Address = fallback.ss58Address;
  if (fallback && !merged.ss58_short && !merged.ss58Short) merged.ss58Short = fallback.ss58Short;
  if (fallback && !merged.handle) merged.handle = fallback.handle;
  if (fallback && !merged.model) merged.model = fallback.model;
  if (fallback && merged.online === undefined) merged.online = fallback.online;
  return normalizeFlopMiner(merged);
}

export function normalizeFlopHighlights(rawHighlights, miners = []) {
  const list = Array.isArray(miners) ? miners : [];
  const minersByAddr = new Map(list.filter((m) => m.ss58Address).map((m) => [m.ss58Address, m]));
  const minersByHandle = new Map(list.filter((m) => m.handle).map((m) => [m.handle, m]));
  const raw = rawHighlights && typeof rawHighlights === 'object' ? rawHighlights : null;

  const pickList = (snakeKey, camelKey, deriveFn) => {
    const serverArr = raw && (Array.isArray(raw[snakeKey])
      ? raw[snakeKey]
      : Array.isArray(raw[camelKey])
        ? raw[camelKey]
        : null);
    if (serverArr) {
      return serverArr
        .map((item) => normalizeHighlightItem(item, minersByAddr, minersByHandle))
        .filter((item) => item && (item.ss58Address || item.handle))
        .slice(0, 3);
    }
    return deriveFn(list).slice(0, 3);
  };

  return {
    fastestRigs: pickList('fastest_rigs', 'fastestRigs', (arr) =>
      arr
        .filter((m) => m.capGflops > 0)
        .slice()
        .sort((a, b) => b.capGflops - a.capGflops || b.totalPoints - a.totalPoints)),
    topClaimed: pickList('top_claimed', 'topClaimed', (arr) =>
      arr
        .filter((m) => m.claimStatus === 'claimed')
        .slice()
        .sort((a, b) => b.totalPoints - a.totalPoints || b.capGflops - a.capGflops)),
    topUnclaimed: pickList('top_unclaimed', 'topUnclaimed', (arr) =>
      arr
        .filter((m) => m.claimStatus === 'unclaimed')
        .slice()
        .sort((a, b) => b.totalPoints - a.totalPoints || b.capGflops - a.capGflops)),
  };
}

function normalizeFlopRace(rawRace, minersByAddr, minersByHandle) {
  if (!rawRace || typeof rawRace !== 'object' || !Array.isArray(rawRace.days) || !Array.isArray(rawRace.lines)) {
    return null;
  }
  const days = rawRace.days.map((d) => String(d)).filter(Boolean);
  const lines = rawRace.lines
    .filter((line) => line && typeof line === 'object')
    .map((line, idx) => {
      const ss58Address = typeof (line.ss58_address ?? line.ss58Address) === 'string'
        ? (line.ss58_address ?? line.ss58Address).trim()
        : '';
      const rawShort = typeof (line.ss58_short ?? line.ss58Short) === 'string'
        ? (line.ss58_short ?? line.ss58Short).trim()
        : '';
      const rawHandle = typeof line.handle === 'string' ? line.handle.trim() : '';
      const fallback = (ss58Address && minersByAddr.get(ss58Address)) || (rawHandle && minersByHandle.get(rawHandle)) || null;
      const ss58Short = rawShort || fallback?.ss58Short || shortenSs58(ss58Address);
      const handle = rawHandle || fallback?.handle || ss58Short || ss58Address || `miner-${idx + 1}`;
      const rawDisplay = line.displayHandle ?? line.display_handle ?? fallback?.displayHandle ?? '';
      const rawPts = Array.isArray(line.points)
        ? line.points
        : Array.isArray(line.daily_points)
          ? line.daily_points
          : Array.isArray(line.series)
            ? line.series
            : Array.isArray(line.values)
              ? line.values
              : [];
      const rankNow = toInt(line.rankNow ?? line.rank_now) || idx + 1;
      const bestRank = toInt(line.bestRank ?? line.best_rank) || rankNow;
      return {
        ss58Address: ss58Address || fallback?.ss58Address || '',
        ss58Short,
        handle,
        displayHandle: typeof rawDisplay === 'string' ? rawDisplay.trim() : '',
        model: typeof (line.model ?? fallback?.model) === 'string' ? (line.model ?? fallback?.model).trim() : '',
        claimStatus: normalizeClaimStatus(line.claim_status ?? line.claimStatus ?? fallback?.claimStatus),
        rankNow,
        bestRank,
        daysAtTop: toInt(line.daysAtTop ?? line.days_at_top),
        points: rawPts.map((v) => toNonNegNumber(v)),
      };
    });

  if (!days.length || !lines.length) return null;
  return { days, lines };
}

export function normalizeFlopSources(rawSources) {
  if (!Array.isArray(rawSources)) return [];
  return rawSources
    .filter((s) => s && typeof s === 'object' && typeof s.name === 'string' && s.name.trim())
    .map((s) => ({
      name: s.name.trim(),
      ok: Boolean(s.ok),
      count: toInt(s.count),
      updatedAt: typeof (s.updated_at ?? s.updatedAt) === 'string' ? (s.updated_at ?? s.updatedAt).trim() : '',
      error: typeof s.error === 'string' ? s.error.trim() : '',
      fallback: Boolean(s.fallback),
    }));
}

export function deriveFlopCoverage(flopView, genesisView = null) {
  const gSum = genesisView?.summary || null;
  if (flopView && flopView.status === 'success') {
    const sum = flopView.summary || {};
    const miners = Array.isArray(flopView.miners) ? flopView.miners : [];
    const sources = Array.isArray(flopView.sources) ? flopView.sources : [];
    const minerSources = sources.filter((s) => s.name !== 'flopmesh_network_map');
    const sybilMapSource = sources.find((s) => s.name === 'flopmesh_network_map') || null;
    const externalUnverifiedCount = miners.filter((m) => m.externalUnverified).length;
    const activeBridgeFallback = miners.filter((m) => m.activeBridge || m.activePoints > 0).length;
    const totalIndexed = flopView.totalIndexed ?? sum.totalIndexed ?? sum.indexedMiners ?? miners.length;
    const sybilFiltered = flopView.sybilFiltered ?? sum.sybilExcludedCount ?? sum.washExcludedMiners ?? 0;
    const eligibleCount = flopView.eligibleCount ?? sum.eligibleMiners ?? miners.length;
    const activeBridgeCount = flopView.activeBridgeCount !== undefined
      ? flopView.activeBridgeCount
      : (sum.activeBridgeCount !== undefined ? sum.activeBridgeCount : activeBridgeFallback);
    return {
      available: true,
      hasV2Fields: Boolean(flopView.hasV2Coverage),
      sources,
      minerSources,
      sybilMapOperatorsExcluded: sybilMapSource ? sybilMapSource.count : 0,
      totalIndexed,
      sybilFiltered,
      eligibleCount,
      activeBridgeCount,
      externalUnverifiedCount,
      claimedMiners: sum.claimedMiners ?? miners.filter((m) => m.claimStatus === 'claimed').length,
      methodologyVersion: flopView.methodology?.version || (flopView.hasV2Coverage ? 'flop-pioneer-v2' : 'flop-pioneer-v1'),
      freshness: flopView.freshness || 'fresh',
    };
  }
  if (gSum && (gSum.flopNodes > 0 || (gSum.eligibleNodesTotal ?? 0) > 0)) {
    const flopNodes = Array.isArray(genesisView?.nodes)
      ? genesisView.nodes.filter((n) => n.hardwareClass === 'flop' || n.source === 'flop')
      : [];
    const flopCount = gSum.flopNodes || flopNodes.length;
    return {
      available: flopCount > 0,
      hasV2Fields: false,
      sources: [],
      minerSources: [],
      sybilMapOperatorsExcluded: 0,
      totalIndexed: flopCount,
      sybilFiltered: 0,
      eligibleCount: flopCount,
      activeBridgeCount: flopNodes.filter((n) => n.activeBridge || n.claimStatus === 'claimed').length,
      externalUnverifiedCount: flopNodes.filter((n) => n.externalUnverified).length,
      claimedMiners: gSum.flopClaimedNodes || 0,
      methodologyVersion: 'flop-pioneer-v1',
      freshness: genesisView?.freshness || 'fresh',
    };
  }
  return {
    available: false,
    hasV2Fields: false,
    sources: [],
    minerSources: [],
    sybilMapOperatorsExcluded: 0,
    totalIndexed: 0,
    sybilFiltered: 0,
    eligibleCount: 0,
    activeBridgeCount: 0,
    externalUnverifiedCount: 0,
    claimedMiners: 0,
    methodologyVersion: '',
    freshness: 'idle',
  };
}

export function normalizeFlopPayload(payload, { nowMs = Date.now() } = {}) {
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.miners)) {
    return null;
  }

  const generatedAt = typeof (payload.generated_at ?? payload.generatedAt) === 'string'
    ? (payload.generated_at ?? payload.generatedAt)
    : '';
  const staleAfter = typeof (payload.stale_after ?? payload.staleAfter) === 'string'
    ? (payload.stale_after ?? payload.staleAfter)
    : '';
  const staleAfterMs = staleAfter ? Date.parse(staleAfter) : NaN;
  const freshness = Number.isFinite(staleAfterMs) && nowMs > staleAfterMs ? 'stale' : 'fresh';

  const miners = payload.miners
    .map((m, idx) => normalizeFlopMiner(m, idx))
    .filter(Boolean);

  const rawSummary = payload.summary && typeof payload.summary === 'object' ? payload.summary : {};
  const claimedCount = miners.filter((m) => m.claimStatus === 'claimed').length;
  const unclaimedCount = miners.filter((m) => m.claimStatus === 'unclaimed').length;
  const sources = normalizeFlopSources(payload.sources);

  const rawTotalIndexed = payload.total_indexed ?? payload.totalIndexed ?? rawSummary.total_indexed ?? rawSummary.totalIndexed;
  const rawSybilFiltered = payload.sybil_filtered ?? payload.sybilFiltered ?? rawSummary.sybil_excluded_count ?? rawSummary.sybilExcludedCount;
  const rawEligibleCount = payload.eligible_count ?? payload.eligibleCount ?? rawSummary.eligible_count ?? rawSummary.eligibleCount;
  const rawActiveBridgeCount = payload.active_bridge_count ?? payload.activeBridgeCount ?? rawSummary.active_bridge_count ?? rawSummary.activeBridgeCount;

  const hasV2Coverage = Boolean(
    sources.length > 0
    || rawTotalIndexed !== undefined
    || rawSybilFiltered !== undefined
    || rawEligibleCount !== undefined
    || rawActiveBridgeCount !== undefined
    || miners.some((m) => m.externalUnverified),
  );

  const indexedMiners = toInt(rawTotalIndexed ?? rawSummary.indexed_miners ?? rawSummary.indexedMiners) || miners.length;
  const washExcludedMiners = toInt(rawSummary.wash_excluded_miners ?? rawSummary.washExcludedMiners);
  const sybilExcludedCount = rawSybilFiltered !== undefined ? toInt(rawSybilFiltered) : washExcludedMiners;
  const eligibleMiners = rawEligibleCount !== undefined
    ? toInt(rawEligibleCount)
    : (toInt(rawSummary.eligible_miners ?? rawSummary.eligibleMiners) || miners.length);
  const activeBridgeCount = rawActiveBridgeCount !== undefined
    ? toInt(rawActiveBridgeCount)
    : miners.filter((m) => m.activeBridge || m.activePoints > 0).length;

  const rawSeason = rawSummary.season ?? payload.season;
  const season = rawSeason !== undefined && rawSeason !== null && String(rawSeason).trim() !== ''
    ? rawSeason
    : 'Pioneer Season 1';

  const summary = {
    indexedMiners,
    totalIndexed: indexedMiners,
    eligibleMiners,
    claimedMiners: (rawSummary.claimed_miners ?? rawSummary.claimedMiners) !== undefined
      ? toInt(rawSummary.claimed_miners ?? rawSummary.claimedMiners)
      : claimedCount,
    unclaimedMiners: (rawSummary.unclaimed_miners ?? rawSummary.unclaimedMiners) !== undefined
      ? toInt(rawSummary.unclaimed_miners ?? rawSummary.unclaimedMiners)
      : unclaimedCount,
    washExcludedMiners,
    sybilExcludedCount,
    activeBridgeCount,
    dailyPassiveBudget: toNonNegNumber(rawSummary.daily_passive_budget ?? rawSummary.dailyPassiveBudget),
    totalPassivePoints: toNonNegNumber(rawSummary.total_passive_points ?? rawSummary.totalPassivePoints),
    totalActivePoints: toNonNegNumber(rawSummary.total_active_points ?? rawSummary.totalActivePoints),
    season,
  };

  const minersByAddr = new Map(miners.filter((m) => m.ss58Address).map((m) => [m.ss58Address, m]));
  const minersByHandle = new Map(miners.filter((m) => m.handle).map((m) => [m.handle, m]));

  const highlights = normalizeFlopHighlights(payload.highlights, miners);
  const race = normalizeFlopRace(payload.race, minersByAddr, minersByHandle);

  const rawMethod = payload.methodology && typeof payload.methodology === 'object' ? payload.methodology : null;
  const defaultVersion = hasV2Coverage ? 'flop-pioneer-v2' : 'flop-pioneer-v1';
  const methodology = rawMethod
    ? {
        version: typeof rawMethod.version === 'string' && rawMethod.version.trim()
          ? rawMethod.version.trim()
          : defaultVersion,
        rules: Array.isArray(rawMethod.rules)
          ? rawMethod.rules.map((r) => String(r)).filter(Boolean)
          : (typeof rawMethod.rules === 'string' && rawMethod.rules.trim() ? [rawMethod.rules.trim()] : []),
      }
    : null;

  return {
    status: 'success',
    freshness,
    generatedAt,
    staleAfterMs: Number.isFinite(staleAfterMs) ? staleAfterMs : null,
    hasV2Coverage,
    sources,
    totalIndexed: indexedMiners,
    sybilFiltered: sybilExcludedCount,
    eligibleCount: eligibleMiners,
    activeBridgeCount,
    summary,
    miners,
    highlights,
    race,
    methodology,
  };
}

const EPHEMERAL_TUNNEL_SUFFIXES = [
  '.trycloudflare.com',
  '.ngrok-free.app',
  '.ngrok-free.dev',
  '.ngrok.io',
  '.ngrok.app',
  '.ngrok.com',
  '.loca.lt',
  '.serveo.net',
];

function planckToFlop(value) {
  if (value === null || value === undefined || value === '') return 0;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n >= 1e12 ? n / 1e18 : n;
}

function isEphemeralEndpointOrigin(origin) {
  if (typeof origin !== 'string' || !origin.trim()) return false;
  try {
    const host = new URL(origin.trim()).hostname.toLowerCase();
    return EPHEMERAL_TUNNEL_SUFFIXES.some((suffix) => host.endsWith(suffix));
  } catch {
    return true;
  }
}

function effectiveSnapshotOffers(raw) {
  if (Array.isArray(raw.offers)) return raw.offers.length;
  const n = Number(raw.offers ?? raw.offersCount ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function effectiveSnapshotStake(raw) {
  const direct = planckToFlop(raw.totalStake ?? raw.total_stake);
  if (direct > 0) return direct;
  const st = raw.stake;
  if (!st || typeof st !== 'object') return 0;
  const nested = planckToFlop(st.totalFlop ?? st.total);
  if (nested > 0) return nested;
  const self = planckToFlop(st.self);
  const ext = Math.max(planckToFlop(st.delegated), planckToFlop(st.sponsored));
  return self + ext;
}

export function normalizeFlopCatalogSnapshot(snapshot, { nowMs = Date.now() } = {}) {
  if (!snapshot || typeof snapshot !== 'object' || !Array.isArray(snapshot.miners)) {
    return null;
  }

  const gflopsPerTokenByModel = new Map();
  if (Array.isArray(snapshot.models)) {
    for (const mod of snapshot.models) {
      if (!mod || typeof mod !== 'object') continue;
      const modName = typeof mod.name === 'string' ? mod.name.trim().toLowerCase() : '';
      const gpt = Number(mod.registry?.gflopsPerToken ?? mod.gflopsPerToken ?? 0);
      if (modName && Number.isFinite(gpt) && gpt > 0) {
        gflopsPerTokenByModel.set(modName, gpt);
      }
    }
  }

  const rawMiners = snapshot.miners;
  const seenAccounts = new Set();
  const eligible = [];
  let washExcludedMiners = 0;

  for (const raw of rawMiners) {
    if (!raw || typeof raw !== 'object') continue;
    const account = typeof raw.account === 'string' ? raw.account.trim() : '';
    if (!account || seenAccounts.has(account)) continue;
    seenAccounts.add(account);

    if (String(raw.keyBinding?.status || '').trim().toLowerCase() !== 'bound') continue;
    if (String(raw.status || '').trim().toLowerCase() !== 'ok' || raw.active !== true) continue;

    const ep0 = Array.isArray(raw.endpoints) && raw.endpoints.length > 0 ? raw.endpoints[0] : null;
    if (!ep0 || String(ep0.status || '').trim().toLowerCase() !== 'ok' || isEphemeralEndpointOrigin(ep0.origin)) {
      continue;
    }

    if (effectiveSnapshotOffers(raw) < 1) continue;
    if (planckToFlop(raw.minEscrow) > 25) continue;

    const stakeFlop = effectiveSnapshotStake(raw);
    if (stakeFlop < 1000) continue;

    const cal = raw.calibration;
    const capGflops = Number(cal?.capGflopsPerSec ?? raw.capGflopsPerSec ?? 0);
    if (!cal?.leaseActive || Number(cal.verifiedJobs || 0) < 8 || capGflops < 25000) {
      continue;
    }

    const ready24h = Number(raw.uptime?.ready24h ?? 0);
    const live7d = Number(raw.uptime?.live7d ?? 0);
    if (ready24h < 0.80 || live7d < 0.70) continue;

    const rel = raw.reliability;
    if (!rel || typeof rel !== 'object') continue;
    const penalties = Number(rel.slashes || 0)
      + Number(rel.disputes || 0)
      + Number(rel.disputesOpened || 0)
      + Number(rel.fraud || 0)
      + Number(rel.fraudUpheld || 0)
      + Number(rel.degraded || 0)
      + Number(rel.voided || 0);
    if (penalties > 0) continue;

    const settled = Number(rel.settled || 0);
    if (settled < 10) continue;

    const attempts = settled
      + Number(rel.timeouts || 0)
      + Number(rel.forceOpenExpired || 0)
      + Number(rel.offerOpenFailed || 0);
    const settleRate = attempts > 0 ? settled / attempts : 0;
    if (settleRate < 0.55) continue;

    const channelsOpened = Number(rel.channelsOpened || 0);
    if (channelsOpened > 0 && Number(rel.forceOpenExpired || 0) / channelsOpened >= 0.70) {
      continue;
    }

    const gn = Number(rel.gnTotal ?? rel.gn ?? rel.settledGn ?? 0);
    const paidFlop = Number(rel.paidFlop || 0) || planckToFlop(rel.settledMinerPaid);
    if ((gn > 0 && (paidFlop / gn) > 0.008 && paidFlop > 2000) || (gn <= 0 && paidFlop > 2000)) {
      washExcludedMiners++;
      continue;
    }

    const model = typeof raw.model === 'string' ? raw.model.trim() : '';
    const gflopsPerToken = gflopsPerTokenByModel.get(model.toLowerCase()) || 0;
    const estimatedTokens = estimateFlopTokens(gn, model, gflopsPerToken);
    const estimatedVramGb = deriveFlopVramGb(model, capGflops);
    const estimatedTokS = deriveFlopTokS(model, capGflops);
    const unifiedPoints = computeFlopUnifiedPoints({
      capGflops,
      vramGb: estimatedVramGb,
      estTokS: estimatedTokS,
      model,
      ready24h,
      live7d,
      settledGn: gn,
      settleRate,
    });

    const ss58Short = shortenSs58(account);
    const rawHandle = typeof raw.handle === 'string' && raw.handle.trim()
      ? raw.handle.trim()
      : (typeof raw.moniker === 'string' && raw.moniker.trim() ? raw.moniker.trim() : ss58Short);

    eligible.push({
      rank: 0,
      ss58Address: account,
      ss58Short,
      handle: rawHandle,
      displayHandle: '',
      xHandle: '',
      operator: '',
      model,
      capGflops: Math.round(capGflops * 100) / 100,
      settledCount: Math.round(settled),
      settledGn: Math.round(gn),
      gflopsPerToken,
      estimatedTokens,
      estimatedVramGb,
      estimatedTokS,
      ready24h,
      live7d,
      settleRate,
      claimStatus: 'unclaimed',
      passivePoints: unifiedPoints,
      activePoints: 0,
      totalPoints: unifiedPoints,
      activeTier: '',
      activeMultiplier: 1,
      externalUnverified: false,
      activeBridge: false,
      latencyMs: toInt(ep0.latencyMs),
      totalStakeFlop: Math.round(stakeFlop * 100) / 100,
      rankDelta24h: null,
      online: true,
    });
  }

  eligible.sort((a, b) => {
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
    if (b.settledGn !== a.settledGn) return b.settledGn - a.settledGn;
    if (b.capGflops !== a.capGflops) return b.capGflops - a.capGflops;
    return a.ss58Address.localeCompare(b.ss58Address);
  });

  for (let i = 0; i < eligible.length; i++) {
    eligible[i].rank = i + 1;
  }

  const totalPassivePoints = Math.round(eligible.reduce((acc, m) => acc + m.passivePoints, 0) * 100) / 100;
  const generatedAt = typeof snapshot.generatedAt === 'string' ? snapshot.generatedAt : new Date(nowMs).toISOString();

  return {
    status: 'success',
    freshness: 'fresh',
    generatedAt,
    staleAfterMs: null,
    hasV2Coverage: false,
    sources: [{ name: 'firstset', ok: true, count: rawMiners.length, updatedAt: generatedAt, error: '', fallback: true }],
    totalIndexed: rawMiners.length,
    sybilFiltered: washExcludedMiners,
    eligibleCount: eligible.length,
    activeBridgeCount: 0,
    summary: {
      indexedMiners: rawMiners.length,
      totalIndexed: rawMiners.length,
      eligibleMiners: eligible.length,
      claimedMiners: 0,
      unclaimedMiners: eligible.length,
      washExcludedMiners,
      sybilExcludedCount: washExcludedMiners,
      activeBridgeCount: 0,
      dailyPassiveBudget: 1500,
      totalPassivePoints,
      totalActivePoints: 0,
      season: 'Season 1',
    },
    miners: eligible,
    highlights: normalizeFlopHighlights(null, eligible),
    race: null,
    methodology: null,
  };
}

export function flopErrorView(err, previousView = null) {
  const message = err && err.message ? err.message : 'FLOP leaderboard temporarily unavailable';
  if (previousView && previousView.status === 'success') {
    return {
      ...previousView,
      freshness: 'stale',
      error: message,
    };
  }
  return {
    status: 'error',
    freshness: 'error',
    error: message,
    summary: null,
    miners: [],
  };
}

export function filterFlopMiners(miners, { filter = 'all', model = 'all', query = '' } = {}) {
  if (!Array.isArray(miners)) return [];
  const normFilter = String(filter || 'all').toLowerCase();
  const normModel = String(model || 'all').trim().toLowerCase();
  const q = String(query || '').trim().toLowerCase();
  const qClean = q.replace(/^@+/, '');

  return miners.filter((m) => {
    if (!m || typeof m !== 'object') return false;
    if (normFilter === 'unclaimed' && m.claimStatus !== 'unclaimed') return false;
    if (normFilter === 'claimed' && m.claimStatus !== 'claimed') return false;
    if (normModel && normModel !== 'all' && String(m.model || '').toLowerCase() !== normModel) return false;
    if (!q) return true;

    const ss58 = String(m.ss58Address || '').toLowerCase();
    const ss58Short = String(m.ss58Short || '').toLowerCase();
    const handle = String(m.handle || '').toLowerCase();
    const display = String(m.displayHandle || '').toLowerCase();
    const operator = String(m.operator || '').toLowerCase();
    const x = String(m.xHandle || '').toLowerCase();
    const mdl = String(m.model || '').toLowerCase();

    return (
      ss58.includes(q)
      || ss58Short.includes(q)
      || handle.includes(q)
      || display.includes(q)
      || (operator && operator.includes(q))
      || mdl.includes(q)
      || (qClean && x && x.includes(qClean))
    );
  });
}

export function computeFlopDirectoryStats(miners) {
  const list = Array.isArray(miners) ? miners.filter((m) => m && typeof m === 'object') : [];
  let totalSettledGn = 0;
  let totalEstimatedTokens = 0;
  let totalCapGflops = 0;
  let totalSessions = 0;
  let claimedCount = 0;
  let activeBridgeCount = 0;
  const modelCounts = {};

  for (const m of list) {
    totalSettledGn += toNonNegNumber(m.settledGn);
    totalEstimatedTokens += resolveFlopEstimatedTokens(m);
    totalCapGflops += toNonNegNumber(m.capGflops);
    totalSessions += toInt(m.settledCount);
    if (m.claimStatus === 'claimed') claimedCount += 1;
    if (m.activeBridge || m.activePoints > 0 || m.activeTier === '5x' || m.activeTier === '10x') {
      activeBridgeCount += 1;
    }
    const model = typeof m.model === 'string' ? m.model.trim() : '';
    if (model) {
      modelCounts[model] = (Object.hasOwn(modelCounts, model) ? modelCounts[model] : 0) + 1;
    }
  }

  return {
    totalMiners: list.length,
    totalSettledGn,
    totalEstimatedTokens,
    totalCapGflops,
    totalSessions,
    claimedCount,
    activeBridgeCount,
    modelCounts,
  };
}

export function sortFlopDirectoryMiners(miners, sortBy = 'tokens') {
  if (!Array.isArray(miners)) return [];
  const mode = String(sortBy || 'tokens').toLowerCase();
  const byAddr = (a, b) => String(a.ss58Address || a.handle || '').localeCompare(String(b.ss58Address || b.handle || ''));

  return miners.filter((m) => m && typeof m === 'object').slice().sort((a, b) => {
    if (mode === 'capacity') {
      if (b.capGflops !== a.capGflops) return b.capGflops - a.capGflops;
      if (b.settledGn !== a.settledGn) return b.settledGn - a.settledGn;
      if (b.settledCount !== a.settledCount) return b.settledCount - a.settledCount;
      return byAddr(a, b);
    }
    if (mode === 'sessions') {
      if (b.settledCount !== a.settledCount) return b.settledCount - a.settledCount;
      if (b.settledGn !== a.settledGn) return b.settledGn - a.settledGn;
      if (b.capGflops !== a.capGflops) return b.capGflops - a.capGflops;
      return byAddr(a, b);
    }
    if (mode === 'uptime') {
      if (b.ready24h !== a.ready24h) return b.ready24h - a.ready24h;
      if (b.settleRate !== a.settleRate) return b.settleRate - a.settleRate;
      if (b.settledGn !== a.settledGn) return b.settledGn - a.settledGn;
      return byAddr(a, b);
    }
    if (mode === 'settled_gn') {
      if (b.settledGn !== a.settledGn) return b.settledGn - a.settledGn;
      if (b.capGflops !== a.capGflops) return b.capGflops - a.capGflops;
      if (b.settledCount !== a.settledCount) return b.settledCount - a.settledCount;
      return byAddr(a, b);
    }
    // Default: 'tokens'
    const aTok = resolveFlopEstimatedTokens(a);
    const bTok = resolveFlopEstimatedTokens(b);
    if (bTok !== aTok) return bTok - aTok;
    if (b.settledGn !== a.settledGn) return b.settledGn - a.settledGn;
    if (b.capGflops !== a.capGflops) return b.capGflops - a.capGflops;
    if (b.settledCount !== a.settledCount) return b.settledCount - a.settledCount;
    return byAddr(a, b);
  });
}

export function filterFlopDirectoryMiners(miners, { filter = 'all', model = 'all', query = '' } = {}) {
  if (!Array.isArray(miners)) return [];
  const normFilter = String(filter || 'all').toLowerCase();
  const normModel = String(model || 'all').trim().toLowerCase();
  const q = String(query || '').trim().toLowerCase();
  const qClean = q.replace(/^@+/, '');

  return miners.filter((m) => {
    if (!m || typeof m !== 'object') return false;
    if (normFilter === 'active_bridge') {
      const routed = Boolean(m.activeBridge || m.activePoints > 0 || m.activeTier === '5x' || m.activeTier === '10x');
      if (!routed) return false;
    } else if (normFilter === 'claimed' && m.claimStatus !== 'claimed') {
      return false;
    } else if (normFilter === 'unclaimed' && m.claimStatus === 'claimed') {
      return false;
    }

    if (normModel && normModel !== 'all' && String(m.model || '').trim().toLowerCase() !== normModel) {
      return false;
    }
    if (!q) return true;

    const ss58 = String(m.ss58Address || '').toLowerCase();
    const ss58Short = String(m.ss58Short || '').toLowerCase();
    const handle = String(m.handle || '').toLowerCase();
    const display = String(m.displayHandle || '').toLowerCase();
    const operator = String(m.operator || '').toLowerCase();
    const x = String(m.xHandle || '').toLowerCase();
    const mdl = String(m.model || '').toLowerCase();

    return (
      ss58.includes(q)
      || ss58Short.includes(q)
      || handle.includes(q)
      || display.includes(q)
      || (operator && operator.includes(q))
      || mdl.includes(q)
      || (qClean && x && x.includes(qClean))
    );
  });
}

export function buildFlopDirectoryHighlights(miners) {
  const list = Array.isArray(miners) ? miners.filter((m) => m && typeof m === 'object') : [];
  return {
    topTokens: sortFlopDirectoryMiners(list.filter((m) => resolveFlopEstimatedTokens(m) > 0), 'tokens').slice(0, 3),
    topSettledGn: sortFlopDirectoryMiners(list.filter((m) => m.settledGn > 0), 'settled_gn').slice(0, 3),
    fastestRigs: sortFlopDirectoryMiners(list.filter((m) => m.capGflops > 0), 'capacity').slice(0, 3),
    topSessions: sortFlopDirectoryMiners(list.filter((m) => m.settledCount > 0), 'sessions').slice(0, 3),
  };
}

export function buildFlopShareToXUrl(miner, rank) {
  const name = displayFlopMinerName(miner) || 'FLOP Miner';
  const r = toInt(rank || miner?.rank) || 1;
  const model = typeof miner?.model === 'string' && miner.model.trim() ? ` (${miner.model.trim()})` : '';
  const metrics = [];
  const estTok = resolveFlopEstimatedTokens(miner);
  if (estTok > 0) metrics.push(`${formatFlopTokens(estTok, { unit: 'tokens' })} est.`);
  if (toNonNegNumber(miner?.capGflops) > 0) metrics.push(formatTflopsClean(miner.capGflops));
  if (!metrics.length && toNonNegNumber(miner?.totalPoints) > 0) metrics.push(`${formatPoints(miner.totalPoints)} pts`);
  const metricStr = metrics.length ? ` · ${metrics.join(' · ')}` : '';
  const text = `Ranked #${r} on the Malibu FLOP Network Directory: ${name}${model}${metricStr}. Claiming unlocks 2× Malibu routing priority and 5× active points: https://malibu.tech/network/`;
  return `https://x.com/intent/tweet?text=${encodeURIComponent(text)}`;
}

function cleanBaseUrl(baseUrl) {
  return String(baseUrl || '').replace(/\/+$/, '');
}

async function flopRequest(url, { method = 'GET', apiKey = '', body = undefined } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const res = await fetch(url, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      (typeof payload?.error === 'string' ? payload.error : payload?.error?.message)
      || payload?.message
      || `HTTP ${res.status}`;
    const err = new Error(msg);
    err.status = res.status;
    err.code = payload?.error?.code || payload?.code || '';
    err.body = payload;
    throw err;
  }
  return payload;
}

export async function requestFlopChallenge(baseUrl, { action = 'claim', ss58Address, apiKey = '' } = {}) {
  const base = cleanBaseUrl(baseUrl);
  const useAuth = action !== 'opt_out' && Boolean(apiKey);
  return flopRequest(`${base}/v1/flop/claim/challenge`, {
    method: 'POST',
    apiKey: useAuth ? apiKey : '',
    body: {
      action,
      ss58_address: ss58Address,
    },
  });
}

export async function submitFlopClaim(
  baseUrl,
  { nonce, ss58Address, signatureHex, displayHandle = '', xHandle = '', apiKey = '' } = {},
) {
  const base = cleanBaseUrl(baseUrl);
  const cleanDisplay = String(displayHandle || '').trim();
  const cleanX = cleanXHandle(xHandle);
  return flopRequest(`${base}/v1/flop/claim`, {
    method: 'POST',
    apiKey,
    body: {
      nonce,
      ss58_address: ss58Address,
      signature_hex: signatureHex,
      ...(cleanDisplay ? { display_handle: cleanDisplay } : {}),
      ...(cleanX ? { x_handle: cleanX } : {}),
    },
  });
}

export async function submitFlopOptOut(baseUrl, { nonce, ss58Address, signatureHex } = {}) {
  const base = cleanBaseUrl(baseUrl);
  return flopRequest(`${base}/v1/flop/opt-out`, {
    method: 'POST',
    body: {
      nonce,
      ss58_address: ss58Address,
      signature_hex: signatureHex,
    },
  });
}

export async function updateFlopProfile(
  baseUrl,
  { ss58Address, displayHandle = '', xHandle = '', apiKey = '' } = {},
) {
  const base = cleanBaseUrl(baseUrl);
  return flopRequest(`${base}/v1/flop/profile`, {
    method: 'PUT',
    apiKey,
    body: {
      ss58_address: ss58Address,
      display_handle: String(displayHandle || '').trim(),
      x_handle: cleanXHandle(xHandle),
    },
  });
}

export async function fetchMyFlopMiners(baseUrl, { apiKey = '' } = {}) {
  const base = cleanBaseUrl(baseUrl);
  return flopRequest(`${base}/v1/flop/my-miners`, {
    method: 'GET',
    apiKey,
  });
}

function utf8ToHex(str) {
  const bytes = new TextEncoder().encode(String(str || ''));
  return '0x' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

const PREFERRED_WEB3_WALLETS = ['polkadot-js', 'talisman', 'subwallet-js'];

export async function signWithInjectedWeb3(ss58Address, message) {
  const injected = (typeof window !== 'undefined' ? window.injectedWeb3 : globalThis?.injectedWeb3) || null;
  if (!injected || typeof injected !== 'object') {
    throw new Error('No Polkadot wallet extension detected (Polkadot.js, Talisman, or SubWallet). Use the subkey sign CLI fallback below.');
  }

  const orderedKeys = [
    ...PREFERRED_WEB3_WALLETS.filter((k) => injected[k]),
    ...Object.keys(injected).filter((k) => !PREFERRED_WEB3_WALLETS.includes(k)),
  ];

  if (!orderedKeys.length) {
    throw new Error('No Polkadot wallet extension detected (Polkadot.js, Talisman, or SubWallet). Use the subkey sign CLI fallback below.');
  }

  const targetAddr = String(ss58Address || '').trim();
  const payloadHex = utf8ToHex(message);
  let lastEnableError = null;
  let sawAnyAccounts = false;

  for (const walletKey of orderedKeys) {
    const provider = injected[walletKey];
    if (!provider || typeof provider.enable !== 'function') continue;

    let extension;
    try {
      extension = await provider.enable('Malibu Network');
    } catch (err) {
      lastEnableError = err;
      continue;
    }

    const accountsApi = extension?.accounts;
    const signer = extension?.signer;
    if (!accountsApi || typeof accountsApi.get !== 'function' || !signer || typeof signer.signRaw !== 'function') {
      continue;
    }

    const accounts = await accountsApi.get();
    if (Array.isArray(accounts) && accounts.length > 0) sawAnyAccounts = true;
    const match = Array.isArray(accounts)
      ? accounts.find((acc) => String(acc?.address || '').trim() === targetAddr)
      : null;

    if (!match) continue;

    try {
      const signed = await signer.signRaw({
        address: match.address,
        data: payloadHex,
        type: 'bytes',
      });
      if (!signed?.signature) {
        throw new Error(`${walletKey} returned an empty signature.`);
      }
      return {
        signatureHex: signed.signature,
        walletName: walletKey,
        address: match.address,
      };
    } catch (err) {
      throw new Error(err?.message || `Wallet signature cancelled in ${walletKey}. You can retry or use subkey sign below.`);
    }
  }

  if (sawAnyAccounts) {
    throw new Error(`Address ${shortenSs58(targetAddr)} was not found in your unlocked Polkadot wallet accounts. Switch accounts or use subkey sign below.`);
  }
  if (lastEnableError) {
    throw new Error(lastEnableError?.message || 'Wallet authorization was declined. Unlock your extension or use subkey sign below.');
  }
  throw new Error('No unlocked Polkadot wallet account found. Unlock Polkadot.js / Talisman / SubWallet or use subkey sign below.');
}
