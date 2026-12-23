import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

import {
  bindLatestMalibuRelease,
  LATEST_RELEASE_API_URL,
  LATEST_RELEASE_NO_DMG,
  PINNED_RELEASE_API_URL,
  resolveLatestMalibuRelease,
  resolvePublicMalibuRelease,
} from '../j/latest-release.mjs';
import {
  signedDmgSha256,
  verifyReleaseChecksumsSignature,
} from '../j/release-signature.mjs';
import {
  fallbackMalibuRelease,
  githubMalibuDownloadUrl,
  isAcceptedMalibuDownload,
  isTagAtLeast,
  loadPublicMalibuRelease,
  MALIBU_DOWNLOAD_URL,
  MALIBU_RELEASE_TAG,
  publicMalibuDownloadUrl,
} from '../j/release.mjs';

const TAG = 'v1.8.99';
const DMG = `Malibu-${TAG}.dmg`;
const COMMIT = 'a'.repeat(40);
const DMG_SHA = 'b'.repeat(64);
const CHECKSUM_TEXT = `${DMG_SHA}  ${DMG}\n`;
// Opaque signature bytes: the resolve path only checks this asset's digest; the
// cryptographic verification happens client-side and is covered with real signed
// data in release-signature.test.mjs and the loadPublicMalibuRelease test below.
const CHECKSUM_SIG = 'test-detached-signature-bytes';
// Real, immutable signed sample from release v1.8.328 (verifies against the
// release public key committed in j/release-signature.mjs).
const SIGNED_TAG = 'v1.8.328';
const SIGNED_DMG_SHA = 'e2fe10c1f3ba4548b07e63497a4ee2d6afb9bb9ed880cc4c5661bb34e228b147';
const SIGNED_CHECKSUMS = readFileSync(
  new URL('./fixtures/release-v1.8.328.checksums.txt', import.meta.url),
  'utf8',
);
const SIGNED_CHECKSUMS_SIG = readFileSync(
  new URL('./fixtures/release-v1.8.328.checksums.txt.sig.base64', import.meta.url),
  'utf8',
).trim();
const PROVENANCE = {
  schema_version: 1,
  repository: 'Augustas11/macprovider',
  commit: COMMIT,
  tag: TAG,
  prerelease: false,
  assets: { [DMG]: DMG_SHA },
};

function sha256(text) {
  return createHash('sha256').update(text).digest('hex');
}

function bytesFrom(text) {
  return new TextEncoder().encode(text);
}

function fakeResponse(url, body, contentType = 'application/json') {
  const bytes = typeof body === 'string' ? bytesFrom(body) : body;
  return {
    ok: true,
    status: 200,
    url,
    headers: new Headers({
      'content-type': contentType,
      'content-length': String(bytes.byteLength),
    }),
    body: {
      getReader() {
        let done = false;
        return {
          async read() {
            if (done) return { done: true, value: undefined };
            done = true;
            return { done: false, value: bytes };
          },
          async cancel() {},
        };
      },
    },
  };
}

function latestReleaseJSON(overrides = {}) {
  const checksumSHA = sha256(CHECKSUM_TEXT);
  const provenanceSHA = sha256(JSON.stringify(PROVENANCE));
  const base = `https://github.com/MalibuAI/malibu-apple/releases/download/${TAG}/`;
  return {
    tag_name: TAG,
    draft: false,
    prerelease: false,
    immutable: true,
    target_commitish: COMMIT,
    assets: [
      {
        name: DMG,
        browser_download_url: base + DMG,
        digest: `sha256:${DMG_SHA}`,
      },
      {
        name: 'checksums.txt',
        browser_download_url: base + 'checksums.txt',
        digest: `sha256:${checksumSHA}`,
      },
      {
        name: 'checksums.txt.sig',
        browser_download_url: base + 'checksums.txt.sig',
        digest: `sha256:${sha256(CHECKSUM_SIG)}`,
      },
      {
        name: 'release-provenance.json',
        browser_download_url: base + 'release-provenance.json',
        digest: `sha256:${provenanceSHA}`,
      },
    ],
    ...overrides,
  };
}

