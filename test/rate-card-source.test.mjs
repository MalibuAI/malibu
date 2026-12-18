import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { isFallbackRateCard, loadRateCard, RATE_CARD_MERGED_PATH, RATE_CARD_PATH } from '../src/rate-card-source.mjs';

const { API_ORIGIN, loadCatalogInputs } = createRequire(import.meta.url)('../api/_catalog.js');

const signed = { version: 'v', rows: { default: {}, 'native/model': {} } };
const merged = { version: 'v', rows: { default: {}, 'native/model': {}, 'routed/model': {} } };

test('reads the merged view first', async () => {
  const seen = [];
  const card = await loadRateCard(async (url) => { seen.push(url); return merged; }, 'https://api.example');
  assert.equal(card, merged);
  assert.equal(isFallbackRateCard(card), false);
  assert.deepEqual(seen, [`https://api.example${RATE_CARD_MERGED_PATH}`]);
});

test('falls back to the plain card when the merged view fails or has no rows', async () => {
  for (const failure of [() => { throw new Error('429'); }, () => null, () => ({ error: {} }), () => ({ rows: {} })]) {
    const seen = [];
    const card = await loadRateCard(async (url) => {
      seen.push(url);
      return url.endsWith(RATE_CARD_MERGED_PATH) ? failure() : signed;
    });
    assert.equal(card, signed);
    assert.equal(isFallbackRateCard(card), true);
    assert.deepEqual(seen, [RATE_CARD_MERGED_PATH, RATE_CARD_PATH]);
  }
});

test('a plain-card failure still rejects', async () => {
  await assert.rejects(loadRateCard(async () => { throw new Error('down'); }));
});

test('api/_catalog.js reads the merged view first and falls back to the plain card', async () => {
  const feeds = (rateCards) => async (url) => {
    if (url.startsWith(`${API_ORIGIN}/v1/rate-card`)) return rateCards[url.slice(API_ORIGIN.length)] ?? null;
    if (url.endsWith('/v1/models')) return { data: [] };
    return null;
  };
  let inputs = await loadCatalogInputs({ fetchJson: feeds({ [RATE_CARD_MERGED_PATH]: merged, [RATE_CARD_PATH]: signed }) });
  assert.equal(inputs.rateCard, merged);
  for (const bad of [null, { rows: {} }, { error: {} }]) {
    inputs = await loadCatalogInputs({ fetchJson: feeds({ [RATE_CARD_MERGED_PATH]: bad, [RATE_CARD_PATH]: signed }) });
    assert.equal(inputs.rateCard, signed);
  }
  const throwingMerged = async (url) => {
    if (url.endsWith(RATE_CARD_MERGED_PATH)) throw new Error('429');
    return feeds({ [RATE_CARD_PATH]: signed })(url);
  };
  inputs = await loadCatalogInputs({ fetchJson: throwingMerged });
  assert.equal(inputs.rateCard, signed);
});
