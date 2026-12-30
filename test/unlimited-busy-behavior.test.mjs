import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  busyBehaviorRequestBody,
  busyChangeNeedsConfirm,
  createBusyBehaviorPanel,
  formatBusyBehaviorError,
  isBusyBehaviorUnsupported,
  parseBusyBehavior,
  renderBusyBehaviorHtml,
} from '../console/views/unlimited-busy-behavior.mjs';
import { activityBillingModeLabel, buildActivityCsv, normalizeActivityRow } from '../console/views/activity-helpers.mjs';

const read = (p) => readFileSync(join(process.cwd(), p), 'utf8');

test('parseBusyBehavior normalizes the API body and defaults to wait', () => {
  assert.deepEqual(parseBusyBehavior({ busy_behavior: 'fail_fast', slow_lane_overflow: false }), { busyBehavior: 'fail_fast', slowLaneOverflow: false });
  assert.deepEqual(parseBusyBehavior({ busy_behavior: 'payg_overflow', slow_lane_overflow: true }), { busyBehavior: 'payg_overflow', slowLaneOverflow: true });
  // slow_lane_overflow only counts with payg_overflow.
  assert.deepEqual(parseBusyBehavior({ busy_behavior: 'wait', slow_lane_overflow: true }), { busyBehavior: 'wait', slowLaneOverflow: false });
  assert.deepEqual(parseBusyBehavior({ busy_behavior: 'something_new' }), { busyBehavior: 'wait', slowLaneOverflow: false });
  assert.deepEqual(parseBusyBehavior(null), { busyBehavior: 'wait', slowLaneOverflow: false });
});

test('PUT body sends slow_lane_overflow only with payg_overflow and no unknown fields', () => {
  assert.deepEqual(busyBehaviorRequestBody({ busyBehavior: 'wait', slowLaneOverflow: true }), { busy_behavior: 'wait' });
  assert.deepEqual(busyBehaviorRequestBody({ busyBehavior: 'fail_fast' }), { busy_behavior: 'fail_fast' });
  assert.deepEqual(busyBehaviorRequestBody({ busyBehavior: 'payg_overflow' }), { busy_behavior: 'payg_overflow', slow_lane_overflow: false });
  assert.deepEqual(busyBehaviorRequestBody({ busyBehavior: 'payg_overflow', slowLaneOverflow: true }), { busy_behavior: 'payg_overflow', slow_lane_overflow: true });
});

test('confirm is required whenever a change starts PAYG billing', () => {
  const wait = { busyBehavior: 'wait', slowLaneOverflow: false };
  const overflow = { busyBehavior: 'payg_overflow', slowLaneOverflow: false };
  const overflowSlow = { busyBehavior: 'payg_overflow', slowLaneOverflow: true };
  assert.equal(busyChangeNeedsConfirm(wait, overflow), true);
  assert.equal(busyChangeNeedsConfirm(overflow, overflowSlow), true);
  assert.equal(busyChangeNeedsConfirm(overflowSlow, overflow), false);
  assert.equal(busyChangeNeedsConfirm(overflow, wait), false);
  assert.equal(busyChangeNeedsConfirm(wait, { busyBehavior: 'fail_fast', slowLaneOverflow: false }), false);
});

test('errors: 404/405 mean the route is not deployed; 403 and 429 get specific copy', () => {
  assert.equal(isBusyBehaviorUnsupported({ status: 405 }), true);
  assert.equal(isBusyBehaviorUnsupported({ status: 404 }), true);
  assert.equal(isBusyBehaviorUnsupported({ status: 503 }), false);
  assert.match(formatBusyBehaviorError({ status: 403, body: { error: { code: 'key_budget_locked' } } }), /safety controls/);
  assert.match(formatBusyBehaviorError({ status: 429 }), /Wait a minute/);
  assert.match(formatBusyBehaviorError({ status: 503 }), /Could not save/);
  for (const status of [400, 401, 403, 429, 503]) {
    assert.equal(/[—–]/.test(formatBusyBehaviorError({ status })), false, `no em dash for ${status}`);
  }
});

