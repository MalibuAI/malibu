import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { patchExportedDocsSeo } from '../scripts/build-docs.mjs';
import {
  renderLlmsFullTxt,
  renderModelMarkdown,
  renderModelPageHtml,
  selectSeoModels,
} from '../scripts/build-seo-models.mjs';
import { buildSitemapSets } from '../scripts/build-sitemaps.mjs';
import { extractXmlLocs, fetchSitemapUrls, runSubmitIndexNow } from '../scripts/submit-indexnow.mjs';
import { shouldLoadKbf } from '../src/model-detail.mjs';
import { MEDIA_MODEL_CATALOG } from '../src/models-data.mjs';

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
    ['/docs/integrations/index', '/docs/integrations'],
    ['/integrations', '/docs/integrations'],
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
      '<html><head><link rel="canonical" href="https://malibu.tech/docs"></head></html>',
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
      'https://malibu.tech/docs/getting-started/api-key',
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
    '<link href="/docs/sitemap.xml" rel="alternate" type="application/xml" data-mint-head>',
    '<link href="/docs/getting-started/introduction.md" type="text/markdown" rel="alternate" data-mint-head>',
    '</head><body></body></html>',
  ].join('');
  const once = patchExportedDocsSeo(raw);
  assert.match(once, /href="https:\/\/malibu\.tech\/sitemap-docs\.xml"/);
  assert.doesNotMatch(once, /href="\/docs\/sitemap\.xml"/);
  assert.doesNotMatch(once, /type="text\/markdown"/);
  assert.match(once, /property="og:image" content="https:\/\/malibu\.tech\/images\/brand\/og-card\.jpg\?v=4"/);
  assert.match(once, /name="twitter:image" content="https:\/\/malibu\.tech\/images\/brand\/og-card\.jpg\?v=4"/);
  assert.match(once, /name="twitter:image:alt"/);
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

