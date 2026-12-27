import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { buildPricingCatalog } from '../src/models-data.mjs';
import { FREE_DAILY_TOKENS, MEMBER_COVERED_MODELS, UNLIMITED_PLAN } from '../src/plans-data.mjs';
import { DEEPSEEK_BENCHMARK_CHECKED_DATE } from '../src/pricing-benchmarks.mjs';
import { COMPARISON_PAGES, CODING_PLAN_SLUG } from '../src/comparison-cluster-data.mjs';
import { MODEL_LANDING_PAGES } from '../src/model-landing-data.mjs';
import { PERSONA_PAGES, PERSONA_UPDATED } from '../src/persona-pages-data.mjs';
import { compilePersonaPages, personaEntries, renderPersonaPageHtml } from '../scripts/build-persona-pages.mjs';
import { renderCodingPlanHtml } from '../scripts/build-coding-plan.mjs';
import { renderModelLandingHtml } from '../scripts/build-model-landing.mjs';
import { transformLiveHtml } from '../scripts/prerender-live.mjs';
import { writeSitemaps } from '../scripts/build-sitemaps.mjs';

const ROOT = process.cwd();
const SHELL = `<!doctype html><html><head>
<meta name="robots" content="noindex, follow" />
<meta name="description" content="shell" />
<title>Shell</title>
<!--seo:meta-->
</head><body><main><!--seo:content--></main></body></html>`;

const BANNED_SLOP_RE = /\b(delve|tapestry|testament|landscape|paradigm|synergy|unlock|elevate|unleash|beacon|cornerstone|revolutionize|game-changer|game-changing|cutting-edge|state-of-the-art|next-generation|bleeding-edge|seamless|seamlessly|robust|leverage|utilize|holistic|groundbreaking|transformative|supercharge|harness|foster|empower|streamline|facilitate)\b/i;
const RETIRED_NAMING_RE = /Wholesale Pass|Malibu Plans|\b(?:Starter|Builder|Pro|Max) Plan\b/;
const FALSE_EXPIRY_RE = /non-expiring (?:Member Tiers?|Starter|Builder|Pro|Max|(?:\w+ )?plans?)\b|Member Tiers? allowances?|plans never expire/i;
const scrubAllowedProductNames = (text) => String(text).replace(/deepseek[- ]harness/gi, '');

test('src/persona-pages-data.mjs holds no hardcoded Malibu token rates and follows copy rules', () => {
  const src = readFileSync(join(ROOT, 'src', 'persona-pages-data.mjs'), 'utf8');
  // Plan prices come from plans-data / unlimited-config; token rates ($0.xx) must never appear.
  assert.doesNotMatch(src, /\$\d+\.\d+/, 'persona-pages-data.mjs must not hardcode decimal token rates');
  assert.doesNotMatch(src, /[\u2014\u2013\u2018\u2019\u201C\u201D]/, 'persona-pages-data.mjs must not use em/en dashes or curly quotes');
  assert.doesNotMatch(src, RETIRED_NAMING_RE, 'persona-pages-data.mjs uses retired plan naming');
  assert.doesNotMatch(src, FALSE_EXPIRY_RE, 'persona-pages-data.mjs makes false expiry claim');
  assert.doesNotMatch(scrubAllowedProductNames(src), BANNED_SLOP_RE, 'persona-pages-data.mjs contains banned AI slop');
});

