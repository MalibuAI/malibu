/**
 * Pure helpers for Malibu Console Image Studio, aligned with the gateway's
 * SPEC-006 §5.13 contract (POST /v1/images/generations, POST /v1/images/edits,
 * GET /v1/media/charges).
 */

export const DEFAULT_IMAGE_SIZES = Object.freeze(['1024x1024', '1536x1024', '1024x1536', 'auto']);
export const DEFAULT_IMAGE_QUALITIES = Object.freeze(['auto', 'low', 'medium', 'high', 'standard', 'hd']);
export const ALLOWED_OUTPUT_FORMATS = Object.freeze(['png', 'jpeg', 'webp']);
export const ALLOWED_UPLOAD_TYPES = Object.freeze(['image/png', 'image/jpeg', 'image/webp']);
// The gateway bounds an image prompt at 4,000 bytes of UTF-8 text, for
// generations and edits alike.
export const MAX_IMAGE_PROMPT_BYTES = 4000;
export function promptByteLength(text) {
  return new TextEncoder().encode(String(text || '')).length;
}
export const MAX_IMAGE_COUNT = 16;
// At most 4 input images per edit, the mask included.
export const MAX_EDIT_FILES = 4;
export const MAX_EDIT_BODY_BYTES = 32 * 1024 * 1024;

function normalizeTokenList(raw, fallback) {
  if (!Array.isArray(raw) || raw.length === 0) return [...fallback];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    const t = String(item || '').trim().toLowerCase();
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out.length ? out : [...fallback];
}

export function isImageGenerationEntry(entry) {
  if (!entry || typeof entry !== 'object' || !entry.id) return false;
  const mod = String(entry.modality || '').trim().toLowerCase();
  if (mod === 'image' || mod === 'image-generation') return true;
  if (Array.isArray(entry.output_modalities)) {
    const outs = entry.output_modalities.map((m) => String(m || '').trim().toLowerCase());
    if (outs.includes('image')) return true;
  }
  if (Array.isArray(entry.capabilities)) {
    const caps = entry.capabilities.map((c) => String(c || '').trim().toLowerCase());
    if (caps.includes('image') || caps.includes('image_generation')) return true;
  } else if (entry.capabilities && typeof entry.capabilities === 'object') {
    if (entry.capabilities.image_generation === true || entry.capabilities.image === true) return true;
  }
  return false;
}


function positiveUsd(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 && n < 1e6 ? n : null;
}

/** {key: {key2: usd}} from a gateway pricing table; invalid cells dropped. */
function usdTable2(raw, normKey) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k1, row] of Object.entries(raw)) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
    const inner = {};
    for (const [k2, v] of Object.entries(row)) {
      const usd = positiveUsd(v);
      if (usd != null) inner[normKey(k2)] = usd;
    }
    if (Object.keys(inner).length) out[String(k1).trim().toLowerCase()] = inner;
  }
  return out;
}

export function extractImageModels(modelsResp) {
  const rawList = Array.isArray(modelsResp?.data)
    ? modelsResp.data
    : (Array.isArray(modelsResp) ? modelsResp : []);
  const out = [];
  const seen = new Set();
  for (const entry of rawList) {
    if (!isImageGenerationEntry(entry)) continue;
    const id = String(entry.id || '').trim();
    const key = id.toLowerCase();
    if (!id || seen.has(key)) continue;
    seen.add(key);

    const caps = (!Array.isArray(entry.capabilities) && entry.capabilities && typeof entry.capabilities === 'object')
      ? entry.capabilities
      : {};
    const sizes = normalizeTokenList(entry.sizes ?? caps.sizes, DEFAULT_IMAGE_SIZES);
    const qualities = normalizeTokenList(entry.qualities ?? caps.qualities, DEFAULT_IMAGE_QUALITIES);
    const rawMax = Number(entry.max_images ?? caps.max_images);
    const maxImages = Number.isFinite(rawMax) && rawMax >= 1
      ? Math.min(MAX_IMAGE_COUNT, Math.floor(rawMax))
      : 4;
    const edits = entry.edits !== undefined
      ? Boolean(entry.edits)
      : (caps.edits !== undefined ? Boolean(caps.edits) : true);
    const rawPrice = Number(entry.price_per_image_usd ?? entry.pricing?.per_image_usd ?? caps.price_per_image_usd);
    const pricePerImageUsd = Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : null;
    // Exact per-image prices by size, then quality (GET /v1/models
    // pricing.per_image_usd_by_size). Empty when the gateway sends none.
    const priceBySize = usdTable2(entry.pricing?.per_image_usd_by_size, (q) => String(q).trim().toLowerCase());

    out.push({
      id,
      name: String(entry.name || id),
      ownedBy: String(entry.owned_by || 'malibu'),
      sizes,
      qualities,
      maxImages,
      edits,
      pricePerImageUsd,
      priceBySize,
      available: entry.available !== false,
    });
  }
  return out;
}

/** True when the model accepts POST /v1/images/edits. */
export function supportsImageEdits(model) {
  return Boolean(model) && model.edits !== false;
}

