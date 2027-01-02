// Start and end frames for image-to-video (POST /v1/videos with multipart
// input_reference and end_reference parts) and the Image Studio to Video Studio handoff.
//
// The handoff passes the image itself, never a URL: Image Studio results are
// data: URLs that only live in this tab. It keeps the Blob in memory for an
// in-app navigation and in IndexedDB so a reload of /console/videos/ still
// finds it. Either copy is taken once and expires after HANDOFF_MAX_AGE_MS.

export const MAX_START_FRAME_BYTES = 10 * 1024 * 1024;
export const START_FRAME_TYPES = Object.freeze(['image/png', 'image/jpeg', 'image/webp']);
export const HANDOFF_MAX_AGE_MS = 10 * 60 * 1000;

const DB_NAME = 'malibu-studio';
const STORE = 'handoff';
const KEY = 'start-frame';

let memoryHandoff = null;

/**
 * Returns an error message for an unusable frame image, or '' when it is fine.
 * `label` names the frame in the message ("start frame" or "end frame").
 */
export function frameProblem(file, label = 'start frame') {
  if (!file) return 'Choose an image.';
  const type = String(file.type || '').toLowerCase();
  if (!START_FRAME_TYPES.includes(type)) return `The ${label} must be a PNG, JPEG or WebP image.`;
  const size = Number(file.size);
  if (!Number.isFinite(size) || size <= 0) return `The ${label} is empty.`;
  if (size > MAX_START_FRAME_BYTES) return `The ${label} must be at most 10 MB.`;
  return '';
}

/** Returns an error message for an unusable start frame, or '' when it is fine. */
export function startFrameProblem(file) {
  return frameProblem(file, 'start frame');
}

/** Returns an error message for an unusable end frame, or '' when it is fine. */
export function endFrameProblem(file) {
  return frameProblem(file, 'end frame');
}

/** Converts a data: URL (Image Studio results) to a Blob without fetching. */
export function dataUrlToBlob(dataUrl) {
  const m = /^data:([a-z0-9.+/-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(String(dataUrl || ''));
  if (!m) return null;
  const bin = atob(m[2].replace(/\s+/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: m[1].toLowerCase() });
}

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbRun(mode, fn) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const out = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(out?.result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** Keeps a frame for Video Studio to pick up. */
export async function stashStartFrame(blob, { prompt = '', now = Date.now() } = {}) {
  const entry = { blob, prompt: String(prompt || ''), savedAt: now };
  memoryHandoff = entry;
  try {
    await dbRun('readwrite', (store) => store.put(entry, KEY));
  } catch {
    // Memory still carries it for an in-app navigation.
  }
}

/** Takes the stashed frame once; returns null when none is waiting or it expired. */
export async function takeStartFrame({ now = Date.now() } = {}) {
  let entry = memoryHandoff;
  memoryHandoff = null;
  try {
    const stored = await dbRun('readonly', (store) => store.get(KEY));
    if (!entry && stored) entry = stored;
    await dbRun('readwrite', (store) => store.delete(KEY));
  } catch {
    // No IndexedDB: memory is all there is.
  }
  if (!entry || !(entry.blob instanceof Blob)) return null;
  if (!(now - Number(entry.savedAt) < HANDOFF_MAX_AGE_MS)) return null;
  return { blob: entry.blob, prompt: entry.prompt || '' };
}

/** The first live model that accepts a start frame, or null. */
export function firstStartFrameModel(models) {
  return (Array.isArray(models) ? models : []).find((m) => m?.inputReference === true && m.available !== false) || null;
}
