import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  HANDOFF_MAX_AGE_MS,
  MAX_START_FRAME_BYTES,
  dataUrlToBlob,
  endFrameProblem,
  firstStartFrameModel,
  startFrameProblem,
  stashStartFrame,
  takeStartFrame,
} from '../console/start-frame.mjs';
import { buildVideoCreateForm } from '../console/videos-helpers.mjs';

test('startFrameProblem accepts PNG, JPEG and WebP up to 10 MB', () => {
  assert.equal(startFrameProblem({ type: 'image/png', size: 1 }), '');
  assert.equal(startFrameProblem({ type: 'image/jpeg', size: MAX_START_FRAME_BYTES }), '');
  assert.equal(startFrameProblem({ type: 'IMAGE/WEBP', size: 10 }), '');
  assert.match(startFrameProblem({ type: 'image/gif', size: 10 }), /PNG, JPEG or WebP/);
  assert.match(startFrameProblem({ type: 'image/png', size: MAX_START_FRAME_BYTES + 1 }), /10 MB/);
  assert.match(startFrameProblem({ type: 'image/png', size: 0 }), /empty/);
  assert.match(startFrameProblem(null), /Choose/);
});

test('endFrameProblem applies the same rules and names the end frame', () => {
  assert.equal(endFrameProblem({ type: 'image/webp', size: MAX_START_FRAME_BYTES }), '');
  assert.equal(endFrameProblem({ type: 'image/gif', size: 10 }), 'The end frame must be a PNG, JPEG or WebP image.');
  assert.equal(endFrameProblem({ type: 'image/png', size: MAX_START_FRAME_BYTES + 1 }), 'The end frame must be at most 10 MB.');
  assert.equal(endFrameProblem({ type: 'image/png', size: 0 }), 'The end frame is empty.');
  assert.equal(startFrameProblem({ type: 'image/png', size: 0 }), 'The start frame is empty.');
});

test('dataUrlToBlob decodes base64 image data URLs only', async () => {
  const blob = dataUrlToBlob('data:image/png;base64,iVBORw0K');
  assert.equal(blob.type, 'image/png');
  assert.deepEqual([...new Uint8Array(await blob.arrayBuffer())], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);
  assert.equal(dataUrlToBlob('https://example.com/a.png'), null);
  assert.equal(dataUrlToBlob('data:image/png,raw'), null);
});

test('handoff is taken once and expires', async () => {
  const blob = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
  await stashStartFrame(blob, { now: 1000 });
  const got = await takeStartFrame({ now: 2000 });
  assert.equal(got.blob, blob);
  assert.equal(await takeStartFrame({ now: 2000 }), null);
  await stashStartFrame(blob, { now: 1000 });
  assert.equal(await takeStartFrame({ now: 1000 + HANDOFF_MAX_AGE_MS }), null);
});

test('firstStartFrameModel picks a live model that accepts a frame', () => {
  assert.equal(firstStartFrameModel([{ id: 'a' }, { id: 'b', inputReference: true, available: false }]), null);
  assert.equal(firstStartFrameModel([{ id: 'a' }, { id: 'c', inputReference: true }]).id, 'c');
  assert.equal(firstStartFrameModel(undefined), null);
});

test('createVideo builds its multipart body with buildVideoCreateForm and never sets Content-Type', async () => {
  const src = await readFile(new URL('../console/api.js', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('export async function createVideo'), src.indexOf('export async function listVideos'));
  assert.match(fn, /buildVideoCreateForm\(\{ model, prompt, size, seconds, startFrame, endFrame \}\)/);
  assert.doesNotMatch(fn.slice(0, fn.indexOf('const body = {')), /Content-Type/);
});

const png = (name) => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], name, { type: 'image/png' });

test('buildVideoCreateForm sends start and end frames after the text fields', () => {
  const form = buildVideoCreateForm({ model: 'm', prompt: 'p', size: '720x1280', seconds: 5, startFrame: png('a.png'), endFrame: png('b.png') });
  assert.deepEqual([...form.keys()], ['model', 'prompt', 'size', 'seconds', 'input_reference', 'end_reference']);
  assert.equal(form.get('input_reference').name, 'a.png');
  assert.equal(form.get('end_reference').name, 'b.png');
  assert.equal(form.get('seconds'), '5');
});

test('buildVideoCreateForm sends an end frame alone without input_reference', () => {
  const form = buildVideoCreateForm({ model: 'm', prompt: 'p', endFrame: png('b.png') });
  assert.deepEqual([...form.keys()], ['model', 'prompt', 'end_reference']);
});

test('buildVideoCreateForm sends a start frame alone without end_reference', () => {
  const form = buildVideoCreateForm({ model: 'm', prompt: 'p', startFrame: png('a.png') });
  assert.deepEqual([...form.keys()], ['model', 'prompt', 'input_reference']);
});

test('buildVideoCreateForm returns null with no frame, so the create stays JSON', () => {
  assert.equal(buildVideoCreateForm({ model: 'm', prompt: 'p' }), null);
});

test('Video Studio frame drops are gated on the live model capability, not a stub', async () => {
  const src = await readFile(new URL('../console/views/videos.js', import.meta.url), 'utf8');
  // Each slot gets the real capability check...
  assert.match(src, /frameSlot\(\$\('\[data-frame-field="start"\]'\), startFrameProblem, \(\) => frameAccepted\(\)\)/);
  assert.match(src, /frameSlot\(\$\('\[data-frame-field="end"\]'\), endFrameProblem, \(\) => endFrameAccepted\(\)\)/);
  // ...and no slot falls back to a constant answer.
  assert.doesNotMatch(src, /accepts:\s*\(\)\s*=>\s*(false|true)/);
  // The drop handlers consult it before accepting the drop.
  const fn = src.slice(src.indexOf('function frameSlot('), src.indexOf('function frameSizeLabel('));
  assert.match(fn, /'dragover'[\s\S]*?if \(!slot\.accepts\(\)\) return;[\s\S]*?e\.preventDefault\(\)/);
  assert.match(fn, /'drop'[\s\S]*?if \(!slot\.accepts\(\)\) return;[\s\S]*?slot\.set\(file\)/);
});
