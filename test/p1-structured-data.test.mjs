import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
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

const MONTHS = {
  january: '01', february: '02', march: '03', april: '04',
  may: '05', june: '06', july: '07', august: '08',
  september: '09', october: '10', november: '11', december: '12',
};

function parseVerifiedDateIso(html) {
  const m = html.match(/Verified\s+([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/);
  assert.ok(m, 'Missing visible Verified <Month> <Day>, <Year> stamp');
  const mm = MONTHS[m[1].toLowerCase()];
  assert.ok(mm, `Unknown month: ${m[1]}`);
  return `${m[3]}-${mm}-${m[2].padStart(2, '0')}`;
}

function extractJsonLdBlocks(html) {
  return [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map((m) => JSON.parse(m[1]));
}

function stripTags(html) {
  return html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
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

test('/plans/ and /affiliate/ include valid FAQPage JSON-LD matching visible FAQ questions and answers verbatim', () => {
  for (const [rel, expectedCount] of [['plans/index.html', 4], ['affiliate/index.html', 5]]) {
    const html = readFileSync(join(ROOT, rel), 'utf8');
    const blocks = extractJsonLdBlocks(html);
    const faq = blocks.find((b) => b['@type'] === 'FAQPage');
    assert.ok(faq, `${rel}: missing FAQPage JSON-LD`);
    assert.equal(faq.mainEntity.length, expectedCount, `${rel}: expected ${expectedCount} FAQ questions`);

    const visibleItems = [
      ...html.matchAll(/<details class="(?:plans|aff)-faq-item"[^>]*>\s*<summary>\s*<span>([\s\S]*?)<\/span>[\s\S]*?<\/summary>\s*<p class="(?:plans|aff)-faq-answer">([\s\S]*?)<\/p>/g),
    ].map((m) => ({
      question: stripTags(m[1]),
      answer: stripTags(m[2]),
    }));

    assert.equal(visibleItems.length, expectedCount, `${rel}: visible FAQ item count mismatch`);
    faq.mainEntity.forEach((item, idx) => {
      assert.equal(item['@type'], 'Question');
      assert.equal(item.name, visibleItems[idx].question);
      assert.equal(item.acceptedAnswer['@type'], 'Answer');
      assert.equal(item.acceptedAnswer.text, visibleItems[idx].answer);
    });
  }
});

test('all 10 /vs/ pages match visible Verified dateModified, include FAQPage JSON-LD, and populate sitemap-vs.xml <lastmod>', () => {
  const buildSitemapsSrc = readFileSync(join(ROOT, 'scripts', 'build-sitemaps.mjs'), 'utf8');
  assert.match(buildSitemapsSrc, /parseHtmlDateModified/);

  const tmpDist = mkdtempSync(join(tmpdir(), 'malibu-vs-sitemap-'));
  try {
    for (const slug of VS_SLUGS) {
      const srcPath = join(ROOT, 'vs', slug, 'index.html');
      const html = readFileSync(srcPath, 'utf8');
      const expectedDate = parseVerifiedDateIso(html);
      const blocks = extractJsonLdBlocks(html);
      const webPage = blocks.find((b) => b['@type'] === 'WebPage');
      const breadcrumb = blocks.find((b) => b['@type'] === 'BreadcrumbList');
      const faq = blocks.find((b) => b['@type'] === 'FAQPage');

      assert.ok(webPage, `${slug}: missing WebPage JSON-LD`);
      assert.equal(webPage.dateModified, expectedDate, `${slug}: WebPage.dateModified must match visible Verified stamp (${expectedDate})`);
      assert.ok(breadcrumb, `${slug}: missing BreadcrumbList JSON-LD`);
      assert.ok(faq && faq.mainEntity.length === 2, `${slug}: expected 2-question FAQPage JSON-LD`);
      for (const q of faq.mainEntity) {
        assert.doesNotMatch(`${q.name} ${q.acceptedAnswer.text}`, /[\u2014\u2013\u2018\u2019\u201C\u201D]|Wholesale Pass/i);
      }

      const outDir = join(tmpDist, 'vs', slug);
      mkdirSync(outDir, { recursive: true });
      copyFileSync(srcPath, join(outDir, 'index.html'));
    }

    mkdirSync(join(tmpDist, 'blog-posts'), { recursive: true });
    writeSitemaps({ distDir: tmpDist, postsDir: join(tmpDist, 'blog-posts'), contentDir: join(ROOT, 'content') });
    const sitemapVs = readFileSync(join(tmpDist, 'sitemap-vs.xml'), 'utf8');
    for (const slug of VS_SLUGS) {
      const html = readFileSync(join(ROOT, 'vs', slug, 'index.html'), 'utf8');
      const expectedDate = parseVerifiedDateIso(html);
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
