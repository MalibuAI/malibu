import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  BEGIN_MARKER,
  END_MARKER,
  normalizeCatalogPayload,
  renderVerifiedCatalogSection,
  spliceCatalogSection,
} from '../scripts/sync-verified-catalog.mjs';
import {
  enrichCatalogWithLiveModels,
  extractLiveCapabilities,
  formatReasoningEffortsLabel,
} from '../console/catalog-helpers.mjs';
import {
  AGENT_SNIPPETS,
  CANONICAL_SNIPPET_MODELS,
  formatKeyTestOutcome,
} from '../console/keys-snippets.mjs';

test('sync-verified-catalog normalizes both verified-models.json and live /v1/models payloads', () => {
  const verifiedPayload = {
    schema_version: 'malibu.verified-models.v1',
    models: [
      {
        id: 'openai/gpt-6.2-astra',
        display_name: 'GPT-6.2 Astra',
        trust_tier: 'routed',
        status: 'active',
        context_window: 400000,
        max_output_tokens: 128000,
        capabilities: {
          vision: true,
          tools: true,
          custom_tools: true,
          reasoning: true,
          supported_reasoning_efforts: ['none', 'low', 'medium', 'high', 'xhigh'],
          response_format: true,
        },
        verification: { status: 'verified' },
      },
      {
        id: 'acme/old-model',
        status: 'deprecated',
        context_window: 32768,
        max_output_tokens: 4096,
        capabilities: {},
      },
    ],
  };

  const normalized = normalizeCatalogPayload(verifiedPayload);
  assert.equal(normalized.length, 1);
  assert.equal(normalized[0].id, 'openai/gpt-6.2-astra');
  assert.equal(normalized[0].customTools, true);
  assert.equal(normalized[0].verified, true);

  const section = renderVerifiedCatalogSection(normalized);
  assert.ok(section.startsWith(BEGIN_MARKER));
  assert.ok(section.endsWith(END_MARKER));
  assert.match(section, /`openai\/gpt-6\.2-astra` \| Routed \| 400K \| 128K \| Vision, Tools, Custom tools, JSON \| `none`, `low`, `medium`, `high`, `xhigh` \| Probe-verified/);

  const spliced = spliceCatalogSection(`before\n${BEGIN_MARKER}\nold\n${END_MARKER}\nafter`, section);
  assert.ok(spliced.includes('before\n') && spliced.includes('\nafter'));
  assert.ok(!spliced.includes('\nold\n'));

  const livePayload = {
    data: [
      {
        id: 'deepseek/deepseek-v4.1-flash-1214-uncensored-tee',
        routed: true,
        context_length: 1048576,
        max_output_tokens: 131072,
        capabilities: {
          vision: true,
          tools: true,
          reasoning: true,
          supported_reasoning_efforts: ['low', 'medium', 'high'],
          response_format: true,
        },
      },
    ],
  };
  const liveNorm = normalizeCatalogPayload(livePayload);
  assert.equal(liveNorm.length, 1);
  assert.equal(liveNorm[0].trustTier, 'tee');
  assert.equal(liveNorm[0].verified, false);
});

test('catalog-helpers enriches models with real limits, capabilities, and reasoning efforts from GET /v1/models', () => {
  const modelsResp = {
    data: [
      {
        id: 'openai/gpt-6.2-astra',
        aliases: ['gpt-6.2-astra'],
        context_length: 400000,
        max_output_tokens: 128000,
        capabilities: {
          vision: true,
          tools: true,
          custom_tools: true,
          reasoning: true,
          supported_reasoning_efforts: ['none', 'low', 'medium', 'high', 'xhigh'],
          response_format: true,
        },
      },
    ],
  };
  const enriched = enrichCatalogWithLiveModels(
    [{ id: 'gpt-6.2-astra', name: 'GPT-6.2 Astra', maxContextTokens: 128000 }],
    modelsResp,
  );
  assert.equal(enriched[0].maxContextTokens, 400000);
  assert.equal(enriched[0].maxOutputTokens, 128000);
  assert.equal(enriched[0].liveCaps.customTools, true);
  assert.deepEqual(enriched[0].liveCaps.supportedReasoningEfforts, ['none', 'low', 'medium', 'high', 'xhigh']);
  assert.equal(formatReasoningEffortsLabel(['low', 'medium', 'high']), 'Reasoning (low/medium/high)');

  const nonReasoning = extractLiveCapabilities({
    id: 'mlx-community/Qwen3-8B-4bit',
    context_length: 40960,
    max_output_tokens: 32768,
    capabilities: { vision: false, tools: true, reasoning: false },
  });
  assert.equal(nonReasoning.reasoning, false);
  assert.deepEqual(nonReasoning.supportedReasoningEfforts, []);
  assert.equal(nonReasoning.tools, true);
});

