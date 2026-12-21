import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  PROMO_STORAGE_KEY,
  STUDIO_BONUS_CLARITY_NOTE,
  clearStoredPromoCode,
  formatPaygBonusLabel,
  formatPaygPromoPreview,
  formatPromoError,
  formatRemainingCountdown,
  formatStudioBalanceLabel,
  normalizePromoInput,
  parseBalanceSplit,
  readStoredPromoCode,
  renderCryptoClaimBannerHtml,
  renderPendingStripeGrantsHtml,
  resolveInitialPromoCode,
  resolveStripeCheckoutPromo,
  resolveUnlimitedCheckoutPromo,
  saveStoredPromoCode,
} from '../console/views/promo-helpers.mjs';
import {
  buildRenewalDisclosure,
  parseUnlimitedFunnelParams,
  renderUnlimitedOfferHtml,
} from '../console/views/unlimited-subscription.mjs';
import { resolveCheckoutHref } from '../src/unlimited-config.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function memStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

test('normalizePromoInput uppercases valid codes and rejects bad inputs', () => {
  assert.equal(normalizePromoInput('  save20 '), 'SAVE20');
  assert.equal(normalizePromoInput('launch_2026-a'), 'LAUNCH_2026-A');
  assert.equal(normalizePromoInput('a'), '');
  assert.equal(normalizePromoInput('-bad'), '');
  assert.equal(normalizePromoInput('bad code'), '');
  assert.equal(normalizePromoInput('<script>'), '');
  assert.equal(normalizePromoInput('A'.repeat(33)), '');
});

test('promo sessionStorage helpers persist, resolve URL override, and clear cleanly', () => {
  const storage = memStorage();
  assert.equal(readStoredPromoCode(storage), '');
  assert.equal(saveStoredPromoCode('welcome10', storage), 'WELCOME10');
  assert.equal(storage.getItem(PROMO_STORAGE_KEY), 'WELCOME10');
  assert.equal(readStoredPromoCode(storage), 'WELCOME10');
  assert.equal(resolveInitialPromoCode({ search: '', storage }), 'WELCOME10');
  assert.equal(resolveInitialPromoCode({ search: '?promo=spring_25', storage }), 'SPRING_25');
  assert.equal(readStoredPromoCode(storage), 'SPRING_25');
  assert.equal(resolveInitialPromoCode({ search: '?promo=bad!', storage }), 'SPRING_25');
  clearStoredPromoCode(storage);
  assert.equal(readStoredPromoCode(storage), '');
});

test('formatPromoError covers all backend codes without em dashes', () => {
  const codes = [
    'promo_invalid',
    'promo_not_started',
    'promo_expired',
    'promo_used_up',
    'promo_trial_unsupported',
    'promo_first_purchase_only',
    'promo_ineligible',
    'promo_ineligible_rail',
    'promo_self_redeem',
    'promo_discount_out_of_bounds',
    'promo_min_deposit_not_met',
    'promo_claim_not_found',
    'promo_signin_required',
    'rate_limited',
    'promos_unavailable',
  ];
  for (const code of codes) {
    const msg = formatPromoError({ body: { error: { code } } });
    assert.ok(msg.length > 5, `empty message for ${code}`);
    assert.equal(msg.includes('—'), false, `em dash in message for ${code}: ${msg}`);
  }
  assert.equal(formatPromoError({ message: 'Custom fallback' }), 'Custom fallback');
});

test('parseUnlimitedFunnelParams extracts and normalizes promo query param', () => {
  assert.equal(parseUnlimitedFunnelParams('?plan=unlimited&promo=save20').promo, 'SAVE20');
  assert.equal(parseUnlimitedFunnelParams('?plan=unlimited&promo=x').promo, '');
  assert.equal(parseUnlimitedFunnelParams('?plan=unlimited').promo, '');
});

test('buildRenewalDisclosure reflects validated promo for monthly and annual only when mode and seats match', () => {
  const nowMs = Date.UTC(2026, 11, 20, 12, 0, 0);
  const monthlyPromo = {
    valid: true,
    code: 'SAVE10',
    mode: 'monthly',
    seats: 1,
    subtotal_cents: 2900,
    discount_cents: 1000,
    net_cents: 1900,
  };
  const d = buildRenewalDisclosure('monthly', 1, nowMs, monthlyPromo);
  assert.match(d.today, /\$19 today for 1 month \(1 seat, SAVE10 saves \$10 off \$29\)\./);
  assert.match(d.renewal, /\$29/);

  const wrongSeats = buildRenewalDisclosure('monthly', 2, nowMs, monthlyPromo);
  assert.doesNotMatch(wrongSeats.today, /SAVE10/);

  const annualPromo = {
    valid: true,
    code: 'YR50',
    mode: 'annual',
    seats: 1,
    subtotal_cents: 29000,
    discount_cents: 5000,
    net_cents: 24000,
  };
  const da = buildRenewalDisclosure('annual', 1, nowMs, annualPromo);
  assert.match(da.today, /\$240 today for 1 year \(1 seat, YR50 saves \$50 off \$290\)\./);
  assert.match(da.renewal, /\$290/);
});

