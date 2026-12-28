const DEFAULT_SLOTS_TOTAL = 100;
export const SPRINT_ANCHOR_ISO = '2026-12-08T00:00:00Z';
export const SPRINT_DURATION_MS = 7 * 24 * 60 * 60 * 1000;
export const DEFAULT_PAGE_SIZE = 50;
const SHOWABLE_USDC_BUCKETS = new Set([
  '$10-$100',
  '$100-$1K',
  '$1K-$10K',
  '$1K+',
  '$10K+',
]);

const FLOP_GFLOPS_PER_TOKEN = {
  'qwen/qwen3-8b': 17,
  'qwen/qwen3-14b': 30,
  'qwen/qwen3-4b': 9,
  'qwen/qwen3-1.7b': 4,
  'qwen/qwen3-32b-fp8': 66,
  'qwen/qwen2.5-14b-instruct': 30,
  'qwen/qwen2.5-coder-7b-instruct': 16,
  'qwen/qwen2.5-7b-instruct': 16,
  'deepseek-ai/deepseek-v4.1-flash-1017': 33,
  'nousresearch/arete-27b': 52,
  'qwen/qwen3-30b-a3b-fp8': 7,
  'qwen/qwen3-30b-a3b-instruct-2507-fp8': 7,
  'qwen/qwen3-coder-30b-a3b-instruct-fp8': 7,
  'qwen/qwen3.8-27b': 52,
};

function parseModelParamsB(model) {
  const m = /(\d+(?:\.\d+)?)\s*b(?:\b|[-_])/i.exec(String(model || ''));
  return m ? Math.max(0.5, Number(m[1])) : 8;
}

export function deriveFlopGflopsPerToken(model, explicitGpt = 0) {
  const explicit = Number(explicitGpt);
  if (Number.isFinite(explicit) && explicit > 0) return explicit;
  const key = String(model || '').trim().toLowerCase();
  if (key && FLOP_GFLOPS_PER_TOKEN[key]) return FLOP_GFLOPS_PER_TOKEN[key];
  return Math.max(2, parseModelParamsB(model) * 2);
}

export function estimateFlopTokens(settledGn, model, explicitGpt = 0) {
  const gn = Number(settledGn);
  if (!Number.isFinite(gn) || gn <= 0) return 0;
  const gpt = deriveFlopGflopsPerToken(model, explicitGpt);
  return Math.round(gn / gpt);
}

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

function normalizeActiveTier(value) {
  const s = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (s === '10x' || s === '10x_native') return '10x';
  if (s === '5x' || s === '5x_bridge') return '5x';
  return '';
}

export function displayNodeName(node) {
  if (!node || typeof node !== 'object') return '';
  const display = typeof (node.displayHandle ?? node.display_handle) === 'string'
    ? (node.displayHandle ?? node.display_handle).trim()
    : '';
  const handle = typeof node.handle === 'string' ? node.handle.trim() : '';
  return display || handle;
}

export function shouldShowUsdcBucket(bucket, exactUsdc = null) {
  if (exactUsdc !== null && exactUsdc !== undefined && exactUsdc !== '') {
    const num = Number(exactUsdc);
    if (Number.isFinite(num) && num >= 10) return true;
  }
  const normalized = typeof bucket === 'string' ? bucket.trim() : '';
  return SHOWABLE_USDC_BUCKETS.has(normalized);
}

export function formatRankDelta(delta) {
  const n = toNullableSignedInt(delta);
  if (n === null || n === 0) return null;
  if (n > 0) return { text: `▲ +${n}`, dir: 'up' };
  return { text: `▼ ${n}`, dir: 'down' };
}

export function buildShareToXUrl(node, rank, sprint = null) {
  const name = displayNodeName(node) || 'Malibu Node';
  const r = toInt(rank || node?.rank) || 1;
  const hw = typeof node?.gpuTier === 'string' && node.gpuTier.trim() ? ` (${node.gpuTier.trim()})` : '';
  const isGenesis = node?.genesisBadge === '2x_genesis' || toInt(node?.multiplier) >= 2;
  const slot = toInt(node?.genesisSlot);
  const badge = isGenesis ? (slot > 0 ? ` · 2× Genesis #${slot}` : ' · 2× Genesis') : '';
  const sprintName = sprint && typeof sprint.name === 'string' && sprint.name.trim()
    ? ` in ${sprint.name.trim()}`
    : ' on Malibu Season 1';
  const speed = toNonNegNumber(node?.liveTokS) > 0
    ? ` · ${node?.speedEstimated ? '~' : ''}${formatTokRate(node.liveTokS)}`
    : '';
  const flopSuffix = node?.hardwareClass === 'flop' && node?.claimStatus === 'unclaimed'
    ? ' · FLOP miner competing Day 1'
    : '';
  const text = `Ranked #${r}${sprintName} - ${name}${hw}${badge}${speed}${flopSuffix}. Live inference on Malibu: https://malibu.tech/network/#genesis-leaderboard`;
  return `https://x.com/intent/tweet?text=${encodeURIComponent(text)}`;
}

