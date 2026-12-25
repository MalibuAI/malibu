// Find and verify Malibu.app releases (app-vX.Y.Z in MalibuAI/malibu-apple).
// Node-only: the production build gate uses it. Do not import it from pages.
//
// An app release ships Malibu-app-vX.Y.Z.dmg, Malibu-app-vX.Y.Z.dmg.sha256,
// candidate-manifest.json and appcast.xml. verifyAppRelease accepts one only
// when all of these hold:
// - the GitHub release is published, not a prerelease, immutable, and built
//   from a full commit SHA;
// - each asset has the expected download URL and a GitHub sha256 digest, and
//   the bytes downloaded match that digest (the DMG included);
// - the .dmg.sha256 file and the candidate manifest name the same DMG digest,
//   tag, version and commit, with notarization accepted and stapling validated;
// - the appcast's Sparkle EdDSA signature verifies over the DMG bytes against
//   the Sparkle public key Malibu.app ships (SPARKLE_PUBLIC_KEYS_BASE64).
// The last check is the release-side signature. The private key is a secret of
// malibu-apple's protected production-release environment, so release-write
// access alone cannot sign a new DMG.
//
// Known gap: that signature covers only the DMG bytes, not the tag or version.
// Someone who can create releases could republish an older signed DMG under a
// higher tag and it would pass. This is why following newer releases is opt-in
// (scripts/verify-referral-download.mjs); the reviewed pin is checked against
// exact digests and has no such gap.

import { createHash, createPublicKey, verify as verifySignature } from 'node:crypto';

const REPO = 'MalibuAI/malibu-apple';
export const APP_TAG_REFS_API_URL =
  `https://api.github.com/repos/${REPO}/git/matching-refs/tags/app-v`;
export function appReleaseApiUrl(tag) {
  return `https://api.github.com/repos/${REPO}/releases/tags/${tag}`;
}

// SUPublicEDKey from Malibu.app's Info.plist (MalibuAI/malibu-apple,
// phase3-binary/app/project.yml). A list so a Sparkle key rotation can overlap.
export const SPARKLE_PUBLIC_KEYS_BASE64 = Object.freeze([
  'JkTDWnRJfOI3YIlpfJKvasWkxb0O1j/7ObGYiIA7big=',
]);

const TAG_RE = /^app-v(\d+)\.(\d+)\.(\d+)$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const COMMIT_RE = /^[0-9a-f]{40}$/;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
const MAX_DMG_BYTES = 256 * 1024 * 1024;
// How many newer published releases to verify before keeping the pin.
const MAX_CANDIDATES = 5;
// How many newer tags to look at in all, published or not.
const MAX_TAGS = 50;
const TRUSTED_API_HOSTS = new Set(['api.github.com']);
const TRUSTED_DOWNLOAD_HOSTS = new Set([
  'github.com',
  'release-assets.githubusercontent.com',
]);

export function appReleaseAssetNames(tag) {
  const dmg = `Malibu-${tag}.dmg`;
  return {
    dmg,
    sha256: `${dmg}.sha256`,
    manifest: 'candidate-manifest.json',
    appcast: 'appcast.xml',
  };
}

export function appReleaseDownloadBase(tag) {
  return `https://github.com/${REPO}/releases/download/${tag}/`;
}

function parseTag(tag) {
  const match = typeof tag === 'string' ? TAG_RE.exec(tag) : null;
  return match ? match.slice(1).map((part) => BigInt(part)) : null;
}

export function compareAppTags(a, b) {
  const x = parseTag(a);
  const y = parseTag(b);
  if (!x || !y) throw new Error('not an app release tag');
  for (let i = 0; i < 3; i += 1) {
    if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1;
  }
  return 0;
}

function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function decodeUTF8(bytes, label) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error(`app-release received invalid ${label} text`);
  }
}

function decodeJSON(bytes, label) {
  try {
    return JSON.parse(decodeUTF8(bytes, label));
  } catch {
    throw new Error(`app-release received invalid ${label} JSON`);
  }
}

