import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { rewriteDocsLocalOrigin } from '../scripts/build-docs.mjs';
import { buildModelFaqs, renderLlmsFullTxt, renderModelMarkdown } from '../scripts/build-seo-models.mjs';
import { buildSitemapSets, renderUrlset, writeSitemaps } from '../scripts/build-sitemaps.mjs';
import { compileSeoPages } from '../scripts/build-seo.mjs';
import {
  DEFAULT_PRIORITY_PATHS,
  INDEXNOW_KEY_FILE,
  buildIndexNowPayload,
  readCheckedInIndexNowKey,
} from '../scripts/submit-indexnow.mjs';
import { loadLiveData } from '../scripts/prerender-live.mjs';
import { buildPricingCatalog } from '../src/models-data.mjs';
import { UNLIMITED_PLAN } from '../src/plans-data.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { formatPricingIndexPayload } = require('../api/pricing-index.js');
const { formatModelHealthPayload } = require('../api/model-health.js');

test('rewriteDocsLocalOrigin eliminates https://local. canonicals without matching other domains', () => {
  const sampleHtml = [
    '<link data-mint-head rel="canonical" href="https://local./docs/guides/sillytavern">',
    '<meta property="og:url" content="https://local.:3000/docs/guides/sillytavern">',
    '<a href="https://local.?tab=api">Query host</a>',
    '<script>{"url":"https:\\/\\/local.\\/docs\\/guides\\/sillytavern"}</script>',
    '<a href="https://local.example.com/keep">Other host</a>',
  ].join('\n');
  const rewritten = rewriteDocsLocalOrigin(sampleHtml);
  assert.match(rewritten, /href="https:\/\/malibu\.tech\/docs\/guides\/sillytavern"/);
  assert.match(rewritten, /content="https:\/\/malibu\.tech\/docs\/guides\/sillytavern"/);
  assert.match(rewritten, /href="https:\/\/malibu\.tech\?tab=api"/);
  assert.match(rewritten, /https:\\\/\\\/malibu\.tech\\\/docs\\\/guides\\\/sillytavern/);
  assert.match(rewritten, /https:\/\/local\.example\.com\/keep/);
});

