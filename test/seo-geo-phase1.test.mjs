import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import {
  renderLlmsFullTxt,
  renderModelMarkdown,
  renderModelPageHtml,
  selectSeoModels,
} from '../scripts/build-seo-models.mjs';
import { writeSitemaps } from '../scripts/build-sitemaps.mjs';
import { buildPricingCatalog, findCatalogItemBySlug, modelPageSlug } from '../src/models-data.mjs';
import { extractRequestedSlug } from '../src/model-detail.mjs';
import { WHOLESALE_TIERS } from '../src/plans-data.mjs';
import { DOCS_EXCLUDED_TERM } from '../scripts/sync-verified-catalog.mjs';

const require = createRequire(import.meta.url);
const {
  formatPricingIndexCsv,
  formatPricingIndexPayload,
  parseRequestedFormat,
} = require('../api/pricing-index.js');
const { formatModelHealthPayload } = require('../api/model-health.js');
const { loadCatalogInputs } = require('../api/_catalog.js');

const SAMPLE_CATALOG = [
  {
    id: 'default',
    name: 'Default',
    kind: 'stock',
    status: 'off',
    price: { prompt: '$0.01', completion: '$0.02' },
  },
  {
    id: 'cognitivecomputations/dolphin-mistral-24b-venice-edition',
    name: 'Dolphin Mistral 24B',
    kind: 'uncensored',
    status: 'live',
    price: { prompt: '$0.16', completion: '$0.72' },
  },
  {
    id: 'deepseek-v4.1-flash-uncensored',
    name: 'DeepSeek V4.1 Flash Uncensored',
    kind: 'uncensored',
    source: 'router',
    tee: false,
    status: 'live',
    maxContextTokens: 1048576,
    maxOutputTokens: 131072,
    tokens24h: 1200000,
    requests24h: 450,
    capabilities: ['reasoning', 'tools'],
    liveCaps: {
      contextLength: 1048576,
      maxOutputTokens: 131072,
      tools: true,
      reasoning: true,
      supportedReasoningEfforts: ['low', 'medium', 'high'],
      responseFormat: true,
    },
    price: { prompt: '$0.12', completion: '$0.48', cached: '$0.03' },
    summary: 'Uncensored DeepSeek V4.1 Flash for coding and direct instruction-following.',
  },
  {
    id: 'deepseek/deepseek-v4.1-flash-uncensored',
    name: 'Duplicate Vendor DeepSeek',
    kind: 'uncensored',
    source: 'router',
    status: 'live',
    price: { prompt: '$0.12', completion: '$0.48' },
  },
  {
    id: 'legacy-offline-model',
    name: 'Legacy Offline Model',
    kind: 'stock',
    source: 'router',
    status: 'off',
    price: { prompt: '$0.10', completion: '$0.20' },
  },
];

test('selectSeoModels excludes default, venice SKUs, duplicates, and flags off models as noindex', () => {
  const selected = selectSeoModels(SAMPLE_CATALOG);
  assert.deepEqual(
    selected.map((m) => ({ slug: m.slug, noindex: m.noindex })),
    [
      { slug: 'deepseek-v4.1-flash-uncensored', noindex: false },
      { slug: 'legacy-offline-model', noindex: true },
    ],
  );
});

