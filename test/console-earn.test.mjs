import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  RECENT_REQUESTS_CAP,
  dailyCapText,
  recentRequestsLabel,
  BUYBACK_FACTOR,
  ERROR_COPY,
  MAX_COST_MULTIPLIER,
  MIN_COST_MULTIPLIER,
  OFFER_STATUS,
  clampCostMultiplier,
  errorMessage,
  canWithdraw,
  formatRate,
  formatUSD,
  isAuthErrorCode,
  isNotOpenYet,
  isPreviewHostname,
  isValidEvmAddress,
  minWithdrawUSDC,
  offerActionRequest,
  offerActions,
  offerStatusLabel,
  buildModelAliasMap,
  parseRateCard,
  performOfferAction,
  resolveModelRate,
  readApiError,
  routableProviders,
  sellerPayoutPerM,
  sellerRates,
  sharePctToMultiplier,
  summarizeOffers,
} from '../console/views/earn-helpers.mjs';
import { createSharedFetch, sessionCacheKey } from '../console/shared-fetch.mjs';
import {
  SELLER_SESSION_KEY,
  clearSellerSession,
  holdLabel,
  isSellerKey,
  loadSellerSession,
  revokeSellerKey,
  saveSellerSession,
  sellerAccountStatus,
} from '../console/seller-session.mjs';
import { payoutMathLine, providerNamesLine } from '../console/views/earn-helpers.mjs';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const DASHES = /[\u2013\u2014]/;

// ---- Preview host gating -------------------------------------------------

test('preview data is allowed only on local and Vercel preview hosts', () => {
  for (const h of ['localhost', '127.0.0.1', '[::1]', 'malibu-git-feat-x-team.vercel.app']) {
    assert.equal(isPreviewHostname(h), true, h);
  }
  for (const h of ['malibu.tech', 'www.malibu.tech', 'WWW.MALIBU.TECH', 'malibu.tech.', 'api.malibu.tech', 'vercel.app', '.vercel.app', 'evil-vercel.app.example.com', 'localhost.example.com', 'malibu.vercel.app', 'malibu-team.vercel.app', 'abc123.vercel.app', '']) {
    assert.equal(isPreviewHostname(h), false, h || '(empty)');
  }
});