test('isAcceptedMalibuDownload allows GitHub and versioned branded DMGs', () => {
  assert.equal(isAcceptedMalibuDownload(fallbackMalibuRelease()), true);
  assert.equal(fallbackMalibuRelease().url, MALIBU_DOWNLOAD_URL);
  assert.equal(isAcceptedMalibuDownload({
    tag: TAG,
    url: `https://github.com/MalibuAI/malibu-apple/releases/download/${TAG}/${DMG}`,
    sha256: DMG_SHA,
  }), true);
  assert.equal(isAcceptedMalibuDownload({
    tag: TAG,
    url: `https://github.com/MalibuAI/malibu-apple/releases/download/${TAG}/${DMG}`,
    sha256: DMG_SHA,
  }), true);
  assert.equal(isAcceptedMalibuDownload({
    tag: TAG,
    url: publicMalibuDownloadUrl(TAG),
    sha256: DMG_SHA,
  }), true);
  assert.equal(isAcceptedMalibuDownload({
    tag: TAG,
    url: 'https://download.malibu.tech/latest.dmg',
    sha256: DMG_SHA,
  }), false);
  assert.equal(isAcceptedMalibuDownload({
    tag: TAG,
    url: 'https://download.malibu.tech/Malibu.dmg',
    sha256: DMG_SHA,
  }), false);
  assert.equal(isAcceptedMalibuDownload({
    tag: TAG,
    url: `https://evil.test/Augustas11/macprovider/releases/download/${TAG}/${DMG}`,
    sha256: DMG_SHA,
  }), false);
  assert.equal(isAcceptedMalibuDownload({
    tag: 'v1.8.90',
    url: `https://github.com/MalibuAI/malibu-apple/releases/download/${TAG}/${DMG}`,
    sha256: DMG_SHA,
  }), false);
  assert.equal(isAcceptedMalibuDownload({
    tag: TAG,
    url: `https://download.malibu.tech/Malibu-v1.8.90.dmg`,
    sha256: DMG_SHA,
  }), false);
});

test('bindLatestMalibuRelease requires an immutable published tag bound to checksums', () => {
  const release = latestReleaseJSON();
  const bound = bindLatestMalibuRelease(release, CHECKSUM_TEXT, PROVENANCE);
  assert.equal(bound.tag, TAG);
  assert.equal(bound.sha256, DMG_SHA);
  assert.equal(
    bound.url,
    `https://github.com/MalibuAI/malibu-apple/releases/download/${TAG}/${DMG}`,
  );

  assert.throws(
    () => bindLatestMalibuRelease({ ...release, prerelease: true }, CHECKSUM_TEXT, PROVENANCE),
    /not an immutable published Malibu tag/,
  );
  assert.throws(
    () => bindLatestMalibuRelease({ ...release, immutable: false }, CHECKSUM_TEXT, PROVENANCE),
    /not an immutable published Malibu tag/,
  );
  assert.throws(
    () => bindLatestMalibuRelease(release, `${'0'.repeat(64)}  ${DMG}\n`, PROVENANCE),
    /checksum list does not bind the public DMG/,
  );
});

test('resolveLatestMalibuRelease fetches Latest and binds checksums without downloading the DMG', async () => {
  const release = latestReleaseJSON();
  const checksumSHA = sha256(CHECKSUM_TEXT);
  const provenanceJSON = JSON.stringify(PROVENANCE);
  const seen = [];
  const fetchImpl = async (url) => {
    seen.push(String(url));
    if (String(url) === LATEST_RELEASE_API_URL) {
      return fakeResponse(url, JSON.stringify(release));
    }
    if (String(url).endsWith('/checksums.txt.sig')) {
      return fakeResponse(url, CHECKSUM_SIG, 'application/octet-stream');
    }
    if (String(url).endsWith('/checksums.txt')) {
      return fakeResponse(url, CHECKSUM_TEXT, 'text/plain');
    }
    if (String(url).endsWith('/release-provenance.json')) {
      return fakeResponse(url, provenanceJSON);
    }
    throw new Error(`unexpected fetch ${url}`);
  };

  const bound = await resolveLatestMalibuRelease(fetchImpl);
  assert.equal(bound.tag, TAG);
  assert.equal(bound.sha256, DMG_SHA);
  assert.equal(bound.checksums, CHECKSUM_TEXT);
  assert.equal(bound.checksumsSig, Buffer.from(CHECKSUM_SIG).toString('base64'));
  assert.equal(seen.includes(LATEST_RELEASE_API_URL), true);
  assert.equal(seen.some((url) => url.endsWith(`/${DMG}`)), false);
  assert.equal(checksumSHA.length, 64);
});