test('renderUnlimitedOfferHtml renders strikethrough discounted price, promo box, and trial switch note', () => {
  const features = { cardSubscriptionEnabled: true, trialEnabled: true, annualEnabled: true, cryptoPayEnabled: true };
  const promoResult = {
    valid: true,
    code: 'SAVE10',
    mode: 'monthly',
    seats: 1,
    subtotal_cents: 2900,
    discount_cents: 1000,
    net_cents: 1900,
  };
  const discountedHtml = renderUnlimitedOfferHtml({
    kind: 'monthly',
    seats: 1,
    features,
    trialEligible: true,
    promo: { code: 'SAVE10', open: true, checking: false, result: promoResult, error: '' },
  });
  assert.match(discountedHtml, /<s class="unl-price-was">\$29<\/s> \$19/);
  assert.match(discountedHtml, /Subscribe \(\$19 first mo\)/);
  assert.match(discountedHtml, /data-unl-promo-clear/);
  assert.doesNotMatch(discountedHtml, /Try a day for \$1 first/);

  const trialHtml = renderUnlimitedOfferHtml({
    kind: 'trial',
    seats: 1,
    features,
    trialEligible: true,
    promo: { code: 'SAVE10', open: true, checking: false, result: null, error: '' },
  });
  assert.match(trialHtml, /applies to monthly or annual billing/);
  assert.match(trialHtml, /Switch to Monthly/);
});

test('PAYG promo preview, countdown, crypto claim banner, and pending Stripe grants render cleanly', () => {
  const cryptoPreview = formatPaygPromoPreview({
    valid: true,
    code: 'BASE15',
    kind: 'bonus_percent',
    bonus_bps: 1500,
    max_bonus_credits: 50_000_000,
    min_deposit_credits: 20_000_000,
  }, 'base_usdc');
  assert.match(cryptoPreview, /BASE15 ready: \+15% bonus credits \(up to \$50\) on a deposit of \$20\+ in one transaction\./);

  const fracPreview = formatPaygPromoPreview({
    valid: true,
    code: 'BASE125',
    kind: 'bonus_percent',
    bonus_bps: 1250,
  }, 'base_usdc');
  assert.match(fracPreview, /\+12\.5% bonus credits/);
  assert.equal(formatPaygBonusLabel({}), 'bonus credits');

  const stripePreview = formatPaygPromoPreview({
    valid: true,
    code: 'CARD10',
    kind: 'bonus_fixed',
    bonus_credits: 10_000_000,
  }, 'stripe_card');
  assert.match(stripePreview, /CARD10 applied: \+\$10 bonus credits unlocked after you spend your deposit and a 24h hold\./);

  const nowMs = Date.UTC(2026, 11, 20, 12, 0, 0);
  assert.equal(formatRemainingCountdown(new Date(nowMs + 2 * 3600_000 + 15 * 60_000).toISOString(), nowMs), '2h 15m left');
  assert.equal(formatRemainingCountdown(new Date(nowMs + 26 * 3600_000).toISOString(), nowMs), '1d 2h left');
  assert.equal(formatRemainingCountdown(new Date(nowMs - 1000).toISOString(), nowMs), 'Expired');

  const bannerHtml = renderCryptoClaimBannerHtml({
    claim_id: 'clm_1',
    promo_code: 'base15',
    rail: 'tron_trc20',
    kind: 'bonus_percent',
    bonus_bps: 1500,
    min_deposit_credits: 25_000_000,
    expires_at_utc: new Date(nowMs + 3600_000).toISOString(),
  }, { nowMs });
  assert.match(bannerHtml, /BASE15/);
  assert.match(bannerHtml, /Tron USDT/);
  assert.match(bannerHtml, /Min \$25 in one transaction; split deposits do not combine\./);
  assert.match(bannerHtml, /data-promo-cancel-claim="clm_1"/);
  assert.match(bannerHtml, /1h left/);

  const grantsHtml = renderPendingStripeGrantsHtml([
    {
      promo_code: 'CARD10',
      status: 'pending',
      bonus_credits: 10_000_000,
      required_paid_spend_credits: 50_000_000,
      unlock_after_utc: new Date(nowMs + 12 * 3600_000).toISOString(),
    },
    { promo_code: 'OLD', status: 'unlocked', bonus_credits: 5_000_000 },
  ], { nowMs });
  assert.match(grantsHtml, /CARD10/);
  assert.match(grantsHtml, /\+\$10/);
  assert.match(grantsHtml, /\$50 metered paid spend/);
  assert.match(grantsHtml, /Hold: 12h left/);
  assert.doesNotMatch(grantsHtml, /OLD/);
});

