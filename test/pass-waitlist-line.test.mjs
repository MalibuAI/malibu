import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { renderPassPanelHtml, renderPassSignedOutHtml } from '../console/views/pass-panel.mjs';
import { normalizePassLine, passInvitePost, renderPassLineHtml } from '../console/views/pass-waitlist.mjs';
import { formatSaleTime, passSaleText, passSalesText } from '../src/pass-sale.mjs';
import { passPageState, passTierView } from '../src/passes-state.mjs';
import { PASS_PLANS, normalizePassCatalog } from '../src/plans-data.mjs';
import { renderPassSectionCardsHtml } from '../src/plans-page.mjs';

const catalog = (extra = {}) => ({
  pass: {
    sales_enabled: true,
    waitlist_enabled: true,
    waitlist_line: true,
    tiers: ['pass', 'pass_plus'].map((tier) => ({ tier, sales_enabled: true, waitlist_enabled: true, sold_out: true, seats_total: 20, seats_left: 0 })),
    ...extra,
  },
});
const status = (extra = {}, ...tiers) => ({
  line_enabled: true, places_per_friend: 10, max_friends: 5, friends: 1, front: false, eligible: true, referral_code: 'abc12',
  tiers: tiers.length ? tiers : [{ tier: 'pass', state: 'waiting', position: 54, waiting: 93 }],
  ...extra,
});
const sale = (phase, extra = {}) => ({
  phase, starts_at_utc: '2027-01-21T15:00:00Z', line_starts_at_utc: '2027-01-22T15:00:00Z', open_starts_at_utc: '2027-01-23T15:00:00Z',
  seats: 100, waitlist_seats: 70, waitlist_seats_left: 70, ...extra,
});
const saleCatalog = (phase, extra) => {
  const cat = catalog();
  const open = phase === 'open' ? { sold_out: false, seats_total: 120, seats_left: 30 } : {};
  Object.assign(cat.pass.tiers[0], { sale: sale(phase, extra), ...open });
  return cat;
};
const panel = (waitlist, cat = catalog()) => renderPassPanelHtml({ catalog: cat, status: { active: false }, waitlist });

test('a person in line sees the place, the invite link and the friends', () => {
  const html = panel(status());
  assert.match(html, /<strong>54<\/strong>/);
  assert.match(html, /93 people in line/);
  assert.match(html, /move up 10 places/);
  assert.match(html, /1 of 5 friends joined/);
  assert.match(html, /value="https:\/\/malibu\.tech\/passes\/\?ref=abc12"/);
  assert.match(html, /Unlimited is open now/);
  assert.match(html, /You are on the waitlist/);
  // The form is left for the other Pass only.
  assert.match(html, /<option value="pass_plus"/);
  assert.doesNotMatch(html, /<option value="pass"/);
  assert.match(passInvitePost(normalizePassLine(status())), /number 54 in line for Malibu Pass: \$125 of DeepSeek usage for \$4\.99 a month/);
});

test('without the line the panel keeps the plain waitlist form', () => {
  for (const w of [null, {}, { line_enabled: false, tiers: [{ tier: 'pass', state: 'waiting' }] }, status({ tiers: [] })]) {
    const html = panel(w);
    assert.doesNotMatch(html, /data-pass-line/);
    assert.match(html, /<option value="pass"/);
  }
});

test('invites stop at the most friends, at the front, and without a code', () => {
  assert.match(renderPassLineHtml(normalizePassLine(status({ friends: 8 }))), /5 of 5 friends joined/);
  for (const extra of [{ friends: 5 }, { front: true }, { referral_code: '' }, { referral_code: '"><script>' }]) {
    assert.doesNotMatch(renderPassLineHtml(normalizePassLine(status(extra))), /data-pass-copy-invite|<script/);
  }
});

test('a kept seat can be bought while the Pass is sold out for others', () => {
  const html = panel(status({}, { tier: 'pass_plus', state: 'offered', position: 0, waiting: 50, can_buy: true, guaranteed: true, buy_until_utc: '2027-01-04T10:00:00Z' }));
  assert.match(html, /Your Malibu Pass Plus seat is ready/);
  assert.match(html, /<strong>January 4, 10:00 UTC<\/strong>/);
  assert.match(html, /data-pass-checkout="pass_plus"/);
  assert.doesNotMatch(html, /data-pass-checkout="pass"/);
  // The API decides: without can_buy there is no button.
  for (const extra of [{ can_buy: false }, { buy_until_utc: 'soon' }]) {
    assert.doesNotMatch(panel(status({}, { tier: 'pass', state: 'offered', position: 0, can_buy: true, guaranteed: true, buy_until_utc: '2027-01-04T10:00:00Z', ...extra })), /data-pass-checkout/);
  }
});

test('in the second part of the sale everyone in line can buy, and keeps the number', () => {
  const html = panel(status({}, { tier: 'pass', state: 'waiting', position: 82, waiting: 93, can_buy: true, guaranteed: false, buy_until_utc: '2027-01-23T15:00:00Z' }), saleCatalog('line', { waitlist_seats_left: 12 }));
  assert.match(html, /You can buy a Malibu Pass now/);
  assert.match(html, /First come, first served/);
  assert.match(html, /data-pass-checkout="pass"/);
  assert.match(html, /<strong>82<\/strong>/);
  assert.match(html, /Waitlist sale now\. Open sale starts January 23, 15:00 UTC, or earlier/);
});