const respondJSON = (body) => async () => new Response(JSON.stringify(body), {
  headers: { 'content-type': 'application/json' },
});

test('isTagAtLeast compares versions numerically, including huge components', () => {
  assert.equal(isTagAtLeast('v1.8.122', 'v1.8.122'), true);
  assert.equal(isTagAtLeast('v1.8.123', 'v1.8.122'), true);
  assert.equal(isTagAtLeast('v1.9.0', 'v1.8.999'), true);
  assert.equal(isTagAtLeast('v2.0.0', 'v1.99.99'), true);
  assert.equal(isTagAtLeast('v1.8.121', 'v1.8.122'), false);
  assert.equal(isTagAtLeast('v1.7.999', 'v1.8.0'), false);
  // components beyond Number.MAX_SAFE_INTEGER must not miscompare
  assert.equal(isTagAtLeast('v9007199254740992.0.0', 'v9007199254740993.0.0'), false);
  assert.equal(isTagAtLeast('v9007199254740994.0.0', 'v9007199254740993.0.0'), true);
  // malformed tags never satisfy the floor
  assert.equal(isTagAtLeast('1.8.123', 'v1.8.122'), false);
  assert.equal(isTagAtLeast('v1.8', 'v1.8.122'), false);
  assert.equal(isTagAtLeast('vX.Y.Z', 'v1.8.122'), false);
});

test('loadPublicMalibuRelease upgrades only to a signature-verified release', async () => {
  const original = globalThis.fetch;
  const honest = {
    tag: SIGNED_TAG,
    url: githubMalibuDownloadUrl(SIGNED_TAG),
    sha256: SIGNED_DMG_SHA,
    checksums: SIGNED_CHECKSUMS,
    checksumsSig: SIGNED_CHECKSUMS_SIG,
  };
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), '/api/malibu-release');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'error');
    return new Response(JSON.stringify(honest), {
      headers: { 'content-type': 'application/json' },
    });
  };
  try {
    const got = await loadPublicMalibuRelease();
    assert.deepEqual(got, {
      tag: SIGNED_TAG,
      url: githubMalibuDownloadUrl(SIGNED_TAG),
      sha256: SIGNED_DMG_SHA,
    });
  } finally {
    globalThis.fetch = original;
  }
});

test('loadPublicMalibuRelease falls back to the pin on dishonest, unsigned, or downgrade responses', async () => {
  const original = globalThis.fetch;
  const fallback = fallbackMalibuRelease();
  const cases = [
    // non-GitHub/branded latest.dmg — rejected by shape validation
    { tag: SIGNED_TAG, url: 'https://download.malibu.tech/latest.dmg', sha256: SIGNED_DMG_SHA,
      checksums: SIGNED_CHECKSUMS, checksumsSig: SIGNED_CHECKSUMS_SIG },
    // valid shape + real signature, but the advertised sha is not the one the
    // signed checksum list binds to this DMG
    { tag: SIGNED_TAG, url: githubMalibuDownloadUrl(SIGNED_TAG), sha256: 'a'.repeat(64),
      checksums: SIGNED_CHECKSUMS, checksumsSig: SIGNED_CHECKSUMS_SIG },
    // signature does not verify (tampered checksum list)
    { tag: SIGNED_TAG, url: githubMalibuDownloadUrl(SIGNED_TAG), sha256: SIGNED_DMG_SHA,
      checksums: SIGNED_CHECKSUMS.replace(SIGNED_DMG_SHA, 'a'.repeat(64)), checksumsSig: SIGNED_CHECKSUMS_SIG },
    // downgrade below the trusted build-time pin — rejected before signature work
    { tag: 'v1.8.100', url: githubMalibuDownloadUrl('v1.8.100'), sha256: SIGNED_DMG_SHA,
      checksums: SIGNED_CHECKSUMS, checksumsSig: SIGNED_CHECKSUMS_SIG },
    // missing signature fields
    { tag: SIGNED_TAG, url: githubMalibuDownloadUrl(SIGNED_TAG), sha256: SIGNED_DMG_SHA },
  ];
  for (const body of cases) {
    globalThis.fetch = respondJSON(body);
    try {
      const got = await loadPublicMalibuRelease();
      assert.deepEqual(got, fallback);
      assert.equal(got.tag, MALIBU_RELEASE_TAG);
    } finally {
      globalThis.fetch = original;
    }
  }
});