test('render: radiogroup with three options, badges, header override note, no dialogs', () => {
  const saved = { busyBehavior: 'wait', slowLaneOverflow: false };
  const html = renderBusyBehaviorHtml({ status: 'ready', saved, draft: saved, streams: 5, balanceText: '$14.72' });
  assert.match(html, /role="radiogroup" aria-labelledby="unl-busy-title"/);
  assert.match(html, /When all 5 streams are busy/);
  assert.match(html, /\$14\.72 available/);
  assert.equal((html.match(/type="radio"/g) || []).length, 3);
  assert.match(html, /Wait for a slot/);
  assert.match(html, /Return 429 immediately/);
  assert.match(html, /Overflow to PAYG credits/);
  assert.equal((html.match(/No extra cost/g) || []).length, 2);
  assert.match(html, /Uses PAYG credits/);
  assert.match(html, /value="wait" data-busy-choice checked/);
  assert.match(html, /<code>X-Wait-For-Slot<\/code> request header overrides this setting/);
  // Clean state: no save buttons, no slow-lane toggle.
  assert.doesNotMatch(html, /data-busy-save/);
  assert.doesNotMatch(html, /data-busy-slow-lane/);
  assert.equal(/[—–]/.test(html), false);

  const draft = { busyBehavior: 'payg_overflow', slowLaneOverflow: false };
  const confirm = renderBusyBehaviorHtml({ status: 'ready', saved, draft });
  assert.match(confirm, /bills your existing credit balance/);
  assert.match(confirm, /gets HTTP 429 right away/);
  assert.match(confirm, /Turn on overflow/);
  assert.match(confirm, /data-busy-cancel/);
  assert.match(confirm, /Also overflow when slow-lane paced/);
  assert.match(confirm, /data-busy-slow-lane aria-describedby/);
  assert.doesNotMatch(confirm, /data-busy-slow-lane checked/);

  const err = renderBusyBehaviorHtml({ status: 'error' });
  assert.match(err, /unavailable right now/);
  assert.match(err, /data-busy-retry/);
  assert.equal(renderBusyBehaviorHtml({ status: 'hidden' }), '');
  assert.equal(renderBusyBehaviorHtml({ status: 'loading' }), '');
});

