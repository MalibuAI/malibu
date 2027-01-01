import test from 'node:test';
import assert from 'node:assert/strict';

import {
  MEDIA_MODEL_CATALOG,
  buildPricingCatalog,
  buildUnifiedCatalog,
  consoleTryHref,
  mediaPriceFromLive,
  mediaPriceText,
  mediaSnippets,
  renderModelCards,
  renderPricingTable,
} from '../src/models-data.mjs';
import { formatMediaUsd } from '../console/catalog-helpers.mjs';

const LIVE = {
  object: 'list',
  data: [
    {
      id: 'gpt-image-2',
      object: 'model',
      modality: 'image',
      available: true,
      capabilities: { image_generation: true, edits: false, sizes: ['1024x1024', '1536x1024'], qualities: ['low', 'high'], max_images: 4 },
      pricing: {
        currency: 'usd',
        unit: 'image',
        per_image_usd: 0.011,
        per_image_usd_by_size: { '1024x1024': { low: 0.011, high: 0.167 }, '1536x1024': { low: 0.016, high: 0.25 } },
      },
    },
    {
      id: 'gpt-image-2-edit',
      object: 'model',
      modality: 'image',
      available: true,
      capabilities: { image_generation: true, edits: true, sizes: ['1024x1024'], qualities: ['low'], max_images: 4 },
    },
    {
      id: 'kling-3',
      object: 'model',
      modality: 'video',
      available: true,
      capabilities: { video_generation: true, sizes: ['1280x720'], seconds: [5, 10], input_reference: true },
      pricing: {
        currency: 'usd',
        unit: 'second',
        per_second_usd: 0.08,
        per_second_usd_by_resolution: { '1280x720': 0.08 },
        usd_by_resolution_seconds: { '1280x720': { 5: 0.4, 10: 0.8 } },
      },
    },
  ],
};

test('MEDIA_MODEL_CATALOG names the sixteen media studio models', () => {
  assert.deepEqual(MEDIA_MODEL_CATALOG.map((m) => m.id), [
    'gpt-image-2',
    'gpt-image-2-edit',
    'kling-3',
    'kling-4.5-preview',
    'wan-3',
    'seedance-2.5',
    'seedance-2.0',
    'seedance-2.0-fast',
    'minimax-h3',
    'wan-3-prime',
    'seedance-2.5-flash',
    'veo-3.1-fast',
    'gemini-omni-flash-1.1',
    'happyhorse-1.1',
    'ltx-2.5-pro',
    'happywan-prime',
  ]);
  assert.deepEqual(MEDIA_MODEL_CATALOG.map((m) => m.modality), [
    'image',
    'image',
    'video',
    'video',
    'video',
    'video',
    'video',
    'video',
    'video',
    'video',
    'video',
    'video',
    'video',
    'video',
    'video',
    'video',
  ]);
});

test('media prices come from GET /v1/models pricing', () => {
  const image = mediaPriceFromLive(LIVE.data[0]);
  assert.deepEqual(image, { unit: 'image', from: 0.011, uniform: false });
  assert.equal(mediaPriceText(image), 'From $0.011 / image');

  const video = mediaPriceFromLive(LIVE.data[2]);
  assert.deepEqual(video, { unit: 'second', from: 0.08, uniform: true });
  assert.equal(mediaPriceText(video), '$0.08 / s');

  assert.equal(mediaPriceFromLive(LIVE.data[1]), null);
  assert.equal(mediaPriceFromLive({ pricing: { unit: 'second', per_second_usd: 0 } }), null);
  assert.equal(mediaPriceText(null), 'Price shown in Console');
});

test('media studio models link to the image and video studios', () => {
  assert.equal(consoleTryHref({ id: 'gpt-image-2', modality: 'image' }), '/console/images/?model=gpt-image-2');
  assert.equal(consoleTryHref({ id: 'seedance-2.5', modality: 'video' }), '/console/videos/?model=seedance-2.5');
  assert.equal(consoleTryHref('gpt-image-2'), '/console/?model=gpt-image-2');
});

