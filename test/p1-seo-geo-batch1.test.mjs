import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { renderModelCards } from '../src/models-data.mjs';
import { loadLiveData, renderModelsItemListJsonLd, transformLiveHtml } from '../scripts/prerender-live.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

test('renderModelCards emits <h3 class="model-card-title"> and zero <h2> tags', () => {
  const html = renderModelCards(
    { models: [{ model_id: 'glm-5.3-flash-uncensored', routable_provider_count: 1, serving_capable_provider_count: 1, state: 'online' }] },
    { usd_per_million_credits: 1, rows: { 'glm-5.3-flash-uncensored': { prompt_rate_per_mtok: 96000, completion_rate_per_mtok: 320000 } } },
    null,
    null,
  );
  assert.match(html, /<h3 class="model-card-title">/);
  assert.doesNotMatch(html, /<h2[\s>]/i);
});

test('transformLiveHtml pre-renders /models/ ItemList JSON-LD and live summary counts cleanly', async () => {
  const modelsHtml = readFileSync(join(ROOT, 'models', 'index.html'), 'utf8');
  const liveData = await loadLiveData({ offline: true });
  const transformed = transformLiveHtml(modelsHtml, liveData);

  const ldMatch = transformed.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(ldMatch, 'Expected ItemList JSON-LD injected into models/index.html');
  const parsed = JSON.parse(ldMatch[1]);
  assert.equal(parsed['@type'], 'ItemList');
  assert.ok(parsed.numberOfItems >= 1);
  assert.equal(parsed.itemListElement.length, parsed.numberOfItems);
  assert.equal(parsed.itemListElement[0].item['@type'], 'SoftwareApplication');
  assert.ok(Array.isArray(parsed.itemListElement[0].item.offers.priceSpecification));
  assert.equal(parsed.itemListElement[0].item.offers.priceSpecification[0].referenceQuantity.value, 1000000);

  const rowCount = (transformed.match(/class="pricing-row"/g) || []).length;
  const liveRowCount = (transformed.match(/class="pricing-row"[^>]*data-live="true"/g) || []).length;
  assert.ok(rowCount >= 1, 'Expected rendered pricing rows in models/index.html');
  assert.equal(parsed.numberOfItems, rowCount, 'ItemList numberOfItems must equal rendered pricing rows');
  assert.match(transformed, new RegExp(`data-models-summary-total><!--live:models-total-->${rowCount}<!--\\/live:models-total-->`));
  assert.match(transformed, new RegExp(`data-models-summary-live><!--live:models-live-->${liveRowCount}<!--\\/live:models-live-->`));
  assert.match(transformed, new RegExp(`<!--live:models-count-label-->Showing all ${rowCount} models<!--\\/live:models-count-label-->`));
  assert.doesNotMatch(transformed, /<strong data-models-summary-total>(?:<!--live:models-total-->)?—/);
  assert.doesNotMatch(transformed, /Loading pricing catalog/);

  const multiList = renderModelsItemListJsonLd([
    { id: 'deepseek-v4.1-flash-uncensored', name: 'DeepSeek V4.1 Uncensored', status: 'live', price: { prompt: '$0.096', completion: '$0.32' } },
    { id: 'deepseek-v4.1-flash-uncensored-tee', name: 'DeepSeek V4.1 TEE', status: 'live', price: { prompt: '$0.29', completion: '$1.19' } },
    { id: 'unpriced-model', name: 'Unpriced', status: 'live', price: null },
    { id: 'archived-model', name: 'Archived', status: 'off', price: { prompt: '$0.10', completion: '$0.20' } },
  ]);
  const multiParsed = JSON.parse(multiList.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(multiParsed.numberOfItems, 4);
  assert.equal(multiParsed.itemListElement[0].item.url, 'https://malibu.tech/models/deepseek-v4.1-flash-uncensored/');
  assert.equal(multiParsed.itemListElement[1].item.url, 'https://malibu.tech/models/deepseek-v4.1-flash-uncensored-tee/');
  assert.equal(multiParsed.itemListElement[1].item.offers.availability, 'https://schema.org/InStock');
  assert.deepEqual(
    multiParsed.itemListElement[1].item.offers.priceSpecification.map((s) => s.price),
    ['0.29', '1.19'],
  );
  assert.equal(multiParsed.itemListElement[2].item.offers, undefined);
  assert.equal(multiParsed.itemListElement[3].item.offers.availability, 'https://schema.org/OutOfStock');

  const emptyList = renderModelsItemListJsonLd([]);
  assert.match(emptyList, /"numberOfItems":0/);
});

test('public/openapi.json is valid OpenAPI 3.1.0, linked in llms.txt, and blog-drip.yml wires MALIBU_API_KEY fallback safely', () => {
  const openapi = JSON.parse(readFileSync(join(ROOT, 'public', 'openapi.json'), 'utf8'));
  assert.equal(openapi.openapi, '3.1.0');
  assert.equal(openapi.servers[0].url, 'https://api.malibu.tech');
  for (const p of ['/v1/models', '/v1/chat/completions', '/v1/messages', '/v1/signup/instant', '/v1/rate-card', '/v1/stats/models', '/v1/stats/routability']) {
    assert.ok(openapi.paths[p], `Missing OpenAPI path ${p}`);
  }

  const llms = readFileSync(join(ROOT, 'public', 'llms.txt'), 'utf8');
  assert.match(llms, /https:\/\/malibu\.tech\/openapi\.json/);

  const wf = readFileSync(join(ROOT, '.github', 'workflows', 'blog-drip.yml'), 'utf8');
  assert.doesNotMatch(wf, /[\u200B-\u200D\uFEFF]/);
  assert.match(wf, /model=opus/);
  assert.match(wf, /MALIBU_KEY:\s*\$\{\{\s*secrets\.MALIBU_API_KEY\s*\}\}/);
  assert.match(wf, /anthropic_api_key:\s*\$\{\{\s*needs\.preflight\.outputs\.use_malibu == 'true' && secrets\.MALIBU_API_KEY \|\| secrets\.ANTHROPIC_API_KEY\s*\}\}/);
  assert.match(wf, /uses:\s*anthropics\/claude-code-action@bbf0250c9672175517039bce8e01e0ec1dfc7b23/);
  assert.match(wf, /ANTHROPIC_BASE_URL:\s*\$\{\{\s*needs\.preflight\.outputs\.use_malibu == 'true'/);
  assert.match(wf, /\^\[A-Za-z0-9\._:-\]\+\$/);
  assert.match(wf, /--model "\$\{\{\s*needs\.preflight\.outputs\.model\s*\}\}"/);
  assert.match(wf, /fetch\("https:\/\/api\.malibu\.tech\/v1\/models"/);
});
