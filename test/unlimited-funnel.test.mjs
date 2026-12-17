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
  assert.equal(UNLIMITED_FUNNEL_CONFIG.pricing.monthlyUsd, 25);
  assert.equal(UNLIMITED_FUNNEL_CONFIG.pricing.annualUsd, 250);
  assert.equal(UNLIMITED_FUNNEL_CONFIG.pricing.concurrentStreamsPerSeat, 2);
  assert.equal(UNLIMITED_FUNNEL_CONFIG.pricing.freeSearchPerDay, 50);
  assert.equal(UNLIMITED_FUNNEL_CONFIG.endpoints.mcpAccount, 'https://api.malibu.tech/mcp/account');
  assert.equal(UNLIMITED_FUNNEL_CONFIG.endpoints.speedTelemetry, '/v1/speed');

  assert.equal(
    resolveCheckoutHref('trial', { src: 'x' }),
    '/console/balance/?plan=unlimited&mode=trial&src=x',
  );
  assert.equal(
    resolveCheckoutHref('annual', { seats: 3 }),
    '/console/balance/?plan=unlimited&billing=annual&seats=3',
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
      assert.ok(!prompt.includes('deepseek-v4.1-flash-1214'), `${tool.id}/${proto.id} names 1214 before model1214Live`);
      assert.equal(/[—–]/.test(prompt), false, `${tool.id}/${proto.id} contains em/en dash`);
    }
  }

  const live = { model1214Live: true };
  assert.ok(buildAgentSetupPrompt('codex', 'responses', 'standard', live).includes('deepseek-v4.1-flash-1214'));
  const proPrompt = buildAgentSetupPrompt('claude-code', 'messages', 'pro', { ...live, proTierEnabled: true });
  assert.ok(proPrompt.includes('ANTHROPIC_MODEL=adaptive'));
  assert.ok(proPrompt.includes('CLAUDE_CODE_SUBAGENT_MODEL=deepseek-v4.1-flash-1214'));
});

test('unlimited/index.html and vs/baudwell/index.html meet brand, funnel, and no-slop gates', () => {
  const unlHtml = readFileSync(join(ROOT, 'unlimited/index.html'), 'utf8');
  const vsHtml = readFileSync(join(ROOT, 'vs/baudwell/index.html'), 'utf8');

  for (const [label, html] of [['unlimited/index.html', unlHtml], ['vs/baudwell/index.html', vsHtml]]) {
    assert.ok(html.includes('/logo-mark-white.png'), `${label}: missing official /logo-mark-white.png`);
    assert.ok(html.includes('brand-period'), `${label}: missing coral .brand-period`);
    assert.equal(html.includes('docs/logo-dark.svg'), false, `${label}: forbidden docs/logo-dark.svg`);
    assert.equal(/[—–]/.test(html), false, `${label}: contains forbidden em/en dash`);
    assert.equal(/Deposit Plan|Wholesale Pass/i.test(html), false, `${label}: contains forbidden legacy plan name`);
    assert.equal(/streamvc|MacProvider/i.test(html), false, `${label}: contains internal hostname/name`);
  }

  // Required funnel sections and interactive elements on /unlimited/
  assert.ok(unlHtml.includes('Run your agent all day.'));
  assert.ok(unlHtml.includes('$25 a month.'));
  assert.ok(unlHtml.includes('Try a day for $1'));
  assert.ok(unlHtml.includes('The whole plan fits in five lines.'));
  assert.ok(unlHtml.includes('Other plans send you for coffee. This one keeps going.'));
  assert.ok(unlHtml.includes('Send the volume here. Save your best model for the hard parts.'));
  assert.ok(unlHtml.includes('Your code stays yours.'));
  assert.ok(unlHtml.includes('One prompt, then work as usual.'));
  assert.ok(unlHtml.includes('Guides and data for coding agents.'));
  assert.ok(unlHtml.includes('Let your agents run.'));
  assert.ok(unlHtml.includes('/mcp/account'));
  assert.ok(unlHtml.includes('/vs/baudwell/'));
  assert.ok(unlHtml.includes('/SETUP.md'));

  for (const tool of AGENT_TOOLS) {
    assert.ok(unlHtml.includes(`data-setup-tool="${tool.id}"`), `missing tool tab ${tool.id}`);
  }
  for (const proto of PROTOCOLS) {
    assert.ok(unlHtml.includes(`data-setup-proto="${proto.id}"`), `missing protocol button ${proto.id}`);
  }

  // Routing and build wiring
  const viteCfg = readFileSync(join(ROOT, 'vite.config.js'), 'utf8');
  const vercelCfg = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'));
  const sitemapScript = readFileSync(join(ROOT, 'scripts/build-sitemaps.mjs'), 'utf8');

  assert.ok(viteCfg.includes("unlimited: resolve(__dirname, 'unlimited/index.html')"));
  assert.equal(
    vercelCfg.redirects.some((r) => r.source === '/unlimited' || r.source === '/unlimited/'),
    false,
    'vercel.json must not redirect /unlimited away from unlimited/index.html',
  );
  assert.ok(
    vercelCfg.rewrites.some((r) => r.source === '/unlimited/' && r.destination === '/unlimited/index.html'),
    'vercel.json missing /unlimited/ rewrite',
  );
  assert.ok(sitemapScript.includes("'/unlimited/'"), 'build-sitemaps.mjs missing /unlimited/');
});