test('all 4 persona pages compile with live catalog rates, strict TEE isolation, JSON-LD, and clean copy', () => {
  const snapshot = JSON.parse(readFileSync(join(ROOT, 'src', 'data', 'live-snapshot.json'), 'utf8'));
  const catalog = buildPricingCatalog(snapshot);

  assert.deepEqual(
    PERSONA_PAGES.map((p) => p.slug),
    ['coding-agents', 'students', 'founders', 'api-developers'],
  );

  for (const page of PERSONA_PAGES) {
    const warnings = [];
    const html = renderPersonaPageHtml({ shellHtml: SHELL, page, catalog, warn: (m) => warnings.push(m) });
    assert.deepEqual(warnings, [], `${page.slug}: unexpected warnings: ${warnings.join('; ')}`);
    assert.ok(html.includes(`href="https://malibu.tech/${page.slug}/"`), `${page.slug}: missing canonical`);
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, `${page.slug}: must have exactly 1 <h1>`);
    assert.doesNotMatch(html, /noindex/, `${page.slug}: must not be noindex`);
    assert.ok(html.includes('"@type":"WebPage"'), `${page.slug}: missing WebPage JSON-LD`);
    assert.ok(html.includes('"@type":"BreadcrumbList"'), `${page.slug}: missing BreadcrumbList JSON-LD`);
    assert.ok(html.includes('"@type":"FAQPage"'), `${page.slug}: missing FAQPage JSON-LD`);
    assert.ok(html.includes('data-token-mix-data'), `${page.slug}: missing token-mix calculator`);
    assert.ok(html.includes('data-uhub-tabs'), `${page.slug}: missing quickstart snippet tabs`);

    const proseHtml = html.replace(/<(?:td|span)[^>]*>—<\/(?:td|span)>/g, '');
    assert.doesNotMatch(proseHtml, /[\u2014\u2013\u2018\u2019\u201C\u201D]/, `${page.slug}: forbidden dashes or curly quotes`);
    assert.doesNotMatch(proseHtml, RETIRED_NAMING_RE, `${page.slug}: retired plan naming`);
    assert.doesNotMatch(proseHtml, FALSE_EXPIRY_RE, `${page.slug}: false expiry claim`);
    assert.doesNotMatch(scrubAllowedProductNames(proseHtml), BANNED_SLOP_RE, `${page.slug}: banned AI slop`);

    // Every declared model ID must resolve with matching TEE flag.
    const entries = personaEntries(page, catalog, { warn: null });
    assert.equal(entries.length, page.modelIds.length, `${page.slug}: some modelIds missing from snapshot`);
    for (const entry of entries) {
      assert.ok(html.includes(`<code>${entry.id}</code>`), `${page.slug}: missing row for ${entry.id}`);
    }
    // Cross-links to sibling persona pages (self omitted from cluster nav).
    const clusterNav = html.match(/<nav class="ml-cluster"[\s\S]*?<\/nav>/)?.[0] || '';
    assert.ok(clusterNav.includes('Guides by use case'), `${page.slug}: missing separate use-case nav row`);
    assert.doesNotMatch(clusterNav, new RegExp(`href="/${page.slug}/"`), `${page.slug}: cluster nav should omit self`);
    for (const sibling of PERSONA_PAGES.filter((p) => p.slug !== page.slug)) {
      assert.ok(clusterNav.includes(`href="/${sibling.slug}/"`), `${page.slug}: missing sibling link to /${sibling.slug}/`);
    }
  }

  // Coding agents page links to /deepseek-coding-plan/ and key integration docs.
  const codingHtml = renderPersonaPageHtml({
    shellHtml: SHELL,
    page: PERSONA_PAGES.find((p) => p.slug === 'coding-agents'),
    catalog,
    warn: null,
  });
  for (const href of [
    '/deepseek-coding-plan/',
    'docs/integrations/claude-code',
    'docs/integrations/codex-cli',
    'docs/integrations/opencode',
    'docs/integrations/cline',
    'docs/integrations/cursor',
    'docs/integrations/hermes',
  ]) {
    assert.ok(codingHtml.includes(href), `coding-agents missing link ${href}`);
  }

  // Students page mentions free daily quota and HTTP 429 safe cap.
  const studentsHtml = renderPersonaPageHtml({
    shellHtml: SHELL,
    page: PERSONA_PAGES.find((p) => p.slug === 'students'),
    catalog,
    warn: null,
  });
  assert.ok(studentsHtml.includes(FREE_DAILY_TOKENS.toLocaleString('en-US')), 'students missing FREE_DAILY_TOKENS');
  assert.ok(studentsHtml.includes('429'), 'students missing HTTP 429 cap note');

  // Repricing a catalog entry updates rendered HTML (no hardcoded Malibu token rates).
  const apiDevPage = PERSONA_PAGES.find((p) => p.slug === 'api-developers');
  const repricedCatalog = catalog.map((m) => (m.id === 'deepseek-v4.1-flash-1214'
    ? { ...m, price: { ...m.price, prompt: '$0.077', completion: '$0.288', cached: '$0.001' } }
    : m));
  const repricedHtml = renderPersonaPageHtml({ shellHtml: SHELL, page: apiDevPage, catalog: repricedCatalog, warn: null });
  assert.ok(repricedHtml.includes('$0.077'), 'repriced prompt rate must appear in HTML');
  assert.ok(repricedHtml.includes('$0.288'), 'repriced completion rate must appear in HTML');

  // Strict TEE isolation: removing a -tee entry drops it and warns instead of substituting non-TEE.
  const foundersPage = PERSONA_PAGES.find((p) => p.slug === 'founders');
  const teeWarnings = [];
  const withoutTee = renderPersonaPageHtml({
    shellHtml: SHELL,
    page: foundersPage,
    catalog: catalog.filter((m) => m.id !== 'deepseek-v4.1-flash-1214-uncensored-tee'),
    warn: (m) => teeWarnings.push(m),
  });
  assert.ok(teeWarnings.some((w) => w.includes('deepseek-v4.1-flash-1214-uncensored-tee')), 'missing -tee model must warn');
  assert.doesNotMatch(withoutTee, /<code>deepseek-v4\.1-flash-1214-uncensored-tee<\/code>/, 'missing -tee row must be dropped');
});

