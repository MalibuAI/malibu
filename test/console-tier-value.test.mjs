import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  liveTierValue,
  paintTierCardValues,
  parseMemberTierStatus,
  renderSignedOutHtml,
  renderTierCardValueHtml,
  renderTierValuePickerHtml,
} from '../console/views/balance-helpers.mjs';
import { DEFAULT_MEMBER_TIERS_CATALOG, normalizeMemberTiersCatalog } from '../src/plans-data.mjs';
import { MEMBER_RATE_CARD_SNAPSHOT, pickTierValue, renderTierValue } from '../src/tier-value.mjs';

const memberTiers = normalizeMemberTiersCatalog(DEFAULT_MEMBER_TIERS_CATALOG);
const rateCard = {
  usd_per_million_credits: 1,
  rows: Object.fromEntries(Object.entries(MEMBER_RATE_CARD_SNAPSHOT).map(([id, r]) => [id, {
    prompt_rate_per_mtok: r.in * 1e6,
    completion_rate_per_mtok: r.out * 1e6,
    prompt_cache_hit_rate_per_mtok: r.cached * 1e6,
  }])),
};
const click = (attr, value) => ({
  closest: (selector) => (selector === `[data-value-${attr}]`
    ? { dataset: { [attr === 'model' ? 'valueModel' : 'valueWorkload']: value } }
    : null),
});

test('Console tier cards show the same values as /plans/', () => {
  const value = liveTierValue(memberTiers, rateCard);
  const html = renderSignedOutHtml('', undefined, { memberTiers, tierValue: value });
  const plans = readFileSync(new URL('../plans/index.html', import.meta.url), 'utf8');
  for (const tier of memberTiers.tiers) {
    const card = renderTierValue(value).cards[tier.id];
    assert.ok(html.includes(card), tier.id);
    assert.ok(plans.includes(card), tier.id);
  }
  assert.match(html, /<h3 id="value-head" aria-live="polite">\$19 here buys \$63 of DeepSeek tokens\*<\/h3>/);
  assert.match(html, /id="value-note"[\s\S]*DeepSeek's peak price applies/);
  assert.doesNotMatch(html, /off live PAYG on/);
});

test('without live prices the cards show the discount and no comparison', () => {
  for (const card of [null, undefined, {}, { rows: {} }]) assert.equal(liveTierValue(memberTiers, card), null);
  const html = renderSignedOutHtml('', undefined, { memberTiers, tierValue: null });
  assert.match(html, /8% off live PAYG on 11 models/);
  assert.doesNotMatch(html, /here buys|id="value-|plans-value/);
  assert.equal(renderTierValuePickerHtml(null), '');
});

test('a covered model without a live price is not offered', () => {
  const rows = { ...rateCard.rows };
  delete rows['z-ai/glm-5.3'];
  const value = liveTierValue(memberTiers, { ...rateCard, rows });
  assert.ok(!value.choices.some((m) => m.apiId === 'z-ai/glm-5.3'));
});

test('signed-in status gives the same cards, and a pick survives a refresh', () => {
  const status = parseMemberTierStatus({ member: { tier: 'builder', discount_bps: 800 } }, DEFAULT_MEMBER_TIERS_CATALOG);
  const value = liveTierValue(status, rateCard);
  assert.match(renderTierCardValueHtml(status.tiers[1], { value, windowDays: 30, modelCount: 11 }), /1\.31B/);
  const picked = pickTierValue(value, click('model', 'z-ai/glm-5.3'));
  assert.equal(picked.model.apiId, 'z-ai/glm-5.3');
  assert.equal(liveTierValue(status, rateCard, picked).model.apiId, 'z-ai/glm-5.3');
  assert.equal(pickTierValue(picked, click('workload', 'coding')).workloadId, 'coding');
  assert.equal(pickTierValue(picked, click('other', 'x')), null);
  assert.equal(pickTierValue(null, click('model', 'z-ai/glm-5.3')), null);
});

test('a running Unlimited plan takes its own model out of the pitch', () => {
  const value = liveTierValue(memberTiers, rateCard, null, 'deepseek-v4.1-flash-1214');
  assert.ok(!value.choices.some((m) => m.apiId === 'deepseek/deepseek-v4.1-flash-1214'));
  assert.ok(value.choices.some((m) => m.apiId === 'deepseek/deepseek-v4.1-flash-1214-uncensored'));
  // It opens on the largest value left, and still counts every covered model.
  assert.equal(renderTierValue(value).headline, '$19 here buys $52 of Z.ai tokens*');
  assert.equal(value.coveredCount, 11);
  // A pick of that model made earlier does not bring it back.
  const picked = pickTierValue(liveTierValue(memberTiers, rateCard), click('model', 'deepseek/deepseek-v4.1-flash-1214'));
  assert.equal(liveTierValue(memberTiers, rateCard, picked, 'deepseek-v4.1-flash-1214').model.apiId, 'z-ai/glm-5.3');
});

test('late prices fill only the value parts of the cards', () => {
  const nodes = new Map();
  const root = {
    querySelector(selector) {
      assert.match(selector, /^\[data-tier-(card-value="[a-z]+"|value-slot|value-note-slot)\]$/);
      if (!nodes.has(selector)) nodes.set(selector, { innerHTML: '', firstElementChild: null });
      return nodes.get(selector);
    },
  };
  const args = { previous: null, tiers: memberTiers.tiers, windowDays: 30, modelCount: 11 };
  paintTierCardValues(root, { ...args, value: null });
  assert.match(nodes.get('[data-tier-card-value="builder"]').innerHTML, /8% off live PAYG on 11 models/);
  paintTierCardValues(root, { ...args, value: liveTierValue(memberTiers, rateCard) });
  assert.match(nodes.get('[data-tier-card-value="builder"]').innerHTML, /1\.31B/);
  assert.match(nodes.get('[data-tier-value-slot]').innerHTML, /here buys \$63/);
  assert.match(nodes.get('[data-tier-value-note-slot]').innerHTML, /peak price applies/);
  const balanceJs = readFileSync(new URL('../console/views/balance.js', import.meta.url), 'utf8');
  for (const handler of balanceJs.match(/getRateCard\(\)\s*\.then\([\s\S]*?\.catch/g)) {
    assert.doesNotMatch(handler, /paintPlan|paintSignedOut|root\.innerHTML/);
  }
});
