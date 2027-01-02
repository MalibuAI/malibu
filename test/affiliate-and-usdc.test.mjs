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
import {
  LINK_NAMES_ON, OFFER_SINCE_UTC, SHARED_CODE, SHARE_POSTS, creatorHint, estimateUnlimitedEarnings, offerStarted,
  readWantedName, rememberWantedName, shareUrl,
} from '../src/affiliate-share.mjs';
import { resolveCheckoutHref } from '../src/unlimited-config.mjs';
import { resolveInitialPromoCode } from '../console/views/promo-helpers.mjs';
import { earningRows, payoutNote, yearlyTermsStarted } from '../console/views/affiliates-yearly-helpers.mjs';
import { renderBuyerGiftsHtml } from '../console/views/buyer-gifts.mjs';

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

test('Unlimited earnings example is 22% of $24 once, then of $29', () => {
  assert.deepEqual(estimateUnlimitedEarnings(1), { first: 5.28, monthly: 6.38, yearly: 75.46 });
  assert.deepEqual(estimateUnlimitedEarnings(10), { first: 52.8, monthly: 63.8, yearly: 754.6 });
  assert.deepEqual(estimateUnlimitedEarnings('x'), { first: 0, monthly: 0, yearly: 0 });
  const html = readFileSync(resolve(import.meta.dirname, '..', 'affiliate/index.html'), 'utf8');
  for (const text of ['$5.28 for a first month at $24, then $6.38 a month', 'id="aff-first">$52.80<', 'id="aff-monthly" class="aff-calc-big">$63.80<', 'id="aff-yearly">$754.60<']) {
    assert.ok(html.includes(text), text);
  }
  assert.doesNotMatch(html, /lifetime|20%|coordinator/i);
});

test('Every ready-made post has a link that works', () => {
  assert.equal(shareUrl('Alex_99', true), `https://malibu.tech/unlimited/?ref=alex_99&promo=${SHARED_CODE}`);
  assert.equal(shareUrl('console', true), `https://malibu.tech/unlimited/?ref=yourcode&promo=${SHARED_CODE}`);
  for (const [name, post] of Object.entries(SHARE_POSTS)) {
    const text = post(shareUrl('alex', true));
    assert.ok(text.includes(`https://malibu.tech/unlimited/?ref=alex&promo=${SHARED_CODE}`), name);
    assert.match(text, /\$29 a month/, name);
    assert.match(text, /first month is \$24 by card/, name);
    assert.doesNotMatch(text, /\$1 |API credit/, name);
  }
});

test('The shared code stays off every page until the offer starts', () => {
  const now = Date.UTC(2027, 0, 15);
  assert.equal(offerStarted('', now), false);
  assert.equal(offerStarted('2027-02-01T00:00:00Z', now), false);
  assert.equal(offerStarted('2027-01-15T00:00:00Z', now), true);
  assert.equal(shareUrl('alex', false), 'https://malibu.tech/?ref=alex');
  assert.equal(creatorHint({ referred: false, started: false }), '');
  assert.equal(creatorHint({ referred: true, started: true }), '');
  assert.match(creatorHint({ referred: false, started: true }), /^New here from a creator\? Open their link/);
  const root = resolve(import.meta.dirname, '..');
  for (const f of ['affiliate/index.html', 'unlimited/index.html', 'terms/index.html', 'public/news.json', 'public/llms.txt']) {
    assert.ok(!readFileSync(resolve(root, f), 'utf8').includes(SHARED_CODE), f);
  }
});

test('An affiliate link keeps the name and the code through sign-in to checkout', async () => {
  const { search } = new URL(shareUrl('alex', true));
  const storage = makeMemoryStorage();
  captureFirstTouchReferral({ search, pathname: '/unlimited/', storage, doc: { cookie: '' }, fetchFn: null });
  assert.equal(readStoredReferral({ storage, cookieStr: '' }).code, 'alex');
  const href = resolveCheckoutHref('monthly', { search });
  const console1 = new URL(href, 'https://malibu.tech');
  const authSrc = readFileSync(resolve(import.meta.dirname, '..', 'console/auth.js'), 'utf8');
  const { extractPreservedReturnQuery } = await import(`data:text/javascript;charset=utf-8,${encodeURIComponent(authSrc)}`);
  // After sign-in the Console reopens with the query kept here.
  for (const url of [console1, new URL(`/console/?${extractPreservedReturnQuery(console1.search)}`, 'https://malibu.tech')]) {
    assert.equal(url.searchParams.get('ref'), 'alex', url.href);
    assert.equal(resolveInitialPromoCode({ search: url.search, storage: makeMemoryStorage() }), SHARED_CODE, url.href);
  }
});