export function formatUSDC(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num) || num < 0) return '—';
  if (num === 0) return '$0.00';
  if (num < 0.01) return '$' + num.toFixed(4);
  return '$' + num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatPoints(points) {
  const num = Number(points);
  if (!Number.isFinite(num) || num < 0) return '—';
  if (num === 0) return '0.00';
  if (num >= 10000) return num.toLocaleString('en-US', { maximumFractionDigits: 0 });
  return num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatTokRate(tokS) {
  const num = Number(tokS);
  if (!Number.isFinite(num) || num <= 0) return '—';
  return num.toFixed(1) + ' tok/s';
}

export function formatCompactCount(n) {
  if (n === null || n === undefined || n === '') return '—';
  const num = Number(n);
  if (!Number.isFinite(num) || num < 0) return '—';
  if (num >= 1e9) return (num / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B';
  if (num >= 1e6) return (num / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M';
  if (num >= 1e4) return Math.round(num).toLocaleString('en-US');
  return num.toLocaleString('en-US', { maximumFractionDigits: 0 });
}

export function hardwareClassLabel(hardwareClass) {
  if (hardwareClass === 'apple_silicon') return 'Apple Silicon';
  if (hardwareClass === 'nvidia') return 'NVIDIA';
  if (hardwareClass === 'flop') return 'FLOP GPU';
  return 'Verified Node';
}

function normalizeHardwareClass(rawClass) {
  if (rawClass === 'apple_silicon' || rawClass === 'nvidia' || rawClass === 'flop') {
    return rawClass;
  }
  return 'unknown';
}

function normalizeHighlightItem(item, nodesByHandle) {
  if (!item || typeof item !== 'object') return null;
  const handle = typeof item.handle === 'string' && item.handle.trim() ? item.handle.trim() : '';
  const fallback = handle && nodesByHandle ? nodesByHandle.get(handle) : null;
  const hardwareClass = normalizeHardwareClass(item.hardwareClass || item.hardware_class) !== 'unknown'
    ? normalizeHardwareClass(item.hardwareClass || item.hardware_class)
    : (fallback?.hardwareClass || 'unknown');
  const rawDisplay = item.displayHandle ?? item.display_handle ?? fallback?.displayHandle ?? '';
  const rawX = item.xHandle ?? item.x_handle ?? fallback?.xHandle ?? '';
  const rawGpu = item.gpuTier ?? item.gpu_tier ?? fallback?.gpuTier ?? '';
  const warmModel = typeof (item.warmModel ?? item.warm_model ?? fallback?.warmModel) === 'string'
    ? (item.warmModel ?? item.warm_model ?? fallback?.warmModel).trim()
    : '';
  const settledGn = toNonNegNumber(item.settledGn ?? item.settled_gn ?? fallback?.settledGn);
  const gflopsPerToken = toNonNegNumber(item.gflopsPerToken ?? item.gflops_per_token ?? fallback?.gflopsPerToken);
  const rawEstTok = toInt(item.estimatedTokens ?? item.estimated_tokens ?? fallback?.estimatedTokens);
  const estimatedTokens = rawEstTok > 0
    ? rawEstTok
    : (hardwareClass === 'flop' && settledGn > 0 ? estimateFlopTokens(settledGn, warmModel, gflopsPerToken) : 0);
  return {
    handle: handle || fallback?.handle || '',
    displayHandle: typeof rawDisplay === 'string' ? rawDisplay.trim() : '',
    xHandle: cleanXHandle(rawX),
    claimStatus: typeof (item.claimStatus ?? item.claim_status ?? fallback?.claimStatus) === 'string'
      ? (item.claimStatus ?? item.claim_status ?? fallback?.claimStatus).trim().toLowerCase()
      : '',
    hardwareClass,
    gpuTier: typeof rawGpu === 'string' && rawGpu.trim() ? rawGpu.trim() : hardwareClassLabel(hardwareClass),
    ramGb: toInt(item.ramGb ?? item.ram_gb ?? fallback?.ramGb),
    liveTokS: toNonNegNumber(item.liveTokS ?? item.live_tok_s ?? fallback?.liveTokS),
    speedEstimated: Boolean(item.speedEstimated ?? item.speed_estimated ?? fallback?.speedEstimated),
    tokens24h: toInt(item.tokens24h ?? item.tokens_24h ?? fallback?.tokens24h),
    tokensTotal: toInt(item.tokensTotal ?? item.tokens_total ?? fallback?.tokensTotal),
    settledGn,
    gflopsPerToken,
    estimatedTokens,
    genesisPoints: toNonNegNumber(item.genesisPoints ?? item.genesis_points ?? fallback?.genesisPoints),
    weeklyPoints: toNonNegNumber(
      item.weeklyPoints ?? item.weekly_points ?? fallback?.weeklyPoints ?? item.genesisPoints ?? item.genesis_points,
    ),
    genesisBadge: item.genesisBadge || (item.genesis_badge === '2x_genesis' ? '2x_genesis' : fallback?.genesisBadge || ''),
    warmModel,
    online: item.online !== undefined ? Boolean(item.online) : Boolean(fallback?.online),
  };
}

export function normalizeHighlights(rawHighlights, nodes = []) {
  const list = Array.isArray(nodes) ? nodes : [];
  const nodesByHandle = new Map(list.map((n) => [n.handle, n]));
  const raw = rawHighlights && typeof rawHighlights === 'object' ? rawHighlights : null;

  const pickList = (snakeKey, camelKey, deriveFn) => {
    const serverArr = raw && (Array.isArray(raw[snakeKey]) ? raw[snakeKey] : Array.isArray(raw[camelKey]) ? raw[camelKey] : null);
    if (serverArr && serverArr.length > 0) {
      return serverArr
        .map((item) => normalizeHighlightItem(item, nodesByHandle))
        .filter((item) => item && item.handle)
        .slice(0, 3);
    }
    return deriveFn(list).slice(0, 3);
  };

  return {
    fastestLive: pickList('fastest_live', 'fastestLive', (arr) =>
      arr
        .filter((n) => n.online && n.liveTokS > 0)
        .sort((a, b) => b.liveTokS - a.liveTokS || b.ramGb - a.ramGb)),
    heaviestRigs: pickList('heaviest_rigs', 'heaviestRigs', (arr) =>
      arr
        .filter((n) => n.online && n.ramGb > 0)
        .sort((a, b) => b.ramGb - a.ramGb || b.liveTokS - a.liveTokS)),
    topTokens24h: pickList('top_tokens_24h', 'topTokens24h', (arr) =>
      arr
        .filter((n) => n.tokens24h > 0 || n.estimatedTokens > 0)
        .sort((a, b) => {
          const va = a.tokens24h > 0 ? a.tokens24h : (a.estimatedTokens || 0);
          const vb = b.tokens24h > 0 ? b.tokens24h : (b.estimatedTokens || 0);
          return vb - va || b.tokensTotal - a.tokensTotal;
        })),
    topAppleSilicon: pickList('top_apple_silicon', 'topAppleSilicon', (arr) =>
      arr
        .filter((n) => n.hardwareClass === 'apple_silicon')
        .sort((a, b) => b.genesisPoints - a.genesisPoints || b.ramGb - a.ramGb || b.tokensTotal - a.tokensTotal)),
    topNvidia: pickList('top_nvidia', 'topNvidia', (arr) =>
      arr
        .filter((n) => n.hardwareClass === 'nvidia')
        .sort((a, b) => b.genesisPoints - a.genesisPoints || b.ramGb - a.ramGb || b.tokensTotal - a.tokensTotal)),
    topFlop: pickList('top_flop', 'topFlop', (arr) =>
      arr
        .filter((n) => n.hardwareClass === 'flop')
        .sort((a, b) => b.genesisPoints - a.genesisPoints || b.capGflops - a.capGflops || b.settledGn - a.settledGn)),
  };
}

function normalizeRace(rawRace, nodesByHandle) {
  if (!rawRace || typeof rawRace !== 'object' || !Array.isArray(rawRace.days) || !Array.isArray(rawRace.lines)) {
    return null;
  }
  const days = rawRace.days.map((d) => String(d)).filter(Boolean);
  const lines = rawRace.lines
    .filter((line) => line && typeof line === 'object')
    .map((line, idx) => {
      const handle = typeof line.handle === 'string' && line.handle.trim() ? line.handle.trim() : `node-${idx + 1}`;
      const fallback = nodesByHandle.get(handle);
      const hardwareClass = line.hardwareClass || (
        line.hardware_class === 'apple_silicon' || line.hardware_class === 'nvidia'
          ? line.hardware_class
          : (fallback?.hardwareClass || 'unknown')
      );
      const rawDisplay = line.displayHandle ?? line.display_handle ?? fallback?.displayHandle ?? '';
      const rawGpu = line.gpuTier ?? line.gpu_tier ?? fallback?.gpuTier ?? '';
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
        handle,
        displayHandle: typeof rawDisplay === 'string' ? rawDisplay.trim() : '',
        hardwareClass,
        gpuTier: typeof rawGpu === 'string' && rawGpu.trim() ? rawGpu.trim() : hardwareClassLabel(hardwareClass),
        rankNow,
        bestRank,
        daysAtTop: toInt(line.daysAtTop ?? line.days_at_top),
        points: rawPts.map((v) => toNonNegNumber(v)),
      };
    });

  if (!days.length || !lines.length) return null;
  return { days, lines };
}

export function normalizeGenesisPayload(payload, { nowMs = Date.now() } = {}) {
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.nodes)) {
    return null;
  }

  const generatedAt = typeof payload.generated_at === 'string' ? payload.generated_at : '';
  const staleAfter = typeof payload.stale_after === 'string' ? payload.stale_after : '';
  const staleAfterMs = staleAfter ? Date.parse(staleAfter) : NaN;
  const freshness = Number.isFinite(staleAfterMs) && nowMs > staleAfterMs ? 'stale' : 'fresh';

  const rawSummary = payload.summary && typeof payload.summary === 'object' ? payload.summary : {};
  const nodes = payload.nodes
    .filter((node) => node && typeof node === 'object')
    .map((node, idx) => {
      const hardwareClass = normalizeHardwareClass(node.hardware_class);
      const isFlop = hardwareClass === 'flop' || node.source === 'flop';
      const capGflops = toNonNegNumber(node.cap_gflops_per_sec ?? node.cap_gflops);
      const ramGb = toInt(node.ram_gb);
      const rawGpuTier = typeof node.gpu_tier === 'string' && node.gpu_tier.trim()
        ? node.gpu_tier.trim()
        : hardwareClassLabel(hardwareClass);
      const gpuTier = isFlop && (capGflops > 0 || ramGb > 0)
        ? formatFlopGpuTier(capGflops, ramGb)
        : rawGpuTier;
      const multiplier = toInt(node.multiplier) >= 2 ? 2 : 1;
      const genesisBadge = !isFlop && (node.genesis_badge === '2x_genesis' || multiplier === 2) ? '2x_genesis' : '';
      const claimStatus = typeof node.claim_status === 'string' && node.claim_status.trim()
        ? node.claim_status.trim().toLowerCase()
        : (isFlop ? 'unclaimed' : '');
      const warmModel = typeof node.warm_model === 'string' ? node.warm_model.trim() : '';
      const settledGn = toNonNegNumber(node.settled_gn);
      const gflopsPerToken = toNonNegNumber(node.gflops_per_token ?? node.gflopsPerToken);
      const rawEstTok = toInt(node.estimated_tokens ?? node.estimatedTokens);
      const estimatedTokens = rawEstTok > 0
        ? rawEstTok
        : (isFlop && settledGn > 0 ? estimateFlopTokens(settledGn, warmModel, gflopsPerToken) : 0);
      const activeTier = normalizeActiveTier(node.active_tier ?? node.activeTier);
      const activePoints = toNonNegNumber(node.active_points ?? node.activePoints);
      const routedCount = toInt(node.routed_count ?? node.routedCount);
      const rawActiveBridge = node.active_bridge ?? node.activeBridge ?? node.bridge_active ?? node.bridgeActive ?? node.routed;
      const activeBridge = rawActiveBridge !== undefined
        ? Boolean(rawActiveBridge)
        : (isFlop && (routedCount > 0 || activeTier === '5x' || activeTier === '10x' || activePoints > 0));
      return {
        rank: toInt(node.rank) || idx + 1,
        handle: typeof node.handle === 'string' && node.handle.trim() ? node.handle.trim() : `node-${idx + 1}`,
        displayHandle: typeof node.display_handle === 'string' ? node.display_handle.trim() : '',
        operator: typeof (node.operator ?? node.operator_name ?? node.operator_id ?? node.operator_handle) === 'string'
          ? (node.operator ?? node.operator_name ?? node.operator_id ?? node.operator_handle).trim()
          : '',
        xHandle: cleanXHandle(node.x_handle),
        rankDelta24h: toNullableSignedInt(node.rank_delta_24h),
        source: isFlop ? 'flop' : (typeof node.source === 'string' && node.source.trim() ? node.source.trim() : 'malibu'),
        claimStatus,
        ss58Address: typeof node.ss58_address === 'string' ? node.ss58_address.trim() : '',
        ss58Short: typeof node.ss58_short === 'string' ? node.ss58_short.trim() : '',
        externalUnverified: Boolean(node.external_unverified ?? node.externalUnverified),
        activeBridge,
        activePoints,
        capGflops,
        settledGn,
        gflopsPerToken,
        estimatedTokens,
        activeTier,
        speedEstimated: Boolean(node.speed_estimated),
        prizeEligible: node.prize_eligible !== undefined ? Boolean(node.prize_eligible) : true,
        hardwareClass,
        gpuTier,
        ramGb,
        attested: Boolean(node.attested),
        genesisBadge,
        genesisSlot: toInt(node.genesis_slot),
        multiplier,
        tokens24h: toInt(node.tokens_24h),
        tokensTotal: toInt(node.tokens_total),
        liveTokS: toNonNegNumber(node.live_tok_s),
        usdcBucket: typeof node.usdc_bucket === 'string' && node.usdc_bucket.trim()
          ? node.usdc_bucket.trim()
          : '$0',
        usdcEarned: node.usdc_earned === null || node.usdc_earned === undefined
          ? null
          : toNonNegNumber(node.usdc_earned),
        referralBonusPoints: toNonNegNumber(node.referral_bonus_points),
        genesisPoints: toNonNegNumber(node.genesis_points),
        weeklyPoints: node.weekly_points !== undefined && node.weekly_points !== null
          ? toNonNegNumber(node.weekly_points)
          : toNonNegNumber(node.genesis_points),
        warmModel,
        slotsFree: toInt(node.slots_free),
        slotsTotal: toInt(node.slots_total),
        requests24h: toInt(node.requests_24h),
        requestsTotal: toInt(node.requests_total),
        activeDays: toInt(node.active_days),
        medalTier: typeof node.medal_tier === 'string' ? node.medal_tier.trim() : '',
        online: Boolean(node.online),
        status: node.online ? 'online' : 'offline',
        lastActiveBucket: typeof node.last_active_bucket === 'string' ? node.last_active_bucket : '',
      };
    });

  const nodesByHandle = new Map(nodes.map((n) => [n.handle, n]));
  const rawUsdcTotal = rawSummary.usdc_earned_total;
  const usdcEarnedTotal = rawUsdcTotal === null || rawUsdcTotal === undefined || rawUsdcTotal === ''
    ? null
    : toNonNegNumber(rawUsdcTotal);

  const flopNodesFromList = nodes.filter((n) => n.hardwareClass === 'flop');
  const summary = {
    genesisSlotsTotal: toInt(rawSummary.genesis_slots_total) || DEFAULT_SLOTS_TOTAL,
    genesisSlotsClaimed: toInt(rawSummary.genesis_slots_claimed),
    eligibleNodesTotal: toInt(rawSummary.eligible_nodes_total),
    nodesOnline: toInt(rawSummary.nodes_online),
    appleNodes: toInt(rawSummary.apple_nodes),
    nvidiaNodes: toInt(rawSummary.nvidia_nodes),
    flopNodes: (rawSummary.flop_nodes !== undefined ? toInt(rawSummary.flop_nodes) : flopNodesFromList.length),
    flopClaimedNodes: (rawSummary.flop_claimed_nodes !== undefined
      ? toInt(rawSummary.flop_claimed_nodes)
      : flopNodesFromList.filter((n) => n.claimStatus === 'claimed').length),
    flopUnclaimedNodes: (rawSummary.flop_unclaimed_nodes !== undefined
      ? toInt(rawSummary.flop_unclaimed_nodes)
      : flopNodesFromList.filter((n) => n.claimStatus !== 'claimed').length),
    tokens24h: toInt(rawSummary.tokens_24h),
    tokensTotal: toInt(rawSummary.tokens_total),
    usdcEarnedTotal,
    usdcEarnedBucket: typeof rawSummary.usdc_earned_bucket === 'string' && rawSummary.usdc_earned_bucket.trim()
      ? rawSummary.usdc_earned_bucket.trim()
      : formatUSDC(toNonNegNumber(rawSummary.usdc_earned_total)),
    totalGenesisPoints: toNonNegNumber(rawSummary.total_genesis_points),
  };

  const sprint = resolveRollingSprint(payload.sprint, nowMs);

  const race = normalizeRace(payload.race, nodesByHandle);
  const highlights = normalizeHighlights(payload.highlights, nodes);

  return {
    status: 'success',
    freshness,
    season: toInt(payload.season) || 1,
    seasonName: typeof payload.season_name === 'string' && payload.season_name ? payload.season_name : 'Season 1: Genesis Nodes',
    generatedAt,
    staleAfterMs: Number.isFinite(staleAfterMs) ? staleAfterMs : null,
    sprint,
    summary,
    nodes,
    race,
    highlights,
    methodology: payload.methodology && typeof payload.methodology === 'object' ? payload.methodology : null,
  };
}

