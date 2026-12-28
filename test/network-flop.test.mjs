import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import {
  buildFlopDirectoryHighlights,
  buildFlopShareToXUrl,
  computeFlopDirectoryStats,
  deriveFlopCoverage,
  displayFlopMinerName,
  fetchMyFlopMiners,
  filterFlopDirectoryMiners,
  filterFlopMiners,
  flopErrorView,
  formatAggregateCapacity,
  formatFlopTokens,
  formatGn,
  formatTflopsClean,
  normalizeFlopCatalogSnapshot,
  normalizeFlopHighlights,
  normalizeFlopMiner,
  normalizeFlopPayload,
  requestFlopChallenge,
  resolveNetworkInitialView,
  signWithInjectedWeb3,
  sortFlopDirectoryMiners,
  submitFlopClaim,
  submitFlopOptOut,
  updateFlopProfile,
} from '../src/network-flop.mjs';
import {
  mergeUnifiedFlopMiners,
  normalizeGenesisPayload,
} from '../src/network-genesis.mjs';

const SAMPLE_FLOP_PAYLOAD = {
  generated_at: '2026-12-09T02:00:00Z',
  stale_after: '2026-12-09T02:01:00Z',
  summary: {
    indexed_miners: 148,
    eligible_miners: 112,
    claimed_miners: 19,
    unclaimed_miners: 93,
    wash_excluded_miners: 36,
    daily_passive_budget: 25000,
    total_passive_points: 18420.5,
    total_active_points: 9120.25,
    season: 'pioneer-s1',
  },
  miners: [
    {
      rank: 1,
      ss58_address: '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY',
      ss58_short: '5Grwv…utQY',
      handle: 'flop-alice',
      display_handle: 'coastal-h100',
      x_handle: '@coastal_ai',
      model: 'Qwen/Qwen3-32B',
      cap_gflops: 989000,
      ready_24h: 0.994,
      live_7d: 0.981,
      claim_status: 'claimed',
      passive_points: 1420.5,
      active_points: 4510.25,
      total_points: 5930.75,
      active_tier: '10x',
      rank_delta_24h: 3,
      online: true,
    },
    {
      rank: 2,
      ss58_address: '5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty',
      ss58_short: '5FHne…94ty',
      handle: 'flop-bob',
      display_handle: '',
      x_handle: '',
      model: 'meta-llama/Llama-3.3-70B-Instruct',
      cap_gflops: 420000,
      ready_24h: 0.95,
      live_7d: 0.92,
      claim_status: 'unclaimed',
      passive_points: 1210.0,
      active_points: 0,
      total_points: 1210.0,
      active_tier: '',
      rank_delta_24h: -1,
      online: true,
    },
    {
      rank: 3,
      ss58_address: '5FLSigC9HGRKVhB9FiEo4Y3koPsNmBmLJbpXg2mp1hXcS59Y',
      ss58_short: '5FLSi…S59Y',
      handle: 'flop-charlie',
      display_handle: 'bay-rig',
      x_handle: 'bay_rig_dev',
      model: 'Qwen/Qwen3-32B',
      cap_gflops: 610000,
      ready_24h: 0.88,
      live_7d: 0.84,
      claim_status: 'claimed',
      passive_points: 800,
      active_points: 1950,
      total_points: 2750,
      active_tier: '5x',
      rank_delta_24h: 0,
      online: false,
    },
  ],
  race: {
    days: ['2026-12-03', '2026-12-04', '2026-12-05'],
    lines: [
      {
        ss58_address: '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY',
        handle: 'flop-alice',
        display_handle: 'coastal-h100',
        rank_now: 1,
        best_rank: 1,
        days_at_top: 2,
        points: [1800, 3900, 5930.75],
      },
      {
        ss58_address: '5FLSigC9HGRKVhB9FiEo4Y3koPsNmBmLJbpXg2mp1hXcS59Y',
        handle: 'flop-charlie',
        rank_now: 2,
        best_rank: 2,
        days_at_top: 0,
        points: [900, 1850, 2750],
      },
    ],
  },
  methodology: {
    version: 'flop-pioneer-v1',
    rules: [
      'Wash farms and duplicate coldkey clusters are excluded.',
      'Claimed miners earn 2x routing priority and 5x active points.',
    ],
  },
};

test('normalizeFlopPayload parses summary, miners, race, methodology, and freshness', () => {
  const fresh = normalizeFlopPayload(SAMPLE_FLOP_PAYLOAD, {
    nowMs: Date.parse('2026-12-09T02:00:30Z'),
  });
  assert.equal(fresh.status, 'success');
  assert.equal(fresh.freshness, 'fresh');
  assert.equal(fresh.summary.indexedMiners, 148);
  assert.equal(fresh.summary.eligibleMiners, 112);
  assert.equal(fresh.summary.claimedMiners, 19);
  assert.equal(fresh.summary.unclaimedMiners, 93);
  assert.equal(fresh.summary.washExcludedMiners, 36);
  assert.equal(fresh.summary.dailyPassiveBudget, 25000);
  assert.equal(fresh.summary.totalPassivePoints, 18420.5);
  assert.equal(fresh.summary.totalActivePoints, 9120.25);
  assert.equal(fresh.summary.season, 'pioneer-s1');

  assert.equal(fresh.miners.length, 3);
  assert.equal(fresh.miners[0].displayHandle, 'coastal-h100');
  assert.equal(fresh.miners[0].xHandle, 'coastal_ai');
  assert.equal(fresh.miners[0].claimStatus, 'claimed');
  assert.equal(fresh.miners[0].activeTier, '10x');
  assert.equal(fresh.miners[0].rankDelta24h, 3);
  assert.equal(fresh.miners[1].claimStatus, 'unclaimed');
  assert.equal(fresh.miners[1].activeTier, '');
  assert.equal(fresh.miners[1].rankDelta24h, -1);

  assert.equal(fresh.race.days.length, 3);
  assert.equal(fresh.race.lines.length, 2);
  assert.deepEqual(fresh.race.lines[0].points, [1800, 3900, 5930.75]);

  assert.equal(fresh.methodology.version, 'flop-pioneer-v1');
  assert.equal(fresh.methodology.rules.length, 2);

  const stale = normalizeFlopPayload(SAMPLE_FLOP_PAYLOAD, {
    nowMs: Date.parse('2026-12-09T02:02:00Z'),
  });
  assert.equal(stale.freshness, 'stale');
});

