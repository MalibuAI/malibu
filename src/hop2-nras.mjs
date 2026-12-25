/**
 * NVIDIA Remote Attestation Service (NRAS) EAT ES384 JWT verifier for the
 * browser (Web Crypto), with the same rules as the Malibu app.
 *
 * Verifies:
 * - the ES384 JWS signature with the P-384 leaf key of the JWKS `x5c` chain;
 * - the `x5c` chain: 2 to 4 distinct certificates, every link signed by the
 *   next (each issuer a CA), every certificate current, and the topmost one
 *   a CA signed by the pinned NVIDIA Attestation Service root key (a root
 *   certificate sent along must verify its own signature under that key);
 * - NVIDIA's root CRL (signed by the pinned key, current): the certificate
 *   the root issued must not be on it. Lower intermediates and the leaf are
 *   not checked against a CRL (NVIDIA rotates JWKS keys and tokens are short-lived);
 * - `iss`, `exp` / `nbf`, `iat` (required, at most 30 minutes old), `eat_nonce`;
 * - the overall token's `x-nvidia-overall-att-result` and the SHA-256
 *   `submods` digests of each per-GPU token;
 * - per-GPU claims: every `x-nvidia-gpu-*` boolean true (at least one),
 *   `measres` "success", `dbgstat` "disabled", `secboot` true, non-empty
 *   `hwmodel`, and no attestation warning.
 */
import {
  parseCertificate,
  parseCRL,
  derFromPEMOrDER,
  verifyECDSA,
  isSignedBy,
  isValidAt,
  crlIsCurrent,
  equalBytes,
  fromLowerHex,
  strictBase64,
  base64UrlDecode,
  toHex,
  OID,
  CLOCK_SKEW_MS,
} from './hop2-x509.mjs';

export const NRAS_ISSUER = 'https://nras.attestation.nvidia.com';
/** Oldest `iat` accepted: the evidence bundle's maximum lifetime. */
export const NRAS_MAX_TOKEN_AGE_MS = 30 * 60 * 1000;

/**
 * X9.63 public key of the NRAS root "C=US, O=NVIDIA Corporation, CN=NVIDIA
 * Attestation Service CA 001" (P-384). NVIDIA publishes the root's CRL but
 * not its certificate; this key verifies both the CRL and the intermediate
 * the root issues. Same value as Hop2NRAS.pinnedRootKeys in the Malibu app.
 */
export const NVIDIA_NRAS_ROOT_KEYS_HEX = Object.freeze([
  '0490cf59e1e396121e06d242d67df71d18fa2fa5e0790aeec100e3c666696dc1a08e329dd4abd81efe3bcd332690ee079ebb4ea6c9658912901a5857486e2babf8a09dcaf23086fa3ea64c40705bf3715090a8fb7cd04183ef76bf4757d6b4dfd9',
]);

export class NRASError extends Error {
  constructor(message) {
    super(message);
    this.name = 'NRASError';
  }
}
const fail = (msg) => {
  throw new NRASError(msg);
};

const SUBMOD_DIGEST_ALGORITHMS = new Set(['SHA256', 'SHA-256']);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Parses an NRAS JWKS document into Map(kid -> [DER...]); keys without a kid or x5c are skipped. */
export function parseJWKS(bytes) {
  let doc;
  try {
    doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    fail('malformed NRAS JWKS JSON');
  }
  if (!isObj(doc) || !Array.isArray(doc.keys)) fail('malformed NRAS JWKS JSON');
  const out = new Map();
  for (const key of doc.keys) {
    if (!isObj(key) || typeof key.kid !== 'string' || !key.kid || !Array.isArray(key.x5c) || key.x5c.length === 0) continue;
    const chain = key.x5c.map((b) => (typeof b === 'string' ? strictBase64(b) : null));
    if (chain.every((d) => d && d.length > 0)) out.set(key.kid, chain);
  }
  return out;
}

const rootPoints = (hexes) => hexes.map((h) => fromLowerHex(h));

/** The P-384 root key signed this message (ECDSA SHA-384 or SHA-256). */
async function rootVerifies(rootKeys, signature, message, alg) {
  if (alg !== OID.ecdsaWithSHA384 && alg !== OID.ecdsaWithSHA256) return false;
  for (const k of rootKeys) {
    if (k.length === 97 && (await verifyECDSA(k, signature, message, alg))) return true;
  }
  return false;
}