test('keys-snippets exposes the free curl quickstart plus 7 agent configs with canonical IDs and zero leaked key material', () => {
  const ids = AGENT_SNIPPETS.map((s) => s.id);
  assert.deepEqual(ids, ['curl-free', 'malibu-cli', 'claude-code', 'codex-cli', 'opencode', 'cursor', 'cline', 'pi']);

  const byId = Object.fromEntries(AGENT_SNIPPETS.map((s) => [s.id, s]));
  assert.ok(byId['malibu-cli'].code.includes('malibu login'));
  assert.ok(byId['malibu-cli'].codeForTier('unlimited').includes('malibu connect claude-code --model deepseek-v4.1-flash-1214'));
  assert.equal(byId['claude-code'].endpoint, '/v1/messages');
  assert.ok(byId['claude-code'].code.includes(CANONICAL_SNIPPET_MODELS.freeCurl));
  assert.ok(byId['claude-code'].codeForTier('paid').includes(CANONICAL_SNIPPET_MODELS.claudeCode));
  assert.equal(byId['codex-cli'].endpoint, '/v1/responses');
  assert.ok(byId['codex-cli'].code.includes(CANONICAL_SNIPPET_MODELS.freeCurl));
  assert.ok(byId['codex-cli'].codeForTier('paid').includes(CANONICAL_SNIPPET_MODELS.codex));

  for (const s of AGENT_SNIPPETS) {
    assert.ok(s.code.includes('https://api.malibu.tech'), `${s.id} missing api.malibu.tech URL`);
    assert.doesNotMatch(s.code, /mp_[A-Za-z0-9]{16,}/, `${s.id} must not embed raw keys`);
    assert.doesNotMatch(s.code, /wholesale pass/i, `${s.id} must never use Wholesale Pass`);
  }
});

test('formatKeyTestOutcome maps 200, 402 (Malibu Plans link), and errors cleanly', () => {
  const ok = formatKeyTestOutcome({ ok: true, status: 200, latencyMs: 142, model: 'deepseek/deepseek-v4.1-flash-uncensored' });
  assert.equal(ok.kind, 'ok');
  assert.equal(ok.showPlansLink, false);
  assert.match(ok.summary, /HTTP 200 OK.*142ms/);

  const payment = formatKeyTestOutcome({ ok: false, status: 402, message: 'Insufficient balance.' });
  assert.equal(payment.kind, 'payment');
  assert.equal(payment.showPlansLink, true);

  const err = formatKeyTestOutcome({ ok: false, status: 401, message: 'Invalid API key.' });
  assert.equal(err.kind, 'error');
  assert.equal(err.showPlansLink, false);
});

test('console and docs wire reasoning_effort selector, live capabilities, test key, and Malibu Plans 402 link', async () => {
  const [indexHtml, apiJs, keysJs, modelsJs, catalogDoc] = await Promise.all([
    readFile(new URL('../console/index.html', import.meta.url), 'utf8'),
    readFile(new URL('../console/api.js', import.meta.url), 'utf8'),
    readFile(new URL('../console/views/keys.js', import.meta.url), 'utf8'),
    readFile(new URL('../console/views/models.js', import.meta.url), 'utf8'),
    readFile(new URL('../docs/operations/model-catalog.mdx', import.meta.url), 'utf8'),
  ]);

  assert.match(indexHtml, /data-reasoning-effort/);
  assert.match(indexHtml, /syncReasoningUi\(\)/);
  assert.match(indexHtml, /renderInsufficientBalanceCtaHtml/);
  assert.match(apiJs, /body\.reasoning_effort\s*=\s*effort/);
  assert.match(apiJs, /export async function testApiKey/);
  assert.match(keysJs, /data-test-key/);
  assert.match(keysJs, /renderInsufficientBalanceCtaHtml/);
  assert.match(modelsJs, /enrichCatalogWithLiveModels/);
  assert.match(modelsJs, /Custom tools/);
  assert.ok(catalogDoc.includes(BEGIN_MARKER) && catalogDoc.includes(END_MARKER));
  assert.match(catalogDoc, /`gpt-6\.2-astra`/);
});