test('normalizeFlopHighlights uses server highlights when present and derives from miners when absent', () => {
  const view = normalizeFlopPayload(SAMPLE_FLOP_PAYLOAD, {
    nowMs: Date.parse('2026-12-09T02:00:30Z'),
  });
  // Omitted in SAMPLE_FLOP_PAYLOAD -> derived fallback
  assert.equal(view.highlights.fastestRigs[0].ss58Short, '5Grwv…utQY');
  assert.equal(view.highlights.fastestRigs[1].ss58Short, '5FLSi…S59Y');
  assert.equal(view.highlights.topClaimed.length, 2);
  assert.equal(view.highlights.topClaimed[0].totalPoints, 5930.75);
  assert.equal(view.highlights.topUnclaimed.length, 1);
  assert.equal(view.highlights.topUnclaimed[0].ss58Short, '5FHne…94ty');

  const explicit = normalizeFlopHighlights(
    {
      fastest_rigs: [{ ss58_address: '5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty', cap_gflops: 999999 }],
      top_claimed: [{ ss58_address: '5FLSigC9HGRKVhB9FiEo4Y3koPsNmBmLJbpXg2mp1hXcS59Y', total_points: 2750 }],
      top_unclaimed: [{ ss58_address: '5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty', total_points: 1210 }],
    },
    view.miners,
  );
  assert.equal(explicit.fastestRigs[0].ss58Short, '5FHne…94ty');
  assert.equal(explicit.topClaimed[0].displayHandle, 'bay-rig');
  assert.equal(explicit.topUnclaimed[0].ss58Short, '5FHne…94ty');
});

