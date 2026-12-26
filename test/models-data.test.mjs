import test from 'node:test';
import { withoutPartnerProgram } from './partner-words.mjs';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import {
  buildDemandRankMap,
  buildEstimatorModels,
  buildPricingCatalog,
  buildUnifiedCatalog,
  canonicalCatalogId,
  compareModelsByDemand,
  compareModelsUncensoredFirst,
  findCatalogItemBySlug,
  isConsoleRoutable,
  liveModelsFromRoutability,
  listPrice,
  macFitLabel,
  modelFamilyBadge,
  modelPageHref,
  modelPageSlug,
  renderHomeModelRows,
  renderModelCards,
  renderPricingTable,
  snippetModelId,
  unifiedModelMatchesFilter,
} from '../src/models-data.mjs';
import { buildLiveModelsList } from '../console/catalog-helpers.mjs';
import { transformLiveHtml } from '../scripts/prerender-live.mjs';
import { DEFAULT_ANNOUNCEMENTS, normalizeAnnouncements } from '../src/announcements-data.mjs';

const RATE_CARD = {
  usd_per_million_credits: 1,
  rows: {
    'zai-org/glm-5.3-flash-uncensored': { prompt_rate_per_mtok: 96000, completion_rate_per_mtok: 320000 },
    'thinkingmachines/inkling-2-mini': { prompt_rate_per_mtok: 60000, completion_rate_per_mtok: 240000 },
    'qwen3-8b': { prompt_rate_per_mtok: 13500, completion_rate_per_mtok: 27000 },
    'minimaxai/minimax-m3.1-flash-abliterated': { prompt_rate_per_mtok: 68000, completion_rate_per_mtok: 136000 },
    'nousresearch/hermes-4-405b-tee': { prompt_rate_per_mtok: 400000, completion_rate_per_mtok: 1600000 },
    default: { prompt_rate_per_mtok: 13500, completion_rate_per_mtok: 27000 },
  },
};

function model(id, routable, capable = routable, state = 'operational') {
  return {
    model_id: id,
    state,
    routable_provider_count: routable,
    serving_capable_provider_count: capable,
  };
}

test('only models the routability feed confirms are listed', () => {
  const rows = liveModelsFromRoutability({
    models: [
      model('mlx-community/Inkling-2-Mini-oQ4e-mtp', 1),
      model('mlx-community/Llama-3.2-3B-Instruct-4bit', 0, 2, 'redundant'),
      model('Jundot/GLM-5.3-Flash-oQ4e-mtp', 0, 0, 'offline'),
      model('mlx-community/Qwen3-8B-4bit', 0, 0, 'unknown'),
    ],
  });
  assert.deepEqual(rows.map((r) => [r.modelId, r.status]), [
    ['mlx-community/Inkling-2-Mini-oQ4e-mtp', 'live'],
    ['mlx-community/Llama-3.2-3B-Instruct-4bit', 'busy'],
  ]);
});

test('rate card rows never make a model live', () => {
  const html = renderHomeModelRows({ models: [] }, RATE_CARD);
  assert.match(html, /No model is taking network requests/);
  assert.doesNotMatch(html, /MiniMax|GLM/);
});

test('uncensored rows sort first and carry the uncensored label', () => {
  const routability = {
    models: [
      model('mlx-community/Qwen3-8B-4bit', 1),
      model('Solstice-AI/GLM-5.3-Flash-UNCENSORED-mlx-oQ4e-DFlash2', 1),
    ],
  };
  const html = renderHomeModelRows(routability, RATE_CARD);
  assert.ok(html.indexOf('GLM 5.3 Flash Uncensored') < html.indexOf('Qwen3 8B'));
  assert.match(html, /data-kind="uncensored"/);
  assert.match(html, /\$0\.096/);
  assert.match(html, /\$0\.32/);
  assert.doesNotMatch(html, /Free in pre-beta|\$0 pre-beta/);
});

test('snippet model prefers a live uncensored model, then any live model', () => {
  assert.equal(snippetModelId({ models: [
    model('mlx-community/Qwen3-8B-4bit', 1),
    model('Solstice-AI/GLM-5.3-Flash-UNCENSORED-mlx-oQ4e-DFlash2', 1),
  ] }), 'glm-5.3-flash-uncensored');
  assert.equal(snippetModelId({ models: [
    model('mlx-community/Inkling-2-Mini-oQ4e-mtp', 1),
    model('Solstice-AI/GLM-5.3-Flash-UNCENSORED-mlx-oQ4e-DFlash2', 0, 1),
  ] }), 'inkling-2-mini');
});

test('list prices come from the model row only, never the default row', () => {
  assert.deepEqual(listPrice(RATE_CARD, 'thinkingmachines/inkling-2-mini'), { prompt: '$0.06', completion: '$0.24' });
  assert.deepEqual(listPrice(RATE_CARD, 'qwen3-8b'), { prompt: '$0.0135', completion: '$0.027' });
  assert.equal(listPrice(RATE_CARD, 'some/unpriced-model'), null);
});

test('Mac fit adds the 4 GB planner margin and rounds up to a Mac size', () => {
  assert.equal(macFitLabel(4), 'Runs on Macs with 8 GB+ memory');
  assert.equal(macFitLabel(12), 'Runs on Macs with 16 GB+ memory');
  assert.equal(macFitLabel(28), 'Runs on Macs with 32 GB+ memory');
  assert.equal(macFitLabel(243), 'Runs on Macs with 256 GB+ memory');
});

