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
  buildPricingCatalog,
  computePopularModelCards,
  listPrice,
  memberPriceMarkHtml,
  memberPriceNoteText,
  paygPrice,
  renderModelCards,
  renderPricingTable,
} from '../src/models-data.mjs';
import { resolvePriceComparison } from '../src/pricing-benchmarks.mjs';
import { renderModelsItemListJsonLd, transformLiveHtml } from '../scripts/prerender-live.mjs';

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

test('member model ids match case-insensitively and by canonical id', () => {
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
  assert.match(memberPriceNoteText(price), /^\* Max member price: 12% off pay-as-you-go\. Pay-as-you-go:/);
  assert.equal(memberPriceNoteText(price, { withPayg: false }), '* Max member price: 12% off pay-as-you-go.');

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
