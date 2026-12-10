/**
 * Intel DCAP ECDSA-P256 verification for Intel TDX v4/v5 quotes (Web Crypto,
 * zero dependencies; runs in browsers and Node >= 20).
 *
 * Verified, offline, from the quote and a pinned Intel SGX Root CA:
 *  1. The PCK certificate chain embedded in the quote (PCK leaf -> PCK
 *     Platform/Processor CA) verifies to the pinned Intel SGX Root CA, and
 *     every certificate is within its validity window.
 *  2. The Quoting Enclave (QE) report is signed by the PCK leaf key.
 *  3. QE report_data[0:32] == SHA256(attestation_key || qe_auth_data) and
 *     QE report_data[32:64] is zero.
 *  4. The quote header || TD report body is signed by the attestation key.
 *
 * Not verified: TCB level / FMSPC status, QE Identity, and PCK CRLs (they need
 * fresh Intel PCS collateral); reported as tcb_status "not_evaluated".
 * Mirrors verify/internal/tee/dcap.go in MalibuAI/malibu-core.
 */

// DER of the Intel SGX Root CA (certificates.trustedservices.intel.com).
const INTEL_SGX_ROOT_CA_DER_B64 = 'MIICjzCCAjSgAwIBAgIUImUM1lqdNInzg7SVUr9QGzknBqwwCgYIKoZIzj0EAwIwaDEaMBgGA1UEAwwRSW50ZWwgU0dYIFJvb3QgQ0ExGjAYBgNVBAoMEUludGVsIENvcnBvcmF0aW9uMRQwEgYDVQQHDAtTYW50YSBDbGFyYTELMAkGA1UECAwCQ0ExCzAJBgNVBAYTAlVTMB4XDTE4MDUyMTEwNDUxMFoXDTQ5MTIzMTIzNTk1OVowaDEaMBgGA1UEAwwRSW50ZWwgU0dYIFJvb3QgQ0ExGjAYBgNVBAoMEUludGVsIENvcnBvcmF0aW9uMRQwEgYDVQQHDAtTYW50YSBDbGFyYTELMAkGA1UECAwCQ0ExCzAJBgNVBAYTAlVTMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEC6nEwMDIYZOj/iPWsCzaEKi71OiOSLRFhWGjbnBVJfVnkY4u3IjkDYYL0MxO4mqsyYjlBalTVYxFP2sJBK5zlKOBuzCBuDAfBgNVHSMEGDAWgBQiZQzWWp00ifODtJVSv1AbOScGrDBSBgNVHR8ESzBJMEegRaBDhkFodHRwczovL2NlcnRpZmljYXRlcy50cnVzdGVkc2VydmljZXMuaW50ZWwuY29tL0ludGVsU0dYUm9vdENBLmRlcjAdBgNVHQ4EFgQUImUM1lqdNInzg7SVUr9QGzknBqwwDgYDVR0PAQH/BAQDAgEGMBIGA1UdEwEB/wQIMAYBAf8CAQEwCgYIKoZIzj0EAwIDSQAwRgIhAOW/5QkR+S9CiSDcNoowLuPRLsWGf/Yi7GSX94BgwTwgAiEA4J0lrHoMs+Xo5o/sX6O9QWxHRAvZUGOdRQ7cvqRXaqI=';
export const INTEL_SGX_ROOT_CA_SHA256 = '44a0196b2b99f889b8e149e95b807a350e7424964399e885a7cbb8ccfab674d3';
export const TCB_STATUS_NOT_EVALUATED = 'not_evaluated';

