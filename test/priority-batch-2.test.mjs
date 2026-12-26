import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  buildPricingCatalog,
  consoleTryHref,
  listPrice,
  renderModelCards,
  renderPricingTable,
  renderPublicCapabilityBadgesHtml,
} from '../src/models-data.mjs';
import {
  DEFAULT_LIVE_MODELS_URL,
  normalizeRouterModels,
} from '../src/network-router.mjs';
import {
  aggregateActivityByModel,
  classifyActivityStatus,
  countActivityStatuses,
  filterActivityRequests,
  renderActivityBreakdownHtml,
  renderBalance402CalloutHtml,
} from '../console/views/activity-helpers.mjs';
import {
  evaluateUpgradePromptState,
  renderUpgradePromptHtml,
} from '../console/views/upgrade-prompt.mjs';

const FORBIDDEN_SUPPLIER = /\b(partner|partners|upstream|reseller|third-party|third parties|openrouter|chutes|phala|venice)\b/i;

const SAMPLE_RATE_CARD = {
  usd_per_million_credits: 1,
  rows: {
    'openai/gpt-6.2-astra': {
      prompt_rate_per_mtok: 2500000,
      completion_rate_per_mtok: 10000000,
    },
    'deepseek/deepseek-v4.1-flash-uncensored': {
      prompt_rate_per_mtok: 120000,
      completion_rate_per_mtok: 480000,
      prompt_cache_hit_rate_per_mtok: 30000,
    },
    'deepseek/deepseek-v4.1-flash-1214-uncensored-tee': {
      prompt_rate_per_mtok: 290000,
      completion_rate_per_mtok: 1190000,
      prompt_cache_hit_rate_per_mtok: 29000,
    },
  },
};

const SAMPLE_LIVE_MODELS = {
  data: [
    {
      id: 'openai/gpt-6.2-astra',
      owned_by: 'openai',
      available: true,
      context_length: 400000,
      max_output_tokens: 128000,
      capabilities: {
        vision: true,
        tools: true,
        custom_tools: true,
        reasoning: true,
        supported_reasoning_efforts: ['none', 'low', 'medium', 'high', 'xhigh'],
      },
    },
    {
      id: 'deepseek/deepseek-v4.1-flash-uncensored',
      owned_by: 'deepseek',
      available: true,
      context_length: 1048576,
      max_output_tokens: 131072,
      capabilities: {
        vision: false,
        tools: true,
        custom_tools: false,
        reasoning: true,
        supported_reasoning_efforts: ['low', 'medium', 'high'],
      },
    },
    {
      id: 'deepseek/deepseek-v4.1-flash-1214-uncensored-tee',
      owned_by: 'deepseek',
      available: true,
      context_length: 524288,
      max_output_tokens: 65536,
      capabilities: {
        vision: true,
        tools: true,
        custom_tools: false,
        reasoning: true,
        supported_reasoning_efforts: ['low', 'high'],
      },
    },
  ],
};

