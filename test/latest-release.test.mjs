import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';

import {
  APP_TAG_REFS_API_URL,
  appReleaseApiUrl,
  bindAppRelease,
  compareAppTags,
  parseAppcast,
  resolveNewestAppRelease,
  SPARKLE_PUBLIC_KEYS_BASE64,
  verifyAppRelease,
  verifySparkleSignature,
} from '../j/latest-release.mjs';
import {
  fallbackMalibuRelease,
  githubMalibuDownloadUrl,
  isAcceptedMalibuDownload,
  isTagAtLeast,
  loadPublicMalibuRelease,
  malibuReleaseLabel,
  MALIBU_DMG_SHA256,
  MALIBU_DOWNLOAD_URL,
  MALIBU_RELEASE_COMMIT,
  MALIBU_RELEASE_TAG,
} from '../j/release.mjs';
import {
  ACCEPTED_ASSET_SHA256,
  ACCEPTED_SOURCE_COMMIT,
  ACCEPTED_TAG,
  followNewestAppRelease,
  releasePinMatchesReviewedPin,
  renderReleasePin,
  validateReferralRelease,
  verifyReferralDownload,
} from '../scripts/verify-referral-download.mjs';

const REPO_BASE = 'https://github.com/MalibuAI/malibu-apple/releases/download/';

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

const bytesOf = (text) => new TextEncoder().encode(text);

function newSparkleKey() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  return { privateKey, publicBase64: raw.toString('base64') };
}

const SPARKLE = newSparkleKey();
const OTHER_SPARKLE = newSparkleKey();
const KEYS = { sparkleKeys: [SPARKLE.publicBase64] };

// A complete, self-consistent app release: GitHub metadata plus asset bytes.
function makeAppRelease(tag, overrides = {}) {
  const version = tag.slice('app-v'.length);
  const commit = overrides.commit ?? 'c'.repeat(40);
  const dmgName = `Malibu-${tag}.dmg`;
  const dmg = overrides.dmg ?? new Uint8Array(randomBytes(4096));
  const dmgSha = sha256(dmg);
  const signer = overrides.signer ?? SPARKLE.privateKey;
  const signature = sign(null, dmg, signer).toString('base64');
  const manifest = {
    bundle_identifier: 'tech.malibu.app',
    dmg_asset: dmgName,
    dmg_sha256: dmgSha,
    malibu_version: version,
    notarization: 'accepted',
    repository: 'MalibuAI/malibu-apple',
    schema_version: 1,
    source_commit: commit,
    stapling: 'validated',
    tag,
    ...overrides.manifest,
  };
  const appcast = overrides.appcast ?? `<?xml version="1.0" standalone="yes"?>
<rss xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle" version="2.0">
  <channel>
    <item>
      <sparkle:shortVersionString>${version}</sparkle:shortVersionString>
      <enclosure url="https://example.invalid/${dmgName}" length="${overrides.appcastLength ?? dmg.byteLength}" type="application/octet-stream" sparkle:edSignature="${signature}"/>
    </item>
  </channel>
</rss>`;
  const files = {
    [dmgName]: dmg,
    [`${dmgName}.sha256`]: bytesOf(overrides.shaLine ?? `${dmgSha}  ${dmgName}\n`),
    'candidate-manifest.json': bytesOf(JSON.stringify(manifest)),
    'appcast.xml': bytesOf(appcast),
  };
  const base = `${REPO_BASE}${tag}/`;
  const release = {
    tag_name: tag,
    draft: false,
    prerelease: false,
    immutable: true,
    target_commitish: commit,
    assets: Object.entries(files).map(([name, bytes]) => ({
      name,
      size: bytes.byteLength,
      browser_download_url: base + name,
      digest: `sha256:${sha256(bytes)}`,
    })),
    ...overrides.release,
  };
  return { release, files, base, dmgSha, dmgName };
}