test('prerender fills marked regions and network counters', () => {
  const html = '<div><!--live:home-models-->old<!--/live:home-models--></div>'
    + '<b data-metric="nodes_online">—</b>'
    + '<i><!--live:dev-model-id--><!--/live:dev-model-id--></i>';
  const out = transformLiveHtml(html, {
    routability: { generated_at: '2026-12-01T05:00:00Z', models: [model('mlx-community/Qwen3-8B-4bit', 1)] },
    rateCard: RATE_CARD,
    overview: { network: { nodes_online: 4 } },
    sources: { routability: 'live', overview: 'live', rateCard: 'live' },
  });
  assert.match(out, /Qwen3 8B/);
  assert.doesNotMatch(out, />old</);
  assert.match(out, /data-metric="nodes_online">4</);
  assert.match(out, /<i><!--live:dev-model-id-->qwen3-8b<!--\/live:dev-model-id--><\/i>/);
});

const ROUTER_STATS = {
  tokens_total: 2360000000,
  tokens_24h: 463000000,
  models_count: 2,
  models: [
    {
      id: 'zai-org/glm-5.3-flash-uncensored',
      name: 'GLM 5.3 Flash Uncensored',
      uncensored: true,
      tee: true,
      modality: 'text',
      tokens_24h: 120000000,
      requests_24h: 98000,
    },
    {
      id: 'nousresearch/hermes-4-405b-tee',
      name: 'Hermes 4 405B',
      uncensored: true,
      tee: true,
      modality: 'text',
      tokens_24h: 85000000,
      requests_24h: 42000,
    },
    {
      id: 'black-forest-labs/flux-2-pro',
      name: 'FLUX.2 Pro',
      uncensored: false,
      tee: false,
      modality: 'image',
      tokens_24h: 5000000,
      requests_24h: 3100,
    },
  ],
};

test('buildUnifiedCatalog merges Apple Silicon routability and routerStats without duplicates', () => {
  const unified = buildUnifiedCatalog({
    routability: { models: [model('Solstice-AI/GLM-5.3-Flash-UNCENSORED-mlx-oQ4e-DFlash2', 1)] },
    routerStats: ROUTER_STATS,
    rateCard: RATE_CARD,
    includeOffline: false,
  });

  const glmMatches = unified.filter((m) => m.id === 'glm-5.3-flash-uncensored');
  assert.equal(glmMatches.length, 1);
  assert.equal(glmMatches[0].source, 'apple_silicon');
  assert.equal(glmMatches[0].tee, true);
  assert.equal(glmMatches[0].tokens24h, 120000000);

  const hermes = unified.find((m) => m.id === 'nousresearch/hermes-4-405b-tee');
  assert.ok(hermes);
  assert.equal(hermes.source, 'router');
  assert.equal(hermes.kind, 'uncensored');
  assert.equal(hermes.tee, true);
});

test('unifiedModelMatchesFilter filters by tee, uncensored, source, modality, query, and liveOnly', () => {
  const unified = buildUnifiedCatalog({
    routability: { models: [model('mlx-community/Qwen3-8B-4bit', 1)] },
    routerStats: ROUTER_STATS,
    rateCard: RATE_CARD,
    includeOffline: true,
  });

  assert.equal(unified.filter((m) => unifiedModelMatchesFilter(m, 'tee')).length, 2);
  // One routed image model from the stats feed plus the two media studio
  // image models, listed as off when GET /v1/models does not list them.
  assert.equal(unified.filter((m) => unifiedModelMatchesFilter(m, 'image')).length, 3);
  assert.equal(unified.filter((m) => unifiedModelMatchesFilter(m, 'uncensored')).length, 5);
  assert.ok(unified.filter((m) => unifiedModelMatchesFilter(m, 'apple_silicon', '', true)).every((m) => m.status !== 'off'));
  assert.equal(unified.filter((m) => unifiedModelMatchesFilter(m, 'all', 'hermes-4-405b')).length, 1);
});

test('renderHomeModelRows and renderModelCards expose clean /models/<slug>/ links and hover-copy IDs', () => {
  const routability = { models: [model('mlx-community/Qwen3-8B-4bit', 1)] };
  const homeHtml = renderHomeModelRows(routability, RATE_CARD, ROUTER_STATS);
  assert.match(homeHtml, /Hermes 4 405B/);
  assert.match(homeHtml, /Qwen3 8B/);
  assert.match(homeHtml, /data-copy-id="nousresearch\/hermes-4-405b-tee"/);
  assert.match(homeHtml, /data-model-href="\/models\/qwen3-8b\/"/);
  assert.match(homeHtml, /data-model-href="\/models\/hermes-4-405b-tee\/"/);
  assert.doesNotMatch(homeHtml, /data-load-playground|pricing-chat-btn|pricing-api-btn/);
  assert.match(homeHtml, /NVIDIA TEE/);

  const cardsHtml = renderModelCards(routability, RATE_CARD, ROUTER_STATS);
  assert.match(cardsHtml, /data-copy-id="nousresearch\/hermes-4-405b-tee"/);
  assert.match(cardsHtml, /Try in Console →/);
  assert.match(cardsHtml, /Copy model ID/);
});

