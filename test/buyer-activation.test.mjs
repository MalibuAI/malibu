import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  AGENT_SNIPPETS,
  BALANCE_PAGE_HREF,
  CANONICAL_SNIPPET_MODELS,
  FALLBACK_SORT_PRESETS,
  FREE_QUICKSTART_MODEL,
  PLANS_PAGE_HREF,
  formatKeyTestOutcome,
  formatPoolStatusStripHtml,
  mountAgentSnippetsPanel,
  renderAgentSnippet,
  renderFallbackSortSnippet,
  renderInsufficientBalanceCtaHtml,
  renderQuotaExhaustedCtaHtml,
  renderRoutedBillingCtaHtml,
  sanitizeKeyErrorText,
} from '../console/keys-snippets.mjs';
import { SUGGESTED_TOPUP_HREF } from '../console/topup-suggestion.mjs';
import {
  buildLiveModelsList,
  extractLiveCapabilities,
  formatContextWindow,
  renderChatCapabilityBadgesHtml,
  summarizeFreePoolStatus,
} from '../console/catalog-helpers.mjs';
import { unlimitedChatState } from '../console/views/unlimited-subscription.mjs';
import { UNLIMITED_PLAN } from '../src/plans-data.mjs';
import { MODEL_CATALOG, canonicalCatalogId, isTeeModelId, listPrice, unifiedModelMatchesFilter } from '../src/models-data.mjs';

const FORBIDDEN_SUPPLIER = /\b(partner|partners|upstream|reseller|third-party|third parties|openrouter|chutes|phala|venice)\b/i;

test('renderAgentSnippet pre-fills active session key safely and falls back to $MALIBU_API_KEY when absent', () => {
  assert.equal(CANONICAL_SNIPPET_MODELS.claudeCode, 'claude-sonnet-5.5');
  assert.equal(CANONICAL_SNIPPET_MODELS.codex, 'gpt-6.2-astra');
  assert.equal(CANONICAL_SNIPPET_MODELS.openCodePrimary, 'deepseek-v4.1-flash');
  assert.equal(CANONICAL_SNIPPET_MODELS.openCodeSecondary, 'glm-5.3-flash-uncensored');
  assert.equal(CANONICAL_SNIPPET_MODELS.openCodeQwen, 'qwen-4-35b-uncensored');

  // Fallback when no key is provided
  assert.ok(renderAgentSnippet('claude-code').includes('ANTHROPIC_AUTH_TOKEN="$MALIBU_API_KEY"'));
  assert.ok(renderAgentSnippet('codex-cli').includes('export MALIBU_API_KEY="$MALIBU_API_KEY"'));
  assert.equal(JSON.parse(renderAgentSnippet('opencode')).provider.malibu.options.apiKey, '{env:MALIBU_API_KEY}');
  assert.equal(JSON.parse(renderAgentSnippet('pi')).providers.malibu.apiKey, 'MALIBU_API_KEY');
  assert.ok(renderAgentSnippet('cursor').includes('$MALIBU_API_KEY'));
  assert.ok(renderAgentSnippet('cline').includes('$MALIBU_API_KEY'));

  // Safe escaping for shell and JSON when session key has special chars (including $& / $$)
  const trickyKey = 'mp_live_abc"def$&$ghi$$';
  const claudeFilled = renderAgentSnippet('claude-code', { apiKey: trickyKey });
  assert.ok(claudeFilled.includes('ANTHROPIC_AUTH_TOKEN="mp_live_abc\\"def\\$&\\$ghi\\$\\$"'));

  const codexFilled = renderAgentSnippet('codex-cli', { apiKey: trickyKey });
  assert.ok(codexFilled.includes('export MALIBU_API_KEY="mp_live_abc\\"def\\$&\\$ghi\\$\\$"'));
  assert.ok(codexFilled.includes('env_key=MALIBU_API_KEY'));

  const curlFilled = renderAgentSnippet('curl-free', { apiKey: trickyKey });
  assert.ok(curlFilled.includes('Authorization: Bearer mp_live_abc\\"def\\$&\\$ghi\\$\\$"'));
  const subshell = renderAgentSnippet('curl-free', { apiKey: 'mp_x"$(id)`whoami`' });
  assert.ok(subshell.includes('Bearer mp_x\\"\\$(id)\\`whoami\\`"'));

  const cursorFilled = renderAgentSnippet('cursor', { apiKey: trickyKey });
  assert.ok(cursorFilled.includes(`OpenAI API Key:  ${trickyKey}`));
  const cursorSnippet = AGENT_SNIPPETS.find((s) => s.id === 'cursor');
  assert.ok(cursorSnippet.freeNote.includes('anthropic/claude-sonnet-5.5'));
  assert.ok(cursorSnippet.paidNote.includes('anthropic/claude-opus-5.5'));
  assert.ok(cursorSnippet.code.includes('anthropic/claude-sonnet-5.5'));

  const opencodeFilled = JSON.parse(renderAgentSnippet('opencode', { apiKey: trickyKey }));
  assert.equal(opencodeFilled.provider.malibu.options.apiKey, trickyKey);

  const piFilled = JSON.parse(renderAgentSnippet('pi', { apiKey: trickyKey }));
  assert.equal(piFilled.providers.malibu.apiKey, trickyKey);

  // Keys containing newlines are rejected and fall back to placeholder
  const injected = renderAgentSnippet('claude-code', { apiKey: 'mp_abc123456789\nrm -rf /' });
  assert.ok(injected.includes('ANTHROPIC_AUTH_TOKEN="$MALIBU_API_KEY"'));
  assert.ok(!injected.includes('rm -rf'));

  for (const s of AGENT_SNIPPETS) {
    assert.equal(FORBIDDEN_SUPPLIER.test(s.code), false, `forbidden term in ${s.id}`);
    assert.equal(/[—–]/.test(s.code), false, `em/en dash in ${s.id}`);
  }
});

