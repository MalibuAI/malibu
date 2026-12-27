import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  PINNED_PUBLIC_KEY_HEX, LIST_NAME, SIG_NAME, EXIT, SignError,
  publicKeyFromHex, readCurrent, signNext, writeBoth, serializeList, validateList, isoSeconds, parseArgs, loadPrivateKey, main,
} from '../scripts/sign-enclave-denylist.mjs';

const WELL_KNOWN = new URL('../public/.well-known/', import.meta.url);

// A throwaway key for the signing logic; the committed files are checked
// against the pinned key below.
function testKey() {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const hex = publicKey.export({ format: 'der', type: 'spki' }).subarray(12).toString('hex');
  return { privateKey, publicKey, hex };
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'denylist-'));

test('the committed deny list is signed by the pinned key in the format the app reads', () => {
  const bytes = fs.readFileSync(new URL(LIST_NAME, WELL_KNOWN));
  const sig = fs.readFileSync(new URL(SIG_NAME, WELL_KNOWN));
  assert.equal(sig.length, 64, 'raw 64-byte Ed25519 signature (the app caps the .sig at 128 bytes)');
  assert.ok(crypto.verify(null, bytes, publicKeyFromHex(PINNED_PUBLIC_KEY_HEX), sig));
  const list = JSON.parse(bytes.toString('utf8'));
  assert.deepEqual(Object.keys(list), ['version', 'issued_at', 'revoked']);
  assert.ok(list.version >= 2, 'above the app’s bundled version 1');
  assert.match(list.issued_at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  assert.deepEqual(validateList(list), list);
  assert.ok(bytes.length < 1 << 20);
});

test('the pinned key matches the app’s pinned key', () => {
  assert.equal(PINNED_PUBLIC_KEY_HEX, 'd6a4a97b15bee4f3e7a723e5dc6f1dc757070739905325576b542f2f6140f00a');
});

test('vercel serves both files without rewrites or redirects', () => {
  const cfg = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const paths = [`/.well-known/${LIST_NAME}`, `/.well-known/${SIG_NAME}`];
  // Only exact /.well-known paths may be redirected or rewritten, and no
  // catch-all pattern may exist (the app refuses redirects).
  // Rules limited to another host (models., www.) never apply to malibu.tech, which the app fetches.
  const apexRules = [...(cfg.redirects || []), ...(cfg.rewrites || [])]
    .filter((r) => !(r.has || []).some((c) => c.type === 'host' && c.value !== 'malibu.tech'));
  for (const r of apexRules) {
    assert.ok(!paths.includes(r.source), `${r.source} is redirected or rewritten`);
    assert.ok(!/^\/(\(\.\*\)|:[a-zA-Z]+\*)/.test(r.source), `catch-all ${r.source} would catch the deny list`);
    if (r.source.startsWith('/.well-known/')) assert.ok(!/[:(*]/.test(r.source), `pattern ${r.source} under /.well-known`);
  }
  const headersFor = (name) => cfg.headers.find((h) => h.source === `/.well-known/${name}`)?.headers || [];
  for (const [name, type] of [[LIST_NAME, 'application/json'], [SIG_NAME, 'application/octet-stream']]) {
    const hs = headersFor(name);
    assert.ok(hs.some((h) => h.key === 'Content-Type' && h.value === type), `${name} Content-Type`);
    assert.ok(hs.some((h) => h.key === 'Cache-Control' && /max-age=300/.test(h.value)), `${name} Cache-Control`);
  }
});

test('first list is version 2 with nothing revoked; next run carries revocations forward', () => {
  const k = testKey();
  const now = new Date(Date.UTC(2026, 11, 25, 6, 30, 15, 123));
  const first = signNext({ current: null, privateKey: k.privateKey, publicKey: k.publicKey, now });
  assert.deepEqual(first.list, { version: 2, issued_at: '2026-12-25T06:30:15Z', revoked: [] });
  assert.ok(crypto.verify(null, first.bytes, k.publicKey, first.sig));
  const h = 'AB'.repeat(32);
  const second = signNext({ current: first.list, privateKey: k.privateKey, publicKey: k.publicKey, now, revoke: [h] });
  const third = signNext({ current: second.list, privateKey: k.privateKey, publicKey: k.publicKey, now });
  assert.equal(third.list.version, 4);
  assert.deepEqual(third.list.revoked, [h.toLowerCase()]);
});

test('signing with a key other than the expected one fails verification', () => {
  const a = testKey();
  const b = testKey();
  assert.throws(() => signNext({ current: null, privateKey: a.privateKey, publicKey: b.publicKey }), (e) => e instanceof SignError && e.code === EXIT.VERIFY);
});

test('round trip through the files, and a tampered current list is refused', () => {
  const k = testKey();
  const dir = tmp();
  const first = signNext({ current: null, privateKey: k.privateKey, publicKey: k.publicKey });
  writeBoth(dir, first.bytes, first.sig);
  assert.deepEqual(readCurrent(dir, k.publicKey), first.list);
  fs.writeFileSync(path.join(dir, LIST_NAME), serializeList({ ...first.list, revoked: [] }).toString().replace('"version":2', '"version":9'));
  assert.throws(() => readCurrent(dir, k.publicKey), (e) => e.code === EXIT.CURRENT);
  fs.rmSync(path.join(dir, SIG_NAME));
  assert.throws(() => readCurrent(dir, k.publicKey), (e) => e.code === EXIT.CURRENT);
  assert.equal(readCurrent(tmp(), k.publicKey), null);
});

test('a failed write leaves the previous files in place', () => {
  const k = testKey();
  const dir = tmp();
  const first = signNext({ current: null, privateKey: k.privateKey, publicKey: k.publicKey });
  writeBoth(dir, first.bytes, first.sig);
  fs.mkdirSync(path.join(dir, `${SIG_NAME}.tmp-${process.pid}`)); // makes the temp signature write fail
  const next = signNext({ current: first.list, privateKey: k.privateKey, publicKey: k.publicKey });
  assert.throws(() => writeBoth(dir, next.bytes, next.sig), (e) => e.code === EXIT.WRITE);
  assert.deepEqual(fs.readFileSync(path.join(dir, LIST_NAME)), first.bytes);
  assert.deepEqual(fs.readFileSync(path.join(dir, SIG_NAME)), first.sig);
});

test('CLI: usage and key errors exit with documented codes and print nothing secret', () => {
  const logs = [];
  const sink = { log: (m) => logs.push(m), error: (m) => logs.push(m) };
  assert.equal(main([], sink), EXIT.USAGE);
  assert.equal(main(['--key'], sink), EXIT.USAGE);
  assert.equal(main(['--bogus'], sink), EXIT.USAGE);
  assert.equal(main(['--help'], sink), EXIT.OK);
  const dir = tmp();
  const keyPath = path.join(dir, 'k.pem');
  const k = testKey();
  const pem = k.privateKey.export({ format: 'pem', type: 'pkcs8' });
  fs.writeFileSync(keyPath, pem);
  // A valid Ed25519 key that is not the pinned key.
  assert.equal(main(['--key', keyPath, '--out', dir], sink), EXIT.KEY);
  fs.writeFileSync(keyPath, 'not a key');
  assert.equal(main(['--key', keyPath, '--out', dir], sink), EXIT.KEY);
  assert.equal(main(['--key', path.join(dir, 'missing.pem'), '--out', dir], sink), EXIT.KEY);
  const all = logs.join('\n');
  assert.ok(!all.includes('PRIVATE KEY') && !all.includes(keyPath) && !all.includes(dir), 'no key material or paths in output');
  assert.equal(fs.existsSync(path.join(dir, LIST_NAME)), false, 'nothing written on failure');
  assert.throws(() => loadPrivateKey(keyPath, PINNED_PUBLIC_KEY_HEX), (e) => e.code === EXIT.KEY);
  assert.deepEqual(parseArgs(['--key', 'k']).out, 'public/.well-known');
  assert.equal(isoSeconds(new Date(Date.UTC(2027, 0, 2, 3, 4, 5, 999))), '2027-01-02T03:04:05Z');
});
