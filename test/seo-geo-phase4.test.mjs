import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import {
  buildAffiliateSeoSnippets,
  escapeAttrHtml,
  normalizeRefCode,
  pickFeaturedPoolModel,
} from '../src/affiliate-seo-kit.mjs';
import { initSeoKit } from '../src/affiliate-page.mjs';
import { renderSeoPageHtml } from '../scripts/build-seo.mjs';
import { assertSingleGuideNavAddition } from '../scripts/validate-docs-guide-diff.mjs';
import { MODEL_CATALOG } from '../src/models-data.mjs';
import { FREE_DAILY_TOKENS, WHOLESALE_TIERS } from '../src/plans-data.mjs';
import { REFERRAL_WINDOW_DAYS } from '../src/referral-attribution.mjs';

const ROOT = process.cwd();

function unescapeHtmlEntities(str) {
  return str
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

test('normalizeRefCode and buildAffiliateSeoSnippets derive quota/plans/models cleanly without Infinity bugs', () => {
  assert.equal(normalizeRefCode(' Alice_Dev-1 '), 'alice_dev-1');
  assert.equal(normalizeRefCode('<script>alert(1)</script>'), '');
  assert.equal(escapeAttrHtml('"https://x?a=1&b=2"'), '&quot;https://x?a=1&amp;b=2&quot;');

  const custom = buildAffiliateSeoSnippets('CallMeCSZ');
  const featuredModel = pickFeaturedPoolModel(MODEL_CATALOG);
  assert.ok(featuredModel?.name);
  assert.equal(featuredModel.slug, 'glm-5.3-flash-uncensored');
  assert.doesNotMatch(featuredModel.slug, /-tee$/);
  assert.doesNotMatch(featuredModel.name, /\btee\b/i);
  assert.equal(custom.isCustom, true);
  assert.equal(custom.handle, 'callmecsz');
  assert.equal(custom.uncensoredUrl, 'https://malibu.tech/uncensored/?ref=callmecsz');
  assert.equal(custom.modelsUrl, 'https://malibu.tech/models/?ref=callmecsz');
  assert.equal(custom.plansUrl, 'https://malibu.tech/plans/?ref=callmecsz');
  assert.equal(custom.pricingFeedUrl, 'https://malibu.tech/pricing-index.json');
  assert.match(custom.htmlBadge, /rel="sponsored noopener noreferrer"/);
  assert.match(custom.htmlBadge, /eligible pool models/);
  assert.ok(custom.htmlBadge.includes(FREE_DAILY_TOKENS.toLocaleString('en-US')));
  assert.ok(custom.markdownSnippet.includes(featuredModel.name));
  assert.match(
    custom.markdownSnippet,
    new RegExp(`https://malibu\\.tech/models/${featuredModel.slug}/\\?ref=callmecsz`),
  );
  assert.doesNotMatch(custom.markdownSnippet, /\(90-day first-touch attribution\)/);
  assert.match(custom.markdownSnippet, /https:\/\/malibu\.tech\/models\/\?ref=callmecsz/);
  assert.match(custom.markdownSnippet, /https:\/\/malibu\.tech\/plans\/\?ref=callmecsz/);
  assert.match(custom.markdownSnippet, /https:\/\/malibu\.tech\/pricing-index\.json/);

  const teeSkipped = buildAffiliateSeoSnippets('creator', {
    catalog: [
      { slug: 'deepseek-v4.1-flash-1214-uncensored-tee', name: 'DeepSeek V4.1 TEE', kind: 'uncensored' },
      { slug: 'glm-5.3-flash-uncensored', name: 'GLM 5.3 Flash Uncensored', kind: 'uncensored' },
    ],
  });
  assert.doesNotMatch(teeSkipped.markdownSnippet, /including \[DeepSeek V4\.1 TEE\]/);
  assert.match(teeSkipped.markdownSnippet, /including \[GLM 5\.3 Flash Uncensored\]/);

  const noPlans = buildAffiliateSeoSnippets('creator', { plans: [], catalog: [] });
  assert.doesNotMatch(noPlans.markdownSnippet, /Infinity|Member Tiers|Malibu Plans/);

  const customDenom = buildAffiliateSeoSnippets('creator', {
    plans: [{ name: 'Starter Plan', priceUsd: 9, summary: 'Starter credits.' }],
    catalog: [],
  });
  assert.doesNotMatch(customDenom.markdownSnippet, /Base USDC|non-expiring universal credits/);

  const fallback = buildAffiliateSeoSnippets('bad<script>');
  assert.equal(fallback.isCustom, false);
  assert.equal(fallback.handle, 'your-handle');
  assert.equal(fallback.uncensoredUrl, 'https://malibu.tech/uncensored/');
  assert.doesNotMatch(fallback.htmlBadge, /\?ref=|your-handle|<script>/i);
});

test('affiliate/index.html #seo-kit matches buildAffiliateSeoSnippets and verifies 90-day + plan spendability claims', () => {
  assert.equal(REFERRAL_WINDOW_DAYS, 90);
  const publicTiers = WHOLESALE_TIERS.filter((t) => ['Starter Plan', 'Builder Plan', 'Pro Plan', 'Max Plan'].includes(t.name));
  assert.ok(publicTiers.length >= 4);
  assert.ok(publicTiers.every((t) => /100% remains spendable as non-expiring universal credits/i.test(t.summary)));

  const html = readFileSync(join(ROOT, 'affiliate', 'index.html'), 'utf8');
  assert.match(html, /id="seo-kit"/);
  assert.match(html, /id="seo-kit-ref"/);
  assert.match(html, /rel=&quot;sponsored noopener noreferrer&quot;/);
  assert.match(html, /\/pricing-index\.json/);

  const defaults = buildAffiliateSeoSnippets('');
  const htmlMatch = html.match(/<code id="seo-kit-html-out">([\s\S]*?)<\/code>/);
  const mdMatch = html.match(/<code id="seo-kit-md-out">([\s\S]*?)<\/code>/);
  assert.ok(htmlMatch && mdMatch);
  assert.equal(unescapeHtmlEntities(htmlMatch[1]), defaults.htmlBadge);
  assert.equal(unescapeHtmlEntities(mdMatch[1]), defaults.markdownSnippet);

  const seoKitSlice = html.slice(html.indexOf('id="seo-kit"'), html.indexOf('<!-- FAQ -->'));
  assert.doesNotMatch(seoKitSlice, /[\u2014\u2013\u2018\u2019\u201C\u201D]|Wholesale Pass/i);

  const navJs = readFileSync(join(ROOT, 'src', 'nav.js'), 'utf8');
  assert.match(navJs, /captureFirstTouchReferral\s*\(/);
  for (const relPath of [
    join('uncensored', 'shell', 'index.html'),
    join('models', 'index.html'),
    join('plans', 'index.html'),
  ]) {
    const pageHtml = readFileSync(join(ROOT, relPath), 'utf8');
    assert.match(pageHtml, /<script\s+type="module"\s+src="\/src\/nav\.js"><\/script>/, `${relPath} must load /src/nav.js for ?ref= attribution`);
  }

  // Verify /uncensored/ index route compiles through Vite shell + build-seo while preserving /src/nav.js.
  const viteCfg = readFileSync(join(ROOT, 'vite.config.js'), 'utf8');
  assert.match(viteCfg, /uncensoredShell:\s*resolve\(__dirname,\s*'uncensored\/shell\/index\.html'\)/);
  assert.ok(existsSync(join(ROOT, 'content', 'uncensored', 'index.md')));
  const buildSeo = readFileSync(join(ROOT, 'scripts', 'build-seo.mjs'), 'utf8');
  assert.match(buildSeo, /join\(distDir,\s*'uncensored',\s*'shell',\s*'index\.html'\)/);
  assert.match(buildSeo, /join\(outBase,\s*'index\.html'\)/);
  const compiledUncensoredHtml = renderSeoPageHtml({
    shellHtml: readFileSync(join(ROOT, 'uncensored', 'shell', 'index.html'), 'utf8'),
    slug: 'index',
    meta: { title: 'Uncensored AI Models', description: 'Test description', updated: '2026-12-13' },
    body: 'Intro',
    catalog: [],
  });
  assert.match(compiledUncensoredHtml, /<script\s+type="module"\s+src="\/src\/nav\.js"><\/script>/);
});

test('blog-drip.yml isolates pre-build paths and deploy-time scripts emit only to dist/', () => {
  const wf = readFileSync(join(ROOT, '.github', 'workflows', 'blog-drip.yml'), 'utf8');
  assert.match(wf, /content_type:/);
  assert.match(wf, /- blog\s*\n\s*- uncensored\s*\n\s*- guide/);
  assert.match(wf, /persist-credentials:\s*false/);
  assert.match(wf, /# NO github_token on purpose/);
  assert.match(wf, /RESULT_TYPE=/);
  assert.match(wf, /git status --porcelain=v1 -z --untracked-files=all/);
  assert.match(wf, /npm run seo:lint/);
  assert.match(wf, /npm run docs:validate/);
  assert.match(wf, /npm run build/);
  assert.match(wf, /\^blog\/\(posts\/\[a-z0-9-\]\+\\\.md\|ideas\\\.md\)\$/);
  assert.match(wf, /content\/uncensored\/\$\{SLUG\}\.md/);
  assert.match(wf, /docs\/guides\/\$\{SLUG\}\.mdx/);
  assert.match(wf, /Disallowed pre-build path for/);

  const validateStart = wf.indexOf('- name: Validate and build draft');
  const assembleStart = wf.indexOf('- name: Assemble draft PR');
  const streakStart = wf.indexOf('- name: Failure streak');
  assert.ok(validateStart !== -1 && assembleStart > validateStart && streakStart > assembleStart);
  const validateBlock = wf.slice(validateStart, assembleStart);
  const assembleBlock = wf.slice(assembleStart, streakStart);
  assert.doesNotMatch(validateBlock, /GH_TOKEN|DRIP_PAT|secrets\.|github\.token/);
  assert.match(validateBlock, /validate-docs-guide-diff\.mjs/);
  assert.match(assembleBlock, /GH_TOKEN:\s*\$\{\{\s*secrets\.DRIP_PAT/);
  assert.doesNotMatch(assembleBlock, /vite build|npm run|blog-lint|seo:lint|docs:build/);

  const realDocsJson = JSON.parse(readFileSync(join(ROOT, 'docs', 'docs.json'), 'utf8'));
  const groups = realDocsJson.navigation?.groups || [];
  assert.ok(groups.length > 0);
  for (const g of groups) {
    assert.ok(g.pages.every((p) => typeof p === 'string'));
  }
  const withGuide = structuredClone(realDocsJson);
  const routerGroup = withGuide.navigation.groups.find((g) => g.group === 'Router & API');
  assert.ok(routerGroup);
  routerGroup.pages.push('guides/example-client');
  assert.doesNotThrow(() => assertSingleGuideNavAddition(realDocsJson, withGuide, 'example-client'));
  assert.throws(() => assertSingleGuideNavAddition(realDocsJson, realDocsJson, 'example-client'));
  const withMutatedTitle = structuredClone(withGuide);
  withMutatedTitle.name = 'Other';
  assert.throws(() => assertSingleGuideNavAddition(realDocsJson, withMutatedTitle, 'example-client'));

  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  for (const scriptName of ['blog:build', 'seo:lint', 'seo:pages', 'sitemaps:build', 'docs:validate', 'docs:build']) {
    assert.ok(pkg.scripts[scriptName], `Missing npm script ${scriptName}`);
  }
  assert.equal(pkg.scripts['blog:build'], 'node scripts/build-blog.mjs');
  assert.match(pkg.scripts.build, /blog:build.*vite build.*docs:build.*seo:models.*seo:pages.*sitemaps:build/);
  assert.equal(existsSync(join(ROOT, 'public', 'sitemap.xml')), false);

  const vercelCfg = readFileSync(join(ROOT, 'vercel.json'), 'utf8');
  assert.match(vercelCfg, /"source":\s*"\/pricing-index\.json"[\s\S]*?"destination":\s*"\/api\/pricing-index\?format=json"/);
  assert.ok(existsSync(join(ROOT, 'api', 'pricing-index.js')));

  // Confirm build scripts emit only to expected tracked paths (blog/, public/blog/) or dist/.
  const buildBlogSrc = readFileSync(join(ROOT, 'scripts', 'build-blog.mjs'), 'utf8');
  assert.doesNotMatch(buildBlogSrc, /sitemap\.xml/);
  const blogWriteTargets = [...buildBlogSrc.matchAll(/writeFileSync\(([^)]+\)),/g)].map((m) => m[1].trim());
  assert.deepEqual(blogWriteTargets, [
    "join(dir, 'index.html')",
    "join(blogDir, 'index.html')",
    "join(publicDir, 'blog', 'feed.xml')",
  ]);
  const buildSeoSrc = readFileSync(join(ROOT, 'scripts', 'build-seo.mjs'), 'utf8');
  assert.match(buildSeoSrc, /join\(distDir,\s*'uncensored'\)/);
  const buildSitemapsSrc = readFileSync(join(ROOT, 'scripts', 'build-sitemaps.mjs'), 'utf8');
  assert.match(buildSitemapsSrc, /join\(distDir,\s*'sitemap\.xml'\)/);
  const buildDocsSrc = readFileSync(join(ROOT, 'scripts', 'build-docs.mjs'), 'utf8');
  assert.match(buildDocsSrc, /join\([^)]*'dist',\s*'docs'\)/);
});

function makeFakeElement(initialValue = '') {
  const listeners = new Map();
  const attrs = new Map();
  return {
    value: initialValue,
    textContent: '',
    addEventListener(type, fn) {
      listeners.set(type, fn);
    },
    emit(type, ev = {}) {
      listeners.get(type)?.(ev);
    },
    setAttribute(name, val) {
      attrs.set(name, val);
    },
    getAttribute(name) {
      return attrs.get(name);
    },
  };
}

test('initSeoKit wires #aff-code-input, input events, and malibu:ref-change to DOM outputs', () => {
  const elements = new Map([
    ['aff-code-input', makeFakeElement('')],
    ['seo-kit-ref', makeFakeElement('')],
    ['seo-kit-uncensored-url', makeFakeElement()],
    ['seo-kit-html-out', makeFakeElement()],
    ['seo-kit-md-out', makeFakeElement()],
    ['seo-kit-open-hub', makeFakeElement()],
    ['seo-kit-copy-html', makeFakeElement()],
    ['seo-kit-copy-md', makeFakeElement()],
  ]);
  const winListeners = new Map();
  const fakeDoc = { getElementById: (id) => elements.get(id) ?? null };
  const fakeWin = {
    addEventListener: (type, fn) => winListeners.set(type, fn),
  };

  initSeoKit({ doc: fakeDoc, win: fakeWin });
  assert.equal(elements.get('seo-kit-uncensored-url').textContent, 'https://malibu.tech/uncensored/');
  assert.equal(elements.get('seo-kit-open-hub').getAttribute('href'), '/uncensored/');

  // Async wallet referral slug load triggers malibu:ref-change and updates empty kit input
  winListeners.get('malibu:ref-change')?.({ detail: { slug: 'CallMeCSZ' } });
  assert.equal(elements.get('seo-kit-ref').value, 'callmecsz');
  assert.equal(elements.get('seo-kit-uncensored-url').textContent, 'https://malibu.tech/uncensored/?ref=callmecsz');
  assert.equal(elements.get('seo-kit-open-hub').getAttribute('href'), '/uncensored/?ref=callmecsz');
  assert.match(elements.get('seo-kit-html-out').textContent, /https:\/\/malibu\.tech\/uncensored\/\?ref=callmecsz/);

  // Manual input overrides cleanly
  elements.get('seo-kit-ref').value = 'Alice_1';
  elements.get('seo-kit-ref').emit('input');
  assert.equal(elements.get('seo-kit-uncensored-url').textContent, 'https://malibu.tech/uncensored/?ref=alice_1');
  assert.match(elements.get('seo-kit-md-out').textContent, /https:\/\/malibu\.tech\/plans\/\?ref=alice_1/);
});
