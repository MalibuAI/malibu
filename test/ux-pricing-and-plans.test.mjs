import assert from 'node:assert/strict';
import { withoutPartnerProgram } from './partner-words.mjs';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import {
  buildUnifiedCatalog,
  canonicalCatalogId,
  modelFamilyLogo,
  renderHomeModelRows,
  renderModelCards,
  renderPricingTable,
  unifiedModelMatchesFilter,
} from '../src/models-data.mjs';
import { buildModelFaqs, renderModelPageHtml } from '../scripts/build-seo-models.mjs';
import { MEMBER_COVERED_MODELS, MEMBER_TIERS, WHOLESALE_MODELS } from '../src/plans-data.mjs';
import { OFFICIAL_MODEL_BENCHMARKS, deepseekComparisonHtml, resolvePriceComparison } from '../src/pricing-benchmarks.mjs';
import {
  formatFlashTierSummary,
  renderPlanIncludedRowsHtml,
  renderSignedOutHtml,
} from '../console/views/balance-helpers.mjs';
import {
  buildPaymentRailPills,
  summarizeLiveModels,
} from '../console/views/dashboard-helpers.mjs';

const ROOT = process.cwd();
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

test('resolvePriceComparison computes official API benchmarks, live-rate guard, and Plan discounts', () => {
  const ds = resolvePriceComparison(
    'deepseek/deepseek-v4.1-flash',
    { prompt: '$0.042', completion: '$0.175', cached: '$0.006' },
    canonicalCatalogId,
  );
  assert.equal(ds.officialPrompt, '$0.30');
  assert.equal(ds.officialCompletion, '$1.20');
  assert.equal(ds.benchmarkLabel, 'DeepSeek API peak');
  // (0.90 - 0.1295) / 0.90 = 85.6% -> 86%
  assert.equal(ds.discountPct, 86);
  // No saving is shown once DeepSeek's off-peak price is lower than ours.
  assert.equal(resolvePriceComparison('deepseek-v4.1-flash', { prompt: '$0.20', completion: '$0.70' }).discountPct, 0);
  // DeepSeek V4.1 Flash is not a member-covered model: no plan pill, no retired Tier 2 rate.
  assert.equal(ds.planBest, false);
  assert.equal(ds.planBestPrompt, null);
  assert.equal(ds.planDiscountPct, 0);
  const fast = resolvePriceComparison(
    'deepseek/deepseek-v4.1-flash-uncensored',
    { prompt: '$0.15', completion: '$0.56' },
    canonicalCatalogId,
  );
  assert.equal(fast.planBest, false);

  const claude = resolvePriceComparison(
    'anthropic/claude-sonnet-5.5',
    { prompt: '$1.59', completion: '$7.95' },
    canonicalCatalogId,
  );
  assert.equal(claude.officialPrompt, '$2.00');
  assert.equal(claude.officialCompletion, '$10.00');
  assert.equal(claude.discountPct, 21);

  const gpt = resolvePriceComparison(
    'openai/gpt-6.2-astra',
    { prompt: '$3.99', completion: '$19.99' },
    canonicalCatalogId,
  );
  assert.equal(gpt.officialPrompt, '$8.00');
  assert.equal(gpt.officialCompletion, '$40.00');
  assert.equal(gpt.discountPct, 50);
  assert.equal(gpt.planTier, 'Max');

  const gemini = resolvePriceComparison(
    'google/gemini-4-neon',
    { prompt: '$1.85', completion: '$9.25' },
    canonicalCatalogId,
  );
  assert.equal(gemini.officialPrompt, '$3.00');
  assert.equal(gemini.officialCompletion, '$15.00');
  assert.equal(gemini.discountPct, 38);

  const dsUncensored = resolvePriceComparison(
    'deepseek/deepseek-v4.1-flash-uncensored',
    { prompt: '$0.15', completion: '$0.55' },
    canonicalCatalogId,
  );
  assert.equal(dsUncensored.officialPrompt, null);
  assert.equal(dsUncensored.discountPct, 0);
  // The Fast route is not member-covered: no plan pill.
  assert.equal(dsUncensored.planBest, false);
  assert.equal(dsUncensored.planDiscountPct, 0);

  const qwen4 = resolvePriceComparison(
    'qwen-4-35b-uncensored',
    { prompt: '$0.12', completion: '$0.72' },
    canonicalCatalogId,
  );
  assert.equal(qwen4.officialPrompt, null);
  assert.equal(qwen4.discountPct, 0);
  assert.equal(qwen4.planBest, true);
  assert.equal(qwen4.planBaseline, 'Malibu PAYG');
  assert.equal(qwen4.planDiscountPct, 12);

  // Guard: if Malibu rate >= benchmark, never emit a negative or misleading discount.
  const expensive = resolvePriceComparison(
    'claude-sonnet-5.5',
    { prompt: '$2.50', completion: '$12.00' },
    canonicalCatalogId,
  );
  assert.equal(expensive.officialPrompt, null);
  assert.equal(expensive.discountPct, 0);

  // Guard: -tee SKUs must remain isolated and never inherit base model benchmarks or Plan discounts.
  const teeDs = resolvePriceComparison(
    'deepseek/deepseek-v4.1-flash-1214-uncensored-tee',
    { prompt: '$0.28', completion: '$1.19' },
    canonicalCatalogId,
  );
  assert.equal(teeDs.officialPrompt, null);
  assert.equal(teeDs.discountPct, 0);
  assert.equal(teeDs.planBest, false);
  assert.equal(teeDs.planDiscountPct, 0);

  // Even with a naive canonicalizer that strips -tee, lookupBenchmark refuses cross-TEE inheritance.
  const forcedNonTeeCanonical = resolvePriceComparison(
    'deepseek-v4.1-flash-1214-uncensored-tee',
    { prompt: '$0.28', completion: '$1.19' },
    (s) => s.replace(/-tee$/, ''),
  );
  assert.equal(forcedNonTeeCanonical.officialPrompt, null);
  assert.equal(forcedNonTeeCanonical.planBest, false);
});

