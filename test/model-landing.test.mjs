import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { computeTokenMix, formatMixUsd, mixCost, normalizeMix, TOKEN_MIX_RANGES } from '../src/token-mix.mjs';
import { MODEL_LANDING_PAGES } from '../src/model-landing-data.mjs';
import {
  buildTokenMixData,
  compileModelLandingPages,
  landingSnippetTabs,
  renderModelLandingHtml,
  renderTokenMixHtml,
} from '../scripts/build-model-landing.mjs';
import { writeSitemaps } from '../scripts/build-sitemaps.mjs';
import { initTokenMix } from '../src/model-landing.mjs';

const ROOT = process.cwd();

const SHELL = `<!doctype html><html><head>
<meta name="robots" content="noindex, follow" />
<meta name="description" content="shell" />
<title>Shell</title>
<!--seo:meta-->
</head><body><main><!--seo:content--></main></body></html>`;

function entry(id, { prompt, completion, cached, member = false, tee = false, source = 'router', status = 'live', name } = {}) {
  const payg = { prompt, completion, cached };
  return {
    id,
    name: name || id,
    kind: 'uncensored',
    tee,
    source,
    status,
    modality: 'text',
    maxContextTokens: 1_048_576,
    liveCaps: { contextLength: 1_048_576, tools: true, vision: false, reasoning: true, supportedReasoningEfforts: ['none', 'low', 'high'], responseFormat: true },
    price: member
      ? { prompt: '$0.01', completion: '$0.02', cached: '$0.001', memberTiersLive: true, memberDiscountBps: 1200, memberTier: 'max', payg }
      : { ...payg, memberTiersLive: true },
  };
}

const CATALOG = [
  entry('deepseek-v4.1-flash-1214-uncensored', { prompt: '$0.14', completion: '$0.48', cached: '$0.024', member: true }),
  entry('deepseek-v4.1-flash-1214-uncensored-fast', { prompt: '$0.59', completion: '$2.35', cached: '$0.06' }),
  entry('deepseek-v4.1-flash-1214-uncensored-tee', { prompt: '$0.58', completion: '$1.79', cached: '$0.082', tee: true }),
  entry('glm-5.3-flash-uncensored', { prompt: '$0.096', completion: '$0.32', cached: '$0.024', source: 'apple_silicon' }),
  entry('kimi-k3.1-pro-uncensored', { prompt: '$1.74', completion: '$3.48', cached: '$0.22' }),
];

test('mixCost prices uncached, cached and output tokens per 1M, and falls back to the input rate without a cached rate', () => {
  const mix = { input: 20, cached: 80, output: 8 };
  assert.equal(Number(mixCost({ in: 0.14, cached: 0.024, out: 0.48 }, mix).toFixed(4)), 8.56);
  assert.equal(mixCost({ in: 3, cached: null, out: 12 }, mix), 20 * 3 + 80 * 3 + 8 * 12);
  assert.equal(mixCost({ in: null, out: 1 }, mix), null);
});

test('normalizeMix clamps to the slider ranges and drops bad values', () => {
  assert.deepEqual(normalizeMix({ input: -5, cached: 'x', output: 1e9 }), { input: 0, cached: 0, output: TOKEN_MIX_RANGES.output.max });
});

test('formatMixUsd keeps small and large totals readable', () => {
  assert.equal(formatMixUsd(0), '$0');
  assert.equal(formatMixUsd(0.0123), '$0.012');
  assert.equal(formatMixUsd(8.556), '$8.56');
  assert.equal(formatMixUsd(1234.4), '$1,234');
  assert.equal(formatMixUsd(NaN), '—');
});

test('buildTokenMixData reads live PAYG rates (not the member display price) and marks covered models', () => {
  const data = buildTokenMixData({ catalog: CATALOG, modelIds: ['deepseek-v4.1-flash-1214-uncensored', 'missing-model', 'kimi-k3.1-pro-uncensored'] });
  assert.deepEqual(data.models.map((m) => m.id), ['deepseek-v4.1-flash-1214-uncensored', 'kimi-k3.1-pro-uncensored']);
  assert.deepEqual(data.models[0].payg, { in: 0.14, cached: 0.024, out: 0.48 });
  assert.equal(data.models[0].covered, true);
  assert.equal(data.models[1].covered, false);
  assert.ok(data.tiers.length >= 4);
  assert.equal(data.unlimited.priceUsd, 29);
});

