import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  WALLET_SESSION_PREFIX,
  buildLiveModelsList,
  isMediaModelEntry,
  mediaModelsAuthHeaders,
} from '../console/catalog-helpers.mjs';
import { extractImageModels } from '../console/images-helpers.mjs';
import {
  MAX_VIDEO_PROMPT_CHARS,
  buildVideoCreatePayload,
  estimateVideoCostUsd,
  extractVideoModels,
  formatVideoError,
  isVideoGenerationEntry,
  isActiveVideo,
  isExpiredVideo,
  mediaChargeUsd,
  promptBytes,
  mergeVideoJobs,
  normalizeVideoList,
  videoFilename,
  videoJobErrorText,
  videoPollDelayMs,
  videoStatusLabel,
} from '../console/videos-helpers.mjs';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

// Shape emitted by the gateway's GET /v1/models for routed media models
// (SPEC-006-R032 item 9, R033 item 12).
const MODELS = {
  object: 'list',
  data: [
    { id: 'qwen3-8b', object: 'model', owned_by: 'acme', capabilities: { tools: true, tool_choice: ['auto'] } },
    {
      id: 'acme/image-1', object: 'model', owned_by: 'acme', available: true, routed: true,
      modality: 'image', output_modalities: ['image'], aliases: [],
      capabilities: { image_generation: true, edits: true, sizes: ['1024x1024', '1536x1024'], qualities: ['low', 'high'], max_images: 4 },
    },
    {
      id: 'acme/video-1', object: 'model', owned_by: 'acme', available: true, routed: true,
      modality: 'video', output_modalities: ['video'], aliases: ['video-1'],
      capabilities: { video_generation: true, sizes: ['720x1280', '1280x720'], seconds: [4, 8, 12], input_reference: false },
    },
  ],
};

test('extractVideoModels reads the gateway video entry exactly', () => {
  assert.deepEqual(extractVideoModels(MODELS), [{
    id: 'acme/video-1',
    name: 'acme/video-1',
    ownedBy: 'acme',
    sizes: ['720x1280', '1280x720'],
    seconds: [4, 8, 12],
    inputReference: false,
    endReference: false,
    pricePerSecondUsd: null,
    priceBySizeSeconds: {},
    perSecondBySize: {},
    available: true,
  }]);
});

test('extractVideoModels ignores chat and image entries and junk tokens', () => {
  const out = extractVideoModels({
    data: [
      ...MODELS.data,
      { id: 'acme/video-1', modality: 'video' },
      { id: 'weird', modality: 'video', capabilities: { video_generation: true, sizes: ['<b>', '640x480'], seconds: [0, 5, 5, 'x', 3601] } },
    ],
  });
  assert.deepEqual(out.map((m) => m.id), ['acme/video-1', 'weird']);
  assert.deepEqual(out[1].sizes, ['640x480']);
  assert.deepEqual(out[1].seconds, [5]);
  assert.deepEqual(extractVideoModels(null), []);
});

test('extractImageModels reads the gateway image entry exactly', () => {
  const [img] = extractImageModels(MODELS);
  assert.equal(img.id, 'acme/image-1');
  assert.deepEqual(img.sizes, ['1024x1024', '1536x1024']);
  assert.deepEqual(img.qualities, ['low', 'high']);
  assert.equal(img.maxImages, 4);
  assert.equal(img.edits, true);
  assert.equal(extractImageModels(MODELS).length, 1);
});

test('chat catalog and chat picker skip media models', () => {
  assert.equal(isMediaModelEntry(MODELS.data[0]), false);
  assert.equal(isMediaModelEntry(MODELS.data[1]), true);
  assert.equal(isMediaModelEntry(MODELS.data[2]), true);
  assert.equal(isMediaModelEntry({ id: 'vl', output_modalities: ['text'], capabilities: { vision: true } }), false);
  const live = buildLiveModelsList({ modelsResp: MODELS });
  assert.deepEqual(live.map((m) => m.id), ['qwen3-8b']);
});

