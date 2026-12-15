// Several console parts (chat header, What's new, the active view) ask for
// the rate card and the model list in the same page load. Share one request
// per resource: an in-flight promise is reused, and a settled result is kept
// for a short time. A failed load is never kept. Each caller gets its own
// copy, so one caller's edits never leak into another's.

export const SHARED_FETCH_TTL_MS = 15_000;

function cloneJson(value) {
  if (value === null || typeof value !== 'object') return value;
  try { return structuredClone(value); } catch { return JSON.parse(JSON.stringify(value)); }
}

export function createSharedFetch({ ttlMs = SHARED_FETCH_TTL_MS, now = () => Date.now() } = {}) {
  const entries = new Map();

  function shared(cacheKey, load) {
    const hit = entries.get(cacheKey);
    if (hit && (hit.pending || now() - hit.at < ttlMs)) return hit.promise.then(cloneJson);
    const entry = { at: now(), pending: true, promise: null };
    entry.promise = Promise.resolve()
      .then(load)
      .then(
        (value) => {
          entry.pending = false;
          entry.at = now();
          return value;
        },
        (err) => {
          if (entries.get(cacheKey) === entry) entries.delete(cacheKey);
          throw err;
        },
      );
    entries.set(cacheKey, entry);
    return entry.promise.then(cloneJson);
  }

  shared.clear = () => entries.clear();
  return shared;
}

// A cache key for a session credential that never holds the credential
// itself: a 32-bit FNV-1a hash plus its length. Two sessions sharing a key
// would only share a 15-second model list, never a credential.
export function sessionCacheKey(credential) {
  const s = String(credential || '');
  if (!s) return 'anonymous';
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `s${h.toString(36)}.${s.length}`;
}
