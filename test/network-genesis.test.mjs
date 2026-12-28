import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import {
  buildShareToXUrl,
  computeFlopUnifiedPoints,
  deriveFlopGflopsPerToken,
  displayNodeName,
  enrichGenesisNodesFromFlop,
  estimateFlopTokens,
  extractAvailableModels,
  filterGenesisNodes,
  filterNetworkRows,
  filterSprintParticipants,
  formatCompactCount,
  formatFlopGpuTier,
  formatPoints,
  formatRankDelta,
  formatSprintDateRange,
  formatTokRate,
  formatUSDC,
  genesisErrorView,
  mergeUnifiedFlopMiners,
  normalizeGenesisPayload,
  normalizeHighlights,
  paginateRows,
  resolveRollingSprint,
  shouldShowUsdcBucket,
} from '../src/network-genesis.mjs';
import { normalizeFlopPayload } from '../src/network-flop.mjs';

const SAMPLE_PAYLOAD = {
  season: 1,
  season_name: 'Season 1: Genesis Nodes',
  generated_at: '2026-12-07T12:00:00Z',
  stale_after: '2026-12-07T12:00:40Z',
  summary: {
    genesis_slots_total: 100,
    genesis_slots_claimed: 2,
    eligible_nodes_total: 2,
    nodes_online: 2,
    apple_nodes: 1,
    nvidia_nodes: 1,
    tokens_24h: 6000,
    tokens_total: 6000,
    usdc_earned_bucket: '<$10',
    total_genesis_points: 7.96,
  },
  nodes: [
    {
      rank: 1,
      handle: 'node-aaa11111',
      hardware_class: 'apple_silicon',
      gpu_tier: 'Apple M4 Max · 128 GB',
      ram_gb: 128,
      attested: true,
      genesis_badge: '2x_genesis',
      genesis_slot: 1,
      multiplier: 2,
      tokens_24h: 3000,
      tokens_total: 3000,
      live_tok_s: 62.4,
      usdc_bucket: '$1-$10',
      usdc_earned: 1.25,
      referral_bonus_points: 0.31,
      genesis_points: 4.9,
      online: true,
      status: 'online',
      last_active_bucket: 'live',
    },
    {
      rank: 2,
      handle: 'node-bbb22222',
      hardware_class: 'nvidia',
      gpu_tier: 'NVIDIA RTX 4090 · 24 GB',
      ram_gb: 24,
      attested: true,
      genesis_badge: '',
      multiplier: 1,
      tokens_24h: 3000,
      tokens_total: 3000,
      live_tok_s: 94.8,
      usdc_bucket: '<$1',
      usdc_earned: null,
      referral_bonus_points: 0,
      genesis_points: 3.06,
      online: true,
      status: 'online',
      last_active_bucket: 'live',
    },
  ],
};

test('normalizeGenesisPayload normalizes summary, nodes, and freshness', () => {
  const nowMs = Date.parse('2026-12-07T12:00:10Z');
  const view = normalizeGenesisPayload(SAMPLE_PAYLOAD, { nowMs });
  assert.equal(view.status, 'success');
  assert.equal(view.freshness, 'fresh');
  assert.equal(view.summary.genesisSlotsClaimed, 2);
  assert.equal(view.summary.genesisSlotsTotal, 100);
  assert.equal(view.summary.usdcEarnedBucket, '<$10');
  assert.equal(view.nodes.length, 2);
  assert.equal(view.nodes[0].genesisBadge, '2x_genesis');
  assert.equal(view.nodes[0].usdcEarned, 1.25);
  assert.equal(view.nodes[0].usdcBucket, '$1-$10');
  assert.equal(view.nodes[1].hardwareClass, 'nvidia');
  assert.equal(view.nodes[1].usdcEarned, null);
  assert.equal(view.nodes[1].usdcBucket, '<$1');

  const staleView = normalizeGenesisPayload(SAMPLE_PAYLOAD, { nowMs: Date.parse('2026-12-07T12:01:00Z') });
  assert.equal(staleView.freshness, 'stale');
});

test('filterGenesisNodes filters cleanly by hardware class and 2x badge', () => {
  const view = normalizeGenesisPayload(SAMPLE_PAYLOAD, { nowMs: Date.parse('2026-12-07T12:00:10Z') });
  assert.equal(filterGenesisNodes(view.nodes, 'all').length, 2);
  assert.equal(filterGenesisNodes(view.nodes, 'apple_silicon').length, 1);
  assert.equal(filterGenesisNodes(view.nodes, 'nvidia').length, 1);
  assert.equal(filterGenesisNodes(view.nodes, '2x_genesis').length, 1);
});

