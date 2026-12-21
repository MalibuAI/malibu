import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyTopTierDisplayPrices,
  discountCredits,
  loadDisplayRateCard,
  memberDisplayNoteText,
  PLANS_CATALOG_PATH,
  topMemberTier,
} from '../src/member-display-prices.mjs';
import { isFallbackRateCard, RATE_CARD_MERGED_PATH } from '../src/rate-card-source.mjs';
import { listPrice, memberPriceMarkHtml, memberPriceNoteText, renderPricingTable } from '../src/models-data.mjs';

const TIERS = [
  { tier: 'starter', min_deposit_credits: 9_000_000, discount_bps: 500 },
  { tier: 'builder', min_deposit_credits: 19_000_000, discount_bps: 800 },
  { tier: 'pro', min_deposit_credits: 49_000_000, discount_bps: 1000 },
  { tier: 'max', min_deposit_credits: 149_000_000, discount_bps: 1200 },
];

function card() {
  return {
    version: 'v',
    usd_per_million_credits: 1,
    rows: {
      default: { prompt_rate_per_mtok: 1, completion_rate_per_mtok: 1 },
      'deepseek/deepseek-v4.1-flash-1214': {
        prompt_rate_per_mtok: 99000,
        prompt_cache_hit_rate_per_mtok: 2000,
        completion_rate_per_mtok: 395000,
      },
      'deepseek/deepseek-v4.1-flash-1214-tee': {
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

test('topMemberTier picks the largest valid discount and ignores bad entries', () => {
  assert.equal(topMemberTier(catalog([]).member_tiers).tier, 'max');
  assert.equal(topMemberTier(catalog([]).member_tiers).discountBps, 1200);
  assert.equal(topMemberTier(catalog([]).member_tiers).minDepositUsd, 149);
  const bad = [
    { tier: 'max', discount_bps: 10_000 },
    { tier: 'pro', discount_bps: '1500' },
    { tier: '', discount_bps: 1300 },
    { tier: 'builder', discount_bps: 800 },
  ];
  assert.equal(topMemberTier({ tiers: bad }).tier, 'builder');
  assert.equal(topMemberTier({ tiers: [] }), null);
  assert.equal(topMemberTier(undefined), null);
});

test('discountCredits rounds down like the coordinator and never reaches 0', () => {
  assert.equal(discountCredits(99000, 1200), 87120);
  assert.equal(discountCredits(2001, 1200), 1760);
  assert.equal(discountCredits(1, 1200), 1);
  assert.equal(discountCredits(0, 1200), 0);
});

test('only member models get the top tier price; others keep pay-as-you-go', () => {
  const base = card();
  const out = applyTopTierDisplayPrices(base, catalog(['deepseek/deepseek-v4.1-flash-1214']));
  const row = out.rows['deepseek/deepseek-v4.1-flash-1214'];
  assert.equal(row.prompt_rate_per_mtok, 87120);
  assert.equal(row.prompt_cache_hit_rate_per_mtok, 1760);
  assert.equal(row.completion_rate_per_mtok, 347600);
  assert.equal(row.payg_prompt_rate_per_mtok, 99000);
  assert.equal(row.member_discount_bps, 1200);
  // The TEE twin is a different model and is not on the list.
  assert.equal(out.rows['deepseek/deepseek-v4.1-flash-1214-tee'], base.rows['deepseek/deepseek-v4.1-flash-1214-tee']);
  assert.equal(out.rows['anthropic/claude-opus-5.5'], base.rows['anthropic/claude-opus-5.5']);
  assert.equal(out.rows.default, base.rows.default);
  assert.deepEqual(out.member_display, { tier: 'max', discount_bps: 1200, min_deposit_usd: 149, window_days: 30 });
  // The input card is not changed.
  assert.equal(base.rows['deepseek/deepseek-v4.1-flash-1214'].prompt_rate_per_mtok, 99000);
});

test('the member list and tier discounts drive the prices with no code change', () => {
  const added = applyTopTierDisplayPrices(card(), catalog(['deepseek/deepseek-v4.1-flash-1214', 'anthropic/claude-opus-5.5']));
  assert.equal(added.rows['anthropic/claude-opus-5.5'].completion_rate_per_mtok, 11616000);

  const removed = applyTopTierDisplayPrices(card(), catalog(['anthropic/claude-opus-5.5']));
  assert.equal(removed.rows['deepseek/deepseek-v4.1-flash-1214'].prompt_rate_per_mtok, 99000);

  const deeper = applyTopTierDisplayPrices(card(), catalog(['deepseek/deepseek-v4.1-flash-1214'], [...TIERS.slice(0, 3), { tier: 'max', min_deposit_credits: 149_000_000, discount_bps: 1500 }]));
  assert.equal(deeper.rows['deepseek/deepseek-v4.1-flash-1214'].prompt_rate_per_mtok, 84150);
  assert.match(memberDisplayNoteText(deeper), /15% off pay-as-you-go/);
});

test('member model ids match case-insensitively and by canonical id', () => {
  const out = applyTopTierDisplayPrices(card(), catalog([' DeepSeek/DeepSeek-V4.1-Flash-1214 ']));
  assert.equal(out.rows['deepseek/deepseek-v4.1-flash-1214'].member_discount_bps, 1200);
});

test('no member tiers, no models, or no match leaves the card as it is', () => {
  const base = card();
  assert.equal(applyTopTierDisplayPrices(base, { plans: [] }), base);
  assert.equal(applyTopTierDisplayPrices(base, catalog([])), base);
  assert.equal(applyTopTierDisplayPrices(base, catalog(['nope/model'])), base);
  assert.equal(applyTopTierDisplayPrices(base, catalog(['deepseek/deepseek-v4.1-flash-1214'], [])), base);
  assert.equal(memberDisplayNoteText(base), '');
});

test('a cache-hit rate above the prompt rate is capped before the discount', () => {
  const base = card();
  base.rows['deepseek/deepseek-v4.1-flash-1214'].prompt_cache_hit_rate_per_mtok = 200000;
  const out = applyTopTierDisplayPrices(base, catalog(['deepseek/deepseek-v4.1-flash-1214']));
  assert.equal(out.rows['deepseek/deepseek-v4.1-flash-1214'].prompt_cache_hit_rate_per_mtok, 87120);
});

test('loadDisplayRateCard applies member prices and retries when the catalog fails', async () => {
  const seen = [];
  const out = await loadDisplayRateCard(async (url) => {
    seen.push(url);
    if (url.endsWith(PLANS_CATALOG_PATH)) return catalog(['deepseek/deepseek-v4.1-flash-1214']);
    return card();
  }, 'https://api.example');
  assert.ok(seen.includes(`https://api.example${RATE_CARD_MERGED_PATH}`));
  assert.ok(seen.includes(`https://api.example${PLANS_CATALOG_PATH}`));
  assert.equal(out.rows['deepseek/deepseek-v4.1-flash-1214'].prompt_rate_per_mtok, 87120);
  assert.equal(isFallbackRateCard(out), false);

  const failed = await loadDisplayRateCard(async (url) => {
    if (url.endsWith(PLANS_CATALOG_PATH)) throw new Error('503');
    return card();
  });
  assert.equal(failed.rows['deepseek/deepseek-v4.1-flash-1214'].prompt_rate_per_mtok, 99000);
  assert.equal(isFallbackRateCard(failed), true);

  await assert.rejects(loadDisplayRateCard(async () => { throw new Error('down'); }));
});

test('prices show the member price with a quiet mark and pay-as-you-go on hover', () => {
  const out = applyTopTierDisplayPrices(card(), catalog(['deepseek/deepseek-v4.1-flash-1214']));
  const price = listPrice(out, 'deepseek/deepseek-v4.1-flash-1214');
  assert.equal(price.prompt, '$0.0872');
  assert.equal(price.completion, '$0.348');
  assert.equal(price.cached, '$0.00176');
  assert.equal(price.memberDiscountBps, 1200);
  assert.equal(price.memberTier, 'max');
  assert.deepEqual(price.payg, { prompt: '$0.099', completion: '$0.395', cached: '$0.002' });
  const mark = memberPriceMarkHtml(price);
  assert.match(mark, /class="pricing-member-mark"/);
  assert.match(mark, /Pay-as-you-go: \$0\.099 in/);
  assert.match(memberPriceNoteText(price), /^\* Max member price: 12% off pay-as-you-go\./);

  const payg = listPrice(out, 'anthropic/claude-opus-5.5');
  assert.equal(payg.memberDiscountBps, undefined);
  assert.equal(memberPriceMarkHtml(payg), '');
  assert.equal(memberPriceNoteText(payg), '');
});

test('the note names the tier, discount and deposit from the catalog', () => {
  const out = applyTopTierDisplayPrices(card(), catalog(['deepseek/deepseek-v4.1-flash-1214']));
  assert.equal(memberDisplayNoteText(out), '* Max member price: 12% off pay-as-you-go with $149+ deposited in the last 30 days.');
});

test('the pricing table marks member rows only', () => {
  const out = applyTopTierDisplayPrices(card(), catalog(['deepseek/deepseek-v4.1-flash-1214']));
  const html = renderPricingTable(null, out, null, null);
  const rows = html.split('<tr ').slice(1);
  const member = rows.filter((r) => r.includes('data-member-price="true"'));
  assert.ok(member.length >= 1);
  for (const r of member) assert.match(r, /pricing-member-mark/);
  for (const r of rows.filter((x) => !x.includes('data-member-price="true"'))) assert.doesNotMatch(r, /pricing-member-mark/);
});
