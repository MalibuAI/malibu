import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  parseUnlimitedSubscription,
  renderUnlimitedSubscriptionHtml,
  slowLaneBacklogHtml,
} from '../console/views/unlimited-subscription.mjs';

const now = Date.parse('2026-12-17T10:00:00Z');

function slowSub(extra = {}) {
  return parseUnlimitedSubscription({
    unlimited: {
      active: true, agents: 1, subscription_status: 'active', renewal_date_utc: '2027-01-17T10:00:00Z',
      lane: 'slow', slow_lane: true, fair_use_units_24h: 9_000_000, fair_use_units_per_day: 8_000_000,
      slow_lane_units_per_hour: 200_000, ...extra,
    },
  }, now);
}

test('backlog fields parse only when the API reports them', () => {
  const old = slowSub();
  assert.equal(old.backlogReported, false);
  assert.equal(old.backlogWarning, false);
  assert.equal(slowLaneBacklogHtml(old), '');

  const warn = slowSub({
    slow_lane_deferred_units: 1_050_000, slow_lane_deferred_max_units: 1_500_000,
    slow_lane_debt_pct: 70, slow_lane_debt_warning: true, slow_lane_inflight_limit: 1,
  });
  assert.equal(warn.backlogReported, true);
  assert.equal(warn.backlogPct, 70);
  assert.equal(warn.backlogWarning, true);
  assert.equal(warn.backlogInflight, 1);

  // A warning flag without the ceiling (malformed or older API) is ignored.
  assert.equal(slowSub({ slow_lane_debt_warning: true, slow_lane_debt_pct: 90 }).backlogWarning, false);
  // Only a real boolean true turns the warning on, and the percent is clamped.
  assert.equal(slowSub({ slow_lane_deferred_max_units: 1_500_000, slow_lane_debt_warning: 'true' }).backlogWarning, false);
  assert.equal(slowSub({ slow_lane_deferred_max_units: 1_500_000, slow_lane_debt_pct: 99_999 }).backlogPct, 1000);
});

test('backlog warning shows in the slow lane at the threshold with a PAYG overflow action', () => {
  const below = slowSub({ slow_lane_deferred_max_units: 1_500_000, slow_lane_debt_pct: 40, slow_lane_inflight_limit: 2 });
  assert.doesNotMatch(renderUnlimitedSubscriptionHtml({ sub: below, nowMs: now }), /data-unl-backlog/);

  const mid = slowSub({ slow_lane_deferred_max_units: 1_500_000, slow_lane_debt_pct: 65, slow_lane_debt_warning: true, slow_lane_inflight_limit: 2 });
  const html = renderUnlimitedSubscriptionHtml({ sub: mid, nowMs: now });
  assert.match(html, /data-unl-backlog/);
  assert.match(html, /backlog is at 65% of its limit, so waits between requests are getting longer\. Requests now run up to 2 at a time\. It drains on its own over time, and sending fewer requests clears it sooner\./);
  assert.match(html, /data-unl-backlog-overflow/);

  const full = slowSub({ slow_lane_deferred_max_units: 1_500_000, slow_lane_debt_pct: 260, slow_lane_debt_warning: true, slow_lane_inflight_limit: 1 });
  const fullHtml = slowLaneBacklogHtml(full);
  assert.match(fullHtml, /backlog is full, so new requests wait until part of it clears\. Requests now run one at a time\./);
  assert.doesNotMatch(fullHtml, /260%/);

  // With slow-lane PAYG overflow on there is nothing to turn on.
  const on = renderUnlimitedSubscriptionHtml({
    sub: mid, nowMs: now, busyBehavior: { busyBehavior: 'payg_overflow', slowLaneOverflow: true },
  });
  assert.match(on, /data-unl-backlog/);
  assert.doesNotMatch(on, /data-unl-backlog-overflow/);
});

test('backlog warning never shows outside the slow lane', () => {
  const fast = parseUnlimitedSubscription({
    unlimited: {
      active: true, agents: 1, subscription_status: 'active', lane: 'fast',
      slow_lane_deferred_max_units: 1_500_000, slow_lane_debt_pct: 90, slow_lane_debt_warning: true,
    },
  }, now);
  assert.equal(slowLaneBacklogHtml(fast), '');
  assert.doesNotMatch(renderUnlimitedSubscriptionHtml({ sub: fast, nowMs: now }), /data-unl-backlog/);
});

test('the backlog action scrolls to the busy behavior setting', () => {
  const src = readFileSync(new URL('../console/views/balance.js', import.meta.url), 'utf8');
  assert.match(src, /closest\('\[data-unl-backlog-overflow\]'\)[\s\S]{0,300}el\('unlimited-busy'\)[\s\S]{0,120}scrollIntoView/);
});
