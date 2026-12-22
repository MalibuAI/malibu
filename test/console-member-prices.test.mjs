import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('Console price displays read the member display rate card, spend estimates do not', () => {
  const api = read('console/api.js');
  assert.match(api, /export async function getDisplayRateCard\(\)[\s\S]*?loadDisplayRateCard\(/);
  assert.match(api, /export async function getRateCard\(\)[\s\S]*?loadRateCard\(/);
  // The chat picker shows the member price with the "*" and a visible
  // note on who gets it, and falls back to pay-as-you-go. Spend estimates stay pay-as-you-go.
  const index = read('console/index.html');
  assert.match(index, /listPrice\(displayRateCard, modelEl\.value\)/);
  assert.match(index, /per M\$\{memberPriceMarkHtml\(price\)\}<span class="price-note">/);
  assert.match(index, /formatModelPrice\(modelEl\.value, rateCard\)/);
  assert.match(index, /estimateLocalSpendUsd\(30, rateCard\)/);
  assert.doesNotMatch(api, /member_discount_bps/);
});

test('Console models table marks member models by the name and adds the note', () => {
  const models = read('console/views/models.js');
  assert.match(models, /getDisplayRateCard\(\)\.catch\(\(\) => null\)/);
  assert.doesNotMatch(models, /getRateCard\(/);
  assert.match(models, /<a class="pricing-row-link" href="\$\{esc\(pageHref\)\}"[^>]*>\$\{esc\(item\.name\)\}<\/a>\$\{memberPriceMarkHtml\(item\.price\)\}/);
  assert.match(models, /memberNote = rateCard \? memberDisplayNoteText\(rateCard\) : '';/);
  assert.match(models, /const showNote = Boolean\(memberNote && filtered\.some\(\(it\) => it\.price\?\.memberDiscountBps\)\);/);
  const css = read('console/console.css');
  assert.match(css, /\.pricing-member-mark \{/);
  assert.match(css, /\.c-member-note \{/);
});

test('a failed catalog or rate card leaves the Console table on pay-as-you-go with no note', async () => {
  const { loadDisplayRateCard, memberDisplayNoteText } = await import('../src/member-display-prices.mjs');
  const { listPrice } = await import('../src/models-data.mjs');
  const FLASH = 'deepseek/deepseek-v4.1-flash-1214';
  const rateCard = { usd_per_million_credits: 1, rows: { [FLASH]: { prompt_rate_per_mtok: 99000, completion_rate_per_mtok: 395000 } } };
  const getJson = async (url) => {
    if (url.includes('/v1/plans/catalog')) throw new Error('plans catalog 503');
    return rateCard;
  };
  // The catalog fails: the plain card comes back, pay-as-you-go, no mark, no note.
  const card = await loadDisplayRateCard(getJson, '/api/mp');
  const price = listPrice(card, FLASH);
  assert.equal(price.prompt, '$0.099');
  assert.equal(price.memberDiscountBps, undefined);
  assert.equal(memberDisplayNoteText(card), '');
  // The rate card fails too: getDisplayRateCard().catch(() => null) gives null, and the helper is null-safe.
  assert.equal(memberDisplayNoteText(null), '');
  assert.equal(memberDisplayNoteText(undefined), '');
});

test('on phones the picker note wraps under the price and takes no width from the model select', () => {
  const html = readFileSync(new URL('../console/index.html', import.meta.url), 'utf8');
  assert.match(html, /@media \(max-width: 820px\) \{\s*\.model-pick:not\(\.effort-pick\) \{ height: auto;[^}]*\}\s*\.model-pick \.price-note \{ width: 0; min-width: 100%; white-space: normal;/);
});
