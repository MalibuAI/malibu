import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  PINNED_PUBLIC_KEY_HEX, LIST_NAME, SIG_NAME, SCHEMA_VERSION, EXIT, SignError,
  publicKeyFromHex, parseJsonStrict, readCurrent, readDenyListStrict, readReleasesFile, signNext,
  writeBoth, serializeList, validateList, parseArgs, loadPrivateKey, main, addRelease, DEFAULT_MAX_RELEASES,
} from '../scripts/sign-enclave-releases.mjs';
import {
  PINNED_PUBLIC_KEY_HEX as DENYLIST_PUBLIC_KEY_HEX,
  LIST_NAME as DENYLIST_NAME,
  SIG_NAME as DENYLIST_SIG_NAME,
  publicKeyFromHex as denyListPublicKeyFromHex,
} from '../scripts/sign-enclave-denylist.mjs';

const WELL_KNOWN = new URL('../public/.well-known/', import.meta.url);

function testKey() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const hex = publicKey.export({ format: 'der', type: 'spki' }).subarray(12).toString('hex');
  return { privateKey, publicKey, hex };
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'releases-'));

const SAMPLE_RELEASE = {
  compose_hash: 'aa'.repeat(32),
  role: 'current',
  malibu_core_commit: '11'.repeat(20),
  confinement_hashes: ['bb'.repeat(32)],
};

const SECOND_RELEASE = {
  compose_hash: 'cc'.repeat(32),
  role: 'previous',
  malibu_core_commit: '22'.repeat(20),
  confinement_hashes: ['bb'.repeat(32)],
};

