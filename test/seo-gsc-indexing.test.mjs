import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { patchExportedDocsSeo } from '../scripts/build-docs.mjs';
import { renderModelPageHtml } from '../scripts/build-seo-models.mjs';
import { buildSitemapSets } from '../scripts/build-sitemaps.mjs';
import { extractXmlLocs, fetchSitemapUrls } from '../scripts/submit-indexnow.mjs';

const ROOT = join(import.meta.dirname, '..');

test('vercel.json enforces permanent www->apex and /docs alias redirects without /docs rewrite', () => {
  const vercel = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'));
  const wwwRedirect = vercel.redirects.find(
    (r) => r.source === '/:path*' && r.has?.some((h) => h.type === 'host' && h.value === 'www.malibu.tech'),
  );
  assert.ok(wwwRedirect, 'Missing www.malibu.tech host redirect');
  assert.equal(wwwRedirect.destination, 'https://malibu.tech/:path*');
  assert.equal(wwwRedirect.permanent, true);

  for (const [src, dest] of [
    ['/docs', '/docs/getting-started/introduction'],
    ['/docs/', '/docs/getting-started/introduction'],
    ['/docs/guides/index', '/docs/guides'],
    ['/docs/guides/index/', '/docs/guides'],
  ]) {
    const rule = vercel.redirects.find((r) => r.source === src && r.destination === dest);
    assert.ok(rule, `Missing permanent redirect ${src} -> ${dest}`);
    assert.equal(rule.permanent, true);
  }

  assert.equal(
    vercel.rewrites.some((r) => r.source === '/docs'),
    false,
    'vercel.json must not retain /docs rewrite alongside permanent redirect',
  );
});

test('buildSitemapSets skips non-canonical docs aliases and preserves canonical docs routes', () => {
  const tmpDist = mkdtempSync(join(tmpdir(), 'malibu-docs-sm-'));
  try {
    mkdirSync(join(tmpDist, 'docs', 'getting-started', 'introduction'), { recursive: true });
    mkdirSync(join(tmpDist, 'docs', 'getting-started', 'api-key'), { recursive: true });
    mkdirSync(join(tmpDist, 'docs', 'guides', 'index'), { recursive: true });

    writeFileSync(
      join(tmpDist, 'docs', 'index.html'),
      '<html><head><link rel="canonical" href="https://malibu.tech/docs/getting-started/introduction"></head></html>',
    );
    writeFileSync(
      join(tmpDist, 'docs', 'getting-started', 'introduction', 'index.html'),
      '<html><head><link rel="canonical" href="https://malibu.tech/docs/getting-started/introduction"></head></html>',
    );
    writeFileSync(
      join(tmpDist, 'docs', 'getting-started', 'api-key', 'index.html'),
      '<html><head><link rel="canonical" href="https://malibu.tech/docs/getting-started/api-key/"></head></html>',
    );
    writeFileSync(
      join(tmpDist, 'docs', 'guides', 'index.html'),
      '<html><head><link rel="canonical" href="https://malibu.tech/docs/guides"></head></html>',
    );
    writeFileSync(
      join(tmpDist, 'docs', 'guides', 'index', 'index.html'),
      '<html><head><link rel="canonical" href="https://malibu.tech/docs/guides"></head></html>',
    );

    const sets = buildSitemapSets({
      distDir: tmpDist,
      postsDir: join(ROOT, 'blog', 'posts'),
      contentDir: join(ROOT, 'content'),
    });
    const docsLocs = sets['sitemap-docs.xml'].map((e) => e.loc);
    assert.deepEqual(docsLocs, [
      'https://malibu.tech/docs/getting-started/api-key/',
      'https://malibu.tech/docs/getting-started/introduction',
      'https://malibu.tech/docs/guides',
    ]);
  } finally {
    rmSync(tmpDist, { recursive: true, force: true });
  }
});

test('patchExportedDocsSeo fixes sitemap alternate, drops broken .md alternate, and injects OG tags once', () => {
  const raw = [
    '<html><head>',
    '<link data-mint-head rel="alternate" type="application/xml" href="/docs/sitemap.xml">',
    '<link data-mint-head rel="alternate" type="text/markdown" href="/docs/getting-started/introduction.md">',
    '</head><body></body></html>',
  ].join('');
  const once = patchExportedDocsSeo(raw);
  assert.match(once, /href="https:\/\/malibu\.tech\/sitemap-docs\.xml"/);
  assert.doesNotMatch(once, /href="\/docs\/sitemap\.xml"/);
  assert.doesNotMatch(once, /type="text\/markdown"/);
  assert.match(once, /property="og:image" content="https:\/\/malibu\.tech\/images\/brand\/og-card\.jpg\?v=2"/);
  assert.match(once, /name="twitter:image"/);
  assert.match(once, /name="twitter:site" content="@malibuonbase"/);

  const twice = patchExportedDocsSeo(once);
  assert.equal((twice.match(/property="og:image"/g) || []).length, 1);
});

