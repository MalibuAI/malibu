import { passReturnSearch, wirePassSignIn } from '../src/pass-signin.mjs';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  PASS_BONUS_MODELS,
  PASS_DISCLOSURES,
  PASS_ERROR_MESSAGES,
  PASS_PLANS,
  getPassTierById,
  normalizePassCatalog,
} from '../src/plans-data.mjs';
import {
  PASS_SETUP_PROMPT,
  passErrorMessage,
  passCheckoutDecision,
  passProgressMetrics,
  renderPassHomeCardHtml,
  renderPassLimitsPanelHtml,
  renderPassPanelHtml,
  renderPassFallbackHtml,
  renderPassSignedOutHtml,
  requestedPassId,
  wantsPassCheckout,
} from '../console/views/pass-panel.mjs';
import { renderPassSectionCardsHtml } from '../src/plans-page.mjs';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('PASS_PLANS match Round 1 specs and never use Wholesale Pass or Unlimited wording', () => {
  assert.equal(PASS_PLANS.length, 2);
  const std = getPassTierById('pass');
  const plus = getPassTierById('pass_plus');
  assert.equal(std.name, 'Malibu Pass');
  assert.equal(std.priceCents, 499);
  assert.equal(std.peakValueUsd, 125);
  assert.equal(std.unitsPerPeriod, 104_200_000);
  assert.equal(std.maxConcurrentSlots, 3);
  assert.equal(std.rpmLimit, 30);
  assert.equal(std.batchSeats, 20);

  assert.equal(plus.name, 'Malibu Pass Plus');
  assert.equal(plus.priceCents, 999);
  assert.equal(plus.peakValueUsd, 260);
  assert.equal(plus.unitsPerPeriod, 216_700_000);
  assert.equal(plus.maxConcurrentSlots, 4);
  assert.equal(plus.rpmLimit, 60);
  assert.equal(plus.batchSeats, 20);

  const combined = JSON.stringify({ PASS_PLANS, PASS_BONUS_MODELS, PASS_DISCLOSURES });
  assert.doesNotMatch(combined, /Wholesale Pass/i);
  assert.doesNotMatch(combined, /deepseek-v4\.1-flash-1214-free/i);
  assert.doesNotMatch(combined, /—/);
});

test('normalizePassCatalog gates buy vs waitlist vs hidden strictly from catalog flags', () => {
  assert.equal(normalizePassCatalog(null).visible, false);
  assert.equal(normalizePassCatalog({ pass: { sales_enabled: false, waitlist_enabled: false, tiers: [] } }).visible, false);

  const open = normalizePassCatalog({
    pass: {
      sales_enabled: true,
      waitlist_enabled: true,
      duration_days: 30,
      tiers: [
        { tier: 'pass', price_cents: 499, sales_enabled: true, waitlist_enabled: true, sold_out: false },
        { tier: 'pass_plus', price_cents: 999, sales_enabled: true, waitlist_enabled: true, sold_out: true },
      ],
    },
  });
  assert.equal(open.visible, true);
  assert.equal(open.tiers[0].ctaMode, 'buy');
  assert.equal(open.tiers[1].ctaMode, 'waitlist');

  const cardsHtml = renderPassSectionCardsHtml(open);
  assert.match(cardsHtml, /Get Malibu Pass/);
  assert.match(cardsHtml, /plan=pass&(amp;)?go=checkout/);
  assert.match(cardsHtml, /Round 1 · 20 seats/);
  assert.match(cardsHtml, /Join Round 2 waitlist/);
  assert.doesNotMatch(cardsHtml, /Get Malibu Pass Plus/);

  const soldNoWait = normalizePassCatalog({
    pass: {
      sales_enabled: true,
      waitlist_enabled: false,
      tiers: [
        { tier: 'pass', price_cents: 499, sales_enabled: true, waitlist_enabled: false, sold_out: true },
      ],
    },
  });
  assert.equal(soldNoWait.visible, false);
  assert.equal(soldNoWait.tiers[0].ctaMode, 'hidden');
});