function fakeMount() {
  const listeners = {};
  return {
    hidden: true,
    innerHTML: '',
    addEventListener(type, fn) { listeners[type] = fn; },
    removeEventListener(type) { delete listeners[type]; },
    querySelector() { return null; },
    contains() { return false; },
    fire(type, target) { listeners[type]?.({ target: { closest: (sel) => (target.match(sel) ? target : null), ...target }, preventDefault() {}, key: target.key }); },
    listeners,
  };
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const radio = (value) => ({ value, match: (sel) => sel === '[data-busy-choice]' });
const button = (attr) => ({ match: (sel) => sel === `[${attr}]` });

test('panel: hidden until active, then loads; old API (405) keeps it hidden', async () => {
  const mount = fakeMount();
  let loads = 0;
  const panel = createBusyBehaviorPanel(mount, {
    load: async () => { loads += 1; const e = new Error('nope'); e.status = 405; throw e; },
    save: async () => ({}),
  });
  panel.update({ active: false, key: 'k1' });
  assert.equal(loads, 0);
  assert.equal(mount.hidden, true);
  panel.update({ active: true, key: 'k1' });
  await tick();
  assert.equal(loads, 1);
  assert.equal(mount.hidden, true);
  assert.equal(mount.innerHTML, '');
  panel.destroy();
  assert.equal(Object.keys(mount.listeners).length, 0);
});

test('panel: other load errors show a quiet unavailable line with Retry', async () => {
  const mount = fakeMount();
  let fail = true;
  const panel = createBusyBehaviorPanel(mount, {
    load: async () => { if (fail) { const e = new Error('x'); e.status = 503; throw e; } return { busy_behavior: 'fail_fast', slow_lane_overflow: false }; },
    save: async () => ({}),
  });
  panel.update({ active: true, key: 'k1' });
  await tick();
  assert.equal(mount.hidden, false);
  assert.match(mount.innerHTML, /unavailable right now/);
  fail = false;
  mount.fire('click', button('data-busy-retry'));
  await tick();
  assert.match(mount.innerHTML, /value="fail_fast" data-busy-choice checked/);
});

test('panel: choosing overflow needs the inline confirm before any PUT', async () => {
  const mount = fakeMount();
  const puts = [];
  const panel = createBusyBehaviorPanel(mount, {
    load: async () => ({ busy_behavior: 'wait', slow_lane_overflow: false }),
    save: async (body) => { puts.push(body); return { ...body, slow_lane_overflow: Boolean(body.slow_lane_overflow) }; },
  });
  panel.update({ active: true, key: 'k1' });
  await tick();
  mount.fire('change', radio('payg_overflow'));
  assert.equal(puts.length, 0, 'no save on selection alone');
  assert.match(mount.innerHTML, /Turn on overflow/);
  // Cancel returns to the saved choice.
  mount.fire('click', button('data-busy-cancel'));
  assert.equal(panel.state.draft.busyBehavior, 'wait');
  assert.doesNotMatch(mount.innerHTML, /Turn on overflow/);

  mount.fire('change', radio('payg_overflow'));
  mount.fire('click', button('data-busy-save'));
  await tick();
  assert.deepEqual(puts, [{ busy_behavior: 'payg_overflow', slow_lane_overflow: false }]);
  assert.equal(panel.state.saved.busyBehavior, 'payg_overflow');
  assert.match(mount.innerHTML, /X-Malibu-Billing-Mode: payg_overflow/);
  assert.match(mount.innerHTML, /Saved\./);
});

test('panel: a 403 from a restricted key leaves the saved setting and explains why', async () => {
  const mount = fakeMount();
  const panel = createBusyBehaviorPanel(mount, {
    load: async () => ({ busy_behavior: 'wait', slow_lane_overflow: false }),
    save: async () => { const e = new Error('locked'); e.status = 403; e.body = { error: { code: 'key_budget_locked' } }; throw e; },
  });
  panel.update({ active: true, key: 'k1' });
  await tick();
  mount.fire('change', radio('fail_fast'));
  assert.match(mount.innerHTML, /data-busy-save/);
  mount.fire('click', button('data-busy-save'));
  await tick();
  assert.equal(panel.state.saved.busyBehavior, 'wait');
  assert.match(mount.innerHTML, /safety controls/);
  assert.equal(mount.hidden, false);
});

test('slow-lane tip: shown only in the slow lane without slow-lane overflow', () => {
  const wait = { busyBehavior: 'wait', slowLaneOverflow: false };
  const slots = { busyBehavior: 'payg_overflow', slowLaneOverflow: false };
  const slow = { busyBehavior: 'payg_overflow', slowLaneOverflow: true };
  const html = (saved, extra = {}) => renderBusyBehaviorHtml({ status: 'ready', saved, draft: saved, slowLane: true, ...extra });
  assert.match(html(wait), /Unlimited \(paced speed\)\..*on PAYG credits at standard rates/);
  assert.match(html(slots), /data-busy-use-credits/);
  assert.doesNotMatch(html(slow), /data-busy-tip/);
  assert.doesNotMatch(html(wait, { slowLane: false }), /data-busy-tip/);
  // Once selected, the tip stays without its button until saved.
  assert.match(html(wait, { draft: slow }), /data-busy-tip/);
  assert.doesNotMatch(html(wait, { draft: slow }), /data-busy-use-credits/);
  assert.equal(/[—–]/.test(html(wait)), false);
});

test('slow-lane tip: its button selects the setting and still needs the confirm', async () => {
  const mount = fakeMount();
  const puts = [];
  let shown = 0;
  const panel = createBusyBehaviorPanel(mount, {
    load: async () => ({ busy_behavior: 'wait', slow_lane_overflow: false }),
    save: async (body) => { puts.push(body); return body; },
    onShown: () => { shown += 1; },
  });
  panel.update({ active: true, key: 'k1', slowLane: true });
  assert.equal(shown, 0, 'not before the settings load');
  await tick();
  mount.fire('click', button('data-busy-use-credits'));
  assert.equal(puts.length, 0);
  assert.match(mount.innerHTML, /or the slow lane paces a request/);
  mount.fire('click', button('data-busy-save'));
  await tick();
  assert.deepEqual(puts, [{ busy_behavior: 'payg_overflow', slow_lane_overflow: true }]);
  assert.doesNotMatch(mount.innerHTML, /data-busy-tip/);
  panel.update({ active: true, key: 'k1', slowLane: false });
  assert.equal(shown, 1);
});

test('activity: payg_overflow rows get a PAYG overflow label and CSV column', () => {
  assert.equal(activityBillingModeLabel({ billing_mode: 'payg_overflow' }), 'PAYG overflow');
  assert.equal(activityBillingModeLabel({ billing_mode: null }), '');
  assert.equal(activityBillingModeLabel({}), '');
  assert.equal(normalizeActivityRow({ request_id: 'r', billing_mode: 'payg_overflow' }).billingMode, 'payg_overflow');
  const csv = buildActivityCsv([{ request_id: 'r1', billing_mode: 'payg_overflow' }, { request_id: 'r2', billing_mode: null }]).split('\n');
  assert.match(csv[0], /,billing_mode$/);
  assert.match(csv[1], /"payg_overflow"$/);
  assert.match(csv[2], /""$/);
  const view = read('console/views/activity.js');
  assert.match(view, /activityBillingModeLabel\(r\)/);
  assert.match(view, /badge overflow/);
});

test('wiring: api helpers, balance mount next to the Unlimited card, no browser dialogs', () => {
  const api = read('console/api.js');
  assert.match(api, /export async function getUnlimitedBusyBehavior/);
  assert.match(api, /export async function updateUnlimitedBusyBehavior/);
  assert.match(api, /\/v1\/plans\/unlimited\/busy-behavior`, \{\n    method: 'PUT'/);
  const bal = read('console/views/balance.js');
  assert.match(bal, /data-unlimited-wrap>.*<\/div>\n\s*<section class="unl-busy" data-unlimited-busy/);
  assert.match(bal, /const \{ active, slowLane, maxConcurrentSlots \} = parseUnlimitedPlanSummary\(planData, lastPlanCatalog\);[\s\S]{0,180}busyPanel\?\.update\(\{/);
  assert.match(bal, /unlParams\.action !== 'unlimited-overflow'\) return;\n\s*busyMount\.scrollIntoView[\s\S]{0,250}searchParams\.delete\('action'\)/);
  assert.match(read('console/views/unlimited-busy-behavior.mjs'), /for \(const attr of \['data-busy-use-credits'/);
  assert.match(bal, /busyPanel\?\.destroy\(\)/);
  const mod = read('console/views/unlimited-busy-behavior.mjs');
  assert.doesNotMatch(mod, /\b(alert|confirm|prompt)\(/);
  const css = read('console/console.css');
  assert.match(css, /\.unl-busy-opt:focus-within/);
  assert.match(css, /\.unl-busy-options\s*\{[^}]*grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(css, /\.unl-card-shell\.has-busy/);
});
