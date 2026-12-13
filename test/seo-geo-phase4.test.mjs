import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { buildAffiliateSeoSnippets, escapeAttrHtml, normalizeRefCode } from '../src/affiliate-seo-kit.mjs';

const ROOT = process.cwd();

test('normalizeRefCode and buildAffiliateSeoSnippets generate safe sponsored referral snippets', () => {
  assert.equal(normalizeRefCode(' Alice_Dev-1 '), 'alice_dev-1');
  assert.equal(normalizeRefCode('<script>alert(1)</script>'), '');
  assert.equal(escapeAttrHtml('"https://x?a=1&b=2"'), '&quot;https://x?a=1&amp;b=2&quot;');

  const custom = buildAffiliateSeoSnippets('CallMeCSZ');
  assert.equal(custom.isCustom, true);
  assert.equal(custom.handle, 'callmecsz');
  assert.equal(custom.uncensoredUrl, 'https://malibu.tech/uncensored/?ref=callmecsz');
  assert.equal(custom.modelsUrl, 'https://malibu.tech/models/?ref=callmecsz');
  assert.equal(custom.pricingFeedUrl, 'https://malibu.tech/pricing-index.json');
  assert.match(custom.htmlBadge, /rel="sponsored noopener noreferrer"/);
  assert.match(custom.htmlBadge, /https:\/\/malibu\.tech\/uncensored\/\?ref=callmecsz/);
  assert.match(custom.markdownSnippet, /https:\/\/malibu\.tech\/models\/\?ref=callmecsz/);
  assert.match(custom.markdownSnippet, /https:\/\/malibu\.tech\/pricing-index\.json/);

  const fallback = buildAffiliateSeoSnippets('bad<script>');
  assert.equal(fallback.isCustom, false);
  assert.equal(fallback.handle, 'your-handle');
  assert.doesNotMatch(fallback.htmlBadge, /<script>/i);
});

test('affiliate/index.html renders #seo-kit cleanly without forbidden terms or em dashes', () => {
  const html = readFileSync(join(ROOT, 'affiliate', 'index.html'), 'utf8');
  assert.match(html, /id="seo-kit"/);
  assert.match(html, /id="seo-kit-ref"/);
  assert.match(html, /id="seo-kit-html-out"/);
  assert.match(html, /id="seo-kit-md-out"/);
  assert.match(html, /rel=&quot;sponsored noopener noreferrer&quot;/);
  assert.match(html, /\/pricing-index\.json/);

  const seoKitSlice = html.slice(html.indexOf('id="seo-kit"'), html.indexOf('<!-- FAQ -->'));
  assert.doesNotMatch(seoKitSlice, /[\u2014\u2013\u2018\u2019\u201C\u201D]|Wholesale Pass/i);
});

test('blog-drip.yml consolidates blog, uncensored, and guide modes behind strict path isolation and security gates', () => {
  const wf = readFileSync(join(ROOT, '.github', 'workflows', 'blog-drip.yml'), 'utf8');
  assert.match(wf, /content_type:/);
  assert.match(wf, /- blog\s*\n\s*- uncensored\s*\n\s*- guide/);
  assert.match(wf, /persist-credentials:\s*false/);
  assert.match(wf, /# NO github_token on purpose/);
  assert.match(wf, /npm run seo:lint/);
  assert.match(wf, /npm run seo:pages/);
  assert.match(wf, /npm run sitemaps:build/);
  assert.match(wf, /npm run docs:validate/);
  assert.match(wf, /\^content\/uncensored\/\[a-z0-9-\]\+\\\.md\$/);
  assert.match(wf, /\^\(docs\/guides\/\[a-z0-9-\]\+\\\.mdx\$\|docs\/docs\\\.json\$\)/);
  assert.match(wf, /Disallowed modified path for/);
});
