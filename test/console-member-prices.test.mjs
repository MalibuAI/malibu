import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('Console price lists read the member display rate card; spend estimates stay pay-as-you-go', () => {
  const api = read('console/api.js');
  assert.match(api, /export async function getDisplayRateCard\(\)[\s\S]*?loadDisplayRateCard\(/);
  // The plain card is still what spend estimates and limits use.
  assert.match(api, /export async function getRateCard\(\)[\s\S]*?loadRateCard\(/);
  const index = read('console/index.html');
  assert.match(index, /estimateLocalSpendUsd\(30, rateCard\)/);
  assert.match(index, /getDisplayRateCard\(\)\.then\(\(rc\) => \{ displayRateCard = rc; updateModelPrice\(\); \}\)/);
  assert.match(index, /formatModelPrice\(modelEl\.value, card\)/);
  assert.match(index, /modelPriceTitle\(modelEl\.value, card\)/);
});

test('Console models table marks member models by the name and adds the note', () => {
  const models = read('console/views/models.js');
  assert.match(models, /getDisplayRateCard\(\)\.catch\(\(\) => null\)/);
  assert.doesNotMatch(models, /getRateCard\(/);
  assert.match(models, /<a class="c-model-link" href="\$\{esc\(pageHref\)\}">\$\{esc\(item\.name\)\}<\/a>\$\{memberPriceMarkHtml\(item\.price\)\}/);
  assert.match(models, /memberNote = memberDisplayNoteText\(rateCard\)/);
  assert.match(models, /filtered\.some\(\(it\) => it\.price\?\.memberDiscountBps\) \? `<p class="c-member-note">\$\{esc\(memberNote\)\}<\/p>`/);
});

test('the model picker price marks a member price and explains it on hover', () => {
  const api = read('console/api.js');
  assert.match(api, /const mark = Number\(row\.member_discount_bps\) > 0 \? ' \*' : '';/);
  assert.match(api, /return `\$\{memberDisplayNoteText\(rateCard\)\}\$\{payg\}`;/);
  const css = read('console/console.css');
  assert.match(css, /\.pricing-member-mark \{/);
  assert.match(css, /\.c-member-note \{/);
});
