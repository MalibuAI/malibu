import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { AA_INTELLIGENCE_SCORES, lookupFrontierScore } from '../src/frontier-benchmarks.mjs';
import {
  blendedPricePer1M,
  buildAutoSelector,
  buildFrontierPoints,
  computeParetoFrontier,
  evaluateFrontierSelection,
  frontierEmptyStateCopy,
  renderFrontierSvg,
  mountFrontierPanel,
} from '../src/frontier-chart.mjs';
import { canonicalCatalogId, renderPricingTable } from '../src/models-data.mjs';

const ROOT = new URL('../', import.meta.url).pathname;
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

test('lookupFrontierScore matches all 12 calibrated models and isolates variants', () => {
  assert.equal(Object.keys(AA_INTELLIGENCE_SCORES).length, 12);
  assert.equal(lookupFrontierScore('claude-fable-5.2', canonicalCatalogId), 62);
  assert.equal(lookupFrontierScore('anthropic/claude-sonnet-5.5', canonicalCatalogId), 52);
  assert.equal(lookupFrontierScore('z-ai/glm-5.4', canonicalCatalogId), 37);
  assert.equal(lookupFrontierScore('deepseek/deepseek-v4.1-flash-1214', canonicalCatalogId), 40);
  assert.equal(lookupFrontierScore('qwen4-35b-a3b', canonicalCatalogId), 24);
  // Variant isolation: never leak stock scores onto -tee, -uncensored, or -free SKUs
  assert.equal(lookupFrontierScore('deepseek-v4.1-flash-1214-tee', canonicalCatalogId), null);
  assert.equal(lookupFrontierScore('deepseek-v4.1-flash-1214-uncensored', canonicalCatalogId), null);
  assert.equal(lookupFrontierScore('deepseek-v4.1-flash-1214-free', canonicalCatalogId), null);
  assert.equal(lookupFrontierScore('glm-5.3-flash-uncensored', canonicalCatalogId), null);
  assert.equal(lookupFrontierScore('qwen4-35b-a3b-uncensored', canonicalCatalogId), null);
  assert.equal(lookupFrontierScore('unknown/model', canonicalCatalogId), null);
});

test('blendedPricePer1M computes 3:1 input/output blend and rejects invalid values', () => {
  assert.equal(blendedPricePer1M(1, 5), 2);
  assert.equal(blendedPricePer1M(0.2, 1.0), 0.4);
  assert.ok(Number.isNaN(blendedPricePer1M(0, 1)));
  assert.ok(Number.isNaN(blendedPricePer1M(1, -2)));
  assert.ok(Number.isNaN(blendedPricePer1M(NaN, 1)));
});

test('computeParetoFrontier returns strictly increasing undominated frontier', () => {
  assert.deepEqual(computeParetoFrontier([]), { points: [], frontier: [] });
  const single = computeParetoFrontier([{ id: 'a', name: 'A', x: 1, y: 50 }]);
  assert.equal(single.frontier.length, 1);
  assert.equal(single.points[0].isPareto, true);

  const res = computeParetoFrontier([
    { id: 'cheap-low', name: 'Cheap', x: 0.2, y: 30 },
    { id: 'mid-dom', name: 'Dominated', x: 1.0, y: 40 },
    { id: 'mid-top', name: 'Mid Top', x: 0.8, y: 52 },
    { id: 'expensive-low', name: 'Exp Low', x: 4.0, y: 50 },
    { id: 'top', name: 'Top', x: 5.0, y: 62 },
    { id: 'bad', name: 'Bad', x: 0, y: 99 },
  ]);
  assert.deepEqual(res.frontier.map((p) => p.id), ['cheap-low', 'mid-top', 'top']);
  assert.equal(res.points.find((p) => p.id === 'mid-dom').isPareto, false);
  assert.equal(res.points.find((p) => p.id === 'expensive-low').isPareto, false);
});

test('buildAutoSelector produces valid Layer 2 selector strings', () => {
  assert.equal(buildAutoSelector({ floor: 45, objective: 'balanced' }), 'aa:45:balanced');
  assert.equal(buildAutoSelector({ floor: 50, cap: 1.5, objective: 'cheapest' }), 'aa:50:1.5:cheapest');
  assert.equal(buildAutoSelector({ floor: 10, cap: '', objective: 'bogus' }), 'aa:20:balanced');
  assert.equal(buildAutoSelector({ floor: 99, cap: 2.5, objective: 'fastest' }), 'aa:65:2.5:fastest');
});