test('unified catalog lists live media models and keeps unlisted ones as off', () => {
  const items = buildUnifiedCatalog({ liveModels: LIVE });
  const byId = new Map(items.map((it) => [it.id, it]));
  assert.equal(byId.get('gpt-image-2').status, 'live');
  assert.equal(byId.get('kling-3').mediaCaps.input_reference, true);
  assert.equal(byId.get('wan-3').status, 'off');
  assert.equal(byId.get('wan-3').mediaPrice, null);

  const liveOnly = buildUnifiedCatalog({ liveModels: LIVE, includeOffline: false });
  assert.equal(liveOnly.some((it) => it.id === 'wan-3'), false);
});

test('pricing table and cards render media rows with one price cell and studio links', () => {
  const items = buildPricingCatalog({ liveModels: LIVE });
  assert.ok(items.some((it) => it.id === 'gpt-image-2-edit'), 'unpriced media models are still listed');

  const table = renderPricingTable(null, null, null, LIVE);
  assert.match(table, /<td class="pricing-cell-num pricing-cell-media" colspan="3" data-label="Price"><span class="pricing-price-main">From \$0\.011 \/ image<\/span><\/td>/);
  assert.match(table, /colspan="3" data-label="Price"><span class="pricing-price-main">\$0\.08 \/ s<\/span>/);
  assert.match(table, /data-model-href="\/models\/kling-3\/"/);
  assert.doesNotMatch(table, /pricing-cell-caps|Try in Console/);

  const klingRow = table.match(/<tr[^>]*data-model-slug="kling-3"[\s\S]*?<\/tr>/)?.[0] || '';
  assert.match(klingRow, /pricing-live-dot" title="Live now"/);
  const wanRow = table.match(/<tr[^>]*data-model-slug="wan-3"[\s\S]*?<\/tr>/)?.[0] || '';
  assert.match(wanRow, /pricing-catalog-dot" aria-hidden="true"/);
  assert.doesNotMatch(wanRow, /pricing-live-dot|title="Live now"|aria-label="Live now"|pricing-busy-dot/);

  const cards = renderModelCards(null, null, null, LIVE);
  assert.match(cards, /href="\/console\/videos\/\?model=kling-3"/);
  assert.match(cards, /title="Accepts a start frame image">Start frame</);
  assert.doesNotMatch(cards, /href="\/console\/videos\/\?model=wan-3"/, 'no studio link for a model that is off');
  assert.match(cards, /href="\/console\/images\/\?model=gpt-image-2">Try in Console →/);
  assert.match(cards, /<dt>List price<\/dt><dd>\$0\.08 \/ s<\/dd>/);
});

test('video models that take a start frame say so in their summary', () => {
  const items = buildUnifiedCatalog({ liveModels: LIVE });
  assert.equal(items.find((i) => i.id === 'kling-3').summary, 'Video generation from a text prompt or start frame image.');
  assert.equal(items.find((i) => i.id === 'wan-3').summary, 'Video generation from a text prompt.');
});

test('media snippets call the endpoint the model serves', () => {
  const edit = mediaSnippets({ id: 'gpt-image-2-edit', modality: 'image', mediaCaps: { edits: true, sizes: ['1024x1024'] } });
  assert.match(edit.curl, /\/images\/edits/);
  assert.match(edit.curl, /-F image="@input\.png/);
  assert.match(edit.python, /client\.images\.edit\(/);
  assert.match(edit.typescript, /client\.images\.edit\(/);
  const gen = mediaSnippets({ id: 'gpt-image-2', modality: 'image', mediaCaps: { sizes: ['1024x1024'] } });
  assert.match(gen.curl, /\/images\/generations/);
  const vid = mediaSnippets({ id: 'kling-3', modality: 'video', mediaCaps: { sizes: ['1280x720'], seconds: [5] } });
  assert.match(vid.curl, /\/videos /);
});

test('formatMediaUsd shows exact micro-dollar prices and never a bare "$0."', () => {
  assert.equal(formatMediaUsd(0.011), '$0.011');
  assert.equal(formatMediaUsd(0.005), '$0.005');
  assert.equal(formatMediaUsd(0.00005), '$0.00005');
  assert.equal(formatMediaUsd(0.00001), '$0.00001');
  assert.equal(formatMediaUsd(0.000123), '$0.000123');
  assert.equal(formatMediaUsd(0.0000001), '< $0.000001');
  assert.equal(formatMediaUsd(0.4), '$0.40');
  assert.equal(formatMediaUsd(0), '$0.00');
  assert.equal(formatMediaUsd(-1), '');
});