export function genesisErrorView(err, previousView = null) {
  const message = err && err.message ? err.message : 'Genesis leaderboard temporarily unavailable';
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
    nodes: [],
  };
}

export function filterGenesisNodes(nodes, filter = 'all') {
  if (!Array.isArray(nodes)) return [];
  switch (filter) {
    case 'apple_silicon':
      return nodes.filter((n) => n.hardwareClass === 'apple_silicon');
    case 'nvidia':
      return nodes.filter((n) => n.hardwareClass === 'nvidia');
    case 'flop':
      return nodes.filter((n) => n.hardwareClass === 'flop');
    case 'unclaimed':
      return nodes.filter((n) => n.hardwareClass === 'flop' && n.claimStatus !== 'claimed');
    case '2x_genesis':
      return nodes.filter((n) => n.multiplier >= 2 || n.genesisBadge === '2x_genesis');
    case 'speed':
      return nodes.filter((n) => n.liveTokS > 0).sort((a, b) => b.liveTokS - a.liveTokS);
    default:
      return nodes.slice();
  }
}

export function deriveFlopVramGb(model, capGflops) {
  const paramsB = parseModelParamsB(model);
  let vram = paramsB >= 65 ? 48 : paramsB >= 28 ? 24 : paramsB >= 7 ? 16 : 8;
  if (capGflops >= 350000 && vram < 48) vram = 48;
  else if (capGflops >= 150000 && paramsB >= 7 && vram < 24) vram = 24;
  return vram;
}

