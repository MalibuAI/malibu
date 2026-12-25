// The Malibu.app release that malibu.tech serves.
//
// The committed values are the reviewed floor: scripts/verify-referral-download.mjs
// checks them byte for byte against the immutable GitHub release before every
// production build. With MALIBU_APP_RELEASE_FOLLOW=on that build may replace
// this file with a newer app-vX.Y.Z release, but only after it passes the same
// checks (immutable GitHub release, asset digests, DMG bytes, candidate
// manifest, and the Sparkle EdDSA signature against the app's committed public
// key). If anything about a newer release is missing or wrong, this file is
// left as committed. Keep the three exports and their quoting as they are: the
// build rewrites them with renderReleasePin.
export const MALIBU_RELEASE_TAG = 'app-v1.9.2';
export const MALIBU_DMG_SHA256 =
  'e638bcdf8404087be2975a3baddceffa9f2f8b1982c119044f71c37508a69b24';
export const MALIBU_RELEASE_COMMIT = '9e675ffef500bc7464366fecf553b579a6baac15';
