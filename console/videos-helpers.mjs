import { mediaModelKind } from './catalog-helpers.mjs';
/**
 * Pure helpers for Malibu Console Video Studio, aligned with the gateway's
 * SPEC-006-R033 contract (POST /v1/videos, GET /v1/videos, GET /v1/videos/{id},
 * GET /v1/videos/{id}/content, POST /v1/videos/{id}/cancel,
 * DELETE /v1/videos/{id}) and the GET /v1/models video entries
 * (modality "video", capabilities.video_generation, sizes, seconds).
 */

export const MAX_VIDEO_PROMPT_CHARS = 32000;
export const VIDEO_CANCELS_PER_HOUR = 3;
export const VIDEO_STATUSES = Object.freeze(['queued', 'in_progress', 'completed', 'failed', 'cancelled']);
const ACTIVE_STATUSES = new Set(['queued', 'in_progress']);
const TOKEN_RE = /^[a-z0-9][a-z0-9._:-]{0,63}$/;
const VIDEO_ID_RE = /^video_[0-9a-f]{32}$/;

function tokenList(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    const t = String(item ?? '').trim().toLowerCase();
    if (!TOKEN_RE.test(t) || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

function secondsList(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    const n = Number(item);
    if (!Number.isInteger(n) || n < 1 || n > 3600 || seen.has(n)) continue;
    seen.add(n);
    out.push(n);
  }
  return out;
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

function capsObject(entry) {
  return (!Array.isArray(entry?.capabilities) && entry?.capabilities && typeof entry.capabilities === 'object')
    ? entry.capabilities
    : {};
}

export function isVideoGenerationEntry(entry) {
  return Boolean(entry?.id) && mediaModelKind(entry) === 'video';
}

export function extractVideoModels(modelsResp) {
  const rawList = Array.isArray(modelsResp?.data)
    ? modelsResp.data
    : (Array.isArray(modelsResp) ? modelsResp : []);
  const out = [];
  const seen = new Set();
  for (const entry of rawList) {
    if (!isVideoGenerationEntry(entry)) continue;
    const id = String(entry.id || '').trim();
    const key = id.toLowerCase();
    if (!id || seen.has(key)) continue;
    seen.add(key);
    const caps = capsObject(entry);
    const sizes = tokenList(entry.sizes ?? caps.sizes);
    const seconds = secondsList(entry.seconds ?? caps.seconds);
    const rawPrice = Number(entry.price_per_second_usd ?? entry.pricing?.per_second_usd ?? caps.price_per_second_usd);
    // Exact job prices by size, then duration in seconds, and per-second
    // rates for sizes with one rate (GET /v1/models pricing).
    const priceBySizeSeconds = usdTable2(entry.pricing?.usd_by_resolution_seconds, (k) => String(Number(k)));
    const perSecondBySize = {};
    const rawRates = entry.pricing?.per_second_usd_by_resolution;
    if (rawRates && typeof rawRates === 'object' && !Array.isArray(rawRates)) {
      for (const [k, v] of Object.entries(rawRates)) {
        const usd = positiveUsd(v);
        if (usd != null) perSecondBySize[String(k).trim().toLowerCase()] = usd;
      }
    }
    out.push({
      id,
      name: String(entry.name || id),
      ownedBy: String(entry.owned_by || 'malibu'),
      sizes,
      seconds,
      inputReference: caps.input_reference === true,
      // The gateway only reports end frames where start frames work too.
      endReference: caps.input_reference === true && caps.end_reference === true,
      pricePerSecondUsd: Number.isFinite(rawPrice) && rawPrice > 0 ? rawPrice : null,
      priceBySizeSeconds,
      perSecondBySize,
      available: entry.available !== false,
    });
  }
  return out;
}

/** The gateway limits the trimmed prompt by UTF-8 bytes. */
export function promptBytes(text) {
  return new TextEncoder().encode(String(text || '').trim()).length;
}

export function buildVideoCreatePayload({ model, prompt, size, seconds, models = [], startFrame = null, endFrame = null } = {}) {
  const cleanModel = String(model || '').trim();
  const cleanPrompt = String(prompt || '').trim();
  if (!cleanModel) throw new Error('Select a video model.');
  if (!cleanPrompt) throw new Error('Enter a prompt.');
  if (promptBytes(cleanPrompt) > MAX_VIDEO_PROMPT_CHARS) {
    throw new Error(`Prompt is too long: at most ${MAX_VIDEO_PROMPT_CHARS.toLocaleString('en-US')} bytes (accented letters, CJK and emoji count as 2 to 4).`);
  }
  const m = models.find((x) => x.id === cleanModel) || null;
  const payload = { model: cleanModel, prompt: cleanPrompt };
  const cleanSize = String(size || '').trim().toLowerCase();
  if (cleanSize) {
    if (m?.sizes?.length && !m.sizes.includes(cleanSize)) {
      throw new Error(`Resolution must be one of ${m.sizes.join(', ')}.`);
    }
    payload.size = cleanSize;
  }
  if (seconds !== undefined && seconds !== null && seconds !== '') {
    const n = Number(seconds);
    if (!Number.isInteger(n) || n < 1) throw new Error('Duration must be a whole number of seconds.');
    if (m?.seconds?.length && !m.seconds.includes(n)) {
      throw new Error(`Duration must be one of ${m.seconds.join(', ')} seconds.`);
    }
    payload.seconds = n;
  }
  if (startFrame) {
    if (m?.inputReference !== true) throw new Error('This model takes a text prompt only. Remove the start frame or pick another model.');
    payload.startFrame = startFrame;
  }
  if (endFrame) {
    if (m?.endReference !== true) throw new Error('This model does not take an end frame. Remove it or pick another model.');
    payload.endFrame = endFrame;
  }
  return payload;
}

/**
 * The multipart body for a create with a start and/or end frame, or null
 * when there is no frame (the create is then JSON). Text fields come first:
 * the gateway reads the model before it accepts any frame part.
 */
export function buildVideoCreateForm({ model, prompt, size, seconds, startFrame, endFrame } = {}) {
  if (!startFrame && !endFrame) return null;
  const form = new FormData();
  form.append('model', model);
  form.append('prompt', prompt);
  if (size) form.append('size', size);
  if (seconds !== undefined && seconds !== null && seconds !== '') form.append('seconds', String(seconds));
  if (startFrame) form.append('input_reference', startFrame, startFrame.name || 'start-frame');
  if (endFrame) form.append('end_reference', endFrame, endFrame.name || 'end-frame');
  return form;
}

/**
 * Exact price of one job of `seconds` at `size`. The gateway's per-size,
 * per-duration table wins; a per-size rate is next; the model-wide
 * per_second_usd is used only when the gateway sends no table at all.
 */
export function estimateVideoCostUsd(modelObj, seconds, size) {
  const n = Number(seconds);
  if (!modelObj || !Number.isInteger(n) || n < 1) return null;
  const s = String(size || modelObj.sizes?.[0] || '').trim().toLowerCase();
  const table = modelObj.priceBySizeSeconds;
  if (table && Object.keys(table).length) {
    const exact = table[s]?.[String(n)];
    if (exact != null) return exact;
    const rate = modelObj.perSecondBySize?.[s];
    return rate != null ? Math.round(rate * n * 1e6) / 1e6 : null;
  }
  if (!Number.isFinite(modelObj.pricePerSecondUsd) || modelObj.pricePerSecondUsd <= 0) return null;
  return Math.round(modelObj.pricePerSecondUsd * n * 1e6) / 1e6;
}

export function normalizeVideoStatus(status) {
  const s = String(status || '').trim().toLowerCase();
  return VIDEO_STATUSES.includes(s) ? s : 'unknown';
}

/** A completed job whose download window has ended or that was deleted. */
export function isExpiredVideo(job, nowSec = Date.now() / 1000) {
  if (normalizeVideoStatus(job?.status) !== 'completed') return false;
  if (job?.expired === true) return true;
  const exp = Number(job?.expires_at);
  return Number.isFinite(exp) && exp > 0 && exp <= nowSec;
}

export function isActiveVideo(job) {
  return ACTIVE_STATUSES.has(normalizeVideoStatus(job?.status));
}

export function isValidVideoId(id) {
  return VIDEO_ID_RE.test(String(id || ''));
}

/** Short user-facing label for a job's status and progress. */
export function videoStatusLabel(job) {
  const status = normalizeVideoStatus(job?.status);
  const progress = Math.max(0, Math.min(100, Math.round(Number(job?.progress) || 0)));
  switch (status) {
    case 'queued': return 'Queued';
    case 'in_progress': return progress > 0 ? `Rendering ${progress}%` : 'Rendering';
    case 'completed': return isExpiredVideo(job) ? 'Expired' : 'Ready';
    case 'failed': return 'Failed';
    case 'cancelled': return 'Cancelled';
    default: return 'Unknown';
  }
}

/** The video list response, normalized: newest first, valid ids only. */
export function normalizeVideoList(resp) {
  const rows = Array.isArray(resp?.data) ? resp.data : [];
  return {
    jobs: rows.filter((j) => j && isValidVideoId(j.id)),
    hasMore: resp?.has_more === true,
    lastId: isValidVideoId(resp?.last_id) ? resp.last_id : '',
  };
}

/** Merge fresh job objects into the current list, keeping newest first. */
export function mergeVideoJobs(current, incoming) {
  const byId = new Map();
  for (const j of current || []) if (isValidVideoId(j?.id)) byId.set(j.id, j);
  for (const j of incoming || []) if (isValidVideoId(j?.id)) byId.set(j.id, { ...(byId.get(j.id) || {}), ...j });
  return [...byId.values()].sort((a, b) => (Number(b.created_at) || 0) - (Number(a.created_at) || 0));
}

/**
 * Delay before the next poll of active jobs. The gateway refreshes job status
 * every 5 s for a job's first 2 minutes and every 15 s after, so polling
 * faster than that only re-reads the same row.
 */
export function videoPollDelayMs(jobs, nowSec = Date.now() / 1000, failures = 0) {
  const active = (jobs || []).filter(isActiveVideo);
  if (!active.length) return null;
  const youngest = Math.max(...active.map((j) => Number(j.created_at) || 0));
  const base = nowSec - youngest < 120 ? 5000 : 15000;
  const backoff = Math.min(60000, base * 2 ** Math.max(0, Math.min(4, failures)));
  return failures > 0 ? backoff : base;
}

export function videoFilename(job) {
  const slug = String(job?.model || 'video').replace(/[^a-z0-9._-]+/gi, '-');
  const id = isValidVideoId(job?.id) ? job.id.slice(6, 14) : 'clip';
  return `malibu-${slug}-${id}.mp4`;
}

export function formatVideoError(err) {
  const code = String(err?.code || '').trim();
  const msg = String(err?.message || '').trim();
  const status = Number(err?.status) || 0;
  const base = { showBillingCta: false, showKeysCta: false, showChargesLookup: false };
  switch (code) {
    case 'insufficient_balance':
      return { ...base, title: 'Not enough balance for this video.', detail: 'Add prepaid credits in Pricing & Billing, then try again.', showBillingCta: true };
    case 'allowance_exhausted':
      return { ...base, title: 'Your plan allowance is used up for now.', detail: 'Wait for it to refill, or add prepaid credits to keep going.', showBillingCta: true };
    case 'media_billing_unsupported':
    case 'routed_model_billing_unsupported':
      return { ...base, title: 'Video generation needs a prepaid balance.', detail: 'Demo sessions and accounts without a prepaid balance cannot run video jobs.', showBillingCta: true };
    case 'key_budget_exceeded':
      return { ...base, title: 'API key budget reached.', detail: 'Raise this key\'s spend budget in API keys, or switch to another key.', showKeysCta: true };
    case 'model_not_allowed_for_key':
      return { ...base, title: 'This key cannot use that model.', detail: 'Add the model to this key\'s allowed models in API keys, or switch keys.', showKeysCta: true };
    case 'video_model_not_found':
      return { ...base, title: 'That video model is not available.', detail: 'Refresh models and pick one that is live.' };
    case 'media_model_unpriced':
      return { ...base, title: 'That resolution and duration have no price yet.', detail: 'Try the default resolution and duration for this model.' };
    case 'rate_limited':
      return { ...base, title: 'Video limit reached.', detail: msg || `Too many video jobs created or cancelled recently. After ${VIDEO_CANCELS_PER_HOUR} cancels in an hour, new videos pause until that hour has passed.` };
    case 'routed_backend_busy':
      if (/download/i.test(msg)) return { ...base, title: 'Too many downloads in progress.', detail: 'Wait for a download to finish, then try again.' };
      return { ...base, title: 'Too many video jobs in progress.', detail: msg || 'Wait for a running job to finish, then try again. You were not charged.' };
    case 'video_already_completed':
      return { ...base, title: 'This video already finished.', detail: 'Completed videos cannot be cancelled. Delete it instead if you no longer need it.' };
    case 'video_not_ready':
      return { ...base, title: 'This video is not ready yet.', detail: msg || 'Wait for it to finish, then try again.' };
    case 'video_expired':
      return { ...base, title: 'This video is no longer available.', detail: 'Its download window has ended or it was deleted.' };
    case 'video_not_found':
      return { ...base, title: 'Video job not found.', detail: 'It may have been removed. Refresh the list.' };
    case 'video_request_rejected':
      return { ...base, title: 'This prompt was rejected.', detail: 'Edit it and try again. You were not charged.' };
    case 'end_reference_not_supported':
      return { ...base, title: 'This model cannot use that end frame.', detail: 'Add a start frame as well, or remove the end frame. You were not charged.' };
    case 'video_frame_rejected':
      return { ...base, title: 'A frame image was rejected.', detail: 'Try a different start or end image. You were not charged.' };
    case 'video_end_frame_unavailable':
      return { ...base, title: 'End frames are temporarily unavailable.', detail: 'Remove the end frame to create the video now, or try again shortly. You were not charged.' };
    case 'video_start_frame_unavailable':
      return { ...base, title: 'Start and end frames are temporarily unavailable.', detail: 'Remove the start and end frames to create the video from text, or try again shortly. You were not charged.' };
    case 'video_store_unavailable':
    case 'video_upstream_error':
    case 'media_billing_unavailable':
      return { ...base, title: 'Video service is temporarily unavailable.', detail: msg || 'Try again shortly. You were not charged.' };
    default:
      if (status === 503) {
        return { ...base, title: 'Video service is temporarily unavailable.', detail: msg || 'Try again shortly. You were not charged.' };
      }
      return {
        ...base,
        title: 'Video request failed.',
        detail: msg || 'Check your prompt, options, and API key, then try again.',
        showBillingCta: status === 402,
      };
  }
}

/** The job's own failure, as reported on the video object. */
const JOB_ERROR_TEXT = Object.freeze({
  video_generation_failed: 'Video generation failed. You were not charged.',
  video_request_rejected: 'This prompt was rejected, for example by content policy. You were not charged.',
  end_reference_not_supported: 'This model cannot use that end frame on its own. Add a start frame too. You were not charged.',
  video_frame_rejected: 'A frame image was rejected. Try a different image. You were not charged.',
  video_end_frame_unavailable: 'End frames were temporarily unavailable. You were not charged.',
  video_timed_out: 'Video generation timed out. You were not charged.',
  video_upstream_error: 'The video job could not be started. You were not charged.',
  video_upstream_lost: 'The video expired before it could be delivered. You were not charged.',
  video_billing_failed: 'Billing could not confirm the charge, so the video was not delivered. You were not charged.',
});

export function videoJobErrorText(job) {
  const status = normalizeVideoStatus(job?.status);
  const code = String(job?.error?.code || '').trim();
  if (JOB_ERROR_TEXT[code]) return JOB_ERROR_TEXT[code];
  if (status === 'failed') return 'Video generation failed. You were not charged.';
  if (status === 'cancelled') return 'Cancelled. You were not charged.';
  return '';
}

/** Charged USD for one media line item (credits are micro-USD). */
export function mediaChargeUsd(charge) {
  const gross = Number(charge?.gross_credits);
  const refunded = Number(charge?.refunded_credits) || 0;
  if (!Number.isFinite(gross)) return null;
  return Math.max(0, gross - refunded) / 1e6;
}