export function deriveFlopTokS(model, capGflops) {
  if (!(capGflops > 0)) return 0;
  const paramsB = parseModelParamsB(model);
  const est = Math.min(220, Math.max(8, capGflops / (paramsB * 400)));
  return Math.round(est * 10) / 10;
}

export function computeFlopUnifiedPoints({
  capGflops = 0,
  vramGb = 0,
  estTokS = 0,
  model = '',
  ready24h = 0,
  live7d = 0,
  settledGn = 0,
  settleRate = 1,
  activePoints = 0,
} = {}) {
  const isFinitePos = (v) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0;
  };
  const clamp01 = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0);

  const capVal = Number(capGflops);
  let capBonus;
  if (isFinitePos(capVal)) {
    capBonus = Math.min(85, 45 * Math.log10(1 + capVal / 25000));
  } else {
    const rawVram = Number(vramGb);
    const vramVal = Number.isFinite(rawVram) ? rawVram : 0;
    const ramBonus = vramVal >= 192 ? 60
      : vramVal >= 96 ? 40
      : vramVal >= 48 ? 25
      : vramVal >= 24 ? 12
      : vramVal >= 16 ? 6
      : 0;
    const rawTokS = Number(estTokS);
    const tokSVal = Number.isFinite(rawTokS) && rawTokS > 0 ? rawTokS : 0;
    const speedBonus = Math.min(25, tokSVal * 0.5);
    capBonus = ramBonus + speedBonus;
  }

  const modelBonus = model && String(model).trim() ? 15 : 0;
  const rawLive7d = Number(live7d);
  const live7dVal = Number.isFinite(rawLive7d) ? rawLive7d : 0;
  const rawReady24h = Number(ready24h);
  const uptimeFrac = isFinitePos(rawReady24h)
    ? clamp01(0.5 * rawReady24h + 0.5 * live7dVal)
    : clamp01(live7dVal);
  const uptimeBonus = Math.min(25, uptimeFrac * 25);
  const readinessPts = Math.min(150, 25 + capBonus + modelBonus + uptimeBonus);

  const rawRate = Number(settleRate);
  const effSettleRate = Number.isFinite(rawRate) && rawRate > 0 ? Math.min(1, rawRate) : 1;
  const rawGn = Number(settledGn);
  const volumePts = isFinitePos(rawGn)
    ? Math.min(500, 80 * Math.log10(1 + rawGn / 1e6) * effSettleRate)
    : 0;
  const rawActive = Number(activePoints);
  const activePts = Number.isFinite(rawActive) && rawActive > 0 ? rawActive : 0;
  return Math.round((readinessPts + volumePts + activePts) * 100) / 100;
}

