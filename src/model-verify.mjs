// Live model verification receipts (malibu-verify-bundle/v1).
//
// Shared by /api/model-verify (shape validation before publishing), /verify/
// (in-browser Ed25519 checks) and /models/<slug>/ (status strip). Pure ESM with
// Web Crypto only, so it runs unchanged in browsers and Node 20+.

export const BUNDLE_SCHEMA = 'malibu-verify-bundle/v1';
export const RECEIPT_SCHEMA = 'malibu-verify-receipt/v1';
export const VERIFY_PAGE_URL = 'https://malibu.tech/verify/';
import { TRUSTED_SIGNERS } from './verify-signers.mjs';

const SIGNER_KEYS = ['key_id', 'algorithm', 'canonicalization', 'public_key', 'public_key_spki_b64', 'ephemeral'];
const AGGREGATE_KEYS = ['admitted_routes', 'quarantined_routes', 'unverified_routes', 'signed_receipt_count'];
const RECEIPT_KEYS = [
  'schema_version', 'receipt_id', 'issued_at', 'key_id', 'algorithm', 'canonicalization',
  'public_key', 'public_key_spki_b64', 'payload_sha256', 'signature',
];
const PAYLOAD_KEYS = new Set([
  'receipt_type', 'issued_at', 'expires_at', 'service_slug', 'model_family', 'modality',
  'route_type', 'pool_label', 'route_fingerprint', 'tee_verified', 'trigger', 'verdict',
  'violation_code', 'key_version', 'checks',
]);
const REQUIRED_CHECK_BOOL_KEYS = [
  'kbf_passed', 'prompt_bloat_passed', 'completion_billing_passed',
  'stream_integrity_passed', 'tool_call_integrity_passed',
];
const OPTIONAL_CHECK_BOOL_KEYS = ['assay_passed'];
const CHECK_KEYS = new Set([...REQUIRED_CHECK_BOOL_KEYS, ...OPTIONAL_CHECK_BOOL_KEYS, 'kbf_verdict', 'assay_purity']);
const SERVICE_STATUSES = new Set(['VERIFIED', 'DEGRADED', 'QUARANTINED', 'UNVERIFIED']);

const SLUG_RE = /^[a-z0-9][a-z0-9._-]{0,95}$/;
const ENUM_RE = /^[A-Za-z0-9_]{1,64}$/;
const LABEL_RE = /^[A-Za-z0-9 ()&+.-]{1,48}$/;
const HEX_RE = /^[0-9a-f]{16,64}$/;
const B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

/** Lower-case service slug as it appears in URLs and the bundle. */
export function normalizeSlug(raw) {
  const s = String(raw || '').trim().toLowerCase();
  return SLUG_RE.test(s) ? s : '';
}

export function verifyUrlFor(slug) {
  return `${VERIFY_PAGE_URL}#${normalizeSlug(slug)}`;
}

/**
 * Service slugs a catalog model id may appear under. Model pages strip any
 * vendor prefix; receipts strip a fixed list and turn other slashes into dashes.
 */