test('before the sale a person reads what the number means', () => {
  const text = (position, extra = {}, seats = {}) => {
    const line = normalizePassLine(status(extra, { tier: 'pass', state: 'waiting', position, waiting: 93 }));
    return renderPassLineHtml(line, { sales: { pass: normalizePassCatalog(saleCatalog('planned', seats)).tiers[0].sale } });
  };
  assert.match(text(82), /starts January 21, 15:00 UTC and has 70 waitlist seats\. Invite 2 friends to move into the first 70\./);
  assert.match(text(80), /Invite 1 friend to/);
  assert.match(text(70), /Your number is now in the first 70\./);
  // Four more friends count, so five are too many to ask for.
  for (const html of [text(115), text(82, { friends: 5 }), text(82, { front: true }), text(82, {}, { waitlist_seats: 0, waitlist_seats_left: 0 })]) {
    assert.match(html, /The next sale starts/);
    assert.doesNotMatch(html, /to move into the first/);
  }
  assert.match(panel(status({}, { tier: 'pass', state: 'waiting', position: 82, waiting: 93 }), saleCatalog('guaranteed')), /From January 22, 15:00 UTC you can buy too/);
});

test('without the check there is no number, and GitHub is one click away', () => {
  for (const eligible of [false, undefined]) {
    const html = panel(status({ eligible }, { tier: 'pass', state: 'waiting', position: 0, waiting: 93 }));
    assert.match(html, /data-pass-connect-github="pass"/);
    assert.match(html, /same as in this account/);
    assert.match(html, /\$5 of past pay-as-you-go use/);
    assert.match(html, /You are on the waitlist/);
    assert.doesNotMatch(html, /data-pass-copy-invite|<option value="pass"/);
  }
  assert.doesNotMatch(panel(status()), /data-pass-connect-github/);
});

test('the public pages follow the sale', () => {
  const view = (cat) => passTierView(PASS_PLANS[0], normalizePassCatalog(cat), cat);
  const state = (cat) => passPageState(normalizePassCatalog(cat));
  const text = (cat) => passSaleText(normalizePassCatalog(cat).tiers[0].sale);
  assert.equal(state(catalog()), 'sold');
  assert.equal(state(saleCatalog('planned')), 'sold');
  assert.equal(text(saleCatalog('planned')), 'The next sale starts January 21, 15:00 UTC. The waitlist goes first.');
  for (const phase of ['guaranteed', 'line']) {
    const cat = saleCatalog(phase, { waitlist_seats_left: 35 });
    assert.equal(state(cat), 'sale');
    const v = view(cat);
    assert.equal(v.seatsText, '35 of 70 waitlist seats left');
    assert.equal(v.taken, 30);
    assert.match(v.href, /waitlist=1$/);
    assert.match(renderPassSectionCardsHtml(normalizePassCatalog(cat)), /Waitlist sale now/);
  }
  const open = saleCatalog('open');
  assert.equal(state(open), 'open');
  assert.match(view(open).href, /go=checkout$/);
  assert.equal(view(open).seatsText, '30 of 100 seats left');
  assert.match(renderPassSectionCardsHtml(normalizePassCatalog(open)), /On sale now/);
  // Odd data shows no sale instead of a wrong one.
  for (const bad of [{ phase: 'x' }, { open_starts_at_utc: '' }, { waitlist_seats: '70' }, { waitlist_seats_left: -1 }]) {
    assert.equal(normalizePassCatalog(saleCatalog('line', bad)).tiers[0].sale, null);
  }
  assert.equal(normalizePassCatalog({ pass: { ...saleCatalog('line').pass, waitlist_line: false } }).tiers[0].sale, null);
  assert.equal(formatSaleTime('2027-01-05T00:05:00Z'), 'January 5, 00:05 UTC');
});

test('signed out: GitHub first for the line, and the held seat for its link', () => {
  assert.match(renderPassSignedOutHtml('pass', { catalog: catalog() }), /data-pass-github/);
  assert.doesNotMatch(renderPassSignedOutHtml('pass', { catalog: catalog({ waitlist_line: false }) }), /data-pass-github/);
  assert.match(renderPassSignedOutHtml('pass', { catalog: catalog(), seat: true }), /Get your Malibu Pass</);
});