test('persona pages are cross-linked across cluster hubs, llms.txt, model landing pages, and sitemap-core.xml', () => {
  const snapshot = JSON.parse(readFileSync(join(ROOT, 'src', 'data', 'live-snapshot.json'), 'utf8'));
  const catalog = buildPricingCatalog(snapshot);
  const vsIndexHtml = readFileSync(join(ROOT, 'vs', 'index.html'), 'utf8');
  const llmsTxt = readFileSync(join(ROOT, 'public', 'llms.txt'), 'utf8');
  const codingPlanHtml = renderCodingPlanHtml({ shellHtml: SHELL, catalog });

  for (const page of PERSONA_PAGES) {
    assert.ok(vsIndexHtml.includes(`href="/${page.slug}/"`), `vs/index.html missing /${page.slug}/`);
    assert.ok(llmsTxt.includes(`https://malibu.tech/${page.slug}/`), `public/llms.txt missing /${page.slug}/`);
    assert.ok(codingPlanHtml.includes(`href="/${page.slug}/"`), `deepseek-coding-plan missing /${page.slug}/`);
  }

  for (const modelPage of MODEL_LANDING_PAGES) {
    const html = renderModelLandingHtml({ shellHtml: SHELL, page: modelPage, catalog, warn: null });
    for (const page of PERSONA_PAGES) {
      assert.ok(html.includes(`href="/${page.slug}/"`), `${modelPage.slug} missing /${page.slug}/`);
    }
  }

  const dist = mkdtempSync(join(tmpdir(), 'malibu-persona-'));
  try {
    const routes = compilePersonaPages({ distDir: dist, catalog, shellHtml: SHELL, warn: null });
    assert.deepEqual(routes, PERSONA_PAGES.map((p) => `/${p.slug}/`));
    const { sets } = writeSitemaps({ distDir: dist, postsDir: null, contentDir: null });
    const coreEntries = sets['sitemap-core.xml'];
    for (const page of PERSONA_PAGES) {
      const hit = coreEntries.find((e) => e.loc === `https://malibu.tech/${page.slug}/`);
      assert.ok(hit, `sitemap-core.xml missing /${page.slug}/`);
      assert.equal(hit.lastmod, PERSONA_UPDATED);
    }
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});

test('PR #603 follow-ups: derived TrustedRouter seat price and DeepSeek Official API Dec 22 benchmark note', () => {
  const snapshot = JSON.parse(readFileSync(join(ROOT, 'src', 'data', 'live-snapshot.json'), 'utf8'));
  const catalog = buildPricingCatalog(snapshot);

  const vsIndexHtml = readFileSync(join(ROOT, 'vs', 'index.html'), 'utf8');
  assert.match(
    vsIndexHtml,
    /TrustedRouter[\s\S]{0,400}<!--live:unlimited-seat-price-->\$\d+\/mo<!--\/live:unlimited-seat-price-->/,
    'vs/index.html TrustedRouter card must use <!--live:unlimited-seat-price--> marker',
  );
  const renderedVs = transformLiveHtml(vsIndexHtml, snapshot);
  assert.ok(
    renderedVs.includes(`<!--live:unlimited-seat-price-->$${UNLIMITED_PLAN.priceUsd}/mo<!--/live:unlimited-seat-price-->`),
    'transformLiveHtml must fill unlimited-seat-price from UNLIMITED_PLAN.priceUsd',
  );

  const codingPlanHtml = renderCodingPlanHtml({ shellHtml: SHELL, catalog });
  assert.ok(
    codingPlanHtml.includes(`DeepSeek Official API`) && codingPlanHtml.includes(`checked ${DEEPSEEK_BENCHMARK_CHECKED_DATE}`),
    'deepseek-coding-plan matrix must show the Dec 22 checked date for DeepSeek Official API',
  );
});

test('persona variantNotes, relative links, factual references, and llms.txt stay tied to sources of truth', () => {
  const coveredSlugs = new Set(MEMBER_COVERED_MODELS.map((m) => m.slug));
  for (const page of PERSONA_PAGES) {
    // Internal links use root-relative paths so staging/preview builds work.
    for (const link of [page.ctaPrimary, page.ctaSecondary, page.bottomCta.primary, page.bottomCta.secondary, ...page.related]) {
      assert.doesNotMatch(link.href, /^https:\/\/malibu\.tech(\/|$)/, `${page.slug}: use root-relative path instead of ${link.href}`);
    }
    // Every Member Tiers / Unlimited note must match plans-data.
    for (const [id, note] of Object.entries(page.variantNotes)) {
      assert.equal(note.includes('Covered by Member Tiers.'), coveredSlugs.has(id), `${page.slug}: Member Tiers note mismatch for ${id}`);
      assert.equal(note.includes('Unlimited Plan.'), id === UNLIMITED_PLAN.model, `${page.slug}: Unlimited Plan note mismatch for ${id}`);
    }
  }

  // llms.txt coding-agents line must match UNLIMITED_PLAN.
  const llmsTxt = readFileSync(join(ROOT, 'public', 'llms.txt'), 'utf8');
  assert.ok(
    llmsTxt.includes(`Unlimited ($${UNLIMITED_PLAN.priceUsd}/seat/mo, ${UNLIMITED_PLAN.maxConcurrentSlots} streams)`),
    'public/llms.txt coding-agents line must match UNLIMITED_PLAN',
  );

  // Confirm every internal persona related link resolves to a source file, compiled route, or vercel.json rewrite.
  const vercelCfg = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'));
  const rewrites = new Set((vercelCfg.rewrites || []).map((r) => r.source));
  const compiledSlugs = new Set([
    ...PERSONA_PAGES.map((p) => `/${p.slug}/`),
    ...COMPARISON_PAGES.map((p) => `/vs/${p.slug}/`),
    `/${CODING_PLAN_SLUG}/`,
  ]);
  for (const page of PERSONA_PAGES) {
    for (const link of page.related) {
      const href = link.href;
      if (/^https:\/\//.test(href) || compiledSlugs.has(href)) continue;
      if (href.startsWith('/docs/')) {
        assert.ok(existsSync(join(ROOT, `${href.slice(1)}.mdx`)), `${page.slug}: missing doc ${href}`);
      } else if (href.startsWith('/uncensored/') && href !== '/uncensored/') {
        const slug = href.replace(/^\/uncensored\/|\/$/g, '');
        assert.ok(existsSync(join(ROOT, 'content', 'uncensored', `${slug}.md`)), `${page.slug}: missing guide ${href}`);
      } else if (href.endsWith('.json')) {
        const hasPublic = existsSync(join(ROOT, 'public', href.slice(1)));
        assert.ok(hasPublic || rewrites.has(href), `${page.slug}: missing json feed ${href}`);
      } else {
        assert.ok(existsSync(join(ROOT, href.slice(1), 'index.html')), `${page.slug}: missing route ${href}`);
      }
    }
  }

  // Confirm key factual claims against their canonical docs/modules.
  const dailyFreeDocs = readFileSync(join(ROOT, 'docs', 'getting-started', 'daily-free-models.mdx'), 'utf8');
  for (const token of ['25 reqs/day', '100 reqs/day', '250 reqs/day', 'X-Malibu-Paid-Alternative']) {
    assert.ok(dailyFreeDocs.includes(token), `daily-free-models.mdx missing ${token}`);
  }
  const claudeCodeDoc = readFileSync(join(ROOT, 'docs', 'integrations', 'claude-code.mdx'), 'utf8');
  assert.ok(claudeCodeDoc.includes('malibu connect claude-code --model deepseek-v4.1-flash-1214'));
  const modelLandingSrc = readFileSync(join(ROOT, 'src', 'model-landing.mjs'), 'utf8');
  assert.ok(modelLandingSrc.includes('/api/model-verify'));
  const buildModelLandingSrc = readFileSync(join(ROOT, 'scripts', 'build-model-landing.mjs'), 'utf8');
  assert.ok(buildModelLandingSrc.includes('http://127.0.0.1:8473/v1'));
  assert.ok(buildModelLandingSrc.includes('400 ehbp_required'));
  // Confirm students pool models are actually apple_silicon in the snapshot catalog.
  const snapshot = JSON.parse(readFileSync(join(ROOT, 'src', 'data', 'live-snapshot.json'), 'utf8'));
  const byId = new Map(buildPricingCatalog(snapshot).map((m) => [m.id, m]));
  for (const id of ['glm-5.3-flash-uncensored', 'llama-3.2-3b-instruct', 'qwen3-8b']) {
    assert.equal(byId.get(id)?.source, 'apple_silicon', `${id} must be apple_silicon`);
  }

  // Zero key-like placeholder strings in persona snippets.
  const personaDataSrc = readFileSync(join(ROOT, 'src', 'persona-pages-data.mjs'), 'utf8');
  assert.doesNotMatch(personaDataSrc, /mp_your_key_here/);
});