/** NVIDIA's NRAS root CRL (PEM or DER), signed by a pinned root key and current at nowMs. */
export async function verifyNRASRootCRL(bytes, nowMs, rootKeysHex = NVIDIA_NRAS_ROOT_KEYS_HEX) {
  let crl;
  try {
    crl = parseCRL(derFromPEMOrDER(bytes, 'X509 CRL'));
  } catch {
    fail('NVIDIA root CRL is malformed');
  }
  if (!(await rootVerifies(rootPoints(rootKeysHex), crl.signature, crl.tbs, crl.signatureAlgorithm))) {
    fail('NVIDIA root CRL is not signed by the pinned NVIDIA root');
  }
  if (!crlIsCurrent(crl, nowMs)) fail('NVIDIA root CRL is expired or not yet valid');
  return crl;
}

/**
 * Verifies `chain` = [leaf, intermediates..., optional root] to the pinned
 * root key and returns the leaf's P-384 point. `rootCRL` must come from
 * verifyNRASRootCRL.
 */
export async function verifyAnchoredP384Key(chain, nowMs, rootKeysHex, rootCRL) {
  if (!Array.isArray(chain) || chain.length < 2 || chain.length > 4) fail('JWKS x5c chain must hold 2 to 4 certificates');
  const seen = new Set(chain.map((d) => toHex(d)));
  if (seen.size !== chain.length) fail('JWKS x5c chain repeats a certificate');
  let certs;
  try {
    certs = chain.map((d) => parseCertificate(d));
  } catch {
    fail('malformed DER certificate in JWKS x5c');
  }
  const roots = rootPoints(rootKeysHex);
  const top = certs[certs.length - 1];
  if (!top.isCA || !isValidAt(top, nowMs) || !(await rootVerifies(roots, top.signature, top.tbs, top.signatureAlgorithm))) {
    fail('JWKS x5c chain does not end at the pinned NVIDIA root');
  }
  if (!rootCRL) fail('NVIDIA root CRL is required');
  const isRoot = equalBytes(top.issuer, top.subject) && roots.some((k) => equalBytes(k, top.publicKey));
  const issued = isRoot ? certs[certs.length - 2] : top;
  if (!equalBytes(rootCRL.issuer, issued.issuer)) fail('NVIDIA root CRL is for a different issuer');
  if (rootCRL.revokedSerials.has(issued.serial)) fail('NVIDIA revoked the NRAS intermediate certificate');
  for (let i = 0; i < certs.length - 1; i++) {
    const child = certs[i];
    const parent = certs[i + 1];
    if (!isValidAt(child, nowMs) || !parent.isCA || !(await isSignedBy(child, parent))) {
      fail('NRAS signing certificate does not chain to the pinned NVIDIA root');
    }
  }
  if (certs[0].publicKey.length !== 97 || certs[0].publicKey[0] !== 0x04) fail('NRAS signing certificate key is not a valid P-384 key');
  return certs[0].publicKey;
}

function decodeJSONSegment(seg) {
  const bytes = base64UrlDecode(seg);
  if (!bytes) return undefined;
  try {
    const v = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    return isObj(v) ? v : undefined;
  } catch {
    return undefined;
  }
}

