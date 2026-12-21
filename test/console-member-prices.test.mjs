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
  assert.match(models, /memberNote = rateCard \? memberDisplayNoteText\(rateCard\) : '';/);
  assert.match(models, /filtered\.some\(\(it\) => it\.price\?\.memberDiscountBps\) \? `<p class="c-member-note">\$\{esc\(memberNote\)\}<\/p>`/);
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
