import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  BUYBACK_FACTOR,
  ERROR_COPY,
  MAX_COST_MULTIPLIER,
  MIN_COST_MULTIPLIER,
  OFFER_STATUS,
  clampCostMultiplier,
  errorMessage,
  formatCashUSDC,
  formatUSD,
  isAuthErrorCode,
  isPreviewHostname,
  isValidEvmAddress,
  offerActionRequest,
  offerActions,
  payoutFactor,
  performOfferAction,
  readApiError,
  sellerPayoutPerM,
  sharePctToMultiplier,
  summarizeOffers,
} from '../console/views/earn-helpers.mjs';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const DASHES = /[\u2013\u2014]/;

// ---- Preview host gating -------------------------------------------------

test('preview data is allowed only on local and Vercel preview hosts', () => {
  for (const h of ['localhost', '127.0.0.1', '[::1]', 'malibu-git-feat-x.vercel.app', 'abc123.vercel.app']) {
    assert.equal(isPreviewHostname(h), true, h);
  }
  for (const h of ['malibu.tech', 'www.malibu.tech', 'WWW.MALIBU.TECH', 'malibu.tech.', 'api.malibu.tech', 'vercel.app', '.vercel.app', 'evil-vercel.app.example.com', 'localhost.example.com', '']) {
    assert.equal(isPreviewHostname(h), false, h || '(empty)');
  }
});

test('the Earn view never enables preview from the query string', async () => {
  const js = await read('console/views/earn.js');
  assert.doesNotMatch(js, /params\.get\('preview'\)/);
  assert.match(js, /const localPreviewAvailable = isPreviewHost\(\);/);
  assert.match(js, /Simulated preview data\./);
  // Simulated providers are not the default outside preview hosts.
  assert.match(js, /providers: localPreviewAvailable \? PREVIEW_PROVIDERS : \[\]/);
});

// ---- Error mapping -------------------------------------------------------

const SPEC_056_CODES = [
  'github_identity_required',
  'seller_console_auth_required',
  'seller_management_key_forbidden',
  'seller_probe_rate_limited',
  'min_payout_not_met',
  'payout_cap_exceeded',
  'payout_address_required',
  'payouts_not_configured',
  'seller_marketplace_unavailable',
];

test('every SPEC-056 seller error code has plain copy', () => {
  for (const code of [...SPEC_056_CODES, 'payout_address_mismatch']) {
    const msg = errorMessage(code, 'raw server text');
    assert.ok(msg && msg !== 'raw server text', `${code} has no copy`);
    assert.doesNotMatch(msg, DASHES, `${code} copy has a dash`);
  }
  for (const msg of Object.values(ERROR_COPY)) assert.doesNotMatch(msg, DASHES);
});

test('auth error codes get the GitHub sign-in treatment', () => {
  for (const code of ['github_identity_required', 'seller_console_auth_required', 'seller_management_key_forbidden']) {
    assert.equal(isAuthErrorCode(code), true, code);
    assert.match(errorMessage(code), /GitHub/);
  }
  assert.equal(isAuthErrorCode('seller_probe_rate_limited'), false);
  assert.equal(isAuthErrorCode(undefined), false);
});

test('unknown codes fall back to the server message, then the fallback', () => {
  assert.equal(errorMessage('brand_new_code', 'Server says no.'), 'Server says no.');
  assert.equal(errorMessage('brand_new_code', '', 'Fallback.'), 'Fallback.');
  assert.equal(errorMessage('toString', ''), 'Something went wrong. Try again.');
});

test('readApiError survives non-JSON bodies', async () => {
  const bad = { json: async () => { throw new Error('not json'); } };
  assert.deepEqual((await readApiError(bad, 'withdraw_failed')).code, 'withdraw_failed');
  const good = { json: async () => ({ error: { code: 'min_payout_not_met', message: 'x' } }) };
  const err = await readApiError(good);
  assert.equal(err.code, 'min_payout_not_met');
  assert.equal(err.message, ERROR_COPY.min_payout_not_met);
});

// ---- Pricing (SPEC-056: buyback 0.90, cost_multiplier 0.50 to 0.95) ------

