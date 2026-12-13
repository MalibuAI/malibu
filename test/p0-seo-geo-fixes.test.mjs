import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { rewriteDocsLocalOrigin } from '../scripts/build-docs.mjs';
import { buildModelFaqs, renderLlmsFullTxt } from '../scripts/build-seo-models.mjs';
import { buildSitemapSets, renderUrlset, writeSitemaps } from '../scripts/build-sitemaps.mjs';
import { compileSeoPages } from '../scripts/build-seo.mjs';
import { loadLiveData } from '../scripts/prerender-live.mjs';
import { buildPricingCatalog } from '../src/models-data.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { formatPricingIndexPayload } = require('../api/pricing-index.js');
const { formatModelHealthPayload } = require('../api/model-health.js');

test('rewriteDocsLocalOrigin eliminates https://local. canonicals and escaped origins', () => {
  const sampleHtml = [
    '<link data-mint-head rel="canonical" href="https://local./docs/guides/sillytavern">',
    '<meta property="og:url" content="https://local./docs/guides/sillytavern">',
    '<script>{"url":"https:\\/\\/local.\\/docs\\/guides\\/sillytavern"}</script>',
  ].join('\n');
  const rewritten = rewriteDocsLocalOrigin(sampleHtml);
  assert.doesNotMatch(rewritten, /local\./i);
  assert.match(rewritten, /href="https:\/\/malibu\.tech\/docs\/guides\/sillytavern"/);
  assert.match(rewritten, /content="https:\/\/malibu\.tech\/docs\/guides\/sillytavern"/);
  assert.match(rewritten, /https:\\\/\\\/malibu\.tech\\\/docs\\\/guides\\\/sillytavern/);
});

test('pricing-index and model-health reconcile active_models_count and total_models_count', () => {
  const catalog = [
    { id: 'glm-5.3-flash-uncensored', name: 'GLM 5.3 Flash Uncensored', kind: 'uncensored', source: 'apple_silicon', status: 'live', tee: false, price: { prompt: '$0.10', completion: '$0.30' } },
    { id: 'deepseek-v4.1-flash-uncensored-tee', name: 'DeepSeek V4.1 TEE', kind: 'uncensored', source: 'router', status: 'live', tee: true, price: { prompt: '$0.29', completion: '$1.19' } },
    { id: 'archived-sku', name: 'Archived SKU', kind: 'stock', source: 'apple_silicon', status: 'off', tee: false, price: { prompt: '$0.10', completion: '$0.20' } },
  ];
  const slugFn = (id) => id;

  const pi = formatPricingIndexPayload({ catalog, plans: [], modelPageSlug: slugFn });
  assert.equal(pi.active_models_count, 2);
  assert.equal(pi.total_models_count, 3);
  assert.equal(pi.models.length, 3);

  const mh = formatModelHealthPayload({ catalog, modelPageSlug: slugFn });
  assert.equal(mh.active_models_count, 2);
  assert.equal(mh.total_models_count, 3);
  assert.equal(mh.models.length, 3);
});

test('model FAQs omit Stripe card top-up and llms-full.txt states active vs total model counts', () => {
  const sampleModels = [
    {
      id: 'deepseek-v4.1-flash-uncensored-tee',
      slug: 'deepseek-v4.1-flash-uncensored-tee',
      canonicalUrl: 'https://malibu.tech/models/deepseek-v4.1-flash-uncensored-tee/',
      name: 'DeepSeek V4.1 Flash Uncensored TEE',
      kind: 'uncensored',
      source: 'router',
      status: 'live',
      tee: true,
      noindex: false,
      price: { prompt: '$0.29', completion: '$1.19' },
    },
    {
      id: 'offline-model',
      slug: 'offline-model',
      canonicalUrl: 'https://malibu.tech/models/offline-model/',
      name: 'Offline Model',
      kind: 'stock',
      source: 'apple_silicon',
      status: 'off',
      tee: false,
      noindex: true,
      price: { prompt: '$0.10', completion: '$0.20' },
    },
  ];

  const faqs = buildModelFaqs(sampleModels[0]);
  const serialized = JSON.stringify(faqs);
  assert.doesNotMatch(serialized, /Stripe card top-up/i);

  const llms = renderLlmsFullTxt(sampleModels, '2026-12-13T00:00:00.000Z');
  assert.match(llms, /1 indexed model pages \(1 active routes\) out of 2 total listed SKUs/);
});

