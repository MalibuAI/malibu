#!/usr/bin/env node
/**
 * Signs the enclave release manifest served at
 *   https://malibu.tech/.well-known/malibu-enclave-releases.json
 *   https://malibu.tech/.well-known/malibu-enclave-releases.json.sig
 *
 * Client contract (`SignedReleaseList` in malibu-ios, NOT raw `AllowedList`):
 * - The detached raw 64-byte Ed25519 signature over these exact bytes proves
 *   operator confirmation (so `confirmed_by_operator` is implied, not stored).
 * - Clients verify the signature under the dedicated release-manifest public
 *   key (distinct from the deny-list key), require `schema_version == 1`,
 *   monotonic `version` strictly greater than what they hold, valid
 *   `issued_at`, and non-empty `confinement_hashes` on every release.
 * - `hop2_reference` pins stay bundled in the app; `image_digests` is optional
 *   audit metadata validated when present.
 * - The signed deny list (`malibu-enclave-denylist.json`) always overrides
 *   this manifest for revocations. This script also refuses to sign any
 *   `compose_hash` present in a verified deny list in `--out`.
 *
 * Usage (non-interactive):
 *   node scripts/sign-enclave-releases.mjs --key <private-key.pem> [--out <dir>] [--releases <file.json>]
 *   node scripts/sign-enclave-releases.mjs --key <private-key.pem> [--out <dir>] --add-release \
 *     --compose-hash <64 hex> --confinement-hash <64 hex> [--confinement-hash ...] \
 *     --commit <40 hex> [--image-digest <image>@sha256:<64 hex> ...] [--max-releases <n>]
 *
 * `--add-release` builds the next manifest from the current one (which must
 * exist and verify): the new release becomes `current` (first), the old
 * `current` becomes `previous` (second, never dropped), `next` entries stay,
 * entries revoked in the deny list are dropped, and the last `previous`
 * entries are dropped once the list holds more than `--max-releases`
 * (default DEFAULT_MAX_RELEASES). A compose_hash that is already listed is
 * promoted to `current`, keeping the union of its confinement hashes. Used by the deploy
 * tooling in malibu-core (scripts/ops/gateway-roll.sh --mode manifest-publish).
 *
 * Exit codes:
 *   0  signed and written
 *   2  usage error (bad or missing arguments / invalid --releases input)
 *   3  private key unreadable, not Ed25519, or not the pinned key
 *   4  current manifest or deny list is missing, malformed, or does not verify
 *   5  the new signature did not verify against the pinned public key
 *   6  writing the files failed, or any other unexpected error
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  PINNED_PUBLIC_KEY_HEX as DENYLIST_PUBLIC_KEY_HEX,
  LIST_NAME as DENYLIST_NAME,
  SIG_NAME as DENYLIST_SIG_NAME,
  publicKeyFromHex as denyListPublicKeyFromHex,
} from './sign-enclave-denylist.mjs';

/** The release-manifest public key the Malibu app pins (raw 32 bytes, hex). */
export const PINNED_PUBLIC_KEY_HEX = '966402915431ac02a93f58a7ad8020b4820e293a473006412c7a06ae307a8e60';
export const LIST_NAME = 'malibu-enclave-releases.json';
export const SIG_NAME = `${LIST_NAME}.sig`;
export const SCHEMA_VERSION = 1;
export const BUNDLED_VERSION = 1;
const MAX_LIST_BYTES = 1 << 20;
const MAX_KEY_BYTES = 16 * 1024;
const SPKI_ED25519_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
const ALLOWED_ROLES = new Set(['current', 'previous', 'next']);
export const DEFAULT_MAX_RELEASES = 16;
const MAX_RELEASES_LIMIT = 256;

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

/** ISO 8601 UTC without fractional seconds (matches Swift ISO8601DateFormatter). */
export function isoSeconds(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new SignError(EXIT.USAGE, 'invalid timestamp');
  }
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

