/**
 * Minimal strict DER, X.509 and CRL reader for the Hop-2 verifier (Intel
 * collateral, the PCK SGX extension, NVIDIA NRAS chains). The Intel quote
 * itself is verified by src/tdx-dcap.mjs (Go-parity contract).
 */

export class X509Error extends Error {
  constructor(message) {
    super(message);
    this.name = 'X509Error';
  }
}
const bad = (msg) => {
  throw new X509Error(msg);
};

export const toHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');

/** Strict lowercase hex of an exact byte length (or any even length when n is undefined). */
export function fromLowerHex(s, n) {
  if (typeof s !== 'string' || s.length % 2 !== 0 || !/^[0-9a-f]*$/.test(s)) return null;
  if (n !== undefined && s.length !== n * 2) return null;
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function equalBytes(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

export function concatBytes(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

/** Canonical padded standard base64 (as Foundation's Data(base64Encoded:) without options). */
export function strictBase64(s) {
  if (typeof s !== 'string' || s.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(s)) return null;
  let bin;
  try {
    bin = globalThis.atob(s);
  } catch {
    return null;
  }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** base64url without padding (JWS); returns null on any other character. */
export function base64UrlDecode(s) {
  if (typeof s !== 'string' || !/^[A-Za-z0-9_-]*$/.test(s) || s.length % 4 === 1) return null;
  const std = s.replace(/-/g, '+').replace(/_/g, '/');
  return strictBase64(std + '='.repeat((4 - (std.length % 4)) % 4));
}

// ---- DER ----

/** One DER element at buf[off]: { tag, raw, content, end }. Definite, minimal lengths only. */
function derAt(buf, off) {
  if (off + 2 > buf.length) bad('truncated DER');
  const tag = buf[off];
  if ((tag & 0x1f) === 0x1f) bad('high-tag-number DER form is not supported');
  let len = buf[off + 1];
  let p = off + 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n < 1 || n > 4 || p + n > buf.length) bad('bad DER length');
    if (buf[p] === 0) bad('non-minimal DER length');
    len = 0;
    for (let i = 0; i < n; i++) len = len * 256 + buf[p++];
    if (len < 0x80) bad('non-minimal DER length');
  }
  if (len > buf.length - p) bad('DER length exceeds input');
  return { tag, raw: buf.subarray(off, p + len), content: buf.subarray(p, p + len), end: p + len };
}

export function derParse(buf) {
  const e = derAt(buf, 0);
  if (e.end !== buf.length) bad('trailing bytes after DER value');
  return e;
}

export function derChildren(e) {
  if (!(e.tag & 0x20)) bad('not a constructed DER value');
  const out = [];
  let off = 0;
  while (off < e.content.length) {
    const c = derAt(e.content, off);
    out.push(c);
    off = c.end;
  }
  return out;
}

/** INTEGER as unsigned big-endian bytes without leading zeros. */
export function derUnsigned(e) {
  if (e.tag !== 0x02 || e.content.length === 0) bad('expected INTEGER');
  let s = 0;
  while (s < e.content.length - 1 && e.content[s] === 0) s++;
  return e.content.subarray(s);
}

export function derInt(e) {
  const b = derUnsigned(e);
  if (b.length > 4) bad('INTEGER too large');
  let v = 0;
  for (const x of b) v = v * 256 + x;
  return v;
}

function derOctets(e) {
  if (e.tag !== 0x04) bad('expected OCTET STRING');
  return e.content;
}

function derBits(e) {
  if (e.tag !== 0x03 || e.content.length === 0 || e.content[0] !== 0) bad('expected BIT STRING');
  return e.content.subarray(1);
}

function derTime(e) {
  const s = String.fromCharCode(...e.content);
  let year;
  let t;
  if (e.tag === 0x17 && /^[0-9]{12}Z$/.test(s)) {
    year = Number(s.slice(0, 2));
    year += year >= 50 ? 1900 : 2000;
    t = s.slice(2);
  } else if (e.tag === 0x18 && /^[0-9]{14}Z$/.test(s)) {
    year = Number(s.slice(0, 4));
    t = s.slice(4);
  } else {
    bad('expected a time');
  }
  const [mon, day, hh, mm, ss] = [0, 2, 4, 6, 8].map((i) => Number(t.slice(i, i + 2)));
  if (mon < 1 || mon > 12 || day < 1 || day > 31 || hh > 23 || mm > 59 || ss > 59) bad('time out of range');
  const d = new Date(Date.UTC(2000, 0, 1, hh, mm, ss));
  d.setUTCFullYear(year, mon - 1, day);
  if (d.getUTCDate() !== day) bad('time out of range');
  return d.getTime();
}

const OID_HEX = Object.freeze({
  ecdsaWithSHA256: '2a8648ce3d040302',
  ecdsaWithSHA384: '2a8648ce3d040303',
  basicConstraints: '551d13',
  keyUsage: '551d0f',
  commonName: '550403',
  sgxExtensions: '2a864886f84d010d01',
  ecPublicKey: '2a8648ce3d0201',
  prime256v1: '2a8648ce3d030107',
  secp384r1: '2b81040022',
  rsaEncryption: '2a864886f70d010101',
  sha256WithRSA: '2a864886f70d01010b',
  sha384WithRSA: '2a864886f70d01010c',
  sha512WithRSA: '2a864886f70d01010d',
});
export const OID = OID_HEX;
const KNOWN_CRITICAL = new Set([OID_HEX.basicConstraints, OID_HEX.keyUsage]);

export const KEY_USAGE = Object.freeze({ digitalSignature: 0, keyCertSign: 5, cRLSign: 6 });

function sigAlgOf(e) {
  if (e.tag !== 0x30) bad('bad signature algorithm');
  const parts = derChildren(e);
  if (parts.length < 1 || parts[0].tag !== 0x06) bad('bad signature algorithm');
  return toHex(parts[0].content);
}

function commonNameOf(nameEl) {
  let cn = '';
  for (const rdn of derChildren(nameEl)) {
    for (const atv of derChildren(rdn)) {
      const kv = derChildren(atv);
      if (kv.length === 2 && kv[0].tag === 0x06 && toHex(kv[0].content) === OID_HEX.commonName) {
        cn = new TextDecoder().decode(kv[1].content);
      }
    }
  }
  return cn;
}

/** Parses an X.509 certificate (DER). */
export function parseCertificate(der) {
  const root = derParse(der);
  if (root.tag !== 0x30) bad('not a certificate');
  const top = derChildren(root);
  if (top.length !== 3 || top[0].tag !== 0x30 || top[1].tag !== 0x30 || top[2].tag !== 0x03) bad('not a certificate');
  let fields = derChildren(top[0]);
  let version = 1;
  if (fields[0]?.tag === 0xa0) {
    const v = derChildren(fields[0]);
    if (v.length !== 1 || v[0].tag !== 0x02) bad('bad certificate version');
    const n = derInt(v[0]);
    if (n > 2) bad('bad certificate version');
    version = n + 1;
    fields = fields.slice(1);
  }
  if (fields.length < 6) bad('certificate is missing fields');
  if (fields[0].tag !== 0x02 || [1, 2, 3, 4, 5].some((i) => fields[i].tag !== 0x30)) bad('certificate field has the wrong type');
  if (!equalBytes(fields[1].raw, top[1].raw)) bad('certificate signature algorithms differ');
  const validity = derChildren(fields[3]);
  if (validity.length !== 2) bad('bad validity');
  const spki = derChildren(fields[5]);
  if (spki.length !== 2 || spki[0].tag !== 0x30) bad('bad public key info');
  const cert = {
    der,
    tbs: top[0].raw,
    serial: toHex(derUnsigned(fields[0])),
    issuer: fields[2].raw,
    subject: fields[4].raw,
    subjectCN: commonNameOf(fields[4]),
    notBefore: derTime(validity[0]),
    notAfter: derTime(validity[1]),
    publicKey: derBits(spki[1]),
    spki: fields[5].raw,
    ...(() => {
      const alg = derChildren(spki[0]);
      if (!alg[0] || alg[0].tag !== 0x06) bad('bad public key algorithm');
      // keyCurve: the namedCurve OID for EC keys, '' otherwise.
      return { keyAlgorithm: toHex(alg[0].content), keyCurve: alg[1]?.tag === 0x06 ? toHex(alg[1].content) : '' };
    })(),
    signatureAlgorithm: sigAlgOf(top[1]),
    signature: derBits(top[2]),
    version,
    isCA: false,
    pathLen: null, // basicConstraints pathLenConstraint, null when absent
    keyUsage: null,
    extensions: new Map(),
  };
  for (const field of fields.slice(6)) {
    if (![0x81, 0x82, 0xa3].includes(field.tag)) bad('unexpected certificate field');
    // Unique IDs need v2 or v3, extensions v3 (RFC 5280 4.1).
    if (version === 1 || (field.tag === 0xa3 && version !== 3)) bad('field not allowed in this certificate version');
    if (field.tag !== 0xa3) continue;
    const wrapped = derChildren(field);
    if (wrapped.length !== 1 || wrapped[0].tag !== 0x30) bad('bad certificate extensions');
    for (const ext of derChildren(wrapped[0])) {
      if (ext.tag !== 0x30) bad('bad certificate extension');
      const parts = derChildren(ext);
      if (parts.length < 2 || parts.length > 3 || parts[0].tag !== 0x06) bad('bad certificate extension');
      let critical = false;
      if (parts.length === 3) {
        if (parts[1].tag !== 0x01 || parts[1].content.length !== 1) bad('bad critical flag');
        critical = parts[1].content[0] === 0xff;
      }
      const id = toHex(parts[0].content);
      const value = derOctets(parts[parts.length - 1]);
      if (cert.extensions.has(id)) bad('duplicate certificate extension');
      if (critical && !KNOWN_CRITICAL.has(id)) bad('unknown critical certificate extension');
      cert.extensions.set(id, value);
      if (id === OID_HEX.basicConstraints) {
        const bc = derParse(value);
        if (bc.tag !== 0x30) bad('bad basic constraints');
        const items = derChildren(bc);
        let i = 0;
        if (items[i]?.tag === 0x01) {
          if (items[i].content.length !== 1) bad('bad basic constraints');
          cert.isCA = items[i].content[0] === 0xff;
          i++;
        }
        if (items[i]?.tag === 0x02) {
          if (!cert.isCA) bad('pathLenConstraint on a non-CA certificate');
          cert.pathLen = derInt(items[i]);
          i++;
        }
        if (i !== items.length) bad('bad basic constraints');
      } else if (id === OID_HEX.keyUsage) {
        const ku = derParse(value);
        if (ku.tag !== 0x03 || ku.content.length < 2 || ku.content.length > 3 || ku.content[0] >= 8) bad('bad key usage');
        let bits = 0;
        const octets = ku.content.subarray(1);
        for (let bit = 0; bit < octets.length * 8; bit++) {
          if (octets[bit >> 3] & (0x80 >> (bit % 8))) bits |= 1 << bit;
        }
        cert.keyUsage = bits;
      }
    }
  }
  return cert;
}

/** KeyUsage absent, or it sets `bit`. */
export function allows(cert, bit) {
  return cert.keyUsage === null || (cert.keyUsage & (1 << bit)) !== 0;
}

export function isValidAt(cert, nowMs) {
  return Number.isFinite(nowMs) && cert.notBefore <= nowMs && nowMs <= cert.notAfter;
}

/** Parses an X.509 CRL (DER): issuer, validity window and revoked serials (lowercase hex). */
export function parseCRL(der) {
  const root = derParse(der);
  if (root.tag !== 0x30) bad('not a CRL');
  const top = derChildren(root);
  if (top.length !== 3 || top[0].tag !== 0x30 || top[1].tag !== 0x30 || top[2].tag !== 0x03) bad('not a CRL');
  let fields = derChildren(top[0]);
  if (fields[0]?.tag === 0x02) fields = fields.slice(1);
  if (fields.length < 4) bad('CRL is missing fields');
  if (fields[0].tag !== 0x30 || fields[1].tag !== 0x30) bad('CRL field has the wrong type');
  if (!equalBytes(fields[0].raw, top[1].raw)) bad('CRL signature algorithms differ');
  if (fields[3].tag !== 0x17 && fields[3].tag !== 0x18) bad('CRL has no nextUpdate');
  const revoked = new Set();
  for (const field of fields.slice(4)) {
    if (field.tag === 0x30) {
      for (const entry of derChildren(field)) {
        if (entry.tag !== 0x30) bad('bad CRL entry');
        const parts = derChildren(entry);
        if (parts.length < 2 || parts.length > 3) bad('bad CRL entry');
        if (parts.length === 3) refuseCriticalExtensions(parts[2]);
        revoked.add(toHex(derUnsigned(parts[0])));
      }
    } else if (field.tag === 0xa0) {
      const wrapped = derChildren(field);
      if (wrapped.length !== 1) bad('bad CRL extensions');
      refuseCriticalExtensions(wrapped[0]);
    } else {
      bad('unexpected CRL field');
    }
  }
  return {
    tbs: top[0].raw,
    issuer: fields[1].raw,
    thisUpdate: derTime(fields[2]),
    nextUpdate: derTime(fields[3]),
    revokedSerials: revoked,
    signatureAlgorithm: sigAlgOf(top[1]),
    signature: derBits(top[2]),
  };
}

/** No CRL or CRL-entry extension is enforced here, so a critical one is refused (RFC 5280 5.2, 5.3). */
function refuseCriticalExtensions(list) {
  if (list.tag !== 0x30) bad('bad CRL extensions');
  for (const ext of derChildren(list)) {
    if (ext.tag !== 0x30) bad('bad CRL extension');
    const parts = derChildren(ext);
    if (parts.length < 2 || parts.length > 3 || parts[0].tag !== 0x06 || parts[parts.length - 1].tag !== 0x04) bad('bad CRL extension');
    if (parts.length === 3) {
      if (parts[1].tag !== 0x01 || parts[1].content.length !== 1) bad('bad critical flag');
      if (parts[1].content[0] !== 0x00) bad('unknown critical CRL extension');
    }
  }
}

export const CLOCK_SKEW_MS = 60 * 1000;

export function crlIsCurrent(crl, nowMs, skewMs = CLOCK_SKEW_MS) {
  return Number.isFinite(nowMs) && crl.thisUpdate <= nowMs + skewMs && nowMs <= crl.nextUpdate + skewMs;
}

// ---- ECDSA ----

const CURVES = { 65: ['P-256', 32], 97: ['P-384', 48] };
const CURVE_OIDS = { 65: OID_HEX.prime256v1, 97: OID_HEX.secp384r1 };

/** DER ECDSA-Sig-Value to raw r || s of `size` bytes each. */
function ecdsaDerToRaw(sig, size) {
  const seq = derParse(sig);
  const parts = derChildren(seq);
  if (seq.tag !== 0x30 || parts.length !== 2) bad('malformed ECDSA signature');
  const out = new Uint8Array(size * 2);
  parts.forEach((p, i) => {
    const v = derUnsigned(p);
    if (v.length > size) bad('malformed ECDSA signature');
    out.set(v, i * size + size - v.length);
  });
  return out;
}

/** Imports an uncompressed EC point (P-256 or P-384) for ECDSA verify; null if invalid. */
export async function importECPoint(point) {
  const curve = CURVES[point?.length];
  if (!curve || point[0] !== 0x04) return null;
  try {
    return { key: await globalThis.crypto.subtle.importKey('raw', point, { name: 'ECDSA', namedCurve: curve[0] }, false, ['verify']), size: curve[1] };
  } catch {
    return null;
  }
}

/** Verifies a DER ECDSA signature over `message` with an X9.63 point and an X.509 ecdsa-with-SHA* OID. */
export async function verifyECDSA(point, signatureDER, message, algorithmOID) {
  const hash = algorithmOID === OID_HEX.ecdsaWithSHA256 ? 'SHA-256' : algorithmOID === OID_HEX.ecdsaWithSHA384 ? 'SHA-384' : '';
  if (!hash) return false;
  const k = await importECPoint(point);
  if (!k) return false;
  let raw;
  try {
    raw = ecdsaDerToRaw(signatureDER, k.size);
  } catch {
    return false;
  }
  try {
    return await globalThis.crypto.subtle.verify({ name: 'ECDSA', hash }, k.key, raw, message);
  } catch {
    return false;
  }
}

const RSA_HASHES = Object.freeze({
  [OID_HEX.sha256WithRSA]: 'SHA-256',
  [OID_HEX.sha384WithRSA]: 'SHA-384',
  [OID_HEX.sha512WithRSA]: 'SHA-512',
});
const MIN_RSA_SPKI_BYTES = 290; // a 2048-bit RSA SubjectPublicKeyInfo is 294 bytes

/**
 * Verifies a signature made by `issuer`'s key: ECDSA (P-256 / P-384) or RSA
 * PKCS#1 v1.5 of at least 2048 bits (NVIDIA's NRAS intermediate signs its
 * leaf certificates with RSA).
 */
export async function verifyWithCertKey(issuer, signature, message, algorithmOID) {
  const rsaHash = RSA_HASHES[algorithmOID];
  if (!rsaHash) {
    // ECDSA: the issuer key must be an EC key whose named curve matches its point size.
    if (issuer.keyAlgorithm !== OID_HEX.ecPublicKey || issuer.keyCurve !== CURVE_OIDS[issuer.publicKey?.length]) return false;
    return verifyECDSA(issuer.publicKey, signature, message, algorithmOID);
  }
  if (issuer.keyAlgorithm !== OID_HEX.rsaEncryption || issuer.spki.length < MIN_RSA_SPKI_BYTES) return false;
  try {
    const key = await globalThis.crypto.subtle.importKey('spki', issuer.spki, { name: 'RSASSA-PKCS1-v1_5', hash: rsaHash }, false, ['verify']);
    return await globalThis.crypto.subtle.verify({ name: 'RSASSA-PKCS1-v1_5' }, key, signature, message);
  } catch {
    return false;
  }
}

/** `ca` may have `below` CA certificates under it before the end-entity (RFC 5280 pathLenConstraint). */
export function pathLenAllows(ca, below) {
  return ca.pathLen === null || below <= ca.pathLen;
}

/** `cert` names `issuer` as its issuer, `issuer` may sign certificates, and the signature verifies. */
export async function isSignedBy(cert, issuer) {
  return equalBytes(cert.issuer, issuer.subject) && allows(issuer, KEY_USAGE.keyCertSign)
    && verifyWithCertKey(issuer, cert.signature, cert.tbs, cert.signatureAlgorithm);
}

/** CRL signed by `issuer` (names match, cRLSign allowed) and current at nowMs. */
export async function crlIsValid(crl, issuer, nowMs) {
  return equalBytes(crl.issuer, issuer.subject) && allows(issuer, KEY_USAGE.cRLSign)
    && crlIsCurrent(crl, nowMs)
    && verifyWithCertKey(issuer, crl.signature, crl.tbs, crl.signatureAlgorithm);
}

// ---- PEM ----

/** PEM blocks with `label` (whitespace inside a block ignored), each strictly base64. */
export function parsePEM(text, label = 'CERTIFICATE') {
  const begin = `-----BEGIN ${label}-----`;
  const end = `-----END ${label}-----`;
  const out = [];
  let from = 0;
  for (;;) {
    const b = text.indexOf(begin, from);
    if (b === -1) break;
    const e = text.indexOf(end, b + begin.length);
    if (e === -1) bad('unterminated PEM block');
    const der = strictBase64(text.slice(b + begin.length, e).replace(/\s+/g, ''));
    if (!der || der.length === 0) bad('invalid base64 in PEM block');
    out.push(der);
    from = e + end.length;
  }
  return out;
}

/** DER bytes, or the first PEM block with `label` when the bytes are PEM text. */
export function derFromPEMOrDER(bytes, label) {
  const head = String.fromCharCode(...bytes.subarray(0, Math.min(bytes.length, 4096)));
  if (!head.includes(`-----BEGIN ${label}-----`)) return bytes;
  const blocks = parsePEM(new TextDecoder().decode(bytes), label);
  if (blocks.length === 0) bad('no PEM block');
  return blocks[0];
}

// ---- Intel SGX PCK extension ----

/**
 * The SGX extension of a PCK certificate: FMSPC (6 bytes), PCE-ID (2 bytes),
 * CPUSVN components 1-16 and PCESVN, as lowercase hex / numbers.
 */
export function parseSGXExtension(cert) {
  const value = cert.extensions.get(OID_HEX.sgxExtensions);
  if (!value) bad('no SGX extension');
  const base = OID_HEX.sgxExtensions;
  let fmspc = null;
  let pceID = null;
  let pceSVN = null;
  const cpuSVN = new Array(16).fill(-1);
  for (const entry of derChildren(derParse(value))) {
    const parts = derChildren(entry);
    if (parts.length !== 2 || parts[0].tag !== 0x06) bad('bad SGX extension entry');
    const oid = toHex(parts[0].content);
    if (oid.length !== base.length + 2 || !oid.startsWith(base)) continue;
    const arc = parseInt(oid.slice(base.length), 16);
    if (arc === 2) {
      for (const component of derChildren(parts[1])) {
        const pair = derChildren(component);
        const cid = pair[0] && pair[0].tag === 0x06 ? toHex(pair[0].content) : '';
        if (pair.length !== 2 || cid.length !== base.length + 4 || !cid.startsWith(`${base}02`)) bad('bad SGX TCB entry');
        const index = parseInt(cid.slice(-2), 16);
        if (index >= 1 && index <= 16) cpuSVN[index - 1] = derInt(pair[1]);
        else if (index === 17) pceSVN = derInt(pair[1]);
      }
    } else if (arc === 3) {
      pceID = derOctets(parts[1]);
    } else if (arc === 4) {
      fmspc = derOctets(parts[1]);
    }
  }
  if (!fmspc || fmspc.length !== 6 || !pceID || pceID.length !== 2 || pceSVN === null || cpuSVN.some((v) => v < 0)) {
    bad('SGX extension is missing FMSPC, PCE-ID or TCB');
  }
  return { fmspc: toHex(fmspc), pceID: toHex(pceID), cpuSVN, pceSVN };
}