function fakeResponse(url, bytes, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    url,
    headers: new Headers({ 'content-length': String(bytes.byteLength) }),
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

// fetch over a set of fake releases; `tags` lists the app-v refs GitHub reports.
function fakeGitHub(releases, tags = releases.map((r) => r.release.tag_name)) {
  const seen = [];
  const fetchImpl = async (url) => {
    const href = String(url);
    seen.push(href);
    if (href === APP_TAG_REFS_API_URL) {
      return fakeResponse(href, bytesOf(JSON.stringify(tags.map((tag) => ({ ref: `refs/tags/${tag}` })))));
    }
    for (const fixture of releases) {
      if (href === appReleaseApiUrl(fixture.release.tag_name)) {
        return fakeResponse(href, bytesOf(JSON.stringify(fixture.release)));
      }
      if (href.startsWith(fixture.base)) {
        const bytes = fixture.files[href.slice(fixture.base.length)];
        if (bytes) return fakeResponse(href, bytes);
      }
    }
    return fakeResponse(href, bytesOf('{"message":"Not Found"}'), 404);
  };
  return { fetchImpl, seen };
}

test('the committed pin is Malibu 1.9.2 and matches the reviewed build gate', () => {
  assert.equal(MALIBU_RELEASE_TAG, 'app-v1.9.2');
  assert.equal(
    MALIBU_DOWNLOAD_URL,
    'https://github.com/MalibuAI/malibu-apple/releases/download/app-v1.9.2/Malibu-app-v1.9.2.dmg',
  );
  assert.equal(MALIBU_DMG_SHA256, 'e638bcdf8404087be2975a3baddceffa9f2f8b1982c119044f71c37508a69b24');
  assert.equal(releasePinMatchesReviewedPin(), true);
  assert.equal(ACCEPTED_TAG, MALIBU_RELEASE_TAG);
  assert.equal(ACCEPTED_SOURCE_COMMIT, MALIBU_RELEASE_COMMIT);
  assert.equal(ACCEPTED_ASSET_SHA256['Malibu-app-v1.9.2.dmg'], MALIBU_DMG_SHA256);
  assert.equal(malibuReleaseLabel(), 'v1.9.2');
  assert.deepEqual(SPARKLE_PUBLIC_KEYS_BASE64, ['JkTDWnRJfOI3YIlpfJKvasWkxb0O1j/7ObGYiIA7big=']);
});

test('isAcceptedMalibuDownload accepts only immutable GitHub app release DMGs', () => {
  const tag = 'app-v1.9.9';
  const sha = 'b'.repeat(64);
  const ok = { tag, url: githubMalibuDownloadUrl(tag), sha256: sha };
  assert.equal(isAcceptedMalibuDownload(fallbackMalibuRelease()), true);
  assert.equal(isAcceptedMalibuDownload(ok), true);
  for (const bad of [
    { ...ok, tag: 'app-v1.9.8' },
    { ...ok, sha256: 'B'.repeat(64) },
    { ...ok, url: `${ok.url}?x=1` },
    { ...ok, url: ok.url.replace('github.com', 'evil.test') },
    { ...ok, url: 'https://download.malibu.tech/Malibu-app-v1.9.9.dmg' },
    { ...ok, url: 'https://github.com/Other/repo/releases/download/app-v1.9.9/Malibu-app-v1.9.9.dmg' },
    { tag: 'v1.8.328', url: `${REPO_BASE}v1.8.328/Malibu-v1.8.328.dmg`, sha256: sha },
    null,
  ]) {
    assert.equal(isAcceptedMalibuDownload(bad), false, JSON.stringify(bad));
  }
  assert.throws(() => githubMalibuDownloadUrl('app-v1.9.9/../x'), /not a Malibu app release tag/);
});

test('app tags compare numerically and malformed tags never pass', () => {
  assert.equal(isTagAtLeast('app-v1.9.2', 'app-v1.9.2'), true);
  assert.equal(isTagAtLeast('app-v1.10.0', 'app-v1.9.2'), true);
  assert.equal(isTagAtLeast('app-v1.9.1', 'app-v1.9.2'), false);
  assert.equal(isTagAtLeast('v9.9.9', 'app-v1.9.2'), false);
  assert.equal(isTagAtLeast('app-v9007199254740994.0.0', 'app-v9007199254740993.0.0'), true);
  assert.equal(compareAppTags('app-v1.10.0', 'app-v1.9.9'), 1);
  assert.equal(malibuReleaseLabel('v1.8.328'), '');
});

test('loadPublicMalibuRelease serves the built pin without any request', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('no request expected'); };
  try {
    assert.deepEqual(await loadPublicMalibuRelease(), fallbackMalibuRelease());
  } finally {
    globalThis.fetch = original;
  }
});