test('the share slider covers exactly 0.50 to 0.95', () => {
  assert.equal(MIN_COST_MULTIPLIER, 0.5);
  assert.equal(MAX_COST_MULTIPLIER, 0.95);
  assert.equal(sharePctToMultiplier(50), 0.5);
  assert.equal(sharePctToMultiplier(95), 0.95);
  assert.equal(sharePctToMultiplier(73), 0.73);
  assert.equal(sharePctToMultiplier(10), 0.5);
  assert.equal(sharePctToMultiplier(120), 0.95);
  assert.equal(clampCostMultiplier('nope'), BUYBACK_FACTOR);
  for (let pct = 50; pct <= 95; pct++) {
    const m = sharePctToMultiplier(pct);
    assert.ok(m >= 0.5 && m <= 0.95, `${pct} -> ${m}`);
    assert.equal(Math.round(m * 100), pct);
  }
});

test('buyback always pays 0.90; cost_multiplier uses the chosen share', () => {
  assert.equal(payoutFactor('buyback', 50), 0.9);
  assert.equal(payoutFactor('cost_multiplier', 95), 0.95);
  assert.equal(payoutFactor('cost_multiplier', 60), 0.6);
});

test('seller payout per 1M tokens is buyer price times share', () => {
  assert.equal(sellerPayoutPerM(10, 0.9), 9);
  assert.equal(sellerPayoutPerM(2, 0.5), 1);
  assert.equal(sellerPayoutPerM(0, 0.9), 0);
  assert.equal(sellerPayoutPerM(-1, 0.9), 0);
  assert.equal(formatCashUSDC(9), '$9.00 USDC');
  assert.equal(formatCashUSDC(0.042), '$0.0420 USDC');
  assert.equal(formatCashUSDC(0), 'n/a');
  assert.equal(formatUSD(NaN), 'n/a');
});

test('payout addresses must be 0x plus 40 hex characters', () => {
  assert.equal(isValidEvmAddress('0x7a3e00000000000000000000000000000000c91f'), true);
  assert.equal(isValidEvmAddress('0x7a3e'), false);
  assert.equal(isValidEvmAddress('7a3e00000000000000000000000000000000c91f00'), false);
});

// ---- Offer actions -------------------------------------------------------

const active = { id: 'off_a', status: OFFER_STATUS.ACTIVE, healthy: true };
const paused = { id: 'off_p', status: OFFER_STATUS.INACTIVE };
const retired = { id: 'off_r', status: OFFER_STATUS.RETIRED, healthy: false };

test('retired offers cannot be resumed, only checked again (SPEC-056 R002)', () => {
  assert.deepEqual(offerActions(retired), { pause: false, resume: false, checkAgain: true, remove: true });
  assert.deepEqual(offerActions(paused), { pause: false, resume: true, checkAgain: false, remove: true });
  assert.deepEqual(offerActions(active), { pause: true, resume: false, checkAgain: false, remove: true });
});

test('offer action requests target one offer by id', () => {
  assert.deepEqual(offerActionRequest('pause', 'off/1'), { path: '/offers/off%2F1', method: 'PATCH', body: { status: 'inactive' } });
  assert.deepEqual(offerActionRequest('resume', 'off_1'), { path: '/offers/off_1', method: 'PATCH', body: { status: 'active' } });
  assert.deepEqual(offerActionRequest('check-again', 'off_1'), { path: '/offers/off_1/check-again', method: 'POST', body: null });
  assert.deepEqual(offerActionRequest('remove', 'off_1'), { path: '/offers/off_1', method: 'DELETE', body: null });
  assert.equal(offerActionRequest('pause', ''), null);
  assert.equal(offerActionRequest('explode', 'off_1'), null);
});

function mockFetch(responder) {
  const calls = [];
  const fetchFn = async (url, init) => {
    calls.push({ url, init });
    return responder(url, init);
  };
  return { fetchFn, calls };
}

const ok = () => ({ ok: true, status: 200, json: async () => ({}) });

