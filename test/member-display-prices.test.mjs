import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  applyTopTierDisplayPrices,
  discountCredits,
  loadDisplayRateCard,
  memberDisplayNoteText,
  memberDisplayPolicy,
  PLANS_CATALOG_BROWSER_URL,
} from '../src/member-display-prices.mjs';
import { isFallbackRateCard, RATE_CARD_MERGED_PATH } from '../src/rate-card-source.mjs';
import {
  buildEstimatorModels,
  buildPricingCatalog,
  computePopularModelCards,
  listPrice,
  relatedMemberNoteHtml,
  renderHomeModelRow,
  renderHomeModelRows,
  memberPriceMarkHtml,
  memberPriceNoteText,
  memberPriceShortNoteText,
  paygPrice,
  renderAgentTokenCostBar,
  renderModelCards,
  renderPopularModelsBar,
  renderPricingTable,
} from '../src/models-data.mjs';
import { OFFICIAL_MODEL_BENCHMARKS, resolvePriceComparison } from '../src/pricing-benchmarks.mjs';
import { renderModelsItemListJsonLd, transformLiveHtml } from '../scripts/prerender-live.mjs';
import { buildModelFaqs, renderLlmsFullTxt, renderModelMarkdown } from '../scripts/build-seo-models.mjs';

const TIERS = [
  { tier: 'starter', min_deposit_credits: 9_000_000, discount_bps: 500 },
  { tier: 'builder', min_deposit_credits: 19_000_000, discount_bps: 800 },
  { tier: 'pro', min_deposit_credits: 49_000_000, discount_bps: 1000 },
  { tier: 'max', min_deposit_credits: 149_000_000, discount_bps: 1200 },
];

const FLASH = 'deepseek/deepseek-v4.1-flash-1214';

function card() {
  return {
    version: 'v',
    usd_per_million_credits: 1,
    rows: {
      default: { prompt_rate_per_mtok: 1, completion_rate_per_mtok: 1 },
      [FLASH]: {
        prompt_rate_per_mtok: 99000,
        prompt_cache_hit_rate_per_mtok: 2000,
        completion_rate_per_mtok: 395000,
      },
      [`${FLASH}-tee`]: {
        prompt_rate_per_mtok: 120000,
        completion_rate_per_mtok: 450000,
      },
      'anthropic/claude-opus-5.5': {
        prompt_rate_per_mtok: 2640000,
        prompt_cache_hit_rate_per_mtok: 140000,
        completion_rate_per_mtok: 13200000,
      },
    },
  };
}

function catalog(models, tiers = TIERS) {
  return { plans: [], unlimited: {}, member_tiers: { window_days: 30, tiers, models } };
}

test('the policy takes the largest discount and the live member list', () => {
  const p = memberDisplayPolicy(catalog([FLASH]));
  assert.equal(p.tier, 'max');
  assert.equal(p.discountBps, 1200);
  assert.equal(p.minDepositUsd, 149);
  assert.equal(p.windowDays, 30);
  assert.ok(p.keys.has(FLASH));
  // Same bounds as the coordinator and the /plans/ page: over 50% is rejected.
  assert.equal(memberDisplayPolicy(catalog([FLASH], [{ tier: 'max', min_deposit_credits: 1, discount_bps: 9000 }])), null);
  assert.equal(memberDisplayPolicy({ plans: [] }), null);
  assert.equal(memberDisplayPolicy(null), null);
  assert.equal(memberDisplayPolicy(catalog([])), null);
  assert.equal(memberDisplayPolicy(catalog([FLASH], [{ tier: 'max', min_deposit_credits: 1, discount_bps: 0 }])), null);
});

test('discountCredits rounds down like the coordinator and never reaches 0', () => {
  assert.equal(discountCredits(99000, 1200), 87120);
  assert.equal(discountCredits(2001, 1200), 1760);
  assert.equal(discountCredits(1, 1200), 1);
  assert.equal(discountCredits(0, 1200), 0);
});

test('only member models get the top tier price; others keep pay-as-you-go', () => {
  const base = card();
  const out = applyTopTierDisplayPrices(base, catalog([FLASH]));
  const row = out.rows[FLASH];
  assert.equal(row.prompt_rate_per_mtok, 87120);
  assert.equal(row.prompt_cache_hit_rate_per_mtok, 1760);
  assert.equal(row.completion_rate_per_mtok, 347600);
  assert.equal(row.payg_prompt_rate_per_mtok, 99000);
  assert.equal(row.member_discount_bps, 1200);
  // The TEE twin is a different model and is not on the list.
  assert.equal(out.rows[`${FLASH}-tee`], base.rows[`${FLASH}-tee`]);
  assert.equal(out.rows['anthropic/claude-opus-5.5'], base.rows['anthropic/claude-opus-5.5']);
  assert.equal(out.rows.default, base.rows.default);
  assert.equal(out.member_tiers_live, true);
  assert.deepEqual(out.member_display, { tier: 'max', discount_bps: 1200, min_deposit_usd: 149, window_days: 30 });
  // The input card is not changed.
  assert.equal(base.rows[FLASH].prompt_rate_per_mtok, 99000);
});

