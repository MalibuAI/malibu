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
  passErrorMessage,
  passProgressMetrics,
  renderPassPanelHtml,
} from '../console/views/pass-panel.mjs';
import { renderPassSectionCardsHtml } from '../src/plans-page.mjs';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('PASS_PLANS match Batch 1 specs and never use Wholesale Pass or Unlimited wording', () => {
  assert.equal(PASS_PLANS.length, 2);
  const std = getPassTierById('pass');
  const plus = getPassTierById('pass_plus');
  assert.equal(std.name, 'Malibu Pass');
  assert.equal(std.priceCents, 499);
  assert.equal(std.peakValueUsd, 125);
  assert.equal(std.unitsPerPeriod, 104_200_000);
  assert.equal(std.maxConcurrentSlots, 2);
  assert.equal(std.rpmLimit, 30);
  assert.equal(std.batchSeats, 20);

  assert.equal(plus.name, 'Malibu Pass Plus');
  assert.equal(plus.priceCents, 999);
  assert.equal(plus.peakValueUsd, 260);
  assert.equal(plus.unitsPerPeriod, 216_700_000);
  assert.equal(plus.maxConcurrentSlots, 3);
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
  assert.match(cardsHtml, /Join Batch 2 waitlist/);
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
  const below = passProgressMetrics({
    period_units: 50_000_000,
    units_per_period: 104_200_000,
    day1_active: true,
    day1_units: 2_000_000,
    day1_units_cap: 10_420_000,
  });
  assert.equal(below.showUnlimitedNudge, false);

  const day1High = passProgressMetrics({
    period_units: 9_000_000,
    units_per_period: 104_200_000,
    day1_active: true,
    day1_units: 9_000_000,
    day1_units_cap: 10_420_000,
  });
  assert.equal(day1High.showUnlimitedNudge, true);
  assert.equal(day1High.nudgeReason, 'day1');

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
      max_concurrent_slots: 2,
      rpm_limit: 30,
      period_units: 75_000_000,
      units_per_period: 104_200_000,
      day1_active: true,
      day1_units: 9_000_000,
      day1_units_cap: 10_420_000,
      rolling_1h_units: 1_000_000,
      rolling_1h_units_cap: 5_000_000,
      rolling_24h_units: 9_000_000,
      rolling_24h_units_cap: 20_000_000,
      rolling_7d_units: 40_000_000,
      rolling_7d_units_cap: 60_000_000,
    },
  });
  assert.match(activeHtml, /data-pass-unlimited-nudge/);
  assert.match(activeHtml, /data-pass-payg-toggle/);
  assert.match(activeHtml, /data-pass-cancel/);
  assert.match(activeHtml, /Day-1 ramp/);
  assert.match(activeHtml, /Rolling 1h/);
  assert.match(activeHtml, /Rolling 24h/);
  assert.match(activeHtml, /Rolling 7d/);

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
  assert.match(repHtml, /Eligibility required for Batch 1/);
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
  assert.match(section07, /Hard monthly cap and no rollover/);
  assert.match(section07, /Opt-in PAYG overflow/);
  assert.match(section07, /Slow-lane pacing/);
  assert.doesNotMatch(section07, /Unilateral non-renewal/);
  assert.match(section07, /We may decide not to renew any subscription, for any reason\. We will email you before the renewal date\./);
  assert.match(section07, /we may end your subscription immediately and without a refund, except where the law requires one\./);
  assert.match(section07, /unless it ends earlier under these Terms, and you will not be charged for that plan again\./);
  assert.match(terms, /end any subscription the payment was for/);
  assert.equal(terms.split('started from December 31, 2026 (UTC), and to earlier ones from January 30, 2027').length - 1, 2);
  const passBlock = section07.split('id="pass"')[1] || '';
  assert.doesNotMatch(passBlock, /Wholesale Pass|&mdash;|—/);
});

test('a Pass that Malibu does not renew explains it and is not offered again', () => {
  const status = { active: true, tier: 'pass', status: 'active', period_end_utc: '2027-01-30T00:00:00Z', cancel_at_period_end: true };
  assert.doesNotMatch(renderPassPanelHtml({ status }), /data-pass-not-renewed/);
  assert.match(renderPassPanelHtml({ status: { ...status, renewal_locked: true } }), /Malibu does not renew this plan\. It works until /);
  const catalog = { pass: { sales_enabled: true, tiers: [{ tier: 'pass', price_cents: 499, sales_enabled: true, sold_out: false }] } };
  assert.match(renderPassPanelHtml({ catalog, status: { active: false } }), /data-pass-checkout=/);
  assert.equal(renderPassPanelHtml({ catalog, status: { active: false, renewal_locked: true } }), '');
  assert.equal(renderPassPanelHtml({ catalog, status: { active: false, subscriptions_unavailable: true } }), '');
  // Near the cap, Unlimited is suggested only to an account that can have it.
  const nearCap = { ...status, period_units: 90, units_per_period: 100 };
  assert.match(renderPassPanelHtml({ status: nearCap }), /data-pass-unlimited-nudge/);
  assert.doesNotMatch(renderPassPanelHtml({ status: { ...nearCap, subscriptions_unavailable: true } }), /data-pass-unlimited-nudge/);
  assert.doesNotMatch(renderPassPanelHtml({ status: nearCap, unlimitedUnavailable: true }), /data-pass-unlimited-nudge/);
});
