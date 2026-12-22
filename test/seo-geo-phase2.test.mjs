import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { buildPricingCatalog, findCatalogItemBySlug, modelPageHref } from '../src/models-data.mjs';
import { WHOLESALE_TIERS } from '../src/plans-data.mjs';
import { lintAllSeoDocs, lintSeoDocument } from '../scripts/seo-lint.mjs';
import { compileSeoPages, renderUncensoredTableHtml, renderLiveUncensoredTableMarkdown, renderSeoPageHtml } from '../scripts/build-seo.mjs';
import { writeSitemaps } from '../scripts/build-sitemaps.mjs';
import { renderLlmsFullTxt } from '../scripts/build-seo-models.mjs';

const ROOT = process.cwd();

const LONG_PROSE = Array.from({ length: 70 }, () => 'Direct API benchmark routing with Intel TDX attestation and clear unit pricing.').join(' ');

function validMarkdown(overrides = {}) {
  const fields = {
    title: 'Uncensored AI Test Guide',
    description: 'Clear engineering benchmark and API guide for running uncensored models reliably without fluff.',
    directAnswer: 'Malibu serves uncensored open-weight models over https://api.malibu.tech/v1 with transparent per-token rates.',
    updated: '2026-12-13',
    verifiedAt: '2026-12-13',
    breadcrumb: 'Test Guide',
    faq: JSON.stringify([
      { q: 'Question one?', a: 'Direct factual answer one.' },
      { q: 'Question two?', a: 'Direct factual answer two.' },
    ]),
    body: `# Uncensored AI Test Guide\n\n${LONG_PROSE}\n`,
    ...overrides,
  };
  return [
    '---',
    `title: ${fields.title}`,
    `description: ${fields.description}`,
    `directAnswer: ${fields.directAnswer}`,
    `updated: ${fields.updated}`,
    `breadcrumb: ${fields.breadcrumb}`,
    fields.verifiedAt ? `verifiedAt: ${fields.verifiedAt}` : null,
    `faq: ${fields.faq}`,
    '---',
    '',
    fields.body,
  ].filter((line) => line !== null).join('\n');
}

const SAMPLE_CATALOG = buildPricingCatalog({
  rateCard: {
    rows: {
      'deepseek/deepseek-v4.1-flash-uncensored': {
        prompt_rate_per_mtok: 120_000,
        completion_rate_per_mtok: 480_000,
        cached_rate_per_mtok: 30_000,
      },
      'deepseek/deepseek-v4.1-flash-1214-uncensored-tee': {
        prompt_rate_per_mtok: 290_000,
        completion_rate_per_mtok: 1_190_000,
      },
      'venice/venice-uncensored': {
        prompt_rate_per_mtok: 100_000,
        completion_rate_per_mtok: 300_000,
      },
    },
  },
  routerStats: {
    models: {
      'deepseek-v4.1-flash-uncensored': { status: 'live', context_length: 1_048_576 },
      'deepseek-v4.1-flash-1214-uncensored-tee': { status: 'live', tee: true, context_length: 1_048_576 },
    },
  },
});

test('all checked-in content/uncensored Markdown files pass seo-lint cleanly', () => {
  const { files, results, totalIssues } = lintAllSeoDocs({
    rootDir: ROOT,
    nowMs: Date.parse('2026-12-13T12:00:00Z'),
  });
  assert.ok(files.length >= 9);
  assert.equal(totalIssues, 0, JSON.stringify(results.filter((r) => r.issues.length), null, 2));
});

