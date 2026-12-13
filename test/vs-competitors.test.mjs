import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const ROOT = process.cwd();
const BANNED_SLOP_RE = /\b(delve|tapestry|testament|landscape|paradigm|synergy|unlock|elevate|unleash|beacon|cornerstone|revolutionize|game-changer|game-changing|cutting-edge|state-of-the-art|next-generation|bleeding-edge|seamless|seamlessly|robust|leverage|utilize|holistic|groundbreaking|transformative|supercharge|harness)\b/i;
const STALE_TDX_RE = /live Intel TDX cutover[^\n]*pending|TDX cutover pending/i;

const COMPETITORS = [
  { slug: 'unrestrictable', name: 'Unrestrictable' },
  { slug: 'openrouter', name: 'OpenRouter' },
  { slug: 'featherless', name: 'Featherless AI' },
];

test('new /vs/ competitor comparison pages meet SEO, JSON-LD, primary source, and no-slop gates', () => {
  const vsIndexHtml = readFileSync(join(ROOT, 'vs', 'index.html'), 'utf8');
  const llmsTxt = readFileSync(join(ROOT, 'public', 'llms.txt'), 'utf8');

  for (const { slug, name } of COMPETITORS) {
    const html = readFileSync(join(ROOT, 'vs', slug, 'index.html'), 'utf8');
    assert.ok(html.includes(`href="https://malibu.tech/vs/${slug}/"`), `${slug}: missing canonical`);
    assert.ok(html.includes(`"@type": "WebPage"`), `${slug}: missing WebPage JSON-LD`);
    assert.ok(html.includes(`"@type": "BreadcrumbList"`), `${slug}: missing BreadcrumbList JSON-LD`);
    assert.ok(html.includes('Verified December 13, 2026'), `${slug}: missing Verified December 13, 2026`);
    assert.ok(html.includes(name), `${slug}: missing competitor name ${name}`);
    assert.doesNotMatch(html, /[\u2014\u2013\u2018\u2019\u201C\u201D]|Wholesale Pass/i, `${slug}: contains forbidden punctuation or Wholesale Pass`);
    assert.doesNotMatch(html, BANNED_SLOP_RE, `${slug}: contains banned AI slop`);
    assert.doesNotMatch(html, STALE_TDX_RE, `${slug}: contains stale TDX wording`);
    assert.ok(vsIndexHtml.includes(`href="/vs/${slug}/"`), `vs/index.html missing card for ${slug}`);
    assert.ok(llmsTxt.includes(`https://malibu.tech/vs/${slug}/`), `public/llms.txt missing ${slug}`);
  }
});
