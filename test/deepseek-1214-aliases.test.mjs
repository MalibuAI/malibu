import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalCatalogId } from '../src/models-data.mjs';

// deepseek-v4.1-flash-abliterated is the upstream id the 1214 Uncensored
// service accepts; the Fast service's 1017-era ids roll up under it instead.
test('DeepSeek uncensored router aliases roll up to the service that serves them', () => {
  assert.equal(canonicalCatalogId('deepseek-v4.1-flash-abliterated'), 'deepseek-v4.1-flash-1214-uncensored');
  assert.equal(canonicalCatalogId('deepseek-v4.1-flash-1017-uncensored'), 'deepseek-v4.1-flash-uncensored');
  assert.equal(canonicalCatalogId('deepseek-v4-1-flash-1017-uncensored'), 'deepseek-v4.1-flash-uncensored');
  assert.equal(canonicalCatalogId('deepseek-v4.1-flash-uncensored-tee'), 'deepseek-v4.1-flash-uncensored-tee');
});