export function formatFlopGpuTier(capGflops, vramGb) {
  const hasTflops = capGflops >= 1000;
  const hasVram = vramGb > 0;
  if (hasTflops && hasVram) {
    return `FLOP ${Math.round(capGflops / 1000)} TF/s · ${vramGb} GB+`;
  }
  if (hasTflops) {
    return `FLOP ${Math.round(capGflops / 1000)} TF/s`;
  }
  if (hasVram) {
    return `FLOP GPU · ${vramGb} GB+`;
  }
  return 'FLOP GPU';
}

export function enrichGenesisNodesFromFlop(genesisView, flopView) {
  if (!genesisView || genesisView.status !== 'success' || !flopView || flopView.status !== 'success') {
    return genesisView;
  }
  const byAddr = new Map();
  for (const m of flopView.miners || []) {
    if (m?.ss58Address) byAddr.set(m.ss58Address, m);
  }
  if (!byAddr.size) return genesisView;
  const nodes = genesisView.nodes.map((n) => {
    if (!n.ss58Address) return n;
    const match = byAddr.get(n.ss58Address);
    if (!match) return n;
    return {
      ...n,
      operator: n.operator || match.operator || '',
      externalUnverified: Boolean(n.externalUnverified || match.externalUnverified),
      activeBridge: Boolean(n.activeBridge || match.activeBridge),
      activePoints: Math.max(toNonNegNumber(n.activePoints), toNonNegNumber(match.activePoints)),
      activeTier: normalizeActiveTier(n.activeTier) || normalizeActiveTier(match.activeTier),
    };
  });
  return { ...genesisView, nodes };
}

