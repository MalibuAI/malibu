import assert from 'node:assert/strict';
import test from 'node:test';
import { buildLiveModelsList, enrichCatalogWithLiveModels } from '../console/catalog-helpers.mjs';
import { modelDisplayName } from '../j/network-routability.mjs';
import { shouldLoadKbf, unpricedCopy } from '../src/model-detail.mjs';
import {
  buildPricingCatalog,
  canonicalCatalogId,
  findCatalogItemBySlug,
  isAutoRoutingId,
  listPrice,
  modelPageSlug,
  neutralPriceLabel,
} from '../src/models-data.mjs';

const RATE = { prompt_rate_per_mtok: 75000, prompt_cache_hit_rate_per_mtok: 7500, completion_rate_per_mtok: 300000 };
const rateCard = {
  usd_per_million_credits: 1,
  rows: { 'zai-org/glm-5.3-flash': RATE, 'tencent/hy4.1-flash': RATE },
};
const liveModels = {
  data: [
    { id: 'glm-5.3-flash', available: true, owned_by: 'zai-org', routed: true },
    {
      id: 'glm-5.3-flash-free',
      available: true,
      owned_by: 'malibu',
      routed: true,
      free_access: { min_tier: 'test_drive', requires: 'verified_account', paid_alternative: 'glm-5.3-flash' },
    },
    { id: 'hy4.1-flash', aliases: ['tencent/hy4.1-flash'], available: true, owned_by: 'tencent', routed: true },
    { id: 'brand-new-model', available: true, owned_by: 'malibu', routed: true },
    { id: 'malibu/auto', object: 'model', owned_by: 'malibu', auto_routing_preset: true },
  ],
};
const page = buildPricingCatalog({ rateCard, liveModels, includeUnpriced: true });
const onPage = (id) => findCatalogItemBySlug(page, modelPageSlug(id));

test('every model the Console lists has a model page', () => {
  const priced = buildPricingCatalog({ rateCard, liveModels });
  const listed = buildLiveModelsList({
    modelsResp: liveModels,
    enrichedPricedItems: enrichCatalogWithLiveModels(priced, liveModels, canonicalCatalogId),
    canonicalize: canonicalCatalogId,
    modelDisplayName,
    allowCatalogFallback: false,
    lookupPrice: (entry) => listPrice(rateCard, entry.id),
  }).filter((it) => it.status !== 'off');
  assert.equal(listed.length, liveModels.data.length);
  for (const item of listed) {
    assert.equal(onPage(item.id)?.id, item.id, `${item.id} has no model page`);
  }
});

test('price lists still leave out models without a price', () => {
  const ids = buildPricingCatalog({ rateCard, liveModels }).map((it) => it.id);
  for (const id of ['malibu/auto', 'glm-5.3-flash-free', 'brand-new-model']) assert.ok(!ids.includes(id), id);
});

test('an unlisted or offline model without a price has no page', () => {
  assert.equal(findCatalogItemBySlug(page, 'no-such-model'), null);
  const off = buildPricingCatalog({
    rateCard,
    liveModels: { data: [{ id: 'gone-model', available: false, routed: true }] },
    includeUnpriced: true,
  });
  assert.equal(findCatalogItemBySlug(off, 'gone-model'), null);
});

test('hy4.1-flash gets the price of its tencent/ rate card row', () => {
  assert.equal(listPrice(rateCard, 'hy4.1-flash')?.prompt, '$0.075');
  assert.equal(unpricedCopy(onPage('hy4.1-flash')), null);
});

test('the page says why a model has no price', () => {
  assert.equal(unpricedCopy(onPage('glm-5.3-flash')), null);
  const free = unpricedCopy(onPage('glm-5.3-flash-free'));
  assert.equal(free.price, 'Free');
  assert.equal(free.priceSub, '25 requests/day');
  const auto = unpricedCopy(onPage('malibu/auto'));
  assert.equal(auto.price, 'Varies');
  assert.match(auto.quotaSub, /rate of the model that answers/);
  // A missing price must never read as free.
  assert.equal(unpricedCopy(onPage('brand-new-model')).price, null);
});

test('rows without a discount are labelled by how they are priced', () => {
  assert.equal(neutralPriceLabel(onPage('malibu/auto')), 'Varies by model');
  assert.equal(neutralPriceLabel(onPage('glm-5.3-flash-free')), 'Free');
  assert.equal(neutralPriceLabel(onPage('glm-5.3-flash')), 'Direct rate');
});

test('Auto presets are recognised and load no checks of their own', () => {
  for (const id of ['auto', 'malibu/auto', 'malibu/auto-coding']) {
    assert.ok(isAutoRoutingId(id), id);
    assert.equal(shouldLoadKbf(id), false, id);
  }
  for (const id of ['autoglm-9b', 'openrouter/auto', 'glm-5.3-flash']) assert.ok(!isAutoRoutingId(id), id);
});