test('buildSitemapSets emits <lastmod> across all 6 child sitemaps and includes IndexNow key file', () => {
  const renderedOne = renderUrlset([{ loc: 'https://malibu.tech/models/foo/', lastmod: '2026-12-13' }]);
  assert.match(renderedOne, /<lastmod>2026-12-13<\/lastmod>/);

  const tmpDist = mkdtempSync(join(tmpdir(), 'malibu-sitemaps-'));
  try {
    mkdirSync(join(tmpDist, 'models', 'glm-5.3-flash-uncensored'), { recursive: true });
    writeFileSync(join(tmpDist, 'models', 'glm-5.3-flash-uncensored', 'index.html'), '<html></html>');
    mkdirSync(join(tmpDist, 'vs', 'openrouter'), { recursive: true });
    writeFileSync(join(tmpDist, 'vs', 'openrouter', 'index.html'), '<html></html>');
    mkdirSync(join(tmpDist, 'blog', 'sample-post'), { recursive: true });
    writeFileSync(join(tmpDist, 'blog', 'sample-post', 'index.html'), '<html></html>');
    mkdirSync(join(tmpDist, 'uncensored', 'sillytavern-janitor-ai-uncensored-models'), { recursive: true });
    writeFileSync(join(tmpDist, 'uncensored', 'index.html'), '<html></html>');
    writeFileSync(join(tmpDist, 'uncensored', 'sillytavern-janitor-ai-uncensored-models', 'index.html'), '<html></html>');
    mkdirSync(join(tmpDist, 'docs', 'guides', 'sillytavern'), { recursive: true });
    writeFileSync(join(tmpDist, 'docs', 'guides', 'sillytavern', 'index.html'), '<html></html>');

    const { sets } = writeSitemaps({
      distDir: tmpDist,
      postsDir: join(ROOT, 'blog', 'posts'),
      contentDir: join(ROOT, 'content'),
    });
    assert.equal(Object.keys(sets).length, 6);
    for (const filename of [
      'sitemap-core.xml',
      'sitemap-models.xml',
      'sitemap-vs.xml',
      'sitemap-blog.xml',
      'sitemap-uncensored.xml',
      'sitemap-docs.xml',
    ]) {
      const xml = readFileSync(join(tmpDist, filename), 'utf8');
      const locs = (xml.match(/<loc>/g) || []).length;
      const lastmods = (xml.match(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/g) || []).length;
      assert.ok(locs > 0, `${filename} must contain URLs`);
      assert.equal(lastmods, locs, `${filename} must emit <lastmod> for every <loc>`);
    }
  } finally {
    rmSync(tmpDist, { recursive: true, force: true });
  }

  const keyPath = join(ROOT, 'public', 'malibu-indexnow-9f4c2a8e7b1d6c3a.txt');
  assert.equal(readFileSync(keyPath, 'utf8').trim(), 'malibu-indexnow-9f4c2a8e7b1d6c3a');

  const affCss = readFileSync(join(ROOT, 'src', 'affiliate.css'), 'utf8');
  assert.match(affCss, /html:has\(#seo-kit\) \.community-dock/);
});

test('sillytavern-janitor-ai guide links resolve against real docs pages and live catalog SKUs', async () => {
  const docsJson = readFileSync(join(ROOT, 'docs', 'docs.json'), 'utf8');
  assert.match(docsJson, /"guides\/sillytavern"/);
  assert.match(docsJson, /"guides\/janitor-ai"/);
  assert.doesNotThrow(() => readFileSync(join(ROOT, 'docs', 'guides', 'sillytavern.mdx'), 'utf8'));
  assert.doesNotThrow(() => readFileSync(join(ROOT, 'docs', 'guides', 'janitor-ai.mdx'), 'utf8'));

  const liveData = await loadLiveData({ allowNetwork: false });
  const catalog = buildPricingCatalog(liveData);
  const byId = new Map(catalog.map((m) => [m.id, m]));
  assert.ok(byId.get('glm-5.3-flash-uncensored')?.price?.cached);
  assert.ok((byId.get('deepseek-v4.1-flash-uncensored')?.liveCaps?.contextLength || 0) >= 1000000);
  assert.ok(byId.get('deepseek-v4.1-flash-uncensored')?.price?.cached);
  assert.ok((byId.get('qwen-4-35b-uncensored')?.liveCaps?.contextLength || 0) >= 1000000);
  assert.ok(byId.get('qwen-4-35b-uncensored')?.price?.cached);
  assert.ok(byId.get('deepseek-v4.1-flash-uncensored-tee')?.tee);

  const shellHtml = readFileSync(join(ROOT, 'uncensored', 'shell', 'index.html'), 'utf8');
  const tmpDist = mkdtempSync(join(tmpdir(), 'malibu-guide-links-'));
  try {
    mkdirSync(tmpDist, { recursive: true });
    const compiled = compileSeoPages({
      rootDir: ROOT,
      distDir: tmpDist,
      catalog,
      shellHtml,
      validateModelLinks: true,
    });
    assert.ok(compiled.includes('/uncensored/sillytavern-janitor-ai-uncensored-models/'));
  } finally {
    rmSync(tmpDist, { recursive: true, force: true });
  }
});