test('renderModelPageHtml shortens titles over 68 chars while preserving standard titles', () => {
  const shellHtml = readFileSync(join(ROOT, 'models', 'detail', 'index.html'), 'utf8');
  const base = {
    kind: 'uncensored',
    source: 'router',
    status: 'live',
    tee: false,
    noindex: false,
    price: { prompt: '$0.15', completion: '$0.55' },
  };

  const standard = renderModelPageHtml(
    shellHtml,
    {
      ...base,
      id: 'deepseek-v4.1-flash-uncensored',
      slug: 'deepseek-v4.1-flash-uncensored',
      name: 'DeepSeek V4.1 Flash Uncensored',
      canonicalUrl: 'https://malibu.tech/models/deepseek-v4.1-flash-uncensored/',
      markdownUrl: 'https://malibu.tech/models/deepseek-v4.1-flash-uncensored.md',
    },
    [],
  );
  assert.match(standard, /<title>DeepSeek V4\.1 Flash Uncensored · Pricing, Context &amp; API · Malibu<\/title>/);

  const longItem = renderModelPageHtml(
    shellHtml,
    {
      ...base,
      id: 'deepseek-v4.1-flash-1214-uncensored',
      slug: 'deepseek-v4.1-flash-1214-uncensored',
      name: 'DeepSeek V4.1 Flash 1214 Uncensored',
      canonicalUrl: 'https://malibu.tech/models/deepseek-v4.1-flash-1214-uncensored/',
      markdownUrl: 'https://malibu.tech/models/deepseek-v4.1-flash-1214-uncensored.md',
    },
    [],
  );
  assert.match(longItem, /<title>DeepSeek V4\.1 Flash 1214 Uncensored · API &amp; Pricing · Malibu<\/title>/);

  const veryLongItem = renderModelPageHtml(
    shellHtml,
    {
      ...base,
      id: 'very-long-experimental-model-name-for-testing-fallback-lengths',
      slug: 'very-long-experimental-model-name-for-testing-fallback-lengths',
      name: 'Very Long Experimental Model Name For Testing Fallback',
      canonicalUrl: 'https://malibu.tech/models/very-long-experimental-model-name-for-testing-fallback-lengths/',
      markdownUrl: 'https://malibu.tech/models/very-long-experimental-model-name-for-testing-fallback-lengths.md',
    },
    [],
  );
  assert.match(veryLongItem, /<title>Very Long Experimental Model Name For Testing Fallback · Malibu<\/title>/);
});

test('console/auth/callback.html is noindex and core pages expose valid JSON-LD without em dashes', () => {
  const callbackHtml = readFileSync(join(ROOT, 'console', 'auth', 'callback.html'), 'utf8');
  assert.match(callbackHtml, /<meta name="robots" content="noindex,\s*nofollow"\s*\/?>/i);

  for (const page of ['verify', 'trust', 'network', 'host', 'privacy', 'terms']) {
    const html = readFileSync(join(ROOT, page, 'index.html'), 'utf8');
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
    assert.ok(blocks.length >= 1, `${page}/index.html missing JSON-LD`);
    const nodes = blocks.flatMap((b) => (Array.isArray(b['@graph']) ? b['@graph'] : [b]));
    const types = new Set(nodes.map((n) => n['@type']));
    assert.ok(types.has('WebPage'), `${page}/index.html JSON-LD missing WebPage`);
    assert.ok(types.has('BreadcrumbList'), `${page}/index.html JSON-LD missing BreadcrumbList`);
    if (page === 'host') {
      assert.ok(types.has('SoftwareApplication'), 'host/index.html JSON-LD missing SoftwareApplication');
    }
    assert.doesNotMatch(JSON.stringify(blocks), /\u2014/, `${page}/index.html JSON-LD must not contain em dashes`);
  }
});

test('submit-indexnow extractXmlLocs and fetchSitemapUrls expand sitemap indexes and filter off-host URLs', async () => {
  const idxXml = '<sitemapindex><sitemap><loc>https://malibu.tech/sitemap-core.xml</loc></sitemap><sitemap><loc>https://evil.example.com/sitemap.xml</loc></sitemap></sitemapindex>';
  const childXml = '<urlset><url><loc>https://malibu.tech/</loc></url><url><loc>https://evil.example.com/</loc></url><url><loc>https://malibu.tech/models/</loc></url></urlset>';
  assert.deepEqual(extractXmlLocs(childXml), ['https://malibu.tech/', 'https://evil.example.com/', 'https://malibu.tech/models/']);
  const fetched = [];
  const urls = await fetchSitemapUrls('https://malibu.tech/sitemap.xml', async (url) => {
    fetched.push(url);
    return {
      ok: true,
      status: 200,
      text: async () => (url.endsWith('sitemap.xml') ? idxXml : childXml),
    };
  });
  assert.deepEqual(fetched, ['https://malibu.tech/sitemap.xml', 'https://malibu.tech/sitemap-core.xml']);
  assert.deepEqual(urls, ['https://malibu.tech/', 'https://malibu.tech/models/']);
});
