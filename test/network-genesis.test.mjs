import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import {
  filterGenesisNodes,
  formatCompactCount,
  formatPoints,
  formatTokRate,
  formatUSDC,
  genesisErrorView,
  normalizeGenesisPayload,
} from '../src/network-genesis.mjs';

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

test('network/index.html renders Genesis leaderboard & onboarding without forbidden or ROI copy', () => {
  const html = readFileSync(join(process.cwd(), 'network', 'index.html'), 'utf8');
  assert.match(html, /id="genesis-leaderboard"/);
  assert.match(html, /id="join-genesis"/);
  assert.match(html, /malibu-connector/);
  assert.match(html, /https:\/\/coordinator\.malibu\.tech/);
  assert.doesNotMatch(html, /\b(macprovider|streamvc|passive income|guaranteed yield|guaranteed return|ROI)\b/i);
});