test('the member list and tier discounts drive the prices with no code change', () => {
  const added = applyTopTierDisplayPrices(card(), catalog([FLASH, 'anthropic/claude-opus-5.5']));
  assert.equal(added.rows['anthropic/claude-opus-5.5'].completion_rate_per_mtok, 11616000);

  const removed = applyTopTierDisplayPrices(card(), catalog(['anthropic/claude-opus-5.5']));
  assert.equal(removed.rows[FLASH].prompt_rate_per_mtok, 99000);

  const deeper = applyTopTierDisplayPrices(card(), catalog([FLASH], [...TIERS.slice(0, 3), { tier: 'max', min_deposit_credits: 149_000_000, discount_bps: 1500 }]));
  assert.equal(deeper.rows[FLASH].prompt_rate_per_mtok, 84150);
  assert.match(memberDisplayNoteText(deeper), /15% off pay-as-you-go/);
});

test('member model ids match case-insensitively and ignore surrounding spaces', () => {
  const out = applyTopTierDisplayPrices(card(), catalog([' DeepSeek/DeepSeek-V4.1-Flash-1214 ']));
  assert.equal(out.rows[FLASH].member_discount_bps, 1200);
});

test('member tiers off leave the card as it is; on with no match flags tiers live only', () => {
  const base = card();
  assert.equal(applyTopTierDisplayPrices(base, { plans: [] }), base);
  assert.equal(applyTopTierDisplayPrices(base, catalog([])), base);
  assert.equal(applyTopTierDisplayPrices(base, catalog([FLASH], [])), base);
  const noMatch = applyTopTierDisplayPrices(base, catalog(['nope/model']));
  assert.equal(noMatch.member_tiers_live, true);
  assert.equal(noMatch.member_display, undefined);
  assert.equal(memberDisplayNoteText(noMatch), '');
  assert.equal(memberDisplayNoteText(base), '');
});

test('a cache-hit rate above the prompt rate is capped before the discount', () => {
  const base = card();
  base.rows[FLASH].prompt_cache_hit_rate_per_mtok = 200000;
  const out = applyTopTierDisplayPrices(base, catalog([FLASH]));
  assert.equal(out.rows[FLASH].prompt_cache_hit_rate_per_mtok, 87120);
});

test('a member row with a free or missing leg stays at pay-as-you-go, like the coordinator', () => {
  for (const patch of [{ prompt_rate_per_mtok: 0 }, { completion_rate_per_mtok: 0 }, { completion_rate_per_mtok: undefined }]) {
    const base = card();
    Object.assign(base.rows[FLASH], patch);
    const out = applyTopTierDisplayPrices(base, catalog([FLASH]));
    assert.equal(out.rows[FLASH], base.rows[FLASH]);
    assert.equal(out.member_display, undefined);
  }
});

test('prototype keys in the card or the member list are ignored', () => {
  const base = card();
  base.rows = JSON.parse(`{"__proto__": {"prompt_rate_per_mtok": 5, "completion_rate_per_mtok": 5}, "${FLASH}": {"prompt_rate_per_mtok": 99000, "completion_rate_per_mtok": 395000}}`);
  const out = applyTopTierDisplayPrices(base, catalog([FLASH, '__proto__', 'constructor']));
  assert.equal(Object.getPrototypeOf(out.rows), Object.prototype);
  assert.equal(out.rows.prompt_rate_per_mtok, undefined);
  assert.equal(out.rows[FLASH].member_discount_bps, 1200);
});