// --- CLI-only Latest (no DMG asset), the release shape since v1.8.329 ---

const CLI_ONLY_TAG = 'v1.8.400';
const PIN_BASE = `https://github.com/MalibuAI/malibu-apple/releases/download/${SIGNED_TAG}/`;
const PIN_DMG = `Malibu-${SIGNED_TAG}.dmg`;
const PIN_COMMIT = '2815e2ec4ba8b99f283d95eeb16fbe77d98d1cfd';
const PIN_SIG_BYTES = Buffer.from(SIGNED_CHECKSUMS_SIG, 'base64');

function cliOnlyLatestJSON(tag = CLI_ONLY_TAG) {
  const base = `https://github.com/MalibuAI/malibu-apple/releases/download/${tag}/`;
  const asset = (name, body) => ({
    name,
    browser_download_url: base + name,
    digest: `sha256:${sha256(body)}`,
  });
  return {
    tag_name: tag,
    draft: false,
    prerelease: false,
    immutable: true,
    target_commitish: COMMIT,
    assets: [
      asset('checksums.txt', 'cli checksums'),
      asset('checksums.txt.sig', 'cli sig'),
      asset('release-provenance.json', '{}'),
      asset(`macprovider-cli-${tag}-darwin-arm64.tar.gz`, 'cli'),
    ],
  };
}

function pinnedFixture({ dmgSHA = SIGNED_DMG_SHA, checksums = SIGNED_CHECKSUMS } = {}) {
  const provenance = JSON.stringify({
    schema_version: 1,
    repository: 'MalibuAI/malibu-apple',
    commit: PIN_COMMIT,
    tag: SIGNED_TAG,
    prerelease: false,
    assets: { [PIN_DMG]: dmgSHA },
  });
  const release = {
    tag_name: SIGNED_TAG,
    draft: false,
    prerelease: false,
    immutable: true,
    target_commitish: PIN_COMMIT,
    assets: [
      { name: PIN_DMG, browser_download_url: PIN_BASE + PIN_DMG, digest: `sha256:${dmgSHA}` },
      {
        name: 'checksums.txt',
        browser_download_url: PIN_BASE + 'checksums.txt',
        digest: `sha256:${sha256(checksums)}`,
      },
      {
        name: 'checksums.txt.sig',
        browser_download_url: PIN_BASE + 'checksums.txt.sig',
        digest: `sha256:${createHash('sha256').update(PIN_SIG_BYTES).digest('hex')}`,
      },
      {
        name: 'release-provenance.json',
        browser_download_url: PIN_BASE + 'release-provenance.json',
        digest: `sha256:${sha256(provenance)}`,
      },
    ],
  };
  return { release, provenance, checksums };
}