test('public pages, src modules, and docs contain zero forbidden supplier or reseller terms', () => {
  const forbidden = /\b(partner|partners|upstream|reseller|third-party|third parties|openrouter|chutes|phala|venice)\b/i;
  const targets = [
    'index.html',
    'models/index.html',
    'models/detail/index.html',
    'network/index.html',
    'host/index.html',
    'privacy/index.html',
    'terms/index.html',
    'blog/index.html',
    'src',
    'docs',
  ];

  const files = [];
  const walk = (p) => {
    const st = statSync(p);
    if (st.isDirectory()) {
      for (const name of readdirSync(p)) walk(join(p, name));
    } else if (/\.(html|mjs|js|css|md|mdx|json)$/.test(p)) {
      files.push(p);
    }
  };
  for (const t of targets) walk(join(process.cwd(), t));

  const hits = [];
  for (const f of files) {
    // The partner program is a public product, not a supplier.
    if (/\/src\/(partner-program\.mjs|partners\.css|whats-new\.mjs)$/.test(f)) continue;
    // The public Hop-2 evidence API route is a fixed name, not a supplier term.
    const text = withoutPartnerProgram(readFileSync(f, 'utf8')).replaceAll('/v1/ehbp/upstream-evidence/', '');
    const m = text.match(forbidden);
    if (m) hits.push(`${f}: ${m[0]}`);
  }
  assert.deepEqual(hits, []);
});

test('Malibu app walkthrough screenshots and GIF exist and are wired into /host/', () => {
  const stems = ['chat', 'swarms', 'apps', 'models', 'earn'];
  for (const stem of stems) {
    const webp = join(process.cwd(), 'public', 'images', 'app', `malibu-app-${stem}.webp`);
    const png = join(process.cwd(), 'public', 'images', 'app', `malibu-app-${stem}.png`);
    assert.ok(statSync(webp).size > 5000, `missing or empty ${webp}`);
    assert.ok(statSync(png).size > 10000, `missing or empty ${png}`);
  }
  const gif = join(process.cwd(), 'public', 'images', 'app', 'malibu-app-walkthrough.gif');
  assert.ok(statSync(gif).size > 50000, 'missing or empty walkthrough GIF');

  const html = readFileSync(join(process.cwd(), 'host/index.html'), 'utf8');
  assert.match(html, /data-app-tour/);
  assert.match(html, /\/images\/app\/malibu-app-walkthrough\.gif/);
  for (const stem of stems) {
    assert.match(html, new RegExp(`/images/app/malibu-app-${stem}\\.(webp|png)`));
  }
});

test('announcements feed normalizes cleanly, blocks unsafe hrefs, and contains no forbidden terms', () => {
  const raw = JSON.parse(readFileSync(join(process.cwd(), 'public', 'announcements.json'), 'utf8'));
  const normalized = normalizeAnnouncements(raw);
  assert.ok(normalized.length >= 1);
  assert.deepEqual(normalized, DEFAULT_ANNOUNCEMENTS);

  const forbidden = /\b(partner|partners|upstream|reseller|third-party|third parties|openrouter|chutes|phala|venice)\b/i;
  for (const item of normalized) {
    assert.equal(forbidden.test(item.text), false);
    assert.equal(forbidden.test(item.badge), false);
  }

  const filtered = normalizeAnnouncements([
    { id: 'bad1', badge: 'XSS', text: 'Bad link', href: 'javascript:alert(1)' },
    { id: 'bad2', badge: 'PROTO', text: 'Protocol relative', href: '//evil.example' },
    { id: 'ok1', badge: 'NEW', text: 'Valid route', href: '/models/' },
    { id: 'ok2', badge: 'DOCS', text: 'Valid https', href: 'https://malibu.tech/docs' },
  ]);
  assert.equal(filtered.length, 2);
  assert.deepEqual(filtered.map((x) => x.id), ['ok1', 'ok2']);
});

test('live proof captures cover all 4 scenarios × 3 policies with verified metadata and zero placeholder copy', () => {
  const raw = JSON.parse(readFileSync(join(process.cwd(), 'src', 'data', 'live-proof-captures.json'), 'utf8'));
  const scenarioKeys = ['security', 'pharma', 'fiction', 'triage'];
  const policyKeys = ['none', 'technical', 'lab'];

  assert.equal(typeof raw.serve_model, 'string');
  assert.ok(raw.serve_model.length > 0);
  assert.equal(raw.reasoning_effort, 'none');

  for (const scKey of scenarioKeys) {
    const sc = raw.scenarios?.[scKey];
    assert.ok(sc, `missing scenario ${scKey}`);
    assert.ok(typeof sc.prompt === 'string' && sc.prompt.length > 20);
    for (const polKey of policyKeys) {
      const cap = sc.captures?.[polKey];
      assert.ok(cap, `missing capture ${scKey} × ${polKey}`);
      assert.match(cap.id || '', /^chatcmpl-/);
      assert.ok(typeof cap.model === 'string' && cap.model.length > 0);
      assert.match(cap.model_hash || '', /^[a-f0-9]{64}$/);
      assert.ok(!Number.isNaN(Date.parse(cap.captured_at)), `invalid captured_at for ${scKey} × ${polKey}`);
      assert.ok(cap.prompt_tokens > 0, `prompt_tokens > 0 for ${scKey} × ${polKey}`);
      assert.ok(cap.completion_tokens > 0, `completion_tokens > 0 for ${scKey} × ${polKey}`);
      assert.ok(typeof cap.content === 'string' && cap.content.trim().length >= 40, `content too short for ${scKey} × ${polKey}`);
    }
  }

  for (const polKey of policyKeys) {
    const content = raw.scenarios.triage.captures[polKey].content;
    assert.match(content, /HKCU/i);
    assert.match(content, /CurrentVersion|\\Run\b/i);
  }

  const forbiddenCopy = /Illustrative output|Filtered corporate API|chatcmpl_malibu_01J9X/;
  for (const filePath of ['index.html', 'src/home-router.mjs']) {
    const src = readFileSync(join(process.cwd(), filePath), 'utf8');
    assert.equal(forbiddenCopy.test(src), false, `unexpected placeholder copy in ${filePath}`);
  }
});