test('multi-offer actions hit the chosen offer, not the first one', async () => {
  const offers = [active, { id: 'off_b', status: OFFER_STATUS.ACTIVE, healthy: true }, paused];
  const { fetchFn, calls } = mockFetch(ok);
  const base = { fetchFn, apiBase: '/api/mp/v1/seller', headers: { Authorization: 'Bearer test' } };
  assert.equal((await performOfferAction({ ...base, action: 'pause', offer: offers[1] })).ok, true);
  assert.equal((await performOfferAction({ ...base, action: 'resume', offer: offers[2] })).ok, true);
  assert.equal((await performOfferAction({ ...base, action: 'remove', offer: offers[0] })).ok, true);
  assert.deepEqual(calls.map((c) => [c.init.method, c.url]), [
    ['PATCH', '/api/mp/v1/seller/offers/off_b'],
    ['PATCH', '/api/mp/v1/seller/offers/off_p'],
    ['DELETE', '/api/mp/v1/seller/offers/off_a'],
  ]);
  assert.equal(calls[0].init.body, JSON.stringify({ status: 'inactive' }));
  assert.equal(calls[2].init.body, undefined);
});

test('a refused action is reported as a failure, never as success', async () => {
  const { fetchFn } = mockFetch(() => ({
    ok: false,
    status: 403,
    json: async () => ({ error: { code: 'seller_console_auth_required', message: 'nope' } }),
  }));
  const res = await performOfferAction({ fetchFn, apiBase: '', headers: {}, action: 'pause', offer: active });
  assert.equal(res.ok, false);
  assert.equal(res.status, 403);
  assert.equal(res.code, 'seller_console_auth_required');
  assert.equal(res.message, ERROR_COPY.seller_console_auth_required);
});

test('a network failure is reported as a failure', async () => {
  const fetchFn = async () => { throw new TypeError('Failed to fetch'); };
  const res = await performOfferAction({ fetchFn, apiBase: '', headers: {}, action: 'check-again', offer: retired });
  assert.deepEqual([res.ok, res.code], [false, 'network_error']);
});

test('resuming a retired offer is refused without calling the API', async () => {
  const { fetchFn, calls } = mockFetch(ok);
  const res = await performOfferAction({ fetchFn, apiBase: '', headers: {}, action: 'resume', offer: retired });
  assert.equal(res.ok, false);
  assert.match(res.message, /Check again/);
  assert.equal(calls.length, 0);
  const res2 = await performOfferAction({ fetchFn, apiBase: '', headers: {}, action: 'pause', offer: paused });
  assert.equal(res2.ok, false);
  assert.equal(calls.length, 0);
});

test('summarizeOffers reports state across all offers', () => {
  assert.equal(summarizeOffers([]).state, 'none');
  const s = summarizeOffers([retired, paused, { id: 'x', status: 'active', healthy: false }, active]);
  assert.deepEqual(
    { total: s.total, live: s.live, backingOff: s.backingOff, paused: s.paused, retired: s.retired, state: s.state },
    { total: 4, live: 1, backingOff: 1, paused: 1, retired: 1, state: 'live' },
  );
  assert.equal(summarizeOffers([retired, paused]).state, 'paused');
  assert.equal(summarizeOffers([retired]).state, 'retired');
});

// ---- View source guarantees ----------------------------------------------

test('the Earn view signs nothing, plays no sound and has no dashes in copy', async () => {
  const js = await read('console/views/earn.js');
  assert.doesNotMatch(js, /personal_sign/);
  assert.doesNotMatch(js, /AudioContext|playEarnChime/);
  assert.doesNotMatch(js, DASHES);
  assert.doesNotMatch(await read('console/views/earn-helpers.mjs'), DASHES);
  assert.match(js, /prefers-reduced-motion: reduce/);
  // Offer actions go through the checked helper, per offer id.
  assert.match(js, /performOfferAction\(\{/);
  assert.match(js, /data-offer-action="resume" data-offer-id=/);
  assert.doesNotMatch(js, /state\.offers\[0\]\?\.id/);
});

test('/console/earn/ deep-links to the earn view and is built', async () => {
  const html = await read('console/earn/index.html');
  assert.match(html, /url=\/console\/\?view=earn"/);
  assert.match(html, /params\.set\('view', 'earn'\)/);
  assert.match(html, /location\.replace\('\/console\/\?' \+ params\.toString\(\)\)/);
  const workspace = await read('console/workspace.js');
  const views = workspace.match(/const VIEWS = \{([\s\S]*?)\};/)[1];
  assert.match(views, /^\s*earn,/m);
  const config = await read('vite.config.js');
  assert.ok(config.includes("'console/earn/index.html'"));
  const sidebar = await read('console/index.html');
  assert.match(sidebar, /data-workspace="earn"/);
});