function githubHeaders(accept) {
  const headers = {
    Accept: accept,
    'User-Agent': 'malibu-tech-app-release',
  };
  const token = process.env.MALIBU_GITHUB_TOKEN
    || process.env.GITHUB_TOKEN
    || process.env.GH_TOKEN;
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

// Reject as soon as `signal` aborts, even if `promise` never settles.
function untilAborted(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(new Error('app-release request aborted'));
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(new Error('app-release request aborted'));
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => { signal.removeEventListener('abort', onAbort); resolve(value); },
      (error) => { signal.removeEventListener('abort', onAbort); reject(error); },
    );
  });
}

export async function fetchBounded(fetchImpl, url, allowedHosts, maxBytes, accept, signal) {
  const response = await untilAborted(Promise.resolve().then(() => fetchImpl(url, {
    method: 'GET',
    redirect: 'follow',
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    headers: githubHeaders(accept),
    signal,
  })), signal);
  const finalURL = new URL(response.url || url);
  const declaredLength = response.headers.get('content-length');
  if (
    !response.ok
    || finalURL.protocol !== 'https:'
    || !allowedHosts.has(finalURL.hostname)
    || (declaredLength !== null
      && (!/^\d+$/.test(declaredLength) || Number(declaredLength) > maxBytes))
  ) {
    const error = new Error(`app-release request failed for ${url}: HTTP ${response.status}`);
    error.status = response.status;
    throw error;
  }

  const reader = response.body?.getReader?.();
  if (!reader) throw new Error(`app-release response has no body for ${url}`);
  const chunks = [];
  let total = 0;
  while (true) {
    let chunk;
    try {
      chunk = await untilAborted(reader.read(), signal);
    } catch (error) {
      reader.cancel().catch(() => {});
      throw error;
    }
    const { done, value } = chunk;
    if (done) break;
    if (!(value instanceof Uint8Array) || total + value.byteLength > maxBytes) {
      reader.cancel().catch(() => {});
      throw new Error(`app-release response exceeded ${maxBytes} bytes for ${url}`);
    }
    total += value.byteLength;
    chunks.push(value);
  }
  if (total === 0) throw new Error(`app-release response is empty for ${url}`);

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

// Release-level checks that need no downloads. Returns the parsed facts the
// byte checks bind against.
export function bindAppRelease(release, expectedTag = release?.tag_name) {
  const tag = release?.tag_name;
  if (
    typeof tag !== 'string'
    || tag !== expectedTag
    || !parseTag(tag)
    || release.draft !== false
    || release.prerelease !== false
    || release.immutable !== true
    || typeof release.target_commitish !== 'string'
    || !COMMIT_RE.test(release.target_commitish)
    || !Array.isArray(release.assets)
  ) {
    throw new Error(`app-release ${tag} is not an immutable published app release`);
  }
  const assets = new Map(release.assets.map((asset) => [asset?.name, asset]));
  if (assets.size !== release.assets.length) {
    throw new Error(`app-release ${tag} assets are ambiguous`);
  }
  const names = appReleaseAssetNames(tag);
  const base = appReleaseDownloadBase(tag);
  const digests = {};
  for (const name of Object.values(names)) {
    const asset = assets.get(name);
    const digest = typeof asset?.digest === 'string' && asset.digest.startsWith('sha256:')
      ? asset.digest.slice('sha256:'.length)
      : '';
    if (!asset || asset.browser_download_url !== base + name || !SHA256_RE.test(digest)) {
      throw new Error(`app-release ${tag} is missing a digest-bound ${name}`);
    }
    digests[name] = digest;
  }
  const dmgSize = assets.get(names.dmg).size;
  if (!Number.isSafeInteger(dmgSize) || dmgSize <= 0 || dmgSize > MAX_DMG_BYTES) {
    throw new Error(`app-release ${tag} DMG size is not accepted`);
  }
  return {
    tag,
    version: tag.slice('app-v'.length),
    commit: release.target_commitish,
    base,
    names,
    digests,
    dmgSize,
  };
}

// Pull the single enclosure out of a one-item Sparkle appcast.
export function parseAppcast(text) {
  const items = text.match(/<item>/g) || [];
  const enclosures = text.match(/<enclosure\s[^>]*>/g) || [];
  if (items.length !== 1 || enclosures.length !== 1) {
    throw new Error('app-release appcast must carry exactly one item');
  }
  const enclosure = enclosures[0];
  const attr = (name) => {
    const found = enclosure.match(new RegExp(`\\s${name}="([^"]*)"`, 'g')) || [];
    if (found.length !== 1) return null;
    return /="([^"]*)"$/.exec(found[0])[1];
  };
  const versions = text.match(/<sparkle:shortVersionString>([^<]*)<\/sparkle:shortVersionString>/g) || [];
  return {
    shortVersion: versions.length === 1
      ? /<sparkle:shortVersionString>([^<]*)</.exec(versions[0])[1]
      : null,
    length: attr('length'),
    edSignature: attr('sparkle:edSignature'),
  };
}

