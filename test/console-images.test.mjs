import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  MAX_IMAGE_PROMPT_BYTES,
  buildImageEditFormData,
  buildImageGenerationPayload,
  estimateImageCostUsd,
  imageUnitPriceUsd,
  extractImageModels,
  formatImageError,
  pickImageModelForMode,
  safeB64ImageSrc,
  supportsImageEdits,
  validateEditUploadFiles,
} from '../console/images-helpers.mjs';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('extractImageModels filters GET /v1/models to image-capable models only', () => {
  const models = extractImageModels({
    data: [
      { id: 'zai-org/glm-5.3-flash', modality: 'text', capabilities: ['chat', 'tools'] },
      { id: 'qwen/qwen3-vl-8b', modality: 'text', capabilities: ['chat', 'vision'] },
      {
        id: 'flux-1.1-pro',
        name: 'FLUX 1.1 Pro',
        modality: 'image',
        sizes: ['1024x1024', '1536x1024'],
        qualities: ['standard', 'hd'],
        max_images: 4,
        edits: false,
        price_per_image_usd: 0.04,
      },
      {
        id: 'gpt-image-1',
        capabilities: ['image_generation'],
        max_images: 32, // clamped to 16
      },
    ],
  });
  assert.equal(models.length, 2);
  assert.equal(models[0].id, 'flux-1.1-pro');
  assert.deepEqual(models[0].sizes, ['1024x1024', '1536x1024']);
  assert.equal(models[0].edits, false);
  assert.equal(models[0].pricePerImageUsd, 0.04);

  assert.equal(models[1].id, 'gpt-image-1');
  assert.equal(models[1].maxImages, 16);
  assert.equal(models[1].edits, true);
});

test('buildImageGenerationPayload enforces b64_json, bounds, and omits empty fields', () => {
  const payload = buildImageGenerationPayload({
    model: 'gpt-image-1',
    prompt: 'A quiet coastal pier at dawn',
    n: 99,
    size: '1024x1024',
    quality: 'high',
    outputFormat: 'webp',
    background: '',
    style: '',
    maxImages: 4,
  });
  assert.deepEqual(payload, {
    model: 'gpt-image-1',
    prompt: 'A quiet coastal pier at dawn',
    n: 4,
    response_format: 'b64_json',
    size: '1024x1024',
    quality: 'high',
    output_format: 'webp',
  });
  assert.equal('background' in payload, false);
  assert.equal('style' in payload, false);

  assert.throws(() => buildImageGenerationPayload({ model: '', prompt: 'hi' }), /Select an image model/);
  assert.throws(() => buildImageGenerationPayload({ model: 'm', prompt: '   ' }), /Enter a prompt/);
  assert.throws(
    () => buildImageGenerationPayload({ model: 'm', prompt: 'a'.repeat(MAX_IMAGE_PROMPT_BYTES + 1) }),
    /at most 4,000 bytes/,
  );
  // Bytes, not characters: 2,001 two-byte characters are over the bound.
  assert.throws(
    () => buildImageGenerationPayload({ model: 'm', prompt: '\u00e9'.repeat(2001) }),
    /at most 4,000 bytes/,
  );
});

test('validateEditUploadFiles and buildImageEditFormData enforce gateway multipart rules', () => {
  const png = new File([new Uint8Array([137, 80, 78, 71])], 'input.png', { type: 'image/png' });
  const bad = new File([new Uint8Array([1, 2, 3])], 'doc.pdf', { type: 'application/pdf' });

  assert.throws(() => validateEditUploadFiles([]), /at least one/i);
  assert.throws(() => validateEditUploadFiles([bad]), /Unsupported image type/);
  // At most 4 images, the mask included.
  validateEditUploadFiles([png, png, png, png]);
  validateEditUploadFiles([png, png, png], png);
  assert.throws(() => validateEditUploadFiles([png, png, png, png, png]), /At most 4 images/);
  assert.throws(() => validateEditUploadFiles([png, png, png, png], png), /mask included/);

  const fd = buildImageEditFormData({
    model: 'gpt-image-1',
    prompt: 'Make the sky coral',
    n: 2,
    size: '1024x1024',
    quality: 'medium',
    outputFormat: 'png',
    background: 'transparent',
    images: [png],
  });
  assert.equal(fd.get('model'), 'gpt-image-1');
  assert.equal(fd.get('response_format'), 'b64_json');
  assert.equal(fd.get('n'), '2');
  assert.equal(fd.get('background'), 'transparent');
  assert.equal(fd.has('style'), false, 'gateway parseImageEdit rejects style field');
});

test('safeB64ImageSrc validates base64 and output format strictly', () => {
  assert.equal(safeB64ImageSrc('iVBORw0KGgo=', 'png'), 'data:image/png;base64,iVBORw0KGgo=');
  assert.equal(safeB64ImageSrc('abc123==', 'jpeg'), 'data:image/jpeg;base64,abc123==');
  assert.equal(safeB64ImageSrc('<script>alert(1)</script>', 'png'), '');
  assert.equal(safeB64ImageSrc('', 'png'), '');
});

test('formatImageError maps gateway media error codes cleanly', () => {
  const bal = formatImageError({ code: 'insufficient_balance' });
  assert.equal(bal.showBillingCta, true);

  const budget = formatImageError({ code: 'key_budget_exceeded' });
  assert.equal(budget.showKeysCta, true);
  assert.equal(budget.showBillingCta, false);

  const unconf = formatImageError({ code: 'media_charge_unconfirmed', requestId: 'img_123' });
  assert.equal(unconf.showChargesLookup, true);
  assert.match(unconf.detail, /img_123/);

  const notFound = formatImageError({ code: 'image_model_not_found' });
  assert.match(notFound.title, /No image generation model/);

  assert.equal(estimateImageCostUsd({ pricePerImageUsd: 0.04, maxImages: 4 }, 3), 0.12);
  assert.equal(estimateImageCostUsd({ pricePerImageUsd: null, maxImages: 4 }, 3), null);
});