test('the browser reads the catalog through the path the site forwards to the API', async () => {
  assert.equal(PLANS_CATALOG_BROWSER_URL, '/api/mp/v1/plans/catalog');
  const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const sources = [...(vercel.rewrites || []), ...(vercel.routes || [])].map((r) => r.source || r.src);
  assert.ok(sources.includes('/api/mp/:path*'));
  assert.match(readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8'), /'\/api\/mp':/);

  const seen = [];
  const out = await loadDisplayRateCard(async (url) => {
    seen.push(url);
    if (url === PLANS_CATALOG_BROWSER_URL) return catalog([FLASH]);
    return card();
  });
  assert.deepEqual(seen.sort(), [PLANS_CATALOG_BROWSER_URL, RATE_CARD_MERGED_PATH].sort());
  assert.equal(out.rows[FLASH].prompt_rate_per_mtok, 87120);
  assert.equal(isFallbackRateCard(out), false);
});

test('a failed catalog keeps pay-as-you-go and retries on the next poll', async () => {
  const failed = await loadDisplayRateCard(async (url) => {
    if (url.endsWith('/plans/catalog')) throw new Error('503');
    return card();
  });
  assert.equal(failed.rows[FLASH].prompt_rate_per_mtok, 99000);
  assert.equal(isFallbackRateCard(failed), true);
  await assert.rejects(loadDisplayRateCard(async () => { throw new Error('down'); }));
});

test('prices show the member price with a quiet mark and pay-as-you-go on hover', () => {
  const out = applyTopTierDisplayPrices(card(), catalog([FLASH]));
  const price = listPrice(out, FLASH);
  assert.equal(price.prompt, '$0.0872');
  assert.equal(price.completion, '$0.348');
  assert.equal(price.cached, '$0.00176');
  assert.equal(price.memberDiscountBps, 1200);
  assert.equal(price.memberTier, 'max');
  assert.equal(price.memberTiersLive, true);
  assert.deepEqual(price.payg, { prompt: '$0.099', completion: '$0.395', cached: '$0.002' });
  const mark = memberPriceMarkHtml(price);
  assert.match(mark, /class="pricing-member-mark"/);
  assert.match(mark, /Pay-as-you-go: \$0\.099 in/);
  assert.match(memberPriceNoteText(price), /^\* Max member price: 12% off pay-as-you-go with \$149\+ deposited in the last 30 days\. Pay-as-you-go:/);
  assert.equal(memberPriceNoteText(price, { withPayg: false }), '* Max member price: 12% off pay-as-you-go with $149+ deposited in the last 30 days.');

  const payg = listPrice(out, 'anthropic/claude-opus-5.5');
  assert.equal(payg.memberDiscountBps, undefined);
  assert.equal(memberPriceMarkHtml(payg), '');
  assert.equal(memberPriceNoteText(payg), '');
});

test('paygPrice gives the pay-as-you-go view for unmarked and machine surfaces', () => {
  const out = applyTopTierDisplayPrices(card(), catalog([FLASH]));
  const listed = paygPrice(listPrice(out, FLASH));
  assert.equal(listed.prompt, '$0.099');
  assert.equal(listed.completion, '$0.395');
  assert.equal(listed.cached, '$0.002');
  assert.equal(listed.memberDiscountBps, undefined);
  const plain = listPrice(card(), FLASH);
  assert.equal(paygPrice(plain), plain);
});

test('member prices round up and never show below what a member pays', () => {
  const rows = { [FLASH]: { prompt_rate_per_mtok: 1_136_364, completion_rate_per_mtok: 11_363_637, prompt_cache_hit_rate_per_mtok: 11 } };
  const out = applyTopTierDisplayPrices({ usd_per_million_credits: 1, rows }, catalog([FLASH]));
  const p = listPrice(out, FLASH);
  for (const [field, shown] of [['prompt_rate_per_mtok', p.prompt], ['completion_rate_per_mtok', p.completion], ['prompt_cache_hit_rate_per_mtok', p.cached]]) {
    assert.ok(Number(shown.slice(1)) >= out.rows[FLASH][field] / 1_000_000 - 1e-12, `${field}: ${shown}`);
  }
  assert.equal(p.prompt, '$1.00');
  assert.equal(p.completion, '$10.00');
});

test('the note names the tier, discount and deposit from the catalog', () => {
  const out = applyTopTierDisplayPrices(card(), catalog([FLASH]));
  assert.equal(memberDisplayNoteText(out), '* Max member price: 12% off pay-as-you-go with $149+ deposited in the last 30 days.');
});

test('the pricing table and cards mark member rows only', () => {
  const out = applyTopTierDisplayPrices(card(), catalog([FLASH]));
  const rows = renderPricingTable(null, out, null, null).split('<tr ').slice(1);
  const member = rows.filter((r) => r.includes('data-member-price="true"'));
  assert.ok(member.length >= 1);
  for (const r of member) assert.match(r, /pricing-member-mark/);
  for (const r of rows.filter((x) => !x.includes('data-member-price="true"'))) assert.doesNotMatch(r, /pricing-member-mark/);
  const cards = renderModelCards(null, out, null, null).split('<article ').slice(1);
  for (const c of cards) assert.equal(/pricing-member-mark/.test(c), /<dt>Price<\/dt>/.test(c));
});

test('live member tiers replace the hardcoded plan pills instead of discounting twice', () => {
  const out = applyTopTierDisplayPrices(card(), catalog([FLASH]));
  const live = resolvePriceComparison(FLASH, listPrice(out, FLASH));
  assert.equal(live.planBest, false);
  assert.equal(live.planDiscountPct, 0);
  // Off: the existing /plans/ pill from src/plans-data.mjs still shows.
  const off = resolvePriceComparison(FLASH, listPrice(card(), FLASH));
  assert.equal(off.planBest, true);
  assert.doesNotMatch(renderPricingTable(null, out, null, null), /on Plans/);
});

test('the popular strip compares pay-as-you-go, since it carries no mark', () => {
  const plain = computePopularModelCards(buildPricingCatalog({ rateCard: card() }));
  const display = computePopularModelCards(buildPricingCatalog({ rateCard: applyTopTierDisplayPrices(card(), catalog([FLASH])) }));
  assert.deepEqual(display.map((c) => c.discountPct), plain.map((c) => c.discountPct));
});

test('the prerender shows member prices and the note, and keeps JSON-LD on pay-as-you-go', () => {
  const html = '<tbody><!--live:pricing-rows--><!--/live:pricing-rows--></tbody><p><!--live:member-price-note--><!--/live:member-price-note--></p>';
  const on = transformLiveHtml(html, { routability: null, rateCard: card(), plansCatalog: catalog([FLASH]), overview: null });
  assert.match(on, /pricing-member-mark/);
  assert.match(on, /\* Max member price: 12% off pay-as-you-go/);
  const off = transformLiveHtml(html, { routability: null, rateCard: card(), overview: null });
  assert.doesNotMatch(off, /pricing-member-mark/);
  assert.match(off, /<p><!--live:member-price-note--><!--\/live:member-price-note--><\/p>/);

  const items = buildPricingCatalog({ rateCard: applyTopTierDisplayPrices(card(), catalog([FLASH])) });
  assert.ok(items.some((it) => it.price?.memberDiscountBps));
  const ld = renderModelsItemListJsonLd(items);
  assert.ok(ld.includes('"price":"0.099"'));
  assert.ok(!ld.includes('"price":"0.0872"'));
});

test('member ids match rate-card keys exactly, never a twin or another vendor prefix', () => {
  const base = card();
  base.rows['deepseek/deepseek-v4.1-flash-uncensored-tee'] = { prompt_rate_per_mtok: 450000, completion_rate_per_mtok: 1790000 };
  base.rows['deepseek/deepseek-v4.1-flash-1214-uncensored-tee'] = { prompt_rate_per_mtok: 580000, completion_rate_per_mtok: 1790000 };
  base.rows['z-ai/glm-5.3'] = { prompt_rate_per_mtok: 550000, completion_rate_per_mtok: 2150000 };
  base.rows['glm-5.3'] = { prompt_rate_per_mtok: 550000, completion_rate_per_mtok: 2150000 };
  const out = applyTopTierDisplayPrices(base, catalog(['deepseek/deepseek-v4.1-flash-1214-uncensored-tee', 'zai-org/glm-5.3']));
  assert.equal(out.rows['deepseek/deepseek-v4.1-flash-1214-uncensored-tee'].member_discount_bps, 1200);
  assert.equal(out.rows['deepseek/deepseek-v4.1-flash-uncensored-tee'], base.rows['deepseek/deepseek-v4.1-flash-uncensored-tee']);
  assert.equal(out.rows['z-ai/glm-5.3'], base.rows['z-ai/glm-5.3']);
  assert.equal(out.rows['glm-5.3'], base.rows['glm-5.3']);
});

test('a display card is never discounted twice', () => {
  const once = applyTopTierDisplayPrices(card(), catalog([FLASH]));
  const twice = applyTopTierDisplayPrices(once, catalog([FLASH]));
  assert.equal(twice, once);
  assert.equal(twice.rows[FLASH].payg_prompt_rate_per_mtok, 99000);
});

test('a tiny discount never shows the member price above pay-as-you-go', () => {
  const rows = { [FLASH]: { prompt_rate_per_mtok: 100014, completion_rate_per_mtok: 100014 } };
  for (const bps of [1, 10, 30]) {
    const tiers = [{ tier: 'max', min_deposit_credits: 149_000_000, discount_bps: bps }];
    const shown = applyTopTierDisplayPrices({ usd_per_million_credits: 1, rows }, catalog([FLASH], tiers));
    const p = listPrice(shown, FLASH);
    const value = Number(p.prompt.slice(1));
    // Between the member charge and the pay-as-you-go price, both exact.
    assert.ok(value <= 100014 / 1_000_000, `${bps} bps: ${p.prompt} above pay-as-you-go`);
    assert.ok(value >= shown.rows[FLASH].prompt_rate_per_mtok / 1_000_000, `${bps} bps: ${p.prompt} below the charge`);
  }
  // $1 to $10 shows 3 decimals, rounded up ($3.6872 charged); $10+ shows cents.
  const mid = { [FLASH]: { prompt_rate_per_mtok: 4_190_000, completion_rate_per_mtok: 20_950_000 } };
  const p = listPrice(applyTopTierDisplayPrices({ usd_per_million_credits: 1, rows: mid }, catalog([FLASH])), FLASH);
  assert.equal(p.prompt, '$3.688');
  assert.equal(p.completion, '$18.44');
});

test('paygPrice drops comparisons computed from the member price', () => {
  const base = card();
  Object.assign(base.rows[FLASH], { original_prompt_rate_per_mtok: 99000, original_completion_rate_per_mtok: 395000 });
  const member = listPrice(applyTopTierDisplayPrices(base, catalog([FLASH])), FLASH);
  assert.ok(member.discountPct > 0);
  const listed = paygPrice(member);
  assert.equal(listed.discountPct, undefined);
  assert.equal(listed.originalPrompt, undefined);
});

test('estimators, labelled pay-as-you-go, use pay-as-you-go rates for member models', () => {
  const items = buildPricingCatalog({ rateCard: applyTopTierDisplayPrices(card(), catalog([FLASH])) });
  const est = buildEstimatorModels(items).find((m) => m.id === items.find((it) => it.price?.memberDiscountBps)?.id);
  assert.ok(est);
  assert.equal(est.inRate, 0.099);
  assert.equal(est.outRate, 0.395);
  assert.equal(est.cacheRate, 0.002);
  const row = renderPricingTable(null, applyTopTierDisplayPrices(card(), catalog([FLASH])), null, null)
    .split('<tr ').find((r) => r.includes('data-member-price="true"'));
  assert.match(row, /data-payg-in-num="0\.099"/);
  assert.match(row, /data-payg-out-num="0\.395"/);
  assert.match(row, /data-payg-cache-num="0\.002"/);
  const detail = readFileSync(new URL('../src/model-detail.mjs', import.meta.url), 'utf8');
  assert.match(detail, /const estPrice = paygPrice\(item\.price\);/);
});

test('the note shows only next to a list with a mark, and the host preview gets plain prices', () => {
  const html = '<tbody><!--live:home-models--><!--/live:home-models--></tbody><p><!--live:member-price-note--><!--/live:member-price-note--></p>';
  // No routable rows on the homepage: no marks, so no note.
  const empty = transformLiveHtml(html, { routability: {}, rateCard: card(), plansCatalog: catalog([FLASH]), overview: null });
  assert.doesNotMatch(empty, /pricing-member-mark/);
  assert.doesNotMatch(empty, /Max member price/);
  assert.equal(renderHomeModelRows({}, applyTopTierDisplayPrices(card(), catalog([FLASH]))).includes('pricing-member-mark'), false);
  const src = readFileSync(new URL('../scripts/prerender-live.mjs', import.meta.url), 'utf8');
  assert.match(src, /rateCard: plainRateCard,/);
});

test('model pages: related tables carry their own note; SEO text stays pay-as-you-go', () => {
  const items = buildPricingCatalog({ rateCard: applyTopTierDisplayPrices(card(), catalog([FLASH])) });
  const member = items.find((it) => it.price?.memberDiscountBps);
  const other = items.find((it) => it.price && !it.price.memberDiscountBps);
  assert.match(relatedMemberNoteHtml([other, member]), /^<p class="pricing-member-note">\* Max member price: 12% off pay-as-you-go with \$149\+ deposited in the last 30 days\.<\/p>$/);
  assert.equal(relatedMemberNoteHtml([other]), '');

  const faq = buildModelFaqs(member).map((f) => f.a).join(' ');
  assert.match(faq, /bills \$0\.099 per 1M input tokens and \$0\.395 per 1M output tokens on pay-as-you-go\./);
  assert.match(faq, /Top-tier members with \$149\+ deposited in the last 30 days pay \$0\.0872 in and \$0\.348 out\./);
  assert.doesNotMatch(faq, /Under Member Tiers|Under Malibu Plans/);

  const md = renderModelMarkdown(member, '2026-12-21T00:00:00Z');
  assert.match(md, /- Input per 1M tokens: \$0\.099/);
  assert.match(md, /- Top member tier price per 1M tokens with \$149\+ deposited in the last 30 days: \$0\.0872 in · \$0\.348 out/);
  const llms = renderLlmsFullTxt([member], '2026-12-21T00:00:00Z');
  assert.match(llms, /\| \$0\.099 \| \$0\.395 \|/);
});

test('homepage rows for live member models carry the mark by the model name, and the note follows', () => {
  const routability = { models: [
    { model_id: FLASH, state: 'live', routable_provider_count: 2, serving_capable_provider_count: 2 },
    { model_id: 'anthropic/claude-opus-5.5', state: 'live', routable_provider_count: 1, serving_capable_provider_count: 1 },
  ] };
  const display = applyTopTierDisplayPrices(card(), catalog([FLASH]));
  const rows = renderHomeModelRows(routability, display).split('<tr ').slice(1);
  const member = rows.filter((r) => r.includes('data-member-price="true"'));
  assert.equal(member.length, 1);
  // The mark sits right after the model name, so it covers input, output and cached.
  assert.match(member[0], /<span class="pricing-model-name"><a [^>]+>[^<]+<\/a><span class="pricing-member-mark" title="Top member tier prices, 12% off with \$149\+ deposited in the last 30 days\. Pay-as-you-go: \$0\.099 in · \$0\.395 out \/ 1M\."/);
  for (const r of rows.filter((x) => !x.includes('data-member-price="true"'))) assert.doesNotMatch(r, /pricing-member-mark/);

  const html = '<tbody data-live-home-models><!--live:home-models--><!--/live:home-models--></tbody><p class="pricing-member-note" data-member-price-note><!--live:member-price-note--><!--/live:member-price-note--></p>';
  const out = transformLiveHtml(html, { routability, rateCard: card(), plansCatalog: catalog([FLASH]), overview: null });
  assert.match(out, /pricing-member-mark/);
  assert.match(out, /<!--live:member-price-note-->\* Max member price: 12% off pay-as-you-go with \$149\+ deposited in the last 30 days\.<!--\/live:member-price-note-->/);
});

test('model pages mark all three price stats for a member model', () => {
  const src = readFileSync(new URL('../src/model-detail.mjs', import.meta.url), 'utf8');
  const seo = readFileSync(new URL('../scripts/build-seo-models.mjs', import.meta.url), 'utf8');
  for (const text of [src, seo]) {
    assert.match(text, /officialPrompt : null\)\}\$\{memberPriceMarkHtml\(item\.price\)\}/);
    assert.match(text, /'pricing-price-out'\)\}\$\{memberPriceMarkHtml\(item\.price\)\}/);
    assert.match(text, /originalCached : null\)\}\$\{item\.price\?\.cached \? memberPriceMarkHtml\(item\.price\) : ''\}/);
    assert.match(text, /<span class="pricing-model-name"><a class="pricing-row-link" href="\$\{escapeHtml\(rHref\)\}">\$\{escapeHtml\(r\.name\)\}<\/a>\$\{memberPriceMarkHtml\(r\.price\)\}<\/span>/);
  }
});