test('sanitizeKeyErrorText redacts raw keys and 402 CTA opens the suggested top-up', () => {
  const secret = 'mp_test_secret_9876543210';
  const cleaned = sanitizeKeyErrorText(`Bearer ${secret} failed (mp_other_123456789)`, secret);
  assert.ok(!cleaned.includes(secret));
  assert.ok(!cleaned.includes('mp_other_123456789'));
  assert.ok(cleaned.includes('[redacted]'));

  const cta = renderInsufficientBalanceCtaHtml({ model: 'openai/gpt-6.2-astra' });
  assert.ok(cta.includes(`href="${SUGGESTED_TOPUP_HREF}" data-upgrade-402-link>Add $25 →</a>`));
  assert.ok(cta.includes('Add $25 to get <span data-topup-benefit="" data-topup-exclude="">8% off member models for 30 days. Credits never expire.</span>'));
  assert.doesNotMatch(cta, /\$9|\$19/);
  assert.equal(/[—–]/.test(cta), false);
  assert.equal(/Wholesale Pass/i.test(cta), false);
  assert.equal(FORBIDDEN_SUPPLIER.test(cta), false);

  const outcome = formatKeyTestOutcome({
    ok: true,
    status: 200,
    latencyMs: 95,
    model: 'deepseek/deepseek-v4.1-flash-uncensored',
    modelCount: 41,
    planLabel: 'Free',
    quotaLabel: '1M / 1M daily',
  });
  assert.equal(outcome.kind, 'ok');
  assert.ok(outcome.summary.includes('41 live models'));
  assert.ok(outcome.summary.includes('Free (1M / 1M daily)'));
});