function cliOnlyThenPinFetch({ latest = cliOnlyLatestJSON(), pinned = pinnedFixture() } = {}) {
  const seen = [];
  const fetchImpl = async (url) => {
    const href = String(url);
    seen.push(href);
    if (href === LATEST_RELEASE_API_URL) return fakeResponse(href, JSON.stringify(latest));
    if (href === PINNED_RELEASE_API_URL) return fakeResponse(href, JSON.stringify(pinned.release));
    if (href === PIN_BASE + 'checksums.txt') return fakeResponse(href, pinned.checksums, 'text/plain');
    if (href === PIN_BASE + 'checksums.txt.sig') {
      return fakeResponse(href, new Uint8Array(PIN_SIG_BYTES), 'application/octet-stream');
    }
    if (href === PIN_BASE + 'release-provenance.json') return fakeResponse(href, pinned.provenance);
    throw new Error(`unexpected fetch ${href}`);
  };
  return { fetchImpl, seen };
}

test('resolveLatestMalibuRelease flags a CLI-only Latest without a DMG and fetches nothing else', async () => {
  const { fetchImpl, seen } = cliOnlyThenPinFetch();
  await assert.rejects(
    () => resolveLatestMalibuRelease(fetchImpl),
    (error) => error.code === LATEST_RELEASE_NO_DMG
      && /latest-release v1\.8\.400 carries no Malibu DMG/.test(error.message),
  );
  assert.deepEqual(seen, [LATEST_RELEASE_API_URL]);
});

test('a Latest that carries an unexpected DMG still fails closed, not as CLI-only', async () => {
  const latest = cliOnlyLatestJSON();
  const base = `https://github.com/MalibuAI/malibu-apple/releases/download/${CLI_ONLY_TAG}/`;
  latest.assets.push({
    name: 'Malibu-app-v1.9.1.dmg',
    browser_download_url: base + 'Malibu-app-v1.9.1.dmg',
    digest: `sha256:${DMG_SHA}`,
  });
  const fetchImpl = async (url) => {
    const href = String(url);
    if (href === LATEST_RELEASE_API_URL) return fakeResponse(href, JSON.stringify(latest));
    if (href.endsWith('/checksums.txt')) {
      return fakeResponse(href, 'cli checksums', 'text/plain');
    }
    if (href.endsWith('/checksums.txt.sig')) {
      return fakeResponse(href, 'cli sig', 'application/octet-stream');
    }
    if (href.endsWith('/release-provenance.json')) return fakeResponse(href, '{}');
    throw new Error(`unexpected fetch ${href}`);
  };
  await assert.rejects(
    () => resolvePublicMalibuRelease(fetchImpl),
    (error) => error.code !== LATEST_RELEASE_NO_DMG
      && /latest-release is missing Malibu-v1\.8\.400\.dmg/.test(error.message),
  );
});

test('resolvePublicMalibuRelease serves the verified pin when Latest has no DMG', async () => {
  const { fetchImpl, seen } = cliOnlyThenPinFetch();
  const release = await resolvePublicMalibuRelease(fetchImpl);
  assert.equal(release.tag, MALIBU_RELEASE_TAG);
  assert.equal(release.url, MALIBU_DOWNLOAD_URL);
  assert.equal(release.sha256, SIGNED_DMG_SHA);
  assert.equal(isAcceptedMalibuDownload(release), true);
  // The browser re-check in release.mjs accepts exactly this payload.
  assert.equal(await verifyReleaseChecksumsSignature(release.checksums, release.checksumsSig), true);
  assert.equal(signedDmgSha256(release.checksums, release.tag), release.sha256);
  assert.equal(seen.includes(PINNED_RELEASE_API_URL), true);
  assert.equal(seen.some((href) => href.endsWith(`/${PIN_DMG}`)), false);
});

test('resolvePublicMalibuRelease refuses a pin that drifted from the committed digest', async () => {
  // Internally consistent release (checksums + provenance bind the new digest),
  // so only the exact-match guard against the committed pin can refuse it.
  const driftSHA = 'c'.repeat(64);
  const { fetchImpl } = cliOnlyThenPinFetch({
    pinned: pinnedFixture({ dmgSHA: driftSHA, checksums: `${driftSHA}  ${PIN_DMG}\n` }),
  });
  await assert.rejects(
    () => resolvePublicMalibuRelease(fetchImpl),
    /^Error: pinned release does not match the committed fallback pin$/,
  );
});

