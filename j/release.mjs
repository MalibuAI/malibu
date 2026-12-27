// The Malibu.app download the site serves: /host, the /j invite flow and
// /api/malibu-release all read the same release from j/release-pin.mjs.
//
// Malibu.app ships as its own app-vX.Y.Z releases (Malibu-app-vX.Y.Z.dmg); the
// CLI vX.Y.Z releases no longer carry a DMG. The production build
// (scripts/verify-referral-download.mjs) verifies the committed pin byte for
// byte. With MALIBU_APP_RELEASE_FOLLOW=on it then moves the pin to the newest
// published app-v* release that passes the same checks; a missing or bad app
// release leaves the committed pin in place and never breaks the build.
//
// The browser trusts only what was built into the bundle: it does not upgrade
// from the API at run time, because app releases carry no signature it could
// check without downloading the DMG. Downloads are always the immutable,
// versioned GitHub release asset, with the URL built here from a validated tag,
// never a floating file and never the download.malibu.tech mirror.
import {
  MALIBU_DMG_SHA256,
  MALIBU_RELEASE_COMMIT,
  MALIBU_RELEASE_TAG,
} from './release-pin.mjs';

export { MALIBU_DMG_SHA256, MALIBU_RELEASE_COMMIT, MALIBU_RELEASE_TAG };

const TAG_RE = /^app-v(\d+)\.(\d+)\.(\d+)$/;
const SHA256_RE = /^[0-9a-f]{64}$/;
const GITHUB_DOWNLOAD_PATH =
  /^\/MalibuAI\/malibu-apple\/releases\/download\/(app-v\d+\.\d+\.\d+)\/Malibu-\1\.dmg$/;

export function isMalibuReleaseTag(tag) {
  return typeof tag === 'string' && TAG_RE.test(tag);
}

// The served download URL is always built here from a trusted host and a
// validated tag, never taken from a response.
export function githubMalibuDownloadUrl(tag = MALIBU_RELEASE_TAG) {
  if (!isMalibuReleaseTag(tag)) throw new Error('not a Malibu app release tag');
  return `https://github.com/MalibuAI/malibu-apple/releases/download/${tag}/Malibu-${tag}.dmg`;
}

export const MALIBU_DOWNLOAD_URL = githubMalibuDownloadUrl(MALIBU_RELEASE_TAG);

// The version as the page prints it: app-v1.9.2 -> v1.9.2.
export function malibuReleaseLabel(tag = MALIBU_RELEASE_TAG) {
  return isMalibuReleaseTag(tag) ? tag.slice('app-'.length) : '';
}

// True when app tag `tag` is at least app tag `floor`. Malformed tags never
// pass. BigInt so huge components cannot miscompare.
export function isTagAtLeast(tag, floor) {
  const parse = (value) => {
    const match = typeof value === 'string' ? TAG_RE.exec(value) : null;
    return match ? match.slice(1).map((part) => BigInt(part)) : null;
  };
  const a = parse(tag);
  const b = parse(floor);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return true;
}

export function fallbackMalibuRelease() {
  return {
    tag: MALIBU_RELEASE_TAG,
    url: MALIBU_DOWNLOAD_URL,
    sha256: MALIBU_DMG_SHA256,
  };
}

export function isAcceptedMalibuDownload(release) {
  if (!release || typeof release !== 'object') return false;
  const { tag, url, sha256 } = release;
  if (typeof url !== 'string' || typeof sha256 !== 'string') return false;
  if (!isMalibuReleaseTag(tag) || !SHA256_RE.test(sha256)) return false;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (
    parsed.protocol !== 'https:'
    || parsed.hostname !== 'github.com'
    || parsed.username
    || parsed.password
    || parsed.search
    || parsed.hash
    || parsed.port
  ) {
    return false;
  }
  const match = GITHUB_DOWNLOAD_PATH.exec(parsed.pathname);
  return Boolean(match && match[1] === tag);
}

// Kept async so callers do not change if a verifiable run-time source returns.
export async function loadPublicMalibuRelease() {
  return fallbackMalibuRelease();
}