test('selectSeoModels, renderModelPageHtml, renderModelMarkdown, and renderLlmsFullTxt support media studio models', () => {
  const shellHtml = readFileSync(join(ROOT, 'models', 'detail', 'index.html'), 'utf8');
  const sampleMediaCatalog = [
    {
      id: 'gpt-image-2',
      name: 'GPT Image 2',
      kind: 'stock',
      source: 'router',
      modality: 'image',
      mediaStudio: true,
      status: 'live',
      capabilities: ['image'],
      summary: 'Image generation from a text prompt.',
      mediaCaps: {
        image_generation: true,
        edits: false,
        max_images: 4,
        qualities: ['low', 'medium', 'high'],
        sizes: ['1024x1024', '1536x1024', '1024x1536'],
      },
      mediaPrice: { unit: 'image', from: 0.02, uniform: false },
      mediaPricing: {
        unit: 'image',
        per_image_usd: 0.02,
        per_image_usd_by_size: {
          '1024x1024': { low: 0.02, medium: 0.06, high: 0.19 },
        },
      },
    },
    {
      id: 'kling-3',
      name: 'Kling 3',
      kind: 'stock',
      source: 'router',
      modality: 'video',
      mediaStudio: true,
      status: 'live',
      capabilities: ['video'],
      summary: 'Video generation from a text prompt or start frame image.',
      mediaCaps: {
        video_generation: true,
        input_reference: true,
        seconds: [5, 10],
        sizes: ['1280x720'],
      },
      mediaPrice: { unit: 'second', from: 0.08, uniform: true },
      mediaPricing: {
        unit: 'second',
        per_second_usd: 0.08,
        usd_by_resolution_seconds: {
          '1280x720': { '5': 0.4, '10': 0.8 },
        },
      },
    },
    {
      id: 'offline-media',
      name: 'Offline Media',
      kind: 'stock',
      source: 'router',
      modality: 'image',
      mediaStudio: true,
      status: 'off',
      capabilities: ['image'],
      summary: 'Offline media model.',
    },
  ];

  const selected = selectSeoModels(sampleMediaCatalog);
  assert.deepEqual(
    selected.map((m) => ({ slug: m.slug, noindex: m.noindex })),
    [
      { slug: 'gpt-image-2', noindex: false },
      { slug: 'kling-3', noindex: false },
      { slug: 'offline-media', noindex: true },
    ],
  );

  const imageHtml = renderModelPageHtml(shellHtml, selected[0], selected);
  assert.match(imageHtml, /<title>GPT Image 2 · Image API &amp; Pricing · Malibu<\/title>/);
  assert.match(imageHtml, /<link rel="canonical" href="https:\/\/malibu\.tech\/models\/gpt-image-2\/" \/>/);
  assert.match(imageHtml, /<link rel="alternate" type="text\/markdown" href="https:\/\/malibu\.tech\/models\/gpt-image-2\.md" \/>/);
  assert.match(imageHtml, /\/docs\/api\/images/);
  assert.match(imageHtml, /Exact prices/);
  assert.match(imageHtml, /\$0\.02/);
  assert.match(imageHtml, /"@type": "FAQPage"/);
  assert.match(imageHtml, /"name": "GPT Image 2 · Image API \\u0026 Pricing"/);
  const imageBody = imageHtml.split('<div data-model-detail-root')[1]?.split('</main>')[0] || '';
  assert.doesNotMatch(imageBody, /per 1M|tokens|\u2014|Wholesale Pass|streamvc|MacProvider/i);

  const videoHtml = renderModelPageHtml(shellHtml, selected[1], selected);
  assert.match(videoHtml, /<title>Kling 3 · Video API &amp; Pricing · Malibu<\/title>/);
  assert.match(videoHtml, /\/docs\/api\/videos/);
  assert.match(videoHtml, /POST \/v1\/videos API on api\.malibu\.tech/);
  assert.doesNotMatch(videoHtml, /Kling 3 \(kling-3\).*OpenAI-compatible/);
  assert.match(videoHtml, /\$0\.40/);
  assert.match(videoHtml, /\$0\.80/);
  const videoBody = videoHtml.split('<div data-model-detail-root')[1]?.split('</main>')[0] || '';
  assert.doesNotMatch(videoBody, /per 1M|tokens|\u2014|Wholesale Pass|streamvc/i);

  const offlineHtml = renderModelPageHtml(shellHtml, selected[2], selected);
  assert.match(offlineHtml, /<meta name="robots" content="noindex, follow" \/>/);

  const videoMd = renderModelMarkdown(selected[1], '2026-12-15T00:00:00.000Z');
  assert.match(videoMd, /title: "Kling 3 - Video API & Pricing"/);
  assert.match(videoMd, /canonical: https:\/\/malibu\.tech\/models\/kling-3\//);
  assert.match(videoMd, /## Exact prices/);
  assert.doesNotMatch(videoMd, /Input per 1M|\u2014|Wholesale Pass/i);

  const llms = renderLlmsFullTxt(selected, '2026-12-15T00:00:00.000Z');
  assert.ok(Buffer.byteLength(llms, 'utf8') < 100 * 1024);
  assert.match(llms, /\| GPT Image 2 \| `gpt-image-2` \| Image \| Image API \| From \$0\.02 \/ image \|/);
  assert.match(llms, /\| Kling 3 \| `kling-3` \| Video \| Video API \| \$0\.08 \/ s \|/);
  assert.doesNotMatch(llms, /offline-media/);
});

test('trust and verify pages both omit section-grain for strict img-src CSP and indexnow workflow awaits deploy', async () => {
  for (const page of ['trust', 'verify']) {
    const html = readFileSync(join(ROOT, page, 'index.html'), 'utf8');
    assert.doesNotMatch(html, /section-grain/, `${page}/index.html must not embed data-URI grain overlay under img-src 'self'`);
  }

  const wf = readFileSync(join(ROOT, '.github', 'workflows', 'indexnow.yml'), 'utf8');
  assert.match(wf, /deployment_status:/);
  assert.match(wf, /contents:\s*read/);
  assert.match(wf, /github\.event\.deployment_status\.state == 'success'/);
  assert.match(wf, /github\.event\.deployment\.environment == 'Production'/);
  assert.match(wf, /node scripts\/submit-indexnow\.mjs --from-sitemap/);

  await assert.rejects(
    () => runSubmitIndexNow({
      fromSitemap: true,
      sitemapIndexUrl: 'https://malibu.tech/sitemap.xml',
      fetchImpl: async () => ({ ok: true, status: 200, text: async () => '<urlset></urlset>' }),
    }),
    /No same-host URLs resolved/,
  );

  for (const media of MEDIA_MODEL_CATALOG) {
    assert.equal(shouldLoadKbf(media.id), false, `shouldLoadKbf must skip media ID ${media.id}`);
  }
  assert.equal(shouldLoadKbf({ id: 'any-media', mediaStudio: true }), false);
  assert.equal(shouldLoadKbf(''), false);
  assert.equal(shouldLoadKbf('deepseek-v4.1-flash-uncensored'), true);
  assert.equal(shouldLoadKbf({ id: 'glm-5.3-flash-uncensored', mediaStudio: false }), true);
});

test('vercel.json 301s legacy root docs paths to /docs/* (GSC 404 cleanup)', async () => {
  const { existsSync, readdirSync } = await import('node:fs');
  const vercel = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'));
  const find = (src) => vercel.redirects.find((r) => r.source === src);
  // Redirects run before the filesystem, so a legacy source must not be a live page.
  const notSiteRoute = (path) => {
    for (const candidate of [path, `${path}.html`, join(path, 'index.html')]) {
      assert.equal(existsSync(join(ROOT, candidate)), false, `/${path} is a site route (${candidate})`);
      assert.equal(existsSync(join(ROOT, 'public', candidate)), false, `/${path} is a public file (${candidate})`);
    }
  };

  for (const section of ['getting-started', 'guides', 'agentic', 'cli', 'integrations', 'operations']) {
    const rule = find(`/${section}/:path+`);
    assert.ok(rule, `Missing legacy redirect for /${section}/*`);
    assert.equal(rule.destination, `/docs/${section}/:path+`);
    assert.equal(rule.permanent, true);
    assert.ok(existsSync(join(ROOT, 'docs', section)), `docs/${section} must exist`);
    notSiteRoute(section);
    assert.equal(find(`/${section}/:path+/`)?.destination, `/docs/${section}/:path+`, `Missing trailing-slash twin for /${section}/*`);
  }

  // /api and /network are live site routes, so only named docs pages redirect.
  for (const section of ['api', 'network']) {
    const rule = vercel.redirects.find((r) => r.source.startsWith(`/${section}/:page(`));
    assert.ok(rule, `Missing legacy redirect for /${section}/<docs page>`);
    assert.equal(rule.destination, `/docs/${section}/:page`);
    assert.equal(rule.permanent, true);
    const pages = rule.source.slice(`/${section}/:page(`.length, -1).split('|');
    for (const page of pages) {
      assert.ok(existsSync(join(ROOT, 'docs', section, `${page}.mdx`)), `docs/${section}/${page}.mdx must exist`);
    }
    for (const page of pages) notSiteRoute(join(section, page));
    const twin = vercel.redirects.find((r) => r.source === `${rule.source}/`);
    assert.equal(twin?.destination, `/docs/${section}/:page`, `Missing trailing-slash twin for /${section}/<page>`);
    assert.equal(twin?.permanent, true);
    if (section === 'api') {
      const functions = readdirSync(join(ROOT, 'api')).map((f) => f.replace(/\.(m?js|ts)$/, ''));
      for (const page of pages) assert.equal(functions.includes(page), false, `/api/${page} is a serverless function`);
      assert.equal(functions.some((f) => f.includes('[')), false, 'a dynamic /api route could be shadowed by these redirects');
    }
  }

  const top = find('/:page(status|changelog|litepaper|roadmap)');
  assert.equal(top?.destination, '/docs/:page');
  assert.equal(top?.permanent, true);
  for (const page of ['status', 'changelog', 'litepaper', 'roadmap']) {
    assert.ok(existsSync(join(ROOT, 'docs', `${page}.mdx`)), `docs/${page}.mdx must exist`);
    notSiteRoute(page);
  }
  assert.equal(find('/:page(status|changelog|litepaper|roadmap)/')?.destination, '/docs/:page');
  assert.equal(find('/index/')?.destination, '/');
  assert.equal(find('/index')?.destination, '/');
  assert.equal(find('/index')?.permanent, true);
  // /docs/guides has an index page, so the bare section redirects too.
  assert.equal(find('/guides')?.destination, '/docs/guides');
  assert.equal(find('/guides')?.permanent, true);
});

test('legacy docs URLs reported as 404 in Search Console redirect to existing docs pages', () => {
  const vercel = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'));
  const toRegex = (source) =>
    new RegExp(
      `^${source
        .replace(/:(\w+)\(([^)]+)\)/g, '(?<$1>$2)')
        .replace(/:(\w+)\+/g, '(?<$1>[^/]+(?:/[^/]+)*)')}$`,
    );
  const resolve = (url) => {
    for (const rule of vercel.redirects) {
      if (rule.has) continue;
      if (!/^[\w/:().|+-]+$/.test(rule.source) || rule.source.includes('*')) continue;
      const match = toRegex(rule.source).exec(url);
      if (!match) continue;
      return rule.destination.replace(/:(\w+)\+?/g, (_, name) => match.groups[name]);
    }
    return null;
  };
  for (const url of [
    '/getting-started/api-key',
    '/getting-started/introduction',
    '/guides/payments',
    '/guides/receipts',
    '/guides/pricing-comparison',
    '/guides/provider-economics',
    '/api/messages',
    '/status',
    '/status/',
    '/guides/payments/',
  ]) {
    const dest = resolve(url);
    assert.ok(dest?.startsWith('/docs/'), `${url} must redirect into /docs, got ${dest}`);
    assert.ok(existsSync(join(ROOT, `${dest.slice(1)}.mdx`)), `${url} -> ${dest} must be an existing docs page`);
  }
  assert.equal(resolve('/index'), '/');
});
