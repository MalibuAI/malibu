import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { buildLiveModelsList, compareModelsByDemand } from '../console/catalog-helpers.mjs';
import { buildPricingCatalog, canonicalCatalogId } from '../src/models-data.mjs';

const ROOT = new URL('../', import.meta.url).pathname;
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

test('Console models view uses /models/ family logos, status dot, TEE shield, pills, and white prices', () => {
  const modelsJs = read('console/views/models.js');
  assert.match(modelsJs, /modelFamilyLogo/);
  assert.match(modelsJs, /bcl-logo-img--lift/);
  assert.match(modelsJs, /pricing-monogram--logo/);
  assert.match(modelsJs, /pricing-monogram-img/);
  assert.match(modelsJs, /pricing-live-dot/);
  assert.match(modelsJs, /pricing-tee-shield/);
  assert.match(modelsJs, /pricing-discount-pill/);
  assert.match(modelsJs, /pricing-neutral-pill/);
  assert.match(modelsJs, /pricing-price-orig/);
  assert.match(modelsJs, /pricing-price-sale/);
  assert.match(modelsJs, /pricing-price-main/);
  assert.match(modelsJs, /pricing-id-copy/);
  assert.match(modelsJs, /copy-icon-stack/);
  assert.match(modelsJs, /pricing-telemetry/);
  assert.match(modelsJs, /c-models-controls/);
  assert.match(modelsJs, /c-pricing-table-wrap/);
  assert.match(modelsJs, /vs Official prices/);
  // Output column must render white (#FAFBFF via .pricing-price-main), never inline yellow.
  assert.doesNotMatch(modelsJs, /color:\s*#FFC629/i);
  assert.doesNotMatch(modelsJs, /fmtPrice\(item\.price\?\.completion,[^)]*'color:/);
});

test('Console CSS defines Direction A technical tokens and /models/ structural parity classes', () => {
  const css = read('console/console.css');
  const tokens = read('console/tokens.css');
  assert.ok(css.includes('@import url("./tokens.css");'), 'console/console.css must import ./tokens.css');
  for (const token of [
    '--color-canvas: #0b1117;',
    '--color-surface: #111922;',
    '--color-line: #22303e;',
    '--color-ink: #f2f6fa;',
    '--color-positive: var(--mb-emerald-bright);',
    ':root[data-theme="light"]',
    '--color-canvas: #f6f9fb;',
    '--color-surface: #ffffff;',
  ]) {
    assert.ok(tokens.includes(token), `console/tokens.css missing ${token}`);
  }
  for (const retired of ['#143A45', '#0C3A45', '#0A2F38', '#103A45']) {
    assert.equal(css.toLowerCase().includes(retired.toLowerCase()), false, `console/console.css still contains retired ${retired}`);
  }
  for (const selector of [
    'var(--color-surface)',
    'var(--color-line)',
    'var(--color-ink)',
    'var(--color-positive)',
    '.pricing-monogram--logo',
    '.bcl-logo-img--lift',
    '.c-filter-pill[aria-pressed="true"]',
    '.c-pricing-table-wrap',
    '.model-telemetry {',
    '.model-telemetry .mt-val',
    '.model-telemetry .mt-muted',
    '.c-pricing-table .pricing-telemetry',
  ]) {
    assert.ok(css.includes(selector), `console/console.css missing ${selector}`);
  }
});

test('console.css uses the page-dimming colour only behind dialogs', () => {
  const rules = read('console/console.css').match(/[^{}]+\{[^{}]*var\(--color-backdrop\)[^{}]*\}/g) || [];
  assert.ok(rules.length > 0);
  for (const rule of rules) {
    assert.match(rule.split('{')[0], /::backdrop\s*$/, `--color-backdrop is a dialog scrim, not a surface: ${rule.trim()}`);
  }
});

test('parseUsdNum sorts non-numeric price placeholders last instead of as 0', async () => {
  const modelsSrc = read('console/views/models.js');
  const match = modelsSrc.match(/export function parseUsdNum\(value\) \{[\s\S]*?\n\}/);
  assert.ok(match, 'parseUsdNum helper not found in console/views/models.js');
  const parseUsdNum = Function(`${match[0].replace('export ', '')} return parseUsdNum;`)();
  assert.equal(parseUsdNum(''), Infinity);
  assert.equal(parseUsdNum(null), Infinity);
  assert.equal(parseUsdNum(undefined), Infinity);
  assert.equal(parseUsdNum('-'), Infinity);
  assert.equal(parseUsdNum('N/A'), Infinity);
  assert.equal(parseUsdNum('TBA'), Infinity);
  assert.equal(parseUsdNum('...'), Infinity);
  assert.equal(parseUsdNum('$0'), 0);
  assert.equal(parseUsdNum('$0.124'), 0.124);
  assert.equal(parseUsdNum('$1,200.50'), 1200.5);
  assert.ok(parseUsdNum('$0.12') < parseUsdNum('-'));
  assert.ok(parseUsdNum('$99.00') < parseUsdNum('N/A'));
});

test('compareDefaultModels delegates to compareModelsByDemand (live -> busy -> off, demandRank asc, no tokens24h fallback)', () => {
  const modelsSrc = read('console/views/models.js');
  assert.match(modelsSrc, /import \{[\s\S]*?compareModelsByDemand[\s\S]*?compareModelsUncensoredFirst[\s\S]*?\} from '\.\.\/\.\.\/src\/models-data\.mjs';/);
  assert.match(modelsSrc, /export function compareDefaultModels\(a, b\) \{\s*return compareModelsByDemand\(a, b\);\s*\}/);
  assert.match(modelsSrc, /<option value="default">Sort: Most used<\/option>/);
  assert.match(modelsSrc, /<option value="uncensored-first">Sort: Uncensored &amp; live first<\/option>/);
  assert.match(modelsSrc, /<option value="vol-desc">Sort: Highest 24h volume \(all traffic\)<\/option>/);
  const sample = [
    { id: 'unc-busy', name: 'Uncensored Busy', kind: 'uncensored', status: 'busy', tee: true, demandRank: 1, tokens24h: 999999 },
    { id: 'stock-unranked-high-vol', name: 'Stock Unranked High Vol', kind: 'stock', status: 'live', tee: false, tokens24h: 999999 },
    { id: 'unc-unranked-low-vol', name: 'Uncensored Unranked', kind: 'uncensored', status: 'live', tee: false, tokens24h: 1 },
    { id: 'unc-live-tee-rank2', name: 'Uncensored Live TEE Rank 2', kind: 'uncensored', status: 'live', tee: true, demandRank: 2, tokens24h: 50000 },
    { id: 'stock-live-rank1', name: 'Stock Live Rank 1', kind: 'stock', status: 'live', tee: false, demandRank: 1, tokens24h: 10 },
  ];
  const ordered = [...sample].sort(compareModelsByDemand).map((m) => m.id);
  assert.deepEqual(ordered, [
    'stock-live-rank1',
    'unc-live-tee-rank2',
    'unc-unranked-low-vol',
    'stock-unranked-high-vol',
    'unc-busy',
  ]);
  const unranked = [
    { id: 'gpt-high-24h', name: 'GPT-6.2 Astra', kind: 'stock', status: 'live', tee: false, tokens24h: 900000 },
    { id: 'claude-low-24h', name: 'Claude Sonnet 5.5', kind: 'stock', status: 'live', tee: false, tokens24h: 10 },
    { id: 'gpt-mid-24h', name: 'GPT-6 Astra', kind: 'stock', status: 'live', tee: false, tokens24h: 500 },
  ];
  assert.deepEqual([...unranked].sort(compareModelsByDemand).map((m) => m.id), [
    'gpt-mid-24h',
    'gpt-high-24h',
    'claude-low-24h',
  ]);
});

test('every model logo SVG referenced by modelFamilyLogo exists in public/', () => {
  const modelsData = read('src/models-data.mjs');
  const start = modelsData.indexOf('export function modelFamilyLogo');
  assert.ok(start > 0, 'modelFamilyLogo not found in src/models-data.mjs');
  const end = modelsData.indexOf('\n}', start);
  const block = modelsData.slice(start, end);
  const srcs = [...block.matchAll(/src:\s*'(\/images\/logos\/models\/[^']+)'/g)].map((m) => m[1]);
  assert.ok(srcs.length >= 10, `expected >= 10 model logo paths, got ${srcs.length}`);
  for (const src of srcs) {
    const filePath = join(ROOT, 'public', src);
    assert.ok(existsSync(filePath), `missing logo asset: public${src}`);
  }
});

test('buildLiveModelsList preserves demandRank from buildPricingCatalog and orders by demand_rank', () => {
  const routerStats = {
    models: [
      { id: 'deepseek-v4.1-flash-1214-uncensored-tee', name: 'DeepSeek V4.1 Flash 1214 Uncensored TEE', modality: 'text', uncensored: true, tee: true, demand_rank: 3, tokens_24h: 10 },
      { id: 'deepseek-v4.1-flash-1214', name: 'DeepSeek V4.1 Flash 1214', modality: 'text', uncensored: false, tee: false, demand_rank: 1, tokens_24h: 5 },
      { id: 'z-ai/glm-5.3', name: 'GLM 5.3', modality: 'text', uncensored: false, tee: false, demand_rank: 2, tokens_24h: 999999 },
    ],
  };
  const rateCard = {
    usd_per_million_credits: 1,
    rows: {
      'deepseek/deepseek-v4.1-flash-1214': { prompt_rate_per_mtok: 99000, completion_rate_per_mtok: 395000 },
      'z-ai/glm-5.3': { prompt_rate_per_mtok: 550000, completion_rate_per_mtok: 2150000 },
      'deepseek/deepseek-v4.1-flash-1214-uncensored-tee': { prompt_rate_per_mtok: 580000, completion_rate_per_mtok: 1790000 },
    },
  };
  const priced = buildPricingCatalog({ routability: { models: [] }, routerStats, rateCard });
  const live = buildLiveModelsList({
    modelsResp: {
      data: [
        { id: 'deepseek-v4.1-flash-1214-uncensored-tee', available: true },
        { id: 'glm-5.3', available: true },
        { id: 'deepseek-v4.1-flash-1214', available: true },
      ],
    },
    enrichedPricedItems: priced,
    canonicalize: canonicalCatalogId,
  });
  assert.deepEqual(
    live.map((m) => [m.id, m.demandRank]),
    [
      ['deepseek-v4.1-flash-1214', 1],
      ['glm-5.3', 2],
      ['deepseek-v4.1-flash-1214-uncensored-tee', 3],
    ],
  );
});

test('buildLiveModelsList resolves demandRank from routerStats for uncataloged live entries and isolates -tee', () => {
  const routerStats = {
    models: [
      { id: 'deepseek/deepseek-v4-1-flash-1214-uncensored', name: 'DS 1214 Uncensored', modality: 'text', uncensored: true, tee: false, demand_rank: 1 },
      { id: 'x-ai/grok-4-7', name: 'Grok 4.7', modality: 'text', uncensored: false, tee: false, demand_rank: 2 },
      { id: 'custom/new-live-tee', name: 'New Live TEE', modality: 'text', uncensored: false, tee: true, demand_rank: 3 },
    ],
  };
  const live = buildLiveModelsList({
    modelsResp: {
      data: [
        { id: 'deepseek-v4.1-flash-1214-uncensored-tee', available: true },
        { id: 'custom/new-live-tee', available: true },
        { id: 'grok-4.7-alias', aliases: ['x-ai/grok-4-7'], available: true },
      ],
    },
    enrichedPricedItems: [],
    canonicalize: canonicalCatalogId,
    routerStats,
  });
  const byId = new Map(live.map((m) => [m.id, m.demandRank]));
  assert.equal(byId.get('grok-4.7-alias'), 2);
  assert.equal(byId.get('custom/new-live-tee'), 3);
  assert.equal(byId.get('deepseek-v4.1-flash-1214-uncensored-tee'), null, 'non-TEE demand_rank must never leak onto a -tee SKU');
  assert.deepEqual(
    live.map((m) => m.id),
    ['grok-4.7-alias', 'custom/new-live-tee', 'deepseek-v4.1-flash-1214-uncensored-tee'],
  );
});