test('genesisErrorView preserves prior snapshot cleanly or returns error without fake zeros', () => {
  const errView = genesisErrorView(new Error('HTTP 503'), null);
  assert.equal(errView.status, 'error');
  assert.equal(errView.nodes.length, 0);

  const prev = normalizeGenesisPayload(SAMPLE_PAYLOAD, { nowMs: Date.parse('2026-12-07T12:00:10Z') });
  const stale = genesisErrorView(new Error('timeout'), prev);
  assert.equal(stale.status, 'success');
  assert.equal(stale.freshness, 'stale');
  assert.equal(stale.nodes.length, 2);
});

test('format helpers display USDC, points, rates, and counts cleanly', () => {
  assert.equal(formatUSDC(1.75), '$1.75');
  assert.equal(formatUSDC(0.0025), '$0.0025');
  assert.equal(formatUSDC(0), '$0.00');
  assert.equal(formatPoints(4.9), '4.90');
  assert.equal(formatTokRate(94.8), '94.8 tok/s');
  assert.equal(formatTokRate(0), '—');
  assert.equal(formatCompactCount(1_250_000), '1.25M');
});

test('normalizeGenesisPayload parses display_handle, x_handle, rank_delta_24h, race, and highlights', () => {
  const payload = {
    ...SAMPLE_PAYLOAD,
    sprint: {
      name: 'Week 1 Sprint',
      starts_at: '2026-12-08T00:00:00Z',
      ends_at: '2026-12-15T00:00:00Z',
      prize_pool_usdc: 250,
      prizes_usdc: [125, 75, 50],
    },
    nodes: [
      {
        ...SAMPLE_PAYLOAD.nodes[0],
        display_handle: 'malibu-studio',
        x_handle: '@malibu_builder',
        rank_delta_24h: 2,
        medal_tier: 'grandmaster',
      },
      {
        ...SAMPLE_PAYLOAD.nodes[1],
        display_handle: '',
        x_handle: 'rtx_runner',
        rank_delta_24h: -1,
        medal_tier: 'contributor',
      },
    ],
    race: {
      days: ['2026-12-08', '2026-12-09'],
      lines: [
        {
          handle: 'node-aaa11111',
          display_handle: 'malibu-studio',
          hardware_class: 'apple_silicon',
          gpu_tier: 'Apple M4 Max · 128 GB',
          rank_now: 1,
          best_rank: 1,
          days_at_top: 2,
          points: [2.1, 4.9],
        },
        {
          handle: 'node-bbb22222',
          hardware_class: 'nvidia',
          gpu_tier: 'NVIDIA RTX 4090 · 24 GB',
          rank_now: 2,
          best_rank: 2,
          days_at_top: 0,
          points: [1.5, 3.06],
        },
      ],
    },
    highlights: {
      fastest_live: [
        { handle: 'node-bbb22222', live_tok_s: 94.8, online: true },
      ],
      heaviest_rigs: [
        { handle: 'node-aaa11111', display_handle: 'malibu-studio', ram_gb: 128, online: true },
      ],
      top_tokens_24h: [
        { handle: 'node-aaa11111', tokens_24h: 3000 },
      ],
      top_apple_silicon: [
        { handle: 'node-aaa11111', genesis_points: 4.9 },
      ],
      top_nvidia: [
        { handle: 'node-bbb22222', genesis_points: 3.06 },
      ],
    },
  };

  const view = normalizeGenesisPayload(payload, { nowMs: Date.parse('2026-12-07T12:00:10Z') });
  assert.equal(view.nodes[0].displayHandle, 'malibu-studio');
  assert.equal(view.nodes[0].xHandle, 'malibu_builder');
  assert.equal(view.nodes[0].rankDelta24h, 2);
  assert.equal(view.nodes[1].displayHandle, '');
  assert.equal(view.nodes[1].xHandle, 'rtx_runner');
  assert.equal(view.nodes[1].rankDelta24h, -1);

  assert.equal(view.race.days.length, 2);
  assert.equal(view.race.lines.length, 2);
  assert.equal(view.race.lines[0].displayHandle, 'malibu-studio');
  assert.equal(view.race.lines[0].bestRank, 1);
  assert.equal(view.race.lines[0].daysAtTop, 2);
  assert.deepEqual(view.race.lines[0].points, [2.1, 4.9]);

  assert.equal(view.highlights.fastestLive[0].handle, 'node-bbb22222');
  assert.equal(view.highlights.heaviestRigs[0].displayHandle, 'malibu-studio');
  assert.equal(view.highlights.topAppleSilicon[0].handle, 'node-aaa11111');
  assert.equal(view.highlights.topNvidia[0].handle, 'node-bbb22222');
});