test('verifyAppRelease accepts a release whose bytes, manifest and Sparkle signature all bind', async () => {
  const fixture = makeAppRelease('app-v1.9.9');
  const { fetchImpl } = fakeGitHub([fixture]);
  const got = await verifyAppRelease(fixture.release, fetchImpl, KEYS);
  assert.deepEqual(got, {
    tag: 'app-v1.9.9',
    url: githubMalibuDownloadUrl('app-v1.9.9'),
    sha256: fixture.dmgSha,
    commit: 'c'.repeat(40),
  });
  assert.equal(isAcceptedMalibuDownload(got), true);
});

test('bindAppRelease refuses releases that are not immutable, published and digest-bound', () => {
  const { release } = makeAppRelease('app-v1.9.9');
  assert.equal(bindAppRelease(release).tag, 'app-v1.9.9');
  const broken = [
    { ...release, draft: true },
    { ...release, prerelease: true },
    { ...release, immutable: false },
    { ...release, target_commitish: 'main' },
    { ...release, tag_name: 'v1.9.9' },
    { ...release, assets: release.assets.filter((a) => a.name !== 'appcast.xml') },
    { ...release, assets: [...release.assets, release.assets[0]] },
    { ...release, assets: release.assets.map((a) => ({ ...a, digest: undefined })) },
    { ...release, assets: release.assets.map((a) => ({ ...a, browser_download_url: a.browser_download_url.replace('MalibuAI', 'Other') })) },
  ];
  for (const bad of broken) assert.throws(() => bindAppRelease(bad), /app-release/);
  assert.throws(() => bindAppRelease(release, 'app-v1.9.8'), /not an immutable published/);
});

test('verifyAppRelease fails closed on any byte, manifest or signature mismatch', async () => {
  const cases = [
    [{ signer: OTHER_SPARKLE.privateKey }, /Sparkle signature does not verify/],
    [{ shaLine: `${'0'.repeat(64)}  Malibu-app-v1.9.9.dmg\n` }, /\.sha256 file does not bind/],
    [{ manifest: { notarization: 'rejected' } }, /candidate manifest/],
    [{ manifest: { stapling: 'missing' } }, /candidate manifest/],
    [{ manifest: { source_commit: 'd'.repeat(40) } }, /candidate manifest/],
    [{ manifest: { dmg_sha256: 'e'.repeat(64) } }, /candidate manifest/],
    [{ manifest: { tag: 'app-v1.9.8' } }, /candidate manifest/],
    [{ appcastLength: 1 }, /appcast does not describe/],
    [{ appcast: '<item></item><item></item>' }, /exactly one item/],
  ];
  for (const [overrides, expected] of cases) {
    const fixture = makeAppRelease('app-v1.9.9', overrides);
    const { fetchImpl } = fakeGitHub([fixture]);
    await assert.rejects(() => verifyAppRelease(fixture.release, fetchImpl, KEYS), expected);
  }

  // Bytes served that do not match the GitHub digest.
  const fixture = makeAppRelease('app-v1.9.9');
  const tampered = { ...fixture, files: { ...fixture.files, [fixture.dmgName]: new Uint8Array(4096) } };
  await assert.rejects(
    () => verifyAppRelease(fixture.release, fakeGitHub([tampered]).fetchImpl, KEYS),
    /digest mismatch for Malibu-app-v1\.9\.9\.dmg/,
  );

  // The real Malibu key does not verify a signature from a test key.
  await assert.rejects(
    () => verifyAppRelease(fixture.release, fakeGitHub([fixture]).fetchImpl),
    /Sparkle signature does not verify/,
  );
});

test('verifySparkleSignature and parseAppcast reject malformed input', () => {
  const dmg = bytesOf('dmg');
  const sig = sign(null, dmg, SPARKLE.privateKey).toString('base64');
  assert.equal(verifySparkleSignature(dmg, sig, [SPARKLE.publicBase64]), true);
  assert.equal(verifySparkleSignature(bytesOf('dmh'), sig, [SPARKLE.publicBase64]), false);
  assert.equal(verifySparkleSignature(dmg, 'not base64!', [SPARKLE.publicBase64]), false);
  assert.equal(verifySparkleSignature(dmg, Buffer.alloc(63).toString('base64'), [SPARKLE.publicBase64]), false);
  assert.equal(verifySparkleSignature(dmg, undefined, [SPARKLE.publicBase64]), false);
  const twoSigs = '<item><enclosure length="1" sparkle:edSignature="a" sparkle:edSignature="b"/></item>';
  assert.equal(parseAppcast(twoSigs).edSignature, null);
});

