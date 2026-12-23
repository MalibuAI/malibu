#!/usr/bin/env node

import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

import {
  isKeepPinLatestError,
  resolveLatestMalibuRelease,
} from '../j/latest-release.mjs';
import {
  isTagAtLeast,
  MALIBU_DMG_SHA256,
  MALIBU_DOWNLOAD_URL,
  MALIBU_RELEASE_TAG,
} from '../j/release.mjs';
import {
  signedDmgSha256,
  verifyReleaseChecksumsSignature,
} from '../j/release-signature.mjs';

const TAG = MALIBU_RELEASE_TAG;
const VERSION = TAG.replace(/^v/, '');
const DMG_ASSET = `Malibu-v${VERSION}.dmg`;
const CHECKSUM_ASSET = 'checksums.txt';
// The runtime latest path (j/latest-release.mjs) now requires the signed
// checksum list, so the pinned release must ship it too — otherwise a release
// could pass this build gate while /api/malibu-release rejects it.
const CHECKSUM_SIG_ASSET = 'checksums.txt.sig';
const PROVENANCE_ASSET = 'release-provenance.json';
const ALLOWED_PROVENANCE_REPOS = new Set([
  'Augustas11/macprovider',
  'MalibuAI/malibu-apple',
]);
const RELEASE_API_URL =
  `https://api.github.com/repos/MalibuAI/malibu-apple/releases/tags/${TAG}`;
const GITHUB_DOWNLOAD_BASE =
  `https://github.com/MalibuAI/malibu-apple/releases/download/${TAG}/`;
const REQUIRED_ASSETS = [DMG_ASSET, CHECKSUM_ASSET, CHECKSUM_SIG_ASSET, PROVENANCE_ASSET];
const ACCEPTED_SOURCE_COMMIT = '2815e2ec4ba8b99f283d95eeb16fbe77d98d1cfd';
const ACCEPTED_ASSET_SHA256 = Object.freeze({
  [DMG_ASSET]: 'e2fe10c1f3ba4548b07e63497a4ee2d6afb9bb9ed880cc4c5661bb34e228b147',
  [CHECKSUM_ASSET]: '9739195dfaeb5e64ae3380daa7fa97146db03516d78f9daeff70e76fe9b08a1f',
  [CHECKSUM_SIG_ASSET]: 'c7b49e6d4e49d5574972679127b1330b2529d87e64c0fcd217e8939fd3fd1619',
  [PROVENANCE_ASSET]: '8643dc7b9146e9046aca6a43d86b4f1d46e7dc8a6294cd869b349be87db893c2',
});
const ACCEPTED_DOWNLOAD_URL = GITHUB_DOWNLOAD_BASE + DMG_ASSET;
const TRUSTED_API_HOSTS = new Set(['api.github.com']);
const TRUSTED_DOWNLOAD_HOSTS = new Set([
  'github.com',
  'release-assets.githubusercontent.com',
]);

function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

async function fetchBounded(fetchImpl, url, allowedHosts, maxBytes, accept) {
  const response = await fetchImpl(url, {
    method: 'GET',
    redirect: 'follow',
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    headers: {
      Accept: accept,
      'User-Agent': 'malibu-vercel-release-gate',
    },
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
    throw new Error(`release gate request failed for ${url}: HTTP ${response.status}`);
  }

  const reader = response.body?.getReader?.();
  if (!reader) throw new Error(`release gate response has no body for ${url}`);
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!(value instanceof Uint8Array) || total + value.byteLength > maxBytes) {
      await reader.cancel();
      throw new Error(`release gate response exceeded ${maxBytes} bytes for ${url}`);
    }
    total += value.byteLength;
    chunks.push(value);
  }
  if (total === 0) throw new Error(`release gate response is empty for ${url}`);

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function decodeJSON(bytes, label) {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new Error(`release gate received invalid ${label} JSON`);
  }
}

