import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  liveTierValue,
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
  assert.doesNotMatch(html, /here buys|value-models|value-note|plans-value/);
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