test('displayFlopMinerName, filterFlopMiners, buildFlopShareToXUrl, and flopErrorView behave as specified', () => {
  assert.equal(
    displayFlopMinerName({ displayHandle: 'coastal-h100', ss58Short: '5Grwv…utQY', handle: 'flop-alice' }),
    'coastal-h100',
  );
  assert.equal(
    displayFlopMinerName({ displayHandle: '', ss58Short: '5FHne…94ty', handle: 'flop-bob' }),
    '5FHne…94ty',
  );
  assert.equal(
    displayFlopMinerName({ displayHandle: '', ss58Short: '', handle: 'flop-fallback' }),
    'flop-fallback',
  );

  const view = normalizeFlopPayload(SAMPLE_FLOP_PAYLOAD);
  assert.equal(filterFlopMiners(view.miners, { filter: 'all' }).length, 3);
  assert.equal(filterFlopMiners(view.miners, { filter: 'unclaimed' }).length, 1);
  assert.equal(filterFlopMiners(view.miners, { filter: 'claimed' }).length, 2);
  assert.equal(filterFlopMiners(view.miners, { model: 'Qwen/Qwen3-32B' }).length, 2);
  assert.equal(filterFlopMiners(view.miners, { query: '5FHneW46x' }).length, 1);
  assert.equal(filterFlopMiners(view.miners, { query: '@coastal_ai' }).length, 1);
  assert.equal(filterFlopMiners(view.miners, { query: 'bay-rig' }).length, 1);
  assert.equal(filterFlopMiners(view.miners, { query: 'Llama-3.3' }).length, 1);

  const shareUrl = buildFlopShareToXUrl(view.miners[0], 1);
  assert.ok(shareUrl.startsWith('https://x.com/intent/tweet?text='));
  const decoded = decodeURIComponent(shareUrl);
  assert.match(decoded, /#1/);
  assert.match(decoded, /coastal-h100/);
  assert.match(decoded, /989 TFLOPS/);
  assert.doesNotMatch(decoded, /G_n/);
  assert.doesNotMatch(decoded, /—/);
  assert.match(decoded, /2× Malibu routing priority/);
  assert.match(decoded, /5× active points/);
  assert.match(decoded, /https:\/\/malibu\.tech\/network\//);

  const errView = flopErrorView(new Error('HTTP 503'), null);
  assert.equal(errView.status, 'error');
  assert.equal(errView.miners.length, 0);

  const staleView = flopErrorView(new Error('timeout'), view);
  assert.equal(staleView.status, 'success');
  assert.equal(staleView.freshness, 'stale');
});

test('FLOP claim, opt-out, profile, and my-miners API helpers send expected requests', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ ok: true, nonce: 'n-123', message: 'sign-me' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  try {
    await requestFlopChallenge('https://api.malibu.tech/', {
      action: 'claim',
      ss58Address: '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY',
      apiKey: 'mp_test_key',
    });
    assert.equal(calls[0].url, 'https://api.malibu.tech/v1/flop/claim/challenge');
    assert.equal(calls[0].init.method, 'POST');
    assert.equal(calls[0].init.headers.Authorization, 'Bearer mp_test_key');

    await requestFlopChallenge('', {
      action: 'opt_out',
      ss58Address: '5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty',
      apiKey: 'mp_should_not_send_for_opt_out',
    });
    assert.equal(calls[1].url, '/v1/flop/claim/challenge');
    assert.equal(calls[1].init.headers.Authorization, undefined);

    await submitFlopClaim('/api/mp', {
      nonce: 'n-123',
      ss58Address: '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY',
      signatureHex: '0xdeadbeef',
      displayHandle: 'coastal-h100',
      xHandle: '@coastal_ai',
      apiKey: 'mp_test_key',
    });
    assert.equal(calls[2].url, '/api/mp/v1/flop/claim');
    const claimBody = JSON.parse(calls[2].init.body);
    assert.equal(claimBody.x_handle, 'coastal_ai');
    assert.equal(claimBody.display_handle, 'coastal-h100');

    await submitFlopOptOut('', {
      nonce: 'n-opt',
      ss58Address: '5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty',
      signatureHex: '0xcafe',
    });
    assert.equal(calls[3].url, '/v1/flop/opt-out');
    assert.equal(calls[3].init.headers.Authorization, undefined);

    await updateFlopProfile('/api/mp', {
      ss58Address: '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY',
      displayHandle: 'new-name',
      xHandle: '@new_x',
      apiKey: 'mp_test_key',
    });
    assert.equal(calls[4].url, '/api/mp/v1/flop/profile');
    assert.equal(calls[4].init.method, 'PUT');

    await fetchMyFlopMiners('/api/mp', { apiKey: 'mp_test_key' });
    assert.equal(calls[5].url, '/api/mp/v1/flop/my-miners');
    assert.equal(calls[5].init.method, 'GET');
    assert.equal(calls[5].init.headers.Authorization, 'Bearer mp_test_key');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('signWithInjectedWeb3 signs with matching injectedWallet or throws clean CLI fallback error', async () => {
  const originalInjected = globalThis.injectedWeb3;
  try {
    delete globalThis.injectedWeb3;
    await assert.rejects(
      () => signWithInjectedWeb3('5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY', 'hello'),
      /subkey sign/i,
    );

    let capturedSignRaw = null;
    globalThis.injectedWeb3 = {
      'polkadot-js': {
        enable: async () => ({
          accounts: {
            get: async () => [{ address: '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY' }],
          },
          signer: {
            signRaw: async (req) => {
              capturedSignRaw = req;
              return { signature: '0x010203' };
            },
          },
        }),
      },
    };

    const res = await signWithInjectedWeb3('5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY', 'flop_miner_claim_v1:abc');
    assert.equal(res.signatureHex, '0x010203');
    assert.equal(res.walletName, 'polkadot-js');
    assert.equal(capturedSignRaw.type, 'bytes');
    assert.ok(capturedSignRaw.data.startsWith('0x'));
  } finally {
    if (originalInjected === undefined) delete globalThis.injectedWeb3;
    else globalThis.injectedWeb3 = originalInjected;
  }
});

test('network/index.html, network/flop/index.html, vite.config.js, and console FLOP view are wired cleanly', () => {
  const root = process.cwd();
  const netHtml = readFileSync(join(root, 'network', 'index.html'), 'utf8');
  assert.doesNotMatch(netHtml, /data-leaderboard-tab=/);
  assert.doesNotMatch(netHtml, /id="flop-leaderboard"/);
  assert.doesNotMatch(netHtml, /data-genesis-filter=/);
  assert.match(netHtml, /data-net-view-tab="flop" aria-selected="true"/);
  assert.match(netHtml, /data-net-view-tab="stats" aria-selected="false"/);
  assert.match(netHtml, /data-net-view-tab="verify" aria-selected="false"/);
  assert.match(netHtml, /data-net-view-tab="leaderboard" aria-selected="false" hidden/);
  assert.match(netHtml, /data-net-view-panel="leaderboard" hidden/);
  assert.match(netHtml, /data-net-view-panel="flop">/);
  assert.match(netHtml, /data-net-view-panel="stats" hidden/);
  assert.match(netHtml, /data-net-view-panel="verify" hidden/);
  assert.match(netHtml, /data-sprint-flop-callout/);
  assert.match(netHtml, /data-switch-net-tab="flop"/);
  const sprintSectionMatch = netHtml.match(/<section id="genesis-leaderboard"[\s\S]*?<\/section>/);
  assert.ok(sprintSectionMatch, 'Expected #genesis-leaderboard section');
  assert.match(sprintSectionMatch[0], /data-switch-net-tab="flop"[^>]*>← Back to FLOP Network<\/button>/);
  assert.match(netHtml, /data-flop-tab-count/);
  assert.match(netHtml, /data-genesis-pagination/);
  assert.match(netHtml, /data-genesis-page-prev/);
  assert.match(netHtml, /data-genesis-page-next/);
  assert.match(netHtml, /data-genesis-page-status/);
  assert.match(netHtml, /data-flop-coverage-strip/);
  assert.match(netHtml, /data-cov-gn/);
  assert.match(netHtml, /data-cov-capacity/);
  assert.match(netHtml, /data-net-source-filter="all"/);
  assert.match(netHtml, /data-net-source-filter="apple"/);
  assert.match(netHtml, /data-net-source-filter="nvidia"/);
  assert.match(netHtml, /data-net-source-filter="claimed"/);
  assert.match(netHtml, /data-flop-dir-panel/);
  assert.match(netHtml, /data-flop-dir-podium/);
  assert.match(netHtml, /data-flop-dir-highlights/);
  assert.match(netHtml, /data-flop-dir-sort="tokens" aria-pressed="true"/);
  assert.match(netHtml, /data-flop-dir-sort="capacity"/);
  assert.match(netHtml, /data-flop-dir-sort="sessions"/);
  assert.match(netHtml, /data-flop-dir-sort="uptime"/);
  assert.doesNotMatch(netHtml, /data-flop-dir-sort="settled_gn"/);
  assert.doesNotMatch(netHtml, /Settled G_n/);
  const flopPanelMatch = netHtml.match(/<div class="net-view-panel" data-net-view-panel="flop">[\s\S]*?<!-- \/data-net-view-panel="flop" -->/);
  assert.ok(flopPanelMatch, 'Expected FLOP Network directory panel');
  assert.doesNotMatch(flopPanelMatch[0], /G_n/);
  assert.doesNotMatch(netHtml, /G_n/);
  assert.match(netHtml, /data-flop-dir-filter="all"/);
  assert.match(netHtml, /data-flop-dir-filter="active_bridge"/);
  assert.match(netHtml, /data-flop-dir-filter="claimed"/);
  assert.match(netHtml, /data-flop-dir-filter="unclaimed"/);
  assert.match(netHtml, /data-flop-dir-search/);
  assert.match(netHtml, /data-flop-dir-model-select/);
  assert.match(netHtml, /data-flop-dir-pagination/);
  assert.match(netHtml, /data-genesis-model-select/);
  assert.match(netHtml, /data-open-flop-claim/);
  assert.match(netHtml, /data-flop-claim-lookup-step/);
  assert.match(netHtml, /100% independent/);
  assert.doesNotMatch(netHtml, /data-genesis-more-toggle/);
  assert.doesNotMatch(netHtml, /Top 3 on Dec 15/);
  assert.doesNotMatch(netHtml, /Week 1 Sprint/);
  assert.match(netHtml, /2× Malibu routing priority/);
  assert.match(netHtml, /5× active points/);
  assert.match(netHtml, /data-flop-claim-modal/);
  assert.match(netHtml, /data-flop-optout-modal/);
  assert.match(netHtml, /flop_miner_claim_v1/);
  assert.match(netHtml, /flop_miner_opt_out_v1/);
  const allowedCliCmd = 'go run ./cmd/macprovider-verify tee --url https://api.malibu.tech --json';
  assert.equal(netHtml.split(allowedCliCmd).length - 1, 1, 'Expected single Verify CLI command in network/index.html');
  const netHtmlSanitized = netHtml.replace(allowedCliCmd, '');
  assert.doesNotMatch(netHtmlSanitized, /\b(macprovider|streamvc|passive income|guaranteed yield|guaranteed return|ROI|Vampire Upgrade|Wholesale Pass|malibu-connector)\b/i);

  const netJs = readFileSync(join(root, 'src', 'network.js'), 'utf8');
  assert.match(netJs, /flop-catalog\.firstset\.xyz\/v1\/snapshot\.json/);
  assert.match(netJs, /normalizeFlopCatalogSnapshot\(/);
  assert.match(netJs, /mergeUnifiedFlopMiners\(/);
  assert.match(netJs, /estimateFlopTokens\(/);
  assert.match(netJs, /bindNetViewTabs\(/);
  assert.match(netJs, /resolveFlopEstimatedTokens\(/);
  assert.match(netJs, /resolveNetworkInitialView\(/);
  assert.equal(resolveNetworkInitialView('', ''), 'flop');
  assert.equal(resolveNetworkInitialView('?tab=flop', '#stats'), 'flop');
  assert.equal(resolveNetworkInitialView('?tab=stats', ''), 'stats');
  assert.equal(resolveNetworkInitialView('?tab=verify', ''), 'verify');
  assert.equal(resolveNetworkInitialView('?tab=leaderboard', ''), 'leaderboard');
  assert.equal(resolveNetworkInitialView('?tab=sprint', ''), 'leaderboard');
  assert.equal(resolveNetworkInitialView('', '#stats'), 'stats');
  assert.equal(resolveNetworkInitialView('', '#verify'), 'verify');
  assert.equal(resolveNetworkInitialView('', '#genesis-leaderboard'), 'leaderboard');
  assert.equal(resolveNetworkInitialView('', '#join-genesis'), 'leaderboard');
  assert.match(netJs, /filterSprintParticipants\(/);
  assert.match(netJs, /paintFlopDirectory\(/);
  assert.match(netJs, /cleanModelLabel\(/);
  assert.match(netJs, /const startIdx = \(!isSearching && activeRows\.length > 3\) \? 3 : 0;/);
  assert.doesNotMatch(netJs, /'Settled GN'/);
  assert.doesNotMatch(netJs, /SETTLED VOLUME/);
  assert.doesNotMatch(netJs, /Day-1 passive/);
  assert.doesNotMatch(netJs, /slotsTotal > 0 \? ` · \$\{n\.slotsFree\}\/\$\{n\.slotsTotal\} free`/);

  const stylesCss = readFileSync(join(root, 'src', 'styles.css'), 'utf8');
  assert.match(stylesCss, /\.net-modal-backdrop\s*\{[^}]*z-index:\s*1200/s);

  const flopHtml = readFileSync(join(root, 'network', 'flop', 'index.html'), 'utf8');
  assert.match(flopHtml, /url=\/network\//);
  assert.match(flopHtml, /window\.location\.replace\('\/network\/'\)/);
  assert.doesNotMatch(flopHtml, /G_n/);
  assert.match(flopHtml, /https:\/\/malibu\.tech\/network\/flop\//);
  assert.match(flopHtml, /og:title/);
  assert.match(flopHtml, /twitter:card/);
  assert.doesNotMatch(flopHtml, /\b(macprovider|streamvc|passive income|guaranteed yield|guaranteed return|ROI|Vampire Upgrade|Wholesale Pass|malibu-connector)\b/i);

  const viteCfg = readFileSync(join(root, 'vite.config.js'), 'utf8');
  assert.match(viteCfg, /'network-flop':\s*resolve\(__dirname,\s*'network\/flop\/index\.html'\)/);
  assert.match(viteCfg, /'\/v1\/flop'/);

  const workspaceJs = readFileSync(join(root, 'console', 'workspace.js'), 'utf8');
  assert.match(workspaceJs, /import \* as flop from '\.\/views\/flop\.js';/);
  assert.match(workspaceJs, /\bflop,/);

  const consoleHtml = readFileSync(join(root, 'console', 'index.html'), 'utf8');
  assert.match(consoleHtml, /data-workspace="account"/);
  assert.match(readFileSync(join(root, 'console', 'workspace-groups.mjs'), 'utf8'), /\['flop', 'FLOP Miners'\]/);

  const consoleFlopJs = readFileSync(join(root, 'console', 'views', 'flop.js'), 'utf8');
  assert.match(consoleFlopJs, /fetchMyFlopMiners/);
  assert.match(consoleFlopJs, /updateFlopProfile/);
  assert.match(consoleFlopJs, /\/host\//);
  assert.match(consoleFlopJs, /malibu-node/);
});

test('normalizeFlopCatalogSnapshot decodes live CC0 schema, enforces anti-wash gates, and merges into unified board', () => {
  const cc0Snapshot = {
    generatedAt: '2026-12-09T04:56:52.080Z',
    models: [
      {
        name: 'Qwen/Qwen3-8B',
        registry: { gflopsPerToken: '17' },
      },
    ],
    miners: [
      {
        account: '5CDDawi7y348TyNhwZxzi8NaKt1xw8B8fAcGZT1K2QUMAKkG',
        status: 'ok',
        active: true,
        model: 'qwen/qwen3-8b',
        keyBinding: { status: 'bound' },
        capGflopsPerSec: 168170,
        calibration: { leaseActive: true, verifiedJobs: 64, capGflopsPerSec: 168170 },
        stake: { self: '0', delegated: '34999999999408000000000', sponsored: '34999999999408000000000' },
        minEscrow: '3300000000000000000',
        offers: 52,
        uptime: { ready24h: 0.83, live7d: 0.99 },
        reliability: {
          channelsOpened: 5582,
          settled: 4221,
          timeouts: 568,
          forceOpenExpired: 419,
          offerOpenFailed: 381,
          settledMinerPaid: '27411229345785866493185',
          settledGn: '20360716',
        },
        endpoints: [{ origin: 'https://m2.gpupark.xyz', status: 'ok', latencyMs: 551 }],
      },
      {
        account: '5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty',
        status: 'ok',
        active: true,
        model: 'qwen/qwen3-14b',
        keyBinding: { status: 'bound' },
        calibration: { leaseActive: true, verifiedJobs: 12, capGflopsPerSec: 150000 },
        totalStake: 5000,
        minEscrow: '1000000000000000000',
        offers: 5,
        uptime: { ready24h: 0.95, live7d: 0.95 },
        reliability: {
          channelsOpened: 200,
          settled: 180,
          timeouts: 5,
          settledMinerPaid: '5000000000000000000000', // 5000 FLOP
          settledGn: '100000', // 0.05 FLOP/GN > 0.008 -> wash excluded!
        },
        endpoints: [{ origin: 'https://clean-node.example.com', status: 'ok' }],
      },
      {
        account: '5FLSigC9HGRKVhB9FiEo4Y3koPsNmBmLJbpXg2mp1hXcS59Y',
        status: 'ok',
        active: true,
        model: 'qwen/qwen3-8b',
        keyBinding: { status: 'bound' },
        calibration: { leaseActive: true, verifiedJobs: 20, capGflopsPerSec: 120000 },
        totalStake: 5000,
        offers: 2,
        uptime: { ready24h: 0.95, live7d: 0.95 },
        reliability: { settled: 50, timeouts: 1 },
        endpoints: [{ origin: 'https://abc.trycloudflare.com', status: 'ok' }],
      },
    ],
  };

  const flopView = normalizeFlopCatalogSnapshot(cc0Snapshot);
  assert.equal(flopView.status, 'success');
  assert.equal(flopView.summary.indexedMiners, 3);
  assert.equal(flopView.summary.eligibleMiners, 1);
  assert.equal(flopView.summary.washExcludedMiners, 1);
  assert.equal(flopView.miners.length, 1);
  assert.equal(flopView.miners[0].ss58Address, '5CDDawi7y348TyNhwZxzi8NaKt1xw8B8fAcGZT1K2QUMAKkG');
  assert.equal(flopView.miners[0].settledGn, 20360716);
  assert.equal(flopView.miners[0].gflopsPerToken, 17);
  assert.equal(flopView.miners[0].estimatedTokens, Math.round(20360716 / 17));
  assert.equal(flopView.miners[0].estimatedVramGb, 24);
  assert.ok(flopView.miners[0].estimatedTokS > 0);
  assert.ok(flopView.miners[0].totalPoints > 150 && flopView.miners[0].totalPoints < 650);

  const genesisView = normalizeGenesisPayload({
    season: 1,
    generated_at: '2026-12-09T05:00:00Z',
    stale_after: '2026-12-09T05:01:00Z',
    summary: { genesis_slots_total: 100, genesis_slots_claimed: 1, eligible_nodes_total: 1, nodes_online: 1, apple_nodes: 1, nvidia_nodes: 0 },
    nodes: [{ rank: 1, handle: 'node-aaa11111', hardware_class: 'apple_silicon', genesis_points: 10, online: true }],
  });
  const unified = mergeUnifiedFlopMiners(genesisView, flopView);
  assert.equal(unified.nodes.length, 2);
  assert.equal(unified.summary.flopNodes, 1);
  assert.equal(unified.nodes[0].hardwareClass, 'flop');
  assert.equal(unified.nodes[0].claimStatus, 'unclaimed');
  assert.equal(unified.nodes[0].settledGn, 20360716);
  assert.equal(unified.nodes[0].estimatedTokens, Math.round(20360716 / 17));
  assert.equal(unified.nodes[0].gpuTier, 'FLOP 168 TF/s · 24 GB+');
  assert.equal(unified.nodes[0].ramGb, 24);
  assert.ok(unified.nodes[0].liveTokS > 0);
});

test('normalizeFlopPayload and deriveFlopCoverage handle v2 telemetry, external_unverified, and v1 fallback', () => {
  const v2Payload = {
    generated_at: '2026-12-26T12:00:00Z',
    stale_after: '2026-12-26T12:02:00Z',
    sources: [
      { name: 'firstset', ok: true, count: 1400, updated_at: '2026-12-26T11:59:00Z' },
      { name: 'flopmesh_miners', ok: true, count: 950, updated_at: '2026-12-26T11:58:00Z' },
      { name: 'flopmesh_network_map', ok: true, count: 42 },
    ],
    total_indexed: 2350,
    sybil_filtered: 280,
    eligible_count: 2070,
    active_bridge_count: 14,
    summary: {
      sybil_excluded_count: 280,
      claimed_miners: 18,
    },
    methodology: { version: 'flop-pioneer-v2' },
    miners: [
      {
        rank: 1,
        ss58_address: '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY',
        handle: 'rig-alpha',
        operator: 'op-coast',
        model: 'Qwen/Qwen3-8B',
        claim_status: 'claimed',
        passive_points: 120,
        active_points: 50,
        total_points: 170,
        active_tier: '5x',
        external_unverified: false,
      },
      {
        rank: 2,
        ss58_address: '5FHneW46xGXgs5mUiveU4sbTyGBzmstUspZC92UhjJM694ty',
        handle: 'mesh-offer-only',
        operator: 'op-mesh',
        model: 'Qwen/Qwen3-14B',
        claim_status: 'unclaimed',
        passive_points: 0,
        active_points: 0,
        total_points: 0,
        ready_24h: 0.8,
        live_7d: 0.8,
        external_unverified: true,
      },
    ],
  };

  const v2View = normalizeFlopPayload(v2Payload, { nowMs: Date.parse('2026-12-26T12:00:30Z') });
  assert.equal(v2View.hasV2Coverage, true);
  assert.equal(v2View.totalIndexed, 2350);
  assert.equal(v2View.sybilFiltered, 280);
  assert.equal(v2View.eligibleCount, 2070);
  assert.equal(v2View.activeBridgeCount, 14);
  assert.equal(v2View.methodology.version, 'flop-pioneer-v2');
  assert.equal(v2View.miners[0].operator, 'op-coast');
  assert.equal(v2View.miners[0].activeBridge, true);
  assert.equal(v2View.miners[1].externalUnverified, true);
  assert.equal(v2View.miners[1].passivePoints, 0);
  assert.equal(filterFlopMiners(v2View.miners, { query: 'op-mesh' }).length, 1);

  const v2Cov = deriveFlopCoverage(v2View);
  assert.equal(v2Cov.available, true);
  assert.equal(v2Cov.hasV2Fields, true);
  assert.equal(v2Cov.minerSources.length, 2);
  assert.equal(v2Cov.sybilMapOperatorsExcluded, 42);
  assert.equal(v2Cov.externalUnverifiedCount, 1);
  assert.equal(v2Cov.activeBridgeCount, 14);
  assert.equal(v2Cov.methodologyVersion, 'flop-pioneer-v2');

  // Ensure v1 payload (no sources/top-level v2 counts) falls back safely
  const v1View = normalizeFlopPayload(SAMPLE_FLOP_PAYLOAD, { nowMs: Date.parse('2026-12-09T02:00:30Z') });
  const v1Cov = deriveFlopCoverage(v1View);
  assert.equal(v1Cov.available, true);
  assert.equal(v1Cov.hasV2Fields, false);
  assert.equal(v1Cov.totalIndexed, 148);
  assert.equal(v1Cov.sybilFiltered, 36);
  assert.equal(v1Cov.eligibleCount, 112);
  assert.equal(v1Cov.activeBridgeCount, 2);
  assert.equal(v1Cov.externalUnverifiedCount, 0);
  assert.equal(v1Cov.methodologyVersion, 'flop-pioneer-v1');
});

test('FLOP directory formatters, stats, sorting, filtering, highlights, and normalized fields work deterministically', () => {
  assert.equal(formatGn(0), '—');
  assert.equal(formatGn(-5), '—');
  assert.equal(formatGn(450), '450 G_n');
  assert.equal(formatGn(1500), '1.5K G_n');
  assert.equal(formatGn(2_340_000), '2.34M G_n');
  assert.equal(formatGn(12_500_000_000), '12.5B G_n');
  assert.equal(formatGn(3_250_000_000_000), '3.25T G_n');

  assert.equal(formatAggregateCapacity(0), '—');
  assert.equal(formatAggregateCapacity(820), '820 GF/s');
  assert.equal(formatAggregateCapacity(42_500), '42.5 TF/s');
  assert.equal(formatAggregateCapacity(2_450_000), '2.45 PF/s');

  assert.equal(formatFlopTokens(0), '—');
  assert.equal(formatFlopTokens(-10), '—');
  assert.equal(formatFlopTokens(NaN), '—');
  assert.equal(formatFlopTokens(1400), '1.4K tok');
  assert.equal(formatFlopTokens(84_200_000), '84.2M tok');
  assert.equal(formatFlopTokens(3_600_000_000), '3.60B tok');
  assert.equal(formatFlopTokens(427_000_000_000), '427B tok');
  assert.equal(formatFlopTokens(3_600_000_000, { unit: '' }), '3.60B');
  assert.equal(formatFlopTokens(3_600_000_000, { approx: false, unit: 'tokens' }), '3.60B tokens');
  assert.equal(formatFlopTokens(3_600_000_000, { approx: true, unit: 'tokens' }), '~3.60B tokens');

  assert.equal(formatTflopsClean(0), '—');
  assert.equal(formatTflopsClean(-5), '—');
  assert.equal(formatTflopsClean(820), '820 GFLOPS');
  assert.equal(formatTflopsClean(42_500), '42.5 TFLOPS');
  assert.equal(formatTflopsClean(649_123), '649 TFLOPS');
  assert.equal(formatTflopsClean(1_627_400), '1,627 TFLOPS');
  assert.equal(formatTflopsClean(3_569_000), '3,569 TFLOPS');

  const dirPayload = {
    generated_at: '2026-12-27T01:00:00Z',
    stale_after: '2026-12-27T01:02:00Z',
    miners: [
      {
        ss58_address: '5DirAlpha1111111111111111111111111111111111111',
        handle: 'alpha',
        display_handle: 'Alpha Rig',
        operator: 'op-west',
        x_handle: '@alpha_rig',
        model: 'Qwen/Qwen3-32B',
        settled_gn: 500_000_000,
        cap_gflops: 200_000,
        settled_count: 100,
        ready_24h: 0.91,
        settle_rate: 0.85,
        latency_ms: 420,
        total_stake_flop: 15000,
        claim_status: 'claimed',
        active_bridge: true,
        active_points: 200,
      },
      {
        ss58_address: '5DirBeta22222222222222222222222222222222222222',
        handle: 'beta',
        operator: 'op-east',
        model: 'Qwen/Qwen3-8B',
        settled_gn: 900_000_000,
        cap_gflops: 150_000,
        settled_count: 450,
        ready_24h: 0.99,
        settle_rate: 0.97,
        latency_ms: 210,
        total_stake_flop: 8000,
        claim_status: 'unclaimed',
        active_bridge: false,
      },
      {
        ss58_address: '5DirGamma3333333333333333333333333333333333333',
        handle: 'gamma',
        model: 'Qwen/Qwen3-32B',
        settled_gn: 500_000_000,
        cap_gflops: 700_000,
        settled_count: 25,
        ready_24h: 0.99,
        settle_rate: 0.99,
        claim_status: 'claimed',
        active_bridge: false,
      },
      {
        ss58_address: '5DirDelta4444444444444444444444444444444444444',
        handle: 'delta',
        model: 'meta-llama/Llama-3.3-70B-Instruct',
        settled_gn: 0,
        cap_gflops: 50_000,
        settled_count: 0,
        ready_24h: 0.80,
        settle_rate: 0,
        claim_status: 'unclaimed',
        active_bridge: false,
      },
    ],
  };

  const view = normalizeFlopPayload(dirPayload, { nowMs: Date.parse('2026-12-27T01:00:30Z') });
  assert.equal(view.miners[0].latencyMs, 420);
  assert.equal(view.miners[0].totalStakeFlop, 15000);
  assert.equal(view.miners[1].latencyMs, 210);
  assert.equal(view.miners[1].totalStakeFlop, 8000);

  const stats = computeFlopDirectoryStats(view.miners);
  assert.equal(stats.totalMiners, 4);
  assert.equal(stats.totalSettledGn, 1_900_000_000);
  const expectedTotalTokens = view.miners.reduce((sum, m) => sum + m.estimatedTokens, 0);
  assert.equal(stats.totalEstimatedTokens, expectedTotalTokens);
  assert.ok(stats.totalEstimatedTokens > 0);
  assert.equal(stats.totalCapGflops, 1_100_000);
  assert.equal(stats.totalSessions, 575);
  assert.equal(stats.claimedCount, 2);
  assert.equal(stats.activeBridgeCount, 1);
  assert.equal(stats.modelCounts['Qwen/Qwen3-32B'], 2);
  assert.equal(stats.modelCounts['Qwen/Qwen3-8B'], 1);

  // Sorting does not mutate input array
  const origFirst = view.miners[0].handle;
  const byTokensDefault = sortFlopDirectoryMiners(view.miners);
  const byTokens = sortFlopDirectoryMiners(view.miners, 'tokens');
  // beta (900M / 17 ≈ 52.9M tok) > gamma (500M / 64 ≈ 7.81M, higher capGflops) = alpha (500M / 64 ≈ 7.81M) > delta (0)
  assert.deepEqual(byTokensDefault.map((m) => m.handle), ['beta', 'gamma', 'alpha', 'delta']);
  assert.deepEqual(byTokens.map((m) => m.handle), ['beta', 'gamma', 'alpha', 'delta']);
  const byGn = sortFlopDirectoryMiners(view.miners, 'settled_gn');
  assert.deepEqual(byGn.map((m) => m.handle), ['beta', 'gamma', 'alpha', 'delta']); // gamma beats alpha on capGflops tie-break
  assert.equal(view.miners[0].handle, origFirst);

  const byCap = sortFlopDirectoryMiners(view.miners, 'capacity');
  assert.deepEqual(byCap.map((m) => m.handle), ['gamma', 'alpha', 'beta', 'delta']);

  const bySessions = sortFlopDirectoryMiners(view.miners, 'sessions');
  assert.deepEqual(bySessions.map((m) => m.handle), ['beta', 'alpha', 'gamma', 'delta']);

  const byUptime = sortFlopDirectoryMiners(view.miners, 'uptime');
  assert.deepEqual(byUptime.map((m) => m.handle), ['gamma', 'beta', 'alpha', 'delta']); // gamma beats beta on settleRate tie-break

  // Filtering
  assert.equal(filterFlopDirectoryMiners(view.miners, { filter: 'all' }).length, 4);
  assert.equal(filterFlopDirectoryMiners(view.miners, { filter: 'active_bridge' }).length, 1);
  assert.equal(filterFlopDirectoryMiners(view.miners, { filter: 'claimed' }).length, 2);
  assert.equal(filterFlopDirectoryMiners(view.miners, { filter: 'unclaimed' }).length, 2);
  assert.equal(filterFlopDirectoryMiners(view.miners, { model: 'qwen/qwen3-32b' }).length, 2);
  assert.equal(filterFlopDirectoryMiners(view.miners, { query: 'op-east' }).length, 1);
  assert.equal(filterFlopDirectoryMiners(view.miners, { query: '@alpha_rig' }).length, 1);
  assert.equal(filterFlopDirectoryMiners(view.miners, { query: 'Llama-3.3' }).length, 1);

  // Highlights (top 3, excluding zero)
  const hl = buildFlopDirectoryHighlights(view.miners);
  assert.deepEqual(hl.topTokens.map((m) => m.handle), ['beta', 'gamma', 'alpha']);
  assert.deepEqual(hl.topSettledGn.map((m) => m.handle), ['beta', 'gamma', 'alpha']);
  assert.deepEqual(hl.fastestRigs.map((m) => m.handle), ['gamma', 'alpha', 'beta']);
  assert.deepEqual(hl.topSessions.map((m) => m.handle), ['beta', 'alpha', 'gamma']);

  // Share URL includes human tokens & TFLOPS, no G_n jargon, no em dash, clean /network/
  const shareUrl = decodeURIComponent(buildFlopShareToXUrl(view.miners[0], 2));
  assert.match(shareUrl, /7\.81M tokens est\./);
  assert.doesNotMatch(shareUrl, /~7\.81M tokens/);
  assert.match(shareUrl, /200 TFLOPS/);
  assert.doesNotMatch(shareUrl, /G_n/);
  assert.doesNotMatch(shareUrl, /—/);
  assert.match(shareUrl, /https:\/\/malibu\.tech\/network\//);

  // Miners with only settledGn (no estimatedTokens) resolve tokens cleanly across stats, sort, highlights, and share URL
  const rawOnlyGn = [
    { ss58Address: '5RawA', handle: 'raw-a', model: 'Qwen/Qwen3-8B', settledGn: 17_000_000, capGflops: 100_000, settledCount: 10 },
    { ss58Address: '5RawB', handle: 'raw-b', model: 'Qwen/Qwen3-14B', settledGn: 60_000_000, capGflops: 200_000, settledCount: 20 },
  ];
  const rawStats = computeFlopDirectoryStats(rawOnlyGn);
  assert.equal(rawStats.totalEstimatedTokens, 3_000_000);
  assert.deepEqual(sortFlopDirectoryMiners(rawOnlyGn, 'tokens').map((m) => m.handle), ['raw-b', 'raw-a']);
  assert.deepEqual(buildFlopDirectoryHighlights(rawOnlyGn).topTokens.map((m) => m.handle), ['raw-b', 'raw-a']);
  assert.match(decodeURIComponent(buildFlopShareToXUrl(rawOnlyGn[1], 1)), /2\.00M tokens est\./);
  assert.doesNotMatch(decodeURIComponent(buildFlopShareToXUrl(rawOnlyGn[1], 1)), /~2\.00M tokens/);

  const telemetryMiner = normalizeFlopMiner({
    active_bridge: true,
    routed_count: 20,
    routed_gn: 361197,
    active_tier: 'none',
    active_points: 0,
  });
  assert.equal(telemetryMiner.activeBridge, true);
  assert.equal(telemetryMiner.routedCount, 20);
  assert.equal(telemetryMiner.routedGn, 361197);
  assert.equal(telemetryMiner.activeTier, '');
  assert.equal(telemetryMiner.activePoints, 0);

  const inferredRouted = normalizeFlopMiner({ routed_count: 3, routed_gn: 48000 });
  assert.equal(inferredRouted.activeBridge, true);
  assert.equal(inferredRouted.routedCount, 3);

  const bridgeTierMiner = normalizeFlopMiner({ active_tier: '5x_bridge' });
  assert.equal(bridgeTierMiner.activeTier, '5x');
  assert.equal(bridgeTierMiner.activeBridge, true);

  const nativeTierMiner = normalizeFlopMiner({ active_tier: '10x_native' });
  assert.equal(nativeTierMiner.activeTier, '10x');
  assert.equal(nativeTierMiner.activeBridge, true);
});