export function verifySparkleSignature(dmgBytes, signatureBase64, keys = SPARKLE_PUBLIC_KEYS_BASE64) {
  if (typeof signatureBase64 !== 'string' || !BASE64_RE.test(signatureBase64)) return false;
  const signature = Buffer.from(signatureBase64, 'base64');
  if (signature.length !== 64) return false;
  for (const keyBase64 of keys) {
    const raw = Buffer.from(keyBase64, 'base64');
    if (raw.length !== 32) continue;
    const key = createPublicKey({
      key: Buffer.concat([ED25519_SPKI_PREFIX, raw]),
      format: 'der',
      type: 'spki',
    });
    try {
      if (verifySignature(null, dmgBytes, key, signature)) return true;
    } catch {
      // A malformed signature never verifies.
    }
  }
  return false;
}

function checkDigest(bound, name, bytes) {
  if (sha256Hex(bytes) !== bound.digests[name]) {
    throw new Error(`app-release ${bound.tag} digest mismatch for ${name}`);
  }
}

// Byte-level checks over the small assets and the DMG itself.
export function bindAppReleaseBytes(bound, files, { sparkleKeys } = {}) {
  const { tag, version, commit, names, digests, dmgSize } = bound;
  for (const name of Object.values(names)) checkDigest(bound, name, files[name]);
  const dmgSha = digests[names.dmg];

  if (files[names.dmg].byteLength !== dmgSize) {
    throw new Error(`app-release ${tag} DMG size does not match the release`);
  }
  const shaLine = decodeUTF8(files[names.sha256], 'sha256').trimEnd();
  if (shaLine !== `${dmgSha}  ${names.dmg}`) {
    throw new Error(`app-release ${tag} .sha256 file does not bind the DMG`);
  }

  const manifest = decodeJSON(files[names.manifest], 'manifest');
  if (
    manifest?.schema_version !== 1
    || manifest.repository !== REPO
    || manifest.bundle_identifier !== 'tech.malibu.app'
    || manifest.tag !== tag
    || manifest.malibu_version !== version
    || manifest.source_commit !== commit
    || manifest.dmg_asset !== names.dmg
    || manifest.dmg_sha256 !== dmgSha
    || manifest.notarization !== 'accepted'
    || manifest.stapling !== 'validated'
  ) {
    throw new Error(`app-release ${tag} candidate manifest does not bind the release`);
  }

  const appcast = parseAppcast(decodeUTF8(files[names.appcast], 'appcast'));
  if (appcast.shortVersion !== version || appcast.length !== String(dmgSize)) {
    throw new Error(`app-release ${tag} appcast does not describe the DMG`);
  }
  if (!verifySparkleSignature(files[names.dmg], appcast.edSignature, sparkleKeys)) {
    throw new Error(`app-release ${tag} Sparkle signature does not verify over the DMG`);
  }

  return {
    tag,
    url: bound.base + names.dmg,
    sha256: dmgSha,
    commit,
  };
}

