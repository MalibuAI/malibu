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
  { slug: 'nanogpt', name: 'NanoGPT' },
  { slug: 'near-ai', name: 'NEAR AI Cloud' },
  { slug: 'character-ai-api', name: 'Character.ai' },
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

test('new /vs/ competitor comparison pages meet SEO, JSON-LD, vite/sitemap emission, and no-slop gates', () => {
  const vsIndexHtml = readFileSync(join(ROOT, 'vs', 'index.html'), 'utf8');
  const llmsTxt = readFileSync(join(ROOT, 'public', 'llms.txt'), 'utf8');
  const viteCfg = readFileSync(join(ROOT, 'vite.config.js'), 'utf8');
  const buildSitemaps = readFileSync(join(ROOT, 'scripts', 'build-sitemaps.mjs'), 'utf8');
  const vercelCfg = readFileSync(join(ROOT, 'vercel.json'), 'utf8');
  const verifyHtml = readFileSync(join(ROOT, 'verify', 'index.html'), 'utf8');

  assert.match(viteCfg, /function vsInputs\(\)[\s\S]*readdirSync\(vsDir/);
  assert.match(viteCfg, /\.\.\.vsInputs\(\)/);
  assert.match(buildSitemaps, /sitemap-vs\.xml/);
  assert.match(buildSitemaps, /collectDirHtmlSlugs\(join\(distDir,\s*'vs'\)\)/);
  // Confirm /pricing-index.json, SDK verify command, x402 endpoints, and outbound /vs/ links match canonical definitions.
  assert.match(vercelCfg, /"source":\s*"\/pricing-index\.json"[\s\S]*?"destination":\s*"\/api\/pricing-index\?format=json"/);
  assert.ok(verifyHtml.includes('npx @malibu-ai/sdk verify'), 'verify/index.html missing npx @malibu-ai/sdk verify');
  assert.ok(llmsTxt.includes('https://x402.malibu.tech/.well-known/x402'), 'public/llms.txt missing x402 discovery URL');
  assert.ok(llmsTxt.includes('https://x402.malibu.tech/v1/chat/completions'), 'public/llms.txt missing x402 endpoint');
  assert.ok(existsSync(join(ROOT, 'public', 'SETUP.md')), 'public/SETUP.md missing');
  assert.ok(existsSync(join(ROOT, 'console', 'balance', 'index.html')), 'console/balance/index.html missing');
  assert.ok(existsSync(join(ROOT, 'docs', 'guides', 'sillytavern.mdx')), 'docs/guides/sillytavern.mdx missing');
  assert.ok(existsSync(join(ROOT, 'docs', 'guides', 'janitor-ai.mdx')), 'docs/guides/janitor-ai.mdx missing');
  assert.ok(existsSync(join(ROOT, 'docs', 'guides', 'openwebui-librechat.mdx')), 'docs/guides/openwebui-librechat.mdx missing');
  assert.ok(existsSync(join(ROOT, 'docs', 'guides', 'openai-sdk.mdx')), 'docs/guides/openai-sdk.mdx missing');
  assert.ok(existsSync(join(ROOT, 'docs', 'guides', 'coding-agents-uncensored.mdx')), 'docs/guides/coding-agents-uncensored.mdx missing');
  assert.ok(existsSync(join(ROOT, 'docs', 'network', 'confined-zdr.mdx')), 'docs/network/confined-zdr.mdx missing');
  assert.ok(existsSync(join(ROOT, 'content', 'uncensored', 'crypto-usdc-x402-ai-api.md')), 'content/uncensored/crypto-usdc-x402-ai-api.md missing');
  assert.ok(existsSync(join(ROOT, 'api', 'pricing-index.js')), 'api/pricing-index.js missing');

  for (const { slug, name } of COMPETITORS) {
    const html = readFileSync(join(ROOT, 'vs', slug, 'index.html'), 'utf8');
    assert.ok(html.includes(`href="https://malibu.tech/vs/${slug}/"`), `${slug}: missing canonical`);
    assert.ok(html.includes(`"@type": "WebPage"`), `${slug}: missing WebPage JSON-LD`);
    assert.ok(html.includes(`"@type": "BreadcrumbList"`), `${slug}: missing BreadcrumbList JSON-LD`);
    assert.ok(html.includes('Verified December 14, 2026'), `${slug}: missing Verified December 14, 2026`);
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
  const dsTee = byId.get('deepseek-v4.1-flash-1214-uncensored-tee');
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
  assert.match(unrestrictableHtml, /DeepSeek V4\.1 Flash 1214 Uncensored TEE/);

  const openrouterHtml = readFileSync(join(ROOT, 'vs', 'openrouter', 'index.html'), 'utf8');
  assert.ok(hasRatePair(openrouterHtml, dsTee), 'openrouter missing dsTee rate');
  assert.match(openrouterHtml, /GLM 5\.3 Flash Uncensored/);
  assert.doesNotMatch(openrouterHtml, /DeepSeek V4 Flash Abliterated|Qwen 3\.8 27B Uncensored/);

  const featherlessHtml = readFileSync(join(ROOT, 'vs', 'featherless', 'index.html'), 'utf8');
  assert.ok(hasRatePair(featherlessHtml, dsTee), 'featherless missing dsTee rate');
  assert.ok(featherlessHtml.includes(`$${starter.priceUsd} Starter Plan`), 'featherless missing Starter Plan price');
  assert.ok(featherlessHtml.includes(`$${builder.priceUsd} Builder Plan`), 'featherless missing Builder Plan price');
  assert.match(featherlessHtml, /DeepSeek V4\.1 Flash 1214 Uncensored TEE/);

  const nanogptHtml = readFileSync(join(ROOT, 'vs', 'nanogpt', 'index.html'), 'utf8');
  assert.ok(hasRatePair(nanogptHtml, dsTee), 'nanogpt missing dsTee rate');
  assert.match(nanogptHtml, /GLM 5\.3 Flash Uncensored/);
  assert.match(nanogptHtml, /DeepSeek V4\.1 Flash 1214 Uncensored TEE/);
  assert.ok(builder.highlights?.some((h) => h.includes('$0.082 / $0.280')));
  assert.ok(nanogptHtml.includes('$0.082/$0.280'), 'nanogpt missing Qwen 4 Builder rate');

  const nearAiHtml = readFileSync(join(ROOT, 'vs', 'near-ai', 'index.html'), 'utf8');
  assert.ok(hasRatePair(nearAiHtml, dsTee), 'near-ai missing dsTee rate');
  assert.ok(hasRatePair(nearAiHtml, dsUnc), 'near-ai missing dsUnc rate');
  assert.ok(hasRatePair(nearAiHtml, glmFlash), 'near-ai missing glmFlash rate');
  assert.match(nearAiHtml, /DeepSeek V4\.1 Flash 1214 Uncensored TEE/);

  const caiHtml = readFileSync(join(ROOT, 'vs', 'character-ai-api', 'index.html'), 'utf8');
  assert.ok(hasRatePair(caiHtml, dsTee), 'character-ai-api missing dsTee rate');
  assert.ok(caiHtml.includes(`$${starter.priceUsd} Starter`), 'character-ai-api missing Starter price');
  assert.ok(caiHtml.includes(`$${builder.priceUsd} Builder Plan`), 'character-ai-api missing Builder price');
  assert.match(caiHtml, /GLM 5\.3 Flash Uncensored/);
  assert.match(caiHtml, /DeepSeek V4\.1 Flash 1214 Uncensored TEE/);
});

test('public/llms.txt, affiliate/index.html, content/uncensored/index.md, and all /vs/ pages stay in sync with rate-card v312 and Malibu Plans', () => {
  const snapshot = JSON.parse(readFileSync(join(ROOT, 'src', 'data', 'live-snapshot.json'), 'utf8'));
  const byId = new Map(buildPricingCatalog(snapshot).map((m) => [m.id, m]));

  const dsUnc = byId.get('deepseek-v4.1-flash-uncensored');
  const dsTee = byId.get('deepseek-v4.1-flash-1214-uncensored-tee');
  const kimiUnc = byId.get('kimi-k3.1-pro-uncensored');
  const sonnet = byId.get('claude-sonnet-5.5');
  const opus = byId.get('claude-opus-5.5');
  const fable = byId.get('claude-fable-5.2');
  assert.ok(dsUnc && dsTee && kimiUnc && sonnet && opus && fable);

  const starter = WHOLESALE_TIERS.find((t) => t.id === 'starter');
  const builder = WHOLESALE_TIERS.find((t) => t.id === 'builder');
  assert.ok(starter?.highlights?.some((h) => h.includes('$0.135 / $0.510')));
  assert.ok(builder?.highlights?.some((h) => h.includes('$0.128 / $0.485')));

  const llmsTxt = readFileSync(join(ROOT, 'public', 'llms.txt'), 'utf8');
  assert.ok(hasRatePair(llmsTxt.replace(/ in \/ /g, ' / '), dsUnc), 'public/llms.txt missing dsUnc rate');
  assert.ok(hasRatePair(llmsTxt.replace(/ in \/ /g, ' / '), dsTee), 'public/llms.txt missing dsTee rate');
  assert.ok(hasRatePair(llmsTxt.replace(/ in \/ /g, ' / '), kimiUnc), 'public/llms.txt missing kimiUnc rate');
  assert.ok(llmsTxt.includes('$0.135 in / $0.510 out'), 'public/llms.txt missing Starter dsUnc rate');
  assert.ok(llmsTxt.includes('$0.128 in / $0.485 out'), 'public/llms.txt missing Builder dsUnc rate');
  assert.ok(llmsTxt.includes('$0.280 vs $0.485'), 'public/llms.txt missing updated Qwen vs DeepSeek Builder comparison');

  const affHtml = readFileSync(join(ROOT, 'affiliate', 'index.html'), 'utf8');
  assert.ok(hasRatePair(affHtml.replace(/ in \/ /g, ' / '), dsUnc), 'affiliate/index.html missing dsUnc rate');
  assert.ok(hasRatePair(affHtml, dsTee), 'affiliate/index.html missing dsTee rate');

  const uncHubMd = readFileSync(join(ROOT, 'content', 'uncensored', 'index.md'), 'utf8');
  assert.ok(uncHubMd.includes('$0.128 input and $0.485 output'), 'content/uncensored/index.md missing Builder dsUnc rate');
  assert.ok(uncHubMd.includes('$0.280 vs $0.485'), 'content/uncensored/index.md missing Qwen vs DeepSeek comparison');
  assert.doesNotMatch(uncHubMd, /\$0\.08 input|\$0\.42 output|\$0\.420/, 'content/uncensored/index.md has stale Builder rate');

  const STALE_PATTERNS = [
    /\$0\.120\s*(?:in\s*)?\/\s*\$0\.480/,
    /\$0\.290?\s*(?:in\s*)?\/\s*\$1\.190?/,
    /\$0\.40\s*(?:in\s*)?\/\s*\$1\.60/,
    /\$0\.095\s*(?:in\s*)?\/\s*\$0\.440/,
    /\$0\.080?\s*(?:in\s*)?\/\s*\$0\.420/,
    /\$1\.20\s*\/\s*\$6\.00/,
    /\$2\.10\s*\/\s*\$10\.50/,
    /\$4\.25\s*\/\s*\$21\.25/,
    /\b40% to 50%\b/,
    /\b7\.5x cheaper\b/,
    /\b2x to 12x\b/,
    /\b3\.5x to 7\.1x\b/,
    /\b7\.1x lower\b/,
    /\b10\.6x lower\b/,
    /\bUp to 10x cheaper\b/,
    /\b60% to 73% lower\b/,
  ];

  const guardedFiles = [
    'public/llms.txt',
    'affiliate/index.html',
    'vs/index.html',
    'vs/maple/index.html',
    'vs/boundless/index.html',
    'vs/cloud-apis/index.html',
    'vs/venice/index.html',
    ...COMPETITORS.map((c) => `vs/${c.slug}/index.html`),
  ];

  for (const rel of guardedFiles) {
    const body = readFileSync(join(ROOT, rel), 'utf8');
    for (const pat of STALE_PATTERNS) {
      assert.doesNotMatch(body, pat, `${rel} matched stale rate pattern ${pat}`);
    }
  }

  for (const rel of ['vs/cloud-apis/index.html', 'vs/boundless/index.html']) {
    const html = readFileSync(join(ROOT, rel), 'utf8');
    assert.ok(hasRatePair(html, sonnet), `${rel} missing Sonnet 5.5 rate`);
    assert.ok(hasRatePair(html, opus), `${rel} missing Opus 5.5 rate`);
    assert.ok(hasRatePair(html, fable), `${rel} missing Fable 5.2 rate`);
    assert.ok(hasRatePair(html, dsUnc), `${rel} missing dsUnc rate`);
    assert.ok(hasRatePair(html, kimiUnc), `${rel} missing kimiUnc rate`);
  }

  const veniceHtml = readFileSync(join(ROOT, 'vs', 'venice', 'index.html'), 'utf8');
  assert.ok(hasRatePair(veniceHtml, dsUnc), 'vs/venice missing dsUnc rate');
  assert.ok(hasRatePair(veniceHtml, dsTee), 'vs/venice missing dsTee rate');
  assert.ok(hasRatePair(veniceHtml, sonnet), 'vs/venice missing Sonnet 5.5 rate');
  assert.ok(hasRatePair(veniceHtml, opus), 'vs/venice missing Opus 5.5 rate');

  const mapleHtml = readFileSync(join(ROOT, 'vs', 'maple', 'index.html'), 'utf8');
  assert.ok(hasRatePair(mapleHtml, sonnet), 'vs/maple missing Sonnet 5.5 rate');

  const nearAiHtml = readFileSync(join(ROOT, 'vs', 'near-ai', 'index.html'), 'utf8');
  assert.doesNotMatch(nearAiHtml, /Lower hardware TEE rate on Malibu|lower TEE rates/i, 'vs/near-ai must not claim lower TEE rate than NEAR AI');
});