test('the public page shows the invite rules only while the line is on', async () => {
  assert.equal(normalizePassCatalog(catalog()).waitlistLine, true);
  assert.equal(normalizePassCatalog(catalog({ waitlist_line: false })).waitlistLine, false);
  // Closing the waitlist ends the invites, not the line.
  const closed = normalizePassCatalog(catalog({ waitlist_enabled: false }));
  assert.equal(closed.waitlistLine && !closed.tiers.some((t) => t.ctaMode === 'waitlist'), true);
  const [html, css] = await Promise.all(['passes/index.html', 'src/passes.css'].map((p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8')));
  assert.match(html, /<section id="line" class="wrap line-only">/);
  assert.match(css, /\.psp:not\(\[data-line\]\) \.line-only\{display:none\}/);
});

test('the form joins the Pass that it shows', async () => {
  const src = await readFile(new URL('../console/views/balance.js', import.meta.url), 'utf8');
  const at = src.indexOf("closest('[data-pass-waitlist-form]')");
  const submit = src.slice(at, src.indexOf('await joinPassWaitlist(', at));
  // Read before the panel is painted again, which would replace the form.
  assert.ok(submit.indexOf("passState.waitlistTier = form.querySelector('[data-pass-waitlist-tier]')") > 0);
  assert.ok(submit.indexOf('waitlistTier = form') < submit.indexOf('paintPassPanel()'));
});

test('with the waitlist closed, a running sale still reaches the people on it', () => {
  const closed = (phase, extra) => {
    const cat = saleCatalog(phase, extra);
    cat.pass.waitlist_enabled = false;
    return cat;
  };
  const cat = closed('guaranteed');
  const seat = { tier: 'pass', state: 'offered', position: 0, waiting: 93, can_buy: true, guaranteed: true, buy_until_utc: '2027-01-22T15:00:00Z' };
  assert.match(panel(status({}, seat), cat), /data-pass-checkout="pass"/);
  // Friends cannot join any more, so there is nothing to invite them to.
  const waits = panel(status({}, { tier: 'pass', state: 'waiting', position: 82, waiting: 93 }), cat);
  assert.match(waits, /<strong>82<\/strong>/);
  assert.doesNotMatch(waits, /data-pass-invite-link|data-pass-waitlist-form/);
  // Everyone else sees the sale, but no way to join.
  const other = panel(null, cat);
  assert.match(other, /Only for the waitlist now/);
  assert.doesNotMatch(other, /data-pass-waitlist-form|data-pass-waitlist-pick|data-pass-checkout/);
  assert.match(renderPassSignedOutHtml('pass', { catalog: cat, seat: true }), /Sign in with the same account you used for the waitlist/);
  assert.match(renderPassSectionCardsHtml(normalizePassCatalog(cat)), /plan=pass&amp;seat=1/);
  const view = passTierView(PASS_PLANS[0], normalizePassCatalog(cat), cat);
  assert.equal(view.href, '/console/balance/?plan=pass&seat=1');
  // The number stays visible between two sales.
  assert.match(panel(status(), closed('planned')), /<strong>54<\/strong>/);
  assert.equal(panel(null, closed('planned')), '');
});

test('the Passes page does not ask people to join a closed waitlist', async () => {
  const cat = saleCatalog('line');
  assert.equal(passPageState(normalizePassCatalog(cat)), 'sale');
  cat.pass.waitlist_enabled = false;
  assert.equal(passPageState(normalizePassCatalog(cat)), 'members');
  const html = await readFile(new URL('../passes/index.html', import.meta.url), 'utf8');
  const shown = [...html.matchAll(/<(\w+)[^>]*data-when="[^"]*\bmembers\b[^"]*"[^>]*>(.*?)<\/\1>/g)].map((m) => m[0]);
  assert.ok(shown.length >= 9, String(shown.length));
  for (const part of shown) assert.doesNotMatch(part, /\bjoin\b/i);
});

test('an account without an email is asked for one', () => {
  const html = panel(status({ email_missing: true }));
  assert.match(html, /data-pass-line-email-form="pass"/);
  assert.doesNotMatch(html, /We email you when you can buy/);
  assert.doesNotMatch(panel(status()), /data-pass-line-email-form/);
  const again = renderPassLineHtml(normalizePassLine(status({ email_missing: true })), { email: '"><img>', emailError: 'No <b>' });
  assert.match(again, /value="&quot;&gt;&lt;img&gt;"/);
  assert.match(again, /No &lt;b&gt;/);
});

test('the sale text names the Pass when the two are not in the same step', () => {
  const [a, b] = PASS_PLANS;
  const at = (plan, phase) => ({ name: plan.name, sale: phase ? normalizePassCatalog(saleCatalog(phase)).tiers[0].sale : null });
  assert.equal(passSalesText([at(a, 'open'), at(b, 'open')]), 'Open sale now. Everyone who can buy a Pass can take a seat.');
  assert.match(passSalesText([at(a, 'open'), at(b, 'line')]), /^Malibu Pass: Open sale now\..* Malibu Pass Plus: Waitlist sale now\./);
  assert.match(passSalesText([at(a, ''), at(b, 'line')]), /^Malibu Pass Plus: Waitlist sale now\./);
  assert.equal(passSalesText([at(a, ''), at(b, '')]), '');
  assert.equal(passSalesText([]), '');
});

test('a sale without waitlist seats draws no broken seats', () => {
  const cat = saleCatalog('line', { waitlist_seats: 0, waitlist_seats_left: 0 });
  assert.equal(passTierView(PASS_PLANS[0], normalizePassCatalog(cat), cat).taken, 0);
});
