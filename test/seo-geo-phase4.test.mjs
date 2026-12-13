import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { buildAffiliateSeoSnippets, escapeAttrHtml, normalizeRefCode } from '../src/affiliate-seo-kit.mjs';
import { FREE_DAILY_TOKENS, WHOLESALE_TIERS } from '../src/plans-data.mjs';

const ROOT = process.cwd();

function unescapeHtmlEntities(str) {
  return str
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

test('normalizeRefCode and buildAffiliateSeoSnippets derive quota/plans dynamically with sponsored links', () => {
  assert.equal(normalizeRefCode(' Alice_Dev-1 '), 'alice_dev-1');
  assert.equal(normalizeRefCode('<script>alert(1)</script>'), '');
  assert.equal(escapeAttrHtml('"https://x?a=1&b=2"'), '&quot;https://x?a=1&amp;b=2&quot;');

  const custom = buildAffiliateSeoSnippets('CallMeCSZ');
  assert.equal(custom.isCustom, true);
  assert.equal(custom.handle, 'callmecsz');
  assert.equal(custom.uncensoredUrl, 'https://malibu.tech/uncensored/?ref=callmecsz');
  assert.equal(custom.modelsUrl, 'https://malibu.tech/models/?ref=callmecsz');
  assert.equal(custom.plansUrl, 'https://malibu.tech/plans/?ref=callmecsz');
  assert.equal(custom.pricingFeedUrl, 'https://malibu.tech/pricing-index.json');
  assert.match(custom.htmlBadge, /rel="sponsored noopener noreferrer"/);
  assert.ok(custom.htmlBadge.includes(FREE_DAILY_TOKENS.toLocaleString('en-US')));
  assert.match(custom.markdownSnippet, /https:\/\/malibu\.tech\/models\/\?ref=callmecsz/);
  assert.match(custom.markdownSnippet, /https:\/\/malibu\.tech\/plans\/\?ref=callmecsz/);
  assert.match(custom.markdownSnippet, /https:\/\/malibu\.tech\/pricing-index\.json/);

  const fallback = buildAffiliateSeoSnippets('bad<script>');
  assert.equal(fallback.isCustom, false);
  assert.equal(fallback.handle, 'your-handle');
  assert.doesNotMatch(fallback.htmlBadge, /<script>/i);
});

test('affiliate/index.html #seo-kit fallback matches buildAffiliateSeoSnippets byte-for-byte with zero forbidden copy', () => {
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
});

test('blog-drip.yml enforces NUL-delimited strict path isolation, routine protection, and lint gates', () => {
  const wf = readFileSync(join(ROOT, '.github', 'workflows', 'blog-drip.yml'), 'utf8');
  assert.match(wf, /content_type:/);
  assert.match(wf, /- blog\s*\n\s*- uncensored\s*\n\s*- guide/);
  assert.match(wf, /persist-credentials:\s*false/);
  assert.match(wf, /# NO github_token on purpose/);
  assert.match(wf, /RESULT_TYPE=/);
  assert.match(wf, /git status --porcelain=v1 -z --untracked-files=all/);
  assert.match(wf, /npm run seo:lint/);
  assert.match(wf, /npm run seo:pages/);
  assert.match(wf, /npm run sitemaps:build/);
  assert.match(wf, /npm run docs:validate/);
  assert.match(wf, /\^content\/uncensored\/\[a-z0-9-\]\+\\\.md\$/);
  assert.match(wf, /\^\(docs\/guides\/\[a-z0-9-\]\+\\\.mdx\$\|docs\/docs\\\.json\$\)/);
  assert.match(wf, /Disallowed modified path for/);

  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  for (const scriptName of ['blog:build', 'seo:lint', 'seo:pages', 'sitemaps:build', 'docs:validate', 'docs:build']) {
    assert.ok(pkg.scripts[scriptName], `Missing npm script ${scriptName}`);
  }

  // Confirm /pricing-index.json rewrite + handler exist and WHOLESALE_TIERS public plans span $9..$149.
  const vercelCfg = readFileSync(join(ROOT, 'vercel.json'), 'utf8');
  assert.match(vercelCfg, /"source":\s*"\/pricing-index\.json"[\s\S]*?"destination":\s*"\/api\/pricing-index\?format=json"/);
  assert.ok(existsSync(join(ROOT, 'api', 'pricing-index.js')));
  assert.deepEqual(
    WHOLESALE_TIERS.map((t) => [t.name, t.priceUsd]),
    [['Starter Plan', 9], ['Builder Plan', 19], ['Pro Plan', 49], ['Max Plan', 149]],
  );
  // Confirm blog-drip does not overwrite content/uncensored/index.md and build-blog writes only under blog/ or public/blog/.
  assert.match(wf, /Disallowed hub edit in uncensored drip mode/);
  const buildBlogSrc = readFileSync(join(ROOT, 'scripts', 'build-blog.mjs'), 'utf8');
  assert.doesNotMatch(buildBlogSrc, /sitemap\.xml/);
});
