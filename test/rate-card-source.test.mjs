import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadRateCard, RATE_CARD_MERGED_PATH, RATE_CARD_PATH } from '../src/rate-card-source.mjs';

const signed = { version: 'v', rows: { default: {}, 'native/model': {} } };
const merged = { version: 'v', rows: { default: {}, 'native/model': {}, 'routed/model': {} } };

test('reads the merged view first', async () => {
  const seen = [];
  const card = await loadRateCard(async (url) => { seen.push(url); return merged; }, 'https://api.example');
  assert.equal(card, merged);
  assert.deepEqual(seen, [`https://api.example${RATE_CARD_MERGED_PATH}`]);
});

test('falls back to the plain card when the merged view fails or has no rows', async () => {
  for (const failure of [() => { throw new Error('429'); }, () => null, () => ({ error: {} })]) {
    const seen = [];
    const card = await loadRateCard(async (url) => {
      seen.push(url);
      return url.endsWith(RATE_CARD_MERGED_PATH) ? failure() : signed;
    });
    assert.equal(card, signed);
    assert.deepEqual(seen, [RATE_CARD_MERGED_PATH, RATE_CARD_PATH]);
  }
});

test('a plain-card failure still rejects', async () => {
  await assert.rejects(loadRateCard(async () => { throw new Error('down'); }));
});