test('committed release manifest is signed, canonical, and disjoint from the deny list', () => {
  const bytes = fs.readFileSync(new URL(LIST_NAME, WELL_KNOWN));
  const sig = fs.readFileSync(new URL(SIG_NAME, WELL_KNOWN));
  assert.equal(sig.length, 64, 'raw 64-byte Ed25519 signature');
  assert.ok(crypto.verify(null, bytes, publicKeyFromHex(PINNED_PUBLIC_KEY_HEX), sig));
  const list = parseJsonStrict(bytes.toString('utf8'));
  assert.deepEqual(Object.keys(list), ['schema_version', 'version', 'issued_at', 'releases']);
  assert.equal(list.schema_version, SCHEMA_VERSION);
  assert.ok(list.version >= 2, 'above the app bundled version 1');
  assert.match(list.issued_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  const validated = validateList(list);
  assert.equal(Buffer.compare(bytes, serializeList(validated)), 0);
  assert.ok(bytes.length <= 1 << 20);
  assert.equal(list.releases.filter((r) => r.role === 'current').length, 1);

  const deny = readDenyListStrict(fileURLToPath(WELL_KNOWN), denyListPublicKeyFromHex(DENYLIST_PUBLIC_KEY_HEX));
  const revoked = new Set(deny.revoked.map((h) => h.toLowerCase()));
  for (const r of list.releases) {
    assert.ok(!revoked.has(r.compose_hash), `release ${r.compose_hash} is revoked`);
  }
});

test('release manifest signing key is distinct from the deny-list key', () => {
  assert.equal(PINNED_PUBLIC_KEY_HEX, '966402915431ac02a93f58a7ad8020b4820e293a473006412c7a06ae307a8e60');
  assert.notEqual(PINNED_PUBLIC_KEY_HEX, DENYLIST_PUBLIC_KEY_HEX);
});

test('gitattributes protects both signed release manifest files', () => {
  const attrs = fs.readFileSync(new URL('../.gitattributes', import.meta.url), 'utf8');
  assert.match(attrs, /^public\/\.well-known\/malibu-enclave-releases\.json\s+-text$/m);
  assert.match(attrs, /^public\/\.well-known\/malibu-enclave-releases\.json\.sig\s+binary$/m);
});

test('vercel serves both manifest files without rewrites or redirects', () => {
  const cfg = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const paths = [`/.well-known/${LIST_NAME}`, `/.well-known/${SIG_NAME}`];
  const apexRules = [...(cfg.redirects || []), ...(cfg.rewrites || [])]
    .filter((r) => !(r.has || []).some((c) => c.type === 'host' && c.value !== 'malibu.tech'));
  for (const r of apexRules) {
    assert.ok(!paths.includes(r.source), `${r.source} is redirected or rewritten`);
    assert.ok(!/^\/(\(\.\*\)|\(\.\+\)|:[a-zA-Z]+[*+])/.test(r.source), `catch-all ${r.source}`);
    if (r.source.startsWith('/.well-known/')) assert.ok(!/[:(*+]/.test(r.source), `pattern ${r.source}`);
  }
  const headersFor = (name) => cfg.headers.find((h) => h.source === `/.well-known/${name}`)?.headers || [];
  for (const [name, type] of [[LIST_NAME, 'application/json'], [SIG_NAME, 'application/octet-stream']]) {
    const hs = headersFor(name);
    assert.ok(hs.some((h) => h.key === 'Content-Type' && h.value === type), `${name} Content-Type`);
    assert.ok(hs.some((h) => h.key === 'Cache-Control' && /max-age=300/.test(h.value)), `${name} Cache-Control`);
  }
});

test('monotonic version bump, carry-forward, and backdated clock rejection', () => {
  const k = testKey();
  const t1 = new Date(Date.UTC(2026, 11, 26, 2, 0, 0, 456));
  const first = signNext({ current: null, releases: [SAMPLE_RELEASE, SECOND_RELEASE], privateKey: k.privateKey, publicKey: k.publicKey, now: t1 });
  assert.equal(first.list.schema_version, SCHEMA_VERSION);
  assert.equal(first.list.version, 2);
  assert.equal(first.list.issued_at, '2026-12-26T02:00:00Z');
  assert.ok(crypto.verify(null, first.bytes, k.publicKey, first.sig));

  const second = signNext({ current: first.list, privateKey: k.privateKey, publicKey: k.publicKey, now: t1 });
  assert.equal(second.list.version, 3);
  assert.deepEqual(second.list.releases, first.list.releases);

  const earlier = new Date(Date.UTC(2026, 11, 25, 0, 0, 0));
  assert.throws(() => signNext({ current: first.list, privateKey: k.privateKey, publicKey: k.publicKey, now: earlier }),
    (e) => e instanceof SignError && e.code === EXIT.USAGE);
  assert.throws(() => signNext({ current: null, privateKey: k.privateKey, publicKey: k.publicKey, now: t1 }),
    (e) => e instanceof SignError && e.code === EXIT.USAGE);
  assert.throws(() => signNext({
    current: null, releases: [SAMPLE_RELEASE], revoked: [SAMPLE_RELEASE.compose_hash],
    privateKey: k.privateKey, publicKey: k.publicKey, now: t1,
  }), (e) => e instanceof SignError && e.code === EXIT.USAGE);
});

test('validation rejects bad schema, roles, dates, duplicates, zero hashes, and extra keys', () => {
  const base = { schema_version: 1, version: 2, issued_at: '2026-12-26T02:00:00Z', releases: [SAMPLE_RELEASE] };
  assert.throws(() => validateList({ ...base, schema_version: 2 }));
  assert.throws(() => validateList({ ...base, version: 0 }));
  assert.throws(() => validateList({ ...base, version: Number.MAX_SAFE_INTEGER + 1 }));
  assert.throws(() => validateList({ ...base, issued_at: '2026-02-30T00:00:00Z' }));
  assert.throws(() => validateList({ ...base, issued_at: '2026-12-26T02:00:00.000Z' }));
  assert.throws(() => validateList({ ...base, releases: [] }));
  assert.throws(() => validateList({ ...base, extra: true }));
  assert.throws(() => validateList({ ...base, releases: [{ ...SAMPLE_RELEASE, extra: 1 }] }));
  assert.throws(() => validateList({ ...base, releases: [{ ...SAMPLE_RELEASE, confinement_hashes: [] }] }));
  assert.throws(() => validateList({ ...base, releases: [{ ...SAMPLE_RELEASE, confinement_hashes: ['0'.repeat(64)] }] }));
  assert.throws(() => validateList({ ...base, releases: [{ ...SAMPLE_RELEASE, compose_hash: '0'.repeat(64) }] }));
  assert.throws(() => validateList({ ...base, releases: [{ ...SAMPLE_RELEASE, malibu_core_commit: '0'.repeat(40) }] }));
  assert.throws(() => validateList({ ...base, releases: [{ ...SAMPLE_RELEASE, malibu_core_commit: 'short' }] }));
  assert.throws(() => validateList({ ...base, releases: [{ ...SAMPLE_RELEASE, role: 'curret' }] }));
  assert.throws(() => validateList({ ...base, releases: [{ ...SAMPLE_RELEASE, role: ' current ' }] }));
  assert.throws(() => validateList({ ...base, releases: [SECOND_RELEASE] })); // zero current
  assert.throws(() => validateList({ ...base, releases: [SAMPLE_RELEASE, { ...SECOND_RELEASE, role: 'current' }] })); // two current
  assert.throws(() => validateList({ ...base, releases: [SAMPLE_RELEASE, { ...SAMPLE_RELEASE, role: 'previous', compose_hash: SAMPLE_RELEASE.compose_hash.toUpperCase() }] }));
  assert.throws(() => validateList({ ...base, releases: [{ ...SAMPLE_RELEASE, image_digests: ['bad'] }] }));
  assert.deepEqual(
    validateList({
      ...base,
      releases: [{
        ...SAMPLE_RELEASE,
        compose_hash: SAMPLE_RELEASE.compose_hash.toUpperCase(),
        confinement_hashes: ['dd'.repeat(32), 'BB'.repeat(32), 'bb'.repeat(32)],
        image_digests: [`ghcr.io/malibuai/gw@sha256:${'ee'.repeat(32)}`],
      }],
    }).releases[0].confinement_hashes,
    ['bb'.repeat(32), 'dd'.repeat(32)],
  );
});

test('strict JSON parser rejects duplicate keys and BOM', () => {
  assert.throws(() => parseJsonStrict('{"a":1,"a":2}'), /duplicate JSON key/);
  assert.throws(() => parseJsonStrict('[{"compose_hash":"x","compose_hash":"y"}]'), /duplicate JSON key/);
  assert.throws(() => parseJsonStrict('\uFEFF{"a":1}'), /BOM/);
  assert.deepEqual(parseJsonStrict('{"a":1,"b":{"c":"d"}}'), { a: 1, b: { c: 'd' } });
});

test('readReleasesFile accepts valid array or releases object and rejects duplicates/extras', () => {
  const dir = tmp();
  const arrFile = path.join(dir, 'arr.json');
  fs.writeFileSync(arrFile, JSON.stringify([SAMPLE_RELEASE]));
  assert.deepEqual(readReleasesFile(arrFile), [SAMPLE_RELEASE]);

  const objFile = path.join(dir, 'obj.json');
  fs.writeFileSync(objFile, JSON.stringify({ releases: [SAMPLE_RELEASE] }));
  assert.deepEqual(readReleasesFile(objFile), [SAMPLE_RELEASE]);

  const extraFile = path.join(dir, 'extra.json');
  fs.writeFileSync(extraFile, JSON.stringify({ releases: [SAMPLE_RELEASE], version: 9 }));
  assert.throws(() => readReleasesFile(extraFile), (e) => e.code === EXIT.USAGE);

  const dupFile = path.join(dir, 'dup.json');
  fs.writeFileSync(dupFile, '[{"compose_hash":"a","compose_hash":"b"}]');
  assert.throws(() => readReleasesFile(dupFile), (e) => e.code === EXIT.USAGE);
});

test('signing with a mismatched key fails verification', () => {
  const a = testKey();
  const b = testKey();
  assert.throws(() => signNext({ current: null, releases: [SAMPLE_RELEASE], privateKey: a.privateKey, publicKey: b.publicKey }),
    (e) => e instanceof SignError && e.code === EXIT.VERIFY);
});

test('round trip, tamper detection, wrong sig length, missing partner, and symlink rejection', () => {
  const k = testKey();
  const dir = tmp();
  const first = signNext({ current: null, releases: [SAMPLE_RELEASE], privateKey: k.privateKey, publicKey: k.publicKey });
  writeBoth(dir, first.bytes, first.sig);
  assert.deepEqual(readCurrent(dir, k.publicKey), first.list);

  // Tampered manifest bytes
  fs.writeFileSync(path.join(dir, LIST_NAME), serializeList({ ...first.list, version: 9 }));
  assert.throws(() => readCurrent(dir, k.publicKey), (e) => e.code === EXIT.CURRENT);

  // Wrong signature length
  fs.writeFileSync(path.join(dir, LIST_NAME), first.bytes);
  fs.writeFileSync(path.join(dir, SIG_NAME), Buffer.alloc(63));
  assert.throws(() => readCurrent(dir, k.publicKey), (e) => e.code === EXIT.CURRENT);

  // Missing signature / missing list
  fs.rmSync(path.join(dir, SIG_NAME));
  assert.throws(() => readCurrent(dir, k.publicKey), (e) => e.code === EXIT.CURRENT);
  fs.writeFileSync(path.join(dir, SIG_NAME), first.sig);
  fs.rmSync(path.join(dir, LIST_NAME));
  assert.throws(() => readCurrent(dir, k.publicKey), (e) => e.code === EXIT.CURRENT);

  // Dangling symlink must NOT silently look like empty dir
  fs.symlinkSync(path.join(dir, 'nonexistent'), path.join(dir, LIST_NAME));
  assert.throws(() => readCurrent(dir, k.publicKey), (e) => e.code === EXIT.CURRENT);

  assert.equal(readCurrent(tmp(), k.publicKey), null);
});

test('writeBoth rolls back only listPath on second rename failure and reports rollback failure', () => {
  const k = testKey();
  const dir = tmp();
  const first = signNext({ current: null, releases: [SAMPLE_RELEASE], privateKey: k.privateKey, publicKey: k.publicKey });
  writeBoth(dir, first.bytes, first.sig);
  const next = signNext({ current: first.list, privateKey: k.privateKey, publicKey: k.publicKey });

  let calls = 0;
  const failSecondRename = (src, dst) => {
    calls++;
    if (calls === 2) throw new Error('simulated failure on sig swap');
    return fs.renameSync(src, dst);
  };
  assert.throws(() => writeBoth(dir, next.bytes, next.sig, { rename: failSecondRename }),
    (e) => e.code === EXIT.WRITE && /previous files left in place/.test(e.message));
  assert.deepEqual(fs.readFileSync(path.join(dir, LIST_NAME)), first.bytes);
  assert.deepEqual(fs.readFileSync(path.join(dir, SIG_NAME)), first.sig);

  let failCalls = 0;
  const failSecondAndRollback = (src, dst) => {
    failCalls++;
    if (failCalls === 2 || failCalls === 3) throw new Error('simulated rollback failure');
    return fs.renameSync(src, dst);
  };
  assert.throws(() => writeBoth(dir, next.bytes, next.sig, { rename: failSecondAndRollback }),
    (e) => e.code === EXIT.WRITE && /rollback of the manifest also failed/.test(e.message));
});

test('parseArgs, loadPrivateKey, and CLI error handling leak nothing secret', () => {
  assert.deepEqual(parseArgs(['--key', 'a.pem', '--out', 'dir', '--releases', 'r.json']), {
    key: 'a.pem', out: 'dir', releasesFile: 'r.json', help: false,
    addRelease: false, composeHash: '', confinementHashes: [], commit: '', imageDigests: [], maxReleases: DEFAULT_MAX_RELEASES,
  });
  assert.throws(() => parseArgs(['--key', 'a.pem', '--key', 'b.pem']), (e) => e.code === EXIT.USAGE);
  assert.throws(() => parseArgs(['--key', '']), (e) => e.code === EXIT.USAGE);

  const logs = [];
  const sink = { log: (m) => logs.push(m), error: (m) => logs.push(m) };
  assert.equal(main([], sink), EXIT.USAGE);
  assert.equal(main(['--key'], sink), EXIT.USAGE);
  assert.equal(main(['--super-secret-arg'], sink), EXIT.USAGE);
  assert.ok(!logs.join('\n').includes('super-secret-arg'));
  assert.equal(main(['--help'], sink), EXIT.OK);

  const dir = tmp();
  assert.throws(() => loadPrivateKey(path.join(dir, 'missing.pem'), PINNED_PUBLIC_KEY_HEX), (e) => e.code === EXIT.KEY);
  const keyPath = path.join(dir, 'k.pem');
  const k = testKey();
  fs.writeFileSync(keyPath, k.privateKey.export({ format: 'pem', type: 'pkcs8' }));
  assert.equal(main(['--key', keyPath, '--out', dir], sink), EXIT.KEY);
  fs.writeFileSync(keyPath, 'not a key');
  assert.equal(main(['--key', keyPath, '--out', dir], sink), EXIT.KEY);
  assert.ok(!logs.join('\n').includes('PRIVATE KEY'));
  assert.deepEqual(fs.readdirSync(dir), ['k.pem']);
});

test('readDenyListStrict rejects dangling symlinks, missing counterpart, and bad signatures with EXIT.CURRENT', () => {
  const k = testKey();
  const dir = tmp();
  assert.equal(readDenyListStrict(dir, k.publicKey), null);

  fs.symlinkSync(path.join(dir, 'missing'), path.join(dir, DENYLIST_NAME));
  assert.throws(() => readDenyListStrict(dir, k.publicKey), (e) => e instanceof SignError && e.code === EXIT.CURRENT);
  fs.unlinkSync(path.join(dir, DENYLIST_NAME));

  const bytes = Buffer.from('{"version":2,"issued_at":"2026-12-26T00:00:00Z","revoked":[]}\n', 'utf8');
  fs.writeFileSync(path.join(dir, DENYLIST_NAME), bytes);
  assert.throws(() => readDenyListStrict(dir, k.publicKey), (e) => e instanceof SignError && e.code === EXIT.CURRENT);

  fs.writeFileSync(path.join(dir, DENYLIST_SIG_NAME), Buffer.alloc(64));
  assert.throws(() => readDenyListStrict(dir, k.publicKey), (e) => e instanceof SignError && e.code === EXIT.CURRENT);

  const goodSig = crypto.sign(null, bytes, k.privateKey);
  fs.writeFileSync(path.join(dir, DENYLIST_SIG_NAME), goodSig);
  assert.deepEqual(readDenyListStrict(dir, k.publicKey).revoked, []);
});

const H = (c) => c.repeat(64);
const C = (c) => c.repeat(40);

function writeSigned(dir, k, releases, { version = 5, issuedAt = '2026-12-26T12:00:00Z' } = {}) {
  const list = validateList({ schema_version: 1, version, issued_at: issuedAt, releases });
  const bytes = serializeList(list);
  fs.writeFileSync(path.join(dir, LIST_NAME), bytes);
  fs.writeFileSync(path.join(dir, SIG_NAME), crypto.sign(null, bytes, k.privateKey));
  return list;
}

test('addRelease puts the new entry first as current and demotes the old current', () => {
  const k = testKey();
  const dir = tmp();
  const current = writeSigned(dir, k, [
    { compose_hash: H('a'), role: 'current', malibu_core_commit: C('1'), confinement_hashes: [H('b')] },
    { compose_hash: H('c'), role: 'previous', malibu_core_commit: C('2'), confinement_hashes: [H('b')] },
    { compose_hash: H('d'), role: 'next', malibu_core_commit: C('3'), confinement_hashes: [H('b')] },
  ]);
  const releases = addRelease(current, {
    compose_hash: H('E'), malibu_core_commit: C('4'), confinement_hashes: [H('f'), H('b'), H('f')],
  });
  assert.deepEqual(releases.map((r) => [r.compose_hash, r.role]), [
    [H('e'), 'current'], [H('a'), 'previous'], [H('c'), 'previous'], [H('d'), 'next'],
  ]);
  assert.deepEqual(releases[0].confinement_hashes, [H('b'), H('f')]);
  // The input manifest is not mutated.
  assert.equal(current.releases[0].role, 'current');
});

test('addRelease promotes an already listed compose_hash and keeps its confinement hashes', () => {
  const k = testKey();
  const current = writeSigned(tmp(), k, [
    { compose_hash: H('a'), role: 'current', malibu_core_commit: C('1'), confinement_hashes: [H('b')] },
    { compose_hash: H('c'), role: 'previous', malibu_core_commit: C('2'), confinement_hashes: [H('b')], image_digests: [`img@sha256:${H('9')}`] },
  ]);
  const releases = addRelease(current, { compose_hash: H('c'), malibu_core_commit: C('2'), confinement_hashes: [H('d')] });
  assert.deepEqual(releases.map((r) => [r.compose_hash, r.role]), [[H('c'), 'current'], [H('a'), 'previous']]);
  assert.deepEqual(releases[0].confinement_hashes, [H('b'), H('d')]);
  assert.deepEqual(releases[0].image_digests, [`img@sha256:${H('9')}`]);
});

test('addRelease drops the last previous entries beyond maxReleases, never the new, old current or next', () => {
  const k = testKey();
  const current = writeSigned(tmp(), k, [
    { compose_hash: H('1'), role: 'current', malibu_core_commit: C('1'), confinement_hashes: [H('b')] },
    { compose_hash: H('2'), role: 'previous', malibu_core_commit: C('2'), confinement_hashes: [H('b')] },
    { compose_hash: H('3'), role: 'next', malibu_core_commit: C('3'), confinement_hashes: [H('b')] },
    { compose_hash: H('4'), role: 'previous', malibu_core_commit: C('4'), confinement_hashes: [H('b')] },
  ]);
  const releases = addRelease(current, { compose_hash: H('5'), malibu_core_commit: C('5'), confinement_hashes: [H('b')] }, { maxReleases: 3 });
  assert.deepEqual(releases.map((r) => [r.compose_hash, r.role]), [[H('5'), 'current'], [H('1'), 'previous'], [H('3'), 'next']]);
  assert.throws(() => addRelease(current, { compose_hash: H('5'), malibu_core_commit: C('5'), confinement_hashes: [H('b')] }, { maxReleases: 1 }),
    (e) => e.code === EXIT.USAGE);
  assert.throws(() => addRelease(null, { compose_hash: H('5'), malibu_core_commit: C('5'), confinement_hashes: [H('b')] }),
    (e) => e.code === EXIT.CURRENT);
  for (const bad of [
    { compose_hash: H('0'), malibu_core_commit: C('5'), confinement_hashes: [H('b')] },
    { compose_hash: 'zz', malibu_core_commit: C('5'), confinement_hashes: [H('b')] },
    { compose_hash: H('5'), malibu_core_commit: 'abc', confinement_hashes: [H('b')] },
    { compose_hash: H('5'), malibu_core_commit: C('5'), confinement_hashes: [] },
  ]) {
    assert.throws(() => addRelease(current, bad), (e) => e.code === EXIT.USAGE);
  }
});

test('addRelease keeps the old current even when it is listed last', () => {
  const k = testKey();
  const current = writeSigned(tmp(), k, [
    { compose_hash: H('1'), role: 'previous', malibu_core_commit: C('1'), confinement_hashes: [H('b')] },
    { compose_hash: H('2'), role: 'previous', malibu_core_commit: C('2'), confinement_hashes: [H('b')] },
    { compose_hash: H('3'), role: 'current', malibu_core_commit: C('3'), confinement_hashes: [H('b')] },
  ]);
  const releases = addRelease(current, { compose_hash: H('9'), malibu_core_commit: C('9'), confinement_hashes: [H('b')] }, { maxReleases: 3 });
  assert.deepEqual(releases.map((r) => [r.compose_hash, r.role]), [[H('9'), 'current'], [H('3'), 'previous'], [H('1'), 'previous']]);
});

test('addRelease drops revoked entries; a revoked new entry is still refused when signing', () => {
  const k = testKey();
  const current = writeSigned(tmp(), k, [
    { compose_hash: H('1'), role: 'current', malibu_core_commit: C('1'), confinement_hashes: [H('b')] },
    { compose_hash: H('2'), role: 'previous', malibu_core_commit: C('2'), confinement_hashes: [H('b')] },
  ]);
  const releases = addRelease(current, { compose_hash: H('5'), malibu_core_commit: C('5'), confinement_hashes: [H('b')] }, { revoked: [H('2').toUpperCase()] });
  assert.deepEqual(releases.map((r) => r.compose_hash), [H('5'), H('1')]);
  const signed = signNext({ current, releases, revoked: [H('2')], privateKey: k.privateKey, publicKey: k.publicKey, now: new Date('2026-12-27T00:00:00Z') });
  assert.equal(signed.list.version, current.version + 1);
  const bad = addRelease(current, { compose_hash: H('2'), malibu_core_commit: C('2'), confinement_hashes: [H('b')] }, { revoked: [H('2')] });
  assert.throws(() => signNext({ current, releases: bad, revoked: [H('2')], privateKey: k.privateKey, publicKey: k.publicKey, now: new Date('2026-12-27T00:00:00Z') }),
    (e) => e.code === EXIT.USAGE && /revoked/.test(e.message));
});

test('parseArgs --add-release requires its fields and refuses mixing with --releases', () => {
  const args = parseArgs(['--key', 'k.pem', '--add-release', '--compose-hash', H('a'), '--commit', C('1'),
    '--confinement-hash', H('b'), '--confinement-hash', H('c'), '--max-releases', '8']);
  assert.equal(args.addRelease, true);
  assert.deepEqual(args.confinementHashes, [H('b'), H('c')]);
  assert.equal(args.maxReleases, 8);
  const usage = (argv) => assert.throws(() => parseArgs(argv), (e) => e.code === EXIT.USAGE);
  usage(['--key', 'k.pem', '--add-release', '--compose-hash', H('a'), '--commit', C('1')]);
  usage(['--key', 'k.pem', '--add-release', '--confinement-hash', H('b'), '--commit', C('1')]);
  usage(['--key', 'k.pem', '--add-release', '--compose-hash', H('a'), '--confinement-hash', H('b')]);
  usage(['--key', 'k.pem', '--compose-hash', H('a'), '--commit', C('1'), '--confinement-hash', H('b')]);
  usage(['--key', 'k.pem', '--add-release', '--releases', 'r.json', '--compose-hash', H('a'), '--commit', C('1'), '--confinement-hash', H('b')]);
  usage(['--key', 'k.pem', '--add-release', '--add-release']);
  usage(['--key', 'k.pem', '--add-release', '--compose-hash', H('a'), '--commit', C('1'), '--confinement-hash', H('b'), '--max-releases', 'x']);
});

test('main --add-release writes a correctly signed, monotonic manifest v(N+1) with a test key', () => {
  const k = testKey();
  const dir = tmp();
  const keyPath = path.join(dir, 'k.pem');
  fs.writeFileSync(keyPath, k.privateKey.export({ format: 'pem', type: 'pkcs8' }), { mode: 0o600 });
  writeSigned(dir, k, [
    { compose_hash: H('a'), role: 'current', malibu_core_commit: C('1'), confinement_hashes: [H('b')] },
  ], { version: 7 });
  const logs = [];
  const sink = { log: (m) => logs.push(m), error: (m) => logs.push(m), pinnedHex: k.hex, now: new Date('2026-12-27T08:00:00.123Z') };
  const argv = ['--key', keyPath, '--out', dir, '--add-release', '--compose-hash', H('e'), '--commit', C('4'), '--confinement-hash', H('b')];
  assert.equal(main(argv, sink), EXIT.OK, logs.join('\n'));
  const next = readCurrent(dir, k.publicKey);
  assert.equal(next.version, 8);
  assert.equal(next.issued_at, '2026-12-27T08:00:00Z');
  assert.deepEqual(next.releases.map((r) => [r.compose_hash, r.role]), [[H('e'), 'current'], [H('a'), 'previous']]);
  assert.ok(!logs.join('\n').includes('PRIVATE KEY'));

  // Running again for the same release still bumps the version (monotonic).
  assert.equal(main(argv, { ...sink, now: new Date('2026-12-27T08:00:01Z') }), EXIT.OK);
  assert.equal(readCurrent(dir, k.publicKey).version, 9);
  // A clock behind the current issued_at is refused.
  assert.equal(main(argv, { ...sink, now: new Date('2026-12-01T00:00:00Z') }), EXIT.USAGE);
  // With no current manifest, --add-release refuses.
  const empty = tmp();
  assert.equal(main(['--key', keyPath, '--out', empty, '--add-release', '--compose-hash', H('e'), '--commit', C('4'), '--confinement-hash', H('b')], sink), EXIT.CURRENT);
  assert.deepEqual(fs.readdirSync(empty), []);
  // The real CLI path (no pinnedHex) refuses the test key.
  assert.equal(main(argv, { log: () => {}, error: () => {} }), EXIT.KEY);
});