test('parseBalanceSplit and formatStudioBalanceLabel separate paid and bonus balances', () => {
  assert.deepEqual(parseBalanceSplit(null), { known: false, paidUsd: null, bonusUsd: 0 });
  assert.equal(formatStudioBalanceLabel({ usdc_available: 12.5, credit_balance: 0 }), 'Balance $12.50');
  assert.equal(formatStudioBalanceLabel({ usdc_available: 12.5, credit_balance: 4.25 }), 'Paid $12.50 · Bonus $4.25');
  assert.equal(formatStudioBalanceLabel({ available: '5.000000', usdc_available: '0.000000', credit_balance: '5.000000' }), 'Paid $0.00 · Bonus $5.00');
  assert.equal(formatStudioBalanceLabel({ available: '5.000000', credit_balance: '5.000000' }), 'Paid $0.00 · Bonus $5.00');
  assert.equal(formatStudioBalanceLabel({ available: '15.000000', usdc_available: '10.000000', credit_balance: '5.000000' }), 'Paid $10.00 · Bonus $5.00');
  assert.equal(formatStudioBalanceLabel({ balance_usd: 7 }), 'Balance $7.00');
  assert.equal(formatStudioBalanceLabel({ balance_usd: 7, credit_balance: 2 }), 'Balance $7.00');
  assert.equal(STUDIO_BONUS_CLARITY_NOTE.includes('—'), false);
});

test('resolveCheckoutHref emits, overrides, and clears promo cleanly with stripped search', () => {
  const withPromo = resolveCheckoutHref('monthly', { search: '?ref=PARTNER1', promo: 'SAVE20' });
  assert.match(withPromo, /ref=partner1/);
  assert.match(withPromo, /promo=save20/);

  const cleared = resolveCheckoutHref('monthly', { search: '?ref=PARTNER1' });
  assert.match(cleared, /ref=partner1/);
  assert.doesNotMatch(cleared, /promo=/);
});

test('resolveUnlimitedCheckoutPromo gates unapplied, checking, and mismatched codes', () => {
  const validMonthly = { valid: true, code: 'SAVE10', mode: 'monthly', seats: 1 };
  assert.deepEqual(resolveUnlimitedCheckoutPromo({ mode: 'trial', seats: 1, promoState: { code: 'SAVE10', checking: true }, rawInput: 'SAVE10' }), { ok: true, promoCode: '', error: '' });
  assert.equal(resolveUnlimitedCheckoutPromo({ mode: 'monthly', seats: 1, promoState: { code: 'SAVE10', checking: true }, rawInput: 'SAVE10' }).ok, false);
  assert.equal(resolveUnlimitedCheckoutPromo({ mode: 'monthly', seats: 1, promoState: { code: '', result: null }, rawInput: 'UNAPPLIED' }).ok, false);
  assert.equal(resolveUnlimitedCheckoutPromo({ mode: 'annual', seats: 1, promoState: { code: 'SAVE10', result: validMonthly }, rawInput: 'SAVE10' }).ok, false);
  assert.equal(resolveUnlimitedCheckoutPromo({ mode: 'monthly', seats: 2, promoState: { code: 'SAVE10', result: validMonthly }, rawInput: 'SAVE10' }).ok, false);
  assert.deepEqual(resolveUnlimitedCheckoutPromo({ mode: 'monthly', seats: 1, promoState: { code: 'SAVE10', result: validMonthly }, rawInput: '   ' }), { ok: true, promoCode: '', error: '' });
  assert.deepEqual(resolveUnlimitedCheckoutPromo({ mode: 'monthly', seats: 1, promoState: { code: 'SAVE10', result: validMonthly }, rawInput: 'save10' }), { ok: true, promoCode: 'SAVE10', error: '' });
  assert.deepEqual(resolveUnlimitedCheckoutPromo({ mode: 'monthly', seats: 1, promoState: { code: 'SAVE10', result: validMonthly }, rawInput: null }), { ok: true, promoCode: 'SAVE10', error: '' });
});