export function mergeUnifiedFlopMiners(genesisView, flopView) {
  if (!genesisView || genesisView.status !== 'success') return genesisView;
  if (genesisView.nodes.some((n) => n.hardwareClass === 'flop')) {
    return enrichGenesisNodesFromFlop(genesisView, flopView);
  }
  if (!flopView || flopView.status !== 'success' || !Array.isArray(flopView.miners) || !flopView.miners.length) {
    return genesisView;
  }

  const flopNodes = flopView.miners.map((m) => {
    const capGflops = toNonNegNumber(m.capGflops);
    const vramGb = m.estimatedVramGb > 0 ? m.estimatedVramGb : deriveFlopVramGb(m.model, capGflops);
    const estTokS = m.estimatedTokS > 0 ? m.estimatedTokS : deriveFlopTokS(m.model, capGflops);
    const settledGn = toNonNegNumber(m.settledGn);
    const gflopsPerToken = toNonNegNumber(m.gflopsPerToken);
    const estimatedTokens = toInt(m.estimatedTokens) > 0
      ? toInt(m.estimatedTokens)
      : estimateFlopTokens(settledGn, m.model, gflopsPerToken);
    const rawPts = toNonNegNumber(m.totalPoints);
    const unifiedPts = rawPts <= 5 && (settledGn > 0 || capGflops > 0 || vramGb > 0 || estTokS > 0)
      ? computeFlopUnifiedPoints({
          capGflops,
          vramGb,
          estTokS,
          model: m.model,
          ready24h: m.ready24h,
          live7d: m.live7d > 0 ? m.live7d : 1,
          settledGn,
          settleRate: m.settleRate ?? 1,
          activePoints: m.activePoints,
        })
      : rawPts;
    const isClaimed = m.claimStatus === 'claimed';
    const activePoints = toNonNegNumber(m.activePoints);
    const activeTier = normalizeActiveTier(m.activeTier);
    return {
      rank: 0,
      handle: m.handle || m.ss58Short || m.ss58Address,
      displayHandle: m.displayHandle || '',
      operator: m.operator || '',
      xHandle: m.xHandle || '',
      rankDelta24h: m.rankDelta24h ?? null,
      source: 'flop',
      claimStatus: isClaimed ? 'claimed' : 'unclaimed',
      ss58Address: m.ss58Address || '',
      ss58Short: m.ss58Short || '',
      externalUnverified: Boolean(m.externalUnverified),
      activeBridge: Boolean(m.activeBridge || activePoints > 0 || activeTier === '5x' || activeTier === '10x'),
      activePoints,
      capGflops,
      settledGn,
      gflopsPerToken,
      estimatedTokens,
      activeTier,
      speedEstimated: estTokS > 0,
      prizeEligible: true,
      hardwareClass: 'flop',
      gpuTier: formatFlopGpuTier(capGflops, vramGb),
      ramGb: vramGb,
      attested: false,
      genesisBadge: '',
      genesisSlot: 0,
      multiplier: Math.max(1, toInt(m.activeMultiplier) || (isClaimed ? 5 : 1)),
      tokens24h: 0,
      tokensTotal: 0,
      liveTokS: estTokS,
      usdcBucket: '$0',
      usdcEarned: null,
      referralBonusPoints: 0,
      genesisPoints: unifiedPts,
      weeklyPoints: unifiedPts,
      warmModel: m.model || '',
      slotsFree: 0,
      slotsTotal: 0,
      requests24h: 0,
      requestsTotal: toInt(m.settledCount),
      activeDays: 0,
      medalTier: 'contributor',
      online: true,
      status: 'online',
      lastActiveBucket: 'live',
    };
  });

  const merged = genesisView.nodes.concat(flopNodes).sort((a, b) => {
    if (b.genesisPoints !== a.genesisPoints) return b.genesisPoints - a.genesisPoints;
    if (b.online !== a.online) return Number(b.online) - Number(a.online);
    if (b.tokensTotal !== a.tokensTotal) return b.tokensTotal - a.tokensTotal;
    if (b.settledGn !== a.settledGn) return b.settledGn - a.settledGn;
    return b.liveTokS - a.liveTokS;
  }).map((n, idx) => ({ ...n, rank: idx + 1 }));

  const claimedCount = flopNodes.filter((n) => n.claimStatus === 'claimed').length;
  const unclaimedCount = flopNodes.length - claimedCount;
  const flopPoints = flopNodes.reduce((acc, n) => acc + n.genesisPoints, 0);

  return {
    ...genesisView,
    nodes: merged,
    summary: {
      ...genesisView.summary,
      eligibleNodesTotal: (genesisView.summary?.eligibleNodesTotal ?? genesisView.nodes.length) + flopNodes.length,
      nodesOnline: (genesisView.summary?.nodesOnline ?? 0) + flopNodes.filter((n) => n.online).length,
      flopNodes: flopNodes.length,
      flopClaimedNodes: claimedCount,
      flopUnclaimedNodes: unclaimedCount,
      totalGenesisPoints: (genesisView.summary?.totalGenesisPoints ?? 0) + flopPoints,
    },
    highlights: normalizeHighlights(null, merged),
  };
}