/** Verifies one compact ES384 JWS against the JWKS and returns its payload object. */
export async function verifyES384JWT(token, jwks, nowMs, rootKeysHex, rootCRL) {
  const parts = typeof token === 'string' ? token.split('.') : [];
  if (parts.length !== 3) fail('JWT is not a compact 3-part JWS');
  const header = decodeJSONSegment(parts[0]);
  if (!header || header.alg !== 'ES384' || typeof header.kid !== 'string' || !header.kid) {
    fail('JWT header must specify alg=ES384 and a non-empty kid');
  }
  const sig = base64UrlDecode(parts[2]);
  if (!sig || sig.length !== 96) fail('JWT ES384 signature must be 96 bytes');
  const chain = jwks.get(header.kid);
  if (!chain) fail(`JWT signing key ${header.kid} not found in NRAS JWKS`);
  const point = await verifyAnchoredP384Key(chain, nowMs, rootKeysHex, rootCRL);
  let ok = false;
  try {
    const key = await globalThis.crypto.subtle.importKey('raw', point, { name: 'ECDSA', namedCurve: 'P-384' }, false, ['verify']);
    ok = await globalThis.crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-384' }, key, sig, new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  } catch {
    ok = false;
  }
  if (!ok) fail('JWT ES384 signature verification failed');
  const payload = decodeJSONSegment(parts[1]);
  if (!payload) fail('JWT payload is not valid JSON');
  return payload;
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

function checkCommonClaims(p, expectedNonceHex, nowMs) {
  if (p.iss !== NRAS_ISSUER) fail('unexpected NRAS issuer');
  if (!isNum(p.exp) || p.exp <= 0) fail('NRAS token missing exp');
  const exp = p.exp * 1000;
  if (nowMs > exp + CLOCK_SKEW_MS) fail('NRAS token is expired');
  if (isNum(p.nbf) && p.nbf > 0 && nowMs + CLOCK_SKEW_MS < p.nbf * 1000) fail('NRAS token is not yet valid');
  if (typeof p.eat_nonce !== 'string' || p.eat_nonce.toLowerCase() !== expectedNonceHex.toLowerCase()) {
    fail('NRAS eat_nonce does not match bound nonce');
  }
  if (!isNum(p.iat) || p.iat <= 0) fail('NRAS token missing iat');
  const iat = p.iat * 1000;
  if (iat > nowMs + CLOCK_SKEW_MS) fail('NRAS token was issued in the future');
  if (nowMs - iat > NRAS_MAX_TOKEN_AGE_MS + CLOCK_SKEW_MS) fail('NRAS token is too old');
  return { issuedAt: iat, expiresAt: exp };
}

function verifyGPUClaims(p, name) {
  let flags = 0;
  for (const [k, v] of Object.entries(p)) {
    if (!k.startsWith('x-nvidia-gpu-') || typeof v !== 'boolean') continue;
    flags++;
    if (!v) fail(`${name}: ${k} is false`);
  }
  if (flags === 0) fail(`${name}: missing x-nvidia-gpu-* verification claims`);
  if (p.measres !== 'success') fail(`${name}: measres is not success`);
  if (p.dbgstat !== 'disabled') fail(`${name}: debug status is not disabled`);
  if (p.secboot !== true) fail(`${name}: secure boot is not asserted`);
  if (typeof p.hwmodel !== 'string' || !p.hwmodel) fail(`${name}: hwmodel is missing`);
  if (Object.hasOwn(p, 'x-nvidia-attestation-warning') && p['x-nvidia-attestation-warning'] !== null) {
    fail(`${name}: attestation warning present`);
  }
  const str = (v) => (typeof v === 'string' ? v : '');
  return {
    name,
    hwModel: p.hwmodel,
    driver: str(p['x-nvidia-gpu-driver-version']),
    vbios: str(p['x-nvidia-gpu-vbios-version']),
    measres: p.measres,
    dbgstat: p.dbgstat,
    secboot: true,
    ueid: str(p.ueid),
  };
}

async function sha256Hex(text) {
  return toHex(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));
}

/**
 * Verifies the overall `nvidia-eat` JWT and every per-GPU `nvidia-eat-gpu`
 * JWT. Resolves to { issuedAt, expiresAt, gpus } (gpus sorted by name).
 */
export async function verifyNRAS({ overallToken, gpuTokens, expectedNonceHex, expectedGPUCount, jwks, nowMs, rootKeysHex = NVIDIA_NRAS_ROOT_KEYS_HEX, rootCRL }) {
  if (!Array.isArray(gpuTokens) || gpuTokens.length === 0) fail('no per-GPU NRAS tokens present');
  if (!Number.isInteger(expectedGPUCount) || expectedGPUCount <= 0 || gpuTokens.length !== expectedGPUCount) {
    fail(`GPU token count ${gpuTokens.length} does not match the bound gpu_count ${expectedGPUCount}`);
  }
  const overall = await verifyES384JWT(overallToken, jwks, nowMs, rootKeysHex, rootCRL);
  const common = checkCommonClaims(overall, expectedNonceHex, nowMs);
  if (overall['x-nvidia-overall-att-result'] !== true) fail('overall NVIDIA attestation result is not true');
  const submods = overall.submods;
  if (!isObj(submods) || Object.keys(submods).length === 0) fail('overall NRAS token missing submods');
  if (Object.keys(submods).length !== gpuTokens.length) fail('submods count does not match per-GPU token count');
  const digestToName = new Map();
  for (const [name, entry] of Object.entries(submods)) {
    const ok = Array.isArray(entry) && entry.length === 2 && entry[0] === 'DIGEST'
      && Array.isArray(entry[1]) && entry[1].length === 2 && entry[1].every((x) => typeof x === 'string')
      && SUBMOD_DIGEST_ALGORITHMS.has(entry[1][0].toUpperCase())
      && fromLowerHex(entry[1][1].toLowerCase(), 32) !== null;
    if (!ok) fail(`submod ${name} digest is malformed`);
    digestToName.set(entry[1][1].toLowerCase(), name);
  }
  const matched = new Set();
  const gpus = [];
  for (const token of gpuTokens) {
    const name = digestToName.get(await sha256Hex(token));
    if (name === undefined || matched.has(name)) fail('per-GPU token digest does not match overall submods');
    matched.add(name);
    const payload = await verifyES384JWT(token, jwks, nowMs, rootKeysHex, rootCRL);
    checkCommonClaims(payload, expectedNonceHex, nowMs);
    gpus.push(verifyGPUClaims(payload, name));
  }
  gpus.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return { issuedAt: common.issuedAt, expiresAt: common.expiresAt, gpus };
}