test('buildLiveModelsList drives Console Models default Live view from GET /v1/models without offline rows ahead of live', () => {
  assert.equal(formatContextWindow(1048576), '1M');
  assert.equal(formatContextWindow(400000), '400K');
  assert.equal(formatContextWindow(200000), '200K');
  assert.equal(formatContextWindow(65536), '65.5K');

  const modelsResp = {
    data: [
      {
        id: 'openai/gpt-6.2-astra',
        owned_by: 'openai',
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
        id: 'Solstice-AI/GLM-5.3-Flash-UNCENSORED-mlx-oQ4e-DFlash2',
        owned_by: 'macprovider',
        aliases: ['zai-org/glm-5.3-flash-uncensored'],
        context_length: 200000,
        max_output_tokens: 65536,
        capabilities: {
          vision: false,
          tools: true,
          custom_tools: false,
          reasoning: true,
          supported_reasoning_efforts: ['none', 'low', 'medium', 'high', 'max'],
        },
      },
    ],
  };

  const enrichedPricedItems = [
    { id: 'offline/not-served', name: 'Offline Model', status: 'off', kind: 'uncensored', source: 'apple_silicon' },
    { id: 'zai-org/glm-5.3-flash-uncensored', name: 'GLM 5.3 Flash Uncensored', status: 'live', kind: 'uncensored', source: 'apple_silicon', price: { prompt: '$0.096', completion: '$0.32' } },
  ];

  const live = buildLiveModelsList({ modelsResp, enrichedPricedItems });
  assert.equal(live.length, 2);
  assert.ok(live.every((m) => m.status === 'live'));
  assert.ok(!live.some((m) => m.id === 'offline/not-served'));
  assert.deepEqual(buildLiveModelsList({ modelsResp: null, enrichedPricedItems, allowCatalogFallback: false }), []);
  assert.deepEqual(buildLiveModelsList({ modelsResp: { data: [] }, enrichedPricedItems, allowCatalogFallback: false }), []);
  const fallbackOnly = buildLiveModelsList({ modelsResp: null, enrichedPricedItems });
  assert.equal(fallbackOnly.length, 1);
  assert.ok(fallbackOnly.every((m) => m.status !== 'off'));
  assert.ok(!fallbackOnly.some((m) => m.id === 'offline/not-served'));
  assert.equal(
    unifiedModelMatchesFilter(live.find((m) => m.id.includes('Solstice-AI')), 'all', 'zai-org/glm-5.3-flash-uncensored', false),
    true,
  );

  const gpt = live.find((m) => m.id === 'openai/gpt-6.2-astra');
  assert.equal(gpt.maxContextTokens, 400000);
  assert.equal(gpt.maxOutputTokens, 128000);
  assert.equal(gpt.liveCaps.customTools, true);

  const chatCapsHtml = renderChatCapabilityBadgesHtml(extractLiveCapabilities(modelsResp.data[0]));
  assert.ok(chatCapsHtml.includes('400K'));
  assert.ok(chatCapsHtml.includes('128K out'));
  assert.ok(chatCapsHtml.includes('Tools'));
  assert.ok(chatCapsHtml.includes('Custom tools'));
  assert.ok(chatCapsHtml.includes('Reasoning'));
  assert.ok(chatCapsHtml.includes('none, low, medium, high, xhigh'));

  // Non-finite limits and null aliases are sanitized safely
  const malformedCaps = extractLiveCapabilities({ id: 'test/bad', context_length: Infinity, max_output_tokens: -10 });
  assert.equal(malformedCaps.contextLength, 0);
  assert.equal(malformedCaps.maxOutputTokens, 0);
  const malformedList = buildLiveModelsList({
    modelsResp: { data: [{ id: 'test/bad', aliases: [null, undefined, 'valid-alias'] }] },
  });
  assert.deepEqual(malformedList[0].aliases, ['valid-alias']);
});