const HASH_RE = /^[0-9a-fA-F]{64}$/;
const COMMIT_RE = /^[0-9a-fA-F]{40}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const DIGEST_RE = /^[^@\s]+@sha256:[0-9a-fA-F]{64}$/;
const ZERO_64 = '0'.repeat(64);
const ZERO_40 = '0'.repeat(40);

/**
 * Parses JSON strictly, rejecting duplicate object keys at any nesting depth
 * so an unsigned input file cannot shadow a reviewed field.
 */
export function parseJsonStrict(text) {
  if (typeof text !== 'string') throw new Error('JSON input must be a string');
  if (text.charCodeAt(0) === 0xfeff) throw new Error('JSON input must not start with a BOM');
  let i = 0;
  const n = text.length;
  const skipWs = () => {
    while (i < n) {
      const c = text.charCodeAt(i);
      if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d) i++;
      else break;
    }
  };
  const readString = () => {
    const start = i;
    if (text.charCodeAt(i) !== 0x22) throw new Error('expected string');
    i++;
    while (i < n) {
      const c = text.charCodeAt(i);
      if (c === 0x5c) {
        i += 2;
      } else if (c === 0x22) {
        i++;
        return JSON.parse(text.slice(start, i));
      } else {
        i++;
      }
    }
    throw new Error('unterminated string');
  };
  const scanValue = () => {
    skipWs();
    if (i >= n) throw new Error('unexpected end of JSON');
    const c = text.charCodeAt(i);
    if (c === 0x7b) { // {
      i++;
      skipWs();
      const keys = new Set();
      if (i < n && text.charCodeAt(i) === 0x7d) {
        i++;
        return;
      }
      while (true) {
        skipWs();
        const key = readString();
        if (keys.has(key)) throw new Error(`duplicate JSON key "${key}"`);
        keys.add(key);
        skipWs();
        if (i >= n || text.charCodeAt(i) !== 0x3a) throw new Error('expected ":"');
        i++;
        scanValue();
        skipWs();
        if (i >= n) throw new Error('unterminated object');
        const next = text.charCodeAt(i);
        if (next === 0x7d) { i++; return; }
        if (next === 0x2c) { i++; continue; }
        throw new Error('expected "," or "}"');
      }
    } else if (c === 0x5b) { // [
      i++;
      skipWs();
      if (i < n && text.charCodeAt(i) === 0x5d) {
        i++;
        return;
      }
      while (true) {
        scanValue();
        skipWs();
        if (i >= n) throw new Error('unterminated array');
        const next = text.charCodeAt(i);
        if (next === 0x5d) { i++; return; }
        if (next === 0x2c) { i++; continue; }
        throw new Error('expected "," or "]"');
      }
    } else if (c === 0x22) {
      readString();
    } else {
      while (i < n) {
        const ch = text.charCodeAt(i);
        if (ch === 0x2c || ch === 0x7d || ch === 0x5d || ch === 0x20 || ch === 0x09 || ch === 0x0a || ch === 0x0d) break;
        i++;
      }
    }
  };
  const parsed = JSON.parse(text);
  scanValue();
  skipWs();
  if (i !== n) throw new Error('trailing content after JSON');
  return parsed;
}

/** Rejects rolled-over dates such as 2026-02-30T00:00:00Z. */
function parseStrictISO(value) {
  if (typeof value !== 'string' || !ISO_RE.test(value)) {
    throw new Error('issued_at must be an ISO 8601 UTC time without fractional seconds');
  }
  const ms = Date.parse(value);
  if (Number.isNaN(ms) || isoSeconds(new Date(ms)) !== value) {
    throw new Error('issued_at is not a valid calendar date');
  }
  return ms;
}

