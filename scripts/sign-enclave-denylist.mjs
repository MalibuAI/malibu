#!/usr/bin/env node
/**
 * Signs the enclave deny list served at
 *   https://malibu.tech/.well-known/malibu-enclave-denylist.json
 *   https://malibu.tech/.well-known/malibu-enclave-denylist.json.sig
 *
 * The Malibu app accepts a list only when the detached Ed25519 signature
 * (raw 64 bytes) over the exact JSON bytes verifies under its pinned public
 * key, `version` is higher than the list it holds, `issued_at` is an ISO 8601
 * UTC time without fractional seconds, and every `revoked` entry is 64 hex.
 * It treats a list whose signed `issued_at` is more than 7 days old as
 * stale, so the list must be re-signed at least weekly.
 *
 * Usage (non-interactive):
 *   node scripts/sign-enclave-denylist.mjs --key <private-key.pem> [--out <dir>] [--revoke <64 hex>]...
 *
 *   --key     Ed25519 private key (PKCS#8 PEM). Read once; never printed or copied.
 *   --out     Directory holding the current list; the new list and signature
 *             replace it there. Default: public/.well-known
 *   --revoke  Add a revoked release hash (64 hex). Repeatable.
 *
 * Each run carries every `revoked` entry forward from the current list
 * (whose signature must verify), adds any --revoke values, bumps `version`
 * by 1 (the first list is version 2, one above the app's bundled version 1),
 * sets `issued_at` to now, signs, verifies the signature against the pinned
 * public key, and only then replaces both files. Nothing secret is printed.
 *
 * Exit codes:
 *   0  signed and written
 *   2  usage error (bad or missing arguments)
 *   3  private key unreadable, not Ed25519, or not the pinned key
 *   4  current list or its signature is missing, malformed or does not verify
 *   5  the new signature did not verify against the pinned public key
 *   6  writing the files failed, or any other unexpected error (the previous
 *      files are left in place)
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** The public key the Malibu app pins (raw 32 bytes, hex). */
export const PINNED_PUBLIC_KEY_HEX = 'd6a4a97b15bee4f3e7a723e5dc6f1dc757070739905325576b542f2f6140f00a';
export const LIST_NAME = 'malibu-enclave-denylist.json';
export const SIG_NAME = `${LIST_NAME}.sig`;
export const BUNDLED_VERSION = 1;
const MAX_LIST_BYTES = 1 << 20;
const SPKI_ED25519_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

export const EXIT = Object.freeze({ OK: 0, USAGE: 2, KEY: 3, CURRENT: 4, VERIFY: 5, WRITE: 6 });

export class SignError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export function publicKeyFromHex(hex) {
  if (!/^[0-9a-f]{64}$/.test(hex)) throw new SignError(EXIT.USAGE, 'public key must be 64 lowercase hex');
  return crypto.createPublicKey({ key: Buffer.concat([SPKI_ED25519_PREFIX, Buffer.from(hex, 'hex')]), format: 'der', type: 'spki' });
}