test('touched Console activation files have zero em/en dashes, zero Wholesale Pass copy, and show live-only models + synced agent docs', async () => {
  const [snippetsSrc, keysSrc, agentDocsSrc, modelsSrc, helpersSrc] = await Promise.all([
    readFile(new URL('../console/keys-snippets.mjs', import.meta.url), 'utf8'),
    readFile(new URL('../console/views/keys.js', import.meta.url), 'utf8'),
    readFile(new URL('../console/views/agent-docs.js', import.meta.url), 'utf8'),
    readFile(new URL('../console/views/models.js', import.meta.url), 'utf8'),
    readFile(new URL('../console/catalog-helpers.mjs', import.meta.url), 'utf8'),
  ]);

  for (const [name, src] of [
    ['console/keys-snippets.mjs', snippetsSrc],
    ['console/views/keys.js', keysSrc],
    ['console/views/agent-docs.js', agentDocsSrc],
    ['console/views/models.js', modelsSrc],
    ['console/catalog-helpers.mjs', helpersSrc],
  ]) {
    assert.equal(/[—–]/.test(src), false, `${name} must not contain em/en dashes`);
    assert.equal(/Wholesale Pass/i.test(src), false, `${name} must not contain Wholesale Pass copy`);
    assert.equal(FORBIDDEN_SUPPLIER.test(src), false, `${name} must not contain forbidden supplier terms`);
  }

  assert.match(keysSrc, /mountAgentSnippetsPanel/);
  assert.match(agentDocsSrc, /mountAgentSnippetsPanel/);
  assert.match(modelsSrc, /buildLiveModelsList/);
  assert.match(modelsSrc, /allowCatalogFallback:\s*false/);
  assert.match(modelsSrc, /if \(modelsFetchErr\) throw modelsFetchErr;/);
  assert.match(modelsSrc, /status !== 'off'/);
  assert.match(modelsSrc, /data-retry-models/);
  assert.doesNotMatch(modelsSrc, /All priced catalog/);
  assert.doesNotMatch(modelsSrc, /data-scope=/);
  assert.doesNotMatch(modelsSrc, /Full Catalog/);
});

