import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { writeSitemaps } from '../scripts/build-sitemaps.mjs';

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

test('homepage exposes Organization, WebSite, and WebAPI JSON-LD alongside entity hero subtitle', () => {
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  const blocks = extractJsonLdBlocks(html);
  assert.ok(blocks.length >= 2, 'Expected Organization plus WebSite/WebAPI JSON-LD blocks on index.html');

  const types = new Set();
  for (const b of blocks) {
    if (b['@type']) types.add(b['@type']);
    if (Array.isArray(b['@graph'])) {
      for (const node of b['@graph']) {
        if (node['@type']) types.add(node['@type']);
        if (node['@type'] === 'WebAPI') {
          assert.equal(node.url, 'https://api.malibu.tech/v1');
          assert.equal(node.documentation, 'https://malibu.tech/openapi.json');
          assert.equal(node.termsOfService, 'https://malibu.tech/terms/');
        }
      }
    }
  }
  assert.ok(types.has('Organization'));
  assert.ok(types.has('WebSite'));
  assert.ok(types.has('WebAPI'));

  const subMatch = html.match(/<p class="hero-subtitle">([\s\S]*?)<\/p>/);
  assert.ok(subMatch, 'Missing .hero-subtitle on index.html');
  assert.match(subMatch[1], /OpenAI and Anthropic-compatible inference router/i);
  assert.match(subMatch[1], /1,000,000 free tokens per day/);
  assert.doesNotMatch(subMatch[1], /[\u2014\u2013\u2018\u2019\u201C\u201D]|Wholesale Pass/i);
});

test('/plans/ and /affiliate/ include valid FAQPage JSON-LD matching visible FAQ questions', () => {
  for (const [rel, expectedCount] of [['plans/index.html', 4], ['affiliate/index.html', 5]]) {
    const html = readFileSync(join(ROOT, rel), 'utf8');
    const blocks = extractJsonLdBlocks(html);
    const faq = blocks.find((b) => b['@type'] === 'FAQPage');
    assert.ok(faq, `${rel}: missing FAQPage JSON-LD`);
    assert.equal(faq.mainEntity.length, expectedCount, `${rel}: expected ${expectedCount} FAQ questions`);

    const visibleSummaries = [...html.matchAll(/<details class="(?:plans|aff)-faq-item"[^>]*>\s*<summary>\s*<span>([\s\S]*?)<\/span>/g)]
      .map((m) => m[1].trim());
    assert.equal(visibleSummaries.length, expectedCount, `${rel}: visible FAQ count mismatch`);
    faq.mainEntity.forEach((item, idx) => {
      assert.equal(item['@type'], 'Question');
      assert.equal(item.name, visibleSummaries[idx]);
      assert.equal(item.acceptedAnswer['@type'], 'Answer');
      assert.ok(item.acceptedAnswer.text.length >= 20);
    });
  }
});

test('all 10 /vs/ pages include dateModified, FAQPage JSON-LD, and populate sitemap-vs.xml <lastmod>', () => {
  const tmpDist = mkdtempSync(join(tmpdir(), 'malibu-vs-sitemap-'));
  try {
    for (const slug of VS_SLUGS) {
      const srcPath = join(ROOT, 'vs', slug, 'index.html');
      const html = readFileSync(srcPath, 'utf8');
      const blocks = extractJsonLdBlocks(html);
      const webPage = blocks.find((b) => b['@type'] === 'WebPage');
      const breadcrumb = blocks.find((b) => b['@type'] === 'BreadcrumbList');
      const faq = blocks.find((b) => b['@type'] === 'FAQPage');

      assert.ok(webPage, `${slug}: missing WebPage JSON-LD`);
      assert.equal(webPage.dateModified, '2026-12-13', `${slug}: missing WebPage dateModified`);
      assert.ok(breadcrumb, `${slug}: missing BreadcrumbList JSON-LD`);
      assert.ok(faq && faq.mainEntity.length === 2, `${slug}: expected 2-question FAQPage JSON-LD`);
      for (const q of faq.mainEntity) {
        assert.doesNotMatch(q.name + ' ' + q.acceptedAnswer.text, /[\u2014\u2013\u2018\u2019\u201C\u201D]|Wholesale Pass/i);
      }

      const outDir = join(tmpDist, 'vs', slug);
      mkdirSync(outDir, { recursive: true });
      copyFileSync(srcPath, join(outDir, 'index.html'));
    }

    mkdirSync(join(tmpDist, 'blog-posts'), { recursive: true });
    writeSitemaps({ distDir: tmpDist, postsDir: join(tmpDist, 'blog-posts'), contentDir: join(ROOT, 'content') });
    const sitemapVs = readFileSync(join(tmpDist, 'sitemap-vs.xml'), 'utf8');
    for (const slug of VS_SLUGS) {
      assert.match(
        sitemapVs,
        new RegExp(`<loc>https:\\/\\/malibu\\.tech\\/vs\\/${slug}\\/<\\/loc>\\s*<lastmod>2026-12-13<\\/lastmod>`),
        `sitemap-vs.xml missing <lastmod> for /vs/${slug}/`,
      );
    }
  } finally {
    rmSync(tmpDist, { recursive: true, force: true });
  }
});
