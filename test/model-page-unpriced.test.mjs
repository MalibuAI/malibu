import assert from 'node:assert/strict';
import test from 'node:test';
import { buildLiveModelsList, enrichCatalogWithLiveModels } from '../console/catalog-helpers.mjs';
import { modelDisplayName } from '../j/network-routability.mjs';
import { resolveModelPage, shouldLoadKbf, unpricedCopy } from '../src/model-detail.mjs';
import {
  buildPricingCatalog,
  canonicalCatalogId,
  isAutoRoutingId,
  listPrice,
  modelPageSlug,
  neutralPriceLabel,
} from '../src/models-data.mjs';
import { parseFreeAccess } from '../console/free-access-helpers.mjs';
import { markFallbackRateCard } from '../src/rate-card-source.mjs';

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
const show = (slug, feeds = {}) => resolveModelPage({ rateCard, liveModels, ...feeds }, slug);
const onPage = (id) => show(modelPageSlug(id)).item;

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
  assert.equal(show('no-such-model').view, 'notFound');
  const off = { data: [{ id: 'gone-model', available: false, routed: true }] };
  assert.equal(show('gone-model', { liveModels: off }).view, 'notFound');
});

test('prices that failed to load are never shown as a missing or free price', () => {
  const plainOnly = markFallbackRateCard({ usd_per_million_credits: 1, rows: { other: RATE } });
  for (const card of [null, plainOnly]) {
    for (const slug of ['glm-5.3-flash', 'hy4.1-flash', 'brand-new-model']) {
      assert.equal(show(slug, { rateCard: card }).view, 'loadError', slug);
    }
    assert.equal(show('auto', { rateCard: card }).view, 'detail');
    assert.equal(show('glm-5.3-flash-free', { rateCard: card }).view, 'detail');
  }
  // An alias on the free twin must not make the paid model free.
  const [paid, free] = liveModels.data;
  const aliased = { data: [{ ...free, aliases: [paid.id] }, paid] };
  assert.equal(show(paid.id, { liveModels: aliased, rateCard: null }).view, 'loadError');
  assert.equal(show('auto', { liveModels: null }).view, 'loadError');
});

test('router rows that only alias a media model never become a text page', () => {
  const routerStats = {
    models: [
      { id: 'google/nano-banana-pro', modality: 'image' },
      { id: 'google/gemini-omni-flash-1-1-text-to-video', modality: 'video' },
    ],
  };
  for (const feed of [liveModels, null]) {
    for (const slug of ['nano-banana-pro', 'gemini-omni-flash-1-1-text-to-video']) {
      const { item } = show(slug, { liveModels: feed, routerStats });
      assert.ok(!item || item.mediaStudio, slug);
    }
  }
});

test('a priced model keeps its page when an unpriced id shares its slug', () => {
  const clash = { data: [{ id: 'other/hy4.1-flash', available: true, routed: true }, ...liveModels.data] };
  assert.equal(show('hy4.1-flash', { liveModels: clash }).item.id, 'hy4.1-flash');
  const autos = { data: [{ id: 'other/auto', available: true, routed: true }, ...liveModels.data] };
  assert.equal(show('auto', { liveModels: autos }).item.id, 'malibu/auto');
});

test('free access fails closed on names every object has', () => {
  assert.equal(parseFreeAccess({ free_access: { min_tier: 'constructor' } }), null);
  assert.equal(parseFreeAccess({ free_access: { requires: 'constructor' } }), null);
});

test('hy4.1-flash gets the price of its tencent/ rate card row', () => {
  assert.equal(listPrice(rateCard, 'hy4.1-flash')?.prompt, '$0.075');
  assert.equal(unpricedCopy(onPage('hy4.1-flash')), null);
});

test('the page says why a model has no price', () => {
  assert.equal(unpricedCopy(onPage('glm-5.3-flash')), null);
  const free = unpricedCopy(onPage('glm-5.3-flash-free'));
  assert.equal(free.price, 'Free');
  assert.equal(free.priceSub, 'From 25 requests/day');
  assert.equal(free.quotaTitle, 'From 25 requests/day');
  assert.equal(free.quotaSub, 'Any verified account');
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
  for (const id of ['autoglm-9b', 'auto-glm-9b', 'openrouter/auto', 'glm-5.3-flash']) assert.ok(!isAutoRoutingId(id), id);
});
