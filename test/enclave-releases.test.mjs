import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  PINNED_PUBLIC_KEY_HEX, LIST_NAME, SIG_NAME, EXIT, SignError,
  publicKeyFromHex, readCurrent, signNext, writeBoth, serializeList, validateList, main,
} from '../scripts/sign-enclave-releases.mjs';
import { PINNED_PUBLIC_KEY_HEX as DENYLIST_PUBLIC_KEY_HEX } from '../scripts/sign-enclave-denylist.mjs';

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

test('the committed release manifest is signed by the pinned key in canonical format', () => {
  const bytes = fs.readFileSync(new URL(LIST_NAME, WELL_KNOWN));
  const sig = fs.readFileSync(new URL(SIG_NAME, WELL_KNOWN));
  assert.equal(sig.length, 64, 'raw 64-byte Ed25519 signature');
  assert.ok(crypto.verify(null, bytes, publicKeyFromHex(PINNED_PUBLIC_KEY_HEX), sig));
  const list = JSON.parse(bytes.toString('utf8'));
  assert.deepEqual(Object.keys(list), ['version', 'issued_at', 'releases']);
  assert.ok(list.version >= 2, 'above the app bundled version 1');
  assert.match(list.issued_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  assert.deepEqual(validateList(list), list);
  assert.ok(bytes.length < 1 << 20);
  assert.ok(list.releases.some((r) => r.role === 'current'));
});

test('the release manifest signing key is distinct from the deny-list key', () => {
  assert.equal(PINNED_PUBLIC_KEY_HEX, '966402915431ac02a93f58a7ad8020b4820e293a473006412c7a06ae307a8e60');
  assert.notEqual(PINNED_PUBLIC_KEY_HEX, DENYLIST_PUBLIC_KEY_HEX);
});

test('vercel serves both manifest files without rewrites or redirects', () => {
  const cfg = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const paths = [`/.well-known/${LIST_NAME}`, `/.well-known/${SIG_NAME}`];
  const apexRules = [...(cfg.redirects || []), ...(cfg.rewrites || [])]
    .filter((r) => !(r.has || []).some((c) => c.type === 'host' && c.value !== 'malibu.tech'));
  for (const r of apexRules) {
    assert.ok(!paths.includes(r.source), `${r.source} is redirected or rewritten`);
    assert.ok(!/^\/(\(\.\*\)|:[a-zA-Z]+\*)/.test(r.source), `catch-all ${r.source} would catch the release manifest`);
    if (r.source.startsWith('/.well-known/')) assert.ok(!/[:(*]/.test(r.source), `pattern ${r.source} under /.well-known`);
  }
  const headersFor = (name) => cfg.headers.find((h) => h.source === `/.well-known/${name}`)?.headers || [];
  for (const [name, type] of [[LIST_NAME, 'application/json'], [SIG_NAME, 'application/octet-stream']]) {
    const hs = headersFor(name);
    assert.ok(hs.some((h) => h.key === 'Content-Type' && h.value === type), `${name} Content-Type`);
    assert.ok(hs.some((h) => h.key === 'Cache-Control' && /max-age=300/.test(h.value)), `${name} Cache-Control`);
  }
});

test('monotonic version bump and carry-forward when releases omitted', () => {
  const k = testKey();
  const now = new Date(Date.UTC(2026, 11, 26, 2, 0, 0, 456));
  const first = signNext({ current: null, releases: [SAMPLE_RELEASE], privateKey: k.privateKey, publicKey: k.publicKey, now });
  assert.equal(first.list.version, 2);
  assert.equal(first.list.issued_at, '2026-12-26T02:00:00Z');
  assert.ok(crypto.verify(null, first.bytes, k.publicKey, first.sig));
  const second = signNext({ current: first.list, privateKey: k.privateKey, publicKey: k.publicKey, now });
  assert.equal(second.list.version, 3);
  assert.deepEqual(second.list.releases, first.list.releases);
});

test('validation rejects empty releases, empty confinement_hashes, duplicate compose_hash, bad commit, extra keys', () => {
  const base = { version: 2, issued_at: '2026-12-26T02:00:00Z', releases: [SAMPLE_RELEASE] };
  assert.throws(() => validateList({ ...base, releases: [] }));
  assert.throws(() => validateList({ ...base, extra: true }));
  assert.throws(() => validateList({ ...base, releases: [{ ...SAMPLE_RELEASE, extra: 1 }] }));
  assert.throws(() => validateList({ ...base, releases: [{ ...SAMPLE_RELEASE, confinement_hashes: [] }] }));
  assert.throws(() => validateList({ ...base, releases: [{ ...SAMPLE_RELEASE, malibu_core_commit: 'short' }] }));
  assert.throws(() => validateList({ ...base, releases: [{ ...SAMPLE_RELEASE, compose_hash: 'zz'.repeat(32) }] }));
  assert.throws(() => validateList({ ...base, releases: [{ ...SAMPLE_RELEASE, role: 'Bad Role!' }] }));
  assert.throws(() => validateList({ ...base, releases: [SAMPLE_RELEASE, { ...SAMPLE_RELEASE, compose_hash: SAMPLE_RELEASE.compose_hash.toUpperCase() }] }));
});

test('signing with a mismatched key fails verification', () => {
  const a = testKey();
  const b = testKey();
  assert.throws(() => signNext({ current: null, releases: [SAMPLE_RELEASE], privateKey: a.privateKey, publicKey: b.publicKey }),
    (e) => e instanceof SignError && e.code === EXIT.VERIFY);
});

test('round trip through files and tamper detection', () => {
  const k = testKey();
  const dir = tmp();
  const first = signNext({ current: null, releases: [SAMPLE_RELEASE], privateKey: k.privateKey, publicKey: k.publicKey });
  writeBoth(dir, first.bytes, first.sig);
  assert.deepEqual(readCurrent(dir, k.publicKey), first.list);
  fs.writeFileSync(path.join(dir, LIST_NAME), serializeList({ ...first.list, version: 9 }));
  assert.throws(() => readCurrent(dir, k.publicKey), (e) => e.code === EXIT.CURRENT);
  fs.rmSync(path.join(dir, SIG_NAME));
  assert.throws(() => readCurrent(dir, k.publicKey), (e) => e.code === EXIT.CURRENT);
  assert.equal(readCurrent(tmp(), k.publicKey), null);
});

test('failed write leaves previous files intact', () => {
  const k = testKey();
  const dir = tmp();
  const first = signNext({ current: null, releases: [SAMPLE_RELEASE], privateKey: k.privateKey, publicKey: k.publicKey });
  writeBoth(dir, first.bytes, first.sig);
  fs.mkdirSync(path.join(dir, `${SIG_NAME}.tmp-${process.pid}`));
  const next = signNext({ current: first.list, privateKey: k.privateKey, publicKey: k.publicKey });
  assert.throws(() => writeBoth(dir, next.bytes, next.sig), (e) => e.code === EXIT.WRITE);
  assert.deepEqual(fs.readFileSync(path.join(dir, LIST_NAME)), first.bytes);
  assert.deepEqual(fs.readFileSync(path.join(dir, SIG_NAME)), first.sig);
});

test('CLI errors exit with documented codes and print nothing secret', () => {
  const logs = [];
  const sink = { log: (m) => logs.push(m), error: (m) => logs.push(m) };
  assert.equal(main([], sink), EXIT.USAGE);
  assert.equal(main(['--key'], sink), EXIT.USAGE);
  assert.equal(main(['--bogus'], sink), EXIT.USAGE);
  assert.equal(main(['--help'], sink), EXIT.OK);
  const dir = tmp();
  const keyPath = path.join(dir, 'k.pem');
  const k = testKey();
  fs.writeFileSync(keyPath, k.privateKey.export({ format: 'pem', type: 'pkcs8' }));
  assert.equal(main(['--key', keyPath, '--out', dir], sink), EXIT.KEY);
  fs.writeFileSync(keyPath, 'not a key');
  assert.equal(main(['--key', keyPath, '--out', dir], sink), EXIT.KEY);
  assert.ok(!logs.join('\n').includes('PRIVATE KEY'));
});
