import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  AGENT_TOOLS,
  PROTOCOLS,
  UNLIMITED_FUNNEL_CONFIG,
  buildAgentSetupPrompt,
  fetchLiveSpeedTelemetry,
  resolveCheckoutHref,
} from '../src/unlimited-config.mjs';

const ROOT = process.cwd();

test('UNLIMITED_FUNNEL_CONFIG exposes typed pricing, feature flags, and backend adapter hooks', () => {
  assert.equal(UNLIMITED_FUNNEL_CONFIG.pricing.trialUsd, 1);
  assert.equal(UNLIMITED_FUNNEL_CONFIG.pricing.monthlyUsd, 29);
  assert.equal(UNLIMITED_FUNNEL_CONFIG.pricing.annualUsd, 290);
  assert.equal(UNLIMITED_FUNNEL_CONFIG.pricing.concurrentStreamsPerSeat, 2);
  assert.equal(UNLIMITED_FUNNEL_CONFIG.pricing.freeSearchPerDay, 50);
  assert.equal(UNLIMITED_FUNNEL_CONFIG.endpoints.mcpAccount, 'https://api.malibu.tech/mcp/account');
  assert.equal(UNLIMITED_FUNNEL_CONFIG.endpoints.speedTelemetry, '/api/mp/v1/speed');

  assert.equal(
    resolveCheckoutHref('trial', { src: 'x' }),
    '/console/balance/?plan=unlimited&mode=trial&go=checkout&src=x',
  );
  assert.equal(
    resolveCheckoutHref('annual', { seats: 3 }),
    '/console/balance/?plan=unlimited&billing=annual&go=checkout&seats=3',
  );
});

test('fetchLiveSpeedTelemetry returns live telemetry when /v1/speed responds and falls back cleanly on error', async () => {
  const on = { liveSpeedEnabled: true };
  const live = await fetchLiveSpeedTelemetry(async () => ({
    ok: true,
    json: async () => ({ median_tok_s: 114.6, p50_ttft_ms: 210.2, p95_ttft_ms: 488.9, window_hours: 24 }),
  }), on);
  assert.equal(live.live, true);
  assert.equal(live.medianTokPerSec, 115);
  assert.equal(live.p50TtftMs, 210);
  assert.equal(live.p95TtftMs, 489);

  const fallback404 = await fetchLiveSpeedTelemetry(async () => ({ ok: false, status: 404 }), on);
  assert.equal(fallback404.live, false);
  assert.equal(fallback404.medianTokPerSec, UNLIMITED_FUNNEL_CONFIG.telemetryFallback.medianTokPerSec);

  const fallbackErr = await fetchLiveSpeedTelemetry(async () => {
    throw new Error('network_down');
  }, on);
  assert.equal(fallbackErr.live, false);

  // Shipped flags keep /v1/speed off until PR 3 is deployed: no fetch at all.
  let called = false;
  const off = await fetchLiveSpeedTelemetry(async () => { called = true; return { ok: true }; });
  assert.equal(off.live, false);
  assert.equal(called, false);
});

test('buildAgentSetupPrompt generates copy-safe prompts for all 8 tools and 3 protocols', () => {
  assert.equal(AGENT_TOOLS.length, 8);
  assert.equal(PROTOCOLS.length, 3);

  for (const tool of AGENT_TOOLS) {
    for (const proto of PROTOCOLS) {
      const prompt = buildAgentSetupPrompt(tool.id, proto.id, 'standard');
      assert.ok(prompt.includes('$MALIBU_API_KEY'), `${tool.id}/${proto.id} missing $MALIBU_API_KEY`);
      assert.ok(prompt.includes('~/.config/malibu/api_key'), `${tool.id}/${proto.id} missing key file hygiene`);
      assert.ok(prompt.includes('deepseek-v4.1-flash'), `${tool.id}/${proto.id} missing standard model`);
      assert.ok(prompt.includes('deepseek-v4.1-flash-1214'), `${tool.id}/${proto.id} must name 1214, the covered model`);
      const old = buildAgentSetupPrompt(tool.id, proto.id, 'standard', { model1214Live: false });
      assert.ok(!old.includes('deepseek-v4.1-flash-1214'), `${tool.id}/${proto.id} names 1214 with model1214Live off`);
      assert.equal(/[—–]/.test(prompt), false, `${tool.id}/${proto.id} contains em/en dash`);
    }
  }

  const live = { model1214Live: true };
  assert.ok(buildAgentSetupPrompt('codex', 'responses', 'standard', live).includes('deepseek-v4.1-flash-1214'));
  const proPrompt = buildAgentSetupPrompt('claude-code', 'messages', 'pro', { ...live, proTierEnabled: true });
  assert.ok(proPrompt.includes('ANTHROPIC_MODEL=adaptive'));
  assert.ok(proPrompt.includes('CLAUDE_CODE_SUBAGENT_MODEL=deepseek-v4.1-flash-1214'));
});