test('resolveStripeCheckoutPromo gates unapplied, checking, wrong-rail, and mismatched codes', () => {
  const validStripe = { valid: true, code: 'CARD10', rail: 'stripe_card' };
  const validBase = { valid: true, code: 'BASE10', rail: 'base_usdc' };
  assert.deepEqual(resolveStripeCheckoutPromo({ promoState: { code: '', result: null }, rawInput: '   ' }), { ok: true, promoCode: '', error: '' });
  assert.equal(resolveStripeCheckoutPromo({ promoState: { code: 'CARD10', checking: true }, rawInput: 'CARD10' }).ok, false);
  assert.equal(resolveStripeCheckoutPromo({ promoState: { code: 'CARD10', result: null }, rawInput: 'CARD10' }).ok, false);
  assert.equal(resolveStripeCheckoutPromo({ promoState: { code: 'BASE10', result: validBase }, rawInput: 'BASE10' }).ok, false);
  assert.equal(resolveStripeCheckoutPromo({ promoState: { code: 'CARD10', result: validStripe }, rawInput: 'OTHER' }).ok, false);
  assert.deepEqual(resolveStripeCheckoutPromo({ promoState: { code: 'CARD10', result: validStripe }, rawInput: 'card10' }), { ok: true, promoCode: 'CARD10', error: '' });
});

test('source wiring covers /unlimited/, Console balance, Studio, and API helpers', () => {
  const unlHtml = read('unlimited/index.html');
  assert.match(unlHtml, /data-unl-promo-wrap/);
  assert.match(unlHtml, /data-unl-promo-input/);
  assert.match(unlHtml, /Have a promo code\?/);

  const unlJs = read('src/unlimited.js');
  assert.match(unlJs, /baseSearchWithoutPromo/);
  assert.match(unlJs, /if \(link === ctaEl\) return;/);
  assert.match(unlJs, /link\.hidden = mode !== asked && Boolean\(CTA_LABELS\[mode\]\);/);
  assert.match(unlJs, /summaryEl\.replaceChildren\(/);
  assert.doesNotMatch(unlJs, /minus promo <strong>\$\{activePromo\}/);

  const apiJs = read('console/api.js');
  assert.match(apiJs, /export async function validatePromoCode/);
  assert.match(apiJs, /export async function claimCryptoPromo/);
  assert.match(apiJs, /export async function getActivePromos/);
  assert.match(apiJs, /export async function cancelCryptoPromoClaim/);
  assert.match(apiJs, /Idempotency-Key/);

  const balanceJs = read('console/views/balance.js');
  assert.match(balanceJs, /data-autocheckout-promo/);
  assert.match(balanceJs, /const promoToCheck = unlParams\.promo \|\| unlPromo\.code;/);
  assert.match(balanceJs, /if \(promoToCheck\) \{[\s\S]{0,260}removeAutoCheckoutOverlay\(\);[\s\S]{0,160}validateUnlPromo\(/);
  assert.doesNotMatch(balanceJs, /promoBtn\.click\(\)/);
  assert.match(balanceJs, /data-payg-promo-bar/);
  assert.match(balanceJs, /data-promo-claim-slot/);
  assert.match(balanceJs, /data-promo-pending-grants-slot/);
  assert.match(balanceJs, /activePromosGen/);
  assert.match(balanceJs, /clearStaleStripePromoPreview/);
  assert.match(balanceJs, /STUDIO_BONUS_CLARITY_NOTE/);
  assert.match(balanceJs, /validateUnlPromo/);
  assert.match(balanceJs, /if \(!clean \|\| clean !== prevUnl\)/);
  assert.match(balanceJs, /if \(!clean \|\| clean !== prevPayg\)/);
  assert.match(balanceJs, /syncSharedPromoCode\(clean\);\s*const myGen = \+\+unlPromo\.gen;/);
  assert.match(balanceJs, /syncSharedPromoCode\(clean\);\s*const myGen = \+\+paygPromo\.gen;/);
  assert.match(balanceJs, /resolveUnlimitedCheckoutPromo\(/);
  assert.match(balanceJs, /resolveStripeCheckoutPromo\(/);
  assert.match(balanceJs, /onPageShow[\s\S]{0,120}stripeCheckoutKey = ''/);
  assert.match(balanceJs, /createStripeCheckout\(\{[\s\S]*?promoCode:[\s\S]*?idempotencyKey:/);

  for (const studioFile of ['console/views/images.js', 'console/views/videos.js']) {
    const src = read(studioFile);
    assert.match(src, /formatStudioBalanceLabel/, `${studioFile} should use formatStudioBalanceLabel`);
    assert.match(src, /STUDIO_BONUS_CLARITY_NOTE/, `${studioFile} should use STUDIO_BONUS_CLARITY_NOTE`);
    assert.match(src, /data-bonus-clarity-note/, `${studioFile} should render clarity note`);
  }
});
