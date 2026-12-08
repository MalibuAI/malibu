const DEFAULT_SLOTS_TOTAL = 100;

function toNonNegNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function toInt(value) {
  return Math.round(toNonNegNumber(value));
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
  return 'Verified Node';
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
      const hardwareClass = node.hardware_class === 'apple_silicon' || node.hardware_class === 'nvidia'
        ? node.hardware_class
        : 'unknown';
      const multiplier = toInt(node.multiplier) >= 2 ? 2 : 1;
      const genesisBadge = node.genesis_badge === '2x_genesis' || multiplier === 2 ? '2x_genesis' : '';
      return {
        rank: toInt(node.rank) || idx + 1,
        handle: typeof node.handle === 'string' && node.handle.trim() ? node.handle.trim() : `node-${idx + 1}`,
        hardwareClass,
        gpuTier: typeof node.gpu_tier === 'string' && node.gpu_tier.trim()
          ? node.gpu_tier.trim()
          : hardwareClassLabel(hardwareClass),
        ramGb: toInt(node.ram_gb),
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
        warmModel: typeof node.warm_model === 'string' ? node.warm_model.trim() : '',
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

  const summary = {
    genesisSlotsTotal: toInt(rawSummary.genesis_slots_total) || DEFAULT_SLOTS_TOTAL,
    genesisSlotsClaimed: toInt(rawSummary.genesis_slots_claimed),
    eligibleNodesTotal: toInt(rawSummary.eligible_nodes_total),
    nodesOnline: toInt(rawSummary.nodes_online),
    appleNodes: toInt(rawSummary.apple_nodes),
    nvidiaNodes: toInt(rawSummary.nvidia_nodes),
    tokens24h: toInt(rawSummary.tokens_24h),
    tokensTotal: toInt(rawSummary.tokens_total),
    usdcEarnedBucket: typeof rawSummary.usdc_earned_bucket === 'string' && rawSummary.usdc_earned_bucket.trim()
      ? rawSummary.usdc_earned_bucket.trim()
      : formatUSDC(toNonNegNumber(rawSummary.usdc_earned_total)),
    totalGenesisPoints: toNonNegNumber(rawSummary.total_genesis_points),
  };

  const rawSprint = payload.sprint && typeof payload.sprint === 'object' ? payload.sprint : null;
  const sprint = rawSprint
    ? {
        name: typeof rawSprint.name === 'string' && rawSprint.name.trim() ? rawSprint.name.trim() : 'Week 1 Sprint',
        startsAt: typeof rawSprint.starts_at === 'string' ? rawSprint.starts_at : '',
        endsAt: typeof rawSprint.ends_at === 'string' ? rawSprint.ends_at : '2026-12-15T00:00:00Z',
        prizePoolUsdc: toInt(rawSprint.prize_pool_usdc) || 250,
        prizesUsdc: Array.isArray(rawSprint.prizes_usdc) && rawSprint.prizes_usdc.length
          ? rawSprint.prizes_usdc.map((p) => toInt(p))
          : [125, 75, 50],
      }
    : {
        name: 'Week 1 Sprint',
        startsAt: '2026-12-08T00:00:00Z',
        endsAt: '2026-12-15T00:00:00Z',
        prizePoolUsdc: 250,
        prizesUsdc: [125, 75, 50],
      };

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
    case '2x_genesis':
      return nodes.filter((n) => n.multiplier >= 2 || n.genesisBadge === '2x_genesis');
    case 'speed':
      return nodes.filter((n) => n.liveTokS > 0).sort((a, b) => b.liveTokS - a.liveTokS);
    default:
      return nodes.slice();
  }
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