test('the Earn view never enables preview from the query string', async () => {
  const js = await read('console/views/earn.js');
  assert.doesNotMatch(js, /params\.get\('preview'\)/);
  assert.match(js, /const localPreviewAvailable = isPreviewHost\(\);/);
  assert.match(js, /Simulated preview data\./);
  // Simulated providers are not the default outside preview hosts.
  assert.match(js, /providers: localPreviewAvailable \? previewProviders : \[\]/);
  assert.match(js, /const previewProviders = routableProviders\(PREVIEW_PROVIDERS\);/);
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
  'seller_self_serve_closed',
  'provider_quota_exhausted',
];

test('an out-of-quota provider account gets its own copy, not the rate-limit copy', () => {
  const msg = errorMessage('provider_quota_exhausted', 'raw server text');
  assert.match(msg, /out of credit/);
  assert.match(msg, /raise your spend limit/);
  assert.notEqual(msg, ERROR_COPY.rate_limited);
  assert.equal(isAuthErrorCode('provider_quota_exhausted'), false);
});

test('every SPEC-056 seller error code has plain copy', () => {
  for (const code of [...SPEC_056_CODES, 'payout_address_mismatch']) {
    const msg = errorMessage(code, 'raw server text');
    assert.ok(msg && msg !== 'raw server text', `${code} has no copy`);
    assert.doesNotMatch(msg, DASHES, `${code} copy has a dash`);
  }
  for (const msg of Object.values(ERROR_COPY)) assert.doesNotMatch(msg, DASHES);
});

test('auth error codes get the seller sign-in treatment', () => {
  for (const code of ['github_identity_required', 'seller_console_auth_required', 'seller_management_key_forbidden', 'missing_bearer_token', 'invalid_seller_key']) {
    assert.equal(isAuthErrorCode(code), true, code);
    assert.match(errorMessage(code), /[Ss]ign in/);
  }
  assert.equal(isAuthErrorCode('seller_probe_rate_limited'), false);
  assert.equal(isAuthErrorCode('seller_self_serve_closed'), false);
  assert.equal(isNotOpenYet(403, 'seller_self_serve_closed'), false);
  assert.equal(isAuthErrorCode(undefined), false);
});

test('unknown codes never echo server text, only the fallback', () => {
  assert.equal(errorMessage('brand_new_code', 'Incorrect API key provided: sk-canary'), 'Something went wrong. Try again.');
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

test('rates format with cents, or four decimals under $0.10', () => {
  assert.equal(sellerPayoutPerM(-1, 0.9), 0);
  assert.equal(formatRate(9), '$9.00');
  assert.equal(formatRate(0.042), '$0.0420');
  assert.equal(formatRate(0), 'n/a');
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
  assert.deepEqual(offerActions(retired), { pause: false, resume: false, checkAgain: true, reprice: false, remove: true });
  assert.deepEqual(offerActions(paused), { pause: false, resume: true, checkAgain: false, reprice: true, remove: true });
  assert.deepEqual(offerActions(active), { pause: true, resume: false, checkAgain: false, reprice: true, remove: true });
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
  // A status the view does not know is never counted or labelled as live.
  const odd = { id: 'off_x', status: 'pending_review', healthy: true };
  assert.equal(summarizeOffers([odd]).state, 'other');
  assert.equal(summarizeOffers([odd]).live, 0);
  assert.equal(offerStatusLabel(odd), 'Updating');
  assert.equal(summarizeOffers([retired, paused]).state, 'paused');
  assert.equal(summarizeOffers([retired]).state, 'retired');
});

// ---- View source guarantees ----------------------------------------------

test('the Earn view signs only the bind challenge and has no dashes in copy', async () => {
  const js = await read('console/views/earn.js');
  const helpers = await read('console/views/earn-helpers.mjs');
  // Two signatures, both of the server's SIWE challenge after challengeMatches:
  // the wallet sign-in (mints a seller key) and the GitHub seller's bind.
  assert.equal(js.match(/requestEvmPersonalSign\(/g).length, 2);
  assert.equal(helpers.match(/method: 'personal_sign'/g).length, 1);
  assert.equal(js.match(/if \(!challengeMatches\(ch\?\.message, addr, ch\?\.nonce\)\)/g).length, 2);
  assert.match(js, /\[SELLER_BIND_HEADER\]: rec\.ticket/);
  assert.doesNotMatch(js, /eth_sendTransaction|eth_signTypedData|wallet_switchEthereumChain/);
  assert.doesNotMatch(helpers, /eth_sendTransaction|eth_signTypedData/);
  // No unsigned paste-only binding: no address input, Go live needs a locked wallet.
  assert.doesNotMatch(js, /data-input="payout-address"/);
  assert.match(js, /if \(!state\.payoutLocked \|\| !isValidEvmAddress\(state\.payoutAddress\)\) return;/);
  assert.doesNotMatch(js, DASHES);
  assert.doesNotMatch(await read('console/views/earn-helpers.mjs'), DASHES);
  assert.match(js, /prefers-reduced-motion: reduce/);
  // Offer actions go through the checked helper, per offer id.
  assert.match(js, /performOfferAction\(\{/);
  assert.match(js, /data-offer-action="resume" data-offer-id=/);
  assert.doesNotMatch(js, /state\.offers\[0\]\?\.id/);
  assert.match(js, /state\.selfServe = body\.self_serve !== false;/);
  assert.match(js, /inviteOnlyNotice\(\)/);
});

test('while listings are closed, no onboarding step or key form can render', async () => {
  const js = await read('console/views/earn.js');
  assert.match(js, /^export const LISTINGS_CLOSED = true;$/m);
  assert.match(js, /if \(LISTINGS_CLOSED && state\.step !== 7\) return renderClosed\(\);/);
  assert.match(js, /\$\{renderSessionRow\(\)\}\$\{renderScreen\(\)\}/);
  assert.match(js, /e\.preventDefault\(\);\n\s*if \(LISTINGS_CLOSED\) return;/);
  const closed = js.slice(js.indexOf('function renderClosed()'), js.indexOf('// Before sign-in: marketing-style summary'));
  assert.match(closed, /Earn is closed/);
  assert.match(closed, /data-action="signin"/);
  assert.doesNotMatch(closed, /data-form|earn-api-key|to-step-2/);
  // A seller with no offers left still reaches the dashboard to withdraw.
  assert.match(js, /else if \(LISTINGS_CLOSED\) \{\n\s*await checkRemainingBalance\(gen\);/);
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
  assert.doesNotMatch(sidebar, /data-workspace="earn"/);
});

// ---- Rate card: exact USD payouts per 1M tokens --------------------------

// Same shape and field names as a live GET https://api.malibu.tech/v1/rate-card
// response (top level: generated_at, policy_version, rows,
// usd_per_million_credits, version); the fable row is copied from it.
const RATE_CARD = {
  policy_version: 'autotune-policy-v1',
  generated_at: '2026-12-11T12:04:06Z',
  usd_per_million_credits: 1,
  rows: {
    'anthropic/claude-fable-5.2': { prompt_rate_per_mtok: 4250000, completion_rate_per_mtok: 21250000, global_multiplier_ppm: 1000000, provider_share_bps: 9000 },
    'qwen3-8b': { prompt_rate_per_mtok: 50000, completion_rate_per_mtok: 80000, global_multiplier_ppm: 2000000, provider_share_bps: 9000 },
    'no-share': { prompt_rate_per_mtok: 50000, completion_rate_per_mtok: 80000 },
  },
};

test('parseRateCard converts credits to USD per 1M tokens', () => {
  const rc = parseRateCard(RATE_CARD);
  assert.equal(rc.version, 'autotune-policy-v1');
  const fable = rc.byModel['anthropic/claude-fable-5.2'];
  assert.equal(fable.buyerInPerM, 4.25);
  assert.equal(fable.buyerOutPerM, 21.25);
  assert.equal(fable.buybackFactor, 0.9);
  // Same conversion as /models/ (src/models-data.mjs usdPerMtok): no multiplier.
  assert.ok(Math.abs(rc.byModel['qwen3-8b'].buyerInPerM - 0.05) < 1e-12);
  // Fail closed: a row or card missing a conversion field is left unpriced.
  assert.equal(rc.byModel['no-share'], undefined);
  assert.deepEqual(parseRateCard({ ...RATE_CARD, usd_per_million_credits: undefined }).byModel, {});
  assert.deepEqual(parseRateCard({ ...RATE_CARD, usd_per_million_credits: '1' }).byModel, {});
  assert.deepEqual(parseRateCard(null).byModel, {});
  assert.equal(parseRateCard({ ...RATE_CARD, usd_per_million_credits: 2 }).byModel['anthropic/claude-fable-5.2'].buyerInPerM, 8.5);
});

test('sellerRates gives exact USDC for fixed buyback and custom discount', () => {
  const rate = parseRateCard(RATE_CARD).byModel['anthropic/claude-fable-5.2'];
  const buyback = sellerRates(rate, 'buyback', 50);
  assert.equal(formatRate(buyback.inPerM), '$3.83');
  assert.equal(formatRate(buyback.outPerM), '$19.13');
  const custom = sellerRates(rate, 'cost_multiplier', 60);
  assert.equal(custom.factor, 0.6);
  assert.equal(formatRate(custom.inPerM), '$2.55');
  assert.equal(formatRate(custom.outPerM), '$12.75');
  assert.equal(sellerRates(undefined, 'buyback', 50), null);
  assert.equal(sellerRates({ buyerInPerM: 0, buyerOutPerM: 0 }, 'buyback', 50), null);
});

// ---- Rate card: seller model ids with a vendor prefix ---------------------

// Rows and aliases copied from live GET /v1/rate-card and /v1/models
// (2026-12-15). The seller provider list names these models with a vendor
// prefix that the rate card does not use.
const PREFIX_RATE_CARD = {
  policy_version: 'autotune-policy-v1',
  generated_at: '2026-12-15T07:35:00Z',
  usd_per_million_credits: 1,
  rows: {
    'gemini-4-neon': { prompt_rate_per_mtok: 1850000, completion_rate_per_mtok: 9250000, provider_share_bps: 9000 },
    'gpt-6.2-astra': { prompt_rate_per_mtok: 3990000, completion_rate_per_mtok: 19990000, provider_share_bps: 9000 },
    'qwen-4-35b-a3b-uncensored': { prompt_rate_per_mtok: 120000, completion_rate_per_mtok: 720000, provider_share_bps: 9000 },
  },
};
const PREFIX_MODELS = {
  data: [
    { id: 'gemini-4-neon', aliases: ['google/gemini-4-neon'] },
    { id: 'gpt-6.2-astra', aliases: ['openai/gpt-6.2-astra'] },
    { id: 'qwen-4-35b-uncensored', aliases: ['qwen/qwen-4-35b-a3b-uncensored', 'qwen-4-35b-a3b-uncensored'] },
  ],
};
const PREFIXED_PAIRS = [
  ['openai', 'openai/gpt-6.2-astra', '$3.99 / $19.99', '$3.59 / $17.99'],
  ['google_ai_studio', 'google/gemini-4-neon', '$1.85 / $9.25', '$1.66 / $8.33'],
  ['openrouter', 'openai/gpt-6.2-astra', '$3.99 / $19.99', '$3.59 / $17.99'],
  ['openrouter', 'google/gemini-4-neon', '$1.85 / $9.25', '$1.66 / $8.33'],
  ['openrouter', 'qwen/qwen-4-35b-a3b-uncensored', '$0.12 / $0.72', '$0.11 / $0.65'],
  ['venice', 'qwen/qwen-4-35b-a3b-uncensored', '$0.12 / $0.72', '$0.11 / $0.65'],
  ['together', 'qwen/qwen-4-35b-a3b-uncensored', '$0.12 / $0.72', '$0.11 / $0.65'],
];

test('all 7 prefixed seller models get the rate card price, with or without /v1/models', () => {
  const { byModel } = parseRateCard(PREFIX_RATE_CARD);
  const aliases = buildModelAliasMap(PREFIX_MODELS);
  for (const map of [aliases, new Map(), undefined]) {
    for (const [provider, modelId, buyer, seller] of PREFIXED_PAIRS) {
      const rate = resolveModelRate(modelId, byModel, map);
      assert.ok(rate, `${provider} ${modelId} should be priced`);
      assert.equal(`${formatRate(rate.buyerInPerM)} / ${formatRate(rate.buyerOutPerM)}`, buyer, `${provider} ${modelId} buyer`);
      const mine = sellerRates(rate, 'buyback', 85);
      assert.equal(`${formatRate(mine.inPerM)} / ${formatRate(mine.outPerM)}`, seller, `${provider} ${modelId} seller`);
    }
  }
});

test('the /v1/models alias group finds a row the bare id cannot', () => {
  const { byModel } = parseRateCard(PREFIX_RATE_CARD);
  const aliases = buildModelAliasMap(PREFIX_MODELS);
  // The canonical id is not a rate card key, but one of its aliases is.
  assert.equal(resolveModelRate('qwen-4-35b-uncensored', byModel, new Map()), null);
  assert.equal(resolveModelRate('qwen-4-35b-uncensored', byModel, aliases), byModel['qwen-4-35b-a3b-uncensored']);
  // Exact matches win and lookups ignore case.
  assert.equal(resolveModelRate('GEMINI-4-NEON', byModel, aliases), byModel['gemini-4-neon']);
});

test('a model with no rate card row stays unpriced', () => {
  const { byModel } = parseRateCard(PREFIX_RATE_CARD);
  const aliases = buildModelAliasMap(PREFIX_MODELS);
  for (const id of ['z-ai/glm-5.3', 'google/', '/gemini-4-neon', '', 'gemini-4', 'constructor', 'x/__proto__']) {
    assert.equal(resolveModelRate(id, byModel, aliases), null, id);
  }
  assert.equal(sellerRates(resolveModelRate('z-ai/glm-5.3', byModel, aliases), 'buyback', 85), null);
});

test('Earn never pre-ticks or sells a model with no price', async () => {
  const src = await read('console/views/earn.js');
  // Every default selection goes through the price filter.
  assert.doesNotMatch(src, /selectedModels = new Set\(state\.discoveredModels/);
  assert.equal((src.match(/selectedModels = pricedSelection\(state\.discoveredModels\)/g) || []).length, 4);
  // The rate card load drops unpriced picks, and offers are only made for priced models.
  assert.match(src, /dropUnpricedSelections\(\);/);
  assert.match(src, /Array\.from\(state\.selectedModels\)\.filter\(\(id\) => isPriced\(id\)\)/);
  assert.match(src, /t\.checked && isPriced\(t\.dataset\.toggleModel\)/);
  // An unpriced row is disabled and says why.
  assert.match(src, /unpriced \? `disabled/);
  assert.match(src, /No rate card price, so this model cannot be sold yet\./);
  // Every price lookup resolves aliases and vendor prefixes.
  assert.doesNotMatch(src, /state\.rateCard\.byModel\[/);
});

// ---- One request per resource on page load --------------------------------

test('shared fetch makes one request for overlapping callers and gives each a copy', async () => {
  let t = 0;
  const shared = createSharedFetch({ ttlMs: 1000, now: () => t });
  let calls = 0;
  const load = async () => { calls += 1; return { rows: { a: 1 } }; };
  const [a, b] = await Promise.all([shared('rate-card', load), shared('rate-card', load)]);
  assert.equal(calls, 1);
  assert.deepEqual(a, b);
  a.rows.a = 99;
  assert.equal((await shared('rate-card', load)).rows.a, 1);
  assert.equal(calls, 1);
  t = 1001;
  await shared('rate-card', load);
  assert.equal(calls, 2);
  // Different keys (another session) never share.
  await shared('models demo', load);
  assert.equal(calls, 3);
});

test('shared fetch never keeps a failed load', async () => {
  const shared = createSharedFetch();
  let calls = 0;
  const load = async () => { calls += 1; if (calls === 1) throw new Error('boom'); return 'ok'; };
  await assert.rejects(shared('k', load), /boom/);
  assert.equal(await shared('k', load), 'ok');
  assert.equal(calls, 2);
});

test('Earn and the console shell use the shared rate card and model list', async () => {
  const earn = await read('console/views/earn.js');
  assert.doesNotMatch(earn, /fetch\([^)]*rate-card/);
  assert.match(earn, /getRateCard\(\)/);
  assert.match(earn, /listModels\(\)/);
  const api = await read('console/api.js');
  assert.match(api, /sharedFetch\('rate-card'/);
  assert.match(api, /sharedFetch\(`models \$\{sessionCacheKey\(/);
});

test('the model list cache key never holds the session credential', () => {
  const key = 'Bearer ml_live_0123456789abcdef';
  const cacheKey = sessionCacheKey(key);
  assert.ok(!cacheKey.includes('0123456789abcdef'));
  assert.equal(cacheKey, sessionCacheKey(key));
  assert.notEqual(cacheKey, sessionCacheKey('Bearer ml_live_0123456789abcdeg'));
  assert.equal(sessionCacheKey(''), 'anonymous');
});

test('a failed rate card blocks no model and offers a retry', async () => {
  const src = await read('console/views/earn.js');
  // Only a loaded rate card can mark a model unpriced.
  assert.match(src, /function isPriced\(modelId\) \{\n\s+if \(state\.rateCardState !== 'ready'\) return true;/);
  assert.match(src, /data-action="retry-rate-card"/);
  assert.match(src, /action === 'retry-rate-card'\) \{\n\s+state\.rateCardState = 'loading';\n\s+render\(\);\n\s+await loadRateCard\(\);/);
});

// ---- Session label, sign-in focus, sound toggle ---------------------------

test('a new demo session repaints the header and sidebar label', async () => {
  const api = await read('console/api.js');
  assert.match(api, /export const SESSION_CHANGED_EVENT = 'malibu:session-changed'/);
  assert.match(api, /announceSessionChange\(\);\n\s+return ok;/);
  const shell = await read('console/index.html');
  assert.match(shell, /window\.addEventListener\(SESSION_CHANGED_EVENT, \(\) => refreshAuthBadge\(\)\)/);
});

test('closing the sign-in dialog returns focus to the control that opened it', async () => {
  const shell = await read('console/index.html');
  assert.match(shell, /modalReturnFocusEl = active && active !== document\.body \? active : null;/);
  assert.match(shell, /function closeSettings\(\) \{\n\s+if \(!modalEl\.classList\.contains\('open'\)\) return;/);
  assert.match(shell, /if \(target\?\.isConnected && typeof target\.focus === 'function'\) target\.focus\(\);/);
});

test('Earn renders one sound toggle, in the slot for the current layout', async () => {
  const src = await read('console/views/earn.js');
  assert.equal((src.match(/\$\{soundButton\(\)\}/g) || []).length, 0);
  assert.match(src, /\$\{soundSlot\('rail'\)\}/);
  assert.match(src, /\$\{soundSlot\('mobile'\)\}/);
  // The JS breakpoint matches the CSS one that hides the rail.
  assert.match(src, /const MOBILE_LAYOUT_QUERY = '\(max-width:1023px\)'/);
  assert.match(src, /@media \(max-width:1023px\)\{\.earn-layout\{[^}]*\}\.earn-rail\{display:none\}/);
});

// ---- Payouts: instant, $1.00 minimum, no hold ----------------------------

test('withdrawals start at $1.00 with no holding period', async () => {
  assert.equal(minWithdrawUSDC({}), 1);
  assert.equal(minWithdrawUSDC({ min_payout_credits: 1000000 }), 1);
  assert.equal(minWithdrawUSDC({ min_payout_usdc: 2 }), 2);
  assert.equal(canWithdraw({ available_usdc: 0.99 }), false);
  assert.equal(canWithdraw({ available_usdc: 1 }), true);
  assert.equal(canWithdraw({ available_usdc: 0 }), false);
  assert.match(errorMessage('seller_payout_minimum_not_met'), /\$1\.00/);
  assert.doesNotMatch(await read('console/views/earn.js'), /90% of/);
  for (const path of ['console/views/earn.js', 'console/views/earn-helpers.mjs']) {
    const src = await read(path);
    assert.doesNotMatch(src, /\$5 USDC|72 ?h|72 hours|7-day|seven day/i, path);
  }
});

test('missing seller routes and unconfigured payouts read as "not open yet"', () => {
  assert.equal(isNotOpenYet(404), true);
  assert.equal(isNotOpenYet(503), true);
  assert.equal(isNotOpenYet(400, 'payouts_not_configured'), true);
  assert.equal(isNotOpenYet(503, 'seller_transfer_verifier_unavailable'), true);
  assert.equal(isNotOpenYet(401, 'seller_console_auth_required'), false);
  assert.equal(isNotOpenYet(409, 'seller_payout_already_in_flight'), false);
});

test('providers without live routing are hidden', () => {
  const list = [
    { id: 'a', live_routing_supported: true },
    { id: 'b', live_routing_supported: false },
    { id: 'c' },
    null,
  ];
  assert.deepEqual(routableProviders(list).map((p) => p.id), ['a', 'c']);
  assert.deepEqual(routableProviders(undefined), []);
});

// ---- Celebration and copy rules ------------------------------------------

test('celebration respects reduced motion and the mute toggle', async () => {
  const js = await read('console/views/earn.js');
  assert.match(js, /function launchConfetti\(\) \{\n  if \(reducedMotion\(\)\) return;/);
  assert.match(js, /if \(!soundEnabled\(\) \|\| !audioCtx\) return;/);
  assert.match(js, /data-action="toggle-sound" aria-pressed=/);
});

test('Try again after a failed live check resends the key held in memory', async () => {
  const js = await read('console/views/earn.js');
  const fn = js.slice(js.indexOf('async function runLiveCheckAndCreateOffers()'), js.indexOf('async function connectBaseWallet()'));
  // The key is sent from memory and cleared only by goLiveSucceeded, never on failure.
  assert.match(fn, /api_key: ephemeralKey/);
  assert.doesNotMatch(fn, /ephemeralKey = ''/);
  assert.match(fn, /if \(!state\.previewMode && !ephemeralKey\)/);
  assert.match(js, /function goLiveSucceeded\(count\) \{\n    ephemeralKey = '';/);
});

test('late async results never render into the next view', async () => {
  const js = await read('console/views/earn.js');
  assert.match(js, /function render\(\) \{\n    if \(destroyed\) return;/);
  // A typed key survives any re-render, in the DOM only.
  assert.match(js, /if \(keyInput && typedKey && !keyInput\.disabled\) keyInput\.value = typedKey;/);
  // Only 404/503 or a not-open code shows the banner; other failures are errors.
  assert.match(js, /if \(isNotOpenYet\(res\.status, err\.code\)\) state\.marketNotOpen = true;\n        else setAuthError/);
});

test('the Earn view has no forbidden or internal copy', async () => {
  const forbidden = /streamvc|MacProvider|coordinator|\byield\b|\bROI\b|guaranteed|passive income|\$\/h\b|\$\/day|\/day\b|Wholesale Pass/i;
  for (const path of ['console/views/earn.js', 'console/views/earn-helpers.mjs', 'console/earn/index.html']) {
    assert.doesNotMatch(await read(path), forbidden, path);
  }
});

// ---- Fresh GitHub sign-in for the first payout-wallet bind ---------------

const bind = await import('../console/seller-bind.mjs');
const TICKET = `msbt_${'0123456789abcdef'.repeat(4)}`;
const STATE = 'abcd1234-ef56-7890-abcd-ef1234567890';

function memStore() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}

test('the seller_bind sign-in starts on the API host with its own return state', () => {
  const url = new URL(bind.sellerBindStartUrl('https://api.malibu.tech', 'https://malibu.tech/console/auth/callback.html', STATE));
  assert.equal(url.origin + url.pathname, 'https://api.malibu.tech/auth/github/start');
  assert.equal(url.searchParams.get('action'), 'seller_bind');
  assert.equal(url.searchParams.get('return_to'), `https://malibu.tech/console/auth/callback.html?sellerbind=${STATE}`);
});

test('all four seller_bind callback cases map to one result', () => {
  const r = (search, hash) => bind.sellerBindResult(bind.parseSellerBindCallback(search, hash));
  assert.deepEqual(r(`?sellerbind=${STATE}`, `#seller_bind=${TICKET}`), { type: 'seller_bind', state: STATE, result: 'ticket', ticket: TICKET });
  assert.equal(r(`?sellerbind=${STATE}&handoff=h1`, `#seller_bind=${TICKET}`).result, 'other_account');
  assert.equal(r(`?sellerbind=${STATE}&handoff=h1&seller_bind_error=seller_bind_ticket_failed`, '').result, 'other_account');
  assert.deepEqual(r(`?sellerbind=${STATE}&error=seller_marketplace_unavailable`, ''), { type: 'seller_bind', state: STATE, result: 'error', code: 'seller_marketplace_unavailable' });
  // A ticket is read only from the fragment, never the query.
  assert.equal(r(`?sellerbind=${STATE}&seller_bind=${TICKET}`, '').result, 'error');
  assert.equal(r(`?sellerbind=${STATE}`, '#seller_bind=msbt_short').result, 'error');
  assert.equal(r('?sellerbind=<x>', `#seller_bind=${TICKET}`).state, '');
});

test('the bind ticket lives in sessionStorage for under 10 minutes', () => {
  const s = memStore();
  const t0 = 1_000_000;
  assert.equal(bind.saveBindTicket('nope', t0, s), null);
  const rec = bind.saveBindTicket(TICKET, t0, s);
  assert.ok(rec.expiresAt < t0 + 10 * 60 * 1000 && rec.expiresAt > t0 + 9 * 60 * 1000);
  assert.equal(bind.loadBindTicket(t0 + 60_000, s).ticket, TICKET);
  assert.equal(bind.ticketMinutesLeft(rec, t0), 10);
  assert.equal(bind.loadBindTicket(rec.expiresAt, s), null);
  assert.equal(s.m.size, 0, 'an expired ticket is removed');
  bind.saveBindTicket(TICKET, t0, s);
  bind.clearBindTicket(s);
  assert.equal(bind.loadBindTicket(t0, s), null);
});

test('bind failures pick the right recovery', () => {
  assert.equal(bind.bindFailureAction('seller_fresh_signin_required'), 'signin');
  assert.equal(bind.bindFailureAction('seller_bind_other_account'), 'signin');
  assert.equal(bind.bindFailureAction('siwe_verification_failed'), 'resign');
  assert.equal(bind.bindFailureAction('wallet_signature_rejected'), 'resign');
  assert.equal(bind.bindFailureAction('payout_wallet_locked'), 'locked');
  assert.equal(bind.bindFailureAction('seller_auth_unavailable'), 'retry');
});

test('every new seller and bind error code has plain copy', () => {
  for (const code of [
    'seller_fresh_signin_required', 'seller_auth_unavailable', 'payout_wallet_signature_required',
    'payout_wallet_locked', 'seller_marketplace_unavailable', 'seller_key_not_for_inference',
    'seller_withdraw_rate_limited', 'seller_payout_velocity_exceeded', 'seller_bind_ticket_failed',
    'seller_bind_other_account', 'siwe_verification_failed', 'seller_challenge_rate_limited',
    'wallet_signature_rejected', 'popup_blocked', 'seller_payout_wallet_required',
  ]) {
    const msg = errorMessage(code, 'raw server text');
    assert.ok(msg && msg !== 'raw server text', `${code} has no copy`);
    assert.doesNotMatch(msg, DASHES, code);
  }
  assert.notEqual(errorMessage('seller_withdraw_rate_limited'), errorMessage('seller_payout_velocity_exceeded'));
});

test('the callback hands a seller_bind result to Earn and never exchanges its handoff', async () => {
  const page = await read('console/auth/callback.html');
  const branch = page.slice(page.indexOf('if (sellerBind) {'), page.indexOf('} else if (error || !handoff) {'));
  assert.ok(branch.length > 0);
  assert.ok(branch.indexOf("history.replaceState(null, '', location.pathname)") < branch.indexOf('postMessage('));
  assert.doesNotMatch(branch, /exchangeHandoff|saveKey|localStorage|sessionStorage/);
  assert.ok(page.indexOf('if (sellerBind) {') < page.indexOf('await exchangeHandoff('));
});

test('the Earn tab accepts a sign-in result only for the state it started', async () => {
  const js = await read('console/views/earn.js');
  assert.match(js, /msg\.type !== 'seller_bind' \|\| !pendingBindState \|\| msg\.state !== pendingBindState\) return;/);
  assert.match(js, /window\.open\(url, 'malibu-seller-bind'/);
});

test('the Live dashboard caps recent requests at 50+ and shows no token or latency placeholders', async () => {
  assert.equal(RECENT_REQUESTS_CAP, 50);
  assert.equal(recentRequestsLabel(0), '0');
  assert.equal(recentRequestsLabel(49), '49');
  assert.equal(recentRequestsLabel(50), '50+');
  assert.equal(recentRequestsLabel('x'), '0');
  const fmt = (v, d = 2) => `$${Number(v || 0).toFixed(d)}`;
  assert.equal(dailyCapText({ today_earned_usd: 0.5, today_cap_usd: 25 }, fmt), '$0.5000 of $25.00 daily cap');
  assert.equal(dailyCapText({ today_earned_usd: 0.5, today_cap_usd: 0, today_cap_unlimited: true }, fmt), '$0.5000 today, no daily cap');
  assert.equal(dailyCapText({ today_earned_usd: 0.5, today_cap_usd: 0 }, fmt), '$0.5000 today');
  const js = await read('console/views/earn.js');
  assert.doesNotMatch(js, / tok · |prompt_tokens|completion_tokens/);
  assert.match(js, /recentRequestsLabel\(e\.recent_requests\)/);
});

// ---- One GitHub click: ticket captured from the normal Console sign-in ---

function fakeLocation(url) {
  const u = new URL(url);
  const replaced = [];
  return {
    loc: { pathname: u.pathname, search: u.search, hash: u.hash },
    hist: { replaceState: (_s, _t, next) => replaced.push(next) },
    replaced,
  };
}

test('a full-page sign-in strips #seller_bind and returns the ticket', () => {
  const { loc, hist, replaced } = fakeLocation(`https://malibu.tech/console/auth/callback.html?signin=${STATE}&handoff=h1#seller_bind=${TICKET}`);
  assert.equal(bind.captureSignInTicket(loc, hist), TICKET);
  assert.deepEqual(replaced, [`/console/auth/callback.html?signin=${STATE}&handoff=h1`]);
  // Stored for under 10 minutes, then Step 4 reads it at mount.
  const s = memStore();
  const t0 = 5_000_000;
  bind.saveBindTicket(bind.captureSignInTicket(loc, hist), t0, s);
  const rec = bind.loadBindTicket(t0 + 1000, s);
  assert.equal(rec.ticket, TICKET);
  assert.equal(rec.expiresAt, t0 + 10 * 60 * 1000 - 30 * 1000);
});

test('a malformed or missing sign-in ticket is stripped but never kept', () => {
  const bad = fakeLocation('https://malibu.tech/console/auth/callback.html?handoff=h1#seller_bind=msbt_nothex');
  assert.equal(bind.captureSignInTicket(bad.loc, bad.hist), '');
  assert.equal(bad.replaced.length, 1);
  const none = fakeLocation('https://malibu.tech/console/auth/callback.html?handoff=h1');
  assert.equal(bind.captureSignInTicket(none.loc, none.hist), '');
  assert.equal(none.replaced.length, 0);
  // Another app's fragment is left alone.
  const other = fakeLocation('https://malibu.tech/console/auth/callback.html?handoff=h1#tab=keys');
  assert.equal(bind.captureSignInTicket(other.loc, other.hist), '');
  assert.equal(other.replaced.length, 0);
});

test('the callback keeps a sign-in ticket only after the handoff key is saved', async () => {
  const page = await read('console/auth/callback.html');
  const capture = page.indexOf("const signInTicket = sellerBind || deleteAccount ? '' : captureSignInTicket(location, history);");
  assert.ok(capture > 0);
  // Stripped before any branch runs, and before the handoff exchange.
  assert.ok(capture < page.indexOf('if (sellerBind) {'));
  assert.ok(capture < page.indexOf('await exchangeHandoff('));
  const save = page.indexOf('if (signInTicket) saveBindTicket(signInTicket);');
  assert.ok(save > page.indexOf('!saveKey(apiKey)'));
  assert.ok(page.indexOf('clearBindTicket();') < save);
  // The pop-up flow still refuses any handoff.
  const popup = page.slice(page.indexOf('if (sellerBind) {'), page.indexOf('} else if (error || !handoff) {'));
  assert.doesNotMatch(popup, /exchangeHandoff|signInTicket/);
});

test('Step 4 starts with the GitHub check done when a ticket is stored', async () => {
  const js = await read('console/views/earn.js');
  assert.match(js, /bindTicket: loadBindTicket\(\),/);
  assert.match(js, /earn-bind-step\$\{ticket \? ' is-done' : ''\}/);
  // Entering Step 4 re-reads storage; a 401 clears the ticket and falls back.
  assert.match(js, /state\.step = 4;\n\s*state\.bindTicket = currentBindTicket\(\);/);
  assert.match(js, /return state\.previewMode \? state\.bindTicket : loadBindTicket\(\);/);
  assert.equal(bind.bindFailureAction('seller_fresh_signin_required'), 'signin');
});

// ---- Bind robustness -----------------------------------------------------

test('the wallet signs only Malibu\'s message for this address, chain and nonce', () => {
  const addr = '0x' + 'aB'.repeat(20);
  const msg = (a = addr, chain = 8453, nonce = 'n1', domain = 'malibu.tech', uri = 'https://malibu.tech/seller/auth') => `${domain} wants you to sign in with your Ethereum account:\n${a}\n\nAuthorize a Malibu seller API key (ml_seller_) to manage API-key offers and Base USDC payouts.\n\nURI: ${uri}\nVersion: 1\nChain ID: ${chain}\nNonce: ${nonce}\nIssued At: 2026-12-14T00:00:00Z\nExpiration Time: 2026-12-14T00:10:00Z`;
  assert.equal(bind.challengeMatches(msg(), addr.toLowerCase(), 'n1'), true);
  assert.equal(bind.challengeMatches(msg('0x' + '11'.repeat(20)), addr, 'n1'), false);
  assert.equal(bind.challengeMatches(msg(addr, 1), addr, 'n1'), false);
  assert.equal(bind.challengeMatches(msg(addr, 8453, 'other'), addr, 'n1'), false);
  assert.equal(bind.challengeMatches('Send 1 ETH', addr, 'n1'), false);
  assert.equal(bind.challengeMatches(msg(), addr, ''), false);
  // Another site's sign-in, or a buyer login URI, is never signed.
  assert.equal(bind.challengeMatches(msg(addr, 8453, 'n1', 'evil.example'), addr, 'n1'), false);
  assert.equal(bind.challengeMatches(msg(addr, 8453, 'n1', 'malibu.tech', 'https://malibu.tech'), addr, 'n1'), false);
  assert.equal(bind.challengeMatches(msg().replace('Version: 1', 'Version: 2'), addr, 'n1'), false);
});

test('a minted key for another wallet is refused, and the session is re-read on use', async () => {
  const js = await read('console/views/earn.js');
  assert.match(js, /if \(String\(minted\?\.wallet_address \|\| ''\)\.toLowerCase\(\) !== addr\.toLowerCase\(\)\)/);
  assert.match(js, /const key = currentSellerSession\(\)\?\.key \|\| loadKey\(\);/);
  assert.match(js, /const hasSellerAuth = \(\) => Boolean\(currentSellerSession\(\)\) \|\| authMode\(\) === 'key';/);
});

test('the same-tab fallback accepts only the state this tab saved, once', () => {
  const s = memStore();
  const url = new URL(bind.sellerBindStartUrl('https://api.malibu.tech', 'https://malibu.tech/console/auth/callback.html', STATE, { sameTab: true }));
  assert.equal(url.searchParams.get('return_to'), `https://malibu.tech/console/auth/callback.html?sellerbind=${STATE}&sametab=1`);
  assert.equal(bind.parseSellerBindCallback(`?sellerbind=${STATE}&sametab=1`, '').sameTab, true);
  assert.equal(bind.takeSameTabState(STATE, s), false, 'nothing saved');
  s.setItem(bind.SELLER_BIND_STATE_KEY, STATE);
  assert.equal(bind.takeSameTabState('ffffffff-ef56-7890-abcd-ef1234567890', s), false, 'another state');
  s.setItem(bind.SELLER_BIND_STATE_KEY, STATE);
  assert.equal(bind.takeSameTabState(STATE, s), true);
  assert.equal(bind.takeSameTabState(STATE, s), false, 'spent');
  bind.saveBindError('seller_marketplace_unavailable', s);
  assert.equal(bind.takeBindError(s), 'seller_marketplace_unavailable');
  assert.equal(bind.takeBindError(s), '');
  s.setItem(bind.SELLER_BIND_ERROR_KEY, '<img>');
  assert.equal(bind.takeBindError(s), '');
});

test('the callback same-tab branch checks state before keeping a ticket', async () => {
  const page = await read('console/auth/callback.html');
  const branch = page.slice(page.indexOf('if (parsed.sameTab) {'), page.indexOf('new BroadcastChannel(SELLER_BIND_CHANNEL)'));
  assert.ok(branch.indexOf('!takeSameTabState(msg.state)') < branch.indexOf('saveBindTicket(msg.ticket)'));
  assert.doesNotMatch(branch, /exchangeHandoff|saveKey/);
});

test('Step 4 recovers from a stuck or wrong wallet and a lost pop-up', async () => {
  const js = await read('console/views/earn.js');
  assert.match(js, /data-action="different-wallet"/);
  assert.match(js, /data-action="cancel-bind"/);
  assert.match(js, /data-action="bind-signin-sametab"/);
  assert.match(js, /setBindError\('seller_bind_signin_timeout'\)/);
  assert.match(js, /if \(!challengeMatches\(ch\?\.message, addr, ch\?\.nonce\)\)/);
  assert.match(js, /err\.code === 'payout_address_mismatch' \? 'payout_wallet_in_use'/);
  // Preview never writes a ticket to storage.
  const preview = js.slice(js.indexOf('const bind = e.target.closest(\'[data-preview-bind]\');'), js.indexOf("if (e.target.closest('[data-preview-busy]'))"));
  assert.doesNotMatch(preview, /saveBindTicket|clearBindTicket/);
  for (const code of ['seller_bind_signin_timeout', 'wallet_sign_failed', 'challenge_mismatch', 'payout_wallet_in_use']) {
    assert.ok(errorMessage(code, 'x') !== 'x', code);
  }
});

test('changing the key or signing out drops any bind ticket', async () => {
  const api = await read('console/api.js');
  const fn = api.slice(api.indexOf('export function saveKey(key) {'), api.indexOf('localStorage.setItem(KEY_STORAGE, key);'));
  assert.match(fn, /sessionStorage\.removeItem\('malibu\.earn\.seller_bind'\)/);
  assert.match(fn, /sessionStorage\.removeItem\('malibu\.earn\.seller_bind_state'\)/);
  assert.equal(bind.SELLER_BIND_TICKET_KEY, 'malibu.earn.seller_bind');
  assert.equal(bind.SELLER_BIND_STATE_KEY, 'malibu.earn.seller_bind_state');
  // An in-flight pop-up sign-in is dropped once its saved state is gone.
  const js = await read('console/views/earn.js');
  assert.match(js, /if \(saved !== pendingBindState\) \{ pendingBindState = '';/);
  // An earnings response without total_earned_usdc falls back to available + paid.
  assert.match(js, /e\.total_earned_usdc != null && Number\.isFinite\(Number\(e\.total_earned_usdc\)\)/);
});

test('Earn rail swaps official dark and light Malibu logo marks by theme', async () => {
  const js = await read('console/views/earn.js');
  assert.match(js, /<img class="brand-mark-dark" src="\/logo-mark-white\.png" width="29" height="14" alt="" aria-hidden="true" \/>/);
  assert.match(js, /<img class="brand-mark-light" src="\/logo-mark\.png" width="22" height="22" alt="" aria-hidden="true" \/>/);
});

// ---- Wallet-first seller sign-in (SPEC-056 R003) --------------------------

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}

const WALLET = '0x7a3e00000000000000000000000000000000c91f';

test('a minted seller key is kept in session storage only, and cleared', () => {
  const st = memoryStorage();
  const rec = saveSellerSession({ api_key: 'ml_seller_abc123', wallet_address: WALLET, payout_wallet_bound: true }, st);
  assert.deepEqual(rec, { key: 'ml_seller_abc123', wallet: WALLET, payoutBound: true });
  assert.deepEqual(loadSellerSession(st), rec);
  clearSellerSession(st);
  assert.equal(loadSellerSession(st), null);
  assert.equal(st.m.size, 0);
});

test('a malformed or non-seller key is never stored or loaded', () => {
  const st = memoryStorage();
  assert.equal(saveSellerSession({ api_key: 'mp_live_x', wallet_address: WALLET }, st), null);
  assert.equal(saveSellerSession({ api_key: 'ml_seller_x', wallet_address: '0x123' }, st), null);
  assert.equal(saveSellerSession(null, st), null);
  st.setItem(SELLER_SESSION_KEY, '{not json');
  assert.equal(loadSellerSession(st), null);
  st.setItem(SELLER_SESSION_KEY, JSON.stringify({ key: 'ml_seller_', wallet: WALLET }));
  assert.equal(loadSellerSession(st), null);
  assert.equal(isSellerKey('ml_seller_ab cd'), false);
  assert.equal(isSellerKey('ml_seller_abcd'), true);
});

test('the seller key never touches localStorage, cookies or the URL', async () => {
  const mod = await read('console/seller-session.mjs');
  const js = await read('console/views/earn.js');
  const code = (src) => src.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
  for (const src of [code(mod), code(js.slice(js.indexOf('async function walletSignIn('), js.indexOf('function finishSignIn(')))]) {
    assert.doesNotMatch(src, /localStorage|document\.cookie|history\.(push|replace)State|location\.(assign|href|search)/);
  }
  assert.match(mod, /globalThis\.sessionStorage/);
});

test('sign out revokes the seller key best effort, ignoring any failure', async () => {
  const calls = [];
  const fake = (status) => async (url, init) => { calls.push({ url, init }); return { ok: status >= 200 && status < 300, status }; };
  assert.equal(await revokeSellerKey('ml_seller_abc123', '/api/mp/v1/seller', fake(200)), true);
  assert.equal(calls[0].url, '/api/mp/v1/seller/auth/keys/current');
  assert.equal(calls[0].init.method, 'DELETE');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer ml_seller_abc123');
  assert.equal(calls[0].init.keepalive, true);
  // An older Gateway (404), an expired key (401) or a network error never throw.
  assert.equal(await revokeSellerKey('ml_seller_abc123', '/api/mp/v1/seller', fake(404)), false);
  assert.equal(await revokeSellerKey('ml_seller_abc123', '/api/mp/v1/seller', fake(401)), false);
  assert.equal(await revokeSellerKey('ml_seller_abc123', '/api/mp/v1/seller', async () => { throw new TypeError('offline'); }), false);
  // Never sends anything that is not a seller key.
  calls.length = 0;
  assert.equal(await revokeSellerKey('mp_live_x', '/api/mp/v1/seller', fake(200)), false);
  assert.equal(await revokeSellerKey('', '/api/mp/v1/seller', fake(200)), false);
  assert.equal(calls.length, 0);
  const js = await read('console/views/earn.js');
  const signout = js.slice(js.indexOf("action === 'seller-signout'"), js.indexOf("action === 'retry-rate-card'"));
  assert.match(signout, /void revokeSellerKey\(sellerSession\.key, API_BASE\);[\s\S]*endSellerSession\(\);/);

  // The production base is the same-origin seller path, so the DELETE hits
  // /api/mp/v1/seller/auth/keys/current, which Vercel rewrites to the API.
  const base = js.match(/^const API_BASE = '([^']+)';$/m)?.[1];
  assert.equal(base, '/api/mp/v1/seller');
  calls.length = 0;
  await revokeSellerKey('ml_seller_abc123', base, fake(200));
  assert.equal(calls[0].url, '/api/mp/v1/seller/auth/keys/current');
  const vercel = JSON.parse(await read('vercel.json'));
  assert.ok((vercel.rewrites || []).some((r) => r.source === '/api/mp/:path*' && r.destination === 'https://api.malibu.tech/:path*'));
});

test('signing out or changing the console key ends the wallet session', async () => {
  const api = await read('console/api.js');
  const fn = api.slice(api.indexOf('export function saveKey(key) {'), api.indexOf('localStorage.setItem(KEY_STORAGE, key);'));
  assert.match(fn, /clearSellerSession\(\);/);
  const js = await read('console/views/earn.js');
  const end = js.slice(js.indexOf('function endSellerSession() {'), js.indexOf('function sessionWallet() {'));
  assert.match(end, /clearSellerSession\(\);/);
  assert.match(end, /sellerSession = null;/);
  // A revoked key (401 invalid_seller_key) also ends it.
  assert.match(js, /if \(code === 'invalid_seller_key' && sellerSession\) endSellerSession\(\);/);
});

test('wallet sign-in mints through the seller auth routes and skips the bind', async () => {
  const js = await read('console/views/earn.js');
  const fn = js.slice(js.indexOf('async function walletSignIn('), js.indexOf('function finishSignIn('));
  assert.ok(fn.indexOf('/auth/challenge') < fn.indexOf('requestEvmPersonalSign('));
  assert.ok(fn.indexOf('requestEvmPersonalSign(') < fn.indexOf('/auth/keys'));
  assert.match(fn, /const rec = saveSellerSession\(minted\);/);
  assert.match(js, /if \(payoutBound\) applyBoundPayoutAddress\(wallet\);/);
  // The seller key, when present, is the bearer for /v1/seller/*.
  assert.match(js, /const key = currentSellerSession\(\)\?\.key \|\| loadKey\(\);/);
});

test('the seller sign-in dialog has seller copy only and no Sign out', async () => {
  const js = await read('console/views/earn.js');
  const modal = js.slice(js.indexOf('function renderSignInModal() {'), js.indexOf('function renderRemoveModal() {'));
  assert.match(modal, /role="dialog" aria-modal="true"/);
  assert.match(modal, /data-action="signin-wallet"/);
  assert.match(modal, /data-action="signin-github"/);
  assert.doesNotMatch(modal, /Sign out|seller-signout|TEE|privacy|Mac pool|new API key/i);
  // CLI / agent hint names both public routes.
  assert.match(modal, /https:\/\/api\.malibu\.tech\/v1\/seller\/auth\/challenge/);
  assert.match(modal, /https:\/\/api\.malibu\.tech\/v1\/seller\/auth\/keys/);
  // Esc closes it and Tab stays inside.
  assert.match(js, /if \(e\.key === 'Escape'\) \{ e\.preventDefault\(\); closeSellerSignIn\(\); return; \}/);
  assert.match(js, /Keep Tab inside the dialog/);
  // Wallet and GitHub are separate accounts: said in the dialog, and a
  // signed-in GitHub seller is offered GitHub only.
  assert.match(modal, /They are separate seller accounts/);
  assert.match(modal, /const consoleOnly = authMode\(\) === 'key' && !state\.previewMode;/);
  // Earn opens its own dialog, not the buyer sign-in modal.
  assert.doesNotMatch(js, /openSignIn\(\)/);
});

// ---- Pre-sign-in clarity, locked steps, timer and sound -------------

test('providerNamesLine and payoutMathLine format dynamic ranges', () => {
  const list = [
    { id: 'anthropic', name: 'Anthropic', live_routing_supported: false, supported_models: [] },
    { id: 'openai', name: 'OpenAI', live_routing_supported: true, supported_models: [{ model_id: 'x' }] },
    { id: 'zai', name: 'Z.ai', live_routing_supported: true, supported_models: [] },
    { id: 'fireworks', name: 'Fireworks', live_routing_supported: true, supported_models: [{ model_id: 'y' }] },
    { id: 'deepseek', name: 'DeepSeek', live_routing_supported: true },
  ];
  assert.equal(providerNamesLine(list), 'OpenAI, Fireworks and DeepSeek');
  assert.equal(providerNamesLine([]), '');
  assert.equal(providerNamesLine([list[1]]), 'OpenAI');
  const line = payoutMathLine({ buyback_factor: 0.9, min_multiplier: 0.5, max_multiplier: 0.95 });
  assert.equal(line, "Buyers pay Malibu's list price. You set a discount from 5% to 50% off it and are paid the rest in USDC on Base, so a 5% discount pays you 95%. Withdraw from $1.00.");
  // Missing or nonsense fields fall back to the legacy 5-50% range when no seller_terms_version is present.
  assert.equal(payoutMathLine({ buyback_factor: 'x', max_multiplier: 7 }), line);
  assert.match(payoutMathLine({ seller_terms_version: 'v1', min_discount_percent: 30, max_discount_percent: 95 }), /from 30% to 95% off/);
});

test('locked steps are not buttons and say why', async () => {
  const js = await read('console/views/earn.js');
  const item = js.slice(js.indexOf('function renderStepItem('), js.indexOf('function timerRunning()'));
  assert.match(item, /class="earn-step-btn is-locked" aria-disabled="true" aria-describedby="earn-steps-hint"/);
  assert.match(item, /<span class="earn-sr">Locked<\/span>/);
  // Only completed steps you can go back to are buttons.
  assert.equal(item.match(/<button/g).length, 1);
  assert.match(js, /'Sign in to unlock the next steps\.'/);
});

test('the timer starts at sign-in and sound is on by default', async () => {
  const js = await read('console/views/earn.js');
  assert.match(js, /return state\.signedIn && Boolean\(startedAt\);/);
  assert.match(js, /\$\{timerRunning\(\) \? `/);
  assert.match(js, /return localStorage\.getItem\(SOUND_KEY\) !== 'off';/);
  assert.match(js, /Celebration sound \$\{on \? 'on' : 'off'\}/);
});

test('the legacy Mac pool node chip is removed from Console headers', async () => {
  const html = await read('console/index.html');
  assert.equal(html.includes('ws-head-status'), false);
  assert.equal(html.includes('data-live-nodes'), false);
  assert.equal(html.includes('data-pool-dot'), false);
  const css = await read('console/console.css');
  assert.equal(css.includes('.ws-head-status'), false);
  const ws = await read('console/workspace.js');
  assert.match(ws, /panelEl\.dataset\.workspaceView = viewId;/);
  assert.match(ws, /delete panelEl\.dataset\.workspaceView;/);
});

// ---- Trust level, hold and frozen (SPEC-056 R007, R009) -------------------

test('account status reads track, level, hold, pending, voided and frozen', () => {
  const s = sellerAccountStatus({ track: 'open', trust_level: 'new', hold_window_hours: 72, pending_usdc: 2.5, voided_usdc: 1.25, next_mature_at_utc: '2026-12-18T00:00:00Z', frozen: true, frozen_reason: 'operator note' });
  assert.deepEqual(s, {
    track: 'open', trackLabel: 'Open', level: 'new', levelLabel: 'New', holdHours: 72,
    pendingUSDC: 2.5, voidedUSDC: 1.25, nextMatureAt: '2026-12-18T00:00:00.000Z', frozen: true,
  });
  assert.ok(!JSON.stringify(s).includes('operator note'));
  const partner = sellerAccountStatus({ track: 'partner', trust_level: 'new', hold_window_hours: 0 });
  assert.equal(partner.levelLabel, null);
  assert.equal(holdLabel(partner.holdHours), 'None');
  assert.equal(holdLabel(24), '24 hours');
  assert.equal(holdLabel(1), '1 hour');
  // An older Gateway sends none of these: everything stays hidden.
  const old = sellerAccountStatus({ available_usdc: 3 });
  assert.equal(old.track, null);
  assert.equal(old.holdHours, null);
  assert.equal(holdLabel(old.holdHours), null);
  assert.equal(old.frozen, false);
  assert.equal(sellerAccountStatus({ track: 'open', trust_level: 'boss' }).levelLabel, null);
  // An open account with no level recorded is new, as in the ledger.
  assert.equal(sellerAccountStatus({ track: 'open', trust_level: null }).levelLabel, 'New');
  assert.equal(sellerAccountStatus({ track: 'open' }).levelLabel, 'New');
});

test('a 423 seller_frozen shows fixed copy and pauses withdrawals', async () => {
  assert.match(errorMessage('seller_frozen'), /paused while Malibu reviews your account/);
  // A review can void earnings, so the copy never promises nothing is lost.
  assert.doesNotMatch(errorMessage('seller_frozen'), /nothing is lost/);
  assert.doesNotMatch(await read('console/views/earn.js'), /nothing is lost/);
  const js = await read('console/views/earn.js');
  assert.match(js, /else if \(err\.code === 'seller_frozen'\) \{/);
  assert.match(js, /const withdrawable = canWithdraw\(p\) && !acct\.frozen;/);
  assert.doesNotMatch(js, /frozen_reason/);
  // The hold copy only claims "no holding period" when the Gateway says so.
  assert.doesNotMatch(js, /No holding period\./);
  assert.match(js, /h === 0 \? 'There is no holding period\. '/);
});

// ---- Session safety: stale replies, frozen withdraw, preview gating -------

test('replies for an ended session are dropped, and sign-in resets the old identity', async () => {
  const js = await read('console/views/earn.js');
  const offers = js.slice(js.indexOf('async function loadExistingOffers()'), js.indexOf('async function loadRateCard()'));
  assert.match(offers, /const gen = sessionGen;/);
  assert.match(offers, /if \(gen !== sessionGen \|\| !state\.signedIn\) return;/);
  const dash = js.slice(js.indexOf('async function refreshLiveDashboard()'), js.indexOf('function currentProvider()'));
  assert.match(dash, /if \(gen !== sessionGen \|\| destroyed\) return;/);
  // Every body is read before any state changes.
  assert.ok(dash.indexOf('const log = logRes.ok') < dash.indexOf('state.offers ='));
  const reset = js.slice(js.indexOf('function resetIdentity() {'), js.indexOf('function finishSignIn('));
  for (const field of ['sessionGen += 1', 'clearTimeout(autoJumpTimeout)', "payoutAddress: ''", 'payoutLocked: false', 'offers: []']) {
    assert.ok(reset.includes(field), field);
  }
  assert.match(js, /function finishSignIn\(wallet, payoutBound, walletName = '', isNewAccount = false\) \{\n\s*resetIdentity\(\);/);
  assert.match(js, /startedAt = null;\n\s*resetIdentity\(\);/);
});

test('a frozen account cannot withdraw by any path', async () => {
  const js = await read('console/views/earn.js');
  assert.match(js, /if \(canWithdraw\(state\.payouts\) && !sellerAccountStatus\(state\.earnings\)\.frozen\) await triggerWithdraw\(\);/);
  assert.match(js, /if \(state\.withdrawing \|\| sellerAccountStatus\(state\.earnings\)\.frozen\) return;/);
});

test('a revoked key during the key check ends the session', async () => {
  const js = await read('console/views/earn.js');
  const fn = js.slice(js.indexOf('async function runDiscover('), js.indexOf('async function runLiveCheckAndCreateOffers()'));
  assert.match(fn, /if \(isAuthErrorCode\(err\.code\)\) setAuthError\(err\.code, err\.message\);/);
});

test('simulated data and preview controls stay off production hosts', async () => {
  const js = await read('console/views/earn.js');
  assert.match(js, /const localPreviewAvailable = isPreviewHost\(\);/);
  assert.match(js, /if \(localPreviewAvailable && previewClick\(e\)\) return;/);
  assert.match(js, /function renderPreviewBar\(\) \{\n\s*if \(!localPreviewAvailable\) return '';/);
  assert.match(js, /previewMode: localPreviewAvailable && !hasSellerAuth\(\),/);
  for (const host of ['malibu.tech', 'www.malibu.tech', 'console.malibu.tech', 'malibu.vercel.app']) {
    assert.equal(isPreviewHostname(host), false, host);
  }
  // A signed-in seller back on step 1 sees Start earning, not another sign-in.
  assert.match(js, /\$\{state\.signedIn\n\s*\? '<div class="earn-actions"><button type="button" class="earn-btn" data-action="to-step-2">Start earning<\/button><\/div>'/);
});

test('an unknown hold is not shown as no hold', () => {
  assert.equal(sellerAccountStatus({ track: 'open', hold_window_hours: null }).holdHours, null);
  assert.equal(sellerAccountStatus({ track: 'open', hold_window_hours: '' }).holdHours, null);
  assert.equal(sellerAccountStatus({ track: 'partner', hold_window_hours: 0 }).holdHours, 0);
});

test('go-live, key check, withdraw and offer replies are dropped after the session ends', async () => {
  const js = await read('console/views/earn.js');
  const slice = (a, b) => js.slice(js.indexOf(a), js.indexOf(b));
  const live = slice('async function runLiveCheckAndCreateOffers()', '// --- First payout-wallet bind');
  assert.match(live, /const gen = sessionGen;/);
  assert.match(live, /isCurrent: \(\) => gen === sessionGen && !destroyed/);
  assert.ok(live.indexOf('if (stale) return;') > 0);
  assert.ok(live.indexOf('if (stale) return;') < live.indexOf('state.liveCheckState = \'failed\';'));
  assert.ok(live.indexOf('if (stale) return;') < live.indexOf('state.offers = created;'));
  const jump = slice('function goLiveSucceeded(count)', 'async function runDiscover(');
  assert.match(jump, /if \(destroyed \|\| gen !== sessionGen\) return;/);
  const disc = slice('async function runDiscover(', 'async function runLiveCheckAndCreateOffers()');
  assert.equal((disc.match(/gen !== sessionGen/g) || []).length, 3);
  const wd = slice('async function sendWithdraw()', 'function renderStep');
  assert.equal((wd.match(/if \(gen !== sessionGen \|\| destroyed\) return;/g) || []).length, 2);
  assert.match(js, /if \(destroyed \|\| gen !== sessionGen\) return;\n\s*if \(!result\.ok\) \{/);
});

// ---- Discount pricing and resale acknowledgements (SPEC-056 v0.4.8) ------

test('discountBounds reads 30-95% and 5-50% Gateways dynamically', async () => {
  const { discountBounds } = await import('../console/views/earn-helpers.mjs');
  assert.deepEqual(discountBounds({ seller_terms_version: '2026-12-16-v1', min_discount_percent: 30, max_discount_percent: 95, default_discount_percent: 50 }),
    { min: 30, max: 95, def: 50, newApi: true, termsVersion: '2026-12-16-v1' });
  // Today's Gateway (5-50%) continues to work cleanly before the backend deploys.
  assert.deepEqual(discountBounds({ seller_terms_version: 'v', min_discount_percent: 5, max_discount_percent: 50, default_discount_percent: 50 }),
    { min: 5, max: 50, def: 50, newApi: true, termsVersion: 'v' });
  // A default above the cap is pulled inside it.
  assert.equal(discountBounds({ seller_terms_version: 'v', min_discount_percent: 5, max_discount_percent: 20, default_discount_percent: 50 }).def, 20);
  // Older Gateway: no seller_terms_version, range from its multipliers.
  assert.deepEqual(discountBounds({ min_multiplier: 0.5, max_multiplier: 0.95, buyback_factor: 0.9 }), { min: 5, max: 50, def: 50, newApi: false, termsVersion: '' });
  // Nothing known (legacy fallback): 5..50.
  assert.deepEqual(discountBounds({}), { min: 5, max: 50, def: 50, newApi: false, termsVersion: '' });
  // New-API Gateway with missing min or max falls back uniformly to 5..50.
  assert.deepEqual(discountBounds({ seller_terms_version: 'v' }), { min: 5, max: 50, def: 50, newApi: true, termsVersion: 'v' });
  assert.deepEqual(discountBounds({ seller_terms_version: 'v', min_discount_percent: 30 }), { min: 30, max: 50, def: 50, newApi: true, termsVersion: 'v' });
  assert.deepEqual(discountBounds({ seller_terms_version: 'v', max_discount_percent: 95 }), { min: 5, max: 95, def: 50, newApi: true, termsVersion: 'v' });
  // Nonsense never widens past 5..95.
  assert.deepEqual(discountBounds({ seller_terms_version: 'v', min_discount_percent: 0, max_discount_percent: 99 }), { min: 5, max: 95, def: 50, newApi: true, termsVersion: 'v' });
  assert.equal(discountBounds({ min_multiplier: 0.05, max_multiplier: 0.7 }).max, 95);
});

test('clampDiscount keeps whole numbers inside the bounds', async () => {
  const { clampDiscount, discountBounds } = await import('../console/views/earn-helpers.mjs');
  const b = discountBounds({ seller_terms_version: 'v', min_discount_percent: 5, max_discount_percent: 80 });
  assert.equal(clampDiscount('37', b), 37);
  assert.equal(clampDiscount('12.6', b), 13);
  assert.equal(clampDiscount('2', b), 5);
  assert.equal(clampDiscount(95, b), 80);
  assert.equal(clampDiscount('', b), 50);
  assert.equal(clampDiscount('abc', b, 30), 30);
  assert.equal(clampDiscount(70, discountBounds({ min_multiplier: 0.5, max_multiplier: 0.95 })), 50);
});

test('payout at 5%, 50% and 80% discount is list x (1 - discount)', async () => {
  const { sellerRatesAtDiscount, discountFactor } = await import('../console/views/earn-helpers.mjs');
  const rate = { buyerInPerM: 1.85, buyerOutPerM: 9.25 };
  const at = (d) => sellerRatesAtDiscount(rate, d);
  assert.equal(discountFactor(5), 0.95);
  assert.equal(discountFactor(50), 0.5);
  assert.equal(discountFactor(80), 0.2);
  assert.ok(Math.abs(at(5).inPerM - 1.7575) < 1e-9 && Math.abs(at(5).outPerM - 8.7875) < 1e-9);
  assert.ok(Math.abs(at(50).inPerM - 0.925) < 1e-9 && Math.abs(at(50).outPerM - 4.625) < 1e-9);
  assert.ok(Math.abs(at(80).inPerM - 0.37) < 1e-9 && Math.abs(at(80).outPerM - 1.85) < 1e-9);
  assert.equal(sellerRatesAtDiscount(undefined, 50), null);
});

test('a v0.4.8 Gateway gets one bulk request with discounts and both acknowledgements', async () => {
  const { buildOfferRequests, discountBounds } = await import('../console/views/earn-helpers.mjs');
  const bounds = discountBounds({ seller_terms_version: 'v', min_discount_percent: 5, max_discount_percent: 80, default_discount_percent: 50 });
  const acks = { providerTerms: true, persistsState: true };
  const base = { provider_id: 'p', api_key: 'k', cap_daily_usd: 0 };
  assert.deepEqual(buildOfferRequests({ bounds, defaultDiscount: 50, modelDiscounts: new Map([['b', 80], ['c', 50]]), models: ['a', 'b', 'c'], acks, base }), [{
    provider_id: 'p', api_key: 'k', cap_daily_usd: 0, models: ['a', 'b', 'c'], discount_percent: 50, model_discounts: { b: 80 },
    ack_provider_terms: true, ack_persists_state: true,
  }]);
  // No overrides: no model_discounts field at all.
  assert.equal('model_discounts' in buildOfferRequests({ bounds, defaultDiscount: 30, models: ['a'], acks })[0], false);
  // Out-of-range overrides are clamped, never sent raw.
  assert.deepEqual(buildOfferRequests({ bounds, defaultDiscount: 50, modelDiscounts: { a: 99 }, models: ['a'], acks })[0].model_discounts, { a: 80 });
  // Without both acknowledgements nothing is sent.
  assert.deepEqual(buildOfferRequests({ bounds, defaultDiscount: 50, models: ['a'], acks: { providerTerms: true } }), []);
  assert.deepEqual(buildOfferRequests({ bounds, defaultDiscount: 50, models: [], acks }), []);
});

test('an older Gateway gets only legacy fields, one request per discount, capped at 50%', async () => {
  const { buildOfferRequests, discountBounds } = await import('../console/views/earn-helpers.mjs');
  const bounds = discountBounds({ min_multiplier: 0.5, max_multiplier: 0.95, buyback_factor: 0.9 });
  const reqs = buildOfferRequests({ bounds, defaultDiscount: 30, modelDiscounts: { b: 80, c: 5, d: 30 }, models: ['a', 'b', 'c', 'd'], acks: { providerTerms: true, persistsState: true }, base: { provider_id: 'p' } });
  assert.deepEqual(reqs, [
    { provider_id: 'p', models: ['a', 'd'], pricing_mode: 'cost_multiplier', cost_multiplier: 0.7 },
    { provider_id: 'p', models: ['c'], pricing_mode: 'cost_multiplier', cost_multiplier: 0.95 },
    { provider_id: 'p', models: ['b'], pricing_mode: 'cost_multiplier', cost_multiplier: 0.5 },
  ]);
  for (const r of reqs) {
    for (const k of ['ack_provider_terms', 'ack_persists_state', 'discount_percent', 'model_discounts']) assert.equal(k in r, false, k);
  }
});

test('repricing a live offer sends discount_percent or the legacy pair', async () => {
  const { offerActionRequest, discountBounds, offerDiscountPercent, performOfferAction } = await import('../console/views/earn-helpers.mjs');
  const fresh = discountBounds({ seller_terms_version: 'v', min_discount_percent: 5, max_discount_percent: 80 });
  const old = discountBounds({ min_multiplier: 0.5, max_multiplier: 0.95 });
  assert.deepEqual(offerActionRequest('reprice', 'off_1', { discount: 60, bounds: fresh }), { path: '/offers/off_1', method: 'PATCH', body: { discount_percent: 60 } });
  assert.deepEqual(offerActionRequest('reprice', 'off_1', { discount: 60, bounds: old }), { path: '/offers/off_1', method: 'PATCH', body: { pricing_mode: 'cost_multiplier', cost_multiplier: 0.5 } });
  assert.equal(offerDiscountPercent({ discount_percent: 35 }), 35);
  assert.equal(offerDiscountPercent({ cost_multiplier: 0.9 }), 10);
  assert.equal(offerDiscountPercent({}), null);
  // A retired offer cannot be repriced.
  const out = await performOfferAction({ fetchFn: () => { throw new Error('no call'); }, apiBase: '', headers: {}, action: 'reprice', offer: { id: 'o', status: 'system:chronic_failure' }, discount: 50, bounds: fresh });
  assert.equal(out.ok, false);
  let sent = null;
  const ok = await performOfferAction({ fetchFn: async (url, init) => { sent = { url, init }; return { ok: true, status: 200 }; }, apiBase: '/api', headers: {}, action: 'reprice', offer: { id: 'o', status: 'active' }, discount: 70, bounds: fresh });
  assert.equal(ok.ok, true);
  assert.deepEqual(JSON.parse(sent.init.body), { discount_percent: 70 });
});

test('Earn view requires both resale boxes, shows the notice and drops buyback mode', async () => {
  const js = await read('console/views/earn.js');
  assert.match(js, /data-input="ack-provider-terms"/);
  assert.match(js, /data-input="ack-persists-state"/);
  assert.match(js, /const blocked = locked \|\| atOfferLimit \|\| !acksGiven\(\);/);
  assert.match(js, /if \(!acksGiven\(\) \|\| state\.discoverState === 'checking'/);
  assert.match(js, /Only list keys your provider's terms allow you to resell\./);
  assert.match(js, /SELLER_TERMS_URL = '\/terms\/#selling-api-keys'/);
  assert.doesNotMatch(js, /data-pricing-mode|Fixed buyback|declarationChecked/);
  // The create path only builds requests through the gated helper.
  const live = js.slice(js.indexOf('async function runLiveCheckAndCreateOffers()'), js.indexOf('// --- First payout-wallet bind'));
  assert.match(live, /buildOfferRequests\(/);
  assert.doesNotMatch(live, /ack_provider_terms|ack_persists_state|model_discounts|pricing_mode|cost_multiplier/);
  assert.match(js, /data-model-discount=/);
  assert.match(js, /Buyer pays<br>in \/ out per 1M/);
  assert.match(js, /You are paid, USDC<br>in \/ out per 1M/);
  const terms = await read('terms/index.html');
  assert.match(terms, /<h3 id="selling-api-keys">/);
});

test('seller_terms_ack_required and invalid_pricing have plain copy and surface cleanly on offer create', async () => {
  const { createOffersInSequence, errorMessage } = await import('../console/views/earn-helpers.mjs');
  assert.match(errorMessage('seller_terms_ack_required'), /Tick both boxes/);
  assert.match(errorMessage('invalid_pricing'), /discount/);
  const res = await createOffersInSequence({
    fetchFn: async () => ({
      ok: false,
      status: 400,
      json: async () => ({ error: { code: 'invalid_pricing', message: 'discount out of range' } }),
    }),
    apiBase: '/api',
    headers: {},
    requests: [{ models: ['gpt-6.2-astra'], discount_percent: 95 }],
  });
  assert.deepEqual(res.created, []);
  assert.equal(res.failure?.code, 'invalid_pricing');
  assert.deepEqual(res.notListed, ['gpt-6.2-astra']);
});

test('a partial go-live names the models that were not listed', async () => {
  const { createOffersInSequence } = await import('../console/views/earn-helpers.mjs');
  const reply = (status, body) => ({ ok: status < 300, status, json: async () => body });
  const run = async (replies, requests, isCurrent) => {
    const sent = [];
    const out = await createOffersInSequence({
      fetchFn: async (url, init) => { sent.push({ url, body: JSON.parse(init.body) }); return replies[sent.length - 1]; },
      apiBase: '/api', headers: {}, requests, isCurrent,
    });
    return { out, sent };
  };
  const reqs = [{ models: ['a', 'd'], cost_multiplier: 0.7 }, { models: ['c'], cost_multiplier: 0.95 }, { models: ['b'], cost_multiplier: 0.5 }];

  // All succeed: three requests, nothing missing.
  let r = await run([reply(201, { offers: [{ model: 'a' }, { model: 'd' }] }), reply(201, { offers: [{ model: 'c' }] }), reply(201, { offers: [{ model: 'b' }] })], reqs);
  assert.equal(r.sent.length, 3);
  assert.equal(r.sent[0].url, '/api/offers/bulk');
  assert.deepEqual(r.out.created.map((o) => o.model), ['a', 'd', 'c', 'b']);
  assert.deepEqual(r.out.notListed, []);
  assert.equal(r.out.failure, null);

  // The second request fails: it stops, and c plus the unsent b are named.
  r = await run([reply(201, { offers: [{ model: 'a' }, { model: 'd' }] }), reply(422, { failures: [{ model: 'c', code: 'provider_probe_failed', message: 'x' }] })], reqs);
  assert.equal(r.sent.length, 2);
  assert.deepEqual(r.out.created.map((o) => o.model), ['a', 'd']);
  assert.deepEqual(r.out.notListed, ['c', 'b']);
  assert.equal(r.out.failure.code, 'provider_probe_failed');

  // A per-model failure inside a successful reply is named too.
  r = await run([reply(201, { offers: [{ model: 'a' }], failures: [{ model: 'd', code: 'model_not_available' }] }), reply(201, { offers: [{ model: 'c' }] }), reply(201, { offers: [{ model: 'b' }] })], reqs);
  assert.deepEqual(r.out.notListed, ['d']);
  assert.equal(r.out.failure, null);

  // The first request fails: nothing created, every model named, error code kept.
  r = await run([reply(401, { error: { code: 'invalid_token', message: 'no' } })], reqs);
  assert.equal(r.sent.length, 1);
  assert.deepEqual(r.out.created, []);
  assert.deepEqual(r.out.notListed, ['a', 'd', 'c', 'b']);
  assert.equal(r.out.failure.code, 'invalid_token');

  // A reply after the session ended is dropped.
  r = await run([reply(201, { offers: [{ model: 'a' }] })], reqs, () => false);
  assert.equal(r.out.stale, true);
  assert.deepEqual(r.out.created, []);

  // The success screen names them and says how to list them.
  const js = await read('console/views/earn.js');
  const step6 = js.slice(js.indexOf('function renderStep6()'), js.indexOf('function renderStep6()') + 1400);
  assert.match(step6, /data-not-listed/);
  assert.match(step6, /enter your key again/);
  const live = js.slice(js.indexOf('async function runLiveCheckAndCreateOffers()'), js.indexOf('// --- First payout-wallet bind'));
  assert.match(live, /createOffersInSequence\(/);
  assert.match(live, /isCurrent: \(\) => gen === sessionGen && !destroyed/);
});

test('an older Gateway is never sent a multiplier outside its advertised range', async () => {
  const { buildOfferRequests, discountBounds, discountPatchBody } = await import('../console/views/earn-helpers.mjs');
  const acks = { providerTerms: true, persistsState: true };
  const lows = [0.1, 0.2, 0.25, 0.333, 0.5, 0.505, 0.555, 0.6, 0.75, 0.9];
  const highs = [0.95, 0.949, 0.9, 0.851];
  for (const lo of lows) {
    for (const hi of highs) {
      if (hi < lo) continue;
      const bounds = discountBounds({ min_multiplier: lo, max_multiplier: hi });
      for (let d = 0; d <= 100; d++) {
        const reqs = buildOfferRequests({ bounds, defaultDiscount: d, modelDiscounts: { b: 100 - d }, models: ['a', 'b'], acks });
        for (const r of reqs) {
          assert.ok(r.cost_multiplier >= lo - 1e-12 && r.cost_multiplier <= hi + 1e-12, `lo=${lo} hi=${hi} d=${d} sent ${r.cost_multiplier}`);
        }
        const patch = discountPatchBody(d, bounds);
        assert.ok(patch.cost_multiplier >= lo - 1e-12 && patch.cost_multiplier <= hi + 1e-12, `patch lo=${lo} hi=${hi} d=${d}`);
      }
    }
  }
  // Fractional limits round inward.
  assert.equal(discountBounds({ min_multiplier: 0.555, max_multiplier: 0.95 }).max, 44);
  assert.equal(discountBounds({ min_multiplier: 0.5, max_multiplier: 0.949 }).min, 6);
});

test('saving an invalid live-offer discount shows an error and sends nothing', async () => {
  const js = await read('console/views/earn.js');
  const run = js.slice(js.indexOf('async function runOfferAction('), js.indexOf('function ensurePreviewOffers()'));
  const guard = run.indexOf("code: 'invalid_pricing'");
  assert.ok(guard > 0);
  assert.ok(guard < run.indexOf('performOfferAction('));
  assert.ok(guard < run.indexOf('if (state.previewMode)'));
});

// ---- Shared EVM wallet picker, timeout, named chip, and EVM shortcut -----

test('Earn never calls raw window.ethereum and routes RPCs to the selected EVM provider', async () => {
  const js = await read('console/views/earn.js');
  assert.doesNotMatch(js, /window\.ethereum/);
  assert.match(js, /import \{ discoverWalletProviders, readWalletAuthSession, utf8ToHex \} from '\.\.\/\.\.\/src\/wallet-auth\.mjs';/);
  assert.match(js, /filterEvmWallets\(res\)/);
  assert.match(js, /chosen\.provider\.request\(\{ method: 'eth_requestAccounts' \}\)/);
  assert.match(js, /requestEvmPersonalSign\(\{[\s\S]*?encodeHex: utf8ToHex/);
  const { utf8ToHex } = await import('../src/wallet-auth.mjs');
  const siweSample = 'malibu.tech wants you to sign in with your Ethereum account:\n0xd3acc7f287e4896096f71f59619f50e91465176c';
  const expectedHex = `0x${Buffer.from(siweSample, 'utf8').toString('hex')}`;
  assert.equal(utf8ToHex(siweSample), expectedHex);
  // Picking a wallet replaces selectedEvmProvider and switching wallets clears it.
  const syncFn = js.slice(js.indexOf('async function syncStep4Wallets()'), js.indexOf('// Before the lock:'));
  assert.doesNotMatch(syncFn, /setSelectedEvmProvider/);
  const pickFn = js.slice(js.indexOf('async function connectSelectedEvmWallet('), js.indexOf('// Challenge, wallet signature'));
  assert.ok(pickFn.indexOf('setSelectedEvmProvider(chosen.provider)') > 0);
  assert.ok(pickFn.indexOf('setSelectedEvmProvider(chosen.provider)') < pickFn.indexOf("method: 'eth_requestAccounts'"));
  const diffFn = js.slice(js.indexOf('async function useDifferentWallet()'), js.indexOf('function currentBindTicket()'));
  assert.match(diffFn, /bindAttempt \+= 1;/);
  assert.match(diffFn, /setSelectedEvmProvider\(null\);/);
  // Shortcut bind confirms active wallet account matches session address before fetching challenge.
  const bindFn = js.slice(js.indexOf('async function signAndBindWallet('), js.indexOf('async function triggerWithdraw()'));
  assert.ok(bindFn.indexOf('activeAccount.toLowerCase() !== addr.toLowerCase()') > 0);
  assert.ok(bindFn.indexOf('activeAccount.toLowerCase() !== addr.toLowerCase()') < bindFn.indexOf('/auth/challenge'));
});

test('filterEvmWallets excludes Solana and non-installed wallets', async () => {
  const { filterEvmWallets } = await import('../console/views/earn-helpers.mjs');
  const req = async () => [];
  const discovered = {
    detected: [
      { id: 'phantom-solana', name: 'Phantom', chain: 'solana', installed: true, provider: { connect: req } },
      { id: 'phantom-evm', name: 'Phantom EVM', chain: 'evm', installed: true, provider: { request: req } },
      { id: 'metamask', name: 'MetaMask', chain: 'evm', installed: true, provider: { request: req } },
      { id: 'rabby', name: 'Rabby', chain: 'evm', installed: false, provider: null },
    ],
    evm: [
      { id: 'phantom-evm', name: 'Phantom EVM', chain: 'evm', installed: true, provider: { request: req } },
      { id: 'metamask', name: 'MetaMask', chain: 'evm', installed: true, provider: { request: req } },
      { id: 'phantom-solana', name: 'Phantom', chain: 'solana', installed: true, provider: { request: req } },
    ],
  };
  const filtered = filterEvmWallets(discovered);
  assert.deepEqual(filtered.map((w) => w.id), ['phantom-evm', 'metamask']);
  assert.equal(filtered.some((w) => w.chain === 'solana'), false);
});

test('wallet RPC timeout defaults to 60s and formats the wallet name cleanly', async () => {
  const { WALLET_REQUEST_TIMEOUT_MS, walletTimeoutMessage, withWalletTimeout } = await import('../console/views/earn-helpers.mjs');
  assert.equal(WALLET_REQUEST_TIMEOUT_MS, 60_000);
  assert.equal(walletTimeoutMessage('Phantom EVM'), 'No response from Phantom EVM. Look for its window, or try again.');
  assert.equal(walletTimeoutMessage(''), 'No response from your wallet. Look for its window, or try again.');
  // Resolves normally before timeout.
  assert.equal(await withWalletTimeout(Promise.resolve('0xsig'), { walletName: 'MetaMask', timeoutMs: 50 }), '0xsig');
  // Rejects with wallet_timeout and exact message when hanging, even if the underlying promise resolves late.
  let resolveLate;
  const latePromise = new Promise((res) => { resolveLate = res; });
  await assert.rejects(
    withWalletTimeout(latePromise, { walletName: 'Phantom EVM', timeoutMs: 10 }),
    (err) => err?.code === 'wallet_timeout' && err?.message === 'No response from Phantom EVM. Look for its window, or try again.',
  );
  resolveLate('0xlate');
  // Both eth_requestAccounts and personal_sign in Earn are wrapped with withWalletTimeout,
  // and timeouts invalidate bindAttempt/signInAttempt so late resolutions cannot proceed.
  const js = await read('console/views/earn.js');
  const helpers = await read('console/views/earn-helpers.mjs');
  assert.ok((js.match(/withWalletTimeout\(/g) || []).length >= 3);
  assert.ok((helpers.match(/withWalletTimeout\(/g) || []).length >= 2);
  assert.match(js, /if \(err\?\.code === 'wallet_timeout'\) \{\n\s+bindAttempt \+= 1;\n\s+state\.bindStep = 'idle';\n\s+state\.walletError = walletTimeoutMessage\(walletName\);/);
});

test('wallet chip always names the wallet and marks unlocked wallets', async () => {
  const { formatWalletChipLabel } = await import('../console/views/earn-helpers.mjs');
  const addr = '0xd3ac00000000000000000000000000000000176c';
  assert.equal(formatWalletChipLabel({ walletName: 'Phantom', address: addr, locked: false }), 'Phantom · 0xd3ac…176c · not locked yet');
  assert.equal(formatWalletChipLabel({ walletName: 'Phantom EVM', address: addr, locked: true }), 'Phantom EVM · 0xd3ac…176c');
  assert.equal(formatWalletChipLabel({ walletName: '', address: addr, locked: false }), 'Base wallet · 0xd3ac…176c · not locked yet');
});

test('evmSignInShortcut activates only for EVM sign-in sessions, never GitHub or Solana', async () => {
  const { evmSignInShortcut } = await import('../console/views/earn-helpers.mjs');
  const addr = '0xd3ac00000000000000000000000000000000176c';
  const phantom = { id: 'phantom-evm', name: 'Phantom EVM', chain: 'evm', installed: true, provider: { request: async () => [addr] } };
  const metamask = { id: 'metamask', name: 'MetaMask', chain: 'evm', installed: true, provider: { request: async () => [addr] } };
  // EVM session matches its provider by walletId.
  const sc = evmSignInShortcut({ chain: 'evm', address: addr, walletId: 'phantom-evm', walletName: 'Phantom EVM' }, [phantom, metamask]);
  assert.equal(sc?.address, addr);
  assert.equal(sc?.walletName, 'Phantom EVM');
  assert.equal(sc?.matchedWallet, phantom);
  // Session without walletId falls back to walletName match; missing provider yields matchedWallet: null.
  const byName = evmSignInShortcut({ chain: 'evm', address: addr, walletId: '', walletName: 'MetaMask' }, [phantom, metamask]);
  assert.equal(byName?.matchedWallet, metamask);
  assert.equal(byName?.walletName, 'MetaMask');
  const missing = evmSignInShortcut({ chain: 'evm', address: addr, walletId: 'rabby', walletName: 'Rabby' }, [phantom]);
  assert.equal(missing?.matchedWallet, null);
  // Solana and GitHub (null) sessions return null and open the EVM picker.
  assert.equal(evmSignInShortcut({ chain: 'solana', address: 'So11111111111111111111111111111111111111112', walletId: 'phantom-solana', walletName: 'Phantom' }, [phantom]), null);
  assert.equal(evmSignInShortcut(null, [phantom]), null);
});

// ---- Step 1 marketing card & Step 3 pricing hint + 30-95% bounds ---------

test('Step 1 is a marketing card with no provider names or percentages and Start earning CTA', async () => {
  const js = await read('console/views/earn.js');
  const step1 = js.slice(js.indexOf('function renderStep1()'), js.indexOf('function renderStep2()'));
  assert.match(step1, /Turn unused API credits and quotas into USDC\./);
  assert.match(step1, /Connect a key from a supported provider, set your price and daily cap, and get paid in USDC on Base for every buyer request your key serves\./);
  assert.match(step1, /Bring your key\.<\/strong> Works with keys from leading AI labs and gateways\. We check yours when you add it\./);
  assert.match(step1, /You set the price\.<\/strong> Pick your discount\. The bigger the discount, the sooner your key gets traffic\./);
  assert.match(step1, /Get paid in USDC\.<\/strong> Withdraw from \$1\./);
  assert.match(step1, /Only list keys your provider's terms allow you to resell\./);
  assert.match(step1, />Seller terms<\/a>/);
  assert.match(step1, />Start earning<\/button>/);
  // No provider list box, no "HOW YOU ARE PAID" box, no percentages, no "all providers".
  assert.doesNotMatch(step1, /Supported providers|How you are paid|payoutMathLine|providerNamesLine|all providers|%|Continue/i);
  // Resale notice appears after the three points.
  assert.ok(step1.indexOf('Get paid in USDC.') < step1.indexOf('Only list keys'));
});

test('Step 3 shows the bigger-discount hint and handles 30-95% payouts accurately', async () => {
  const js = await read('console/views/earn.js');
  const step3 = js.slice(js.indexOf('function renderStep3()'), js.indexOf('function renderStep4()'));
  assert.match(step3, /A bigger discount puts your key first in line, as long as it's healthy and under its daily cap\./);
  // Dynamic helper text based on b.min and b.max, never hardcoded 5% / 95%.
  assert.doesNotMatch(step3, /Malibu keeps at least 5%/);
  assert.match(step3, /A \$\{b\.min\}% discount pays you \$\{100 - b\.min\}% of list\./);

  const { sellerRatesAtDiscount, discountFactor } = await import('../console/views/earn-helpers.mjs');
  const rate = { buyerInPerM: 10, buyerOutPerM: 20 };
  assert.equal(discountFactor(30), 0.7);
  assert.equal(discountFactor(95), 0.05);
  assert.ok(Math.abs(sellerRatesAtDiscount(rate, 30).inPerM - 7) < 1e-9);
  assert.ok(Math.abs(sellerRatesAtDiscount(rate, 30).outPerM - 14) < 1e-9);
  assert.ok(Math.abs(sellerRatesAtDiscount(rate, 95).inPerM - 0.5) < 1e-9);
  assert.ok(Math.abs(sellerRatesAtDiscount(rate, 95).outPerM - 1) < 1e-9);
});

test('every error code in console/views/EARN-SPEC.md has a dedicated ERROR_COPY entry', async () => {
  const spec = await read('console/views/EARN-SPEC.md');
  assert.doesNotMatch(spec, DASHES, 'EARN-SPEC.md must not contain em or en dashes');
  const tableStart = spec.indexOf('### Error-Code Parity Table');
  const tableEnd = spec.indexOf('## 4.', tableStart);
  assert.ok(tableStart > 0 && tableEnd > tableStart, 'Error-Code Parity Table section not found');
  const table = spec.slice(tableStart, tableEnd);
  const codes = [...table.matchAll(/^\|\s*`([a-z0-9_]+)`\s*\|/gm)].map((m) => m[1]);
  const codeSet = new Set(codes);
  assert.equal(codeSet.size, codes.length, 'duplicate error code in EARN-SPEC.md table');
  assert.ok(codes.length >= 50, `expected at least 50 error codes in spec table, got ${codes.length}`);
  for (const code of codes) {
    assert.ok(Object.prototype.hasOwnProperty.call(ERROR_COPY, code), `missing ERROR_COPY entry for ${code}`);
    assert.ok(ERROR_COPY[code].trim().length > 0, `empty ERROR_COPY entry for ${code}`);
    assert.doesNotMatch(ERROR_COPY[code], DASHES, `${code} copy has a dash`);
  }
  for (const key of Object.keys(ERROR_COPY)) {
    assert.ok(codeSet.has(key), `ERROR_COPY key ${key} missing from EARN-SPEC.md Error-Code Parity Table`);
  }
  // Explicitly verify credential_reported and seller_frozen have dedicated copy.
  assert.ok(codes.includes('credential_reported'));
  assert.ok(codes.includes('seller_frozen'));
  assert.doesNotMatch(ERROR_COPY.credential_reported, /stolen|import|deny/i, 'credential_reported must not reveal source');
  assert.match(ERROR_COPY.seller_frozen, /paused|review/i);
});

test('filterProviders filters by query, sorts verified first, and hides non-routable providers', async () => {
  const { filterProviders } = await import('../console/views/earn-helpers.mjs');
  const sample = [
    { id: 'anthropic', name: 'Anthropic', category: 'direct_lab', live_routing_supported: false, verified: false },
    { id: 'zai_coding', name: 'Z.ai Coding', category: 'direct_lab', live_routing_supported: true, verified: true, base_url: 'https://api.z.ai/api/coding/paas/v4' },
    { id: 'openai', name: 'OpenAI', category: 'direct_lab', live_routing_supported: true, verified: true, base_url: 'https://api.openai.com/v1' },
    { id: 'baseten', name: 'Baseten', category: 'cloud_aggregator', live_routing_supported: true, verified: false, base_url: 'https://inference.baseten.co/v1' },
    { id: 'groq', name: 'Groq', category: 'cloud_aggregator', live_routing_supported: true, verified: true, base_url: 'https://api.groq.com/openai/v1' },
    { id: 'akashml', name: 'AkashML', category: 'cloud_aggregator', live_routing_supported: true, verified: false, base_url: 'https://api.akashml.com/v1' },
  ];
  const all = filterProviders(sample, '');
  assert.deepEqual(all.direct.map((p) => p.id), ['openai', 'zai_coding']);
  assert.deepEqual(all.aggregators.map((p) => p.id), ['groq', 'akashml', 'baseten']);
  assert.equal(all.flat.some((p) => p.id === 'anthropic'), false);

  const byName = filterProviders(sample, 'baseten');
  assert.deepEqual(byName.flat.map((p) => p.id), ['baseten']);

  const byId = filterProviders(sample, 'zai_coding');
  assert.deepEqual(byId.flat.map((p) => p.id), ['zai_coding']);

  const none = filterProviders(sample, 'nonexistent-provider-xyz');
  assert.equal(none.flat.length, 0);
});

test('Step 2 renders a searchable provider combobox with Verified badge and preserves typed key', async () => {
  const js = await read('console/views/earn.js');
  const step2 = js.slice(js.indexOf('const VERIFIED_BADGE'), js.indexOf('function rateCells('));
  assert.match(step2, /role="combobox"/);
  assert.match(step2, /data-input="provider-search"/);
  assert.match(step2, /role="listbox"/);
  assert.match(step2, /tabindex="-1"/);
  assert.match(step2, /earn-badge-verified/);
  assert.doesNotMatch(step2, /<select id="earn-provider"/);
  const selectFn = js.slice(js.indexOf('function selectProviderOption('), js.indexOf('const onClick = async'));
  assert.match(selectFn, /#earn-api-key/);
});

test('marketBestDiscount clamps to bounds and handles missing models cleanly', async () => {
  const { marketBestDiscount, discountBounds } = await import('../console/views/earn-helpers.mjs');
  const b = discountBounds({ seller_terms_version: 'v', min_discount_percent: 5, max_discount_percent: 50 });
  const sum = {
    'openai/gpt-6.2-astra': { model_id: 'openai/gpt-6.2-astra', best_discount_percent: 35, competition_band: 'low' },
    'deepseek/deepseek-v4': { model_id: 'deepseek/deepseek-v4', best_discount_percent: 70, competition_band: 'active' },
  };
  assert.deepEqual(marketBestDiscount(sum, 'openai/gpt-6.2-astra', b), { bestDiscount: 35, band: 'low' });
  assert.deepEqual(marketBestDiscount(sum, 'OPENAI/GPT-6.2-ASTRA', b), { bestDiscount: 35, band: 'low' });
  assert.deepEqual(marketBestDiscount(sum, 'deepseek/deepseek-v4', b), { bestDiscount: 50, band: 'active' });
  assert.deepEqual(marketBestDiscount(sum, 'unknown/model', b), { bestDiscount: null, band: 'none' });
  assert.deepEqual(marketBestDiscount(null, 'openai/gpt-6.2-astra', b), { bestDiscount: null, band: 'none' });
});

test('formatDemandRow formats win rate, skip reasons, and tone without dashes', async () => {
  const { formatDemandRow } = await import('../console/views/earn-helpers.mjs');
  const good = formatDemandRow({ model: 'openai/gpt-6.2-astra', requests_won: 15, skipped_price: 5, win_rate_pct: 75 });
  assert.equal(good.winRateText, '75% win rate');
  assert.equal(good.detail, '15 won · 5 outbid');
  assert.equal(good.tone, 'good');

  const bad = formatDemandRow({ model: 'deepseek/deepseek-v4', requests_won: 0, skipped_backoff: 2, skipped_cap: 3, win_rate_pct: 0 });
  assert.equal(bad.winRateText, '0% win rate');
  assert.equal(bad.detail, '2 backed off · 3 hit cap');
  assert.equal(bad.tone, 'bad');

  const empty = formatDemandRow({ model: 'qwen/qwen3-32b' });
  assert.equal(empty.winRateText, 'No traffic');
  assert.equal(empty.detail, 'No traffic yet today');
  assert.equal(empty.tone, 'neutral');
});

test('Step 3 shows Match cheapest offer toggle + cheapest active hint and Step 7 shows Demand by model', async () => {
  const js = await read('console/views/earn.js');
  const step3 = js.slice(js.indexOf('function renderStep3()'), js.indexOf('function renderStep4()'));
  assert.match(step3, /data-input="match-best"/);
  assert.match(step3, /Match cheapest offer/);
  assert.match(step3, /Cheapest active:/);

  const step7 = js.slice(js.indexOf('function renderStep7()'), js.indexOf('function renderPreviewBanner()'));
  assert.match(step7, /Demand by model/);
  assert.match(step7, /demand_by_model/);
});

test('isWalletUserRejection detects EIP-1193, ethers, nested cause, and standard messages', async () => {
  const { isWalletUserRejection } = await import('../console/views/earn-helpers.mjs');
  assert.equal(isWalletUserRejection({ code: 4001 }), true);
  assert.equal(isWalletUserRejection({ cause: { code: 4001 } }), true);
  assert.equal(isWalletUserRejection({ code: 'ACTION_REJECTED' }), true);
  assert.equal(isWalletUserRejection({ message: 'User rejected the request.' }), true);
  assert.equal(isWalletUserRejection({ code: -32602, message: 'Invalid params' }), false);
  assert.equal(isWalletUserRejection(null), false);
});

test('formatWalletSignFailure sanitizes RPC code and reason without dashes or secrets', async () => {
  const { formatWalletSignFailure, ERROR_COPY } = await import('../console/views/earn-helpers.mjs');
  assert.equal(formatWalletSignFailure('Phantom EVM', null), ERROR_COPY.wallet_sign_failed);
  const formatted = formatWalletSignFailure('Phantom EVM', { code: -32602, message: 'Invalid \u2014 params\n\tfor personal_sign' });
  assert.match(formatted, /Phantom EVM returned code -32602: Invalid - params for personal_sign/);
  assert.doesNotMatch(formatted, /[\u2013\u2014]/);
});

test('requestEvmPersonalSign tries hex+checksummed first, falls back cleanly on RPC error, and never retries user rejections', async () => {
  const { requestEvmPersonalSign } = await import('../console/views/earn-helpers.mjs');
  const { utf8ToHex } = await import('../src/wallet-auth.mjs');

  const calls1 = [];
  const sig1 = await requestEvmPersonalSign({
    provider: {
      request: async ({ method, params }) => {
        if (method === 'eth_chainId') return '0x2105';
        calls1.push([method, ...params]);
        return '0xok1';
      },
    },
    message: 'hello',
    activeAddress: '0xd3acc7f287e4896096f71f59619f50e91465176c',
    challengeAddress: '0xD3aCC7f287E4896096f71F59619F50e91465176C',
    walletName: 'Phantom EVM',
    encodeHex: utf8ToHex,
  });
  assert.equal(sig1, '0xok1');
  assert.deepEqual(calls1, [['personal_sign', utf8ToHex('hello'), '0xD3aCC7f287E4896096f71F59619F50e91465176C']]);

  const calls2 = [];
  const sig2 = await requestEvmPersonalSign({
    provider: {
      request: async ({ method, params }) => {
        if (method === 'eth_chainId') return '0x2105';
        calls2.push(params);
        if (calls2.length < 3) {
          const e = new Error('Invalid params');
          e.code = -32602;
          throw e;
        }
        return '0xok3';
      },
    },
    message: 'hello',
    activeAddress: '0xd3acc7f287e4896096f71f59619f50e91465176c',
    challengeAddress: '0xD3aCC7f287E4896096f71F59619F50e91465176C',
    walletName: 'Phantom EVM',
    encodeHex: utf8ToHex,
  });
  assert.equal(sig2, '0xok3');
  assert.deepEqual(calls2, [
    [utf8ToHex('hello'), '0xD3aCC7f287E4896096f71F59619F50e91465176C'],
    [utf8ToHex('hello'), '0xd3acc7f287e4896096f71f59619f50e91465176c'],
    ['hello', '0xd3acc7f287e4896096f71f59619f50e91465176c'],
  ]);

  let rejectCalls = 0;
  await assert.rejects(
    requestEvmPersonalSign({
      provider: {
        request: async ({ method }) => {
          if (method === 'eth_chainId') return '0x2105';
          rejectCalls += 1;
          const e = new Error('User rejected the request.');
          e.code = 4001;
          throw e;
        },
      },
      message: 'hello',
      activeAddress: '0xd3acc7f287e4896096f71f59619f50e91465176c',
      challengeAddress: '0xD3aCC7f287E4896096f71F59619F50e91465176C',
      walletName: 'Phantom EVM',
      encodeHex: utf8ToHex,
    }),
    (e) => e?.code === 4001,
  );
  assert.equal(rejectCalls, 1);

  for (const errObj of [
    { code: -32603, message: 'Internal JSON-RPC error' },
    { code: -32002, message: 'Request of type wallet_sign already pending' },
    { message: 'User cancelled the signing prompt' },
  ]) {
    let calls = 0;
    await assert.rejects(
      requestEvmPersonalSign({
        provider: {
          request: async ({ method }) => {
            if (method === 'eth_chainId') return '0x2105';
            calls += 1;
            const e = new Error(errObj.message);
            if (errObj.code !== undefined) e.code = errObj.code;
            throw e;
          },
        },
        message: 'hello',
        activeAddress: '0xd3acc7f287e4896096f71f59619f50e91465176c',
        challengeAddress: '0xD3aCC7f287E4896096f71F59619F50e91465176C',
        walletName: 'Phantom EVM',
        encodeHex: utf8ToHex,
      }),
      (e) => e?.message === errObj.message,
    );
    assert.equal(calls, 1);
  }
});

test('requestEvmPersonalSign switches wallet to Base 0x2105 only when challenge specifies Base 8453', async () => {
  const { requestEvmPersonalSign } = await import('../console/views/earn-helpers.mjs');
  const { utf8ToHex, ensureEvmBaseChain } = await import('../src/wallet-auth.mjs');

  // Challenge with no chainId and no Chain ID: 8453 does NOT prompt to switch networks.
  let switchedWithoutChain = false;
  const sigNoChain = await requestEvmPersonalSign({
    provider: {
      request: async ({ method }) => {
        if (method === 'wallet_switchEthereumChain' || method === 'eth_chainId') switchedWithoutChain = true;
        return '0xsig_nochain';
      },
    },
    message: 'plain message without chain id',
    activeAddress: '0xd3acc7f287e4896096f71f59619f50e91465176c',
    walletName: 'Phantom EVM',
    encodeHex: utf8ToHex,
  });
  assert.equal(sigNoChain, '0xsig_nochain');
  assert.equal(switchedWithoutChain, false);

  // Empty or non-hex eth_chainId response does NOT trigger a spurious switch prompt.
  for (const weirdChain of ['', null, 'invalid']) {
    let switchedWeird = false;
    await ensureEvmBaseChain({
      request: async ({ method }) => {
        if (method === 'eth_chainId') return weirdChain;
        if (method === 'wallet_switchEthereumChain') switchedWeird = true;
        return null;
      },
    });
    assert.equal(switchedWeird, false);
  }

  // On Ethereum Mainnet (0x1) with Chain ID: 8453: switches to 0x2105 before personal_sign.
  const methods1 = [];
  const sig1 = await requestEvmPersonalSign({
    provider: {
      request: async ({ method, params }) => {
        methods1.push([method, params]);
        if (method === 'eth_chainId') return '0x1';
        if (method === 'wallet_switchEthereumChain') return null;
        if (method === 'personal_sign') return '0xsig_switched';
        throw new Error(`unexpected ${method}`);
      },
    },
    message: 'malibu.tech\nChain ID: 8453\nNonce: abc',
    activeAddress: '0xd3acc7f287e4896096f71f59619f50e91465176c',
    challengeAddress: '0xD3aCC7f287E4896096f71F59619F50e91465176C',
    walletName: 'Phantom EVM',
    encodeHex: utf8ToHex,
  });
  assert.equal(sig1, '0xsig_switched');
  assert.deepEqual(methods1.map((m) => m[0]), ['eth_chainId', 'wallet_switchEthereumChain', 'personal_sign']);
  assert.deepEqual(methods1[1][1], [{ chainId: '0x2105' }]);

  // 4902 unknown chain with explicit chainId: 8453: adds Base chain 0x2105, then signs.
  const methods2 = [];
  const sig2 = await requestEvmPersonalSign({
    provider: {
      request: async ({ method, params }) => {
        methods2.push([method, params]);
        if (method === 'eth_chainId') return '0x89';
        if (method === 'wallet_switchEthereumChain') {
          const e = new Error('Unrecognized chain ID');
          e.code = 4902;
          throw e;
        }
        if (method === 'wallet_addEthereumChain') return null;
        if (method === 'personal_sign') return '0xsig_added';
        throw new Error(`unexpected ${method}`);
      },
    },
    message: 'siwe',
    activeAddress: '0xd3acc7f287e4896096f71f59619f50e91465176c',
    challengeAddress: '0xD3aCC7f287E4896096f71F59619F50e91465176C',
    chainId: 8453,
    walletName: 'Phantom EVM',
    encodeHex: utf8ToHex,
  });
  assert.equal(sig2, '0xsig_added');
  assert.deepEqual(methods2.map((m) => m[0]), ['eth_chainId', 'wallet_switchEthereumChain', 'wallet_addEthereumChain', 'personal_sign']);

  // Unsupported -32601 on eth_chainId: proceeds to personal_sign without blocking.
  const sig3 = await requestEvmPersonalSign({
    provider: {
      request: async ({ method }) => {
        if (method === 'eth_chainId') {
          const e = new Error('Method not found');
          e.code = -32601;
          throw e;
        }
        return '0xsig_fallback';
      },
    },
    message: 'siwe',
    chainId: 8453,
    activeAddress: '0xd3acc7f287e4896096f71f59619f50e91465176c',
    walletName: 'Phantom EVM',
    encodeHex: utf8ToHex,
  });
  assert.equal(sig3, '0xsig_fallback');

  // Rejected chain switch (4001): stops before personal_sign.
  let signedAfterReject = false;
  await assert.rejects(
    requestEvmPersonalSign({
      provider: {
        request: async ({ method }) => {
          if (method === 'eth_chainId') return '0x1';
          if (method === 'wallet_switchEthereumChain') {
            const e = new Error('User rejected the request.');
            e.code = 4001;
            throw e;
          }
          signedAfterReject = true;
          return '0xnever';
        },
      },
      message: 'siwe',
      chainId: 8453,
      activeAddress: '0xd3acc7f287e4896096f71f59619f50e91465176c',
      walletName: 'Phantom EVM',
      encodeHex: utf8ToHex,
    }),
    (e) => e?.code === 4001,
  );
  assert.equal(signedAfterReject, false);
});

test('canConvertCredits enforces matured $0.01 minimum, freeze guard, and Console-only account rule', async () => {
  const { canConvertCredits, ERROR_COPY } = await import('../console/views/earn-helpers.mjs');
  assert.equal(canConvertCredits({ available_usdc: 0.01 }, { frozen: false, walletOnly: false }), true);
  assert.equal(canConvertCredits({ available_usdc: 0.009 }, { frozen: false, walletOnly: false }), false);
  assert.equal(canConvertCredits({ available_usdc: 5 }, { frozen: true, walletOnly: false }), false);
  assert.equal(canConvertCredits({ available_usdc: 5 }, { frozen: false, walletOnly: true }), false);
  for (const code of [
    'seller_credit_convert_requires_console_account',
    'seller_credit_convert_minimum_not_met',
    'seller_credit_convert_idempotency_conflict',
  ]) {
    assert.ok(ERROR_COPY[code], `missing ERROR_COPY for ${code}`);
    assert.doesNotMatch(ERROR_COPY[code], /[—–]/);
  }
});

test('Step 7 offers USDC on Base vs Malibu API credits payout destination choice', async () => {
  const js = await read('console/views/earn.js');
  const step7 = js.slice(js.indexOf('function renderStep7()'), js.indexOf('function renderPreviewBanner()'));
  assert.match(step7, /data-payout-dest="usdc"/);
  assert.match(step7, /data-payout-dest="credits"/);
  assert.match(step7, /USDC on Base/);
  assert.match(step7, /Malibu API credits/);
  assert.match(step7, /data-action="convert-credits"/);
  assert.match(js, /\/payouts\/convert-credits/);
});

test('sellerBindStartUrl supports both GitHub and Google OAuth providers', async () => {
  const { sellerBindStartUrl } = await import('../console/seller-bind.mjs');
  const gh = sellerBindStartUrl('https://api.malibu.tech', 'https://malibu.tech/console/auth/callback.html', '12345678-1234-1234-1234-1234567890ab');
  assert.match(gh, /^https:\/\/api\.malibu\.tech\/auth\/github\/start\?/);
  const gg = sellerBindStartUrl('https://api.malibu.tech', 'https://malibu.tech/console/auth/callback.html', '12345678-1234-1234-1234-1234567890ab', { provider: 'google' });
  assert.match(gg, /^https:\/\/api\.malibu\.tech\/auth\/google\/start\?/);
  assert.match(gg, /action=seller_bind/);
  const ggSame = sellerBindStartUrl('https://api.malibu.tech', 'https://malibu.tech/console/auth/callback.html', '12345678-1234-1234-1234-1234567890ab', { provider: 'google', sameTab: true });
  assert.match(ggSame, /sametab%3D1/);
});

test('Earn sign-in modal and Step 4 fresh sign-in offer Google alongside GitHub', async () => {
  const js = await read('console/views/earn.js');
  const modal = js.slice(js.indexOf('function renderSignInModal('), js.indexOf('function renderRemoveModal('));
  assert.match(modal, /data-action="signin-google"/);
  assert.match(modal, /data-action="signin-github"/);
  const step4 = js.slice(js.indexOf('function renderStep4()'), js.indexOf('function renderStep5()'));
  assert.match(step4, /data-action="bind-signin-google"/);
  assert.match(step4, /data-action="bind-signin"/);
});