test('console/api.js sends exact Pass API payload shapes and X-Malibu-Invite-Code header', async () => {
  const apiSrc = await read('console/api.js');
  assert.match(apiSrc, /callPassApi\('status', \{ method: 'GET'/);
  assert.match(apiSrc, /'X-Malibu-Invite-Code': cleanInvite/);
  assert.match(apiSrc, /invite_code: cleanInvite/);
  assert.match(apiSrc, /callPassApi\('payg-fallback',[\s\S]*?body: \{ enabled: Boolean\(enabled\) \}/);
  assert.match(apiSrc, /callPassApi\('cancel',[\s\S]*?body: \{\}/);
  assert.match(apiSrc, /callPassApi\('waitlist',[\s\S]*?body: \{[\s\S]*?tier:/);

  // Extract callPassApi + exported Pass helpers into an isolated ESM data URL
  // so the exact fetch URLs, headers, and JSON payloads execute in Node.
  const passBlock = apiSrc.slice(
    apiSrc.indexOf('async function callPassApi('),
    apiSrc.indexOf('export function joinPassWaitlist(') + apiSrc.slice(apiSrc.indexOf('export function joinPassWaitlist(')).indexOf('\n}') + 2,
  );
  const stub = `
    const BASE = '/api/mp';
    const authHeaders = () => ({ Authorization: 'Bearer test-key' });
    const readJSON = async (r) => r.json();
    const throwGatewayError = (r, j, msg) => { throw Object.assign(new Error(j?.error?.message || msg), { status: r.status, code: j?.error?.code }); };
    ${passBlock}
  `;
  const calls = [];
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    const api = await import(`data:text/javascript,${encodeURIComponent(stub)}`);
    await api.createPassCheckout({ tier: 'pass', inviteCode: 'INV-42' });
    await api.setPassPaygFallback(true);
    await api.setPassPaygFallback(false);
    await api.cancelPassSubscription();
    await api.joinPassWaitlist({ tier: 'pass_plus', email: 'dev@example.com' });

    assert.equal(calls[0].url, '/api/mp/v1/plans/pass/checkout');
    assert.equal(calls[0].init.headers['X-Malibu-Invite-Code'], 'INV-42');
    assert.deepEqual(JSON.parse(calls[0].init.body), { tier: 'pass', invite_code: 'INV-42' });

    assert.equal(calls[1].url, '/api/mp/v1/plans/pass/payg-fallback');
    assert.deepEqual(JSON.parse(calls[1].init.body), { enabled: true });
    assert.deepEqual(JSON.parse(calls[2].init.body), { enabled: false });

    assert.equal(calls[3].url, '/api/mp/v1/plans/pass/cancel');
    assert.deepEqual(JSON.parse(calls[3].init.body), {});

    assert.equal(calls[4].url, '/api/mp/v1/plans/pass/waitlist');
    assert.deepEqual(JSON.parse(calls[4].init.body), { tier: 'pass_plus', email: 'dev@example.com' });
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('passErrorMessage maps all required Pass backend error codes', () => {
  for (const code of [
    'pass_reputation_required',
    'pass_sold_out',
    'pass_slow_lane_paced',
    'pass_capacity_unavailable',
    'pass_rpm_exceeded',
    'pass_invite_invalid',
  ]) {
    assert.equal(passErrorMessage({ code }), PASS_ERROR_MESSAGES[code]);
    assert.equal(passErrorMessage(code), PASS_ERROR_MESSAGES[code]);
  }
  assert.match(passErrorMessage('pass_reputation_required'), /180 days/);
  assert.match(passErrorMessage('pass_reputation_required'), /\$5/);
  assert.match(passErrorMessage('pass_reputation_required'), /14 days/);
  assert.match(passErrorMessage('pass_reputation_required'), /invite code/);
});

test('passProgressMetrics and renderPassPanelHtml cover active, ramp, nudge, sold-out waitlist, and eligibility states', () => {
  const month = { units_per_period: 104_200_000, day1_active: true, day1_units_cap: 20_840_000, rolling_24h_units_cap: 20_840_000 };
  const below = passProgressMetrics({ ...month, period_units: 5_000_000, day1_units: 5_000_000, rolling_24h_units: 5_000_000 });
  assert.equal(below.showUnlimitedNudge, false);
  assert.equal(below.dailyShare, 20);

  const dailyHigh = passProgressMetrics({ ...month, period_units: 17_000_000, day1_units: 17_000_000, rolling_24h_units: 17_000_000 });
  assert.equal(dailyHigh.showUnlimitedNudge, true);
  assert.equal(dailyHigh.nudgeReason, 'daily');

  const tighterFirstDay = passProgressMetrics({ ...month, day1_units: 9_000_000, day1_units_cap: 10_420_000, rolling_24h_units: 9_000_000 });
  assert.equal(tighterFirstDay.dailyCap, 10_420_000);
  assert.equal(tighterFirstDay.dailyShare, 10);

  const monthlyHigh = passProgressMetrics({
    period_units: 75_000_000,
    units_per_period: 104_200_000,
    day1_active: false,
  });
  assert.equal(monthlyHigh.showUnlimitedNudge, true);
  assert.equal(monthlyHigh.nudgeReason, 'monthly');

  const activeHtml = renderPassPanelHtml({
    status: {
      active: true,
      tier: 'pass',
      status: 'active',
      period_end_utc: '2027-01-30T00:00:00Z',
      cancel_at_period_end: false,
      payg_fallback: false,
      max_concurrent_slots: 3,
      rpm_limit: 30,
      period_units: 75_000_000,
      units_per_period: 104_200_000,
      day1_active: true,
      day1_units: 9_000_000,
      day1_units_cap: 20_840_000,
      rolling_1h_units: 1_000_000,
      rolling_1h_units_cap: 0,
      rolling_24h_units: 9_000_000,
      rolling_24h_units_cap: 20_840_000,
      rolling_7d_units: 40_000_000,
      rolling_7d_units_cap: 0,
    },
  });
  assert.match(activeHtml, /data-pass-unlimited-nudge/);
  assert.match(activeHtml, /data-pass-payg-toggle/);
  assert.match(activeHtml, /data-pass-cancel/);
  assert.match(activeHtml, /Last 24 hours/);
  assert.match(activeHtml, /up to 20% of your month/);
  assert.match(activeHtml, /past your daily limit/);
  assert.doesNotMatch(activeHtml, /Day-1|10%|Last hour|Last 7 days/, 'limits that are off are not shown');

  const repHtml = renderPassPanelHtml({
    catalog: {
      pass: {
        sales_enabled: true,
        waitlist_enabled: true,
        tiers: [{ tier: 'pass', price_cents: 499, sales_enabled: true, waitlist_enabled: true, sold_out: false }],
      },
    },
    status: { active: false },
    errorCode: 'pass_reputation_required',
    error: passErrorMessage('pass_reputation_required'),
  });
  assert.match(repHtml, /data-pass-invite-input/);
  assert.match(repHtml, /X-Malibu-Invite-Code/);
  assert.match(repHtml, /Not eligible yet/);
  assert.doesNotMatch(repHtml, /data-pass-waitlist-form/);

  const soldOutHtml = renderPassPanelHtml({
    catalog: {
      pass: {
        sales_enabled: true,
        waitlist_enabled: true,
        tiers: [{ tier: 'pass', price_cents: 499, sales_enabled: true, waitlist_enabled: true, sold_out: true }],
      },
    },
    status: { active: false },
  });
  assert.match(soldOutHtml, /data-pass-waitlist-form/);
  assert.doesNotMatch(soldOutHtml, /data-pass-checkout=/);

  const hiddenHtml = renderPassPanelHtml({
    catalog: { pass: { sales_enabled: false, waitlist_enabled: false, tiers: [] } },
    status: { active: false },
  });
  assert.equal(hiddenHtml, '');
});

test('terms/index.html Section 07 includes Malibu Pass & Pass Plus clauses with clean prose', async () => {
  const terms = await read('terms/index.html');
  const section07 = terms.split('<h2 id="plans">')[1]?.split('<h2><span class="n">08</span>')[0] || '';
  assert.match(section07, /id="pass">Malibu Pass and Pass Plus<\/h3>/);
  assert.match(section07, /Fair use \(interactive coding only\)/);
  assert.match(section07, /Nonstop unattended use means running agents or scripts through most of the day and night, on more than one day, without a person taking part\./);
  assert.equal(terms.split('started from January 1, 2027 (UTC), and to earlier ones from January 30, 2027').length - 1, 2);
  assert.match(section07, /Hard monthly cap and no rollover/);
  assert.match(section07, /Opt-in PAYG overflow/);
  assert.match(section07, /monthly cap or the 24-hour limit below/);
  assert.match(section07, /Slow-lane pacing/);
  assert.match(section07, /up to 20% of your monthly limit in any 24 hours, including the first 24 hours\./);
  assert.match(section07, /we cannot accept your card, we cancel the Pass and refund that payment in full\./);
  assert.doesNotMatch(section07, /1-hour, 24-hour, and 7-day/);
  assert.doesNotMatch(section07, /Unilateral non-renewal/);
  assert.match(section07, /We may decide not to renew any subscription, for any reason\. We will email you before the renewal date\./);
  assert.match(section07, /we may end your subscription immediately and without a refund, except where the law requires one\./);
  assert.match(section07, /unless it ends earlier under these Terms, and you will not be charged for that plan again\./);
  assert.match(terms, /end any subscription the payment was for/);
  assert.equal(terms.split('started from December 31, 2026 (UTC), and to earlier ones from January 30, 2027').length - 1, 2);
  const passBlock = section07.split('id="pass"')[1] || '';
  assert.doesNotMatch(passBlock, /Wholesale Pass|&mdash;|—/);
});

test('a Pass link shows signed-out visitors the Pass, not deposits', async () => {
  const cat = (x = {}, on = true) => ({ pass: { sales_enabled: on, waitlist_enabled: x.wait === true, tiers: [{ tier: 'pass_plus', price_cents: 999, sold_out: x.sold === true }] } });
  assert.equal(requestedPassId('pass_plus'), 'pass_plus');
  assert.equal(requestedPassId('builder'), '');
  const out = (catalog, failed) => renderPassSignedOutHtml('pass_plus', { catalog, failed });
  const buy = out(cat());
  assert.match(buy, /Get Malibu Pass Plus/);
  assert.match(buy, /\$9\.99 a month\. Renews until you cancel/);
  assert.match(buy, /data-pass-github>[\s\S]*Continue with GitHub/);
  assert.match(buy, /data-account>Already a customer\? Sign in another way/);
  assert.match(buy, /href="\/privacy\/"[\s\S]*href="\/terms\/"[\s\S]*operator-readable/);
  assert.doesNotMatch(buy, /data-prepaid/);
  assert.match(out(cat({ sold: true, wait: true })), /Join the Malibu Pass Plus waitlist/);
  assert.match(out(cat({}, false)), /not on sale right now[\s\S]*Unlimited is open below/);

  // Until the catalog is known, the page does not say the Pass can be bought.
  assert.match(out(null), /Checking seats/);
  assert.match(out(null, true), /could not check the seats/);
  assert.match(out({ unavailable: true }), /could not check the seats/);
  for (const html of [out(null), out(null, true), out(cat({}, false))]) assert.doesNotMatch(html, /Continue with GitHub|a month/);

  // One Pass sold out: point to the other one.
  const mixed = cat({ sold: true });
  mixed.pass.tiers.push({ tier: 'pass', price_cents: 499 });
  assert.match(out(mixed), /plan=pass">Malibu Pass<\/a> is on sale for \$4\.99 a month/);
});

test('a signed-in Pass link never tells a buyer or holder that the Pass is not on sale', async () => {
  const catalog = { pass: { sales_enabled: false, waitlist_enabled: false, tiers: [] } };
  const show = (x) => renderPassFallbackHtml('pass', { catalog, ...x });
  assert.match(show({ status: { active: false } }), /not on sale right now/);
  const paid = show({ status: { active: false }, notice: 'Checkout complete. Refreshing your Malibu Pass status…' });
  assert.match(paid, /Checkout complete/);
  assert.doesNotMatch(paid, /not on sale/);
  const noSeats = show({ status: { active: false }, catalog: null });
  assert.match(noSeats, /could not check the seats[\s\S]*Adding credits does not buy a Pass/);
  assert.doesNotMatch(noSeats, /not on sale/);
  for (const x of [{}, { status: { unavailable: true, active: false } }]) {
    assert.match(show(x), /could not load your Malibu Pass/);
    assert.doesNotMatch(show(x), /not on sale/);
  }
  const src = await read('console/views/balance.js');
  assert.match(src, /renderPassFallbackHtml\(urlPassId, \{ catalog: lastPlanCatalog, \.\.\.passState \}\)/);
  assert.match(src, /root\.innerHTML = `\$\{urlPassId \? passSlotHtml : ''\}/);
});

test('a new Pass shows how to set up an agent until it is first used', async () => {
  const show = (units) => renderPassPanelHtml({ status: { active: true, tier: 'pass', period_units: units, units_per_period: 104_200_000 } });
  assert.match(show(0), /data-pass-setup>/);
  assert.match(show(0), /data-pass-copy-setup/);
  assert.match(show(0), /href="\/console\/keys\/"/);
  assert.ok(show(0).includes(PASS_SETUP_PROMPT));
  assert.doesNotMatch(show(1_000), /data-pass-setup/);
  assert.ok((await read('passes/index.html')).includes(`<code id="p">${PASS_SETUP_PROMPT}</code>`), 'same prompt as /passes/');
});

test('a buy link opens the card page only for a signed-in account that can buy', () => {
  assert.equal(wantsPassCheckout('pass', '?plan=pass&go=checkout'), true);
  assert.equal(wantsPassCheckout('pass', '?plan=pass'), false);
  assert.equal(wantsPassCheckout('', '?plan=unlimited&go=checkout'), false);
  assert.equal(wantsPassCheckout('pass', '?plan=pass&go=checkout&checkout=cancel'), false, 'never after coming back from Stripe');

  const catalog = (x = {}) => ({ pass: { sales_enabled: true, waitlist_enabled: true, tiers: [{ tier: 'pass', price_cents: 499, ...x }] } });
  const status = { active: false };
  const unlimitedActive = false;
  assert.equal(passCheckoutDecision('pass', { catalog: catalog(), status, unlimitedActive }), 'start');
  assert.equal(passCheckoutDecision('pass', { catalog: catalog({ sold_out: true }), status, unlimitedActive }), 'skip');
  assert.equal(passCheckoutDecision('pass_plus', { catalog: catalog(), status, unlimitedActive }), 'skip');
  assert.equal(passCheckoutDecision('pass', { catalog: catalog(), status: { active: true }, unlimitedActive }), 'skip');
  assert.equal(passCheckoutDecision('pass', { catalog: null, status, unlimitedActive }), 'unknown');
  assert.equal(passCheckoutDecision('pass', { catalog: catalog(), status: null, unlimitedActive }), 'unknown');
  assert.equal(passCheckoutDecision('pass', { catalog: catalog(), status, unlimitedActive: true }), 'skip');
  assert.equal(passCheckoutDecision('pass', { catalog: catalog(), status }), 'unknown', 'the plan did not load');
  assert.match(renderPassPanelHtml({ catalog: catalog(), status, unlimitedActive: true }), /You already have Unlimited/);
  assert.doesNotMatch(renderPassPanelHtml({ catalog: catalog(), status, unlimitedActive }), /You already have Unlimited/);
});

test('a Pass that Malibu does not renew explains it and is not offered again', () => {
  const status = { active: true, tier: 'pass', status: 'active', period_end_utc: '2027-01-30T00:00:00Z', cancel_at_period_end: true };
  assert.doesNotMatch(renderPassPanelHtml({ status }), /data-pass-not-renewed/);
  assert.match(renderPassPanelHtml({ status: { ...status, renewal_locked: true } }), /Malibu does not renew this plan\. It works until /);
  const catalog = { pass: { sales_enabled: true, tiers: [{ tier: 'pass', price_cents: 499, sales_enabled: true, sold_out: false }] } };
  assert.match(renderPassPanelHtml({ catalog, status: { active: false } }), /data-pass-checkout=/);
  assert.equal(renderPassPanelHtml({ catalog, status: { active: false, renewal_locked: true } }), '');
  assert.equal(renderPassPanelHtml({ catalog, status: { active: false, subscriptions_unavailable: true } }), '');
  // A buy link says why, and never opens the card page.
  for (const blocked of [{ active: false, renewal_locked: true }, { active: false, subscriptions_unavailable: true }]) {
    assert.equal(passCheckoutDecision('pass', { catalog, status: blocked, unlimitedActive: false }), 'skip');
    const html = renderPassFallbackHtml('pass', { catalog, status: blocked });
    assert.match(html, /not available for this account/);
    assert.doesNotMatch(html, /not on sale/);
  }
  // Near the cap, Unlimited is suggested only to an account that can have it.
  const nearCap = { ...status, period_units: 90, units_per_period: 100 };
  assert.match(renderPassPanelHtml({ status: nearCap }), /data-pass-unlimited-nudge/);
  assert.doesNotMatch(renderPassPanelHtml({ status: { ...nearCap, subscriptions_unavailable: true } }), /data-pass-unlimited-nudge/);
  assert.doesNotMatch(renderPassPanelHtml({ status: nearCap, unlimitedUnavailable: true }), /data-pass-unlimited-nudge/);
});

test('a signed-out click on a Pass buy link opens the GitHub pop-up and comes back to the same Pass', async () => {
  const prev = { document: globalThis.document, window: globalThis.window, localStorage: Object.getOwnPropertyDescriptor(globalThis, 'localStorage') };
  let key = '';
  let onClick;
  const opened = [];
  const other = {};
  globalThis.window = { location: { href: 'https://malibu.tech/passes/' } };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: () => key } });
  globalThis.document = {
    addEventListener: (_type, fn) => { onClick = fn; },
    body: { appendChild: (node) => opened.push(node) },
    createElement: () => ({
      setAttribute() {}, addEventListener() {}, showModal() { this.open = true; },
      querySelector: (sel) => (sel === '[data-pass-other]' ? other : { addEventListener() {} }),
    }),
  };
  try {
    wirePassSignIn();
    const click = (href, extra = {}) => {
      const e = { target: { closest: () => ({ href: `https://malibu.tech${href}` }) }, prevented: false, preventDefault() { this.prevented = true; }, ...extra };
      onClick(e);
      return e.prevented;
    };
    const buy = '/console/balance/?plan=pass_plus&go=checkout&ref=friend';
    assert.equal(click(buy), true);
    assert.equal(opened.length, 1);
    assert.equal(opened[0].open, true);
    assert.match(opened[0].innerHTML, /Get Malibu Pass Plus[\s\S]*Continue with GitHub/);
    assert.equal(other.href, `${buy}&signin=1`);
    assert.equal(passReturnSearch('?plan=pass_plus&go=checkout&ref=friend'), '?plan=pass_plus&go=checkout&ref=friend&view=balance');

    // Everything else goes where the link says.
    assert.equal(click('/console/balance/?plan=pass&waitlist=1'), false);
    assert.equal(click('/console/balance/?plan=unlimited&go=checkout'), false);
    assert.equal(click(buy, { metaKey: true }), false);
    key = 'mp_test';
    assert.equal(click(buy), false, 'signed in: straight to checkout');
    assert.equal(opened.length, 1);
  } finally {
    globalThis.document = prev.document;
    globalThis.window = prev.window;
    if (prev.localStorage) Object.defineProperty(globalThis, 'localStorage', prev.localStorage);
    else delete globalThis.localStorage;
  }
});

test('Pass usage UX renders Unlimited-style KPI grid, % left meters, Peak $ equivalent, disclosure, and Home/Limits cards', async () => {
  const status = {
    active: true,
    tier: 'pass',
    status: 'active',
    period_end_utc: '2027-01-30T00:00:00Z',
    cancel_at_period_end: false,
    payg_fallback: false,
    max_concurrent_slots: 3,
    rpm_limit: 30,
    period_units: 12_504_000,
    units_per_period: 104_200_000,
    requests: 42,
    day1_active: true,
    day1_units: 2_084_000,
    day1_units_cap: 10_420_000,
    rolling_24h_units: 2_084_000,
    rolling_24h_units_cap: 20_840_000,
  };

  const m = passProgressMetrics(status);
  assert.equal(m.periodPct, 12);
  assert.equal(m.periodPctLeft, 88);
  assert.equal(m.periodRemaining, 91_696_000);
  assert.equal(m.dailyCap, 10_420_000, 'tighter active day1 cap replaces rolling 24h cap');
  assert.equal(m.dailyPct, 20);
  assert.equal(m.dailyPctLeft, 80);
  assert.equal(m.dailyRemaining, 8_336_000);
  assert.equal(Math.round(m.peakUsedUsd), 15);
  assert.equal(Math.round(m.peakRemainingUsd), 110);
  assert.equal(m.requests, 42);

  const panelHtml = renderPassPanelHtml({ status });
  assert.match(panelHtml, /data-pass-kpi-grid/);
  assert.match(panelHtml, /class="unl-sub-rows pass-kpi-grid"/);
  assert.match(panelHtml, /Monthly remaining/);
  assert.match(panelHtml, /91\.7M units \(88%\)/);
  assert.match(panelHtml, /~\$110 of \$125 Peak value left/);
  assert.match(panelHtml, /Used this period/);
  assert.match(panelHtml, /42 req · ~\$15 Peak value used/);
  assert.match(panelHtml, /Last 24 hours left/);
  assert.match(panelHtml, /8\.3M units \(80%\)/);
  assert.match(panelHtml, /88% left/);
  assert.match(panelHtml, /80% left/);
  assert.match(panelHtml, /class="unl-lane pass-lane"/);
  assert.match(panelHtml, /<details class="unl-lane-details" data-pass-usage-details>/);
  assert.match(panelHtml, /How usage is counted/);
  assert.match(panelHtml, /0\.25x/);
  assert.match(panelHtml, /0\.005x/);
  assert.doesNotMatch(panelHtml, /—|–/);

  // Home card and Limits panel return '' when Pass is inactive.
  assert.equal(renderPassHomeCardHtml({ active: false }), '');
  assert.equal(renderPassLimitsPanelHtml({ active: false }), '');

  const homeHtml = renderPassHomeCardHtml(status);
  assert.match(homeHtml, /data-pass-home-card/);
  assert.match(homeHtml, /Malibu Pass \(\$4\.99\/mo\)/);
  assert.match(homeHtml, /88% left/);
  assert.match(homeHtml, /80% left/);
  assert.match(homeHtml, /~\$110 of \$125 Peak value/);
  assert.match(homeHtml, /42/);
  assert.match(homeHtml, /Jan 30, 2027 UTC/);
  assert.match(homeHtml, /href="\/console\/balance\/\?plan=pass"[^>]*>Manage Pass →<\/a>/);
  assert.doesNotMatch(homeHtml, /—|–/);

  const limitsHtml = renderPassLimitsPanelHtml({ ...status, tier: 'pass_plus', units_per_period: 216_700_000, period_units: 0, requests: 0 });
  assert.match(limitsHtml, /data-pass-limits-panel/);
  assert.match(limitsHtml, /Malibu Pass Plus \(\$9\.99\/mo\)/);
  assert.match(limitsHtml, /\$260 of \$260 Peak value remaining/);
  assert.match(limitsHtml, /100% left/);
  assert.match(limitsHtml, /How usage is counted/);
  assert.doesNotMatch(limitsHtml, /—|–/);

  // Active Pass relocates to top slot on Billing without shifting Add Balance for non-Pass PAYG users.
  const balanceSrc = await read('console/views/balance.js');
  assert.match(balanceSrc, /data-pass-panel-top-slot/);
  assert.match(balanceSrc, /const placeAtTop = !urlPassId && passState\.status\?\.active === true && Boolean\(passPanelTopSlot\);/);
  assert.match(balanceSrc, /wirePassSlot\(passPanelSlot\);\s*wirePassSlot\(passPanelTopSlot\);/);
  assert.match(balanceSrc, /passActive: passState\.status\?\.active === true/);
});