function isUnresolvedLatestError(error) {
  // An immutable CLI-only Latest (no .dmg asset at all, the normal shape since
  // v1.8.329) or a non-vX.Y.Z Latest is "no newer verified DMG": keep the pin
  // and run the full pin gate below.
  if (isKeepPinLatestError(error)) return true;
  const message = error instanceof Error ? error.message : String(error);
  return (
    message.startsWith('latest-release request failed')
    || message.startsWith('latest-release response ')
    || message === 'latest-release received invalid release JSON'
    || message === 'latest-release tag is not a Malibu version'
    || !(error instanceof Error)
    || !message.startsWith('latest-release ')
  );
}

// MALIBU_RELEASE_TAG is the minimum trusted fallback floor for no-JS first
// paint and outages. /host and /j upgrade at runtime via /api/malibu-release,
// which enforces isTagAtLeast + ECDSA signature verification on checksums.txt.
//
// - Older tag (< floor): fail closed (anti-downgrade).
// - Exact match (=== floor): pass and continue to full pin verification.
// - Newer tag (> floor): cryptographically verify checksums.txt +
//   checksums.txt.sig against the committed release public key and confirm the
//   signed checksum list binds the DMG digest. Pass if valid; fail closed
//   otherwise.
export async function verifyResolvedLatest(
  latest,
  {
    floorTag = MALIBU_RELEASE_TAG,
    verifySignature = verifyReleaseChecksumsSignature,
  } = {},
) {
  const resolvedTag = latest?.tag;
  if (typeof resolvedTag !== 'string' || !isTagAtLeast(resolvedTag, floorTag)) {
    throw new Error(
      `resolved GitHub Latest ${resolvedTag} is older than fallback pin ${floorTag}; refusing downgrade`,
    );
  }

  if (resolvedTag === floorTag) {
    return { status: 'matched', tag: resolvedTag };
  }

  if (
    typeof latest.checksums !== 'string'
    || typeof latest.checksumsSig !== 'string'
    || typeof latest.sha256 !== 'string'
  ) {
    throw new Error(
      `newer GitHub Latest ${resolvedTag} is missing signed checksum data`,
    );
  }

  const signatureValid = await verifySignature(latest.checksums, latest.checksumsSig);
  if (!signatureValid) {
    throw new Error(
      `newer GitHub Latest ${resolvedTag} failed checksum signature verification`,
    );
  }

  const signedSha = signedDmgSha256(latest.checksums, resolvedTag);
  if (!signedSha || signedSha !== latest.sha256) {
    throw new Error(
      `newer GitHub Latest ${resolvedTag} signed checksums do not bind DMG digest`,
    );
  }

  console.log(
    `GitHub Latest ${resolvedTag} is newer than fallback pin ${floorTag} and passed cryptographic signature verification; continuing with fallback pin gate.`,
  );
  return { status: 'newer-signed', tag: resolvedTag, sha256: signedSha };
}

export function validateReferralRelease(release) {
  if (
    MALIBU_DOWNLOAD_URL !== ACCEPTED_DOWNLOAD_URL
    || MALIBU_RELEASE_TAG !== TAG
    || MALIBU_DMG_SHA256 !== ACCEPTED_ASSET_SHA256[DMG_ASSET]
  ) {
    throw new Error('Malibu landing download URL drifted from the release gate');
  }
  if (
    release?.tag_name !== TAG
    || release?.draft !== false
    || release?.prerelease !== false
    || release?.immutable !== true
    || release?.target_commitish !== ACCEPTED_SOURCE_COMMIT
    || !Array.isArray(release?.assets)
  ) {
    throw new Error('Malibu release does not match the accepted immutable source');
  }

  const assets = new Map(release.assets.map((asset) => [asset?.name, asset]));
  if (
    assets.size !== release.assets.length
    || REQUIRED_ASSETS.some((name) => !assets.has(name))
  ) {
    throw new Error('Malibu immutable release assets are missing or ambiguous');
  }
  for (const name of REQUIRED_ASSETS) {
    const asset = assets.get(name);
    if (
      asset.browser_download_url !== GITHUB_DOWNLOAD_BASE + name
      || asset.digest !== `sha256:${ACCEPTED_ASSET_SHA256[name]}`
    ) {
      throw new Error(`Malibu immutable release digest is not accepted for ${name}`);
    }
  }
  return assets;
}