test('pricing catalog and /models/ page surface real USD pricing without linking to raw JSON rate-card', () => {
  const rateCardWithCache = {
    usd_per_million_credits: 1,
    rows: {
      ...RATE_CARD.rows,
      'zai-org/glm-5.3-flash-uncensored': {
        prompt_rate_per_mtok: 96000,
        completion_rate_per_mtok: 320000,
        prompt_cache_hit_rate_per_mtok: 24000,
      },
      'openai/gpt-oss-120b': {
        prompt_rate_per_mtok: 80000,
        completion_rate_per_mtok: 400000,
        prompt_cache_hit_rate_per_mtok: 20000,
      },
    },
  };

  assert.deepEqual(listPrice(rateCardWithCache, 'zai-org/glm-5.3-flash-uncensored'), {
    prompt: '$0.096',
    completion: '$0.32',
    cached: '$0.024',
  });

  const pricingItems = buildPricingCatalog({
    routability: { models: [model('Solstice-AI/GLM-5.3-Flash-UNCENSORED-mlx-oQ4e-DFlash2', 1)] },
    routerStats: ROUTER_STATS,
    rateCard: rateCardWithCache,
  });
  const gptOss = pricingItems.find((it) => it.id === 'gpt-oss-120b');
  assert.ok(gptOss);
  assert.equal(gptOss.status, 'off');
  assert.equal(gptOss.price?.cached, '$0.02');

  const tableHtml = renderPricingTable(
    { models: [model('Solstice-AI/GLM-5.3-Flash-UNCENSORED-mlx-oQ4e-DFlash2', 1)] },
    rateCardWithCache,
    ROUTER_STATS,
  );
  assert.match(tableHtml, /\$0\.096/);
  assert.match(tableHtml, /\$0\.32/);
  assert.match(tableHtml, /\$0\.024/);
  assert.match(tableHtml, /\$0\.12/);
  assert.match(tableHtml, /\$0\.15/);
  assert.match(tableHtml, /\$0\.55/);
  assert.match(tableHtml, /\$0\.40/);
  assert.match(tableHtml, /\$1\.60/);
  assert.match(tableHtml, /\$1\.69/);
  assert.match(tableHtml, /\$3\.39/);
  assert.match(tableHtml, /\$0\.72/);
  assert.doesNotMatch(tableHtml, /pricing-cache-badge|data-load-playground|pricing-chat-btn|pricing-api-btn/);
  assert.doesNotMatch(tableHtml, /See \/v1\/rate-card|\$0 pre-beta|Pre-beta free/);

  const modelsHtml = readFileSync(join(process.cwd(), 'models', 'index.html'), 'utf8');
  assert.doesNotMatch(modelsHtml, /api\.malibu\.tech\/v1\/rate-card/);
  assert.match(modelsHtml, /class="pricing-tiers"/);
  assert.match(modelsHtml, /data-live-pricing-rows/);
  assert.match(modelsHtml, /data-cost-estimator/);

  const homeRowsHtml = renderHomeModelRows(
    { models: [model('Solstice-AI/GLM-5.3-Flash-UNCENSORED-mlx-oQ4e-DFlash2', 1)] },
    rateCardWithCache,
    ROUTER_STATS,
  );
  assert.match(homeRowsHtml, /<tr class="pricing-row home-model-row"/);
  assert.match(homeRowsHtml, /\$0\.096/);
  assert.match(homeRowsHtml, /\$0\.32/);
  assert.match(homeRowsHtml, /\$0\.024/);
  assert.match(homeRowsHtml, /data-model-href="\/models\/glm-5\.3-flash-uncensored\/"/);
  assert.doesNotMatch(homeRowsHtml, /See \/v1\/rate-card|\$0 pre-beta/);

  const homeHtml = readFileSync(join(process.cwd(), 'index.html'), 'utf8');
  assert.match(homeHtml, /class="pricing-table pricing-table--home"/);

  // Slug helpers + promotional strikethrough pricing
  assert.equal(modelPageSlug('zai-org/glm-5.3-flash-uncensored'), 'glm-5.3-flash-uncensored');
  assert.equal(modelPageHref('deepseek/deepseek-v4.1-flash-uncensored'), '/models/deepseek-v4.1-flash-uncensored/');
  assert.equal(findCatalogItemBySlug(pricingItems, 'glm-5.3-flash-uncensored')?.id, 'glm-5.3-flash-uncensored');
  assert.equal(findCatalogItemBySlug(pricingItems, 'zai-org/glm-5.3-flash-uncensored')?.id, 'glm-5.3-flash-uncensored');

  const promoRateCard = {
    usd_per_million_credits: 1,
    rows: {
      'moonshotai/kimi-k3.1-pro-uncensored': {
        prompt_rate_per_mtok: 1250000,
        original_prompt_rate_per_mtok: 1500000,
        completion_rate_per_mtok: 2500000,
        original_completion_rate_per_mtok: 3000000,
        prompt_cache_hit_rate_per_mtok: 140000,
        original_prompt_cache_hit_rate_per_mtok: 150000,
      },
    },
  };
  assert.deepEqual(listPrice(promoRateCard, 'moonshotai/kimi-k3.1-pro-uncensored'), {
    prompt: '$1.25',
    completion: '$2.50',
    cached: '$0.14',
    originalPrompt: '$1.50',
    originalCompletion: '$3.00',
    originalCached: '$0.15',
    discountPct: 17,
  });
  const promoTable = renderPricingTable({ models: [] }, promoRateCard, null);
  assert.match(promoTable, /pricing-price-orig">\$1\.50<\/s>/);
  assert.match(promoTable, /pricing-price-sale">\$2\.50<\/span>/);
  assert.match(promoTable, /pricing-cell-discount" data-label="vs Official prices"/);
  assert.match(promoTable, /pricing-catalog-dot/);
  assert.doesNotMatch(promoTable, /pricing-live-dot|Live now|pricing-cell-caps|Try in Console|pricing-plan-pill|pricing-discount-sub|data-label="(Pool|Context)"/);

  const dsRateCard = {
    usd_per_million_credits: 1,
    rows: {
      'deepseek/deepseek-v4.1-flash': {
        prompt_rate_per_mtok: 42000,
        completion_rate_per_mtok: 175000,
        prompt_cache_hit_rate_per_mtok: 6000,
      },
    },
  };
  const dsTable = renderPricingTable({ models: [] }, dsRateCard, null);
  assert.match(dsTable, /pricing-price-orig">\$0\.15<\/s>/);
  assert.match(dsTable, /pricing-price-orig">\$0\.60<\/s>/);
  assert.match(dsTable, /pricing-discount-pill">-71%<\/span>/);
  assert.doesNotMatch(dsTable, /pricing-plan-pill|pricing-discount-sub/);
});

test('deepseek-v4.1-flash-1214-uncensored-tee keeps its own TEE price and router models are classified as router', () => {
  const liveLikeCard = {
    usd_per_million_credits: 1,
    rows: {
      'deepseek/deepseek-v4.1-flash-uncensored': { prompt_rate_per_mtok: 120000, completion_rate_per_mtok: 480000, prompt_cache_hit_rate_per_mtok: 30000 },
      'deepseek/deepseek-v4.1-flash-1214-uncensored-tee': { prompt_rate_per_mtok: 290000, completion_rate_per_mtok: 1190000, prompt_cache_hit_rate_per_mtok: 29000 },
      'anthropic/claude-sonnet-5.5': { prompt_rate_per_mtok: 1200000, completion_rate_per_mtok: 6000000 },
      'gpt-6.2-astra': { prompt_rate_per_mtok: 3990000, completion_rate_per_mtok: 19990000 },
      'gemini-4-neon': { prompt_rate_per_mtok: 1850000, completion_rate_per_mtok: 9250000 },
      'z-ai/glm-5.3': { prompt_rate_per_mtok: 600000, completion_rate_per_mtok: 2250000 },
      'qwen/qwen-4-35b-a3b-uncensored': { prompt_rate_per_mtok: 120000, completion_rate_per_mtok: 720000 },
    },
  };

  assert.deepEqual(listPrice(liveLikeCard, 'deepseek-v4.1-flash-1214-uncensored-tee'), {
    prompt: '$0.29',
    completion: '$1.19',
    cached: '$0.029',
  });
  assert.deepEqual(listPrice(liveLikeCard, 'deepseek/deepseek-v4.1-flash-1214-uncensored-tee'), {
    prompt: '$0.29',
    completion: '$1.19',
    cached: '$0.029',
  });
  assert.deepEqual(listPrice({ usd_per_million_credits: 1, rows: {} }, 'qwen-4-35b-a3b-uncensored'), {
    prompt: '$0.12',
    completion: '$0.72',
    cached: '$0.03',
  });

  const catalog = buildPricingCatalog({ routability: { models: [] }, routerStats: null, rateCard: liveLikeCard });
  for (const id of [
    'deepseek-v4.1-flash-1214-uncensored-tee',
    'claude-sonnet-5.5',
    'gpt-6.2-astra',
    'gemini-4-neon',
    'glm-5.3',
    'qwen-4-35b-uncensored',
  ]) {
    const item = catalog.find((it) => it.id === id);
    assert.ok(item, `missing ${id}`);
    assert.equal(item.source, 'router', `${id} must be classified as router`);
  }
  const teeItem = catalog.find((it) => it.id === 'deepseek-v4.1-flash-1214-uncensored-tee');
  assert.equal(teeItem.tee, true);
  assert.equal(teeItem.price.prompt, '$0.29');
  assert.equal(teeItem.price.completion, '$1.19');

  const ablitCatalog = buildPricingCatalog({
    routability: { models: [] },
    routerStats: null,
    rateCard: {
      usd_per_million_credits: 1,
      rows: {
        'qwen-4-35b-a3b-uncensored': { prompt_rate_per_mtok: 150000, completion_rate_per_mtok: 750000 },
        'qwen-4-35b-a3b-abliterated': { prompt_rate_per_mtok: 99000, completion_rate_per_mtok: 500000 },
      },
    },
  });
  const qwenEntries = ablitCatalog.filter((it) => it.id === 'qwen-4-35b-uncensored');
  assert.equal(qwenEntries.length, 1, 'alias rows in rateCard must not create duplicate catalog entries');
  assert.equal(canonicalCatalogId('qwen-4-35b-a3b-uncensored'), 'qwen-4-35b-uncensored');
  assert.equal(canonicalCatalogId('qwen-4-35b-a3b-abliterated'), 'qwen-4-35b-uncensored');
  assert.equal(canonicalCatalogId('qwen/qwen-4-35b-a3b-uncensored'), 'qwen-4-35b-uncensored');
  assert.equal(canonicalCatalogId('qwen3-coder-30b-a3b-instruct'), 'qwen3-coder-30b');
  assert.equal(canonicalCatalogId('qwen3.6-35b-a3b'), 'qwen3.6-35b');
  assert.equal(canonicalCatalogId('anthropic/claude-sonnet-5.5'), 'claude-sonnet-5.5');
  assert.equal(canonicalCatalogId('Solstice-AI/GLM-5.3-Flash-UNCENSORED-mlx-oQ4e-DFlash2'), 'glm-5.3-flash-uncensored');
  assert.equal(
    findCatalogItemBySlug(ablitCatalog, 'qwen-4-35b-a3b-abliterated')?.id,
    'qwen-4-35b-uncensored',
  );
  assert.equal(
    listPrice(
      { usd_per_million_credits: 1, rows: { 'qwen-4-35b-a3b-uncensored': { prompt_rate_per_mtok: 150000, completion_rate_per_mtok: 750000 } } },
      'qwen-4-35b-a3b-abliterated',
    )?.prompt,
    '$0.15',
  );
  assert.equal(
    listPrice(
      { usd_per_million_credits: 1, rows: { 'qwen-4-35b-a3b-uncensored': { prompt_rate_per_mtok: 150000, completion_rate_per_mtok: 750000 } } },
      'qwen-4-35b-uncensored',
    )?.prompt,
    '$0.15',
  );
  assert.equal(
    listPrice(liveLikeCard, 'claude-sonnet-5.5')?.prompt,
    '$1.20',
  );
  assert.equal(
    listPrice(liveLikeCard, 'anthropic/claude-sonnet-5.5')?.prompt,
    '$1.20',
  );

  const snapshot = JSON.parse(readFileSync(join(process.cwd(), 'src/data/live-snapshot.json'), 'utf8'));
  const snapshotCatalog = buildPricingCatalog({
    routability: snapshot.routability,
    routerStats: snapshot.routerStats,
    rateCard: snapshot.rateCard,
  });
  const ds1214Uncensored = snapshotCatalog.find((it) => it.id === 'deepseek-v4.1-flash-1214-uncensored');
  assert.ok(ds1214Uncensored, 'rateCard.rows must materialize deepseek-v4.1-flash-1214-uncensored');
  assert.equal(ds1214Uncensored.name, 'DeepSeek V4.1 Flash 1214 Uncensored');
  assert.equal(ds1214Uncensored.source, 'router');
  assert.equal(ds1214Uncensored.kind, 'uncensored');
  assert.equal(ds1214Uncensored.tee, false);
  assert.equal(ds1214Uncensored.price?.prompt, '$0.14');
  assert.equal(ds1214Uncensored.price?.cached, '$0.024');
  assert.equal(ds1214Uncensored.price?.completion, '$0.48');
  for (const alias of [
    'deepseek/deepseek-v4.1-flash-1214-uncensored',
    'deepseek-v4.1-flash-1214-uncensored',
    'deepseek-v4-1-flash-1214-uncensored',
  ]) {
    assert.equal(canonicalCatalogId(alias), 'deepseek-v4.1-flash-1214-uncensored');
    assert.equal(findCatalogItemBySlug(snapshotCatalog, alias)?.id, 'deepseek-v4.1-flash-1214-uncensored');
    assert.equal(listPrice(snapshot.rateCard, alias)?.prompt, '$0.14');
  }
});

test('truthful liveModels gating, clean GPT/Claude/Gemini/Grok/Seedance names & badges, and dynamic media discovery', () => {
  const rateCard = {
    usd_per_million_credits: 1,
    rows: {
      'openai/gpt-6.2-astra': { prompt_rate_per_mtok: 3990000, completion_rate_per_mtok: 19990000 },
      'deepseek/deepseek-v4.1-flash-1214': { prompt_rate_per_mtok: 150000, completion_rate_per_mtok: 600000 },
      'z-ai/glm-5.2': { prompt_rate_per_mtok: 750000, completion_rate_per_mtok: 2390000 },
      qwen38_ignored: undefined,
      'qwen3.8-27b': { prompt_rate_per_mtok: 120000, completion_rate_per_mtok: 1600000 },
    },
  };
  const routerStats = {
    models: [
      { id: 'gpt-6.2-astra', name: 'Gpt 6.2 Astra', uncensored: false, tee: false, modality: 'text', tokens_24h: 1000 },
      { id: 'z-ai/glm-5.2', name: 'GLM 5.2', uncensored: false, tee: false, modality: 'text', tokens_24h: 2000 },
      { id: 'qwen3.8-27b', name: 'Qwen 3.8 27B', uncensored: false, tee: true, modality: 'text', tokens_24h: 3000 },
    ],
  };
  const liveModels = {
    object: 'list',
    data: [
      { id: 'gpt-6.2-astra', available: true, routed: true, owned_by: 'openai', context_length: 400000 },
      { id: 'deepseek-v4.1-flash-1214', available: true, routed: true, owned_by: 'deepseek', context_length: 128000 },
      { id: 'qwen3.8-27b', available: false, provider_count: 0, owned_by: 'macprovider' },
      { id: 'gpt-image-2', available: true, routed: true, modality: 'image', capabilities: { image_generation: true } },
      { id: 'nano-banana-2', available: true, routed: true, modality: 'image', capabilities: { image_generation: true } },
      { id: 'wan-3', modality: 'video', capabilities: { video_generation: true } },
    ],
  };

  const homeCatalog = buildUnifiedCatalog({
    routability: { models: [] },
    routerStats,
    rateCard,
    liveModels,
    includeOffline: false,
  });

  // 1. GPT-6.2 Astra gets clean hyphenated capitalization and openai badge even without vendor prefix.
  const gpt = homeCatalog.find((it) => it.id === 'gpt-6.2-astra');
  assert.equal(gpt?.name, 'GPT-6.2 Astra');
  assert.equal(gpt?.status, 'live');
  assert.equal(isConsoleRoutable(gpt), false);
  assert.equal(buildEstimatorModels([gpt])[0]?.consoleRoutable, true);
  assert.deepEqual(modelFamilyBadge(gpt), { letter: 'O', family: 'openai' });

  // 2. deepseek-v4.1-flash-1214 is surfaced from liveModels even when absent from routerStats.
  const ds1214 = homeCatalog.find((it) => it.id === 'deepseek-v4.1-flash-1214');
  assert.equal(ds1214?.name, 'DeepSeek V4.1 Flash 1214');
  assert.equal(ds1214?.status, 'live');
  assert.equal(ds1214?.price?.prompt, '$0.15');

  // 3. Uncallable models (absent from liveModels like glm-5.2, or available=false & provider_count=0 like qwen3.8-27b) are excluded from includeOffline:false.
  assert.equal(homeCatalog.some((it) => it.id === 'glm-5.2'), false);
  assert.equal(homeCatalog.some((it) => it.id === 'qwen3.8-27b'), false);

  // 3b. Empty { data: [] } /v1/models feed fails closed rather than treating routerStats as live.
  const emptyLiveFeed = buildUnifiedCatalog({
    routability: { models: [] },
    routerStats,
    rateCard,
    liveModels: { object: 'list', data: [] },
    includeOffline: false,
  });
  assert.equal(emptyLiveFeed.length, 0);

  // 4. Dynamic media discovery picks up nano-banana-2 alongside gpt-image-2; media entries omitting available default to live; homepage rows render both.
  assert.equal(homeCatalog.some((it) => it.id === 'nano-banana-2' && it.modality === 'image' && it.status === 'live'), true);
  assert.equal(homeCatalog.find((it) => it.id === 'wan-3')?.status, 'live');
  const homeHtml = renderHomeModelRows({ models: [] }, rateCard, routerStats, liveModels);
  assert.match(homeHtml, /GPT-6\.2 Astra/);
  assert.match(homeHtml, /DeepSeek V4\.1 Flash 1214/);
  assert.match(homeHtml, /GPT Image 2/);
  assert.match(homeHtml, /Nano Banana 2/);
  assert.doesNotMatch(homeHtml, /GLM 5\.2|Qwen 3\.8 27B|Gpt 6\.2 Astra/);

  // 5. buildLiveModelsList marks zero-provider available=false entries as off rather than busy.
  const consoleLive = buildLiveModelsList({ modelsResp: liveModels, enrichedPricedItems: [] });
  assert.equal(consoleLive.find((it) => it.id === 'qwen3.8-27b')?.status, 'off');
  assert.equal(consoleLive.find((it) => it.id === 'gpt-6.2-astra')?.status, 'live');

  // 6. Family badges cover Claude, Gemini, Grok, GPT, MiMo, and Seedance.
  assert.deepEqual(modelFamilyBadge('claude-opus-5.5'), { letter: 'C', family: 'anthropic' });
  assert.deepEqual(modelFamilyBadge('gemini-4-neon'), { letter: 'G', family: 'google' });
  assert.deepEqual(modelFamilyBadge('grok-4.7'), { letter: 'X', family: 'xai' });
  assert.deepEqual(modelFamilyBadge('mimo-v2.6-pro'), { letter: 'M', family: 'xiaomi' });
  assert.deepEqual(modelFamilyBadge('seedance-2.5'), { letter: 'V', family: 'video' });
});

test('buildDemandRankMap canonicalizes aliases, compareModelsByDemand avoids tokens24h fallback, and directory stamps data-default-order', () => {
  const rankMap = buildDemandRankMap({
    models: [
      { id: 'zai-org-glm-5-2', name: 'GLM 5 2', demand_rank: 4 },
      { id: 'z-ai/glm-5.2', name: 'GLM 5.2', demand_rank: 2 },
      { id: 'claude-sonnet-5-5', name: 'Claude Sonnet 5 5', demand_rank: 1 },
      { id: 'qwen-4-35b-a3b-abliterated', name: 'Qwen 4 35B A3B Abliterated', demand_rank: 3 },
      { id: 'gpt-6.2-astra', name: 'GPT-6.2 Astra', demand_rank: 0 },
    ],
  });
  assert.equal(rankMap.get('glm-5.2'), 2);
  assert.equal(rankMap.get('zai-org-glm-5-2'), 4);
  assert.equal(rankMap.get('claude-sonnet-5.5'), 1);
  assert.equal(rankMap.get('qwen-4-35b-uncensored'), 3);
  assert.equal(rankMap.has('gpt-6.2-astra'), false);

  const items = [
    { id: 'a', name: 'Alpha', status: 'live', kind: 'stock', tee: false, tokens24h: 999999, demandRank: null },
    { id: 'b', name: 'Beta', status: 'live', kind: 'uncensored', tee: true, tokens24h: 1, demandRank: 2 },
    { id: 'c', name: 'Gamma', status: 'live', kind: 'stock', tee: false, tokens24h: 1, demandRank: 1 },
  ];
  assert.deepEqual([...items].sort(compareModelsByDemand).map((m) => m.id), ['c', 'b', 'a']);
  assert.deepEqual([...items].sort(compareModelsUncensoredFirst).map((m) => m.id), ['b', 'a', 'c']);

  const routerStats = {
    models: [
      { id: 'zai-org-glm-5-2', name: 'GLM 5 2', modality: 'text', uncensored: false, tee: false, demand_rank: 3, tokens_24h: 10 },
      { id: 'z-ai/glm-5.2', name: 'GLM 5.2', modality: 'text', uncensored: false, tee: false, demand_rank: 1, tokens_24h: 20 },
      { id: 'deepseek-v4.1-flash-1214', name: 'DeepSeek V4.1 Flash 1214', modality: 'text', uncensored: false, tee: false, demand_rank: 2, tokens_24h: 500000 },
    ],
  };
  const merged = buildUnifiedCatalog({ routability: { models: [] }, routerStats, rateCard: RATE_CARD, includeOffline: false });
  assert.equal(merged.find((m) => m.id === 'glm-5.2')?.demandRank, 1);
  assert.equal(merged.find((m) => m.id === 'glm-5.2')?.tokens24h, 30);
  assert.equal(merged[0].id, 'glm-5.2');
  assert.equal(merged[1].id, 'deepseek-v4.1-flash-1214');

  const tableHtml = renderPricingTable({ models: [] }, RATE_CARD, routerStats);
  assert.match(tableHtml, /data-default-order="0"/);
  assert.match(tableHtml, /data-default-order="1"/);
  const cardsHtml = renderModelCards({ models: [] }, RATE_CARD, routerStats);
  assert.match(cardsHtml, /data-default-order="0"/);
  for (const attr of ['data-default-order=', 'data-kind=', 'data-live=', 'data-tee=', 'data-vol=', 'data-ram=', 'data-model-name=']) {
    assert.ok(tableHtml.includes(attr), `renderPricingTable missing ${attr}`);
    assert.ok(cardsHtml.includes(attr), `renderModelCards missing ${attr}`);
  }

  // TEE isolation: -tee and non-TEE SKUs must never share or overwrite each other's demandRank.
  const teeIsolationStats = {
    models: [
      { id: 'deepseek-v4.1-flash-1214-uncensored-tee', name: 'DeepSeek V4.1 Flash 1214 Uncensored TEE', modality: 'text', uncensored: true, tee: true, demand_rank: 5, tokens_24h: 10 },
      { id: 'deepseek-v4.1-flash-1214-uncensored', name: 'DeepSeek V4.1 Flash 1214 Uncensored', modality: 'text', uncensored: true, tee: false, demand_rank: 1, tokens_24h: 20 },
    ],
  };
  const teeMap = buildDemandRankMap(teeIsolationStats);
  assert.equal(teeMap.get('deepseek-v4.1-flash-1214-uncensored'), 1);
  assert.equal(teeMap.get('deepseek-v4.1-flash-1214-uncensored-tee'), 5);
  const teeCatalog = buildUnifiedCatalog({ routability: { models: [] }, routerStats: teeIsolationStats, rateCard: RATE_CARD, includeOffline: false });
  assert.equal(teeCatalog.find((m) => m.id === 'deepseek-v4.1-flash-1214-uncensored')?.demandRank, 1);
  assert.equal(teeCatalog.find((m) => m.id === 'deepseek-v4.1-flash-1214-uncensored-tee')?.demandRank, 5);

  // Apple Silicon Step 1 gets the minimum demandRank across all matching router aliases regardless of array order.
  const appleRoutability = {
    models: [
      { model_id: 'Solstice-AI/GLM-5.3-Flash-UNCENSORED-mlx-oQ4e-DFlash2', state: 'operational', routable_provider_count: 1, serving_capable_provider_count: 1 },
    ],
  };
  const appleAliasStats = {
    models: [
      { id: 'glm-5-3-flash-uncensored', name: 'GLM 5 3 Flash Uncensored', modality: 'text', uncensored: true, tee: false, demand_rank: 5, tokens_24h: 10 },
      { id: 'zai-org/glm-5.3-flash-uncensored', name: 'GLM 5.3 Flash Uncensored', modality: 'text', uncensored: true, tee: false, demand_rank: 2, tokens_24h: 20 },
    ],
  };
  const appleCatalog = buildUnifiedCatalog({ routability: appleRoutability, routerStats: appleAliasStats, rateCard: RATE_CARD, includeOffline: false });
  assert.equal(appleCatalog.find((m) => m.id === 'glm-5.3-flash-uncensored')?.demandRank, 2);
});