/**
 * Model id to use when the studio enters `mode`. Edit keeps the selected
 * model if it accepts edits, otherwise picks the first model that does.
 * Generate restores `previousId` (the model selected before Edit switched
 * away from it) when it is still live, otherwise keeps the selection.
 */
export function pickImageModelForMode(models, mode, selectedId, previousId = '') {
  const list = Array.isArray(models) ? models : [];
  const current = list.find((m) => m.id === selectedId) || null;
  if (mode === 'edit') {
    if (supportsImageEdits(current)) return current.id;
    const editable = list.find(supportsImageEdits);
    return editable ? editable.id : (current?.id || '');
  }
  if (previousId && list.some((m) => m.id === previousId)) return previousId;
  return current?.id || list[0]?.id || '';
}

export function clampImageCount(n, maxImages = 4) {
  const cap = Math.min(MAX_IMAGE_COUNT, Math.max(1, Number(maxImages) || 4));
  const val = Math.floor(Number(n) || 1);
  return Math.min(cap, Math.max(1, val));
}

export function buildImageGenerationPayload({
  model,
  prompt,
  n = 1,
  size,
  quality,
  outputFormat = 'png',
  background = '',
  style = '',
  maxImages = 4,
}) {
  const cleanModel = String(model || '').trim();
  const cleanPrompt = String(prompt || '').trim();
  if (!cleanModel) throw new Error('Select an image model.');
  if (!cleanPrompt) throw new Error('Enter a prompt.');
  if (promptByteLength(cleanPrompt) > MAX_IMAGE_PROMPT_BYTES) {
    throw new Error(`Prompt must be at most ${MAX_IMAGE_PROMPT_BYTES.toLocaleString('en-US')} bytes (about ${MAX_IMAGE_PROMPT_BYTES.toLocaleString('en-US')} English characters, fewer in other scripts).`);
  }

  const payload = {
    model: cleanModel,
    prompt: cleanPrompt,
    n: clampImageCount(n, maxImages),
    response_format: 'b64_json',
  };

  const cleanSize = String(size || '').trim().toLowerCase();
  if (cleanSize) payload.size = cleanSize;

  const cleanQuality = String(quality || '').trim().toLowerCase();
  if (cleanQuality) payload.quality = cleanQuality;

  const fmt = String(outputFormat || '').trim().toLowerCase();
  if (ALLOWED_OUTPUT_FORMATS.includes(fmt)) payload.output_format = fmt;

  const bg = String(background || '').trim().toLowerCase();
  if (bg && ['auto', 'transparent', 'opaque'].includes(bg)) payload.background = bg;

  const st = String(style || '').trim().toLowerCase();
  if (st && ['vivid', 'natural'].includes(st)) payload.style = st;

  return payload;
}

export function buildImageEditFields({
  model,
  prompt,
  n = 1,
  size,
  quality,
  outputFormat = 'png',
  background = '',
  maxImages = 4,
}) {
  const payload = buildImageGenerationPayload({
    model,
    prompt,
    n,
    size,
    quality,
    outputFormat,
    background,
    style: '', // gateway parseImageEdit rejects style field
    maxImages,
  });
  return payload;
}

export function validateEditUploadFiles(files, maskFile = null) {
  const list = Array.isArray(files) ? files.filter(Boolean) : [];
  if (list.length === 0) {
    throw new Error('Upload at least one PNG, JPEG, or WebP image to edit.');
  }
  if (list.length + (maskFile ? 1 : 0) > MAX_EDIT_FILES) {
    throw new Error(`At most ${MAX_EDIT_FILES} images are allowed, the mask included.`);
  }
  let totalBytes = 0;
  for (const f of list) {
    if (!ALLOWED_UPLOAD_TYPES.includes(String(f.type || '').toLowerCase())) {
      throw new Error(`Unsupported image type "${f.type || 'unknown'}". Use PNG, JPEG, or WebP.`);
    }
    if (!f.size || f.size <= 0) {
      throw new Error('Uploaded images must not be empty.');
    }
    totalBytes += f.size;
  }
  if (maskFile) {
    if (!ALLOWED_UPLOAD_TYPES.includes(String(maskFile.type || '').toLowerCase())) {
      throw new Error('Mask must be a PNG, JPEG, or WebP image.');
    }
    if (!maskFile.size || maskFile.size <= 0) {
      throw new Error('Mask file must not be empty.');
    }
    totalBytes += maskFile.size;
  }
  if (totalBytes > MAX_EDIT_BODY_BYTES) {
    throw new Error('Total upload size exceeds the 32 MB limit.');
  }
  return true;
}