test('resolveNewestAppRelease picks the newest verified release above the floor', async () => {
  const older = makeAppRelease('app-v1.9.3');
  const newer = makeAppRelease('app-v1.10.0');
  const { fetchImpl, seen } = fakeGitHub([older, newer], ['app-v1.9.1', 'app-v1.9.2', 'app-v1.9.3', 'app-v1.10.0']);
  const got = await resolveNewestAppRelease('app-v1.9.2', fetchImpl, KEYS);
  assert.equal(got.tag, 'app-v1.10.0');
  assert.equal(seen.includes(appReleaseApiUrl('app-v1.9.3')), false);

  // A tag with no published release yet is skipped.
  const pending = fakeGitHub([older], ['app-v1.9.3', 'app-v1.9.4']);
  assert.equal((await resolveNewestAppRelease('app-v1.9.2', pending.fetchImpl, KEYS)).tag, 'app-v1.9.3');

  // Nothing newer than the floor.
  const none = fakeGitHub([], ['app-v1.9.1', 'app-v1.9.2', 'v1.9.9', 'app-v1.9.2-rc1']);
  assert.equal(await resolveNewestAppRelease('app-v1.9.2', none.fetchImpl, KEYS), null);
  assert.equal(none.seen.length, 1);
});

test('followNewestAppRelease keeps the pin when the newest release is missing or bad', async () => {
  const logs = [];
  const log = (line) => logs.push(line);

  const bad = makeAppRelease('app-v1.9.3', { manifest: { notarization: 'rejected' } });
  assert.equal(await followNewestAppRelease(fakeGitHub([bad]).fetchImpl, { ...KEYS, log }), null);
  assert.match(logs.join('\n'), /Skipping app-v1\.9\.3: .*candidate manifest/);

  // A bad newest release does not hide a good older one above the pin.
  const good4 = makeAppRelease('app-v1.9.4');
  const bad5 = makeAppRelease('app-v1.9.5', { signer: OTHER_SPARKLE.privateKey });
  assert.equal(
    (await followNewestAppRelease(fakeGitHub([good4, bad5]).fetchImpl, { ...KEYS, log })).tag,
    'app-v1.9.4',
  );

  // Tags without a release do not use up the candidate budget.
  const strays = ['app-v1.9.10', 'app-v1.9.11', 'app-v1.9.12', 'app-v1.9.13', 'app-v1.9.14', 'app-v1.9.15'];
  const behindStrays = fakeGitHub([good4], [...strays, 'app-v1.9.4']);
  assert.equal((await followNewestAppRelease(behindStrays.fetchImpl, { ...KEYS, log })).tag, 'app-v1.9.4');

  // A GitHub request that never answers, or a body that stalls, times out.
  const hang = async () => new Promise(() => {});
  assert.equal(await followNewestAppRelease(hang, { ...KEYS, log, timeoutMs: 50 }), null);
  assert.match(logs.at(-1), /aborted/);
  const stall = async (url) => ({
    ok: true,
    status: 200,
    url,
    headers: new Headers(),
    body: { getReader: () => ({ read: () => new Promise(() => {}), cancel: async () => {} }) },
  });
  assert.equal(await followNewestAppRelease(stall, { ...KEYS, log, timeoutMs: 50 }), null);

  // Odd thrown values and a throwing logger still keep the pin.
  const weird = async () => { throw Object.create(null); };
  assert.equal(await followNewestAppRelease(weird, { ...KEYS, log }), null);
  const throwingLog = () => { throw new Error('log failed'); };
  assert.equal(await followNewestAppRelease(weird, { ...KEYS, log: throwingLog }), null);

  const mutable = makeAppRelease('app-v1.9.3', { release: { immutable: false } });
  assert.equal(await followNewestAppRelease(fakeGitHub([mutable]).fetchImpl, { ...KEYS, log }), null);

  const down = async () => { throw new Error('network down'); };
  assert.equal(await followNewestAppRelease(down, { ...KEYS, log }), null);
  assert.match(logs.at(-1), /network down/);

  const good = makeAppRelease('app-v1.9.3');
  const got = await followNewestAppRelease(fakeGitHub([good]).fetchImpl, { ...KEYS, log });
  assert.equal(got.tag, 'app-v1.9.3');
});

