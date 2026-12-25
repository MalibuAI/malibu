#!/usr/bin/env node
// Production build gate for the Malibu.app download (runs as `prebuild`).
//
// 1. Verify the reviewed pin: the exact app release, commit and asset digests
//    below, plus every check in verifyAppRelease (DMG bytes, .sha256, candidate
//    manifest, Sparkle signature). Failure stops the build, as before.
// 2. Follow: look for a newer published app-v* release and run the same checks
//    on it. If one passes, j/release-pin.mjs is rewritten to it for this build.
//    If none exists, or the newest one is missing or fails any check, the build
//    keeps the reviewed pin and logs why. A bad app release never breaks a
//    production build. Set MALIBU_APP_RELEASE_FOLLOW=off to hold the reviewed pin.

import { writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  appReleaseAssetNames,
  appReleaseDownloadBase,
  fetchAppRelease,
  resolveNewestAppRelease,
  verifyAppRelease,
} from '../j/latest-release.mjs';
import {
  isAcceptedMalibuDownload,
  isTagAtLeast,
  MALIBU_DMG_SHA256,
  MALIBU_RELEASE_COMMIT,
  MALIBU_RELEASE_TAG,
} from '../j/release.mjs';

// The reviewed pin. Bump together with j/release-pin.mjs.
export const ACCEPTED_TAG = 'app-v1.9.2';
export const ACCEPTED_SOURCE_COMMIT = '9e675ffef500bc7464366fecf553b579a6baac15';
const NAMES = appReleaseAssetNames(ACCEPTED_TAG);
export const ACCEPTED_ASSET_SHA256 = Object.freeze({
  [NAMES.dmg]: 'e638bcdf8404087be2975a3baddceffa9f2f8b1982c119044f71c37508a69b24',
  [NAMES.sha256]: '0b955340bcab5b0466e5eba82f1aeee00696a25184004a4d6559db6bfe8b1111',
  [NAMES.manifest]: 'c32b386aea0215d5cb04d5098d002264ece676224983d17816fe8b4dd78639c4',
  [NAMES.appcast]: '66e5268bfa28e349f98aa3d43bbc75bc9cf180554ef5cc0a8a3c634a02a35c5e',
});

export const RELEASE_PIN_PATH = fileURLToPath(new URL('../j/release-pin.mjs', import.meta.url));

// True when j/release-pin.mjs (as loaded) is the reviewed pin. Tests hold the
// committed file to this; the build may have rewritten it to a newer release.
export function releasePinMatchesReviewedPin() {
  return MALIBU_RELEASE_TAG === ACCEPTED_TAG
    && MALIBU_RELEASE_COMMIT === ACCEPTED_SOURCE_COMMIT
    && MALIBU_DMG_SHA256 === ACCEPTED_ASSET_SHA256[NAMES.dmg];
}

export function validateReferralRelease(release) {
  if (
    release?.tag_name !== ACCEPTED_TAG
    || release?.target_commitish !== ACCEPTED_SOURCE_COMMIT
    || !Array.isArray(release?.assets)
  ) {
    throw new Error('Malibu release does not match the accepted immutable source');
  }
  const base = appReleaseDownloadBase(ACCEPTED_TAG);
  for (const [name, digest] of Object.entries(ACCEPTED_ASSET_SHA256)) {
    const matches = release.assets.filter((asset) => asset?.name === name);
    if (
      matches.length !== 1
      || matches[0].browser_download_url !== base + name
      || matches[0].digest !== `sha256:${digest}`
    ) {
      throw new Error(`Malibu immutable release digest is not accepted for ${name}`);
    }
  }
}

export async function verifyPinnedRelease(fetchImpl = fetch, options = {}) {
  const release = await fetchAppRelease(ACCEPTED_TAG, fetchImpl);
  validateReferralRelease(release);
  const verified = await verifyAppRelease(release, fetchImpl, {
    ...options,
    expectedTag: ACCEPTED_TAG,
  });
  if (verified.sha256 !== ACCEPTED_ASSET_SHA256[NAMES.dmg]) {
    throw new Error('Malibu pinned release does not match the reviewed DMG');
  }
  return verified;
}

// The newest verified app release above the reviewed pin, or null. Never
// throws: any failure is logged and the reviewed pin stays.
export async function followNewestAppRelease(fetchImpl = fetch, options = {}) {
  const log = options.log ?? console.warn;
  try {
    const newer = await resolveNewestAppRelease(ACCEPTED_TAG, fetchImpl, options);
    if (newer === null) return null;
    if (
      !isAcceptedMalibuDownload(newer)
      || !isTagAtLeast(newer.tag, ACCEPTED_TAG)
      || newer.tag === ACCEPTED_TAG
      || !/^[0-9a-f]{40}$/.test(newer.commit)
    ) {
      throw new Error(`app-release ${newer.tag} failed public download checks`);
    }
    return newer;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log(`Newer Malibu app release not used; keeping ${ACCEPTED_TAG}: ${message}`);
    return null;
  }
}

export function renderReleasePin(release) {
  if (!isAcceptedMalibuDownload(release) || !/^[0-9a-f]{40}$/.test(release.commit)) {
    throw new Error('refusing to write an unverified release pin');
  }
  return `// Written by scripts/verify-referral-download.mjs for this production build
// after the release passed every check in verifyAppRelease. The committed copy
// of this file is the reviewed pin.
export const MALIBU_RELEASE_TAG = '${release.tag}';
export const MALIBU_DMG_SHA256 =
  '${release.sha256}';
export const MALIBU_RELEASE_COMMIT = '${release.commit}';
`;
}

export async function verifyReferralDownload(fetchImpl = fetch, options = {}) {
  const pinned = await verifyPinnedRelease(fetchImpl, options);
  if (options.follow === false) return { served: pinned, followed: false };
  const newer = await followNewestAppRelease(fetchImpl, options);
  return newer ? { served: newer, followed: true } : { served: pinned, followed: false };
}

async function main() {
  if (process.env.VERCEL_ENV !== 'production') {
    console.log('Skipping public referral-download gate outside Vercel production.');
    return;
  }
  const follow = process.env.MALIBU_APP_RELEASE_FOLLOW !== 'off';
  const { served, followed } = await verifyReferralDownload(fetch, { follow });
  if (followed) {
    await writeFile(RELEASE_PIN_PATH, renderReleasePin(served));
    console.log(`Verified newer Malibu app release ${served.tag}; serving it for this build.`);
  } else {
    console.log(`Verified Malibu app release ${served.tag}; serving the reviewed pin.`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
