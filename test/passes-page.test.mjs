import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { PASS_PLANS, normalizePassCatalog } from '../src/plans-data.mjs';
import { DEEPSEEK_PEAK_USD, fitMonth, passPageState, passTierView, seatRows, tokenLabel } from '../src/passes-state.mjs';
import { CORE_ROUTES } from '../scripts/build-sitemaps.mjs';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const [PASS, PLUS] = PASS_PLANS;

function data({ sales = true, waitlist = true, pass = {}, plus = {} } = {}) {
  const tier = (id, cents, extra) => ({
    tier: id, price_cents: cents, sales_enabled: sales, waitlist_enabled: waitlist, sold_out: false, ...extra,
  });
  return { pass: { sales_enabled: sales, waitlist_enabled: waitlist, tiers: [tier('pass', 499, pass), tier('pass_plus', 999, plus)] } };
}
const view = (plan, raw) => passTierView(plan, normalizePassCatalog(raw), raw);

test('no buy link shows until sales are on', () => {
  for (const raw of [null, {}, data({ sales: false, waitlist: false }), data({ sales: false, waitlist: false, pass: { sold_out: true } })]) {
    assert.equal(passPageState(normalizePassCatalog(raw)), 'soon');
    assert.equal(view(PASS, raw).href, '');
    assert.equal(view(PASS, raw).ctaLabel, 'Opens soon');
  }
});

test('each Pass links to its own checkout, or to the waitlist when it is full', () => {
  const raw = data({ plus: { sold_out: true } });
  assert.equal(passPageState(normalizePassCatalog(raw)), 'open');
  assert.equal(view(PASS, raw).href, '/console/balance/?plan=pass');
  assert.equal(view(PLUS, raw).href, '/console/balance/?plan=pass_plus&waitlist=1');
  assert.equal(view(PLUS, raw).seatsText, 'Sold out');
  assert.equal(passPageState(normalizePassCatalog(data({ pass: { sold_out: true }, plus: { sold_out: true } }))), 'sold');
});

test('a number of seats left shows only when the API sends one', () => {
  const plain = view(PASS, data());
  assert.equal(plain.seatsText, '10 seats');
  assert.equal(plain.taken, 0);
  const live = view(PASS, data({ pass: { seats_total: 20, seats_left: 6 } }));
  assert.equal(live.seatsText, '6 of 20 seats left');
  assert.equal(live.taken, 14);
  assert.equal(view(PASS, data({ pass: { seats_total: 20, seats_left: '6' } })).seatsText, '10 seats');
});

test('seat rows always add up', () => {
  for (const n of [1, 10, 20, 25, 50]) assert.equal(seatRows(n).reduce((a, b) => a + b, 0), n);
  assert.deepEqual(seatRows(20), [6, 8, 6]);
});

test('the page states the same prices, usage and limits as the plan data', async () => {
  const html = await read('passes/index.html');
  for (const plan of PASS_PLANS) {
    assert.ok(html.includes(`$${plan.priceUsd}<small>a month</small>`));
    assert.ok(html.includes(`<b>$${plan.peakValueUsd}</b> of DeepSeek usage at its peak price`));
    assert.ok(html.includes(`<dt>Requests at once</dt><dd>${plan.maxConcurrentSlots}</dd>`));
    assert.ok(html.includes(`<dt>Requests a minute</dt><dd>${plan.rpmLimit}</dd>`));
  }
  assert.match(html, /GitHub account at least 180 days old/);
  assert.match(html, /not nonstop loops, batch jobs or shared keys/);
  assert.ok(CORE_ROUTES.includes('/passes/'));
});

test('every page that sells a Pass states the daily limit', async () => {
  const pages = await Promise.all(['passes/index.html', 'src/plans-page.mjs', 'console/views/pass-panel.mjs'].map(read));
  for (const text of pages) assert.match(text, /up to 20% of your month in any 24 hours/i);
  for (const plan of PASS_PLANS) {
    assert.match(plan.summary, /up to 20% of your month in any 24 hours/i);
    assert.ok(pages[0].includes(`$${plan.peakValueUsd * 0.2}`));
  }
  for (const text of [...pages, JSON.stringify(PASS_PLANS)]) assert.doesNotMatch(text, /lockouts/i);
});

test('the calculator prices a month at DeepSeek peak price and picks the plan that covers it', async () => {
  const month = fitMonth({ input: 120, cached: 1500, output: 60 }, PASS_PLANS);
  assert.equal(month.peakUsd.toFixed(2), '117.00');
  assert.equal(month.plan.id, 'pass');
  assert.equal(month.share, 94);
  assert.equal(fitMonth({ input: 0, cached: 0, output: 105 }, PASS_PLANS).plan.id, 'pass_plus');
  assert.equal(fitMonth({ input: 0, cached: 0, output: 220 }, PASS_PLANS).plan, null);
  assert.equal(tokenLabel(1500), '1.5B');
  assert.equal(tokenLabel(120), '120M');
  const html = await read('passes/index.html');
  const { input, cached, output } = DEEPSEEK_PEAK_USD;
  assert.ok(html.includes(`$${input.toFixed(2)} for 1M input, $${cached} for 1M cached input and $${output.toFixed(2)} for 1M output`));
});