test('normalizeHighlights derives categories from nodes when server highlights are omitted', () => {
  const view = normalizeGenesisPayload(SAMPLE_PAYLOAD, { nowMs: Date.parse('2026-12-07T12:00:10Z') });
  assert.equal(view.race, null);
  assert.equal(view.highlights.fastestLive[0].handle, 'node-bbb22222');
  assert.equal(view.highlights.heaviestRigs[0].handle, 'node-aaa11111');
  assert.equal(view.highlights.topTokens24h.length, 2);
  assert.equal(view.highlights.topAppleSilicon[0].handle, 'node-aaa11111');
  assert.equal(view.highlights.topNvidia[0].handle, 'node-bbb22222');

  const derived = normalizeHighlights(null, view.nodes);
  assert.equal(derived.fastestLive[0].liveTokS, 94.8);
  assert.equal(derived.heaviestRigs[0].ramGb, 128);
});

test('displayNodeName, shouldShowUsdcBucket, formatRankDelta, and buildShareToXUrl work as specified', () => {
  assert.equal(displayNodeName({ handle: 'node-aaa11111', displayHandle: 'malibu-studio' }), 'malibu-studio');
  assert.equal(displayNodeName({ handle: 'node-bbb22222', displayHandle: '' }), 'node-bbb22222');

  assert.equal(shouldShowUsdcBucket('$0', 0), false);
  assert.equal(shouldShowUsdcBucket('<$1', null), false);
  assert.equal(shouldShowUsdcBucket('<$10', null), false);
  assert.equal(shouldShowUsdcBucket('$1-$10', 1.25), false);
  assert.equal(shouldShowUsdcBucket('$10-$100', null), true);
  assert.equal(shouldShowUsdcBucket('$100-$1K', null), true);
  assert.equal(shouldShowUsdcBucket('$1K-$10K', null), true);
  assert.equal(shouldShowUsdcBucket('$1K+', null), true);
  assert.equal(shouldShowUsdcBucket('$10K+', null), true);
  assert.equal(shouldShowUsdcBucket('<$10', 10), true);
  assert.equal(shouldShowUsdcBucket('', 25.5), true);

  assert.deepEqual(formatRankDelta(2), { text: '▲ +2', dir: 'up' });
  assert.deepEqual(formatRankDelta(-1), { text: '▼ -1', dir: 'down' });
  assert.equal(formatRankDelta(0), null);
  assert.equal(formatRankDelta(null), null);
  assert.equal(formatRankDelta(undefined), null);

  const shareUrl = buildShareToXUrl(
    {
      handle: 'node-aaa11111',
      displayHandle: 'malibu-studio',
      gpuTier: 'Apple M4 Max · 128 GB',
      genesisBadge: '2x_genesis',
      genesisSlot: 1,
      multiplier: 2,
      liveTokS: 62.4,
    },
    1,
    { name: 'Week 1 Sprint' },
  );
  assert.ok(shareUrl.startsWith('https://x.com/intent/tweet?text='));
  const decoded = decodeURIComponent(shareUrl);
  assert.match(decoded, /#1/);
  assert.match(decoded, /malibu-studio/);
  assert.match(decoded, /Apple M4 Max · 128 GB/);
  assert.match(decoded, /2× Genesis #1/);
  assert.match(decoded, /https:\/\/malibu\.tech\/network\/#genesis-leaderboard/);
});

test('network/index.html renders FLOP default tab, hidden Sprint panel, and onboarding without forbidden or ROI copy', () => {
  const html = readFileSync(join(process.cwd(), 'network', 'index.html'), 'utf8');
  assert.match(html, /data-net-view-tab="flop" aria-selected="true"/);
  assert.match(html, /data-net-view-tab="leaderboard" aria-selected="false" hidden/);
  assert.match(html, /data-net-view-panel="leaderboard" hidden/);
  assert.match(html, /data-net-view-panel="flop">/);
  assert.doesNotMatch(html, /G_n/);
  assert.match(html, /id="genesis-leaderboard"/);
  assert.match(html, /id="join-genesis"/);
  assert.match(html, /data-genesis-countdown/);
  assert.match(html, /data-genesis-window="weekly"/);
  assert.match(html, /data-genesis-window="all"/);
  assert.match(html, /data-genesis-podium/);
  assert.match(html, /data-genesis-highlights/);
  assert.match(html, /data-genesis-race-card/);
  assert.match(html, /data-genesis-race-svg/);
  assert.match(html, /data-genesis-race-legend/);
  assert.match(html, /data-genesis-search/);
  assert.match(html, /data-genesis-my-node/);
  assert.match(html, /genesis-s1-v4/);
  assert.match(html, /25–150 pts/);
  assert.match(html, /Apple Silicon Mac with 8 GB\+ memory \(32 GB\+ recommended\)/);
  assert.match(html, /data-genesis-setup-tab="apple"/);
  // No Linux/NVIDIA program is published, so the page must not offer that setup.
  assert.doesNotMatch(html, /data-genesis-setup-(tab|panel)="nvidia"/);
  assert.match(html, /data-genesis-setup-tab="agent"/);
  assert.doesNotMatch(html, /malibu-connector/);
  const allowedCliCmd = 'go run ./cmd/macprovider-verify tee --url https://api.malibu.tech --json';
  assert.equal(html.split(allowedCliCmd).length - 1, 1, 'Expected single Verify CLI command in network/index.html');
  const htmlSanitized = html.replace(allowedCliCmd, '');
  assert.doesNotMatch(htmlSanitized, /\b(macprovider|streamvc|passive income|guaranteed yield|guaranteed return|ROI)\b/i);
});

test('mergeUnifiedFlopMiners merges unclaimed FLOP miners cleanly when backend lacks flop rows', () => {
  const genesisView = normalizeGenesisPayload(SAMPLE_PAYLOAD, { nowMs: Date.parse('2026-12-07T12:00:10Z') });
  const flopView = normalizeFlopPayload({
    generated_at: '2026-12-09T12:00:00Z',
    stale_after: '2026-12-09T12:02:00Z',
    miners: [
      {
        rank: 1,
        ss58_address: '5CDDawi7y348TyNhwZxzi8NaKt1xw8B8fAcGZT1K2QUMAKkG',
        ss58_short: '5CDDa…AKkG',
        handle: 'flop-day1-miner',
        claim_status: 'unclaimed',
        model: 'qwen/qwen3-8b',
        cap_gflops_per_sec: 168170,
        settled_gn: 20360716,
        total_points: 120,
        online: true,
      },
    ],
  });

  const unified = mergeUnifiedFlopMiners(genesisView, flopView);
  assert.equal(unified.nodes.length, 3);
  assert.equal(unified.summary.flopNodes, 1);
  assert.equal(unified.summary.flopUnclaimedNodes, 1);
  assert.equal(unified.nodes[0].hardwareClass, 'flop');
  assert.equal(unified.nodes[0].claimStatus, 'unclaimed');
  assert.equal(unified.nodes[0].gpuTier, 'FLOP 168 TF/s · 24 GB+');
  assert.equal(unified.nodes[0].estimatedTokens, Math.round(20360716 / 17));
  assert.equal(unified.nodes[0].ramGb, 24);
  assert.ok(unified.nodes[0].liveTokS > 0);
  assert.equal(unified.nodes[0].speedEstimated, true);
  assert.equal(filterGenesisNodes(unified.nodes, 'flop').length, 1);
  assert.equal(filterGenesisNodes(unified.nodes, 'unclaimed').length, 1);
  assert.equal(formatFlopGpuTier(143000, 16), 'FLOP 143 TF/s · 16 GB+');
  assert.equal(deriveFlopGflopsPerToken('qwen/qwen3-8b'), 17);
  assert.equal(deriveFlopGflopsPerToken('qwen/qwen3-32b-fp8'), 66);
  assert.equal(estimateFlopTokens(20360716, 'qwen/qwen3-8b'), 1197689);
  assert.ok(computeFlopUnifiedPoints({ vramGb: 16, estTokS: 25.6, model: 'qwen/qwen3-14b', live7d: 0.99, settledGn: 82610000, settleRate: 0.98 }) > 200);

  // Idempotent no-op if already merged
  const second = mergeUnifiedFlopMiners(unified, flopView);
  assert.equal(second.nodes.length, 3);
});

test('resolveRollingSprint uses live future sprint or rolls forward cleanly from Dec 8 anchor', () => {
  const liveFuture = resolveRollingSprint(
    {
      name: 'Week 4 Sprint',
      starts_at: '2026-12-29T00:00:00Z',
      ends_at: '2027-01-05T00:00:00Z',
      prize_pool_usdc: 250,
      prizes_usdc: [125, 75, 50],
    },
    Date.parse('2026-12-30T12:00:00Z'),
  );
  assert.equal(liveFuture.name, 'Week 4 Sprint');
  assert.equal(liveFuture.rolledFallback, false);
  assert.equal(formatSprintDateRange(liveFuture.startsAt, liveFuture.endsAt), 'Dec 29 to Jan 5 UTC');

  const staleOldApi = resolveRollingSprint(
    {
      name: 'Week 1 Sprint',
      starts_at: '2026-12-08T00:00:00Z',
      ends_at: '2026-12-15T00:00:00Z',
    },
    Date.parse('2026-12-26T14:00:00Z'),
  );
  assert.equal(staleOldApi.name, 'Week 3 Sprint');
  assert.equal(staleOldApi.weekNumber, 3);
  assert.equal(staleOldApi.rolledFallback, true);
  assert.equal(staleOldApi.startsAt, '2026-12-22T00:00:00.000Z');
  assert.equal(staleOldApi.endsAt, '2026-12-29T00:00:00.000Z');
  assert.equal(formatSprintDateRange(staleOldApi.startsAt, staleOldApi.endsAt), 'Dec 22 to Dec 29 UTC');

  const mismatchedPrizes = resolveRollingSprint(
    {
      name: 'Week 5 Sprint',
      starts_at: '2027-01-05T00:00:00Z',
      ends_at: '2027-01-12T00:00:00Z',
      prize_pool_usdc: 500,
      prizes_usdc: [100, 50],
    },
    Date.parse('2027-01-06T00:00:00Z'),
  );
  assert.deepEqual(mismatchedPrizes.prizesUsdc, [125, 75, 50]);
  assert.equal(mismatchedPrizes.prizePoolUsdc, 250);
});

test('paginateRows, filterNetworkRows, extractAvailableModels, and enrichGenesisNodesFromFlop handle 2,000+ rows cleanly', () => {
  const rows = Array.from({ length: 2103 }, (_, i) => ({
    handle: `node-${i + 1}`,
    displayHandle: i === 0 ? 'coast-mac' : `miner-${i + 1}`,
    operator: i % 5 === 0 ? 'op-alpha' : 'op-beta',
    source: i < 10 ? 'malibu' : 'flop',
    hardwareClass: i < 10 ? 'apple_silicon' : 'flop',
    claimStatus: i >= 10 && i < 25 ? 'claimed' : (i >= 25 ? 'unclaimed' : ''),
    activeBridge: i >= 10 && i < 20,
    activeTier: i >= 10 && i < 20 ? '5x' : '',
    externalUnverified: i >= 2000,
    ss58Address: i >= 10 ? `5MockAddr${String(i).padStart(6, '0')}` : '',
    warmModel: i % 2 === 0 ? 'Qwen/Qwen3-8B' : 'Qwen/Qwen3-14B',
    genesisPoints: 2200 - i,
  }));

  const p1 = paginateRows(rows, { page: 1, pageSize: 50 });
  assert.equal(p1.items.length, 50);
  assert.equal(p1.totalPages, 43);
  assert.equal(p1.startIndex, 0);
  assert.equal(p1.endIndex, 50);
  assert.equal(p1.hasPrev, false);
  assert.equal(p1.hasNext, true);

  const pLast = paginateRows(rows, { page: 99, pageSize: 50 });
  assert.equal(pLast.page, 43);
  assert.equal(pLast.items.length, 3);
  assert.equal(pLast.hasNext, false);

  // Verify podium offset (startIdx = 3) arithmetic and clamping after filtering
  const tablePool = rows.slice(3);
  const pOffsetLast = paginateRows(tablePool, { page: 42, pageSize: 50 });
  assert.equal(pOffsetLast.totalPages, 42);
  assert.equal(3 + pOffsetLast.startIndex + 1, 2054);
  assert.equal(3 + pOffsetLast.endIndex, 2103);
  const filteredShrink = paginateRows(filterNetworkRows(rows, { source: 'malibu' }), { page: 5, pageSize: 50 });
  assert.equal(filteredShrink.page, 1);
  assert.equal(filteredShrink.totalPages, 1);
  assert.equal(filteredShrink.items.length, 10);

  assert.equal(filterNetworkRows(rows, { source: 'malibu' }).length, 10);
  assert.equal(filterNetworkRows(rows, { source: 'flop' }).length, 2093);
  assert.equal(filterNetworkRows(rows, { source: 'active_bridge' }).length, 10);
  assert.equal(filterNetworkRows(rows, { source: 'claimed' }).length, 15);
  assert.equal(filterNetworkRows(rows, { model: 'Qwen/Qwen3-14B' }).length, 1051);
  assert.equal(filterNetworkRows(rows, { query: '5MockAddr000050' }).length, 1);
  assert.equal(filterNetworkRows(rows, { query: 'op-alpha', source: 'malibu' }).length, 2);

  const models = extractAvailableModels(rows);
  assert.equal(models.length, 2);
  assert.equal(models[0].value, 'Qwen/Qwen3-8B');
  assert.equal(models[0].count, 1052);

  const genesisOnly = {
    status: 'success',
    nodes: [{ handle: 'flop-1', hardwareClass: 'flop', source: 'flop', ss58Address: '5MockAddr000010', externalUnverified: false, operator: '', activeBridge: false }],
  };
  const flopMeta = {
    status: 'success',
    miners: [{ ss58Address: '5MockAddr000010', operator: 'op-enriched', externalUnverified: true, activeBridge: true }],
  };
  const enriched = enrichGenesisNodesFromFlop(genesisOnly, flopMeta);
  assert.equal(enriched.nodes[0].operator, 'op-enriched');
  assert.equal(enriched.nodes[0].externalUnverified, true);
  assert.equal(enriched.nodes[0].activeBridge, true);
});

test('computeFlopUnifiedPoints applies smooth log scaling, continuous capacity bonus, ready24h blending, and non-finite guards', () => {
  const base = {
    model: 'qwen/qwen3-8b',
    capGflops: 400_000,
    ready24h: 0.9,
    live7d: 0.9,
    settleRate: 1.0,
  };

  // Volume differentiation at 3.6B, 15B, and 21.6B G_n (no 615.00 saturation tie).
  const p36 = computeFlopUnifiedPoints({ ...base, settledGn: 3_600_000_000 });
  const p150 = computeFlopUnifiedPoints({ ...base, settledGn: 15_000_000_000 });
  const p216 = computeFlopUnifiedPoints({ ...base, settledGn: 21_600_000_000 });
  assert.ok(p36 < p150 && p150 < p216, `expected strictly increasing points, got ${p36}, ${p150}, ${p216}`);
  assert.notEqual(p36, 615);
  assert.notEqual(p150, 615);
  assert.notEqual(p216, 615);
  assert.ok(p216 < 615, `expected log-scaled total below 615, got ${p216}`);

  // Capacity differentiation at 400 TF/s, 660 TF/s, and 1,054 TF/s.
  const c400 = computeFlopUnifiedPoints({ ...base, capGflops: 400_000, settledGn: 15_000_000_000 });
  const c660 = computeFlopUnifiedPoints({ ...base, capGflops: 660_000, settledGn: 15_000_000_000 });
  const c1054 = computeFlopUnifiedPoints({ ...base, capGflops: 1_054_000, settledGn: 15_000_000_000 });
  assert.ok(c400 < c660 && c660 < c1054, `expected strictly increasing capacity bonus, got ${c400}, ${c660}, ${c1054}`);

  // ready24h blends 50/50 with live7d when > 0; falls back to live7d when 0.
  const noReady = computeFlopUnifiedPoints({ ...base, ready24h: 0, live7d: 0.6, settledGn: 0 });
  const blended = computeFlopUnifiedPoints({ ...base, ready24h: 1.0, live7d: 0.6, settledGn: 0 });
  assert.equal(Math.round((blended - noReady) * 100) / 100, 5);

  // mergeUnifiedFlopMiners passes capGflops and ready24h through to computeFlopUnifiedPoints.
  const genesisView = normalizeGenesisPayload(SAMPLE_PAYLOAD, { nowMs: Date.parse('2026-12-07T12:00:10Z') });
  const flopView = normalizeFlopPayload({
    generated_at: '2026-12-09T12:00:00Z',
    stale_after: '2026-12-09T12:02:00Z',
    miners: [
      {
        rank: 1,
        ss58_address: '5FlopMergeA',
        handle: 'flop-400',
        model: 'qwen/qwen3-8b',
        cap_gflops_per_sec: 400_000,
        ready_24h: 1.0,
        live_7d: 0.6,
        settled_gn: 3_600_000_000,
        settle_rate: 1.0,
        total_points: 0,
      },
      {
        rank: 2,
        ss58_address: '5FlopMergeB',
        handle: 'flop-1054',
        model: 'qwen/qwen3-8b',
        cap_gflops_per_sec: 1_054_000,
        ready_24h: 0.9,
        live_7d: 0.9,
        settled_gn: 21_600_000_000,
        settle_rate: 1.0,
        total_points: 0,
      },
    ],
  });
  const merged = mergeUnifiedFlopMiners(genesisView, flopView);
  const node400 = merged.nodes.find((n) => n.handle === 'flop-400');
  const node1054 = merged.nodes.find((n) => n.handle === 'flop-1054');
  const expected400Blended = computeFlopUnifiedPoints({
    ...base,
    capGflops: 400_000,
    ready24h: 1.0,
    live7d: 0.6,
    settledGn: 3_600_000_000,
  });
  const expected400LiveOnly = computeFlopUnifiedPoints({
    ...base,
    capGflops: 400_000,
    ready24h: 0,
    live7d: 0.6,
    settledGn: 3_600_000_000,
  });
  assert.equal(node400.genesisPoints, expected400Blended);
  assert.notEqual(node400.genesisPoints, expected400LiveOnly);
  assert.equal(
    node1054.genesisPoints,
    computeFlopUnifiedPoints({ ...base, capGflops: 1_054_000, settledGn: 21_600_000_000 }),
  );

  // Non-finite inputs must never produce NaN or Infinity.
  const guarded = computeFlopUnifiedPoints({
    model: 'qwen/qwen3-8b',
    capGflops: Infinity,
    vramGb: NaN,
    estTokS: Infinity,
    ready24h: NaN,
    live7d: Infinity,
    settledGn: Infinity,
    settleRate: NaN,
    activePoints: NaN,
  });
  assert.equal(Number.isFinite(guarded), true);
  assert.equal(guarded, 40);
});

test('filterSprintParticipants excludes unclaimed telemetry-only and passive FLOP miners and filterNetworkRows supports apple/nvidia', () => {
  const mixed = [
    { handle: 'mac-1', hardwareClass: 'apple_silicon', source: 'malibu', claimStatus: '', activeBridge: false },
    { handle: 'nv-1', hardwareClass: 'nvidia', source: 'malibu', claimStatus: '', activeBridge: false },
    { handle: 'flop-claimed', hardwareClass: 'flop', source: 'flop', claimStatus: 'claimed', activeBridge: false },
    { handle: 'flop-paid-routed', hardwareClass: 'flop', source: 'flop', claimStatus: 'unclaimed', activeBridge: true, activePoints: 25, activeTier: '5x' },
    { handle: 'flop-bridge-tier', hardwareClass: 'flop', source: 'flop', claimStatus: 'unclaimed', activeBridge: true, activePoints: 0, activeTier: '5x_bridge' },
    { handle: 'flop-telemetry-only', hardwareClass: 'flop', source: 'flop', claimStatus: 'unclaimed', activeBridge: true, activePoints: 0, activeTier: '' },
    { handle: 'flop-passive', hardwareClass: 'flop', source: 'flop', claimStatus: 'unclaimed', activeBridge: false },
  ];

  const sprint = filterSprintParticipants(mixed);
  assert.deepEqual(
    sprint.map((n) => n.handle),
    ['mac-1', 'nv-1', 'flop-claimed', 'flop-paid-routed', 'flop-bridge-tier'],
  );

  assert.deepEqual(filterNetworkRows(sprint, { source: 'apple' }).map((n) => n.handle), ['mac-1']);
  assert.deepEqual(filterNetworkRows(sprint, { source: 'nvidia' }).map((n) => n.handle), ['nv-1']);
  assert.deepEqual(filterNetworkRows(sprint, { source: 'claimed' }).map((n) => n.handle), ['flop-claimed']);
  assert.deepEqual(filterNetworkRows(sprint, { source: 'all' }).length, 5);
});