test('a mutable CLI-only Latest fails closed instead of falling back to the pin', async () => {
  const mutable = cliOnlyLatestJSON();
  mutable.immutable = false;
  const { fetchImpl, seen } = cliOnlyThenPinFetch({ latest: mutable });
  await assert.rejects(
    () => resolvePublicMalibuRelease(fetchImpl),
    (error) => error.code === undefined
      && /latest-release is not an immutable published Malibu tag/.test(error.message),
  );
  assert.deepEqual(seen, [LATEST_RELEASE_API_URL]);
});

test('resolvePublicMalibuRelease serves the verified pin when an app-v* release is Latest', async () => {
  const appLatest = {
    tag_name: 'app-v1.9.1',
    draft: false,
    prerelease: false,
    immutable: true,
    target_commitish: COMMIT,
    assets: [{
      name: 'Malibu-app-v1.9.1.dmg',
      browser_download_url:
        'https://github.com/MalibuAI/malibu-apple/releases/download/app-v1.9.1/Malibu-app-v1.9.1.dmg',
      digest: `sha256:${DMG_SHA}`,
    }],
  };
  const { fetchImpl, seen } = cliOnlyThenPinFetch({ latest: appLatest });
  const release = await resolvePublicMalibuRelease(fetchImpl);
  assert.equal(release.tag, MALIBU_RELEASE_TAG);
  assert.equal(release.sha256, SIGNED_DMG_SHA);
  assert.equal(seen.some((href) => href.includes('/app-v1.9.1/')), false);
});

test('resolvePublicMalibuRelease keeps failing closed for other Latest failures', async () => {
  const latest = latestReleaseJSON({ immutable: false });
  const seen = [];
  const fetchImpl = async (url) => {
    const href = String(url);
    seen.push(href);
    if (href === LATEST_RELEASE_API_URL) return fakeResponse(href, JSON.stringify(latest));
    if (href.endsWith('/checksums.txt.sig')) {
      return fakeResponse(href, CHECKSUM_SIG, 'application/octet-stream');
    }
    if (href.endsWith('/checksums.txt')) return fakeResponse(href, CHECKSUM_TEXT, 'text/plain');
    if (href.endsWith('/release-provenance.json')) {
      return fakeResponse(href, JSON.stringify(PROVENANCE));
    }
    throw new Error(`unexpected fetch ${href}`);
  };
  await assert.rejects(
    () => resolvePublicMalibuRelease(fetchImpl),
    /latest-release is not an immutable published Malibu tag/,
  );
  assert.equal(seen.includes(PINNED_RELEASE_API_URL), false);
});

async function callReleaseAPI(fetchImpl) {
  const handler = createRequire(import.meta.url)('../api/malibu-release.js');
  const headers = {};
  const res = {
    statusCode: 0,
    body: '',
    setHeader(name, value) { headers[name.toLowerCase()] = value; },
    end(body) { this.body = body; },
  };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = fetchImpl;
  try {
    await handler({ method: 'GET' }, res);
  } finally {
    globalThis.fetch = originalFetch;
  }
  return { status: res.statusCode, headers, body: JSON.parse(res.body) };
}

test('/api/malibu-release serves the verified pin instead of 502 when Latest has no DMG', async () => {
  const { fetchImpl } = cliOnlyThenPinFetch();
  const { status, body, headers } = await callReleaseAPI(fetchImpl);
  assert.equal(status, 200);
  assert.equal(body.tag, MALIBU_RELEASE_TAG);
  assert.equal(body.url, MALIBU_DOWNLOAD_URL);
  assert.equal(body.sha256, SIGNED_DMG_SHA);
  assert.equal(body.checksums, SIGNED_CHECKSUMS);
  assert.match(headers['cache-control'], /s-maxage=300/);

  const failing = await callReleaseAPI(async () => {
    throw new Error('latest-release request failed: HTTP 502');
  });
  assert.equal(failing.status, 502);
  assert.deepEqual(failing.body, { error: 'release_unavailable' });
});