export function candidateSlugs(id) {
  const raw = String(id || '').trim().toLowerCase();
  const bare = raw.includes('/') ? raw.split('/').slice(1).join('/') : raw;
  // The relay's own form (slashes to dashes) first, so `x/foo` prefers `x-foo` over another vendor's `foo`.
  const forms = [raw.replace(/\//g, '-'), bare.replace(/[^a-z0-9.-]+/g, '-'), bare.replace(/\//g, '-')];
  return [...new Set(forms.map(normalizeSlug).filter(Boolean))];
}

// ---------------------------------------------------------------------------
// Shape validation (server side, before anything is published)
// ---------------------------------------------------------------------------

class BundleRejected extends Error {}

function pick(obj, keys, where) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new BundleRejected(`${where} is not an object`);
  const out = {};
  for (const k of keys) if (Object.hasOwn(obj, k)) out[k] = obj[k];
  return out;
}

function need(cond, msg) {
  if (!cond) throw new BundleRejected(msg);
}

const isCount = (n) => Number.isInteger(n) && n >= 0 && n < 1e7;
const isMs = (n) => Number.isInteger(n) && n > 1.5e12 && n < 4e12;

function makeTextGuard(forbidden, excludedRe) {
  const terms = (forbidden || []).map((t) => String(t).trim().toLowerCase()).filter(Boolean);
  const guard = (value, where) => {
    if (value && typeof value === 'object') {
      for (const [k, v] of Object.entries(value)) guard(v, `${where}.${k}`);
      return;
    }
    if (typeof value !== 'string') return;
    const v = value.toLowerCase();
    const spaced = v.replace(/_/g, ' ');
    for (const t of terms) need(!v.includes(t) && !spaced.includes(t.replace(/_/g, ' ')), `forbidden term at ${where}`);
    // Enum values join words with underscores, which \b treats as word characters.
    if (excludedRe) need(!excludedRe.test(value) && !excludedRe.test(value.replace(/_/g, ' ')), `excluded term at ${where}`);
  };
  return guard;
}

function checkPayload(p, where, guard) {
  need(p && typeof p === 'object' && !Array.isArray(p), `${where}.payload missing`);
  for (const k of Object.keys(p)) need(PAYLOAD_KEYS.has(k), `${where}.payload has unexpected key`);
  need(isMs(p.issued_at) && isMs(p.expires_at), `${where}.payload timestamps invalid`);
  need(normalizeSlug(p.service_slug) === p.service_slug, `${where}.payload.service_slug invalid`);
  need(normalizeSlug(p.model_family) === p.model_family, `${where}.payload.model_family invalid`);
  for (const k of ['receipt_type', 'modality', 'route_type', 'trigger', 'verdict']) {
    if (p[k] !== undefined) need(typeof p[k] === 'string' && ENUM_RE.test(p[k]), `${where}.payload.${k} invalid`);
  }
  if (p.key_version !== undefined) need(typeof p.key_version === 'string' && /^[\x20-\x7e]*$/.test(p.key_version) && SLUG_RE.test(p.key_version.toLowerCase()), `${where}.payload.key_version invalid`);
  need(p.violation_code === null || p.violation_code === undefined || (typeof p.violation_code === 'string' && ENUM_RE.test(p.violation_code)), `${where}.payload.violation_code invalid`);
  need(typeof p.pool_label === 'string' && LABEL_RE.test(p.pool_label), `${where}.payload.pool_label invalid`);
  need(typeof p.route_fingerprint === 'string' && HEX_RE.test(p.route_fingerprint), `${where}.payload.route_fingerprint invalid`);
  need(typeof p.tee_verified === 'boolean', `${where}.payload.tee_verified invalid`);
  const c = p.checks;
  need(c && typeof c === 'object' && !Array.isArray(c), `${where}.payload.checks missing`);
  for (const k of Object.keys(c)) need(CHECK_KEYS.has(k), `${where}.payload.checks has unexpected key`);
  for (const k of REQUIRED_CHECK_BOOL_KEYS) need(typeof c[k] === 'boolean', `${where}.payload.checks.${k} invalid`);
  for (const k of OPTIONAL_CHECK_BOOL_KEYS) {
    if (c[k] !== undefined) need(typeof c[k] === 'boolean', `${where}.payload.checks.${k} invalid`);
  }
  need(typeof c.kbf_verdict === 'string' && ENUM_RE.test(c.kbf_verdict), `${where}.payload.checks.kbf_verdict invalid`);
  if (c.assay_purity !== undefined) need(typeof c.assay_purity === 'string' && ENUM_RE.test(c.assay_purity), `${where}.payload.checks.assay_purity invalid`);
  guard(p, `${where}.payload`);
}

function checkReceipt(rc, where, guard) {
  const out = pick(rc, RECEIPT_KEYS, where);
  need(out.schema_version === RECEIPT_SCHEMA, `${where} schema unsupported`);
  need(out.algorithm === 'Ed25519' && out.canonicalization === 'RFC8785-JCS', `${where} algorithm unsupported`);
  need(typeof out.receipt_id === 'string' && /^rcpt_[0-9a-f]{20}$/.test(out.receipt_id), `${where}.receipt_id invalid`);
  need(typeof out.payload_sha256 === 'string' && /^[0-9a-f]{64}$/.test(out.payload_sha256), `${where}.payload_sha256 invalid`);
  need(typeof out.key_id === 'string' && HEX_RE.test(out.key_id), `${where}.key_id invalid`);
  for (const k of ['signature', 'public_key']) need(typeof out[k] === 'string' && B64_RE.test(out[k]), `${where}.${k} invalid`);
  if (out.public_key_spki_b64 !== undefined) need(typeof out.public_key_spki_b64 === 'string' && B64_RE.test(out.public_key_spki_b64), `${where}.public_key_spki_b64 invalid`);
  need(isMs(out.issued_at), `${where}.issued_at invalid`);
  checkPayload(rc.payload, where, guard);
  need(out.issued_at === rc.payload.issued_at, `${where} issued_at mismatch`);
  out.payload = rc.payload;
  return out;
}

function serviceRow(svc, where, guard) {
  const row = pick(svc, ['service_slug', 'model_family', 'status', 'verified_routes', 'failing_routes', 'unverified_routes'], where);
  need(normalizeSlug(row.service_slug) === row.service_slug, `${where}.service_slug invalid`);
  need(normalizeSlug(row.model_family) === row.model_family, `${where}.model_family invalid`);
  need(SERVICE_STATUSES.has(row.status), `${where}.status invalid`);
  for (const k of ['verified_routes', 'failing_routes', 'unverified_routes']) need(isCount(row[k]), `${where}.${k} invalid`);
  for (const k of ['service_slug', 'model_family']) guard(row[k], `${where}.${k}`);
  return row;
}

async function finishRow(row, svc, where, guard, subtle, dropped) {
  row.receipts = (await keepValid(svc.receipts, `${where}.receipts`, guard, subtle, dropped)).filter((r) => {
    if (r.payload.service_slug === row.service_slug) return true;
    dropped.add(r.receipt_id);
    return false;
  });
  // Status is unsigned: never leave a service green without a published PASS receipt.
  if ((row.status === 'VERIFIED' || row.status === 'DEGRADED') && !row.receipts.some((r) => r.payload.verdict === 'PASS')) {
    row.status = 'UNVERIFIED';
  }
  return row;
}

/**
 * Rebuilds a bundle from allowlisted keys and validates every value by shape.
 * Throws on anything unexpected; signed payloads are kept byte-identical so
 * browsers can still verify them. `forbidden` is an optional private term list
 * (set from the environment, never committed).
 */
export async function sanitizeVerifyBundle(bundle, { excludedRe = null, forbidden = [], subtle = globalThis.crypto?.subtle } = {}) {
  need(bundle && typeof bundle === 'object' && bundle.schema_version === BUNDLE_SCHEMA, 'bundle schema unsupported');
  need(Boolean(subtle), 'Web Crypto unavailable');
  const guard = makeTextGuard(forbidden, excludedRe);
  const signer = pick(bundle.signer, SIGNER_KEYS, 'signer');
  need(signer.algorithm === 'Ed25519' && signer.canonicalization === 'RFC8785-JCS', 'signer algorithm unsupported');
  need(typeof signer.public_key === 'string' && B64_RE.test(signer.public_key), 'signer.public_key invalid');
  need(typeof signer.key_id === 'string' && HEX_RE.test(signer.key_id), 'signer.key_id invalid');
  if (signer.public_key_spki_b64 !== undefined) need(typeof signer.public_key_spki_b64 === 'string' && B64_RE.test(signer.public_key_spki_b64), 'signer.public_key_spki_b64 invalid');
  need(signer.ephemeral === undefined || signer.ephemeral === false, 'signer key is ephemeral');
  const aggregate = pick(bundle.aggregate || {}, AGGREGATE_KEYS, 'aggregate');
  for (const v of Object.values(aggregate)) need(isCount(v), 'aggregate count invalid');
  need(typeof bundle.generated_at === 'string' && ISO_RE.test(bundle.generated_at), 'generated_at invalid');

  const dropped = new Set();
  const rawServices = Array.isArray(bundle.services) ? bundle.services : [];
  const services = (await Promise.all(rawServices.map(async (svc, i) => {
    const where = `services[${i}]`;
    let row;
    try {
      row = serviceRow(svc, where, guard);
    } catch (err) {
      if (!(err instanceof BundleRejected)) throw err;
      return null; // one bad row is dropped on its own
    }
    return finishRow(row, svc, where, guard, subtle, dropped);
  }))).filter(Boolean);
  need(!rawServices.length || services.length > 0, 'every service row was malformed');

  // Top-level receipts only for services that survived validation.
  const kept = new Set(services.flatMap((svc) => svc.receipts.map((r) => r.receipt_id)));
  let receipts = (await keepValid(bundle.receipts, 'receipts', guard, subtle, dropped)).filter((r) => !dropped.has(r.receipt_id) && kept.has(r.receipt_id));
  // The router.json copy lists each receipt once, under services[] only.
  if (!receipts.length) receipts = services.flatMap((s) => s.receipts);
  if (Object.hasOwn(aggregate, 'signed_receipt_count')) aggregate.signed_receipt_count = receipts.length;
  return {
    schema_version: BUNDLE_SCHEMA,
    generated_at: bundle.generated_at,
    signer,
    aggregate,
    services,
    receipts,
    dropped_receipts: dropped.size,
  };
}

// A malformed receipt is dropped on its own (its signed payload can't be
// edited); anything wrong outside receipts rejects the whole bundle.
async function keepValid(list, where, guard, subtle, dropped) {
  const out = [];
  const items = Array.isArray(list) ? list : [];
  for (let j = 0; j < items.length; j++) {
    const r = items[j];
    try {
      const rc = checkReceipt(r, `${where}[${j}]`, guard);
      // The hash and id must match the payload published here, or a changed
      // payload could borrow a genuine receipt's id and signature.
      const digest = await sha256Hex(canonicalizeJCS(rc.payload), subtle);
      need(digest === rc.payload_sha256 && rc.receipt_id === `rcpt_${digest.slice(0, 20)}`, `${where}[${j}] payload hash mismatch`);
      out.push(rc);
    } catch (err) {
      if (!(err instanceof BundleRejected)) throw err;
      dropped.add(typeof r?.receipt_id === 'string' ? r.receipt_id : `${where}[${j}]`);
    }
  }
  return out;
}

async function sha256Hex(text, subtle = globalThis.crypto?.subtle) {
  return toHex(await subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

/**
 * True when the bundle signer is pinned in verify-signers.mjs and its key_id
 * matches sha256(SPKI)[:16]. Pass `trusted` to override the list in tests.
 */
export async function isPinnedSigner(signer, { trusted = TRUSTED_SIGNERS, subtle = globalThis.crypto?.subtle } = {}) {
  if (!signer || typeof signer.public_key !== 'string' || !subtle) return false;
  if (!trusted.some((t) => t.public_key === signer.public_key && t.key_id === signer.key_id)) return false;
  const raw = b64ToBytes(signer.public_key);
  if (!raw || raw.length !== 32) return false;
  const spki = new Uint8Array(ED25519_SPKI_PREFIX.length + 32);
  spki.set(ED25519_SPKI_PREFIX);
  spki.set(raw, ED25519_SPKI_PREFIX.length);
  return toHex(await subtle.digest('SHA-256', spki)).slice(0, 16) === signer.key_id;
}

const ED25519_SPKI_PREFIX = new Uint8Array([0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00]);

/** Bundle narrowed to one service, same shape as the full bundle. */
export function filterBundle(bundle, slug) {
  const want = normalizeSlug(slug);
  const svc = bundle.services.find((s) => s.service_slug === want);
  if (!svc) return null;
  return {
    ...bundle,
    aggregate: {
      admitted_routes: svc.verified_routes,
      quarantined_routes: svc.failing_routes,
      unverified_routes: svc.unverified_routes,
      signed_receipt_count: svc.receipts.length,
    },
    services: [svc],
    receipts: svc.receipts,
  };
}

// ---------------------------------------------------------------------------
// RFC 8785 JCS + Ed25519 verification (Web Crypto)
// ---------------------------------------------------------------------------

/** RFC 8785 canonical JSON. ES number formatting is what JCS specifies. */
export function canonicalizeJCS(value) {
  if (value === null) return 'null';
  const t = typeof value;
  if (t === 'boolean') return value ? 'true' : 'false';
  if (t === 'number') {
    if (!Number.isFinite(value)) throw new Error('JCS forbids non-finite numbers');
    return Object.is(value, -0) ? '0' : JSON.stringify(value);
  }
  if (t === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => (v === undefined ? 'null' : canonicalizeJCS(v))).join(',')}]`;
  if (t === 'object') {
    const keys = Object.keys(value).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const parts = [];
    for (const k of keys) {
      if (value[k] === undefined) continue;
      parts.push(`${JSON.stringify(k)}:${canonicalizeJCS(value[k])}`);
    }
    return `{${parts.join(',')}}`;
  }
  throw new Error(`JCS unsupported type ${t}`);
}

function b64ToBytes(b64) {
  if (typeof b64 !== 'string' || !B64_RE.test(b64) || b64.length % 4 !== 0) return null;
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function toHex(buf) {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

let ed25519Support = null;
/** True when this browser's Web Crypto can verify Ed25519. */
export async function supportsEd25519(subtle = globalThis.crypto?.subtle) {
  if (ed25519Support !== null) return ed25519Support;
  try {
    // RFC 8032 test vector 1 public key.
    const pk = new Uint8Array(32);
    pk.set([0xd7, 0x5a, 0x98, 0x01, 0x82, 0xb1, 0x0a, 0xb7, 0xd5, 0x4b, 0xfe, 0xd3, 0xc9, 0x64, 0x07, 0x3a,
      0x0e, 0xe1, 0x72, 0xf3, 0xda, 0xa6, 0x23, 0x25, 0xaf, 0x02, 0x1a, 0x68, 0xf7, 0x07, 0x51, 0x1a]);
    await subtle.importKey('raw', pk, { name: 'Ed25519' }, false, ['verify']);
    ed25519Support = true;
  } catch {
    ed25519Support = false;
  }
  return ed25519Support;
}

/**
 * Verifies one receipt against the bundle signer key.
 * Returns { valid, reason, expired } where reason names the first failed check.
 */
export async function verifyReceipt(receipt, trustedPublicKey, { now = Date.now(), subtle = globalThis.crypto?.subtle } = {}) {
  const fail = (reason) => ({ valid: false, reason, expired: false });
  if (!receipt || typeof receipt !== 'object') return fail('missing_receipt');
  if (receipt.schema_version !== RECEIPT_SCHEMA) return fail('unsupported_schema');
  if (receipt.algorithm !== 'Ed25519' || receipt.canonicalization !== 'RFC8785-JCS') return fail('unsupported_algorithm');
  if (!receipt.payload || typeof receipt.payload !== 'object') return fail('missing_payload');
  if (receipt.payload.issued_at !== receipt.issued_at) return fail('issued_at_mismatch');
  if (!trustedPublicKey || receipt.public_key !== trustedPublicKey) return fail('signer_key_mismatch');
  if (!subtle) return fail('webcrypto_unavailable');

  const canonical = new TextEncoder().encode(canonicalizeJCS(receipt.payload));
  const digest = toHex(await subtle.digest('SHA-256', canonical));
  if (digest !== receipt.payload_sha256) return fail('payload_sha256_mismatch');
  if (receipt.receipt_id !== `rcpt_${digest.slice(0, 20)}`) return fail('receipt_id_mismatch');

  const pub = b64ToBytes(receipt.public_key);
  const sig = b64ToBytes(receipt.signature);
  if (!pub || pub.length !== 32) return fail('invalid_public_key');
  if (!sig || sig.length !== 64) return fail('invalid_signature_encoding');
  if (!(await supportsEd25519(subtle))) return fail('ed25519_unsupported');
  let ok = false;
  try {
    const key = await subtle.importKey('raw', pub, { name: 'Ed25519' }, false, ['verify']);
    ok = await subtle.verify({ name: 'Ed25519' }, key, sig, canonical);
  } catch {
    return fail('signature_check_error');
  }
  if (!ok) return fail('signature_invalid');
  const exp = receipt.payload.expires_at;
  return { valid: true, reason: '', expired: !(typeof exp === 'number' && exp > now) };
}

// ---------------------------------------------------------------------------
// Presentation helpers (pure, shared by /verify/ and /models/<slug>/)
// ---------------------------------------------------------------------------

const passFail = (b) => (b ? 'PASS' : 'FAIL');

/** Check chips for one receipt payload, in display order. */
export function receiptChips(payload) {
  const c = payload?.checks || {};
  const chips = [
    { label: 'KBF', value: String(c.kbf_verdict || 'UNKNOWN'), ok: c.kbf_passed === true },
    { label: 'Prompt Bloat', value: passFail(c.prompt_bloat_passed), ok: c.prompt_bloat_passed === true },
    { label: 'Stream Integrity', value: passFail(c.stream_integrity_passed), ok: c.stream_integrity_passed === true },
    { label: 'Tool Calls', value: passFail(c.tool_call_integrity_passed), ok: c.tool_call_integrity_passed === true },
    { label: 'Billing', value: passFail(c.completion_billing_passed), ok: c.completion_billing_passed === true },
  ];
  if (payload?.pool_label) chips.push({ label: 'Pool', value: payload.pool_label, ok: null });
  return chips;
}

export function formatUtc(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return 'unknown';
  return `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

const STATUS_TEXT = {
  VERIFIED: 'KBF Verified',
  DEGRADED: 'Partly verified',
  QUARANTINED: 'Check failed',
  UNVERIFIED: 'Not yet verified',
};

/**
 * Status for one service row, read from its newest receipt that `genuine`
 * accepts (signature checked against a pinned key). The unsigned `status`
 * field can only lower the result, never raise it.
 * Returns { label, tone, checkedAt, expiresAt, latest, state } where state is
 * verified | degraded | quarantined | expired | unverified.
 */
export function serviceSummary(svc, { now = Date.now(), genuine = () => false } = {}) {
  const none = { label: 'No receipt', tone: 'muted', checkedAt: null, expiresAt: null, latest: null, state: 'unverified' };
  if (!svc) return none;
  const latest = [...(svc.receipts || [])].filter((r) => r?.payload?.service_slug === svc.service_slug && genuine(r)).sort((a, b) => (b.issued_at || 0) - (a.issued_at || 0))[0] || null;
  if (!latest) {
    return { ...none, label: svc.status === 'QUARANTINED' ? STATUS_TEXT.QUARANTINED : 'No verified receipt', tone: svc.status === 'QUARANTINED' ? 'fail' : 'muted', state: svc.status === 'QUARANTINED' ? 'quarantined' : 'unverified' };
  }
  const p = latest.payload || {};
  const expired = !(typeof p.expires_at === 'number' && p.expires_at > now);
  const passed = p.verdict === 'PASS' && p.checks?.kbf_passed === true;
  let state;
  if (!passed) state = 'quarantined';
  else if (expired) state = 'expired';
  else if (svc.status === 'VERIFIED') state = 'verified';
  else if (svc.status === 'DEGRADED') state = 'degraded';
  else if (svc.status === 'QUARANTINED') state = 'quarantined';
  else state = 'unverified';
  const view = {
    verified: ['KBF Verified', 'pass'],
    degraded: [STATUS_TEXT.DEGRADED, 'warn'],
    quarantined: [STATUS_TEXT.QUARANTINED, 'fail'],
    expired: ['Receipt expired', 'warn'],
    unverified: [STATUS_TEXT.UNVERIFIED, 'muted'],
  }[state];
  return { label: view[0], tone: view[1], checkedAt: latest.issued_at ?? null, expiresAt: p.expires_at ?? null, latest, state };
}

/**
 * Checks every receipt object in a bundle once. Results are keyed by object
 * identity, never by receipt_id, so one receipt can't lend its result to another.
 * `genuine(r)` is true only for a valid signature by a pinned signer.
 */
export async function checkBundle(bundle, { now = Date.now(), trusted = TRUSTED_SIGNERS, subtle = globalThis.crypto?.subtle } = {}) {
  const pinned = await isPinnedSigner(bundle?.signer, { trusted, subtle });
  const signerKey = bundle?.signer?.public_key || '';
  const results = new WeakMap();
  const objs = new Set([...(bundle?.receipts || []), ...(bundle?.services || []).flatMap((s) => s.receipts || [])]);
  await Promise.all([...objs].map(async (r) => {
    results.set(r, await verifyReceipt(r, signerKey, { now, subtle }));
  }));
  return {
    pinned,
    count: objs.size,
    validCount: [...objs].filter((r) => results.get(r)?.valid).length,
    allExpired: objs.size > 0 && [...objs].every((r) => results.get(r)?.expired),
    result: (r) => results.get(r) || null,
    genuine: (r) => pinned && results.get(r)?.valid === true,
  };
}