test('renderModelPageHtml injects canonical, markdown alternate, escaped JSON-LD, prerender marker, and clean copy', () => {
  const shellHtml = readFileSync(join(process.cwd(), 'models', 'detail', 'index.html'), 'utf8');
  const models = selectSeoModels(SAMPLE_CATALOG);
  const liveItem = models[0];
  const offItem = models[1];

  const liveHtml = renderModelPageHtml(shellHtml, liveItem, models);
  assert.match(liveHtml, /<title>DeepSeek V4\.1 Flash Uncensored · Pricing, Context &amp; API · Malibu<\/title>/);
  assert.match(liveHtml, /<link rel="canonical" href="https:\/\/malibu\.tech\/models\/deepseek-v4\.1-flash-uncensored\/" \/>/);
  assert.match(liveHtml, /<link rel="alternate" type="text\/markdown" href="https:\/\/malibu\.tech\/models\/deepseek-v4\.1-flash-uncensored\.md" \/>/);
  assert.match(liveHtml, /data-model-detail-root data-prerendered="true"/);
  assert.match(liveHtml, /"@type": "FAQPage"/);
  // The Fast route is not a member-covered model, so it shows no member-rate table.
  assert.doesNotMatch(liveHtml, /Member Tier rates|Malibu Plans member rates/);
  const coveredItem = {
    ...liveItem,
    id: 'deepseek-v4.1-flash-1214-uncensored',
    slug: 'deepseek-v4.1-flash-1214-uncensored',
    serveId: 'deepseek-v4.1-flash-1214-uncensored',
    canonicalUrl: 'https://malibu.tech/models/deepseek-v4.1-flash-1214-uncensored/',
    markdownUrl: 'https://malibu.tech/models/deepseek-v4.1-flash-1214-uncensored.md',
    name: 'DeepSeek V4.1 Flash 1214 Uncensored',
    tee: false,
    price: { prompt: '$0.14', completion: '$0.48', cached: '$0.024' },
  };
  const coveredHtml = renderModelPageHtml(shellHtml, coveredItem, [coveredItem]);
  assert.match(coveredHtml, /Member Tier rates/);
  // Max Plan: 12% off $0.14 / $0.48.
  assert.match(coveredHtml, /Max \(\$149 in 30 days, 12% off\)<\/td><td class="pricing-cell-num">\$0\.123<\/td><td class="pricing-cell-num">\$0\.422</);
  assert.doesNotMatch(coveredHtml, /Tier [12]|\/ 30d\)/);
  assert.doesNotMatch(liveHtml, /<meta name="robots" content="noindex/);
  assert.doesNotMatch(liveHtml, /\u2014|Wholesale Pass|streamvc|MacProvider/i);

  const offHtml = renderModelPageHtml(shellHtml, offItem, models);
  assert.match(offHtml, /<meta name="robots" content="noindex, follow" \/>/);
  assert.doesNotMatch(offHtml, /type="text\/markdown"/);
  assert.throws(() => renderModelPageHtml('<html><body>broken shell</body></html>', liveItem, models), /post-condition failed/);

  // Stripping existing canonical/OG/Twitter tags prevents duplicate head tags if shell gains them.
  const shellWithExistingMeta = shellHtml.replace(
    '<title>',
    '<link rel="canonical" href="https://malibu.tech/old/" />\n  <meta property="og:title" content="Old" />\n  <meta property="og:url" content="https://malibu.tech/old/" />\n  <meta name="twitter:title" content="Old" />\n  <title>',
  );
  const dedupedHtml = renderModelPageHtml(shellWithExistingMeta, liveItem, models);
  assert.equal((dedupedHtml.match(/<link\s+rel="canonical"/gi) || []).length, 1);
  assert.equal((dedupedHtml.match(/<meta\s+property="og:title"/gi) || []).length, 1);
  assert.equal((dedupedHtml.match(/<meta\s+property="og:url"/gi) || []).length, 1);
  assert.equal((dedupedHtml.match(/<meta\s+name="twitter:title"/gi) || []).length, 1);

  const md = renderModelMarkdown({ ...liveItem, name: 'Test "Quoted" Model' }, '2026-12-13T00:00:00.000Z');
  assert.match(md, /^---\ntitle: "Test \\"Quoted\\" Model/);
  assert.match(md, /canonical: https:\/\/malibu\.tech\/models\/deepseek-v4\.1-flash-uncensored\//);
  assert.doesNotMatch(md, /\u2014|Wholesale Pass|streamvc/i);
});

test('renderLlmsFullTxt stays under 100 KB and excludes forbidden terms', () => {
  const snap = JSON.parse(readFileSync(join(process.cwd(), 'src', 'data', 'live-snapshot.json'), 'utf8'));
  const snapModels = selectSeoModels(buildPricingCatalog(snap));
  assert.ok(snapModels.length >= 15, 'snapshot catalog must have >= 15 models');
  const txt = renderLlmsFullTxt(selectSeoModels(SAMPLE_CATALOG), '2026-12-13T00:00:00.000Z');
  assert.ok(Buffer.byteLength(txt, 'utf8') < 100 * 1024);
  assert.match(txt, /https:\/\/malibu\.tech\/pricing-index\.json/);
  assert.match(txt, /https:\/\/malibu\.tech\/model-health\.json/);
  assert.match(txt, /deepseek-v4\.1-flash-uncensored/);
  assert.match(txt, /Starter.*Builder.*Pro.*Max/s);
  // The public comparison page may name the competitor; model entries may not.
  const withoutCompareLink = txt.replace('- [Malibu vs. Venice AI](https://malibu.tech/vs/venice/)', '');
  assert.doesNotMatch(withoutCompareLink, /Wholesale Pass|streamvc|\bvenice\b/i);

  // Verify line-safe UTF-8 byte truncation when catalog exceeds 100 KB
  const bigModels = Array.from({ length: 1200 }, (_, idx) => ({
    ...SAMPLE_CATALOG[2],
    id: `model-${idx}`,
    slug: `model-${idx}`,
    name: `Model ${idx} — Ω`,
    canonicalUrl: `https://malibu.tech/models/model-${idx}/`,
    markdownUrl: `https://malibu.tech/models/model-${idx}.md`,
    noindex: false,
  }));
  const truncatedTxt = renderLlmsFullTxt(bigModels, '2026-12-13T00:00:00.000Z');
  assert.ok(Buffer.byteLength(truncatedTxt, 'utf8') <= 100 * 1024);
  assert.match(truncatedTxt, /Catalog truncated to stay under 100 KB/);
  assert.match(truncatedTxt, /## Active Models \(\d+ of 1200\)/);
});

test('build-sitemaps writes sitemap index and excludes noindex models, refresh stubs, and draft blog posts', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'malibu-sitemaps-'));
  try {
    const distDir = join(tmp, 'dist');
    const postsDir = join(tmp, 'blog', 'posts');
    mkdirSync(join(distDir, 'models', 'detail'), { recursive: true });
    mkdirSync(join(distDir, 'models', 'live-model'), { recursive: true });
    mkdirSync(join(distDir, 'models', 'off-model'), { recursive: true });
    mkdirSync(join(distDir, 'vs', 'venice'), { recursive: true });
    mkdirSync(join(distDir, 'blog', 'post-one'), { recursive: true });
    mkdirSync(join(distDir, 'docs', 'getting-started', 'introduction'), { recursive: true });
    mkdirSync(join(distDir, 'docs', '_mintlify'), { recursive: true });
    mkdirSync(postsDir, { recursive: true });

    writeFileSync(join(distDir, 'models', 'detail', 'index.html'), '<html><meta name="robots" content="noindex, follow" /></html>');
    writeFileSync(join(distDir, 'models', 'live-model', 'index.html'), '<html><title>Live</title></html>');
    writeFileSync(join(distDir, 'models', 'off-model', 'index.html'), '<html><meta name="robots" content="noindex, follow" /></html>');
    writeFileSync(join(distDir, 'vs', 'venice', 'index.html'), '<html></html>');
    writeFileSync(join(distDir, 'blog', 'post-one', 'index.html'), '<html></html>');
    writeFileSync(join(distDir, 'docs', 'index.html'), '<html><meta http-equiv="refresh" content="0;url=/docs/getting-started/introduction" /></html>');
    writeFileSync(join(distDir, 'docs', 'getting-started', 'introduction', 'index.html'), '<html>Intro</html>');
    writeFileSync(join(distDir, 'docs', '_mintlify', 'index.html'), '<html>Internal</html>');
    writeFileSync(join(postsDir, 'post-one.md'), '---\ntitle: Post One\ndate: 2026-12-01\nupdated: 2026-12-10\n---\nBody\n');

    const { childUrls } = writeSitemaps({ distDir, postsDir });
    assert.ok(childUrls.includes('https://malibu.tech/sitemap-models.xml'));
    assert.ok(childUrls.includes('https://malibu.tech/sitemap-docs.xml'));

    const indexXml = readFileSync(join(distDir, 'sitemap.xml'), 'utf8');
    assert.match(indexXml, /<sitemapindex/);
    assert.match(indexXml, /sitemap-docs\.xml/);

    const modelsXml = readFileSync(join(distDir, 'sitemap-models.xml'), 'utf8');
    assert.match(modelsXml, /https:\/\/malibu\.tech\/models\/live-model\//);
    assert.doesNotMatch(modelsXml, /off-model|detail/);

    const docsXml = readFileSync(join(distDir, 'sitemap-docs.xml'), 'utf8');
    assert.match(docsXml, /https:\/\/malibu\.tech\/docs\/getting-started\/introduction<\/loc>/);
    assert.doesNotMatch(docsXml, /_mintlify|\/docs<\/loc>/);

    const blogXml = readFileSync(join(distDir, 'sitemap-blog.xml'), 'utf8');
    assert.match(blogXml, /<lastmod>2026-12-10<\/lastmod>/);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('api/pricing-index and api/model-health formatters emit valid JSON/CSV with excluded terms filtered and survive broken snapshots', async () => {
  const payload = formatPricingIndexPayload({
    catalog: SAMPLE_CATALOG,
    plans: WHOLESALE_TIERS,
    modelPageSlug,
    excludedRe: DOCS_EXCLUDED_TERM,
    generatedAt: '2026-12-13T00:00:00.000Z',
  });
  assert.equal(payload.models.length, 2);
  assert.equal(payload.models[0].input_usd_per_mtok, 0.12);
  assert.equal(payload.models[0].output_usd_per_mtok, 0.48);
  assert.deepEqual(payload.plans.map((p) => p.name), ['Starter Plan', 'Builder Plan', 'Pro Plan', 'Max Plan']);
  assert.equal(payload.plans[0].rate_tier, 'Tier 1 member rate');

  const noLabelPayload = formatPricingIndexPayload({
    catalog: SAMPLE_CATALOG,
    plans: [{ id: 'starter', name: 'Starter Plan', priceUsd: 9, creditsUsd: 9, rateTier: 't1' }],
    modelPageSlug,
  });
  assert.equal(noLabelPayload.plans[0].rate_tier, null);

  const csv = formatPricingIndexCsv(payload);
  assert.match(csv, /^id,slug,url,name,uncensored,tee,tier,status,input_usd_per_mtok/);
  assert.match(csv, /deepseek-v4\.1-flash-uncensored,deepseek-v4\.1-flash-uncensored,https:\/\/malibu\.tech\/models\/deepseek-v4\.1-flash-uncensored\//);
  assert.doesNotMatch(csv, /venice|^default,/im);

  const health = formatModelHealthPayload({
    catalog: SAMPLE_CATALOG,
    modelPageSlug,
    excludedRe: DOCS_EXCLUDED_TERM,
    generatedAt: '2026-12-13T00:00:00.000Z',
  });
  assert.equal(health.models.length, 2);
  assert.equal(health.models[0].available, true);
  assert.equal(health.models[0].capabilities.tools, true);
  assert.equal(health.models[1].available, false);

  // Live feeds tolerate a single non-critical feed outage (e.g. routability) and fail closed if rateCard or both status/model feeds fail.
  const inputs = await loadCatalogInputs({
    fetchJson: async (url) => (url.includes('routability') ? null : (url.includes('rate-card') ? { rows: { ok: {} } } : { ok: true })),
  });
  assert.deepEqual(inputs.rateCard, { rows: { ok: {} } });

  await assert.rejects(
    () => loadCatalogInputs({
      fetchJson: async (url) => (url.includes('rate-card') ? null : { ok: true }),
    }),
    /Required live catalog feed unavailable/,
  );
  await assert.rejects(
    () => loadCatalogInputs({
      fetchJson: async (url) => ((url.includes('router.json') || url.includes('/v1/models')) ? null : { ok: true }),
    }),
    /Required live catalog feed unavailable/,
  );

  // Neutralize spreadsheet formula prefixes in CSV cells and guard array query params.
  const formulaCsv = formatPricingIndexCsv({
    models: [{
      id: '=CMD()',
      slug: 'cmd',
      url: 'https://malibu.tech/models/cmd/',
      name: '+SUM(1,2)',
      uncensored: false,
      tee: false,
      tier: 'router',
      status: 'live',
      input_usd_per_mtok: -1,
      output_usd_per_mtok: '@test',
    }],
  });
  assert.match(formulaCsv, /'=CMD\(\)/);
  assert.match(formulaCsv, /"'\+SUM\(1,2\)"/);
  assert.match(formulaCsv, /,'-1,'@test/);
  assert.equal(parseRequestedFormat({ url: '/api/pricing-index?format=csv&format=json', query: { format: ['csv', 'json'] } }), 'csv');
  assert.equal(parseRequestedFormat({ url: '/api/pricing-index?format=xml', query: { format: 'xml' } }), 'json');
});

test('extractRequestedSlug resolves trailing-slash /models/<slug>/ URLs to the catalog item', () => {
  const slug = extractRequestedSlug('/models/deepseek-v4.1-flash-uncensored/', '');
  assert.equal(slug, 'deepseek-v4.1-flash-uncensored');
  assert.equal(extractRequestedSlug('/models/detail/', ''), '');
  assert.equal(extractRequestedSlug('/models/', '?model=glm-5.3-uncensored'), 'glm-5.3-uncensored');
  const resolved = findCatalogItemBySlug(SAMPLE_CATALOG, slug);
  assert.equal(resolved?.id, 'deepseek-v4.1-flash-uncensored');
});

test('robots.txt, vercel.json, and console stubs match SEO/GEO requirements', () => {
  const robots = readFileSync(join(process.cwd(), 'public', 'robots.txt'), 'utf8');
  assert.doesNotMatch(robots, /Disallow:\s*\/\*\.md\$/i);
  assert.match(robots, /User-agent:\s*OAI-SearchBot/);
  assert.match(robots, /User-agent:\s*PerplexityBot/);
  assert.match(robots, /Sitemap:\s*https:\/\/malibu\.tech\/sitemap\.xml/);

  const vercel = JSON.parse(readFileSync(join(process.cwd(), 'vercel.json'), 'utf8'));
  const mdHeader = vercel.headers.find((h) => h.source.includes('models|uncensored|vs|blog'));
  assert.ok(mdHeader, 'vercel.json must scope .md X-Robots-Tag to twin sections');
  assert.ok(mdHeader.headers.some((x) => x.key === 'X-Robots-Tag' && x.value === 'noindex, follow'));
  assert.ok(vercel.rewrites.some((r) => r.source === '/pricing-index.json'));
  assert.ok(vercel.rewrites.some((r) => r.source === '/model-health.json'));
  const modelSlashRedirect = vercel.redirects.find(
    (r) => r.source.startsWith('/models/:slug(') && r.destination === '/models/:slug/' && r.permanent === true,
  );
  assert.ok(modelSlashRedirect, 'vercel.json must permanently redirect non-slash /models/:slug to /models/:slug/');
  assert.match(modelSlashRedirect.source, /\.md/);
  assert.match(modelSlashRedirect.source, /detail/);
  assert.equal(
    vercel.rewrites.some((r) => r.source === '/models/:slug'),
    false,
    'vercel.json must not rewrite non-slash /models/:slug to the CSR shell',
  );
  assert.ok(vercel.rewrites.some((r) => r.source === '/models/:slug/' && r.destination === '/models/detail/index.html'));

  const viteSrc = readFileSync(join(process.cwd(), 'vite.config.js'), 'utf8');
  assert.match(viteSrc, /import\s*\{[^}]*\bresolve\b[^}]*\}\s*from\s*'node:path'/);
  assert.match(viteSrc, /import\s*\{[^}]*\bexistsSync\b[^}]*\}\s*from\s*'node:fs'/);

  const consoleKeysStub = readFileSync(join(process.cwd(), 'console', 'keys', 'index.html'), 'utf8');
  assert.match(consoleKeysStub, /<meta name="robots" content="noindex, follow" \/>/);
});