test('computeTokenMix shows tier rows only for covered models and the benchmark saving', () => {
  const data = buildTokenMixData({
    catalog: CATALOG,
    modelIds: ['deepseek-v4.1-flash-1214-uncensored', 'kimi-k3.1-pro-uncensored'],
    referenceBenchmarks: [{ id: 'deepseek-v4.1-flash', note: 'stock model' }],
  });
  const mix = { input: 20, cached: 80, output: 8 };
  const covered = computeTokenMix(data, 'deepseek-v4.1-flash-1214-uncensored', mix);
  const kinds = covered.rows.map((r) => r.kind);
  assert.equal(kinds[0], 'payg');
  assert.equal(kinds.filter((k) => k === 'tier').length, data.tiers.length);
  const max = covered.rows.find((r) => r.id === 'max');
  assert.equal(Number(max.cost.toFixed(4)), Number((8.56 * 0.88).toFixed(4)));
  const bench = covered.rows.find((r) => r.kind === 'bench');
  assert.equal(Number(bench.cost.toFixed(2)), 16.08);
  assert.equal(bench.savingPct, Math.round((1 - 8.56 / 16.08) * 100));
  assert.equal(covered.rows.at(-1).kind, 'unlimited');

  const kimi = computeTokenMix(data, 'kimi-k3.1-pro-uncensored', mix);
  assert.equal(kimi.rows.some((r) => r.kind === 'tier'), false);

  // A price list without a cache price gets a row but no saving claim while cached tokens are in the mix.
  const noCache = { models: [{ id: 'm', name: 'm', payg: { in: 1, cached: 0.1, out: 2 }, covered: false, benchmarks: [{ label: 'Market PAYG', in: 3, cached: null, out: 12 }] }], tiers: [] };
  assert.equal(computeTokenMix(noCache, 'm', mix).rows.find((r) => r.kind === 'bench').savingPct, 0);
  assert.ok(computeTokenMix(noCache, 'm', { input: 10, cached: 0, output: 1 }).rows.find((r) => r.kind === 'bench').savingPct > 0);
});

test('landing page copy carries no token rates; prices only come from the catalog', () => {
  const src = readFileSync(join(ROOT, 'src', 'model-landing-data.mjs'), 'utf8');
  assert.doesNotMatch(src, /\$\d/, 'src/model-landing-data.mjs must not hardcode dollar amounts');
  const html = renderModelLandingHtml({ shellHtml: SHELL, page: MODEL_LANDING_PAGES[0], catalog: CATALOG, warn: null });
  assert.match(html, /\$0\.14/);
  const cheaper = CATALOG.map((m) => (m.id === 'deepseek-v4.1-flash-1214-uncensored'
    ? entry(m.id, { prompt: '$0.11', completion: '$0.40', cached: '$0.02', member: true })
    : m));
  const repriced = renderModelLandingHtml({ shellHtml: SHELL, page: MODEL_LANDING_PAGES[0], catalog: cheaper, warn: null });
  assert.match(repriced, /\$0\.11/);
  assert.doesNotMatch(repriced, />\$0\.14</);
});

test('a landing page renders ids, verify links, snippets, JSON-LD and stays indexable', () => {
  const page = MODEL_LANDING_PAGES.find((p) => p.slug === 'uncensored-deepseek');
  const warnings = [];
  const html = renderModelLandingHtml({ shellHtml: SHELL, page, catalog: CATALOG, warn: (m) => warnings.push(m) });
  assert.match(html, /<link rel="canonical" href="https:\/\/malibu\.tech\/uncensored-deepseek\/" \/>/);
  assert.doesNotMatch(html, /noindex/);
  assert.equal((html.match(/<h1[\s>]/g) || []).length, 1);
  for (const id of ['deepseek-v4.1-flash-1214-uncensored', 'deepseek-v4.1-flash-1214-uncensored-fast', 'deepseek-v4.1-flash-1214-uncensored-tee']) {
    assert.ok(html.includes(`<code>${id}</code>`), id);
    assert.ok(html.includes(`href="/verify/#${id}" data-ml-verify="${id}"`), `verify link for ${id}`);
  }
  assert.match(html, /EHBP required/);
  assert.match(html, /npx @malibu-ai\/sdk proxy/);
  assert.match(html, /"@type":"SoftwareApplication"/);
  assert.match(html, /"@type":"FAQPage"/);
  assert.match(html, /"@type":"BreadcrumbList"/);
  assert.match(html, /data-token-mix-data/);
  assert.match(html, /href="\/uncensored-glm\/"/);
  assert.match(html, /href="\/plans\/"/);
  // deepseek-v4.1-flash-uncensored is not in this catalog: warned and left off, never a broken row.
  assert.ok(warnings.some((w) => w.includes('deepseek-v4.1-flash-uncensored')));
  assert.doesNotMatch(html, /<code>deepseek-v4\.1-flash-uncensored<\/code>/);
});

test('snippets call the standard route over plain HTTPS and send -tee only through the local proxy', () => {
  const tabs = landingSnippetTabs('deepseek-v4.1-flash-1214-uncensored', { tee: 'deepseek-v4.1-flash-1214-uncensored-tee' });
  for (const t of tabs.filter((t) => t.id !== 'tee')) {
    assert.match(t.code, /api\.malibu\.tech\/v1/);
    assert.doesNotMatch(t.code, /-tee/);
  }
  const tee = tabs.find((t) => t.id === 'tee');
  assert.match(tee.code, /127\.0\.0\.1:8473\/v1/);
  assert.doesNotMatch(tee.code, /api\.malibu\.tech/);
});