test('evaluateFrontierSelection handles cheapest, balanced, fastest, and empty matches', () => {
  const { points } = computeParetoFrontier([
    { id: 'a', name: 'A', x: 0.3, y: 40, tps: 50 },
    { id: 'b', name: 'B', x: 1.0, y: 52, tps: 120 },
    { id: 'c', name: 'C', x: 4.0, y: 62, tps: 80 },
  ]);

  const cheap = evaluateFrontierSelection(points, { floor: 45, objective: 'cheapest' });
  assert.equal(cheap.eligibleCount, 2);
  assert.equal(cheap.recommended.id, 'b');

  const fast = evaluateFrontierSelection(points, { floor: 45, objective: 'fastest' });
  assert.equal(fast.recommended.id, 'b');

  const fastNoTps = evaluateFrontierSelection(
    points.map((p) => ({ ...p, tps: null })),
    { floor: 45, objective: 'fastest' },
  );
  assert.ok(fastNoTps.recommended);

  const empty = evaluateFrontierSelection(points, { floor: 65, cap: 0.5, objective: 'balanced' });
  assert.equal(empty.eligibleCount, 0);
  assert.equal(empty.recommended, null);
});

test('renderFrontierSvg renders accessible SVG, escapes XSS, and avoids retired teal hexes', () => {
  const { points, frontier } = computeParetoFrontier([
    { id: 'm<1>', name: 'Model <script>alert(1)</script>', x: 0.5, y: 45, isEligible: true, isRecommended: true },
    { id: 'm2', name: 'Model Two', x: 2.0, y: 59, isEligible: true },
  ]);
  const svg = renderFrontierSvg({ points, frontier, floor: 45, cap: 2.5, selectedId: 'm<1>' });
  assert.match(svg, /<svg class="fr-svg"/);
  assert.match(svg, /role="button" tabindex="0"/);
  assert.match(svg, /<polyline class="fr-frontier-line"/);
  assert.match(svg, /Floor: AA 45/);
  assert.match(svg, /Cap: \$2\.50/);
  assert.doesNotMatch(svg, /<script>/);
  assert.match(svg, /&lt;script&gt;/);
  assert.equal(/#(?:143a45|0c3a45|0a2f38|103a45)/i.test(svg), false);
});

test('public /models/ and /console/models wire the Price list | Find best value toggle cleanly', () => {
  const modelsHtml = read('models/index.html');
  const modelsLive = read('src/models-live.mjs');
  const consoleModels = read('console/views/models.js');
  const consoleCss = read('console/console.css');

  assert.match(modelsHtml, /data-models-mode="table"/);
  assert.match(modelsHtml, /data-models-mode="frontier"/);
  assert.match(modelsHtml, /data-models-frontier-view/);
  assert.match(modelsLive, /mountFrontierPanel/);

  assert.match(consoleModels, /data-console-view="table"/);
  assert.match(consoleModels, /data-console-view="frontier"/);
  assert.match(consoleModels, /mountFrontierPanel/);
  assert.doesNotMatch(consoleCss, /#(?:143a45|0c3a45|0a2f38|103a45)/i);
});

test('homepage, /models/ and news entry points all open the picker section', () => {
  const href = '/models/?view=frontier#pricing-table';
  const card = (html) => html.match(/<aside class="home-picker[\s\S]*?<\/aside>/)?.[0] || '';
  const homeCard = card(read('index.html'));
  const modelsCard = card(read('models/index.html'));
  const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

  assert.ok(homeCard.includes(`href="${href}"`));
  assert.ok(modelsCard.includes(`href="${href}" data-open-model-picker`));
  assert.equal(text(modelsCard), text(homeCard));
  assert.match(read('models/index.html'), /id="pricing-table"/);

  const news = JSON.parse(read('public/news.json')).items;
  assert.equal(news.find((item) => item.id === 'best-value-model-picker-2026-12-27')?.cta_url, href);

  const handler = read('src/models-live.mjs').match(/\[data-open-model-picker\][\s\S]*?\n  \}\);/)?.[0] || '';
  assert.match(handler, /event\.altKey/);
  assert.match(handler, /resetAllFilters\(\)/);
  assert.match(handler, /replaceState/);
});

test('renderPricingTable emits every data attribute consumed by the public Frontier view', () => {
  const html = renderPricingTable(
    { models: [] },
    {
      usd_per_million_credits: 1,
      rows: {
        'claude-sonnet-5.5': { prompt_rate_per_mtok: 1500000, completion_rate_per_mtok: 7500000 },
        'z-ai/glm-5.4': { prompt_rate_per_mtok: 200000, completion_rate_per_mtok: 800000 },
      },
    },
    {
      models: [
        { id: 'claude-sonnet-5.5', name: 'Claude Sonnet 5.5', modality: 'text', available: true },
        { id: 'z-ai/glm-5.4', name: 'GLM 5.4', modality: 'text', available: true },
      ],
    },
  );
  for (const attr of [
    'data-model-slug=',
    'data-model-name=',
    'data-model-href=',
    'data-modality=',
    'data-live=',
    'data-price-in-num=',
    'data-price-out-num=',
  ]) {
    assert.ok(html.includes(attr), `renderPricingTable missing ${attr}`);
  }
  const rows = [...html.matchAll(/<tr\b([^>]*)>/g)].map((m) => m[1]);
  const parsed = rows.map((attrs) => {
    const get = (name) => (attrs.match(new RegExp(`${name}="([^"]*)"`)) || [])[1] || '';
    return {
      id: get('data-model-slug'),
      name: get('data-model-name'),
      href: get('data-model-href'),
      modality: get('data-modality'),
      status: get('data-live') === 'true' ? 'live' : 'off',
      inRate: Number(get('data-price-in-num')),
      outRate: Number(get('data-price-out-num')),
    };
  });
  const { frontier } = buildFrontierPoints(parsed, { canonicalize: canonicalCatalogId });
  assert.ok(frontier.length >= 2, `expected >= 2 frontier points from renderPricingTable, got ${frontier.length}`);

  const withTee = buildFrontierPoints([
    { id: 'deepseek/deepseek-v4.1-flash-1214', name: 'DeepSeek V4.1 Flash', modality: 'text', status: 'live', inRate: 0.1, outRate: 0.4 },
    { id: 'deepseek-v4.1-flash-1214-tee', name: 'DeepSeek V4.1 Flash TEE', modality: 'text', status: 'live', inRate: 0.5, outRate: 2.0 },
  ], { canonicalize: canonicalCatalogId });
  assert.deepEqual(withTee.points.map((p) => p.id), ['deepseek/deepseek-v4.1-flash-1214']);
});

function mountFakePanel() {
  const handlers = {};
  const nodes = new Map();
  const container = {
    innerHTML: '',
    addEventListener: (type, fn) => { handlers[type] = fn; },
    removeEventListener: () => {},
    querySelectorAll: () => [],
    querySelector: (sel) => {
      if (!nodes.has(sel)) nodes.set(sel, { innerHTML: '', textContent: '', contains: () => false, querySelectorAll: () => [] });
      return nodes.get(sel);
    },
  };
  const panel = mountFrontierPanel(container);
  panel.update({
    items: [
      { id: 'claude-sonnet-5.5', name: 'Claude Sonnet 5.5', modality: 'text', inRate: 1.59, outRate: 7.97 },
      { id: 'gemini-4-neon', name: 'Gemini 4 Neon', modality: 'text', inRate: 1.86, outRate: 9.3 },
    ],
  });
  return {
    card: () => container.querySelector('[data-fr-inspector]').innerHTML,
    click: (attr, dataset) => handlers.click({ target: { closest: (sel) => (sel === `[${attr}]` ? { dataset } : null) } }),
    input: (attr, value) => handlers.input({ target: { value, matches: (sel) => sel === `[${attr}]` } }),
    change: (attr, value) => handlers.change({ target: { value, matches: (sel) => sel === `[${attr}]` } }),
  };
}

test('detail card follows the top pick until a dot is opened', (t) => {
  const hadDocument = 'document' in globalThis;
  if (!hadDocument) {
    globalThis.document = { activeElement: null };
    t.after(() => { delete globalThis.document; });
  }
  const p = mountFakePanel();
  assert.match(p.card(), /Gemini 4 Neon/);
  p.click('data-fr-objective', { frObjective: 'cheapest' });
  assert.match(p.card(), /Claude Sonnet 5\.5/);
  p.click('data-frontier-id', { frontierId: 'gemini-4-neon' });
  assert.match(p.card(), /Gemini 4 Neon/);
  p.input('data-fr-floor', '50');
  assert.match(p.card(), /Claude Sonnet 5\.5/);
  p.click('data-frontier-id', { frontierId: 'gemini-4-neon' });
  p.click('data-fr-objective', { frObjective: 'cheapest' });
  assert.match(p.card(), /Claude Sonnet 5\.5/);
  p.click('data-frontier-id', { frontierId: 'gemini-4-neon' });
  p.change('data-fr-cap', '1');
  assert.match(p.card(), /No model matches these settings/);
  assert.doesNotMatch(p.card(), /Claude|Gemini/);
});

test('console Frontier uses the public catalog when no API key is in use', () => {
  const consoleModels = read('console/views/models.js');
  assert.match(consoleModels, /authMode\(\) === 'key' \? null : listPublicModels\(\)/);
  // The table must never wait for the public list.
  const all = consoleModels.slice(consoleModels.indexOf('await Promise.all(['));
  assert.doesNotMatch(all.slice(0, all.indexOf(']);')), /[pP]ublicModels/);
  assert.match(consoleModels, /activeView === 'frontier' && publicItems \? publicItems : liveItems/);
});

test('opening a dot does not change the keyboard order of the dots', () => {
  const { points, frontier } = computeParetoFrontier([
    { id: 'a', name: 'A', x: 1, y: 40 },
    { id: 'b', name: 'B', x: 2, y: 50 },
    { id: 'c', name: 'C', x: 3, y: 45 },
  ]);
  const order = (selectedId) => [...renderFrontierSvg({ points, frontier, selectedId })
    .matchAll(/data-frontier-id="([^"]+)"/g)].map((m) => m[1]);
  for (const id of ['a', 'b', 'c']) assert.deepEqual(order(id), order(''));
  assert.doesNotMatch(read('src/frontier-chart.mjs'), /focusin/);
});

test('frontierEmptyStateCopy explains non-AA filters and handles singular/plural counts', () => {
  assert.equal(
    frontierEmptyStateCopy({ filter: 'uncensored', matchingItemCount: 1 }),
    "Uncensored models aren't scored on Artificial Analysis, so they aren't plotted here. View the matching model in the price list.",
  );
  assert.equal(
    frontierEmptyStateCopy({ filter: 'uncensored', matchingItemCount: 4 }),
    "Uncensored models aren't scored on Artificial Analysis, so they aren't plotted here. View all 4 matching models in the price list.",
  );
  assert.equal(
    frontierEmptyStateCopy({ filter: 'tee', matchingItemCount: 1 }),
    "TEE-attested variants aren't scored separately on Artificial Analysis, so they aren't plotted here. View the matching model in the price list.",
  );
  assert.equal(
    frontierEmptyStateCopy({ filter: 'tee', matchingItemCount: 3 }),
    "TEE-attested variants aren't scored separately on Artificial Analysis, so they aren't plotted here. View all 3 matching models in the price list.",
  );
  assert.equal(
    frontierEmptyStateCopy({ filter: 'image', matchingItemCount: 1 }),
    "Image models aren't scored on the Artificial Analysis text intelligence index. View the image model in the price list.",
  );
  assert.equal(
    frontierEmptyStateCopy({ filter: 'image', matchingItemCount: 2 }),
    "Image models aren't scored on the Artificial Analysis text intelligence index. View all 2 image models in the price list.",
  );
  assert.equal(
    frontierEmptyStateCopy({ filter: 'video', matchingItemCount: 1 }),
    "Video models aren't scored on the Artificial Analysis text intelligence index. View the video model in the price list.",
  );
  assert.equal(
    frontierEmptyStateCopy({ filter: 'video', matchingItemCount: 5 }),
    "Video models aren't scored on the Artificial Analysis text intelligence index. View all 5 video models in the price list.",
  );
  assert.equal(
    frontierEmptyStateCopy({ filter: 'free', matchingItemCount: 1 }),
    "Free-pool models aren't scored separately on Artificial Analysis, so they aren't plotted here. View the matching model in the price list.",
  );
  assert.equal(
    frontierEmptyStateCopy({ filter: 'free', matchingItemCount: 2 }),
    "Free-pool models aren't scored separately on Artificial Analysis, so they aren't plotted here. View all 2 matching models in the price list.",
  );
  assert.equal(
    frontierEmptyStateCopy({ filter: 'all', query: 'custom', matchingItemCount: 1 }),
    "The matching model doesn't have an Artificial Analysis score yet. View it in the price list.",
  );
  assert.equal(
    frontierEmptyStateCopy({ filter: 'vision', matchingItemCount: 3 }),
    'None of the 3 matching models have an Artificial Analysis score yet. View them in the price list.',
  );
  assert.equal(
    frontierEmptyStateCopy({ filter: 'all', query: 'zzzz', matchingItemCount: 0 }),
    'No models match that search.',
  );
  assert.equal(
    frontierEmptyStateCopy({ filter: 'all', query: '', matchingItemCount: 0 }),
    'No calibrated models match the current search or filter.',
  );
  assert.doesNotMatch(
    frontierEmptyStateCopy({ filter: 'uncensored', matchingItemCount: 4 }),
    /—/,
  );
});

test('mountFrontierPanel renders filter-specific empty state and preserves filter across telemetry updates', (t) => {
  const hadDocument = 'document' in globalThis;
  if (!hadDocument) {
    globalThis.document = { activeElement: null };
    t.after(() => { delete globalThis.document; });
  }
  const nodes = new Map();
  const container = {
    innerHTML: '',
    addEventListener: () => {},
    removeEventListener: () => {},
    querySelectorAll: () => [],
    querySelector: (sel) => {
      if (!nodes.has(sel)) nodes.set(sel, { innerHTML: '', textContent: '', contains: () => false, querySelectorAll: () => [] });
      return nodes.get(sel);
    },
  };
  const panel = mountFrontierPanel(container);
  panel.update({
    filter: 'uncensored',
    query: '',
    items: [
      { id: 'glm-5.3-flash-uncensored', name: 'GLM 5.3 Flash Uncensored', modality: 'text', inRate: 0.2, outRate: 0.8 },
      { id: 'qwen4-35b-a3b-uncensored', name: 'Qwen 4 35B Uncensored', modality: 'text', inRate: 0.1, outRate: 0.4 },
    ],
  });
  const canvasHtml = () => container.querySelector('[data-fr-canvas]').innerHTML;
  assert.match(canvasHtml(), /Uncensored models aren&#39;t scored on Artificial Analysis, so they aren&#39;t plotted here\. View all 2 matching models in the price list\./);
  assert.match(canvasHtml(), /data-fr-reset/);
  assert.match(canvasHtml(), /data-fr-show-table/);

  panel.update({ telemetry: { models: {} } });
  assert.match(canvasHtml(), /Uncensored models aren&#39;t scored on Artificial Analysis/);
  assert.match(canvasHtml(), /View all 2 matching models in the price list\./);
});

test('#pricing-table clears the floating navbar and prevents margin collapse', () => {
  const css = read('src/styles.css');
  const pricingRule = css.match(/(?:^|\n)#pricing-table\s*\{([^}]*)\}/)?.[1] || '';
  const bannerPricingRule = css.match(/body\.has-news-banner\s+#pricing-table\s*\{([^}]*)\}/)?.[1] || '';
  const controlsRule = css.match(/(?:^|\n)\.models-controls\s*\{([^}]*)\}/)?.[1] || '';
  const emptyPRule = css.match(/(?:^|\n)\.fr-empty p\s*\{([^}]*)\}/)?.[1] || '';
  const consoleEmptyPRule = read('console/console.css').match(/(?:^|\n)\.fr-empty p\s*\{([^}]*)\}/)?.[1] || '';

  const baseMargin = Number(pricingRule.match(/scroll-margin-top:\s*(\d+)px/)?.[1]);
  const bannerMargin = Number(bannerPricingRule.match(/scroll-margin-top:\s*(\d+)px/)?.[1]);
  assert.ok(baseMargin >= 96, `expected #pricing-table scroll-margin-top >= 96px, got ${baseMargin}`);
  assert.ok(bannerMargin >= 134, `expected body.has-news-banner #pricing-table scroll-margin-top >= 134px, got ${bannerMargin}`);
  assert.match(pricingRule, /margin-top:\s*44px/);
  assert.doesNotMatch(controlsRule, /margin-top:\s*44px/);
  assert.match(controlsRule, /position:\s*relative/);
  assert.match(controlsRule, /z-index:\s*1\b/);
  assert.match(emptyPRule, /max-width:\s*56ch/);
  assert.match(emptyPRule, /margin:\s*0 auto 14px/);
  assert.match(emptyPRule, /line-height:\s*1\.55/);
  assert.match(consoleEmptyPRule, /max-width:\s*56ch/);
  assert.match(read('src/models-live.mjs'), /scrollIntoView\(\{\s*block:\s*'start'\s*\}\)/);
});