export async function fetchAppRelease(tag, fetchImpl = fetch, signal) {
  const bytes = await fetchBounded(
    fetchImpl,
    appReleaseApiUrl(tag),
    TRUSTED_API_HOSTS,
    256 * 1024,
    'application/vnd.github+json',
    signal,
  );
  return decodeJSON(bytes, 'release');
}

export async function verifyAppRelease(release, fetchImpl = fetch, options = {}) {
  const bound = bindAppRelease(release, options.expectedTag ?? release?.tag_name);
  const { names, base } = bound;
  // One failed download cancels the others instead of leaving them running.
  const controller = new AbortController();
  const onOuterAbort = () => controller.abort();
  options.signal?.addEventListener('abort', onOuterAbort, { once: true });
  if (options.signal?.aborted) controller.abort();
  const get = (name, maxBytes, accept) => fetchBounded(
    fetchImpl, base + name, TRUSTED_DOWNLOAD_HOSTS, maxBytes, accept, controller.signal,
  ).catch((error) => { controller.abort(); throw error; });
  let dmg, sha256, manifest, appcast;
  try {
    [dmg, sha256, manifest, appcast] = await Promise.all([
      get(names.dmg, MAX_DMG_BYTES, 'application/octet-stream'),
      get(names.sha256, 4 * 1024, 'text/plain'),
      get(names.manifest, 64 * 1024, 'application/json'),
      get(names.appcast, 64 * 1024, 'application/xml'),
    ]);
  } finally {
    options.signal?.removeEventListener('abort', onOuterAbort);
  }
  return bindAppReleaseBytes(bound, {
    [names.dmg]: dmg,
    [names.sha256]: sha256,
    [names.manifest]: manifest,
    [names.appcast]: appcast,
  }, options);
}

// app-v* tags newer than `floorTag`, newest first.
export async function listNewerAppTags(floorTag, fetchImpl = fetch, signal) {
  const bytes = await fetchBounded(
    fetchImpl,
    APP_TAG_REFS_API_URL,
    TRUSTED_API_HOSTS,
    512 * 1024,
    'application/vnd.github+json',
    signal,
  );
  const refs = decodeJSON(bytes, 'tag refs');
  if (!Array.isArray(refs)) throw new Error('app-release tag refs are not a list');
  const tags = refs
    .map((ref) => (typeof ref?.ref === 'string' ? ref.ref.replace(/^refs\/tags\//, '') : ''))
    .filter((tag) => parseTag(tag) && compareAppTags(tag, floorTag) > 0);
  return [...new Set(tags)].sort((a, b) => compareAppTags(b, a));
}

// The newest app release above `floorTag` that passes verifyAppRelease, or
// null when none does. Tags without a published release (404, draft or
// prerelease) are skipped. A published release that fails verification is
// logged and the next older one is tried, up to MAX_CANDIDATES of them.
export async function resolveNewestAppRelease(floorTag, fetchImpl = fetch, options = {}) {
  const log = options.log ?? (() => {});
  const tags = await listNewerAppTags(floorTag, fetchImpl, options.signal);
  let attempts = 0;
  for (const tag of tags.slice(0, MAX_TAGS)) {
    if (attempts >= MAX_CANDIDATES) break;
    let release;
    try {
      release = await fetchAppRelease(tag, fetchImpl, options.signal);
    } catch (error) {
      if (error?.status === 404) continue;
      throw error;
    }
    if (release?.draft === true || release?.prerelease === true) continue;
    attempts += 1;
    try {
      return await verifyAppRelease(release, fetchImpl, { ...options, expectedTag: tag });
    } catch (error) {
      if (options.signal?.aborted) throw error;
      log(`Skipping ${tag}: ${errorMessage(error)}`);
    }
  }
  return null;
}

// A printable message for any thrown value; never throws itself.
export function errorMessage(error) {
  try {
    if (error instanceof Error && typeof error.message === 'string') return error.message;
    return typeof error === 'string' ? error : 'unknown error';
  } catch {
    return 'unknown error';
  }
}
