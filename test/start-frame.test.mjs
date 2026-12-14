import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  HANDOFF_MAX_AGE_MS,
  MAX_START_FRAME_BYTES,
  dataUrlToBlob,
  firstStartFrameModel,
  startFrameProblem,
  stashStartFrame,
  takeStartFrame,
} from '../console/start-frame.mjs';

test('startFrameProblem accepts PNG, JPEG and WebP up to 10 MB', () => {
  assert.equal(startFrameProblem({ type: 'image/png', size: 1 }), '');
  assert.equal(startFrameProblem({ type: 'image/jpeg', size: MAX_START_FRAME_BYTES }), '');
  assert.equal(startFrameProblem({ type: 'IMAGE/WEBP', size: 10 }), '');
  assert.match(startFrameProblem({ type: 'image/gif', size: 10 }), /PNG, JPEG or WebP/);
  assert.match(startFrameProblem({ type: 'image/png', size: MAX_START_FRAME_BYTES + 1 }), /10 MB/);
  assert.match(startFrameProblem({ type: 'image/png', size: 0 }), /empty/);
  assert.match(startFrameProblem(null), /Choose/);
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

test('createVideo sends the start frame as multipart, model first', async () => {
  const src = await readFile(new URL('../console/api.js', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('export async function createVideo'), src.indexOf('export async function listVideos'));
  const model = fn.indexOf("form.append('model'");
  const frame = fn.indexOf("form.append('input_reference'");
  assert.ok(model > 0 && frame > model, 'model must precede input_reference');
  assert.doesNotMatch(fn.slice(0, fn.indexOf('const body = {')), /Content-Type/);
});
