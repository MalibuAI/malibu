#!/usr/bin/env node
/**
 * Signs the enclave release manifest served at
 *   https://malibu.tech/.well-known/malibu-enclave-releases.json
 *   https://malibu.tech/.well-known/malibu-enclave-releases.json.sig
 *
 * The Malibu app accepts a manifest only when the detached Ed25519 signature
 * (raw 64 bytes) over the exact JSON bytes verifies under its pinned public
 * key (separate from the deny-list key), `version` is higher than the list it
 * holds, `issued_at` is an ISO 8601 UTC time without fractional seconds, and
 * every release carries a valid `compose_hash`, `role`, `malibu_core_commit`,
 * and non-empty `confinement_hashes`. The signed deny list always overrides
 * this manifest for revocations.
 *
 * Usage (non-interactive):
 *   node scripts/sign-enclave-releases.mjs --key <private-key.pem> [--out <dir>] [--releases <file.json>]
 *
 *   --key       Ed25519 private key (PKCS#8 PEM). Read once; never printed or copied.
 *   --out       Directory holding the current manifest; the new manifest and
 *               signature replace it there. Default: public/.well-known
 *   --releases  JSON file containing the release entries array (or { "releases": [...] }).
 *               When omitted, carries forward `releases` from the current verified manifest.
 *
 * Exit codes:
 *   0  signed and written
 *   2  usage error (bad or missing arguments / invalid --releases input)
 *   3  private key unreadable, not Ed25519, or not the pinned key
 *   4  current manifest or its signature is missing, malformed or does not verify
 *   5  the new signature did not verify against the pinned public key
 *   6  writing the files failed, or any other unexpected error (the previous
 *      files are left in place)
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** The release-manifest public key the Malibu app pins (raw 32 bytes, hex). */
export const PINNED_PUBLIC_KEY_HEX = '966402915431ac02a93f58a7ad8020b4820e293a473006412c7a06ae307a8e60';
export const LIST_NAME = 'malibu-enclave-releases.json';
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
const COMMIT_RE = /^[0-9a-fA-F]{40}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const ROLE_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;

/** Checks a single release entry; returns normalized canonical entry. */
export function validateRelease(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    throw new Error('release entry must be an object');
  }
  const allowed = new Set(['compose_hash', 'role', 'malibu_core_commit', 'confinement_hashes']);
  for (const k of Object.keys(entry)) {
    if (!allowed.has(k)) throw new Error(`unexpected release field "${k}"`);
  }
  if (typeof entry.compose_hash !== 'string' || !HASH_RE.test(entry.compose_hash)) {
    throw new Error('compose_hash must be 64 hex');
  }
  if (typeof entry.role !== 'string') {
    throw new Error('role must be a string');
  }
  const role = entry.role.trim().toLowerCase();
  if (!ROLE_RE.test(role)) {
    throw new Error('role must be 1..32 lowercase alphanumeric, hyphen, or underscore characters');
  }
  if (typeof entry.malibu_core_commit !== 'string' || !COMMIT_RE.test(entry.malibu_core_commit)) {
    throw new Error('malibu_core_commit must be 40 hex');
  }
  if (!Array.isArray(entry.confinement_hashes) || entry.confinement_hashes.length === 0
      || !entry.confinement_hashes.every((h) => typeof h === 'string' && HASH_RE.test(h))) {
    throw new Error('confinement_hashes must be a non-empty array of 64-hex hashes');
  }
  return {
    compose_hash: entry.compose_hash.toLowerCase(),
    role,
    malibu_core_commit: entry.malibu_core_commit.toLowerCase(),
    confinement_hashes: [...new Set(entry.confinement_hashes.map((h) => h.toLowerCase()))].sort(),
  };
}

/** Checks a manifest object the way the app does; returns the normalized manifest. */
export function validateList(list) {
  if (!list || typeof list !== 'object' || Array.isArray(list)) throw new Error('manifest is not an object');
  const allowed = new Set(['version', 'issued_at', 'releases']);
  for (const k of Object.keys(list)) {
    if (!allowed.has(k)) throw new Error(`unexpected manifest field "${k}"`);
  }
  if (!Number.isInteger(list.version) || list.version < 1) throw new Error('version must be an integer >= 1');
  if (typeof list.issued_at !== 'string' || !ISO_RE.test(list.issued_at) || Number.isNaN(Date.parse(list.issued_at))) {
    throw new Error('issued_at must be an ISO 8601 UTC time without fractional seconds');
  }
  if (!Array.isArray(list.releases) || list.releases.length === 0) {
    throw new Error('releases must be a non-empty array');
  }
  const seen = new Set();
  const releases = list.releases.map((raw) => {
    const r = validateRelease(raw);
    if (seen.has(r.compose_hash)) throw new Error(`duplicate compose_hash ${r.compose_hash}`);
    seen.add(r.compose_hash);
    return r;
  });
  return { version: list.version, issued_at: list.issued_at, releases };
}