test('free daily tokens are claimed only for a model on the Apple Silicon pool', () => {
  const glm = renderModelLandingHtml({ shellHtml: SHELL, page: MODEL_LANDING_PAGES.find((p) => p.slug === 'uncensored-glm'), catalog: CATALOG, warn: null });
  assert.match(glm, /Free 1M\/day/);
  const kimi = renderModelLandingHtml({ shellHtml: SHELL, page: MODEL_LANDING_PAGES.find((p) => p.slug === 'uncensored-kimi'), catalog: CATALOG, warn: null });
  assert.doesNotMatch(kimi, /Free 1M\/day/);
});

test('compiled landing pages land in dist and in sitemap-uncensored.xml', () => {
  const dist = mkdtempSync(join(tmpdir(), 'malibu-landing-'));
  try {
    const routes = compileModelLandingPages({ distDir: dist, catalog: CATALOG, shellHtml: SHELL, warn: null });
    assert.deepEqual(routes, MODEL_LANDING_PAGES.map((p) => `/${p.slug}/`));
    mkdirSync(join(dist, 'uncensored'), { recursive: true });
    writeFileSync(join(dist, 'uncensored', 'index.html'), '<html></html>');
    const { sets } = writeSitemaps({ distDir: dist, postsDir: null, contentDir: null });
    const locs = sets['sitemap-uncensored.xml'].map((e) => e.loc);
    for (const page of MODEL_LANDING_PAGES) assert.ok(locs.includes(`https://malibu.tech/${page.slug}/`), page.slug);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test('models, plans, the /uncensored/ hub and the old alias link into the landing pages', async () => {
  const models = readFileSync(join(ROOT, 'models', 'index.html'), 'utf8');
  const plans = readFileSync(join(ROOT, 'plans', 'index.html'), 'utf8');
  for (const page of MODEL_LANDING_PAGES) {
    assert.ok(models.includes(`href="/${page.slug}/"`), `/models/ links ${page.slug}`);
    assert.ok(plans.includes(`href="/${page.slug}/#token-mix"`), `/plans/ links ${page.slug}`);
  }
  const { renderHubTokenMixHtml } = await import('../scripts/build-seo.mjs');
  const hub = renderHubTokenMixHtml(CATALOG);
  assert.match(hub, /data-token-mix/);
  for (const page of MODEL_LANDING_PAGES) assert.ok(hub.includes(`href="/${page.slug}/"`));
  const vercel = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'));
  assert.ok(vercel.redirects.some((r) => r.source === '/abliterated-deepseek' && r.destination === '/uncensored-deepseek/'));
});

test('the calculator repaints its rows from the sliders', () => {
  const data = buildTokenMixData({ catalog: CATALOG, modelIds: ['deepseek-v4.1-flash-1214-uncensored', 'kimi-k3.1-pro-uncensored'] });
  assert.match(renderTokenMixHtml(data), /\$8\.56/);

  // Minimal DOM stand-in: enough for initTokenMix's queries and row building.
  const make = (tag) => ({
    tag, children: [], textContent: '', className: '', dataset: {}, listeners: {},
    append(...nodes) { for (const n of nodes) this.children.push(typeof n === 'string' ? { textContent: n } : n); },
    addEventListener(type, fn) { this.listeners[type] = fn; },
  });
  const doc = { createElement: make };
  const inputs = ['input', 'cached', 'output'].map((key) => Object.assign(make('input'), { dataset: { mixInput: key }, value: '0' }));
  const select = Object.assign(make('select'), { value: 'deepseek-v4.1-flash-1214-uncensored' });
  const outputs = Object.fromEntries(['input', 'cached', 'output'].map((k) => [k, make('output')]));
  const tbody = Object.assign(make('tbody'), { replaceChildren(...rows) { this.children = rows; } });
  const root = {
    dataset: {},
    querySelector(sel) {
      if (sel === '[data-token-mix-data]') return { textContent: JSON.stringify(data) };
      if (sel === '[data-mix-model]') return select;
      if (sel === '[data-mix-rows]') return tbody;
      const m = sel.match(/data-mix-output="(\w+)"/);
      return m ? outputs[m[1]] : null;
    },
    querySelectorAll(sel) { return sel === '[data-mix-input]' ? inputs : []; },
  };
  const paint = initTokenMix(root, { doc });
  assert.equal(typeof paint, 'function');
  inputs[0].value = '100';
  inputs[0].listeners.input();
  const costOf = (row) => row.children[1].textContent;
  assert.equal(costOf(tbody.children[0]), '$14.00');
  assert.equal(outputs.input.textContent, '100M');
  select.value = 'kimi-k3.1-pro-uncensored';
  select.listeners.change();
  assert.equal(costOf(tbody.children[0]), '$174');
  assert.equal(initTokenMix(root, { doc }), null, 'binds once');
});
