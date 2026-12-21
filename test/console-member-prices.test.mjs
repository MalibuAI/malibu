import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('only the Console models table reads the member display rate card', () => {
  const api = read('console/api.js');
  assert.match(api, /export async function getDisplayRateCard\(\)[\s\S]*?loadDisplayRateCard\(/);
  assert.match(api, /export async function getRateCard\(\)[\s\S]*?loadRateCard\(/);
  // The chat picker label has no note nearby: it stays pay-as-you-go with no
  // "*", like the homepage playground label. Spend estimates stay on it too.
  const index = read('console/index.html');
  assert.doesNotMatch(index, /getDisplayRateCard/);
  assert.match(index, /formatModelPrice\(modelEl\.value, rateCard\)/);
  assert.match(index, /estimateLocalSpendUsd\(30, rateCard\)/);
  assert.doesNotMatch(api, /member_discount_bps/);
});

test('Console models table marks member models by the name and adds the note', () => {
  const models = read('console/views/models.js');
  assert.match(models, /getDisplayRateCard\(\)\.catch\(\(\) => null\)/);
  assert.doesNotMatch(models, /getRateCard\(/);
  assert.match(models, /<a class="c-model-link" href="\$\{esc\(pageHref\)\}">\$\{esc\(item\.name\)\}<\/a>\$\{memberPriceMarkHtml\(item\.price\)\}/);
  assert.match(models, /memberNote = memberDisplayNoteText\(rateCard\)/);
  assert.match(models, /filtered\.some\(\(it\) => it\.price\?\.memberDiscountBps\) \? `<p class="c-member-note">\$\{esc\(memberNote\)\}<\/p>`/);
  const css = read('console/console.css');
  assert.match(css, /\.pricing-member-mark \{/);
  assert.match(css, /\.c-member-note \{/);
});