/** ISO 8601 UTC without fractional seconds (what the app's ISO8601DateFormatter parses). */
export function isoSeconds(date) {
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

const HASH_RE = /^[0-9a-fA-F]{64}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

/** Checks a list object the way the app does; returns the normalized list. */
export function validateList(list) {
  if (!list || typeof list !== 'object' || Array.isArray(list)) throw new Error('list is not an object');
  if (!Number.isInteger(list.version) || list.version < 1) throw new Error('version must be an integer >= 1');
  if (typeof list.issued_at !== 'string' || !ISO_RE.test(list.issued_at) || Number.isNaN(Date.parse(list.issued_at))) {
    throw new Error('issued_at must be an ISO 8601 UTC time without fractional seconds');
  }
  if (!Array.isArray(list.revoked) || !list.revoked.every((h) => typeof h === 'string' && HASH_RE.test(h))) {
    throw new Error('revoked must be an array of 64-hex hashes');
  }
  return { version: list.version, issued_at: list.issued_at, revoked: [...new Set(list.revoked.map((h) => h.toLowerCase()))].sort() };
}

/** The exact bytes that are signed and served. */
export function serializeList(list) {
  return Buffer.from(`${JSON.stringify({ version: list.version, issued_at: list.issued_at, revoked: list.revoked })}\n`, 'utf8');
}

/**
 * Reads and verifies the current list in `dir`. Returns null when neither
 * file exists (first list); throws SignError(CURRENT) otherwise on any problem.
 */
export function readCurrent(dir, publicKey) {
  const listPath = path.join(dir, LIST_NAME);
  const sigPath = path.join(dir, SIG_NAME);
  const hasList = fs.existsSync(listPath);
  const hasSig = fs.existsSync(sigPath);
  if (!hasList && !hasSig) return null;
  if (!hasList || !hasSig) throw new SignError(EXIT.CURRENT, 'current list or its signature is missing');
  const bytes = fs.readFileSync(listPath);
  const sig = fs.readFileSync(sigPath);
  if (bytes.length > MAX_LIST_BYTES || sig.length !== 64) throw new SignError(EXIT.CURRENT, 'current list or signature has the wrong size');
  if (!crypto.verify(null, bytes, publicKey, sig)) throw new SignError(EXIT.CURRENT, 'current list signature does not verify under the pinned key');
  try {
    return validateList(JSON.parse(bytes.toString('utf8')));
  } catch (err) {
    throw new SignError(EXIT.CURRENT, `current list is malformed: ${err.message}`);
  }
}

/** Loads the private key and checks it is the Ed25519 key matching `pinnedHex`. */
export function loadPrivateKey(keyPath, pinnedHex) {
  let key;
  try {
    key = crypto.createPrivateKey(fs.readFileSync(keyPath));
  } catch {
    throw new SignError(EXIT.KEY, 'private key could not be read as a PEM private key');
  }
  if (key.asymmetricKeyType !== 'ed25519') throw new SignError(EXIT.KEY, 'private key is not Ed25519');
  const spki = crypto.createPublicKey(key).export({ format: 'der', type: 'spki' });
  if (spki.subarray(SPKI_ED25519_PREFIX.length).toString('hex') !== pinnedHex) {
    throw new SignError(EXIT.KEY, 'private key does not match the pinned public key');
  }
  return key;
}

/** Builds and signs the next list; verifies the signature before returning. */
export function signNext({ current, privateKey, publicKey, now = new Date(), revoke = [] }) {
  const base = current || { version: BUNDLED_VERSION, issued_at: isoSeconds(now), revoked: [] };
  for (const h of revoke) if (!HASH_RE.test(h)) throw new SignError(EXIT.USAGE, '--revoke values must be 64 hex');
  const next = validateList({ version: base.version + 1, issued_at: isoSeconds(now), revoked: [...base.revoked, ...revoke] });
  const bytes = serializeList(next);
  const sig = crypto.sign(null, bytes, privateKey);
  if (sig.length !== 64 || !crypto.verify(null, bytes, publicKey, sig)) {
    throw new SignError(EXIT.VERIFY, 'new signature does not verify against the pinned public key');
  }
  return { list: next, bytes, sig };
}

/** Replaces both files; on any failure the previous files are restored. */
export function writeBoth(dir, bytes, sig) {
  const listPath = path.join(dir, LIST_NAME);
  const sigPath = path.join(dir, SIG_NAME);
  const tmpList = `${listPath}.tmp-${process.pid}`;
  const tmpSig = `${sigPath}.tmp-${process.pid}`;
  const old = {
    list: fs.existsSync(listPath) ? fs.readFileSync(listPath) : null,
    sig: fs.existsSync(sigPath) ? fs.readFileSync(sigPath) : null,
  };
  const restore = () => {
    for (const [p, b] of [[listPath, old.list], [sigPath, old.sig]]) {
      try {
        if (b === null) fs.rmSync(p, { force: true });
        else fs.writeFileSync(p, b);
      } catch {}
    }
  };
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(tmpList, bytes, { mode: 0o644 });
    fs.writeFileSync(tmpSig, sig, { mode: 0o644 });
    fs.renameSync(tmpList, listPath);
    try {
      fs.renameSync(tmpSig, sigPath);
    } catch (err) {
      restore();
      throw err;
    }
  } catch {
    for (const t of [tmpList, tmpSig]) {
      try {
        if (fs.statSync(t).isFile()) fs.rmSync(t);
      } catch {}
    }
    throw new SignError(EXIT.WRITE, 'writing the list failed; previous files left in place');
  }
}

export function parseArgs(argv) {
  const out = { key: '', out: 'public/.well-known', revoke: [], help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw new SignError(EXIT.USAGE, `${a} needs a value`);
      return v;
    };
    if (a === '--key') out.key = val();
    else if (a === '--out') out.out = val();
    else if (a === '--revoke') out.revoke.push(val().toLowerCase());
    else if (a === '--help' || a === '-h') out.help = true;
    else throw new SignError(EXIT.USAGE, `unknown argument ${a}`);
  }
  if (!out.help && !out.key) throw new SignError(EXIT.USAGE, '--key <private-key.pem> is required');
  return out;
}

const USAGE = 'usage: node scripts/sign-enclave-denylist.mjs --key <private-key.pem> [--out <dir>] [--revoke <64 hex>]...\n'
  + 'exit codes: 0 ok, 2 usage, 3 key, 4 current list, 5 signature check, 6 write';

export function main(argv, { now = new Date(), log = console.log, error = console.error } = {}) {
  try {
    const args = parseArgs(argv);
    if (args.help) {
      log(USAGE);
      return EXIT.OK;
    }
    const publicKey = publicKeyFromHex(PINNED_PUBLIC_KEY_HEX);
    const privateKey = loadPrivateKey(args.key, PINNED_PUBLIC_KEY_HEX);
    const current = readCurrent(args.out, publicKey);
    const { list, bytes, sig } = signNext({ current, privateKey, publicKey, now, revoke: args.revoke });
    writeBoth(args.out, bytes, sig);
    log(`signed ${LIST_NAME}: version ${list.version}, issued_at ${list.issued_at}, ${list.revoked.length} revoked`);
    return EXIT.OK;
  } catch (err) {
    const code = err instanceof SignError ? err.code : EXIT.WRITE;
    error(`sign-enclave-denylist: ${err instanceof SignError ? err.message : 'unexpected failure'}`);
    if (code === EXIT.USAGE) error(USAGE);
    return code;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exitCode = main(process.argv.slice(2));
}
