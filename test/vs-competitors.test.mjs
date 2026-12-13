import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { buildPricingCatalog } from '../src/models-data.mjs';
import { FREE_DAILY_TOKENS, WHOLESALE_TIERS } from '../src/plans-data.mjs';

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
    assert.doesNotMatch(html, /href="\/vs\/"\s+aria-current="page"/, `${slug}: footer /vs/ link should not carry aria-current`);
    assert.doesNotMatch(html, /[\u2014\u2013\u2018\u2019\u201C\u201D]|Wholesale Pass/i, `${slug}: contains forbidden punctuation or Wholesale Pass`);
    assert.doesNotMatch(html, BANNED_SLOP_RE, `${slug}: contains banned AI slop`);
    assert.doesNotMatch(html, STALE_TDX_RE, `${slug}: contains stale TDX wording`);
    assert.ok(vsIndexHtml.includes(`href="/vs/${slug}/"`), `vs/index.html missing card for ${slug}`);
    assert.ok(llmsTxt.includes(`https://malibu.tech/vs/${slug}/`), `public/llms.txt missing ${slug}`);
  }
});

test('quoted Malibu rates and plan tiers on new /vs/ pages match canonical plans-data and rate card', () => {
  assert.equal(FREE_DAILY_TOKENS, 1_000_000);
  const snapshot = JSON.parse(readFileSync(join(ROOT, 'src', 'data', 'live-snapshot.json'), 'utf8'));
  const catalog = buildPricingCatalog(snapshot);
  const byId = new Map(catalog.map((m) => [m.id, m]));

  assert.equal(byId.get('glm-5.3-flash-uncensored')?.price?.prompt, '$0.096');
  assert.equal(byId.get('glm-5.3-flash-uncensored')?.price?.completion, '$0.32');
  assert.equal(byId.get('deepseek-v4.1-flash-uncensored')?.price?.prompt, '$0.12');
  assert.equal(byId.get('deepseek-v4.1-flash-uncensored')?.price?.completion, '$0.48');
  assert.equal(byId.get('deepseek-v4.1-flash-uncensored-tee')?.price?.prompt, '$0.29');
  assert.equal(byId.get('deepseek-v4.1-flash-uncensored-tee')?.price?.completion, '$1.19');
  assert.equal(byId.get('glm-5.3-uncensored')?.price?.prompt, '$1.25');
  assert.equal(byId.get('glm-5.3-uncensored')?.price?.completion, '$3.15');

  const starter = WHOLESALE_TIERS.find((t) => t.id === 'starter');
  const builder = WHOLESALE_TIERS.find((t) => t.id === 'builder');
  assert.equal(starter?.priceUsd, 9);
  assert.equal(builder?.priceUsd, 19);
  assert.ok(starter?.highlights?.some((h) => h.includes('$0.095 / $0.440')), 'Starter Plan $0.095 / $0.440 highlight missing');
  assert.ok(builder?.highlights?.some((h) => h.includes('$0.080 / $0.420') && h.includes('$0.082 / $0.280')), 'Builder Plan highlights missing');

  const unrestrictableHtml = readFileSync(join(ROOT, 'vs', 'unrestrictable', 'index.html'), 'utf8');
  assert.match(unrestrictableHtml, /\$0\.096 \/ \$0\.320/);
  assert.match(unrestrictableHtml, /\$0\.120 \/ \$0\.480/);
  assert.match(unrestrictableHtml, /\$0\.080 \/ \$0\.420/);
  assert.match(unrestrictableHtml, /\$1\.250 \/ \$3\.150/);
  assert.match(unrestrictableHtml, /DeepSeek V4\.1 Flash Uncensored TEE/);

  const openrouterHtml = readFileSync(join(ROOT, 'vs', 'openrouter', 'index.html'), 'utf8');
  assert.match(openrouterHtml, /\$0\.014\/\$0\.105/);
  assert.match(openrouterHtml, /\$0\.080\/\$0\.420/);
  assert.match(openrouterHtml, /\$0\.082\/\$0\.280/);
  assert.match(openrouterHtml, /\$0\.29\/\$1\.19/);

  const featherlessHtml = readFileSync(join(ROOT, 'vs', 'featherless', 'index.html'), 'utf8');
  assert.match(featherlessHtml, /Starter Plan \(\$0\.095\/\$0\.440/);
  assert.match(featherlessHtml, /Builder Plan \(\$0\.080\/\$0\.420/);
  assert.match(featherlessHtml, /\$0\.082\/\$0\.280 on Qwen 4 35B Uncensored/);
  assert.match(featherlessHtml, /1,048,576 tokens/);
  assert.match(featherlessHtml, /DeepSeek V4\.1 Flash Uncensored TEE/);
});