test('public /models/ catalog enriches live context_length, max_output_tokens, capabilities, and keeps -tee SKUs distinct', () => {
  assert.equal(DEFAULT_LIVE_MODELS_URL, 'https://api.malibu.tech/v1/models');

  const catalog = buildPricingCatalog({
    routability: { models: [] },
    routerStats: null,
    rateCard: SAMPLE_RATE_CARD,
    liveModels: SAMPLE_LIVE_MODELS,
  });

  const gpt = catalog.find((m) => m.id === 'gpt-6.2-astra');
  assert.ok(gpt);
  assert.equal(gpt.status, 'live');
  assert.equal(gpt.maxContextTokens, 400000);
  assert.equal(gpt.maxOutputTokens, 128000);
  assert.equal(gpt.liveCaps.vision, true);
  assert.equal(gpt.liveCaps.tools, true);
  assert.equal(gpt.liveCaps.customTools, true);
  assert.deepEqual(gpt.liveCaps.supportedReasoningEfforts, ['none', 'low', 'medium', 'high', 'xhigh']);

  // -tee SKU must keep its own pricing AND its own live metadata (never collapsed onto non-TEE)
  const nonTee = catalog.find((m) => m.id === 'deepseek-v4.1-flash-uncensored');
  const tee = catalog.find((m) => m.id === 'deepseek-v4.1-flash-1214-uncensored-tee');
  assert.ok(nonTee && tee);
  assert.equal(nonTee.tee, false);
  assert.equal(tee.tee, true);
  assert.equal(nonTee.price.prompt, '$0.12');
  assert.equal(tee.price.prompt, '$0.29');
  assert.equal(tee.price.completion, '$1.19');
  assert.equal(nonTee.maxContextTokens, 1048576);
  assert.equal(tee.maxContextTokens, 524288);
  assert.equal(nonTee.liveCaps.vision, false);
  assert.equal(tee.liveCaps.vision, true);
  assert.deepEqual(tee.liveCaps.supportedReasoningEfforts, ['low', 'high']);

  // An unknown -tee slug never falls back to non-TEE pricing
  assert.equal(listPrice(SAMPLE_RATE_CARD, 'openai/gpt-6.2-astra-tee'), null);
  assert.equal(listPrice(SAMPLE_RATE_CARD, 'gpt-6.2-astra-tee'), null);

  // Table renders clickable model links, 1-click copy model ID, and live dots without Capabilities/Try in Console columns; Cards retain capabilities
  const tableHtml = renderPricingTable({ models: [] }, SAMPLE_RATE_CARD, null, SAMPLE_LIVE_MODELS);
  assert.match(tableHtml, /data-copy-id="gpt-6\.2-astra"/);
  assert.match(tableHtml, /data-model-href="\/models\/gpt-6\.2-astra\/"/);
  assert.match(tableHtml, /data-model-href="\/models\/deepseek-v4\.1-flash-1214-uncensored-tee\/"/);
  assert.match(tableHtml, /pricing-live-dot/);
  assert.doesNotMatch(tableHtml, /pricing-cell-caps|Try in Console/);

  const cardsHtml = renderModelCards({ models: [] }, SAMPLE_RATE_CARD, null, SAMPLE_LIVE_MODELS);
  assert.match(cardsHtml, /400K ctx/);
  assert.match(cardsHtml, /128K out/);
  assert.match(cardsHtml, />Vision</);
  assert.match(cardsHtml, />Tools</);
  assert.match(cardsHtml, />Custom tools</);
  assert.match(cardsHtml, /Supported reasoning_effort: none, low, medium, high, xhigh/);
  assert.match(cardsHtml, /Reasoning \(none\/low\/medium\/high\/xhigh\)/);
  assert.match(cardsHtml, /Copy model ID/);
  assert.match(cardsHtml, /Try in Console →/);

  assert.equal(consoleTryHref('deepseek-v4.1-flash-1214-uncensored-tee'), '/console/?model=deepseek-v4.1-flash-1214-uncensored-tee');
});

test('public /models/ handles missing live /v1/models gracefully and escapes XSS payloads', () => {
  const fallbackTable = renderPricingTable({ models: [] }, SAMPLE_RATE_CARD, null, null);
  assert.match(fallbackTable, /DeepSeek V4\.1 Flash 1214 Uncensored TEE/);
  assert.match(fallbackTable, /\$0\.29/);

  const xssHtml = renderPublicCapabilityBadgesHtml({
    modality: 'text',
    liveCaps: {
      contextLength: 128000,
      maxOutputTokens: 16384,
      vision: true,
      tools: true,
      customTools: true,
      reasoning: true,
      supportedReasoningEfforts: ['low', '"><img src=x onerror=alert(1)>'],
    },
  }, { detailed: true });
  assert.ok(!xssHtml.includes('<img'), 'XSS tag must be escaped');
  assert.ok(xssHtml.includes('&lt;img src=x onerror=alert(1)&gt;'));

  const normalizedRouter = normalizeRouterModels([
    { id: 'vendor/model-tee', name: 'Model TEE', context_length: 200000, max_output_tokens: 32768 },
  ]);
  assert.equal(normalizedRouter[0].tee, true);
  assert.equal(normalizedRouter[0].context_length, 200000);
  assert.equal(normalizedRouter[0].max_output_tokens, 32768);

  // Non-`-tee` router model flagged tee:true still matches its exact live /v1/models capabilities
  const teeFlaggedCatalog = buildPricingCatalog({
    routability: { models: [] },
    routerStats: {
      models: [{ id: 'deepseek/deepseek-v4.1-flash-uncensored', name: 'DeepSeek V4.1 Flash Uncensored', tee: true }],
    },
    rateCard: SAMPLE_RATE_CARD,
    liveModels: SAMPLE_LIVE_MODELS,
  });
  const flagged = teeFlaggedCatalog.find((m) => m.id === 'deepseek-v4.1-flash-uncensored');
  assert.equal(flagged?.maxContextTokens, 1048576);
  assert.equal(flagged?.liveCaps?.tools, true);
});

