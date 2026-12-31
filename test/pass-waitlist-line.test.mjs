import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { renderPassPanelHtml, renderPassSignedOutHtml } from '../console/views/pass-panel.mjs';
import { normalizePassLine, passInvitePost, renderPassLineHtml } from '../console/views/pass-waitlist.mjs';
import { normalizePassCatalog } from '../src/plans-data.mjs';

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
  line_enabled: true, places_per_friend: 10, max_friends: 5, offer_hours: 48, friends: 1, front: false, eligible: true, referral_code: 'abc12',
  tiers: tiers.length ? tiers : [{ tier: 'pass', state: 'waiting', position: 54, waiting: 93 }],
  ...extra,
});
const panel = (waitlist, cat = catalog()) => renderPassPanelHtml({ catalog: cat, status: { active: false }, waitlist });

test('a person in line sees the place, the invite link and the friends', () => {
  const html = panel(status());
  assert.match(html, /<strong>54<\/strong>/);
  assert.match(html, /93 people waiting/);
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

test('a held seat can be bought while the Pass is sold out for others', () => {
  const html = panel(status({}, { tier: 'pass_plus', state: 'offered', position: 0, waiting: 50, offer_expires_at_utc: '2027-01-04T10:00:00Z' }));
  assert.match(html, /Your Malibu Pass Plus seat is ready/);
  assert.match(html, /<strong>January 4(?: at|,) 10:00 UTC<\/strong>/);
  assert.match(html, /data-pass-checkout="pass_plus"/);
  assert.doesNotMatch(html, /data-pass-checkout="pass"/);
  // Over: the button goes away and the form comes back.
  const over = panel(status({}, { tier: 'pass_plus', state: 'missed', position: 0, waiting: 50 }));
  assert.match(over, /goes to the next person/);
  assert.doesNotMatch(over, /data-pass-checkout/);
  assert.match(over, /<option value="pass_plus"/);
});

test('an account that cannot buy a Pass is told so', () => {
  assert.match(panel(status({ eligible: false })), /data-pass-line-not-eligible/);
  for (const e of [true, undefined]) assert.doesNotMatch(panel(status({ eligible: e })), /data-pass-line-not-eligible/);
});

test('signed out: GitHub first for the line, and the held seat for its link', () => {
  assert.match(renderPassSignedOutHtml('pass', { catalog: catalog() }), /data-pass-github/);
  assert.doesNotMatch(renderPassSignedOutHtml('pass', { catalog: catalog({ waitlist_line: false }) }), /data-pass-github/);
  assert.match(renderPassSignedOutHtml('pass', { catalog: catalog(), seat: true }), /Your Malibu Pass seat is ready/);
});

test('the public page shows the invite rules only while the line is on', async () => {
  assert.equal(normalizePassCatalog(catalog()).waitlistLine, true);
  assert.equal(normalizePassCatalog(catalog({ waitlist_enabled: false })).waitlistLine, false);
  const [html, css] = await Promise.all(['passes/index.html', 'src/passes.css'].map((p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8')));
  assert.match(html, /<section id="line" class="wrap line-only">/);
  assert.match(css, /\.psp:not\(\[data-line\]\) \.line-only\{display:none\}/);
});

test('the form joins the Pass that it shows', async () => {
  const src = await readFile(new URL('../console/views/balance.js', import.meta.url), 'utf8');
  const submit = src.slice(src.indexOf("closest('[data-pass-waitlist-form]')"), src.indexOf('await joinPassWaitlist('));
  // Read before the panel is painted again, which would replace the form.
  assert.ok(submit.indexOf("passState.waitlistTier = form.querySelector('[data-pass-waitlist-tier]')") > 0);
  assert.ok(submit.indexOf('waitlistTier = form') < submit.indexOf('paintPassPanel()'));
});