test('seo-lint rejects slop, em dashes, smart quotes, internal leaks, stale TDX, excluded terms, and stale verifiedAt', () => {
  const clean = validMarkdown({ body: `# Clean Title\n\nSend X-MacProvider-Conversation for sticky routing.\n\n${LONG_PROSE}` });
  assert.deepEqual(lintSeoDocument({
    filePath: 'content/uncensored/clean.md',
    content: clean,
    nowMs: Date.parse('2026-12-13T12:00:00Z'),
  }), []);

  const cases = [
    ['no-em-en-dash', `${LONG_PROSE} Bad \u2014 dash.`],
    ['ascii-quotes', `${LONG_PROSE} \u201cSmart quote\u201d text.`],
    ['brand-naming', `${LONG_PROSE} Try Wholesale Pass rates today.`],
    ['internal-leak', `${LONG_PROSE} Check streamvc worker status.`],
    ['internal-name', `${LONG_PROSE} Built on MacProvider nodes.`],
    ['stale-tdx', `${LONG_PROSE} Waiting on live Intel TDX cutover on api.malibu.tech pending.`],
    ['excluded-terms', `${LONG_PROSE} Unlike venice or upstream pools.`],
    ['no-ai-slop', `${LONG_PROSE} Let us delve into this seamless tapestry.`],
    ['no-ai-slop-cadence', `${LONG_PROSE} It's not just faster inference, it's better compute.`],
    ['depth-word-count', 'Too short to publish.'],
  ];

  for (const [expectedRule, bodyText] of cases) {
    const doc = validMarkdown({ body: `# Bad Doc\n\n${bodyText}` });
    const issues = lintSeoDocument({ filePath: 'content/uncensored/bad.md', content: doc });
    assert.ok(issues.some((i) => i.rule === expectedRule), `expected ${expectedRule} in ${JSON.stringify(issues)}`);
  }

  const staleVs = validMarkdown({ verifiedAt: '2026-09-01' });
  const staleIssues = lintSeoDocument({
    filePath: 'content/vs/sample.md',
    content: staleVs,
    nowMs: Date.parse('2026-12-13T00:00:00Z'),
  });
  assert.ok(staleIssues.some((i) => i.rule === 'verifiedAt-stale'));
  assert.deepEqual(lintSeoDocument({
    filePath: 'content/vs/sample.md',
    content: staleVs,
    nowMs: Date.parse('2026-12-13T00:00:00Z'),
    checkFreshness: false,
  }), []);

  const missingVerified = validMarkdown({ verifiedAt: '' });
  const missingIssues = lintSeoDocument({ filePath: 'content/uncensored/no-verified.md', content: missingVerified });
  assert.ok(missingIssues.some((i) => i.rule === 'frontmatter-verifiedAt'));

  const badHrefDoc = validMarkdown({ body: `# Bad Href\n\n${LONG_PROSE}` }).replace('breadcrumb: Test Guide', 'breadcrumb: Test Guide\nctaHref: javascript:alert(1)');
  assert.ok(lintSeoDocument({ filePath: 'content/uncensored/bad-href.md', content: badHrefDoc }).some((i) => i.rule === 'ctaHref'));
});