const HEADER_SIZE = 48;
const TEE_TYPE_TDX = 0x00000081;
const TD10_BODY_SIZE = 584;
const TD15_BODY_SIZE = 648;
const V5_DESCRIPTOR = 6;
const REPORT_DATA_OFFSET = 520;
const MRTD_OFFSET = 136;
const RTMR0_OFFSET = 328;
const MEASUREMENT_SIZE = 48;
const SIG_SIZE = 64;
const PUBKEY_SIZE = 64;
const QE_REPORT_SIZE = 384;
const QE_REPORT_DATA_OFFSET = 320;
const CERT_TYPE_QE_REPORT = 6;
const CERT_TYPE_PCK_CHAIN = 5;
const MAX_QUOTE_BYTES = 64 * 1024;
const MAX_CHAIN_BYTES = 32 * 1024;
const OID_ECDSA_SHA256 = '1.2.840.10045.4.3.2';
const OID_BASIC_CONSTRAINTS = '2.5.29.19';
export const MEASUREMENT_HEX_LENGTH = MEASUREMENT_SIZE * 2;

const subtle = () => globalThis.crypto.subtle;
const toHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

function equalBytes(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

function base64ToBytes(b64) {
  const bin = globalThis.atob(b64.replace(/\s+/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

class Reader {
  constructor(buf, off = 0) {
    this.buf = buf;
    this.off = off;
  }
  take(n, what) {
    if (!Number.isInteger(n) || n < 0 || this.off + n > this.buf.length) {
      throw new Error(`TDX quote truncated reading ${what}`);
    }
    const out = this.buf.subarray(this.off, this.off + n);
    this.off += n;
    return out;
  }
  u16(what) {
    return u16(this.take(2, what), 0);
  }
  u32(what) {
    const v = u32(this.take(4, what), 0);
    if (v > MAX_QUOTE_BYTES) throw new Error(`TDX quote ${what} length ${v} exceeds limit`);
    return v;
  }
}

/** Parses a raw TDX v4/v5 quote into its signed regions (throws on malformed input). */
export function parseTDXQuote(raw) {
  if (!(raw instanceof Uint8Array)) throw new Error('TDX quote must be bytes');
  if (raw.length > MAX_QUOTE_BYTES) throw new Error('TDX quote exceeds size limit');
  if (raw.length < HEADER_SIZE) throw new Error('TDX quote shorter than 48-byte header');
  const version = u16(raw, 0);
  if (u16(raw, 2) !== 2) throw new Error(`unsupported attestation key type ${u16(raw, 2)} (want ECDSA-256-with-P-256 = 2)`);
  const teeType = u32(raw, 4);
  if (teeType !== TEE_TYPE_TDX) {
    throw new Error(`unexpected quote tee_type 0x${teeType.toString(16).padStart(8, '0')} (want TDX 0x00000081)`);
  }
  const r = new Reader(raw, HEADER_SIZE);
  let body;
  if (version === 4) {
    body = r.take(TD10_BODY_SIZE, 'TD report body');
  } else if (version === 5) {
    const bodyType = r.u16('v5 body_type');
    const bodySize = r.u32('v5 body_size');
    if (!((bodyType === 2 && bodySize === TD10_BODY_SIZE) || (bodyType === 3 && bodySize === TD15_BODY_SIZE))) {
      throw new Error(`unsupported TDX v5 body_type ${bodyType} / body_size ${bodySize}`);
    }
    body = r.take(bodySize, 'TD report body');
  } else {
    throw new Error(`unsupported TDX quote version ${version}`);
  }
  const signedData = raw.subarray(0, r.off);
  const sigData = r.take(r.u32('signature data length'), 'signature data');
  for (let i = r.off; i < raw.length; i++) {
    if (raw[i] !== 0) throw new Error(`TDX quote has ${raw.length - r.off} non-padding trailing bytes after signature data`);
  }

  const s = new Reader(sigData);
  const quoteSig = s.take(SIG_SIZE, 'quote signature');
  const attestKey = s.take(PUBKEY_SIZE, 'attestation key');
  if (s.u16('certification data type') !== CERT_TYPE_QE_REPORT) {
    throw new Error('unsupported certification data type (want QE report = 6)');
  }
  const certData = s.take(s.u32('certification data size'), 'certification data');
  if (s.off !== sigData.length) throw new Error('TDX quote signature data has trailing bytes');

  const c = new Reader(certData);
  const qeReport = c.take(QE_REPORT_SIZE, 'QE report');
  const qeReportSig = c.take(SIG_SIZE, 'QE report signature');
  const qeAuthData = c.take(c.u16('QE auth data length'), 'QE auth data');
  if (c.u16('PCK certification data type') !== CERT_TYPE_PCK_CHAIN) {
    throw new Error('unsupported PCK certification data type (want PCK cert chain = 5)');
  }
  const chainSize = c.u32('PCK certification data size');
  if (chainSize > MAX_CHAIN_BYTES) throw new Error('PCK certificate chain exceeds size limit');
  const pckChainPEM = c.take(chainSize, 'PCK certificate chain');
  if (c.off !== certData.length) throw new Error('QE certification data has trailing bytes');

  const reg = (off) => toHex(body.subarray(off, off + MEASUREMENT_SIZE));
  return {
    version,
    signedData,
    quoteSig,
    attestKey,
    qeReport,
    qeReportSig,
    qeAuthData,
    pckChainPEM,
    reportData: body.slice(REPORT_DATA_OFFSET, REPORT_DATA_OFFSET + 64),
    measurements: {
      mrtd: reg(MRTD_OFFSET),
      rtmr0: reg(RTMR0_OFFSET),
      rtmr1: reg(RTMR0_OFFSET + MEASUREMENT_SIZE),
      rtmr2: reg(RTMR0_OFFSET + 2 * MEASUREMENT_SIZE),
      rtmr3: reg(RTMR0_OFFSET + 3 * MEASUREMENT_SIZE),
    },
  };
}

// ---- Minimal DER / X.509 parsing (only what chain verification needs) ----

function derRead(buf, off) {
  if (off + 2 > buf.length) throw new Error('DER truncated');
  const tag = buf[off];
  let len = buf[off + 1];
  let hdr = 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n === 0 || n > 3 || off + 2 + n > buf.length) throw new Error('DER length unsupported');
    len = 0;
    for (let i = 0; i < n; i++) len = (len << 8) | buf[off + 2 + i];
    hdr += n;
  }
  const start = off + hdr;
  const end = start + len;
  if (end > buf.length) throw new Error('DER element overruns buffer');
  return { tag, start, end, raw: buf.subarray(off, end), value: buf.subarray(start, end) };
}

function derChildren(el) {
  const out = [];
  let off = 0;
  while (off < el.value.length) {
    const child = derRead(el.value, off);
    out.push(child);
    off = child.end;
  }
  return out;
}

function decodeOID(bytes) {
  const parts = [Math.floor(bytes[0] / 40), bytes[0] % 40];
  let v = 0;
  for (let i = 1; i < bytes.length; i++) {
    v = v * 128 + (bytes[i] & 0x7f);
    if (!(bytes[i] & 0x80)) {
      parts.push(v);
      v = 0;
    }
  }
  return parts.join('.');
}

function decodeTime(el) {
  const s = new TextDecoder().decode(el.value);
  let m;
  if (el.tag === 0x17 && (m = /^(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/.exec(s))) {
    const yy = Number(m[1]);
    return Date.UTC(yy >= 50 ? 1900 + yy : 2000 + yy, m[2] - 1, m[3], m[4], m[5], m[6]);
  }
  if (el.tag === 0x18 && (m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})Z$/.exec(s))) {
    return Date.UTC(Number(m[1]), m[2] - 1, m[3], m[4], m[5], m[6]);
  }
  throw new Error('unsupported certificate time encoding');
}

function parseCertificate(der) {
  const cert = derRead(der, 0);
  if (cert.end !== der.length) throw new Error('certificate has trailing data');
  const [tbs, sigAlg, sigVal] = derChildren(cert);
  if (!tbs || !sigAlg || !sigVal || sigVal.tag !== 0x03) throw new Error('malformed certificate');
  const sigOid = decodeOID(derChildren(sigAlg)[0].value);
  const fields = derChildren(tbs);
  let i = fields[0].tag === 0xa0 ? 1 : 0; // optional [0] version
  i += 1; // serialNumber
  const innerSigOid = decodeOID(derChildren(fields[i++])[0].value);
  const issuer = fields[i++].raw;
  const validity = derChildren(fields[i++]);
  const subject = fields[i++].raw;
  const spki = fields[i++].raw;
  let isCA = false;
  for (; i < fields.length; i++) {
    if (fields[i].tag !== 0xa3) continue;
    const exts = derChildren(derChildren(fields[i])[0]);
    for (const ext of exts) {
      const parts = derChildren(ext);
      if (decodeOID(parts[0].value) !== OID_BASIC_CONSTRAINTS) continue;
      const bc = derChildren(derRead(parts[parts.length - 1].value, 0));
      isCA = bc.length > 0 && bc[0].tag === 0x01 && bc[0].value[0] !== 0;
    }
  }
  if (sigOid !== innerSigOid) throw new Error('certificate signature algorithm mismatch');
  return {
    der,
    tbs: tbs.raw,
    sigOid,
    signature: sigVal.value.subarray(1), // skip unused-bits byte
    issuer,
    subject,
    spki,
    notBefore: decodeTime(validity[0]),
    notAfter: decodeTime(validity[1]),
    isCA,
  };
}

function derSigToRaw(sig) {
  const seq = derRead(sig, 0);
  const [r, s] = derChildren(seq);
  if (!r || !s || r.tag !== 0x02 || s.tag !== 0x02) throw new Error('malformed ECDSA signature');
  const fix = (v) => {
    let x = v;
    while (x.length > 32 && x[0] === 0) x = x.subarray(1);
    if (x.length > 32) throw new Error('ECDSA integer too large');
    const out = new Uint8Array(32);
    out.set(x, 32 - x.length);
    return out;
  };
  const out = new Uint8Array(64);
  out.set(fix(r.value), 0);
  out.set(fix(s.value), 32);
  return out;
}

const ECDSA_P256 = { name: 'ECDSA', namedCurve: 'P-256' };
const ECDSA_SHA256 = { name: 'ECDSA', hash: 'SHA-256' };

async function importSPKI(spki) {
  return subtle().importKey('spki', spki, ECDSA_P256, false, ['verify']);
}

async function verifyCertSignature(cert, issuer) {
  if (cert.sigOid !== OID_ECDSA_SHA256) throw new Error(`unsupported certificate signature algorithm ${cert.sigOid}`);
  if (!equalBytes(cert.issuer, issuer.subject)) throw new Error('certificate issuer does not match parent subject');
  const key = await importSPKI(issuer.spki);
  return subtle().verify(ECDSA_SHA256, key, derSigToRaw(cert.signature), cert.tbs);
}

function pemCertificates(pemBytes) {
  let end = pemBytes.length;
  while (end > 0 && pemBytes[end - 1] === 0) end--;
  const text = new TextDecoder().decode(pemBytes.subarray(0, end));
  const blocks = [];
  const re = /-----BEGIN CERTIFICATE-----([\s\S]*?)-----END CERTIFICATE-----/g;
  let m;
  let rest = text;
  while ((m = re.exec(text))) {
    blocks.push(base64ToBytes(m[1]));
    rest = rest.replace(m[0], '');
  }
  if (rest.trim() !== '') throw new Error('PCK certificate chain contains non-certificate PEM data');
  return blocks;
}

let pinnedRootPromise;
async function pinnedIntelRoot() {
  if (!pinnedRootPromise) {
    pinnedRootPromise = (async () => {
      const der = base64ToBytes(INTEL_SGX_ROOT_CA_DER_B64);
      const sum = new Uint8Array(await subtle().digest('SHA-256', der));
      if (toHex(sum) !== INTEL_SGX_ROOT_CA_SHA256) throw new Error('embedded Intel SGX Root CA fingerprint mismatch');
      return parseCertificate(der);
    })();
  }
  return pinnedRootPromise;
}

function checkValidity(cert, nowMs, label) {
  if (nowMs < cert.notBefore || nowMs > cert.notAfter) throw new Error(`${label} certificate is outside its validity window`);
}

/** Verifies the PCK chain to the pinned Intel SGX Root CA; returns the leaf certificate. */
export async function verifyPCKChain(chainPEM, nowMs = Date.now()) {
  const root = await pinnedIntelRoot();
  const certs = pemCertificates(chainPEM).map(parseCertificate);
  if (certs.length < 2) throw new Error('PCK certificate chain must contain leaf and intermediate certificates');
  const [leaf, ...rest] = certs;
  // Trust comes only from the pinned root; any root copy in the quote is ignored.
  const intermediate = rest.find((c) => !equalBytes(c.der, root.der) && equalBytes(c.subject, leaf.issuer));
  if (!intermediate) throw new Error('PCK certificate chain is missing the issuing PCK CA');
  if (!intermediate.isCA || !root.isCA) throw new Error('PCK chain CA certificate lacks basicConstraints CA');
  checkValidity(leaf, nowMs, 'PCK leaf');
  checkValidity(intermediate, nowMs, 'PCK CA');
  checkValidity(root, nowMs, 'Intel SGX Root CA');
  if (!(await verifyCertSignature(intermediate, root))) throw new Error('PCK CA certificate is not signed by the pinned Intel SGX Root CA');
  if (!(await verifyCertSignature(leaf, intermediate))) throw new Error('PCK leaf certificate is not signed by the PCK CA');
  return leaf;
}

/**
 * Verifies an Intel TDX v4/v5 quote (raw bytes) against Intel DCAP at nowMs.
 * Resolves to { version, reportData, measurements, rootSha256 }; rejects on failure.
 */
export async function verifyDCAPQuote(raw, nowMs = Date.now()) {
  const q = parseTDXQuote(raw);
  const leaf = await verifyPCKChain(q.pckChainPEM, nowMs);
  const pckKey = await importSPKI(leaf.spki);
  if (!(await subtle().verify(ECDSA_SHA256, pckKey, q.qeReportSig, q.qeReport))) {
    throw new Error('QE report signature does not verify under PCK leaf key');
  }
  const bound = new Uint8Array(q.attestKey.length + q.qeAuthData.length);
  bound.set(q.attestKey, 0);
  bound.set(q.qeAuthData, q.attestKey.length);
  const binding = new Uint8Array(await subtle().digest('SHA-256', bound));
  const qeRD = q.qeReport.subarray(QE_REPORT_DATA_OFFSET, QE_REPORT_DATA_OFFSET + 64);
  if (!equalBytes(binding, qeRD.subarray(0, 32)) || !equalBytes(new Uint8Array(32), qeRD.subarray(32))) {
    throw new Error('QE report_data does not bind the quote attestation key');
  }
  const point = new Uint8Array(65);
  point[0] = 0x04;
  point.set(q.attestKey, 1);
  let attKey;
  try {
    attKey = await subtle().importKey('raw', point, ECDSA_P256, false, ['verify']);
  } catch {
    throw new Error('attestation key is not a valid P-256 point');
  }
  if (!(await subtle().verify(ECDSA_SHA256, attKey, q.quoteSig, q.signedData))) {
    throw new Error('TDX quote ECDSA-P256 signature does not verify under attestation key');
  }
  return { version: q.version, reportData: q.reportData, measurements: q.measurements, rootSha256: INTEL_SGX_ROOT_CA_SHA256 };
}
