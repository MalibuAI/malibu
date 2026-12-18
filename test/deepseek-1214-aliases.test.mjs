import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalCatalogId } from '../src/models-data.mjs';

// The 1017-era ids now serve the 1214 Fast build and roll up under it; the TEE model stays apart.
test('DeepSeek uncensored router aliases roll up to the service that serves them', () => {
  assert.equal(canonicalCatalogId('deepseek-v4.1-flash-1017-uncensored'), 'deepseek-v4.1-flash-uncensored');
  assert.equal(canonicalCatalogId('deepseek-v4-1-flash-1017-uncensored'), 'deepseek-v4.1-flash-uncensored');
  assert.equal(canonicalCatalogId('deepseek-v4.1-flash-1214-uncensored-tee'), 'deepseek-v4.1-flash-1214-uncensored-tee');
});

test('retired TEE ids resolve to the 1214 TEE SKU', () => {
  assert.equal(canonicalCatalogId('deepseek-v4.1-flash-uncensored-tee'), 'deepseek-v4.1-flash-1214-uncensored-tee');
  assert.equal(canonicalCatalogId('deepseek/deepseek-v4.1-flash-uncensored-tee'), 'deepseek-v4.1-flash-1214-uncensored-tee');
});