test('with a tiny discount the cap never shows below the member charge', () => {
  const tiers = [{ tier: 'max', min_deposit_credits: 149_000_000, discount_bps: 1 }];
  const rows = { [FLASH]: { prompt_rate_per_mtok: 10003, completion_rate_per_mtok: 1002 } };
  const card1 = applyTopTierDisplayPrices({ usd_per_million_credits: 1, rows }, catalog([FLASH], tiers));
  const p = listPrice(card1, FLASH);
  assert.ok(Number(p.prompt.slice(1)) >= card1.rows[FLASH].prompt_rate_per_mtok / 1_000_000, p.prompt);
  assert.ok(Number(p.completion.slice(1)) >= card1.rows[FLASH].completion_rate_per_mtok / 1_000_000, p.completion);
});

test('the popular strip and agent cost bar render no member price', () => {
  const plain = buildPricingCatalog({ rateCard: card() });
  const display = buildPricingCatalog({ rateCard: applyTopTierDisplayPrices(card(), catalog([FLASH])) });
  // Same rendered HTML with or without member tiers: both strips stay pay-as-you-go.
  assert.equal(renderPopularModelsBar(display), renderPopularModelsBar(plain));
  assert.equal(renderAgentTokenCostBar(display), renderAgentTokenCostBar(plain));
  const member = listPrice(applyTopTierDisplayPrices(card(), catalog([FLASH])), FLASH);
  for (const html of [renderPopularModelsBar(display), renderAgentTokenCostBar(display)]) {
    assert.doesNotMatch(html, /pricing-member-mark/);
    for (const v of [member.prompt, member.completion]) assert.equal(html.includes(`>${v}<`), false, v);
  }
});

