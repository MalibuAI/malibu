import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { buildPricingCatalog } from '../src/models-data.mjs';
import { FREE_DAILY_TOKENS, MEMBER_COVERED_MODELS, MEMBER_TIERS, UNLIMITED_MODEL_CHOICES, UNLIMITED_PLAN, WHOLESALE_TIERS, discountedRate } from '../src/plans-data.mjs';
import { MEMBER_RATE_CARD_SNAPSHOT } from '../src/tier-value.mjs';
import { UNLIMITED_FUNNEL_CONFIG } from '../src/unlimited-config.mjs';

// Member rate pair for a covered model and tier, derived from the rate-card
// snapshot and the tier discount, so a reprice fails every page that quotes it.
function memberPair(apiId, tierId) {
  const base = MEMBER_RATE_CARD_SNAPSHOT[apiId];
  const tier = MEMBER_TIERS.find((t) => t.id === tierId);
  assert.ok(base && tier, `unknown member pair ${apiId} ${tierId}`);
  return [discountedRate(base.in, tier.discountBps), discountedRate(base.out, tier.discountBps)]
    .map((n) => `$${n.toFixed(3)}`);
}

// Strips markdown/HTML decoration so "`$0.110` input / `$0.662` output",
// "**$0.110 in / $0.662 out**" and "$0.110/$0.662" all read "$0.110/$0.662".
function normalizeRates(text) {
  return text
    .replace(/<[^>]+>|[`*]/g, '')
    .replace(/(\$\d+\.\d+)\s*(?:input|in)?\s*(?:\/|and)\s*(\$\d+\.\d+)/g, '$1/$2');
}

function assertMemberPair(text, rel, apiId, tierId) {
  const [inRate, outRate] = memberPair(apiId, tierId);
  assert.ok(normalizeRates(text).includes(`${inRate}/${outRate}`), `${rel} missing ${tierId} member rate ${inRate}/${outRate} for ${apiId}`);
}

const ROOT = process.cwd();
const BANNED_SLOP_RE = /\b(delve|tapestry|testament|landscape|paradigm|synergy|unlock|elevate|unleash|beacon|cornerstone|revolutionize|game-changer|game-changing|cutting-edge|state-of-the-art|next-generation|bleeding-edge|seamless|seamlessly|robust|leverage|utilize|holistic|groundbreaking|transformative|supercharge|harness)\b/i;
const STALE_TDX_RE = /live Intel TDX cutover[^\n]*pending|TDX cutover pending/i;
// DeepSeek Harness is the official product name and docs/integrations/deepseek-harness slug.
const scrubAllowedProductNames = (text) => String(text).replace(/deepseek[- ]harness/gi, '');

const COMPETITORS = [
  { slug: 'unrestrictable', name: 'Unrestrictable' },
  { slug: 'openrouter', name: 'OpenRouter' },
  { slug: 'featherless', name: 'Featherless AI' },
  { slug: 'nanogpt', name: 'NanoGPT' },
  { slug: 'near-ai', name: 'NEAR AI Cloud' },
  { slug: 'character-ai-api', name: 'Character.ai' },
  { slug: 'openscale', name: 'OpenScale', verifiedDate: 'Verified December 22, 2026' },
  { slug: 'baudwell', name: 'Baudwell', verifiedDate: 'Verified December 22, 2026' },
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

  for (const { slug, name, verifiedDate } of COMPETITORS) {
    const html = readFileSync(join(ROOT, 'vs', slug, 'index.html'), 'utf8');
    assert.ok(html.includes(`href="https://malibu.tech/vs/${slug}/"`), `${slug}: missing canonical`);
    assert.ok(html.includes(`"@type": "WebPage"`), `${slug}: missing WebPage JSON-LD`);
    assert.ok(html.includes(`"@type": "BreadcrumbList"`), `${slug}: missing BreadcrumbList JSON-LD`);
    const expectedDate = verifiedDate ?? 'Verified December 14, 2026';
    assert.ok(html.includes(expectedDate), `${slug}: missing ${expectedDate}`);
    assert.ok(html.includes(name), `${slug}: missing competitor name ${name}`);
    assert.doesNotMatch(html, /href="\/vs\/"\s+aria-current="page"/, `${slug}: footer /vs/ link should not carry aria-current`);
    assert.doesNotMatch(html, /[\u2014\u2013\u2018\u2019\u201C\u201D]|Wholesale Pass/i, `${slug}: contains forbidden punctuation or Wholesale Pass`);
    assert.doesNotMatch(scrubAllowedProductNames(html), BANNED_SLOP_RE, `${slug}: contains banned AI slop`);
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
  assert.ok(featherlessHtml.includes(`$${starter.priceUsd} Starter`), 'featherless missing Starter price');
  assert.ok(featherlessHtml.includes(`$${builder.priceUsd} Builder`), 'featherless missing Builder price');
  assert.match(featherlessHtml, /DeepSeek V4\.1 Flash 1214 Uncensored TEE/);

  const nanogptHtml = readFileSync(join(ROOT, 'vs', 'nanogpt', 'index.html'), 'utf8');
  assert.ok(hasRatePair(nanogptHtml, dsTee), 'nanogpt missing dsTee rate');
  assert.match(nanogptHtml, /GLM 5\.3 Flash Uncensored/);
  assert.match(nanogptHtml, /DeepSeek V4\.1 Flash 1214 Uncensored TEE/);
  // Builder member rate: 8% off Qwen 4 35B Uncensored PAYG ($0.12 / $0.72).
  assertMemberPair(nanogptHtml, 'vs/nanogpt', 'qwen-4-35b-a3b-uncensored', 'builder');
  assertMemberPair(nanogptHtml, 'vs/nanogpt', 'deepseek/deepseek-v4.1-flash-1214-uncensored', 'builder');
  assert.doesNotMatch(nanogptHtml, /\$0\.082\/\$0\.280/, 'nanogpt still quotes the legacy Qwen 4 Builder rate');

  const nearAiHtml = readFileSync(join(ROOT, 'vs', 'near-ai', 'index.html'), 'utf8');
  assert.ok(hasRatePair(nearAiHtml, dsTee), 'near-ai missing dsTee rate');
  assert.ok(hasRatePair(nearAiHtml, dsUnc), 'near-ai missing dsUnc rate');
  assert.ok(hasRatePair(nearAiHtml, glmFlash), 'near-ai missing glmFlash rate');
  assert.match(nearAiHtml, /DeepSeek V4\.1 Flash 1214 Uncensored TEE/);

  const caiHtml = readFileSync(join(ROOT, 'vs', 'character-ai-api', 'index.html'), 'utf8');
  assert.ok(hasRatePair(caiHtml, dsTee), 'character-ai-api missing dsTee rate');
  assert.ok(caiHtml.includes(`$${starter.priceUsd} Starter`), 'character-ai-api missing Starter price');
  assert.ok(caiHtml.includes(`$${builder.priceUsd} Builder`), 'character-ai-api missing Builder price');
  assert.match(caiHtml, /GLM 5\.3 Flash Uncensored/);
  assert.match(caiHtml, /DeepSeek V4\.1 Flash 1214 Uncensored TEE/);

  const openscaleHtml = readFileSync(join(ROOT, 'vs', 'openscale', 'index.html'), 'utf8');
  assert.ok(openscaleHtml.includes(`$${UNLIMITED_PLAN.priceUsd}`), 'openscale missing derived Unlimited price');
  assert.ok(openscaleHtml.includes(`${UNLIMITED_PLAN.maxConcurrentSlots} concurrent`), 'openscale missing derived concurrent streams');
  assert.ok(openscaleHtml.includes(`up to ${UNLIMITED_PLAN.maxSeats} seats`), 'openscale missing derived max seats');
  assert.ok(openscaleHtml.includes(UNLIMITED_PLAN.model), 'openscale missing derived Unlimited model ID');
  assert.ok(hasRatePair(openscaleHtml, glmFlash), 'openscale missing glm-5.3-flash-uncensored rate');
  assert.ok(hasRatePair(openscaleHtml, byId.get('glm-5.3-flash')), 'openscale missing glm-5.3-flash rate');
  assert.ok(hasRatePair(openscaleHtml, byId.get('deepseek-v4.1-flash-1214')), 'openscale missing deepseek-v4.1-flash-1214 rate');
  assert.ok(hasRatePair(openscaleHtml, byId.get('deepseek-v4.1-flash-1214-uncensored')), 'openscale missing deepseek-v4.1-flash-1214-uncensored rate');
  assert.ok(hasRatePair(openscaleHtml, dsTee), 'openscale missing dsTee rate');
  assert.ok(hasRatePair(openscaleHtml, glmLarge), 'openscale missing glm-5.3-uncensored rate');
  assert.ok(hasRatePair(openscaleHtml, byId.get('kimi-k3.1-pro-uncensored')), 'openscale missing kimi-k3.1-pro-uncensored rate');
  assert.ok(hasRatePair(openscaleHtml, byId.get('qwen-4-35b-uncensored')), 'openscale missing qwen-4-35b-uncensored rate');

  const baudwellHtml = readFileSync(join(ROOT, 'vs', 'baudwell', 'index.html'), 'utf8');
  const perStream = (UNLIMITED_PLAN.priceUsd / UNLIMITED_PLAN.maxConcurrentSlots).toFixed(2);
  const baudwellMonthlyPerStream = 25;
  // Baudwell price for as many streams as one Malibu seat includes.
  const baudwellSeatStreams = baudwellMonthlyPerStream * UNLIMITED_PLAN.maxConcurrentSlots;
  const savingsSeatStreams = baudwellSeatStreams - UNLIMITED_PLAN.priceUsd;
  const { annualUsd, trialUsd, trialHours } = UNLIMITED_FUNNEL_CONFIG.pricing;
  assert.ok(baudwellHtml.includes(`$${UNLIMITED_PLAN.priceUsd}`), 'baudwell missing derived Unlimited price');
  assert.ok(baudwellHtml.includes(`$${perStream}`), `baudwell missing derived per-stream rate $${perStream}`);
  assert.ok(baudwellHtml.includes(`${UNLIMITED_PLAN.maxConcurrentSlots} concurrent`), 'baudwell missing derived concurrent streams');
  assert.ok(baudwellHtml.includes(`up to ${UNLIMITED_PLAN.maxSeats} seats`), 'baudwell missing derived max seats');
  assert.ok(baudwellHtml.includes(`$${savingsSeatStreams}/mo`), `baudwell missing derived per-seat stream savings $${savingsSeatStreams}/mo`);
  assert.ok(baudwellHtml.includes(`$${baudwellSeatStreams}`), `baudwell missing derived Baudwell per-seat stream price $${baudwellSeatStreams}`);
  assert.ok(baudwellHtml.includes(`Save $${savingsSeatStreams}/mo for ${UNLIMITED_PLAN.maxConcurrentSlots} parallel`), 'baudwell savings stat must match the per-seat stream math');
  assert.equal(/\$14\.50|\$50\/mo for 2 streams|\b2 parallel|\$21\/mo/.test(baudwellHtml), false, 'baudwell must not keep 2-stream math');
  assert.ok(baudwellHtml.includes(`$${annualUsd}/yr`), `baudwell missing derived annual price $${annualUsd}/yr`);
  assert.ok(baudwellHtml.includes(`$${trialUsd} ${trialHours}h`), `baudwell missing derived trial $${trialUsd} ${trialHours}h`);
  assert.ok(baudwellHtml.includes(UNLIMITED_PLAN.model), 'baudwell missing derived Unlimited model ID');
  assert.ok(hasRatePair(baudwellHtml, dsTee), 'baudwell missing dsTee rate');
  const kimiPro = byId.get('kimi-k3.1-pro');
  assert.ok(kimiPro && kimiPro.status === 'live', 'kimi-k3.1-pro must be live in catalog');
  assert.ok(baudwellHtml.includes(`/models/${kimiPro.slug || kimiPro.id}/`), 'baudwell missing live kimi-k3.1-pro model link');
  assert.ok(baudwellHtml.includes('$25 / stream'), 'baudwell missing anchored $25 / stream Baudwell price');
  assert.ok(baudwellHtml.includes('93.4'), 'baudwell missing Baudwell speed metric');
  assert.ok(existsSync(join(ROOT, 'vs', 'boundless', 'index.html')), 'sibling route /vs/boundless/ missing');
  assert.ok(existsSync(join(ROOT, 'vs', 'openrouter', 'index.html')), 'sibling route /vs/openrouter/ missing');
  const faqLd = [...baudwellHtml.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map((m) => JSON.parse(m[1]))
    .find((obj) => obj['@type'] === 'FAQPage');
  assert.ok(faqLd, 'baudwell missing FAQPage JSON-LD');
  const faqText = JSON.stringify(faqLd);
  assert.ok(faqText.includes(`$${UNLIMITED_PLAN.priceUsd}`), 'baudwell FAQPage JSON-LD missing derived Unlimited price');
  assert.ok(faqText.includes(`${UNLIMITED_PLAN.maxConcurrentSlots} concurrent`), 'baudwell FAQPage JSON-LD missing derived concurrent streams');
  assert.ok(faqText.includes(`$${perStream}`), 'baudwell FAQPage JSON-LD missing derived per-stream rate');
});

test('public/llms.txt, affiliate/index.html, content/uncensored/index.md, and all /vs/ pages stay in sync with rate-card v312 and Member Tiers', () => {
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
  // Every highlighted model line must match catalog input/output/cached rates (including TEE vs non-TEE separation).
  for (const id of [
    'deepseek-v4.1-flash-1214',
    'deepseek-v4.1-flash-1214-uncensored',
    'deepseek-v4.1-flash-1214-uncensored-tee',
    'glm-5.3-flash-uncensored',
    'qwen-4-35b-uncensored',
    'glm-5.3-uncensored',
    'kimi-k3.1-pro-uncensored',
    'deepseek-v4.1-flash-uncensored',
    'deepseek-v4.1-flash',
  ]) {
    const model = byId.get(id);
    assert.ok(model, `missing ${id} in snapshot catalog`);
    const prefix = `- \`${id}\`:`;
    const line = llmsTxt.split('\n').find((l) => l.trimStart().startsWith(prefix));
    assert.ok(line, `public/llms.txt missing highlight line for ${id}`);
    assert.ok(hasRatePair(line.replace(/ in \/ /g, ' / '), model), `public/llms.txt mismatch for ${id}`);
    assert.ok(line.includes(`(${model.price.cached} cached)`), `public/llms.txt cached rate mismatch for ${id}`);
  }
  // Cross-check deepseek-v4.1-flash-1214 cached rate against UNLIMITED_MODEL_CHOICES (mirrors live pricing-index.json).
  const ds1214Line = llmsTxt.split('\n').find((l) => l.trimStart().startsWith('- `deepseek-v4.1-flash-1214`:'));
  assert.ok(
    ds1214Line && ds1214Line.includes(`($${UNLIMITED_MODEL_CHOICES.live1214.payg.cached} cached)`),
    `public/llms.txt deepseek-v4.1-flash-1214 cached rate must match UNLIMITED_MODEL_CHOICES.live1214.payg.cached ($${UNLIMITED_MODEL_CHOICES.live1214.payg.cached})`,
  );
  // Member tiers (5/8/10/12% off 11 covered models) replaced the legacy Tier 1 / Tier 2 plan rates.
  assert.ok(llmsTxt.includes('Starter ($9, 5% off)'), 'public/llms.txt missing Starter member discount');
  assert.ok(llmsTxt.includes('Max ($149, 12% off)'), 'public/llms.txt missing Max member discount');
  assert.ok(llmsTxt.includes('Covered models (11)'), 'public/llms.txt missing covered model list');
  // llms.txt tells agents the tier rules and covered IDs: keep them tied to plans-data.
  for (const t of MEMBER_TIERS) {
    assert.ok(llmsTxt.includes(`${t.name} ($${t.priceUsd}, ${t.discountBps / 100}% off)`), `public/llms.txt missing ${t.name} terms`);
  }
  const llmsCovered = llmsTxt.match(/Covered models \((\d+)\): ([^\n]*?)\. Claude/);
  assert.ok(llmsCovered, 'public/llms.txt covered model line has changed shape');
  assert.equal(Number(llmsCovered[1]), MEMBER_COVERED_MODELS.length);
  assert.deepEqual(
    [...llmsCovered[2].matchAll(/`([^`]+)`/g)].map((m) => m[1]).sort(),
    MEMBER_COVERED_MODELS.map((m) => m.slug).sort(),
  );
  assert.ok(llmsTxt.includes('`GET https://api.malibu.tech/v1/plans/catalog` (`member_tiers`'), 'public/llms.txt missing live catalog pointer');
  assert.ok(llmsTxt.includes('$0.12/$0.72 vs $0.15/$0.56'), 'public/llms.txt missing Qwen vs DeepSeek PAYG comparison');

  const affHtml = readFileSync(join(ROOT, 'affiliate', 'index.html'), 'utf8');
  assert.ok(hasRatePair(affHtml.replace(/ in \/ /g, ' / '), dsUnc), 'affiliate/index.html missing dsUnc rate');
  assert.ok(hasRatePair(affHtml, dsTee), 'affiliate/index.html missing dsTee rate');

  const uncHubMd = readFileSync(join(ROOT, 'content', 'uncensored', 'index.md'), 'utf8');
  assert.ok(uncHubMd.includes('5% to 12% off live pay-as-you-go rates on 11 covered models'), 'content/uncensored/index.md missing member discount summary');
  assert.doesNotMatch(uncHubMd, /\$0\.08 input|\$0\.42 output|\$0\.420/, 'content/uncensored/index.md has stale Builder rate');

  // The hub's live table shows member prices, so its FAQ types none that could disagree with it.
  assert.doesNotMatch(uncHubMd, /\$[\d.]+ input and \$[\d.]+ output per 1M on [^.]*with (?:Starter|Builder|Pro|Max)/, 'content/uncensored/index.md types a member rate');

  // Every page that types a member rate is checked against the derived value.
  const QWEN = 'qwen-4-35b-a3b-uncensored';
  const DS1214U = 'deepseek/deepseek-v4.1-flash-1214-uncensored';
  const DS1214 = 'deepseek/deepseek-v4.1-flash-1214';
  const MEMBER_QUOTES = [
    ['docs/guides/janitor-ai.mdx', [[QWEN, 'builder'], [DS1214U, 'builder']]],
    ['vs/openrouter/index.html', [[DS1214, 'max'], [DS1214U, 'max']]],
    ['vs/featherless/index.html', [[QWEN, 'builder']]],
    ['docs/guides/freebuff-freemilk.mdx', [[DS1214, 'starter'], [DS1214, 'builder'], [DS1214U, 'starter'], [DS1214U, 'builder']]],
    ['content/uncensored/crypto-usdc-x402-ai-api.md', [[DS1214U, 'starter'], [DS1214U, 'builder'], [QWEN, 'builder']]],
    ['content/uncensored/qwen-4-35b-uncensored-vs-deepseek-v41-uncensored.md', [[QWEN, 'starter'], [QWEN, 'builder'], [QWEN, 'max']]],
  ];
  for (const [rel, pairs] of MEMBER_QUOTES) {
    const text = readFileSync(join(ROOT, rel), 'utf8');
    for (const [apiId, tierId] of pairs) assertMemberPair(text, rel, apiId, tierId);
  }

  const STALE_PATTERNS = [
    // Legacy Tier 1 / Tier 2 plan rates retired by member tiers.
    /\$0\.014\s*(?:in\s*)?\/\s*\$0\.105/,
    /\$0\.128\s*(?:in\s*)?\/\s*\$0\.485/,
    /\$0\.135\s*(?:in\s*)?\/\s*\$0\.510/,
    /\$0\.082\s*(?:in\s*)?\/\s*\$0\.280/,
    /\bTier [12] member rates?\b/,
    // Retired plan wording ("Tier 1 ($9)", "Tier 2 ($19+) member rates", "credits + Tier 2").
    // Confined ZDR Tier 1/2 and affiliate Tier 2 stay allowed.
    /\bTier [12]\s*\(\$\d/,
    /\bTier [12]\b[^.\n]{0,30}\bmember rates?\b/i,
    /credits \+ Tier [12]\b/i,
    /\$0\.280 vs \$0\.485/,
    /\bBuilder Plan (?:output )?rates\b/,
    /\bbuilder plan savings\b/i,
    /\bfresh \$\d+ (?:Starter|Builder)/i,
    /-93% on Plans/,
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
    'content/uncensored/index.md',
    'content/uncensored/crypto-usdc-x402-ai-api.md',
    'content/uncensored/deepseek-v41-uncensored-vs-glm-53-uncensored.md',
    'content/uncensored/qwen-4-35b-uncensored-vs-deepseek-v41-uncensored.md',
    'content/uncensored/free-uncensored-ai-api.md',
    'content/uncensored/abliterated-vs-uncensored.md',
    'docs/guides/freebuff-freemilk.mdx',
    'docs/guides/pi-provider.mdx',
    'docs/guides/janitor-ai.mdx',
    'docs/guides/economics.mdx',
    'docs/guides/pricing-comparison.mdx',
    'docs/operations/model-catalog.mdx',
    'docs/guides/sillytavern.mdx',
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

test('/vs/ pages, uncensored content, and the hub template use Pricing and Member Tiers naming', () => {
  const files = [
    ...readdirSync(join(ROOT, 'vs'), { withFileTypes: true })
      .filter((d) => d.isDirectory() && existsSync(join(ROOT, 'vs', d.name, 'index.html')))
      .map((d) => join('vs', d.name, 'index.html')),
    join('vs', 'index.html'),
    ...readdirSync(join(ROOT, 'content', 'uncensored')).filter((f) => f.endsWith('.md')).map((f) => join('content', 'uncensored', f)),
    join('scripts', 'build-seo.mjs'),
  ];
  // Intentionally scans every page in these folders, not only files a PR touches, so retired
  // naming can't come back anywhere on the /vs/ or /uncensored/ surface. Only deposited credits
  // never expire; Member Tiers last 30 days and grant a discount, not an allowance.
  // The tier-name check stays case-sensitive so competitors' lowercase "plan" copy doesn't trip it.
  const retiredNames = /Malibu Plans|\b(?:Starter|Builder|Pro|Max) Plan\b/;
  const falseClaims = /non-expiring (?:Member Tiers?|Starter|Builder|Pro|Max|(?:\w+ )?plans?)\b|Member Tiers? allowances?|plans never expire/i;
  for (const rel of files) {
    const text = readFileSync(join(ROOT, rel), 'utf8');
    assert.doesNotMatch(text, retiredNames, `${rel} uses retired plan naming`);
    assert.doesNotMatch(text, falseClaims, `${rel} calls tiers or plans non-expiring, or tiers an allowance`);
  }
});

test('Phase 2 comparison cluster and /deepseek-coding-plan/ hub compile with live rates, calculator, cross-links, and sitemap-vs.xml entries', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { compileCodingPlanPage, renderCodingPlanHtml, renderComparisonPageHtml } = await import('../scripts/build-coding-plan.mjs');
  const { COMPARISON_PAGES } = await import('../src/comparison-cluster-data.mjs');
  const { DEEPSEEK_PEAK_HOURS_NOTE } = await import('../src/pricing-benchmarks.mjs');
  const { findCatalogEntry } = await import('../scripts/build-model-landing.mjs');
  const { writeSitemaps } = await import('../scripts/build-sitemaps.mjs');

  const snapshot = JSON.parse(readFileSync(join(ROOT, 'src', 'data', 'live-snapshot.json'), 'utf8'));
  const catalog = buildPricingCatalog(snapshot);
  const vsIndexHtml = readFileSync(join(ROOT, 'vs', 'index.html'), 'utf8');
  const llmsTxt = readFileSync(join(ROOT, 'public', 'llms.txt'), 'utf8');
  const shell = `<!doctype html><html><head><meta name="robots" content="noindex, follow" /><meta name="description" content="shell" /><title>Shell</title><!--seo:meta--></head><body><main><!--seo:content--></main></body></html>`;

  const requiredCrossLinks = [
    '/uncensored-deepseek/',
    '/uncensored-glm/',
    '/uncensored-kimi/',
    '/uncensored-qwen/',
    'docs/integrations/claude-code',
    'docs/integrations/codex-cli',
    'docs/integrations/opencode',
    'docs/integrations/cline',
    'docs/integrations/cursor',
    'docs/integrations/hermes',
    'docs/integrations/deepseek-harness',
  ];

  const html = renderCodingPlanHtml({ shellHtml: shell, catalog });
  assert.ok(html.includes('href="https://malibu.tech/deepseek-coding-plan/"'), 'missing canonical');
  assert.ok(html.includes('id="token-mix"'), 'missing #token-mix anchor for hero CTA');
  assert.ok(html.includes('data-token-mix-data'), 'missing token-mix calculator');
  assert.ok(html.includes(`$${UNLIMITED_PLAN.priceUsd}/mo, ${UNLIMITED_PLAN.maxConcurrentSlots} streams`), 'description must derive UNLIMITED_PLAN');
  assert.ok(html.includes(DEEPSEEK_PEAK_HOURS_NOTE), 'DeepSeek peak hours must come from src/pricing-benchmarks.mjs');
  assert.ok(html.includes('"@type":"FAQPage"'), 'missing FAQPage JSON-LD');
  assert.ok(html.includes('"@type":"BreadcrumbList"'), 'missing BreadcrumbList JSON-LD');
  const proseHtml = html.replace(/<(?:td|span)[^>]*>—<\/(?:td|span)>/g, '');
  assert.doesNotMatch(proseHtml, /[\u2014\u2013\u2018\u2019\u201C\u201D]|Wholesale Pass|Malibu Plans|\b(?:Starter|Builder|Pro|Max) Plan\b/, 'forbidden copy in deepseek-coding-plan');
  assert.doesNotMatch(scrubAllowedProductNames(html), BANNED_SLOP_RE, 'banned AI slop in deepseek-coding-plan');
  assert.ok(vsIndexHtml.includes('href="/deepseek-coding-plan/"'), 'vs/index.html missing coding plan hub card');
  for (const href of [...COMPARISON_PAGES.map((p) => `/vs/${p.slug}/`), ...requiredCrossLinks]) {
    assert.ok(html.includes(href), `deepseek-coding-plan missing cross-link ${href}`);
  }

  for (const page of COMPARISON_PAGES) {
    for (const id of page.modelIds) {
      const entry = findCatalogEntry(catalog, id);
      assert.ok(entry, `${page.slug}: declared modelId ${id} missing from snapshot catalog`);
      assert.equal(Boolean(entry.tee), /-tee$/i.test(id), `${page.slug}: TEE flag mismatch for ${id}`);
    }
    const warnings = [];
    const pHtml = renderComparisonPageHtml({ shellHtml: shell, page, catalog, warn: (m) => warnings.push(m) });
    assert.deepEqual(warnings, [], `${page.slug}: unexpected missing/mismatched model warnings: ${warnings.join('; ')}`);
    assert.ok(pHtml.includes(`href="https://malibu.tech/vs/${page.slug}/"`), `${page.slug} missing canonical`);
    assert.ok(pHtml.includes(page.competitor), `${page.slug} missing competitor name`);
    assert.ok(pHtml.includes('Checked December 27, 2026'), `${page.slug} missing checked date`);
    assert.ok(pHtml.includes('"@type":"FAQPage"'), `${page.slug} missing FAQPage JSON-LD`);
    assert.ok(vsIndexHtml.includes(`href="/vs/${page.slug}/"`), `vs/index.html missing card for ${page.slug}`);
    assert.ok(llmsTxt.includes(`https://malibu.tech/vs/${page.slug}/`), `llms.txt missing ${page.slug}`);
    assert.doesNotMatch(pHtml.replace(/<(?:td|span)[^>]*>—<\/(?:td|span)>/g, ''), /[\u2014\u2013\u2018\u2019\u201C\u201D]|Wholesale Pass|Malibu Plans|\b(?:Starter|Builder|Pro|Max) Plan\b/, `${page.slug} forbidden copy`);
    assert.doesNotMatch(scrubAllowedProductNames(pHtml), BANNED_SLOP_RE, `${page.slug} banned AI slop`);
    for (const href of ['/deepseek-coding-plan/', ...requiredCrossLinks]) {
      assert.ok(pHtml.includes(href), `${page.slug} missing cross-link ${href}`);
    }
  }
  const freeShort = `${FREE_DAILY_TOKENS / 1_000_000}M`;
  assert.ok(vsIndexHtml.includes(`$${UNLIMITED_PLAN.priceUsd}/mo, ${UNLIMITED_PLAN.maxConcurrentSlots} concurrent streams`), 'vs/index.html OpenCode Go card must match UNLIMITED_PLAN');
  assert.ok(vsIndexHtml.includes(`${freeShort} free GLM tokens/day`), 'vs/index.html GLM card must match FREE_DAILY_TOKENS');
  assert.ok(llmsTxt.includes(`$${UNLIMITED_PLAN.priceUsd}/mo, ${UNLIMITED_PLAN.maxConcurrentSlots} streams`), 'llms.txt OpenCode Go line must match UNLIMITED_PLAN');
  assert.ok(llmsTxt.includes(`${freeShort} free tokens/day on GLM 5.3 Flash Uncensored`), 'llms.txt GLM line must match FREE_DAILY_TOKENS');

  const routerplusPage = COMPARISON_PAGES.find((p) => p.slug === 'routerplus-pass');
  const teeModel = catalog.find((m) => m.id === 'deepseek-v4.1-flash-1214-uncensored-tee');
  const baseModel = catalog.find((m) => m.id === 'deepseek-v4.1-flash-1214-uncensored');
  assert.ok(teeModel && baseModel, 'snapshot must include both TEE and non-TEE DeepSeek 1214 Uncensored');
  const routerplusHtml = renderComparisonPageHtml({ shellHtml: shell, page: routerplusPage, catalog, warn: null });
  assert.ok(routerplusHtml.includes(teeModel.price.prompt), 'TEE row must show TEE price');
  assert.ok(routerplusHtml.includes('TEE (EHBP required)'), 'TEE row must be labeled TEE');
  const missingWarnings = [];
  const withoutTee = renderComparisonPageHtml({
    shellHtml: shell,
    page: routerplusPage,
    catalog: catalog.filter((m) => m.id !== 'deepseek-v4.1-flash-1214-uncensored-tee'),
    warn: (m) => missingWarnings.push(m),
  });
  assert.doesNotMatch(withoutTee, /TEE \(EHBP required\)/, 'missing TEE entry must drop the TEE row rather than substituting non-TEE');
  assert.ok(missingWarnings.some((w) => w.includes('deepseek-v4.1-flash-1214-uncensored-tee')), 'missing TEE entry must emit a warning');

  const dist = mkdtempSync(join(tmpdir(), 'malibu-cp-'));
  try {
    const routes = compileCodingPlanPage({ distDir: dist, catalog, shellHtml: shell });
    assert.deepEqual(routes, ['/deepseek-coding-plan/', ...COMPARISON_PAGES.map((p) => `/vs/${p.slug}/`)]);
    const { sets } = writeSitemaps({ distDir: dist, postsDir: null, contentDir: null });
    const locs = sets['sitemap-vs.xml'].map((e) => e.loc);
    for (const route of routes) assert.ok(locs.includes(`https://malibu.tech${route}`), `sitemap-vs.xml missing ${route}`);
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
});