test('pricing-index and model-health reconcile active_models_count and total_models_count', () => {
  const catalog = [
    { id: 'glm-5.3-flash-uncensored', name: 'GLM 5.3 Flash Uncensored', kind: 'uncensored', source: 'apple_silicon', status: 'live', tee: false, price: { prompt: '$0.10', completion: '$0.30' } },
    { id: 'deepseek-v4.1-flash-1214-uncensored-tee', name: 'DeepSeek V4.1 TEE', kind: 'uncensored', source: 'router', status: 'live', tee: true, price: { prompt: '$0.29', completion: '$1.19' } },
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

test('model FAQs omit Stripe card top-up and llms-full.txt states indexed and active route counts', () => {
  const sampleModels = [
    {
      id: 'deepseek-v4.1-flash-1214-uncensored-tee',
      slug: 'deepseek-v4.1-flash-1214-uncensored-tee',
      canonicalUrl: 'https://malibu.tech/models/deepseek-v4.1-flash-1214-uncensored-tee/',
      name: 'DeepSeek V4.1 Flash 1214 Uncensored TEE',
      kind: 'uncensored',
      source: 'router',
      status: 'live',
      tee: true,
      noindex: false,
      price: { prompt: '$0.29', completion: '$1.19', cached: '$0.082' },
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
    {
      id: 'live-noindex-model',
      slug: 'live-noindex-model',
      canonicalUrl: 'https://malibu.tech/models/live-noindex-model/',
      name: 'Live Noindex Model',
      kind: 'stock',
      source: 'router',
      status: 'live',
      tee: false,
      noindex: true,
      price: { prompt: '$0.10', completion: '$0.20' },
    },
    {
      id: 'gpt-image-2',
      slug: 'gpt-image-2',
      canonicalUrl: 'https://malibu.tech/models/gpt-image-2/',
      name: 'GPT Image 2',
      kind: 'stock',
      source: 'router',
      status: 'live',
      tee: false,
      noindex: false,
      mediaStudio: true,
      modality: 'image',
      mediaPrice: { minUsd: 0.02, unit: 'image' },
      mediaCaps: { sizes: ['1024x1024'], qualities: ['low', 'medium', 'high'] },
    },
  ];

  const faqs = buildModelFaqs(sampleModels[0]);
  const serialized = JSON.stringify(faqs);
  assert.doesNotMatch(serialized, /Stripe card top-up/i);

  const llms = renderLlmsFullTxt(sampleModels, '2026-12-13T00:00:00.000Z');
  assert.match(llms, /2 indexed model pages \(3 active routes\) out of 4 total listed SKUs/);
  assert.match(llms, /## Malibu Unlimited Plan/);
  assert.match(llms, /## Privacy, TEE & Verification/);
  assert.match(llms, /## Comparisons/);
  assert.match(llms, /Cached \/ 1M/);
  assert.match(llms, /\$0\.082/);
  assert.ok(llms.includes('https://malibu.tech/models/deepseek-v4.1-flash-1214-uncensored-tee.md'));
  assert.ok(llms.includes('https://malibu.tech/models/gpt-image-2.md'));
  assert.ok(!llms.includes('offline-model.md'));
  assert.ok(!llms.includes('live-noindex-model.md'));
  assert.doesNotMatch(llms, /lifetime commission/i);
  assert.doesNotMatch(llms, /earn 90%/i);

  assert.ok(typeof UNLIMITED_PLAN.name === 'string' && UNLIMITED_PLAN.name.length > 0);
  assert.ok(typeof UNLIMITED_PLAN.summary === 'string' && UNLIMITED_PLAN.summary.length > 0);
  assert.ok(llms.includes(UNLIMITED_PLAN.name) && llms.includes(UNLIMITED_PLAN.summary));
  assert.ok(!llms.includes('undefined'));

  const md = renderModelMarkdown(sampleModels[0], '2026-12-13T00:00:00.000Z');
  assert.ok(md.includes('# DeepSeek V4.1 Flash 1214 Uncensored TEE'));
  assert.ok(md.includes('deepseek-v4.1-flash-1214-uncensored-tee'));

  const mediaMd = renderModelMarkdown(sampleModels[3], '2026-12-13T00:00:00.000Z');
  assert.ok(mediaMd.includes('# GPT Image 2'));
  assert.ok(mediaMd.includes('gpt-image-2'));
  assert.ok(!mediaMd.includes('undefined'));

  // Every internal malibu.tech URL in the llms-full.txt header sections must resolve to a repo source file.
  const headerPart = llms.split('## Active Models')[0];
  const skipExact = new Set([
    '/blog/feed.xml',
    '/sitemap.xml',
    '/pricing-index.json',
    '/pricing-index.csv',
    '/model-health.json',
    '/openapi.json',
    '/llms.txt',
    '/llms-full.txt',
  ]);
  const urls = [...new Set([...headerPart.matchAll(/https:\/\/malibu\.tech(\/[^\s)\],`>]*)/g)].map((m) => m[1].replace(/[.,;:]+$/, '')))];
  assert.ok(urls.length >= 15, `expected >= 15 internal header URLs, got ${urls.length}`);
  for (const path of urls) {
    if (skipExact.has(path)) continue;
    if (/^\/models\/[^/]+\.md$/.test(path) || /^\/models\/[^/]+\/$/.test(path)) continue;
    const trimmed = path.replace(/^\/+|\/+$/g, '');
    let ok = false;
    if (!trimmed) {
      ok = existsSync(join(ROOT, 'index.html'));
    } else if (trimmed === 'docs') {
      ok = existsSync(join(ROOT, 'docs', 'index.mdx')) || existsSync(join(ROOT, 'docs', 'docs.json'));
    } else if (trimmed.startsWith('docs/')) {
      const sub = trimmed.slice('docs/'.length);
      ok = existsSync(join(ROOT, 'docs', `${sub}.mdx`)) || existsSync(join(ROOT, 'docs', sub, 'index.mdx'));
    } else if (trimmed === 'uncensored') {
      ok = existsSync(join(ROOT, 'content', 'uncensored', 'index.md'));
    } else if (trimmed.startsWith('uncensored/')) {
      const slug = trimmed.slice('uncensored/'.length);
      ok = existsSync(join(ROOT, 'content', 'uncensored', `${slug}.md`));
    } else {
      ok = existsSync(join(ROOT, trimmed, 'index.html')) || existsSync(join(ROOT, 'public', trimmed));
    }
    assert.ok(ok, `llms-full.txt header URL https://malibu.tech${path} does not resolve to a repo source file`);
  }
});

test('buildSitemapSets emits real per-page <lastmod> where available and IndexNow helper aligns with key file', () => {
  const renderedOne = renderUrlset([{ loc: 'https://malibu.tech/models/foo/', lastmod: '2026-12-13' }]);
  assert.match(renderedOne, /<lastmod>2026-12-13<\/lastmod>/);

  const tmpDist = mkdtempSync(join(tmpdir(), 'malibu-sitemaps-'));
  try {
    mkdirSync(join(tmpDist, 'models', 'glm-5.3-flash-uncensored'), { recursive: true });
    writeFileSync(join(tmpDist, 'models', 'glm-5.3-flash-uncensored', 'index.html'), '<html></html>');
    mkdirSync(join(tmpDist, 'vs', 'openrouter'), { recursive: true });
    writeFileSync(
      join(tmpDist, 'vs', 'openrouter', 'index.html'),
      '<script type="application/ld+json">{"dateModified": "2026-12-13"}</script>',
    );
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

    const vsXml = readFileSync(join(tmpDist, 'sitemap-vs.xml'), 'utf8');
    assert.match(vsXml, /<lastmod>2026-12-13<\/lastmod>/);
    const uncensoredXml = readFileSync(join(tmpDist, 'sitemap-uncensored.xml'), 'utf8');
    assert.match(uncensoredXml, /<lastmod>2026-12-13<\/lastmod>/);
    const coreXml = readFileSync(join(tmpDist, 'sitemap-core.xml'), 'utf8');
    assert.doesNotMatch(coreXml, /<lastmod>/);
  } finally {
    rmSync(tmpDist, { recursive: true, force: true });
  }

  const publicKey = readCheckedInIndexNowKey(ROOT);
  assert.equal(`${publicKey}.txt`, INDEXNOW_KEY_FILE);
  assert.match(publicKey, /^[a-zA-Z0-9-]{8,128}$/);
  const payload = buildIndexNowPayload(DEFAULT_PRIORITY_PATHS, { key: publicKey, keyFile: INDEXNOW_KEY_FILE });
  assert.equal(payload.host, 'malibu.tech');
  assert.equal(payload.keyLocation, `https://malibu.tech/${INDEXNOW_KEY_FILE}`);
  assert.ok(payload.urlList.includes('https://malibu.tech/uncensored/sillytavern-janitor-ai-uncensored-models/'));

  const affCss = readFileSync(join(ROOT, 'src', 'affiliate.css'), 'utf8');
  assert.match(affCss, /html:has\(#seo-kit\) \.community-dock/);
});

test('sillytavern-janitor-ai guide links resolve against real docs pages and snapshot catalog SKUs', async () => {
  const docsJson = readFileSync(join(ROOT, 'docs', 'docs.json'), 'utf8');
  assert.match(docsJson, /"guides\/sillytavern"/);
  assert.match(docsJson, /"guides\/janitor-ai"/);
  const stGuide = readFileSync(join(ROOT, 'docs', 'guides', 'sillytavern.mdx'), 'utf8');
  const jaGuide = readFileSync(join(ROOT, 'docs', 'guides', 'janitor-ai.mdx'), 'utf8');
  assert.match(stGuide, /Custom \(OpenAI-compatible\)/);
  assert.match(jaGuide, /Custom Proxy \/ Other OpenAI API/);

  // Offline, so an API outage or a catalog change cannot fail this test. The
  // snapshot has no /v1/models feed, so the context lengths come from here.
  const liveData = await loadLiveData({ offline: true });
  liveData.liveModels = {
    data: [
      { id: 'glm-5.3-flash-uncensored', context_length: 200000 },
      { id: 'deepseek-v4.1-flash-uncensored', context_length: 1000000 },
      { id: 'qwen-4-35b-uncensored', context_length: 1000000 },
      { id: 'deepseek-v4.1-flash-1214-uncensored-tee', context_length: 1000000 },
    ],
  };
  const catalog = buildPricingCatalog(liveData);
  const byId = new Map(catalog.map((m) => [m.id, m]));
  assert.ok(byId.get('glm-5.3-flash-uncensored')?.price?.cached);
  assert.ok((byId.get('glm-5.3-flash-uncensored')?.liveCaps?.contextLength || 0) >= 200000);
  assert.ok((byId.get('deepseek-v4.1-flash-uncensored')?.liveCaps?.contextLength || 0) >= 1000000);
  assert.ok(byId.get('deepseek-v4.1-flash-uncensored')?.price?.cached);
  assert.ok((byId.get('qwen-4-35b-uncensored')?.liveCaps?.contextLength || 0) >= 1000000);
  assert.ok(byId.get('qwen-4-35b-uncensored')?.price?.cached);
  assert.ok(byId.get('deepseek-v4.1-flash-1214-uncensored-tee')?.tee);
  assert.ok((byId.get('deepseek-v4.1-flash-1214-uncensored-tee')?.liveCaps?.contextLength || 0) >= 1000000);
  assert.ok(byId.get('deepseek-v4.1-flash-1214-uncensored-tee')?.price?.cached);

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
