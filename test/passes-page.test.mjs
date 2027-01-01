import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { PASS_PLANS, normalizePassCatalog } from '../src/plans-data.mjs';
import { DEEPSEEK_PEAK_USD, fitMonth, passPageState, passTierView, seatRows, tokenLabel } from '../src/passes-state.mjs';
import { PASS_BONUS_MODELS, UNLIMITED_PLAN, UNLIMITED_SEAT_PRICE_USD } from '../src/plans-data.mjs';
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
  assert.equal(view(PASS, raw).href, '/console/balance/?plan=pass&go=checkout');
  assert.equal(view(PLUS, raw).href, '/console/balance/?plan=pass_plus&waitlist=1');
  assert.equal(view(PLUS, raw).seatsText, 'Sold out');
  assert.equal(passPageState(normalizePassCatalog(data({ pass: { sold_out: true }, plus: { sold_out: true } }))), 'sold');
});

test('a number of seats left shows only when the API sends one', () => {
  const plain = view(PASS, data());
  assert.equal(plain.seatsText, '20 seats');
  assert.equal(plain.taken, 0);
  const live = view(PASS, data({ pass: { seats_total: 20, seats_left: 6 } }));
  assert.equal(live.seatsText, '6 of 20 seats left');
  assert.equal(live.taken, 14);
  assert.equal(view(PASS, data({ pass: { seats_total: 20, seats_left: '6' } })).seatsText, '20 seats');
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

test('the page tells apart sold out with a waitlist, sold out without one, and one Pass sold out', () => {
  const both = { pass: { sold_out: true }, plus: { sold_out: true } };
  assert.equal(passPageState(normalizePassCatalog(data(both))), 'sold');
  assert.equal(passPageState(normalizePassCatalog(data({ ...both, waitlist: false }))), 'full');
  assert.equal(passPageState(normalizePassCatalog(data({ pass: { sold_out: true } }))), 'open');
  assert.equal(passPageState(normalizePassCatalog(data({ pass: { sold_out: true }, plus: { sales_enabled: false } }))), 'soon');
});

test('zero seats left counts as sold out even without the flag', () => {
  const raw = data({ pass: { seats_total: 10, seats_left: 0 } });
  assert.equal(view(PASS, raw).seatsText, 'Sold out');
  assert.equal(view(PASS, raw).href, '/console/balance/?plan=pass&waitlist=1');
});

test('the page has every element its script needs', async () => {
  const html = await read('passes/index.html');
  const script = await read('src/passes.js');
  for (const plan of PASS_PLANS) {
    const cut = (open) => html.slice(html.indexOf(open)).split(/data-lot="|data-buy="|<\/article>/).slice(0, 2).join('');
    for (const attr of ['data-seats', 'class="count"', 'data-count-num', 'data-count-label', 'data-lot-go']) {
      assert.ok(cut(`data-lot="${plan.id}"`).includes(attr), `${plan.id} ${attr}`);
    }
    for (const attr of ['data-left', 'data-cta']) assert.ok(cut(`data-buy="${plan.id}"`).includes(attr), `${plan.id} ${attr}`);
    assert.ok(html.includes(`data-hero="${plan.id}"`));
  }
  for (const [, key] of script.matchAll(/set\('([a-z-]+)'/g)) assert.ok(html.includes(`data-fit-${key}`), key);
  for (const kind of Object.keys(DEEPSEEK_PEAK_USD)) {
    assert.ok(html.includes(`data-in="${kind}"`) && html.includes(`data-out="${kind}"`), kind);
  }
  for (const id of ['id="copy"', 'id="p"', 'id="limits"', 'id="plans"']) assert.ok(html.includes(id), id);
  for (const state of ['soon', 'open', 'sold', 'full']) assert.match(html, new RegExp(`data-when="[^"]*\\b${state}\\b`), state);
  // Only the header marks this page as the current one.
  assert.deepEqual(html.match(/<a [^>]*aria-current[^>]*>[^<]*/g), ['<a href="/passes/" aria-current="page">Passes']);
});

test('seats, comparison and free requests match the plan data', async () => {
  const html = await read('passes/index.html');
  for (const plan of PASS_PLANS) {
    assert.ok(html.includes(`<strong data-count-num>${plan.batchSeats}</strong>`));
    assert.ok(html.includes(`<b data-left>${plan.batchSeats} seats</b>`));
  }
  const row = (name, cells) => assert.ok(html.includes(`<th scope="row">${name}</th>${cells.map((c) => `<td>${c}</td>`).join('')}`), name);
  row('Price a month', [...PASS_PLANS.map((p) => `$${p.priceUsd}`), `$${UNLIMITED_SEAT_PRICE_USD}`]);
  row('Requests at once', [...PASS_PLANS.map((p) => p.maxConcurrentSlots), UNLIMITED_PLAN.maxConcurrentSlots]);
  assert.match(PASS_BONUS_MODELS[0].note, /up to 100 free requests a day/);
  assert.match(html, /up to 100 free requests a day/);
  assert.match(html, /first payment at least 14 days ago/);
  for (const file of ['passes/index.html', 'src/plans-data.mjs', 'src/plans-page.mjs', 'console/views/pass-panel.mjs']) {
    assert.doesNotMatch(await read(file), /Batch [12]/, file);
  }
});

test('odd seat counts: oversold is sold out, a missing Pass never reads as sold out, big rounds are drawn to scale', () => {
  assert.equal(view(PASS, data({ pass: { seats_total: 10, seats_left: -1 } })).seatsText, 'Sold out');
  assert.equal(view(PASS, data({ pass: { seats_total: 0, seats_left: 0 } })).soldOut, false);
  const big = view(PASS, data({ pass: { seats_total: 100, seats_left: 40 } }));
  assert.equal(big.seatsText, '40 of 100 seats left');
  assert.equal(big.chairs, 60);
  assert.equal(big.taken, 36);
  const one = data({ pass: { sold_out: true } });
  one.pass.tiers.pop();
  assert.equal(passPageState(normalizePassCatalog(one)), 'soon');
});

test('a sold-out round says so and announces the next one', async () => {
  const html = await read('passes/index.html');
  assert.match(html, /<h1 data-when="sold full">This round is sold out\. <span>The next one opens soon\.<\/span><\/h1>/);
  assert.match(html, /<h1 data-when="soon open">/);
  assert.match(html, /data-when="sold sale" href="#plans">Join the waitlist</);
});