export function resolveRollingSprint(rawSprint, nowMs = Date.now()) {
  const anchorMs = Date.parse(SPRINT_ANCHOR_ISO);
  const raw = rawSprint && typeof rawSprint === 'object' ? rawSprint : null;
  const rawPool = toInt(raw?.prize_pool_usdc ?? raw?.prizePoolUsdc);
  const rawPrizes = raw?.prizes_usdc ?? raw?.prizesUsdc;
  const parsedPrizes = Array.isArray(rawPrizes) ? rawPrizes.map((p) => toInt(p)).filter((p) => p > 0) : [];
  const prizeSum = parsedPrizes.reduce((acc, p) => acc + p, 0);
  const hasValidPrizes = parsedPrizes.length >= 3 && (rawPool === 0 || prizeSum === rawPool);
  const prizesUsdc = hasValidPrizes ? parsedPrizes : [125, 75, 50];
  const prizePoolUsdc = hasValidPrizes ? (rawPool || prizeSum) : 250;

  const rawEndIso = typeof (raw?.ends_at ?? raw?.endsAt) === 'string' ? (raw.ends_at ?? raw.endsAt).trim() : '';
  const rawStartIso = typeof (raw?.starts_at ?? raw?.startsAt) === 'string' ? (raw.starts_at ?? raw.startsAt).trim() : '';
  const rawEndMs = rawEndIso ? Date.parse(rawEndIso) : NaN;
  const rawStartMs = rawStartIso ? Date.parse(rawStartIso) : NaN;
  const rawName = typeof raw?.name === 'string' ? raw.name.trim() : '';

  if (Number.isFinite(rawEndMs) && rawEndMs > nowMs) {
    const inferredStartMs = Number.isFinite(rawStartMs) ? rawStartMs : rawEndMs - SPRINT_DURATION_MS;
    const weekFromStart = Math.max(1, Math.floor((inferredStartMs - anchorMs) / SPRINT_DURATION_MS) + 1);
    return {
      name: rawName || `Week ${weekFromStart} Sprint`,
      startsAt: Number.isFinite(rawStartMs) ? rawStartIso : new Date(inferredStartMs).toISOString(),
      endsAt: rawEndIso,
      prizePoolUsdc,
      prizesUsdc,
      weekNumber: weekFromStart,
      rolledFallback: false,
    };
  }

  // Fallback for pre-rollout API payloads whose sprint window has already elapsed:
  // advance cleanly in 7-day rolling increments from the 2026-12-08T00:00:00Z anchor.
  const elapsedMs = Math.max(0, nowMs - anchorMs);
  const weekIdx = Math.floor(elapsedMs / SPRINT_DURATION_MS);
  const startsMs = anchorMs + weekIdx * SPRINT_DURATION_MS;
  const endsMs = startsMs + SPRINT_DURATION_MS;
  return {
    name: `Week ${weekIdx + 1} Sprint`,
    startsAt: new Date(startsMs).toISOString(),
    endsAt: new Date(endsMs).toISOString(),
    prizePoolUsdc,
    prizesUsdc,
    weekNumber: weekIdx + 1,
    rolledFallback: true,
  };
}

