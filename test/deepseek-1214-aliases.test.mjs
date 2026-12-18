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

// api.malibu.tech /v1/rate-card keys this row by its bare id (no vendor prefix), like gemini-4-neon;
// the build-time snapshot must use the same key so exact-key lookups match live data.
test('snapshot rate card keys the TEE row by the bare id the live rate card uses', async () => {
  const { readFile } = await import('node:fs/promises');
  const snap = JSON.parse(await readFile(new URL('../src/data/live-snapshot.json', import.meta.url), 'utf8'));
  const text = JSON.stringify(snap);
  assert.ok(text.includes('"deepseek-v4.1-flash-1214-uncensored-tee":{"completion_rate_per_mtok":1790000'));
  assert.ok(!text.includes('deepseek/deepseek-v4.1-flash-1214-uncensored-tee'));
  assert.ok(!text.includes('deepseek-v4.1-flash-uncensored-tee'));
});
