import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

import {
  REFERRAL_STORAGE_KEY,
  REFERRAL_WINDOW_MS,
  captureFirstTouchReferral,
  extractRefFromSearch,
  markReferralAttributed,
  normalizeReferralSlug,
  readStoredReferral,
} from '../src/referral-attribution.mjs';
import { encodeQRMatrix, renderQRSvg } from '../src/qr-svg.mjs';
import {
  canWithdrawSummary,
  formatPayoutSummaryError,
  hasAffiliatePayoutBalance,
  hasWithdrawActivity,
  shouldShowPayoutLoadError,
  encodeErc20TransferCalldata,
  formatUsd,
  usdcToUnits,
} from '../console/views/balance-helpers.mjs';
import { computeAffiliateProjection } from '../src/affiliate-page.mjs';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

test('referral attribution enforces 90-day first-touch and rejects reserved slugs', () => {
  assert.equal(normalizeReferralSlug('DRJ'), 'drj');
  assert.equal(normalizeReferralSlug('console'), '');
  assert.equal(normalizeReferralSlug('a'), '');
  assert.equal(normalizeReferralSlug('bad--slug'), '');
  assert.equal(extractRefFromSearch('?foo=1&ref=Alex_99'), 'alex_99');

  const storage = makeMemoryStorage();
  const doc = { cookie: '' };
  const clicks = [];
  const fetchFn = async (url, opts) => { clicks.push({ url, body: JSON.parse(opts.body) }); return { ok: true }; };
  const t0 = Date.UTC(2026, 11, 1, 12, 0, 0);

  const first = captureFirstTouchReferral({
    search: '?ref=drj',
    pathname: '/models/',
    nowMs: t0,
    storage,
    doc,
    fetchFn,
  });
  assert.equal(first?.code, 'drj');
  assert.equal(clicks.length, 1);
  assert.equal(clicks[0].body.code, 'drj');
  assert.ok(doc.cookie.includes('malibu_ref=drj'));

  // Subsequent visit with different ?ref within 90 days must keep first-touch ("drj").
  const second = captureFirstTouchReferral({
    search: '?ref=otheruser',
    pathname: '/',
    nowMs: t0 + 10 * 86400 * 1000,
    storage,
    doc,
    fetchFn,
  });
  assert.equal(second?.code, 'drj');
  assert.equal(clicks.length, 1);

  // Marking attributed persists flag cleanly.
  const marked = markReferralAttributed({ storage, cookieStr: doc.cookie, nowMs: t0 + 1000 });
  assert.equal(marked?.attributed, true);

  // Past 90 days resets and captures new referral code.
  const expiredDoc = { cookie: '' };
  const third = captureFirstTouchReferral({
    search: '?ref=newcreator',
    pathname: '/',
    nowMs: t0 + REFERRAL_WINDOW_MS + 60_000,
    storage,
    doc: expiredDoc,
    fetchFn,
  });
  assert.equal(third?.code, 'newcreator');
  assert.equal(clicks.length, 2);
  assert.equal(readStoredReferral({ storage, nowMs: t0 + REFERRAL_WINDOW_MS + 120_000 })?.code, 'newcreator');
});

test('QR SVG encoder renders valid matrix with finder patterns for 42-char Base address', () => {
  const addr = '0x742d35Cc6634C0532925a3b844Bc9e7595f2bD6e';
  const matrix = encodeQRMatrix(addr);
  const n = matrix.length;
  assert.equal(n, 29); // Version 3 (29x29) holds 42-byte EVM address cleanly.
  assert.equal(matrix[0][0], 1);
  assert.equal(matrix[0][6], 1);
  assert.equal(matrix[1][1], 0);
  assert.equal(matrix[3][3], 1);
  assert.equal(matrix[n - 1][0], 1);
  assert.equal(matrix[0][n - 1], 1);

  const svg = renderQRSvg(addr, { size: 164, label: 'Base address' });
  assert.ok(svg.startsWith('<svg '));
  assert.ok(svg.includes('<path d="M'));
  assert.ok(svg.includes('aria-label="Base address"'));
});