test('The name typed before sign-in is kept for the Console', () => {
  const storage = makeMemoryStorage();
  rememberWantedName('Alex', storage);
  assert.equal(readWantedName(storage), 'alex');
  rememberWantedName('', storage);
  assert.equal(readWantedName(storage), '');
});

test('Console shows the 12-month view only once those terms started', () => {
  const now = Date.UTC(2027, 0, 15);
  assert.equal(yearlyTermsStarted({}, now), false);
  assert.equal(yearlyTermsStarted({ new_terms_since_utc: '' }, now), false);
  assert.equal(yearlyTermsStarted({ new_terms_since_utc: '2027-02-01T00:00:00Z' }, now), false);
  assert.equal(yearlyTermsStarted({ new_terms_since_utc: '2027-01-15T00:00:00Z' }, now), true);
});

test('Console earnings list joins both ledgers, newest first', () => {
  const rows = earningRows({
    ledger: [{ accrued_at_utc: '2027-01-02T00:00:00Z', paid_spend_credits: 10, rate_bps: 1000, commission_credits: 1, status: 'available' }],
    commission_ledger: [
      { kind: 'unlimited', accrued_at_utc: '2027-01-03T00:00:00Z', status: 'pending', mature_at_utc: '2027-02-02T00:00:00Z' },
      { kind: 'card_usage', accrued_at_utc: '2027-01-01T00:00:00Z', status: 'void' },
    ],
  });
  assert.deepEqual(rows.map((r) => [r.what, r.status]), [
    ['Unlimited', 'Ready February 2, 2027'],
    ['Pay-as-you-go, crypto', 'Ready'],
    ['Pay-as-you-go, card', 'Cancelled'],
  ]);
  assert.deepEqual(earningRows({}), []);
});

test('Payout note says what is missing before USDC is sent', () => {
  const dash = { min_withdrawal_usdc: '50.000000', available_usdc: '20.000000' };
  assert.match(payoutNote(dash, true), /You need \$30\.00 more/);
  assert.match(payoutNote({ ...dash, available_usdc: '50.000000' }, true), /next monthly payout/);
  assert.match(payoutNote({ ...dash, available_usdc: '50.000000' }, false), /Add your Base wallet/);
  assert.match(payoutNote({ ...dash, prepared_payout_usdc: '60.000000' }, true), /\$60\.00 in USDC is being sent/);
});