test('Console Activity filters errors/402 cleanly, aggregates per-model spend/tokens, and escapes XSS', () => {
  const rows = [
    {
      model: 'openai/gpt-6.2-astra',
      request_id: 'req_ok_1',
      prompt_tokens: 10000,
      completion_tokens: 2000,
      cached_prompt_tokens: 0,
      status: 'completed',
      http_status: 200,
    },
    {
      model: 'deepseek/deepseek-v4.1-flash-uncensored',
      request_id: 'req_402_1',
      prompt_tokens: 500,
      completion_tokens: 0,
      status: '402',
      error_code: 'insufficient_balance',
    },
    {
      model: 'deepseek/deepseek-v4.1-flash-uncensored',
      request_id: 'req_500_1',
      prompt_tokens: 1200,
      completion_tokens: 0,
      http_status: 502,
      status: 'error',
    },
    {
      model: '<script>alert(1)</script>',
      request_id: 'req_xss',
      prompt_tokens: 100,
      completion_tokens: 50,
      status: 'completed',
    },
  ];

  assert.equal(classifyActivityStatus(rows[0]).isError, false);
  assert.equal(classifyActivityStatus(rows[1]).is402, true);
  assert.equal(classifyActivityStatus(rows[1]).isError, true);
  assert.equal(classifyActivityStatus(rows[2]).is402, false);
  assert.equal(classifyActivityStatus(rows[2]).isError, true);
  assert.equal(classifyActivityStatus({ status: 'deferred' }).isError, false);
  assert.equal(classifyActivityStatus({ status: 'stream_error' }).isError, true);

  assert.deepEqual(countActivityStatuses(rows), { all: 4, errors: 2, balance402: 1 });
  assert.equal(filterActivityRequests(rows, { statusFilter: 'errors' }).length, 2);
  assert.equal(filterActivityRequests(rows, { statusFilter: '402' }).length, 1);
  assert.equal(filterActivityRequests(rows, { query: 'insufficient_balance' }).length, 1);

  const estFn = (row) => (row.model === 'openai/gpt-6.2-astra' ? 0.045 : (row.model.includes('deepseek') ? 0.002 : null));
  const breakdown = aggregateActivityByModel(rows, SAMPLE_RATE_CARD, estFn);
  assert.equal(breakdown.length, 3);
  assert.equal(breakdown[0].model, 'openai/gpt-6.2-astra');
  assert.equal(breakdown[0].estSpendUsd, 0.045);
  assert.equal(breakdown[1].model, 'deepseek/deepseek-v4.1-flash-uncensored');
  assert.equal(breakdown[1].requests, 2);
  assert.equal(breakdown[1].errorCount, 2);
  assert.equal(breakdown[1].totalTokens, 1700);
  assert.equal(breakdown[2].hasCost, false);

  const html = renderActivityBreakdownHtml(breakdown);
  assert.ok(!html.includes('<script>alert(1)</script>'), 'XSS model name must be escaped');
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('2 err'));

  const callout402 = renderBalance402CalloutHtml(1);
  assert.ok(callout402.includes('<a class="btn sm" href="/console/balance/?topup=25">Add $25 →</a>'));
  assert.ok(callout402.includes('Add $25 to get <span data-topup-benefit="" data-topup-exclude="">8% off member models for 30 days. Credits never expire.</span>'));
  assert.doesNotMatch(callout402, /\$9|\$19/);
  assert.equal(/[—–]/.test(callout402), false);
  assert.equal(/Wholesale Pass/i.test(callout402), false);
});