test('model page notes and the mark say who gets the member price', () => {
  const price = listPrice(applyTopTierDisplayPrices(card(), catalog([FLASH])), FLASH);
  assert.match(relatedMemberNoteHtml([{ price }]), /12% off pay-as-you-go with \$149\+ deposited in the last 30 days\./);
  assert.match(memberPriceMarkHtml(price), /title="Top member tier prices, 12% off with \$149\+ deposited in the last 30 days\./);
  const payg = paygPrice(price);
  for (const k of ['memberMinDepositUsd', 'memberWindowDays']) assert.equal(k in payg, false, k);
});

test('/uncensored/ table shows member models at the top tier price with the mark and note', async () => {
  const {
    hubFlagshipPayg, renderUncensoredTableHtml, renderLiveUncensoredTableMarkdown,
  } = await import('../scripts/build-seo.mjs');
  const MEMBER = 'deepseek/deepseek-v4.1-flash-1214-uncensored';
  const PLAIN = 'deepseek/deepseek-v4.1-flash-uncensored';
  const plain = {
    usd_per_million_credits: 1,
    rows: {
      [MEMBER]: { prompt_rate_per_mtok: 140000, prompt_cache_hit_rate_per_mtok: 24000, completion_rate_per_mtok: 480000 },
      [PLAIN]: { prompt_rate_per_mtok: 150000, completion_rate_per_mtok: 560000 },
    },
  };
  const catalogFor = (rateCard) => [MEMBER, PLAIN].map((key) => {
    const id = key.split('/')[1];
    return { id, name: id, kind: 'uncensored', source: 'router', status: 'live', price: listPrice(rateCard, key) };
  });
  const live = catalogFor(applyTopTierDisplayPrices(plain, { member_tiers: { window_days: 30, tiers: TIERS, models: [MEMBER] } }));
  const html = renderUncensoredTableHtml(live);
  assert.match(html, /\$0\.124/);
  assert.match(html, /\$0\.423/);
  assert.match(html, /\$0\.15</);
  assert.equal(html.match(/class="pricing-member-mark"/g).length, 1);
  assert.match(html, /class="pricing-member-note">\* Max member price: 12% off pay-as-you-go with \$149\+ deposited in the last 30 days\.</);
  // Same rows as the homepage table, with cached input.
  assert.match(html, /<th scope="col" class="pricing-th-num">Cached input<\/th>/);
  assert.match(html, /data-label="Cached input"><span class="pricing-price-main">\$0\.0212</);
  for (const item of live) assert.ok(html.includes(renderHomeModelRow(item)));
  // Member tiers off: pay-as-you-go, no mark, no note.
  const off = renderUncensoredTableHtml(catalogFor(plain));
  assert.match(off, /\$0\.14</);
  assert.doesNotMatch(off, /pricing-member-/);
  // Markdown twins and prices labelled pay-as-you-go keep pay-as-you-go.
  assert.match(renderLiveUncensoredTableMarkdown(live), /\| \$0\.14 \| \$0\.48 \|/);
  assert.deepEqual(hubFlagshipPayg(live, 'deepseek-v4.1-flash-1214-uncensored'), { in: 0.14, out: 0.48 });
});

test('comparison pages fill member model rates from the live card, with the mark and note', () => {
  const page = `<b><!--live:model-rate:${FLASH}-->$1 / $2<!--/live:model-rate:${FLASH}--></b>`
    + '<i><!--live:model-rate:no-such-model-->$3 / $4<!--/live:model-rate:no-such-model--></i>'
    + '<p><!--live:member-price-note--><!--/live:member-price-note--></p>';
  const data = { rateCard: card(), routability: { models: [] }, overview: {} };
  const on = transformLiveHtml(page, { ...data, plansCatalog: { member_tiers: { window_days: 30, tiers: TIERS, models: [FLASH] } } });
  assert.match(on, /\$0\.0872 \/ \$0\.348<span class="pricing-member-mark"/);
  assert.match(on, /\$3 \/ \$4/);
  assert.match(on, /\* Max member price: 12% off/);
  const off = transformLiveHtml(page, { ...data, plansCatalog: {} });
  assert.match(off, /\$0\.099 \/ \$0\.395</);
  assert.doesNotMatch(off, /pricing-member-mark|Max member price/);
});

test('comparison pages work out savings from the live price', () => {
  const page = (kind, id = FLASH, vs = '0.20/0.80') => `<!--live:${kind}:${id}:${vs}-->9%<!--/live:${kind}-->`;
  const pct = (html) => html.replace(/<!--[\s\S]*?-->|<[^>]+>/g, '');
  const data = { rateCard: card(), routability: { models: [] }, overview: {} };
  const tiersOn = { ...data, plansCatalog: { member_tiers: { window_days: 30, tiers: TIERS, models: [FLASH] } } };
  const tiersOff = { ...data, plansCatalog: {} };
  // $0.0872 / $0.348 and $0.099 / $0.395 against $0.20 / $0.80.
  assert.equal(pct(transformLiveHtml(page('model-savings'), tiersOn)), '56%*');
  assert.match(transformLiveHtml(page('model-savings'), tiersOn), /56%<span class="pricing-member-mark"/);
  assert.equal(pct(transformLiveHtml(page('model-savings'), tiersOff)), '50%');
  // The smaller saving counts, a dearer price is 0%, and no rate keeps the fallback.
  assert.equal(pct(transformLiveHtml(page('model-savings', FLASH, '0.20/0.50'), tiersOff)), '21%');
  assert.equal(pct(transformLiveHtml(page('model-savings', FLASH, '0.01/0.80'), tiersOff)), '0%');
  assert.equal(pct(transformLiveHtml(page('model-savings', 'no-such-model'), tiersOff)), '9%');
  // A free or half-missing rate never reads "100%".
  for (const broken of [{ prompt_rate_per_mtok: 0, completion_rate_per_mtok: 0 }, { prompt_rate_per_mtok: 0 }]) {
    const odd = card();
    odd.rows[FLASH] = { ...odd.rows[FLASH], ...broken };
    assert.equal(pct(transformLiveHtml(page('model-savings'), { ...tiersOff, rateCard: odd })), '9%');
  }
});

test('no /vs/ page types a Claude price or saving by hand', () => {
  for (const slug of ['', 'boundless/', 'cloud-apis/', 'maple/', 'venice/']) {
    const html = readFileSync(new URL(`../vs/${slug}index.html`, import.meta.url), 'utf8');
    assert.match(html, /<!--live:model-rate:claude-sonnet-5\.5-->/);
    // A live rate can gain the member "*", so the page needs the note and no PAYG label beside it.
    assert.match(html, /<!--live:member-price-note-->/, `vs/${slug} is missing the member note`);
    assert.doesNotMatch(html, /<!--\/live:model-(?:rate:[\w./-]+|savings)-->(?:<\/span>\s*<span class="vs-rate-sub">|[^<]*)PAYG/, `vs/${slug} labels a live rate PAYG`);
    const typed = html.replace(/<!--live:(model-(?:rate|savings))[\s\S]*?<!--\/live:\1[^>]*-->/g, '');
    // $2.00 / $10.00 is the official Sonnet price in the competitor column.
    assert.doesNotMatch(typed, /(?:Sonnet|Opus|Fable)[ -]5\.\d[^<$]{0,12}\$(?!2\.00 \/ \$10\.00)\d/i, `vs/${slug} types a Claude rate`);
    for (const [row] of typed.matchAll(/<tr>[\s\S]*?<\/tr>/g)) {
      if (!/<td[^>]*>\s*(?:<strong>)?Claude (?:Sonnet|Opus|Fable)/.test(row)) continue;
      assert.doesNotMatch(row, /vs-col-malibu(?:(?!<\/td>)[\s\S])*?<span class="vs-rate">\$/, `vs/${slug} types a Claude rate`);
      assert.doesNotMatch(row, /vs-pill--win">\s*(?:<span>)?\d+%/, `vs/${slug} types a Claude saving`);
    }
  }
});

test('savings on comparison pages use the official price the rest of the site uses', () => {
  let found = 0;
  for (const slug of ['boundless', 'cloud-apis', 'venice']) {
    const html = readFileSync(new URL(`../vs/${slug}/index.html`, import.meta.url), 'utf8');
    for (const [, id, input, output] of html.matchAll(/<!--live:model-savings:([\w./-]+):([\d.]+)\/([\d.]+)-->/g)) {
      const official = OFFICIAL_MODEL_BENCHMARKS[id];
      assert.deepEqual([Number(input), Number(output)], [official.in, official.out], `vs/${slug} ${id}`);
      found += 1;
    }
  }
  assert.ok(found > 0);
});

test('a TEE row keeps its TEE mark with and without a discount', () => {
  const row = { id: 'x-tee', name: 'X TEE', tee: true, status: 'live', modality: 'text', kind: 'uncensored' };
  const plain = renderHomeModelRow({ ...row, price: { prompt: '$1.00', completion: '$2.00' } });
  const cut = renderHomeModelRow({ ...row, price: { prompt: '$1.00', completion: '$2.00', originalPrompt: '$2.00', originalCompletion: '$4.00', discountPct: 50 } });
  assert.match(cut, /pricing-discount-pill/);
  for (const html of [plain, cut]) assert.match(html, /class="pricing-tee-shield"[^>]*aria-label="NVIDIA TEE attested"/);
});

test('no /vs/ page types a GPT-6.2 Astra price by hand', () => {
  for (const slug of ['boundless', 'cloud-apis', 'maple', 'venice']) {
    const html = readFileSync(new URL(`../vs/${slug}/index.html`, import.meta.url), 'utf8');
    assert.match(html, /<!--live:model-rate:gpt-6\.2-astra-->/);
    const typed = html.replace(/<!--live:model-rate:[\s\S]*?<!--\/live:model-rate:[^>]*-->/g, '');
    assert.doesNotMatch(typed, /\$3\.\d+\s*\/\s*\$1[79]\.\d+/, `vs/${slug} types a GPT-6.2 Astra rate`);
    assert.doesNotMatch(html, /50%\+/, `vs/${slug} types a GPT-6.2 Astra saving`);
    // A typed lower bound next to a live upper bound could read "21% to 15%".
    assert.doesNotMatch(html, /\d% to <!--live:model-savings/, `vs/${slug} mixes a typed and a live bound`);
    // The member "*" is markup, so it stays out of code samples people copy.
    assert.doesNotMatch(html, /<pre>(?:(?!<\/pre>)[\s\S])*<!--live:model-rate/, `vs/${slug} has a live rate in a code sample`);
    assert.match(html, /<!--live:member-price-note-->/, `vs/${slug} has no member note`);
  }
});

test('the short member note says the discount and who gets it', () => {
  const live = applyTopTierDisplayPrices(card(), { member_tiers: { window_days: 30, tiers: TIERS, models: [FLASH] } });
  assert.equal(memberPriceShortNoteText(listPrice(live, FLASH)), '* 12% off with $149+ deposited in 30 days');
  assert.equal(memberPriceShortNoteText(listPrice(card(), FLASH)), '');
});
