import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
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

function fmtUsdVariants(raw) {
  const n = Number(String(raw || '').replace(/^\$/, ''));
  assert.ok(Number.isFinite(n), `Invalid USD rate: ${raw}`);
  return [n.toFixed(2), n.toFixed(3), String(n)].filter((v, i, arr) => arr.indexOf(v) === i);
}

function hasRatePair(html, entry) {
  const ins = fmtUsdVariants(entry?.price?.prompt);
  const outs = fmtUsdVariants(entry?.price?.completion);
  return ins.some((i) => outs.some((o) => html.includes(`$${i} / $${o}`) || html.includes(`$${i}/$${o}`)));
}

test('new /vs/ competitor comparison pages meet SEO, JSON-LD, vite emission, and no-slop gates', () => {
  const vsIndexHtml = readFileSync(join(ROOT, 'vs', 'index.html'), 'utf8');
  const llmsTxt = readFileSync(join(ROOT, 'public', 'llms.txt'), 'utf8');
  const viteCfg = readFileSync(join(ROOT, 'vite.config.js'), 'utf8');

  assert.match(viteCfg, /function vsInputs\(\)[\s\S]*readdirSync\(vsDir/);
  assert.match(viteCfg, /\.\.\.vsInputs\(\)/);
  assert.ok(existsSync(join(ROOT, 'public', 'SETUP.md')), 'public/SETUP.md missing');
  assert.ok(existsSync(join(ROOT, 'console', 'balance', 'index.html')), 'console/balance/index.html missing');
  assert.ok(existsSync(join(ROOT, 'docs', 'guides', 'sillytavern.mdx')), 'docs/guides/sillytavern.mdx missing');
  assert.ok(existsSync(join(ROOT, 'docs', 'guides', 'coding-agents-uncensored.mdx')), 'docs/guides/coding-agents-uncensored.mdx missing');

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

test('quoted Malibu rates and plan tiers on new /vs/ pages match derived catalog and plans-data values', () => {
  assert.equal(FREE_DAILY_TOKENS, 1_000_000);
  const snapshot = JSON.parse(readFileSync(join(ROOT, 'src', 'data', 'live-snapshot.json'), 'utf8'));
  const byId = new Map(buildPricingCatalog(snapshot).map((m) => [m.id, m]));

  const glmFlash = byId.get('glm-5.3-flash-uncensored');
  const dsUnc = byId.get('deepseek-v4.1-flash-uncensored');
  const dsTee = byId.get('deepseek-v4.1-flash-uncensored-tee');
  const glmLarge = byId.get('glm-5.3-uncensored');
  assert.ok(glmFlash && dsUnc && dsTee && glmLarge);

  const starter = WHOLESALE_TIERS.find((t) => t.id === 'starter');
  const builder = WHOLESALE_TIERS.find((t) => t.id === 'builder');
  assert.ok(starter?.priceUsd && builder?.priceUsd);

  const unrestrictableHtml = readFileSync(join(ROOT, 'vs', 'unrestrictable', 'index.html'), 'utf8');
  assert.ok(hasRatePair(unrestrictableHtml, glmFlash), 'unrestrictable missing glmFlash rate');
  assert.ok(hasRatePair(unrestrictableHtml, dsUnc), 'unrestrictable missing dsUnc rate');
  assert.ok(hasRatePair(unrestrictableHtml, dsTee), 'unrestrictable missing dsTee rate');
  assert.ok(hasRatePair(unrestrictableHtml, glmLarge), 'unrestrictable missing glmLarge rate');
  assert.match(unrestrictableHtml, /DeepSeek V4\.1 Flash Uncensored TEE/);

  const openrouterHtml = readFileSync(join(ROOT, 'vs', 'openrouter', 'index.html'), 'utf8');
  assert.ok(hasRatePair(openrouterHtml, dsTee), 'openrouter missing dsTee rate');
  assert.match(openrouterHtml, /GLM 5\.3 Flash Uncensored/);
  assert.doesNotMatch(openrouterHtml, /DeepSeek V4 Flash Abliterated|Qwen 3\.8 27B Uncensored/);

  const featherlessHtml = readFileSync(join(ROOT, 'vs', 'featherless', 'index.html'), 'utf8');
  assert.ok(hasRatePair(featherlessHtml, dsTee), 'featherless missing dsTee rate');
  assert.ok(featherlessHtml.includes(`$${starter.priceUsd} Starter Plan`), 'featherless missing Starter Plan price');
  assert.ok(featherlessHtml.includes(`$${builder.priceUsd} Builder Plan`), 'featherless missing Builder Plan price');
  assert.match(featherlessHtml, /DeepSeek V4\.1 Flash Uncensored TEE/);
});