export function buildImageEditFormData({
  model,
  prompt,
  n = 1,
  size,
  quality,
  outputFormat = 'png',
  background = '',
  maxImages = 4,
  images = [],
  mask = null,
}) {
  validateEditUploadFiles(images, mask);
  const fields = buildImageEditFields({
    model,
    prompt,
    n,
    size,
    quality,
    outputFormat,
    background,
    maxImages,
  });
  const fd = new FormData();
  for (const img of images) {
    fd.append('image', img, img.name || 'image.png');
  }
  if (mask) {
    fd.append('mask', mask, mask.name || 'mask.png');
  }
  fd.append('model', fields.model);
  fd.append('prompt', fields.prompt);
  fd.append('n', String(fields.n));
  fd.append('response_format', 'b64_json');
  if (fields.size) fd.append('size', fields.size);
  if (fields.quality) fd.append('quality', fields.quality);
  if (fields.output_format) fd.append('output_format', fields.output_format);
  if (fields.background) fd.append('background', fields.background); // accepted by gateway parseImageEdit
  return fd;
}

export function safeB64ImageSrc(b64, outputFormat = 'png') {
  const fmt = ALLOWED_OUTPUT_FORMATS.includes(String(outputFormat || '').toLowerCase())
    ? String(outputFormat).toLowerCase()
    : 'png';
  const raw = String(b64 || '').replace(/\s+/g, '');
  if (!raw || !/^[A-Za-z0-9+/]+={0,2}$/.test(raw)) {
    return '';
  }
  return `data:image/${fmt};base64,${raw}`;
}

/**
 * Exact price of one image at `size` and `quality`. When the gateway sends
 * a size/quality table, only an exact cell counts: a missing cell is null
 * rather than a guess. Without a table, the model's single
 * pricePerImageUsd applies.
 */
export function imageUnitPriceUsd(modelObj, { size, quality } = {}) {
  if (!modelObj) return null;
  const table = modelObj.priceBySize;
  if (table && Object.keys(table).length) {
    const s = String(size || modelObj.sizes?.[0] || '').trim().toLowerCase();
    const q = String(quality || modelObj.qualities?.[0] || '').trim().toLowerCase();
    return table[s]?.[q] ?? null;
  }
  return Number.isFinite(modelObj.pricePerImageUsd) && modelObj.pricePerImageUsd > 0 ? modelObj.pricePerImageUsd : null;
}

export function estimateImageCostUsd(modelObj, count, { size, quality } = {}) {
  const unit = imageUnitPriceUsd(modelObj, { size, quality });
  if (unit == null) return null;
  // Whole micro-dollars, like the gateway, so 3 x 0.1 shows as 0.30.
  return Math.round(unit * clampImageCount(count, modelObj.maxImages) * 1e6) / 1e6;
}

export function formatImageError(err) {
  const code = String(err?.code || '').trim();
  const requestId = String(err?.requestId || '').trim();
  const msg = String(err?.message || '').trim();

  switch (code) {
    case 'image_model_not_found':
      return {
        title: 'No image generation model available.',
        detail: msg || 'The selected image model is not currently live on the network.',
        showBillingCta: false,
        showChargesLookup: false,
      };
    case 'image_edits_unsupported':
      return {
        title: 'Image edits are not supported by this model.',
        detail: msg || 'Switch to generation mode or select an edit-capable model.',
        showBillingCta: false,
        showChargesLookup: false,
      };
    case 'media_model_unpriced':
      return {
        title: 'Selected size or quality has no active price.',
        detail: msg || 'Try the default size and quality for this model.',
        showBillingCta: false,
        showChargesLookup: false,
      };
    case 'insufficient_balance':
    case 'allowance_exhausted':
      return {
        title: 'Insufficient balance or quota for image generation.',
        detail: 'Add prepaid credits or activate a Malibu Plan to generate images.',
        showBillingCta: true,
        showKeysCta: false,
        showChargesLookup: false,
      };
    case 'key_budget_exceeded':
      return {
        title: 'API key budget reached.',
        detail: 'Raise this key\'s spend budget in API keys, or switch to another key.',
        showBillingCta: false,
        showKeysCta: true,
        showChargesLookup: false,
      };
    case 'media_billing_unsupported':
    case 'routed_model_billing_unsupported':
      return {
        title: 'Image generation requires a prepaid balance or Malibu Plan.',
        detail: 'Guest demo sessions and free-tier keys cannot run billed image jobs.',
        showBillingCta: true,
        showChargesLookup: false,
      };
    case 'routed_backend_busy':
    case 'rate_limited':
      return {
        title: 'Image queue is busy.',
        detail: msg || 'Concurrency or rate limit reached. Wait a moment and retry.',
        showBillingCta: false,
        showChargesLookup: false,
      };
    case 'media_charge_unconfirmed':
      return {
        title: 'Charge confirmation timed out.',
        detail: requestId
          ? `Images were not delivered. Check recent media charges for request ${requestId} before retrying.`
          : 'Images were not delivered. Check recent media charges before retrying.',
        showBillingCta: false,
        showChargesLookup: true,
      };
    case 'image_upstream_error':
    case 'image_upstream_timeout':
    case 'media_billing_unavailable':
      return {
        title: 'Image generation did not complete.',
        detail: msg || 'The job failed or timed out and any hold was refunded in full.',
        showBillingCta: false,
        showChargesLookup: false,
      };
    default:
      return {
        title: 'Image request failed.',
        detail: msg || 'Check your prompt, options, and API key, then try again.',
        showBillingCta: err?.status === 402,
        showChargesLookup: false,
      };
  }
}