test('plans/index.html exposes included models and member tier discounts above the fold', () => {
  const html = read('plans/index.html');
  const hero = html.split('<section id="unlimited"')[0];
  const cards = hero.match(/<article class="plans-tier-card[^"]*">[\s\S]*?<\/article>/g) || [];
  assert.equal(cards.length, 4, 'four tier cards');
  const expectedNames = MEMBER_COVERED_MODELS.map((m) => m.name).sort();
  let firstCardOrder = null;
  for (const card of cards) {
    const itemCount = (card.match(/<li[\s>]/g) || []).length;
    const listed = [...card.matchAll(/<li>[\s\S]*?<span>([\s\S]*?)<\/span>\s*<\/li>/g)]
      .map((m) => m[1].replace(/<[^>]+>/g, '').trim());
    assert.equal(itemCount, listed.length, 'every card list item is a plain model entry');
    assert.deepEqual([...listed].sort(), expectedNames, 'each tier card lists exactly the covered models');
    firstCardOrder ??= listed;
    assert.deepEqual(listed, firstCardOrder, 'all tier cards list the models in the same order');
    assert.ok(card.includes(`${MEMBER_COVERED_MODELS.length} covered models`), 'card states the covered model count');
    const visible = card.split('<details')[0].match(/<li[\s>]/g) || [];
    const hidden = MEMBER_COVERED_MODELS.length - visible.length;
    assert.ok(card.includes(`+ ${hidden} more covered models`), `toggle says + ${hidden} more covered models`);
  }
  assert.match(hero, /5% off/);
  assert.match(hero, /8% off/);
  assert.match(hero, /10% off/);
  assert.match(hero, /12% off/);
  assert.match(hero, /11 covered models/);
  assert.match(html, /Claude models and TEE routes stay on standard PAYG/);
  assert.match(html, /<th scope="col" id="th-max" class="plans-col-max">Max \(12%\)<\/th>/);
});

test('Console surfaces Plans & Billing, derived rates, official discounts, and What you get overview', () => {
  const consoleHtml = read('console/index.html');
  assert.match(consoleHtml, /data-workspace="balance"[^>]*>.*Pricing &amp; Billing<\/button>/);

  const balanceJs = read('console/views/balance.js');
  assert.match(balanceJs, /pass-included-strip/);
  assert.match(balanceJs, /Included in every Member Tier/);
  assert.match(balanceJs, /renderPlanIncludedRowsHtml\(\)/);
  assert.match(balanceJs, /formatFlashTierSummary\(tier\.rateTier\)/);

  assert.equal(formatFlashTierSummary('t2'), 'DeepSeek Flash $0.014/$0.105 (-91% in / -83% out vs DeepSeek off-peak)');
  const includedRows = renderPlanIncludedRowsHtml();
  assert.match(includedRows, /-91% in \/ -83% out vs DeepSeek off-peak/);
  assert.match(includedRows, /-15% in \/ -13% out vs PAYG/);
  assert.match(includedRows, /-32% in \/ -61% out vs PAYG/);

  const signedOutDefault = renderSignedOutHtml('');
  assert.match(signedOutDefault, /What you get with Member Tiers/);
  assert.match(signedOutDefault, /DeepSeek V4\.1 Flash/);
  assert.match(signedOutDefault, /-91% in \/ -83% out vs DeepSeek off-peak/);

  const signedOutUnlimited = renderSignedOutHtml('unlimited');
  assert.match(signedOutUnlimited, /Sign in to activate Unlimited Plan \(\$29 \/ 30d\)/);
  assert.doesNotMatch(signedOutUnlimited, /no longer offered|pilot seat/);

  const modelsJs = read('console/views/models.js');
  assert.match(modelsJs, /resolvePriceComparison/);
  assert.match(modelsJs, /data-dir-filter="discounted"/);
  assert.match(modelsJs, /vs Official prices/);
  assert.match(modelsJs, /View Pricing \(5% to 12% off 11 models with Member Tiers\)/);
  // Delegated click handler on root ignores buttons inside clickable table rows and navigates [data-go].
  assert.match(modelsJs, /if \(row && !e\.target\.closest\('a, button'\)\)/);
  assert.match(modelsJs, /const go = e\.target\.closest\('\[data-go\]'\);[\s\S]*e\.stopPropagation\(\);/);
  assert.match(modelsJs, /root\.addEventListener\('click', onClick\)/);

  const dashboardJs = read('console/views/dashboard.js');
  assert.match(dashboardJs, /what-you-get-grid/);
  assert.match(dashboardJs, /Live model routes/);
  assert.match(dashboardJs, /summarizeLiveModels/);
  assert.match(dashboardJs, /buildPaymentRailPills/);
  assert.match(dashboardJs, /console-quick-strip/);
  assert.doesNotMatch(dashboardJs, /API Key Sellers Market|Open Seller Earn|Sell API Keys/);
  assert.doesNotMatch(dashboardJs, /Enterprise Postpaid USD|Enterprise USD|Credit \/ Debit Card \(Stripe\) · Planned|USDT on Tron \(TRC-20\) · Soon/);
  assert.doesNotMatch(read('console/views/limits.js'), /postpaid enterprise limits|Enterprise USD/i);
});

