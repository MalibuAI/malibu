import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { parseHtmlDateModified, writeSitemaps } from '../scripts/build-sitemaps.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const VS_SLUGS = [
  'boundless',
  'character-ai-api',
  'cloud-apis',
  'featherless',
  'maple',
  'nanogpt',
  'near-ai',
  'openrouter',
  'unrestrictable',
  'venice',
];

function extractJsonLdBlocks(html) {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map((m) => JSON.parse(m[1]));
}

function decodeBasicEntities(s) {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function stripTags(html) {
  return decodeBasicEntities(html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim());
}

function assertFaqParity(html, label, itemClass, answerClass, expectedCount) {
  const blocks = extractJsonLdBlocks(html);
  const faqBlocks = blocks.filter((b) => b['@type'] === 'FAQPage');
  assert.equal(faqBlocks.length, 1, `${label}: expected exactly 1 FAQPage JSON-LD block`);
  const faq = faqBlocks[0];
  assert.equal(faq.mainEntity.length, expectedCount, `${label}: expected ${expectedCount} FAQ questions`);

  const re = new RegExp(
    `<details class="${itemClass}"[^>]*>\\s*<summary>\\s*<span>([\\s\\S]*?)<\\/span>[\\s\\S]*?<\\/summary>\\s*<p class="${answerClass}">([\\s\\S]*?)<\\/p>`,
    'g',
  );
  const visibleItems = [...html.matchAll(re)].map((m) => ({
    question: stripTags(m[1]),
    answer: stripTags(m[2]),
  }));

  assert.equal(visibleItems.length, expectedCount, `${label}: visible FAQ item count mismatch`);
  faq.mainEntity.forEach((item, idx) => {
    assert.equal(item['@type'], 'Question');
    assert.equal(item.name, visibleItems[idx].question);
    assert.equal(item.acceptedAnswer['@type'], 'Answer');
    assert.equal(item.acceptedAnswer.text, visibleItems[idx].answer);
    assert.doesNotMatch(`${item.name} ${item.acceptedAnswer.text}`, /[\u2014\u2013\u2018\u2019\u201C\u201D]|Wholesale Pass/i);
  });
}

test('homepage exposes Organization, WebSite, and WebAPI JSON-LD alongside entity hero subtitle and existing docs/terms targets', () => {
  assert.ok(existsSync(join(ROOT, 'public', 'openapi.json')), 'Missing public/openapi.json referenced by WebAPI.documentation');
  assert.ok(existsSync(join(ROOT, 'terms', 'index.html')), 'Missing terms/index.html referenced by WebAPI.termsOfService');

  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  const blocks = extractJsonLdBlocks(html);
  assert.ok(blocks.length >= 2, 'Expected Organization plus WebSite/WebAPI JSON-LD blocks on index.html');

  const types = new Set();
  for (const b of blocks) {
    if (b['@type']) types.add(b['@type']);
    if (b['@type'] === 'Organization') {
      assert.equal(b['@id'], 'https://malibu.tech/#organization');
    }
    if (Array.isArray(b['@graph'])) {
      for (const node of b['@graph']) {
        if (node['@type']) types.add(node['@type']);
        if (node['@type'] === 'WebSite') {
          assert.equal(node.publisher['@id'], 'https://malibu.tech/#organization');
        }
        if (node['@type'] === 'WebAPI') {
          assert.equal(node.url, 'https://api.malibu.tech/v1');
          assert.equal(node.documentation, 'https://malibu.tech/openapi.json');
          assert.equal(node.termsOfService, 'https://malibu.tech/terms/');
          assert.equal(node.provider['@id'], 'https://malibu.tech/#organization');
        }
      }
    }
  }
  assert.ok(types.has('Organization'));
  assert.ok(types.has('WebSite'));
  assert.ok(types.has('WebAPI'));

  const subMatch = html.match(/<p class="hero-subtitle">([\s\S]*?)<\/p>/);
  assert.ok(subMatch, 'Missing .hero-subtitle on index.html');
  assert.match(subMatch[1], /Access Claude, GPT, Gemini and DeepSeek for less than official API prices\./);
  assert.match(subMatch[1], /Integrate into your app or code directly in your IDE\./);
  assert.doesNotMatch(subMatch[1], /[\u2014\u2013\u2018\u2019\u201C\u201D]|Wholesale Pass/i);
});

test('/plans/ and /affiliate/ include valid FAQPage JSON-LD matching visible FAQ questions and answers verbatim', () => {
  assertFaqParity(readFileSync(join(ROOT, 'plans', 'index.html'), 'utf8'), 'plans/index.html', 'plans-faq-item', 'plans-faq-answer', 5);
  assertFaqParity(readFileSync(join(ROOT, 'affiliate', 'index.html'), 'utf8'), 'affiliate/index.html', 'aff-faq-item', 'aff-faq-answer', 5);
});

test('all 10 /vs/ pages have visible FAQ parity and populate sitemap-vs.xml <lastmod> from visible Verified dates', () => {
  const tmpDist = mkdtempSync(join(tmpdir(), 'malibu-vs-sitemap-'));
  try {
    const datesBySlug = new Map();
    for (const slug of VS_SLUGS) {
      const srcPath = join(ROOT, 'vs', slug, 'index.html');
      const html = readFileSync(srcPath, 'utf8');
      const blocks = extractJsonLdBlocks(html);
      const webPage = blocks.find((b) => b['@type'] === 'WebPage');
      const breadcrumb = blocks.find((b) => b['@type'] === 'BreadcrumbList');
      const parsedDate = parseHtmlDateModified(srcPath, { fallbackVerified: true });

      assert.ok(webPage, `${slug}: missing WebPage JSON-LD`);
      assert.equal(parseHtmlDateModified(srcPath), null, `${slug}: Verified fallback should require opt-in`);
      assert.match(String(parsedDate || ''), /^\d{4}-\d{2}-\d{2}$/, `${slug}: missing parseable Verified date for sitemap <lastmod>`);
      assert.ok(breadcrumb, `${slug}: missing BreadcrumbList JSON-LD`);
      assertFaqParity(html, `vs/${slug}/index.html`, 'vs-faq-item', 'vs-faq-answer', 2);
      datesBySlug.set(slug, parsedDate);

      const outDir = join(tmpDist, 'vs', slug);
      mkdirSync(outDir, { recursive: true });
      copyFileSync(srcPath, join(outDir, 'index.html'));
    }

    const bodyOnlyHtml = join(tmpDist, 'body-only.html');
    writeFileSync(bodyOnlyHtml, '<p>Verified May 1, 2020 in table notes</p>');
    assert.equal(parseHtmlDateModified(bodyOnlyHtml, { fallbackVerified: true }), null);

    mkdirSync(join(tmpDist, 'blog-posts'), { recursive: true });
    writeSitemaps({ distDir: tmpDist, postsDir: join(tmpDist, 'blog-posts'), contentDir: join(ROOT, 'content') });
    const sitemapVs = readFileSync(join(tmpDist, 'sitemap-vs.xml'), 'utf8');
    for (const slug of VS_SLUGS) {
      const expectedDate = datesBySlug.get(slug);
      assert.match(
        sitemapVs,
        new RegExp(`<loc>https:\\/\\/malibu\\.tech\\/vs\\/${slug}\\/<\\/loc>\\s*<lastmod>${expectedDate}<\\/lastmod>`),
        `sitemap-vs.xml missing <lastmod>${expectedDate}</lastmod> for /vs/${slug}/`,
      );
    }
  } finally {
    rmSync(tmpDist, { recursive: true, force: true });
  }
});