test('the build gate requires the exact reviewed pin before following', async () => {
  const fixture = makeAppRelease(ACCEPTED_TAG, { commit: ACCEPTED_SOURCE_COMMIT });
  const reviewed = {
    ...fixture.release,
    assets: fixture.release.assets.map((asset) => ({
      ...asset,
      digest: `sha256:${ACCEPTED_ASSET_SHA256[asset.name]}`,
    })),
  };
  validateReferralRelease(reviewed);
  assert.throws(
    () => validateReferralRelease({ ...reviewed, target_commitish: 'd'.repeat(40) }),
    /accepted immutable source/,
  );
  for (const name of Object.keys(ACCEPTED_ASSET_SHA256)) {
    assert.throws(
      () => validateReferralRelease({
        ...reviewed,
        assets: reviewed.assets.map((a) => (a.name === name ? { ...a, digest: `sha256:${'0'.repeat(64)}` } : a)),
      }),
      /digest is not accepted/,
    );
  }

  // A pinned release whose digests are not the reviewed ones stops the build,
  // and nothing newer is looked at, even with following on.
  const { fetchImpl, seen } = fakeGitHub([fixture, makeAppRelease('app-v1.9.3')]);
  await assert.rejects(
    () => verifyReferralDownload(fetchImpl, { ...KEYS, follow: true }),
    /digest is not accepted/,
  );
  assert.equal(seen.includes(APP_TAG_REFS_API_URL), false);

  // A pin request that never answers fails the build instead of hanging.
  await assert.rejects(
    () => verifyReferralDownload(async () => new Promise(() => {}), { ...KEYS, pinTimeoutMs: 50 }),
    /aborted/,
  );
});

test('renderReleasePin writes an importable pin and refuses unverified values', async () => {
  const release = {
    tag: 'app-v1.9.3',
    url: githubMalibuDownloadUrl('app-v1.9.3'),
    sha256: 'f'.repeat(64),
    commit: 'a'.repeat(40),
  };
  const dir = await mkdtemp(join(tmpdir(), 'release-pin-'));
  try {
    const path = join(dir, 'release-pin.mjs');
    await writeFile(path, renderReleasePin(release));
    const mod = await import(pathToFileURL(path).href);
    assert.equal(mod.MALIBU_RELEASE_TAG, release.tag);
    assert.equal(mod.MALIBU_DMG_SHA256, release.sha256);
    assert.equal(mod.MALIBU_RELEASE_COMMIT, release.commit);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  assert.throws(() => renderReleasePin({ ...release, tag: "app-v1.9.3';x='" }), /unverified/);
  assert.throws(() => renderReleasePin({ ...release, commit: 'main' }), /unverified/);

  // The committed file keeps the shape the build rewrites.
  const committed = await readFile(new URL('../j/release-pin.mjs', import.meta.url), 'utf8');
  for (const name of ['MALIBU_RELEASE_TAG', 'MALIBU_DMG_SHA256', 'MALIBU_RELEASE_COMMIT']) {
    assert.match(committed, new RegExp(`export const ${name} =`));
  }
});

test('/api/malibu-release serves the built pin without calling GitHub', async () => {
  const handler = createRequire(import.meta.url)('../api/malibu-release.js');
  const headers = {};
  const res = {
    statusCode: 0,
    body: '',
    setHeader(name, value) { headers[name.toLowerCase()] = value; },
    end(body) { this.body = body; },
  };
  const original = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('no request expected'); };
  try {
    await handler({ method: 'GET' }, res);
  } finally {
    globalThis.fetch = original;
  }
  assert.equal(res.statusCode, 200);
  assert.deepEqual(JSON.parse(res.body), {
    tag: 'app-v1.9.2',
    url: MALIBU_DOWNLOAD_URL,
    sha256: MALIBU_DMG_SHA256,
  });
  assert.match(headers['cache-control'], /s-maxage=300/);
});