test('compileSeoPages renders all 8 HTML + .md twins, live tables, JSON-LD, and sitemap-uncensored.xml (excluding shell)', () => {
  const shellHtml = readFileSync(join(ROOT, 'uncensored', 'shell', 'index.html'), 'utf8');
  assert.match(shellHtml, /<meta name="robots" content="noindex, follow" \/>/);

  const literalDollarHtml = renderSeoPageHtml({
    shellHtml,
    slug: 'dollar-safe',
    meta: { title: 'Price $0.096 / $0.32 & $& Test', description: 'Literal $1.19 rate preservation test.', directAnswer: 'Rates $0.096 / $0.32 stay intact.', updated: '2026-12-13' },
    body: '# Dollar Safe Heading\n\nRate `$&` and `$0.096 / $0.32` in body.\n',
    catalog: SAMPLE_CATALOG,
  });
  assert.match(literalDollarHtml, /\$&amp;|\$&/);
  assert.match(literalDollarHtml, /\$0\.096 \/ \$0\.32/);

  assert.throws(
    () => renderSeoPageHtml({
      shellHtml,
      slug: 'bad-link',
      meta: { title: 'Bad Link', description: 'desc', directAnswer: 'ans', updated: '2026-12-13', ctaHref: 'javascript:alert(1)' },
      body: '# Heading\n\nBody',
      catalog: SAMPLE_CATALOG,
    }),
    /Unsafe ctaHref/,
  );

  const mdWithPipe = renderLiveUncensoredTableMarkdown([{ id: 'm1', name: 'Pipe | Model', kind: 'uncensored', source: 'router', status: 'live', price: { prompt: '$0.10', completion: '$0.20' } }]);
  assert.match(mdWithPipe, /Pipe \\\| Model/);

  const tmp = mkdtempSync(join(tmpdir(), 'malibu-seo-p2-'));
  try {
    const distDir = join(tmp, 'dist');
    // Simulate a leftover vite-built noindex shell under dist/uncensored/shell/
    mkdirSync(join(distDir, 'uncensored', 'shell'), { recursive: true });
    writeFileSync(join(distDir, 'uncensored', 'shell', 'index.html'), shellHtml);

    const compiled = compileSeoPages({
      rootDir: ROOT,
      distDir,
      catalog: SAMPLE_CATALOG,
      shellHtml,
      nowMs: Date.parse('2026-12-13T12:00:00Z'),
      validateModelLinks: false,
    });
    assert.ok(compiled.length >= 9);
    assert.ok(compiled.includes('/uncensored/'));
    assert.ok(compiled.includes('/uncensored/what-is-uncensored-ai/'));
    assert.ok(compiled.includes('/uncensored/abliterated-vs-uncensored/'));
    assert.ok(compiled.includes('/uncensored/free-uncensored-ai-api/'));
    assert.ok(compiled.includes('/uncensored/private-tee-uncensored-ai/'));
    assert.ok(compiled.includes('/uncensored/crypto-usdc-x402-ai-api/'));
    assert.ok(compiled.includes('/uncensored/deepseek-v41-uncensored-vs-glm-53-uncensored/'));
    assert.ok(compiled.includes('/uncensored/qwen-4-35b-uncensored-vs-deepseek-v41-uncensored/'));
    assert.ok(compiled.includes('/uncensored/sillytavern-janitor-ai-uncensored-models/'));

    const hubHtml = readFileSync(join(distDir, 'uncensored', 'index.html'), 'utf8');
    assert.match(hubHtml, /<link rel="canonical" href="https:\/\/malibu\.tech\/uncensored\/" \/>/);
    assert.match(hubHtml, /<link rel="alternate" type="text\/markdown" href="https:\/\/malibu\.tech\/uncensored\/index\.md" \/>/);
    assert.match(hubHtml, /data-live-uncensored-table="true"/);
    assert.match(hubHtml, /deepseek-v4\.1-flash-uncensored/);
    assert.doesNotMatch(hubHtml, /noindex|<!--\s*(seo:|live:)|venice|Wholesale Pass/i);
    assert.match(hubHtml, /"@type": "FAQPage"/);
    assert.match(hubHtml, /"@type": "BreadcrumbList"/);

    const hubMd = readFileSync(join(distDir, 'uncensored', 'index.md'), 'utf8');
    assert.match(hubMd, /\| DeepSeek V4\.1 Flash Uncensored \|/);
    assert.doesNotMatch(hubMd, /<!--live:uncensored-table-->|venice/i);

    assert.ok(existsSync(join(distDir, 'uncensored', 'what-is-uncensored-ai', 'index.html')));
    assert.ok(existsSync(join(distDir, 'uncensored', 'what-is-uncensored-ai.md')));

    const tableOnly = renderUncensoredTableHtml(SAMPLE_CATALOG.map((m) => ({ ...m, status: 'live' })));
    assert.match(tableOnly, /NVIDIA TEE/);
    assert.doesNotMatch(tableOnly, /venice/i);

    const { sets } = writeSitemaps({
      distDir,
      postsDir: join(ROOT, 'blog', 'posts'),
      contentDir: join(ROOT, 'content'),
    });
    assert.equal(sets['sitemap-uncensored.xml'].length, compiled.length);
    const sitemapIndex = readFileSync(join(distDir, 'sitemap.xml'), 'utf8');
    assert.match(sitemapIndex, /https:\/\/malibu\.tech\/sitemap-uncensored\.xml/);
    const uncensoredXml = readFileSync(join(distDir, 'sitemap-uncensored.xml'), 'utf8');
    assert.match(uncensoredXml, /https:\/\/malibu\.tech\/uncensored\/<\/loc>/);
    assert.match(uncensoredXml, /https:\/\/malibu\.tech\/uncensored\/private-tee-uncensored-ai\/<\/loc>/);
    assert.match(uncensoredXml, /<lastmod>2026-12-13<\/lastmod>/);
    assert.doesNotMatch(uncensoredXml, /\/uncensored\/shell\//);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('Phase 2 wires vite.config.js shell input, package.json scripts, public/llms.txt, and llms-full.txt', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts['seo:lint'], 'node scripts/seo-lint.mjs');
  assert.equal(pkg.scripts['seo:pages'], 'node scripts/build-seo.mjs');
  assert.match(pkg.scripts.build, /seo:pages.*sitemaps:build/);

  const viteCfg = readFileSync(join(ROOT, 'vite.config.js'), 'utf8');
  assert.match(viteCfg, /uncensoredShell:\s*resolve\(__dirname,\s*'uncensored\/shell\/index\.html'\)/);

  const llms = readFileSync(join(ROOT, 'public', 'llms.txt'), 'utf8');
  assert.match(llms, /https:\/\/malibu\.tech\/uncensored\//);
  assert.match(llms, /https:\/\/malibu\.tech\/uncensored\/abliterated-vs-uncensored\//);

  const fullTxt = renderLlmsFullTxt([], '2026-12-13T00:00:00Z');
  assert.match(fullTxt, /https:\/\/malibu\.tech\/uncensored\/crypto-usdc-x402-ai-api\//);
});

test('all hardcoded /models/<slug>/ links, cited catalog prices, docs, and feed routes match real repo sources', () => {
  const realSnapshot = JSON.parse(readFileSync(join(ROOT, 'src', 'data', 'live-snapshot.json'), 'utf8'));
  const realCatalog = buildPricingCatalog(realSnapshot);
  assert.ok(realCatalog.length >= 15);

  const mdDir = join(ROOT, 'content', 'uncensored');
  const mdFiles = readdirSync(mdDir).filter((f) => f.endsWith('.md'));
  for (const file of mdFiles) {
    const raw = readFileSync(join(mdDir, file), 'utf8');
    for (const m of raw.matchAll(/\/models\/([a-z0-9._-]+)\//gi)) {
      const slug = m[1];
      const item = findCatalogItemBySlug(realCatalog, slug);
      assert.ok(item, `${file}: expected catalog entry in real live-snapshot catalog for /models/${slug}/`);
      assert.equal(modelPageHref(item.id), `/models/${slug}/`, `${file}: canonical href mismatch for ${slug}`);
    }
    for (const d of raw.matchAll(/\/docs\/([a-z0-9/_-]+)/gi)) {
      assert.ok(existsSync(join(ROOT, 'docs', `${d[1]}.mdx`)), `${file}: missing docs/${d[1]}.mdx`);
    }
  }

  // Reconcile cited per-1M token rates in guides directly against real live-snapshot buildPricingCatalog output.
  const expectedPrices = [
    ['deepseek-v4.1-flash-uncensored', '$0.15', '$0.56'],
    ['deepseek-v4.1-flash-1214', '$0.099', '$0.395'],
    ['deepseek-v4.1-flash-1214-uncensored', '$0.14', '$0.48'],
    ['deepseek-v4.1-flash-1214-uncensored-tee', '$0.58', '$1.79'],
    ['glm-5.3-flash-uncensored', '$0.096', '$0.32'],
    ['glm-5.3-uncensored', '$1.29', '$2.69'],
    ['kimi-k3.1-pro-uncensored', '$1.74', '$3.48'],
    ['qwen-4-35b-uncensored', '$0.12', '$0.72'],
  ];
  for (const [slug, expectedIn, expectedOut] of expectedPrices) {
    const item = findCatalogItemBySlug(realCatalog, slug);
    assert.ok(item, `Missing ${slug} in real catalog`);
    assert.equal(item.price?.prompt, expectedIn, `${slug} prompt rate drift`);
    assert.equal(item.price?.completion, expectedOut, `${slug} completion rate drift`);
  }

  // Verify Phase 3 Mintlify client integration guides exist and are registered in docs/docs.json.
  const docsCfg = JSON.parse(readFileSync(join(ROOT, 'docs', 'docs.json'), 'utf8'));
  const routerGroup = docsCfg.navigation.groups.find((g) => g.group === 'Router & API');
  for (const guide of ['guides/sillytavern', 'guides/janitor-ai', 'guides/openwebui-librechat', 'guides/coding-agents-uncensored', 'guides/freebuff-freemilk']) {
    assert.ok(existsSync(join(ROOT, 'docs', `${guide}.mdx`)), `Missing docs/${guide}.mdx`);
    assert.ok(routerGroup.pages.includes(guide), `Missing ${guide} in docs/docs.json`);
  }

  const starter = WHOLESALE_TIERS.find((t) => t.id === 'starter');
  const builder = WHOLESALE_TIERS.find((t) => t.id === 'builder');
  assert.ok(starter.highlights.some((h) => h.includes('$0.135 / $0.510')));
  assert.ok(builder.highlights.some((h) => h.includes('$0.128 / $0.485') && h.includes('$0.082 / $0.280')));

  // Verify non-model links referenced in guides exist as repo routes/rewrites/outputs.
  assert.ok(existsSync(join(ROOT, 'public', 'SETUP.md')));
  const vercelCfg = readFileSync(join(ROOT, 'vercel.json'), 'utf8');
  assert.match(vercelCfg, /\/pricing-index\.json/);
  assert.match(vercelCfg, /\/pricing-index\.csv/);
  assert.match(vercelCfg, /\/model-health\.json/);
  const modelBuilderSrc = readFileSync(join(ROOT, 'scripts', 'build-seo-models.mjs'), 'utf8');
  assert.match(modelBuilderSrc, /llms-full\.txt/);
});