/** The exact bytes that are signed and served. */
export function serializeList(list) {
  return Buffer.from(`${JSON.stringify({
    version: list.version,
    issued_at: list.issued_at,
    releases: list.releases.map((r) => ({
      compose_hash: r.compose_hash,
      role: r.role,
      malibu_core_commit: r.malibu_core_commit,
      confinement_hashes: r.confinement_hashes,
    })),
  })}\n`, 'utf8');
}

/**
 * Reads and verifies the current manifest in `dir`. Returns null when neither
 * file exists (first manifest); throws SignError(CURRENT) otherwise on any problem.
 */
export function readCurrent(dir, publicKey) {
  const listPath = path.join(dir, LIST_NAME);
  const sigPath = path.join(dir, SIG_NAME);
  const hasList = fs.existsSync(listPath);
  const hasSig = fs.existsSync(sigPath);
  if (!hasList && !hasSig) return null;
  if (!hasList || !hasSig) throw new SignError(EXIT.CURRENT, 'current manifest or its signature is missing');
  const bytes = fs.readFileSync(listPath);
  const sig = fs.readFileSync(sigPath);
  if (bytes.length > MAX_LIST_BYTES || sig.length !== 64) throw new SignError(EXIT.CURRENT, 'current manifest or signature has the wrong size');
  if (!crypto.verify(null, bytes, publicKey, sig)) throw new SignError(EXIT.CURRENT, 'current manifest signature does not verify under the pinned key');
  try {
    return validateList(JSON.parse(bytes.toString('utf8')));
  } catch (err) {
    throw new SignError(EXIT.CURRENT, `current manifest is malformed: ${err.message}`);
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

/** Reads release entries from a JSON file (either an array or { releases: [...] }). */
export function readReleasesFile(filePath) {
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    throw new SignError(EXIT.USAGE, 'could not read --releases file as JSON');
  }
  const arr = Array.isArray(parsed) ? parsed : (parsed && typeof parsed === 'object' ? parsed.releases : null);
  if (!Array.isArray(arr) || arr.length === 0) {
    throw new SignError(EXIT.USAGE, '--releases file must contain a non-empty array or { "releases": [...] }');
  }
  return arr;
}

/** Builds and signs the next manifest; verifies the signature before returning. */
export function signNext({ current, releases, privateKey, publicKey, now = new Date() }) {
  const baseVersion = current ? current.version : BUNDLED_VERSION;
  const nextReleases = releases !== undefined ? releases : current?.releases;
  if (!nextReleases) {
    throw new SignError(EXIT.USAGE, '--releases <file.json> is required when creating the first manifest');
  }
  let next;
  try {
    next = validateList({ version: baseVersion + 1, issued_at: isoSeconds(now), releases: nextReleases });
  } catch (err) {
    throw new SignError(EXIT.USAGE, err.message);
  }
  const bytes = serializeList(next);
  if (bytes.length > MAX_LIST_BYTES) {
    throw new SignError(EXIT.USAGE, 'manifest exceeds maximum allowed size');
  }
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
    throw new SignError(EXIT.WRITE, 'writing the manifest failed; previous files left in place');
  }
}

export function parseArgs(argv) {
  const out = { key: '', out: 'public/.well-known', releasesFile: '', help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw new SignError(EXIT.USAGE, `${a} needs a value`);
      return v;
    };
    if (a === '--key') out.key = val();
    else if (a === '--out') out.out = val();
    else if (a === '--releases') out.releasesFile = val();
    else if (a === '--help' || a === '-h') out.help = true;
    else throw new SignError(EXIT.USAGE, `unknown argument ${a}`);
  }
  if (!out.help && !out.key) throw new SignError(EXIT.USAGE, '--key <private-key.pem> is required');
  return out;
}

const USAGE = 'usage: node scripts/sign-enclave-releases.mjs --key <private-key.pem> [--out <dir>] [--releases <file.json>]\n'
  + 'exit codes: 0 ok, 2 usage, 3 key, 4 current manifest, 5 signature check, 6 write';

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
    const releases = args.releasesFile ? readReleasesFile(args.releasesFile) : undefined;
    const { list, bytes, sig } = signNext({ current, releases, privateKey, publicKey, now });
    writeBoth(args.out, bytes, sig);
    log(`signed ${LIST_NAME}: version ${list.version}, issued_at ${list.issued_at}, ${list.releases.length} releases`);
    return EXIT.OK;
  } catch (err) {
    const code = err instanceof SignError ? err.code : EXIT.WRITE;
    error(`sign-enclave-releases: ${err instanceof SignError ? err.message : 'unexpected failure'}`);
    if (code === EXIT.USAGE) error(USAGE);
    return code;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exitCode = main(process.argv.slice(2));
}