test('summarizeLiveModels deduplicates /v1/models ids, excludes -tee from uncensored count, and falls back cleanly', () => {
  const payload = {
    data: [
      { id: 'glm-5.3-flash-uncensored' },
      { id: 'GLM-5.3-Flash-Uncensored' },
      { id: 'deepseek-v4.1-flash-uncensored' },
      { id: 'deepseek-v4.1-flash-1214-uncensored-tee' },
      { id: 'claude-sonnet-5.5' },
    ],
  };
  assert.deepEqual(summarizeLiveModels(payload, { models: [{ id: 'a' }] }, {}), {
    total: 4,
    uncensored: 2,
    tee: 1,
  });
  assert.deepEqual(summarizeLiveModels(null, { models: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] }, {}), {
    total: 3,
    uncensored: 0,
    tee: 0,
  });
});

test('buildPaymentRailPills keeps signed-out rails neutral and gates signed-in live rails on balance', () => {
  const out = buildPaymentRailPills({ signedOut: true });
  assert.equal(out.some((p) => p.label.includes('Enterprise')), false);
  assert.equal(out.some((p) => p.cls === 'live'), false);

  const baseOnly = buildPaymentRailPills({
    balance: {},
    signedOut: false,
    isTronEnabled: () => false,
    getStripeMeta: () => ({ enabled: false }),
  });
  assert.deepEqual(baseOnly, [{ label: '● USDC (Base)', cls: 'live' }]);

  const allLive = buildPaymentRailPills({
    balance: { tron: true, stripe: true },
    signedOut: false,
    isTronEnabled: () => true,
    getStripeMeta: () => ({ enabled: true }),
  });
  assert.deepEqual(allLive, [
    { label: '● USDC (Base)', cls: 'live' },
    { label: '● USDT (Tron)', cls: 'live' },
    { label: '● Card (Stripe)', cls: 'live' },
  ]);
});