test('Console routes, workspace, Vite config, and copy stay wired and slop-free', async () => {
  const [workspace, consoleHtml, stubHtml, viteCfg, viewSrc, helpersSrc] = await Promise.all([
    read('console/workspace.js'),
    read('console/index.html'),
    read('console/images/index.html'),
    read('vite.config.js'),
    read('console/views/images.js'),
    read('console/images-helpers.mjs'),
  ]);

  assert.match(workspace, /^\s*images,/m);
  assert.match(consoleHtml, /data-workspace="studio"/);
  const groups = await read('console/workspace-groups.mjs');
  assert.match(groups, /studio: \{ title: 'Studio', tabs: \[\['images', 'Images'\]/);
  assert.match(stubHtml, /params\.set\('view', 'images'\)/);
  assert.ok(viteCfg.includes("'console/images/index.html'"));

  for (const src of [viewSrc, helpersSrc]) {
    assert.equal(/[—–]/.test(src), false, 'no em/en dashes in user-facing UI modules');
    assert.equal(/streamvc|macprovider/i.test(src), false, 'no internal/retired brand names');
  }
});

// Live lineup: gpt-image-2 generates only, gpt-image-2-edit takes edits.
const LIVE_IMAGE_MODELS = [
  { id: 'gpt-image-2', edits: false },
  { id: 'gpt-image-2-edit', edits: true },
];

test('Edit mode selects an edit-capable model and Generate restores the previous one', () => {
  assert.equal(supportsImageEdits({ id: 'a', edits: false }), false);
  assert.equal(supportsImageEdits({ id: 'b', edits: true }), true);
  assert.equal(supportsImageEdits(null), false);

  // Entering Edit from the generation-only model picks the edit model.
  assert.equal(pickImageModelForMode(LIVE_IMAGE_MODELS, 'edit', 'gpt-image-2'), 'gpt-image-2-edit');
  // An already edit-capable selection is kept.
  assert.equal(pickImageModelForMode(LIVE_IMAGE_MODELS, 'edit', 'gpt-image-2-edit'), 'gpt-image-2-edit');
  // Back in Generate, the model chosen before Edit comes back.
  assert.equal(pickImageModelForMode(LIVE_IMAGE_MODELS, 'generate', 'gpt-image-2-edit', 'gpt-image-2'), 'gpt-image-2');
  // Without a remembered model, Generate keeps the selection.
  assert.equal(pickImageModelForMode(LIVE_IMAGE_MODELS, 'generate', 'gpt-image-2-edit', ''), 'gpt-image-2-edit');
  // A remembered model that is no longer live is ignored.
  assert.equal(pickImageModelForMode(LIVE_IMAGE_MODELS, 'generate', 'gpt-image-2-edit', 'gone'), 'gpt-image-2-edit');
  // No edit-capable model: Edit leaves the selection alone.
  assert.equal(pickImageModelForMode([{ id: 'g', edits: false }], 'edit', 'g'), 'g');
  assert.equal(pickImageModelForMode([], 'edit', ''), '');
});

test('image view keeps Edit enabled while any model accepts edits and discovers media models', async () => {
  const src = await read('console/views/images.js');
  assert.match(src, /editBtn\.disabled = imageModels\.length > 0 && !imageModels\.some\(supportsImageEdits\)/);
  assert.doesNotMatch(src, /editBtn\.disabled = !editsSupported/);
  assert.match(src, /pickImageModelForMode\(imageModels, mode, selectedModelId, modelBeforeEdit\)/);
  assert.match(src, /await listMediaModels\(\)/);
  assert.doesNotMatch(src, /await listModels\(\)/);
});

test('image estimates follow the gateway size/quality price table', () => {
  const [m] = extractImageModels({ data: [{
    id: 'gpt-image-2', modality: 'image', capabilities: { image_generation: true, sizes: ['1024x1024', '1536x1024'], qualities: ['low', 'medium', 'high'], max_images: 4 },
    pricing: { currency: 'usd', unit: 'image', per_image_usd: 0.02, per_image_usd_by_size: {
      '1024x1024': { low: 0.02, medium: 0.06, high: 0.19 },
      '1536x1024': { low: 0.02, medium: 0.06, high: 'x' },
    } },
  }] });
  assert.equal(imageUnitPriceUsd(m, { size: '1024x1024', quality: 'high' }), 0.19);
  assert.equal(estimateImageCostUsd(m, 3, { size: '1024x1024', quality: 'medium' }), 0.18);
  assert.equal(estimateImageCostUsd(m, 1, {}), 0.02, 'defaults to the first size and quality');
  // A missing or invalid cell is no estimate, never the "from" price.
  assert.equal(estimateImageCostUsd(m, 1, { size: '1536x1024', quality: 'high' }), null);
  assert.equal(estimateImageCostUsd(m, 1, { size: '1024x1536', quality: 'low' }), null);
});

test('formatImageError maps routed_model_billing_unsupported to a friendly billing CTA', () => {
  const err = formatImageError({ status: 403, code: 'routed_model_billing_unsupported', message: 'raw error' });
  assert.equal(err.showBillingCta, true);
  assert.match(err.title, /prepaid balance or Malibu Plan/i);
});