test('console chat model merge filters media entries', async () => {
  const html = await read('console/index.html');
  assert.match(html, /const mediaKind = mediaModelKind\(rm\);\n\s+if \(mediaKind\) \{/);
});

test('extractVideoModels reports end frames only alongside start frames', () => {
  const entry = (caps) => ({
    id: 'acme/v', modality: 'video', output_modalities: ['video'],
    capabilities: { video_generation: true, sizes: ['720x1280'], seconds: [5], ...caps },
  });
  const read1 = (caps) => extractVideoModels({ data: [entry(caps)] })[0];
  assert.equal(read1({ input_reference: true, end_reference: true }).endReference, true);
  assert.equal(read1({ input_reference: true, end_reference: false }).endReference, false);
  assert.equal(read1({ input_reference: true }).endReference, false);
  assert.equal(read1({ input_reference: false, end_reference: true }).endReference, false);
  assert.equal(read1({ input_reference: true, end_reference: 'true' }).endReference, false);
});

test('buildVideoCreatePayload gates start and end frames on the model capabilities', () => {
  const frame = { name: 'f.png', type: 'image/png', size: 10 };
  const models = [
    { id: 'text', sizes: [], seconds: [], inputReference: false, endReference: false },
    { id: 'start', sizes: [], seconds: [], inputReference: true, endReference: false },
    { id: 'both', sizes: [], seconds: [], inputReference: true, endReference: true },
  ];
  const build = (model, frames) => buildVideoCreatePayload({ model, prompt: 'x', models, ...frames });

  assert.deepEqual(build('start', { startFrame: frame }), { model: 'start', prompt: 'x', startFrame: frame });
  assert.deepEqual(build('both', { endFrame: frame }), { model: 'both', prompt: 'x', endFrame: frame });
  assert.deepEqual(build('both', { startFrame: frame, endFrame: frame }), { model: 'both', prompt: 'x', startFrame: frame, endFrame: frame });
  assert.deepEqual(build('text', {}), { model: 'text', prompt: 'x' });

  assert.throws(() => build('text', { startFrame: frame }), /text prompt only/);
  assert.throws(() => build('start', { endFrame: frame }), /does not take an end frame/);
  assert.throws(() => build('start', { startFrame: frame, endFrame: frame }), /does not take an end frame/);
  // An unknown model never carries a frame.
  assert.throws(() => build('missing', { endFrame: frame }), /does not take an end frame/);
});

test('formatVideoError explains the frame error codes', () => {
  const notSupported = formatVideoError({ code: 'end_reference_not_supported', status: 400 });
  assert.match(notSupported.title, /end frame/);
  assert.match(notSupported.detail, /Add a start frame/);
  assert.match(formatVideoError({ code: 'video_frame_rejected', status: 400 }).title, /frame image was rejected/);
  const endDown = formatVideoError({ code: 'video_end_frame_unavailable', status: 503 });
  assert.match(endDown.title, /End frames are temporarily unavailable/);
  assert.match(endDown.detail, /Remove the end frame/);
  assert.match(formatVideoError({ code: 'video_start_frame_unavailable', status: 503 }).title, /Start and end frames/);
  assert.match(formatVideoError({ code: 'video_start_frame_unavailable', status: 503 }).detail, /Remove the start and end frames/);
  assert.match(videoJobErrorText({ status: 'failed', error: { code: 'end_reference_not_supported' } }), /Add a start frame/);
  assert.match(videoJobErrorText({ status: 'failed', error: { code: 'video_frame_rejected' } }), /frame image was rejected/);
});

test('buildVideoCreatePayload validates against the model', () => {
  const models = extractVideoModels(MODELS);
  assert.deepEqual(
    buildVideoCreatePayload({ model: 'acme/video-1', prompt: '  a wave  ', size: '1280X720', seconds: '8', models }),
    { model: 'acme/video-1', prompt: 'a wave', size: '1280x720', seconds: 8 },
  );
  assert.deepEqual(buildVideoCreatePayload({ model: 'acme/video-1', prompt: 'x', models }), { model: 'acme/video-1', prompt: 'x' });
  assert.throws(() => buildVideoCreatePayload({ model: '', prompt: 'x' }), /Select a video model/);
  assert.throws(() => buildVideoCreatePayload({ model: 'acme/video-1', prompt: '   ' }), /Enter a prompt/);
  assert.throws(() => buildVideoCreatePayload({ model: 'acme/video-1', prompt: 'x'.repeat(MAX_VIDEO_PROMPT_CHARS + 1) }), /at most/);
  assert.throws(() => buildVideoCreatePayload({ model: 'acme/video-1', prompt: 'x', size: '4k', models }), /Resolution must be one of/);
  assert.throws(() => buildVideoCreatePayload({ model: 'acme/video-1', prompt: 'x', seconds: 5, models }), /Duration must be one of 4, 8, 12/);
  assert.throws(() => buildVideoCreatePayload({ model: 'acme/video-1', prompt: 'x', seconds: 2.5 }), /whole number/);
});

test('estimateVideoCostUsd needs a positive per-second price', () => {
  assert.equal(estimateVideoCostUsd({ pricePerSecondUsd: 0.1 }, 8), 0.8);
  assert.equal(estimateVideoCostUsd({ pricePerSecondUsd: null }, 8), null);
  assert.equal(estimateVideoCostUsd({ pricePerSecondUsd: 0.1 }, 0), null);
});

test('status labels and active classification', () => {
  assert.equal(videoStatusLabel({ status: 'queued' }), 'Queued');
  assert.equal(videoStatusLabel({ status: 'in_progress', progress: 42.4 }), 'Rendering 42%');
  assert.equal(videoStatusLabel({ status: 'in_progress', progress: 0 }), 'Rendering');
  assert.equal(videoStatusLabel({ status: 'completed' }), 'Ready');
  assert.equal(videoStatusLabel({ status: 'nope' }), 'Unknown');
  assert.equal(isActiveVideo({ status: 'queued' }), true);
  assert.equal(isActiveVideo({ status: 'in_progress' }), true);
  for (const s of ['completed', 'failed', 'cancelled', 'garbage']) assert.equal(isActiveVideo({ status: s }), false);
});

test('poll delay tracks the gateway poll cadence and backs off', () => {
  const now = 10_000;
  assert.equal(videoPollDelayMs([{ status: 'completed', created_at: now }], now), null);
  assert.equal(videoPollDelayMs([{ status: 'queued', created_at: now - 30 }], now), 5000);
  assert.equal(videoPollDelayMs([{ status: 'in_progress', created_at: now - 600 }], now), 15000);
  assert.equal(videoPollDelayMs([{ status: 'in_progress', created_at: now - 600 }], now, 1), 30000);
  assert.equal(videoPollDelayMs([{ status: 'in_progress', created_at: now - 600 }], now, 9), 60000);
});

test('list normalization and merging keep valid ids newest first', () => {
  const a = { id: `video_${'a'.repeat(32)}`, created_at: 1, status: 'queued' };
  const b = { id: `video_${'b'.repeat(32)}`, created_at: 2, status: 'completed' };
  const list = normalizeVideoList({ data: [b, a, { id: 'bogus' }], has_more: true, last_id: a.id });
  assert.deepEqual(list.jobs.map((j) => j.id), [b.id, a.id]);
  assert.equal(list.hasMore, true);
  assert.equal(list.lastId, a.id);
  assert.equal(normalizeVideoList({ last_id: '../x' }).lastId, '');
  const merged = mergeVideoJobs([a, b], [{ ...a, status: 'in_progress', progress: 30 }, { id: '..', created_at: 9 }]);
  assert.deepEqual(merged.map((j) => [j.id, j.status]), [[b.id, 'completed'], [a.id, 'in_progress']]);
});

test('videoFilename is a safe mp4 name', () => {
  assert.equal(videoFilename({ id: `video_${'0123456789abcdef'.repeat(2)}`, model: 'acme/clip 2' }), 'malibu-acme-clip-2-01234567.mp4');
  assert.equal(videoFilename({}), 'malibu-video-clip.mp4');
});

test('formatVideoError maps gateway codes with billing and key CTAs', () => {
  assert.equal(formatVideoError({ code: 'insufficient_balance', status: 402 }).showBillingCta, true);
  assert.equal(formatVideoError({ code: 'key_budget_exceeded', status: 403 }).showKeysCta, true);
  assert.equal(formatVideoError({ code: 'model_not_allowed_for_key', status: 403 }).showKeysCta, true);
  assert.match(formatVideoError({ code: 'rate_limited', status: 429 }).detail, /After 3 cancels in an hour/);
  assert.match(formatVideoError({ code: 'routed_backend_busy', status: 429 }).title, /in progress/);
  assert.match(formatVideoError({ code: 'whatever', status: 503 }).title, /temporarily unavailable/);
  assert.equal(formatVideoError({ status: 402 }).showBillingCta, true);
  assert.match(videoJobErrorText({ status: 'failed' }), /not charged/);
  assert.equal(videoJobErrorText({ status: 'failed', error: { code: 'video_timed_out', message: '<b>server text</b>' } }), 'Video generation timed out. You were not charged.');
  assert.equal(videoJobErrorText({ status: 'cancelled' }), 'Cancelled. You were not charged.');
  assert.equal(videoJobErrorText({ status: 'completed' }), '');
});

test('mediaChargeUsd nets refunds from micro-USD credits', () => {
  assert.equal(mediaChargeUsd({ gross_credits: 800000, refunded_credits: 0 }), 0.8);
  assert.equal(mediaChargeUsd({ gross_credits: 800000, refunded_credits: 800000 }), 0);
  assert.equal(mediaChargeUsd({}), null);
});

test('user-facing video copy has no em dashes', async () => {
  for (const path of ['console/views/videos.js', 'console/videos-helpers.mjs', 'docs/api/videos.mdx', 'docs/api/images.mdx', 'docs/api/media-charges.mdx']) {
    const src = await read(path);
    assert.ok(!src.includes('\u2014'), `${path} contains an em dash`);
  }
});

test('/console/videos forwards to the videos view and is built', async () => {
  const html = await read('console/videos/index.html');
  assert.match(html, /url=\/console\/\?view=videos"/);
  assert.match(html, /params\.set\('view', 'videos'\)/);
  const workspace = await read('console/workspace.js');
  assert.match(workspace.match(/const VIEWS = \{([\s\S]*?)\};/)[1], /^\s*videos,/m);
  assert.match(workspace.match(/const VIEWS = \{([\s\S]*?)\};/)[1], /^\s*images,/m);
  const config = await read('vite.config.js');
  assert.ok(config.includes("'console/videos/index.html'"));
  assert.ok(config.includes("'console/images/index.html'"));
  const index = await read('console/index.html');
  assert.match(index, /data-workspace="studio"/);
  assert.match(await read('console/workspace-groups.mjs'), /\['videos', 'Videos'\]/);
});

test('video view revokes object URLs and stops polling on unmount', async () => {
  const src = await read('console/views/videos.js');
  assert.match(src, /URL\.revokeObjectURL\(url\)/);
  assert.match(src, /clearTimeout\(pollTimer\)/);
  assert.match(src, /removeEventListener\('visibilitychange'/);
  assert.match(src, /<video class="vid-player" src="\$\{esc\(url\)\}" controls playsinline/);
});

test('picking a media model from the feed opens its studio, not chat', async () => {
  const html = await read('console/index.html');
  assert.match(html, /if \(mediaModelViews\.has\(modelId\)\) \{\n\s+workspace\.open\(mediaModelViews\.get\(modelId\)\);\n\s+return;/);
  assert.match(html, /if \(mediaKind\) \{\n\s+mediaModelViews\.set\(rm\.id,/);
});

test('expired or deleted completed videos are not offered for playback', () => {
  const now = 1_000_000;
  assert.equal(isExpiredVideo({ status: 'completed', expires_at: now - 1 }, now), true);
  assert.equal(isExpiredVideo({ status: 'completed', expires_at: now + 60 }, now), false);
  assert.equal(isExpiredVideo({ status: 'completed', expires_at: null }, now), false);
  assert.equal(isExpiredVideo({ status: 'completed', expired: true }, now), true);
  assert.equal(isExpiredVideo({ status: 'failed', expires_at: now - 1 }, now), false);
  assert.equal(videoStatusLabel({ status: 'completed', expires_at: 1 }), 'Expired');
});

test('download concurrency errors and video-input chat models are handled', () => {
  assert.match(formatVideoError({ code: 'routed_backend_busy', status: 429, message: 'Too many video downloads in progress; retry shortly' }).title, /downloads/);
  assert.deepEqual(extractVideoModels({ data: [{ id: 'vl-chat', capabilities: ['chat', 'video'] }] }), []);
});

test('video view never overlaps polls and aborts downloads on unmount', async () => {
  const src = await read('console/views/videos.js');
  assert.match(src, /if \(polling\) return;/);
  assert.match(src, /contentAbort\.abort\(\);/);
  assert.match(src, /fetchVideoContent\(jobId, \{ signal: contentAbort\.signal \}\)/);
});

test('prompt limit counts UTF-8 bytes like the gateway', () => {
  assert.equal(promptBytes('  abc  '), 3);
  assert.equal(promptBytes('\u00e9'), 2);
  assert.throws(() => buildVideoCreatePayload({ model: 'm', prompt: '\u4e2d'.repeat(10700) }), /too long/);
});

test('a 404 while polling makes no billing claim', async () => {
  const src = await read('console/views/videos.js');
  assert.match(src, /status: 'unknown', error: null/);
  assert.ok(!src.includes("status: 'cancelled', error: { message: 'This job is no longer available.' }"));
  assert.match(src, /window\.addEventListener\('storage', onStorage\)/);
});

test('one media rule routes every entry shape to the right studio', async () => {
  const { mediaModelKind, isMediaModelEntry } = await import('../console/catalog-helpers.mjs');
  const cases = [
    [{ id: 'a', modality: 'video' }, 'video'],
    [{ id: 'b', modality: 'video-generation' }, 'video'],
    [{ id: 'c', output_modalities: ['video'] }, 'video'],
    [{ id: 'd', capabilities: ['video_generation'] }, 'video'],
    [{ id: 'e', capabilities: { video_generation: true } }, 'video'],
    [{ id: 'f', modality: 'image' }, 'image'],
    [{ id: 'g', output_modalities: ['image'] }, 'image'],
    [{ id: 'h', capabilities: ['image_generation'] }, 'image'],
    [{ id: 'i', output_modalities: ['text', 'image'] }, null],
    [{ id: 'j', capabilities: ['chat', 'video'] }, null],
  ];
  for (const [entry, kind] of cases) {
    assert.equal(mediaModelKind(entry), kind, entry.id);
    assert.equal(isMediaModelEntry(entry), kind !== null, entry.id);
    assert.equal(isVideoGenerationEntry(entry), kind === 'video', entry.id);
  }
  const html = await read('console/index.html');
  assert.match(html, /mediaModelViews\.set\(rm\.id, mediaKind === 'video' \? 'videos' : 'images'\)/);
});

test('allowance_exhausted has its own message', () => {
  assert.match(formatVideoError({ code: 'allowance_exhausted', status: 429 }).title, /allowance/);
  assert.match(formatVideoError({ code: 'insufficient_balance', status: 402 }).title, /balance/);
});

test('media model discovery sends API keys but not demo or wallet sessions', async () => {
  // The gateway leaves routed media models out of GET /v1/models for demo and
  // wallet sessions, so the studios discover models anonymously for them.
  assert.deepEqual(mediaModelsAuthHeaders(''), {});
  assert.deepEqual(mediaModelsAuthHeaders(null), {});
  assert.deepEqual(mediaModelsAuthHeaders(`${WALLET_SESSION_PREFIX}abc`), {});
  assert.deepEqual(mediaModelsAuthHeaders('sk-test'), { Authorization: 'Bearer sk-test' });

  const api = await read('console/api.js');
  const fn = api.slice(api.indexOf('export async function listMediaModels'));
  const body = fn.slice(0, fn.indexOf('\n}\n'));
  assert.match(body, /mediaModelsAuthHeaders\(loadKey\(\)\)/);
  assert.doesNotMatch(body, /authHeaders\(\)|X-Demo-Token/);

  const view = await read('console/views/videos.js');
  assert.match(view, /await listMediaModels\(\)/);
  assert.doesNotMatch(view, /await listModels\(\)/);
  // Creating a video still needs a signed-in API key.
  assert.match(view, /signedIn\(\) \? 'Create video' : 'Sign in to create'/);
});

test('video estimates use the exact size/duration table first', () => {
  const [m] = extractVideoModels({ data: [{
    id: 'kling-3', modality: 'video', capabilities: { video_generation: true, sizes: ['1280x720', '720x1280'], seconds: [5, 10] },
    pricing: { currency: 'usd', unit: 'second', per_second_usd: 0.07,
      usd_by_resolution_seconds: { '1280x720': { 5: 0.4, 10: 0.8 } },
      per_second_usd_by_resolution: { '1280x720': 0.08, '720x1280': 0.07 } },
  }] });
  assert.equal(estimateVideoCostUsd(m, 5, '1280x720'), 0.4);
  assert.equal(estimateVideoCostUsd(m, 10), 0.8, 'defaults to the first size');
  assert.equal(estimateVideoCostUsd(m, 10, '720x1280'), 0.7, 'falls back to the per-size rate');
  assert.equal(estimateVideoCostUsd(m, 5, '640x480'), null, 'an unpriced size is no estimate');
});

test('formatVideoError maps routed_model_billing_unsupported to a friendly billing CTA', () => {
  const err = formatVideoError({ status: 403, code: 'routed_model_billing_unsupported', message: 'raw error' });
  assert.equal(err.showBillingCta, true);
  assert.match(err.title, /prepaid balance/i);
});

test('Video Studio submit forwards both frames to createVideo', async () => {
  const src = await read('console/views/videos.js');
  const submit = src.slice(src.indexOf('payload = buildVideoCreatePayload({'), src.indexOf('const job = await createVideo('));
  assert.match(submit, /startFrame: startSlot\.file,/);
  assert.match(submit, /endFrame: endSlot\.file,/);
  // The whole payload is passed on, so startFrame and endFrame both reach
  // createVideo (and from there buildVideoCreateForm).
  assert.match(src, /const job = await createVideo\(payload\);/);
  const api = await read('console/api.js');
  assert.match(api, /export async function createVideo\(\{ model, prompt, size, seconds, startFrame, endFrame, signal \} = \{\}\)/);
});