test('USDC transfer ABI encoding and withdrawal eligibility helpers', () => {
  assert.equal(usdcToUnits('12.5'), 12_500_000n);
  assert.equal(formatUsd('12.500000'), '$12.50');
  const calldata = encodeErc20TransferCalldata('0x742d35Cc6634C0532925a3b844Bc9e7595f2bD6e', 25_000_000n);
  assert.equal(calldata.length, 2 + 8 + 64 + 64);
  assert.ok(calldata.startsWith('0xa9059cbb000000000000000000000000742d35cc6634c0532925a3b844bc9e7595f2bd6e'));

  assert.equal(canWithdrawSummary({ node_provider_eligible: true, affiliate_available_credits: 0 }), true);
  assert.equal(canWithdrawSummary({ node_provider_eligible: false, affiliate_available_credits: 10_000_000 }), true);
  assert.equal(canWithdrawSummary({ node_provider_eligible: false, affiliate_available_credits: 0 }), false);
});

test('Withdraw card shows only for accounts with a node, a balance, a bound wallet or a past withdrawal', () => {
  const root = resolve(import.meta.dirname, '..');
  const none = {
    payouts_enabled: false, node_provider_eligible: false, affiliate_available_credits: 0,
    total_withdrawable_usdc: '0.000000', node_pending_usdc: '0.000000', affiliate_pending_usdc: '0.000000',
    recent_withdrawals: [],
  };
  assert.equal(hasWithdrawActivity(null), false);
  assert.equal(hasWithdrawActivity(none), false);
  assert.equal(hasWithdrawActivity({ ...none, recent_withdrawals: null }), false);
  for (const patch of [
    { node_provider_eligible: true },
    { affiliate_available_credits: 100_000 },
    { total_withdrawable_usdc: '0.100000' },
    { node_pending_usdc: '1.000000' },
    { affiliate_pending_usdc: '1.000000' },
    { recent_withdrawals: [{ status: 'completed' }] },
    { unverified_node_count: 1 },
    { bound_wallet: { wallet_address: '0x742d35Cc6634C0532925a3b844Bc9e7595f2bD6e' } },
  ]) assert.equal(hasWithdrawActivity({ ...none, ...patch }), true, JSON.stringify(patch));

  const balanceJs = readFileSync(resolve(root, 'console/views/balance.js'), 'utf8');
  assert.match(balanceJs, /data-withdraw-panel hidden>/);
  assert.match(balanceJs, /el\('withdraw-panel'\)\.hidden = !withdrawShown;/);
  // Owners the summary misses can still open the card, including after a transient summary failure.
  assert.match(balanceJs, /data-show-withdraw>Show withdrawals</);
  assert.match(balanceJs, /el\('show-withdraw-row'\)\.hidden = withdrawShown \|\| \(!lastSummary && !lastSummaryError\);/);
  assert.equal(balanceJs.match(/data-payouts-only>/g)?.length, 3);
  assert.match(balanceJs, /\[data-payouts-only\]'\)\.forEach\(\(node\) => \{ node\.hidden = !payoutsEnabled; \}\)/);
  // The row is closed by default, so asking for it opens it.
  assert.equal(balanceJs.match(/el\('withdraw-panel'\)\.open = true;/g)?.length, 3);
  assert.match(balanceJs, /if \(hasActivity \|\| openWithdraw\) withdrawShown = true;/);
  // The affiliate payout button opens the closed row.
  assert.match(readFileSync(new URL('../console/views/affiliates.js', import.meta.url), 'utf8'), /requestOpenWithdraw\(\);\s*navigate\?\.\('balance'\);/);
  assert.doesNotMatch(balanceJs, /Which balance is spent first/);
  assert.equal(shouldShowPayoutLoadError({ withdrawShown: false, hasSummaryActivity: false }), false);
  assert.equal(shouldShowPayoutLoadError({ withdrawShown: true, hasSummaryActivity: false }), true);
  assert.equal(shouldShowPayoutLoadError({ withdrawShown: false, hasSummaryActivity: true }), true);
  assert.equal(
    formatPayoutSummaryError(new Error('HTTP 503')),
    'Could not check node or affiliate withdrawals. HTTP 503',
  );
  assert.equal(
    formatPayoutSummaryError(null),
    'Could not check node or affiliate withdrawals. Reload to try again.',
  );
  assert.match(balanceJs, /function paintSummary\(sum\) \{[\s\S]*?lastSummaryError = null;[\s\S]*?el\('payout-load-error'\)\.textContent = '';/);
  assert.match(balanceJs, /shouldShowPayoutLoadError\(\{\s*withdrawShown,\s*hasSummaryActivity: Boolean\(lastSummary && hasWithdrawActivity\(lastSummary\)\),/);
  assert.match(
    balanceJs,
    /if \(!lastSummary && lastSummaryError\) \{[\s\S]*?if \(summaryRetryInFlight\) return;[\s\S]*?showWithdrawBtn\.disabled = true;[\s\S]*?getPayoutSummary\(\)[\s\S]*?paintSummary\(sum\);[\s\S]*?\.catch\(\(err\) => \{[\s\S]*?if \(closed \|\| lastSummary\) return;[\s\S]*?lastSummaryError = err \|\| new Error\('Reload to try again\.'\);[\s\S]*?formatPayoutSummaryError\(lastSummaryError\);[\s\S]*?\.finally\(\(\) => \{[\s\S]*?summaryRetryInFlight = false;[\s\S]*?if \(!closed\) showWithdrawBtn\.disabled = false;/,
  );
});

test('Affiliate payout banner shows only with a ready or pending commission', () => {
  assert.equal(hasAffiliatePayoutBalance(null), false);
  assert.equal(hasAffiliatePayoutBalance({ available_usdc: '0.000000', pending_usdc: '0.000000' }), false);
  assert.equal(hasAffiliatePayoutBalance({ available_usdc: '0.100000', pending_usdc: '0.000000' }), true);
  assert.equal(hasAffiliatePayoutBalance({ available_usdc: '0.000000', pending_usdc: '0.100000' }), true);
  const affiliatesJs = readFileSync(resolve(import.meta.dirname, '..', 'console/views/affiliates.js'), 'utf8');
  assert.match(affiliatesJs, /payoutBanner\.hidden = !hasAffiliatePayoutBalance\(d\)/);
});

test('Affiliate projection math computes Starter vs Partner rates and +10% credit bonus', () => {
  const starter = computeAffiliateProjection({ users: 4, spend: 100, routedPct: 0, tier: 'starter' });
  assert.equal(starter.effectiveRatePct, 10);
  assert.equal(Math.round(starter.monthlyUsdc), 40);
  assert.equal(Math.round(starter.monthlyCredit), 44);

  const partner = computeAffiliateProjection({ users: 10, spend: 100, routedPct: 50, tier: 'partner' });
  assert.equal(partner.effectiveRatePct, 15);
  assert.equal(Math.round(partner.monthlyUsdc), 150);
  assert.equal(Math.round(partner.yearlyUsdc), 1800);
});

test('Billing view is 100% Base USDC native (no Stripe/Card checkout) and /affiliate page uses local assets', () => {
  const root = resolve(import.meta.dirname, '..');
  const balanceJs = readFileSync(resolve(root, 'console/views/balance.js'), 'utf8');
  assert.ok(!/Stripe coming soon|Credit \/ Debit Card/i.test(balanceJs), 'balance.js must not include Stripe/Card UI');
  const depositJs = readFileSync(resolve(root, 'console/views/deposit-panel.mjs'), 'utf8');
  assert.ok(depositJs.includes('Send only on Base. USDC sent on Ethereum, Solana or any other network'));

  const affHtml = readFileSync(resolve(root, 'affiliate/index.html'), 'utf8');
  assert.ok(affHtml.includes('/images/brand/hero-malibu-bay.png'), 'affiliate/index.html must use local /images/brand assets');
  assert.ok(!affHtml.includes('IP/device fingerprints'), 'affiliate/index.html must state real self-referral controls');
  assert.ok(affHtml.includes('/src/affiliate-page.mjs'));
  assert.ok(affHtml.includes('/src/styles.css'), 'affiliate/index.html must import canonical /src/styles.css');
  assert.ok(affHtml.includes('/src/nav.js'), 'affiliate/index.html must load canonical /src/nav.js');
  assert.ok(affHtml.includes('data-nav-pill') && affHtml.includes('brand-lockup'), 'affiliate/index.html must use canonical floating pill nav and brand-lockup');
  assert.ok(affHtml.includes('href="/favicon.ico"') && affHtml.includes('href="/favicon.png"') && affHtml.includes('rel="apple-touch-icon"'), 'affiliate/index.html must declare favicons and apple-touch-icon');
  assert.ok(!affHtml.includes('value="drj"'), 'affiliate/index.html must not hardcode a fake logged-out drj referral link');
  assert.ok(!affHtml.includes('href="/ehbp/"'), 'affiliate/index.html must not link to removed /ehbp/ route');
  assert.ok(!affHtml.includes('Base USDC on Base'), 'affiliate/index.html must not repeat redundant Base USDC on Base copy');
  assert.ok(!affHtml.includes('#ef8170'), 'affiliate/index.html must not use eye-burn #ef8170 text on teal');
});