test('renderModelCards, index.html, models/index.html, and build-seo-models expose reference discounts and router focus safely', () => {
  const cards = renderModelCards(
    { models: [] },
    {
      usd_per_million_credits: 1,
      rows: {
        'deepseek/deepseek-v4.1-flash': {
          prompt_rate_per_mtok: 42000,
          completion_rate_per_mtok: 175000,
          prompt_cache_hit_rate_per_mtok: 6000,
        },
      },
    },
  );
  assert.match(cards, /pricing-price-orig">\$0\.30 \/ \$1\.20<\/s>/);
  assert.match(cards, /-86% vs DeepSeek API, peak, uncached/);
  // DeepSeek V4.1 Flash is not a member-covered model, so its card carries no plan pill.
  const dsCard = cards.match(/<article class="model-card" id="deepseek-v4-1-flash"[\s\S]*?<\/article>/)?.[0] || '';
  assert.match(dsCard, /-86% vs DeepSeek API, peak, uncached/);
  assert.doesNotMatch(dsCard, /on Plans|pricing-plan-pill|-93%/);

  const indexHtml = read('index.html');
  assert.doesNotMatch(indexHtml, /Inside Malibu for Mac|Turn an idle Mac into supply|Have a Mac\? Earn credits|data-app-tour/);
  assert.doesNotMatch(indexHtml, /id="sellers-market"|#sellers-market|sellers-(?:head|grid|card|step-num)|Earn from unused API capacity\.|data-topo-mode="market"/);
  assert.doesNotMatch(read('models/index.html'), /#sellers-market/);
  assert.doesNotMatch(read('plans/index.html'), /#sellers-market/);
  assert.doesNotMatch(read('src/styles.css'), /sellers-(?:market|head|grid|card|step-num|foot-strip)/);
  assert.doesNotMatch(read('src/home-router.mjs'), /Console Earn|market:\s*'API Key Market|TOPO_COPY\.market|data-topo-mode="market"/);
  const balanceJs = read('console/views/balance.js');
  assert.doesNotMatch(balanceJs, /data-open-earn/);
  assert.match(balanceJs, /Existing Earn seller\? <a href="\/console\/earn\/">Open Earn<\/a>/);
  assert.match(indexHtml, /How Malibu saves you money\./);
  assert.match(indexHtml, /Malibu routes your requests to competitively priced AI inference providers, automatically switching when a better price becomes available\./);
  assert.match(indexHtml, /href="\/docs\/network\/discovery-and-routing"[^>]*>How routing works →/);
  assert.match(indexHtml, /data-routing-savings/);
  assert.match(indexHtml, /src="\/logo-mark\.png"/);
  assert.equal((indexHtml.match(/data-rsave-provider="/g) || []).length, 3);
  assert.match(indexHtml, /Need uncensored models\?/);
  assert.match(indexHtml, /Access open-weight and uncensored models through the same API\./);
  assert.match(indexHtml, /href="\/uncensored\/"[^>]*>Explore uncensored models →/);
  assert.equal((indexHtml.match(/class="unc-mcard /g) || []).length, 3);
  assert.match(indexHtml, /data-home-filter="discounted"/);
  assert.match(indexHtml, />vs Official prices</);
  assert.match(indexHtml, /Same models\. Lower prices\./);
  assert.match(indexHtml, /Compare Malibu with official API rates\./);
  assert.match(indexHtml, /View all models and pricing →/);
  assert.doesNotMatch(indexHtml, /class="payg-strip"|data-live-models-asof|class="home-asof"/);
  assert.ok(indexHtml.indexOf('id="proof"') < indexHtml.indexOf('id="manifesto"'));

  const homeDemandHtml = renderHomeModelRows(
    { models: [] },
    {
      usd_per_million_credits: 1,
      rows: {
        'zai-org/glm-5.3': { prompt_rate_per_mtok: 600000, completion_rate_per_mtok: 2250000 },
        'moonshotai/kimi-k3': { prompt_rate_per_mtok: 1990000, completion_rate_per_mtok: 9950000 },
        'deepseek/deepseek-v4.1-flash-1214-uncensored-tee': { prompt_rate_per_mtok: 580000, completion_rate_per_mtok: 1790000 },
        'deepseek/deepseek-v4.1-flash-uncensored': { prompt_rate_per_mtok: 150000, completion_rate_per_mtok: 550000 },
        'deepseek/deepseek-v4.1-flash': { prompt_rate_per_mtok: 42000, completion_rate_per_mtok: 175000 },
        'google/gemini-4-neon': { prompt_rate_per_mtok: 1200000, completion_rate_per_mtok: 4500000 },
        'anthropic/claude-sonnet-5.5': { prompt_rate_per_mtok: 1500000, completion_rate_per_mtok: 7500000 },
        'openai/gpt-6.2-astra': { prompt_rate_per_mtok: 900000, completion_rate_per_mtok: 4500000 },
      },
    },
    {
      models: [
        { id: 'zai-org/glm-5.3', name: 'GLM 5.3', uncensored: false, tee: false, modality: 'text', demand_rank: 3, tokens_24h: 10 },
        { id: 'moonshotai/kimi-k3', name: 'Kimi K3', uncensored: false, tee: false, modality: 'text', tokens_24h: 999999 },
        { id: 'deepseek/deepseek-v4.1-flash-1214-uncensored-tee', name: 'DeepSeek V4.1 Flash 1214 Uncensored TEE', uncensored: true, tee: true, modality: 'text', demand_rank: 5, tokens_24h: 1 },
        { id: 'deepseek/deepseek-v4.1-flash-uncensored', name: 'DeepSeek V4.1 Flash Uncensored', uncensored: true, tee: false, modality: 'text', demand_rank: 1, tokens_24h: 1 },
        { id: 'deepseek/deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash', uncensored: false, tee: false, modality: 'text', demand_rank: 2, tokens_24h: 999999999 },
        { id: 'google/gemini-4-neon', name: 'Gemini 4 Neon', uncensored: false, tee: false, modality: 'text', demand_rank: 4, tokens_24h: 50 },
        { id: 'anthropic/claude-sonnet-5.5', name: 'Claude Sonnet 5.5', uncensored: false, tee: false, modality: 'text', tokens_24h: 1 },
        { id: 'openai/gpt-6.2-astra', name: 'Gpt 6.2 Astra', uncensored: false, tee: false, modality: 'text', tokens_24h: 1 },
      ],
    },
  );
  const dsUncIdx = homeDemandHtml.indexOf('data-model-slug="deepseek-v4.1-flash-uncensored"');
  const dsIdx = homeDemandHtml.indexOf('data-model-slug="deepseek-v4.1-flash"');
  const glmIdx = homeDemandHtml.indexOf('data-model-slug="glm-5.3"');
  const geminiIdx = homeDemandHtml.indexOf('data-model-slug="gemini-4-neon"');
  const teeIdx = homeDemandHtml.indexOf('data-model-slug="deepseek-v4.1-flash-1214-uncensored-tee"');
  const gptIdx = homeDemandHtml.indexOf('data-model-slug="gpt-6.2-astra"');
  const claudeIdx = homeDemandHtml.indexOf('data-model-slug="claude-sonnet-5.5"');
  const kimiIdx = homeDemandHtml.indexOf('data-model-slug="kimi-k3"');
  assert.ok(dsUncIdx >= 0 && dsUncIdx < dsIdx && dsIdx < glmIdx && glmIdx < geminiIdx && geminiIdx < teeIdx);
  // Unranked models follow ranked models in fallback order (GPT -> Claude -> other), ignoring tokens_24h.
  assert.ok(teeIdx < gptIdx && gptIdx < claudeIdx && claudeIdx < kimiIdx);
  assert.match(homeDemandHtml, /data-label="vs Official prices"/);
  assert.match(homeDemandHtml, /pricing-discount-pill">-89%</);
  assert.match(homeDemandHtml, /pricing-discount-pill">-25%</);
  assert.match(homeDemandHtml, /pricing-discount-pill">-67%</);
  assert.match(homeDemandHtml, /pricing-discount-pill">-86%</);
  assert.match(homeDemandHtml, /pricing-neutral-pill">NVIDIA TEE</);
  assert.match(homeDemandHtml, /pricing-neutral-pill">Uncensored</);
  assert.match(homeDemandHtml, /pricing-neutral-pill">Direct rate</);
  assert.doesNotMatch(homeDemandHtml, /pricing-plan-pill|pricing-discount-sub|pricing-price-muted">-<\/span><\/td>/);

  // When demand_rank is absent altogether, fallback never uses tokens_24h (which includes Unlimited).
  const homeFallbackHtml = renderHomeModelRows(
    { models: [] },
    {
      usd_per_million_credits: 1,
      rows: {
        'deepseek/deepseek-v4.1-flash-1214': { prompt_rate_per_mtok: 99000, completion_rate_per_mtok: 395000 },
        'openai/gpt-6.2-astra': { prompt_rate_per_mtok: 900000, completion_rate_per_mtok: 4500000 },
        'anthropic/claude-sonnet-5.5': { prompt_rate_per_mtok: 1500000, completion_rate_per_mtok: 7500000 },
      },
    },
    {
      models: [
        { id: 'deepseek/deepseek-v4.1-flash-1214', name: 'DeepSeek V4.1 Flash 1214', uncensored: false, tee: false, modality: 'text', tokens_24h: 9_000_000_000 },
        { id: 'anthropic/claude-sonnet-5.5', name: 'Claude Sonnet 5.5', uncensored: false, tee: false, modality: 'text', tokens_24h: 10 },
        { id: 'openai/gpt-6.2-astra', name: 'GPT-6.2 Astra', uncensored: false, tee: false, modality: 'text', tokens_24h: 1 },
      ],
    },
  );
  assert.ok(homeFallbackHtml.indexOf('data-model-slug="gpt-6.2-astra"') < homeFallbackHtml.indexOf('data-model-slug="claude-sonnet-5.5"'));
  assert.ok(homeFallbackHtml.indexOf('data-model-slug="claude-sonnet-5.5"') < homeFallbackHtml.indexOf('data-model-slug="deepseek-v4.1-flash-1214"'));

  const logoPaths = [...new Set([...indexHtml.matchAll(/src="(\/images\/logos\/[^"]+\.svg)"/g)].map((m) => m[1]))];
  assert.equal(logoPaths.length, 21);
  for (const rel of logoPaths) {
    assert.ok(existsSync(join(ROOT, 'public', rel.slice(1))), `Missing homepage logo asset: ${rel}`);
  }

  const uncCards = [...indexHtml.matchAll(/class="unc-mcard\b[^"]*"\s+data-model-id="([^"]+)"[\s\S]*?class="unc-mcard-name">([^<]+)</g)];
  assert.equal(uncCards.length, 3);
  const snap = JSON.parse(read('src/data/live-snapshot.json'));
  const catalog = buildUnifiedCatalog({
    routability: snap.routability,
    rateCard: snap.rateCard,
    routerStats: snap.routerStats,
    includeOffline: true,
  });
  for (const [, id, name] of uncCards) {
    assert.equal(canonicalCatalogId(id), id, `Uncensored card ID must be canonical: ${id}`);
    const entry = catalog.find((m) => m.id === id || canonicalCatalogId(m.id) === id);
    assert.ok(entry, `Featured uncensored card missing from models-data catalog: ${id}`);
    assert.equal(entry.kind, 'uncensored', `Featured uncensored card is not uncensored: ${id}`);
    assert.equal(entry.name, name.trim(), `Featured uncensored card name drift for ${id}`);
    assert.ok(entry.price, `Featured uncensored card missing rate-card price: ${id}`);
  }

  const homeRouterJs = read('src/home-router.mjs');
  assert.match(homeRouterJs, /if \(typeof document !== 'undefined' && document\.querySelector\('\[data-app-tour\]'\)\) \{\s*initAppTour\(\);\s*\}/);
  // Confirm zero remaining references to removed /#app-tour or /#host anchors across public HTML/docs/blog/console/content/src.
  const scanRoots = ['index.html', 'host', 'models', 'plans', 'vs', 'docs', 'blog', 'console', 'content', 'public', 'src'];
  const collectFiles = (entry) => {
    const abs = join(ROOT, entry);
    const st = statSync(abs);
    if (st.isFile()) return /\.(html|mdx?|js|mjs|xml|txt|json)$/i.test(entry) ? [entry] : [];
    return readdirSync(abs).flatMap((child) => collectFiles(join(entry, child)));
  };
  for (const rel of scanRoots.flatMap(collectFiles)) {
    assert.doesNotMatch(
      read(rel),
      /https?:\/\/malibu\.tech\/#(?:app-tour|host)|\/#app-tour|\/#host|href="#(?:app-tour|host)"/i,
      `Stale anchor in ${rel}`,
    );
  }

  const modelsHtml = read('models/index.html');
  assert.match(modelsHtml, /data-dir-filter="discounted"/);
  assert.match(modelsHtml, /value="discount-desc"/);
  assert.match(modelsHtml, />Input \/ 1M</);
  assert.match(modelsHtml, />Output \/ 1M</);
  assert.match(modelsHtml, />vs Official prices</);
  assert.match(modelsHtml, /<h1>Models &amp; pricing\.<\/h1>/);
  assert.match(modelsHtml, /data-live-popular-models/);
  assert.match(modelsHtml, /class="pricing-tier-card pricing-tier-card--featured">[\s\S]*?Member Tiers/);
  assert.match(modelsHtml, /Save on every request[\s\S]*Start with Unlimited[\s\S]*Pay less for repeated prompts[\s\S]*More control over your AI/);
  assert.match(modelsHtml, /href="\/docs\/guides\/pricing-comparison"/);
  assert.match(modelsHtml, /href="\/docs\/guides\/sticky-conversations"/);
  assert.match(modelsHtml, /href="\/docs\/network\/router-and-tee"/);
  assert.match(modelsHtml, /href="\/trust\/"/);
  assert.match(modelsHtml, /href="\/privacy\/"/);
  assert.doesNotMatch(modelsHtml, /payg-tier-rails|data-live-only-toggle|Routable now|data-models-view|data-live-model-cards|models-results-row|Local Mac App &amp; Node|Download Malibu for Mac|Smallest Mac memory/);

  // Header column counts on / and /models/ match emitted renderHomeModelRows / renderPricingTable row cells.
  const sampleRouterStats = {
    models: [{ id: 'deepseek/deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash', uncensored: false, tee: false, modality: 'text' }],
  };
  const sampleRateCard = {
    usd_per_million_credits: 1,
    rows: { 'deepseek/deepseek-v4.1-flash': { prompt_rate_per_mtok: 42000, completion_rate_per_mtok: 175000 } },
  };
  const homeHead = indexHtml.match(/<table[^>]*>[\s\S]*?<thead>([\s\S]*?)<\/thead>[\s\S]*?data-live-home-models/)?.[1] || '';
  const homeThCount = (homeHead.match(/<th\b/g) || []).length;
  const homeFirstRow = renderHomeModelRows({ models: [] }, sampleRateCard, sampleRouterStats).match(/<tr[^>]*data-model-href=[\s\S]*?<\/tr>/)?.[0] || '';
  const homeTdCount = (homeFirstRow.match(/<td\b/g) || []).length;
  assert.equal(homeThCount, 6);
  assert.equal(homeTdCount, homeThCount);

  const dirHead = modelsHtml.match(/<thead>([\s\S]*?)<\/thead>[\s\S]*?data-live-pricing-rows/)?.[1] || '';
  const dirThCount = (dirHead.match(/<th\b/g) || []).length;
  const dirTableHtml = renderPricingTable({ models: [] }, sampleRateCard, sampleRouterStats);
  const dirFirstRow = dirTableHtml.match(/<tr[^>]*data-model-href=[\s\S]*?<\/tr>/)?.[0] || '';
  const dirOfflineRow = dirTableHtml.match(/<tr[^>]*data-live="false"[\s\S]*?<\/tr>/)?.[0] || '';
  const dirLiveRow = dirTableHtml.match(/<tr[^>]*data-model-slug="deepseek-v4\.1-flash"[\s\S]*?<\/tr>/)?.[0] || '';
  const dirTdCount = (dirFirstRow.match(/<td\b/g) || []).length;
  assert.equal(dirThCount, 6);
  assert.equal(dirTdCount, dirThCount);
  assert.match(dirFirstRow, /pricing-live-dot" title="Live now"/);
  assert.match(dirOfflineRow, /pricing-catalog-dot" aria-hidden="true"/);
  assert.match(dirLiveRow, /pricing-live-dot" title="Live now"/);
  assert.match(dirFirstRow, /pricing-monogram--logo[\s\S]*?<img class="pricing-monogram-img"/);
  assert.match(homeFirstRow, /pricing-monogram--logo[\s\S]*?<img class="pricing-monogram-img"/);
  assert.doesNotMatch(dirOfflineRow, /pricing-live-dot|title="Live now"|pricing-plan-pill|pricing-discount-sub|pricing-cell-caps|Try in Console/);

  for (const slug of [
    'claude-opus-5.5', 'gpt-6.2-astra', 'gemini-4-neon', 'gemma-4-26b-a4b-it',
    'deepseek-v4.1-flash', 'glm-5.3', 'kimi-k3', 'qwen3-8b', 'minimax-m3.1-flash',
    'grok-4.7', 'llama-3.2-3b-instruct', 'nemotron-3-nano-30b-a3b', 'kling-3',
    'seedance-2.5', 'wan-3', 'mimo-v2.6-pro', 'mistral-large', 'lfm3-1.7b', 'flux-pro',
  ]) {
    const logo = modelFamilyLogo(slug);
    assert.ok(logo?.src, `Expected official logo mapping for ${slug}`);
    assert.ok(existsSync(join(ROOT, 'public', logo.src.slice(1))), `Missing model logo asset on disk: ${logo.src}`);
  }
  assert.ok(existsSync(join(ROOT, 'public/images/ui/chevron-down.svg')));

  // Directory filter count spans in models/index.html stay in sync with src/models-live.mjs counts and null-safe querySelectorAll.
  const modelsLiveJs = read('src/models-live.mjs');
  const htmlCountKeys = [...modelsHtml.matchAll(/data-dir-count="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(htmlCountKeys, ['all', 'free', 'discounted', 'uncensored', 'tee', 'router', 'text', 'image', 'video']);
  assert.doesNotMatch(modelsLiveJs, /counts\.apple_silicon|filter === 'apple_silicon'/);
  assert.match(modelsLiveJs, /document\.querySelectorAll\(`\[data-dir-count="\$\{k\}"\]`\)\.forEach/);

  // Guard hardcoded headline discount figures in models/index.html against canonical benchmarks & plans data.
  const flashBench = OFFICIAL_MODEL_BENCHMARKS['deepseek-v4.1-flash'];
  const flashPlan = WHOLESALE_MODELS.find((m) => m.apiId === 'deepseek-v4.1-flash');
  // Member tiers replaced the legacy T2 rate, so the legacy T2 discount must not be advertised.
  const legacyInOffPcts = [flashBench, flashBench.offPeak].map((ref) => Math.round((1 - flashPlan.t2.in / ref.in) * 100));
  assert.deepEqual(legacyInOffPcts, [95, 91]);
  // The site-wide "up to N%" claim compares V4.1 Flash input with DeepSeek's peak input price.
  const peakInOffPct = Math.round((1 - flashPlan.payg.in / flashBench.in) * 100);
  assert.ok(modelsHtml.includes(`Up to ${peakInOffPct}% off`));
  assert.ok(modelsHtml.includes(`Save up to ${peakInOffPct}% on DeepSeek V4.1 Flash compared to DeepSeek's peak API price.`));
  const heroTitle = `<h1 class="hero-title">One API. Up to ${peakInOffPct}% cheaper tokens.</h1>`;
  assert.ok(indexHtml.includes(heroTitle));
  assert.ok(indexHtml.includes(`up to ${peakInOffPct}% below the official peak API price`));
  for (const pct of legacyInOffPcts) {
    assert.equal(modelsHtml.includes(`${pct}%`), false);
    assert.equal(indexHtml.includes(`${pct}%`), false);
  }
  // Every other hardcoded "up to N%" claim (static pages, runtime repaints and
  // Console) must equal the same computed discount against DeepSeek's peak price.
  const headlineFiles = [
    'index.html',
    'models/index.html',
    'network/index.html',
    'src/main.js',
    'src/network.js',
    'console/index.html',
    'console/views/dashboard.js',
    'console/views/models.js',
  ];
  let headlineCount = 0;
  const maxMemberPct = Math.max(...MEMBER_TIERS.map((t) => t.discountPct));
  for (const rel of headlineFiles) {
    for (const m of read(rel).replace(heroTitle, '').matchAll(/\bup to (\d+)%,? (?:off|cheaper|below|compares?|compared|on)\b/gi)) {
      // "up to 12% off" is the Malibu Plans member discount, a separate claim.
      if (Number(m[1]) === maxMemberPct) continue;
      headlineCount += 1;
      assert.equal(Number(m[1]), peakInOffPct, `${rel}: "${m[0]}" must use the computed ${peakInOffPct}%`);
    }
  }
  assert.ok(headlineCount >= 9, `expected the headline figure in every surface, found ${headlineCount}`);

  // Verify SEO model page rendering guards against NaN and keeps -tee SKUs isolated.
  const shell = read('models/detail/index.html');
  const seoItem = {
    id: 'deepseek-v4.1-flash',
    slug: 'deepseek-v4.1-flash',
    canonicalUrl: 'https://malibu.tech/models/deepseek-v4.1-flash/',
    markdownUrl: 'https://malibu.tech/models/deepseek-v4.1-flash.md',
    name: 'DeepSeek V4.1 Flash',
    kind: 'stock',
    source: 'router',
    status: 'live',
    tee: false,
    modality: 'text',
    price: { prompt: '$0.042', completion: '$0.175', cached: '$0.006' },
  };
  assert.ok(buildModelFaqs(seoItem).length >= 3);
  const seoHtml = renderModelPageHtml(shell, seoItem, [seoItem]);
  assert.doesNotMatch(seoHtml, /NaN/);
  // deepseek-v4.1-flash is not a member-covered model, so no legacy plan table renders.
  assert.doesNotMatch(seoHtml, /Member Tier rates|Malibu Plans member rates|Tier [12]/);

  const teeHtml = renderModelPageHtml(shell, {
    id: 'deepseek-v4.1-flash-1214-uncensored-tee',
    slug: 'deepseek-v4.1-flash-1214-uncensored-tee',
    canonicalUrl: 'https://malibu.tech/models/deepseek-v4.1-flash-1214-uncensored-tee/',
    markdownUrl: 'https://malibu.tech/models/deepseek-v4.1-flash-1214-uncensored-tee.md',
    name: 'DeepSeek V4.1 Flash 1214 Uncensored TEE',
    kind: 'uncensored',
    source: 'router',
    status: 'live',
    tee: true,
    modality: 'text',
    price: { prompt: '$0.58', completion: '$1.79' },
  }, [seoItem]);
  assert.doesNotMatch(teeHtml, /pricing-price-orig|DeepSeek API|Baseline|-93%|-86%|-71%|on Plans/);

  // Non-discounted rows/cards never emit a reference strikethrough.
  const aboveBenchHtml = renderModelCards(
    { models: [] },
    {
      usd_per_million_credits: 1,
      rows: { 'anthropic/claude-sonnet-5.5': { prompt_rate_per_mtok: 2500000, completion_rate_per_mtok: 12000000 } },
    },
  );
  const aboveBenchCard = aboveBenchHtml.match(/<article class="model-card" id="claude-sonnet-5-5"[\s\S]*?<\/article>/)?.[0] || '';
  assert.ok(aboveBenchCard.includes('$2.50 in'));
  assert.doesNotMatch(aboveBenchCard, /pricing-price-orig/);

  // Plan-only model without reference discount (qwen-4-35b-uncensored) renders plan pill + rates cleanly without undefined or strikethrough.
  const qwenRateCard = {
    usd_per_million_credits: 1,
    rows: { 'qwen/qwen-4-35b-a3b-uncensored': { prompt_rate_per_mtok: 120000, completion_rate_per_mtok: 720000 } },
  };
  const qwenTable = renderPricingTable({ models: [] }, qwenRateCard);
  const qwenRow = qwenTable.match(/<tr[^>]*data-model-slug="qwen-4-35b-uncensored"[\s\S]*?<\/tr>/)?.[0] || '';
  assert.match(qwenRow, /pricing-neutral-pill">Uncensored</);
  assert.doesNotMatch(qwenRow, /undefined|pricing-price-orig|pricing-plan-pill|pricing-discount-sub/);

  const qwenCard = renderModelCards({ models: [] }, qwenRateCard)
    .match(/<article[^>]*data-model-slug="qwen-4-35b-uncensored"[\s\S]*?<\/article>/)?.[0] || '';
  assert.match(qwenCard, /-12% on Plans \(vs Malibu PAYG\)/);
  assert.doesNotMatch(qwenCard, /undefined|pricing-price-orig/);

  // -tee SKUs never inherit base-model reference prices, Plan pills, or the discounted filter.
  const teeRouterStats = {
    models: [{ id: 'deepseek/deepseek-v4.1-flash-1214-uncensored-tee', name: 'DeepSeek V4.1 Flash 1214 Uncensored TEE', uncensored: true, tee: true, modality: 'text' }],
  };
  const teeRateCard = {
    usd_per_million_credits: 1,
    rows: { 'deepseek/deepseek-v4.1-flash-1214-uncensored-tee': { prompt_rate_per_mtok: 580000, completion_rate_per_mtok: 1790000 } },
  };
  const teeHomeRow = renderHomeModelRows({ models: [] }, teeRateCard, teeRouterStats)
    .match(/<tr[^>]*data-model-slug="deepseek-v4\.1-flash-1214-uncensored-tee"[\s\S]*?<\/tr>/)?.[0] || '';
  const teeTableRow = renderPricingTable({ models: [] }, teeRateCard, teeRouterStats)
    .match(/<tr[^>]*data-model-slug="deepseek-v4\.1-flash-1214-uncensored-tee"[\s\S]*?<\/tr>/)?.[0] || '';
  const teeCardHtml = renderModelCards({ models: [] }, teeRateCard, teeRouterStats)
    .match(/<article[^>]*data-model-slug="deepseek-v4\.1-flash-1214-uncensored-tee"[\s\S]*?<\/article>/)?.[0] || '';
  for (const snippet of [teeHomeRow, teeTableRow, teeCardHtml]) {
    assert.ok(snippet.length > 0);
    assert.doesNotMatch(snippet, /pricing-price-orig|pricing-discount-pill|pricing-plan-pill|on Plans/);
  }
  assert.equal(
    unifiedModelMatchesFilter(
      { id: 'deepseek-v4.1-flash-1214-uncensored-tee', name: 'DeepSeek V4.1 Flash 1214 Uncensored TEE', source: 'router', kind: 'uncensored', tee: true, modality: 'text', status: 'live', price: { prompt: '$0.58', completion: '$1.79' } },
      'discounted',
    ),
    false,
  );
});

test('all modified public and console files stay free of em/en dashes, Wholesale Pass, forbidden suppliers, and internal leaks', () => {
  const forbiddenSuppliers = /\b(partner|partners|upstream|reseller|third-party|third parties|openrouter|chutes|phala|venice)\b/i;
  const internalLeak = /\b(streamvc|MacProvider)\b/i;
  const targets = [
    'src/pricing-benchmarks.mjs',
    'src/home-router.mjs',
    'src/main.js',
    'src/models-data.mjs',
    'src/models-live.mjs',
    'src/model-detail.mjs',
    'index.html',
    'models/index.html',
    'plans/index.html',
    'console/index.html',
    'console/views/balance.js',
    'console/views/balance-helpers.mjs',
    'console/views/models.js',
    'console/views/dashboard.js',
  ];
  for (const rel of targets) {
    const content = read(rel);
    if (rel === 'index.html' || rel === 'models/index.html' || rel === 'plans/index.html' || rel === 'console/index.html') {
      const visible = withoutPartnerProgram(content)
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/>—</g, '><')
        .replace(/<!--live:[^>]+-->—<!--\/live:[^>]+-->/g, '')
        .replace(/X-MacProvider-Conversation/g, '');
      assert.equal(visible.match(forbiddenSuppliers), null, `Forbidden supplier term in ${rel}`);
      if (rel !== 'console/index.html') {
        assert.equal(visible.match(/[—–]/), null, `Found em/en dash in ${rel}`);
      }
      assert.equal(visible.match(/Wholesale Pass/i), null, `Found Wholesale Pass in ${rel}`);
      assert.equal(visible.match(internalLeak), null, `Found internal leak in ${rel}`);
    } else {
      assert.equal(content.match(forbiddenSuppliers), null, `Forbidden supplier term in ${rel}`);
      if (rel === 'console/views/balance.js' || rel === 'console/views/balance-helpers.mjs' || rel === 'console/views/dashboard.js' || rel === 'console/views/models.js') {
        const stripped = content.replace(/X-MacProvider-Conversation/g, '');
        assert.equal(stripped.match(/Wholesale Pass/i), null, `Found Wholesale Pass in ${rel}`);
        assert.equal(stripped.match(internalLeak), null, `Found internal leak in ${rel}`);
      }
    }
  }
});

test('DeepSeek comparison names off-peak and peak prices and shows cached input', async () => {
  const price = { prompt: '$0.042', completion: '$0.175', cached: '$0.0025' };
  const html = deepseekComparisonHtml({ id: 'deepseek-v4.1-flash', price });
  const cells = [...html.matchAll(/data-label="DeepSeek (off-peak|peak)"><span>([^<]+) <span class="pricing-discount-pill">([^<]+)</g)].map((m) => m.slice(1).join(' '));
  assert.deepEqual(cells, [
    'off-peak $0.15 -72%', 'peak $0.30 -86%',
    'off-peak $0.003 -17%', 'peak $0.006 -58%',
    'off-peak $0.60 -71%', 'peak $1.20 -85%',
  ]);
  assert.equal(deepseekComparisonHtml({ id: 'claude-sonnet-5.5', price }), '');
  for (const id of ['deepseek-v4.1-flash-1214-uncensored-tee', 'deepseek-v4.1-flash-uncensored', 'deepseek-v4.1-flash-1214']) {
    assert.equal(deepseekComparisonHtml({ id, price }), '', `${id} does not inherit the comparison`);
  }
  assert.equal(deepseekComparisonHtml({ id: 'deepseek-v4.1-flash', price: { ...price, cached: null } }), '', 'needs every live price');
  // Pages that claim "up to 86%" say it is measured against the peak price.
  assert.match(read('network/index.html'), /Up to 86% compares DeepSeek V4\.1 Flash with DeepSeek's peak API price/);
  assert.match(read('console/views/dashboard.js'), /Up to 86% cheaper tokens<\/div>\s*<div class="val">DeepSeek V4\.1 Flash<\/div>\s*<div class="hint">Compared with DeepSeek's peak API price\./);
  for (const page of ['models/index.html', 'console/views/models.js']) {
    assert.ok(read(page).includes("DeepSeek V4.1 Flash savings, up to 86%, compare with DeepSeek's peak API price, uncached. Its off-peak price is half."), page);
  }
  assert.ok(read('index.html').includes("DeepSeek V4.1 Flash savings, up to 86%, compare with DeepSeek's peak API price, uncached. Its off-peak price is half."));
});