function isPlainObject(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

/** Opens a regular file without following symlinks, checks size bound, and reads it. */
function readRegularFileBounded(filePath, maxBytes, errCode, label) {
  const noFollow = fs.constants.O_NOFOLLOW ?? 0;
  const nonBlock = fs.constants.O_NONBLOCK ?? 0;
  let fd;
  try {
    fd = fs.openSync(filePath, fs.constants.O_RDONLY | noFollow | nonBlock);
    const st = fs.fstatSync(fd);
    if (!st.isFile()) throw new SignError(errCode, `${label} must be a regular file`);
    if (st.size > maxBytes) throw new SignError(errCode, `${label} exceeds maximum allowed size`);
    const buf = Buffer.allocUnsafe(st.size);
    let offset = 0;
    while (offset < st.size) {
      const n = fs.readSync(fd, buf, offset, st.size - offset, offset);
      if (n === 0) break;
      offset += n;
    }
    if (offset !== st.size) throw new SignError(errCode, `${label} changed while reading`);
    return buf;
  } catch (err) {
    if (err instanceof SignError) throw err;
    throw new SignError(errCode, `${label} could not be read`);
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

/** Checks a single release entry; returns normalized canonical entry. */
export function validateRelease(entry) {
  if (!isPlainObject(entry)) {
    throw new Error('release entry must be a plain object');
  }
  const allowed = new Set(['compose_hash', 'role', 'malibu_core_commit', 'confinement_hashes', 'image_digests']);
  for (const k of Object.keys(entry)) {
    if (!allowed.has(k)) throw new Error(`unexpected release field "${k}"`);
  }
  if (typeof entry.compose_hash !== 'string' || !HASH_RE.test(entry.compose_hash)) {
    throw new Error('compose_hash must be 64 hex');
  }
  const composeHash = entry.compose_hash.toLowerCase();
  if (composeHash === ZERO_64) throw new Error('compose_hash must not be all zeros');
  if (typeof entry.role !== 'string' || !ALLOWED_ROLES.has(entry.role)) {
    throw new Error(`role must be one of: ${[...ALLOWED_ROLES].join(', ')}`);
  }
  if (typeof entry.malibu_core_commit !== 'string' || !COMMIT_RE.test(entry.malibu_core_commit)) {
    throw new Error('malibu_core_commit must be 40 hex');
  }
  const commit = entry.malibu_core_commit.toLowerCase();
  if (commit === ZERO_40) throw new Error('malibu_core_commit must not be all zeros');
  if (!Array.isArray(entry.confinement_hashes) || entry.confinement_hashes.length === 0) {
    throw new Error('confinement_hashes must be a non-empty array of 64-hex hashes');
  }
  for (let idx = 0; idx < entry.confinement_hashes.length; idx++) {
    const h = entry.confinement_hashes[idx];
    if (typeof h !== 'string' || !HASH_RE.test(h) || h.toLowerCase() === ZERO_64) {
      throw new Error('confinement_hashes must be non-zero 64-hex strings');
    }
  }
  const normalized = {
    compose_hash: composeHash,
    role: entry.role,
    malibu_core_commit: commit,
    confinement_hashes: [...new Set(entry.confinement_hashes.map((h) => h.toLowerCase()))].sort(),
  };
  if (entry.image_digests !== undefined) {
    if (!Array.isArray(entry.image_digests) || entry.image_digests.length === 0) {
      throw new Error('image_digests must be a non-empty array when provided');
    }
    for (let idx = 0; idx < entry.image_digests.length; idx++) {
      const d = entry.image_digests[idx];
      if (typeof d !== 'string' || !DIGEST_RE.test(d)) {
        throw new Error('image_digests entries must be <image>@sha256:<64 hex>');
      }
    }
    normalized.image_digests = [...entry.image_digests];
  }
  return normalized;
}

/** Checks a manifest object the way the app does; returns the normalized manifest. */
export function validateList(list) {
  if (!isPlainObject(list)) throw new Error('manifest must be a plain object');
  const allowed = new Set(['schema_version', 'version', 'issued_at', 'releases']);
  for (const k of Object.keys(list)) {
    if (!allowed.has(k)) throw new Error(`unexpected manifest field "${k}"`);
  }
  if (list.schema_version !== SCHEMA_VERSION) {
    throw new Error(`schema_version must be ${SCHEMA_VERSION}`);
  }
  if (!Number.isSafeInteger(list.version) || list.version < 1) {
    throw new Error('version must be a safe integer >= 1');
  }
  parseStrictISO(list.issued_at);
  if (!Array.isArray(list.releases) || list.releases.length === 0) {
    throw new Error('releases must be a non-empty array');
  }
  const seen = new Set();
  let currentCount = 0;
  const releases = [];
  for (let idx = 0; idx < list.releases.length; idx++) {
    const r = validateRelease(list.releases[idx]);
    if (seen.has(r.compose_hash)) throw new Error(`duplicate compose_hash ${r.compose_hash}`);
    seen.add(r.compose_hash);
    if (r.role === 'current') currentCount++;
    releases.push(r);
  }
  if (currentCount !== 1) {
    throw new Error(`manifest must contain exactly one "current" release (found ${currentCount})`);
  }
  return { schema_version: SCHEMA_VERSION, version: list.version, issued_at: list.issued_at, releases };
}

/** The exact bytes that are signed and served. */
export function serializeList(list) {
  return Buffer.from(`${JSON.stringify({
    schema_version: list.schema_version,
    version: list.version,
    issued_at: list.issued_at,
    releases: list.releases.map((r) => {
      const out = {
        compose_hash: r.compose_hash,
        role: r.role,
        malibu_core_commit: r.malibu_core_commit,
        confinement_hashes: r.confinement_hashes,
      };
      if (r.image_digests !== undefined) out.image_digests = r.image_digests;
      return out;
    }),
  })}\n`, 'utf8');
}

function lstatOrNull(p, errCode = EXIT.CURRENT) {
  try {
    return fs.lstatSync(p);
  } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    throw new SignError(errCode, 'could not inspect file path');
  }
}

/**
 * Strictly reads and verifies the companion deny list in `dir` without
 * following symlinks or loading oversized files. Returns null only when
 * neither file exists.
 */
export function readDenyListStrict(dir, publicKey) {
  const listPath = path.join(dir, DENYLIST_NAME);
  const sigPath = path.join(dir, DENYLIST_SIG_NAME);
  const listStat = lstatOrNull(listPath, EXIT.CURRENT);
  const sigStat = lstatOrNull(sigPath, EXIT.CURRENT);
  if (!listStat && !sigStat) return null;
  if (!listStat || !sigStat) throw new SignError(EXIT.CURRENT, 'deny list or its signature is missing');
  if (!listStat.isFile() || !sigStat.isFile()) throw new SignError(EXIT.CURRENT, 'deny list and signature must be regular files');
  const bytes = readRegularFileBounded(listPath, MAX_LIST_BYTES, EXIT.CURRENT, 'deny list');
  const sig = readRegularFileBounded(sigPath, 64, EXIT.CURRENT, 'deny list signature');
  if (sig.length !== 64) throw new SignError(EXIT.CURRENT, 'deny list signature must be 64 bytes');
  if (!crypto.verify(null, bytes, publicKey, sig)) {
    throw new SignError(EXIT.CURRENT, 'deny list signature does not verify under the pinned key');
  }
  let parsed;
  try {
    parsed = parseJsonStrict(bytes.toString('utf8'));
  } catch (err) {
    throw new SignError(EXIT.CURRENT, `deny list is malformed: ${err.message}`);
  }
  if (!isPlainObject(parsed) || !Array.isArray(parsed.revoked)
      || !parsed.revoked.every((h) => typeof h === 'string' && HASH_RE.test(h))) {
    throw new SignError(EXIT.CURRENT, 'deny list is malformed');
  }
  return parsed;
}

/**
 * Reads and verifies the current manifest in `dir`. Returns null when neither
 * path exists (first manifest); rejects symlinks, missing counterpart, bad
 * signature, duplicate keys, non-canonical bytes, or invalid schema.
 */
export function readCurrent(dir, publicKey) {
  const listPath = path.join(dir, LIST_NAME);
  const sigPath = path.join(dir, SIG_NAME);
  const listStat = lstatOrNull(listPath);
  const sigStat = lstatOrNull(sigPath);
  if (!listStat && !sigStat) return null;
  if (!listStat || !sigStat) throw new SignError(EXIT.CURRENT, 'current manifest or its signature is missing');
  if (!listStat.isFile() || !sigStat.isFile()) throw new SignError(EXIT.CURRENT, 'current manifest and signature must be regular files');
  const bytes = readRegularFileBounded(listPath, MAX_LIST_BYTES, EXIT.CURRENT, 'current manifest');
  const sig = readRegularFileBounded(sigPath, 64, EXIT.CURRENT, 'current signature');
  if (sig.length !== 64) throw new SignError(EXIT.CURRENT, 'current signature must be 64 bytes');
  if (!crypto.verify(null, bytes, publicKey, sig)) throw new SignError(EXIT.CURRENT, 'current manifest signature does not verify under the pinned key');
  let parsed;
  try {
    parsed = validateList(parseJsonStrict(bytes.toString('utf8')));
  } catch (err) {
    throw new SignError(EXIT.CURRENT, `current manifest is malformed: ${err.message}`);
  }
  if (Buffer.compare(bytes, serializeList(parsed)) !== 0) {
    throw new SignError(EXIT.CURRENT, 'current manifest is not in canonical serialized form');
  }
  return parsed;
}

/** Loads the private key and checks it is the Ed25519 key matching `pinnedHex`. */
export function loadPrivateKey(keyPath, pinnedHex) {
  const raw = readRegularFileBounded(keyPath, MAX_KEY_BYTES, EXIT.KEY, 'private key');
  let key;
  try {
    key = crypto.createPrivateKey(raw);
  } catch {
    throw new SignError(EXIT.KEY, 'private key could not be read as a PEM private key');
  }
  if (key.asymmetricKeyType !== 'ed25519') throw new SignError(EXIT.KEY, 'private key is not Ed25519');
  const spki = crypto.createPublicKey(key).export({ format: 'der', type: 'spki' });
  if (spki.length !== SPKI_ED25519_PREFIX.length + 32
      || Buffer.compare(spki.subarray(0, SPKI_ED25519_PREFIX.length), SPKI_ED25519_PREFIX) !== 0
      || spki.subarray(SPKI_ED25519_PREFIX.length).toString('hex') !== pinnedHex) {
    throw new SignError(EXIT.KEY, 'private key does not match the pinned public key');
  }
  return key;
}

/** Reads release entries strictly from a JSON file (array or `{ "releases": [...] }`). */
export function readReleasesFile(filePath) {
  const raw = readRegularFileBounded(filePath, MAX_LIST_BYTES, EXIT.USAGE, '--releases file');
  let parsed;
  try {
    parsed = parseJsonStrict(raw.toString('utf8'));
  } catch (err) {
    throw new SignError(EXIT.USAGE, `invalid --releases JSON: ${err.message}`);
  }
  if (Array.isArray(parsed)) {
    if (parsed.length === 0) throw new SignError(EXIT.USAGE, '--releases array must be non-empty');
    return parsed;
  }
  if (isPlainObject(parsed)) {
    const keys = Object.keys(parsed);
    if (keys.length !== 1 || keys[0] !== 'releases' || !Array.isArray(parsed.releases) || parsed.releases.length === 0) {
      throw new SignError(EXIT.USAGE, '--releases object must have only a non-empty "releases" array');
    }
    return parsed.releases;
  }
  throw new SignError(EXIT.USAGE, '--releases file must contain a non-empty array or { "releases": [...] }');
}

/** Refuses to sign a release whose compose_hash is revoked in the deny list. */
export function assertNotRevoked(releases, revokedHashes) {
  const revoked = new Set((revokedHashes || []).map((h) => h.toLowerCase()));
  for (const r of releases) {
    if (revoked.has(r.compose_hash.toLowerCase())) {
      throw new SignError(EXIT.USAGE, `release ${r.compose_hash} is revoked in the deny list`);
    }
  }
}

/**
 * Returns the release list of the next manifest with `entry` as `current`.
 * Pure: `current` is the verified current manifest. Order: the new entry, then
 * the old `current` demoted to `previous` (it still serves until the switch,
 * so it is never dropped), then the other entries in their order. An existing
 * entry with the same compose_hash is replaced (its confinement hashes are
 * kept in the union). Entries revoked in the deny list are dropped (a revoked
 * new entry is still refused by signNext). Then the last `previous` entries
 * after those two are dropped while more than `maxReleases` remain.
 */
export function addRelease(current, entry, { maxReleases = DEFAULT_MAX_RELEASES, revoked = [] } = {}) {
  if (!current) {
    throw new SignError(EXIT.CURRENT, '--add-release needs an existing, verified current manifest in --out');
  }
  if (!Number.isSafeInteger(maxReleases) || maxReleases < 2 || maxReleases > MAX_RELEASES_LIMIT) {
    throw new SignError(EXIT.USAGE, `--max-releases must be an integer between 2 and ${MAX_RELEASES_LIMIT}`);
  }
  let fresh;
  try {
    fresh = validateRelease({ ...entry, role: 'current' });
  } catch (err) {
    throw new SignError(EXIT.USAGE, err.message);
  }
  const revokedSet = new Set((revoked || []).map((h) => String(h).toLowerCase()));
  const existing = current.releases.find((r) => r.compose_hash === fresh.compose_hash);
  if (existing) {
    fresh.confinement_hashes = [...new Set([...existing.confinement_hashes, ...fresh.confinement_hashes])].sort();
    if (fresh.image_digests === undefined && existing.image_digests !== undefined) {
      fresh.image_digests = [...existing.image_digests];
    }
  }
  const kept = current.releases.filter((r) => r.compose_hash !== fresh.compose_hash && !revokedSet.has(r.compose_hash));
  const oldCurrent = kept.find((r) => r.role === 'current');
  const releases = [fresh];
  if (oldCurrent) releases.push({ ...oldCurrent, role: 'previous' });
  for (const r of kept) {
    if (r !== oldCurrent) releases.push({ ...r });
  }
  const protectedCount = oldCurrent ? 2 : 1;
  while (releases.length > maxReleases) {
    let idx = -1;
    for (let i = releases.length - 1; i >= protectedCount; i--) {
      if (releases[i].role === 'previous') { idx = i; break; }
    }
    if (idx < 0) throw new SignError(EXIT.USAGE, 'too many "next" releases to fit --max-releases');
    releases.splice(idx, 1);
  }
  return releases;
}

/** Builds and signs the next manifest; verifies the signature before returning. */
export function signNext({ current, releases, revoked = [], privateKey, publicKey, now = new Date() }) {
  const baseVersion = current ? current.version : BUNDLED_VERSION;
  if (!Number.isSafeInteger(baseVersion) || baseVersion >= Number.MAX_SAFE_INTEGER) {
    throw new SignError(EXIT.USAGE, 'version cannot be incremented safely');
  }
  const issuedAt = isoSeconds(now);
  if (current) {
    const currentMs = parseStrictISO(current.issued_at);
    if (Date.parse(issuedAt) < currentMs) {
      throw new SignError(EXIT.USAGE, 'clock is behind current manifest issued_at');
    }
  }
  const nextReleases = releases !== undefined ? releases : current?.releases;
  if (!nextReleases) {
    throw new SignError(EXIT.USAGE, '--releases <file.json> is required when creating the first manifest');
  }
  let next;
  try {
    next = validateList({ schema_version: SCHEMA_VERSION, version: baseVersion + 1, issued_at: issuedAt, releases: nextReleases });
  } catch (err) {
    throw new SignError(EXIT.USAGE, err.message);
  }
  assertNotRevoked(next.releases, revoked);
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

function unlinkIfRegular(p) {
  try {
    if (fs.lstatSync(p).isFile()) fs.unlinkSync(p);
  } catch {}
}

function randomTempPath(targetPath) {
  return `${targetPath}.tmp-${process.pid}-${crypto.randomBytes(8).toString('hex')}`;
}

/**
 * Replaces both files using unpredictable `wx` temp files and `renameSync`.
 * If swapping `sigPath` fails after `listPath` was replaced, rolls back ONLY
 * `listPath` via temp file + `renameSync` (never touches untouched `sigPath`)
 * and reports explicitly if rollback fails.
 */
export function writeBoth(dir, bytes, sig, { rename = fs.renameSync } = {}) {
  const listPath = path.join(dir, LIST_NAME);
  const sigPath = path.join(dir, SIG_NAME);
  let oldList = null;
  const listStat = lstatOrNull(listPath, EXIT.WRITE);
  if (listStat) {
    if (!listStat.isFile()) throw new SignError(EXIT.WRITE, 'existing manifest path is not a regular file');
    oldList = readRegularFileBounded(listPath, MAX_LIST_BYTES, EXIT.WRITE, 'existing manifest');
  }
  const sigStat = lstatOrNull(sigPath, EXIT.WRITE);
  if (sigStat && !sigStat.isFile()) {
    throw new SignError(EXIT.WRITE, 'existing signature path is not a regular file');
  }

  let tmpList = '';
  let tmpSig = '';
  let replacedList = false;
  try {
    fs.mkdirSync(dir, { recursive: true });
    tmpList = randomTempPath(listPath);
    tmpSig = randomTempPath(sigPath);
    fs.writeFileSync(tmpList, bytes, { mode: 0o644, flag: 'wx' });
    fs.writeFileSync(tmpSig, sig, { mode: 0o644, flag: 'wx' });
    rename(tmpList, listPath);
    replacedList = true;
    tmpList = '';
    rename(tmpSig, sigPath);
    tmpSig = '';
  } catch {
    if (tmpList) unlinkIfRegular(tmpList);
    if (tmpSig) unlinkIfRegular(tmpSig);
    if (replacedList) {
      let restoreTmp = '';
      try {
        if (oldList === null) {
          fs.unlinkSync(listPath);
        } else {
          restoreTmp = randomTempPath(listPath);
          fs.writeFileSync(restoreTmp, oldList, { mode: 0o644, flag: 'wx' });
          rename(restoreTmp, listPath);
          restoreTmp = '';
        }
      } catch {
        if (restoreTmp) unlinkIfRegular(restoreTmp);
        throw new SignError(EXIT.WRITE, 'writing the signature failed and rollback of the manifest also failed');
      }
    }
    throw new SignError(EXIT.WRITE, 'writing the manifest failed; previous files left in place');
  }
}

export function parseArgs(argv) {
  const out = {
    key: '', out: 'public/.well-known', releasesFile: '', help: false,
    addRelease: false, composeHash: '', confinementHashes: [], commit: '', imageDigests: [], maxReleases: DEFAULT_MAX_RELEASES,
  };
  const seen = new Set();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => {
      const v = argv[++i];
      if (v === undefined || v === '' || v.startsWith('--')) throw new SignError(EXIT.USAGE, `${a} needs a non-empty value`);
      return v;
    };
    if (a === '--help' || a === '-h') {
      out.help = true;
      continue;
    }
    if (a === '--add-release') {
      if (seen.has(a)) throw new SignError(EXIT.USAGE, `duplicate argument ${a}`);
      seen.add(a);
      out.addRelease = true;
      continue;
    }
    if (a === '--confinement-hash') {
      out.confinementHashes.push(val());
      continue;
    }
    if (a === '--image-digest') {
      out.imageDigests.push(val());
      continue;
    }
    if (a === '--key' || a === '--out' || a === '--releases' || a === '--compose-hash' || a === '--commit' || a === '--max-releases') {
      if (seen.has(a)) throw new SignError(EXIT.USAGE, `duplicate argument ${a}`);
      seen.add(a);
      if (a === '--key') out.key = val();
      else if (a === '--out') out.out = val();
      else if (a === '--releases') out.releasesFile = val();
      else if (a === '--compose-hash') out.composeHash = val();
      else if (a === '--commit') out.commit = val();
      else {
        const v = val();
        if (!/^[0-9]{1,4}$/.test(v)) throw new SignError(EXIT.USAGE, '--max-releases must be an integer');
        out.maxReleases = Number(v);
      }
      continue;
    }
    throw new SignError(EXIT.USAGE, 'unknown argument');
  }
  if (out.help) return out;
  if (!out.key) throw new SignError(EXIT.USAGE, '--key <private-key.pem> is required');
  const releaseFlags = out.composeHash || out.commit || out.confinementHashes.length || out.imageDigests.length || seen.has('--max-releases');
  if (out.addRelease) {
    if (out.releasesFile) throw new SignError(EXIT.USAGE, '--add-release and --releases cannot be combined');
    if (!out.composeHash || !out.commit || out.confinementHashes.length === 0) {
      throw new SignError(EXIT.USAGE, '--add-release needs --compose-hash, --commit and at least one --confinement-hash');
    }
  } else if (releaseFlags) {
    throw new SignError(EXIT.USAGE, '--compose-hash, --commit, --confinement-hash, --image-digest and --max-releases need --add-release');
  }
  return out;
}

const USAGE = 'usage: node scripts/sign-enclave-releases.mjs --key <private-key.pem> [--out <dir>] [--releases <file.json>]\n'
  + '       node scripts/sign-enclave-releases.mjs --key <private-key.pem> [--out <dir>] --add-release --compose-hash <hex>\n'
  + '         --confinement-hash <hex> [--confinement-hash <hex> ...] --commit <40 hex> [--image-digest <ref> ...] [--max-releases <n>]\n'
  + 'exit codes: 0 ok, 2 usage, 3 key, 4 current manifest or deny list, 5 signature check, 6 write';

// `pinnedHex` exists for tests only; the CLI entry point never passes it.
export function main(argv, { now = new Date(), log = console.log, error = console.error, pinnedHex = PINNED_PUBLIC_KEY_HEX } = {}) {
  try {
    const args = parseArgs(argv);
    if (args.help) {
      log(USAGE);
      return EXIT.OK;
    }
    const publicKey = publicKeyFromHex(pinnedHex);
    const privateKey = loadPrivateKey(args.key, pinnedHex);
    const current = readCurrent(args.out, publicKey);
    const denyList = readDenyListStrict(args.out, denyListPublicKeyFromHex(DENYLIST_PUBLIC_KEY_HEX));
    let releases = args.releasesFile ? readReleasesFile(args.releasesFile) : undefined;
    if (args.addRelease) {
      const entry = {
        compose_hash: args.composeHash,
        role: 'current',
        malibu_core_commit: args.commit,
        confinement_hashes: args.confinementHashes,
      };
      if (args.imageDigests.length > 0) entry.image_digests = args.imageDigests;
      const revoked = denyList ? denyList.revoked : [];
      releases = addRelease(current, entry, { maxReleases: args.maxReleases, revoked });
      const dropped = current.releases.filter((r) => !releases.some((x) => x.compose_hash === r.compose_hash));
      for (const r of dropped) log(`dropped release ${r.compose_hash} (${r.role})`);
    }
    const { list, bytes, sig } = signNext({
      current,
      releases,
      revoked: denyList ? denyList.revoked : [],
      privateKey,
      publicKey,
      now,
    });
    writeBoth(args.out, bytes, sig);
    log(`signed ${LIST_NAME}: version ${list.version}, issued_at ${list.issued_at}, ${list.releases.length} releases`);
    if (args.addRelease) log(`current release: compose_hash ${list.releases[0].compose_hash}`);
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