test('quickstart opens on the Unlimited Plan model for every tool', async () => {
  for (const snippet of AGENT_SNIPPETS) {
    const code = renderAgentSnippet(snippet.id, { tier: 'unlimited' });
    assert.ok(code.includes('deepseek-v4.1-flash-1214'), `${snippet.id} unlimited tier`);
  }
  const claude = renderAgentSnippet('claude-code', { tier: 'unlimited' });
  assert.ok(claude.includes('ANTHROPIC_SMALL_FAST_MODEL="deepseek-v4.1-flash-1214"'), 'background calls stay on the plan');
  assert.ok(claude.includes('CLAUDE_CODE_AUTO_COMPACT_WINDOW=1048576'));
  assert.equal(JSON.parse(renderAgentSnippet('opencode', { tier: 'unlimited' })).model, 'malibu/deepseek-v4.1-flash-1214');
  const el = { innerHTML: '', addEventListener() {}, removeEventListener() {}, querySelector: () => null };
  mountAgentSnippetsPanel(el);
  assert.match(el.innerHTML, /quickstart-tier-btn active" data-quickstart-tier="unlimited"/);
  assert.match(el.innerHTML, /href="\/unlimited\/"/);
  assert.doesNotMatch(el.innerHTML, /1M\/day/);
});

test('free tier snippets and key smoke test use a free Apple Silicon pool model', async () => {
  assert.equal(FREE_QUICKSTART_MODEL, 'glm-5.3-flash-uncensored');
  assert.equal(CANONICAL_SNIPPET_MODELS.smokeTest, 'glm-5.3-flash-uncensored');
  assert.equal(CANONICAL_SNIPPET_MODELS.freeCurl, CANONICAL_SNIPPET_MODELS.smokeTest);
  assert.ok(MODEL_CATALOG.some((m) => m.slug === CANONICAL_SNIPPET_MODELS.smokeTest));
  assert.equal(AGENT_SNIPPETS[0].id, 'curl-free');
  assert.ok(AGENT_SNIPPETS[0].code.includes(CANONICAL_SNIPPET_MODELS.freeCurl));
  for (const snippet of AGENT_SNIPPETS) {
    const freeSnippet = renderAgentSnippet(snippet.id, { tier: 'free' });
    const paidSnippet = renderAgentSnippet(snippet.id, { tier: 'paid' });
    assert.ok(freeSnippet.includes(FREE_QUICKSTART_MODEL), `${snippet.id} free tier`);
    assert.equal(FORBIDDEN_SUPPLIER.test(freeSnippet + ' ' + paidSnippet) || /[—–]/.test(paidSnippet), false, `hygiene in ${snippet.id}`);
  }
  assert.ok(Boolean(CANONICAL_SNIPPET_MODELS.claudeCode));
  assert.ok(renderAgentSnippet('claude-code', { tier: 'paid' }).includes(`ANTHROPIC_MODEL="${CANONICAL_SNIPPET_MODELS.claudeCode}"`));
  // Both models have a 200K window here; Claude Code assumes 1M for them.
  assert.ok(renderAgentSnippet('claude-code').includes('CLAUDE_CODE_AUTO_COMPACT_WINDOW=200000'));
  assert.ok(renderAgentSnippet('claude-code', { tier: 'paid' }).includes('CLAUDE_CODE_AUTO_COMPACT_WINDOW=200000'));
  assert.ok(renderAgentSnippet('claude-code', { tier: 'paid' }).includes(`ANTHROPIC_SMALL_FAST_MODEL="${FREE_QUICKSTART_MODEL}"`));
  assert.ok(renderAgentSnippet('codex-cli', { tier: 'paid' }).includes('-m "gpt-6.2-astra"'));
  assert.ok(renderAgentSnippet('curl-free', { tier: 'paid' }).includes('deepseek-v4.1-flash-uncensored'));
  assert.equal(/\$\d+\.\d{2,3}\/\$\d+\.\d{2,3}/.test(AGENT_SNIPPETS.find((s) => s.id === 'curl-free')?.paidNote || ''), false);
  const apiSrc = await readFile(new URL('../console/api.js', import.meta.url), 'utf8');
  assert.match(apiSrc, /export async function testApiKey\(\{ model = CANONICAL_SNIPPET_MODELS\.smokeTest,/);
});

test('the Unlimited Claude Code snippet keeps every model call on the plan model', () => {
  const code = renderAgentSnippet('claude-code', { tier: 'unlimited' });
  for (const name of ['ANTHROPIC_MODEL', 'ANTHROPIC_SMALL_FAST_MODEL', 'ANTHROPIC_DEFAULT_OPUS_MODEL', 'ANTHROPIC_DEFAULT_SONNET_MODEL', 'ANTHROPIC_DEFAULT_HAIKU_MODEL', 'CLAUDE_CODE_SUBAGENT_MODEL']) {
    assert.ok(code.includes(`export ${name}="${UNLIMITED_PLAN.model}"`), name);
  }
});

test('chat errors offer Unlimited only to accounts without it and only where it helps', () => {
  const primary = (html) => html.match(/<(?:a|button)[^>]*class="btn upgrade-402-cta"[^>]*>([^<]*)</)?.[1];
  const quota = (unlimited, showPlanSwitch = true) => renderQuotaExhaustedCtaHtml({ code: 'quota_exhausted', unlimited, showPlanSwitch });
  assert.equal(primary(quota('offer')), 'See Unlimited →');
  assert.match(quota('offer'), /data-quota-unlimited-link/);
  assert.equal(primary(quota('covered')), `Switch to ${UNLIMITED_PLAN.modelName}`);
  assert.equal(primary(quota('covered', false)), 'Add credits in Billing →');
  assert.equal(primary(quota('')), 'Add credits in Billing →');
  for (const state of ['covered', '']) assert.doesNotMatch(quota(state), /See Unlimited/);

  const routed = (modelId, unlimited) => renderRoutedBillingCtaHtml({ model: 'X', modelId, unlimited });
  assert.equal(primary(routed(UNLIMITED_PLAN.model, 'offer')), 'See Unlimited →');
  assert.equal(primary(routed('claude-opus-5.5', 'offer')), 'Add credits in Billing →');
  assert.match(routed('claude-opus-5.5', 'offer'), /covers only DeepSeek/);
  for (const state of ['covered', '']) assert.doesNotMatch(routed(UNLIMITED_PLAN.model, state), /Unlimited/);

  const credits = (modelId, unlimited) => renderInsufficientBalanceCtaHtml({ model: 'X', modelId, unlimited });
  assert.equal(primary(credits(UNLIMITED_PLAN.model, 'offer')), 'See Unlimited →');
  assert.equal(primary(credits('claude-opus-5.5', 'offer')), 'Add $25 →');
  assert.doesNotMatch(credits(UNLIMITED_PLAN.model, 'covered'), /Unlimited/);
  // No switch sentence without a switch button, and prepaid-only accounts get a reason.
  assert.doesNotMatch(quota('covered', false), /Switch to/);
  for (const state of ['offer', 'covered', '']) assert.match(quota(state), /may also be prepaid-only/);

  // The state follows the account's plan; an unknown plan never gets an offer.
  assert.equal(unlimitedChatState(null, { signedIn: true }), '');
  assert.equal(unlimitedChatState({ unavailable: true }, { signedIn: true }), '');
  assert.equal(unlimitedChatState({ unlimited: { active: true, subscription_status: 'active' } }, { signedIn: true }), 'covered');
  assert.equal(unlimitedChatState({ unlimited: { active: false, subscription_status: 'past_due' } }, { signedIn: true }), '');
  assert.equal(unlimitedChatState({ unlimited: {} }, { signedIn: true }), 'offer');
});

test('signed-in 429 chat quota recovery renders Billing/Plans CTAs without looping back to sign-in', async () => {
  const dailyCta = renderQuotaExhaustedCtaHtml({ code: 'quota_exhausted' });
  for (const needle of [`href="${BALANCE_PAGE_HREF}"`, `href="${SUGGESTED_TOPUP_HREF}" data-quota-topup-link>Add $25<`, `href="${PLANS_PAGE_HREF}"`, 'Daily 1M free quota reached']) {
    assert.ok(dailyCta.includes(needle));
  }
  assert.equal(/[—–]|Wholesale Pass/i.test(dailyCta) || FORBIDDEN_SUPPLIER.test(dailyCta), false);
  assert.ok(renderQuotaExhaustedCtaHtml({ code: 'account_concurrency_exceeded' }).includes('Free-tier concurrency or rate limit reached'));
  const generic429Cta = renderQuotaExhaustedCtaHtml({ code: 'provider_rate_limit' });
  assert.ok(generic429Cta.includes('Rate or capacity limit reached'));
  assert.equal(generic429Cta.includes('Daily 1M free quota reached'), false);
  assert.ok(renderQuotaExhaustedCtaHtml({ code: 'insufficient_balance' }).includes('Paid routed model requires credits'));
  const consoleHtml = await readFile(new URL('../console/index.html', import.meta.url), 'utf8');
  assert.match(consoleHtml, /if \(status === 402 \|\| code === 'insufficient_balance'\)/);
  assert.match(consoleHtml, /if \(errInfo\.signedIn \|\| authMode\(\) === 'key' \|\| Boolean\(readWalletAuthSession\(\)\)\)\s*\{[\s\S]*renderQuotaExhaustedCtaHtml/);
});

test('fallback models array and X-Malibu-Sort presets and pool slot status render cleanly', async () => {
  assert.ok(FALLBACK_SORT_PRESETS.length >= 3);
  for (const preset of FALLBACK_SORT_PRESETS) {
    assert.equal(FORBIDDEN_SUPPLIER.test(preset.code + ' ' + preset.note), false, `forbidden term in preset ${preset.id}`);
    assert.equal(/[—–]/.test(preset.code + preset.note), false, `em/en dash in preset ${preset.id}`);
  }
  const privCode = renderFallbackSortSnippet('sort-privacy', { apiKey: 'mp_abc"123' });
  assert.ok(privCode.includes('X-Malibu-Sort: privacy') && privCode.includes('"deepseek-v4.1-flash-1214-uncensored-tee"') && privCode.includes('Bearer mp_abc\\"123"'));
  const busySummary = summarizeFreePoolStatus({ status: 'ok', pool: { ready: 2, total_providers: 3 }, models: [{ id: 'zai-org/glm-5.3-flash-uncensored', slots_free: 0, total_slots: 2 }, { id: 'qwen/qwen3-8b', slots_free: 1, total_slots: 2 }] }, { selectedModelId: 'zai-org/glm-5.3-flash-uncensored' });
  assert.equal(busySummary.available, true);
  assert.equal(busySummary.freeSlots, 1);
  assert.equal(busySummary.totalSlots, 4);
  assert.equal(busySummary.focus.freeSlots, 0);
  const busyStrip = formatPoolStatusStripHtml(busySummary);
  assert.ok(busyStrip.includes('0/2 slots free') && busyStrip.includes('is-busy') && busyStrip.includes(`href="${SUGGESTED_TOPUP_HREF}">Add $25 →<`));
  const noSlot = summarizeFreePoolStatus({ status: 'up', pool: { ready: 2, total_providers: 3 }, models: [{ id: 'zai-org/glm-5.3-flash-uncensored', slots_free: 4 }] }, { selectedModelId: 'glm-5.3-flash-uncensored' });
  assert.equal(noSlot.totalSlots, 0);
  assert.equal(noSlot.freeSlots, 0);
  const neutralStrip = formatPoolStatusStripHtml(noSlot);
  assert.equal(neutralStrip.includes('is-busy') || neutralStrip.includes('0/0'), false);
  assert.ok(neutralStrip.includes('2 ready nodes online'));

  // Strict TEE privacy preset only references attested -tee model IDs
  const privacyPreset = FALLBACK_SORT_PRESETS.find((p) => p.id === 'sort-privacy');
  const privacyModels = JSON.parse(privacyPreset.code.match(/-d '([^']+)'/)[1]).models;
  assert.ok(privacyModels.length > 0);
  for (const id of privacyModels) {
    assert.equal(isTeeModelId(id), true, `strict TEE preset model ${id} must end with -tee`);
  }

  // Newly referenced fallback and preset models resolve in static catalog or snapshot rate card
  const snap = JSON.parse(await readFile(new URL('../src/data/live-snapshot.json', import.meta.url), 'utf8'));
  assert.equal(canonicalCatalogId('deepseek-v4.1-flash-uncensored'), 'deepseek-v4.1-flash-uncensored');
  assert.ok(listPrice(snap.rateCard, 'deepseek-v4.1-flash-uncensored'));
  assert.equal(isTeeModelId('deepseek-v4.1-flash-1214-uncensored-tee'), true);
  assert.ok(listPrice(snap.rateCard, 'deepseek-v4.1-flash-1214-uncensored-tee'));

  const [keysSrc, agentDocsSrc, snippetsSrc] = await Promise.all([
    readFile(new URL('../console/views/keys.js', import.meta.url), 'utf8'),
    readFile(new URL('../console/views/agent-docs.js', import.meta.url), 'utf8'),
    readFile(new URL('../console/keys-snippets.mjs', import.meta.url), 'utf8'),
  ]);
  assert.match(keysSrc, /mountFallbackSortPanel/);
  assert.match(keysSrc, /summarizeFreePoolStatus/);
  assert.match(keysSrc, /poolStatusLoaded/);
  assert.match(snippetsSrc, /\[data-quickstart-pool-slot\]/);
  assert.match(agentDocsSrc, /mountFallbackSortPanel/);
});

test('renderRoutedBillingCtaHtml renders friendly billing and free-model CTAs for routed 403 codes', async () => {
  const unsupported = renderRoutedBillingCtaHtml({
    model: 'DeepSeek V4.1 Flash 1214',
    code: 'routed_model_billing_unsupported',
    modelId: UNLIMITED_PLAN.model,
    unlimited: 'offer',
  });
  assert.ok(unsupported.includes('data-routed-billing-403="routed_model_billing_unsupported"'));
  assert.ok(unsupported.includes('DeepSeek V4.1 Flash 1214 requires credits or a plan'));
  assert.ok(unsupported.includes('The Unlimited Plan covers this model for $29 a month'));
  assert.ok(unsupported.includes('href="/unlimited/"'));
  assert.ok(unsupported.includes(`href="${BALANCE_PAGE_HREF}"`));
  assert.ok(unsupported.includes('data-routed-billing-link'));
  assert.ok(unsupported.includes('data-routed-switch-free'));
  assert.ok(unsupported.includes(`data-free-model="${FREE_QUICKSTART_MODEL}"`));
  assert.ok(unsupported.includes('Starter $9'));
  assert.ok(unsupported.includes('Builder $19'));
  assert.ok(unsupported.includes(`href="${PLANS_PAGE_HREF}"`));
  assert.equal(/[—–]/.test(unsupported), false);
  assert.equal(/Wholesale Pass/i.test(unsupported), false);

  const demo = renderRoutedBillingCtaHtml({
    model: 'DeepSeek V4.1 Flash 1214',
    code: 'routed_model_demo_forbidden',
  });
  assert.ok(demo.includes('data-routed-billing-403="routed_model_demo_forbidden"'));
  assert.ok(demo.includes('requires a signed-in account with credits'));
  assert.ok(demo.includes('data-routed-signin-link'));
  assert.ok(demo.includes('data-routed-switch-free'));
  assert.equal(/[—–]/.test(demo), false);

  const wallet = renderRoutedBillingCtaHtml({
    model: 'DeepSeek V4.1 Flash 1214',
    code: 'routed_model_wallet_session_forbidden',
  });
  assert.ok(wallet.includes('data-routed-billing-403="routed_model_wallet_session_forbidden"'));
  assert.ok(wallet.includes('Wallet sessions need a funded credit balance'));
  assert.ok(wallet.includes('data-routed-billing-link'));
  assert.equal(/[—–]/.test(wallet), false);

  const noSwitch = renderRoutedBillingCtaHtml({
    model: '<img src=x onerror=alert(1)>',
    code: 'routed_model_billing_unsupported',
    freeModelLabel: '<b>Free</b>',
    showFreeSwitch: false,
  });
  assert.equal(noSwitch.includes('data-routed-switch-free'), false);
  assert.equal(noSwitch.includes('<img'), false);
  assert.ok(noSwitch.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.equal(noSwitch.includes('<b>'), false);
  const withSwitch = renderRoutedBillingCtaHtml({ freeModelLabel: '<b>Free</b>' });
  assert.ok(withSwitch.includes('Switch to &lt;b&gt;Free&lt;/b&gt;'));

  const keyOutcome = formatKeyTestOutcome({
    ok: false,
    status: 403,
    code: 'routed_model_billing_unsupported',
    message: 'Account billing mode is unsupported on routed models',
    latencyMs: 85,
  });
  assert.equal(keyOutcome.kind, 'payment');
  assert.equal(keyOutcome.showPlansLink, true);
  assert.ok(keyOutcome.summary.includes('Paid model requires credits'));
  assert.ok(keyOutcome.summary.includes('(85ms)'));

  const consoleHtml = await readFile(new URL('../console/index.html', import.meta.url), 'utf8');
  assert.match(consoleHtml, /renderRoutedBillingCtaHtml/);
  assert.match(consoleHtml, /routed_model_billing_unsupported/);
  assert.match(consoleHtml, /routed_model_demo_forbidden/);
  assert.match(consoleHtml, /routed_model_wallet_session_forbidden/);
  assert.match(consoleHtml, /data-routed-switch-free/);
});
