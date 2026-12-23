// Resolve the current GitHub Latest Malibu DMG at request time. The bytes
// always come from an immutable per-tag GitHub asset, never a mutable
// latest.dmg blob. Checksums + provenance bind the digest the page advertises
// to that same tag. The fallback pin in release.mjs is only used when this
// resolution fails (no-JS first paint, GitHub down, or a release that is not
// yet immutable). Node-only — do not import this module from the landing pages.
//
// CLI-only Latest: since v1.8.329 the CLI releases (vX.Y.Z) no longer carry a
// Malibu-vX.Y.Z.dmg; Malibu.app ships separately as app-vX.Y.Z releases. A
// Latest with no DMG asset at all is therefore "no newer verified DMG", not a
// broken release: once the release itself is an immutable published vX.Y.Z
// tag, resolveLatestMalibuRelease throws an error carrying
// LATEST_RELEASE_NO_DMG (a non-vX.Y.Z Latest, e.g. app-v*, carries
// LATEST_RELEASE_NOT_MALIBU_TAG), the prebuild keeps the pin, and
// resolvePublicMalibuRelease serves the pinned release after running the same
// immutable/digest/checksum/provenance binding on it (plus an exact match on the
// committed pin tag, URL and DMG digest). A Latest that carries some DMG but
// not the expected one still fails closed.
//
// app-vX.Y.Z releases are deliberately NOT resolved here. They ship
// Malibu-app-vX.Y.Z.dmg with a plain .dmg.sha256, candidate-manifest.json and
// appcast.xml, but no checksums.txt.sig signed by the release key committed in
// release-signature.mjs and no release-provenance.json, so neither this module
// nor the browser re-check in release.mjs could verify them. Serving them needs
// a release-side signed checksum list + provenance (or an equivalent signature
// the site can pin) first; until then the v1.8.328 pin stays the download.

import { createHash } from 'node:crypto';

import {
  MALIBU_DMG_SHA256,
  MALIBU_DOWNLOAD_URL,
  MALIBU_RELEASE_TAG,
} from './release.mjs';

const REPO = 'MalibuAI/malibu-apple';
const ALLOWED_REPOS = new Set(['Augustas11/macprovider', 'MalibuAI/malibu-apple']);
export const LATEST_RELEASE_API_URL =
  `https://api.github.com/repos/${REPO}/releases/latest`;
export const PINNED_RELEASE_API_URL =
  `https://api.github.com/repos/${REPO}/releases/tags/${MALIBU_RELEASE_TAG}`;
// Error code for a Latest release that carries no .dmg asset at all (CLI-only).
export const LATEST_RELEASE_NO_DMG = 'LATEST_RELEASE_NO_DMG';
// Error code for a Latest whose tag is not a CLI vX.Y.Z tag (e.g. app-vX.Y.Z).
export const LATEST_RELEASE_NOT_MALIBU_TAG = 'LATEST_RELEASE_NOT_MALIBU_TAG';
const KEEP_PIN_CODES = new Set([LATEST_RELEASE_NO_DMG, LATEST_RELEASE_NOT_MALIBU_TAG]);

// True for a Latest that is not broken but simply offers no DMG the site can
// verify; callers keep the verified pin for these and fail closed otherwise.
export function isKeepPinLatestError(error) {
  return KEEP_PIN_CODES.has(error?.code);
}

const CHECKSUM_ASSET = 'checksums.txt';
const CHECKSUM_SIG_ASSET = 'checksums.txt.sig';
const PROVENANCE_ASSET = 'release-provenance.json';
const TAG_RE = /^v\d+\.\d+\.\d+$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const TRUSTED_API_HOSTS = new Set(['api.github.com']);
const TRUSTED_DOWNLOAD_HOSTS = new Set([
  'github.com',
  'release-assets.githubusercontent.com',
]);

function githubDownloadBase(tag, repo = REPO) {
  return `https://github.com/${repo}/releases/download/${tag}/`;
}

function resolveReleaseBase(tag, assets) {
  for (const candidateRepo of ALLOWED_REPOS) {
    const candidateBase = githubDownloadBase(tag, candidateRepo);
    const dmgAsset = dmgNameForTag(tag);
    if (assets.get(dmgAsset)?.browser_download_url === candidateBase + dmgAsset) {
      return candidateBase;
    }
  }
  return githubDownloadBase(tag);
}

function dmgNameForTag(tag) {
  return `Malibu-${tag}.dmg`;
}

function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function decodeJSON(bytes, label) {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new Error(`latest-release received invalid ${label} JSON`);
  }
}

function decodeUTF8(bytes, label) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error(`latest-release received invalid ${label} text`);
  }
}