test('Top-up bonus notice shows what the next top-up brings', () => {
  const offer = { max_credits: 15_000_000, crypto_bps: 1000, card_bps: 500 };
  assert.equal(renderBuyerGiftsHtml(null), '');
  assert.equal(renderBuyerGiftsHtml({ gift: { credits: 1 }, offer: null }), '');
  assert.equal(renderBuyerGiftsHtml({ gift: null, offer: { max_credits: 15_000_000 } }), '');
  assert.match(renderBuyerGiftsHtml({ gift: null, offer }), /up to \$15\.00 in API credit on your first top-up: 10% with crypto or 5% by card\./);
  assert.match(renderBuyerGiftsHtml({ gift: null, offer: { ...offer, card_bps: 0 } }), /first top-up: 10% with crypto\./);
  const locked = (why, card = 500) => renderBuyerGiftsHtml({ gift: null, offer: { max_credits: 15_000_000, card_bps: card, crypto_locked: why, crypto_locked_bps: 1000 } });
  assert.match(locked('github_missing'), /first top-up: 5% by card\. To get 10% with crypto, open the same link again and sign in with a GitHub account that is at least 90 days old/);
  assert.match(locked('github_age_unknown'), /sign in with GitHub again/);
  assert.match(locked('github_too_new', 0), /on your first top-up\. The 10% bonus for crypto needs a GitHub account/);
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

test('Terms state the affiliate offer, and its launch date is filled in', () => {
  const terms = readFileSync(resolve(import.meta.dirname, '..', 'terms/index.html'), 'utf8');
  assert.match(terms, /id="affiliate-program"/);
  assert.match(terms, /id="affiliate-gifts"/);
  assert.doesNotMatch(terms, /20% lifetime/);
  // Fails on purpose until launch day, so the page cannot go live without a date.
  assert.doesNotMatch(terms, /\[launch date\]/, 'replace [launch date] in terms/index.html on launch day');
  assert.ok(Number.isFinite(Date.parse(OFFER_SINCE_UTC)), 'set OFFER_SINCE_UTC in src/affiliate-share.mjs on launch day');
});

test('link names stay hidden until every affiliate can claim one', () => {
  const read = (p) => readFileSync(resolve(import.meta.dirname, '..', p), 'utf8');
  const page = read('affiliate/index.html');
  const view = read('console/views/affiliates-yearly.js');
  assert.equal(/id="aff-name"[^>]* readonly/.test(page), !LINK_NAMES_ON);
  assert.equal(page.includes('Pick your name'), LINK_NAMES_ON);
  assert.match(view, /data-name-form hidden/);
  assert.match(view, /names = d\.custom_names_left !== undefined/);
});

test('The shared code never fills the top-up field, and its $24 summary is translated', () => {
  const read = (p) => readFileSync(resolve(import.meta.dirname, '..', p), 'utf8');
  const balance = read('console/views/balance.js');
  assert.match(balance, /topUpPromo = \(code\) => \(code === SHARED_CODE \? '' : code\)/);
  assert.match(balance, /paygPromo = \{\n\s+code: topUpPromo\(initialStoredPromo\)/);
  assert.match(balance, /paygPromo\.code = topUpPromo\(clean\)/);
  const key = '${0} for the first month, then [0] with promo [1] (card only, checked at checkout). Cancel in {1} click anytime.';
  for (const lang of ['es', 'zh', 'pt', 'tr', 'vi', 'id']) {
    const text = JSON.parse(read(`src/${lang}/text.json`))[key];
    for (const slot of ['${0}', '[0]', '[1]', '{1}']) assert.ok(text?.includes(slot), `${lang}: ${slot}`);
  }
});

test('Commission on a returned payment is not shown as earned', () => {
  const row = { kind: 'unlimited', accrued_at_utc: '2027-01-02T00:00:00Z', rate_bps: 2200, commission_credits: 100, status: 'converted' };
  const [all] = earningRows({ commission_ledger: [{ ...row, reversed_credits: 100 }] });
  assert.deepEqual([all.earned, all.status], [0, 'Cancelled']);
  const [part] = earningRows({ commission_ledger: [{ ...row, reversed_credits: 40 }] });
  assert.deepEqual([part.earned, part.status], [60, 'Paid out']);
});

test('The affiliate page shows both follower benefits above the FAQ', () => {
  const html = readFileSync(resolve(import.meta.dirname, '..', 'affiliate/index.html'), 'utf8');
  const top = html.slice(html.indexOf('<h1'), html.indexOf('id="faq-heading"'));
  const sub = top.match(/class="aff-hero-sub">([^<]*)</)[1];
  for (const text of [sub, top.slice(top.indexOf('id="followers"'))]) {
    assert.match(text, /\$5 off/);
    assert.match(text, /[Uu]p to \$15 extra credit/);
  }
});

test('The affiliate page shows pay-as-you-go commission above the FAQ', () => {
  const html = readFileSync(resolve(import.meta.dirname, '..', 'affiliate/index.html'), 'utf8');
  const sub = html.match(/class="aff-hero-sub">([^<]*)</)[1];
  assert.match(sub, /22% of every Unlimited payment, and up to 10% of what your customers spend on pay-as-you-go/);
  const earn = html.slice(html.indexOf('id="earn"'), html.indexOf('id="followers"'));
  for (const text of ['10% of what they spend from crypto top-ups, 5% from card top-ups', '12 months, up to $50 per customer', 'The $50 limit does not include Unlimited']) {
    assert.ok(earn.includes(text), text);
  }
});

test('The pay-as-you-go commission limit reads the same on the page, in the Terms and in the docs', () => {
  for (const file of ['affiliate/index.html', 'terms/index.html', 'docs/guides/economics.mdx', 'docs/guides/payments.mdx', 'docs/network/metering-and-billing.mdx', 'public/llms.txt', 'console/views/affiliates-yearly.js', 'content/uncensored/crypto-usdc-x402-ai-api.md']) {
    const text = readFileSync(resolve(import.meta.dirname, '..', file), 'utf8');
    assert.match(text, /\$50 (in total )?(per|for each) customer/, file);
    assert.doesNotMatch(text, /half of what we keep/, file);
    // "up to 10%" is a short form for the affiliate page only, where the section below the hero gives both rates.
    if (file !== 'affiliate/index.html') assert.doesNotMatch(text, /up to 10% of (what|pay)/, file);
  }
});