test('Console Home and Billing contextual Malibu Plans upgrade prompt triggers on < $2 or >= 80% quota without duplicating active plans', () => {
  assert.equal(
    evaluateUpgradePromptState({ availableUsd: 10, quotaPercent: 20, dailyTokensLimit: 1_000_000, planData: { active: false } }).show,
    false,
  );
  assert.equal(
    evaluateUpgradePromptState({ availableUsd: 0.5, quotaPercent: 95, dailyTokensLimit: 1_000_000, planData: { active: true, subscription: { tier: 'builder' } } }).show,
    false,
  );

  const lowBal = evaluateUpgradePromptState({ availableUsd: 1.25, quotaPercent: 10, dailyTokensLimit: 1_000_000, planData: { active: false } });
  assert.equal(lowBal.show, true);
  assert.equal(lowBal.reason, 'low_balance');

  const highQuota = evaluateUpgradePromptState({ availableUsd: 12, quotaPercent: 85, dailyTokensLimit: 1_000_000, planData: { active: false } });
  assert.equal(highQuota.show, true);
  assert.equal(highQuota.reason, 'high_quota');

  const both = evaluateUpgradePromptState({ availableUsd: 0.4, quotaPercent: 92, dailyTokensLimit: 1_000_000, planData: { active: false } });
  assert.equal(both.show, true);
  assert.equal(both.reason, 'both');

  const homeHtml = renderUpgradePromptHtml(both, { surface: 'home' });
  assert.ok(homeHtml.includes('<a class="btn ghost sm" href="/console/balance/?topup=25" data-upgrade-topup-link>Add $25 →</a>'));
  assert.doesNotMatch(homeHtml, /\$9|\$19/);
  assert.ok(homeHtml.includes('Add credits for any model, or get DeepSeek V4.1 Flash 1214 for a flat $29/month with no monthly token cap. $25 gets you <span data-topup-benefit="" data-topup-exclude="">8% off member models for 30 days. Credits never expire.</span>'));
  assert.match(homeHtml, /<a class="btn sm" href="\/console\/balance\/\?plan=unlimited&billing=monthly&src=console-low-balance" data-upgrade-unlimited-link>Get Unlimited, \$29\/mo<\/a>/);
  assert.equal(homeHtml.match(/class="btn sm"/g).length, 1, 'one primary button');
  assert.equal(/[—–]/.test(homeHtml), false);
  assert.equal(/Wholesale Pass/i.test(homeHtml), false);
  assert.equal(FORBIDDEN_SUPPLIER.test(homeHtml), false);

  const billingHtml = renderUpgradePromptHtml(lowBal, { surface: 'billing' });
  assert.ok(billingHtml.includes('data-upgrade-pick-topup>Add $25</button>'));
  assert.ok(billingHtml.includes('data-upgrade-unlimited-link'));

  // No Unlimited offer while the plan is unknown, or while a new
  // subscription waits for its first payment to register.
  for (const planData of [null, { unavailable: true }, { unlimited: { active: false, subscription_status: 'trialing' } }]) {
    const unknown = evaluateUpgradePromptState({ availableUsd: 0.4, planData });
    assert.equal(unknown.show, true);
    assert.doesNotMatch(renderUpgradePromptHtml(unknown), /Unlimited, /);
  }

  // Card subscriptions off: deposits only, as before.
  const depositHtml = renderUpgradePromptHtml(both, { surface: 'home', features: { cardSubscriptionEnabled: false } });
  assert.ok(depositHtml.includes('<p>Add credits for any model. $25 gets you <span data-topup-benefit="" data-topup-exclude="">8% off member models for 30 days. Credits never expire.</span></p>'));
  assert.match(depositHtml, /<a class="btn sm" href="\/console\/balance\/\?topup=25"/);
  assert.doesNotMatch(depositHtml, /Unlimited/);
  assert.equal(/[—–]/.test(billingHtml), false);
});

test('legacy config uses coordinator.malibu.tech and Wholesale Pass labels are removed from touched files', async () => {
  const [portalCfgRaw, consoleCss, plansData, plansCss, vercelJson, viteCfg] = await Promise.all([
    readFile(new URL('../public/portal-config.json', import.meta.url), 'utf8'),
    readFile(new URL('../console/console.css', import.meta.url), 'utf8'),
    readFile(new URL('../src/plans-data.mjs', import.meta.url), 'utf8'),
    readFile(new URL('../src/plans.css', import.meta.url), 'utf8'),
    readFile(new URL('../vercel.json', import.meta.url), 'utf8'),
    readFile(new URL('../vite.config.js', import.meta.url), 'utf8'),
  ]);

  const portalCfg = JSON.parse(portalCfgRaw);
  assert.equal(portalCfg.coordinator_base_url, 'https://coordinator.malibu.tech');
  assert.equal(/streamvc/i.test(portalCfgRaw), false);

  for (const [name, src] of [
    ['console/console.css', consoleCss],
    ['src/plans-data.mjs', plansData],
    ['src/plans.css', plansCss],
  ]) {
    assert.equal(/Wholesale Pass/i.test(src), false, `${name} must not contain Wholesale Pass`);
  }

  assert.match(vercelJson, /"\/v1\/models"/);
  assert.match(viteCfg, /'\/v1\/models'/);
});