function githubHeaders(accept) {
  const headers = {
    Accept: accept,
    'User-Agent': 'malibu-tech-latest-release',
  };
  const token = process.env.MALIBU_GITHUB_TOKEN
    || process.env.GITHUB_TOKEN
    || process.env.GH_TOKEN;
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

async function fetchBounded(fetchImpl, url, allowedHosts, maxBytes, accept) {
  const response = await fetchImpl(url, {
    method: 'GET',
    redirect: 'follow',
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    headers: githubHeaders(accept),
  });
  const finalURL = new URL(response.url || url);
  const declaredLength = response.headers.get('content-length');
  if (
    !response.ok
    || finalURL.protocol !== 'https:'
    || !allowedHosts.has(finalURL.hostname)
    || (declaredLength !== null
      && (!/^\d+$/.test(declaredLength) || Number(declaredLength) > maxBytes))
  ) {
    throw new Error(`latest-release request failed for ${url}: HTTP ${response.status}`);
  }

  const reader = response.body?.getReader?.();
  if (!reader) throw new Error(`latest-release response has no body for ${url}`);
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!(value instanceof Uint8Array) || total + value.byteLength > maxBytes) {
      await reader.cancel();
      throw new Error(`latest-release response exceeded ${maxBytes} bytes for ${url}`);
    }
    total += value.byteLength;
    chunks.push(value);
  }
  if (total === 0) throw new Error(`latest-release response is empty for ${url}`);

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function assetMap(release) {
  if (!Array.isArray(release?.assets)) {
    throw new Error('latest-release assets are missing');
  }
  const assets = new Map(release.assets.map((asset) => [asset?.name, asset]));
  if (assets.size !== release.assets.length) {
    throw new Error('latest-release assets are ambiguous');
  }
  return assets;
}

function assertImmutablePublishedTag(release) {
  const tag = release?.tag_name;
  if (
    typeof tag !== 'string'
    || !TAG_RE.test(tag)
    || release.draft !== false
    || release.prerelease !== false
    || release.immutable !== true
    || typeof release.target_commitish !== 'string'
    || !/^[0-9a-f]{40}$/.test(release.target_commitish)
  ) {
    throw new Error('latest-release is not an immutable published Malibu tag');
  }
  return tag;
}

export function bindLatestMalibuRelease(release, checksumText, provenance) {
  const tag = assertImmutablePublishedTag(release);

  const dmgAsset = dmgNameForTag(tag);
  const assets = assetMap(release);
  const base = resolveReleaseBase(tag, assets);
  for (const name of [dmgAsset, CHECKSUM_ASSET, PROVENANCE_ASSET]) {
    if (!assets.has(name)) {
      throw new Error(`latest-release is missing ${name}`);
    }
    const asset = assets.get(name);
    const digest = typeof asset.digest === 'string' && asset.digest.startsWith('sha256:')
      ? asset.digest.slice('sha256:'.length)
      : '';
    if (
      asset.browser_download_url !== base + name
      || !SHA256_RE.test(digest)
    ) {
      throw new Error(`latest-release digest is not accepted for ${name}`);
    }
  }

  const dmgSHA = assets.get(dmgAsset).digest.slice('sha256:'.length);
  if (
    typeof checksumText !== 'string'
    || !checksumText.trimEnd().split('\n').includes(`${dmgSHA}  ${dmgAsset}`)
  ) {
    throw new Error('latest-release checksum list does not bind the public DMG');
  }
  if (
    provenance?.schema_version !== 1
    || !ALLOWED_REPOS.has(provenance.repository)
    || provenance.commit !== release.target_commitish
    || provenance.tag !== tag
    || provenance.prerelease !== false
    || provenance.assets?.[dmgAsset] !== dmgSHA
  ) {
    throw new Error('latest-release provenance does not bind the expected release');
  }

  return {
    tag,
    sha256: dmgSHA,
    url: base + dmgAsset,
    commit: release.target_commitish,
  };
}

function hasAnyDmgAsset(assets) {
  for (const name of assets.keys()) {
    if (typeof name === 'string' && name.toLowerCase().endsWith('.dmg')) return true;
  }
  return false;
}

