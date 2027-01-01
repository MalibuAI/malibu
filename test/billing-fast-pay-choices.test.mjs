import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const js = readFileSync(new URL('../console/views/balance.js', import.meta.url), 'utf8');
const refresh = js.slice(js.indexOf('async function refreshAll()'), js.indexOf('async function sendFromWallet()'));

test('ways to pay do not wait for the slow answers', () => {
  const firstWait = refresh.slice(refresh.indexOf('const [balRes'), refresh.indexOf(']);', refresh.indexOf('const [balRes')));
  assert.match(firstWait, /balanceFirst \? balance\.then\(\s*\(value\) => takeBalance\(/);
  for (const slow of ['getPayoutSummary', 'getStake', 'getUsage']) {
    assert.ok(refresh.includes(`${slow}(`), slow);
    assert.ok(!firstWait.includes(slow), `${slow} must not hold up paying`);
  }
  assert.ok(refresh.indexOf('await extras') > refresh.indexOf('paintPlan({ unavailable: true })'), 'slow answers are waited for last');
});

test('an order in progress still gets its balance together with its plan', () => {
  assert.match(refresh, /const balanceFirst = !isUnlimitedMode && !requestedPlanId;/);
  assert.match(refresh, /if \(!balanceFirst\) takeBalance\(balRes\);/);
});

test('nothing that loads later sits above Add balance', () => {
  const page = js.slice(js.indexOf('${billingStatsHtml}${sharedConfirmHtml}'), js.indexOf('${billingExtrasHtml}${urlPassId'));
  const add = page.indexOf('${addBalanceSectionHtml}');
  assert.ok(add > 0);
  for (const later of ['data-payout-load-error', 'data-billing-upgrade-slot', '${memberTiersHtml}', '${includedRatesStripHtml}']) {
    assert.ok(page.indexOf(later) > add, later);
  }
});