export function formatSprintDateRange(startsAtIso, endsAtIso) {
  const startMs = Date.parse(startsAtIso || '');
  const endMs = Date.parse(endsAtIso || '');
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return '';
  const fmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  return `${fmt.format(new Date(startMs))} to ${fmt.format(new Date(endMs))} UTC`;
}

export function matchesNetworkSearch(node, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return true;
  const qClean = q.replace(/^@+/, '');
  const handle = String(node.handle || '').toLowerCase();
  const display = String(node.displayHandle || '').toLowerCase();
  const operator = String(node.operator || '').toLowerCase();
  const x = String(node.xHandle || '').toLowerCase();
  const ss58 = String(node.ss58Address || '').toLowerCase();
  const ss58Short = String(node.ss58Short || '').toLowerCase();
  const mdl = String(node.warmModel || '').toLowerCase();
  return (
    handle.includes(q)
    || (display && display.includes(q))
    || (operator && operator.includes(q))
    || (ss58 && ss58.includes(q))
    || (ss58Short && ss58Short.includes(q))
    || (mdl && mdl.includes(q))
    || (qClean && x && x.includes(qClean))
  );
}

export function filterSprintParticipants(nodes) {
  if (!Array.isArray(nodes)) return [];
  return nodes.filter((n) => {
    if (!n || typeof n !== 'object') return false;
    const isFlop = n.hardwareClass === 'flop' || n.source === 'flop';
    if (!isFlop) return true;
    const tier = normalizeActiveTier(n.activeTier);
    return n.claimStatus === 'claimed' || toNonNegNumber(n.activePoints) > 0 || tier === '5x' || tier === '10x';
  });
}

export function filterNetworkRows(nodes, { source = 'all', model = 'all', query = '' } = {}) {
  if (!Array.isArray(nodes)) return [];
  const normSource = String(source || 'all').toLowerCase();
  const normModel = String(model || 'all').trim().toLowerCase();
  const hasQuery = String(query || '').trim().length > 0;

  return nodes.filter((n) => {
    if (!n || typeof n !== 'object') return false;
    const isFlop = n.hardwareClass === 'flop' || n.source === 'flop';
    if (normSource === 'apple' && n.hardwareClass !== 'apple_silicon') return false;
    if (normSource === 'nvidia' && n.hardwareClass !== 'nvidia') return false;
    if (normSource === 'malibu' && isFlop) return false;
    if (normSource === 'flop' && !isFlop) return false;
    if (normSource === 'active_bridge') {
      const tier = normalizeActiveTier(n.activeTier);
      const routed = Boolean(n.activeBridge) || (isFlop && (tier === '5x' || tier === '10x'));
      if (!routed) return false;
    }
    if (normSource === 'claimed' && n.claimStatus !== 'claimed') return false;
    if (normModel && normModel !== 'all' && String(n.warmModel || '').trim().toLowerCase() !== normModel) {
      return false;
    }
    if (hasQuery && !matchesNetworkSearch(n, query)) return false;
    return true;
  });
}

export function extractAvailableModels(nodes) {
  if (!Array.isArray(nodes)) return [];
  const byKey = new Map();
  for (const n of nodes) {
    const raw = typeof n?.warmModel === 'string' ? n.warmModel.trim() : '';
    if (!raw) continue;
    const key = raw.toLowerCase();
    const prev = byKey.get(key);
    if (prev) prev.count += 1;
    else byKey.set(key, { value: raw, count: 1 });
  }
  return Array.from(byKey.values()).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
}

export function paginateRows(rows, { page = 1, pageSize = DEFAULT_PAGE_SIZE } = {}) {
  const list = Array.isArray(rows) ? rows : [];
  const safeSize = Math.max(1, Math.floor(Number(pageSize) || DEFAULT_PAGE_SIZE));
  const totalItems = list.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const safePage = Math.max(1, Math.min(totalPages, Math.floor(Number(page) || 1)));
  const startIndex = totalItems === 0 ? 0 : (safePage - 1) * safeSize;
  const items = list.slice(startIndex, startIndex + safeSize);
  const endIndex = startIndex + items.length;
  return {
    items,
    page: safePage,
    pageSize: safeSize,
    totalItems,
    totalPages,
    startIndex,
    endIndex,
    hasPrev: safePage > 1,
    hasNext: safePage < totalPages,
  };
}

export function formatSprintCountdown(endsAtIso, nowMs = Date.now()) {
  const endMs = Date.parse(endsAtIso || '');
  if (!Number.isFinite(endMs)) return '7d sprint live';
  const diffS = Math.max(0, Math.floor((endMs - nowMs) / 1000));
  if (diffS <= 0) return 'Sprint closed';
  const d = Math.floor(diffS / 86400);
  const h = Math.floor((diffS % 86400) / 3600);
  const m = Math.floor((diffS % 3600) / 60);
  return `${d}d ${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m left`;
}