function verifyAssetDigest(name, bytes, assets) {
  const actual = sha256Hex(bytes);
  const expected = assets.get(name).digest.slice('sha256:'.length);
  if (actual !== expected) {
    throw new Error(`Malibu immutable release digest mismatch for ${name}`);
  }
  return actual;
}

export async function verifyReferralDownload(fetchImpl = fetch, options = {}) {
  let latest = null;
  try {
    latest = await resolveLatestMalibuRelease(fetchImpl);
  } catch (error) {
    // Pin remains the deploy authority when Latest cannot be resolved (GitHub
    // outage, non-Malibu latest pointer, CLI-only Latest without a DMG). Fail closed when Latest resolves to a
    // Malibu release tag that is missing assets, not immutable, or fails
    // digest/provenance validation. Log the message only — never headers or
    // tokens.
    if (!isUnresolvedLatestError(error)) {
      throw error;
    }
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`GitHub Latest unresolved; keeping pin: ${message}`);
  }
  if (latest !== null) {
    await verifyResolvedLatest(latest, options);
  }

  const releaseBytes = await fetchBounded(
    fetchImpl,
    RELEASE_API_URL,
    TRUSTED_API_HOSTS,
    128 * 1024,
    'application/vnd.github+json',
  );
  const release = decodeJSON(releaseBytes, 'release');
  const assets = validateReferralRelease(release);

  const [dmgBytes, checksumBytes, checksumSigBytes, provenanceBytes] = await Promise.all([
    fetchBounded(
      fetchImpl,
      MALIBU_DOWNLOAD_URL,
      TRUSTED_DOWNLOAD_HOSTS,
      256 * 1024 * 1024,
      'application/octet-stream',
    ),
    fetchBounded(
      fetchImpl,
      GITHUB_DOWNLOAD_BASE + CHECKSUM_ASSET,
      TRUSTED_DOWNLOAD_HOSTS,
      128 * 1024,
      'text/plain',
    ),
    fetchBounded(
      fetchImpl,
      GITHUB_DOWNLOAD_BASE + CHECKSUM_SIG_ASSET,
      TRUSTED_DOWNLOAD_HOSTS,
      8 * 1024,
      'application/octet-stream',
    ),
    fetchBounded(
      fetchImpl,
      GITHUB_DOWNLOAD_BASE + PROVENANCE_ASSET,
      TRUSTED_DOWNLOAD_HOSTS,
      128 * 1024,
      'application/json',
    ),
  ]);

  const dmgSHA = verifyAssetDigest(DMG_ASSET, dmgBytes, assets);
  verifyAssetDigest(CHECKSUM_ASSET, checksumBytes, assets);
  verifyAssetDigest(CHECKSUM_SIG_ASSET, checksumSigBytes, assets);
  verifyAssetDigest(PROVENANCE_ASSET, provenanceBytes, assets);

  const checksum = new TextDecoder('utf-8', { fatal: true }).decode(checksumBytes);
  if (!checksum.trimEnd().split('\n').includes(`${dmgSHA}  ${DMG_ASSET}`)) {
    throw new Error('Malibu checksum list does not bind the public DMG');
  }

  const provenance = decodeJSON(provenanceBytes, 'release provenance');
  if (
    provenance.schema_version !== 1
    || !ALLOWED_PROVENANCE_REPOS.has(provenance.repository)
    || provenance.commit !== release.target_commitish
    || provenance.tag !== TAG
    || provenance.prerelease !== false
    || provenance.assets?.[DMG_ASSET] !== dmgSHA
  ) {
    throw new Error('Malibu release provenance does not bind the expected release');
  }
}

async function main() {
  if (process.env.VERCEL_ENV !== 'production') {
    console.log('Skipping public referral-download gate outside Vercel production.');
    return;
  }
  await verifyReferralDownload();
  console.log('Verified immutable signed Malibu release before production build.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