async function resolveMalibuReleaseFrom(apiURL, fetchImpl) {
  const releaseBytes = await fetchBounded(
    fetchImpl,
    apiURL,
    TRUSTED_API_HOSTS,
    256 * 1024,
    'application/vnd.github+json',
  );
  const release = decodeJSON(releaseBytes, 'release');
  const tag = release?.tag_name;
  if (typeof tag !== 'string' || !TAG_RE.test(tag)) {
    // Not a CLI vX.Y.Z tag (for example an app-vX.Y.Z release marked Latest):
    // nothing here the site can verify, so callers keep the pin.
    const error = new Error('latest-release tag is not a Malibu version');
    error.code = LATEST_RELEASE_NOT_MALIBU_TAG;
    throw error;
  }
  const assets = assetMap(release);
  // Release-level binding runs before the CLI-only check, so a mutable, draft
  // or prerelease Latest still fails closed even when it carries no DMG.
  assertImmutablePublishedTag(release);
  if (!hasAnyDmgAsset(assets)) {
    // CLI-only release: nothing here for the download button. Callers decide
    // whether to keep the pin; nothing about this release is trusted.
    const error = new Error(`latest-release ${tag} carries no Malibu DMG`);
    error.code = LATEST_RELEASE_NO_DMG;
    throw error;
  }
  const base = resolveReleaseBase(tag, assets);
  const checksumMeta = assets.get(CHECKSUM_ASSET);
  const checksumSigMeta = assets.get(CHECKSUM_SIG_ASSET);
  const provenanceMeta = assets.get(PROVENANCE_ASSET);
  if (!checksumMeta || !checksumSigMeta || !provenanceMeta) {
    throw new Error('latest-release is missing checksums, signature, or provenance');
  }

  const [checksumBytes, checksumSigBytes, provenanceBytes] = await Promise.all([
    fetchBounded(
      fetchImpl,
      base + CHECKSUM_ASSET,
      TRUSTED_DOWNLOAD_HOSTS,
      128 * 1024,
      'text/plain',
    ),
    fetchBounded(
      fetchImpl,
      base + CHECKSUM_SIG_ASSET,
      TRUSTED_DOWNLOAD_HOSTS,
      8 * 1024,
      'application/octet-stream',
    ),
    fetchBounded(
      fetchImpl,
      base + PROVENANCE_ASSET,
      TRUSTED_DOWNLOAD_HOSTS,
      128 * 1024,
      'application/json',
    ),
  ]);

  const checksumSHA = sha256Hex(checksumBytes);
  const checksumSigSHA = sha256Hex(checksumSigBytes);
  const provenanceSHA = sha256Hex(provenanceBytes);
  if (checksumMeta.digest !== `sha256:${checksumSHA}`) {
    throw new Error('latest-release checksum list digest mismatch');
  }
  if (checksumSigMeta.digest !== `sha256:${checksumSigSHA}`) {
    throw new Error('latest-release checksum signature digest mismatch');
  }
  if (provenanceMeta.digest !== `sha256:${provenanceSHA}`) {
    throw new Error('latest-release provenance digest mismatch');
  }

  const checksums = decodeUTF8(checksumBytes, 'checksums');
  const bound = bindLatestMalibuRelease(
    release,
    checksums,
    decodeJSON(provenanceBytes, 'provenance'),
  );
  // Pass the signed checksum list and its detached signature through to the
  // browser, which re-verifies them against the committed release public key
  // (see j/release-signature.mjs) rather than trusting this endpoint.
  return {
    ...bound,
    checksums,
    checksumsSig: Buffer.from(checksumSigBytes).toString('base64'),
  };
}

export async function resolveLatestMalibuRelease(fetchImpl = fetch) {
  return resolveMalibuReleaseFrom(LATEST_RELEASE_API_URL, fetchImpl);
}

// The committed fallback pin, resolved through the same binding as Latest so
// /api/malibu-release can hand the browser its signed checksum list. Anything
// other than the exact committed tag, URL and DMG digest is refused.
export async function resolvePinnedMalibuRelease(fetchImpl = fetch) {
  const pinned = await resolveMalibuReleaseFrom(PINNED_RELEASE_API_URL, fetchImpl);
  if (
    pinned.tag !== MALIBU_RELEASE_TAG
    || pinned.url !== MALIBU_DOWNLOAD_URL
    || pinned.sha256 !== MALIBU_DMG_SHA256
  ) {
    throw new Error('pinned release does not match the committed fallback pin');
  }
  return pinned;
}

// What /api/malibu-release serves: GitHub Latest when it carries a verified
// DMG, otherwise (an immutable CLI-only Latest, or a Latest whose tag is not a
// CLI vX.Y.Z tag) the verified fallback pin. Every other Latest failure still
// propagates so the endpoint fails closed.
export async function resolvePublicMalibuRelease(fetchImpl = fetch) {
  try {
    return await resolveLatestMalibuRelease(fetchImpl);
  } catch (error) {
    if (!isKeepPinLatestError(error)) throw error;
    return resolvePinnedMalibuRelease(fetchImpl);
  }
}
