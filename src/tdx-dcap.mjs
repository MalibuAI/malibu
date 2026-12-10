/**
 * Intel DCAP ECDSA-P256 verification for Intel TDX v4/v5 quotes (Web Crypto,
 * zero dependencies; runs in browsers and Node >= 20).
 *
 * Verified offline, using only the quote and a pinned Intel SGX Root CA:
 *  1. The PCK certificate chain embedded in the quote has exactly the Intel
 *     shape (PCK leaf -> Intel SGX PCK Platform/Processor CA [-> the pinned
 *     root, byte-identical]) and verifies to the pinned Intel SGX Root CA
 *     within every certificate's validity window.
 *  2. The Quoting Enclave (QE) report is signed by the PCK leaf key and comes
 *     from Intel's TD Quoting Enclave (QE Identity "TD_QE": MRSIGNER,
 *     ISVPRODID 2, attributes/miscselect under Intel's masks, ISVSVN floor).
 *  3. QE report_data[0:32] == SHA256(attestation_key || qe_auth_data) and
 *     QE report_data[32:64] is zero.
 *  4. The quote header || TD report body is signed by the attestation key.
 *  5. TD policy: not a debug TD (TDATTRIBUTES.DEBUG == 0), SEAMATTRIBUTES zero.
 *
 * Not verified: TCB level / FMSPC status, QE Identity TCB levels beyond the
 * ISVSVN floor, and PCK CRLs (they need fresh Intel PCS collateral); reported
 * as tcb_status "not_evaluated".
 *
 * Behaviour matches verify/internal/tee/dcap.go in MalibuAI/malibu-core (SPEC-054-R006);
 * both test suites run the shared vector manifest test/fixtures/dcap/vectors.json.
 */

// DER of the Intel SGX Root CA (certificates.trustedservices.intel.com).
const INTEL_SGX_ROOT_CA_DER_B64 = 'MIICjzCCAjSgAwIBAgIUImUM1lqdNInzg7SVUr9QGzknBqwwCgYIKoZIzj0EAwIwaDEaMBgGA1UEAwwRSW50ZWwgU0dYIFJvb3QgQ0ExGjAYBgNVBAoMEUludGVsIENvcnBvcmF0aW9uMRQwEgYDVQQHDAtTYW50YSBDbGFyYTELMAkGA1UECAwCQ0ExCzAJBgNVBAYTAlVTMB4XDTE4MDUyMTEwNDUxMFoXDTQ5MTIzMTIzNTk1OVowaDEaMBgGA1UEAwwRSW50ZWwgU0dYIFJvb3QgQ0ExGjAYBgNVBAoMEUludGVsIENvcnBvcmF0aW9uMRQwEgYDVQQHDAtTYW50YSBDbGFyYTELMAkGA1UECAwCQ0ExCzAJBgNVBAYTAlVTMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEC6nEwMDIYZOj/iPWsCzaEKi71OiOSLRFhWGjbnBVJfVnkY4u3IjkDYYL0MxO4mqsyYjlBalTVYxFP2sJBK5zlKOBuzCBuDAfBgNVHSMEGDAWgBQiZQzWWp00ifODtJVSv1AbOScGrDBSBgNVHR8ESzBJMEegRaBDhkFodHRwczovL2NlcnRpZmljYXRlcy50cnVzdGVkc2VydmljZXMuaW50ZWwuY29tL0ludGVsU0dYUm9vdENBLmRlcjAdBgNVHQ4EFgQUImUM1lqdNInzg7SVUr9QGzknBqwwDgYDVR0PAQH/BAQDAgEGMBIGA1UdEwEB/wQIMAYBAf8CAQEwCgYIKoZIzj0EAwIDSQAwRgIhAOW/5QkR+S9CiSDcNoowLuPRLsWGf/Yi7GSX94BgwTwgAiEA4J0lrHoMs+Xo5o/sX6O9QWxHRAvZUGOdRQ7cvqRXaqI=';
export const INTEL_SGX_ROOT_CA_SHA256 = '44a0196b2b99f889b8e149e95b807a350e7424964399e885a7cbb8ccfab674d3';
export const TCB_STATUS_NOT_EVALUATED = 'not_evaluated';

// Intel TD Quoting Enclave identity (Intel PCS tdx/certification/v4/qe/identity, id "TD_QE").
const TD_QE_MRSIGNER = 'dc9e2a7c6f948f17474e34a7fc43ed030f7c1563f1babddf6340c82e0e54a8c5';
const TD_QE_ISVPRODID = 2;
const TD_QE_ATTRIBUTES = '11000000000000000000000000000000';
const TD_QE_ATTRIBUTES_MASK = 'fbffffffffffffff0000000000000000';
const TD_QE_MISCSELECT = 0;
const TD_QE_MISCSELECT_MASK = 0xffffffff;
const TD_QE_MIN_ISVSVN = 4;
const PCK_LEAF_CN = 'Intel SGX PCK Certificate';
const PCK_CA_CNS = new Set(['Intel SGX PCK Platform CA', 'Intel SGX PCK Processor CA']);

const HEADER_SIZE = 48;
const TEE_TYPE_TDX = 0x00000081;
const TD10_BODY_SIZE = 584;
const TD15_BODY_SIZE = 648;
const REPORT_DATA_OFFSET = 520;
const SEAM_ATTR_OFFSET = 112;
const TD_ATTR_OFFSET = 120;
const XFAM_OFFSET = 128;
const MRTD_OFFSET = 136;
const MRCONFIGID_OFFSET = 184;
const MROWNER_OFFSET = 232;
const MROWNERCONFIG_OFFSET = 280;
const RTMR0_OFFSET = 328;
const MEASUREMENT_SIZE = 48;
const SIG_SIZE = 64;
const PUBKEY_SIZE = 64;
const QE_REPORT_SIZE = 384;
const QE_MISCSELECT_OFFSET = 16;
const QE_ATTRIBUTES_OFFSET = 48;
const QE_MRSIGNER_OFFSET = 128;
const QE_ISVPRODID_OFFSET = 256;
const QE_ISVSVN_OFFSET = 258;
const QE_REPORT_DATA_OFFSET = 320;
const CERT_TYPE_QE_REPORT = 6;
const CERT_TYPE_PCK_CHAIN = 5;
const MAX_QUOTE_BYTES = 64 * 1024;
const MAX_CHAIN_BYTES = 32 * 1024;
const OID_ECDSA_SHA256 = '1.2.840.10045.4.3.2';
const OID_EC_PUBLIC_KEY = '1.2.840.10045.2.1';
const OID_P256 = '1.2.840.10045.3.1.7';
const OID_COMMON_NAME = '2.5.4.3';
const OID_BASIC_CONSTRAINTS = '2.5.29.19';
const OID_SGX_EXTENSION = '1.2.840.113741.1.13.1';
// Extensions Go's crypto/x509 handles; any other critical extension is rejected.
const HANDLED_EXTENSIONS = new Set([
  '2.5.29.15', // keyUsage
  '2.5.29.19', // basicConstraints
  '2.5.29.17', // subjectAltName
  '2.5.29.30', // nameConstraints
  '2.5.29.31', // cRLDistributionPoints
  '2.5.29.35', // authorityKeyIdentifier
  '2.5.29.14', // subjectKeyIdentifier
  '2.5.29.37', // extKeyUsage
  '2.5.29.32', // certificatePolicies
  '1.3.6.1.5.5.7.1.1', // authorityInfoAccess
]);
export const MEASUREMENT_HEX_LENGTH = MEASUREMENT_SIZE * 2;

/** Stable DCAP error codes, shared with dcap.go and vectors.json. */
export const DCAP_ERR = Object.freeze({
  PARSE: 'parse',
  NO_PCK_CHAIN: 'no_pck_chain',
  CHAIN: 'chain',
  QE_SIGNATURE: 'qe_signature',
  QE_IDENTITY: 'qe_identity',
  QE_BINDING: 'qe_binding',
  ATTESTATION_KEY: 'attestation_key',
  QUOTE_SIGNATURE: 'quote_signature',
  TD_POLICY: 'td_policy',
});

export class DCAPError extends Error {
  constructor(code, message) {
    super(`${code}: ${message}`);
    this.name = 'DCAPError';
    this.code = code;
  }
}
const fail = (code, msg) => {
  throw new DCAPError(code, msg);
};

const subtle = () => globalThis.crypto.subtle;
const toHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const fromHex = (h) => Uint8Array.from(h.match(/../g), (x) => parseInt(x, 16));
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
      fail(DCAP_ERR.PARSE, `TDX quote truncated reading ${what}`);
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
    if (v > MAX_QUOTE_BYTES) fail(DCAP_ERR.PARSE, `TDX quote ${what} length ${v} exceeds limit`);
    return v;
  }
}

/**
 * Single owner of the TDX quote header and TD report body layout. Returns
 * { version, body, end } where end is the end of the signed region.
 */
export function parseTDXQuoteBody(raw) {
  if (!(raw instanceof Uint8Array)) fail(DCAP_ERR.PARSE, 'TDX quote must be bytes');
  if (raw.length < HEADER_SIZE) fail(DCAP_ERR.PARSE, 'TDX quote shorter than 48-byte header');
  const version = u16(raw, 0);
  const teeType = u32(raw, 4);
  try {
    if (teeType !== TEE_TYPE_TDX) {
      fail(DCAP_ERR.PARSE, `unexpected quote tee_type 0x${teeType.toString(16).padStart(8, '0')} (want TDX 0x00000081)`);
    }
    const r = new Reader(raw, HEADER_SIZE);
    let body;
    if (version === 4) {
      body = r.take(TD10_BODY_SIZE, 'TD report body');
    } else if (version === 5) {
      const bodyType = r.u16('v5 body_type');
      const bodySize = r.u32('v5 body_size');
      if (!((bodyType === 2 && bodySize === TD10_BODY_SIZE) || (bodyType === 3 && bodySize === TD15_BODY_SIZE))) {
        fail(DCAP_ERR.PARSE, `unsupported TDX v5 body_type ${bodyType} / body_size ${bodySize} (want TD1.0=2/584 or TD1.5=3/648)`);
      }
      body = r.take(bodySize, 'TD report body');
    } else {
      fail(DCAP_ERR.PARSE, `unsupported TDX quote version ${version}`);
    }
    return { version, body, end: r.off };
  } catch (err) {
    err.version = version;
    throw err;
  }
}

function measurementsOf(body) {
  const h = (off, n) => toHex(body.subarray(off, off + n));
  return {
    mrtd: h(MRTD_OFFSET, MEASUREMENT_SIZE),
    rtmr0: h(RTMR0_OFFSET, MEASUREMENT_SIZE),
    rtmr1: h(RTMR0_OFFSET + MEASUREMENT_SIZE, MEASUREMENT_SIZE),
    rtmr2: h(RTMR0_OFFSET + 2 * MEASUREMENT_SIZE, MEASUREMENT_SIZE),
    rtmr3: h(RTMR0_OFFSET + 3 * MEASUREMENT_SIZE, MEASUREMENT_SIZE),
    mrconfigid: h(MRCONFIGID_OFFSET, MEASUREMENT_SIZE),
    mrowner: h(MROWNER_OFFSET, MEASUREMENT_SIZE),
    mrownerconfig: h(MROWNERCONFIG_OFFSET, MEASUREMENT_SIZE),
    td_attributes: h(TD_ATTR_OFFSET, 8),
    xfam: h(XFAM_OFFSET, 8),
  };
}

/** Parses a raw TDX v4/v5 quote into its signed regions (throws DCAPError on malformed input). */
export function parseTDXQuote(raw) {
  if (raw instanceof Uint8Array && raw.length > MAX_QUOTE_BYTES) fail(DCAP_ERR.PARSE, 'TDX quote exceeds size limit');
  const { version, body, end } = parseTDXQuoteBody(raw);
  if (u16(raw, 2) !== 2) fail(DCAP_ERR.PARSE, `unsupported attestation key type ${u16(raw, 2)} (want ECDSA-256-with-P-256 = 2)`);
  const r = new Reader(raw, end);
  const signedData = raw.subarray(0, end);
  const sigData = r.take(r.u32('signature data length'), 'signature data');
  // Quote buffers may be zero-padded; any other trailing data is unsigned and rejected.
  for (let i = r.off; i < raw.length; i++) {
    if (raw[i] !== 0) fail(DCAP_ERR.PARSE, `TDX quote has ${raw.length - r.off} non-padding trailing bytes after signature data`);
  }

  const s = new Reader(sigData);
  const quoteSig = s.take(SIG_SIZE, 'quote signature');
  const attestKey = s.take(PUBKEY_SIZE, 'attestation key');
  const certType = s.u16('certification data type');
  if (certType !== CERT_TYPE_QE_REPORT) {
    fail(DCAP_ERR.NO_PCK_CHAIN, `quote certification data type ${certType} does not embed a QE report and PCK certificate chain (type 6); PCCS collateral is not supported`);
  }
  const certData = s.take(s.u32('certification data size'), 'certification data');
  if (s.off !== sigData.length) fail(DCAP_ERR.PARSE, 'TDX quote signature data has trailing bytes');

  const c = new Reader(certData);
  const qeReport = c.take(QE_REPORT_SIZE, 'QE report');
  const qeReportSig = c.take(SIG_SIZE, 'QE report signature');
  const qeAuthData = c.take(c.u16('QE auth data length'), 'QE auth data');
  const innerType = c.u16('PCK certification data type');
  if (innerType !== CERT_TYPE_PCK_CHAIN) {
    fail(DCAP_ERR.NO_PCK_CHAIN, `QE certification data type ${innerType} is not an embedded PCK certificate chain (type 5); PCCS collateral is not supported`);
  }
  const chainSize = c.u32('PCK certification data size');
  if (chainSize > MAX_CHAIN_BYTES) fail(DCAP_ERR.PARSE, 'PCK certificate chain exceeds size limit');
  const pckChainPEM = c.take(chainSize, 'PCK certificate chain');
  if (c.off !== certData.length) fail(DCAP_ERR.PARSE, 'QE certification data has trailing bytes');

  return {
    version,
    signedData,
    tdBody: body,
    quoteSig,
    attestKey,
    qeReport,
    qeReportSig,
    qeAuthData,
    pckChainPEM,
    reportData: body.slice(REPORT_DATA_OFFSET, REPORT_DATA_OFFSET + 64),
    measurements: measurementsOf(body),
  };
}

// ---- Strict minimal DER / X.509 parsing (only what chain verification needs) ----

const chainErr = (msg) => fail(DCAP_ERR.CHAIN, msg);

function derRead(buf, off, wantTag) {
  if (off + 2 > buf.length) chainErr('DER truncated');
  const tag = buf[off];
  if (wantTag !== undefined && tag !== wantTag) chainErr(`DER tag 0x${tag.toString(16)} where 0x${wantTag.toString(16)} expected`);
  let len = buf[off + 1];
  let hdr = 2;
  if (len & 0x80) {
    const n = len & 0x7f;
    if (n === 0 || n > 3 || off + 2 + n > buf.length) chainErr('DER length unsupported');
    if (buf[off + 2] === 0) chainErr('DER length is not minimal');
    len = 0;
    for (let i = 0; i < n; i++) len = (len << 8) | buf[off + 2 + i];
    if (len < 0x80) chainErr('DER length is not minimal');
    hdr += n;
  }
  const start = off + hdr;
  const end = start + len;
  if (end > buf.length) chainErr('DER element overruns buffer');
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

function decodeOID(el) {
  if (!el || el.tag !== 0x06 || el.value.length === 0) chainErr('malformed OID');
  const bytes = el.value;
  const parts = [Math.min(Math.floor(bytes[0] / 40), 2), bytes[0] - 40 * Math.min(Math.floor(bytes[0] / 40), 2)];
  let v = 0;
  for (let i = 1; i < bytes.length; i++) {
    v = v * 128 + (bytes[i] & 0x7f);
    if (!(bytes[i] & 0x80)) {
      parts.push(v);
      v = 0;
    }
  }
  if (bytes[bytes.length - 1] & 0x80) chainErr('malformed OID');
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
  chainErr('unsupported certificate time encoding');
}

function commonName(nameEl) {
  let cn = '';
  for (const rdn of derChildren(nameEl)) {
    for (const atv of derChildren(rdn)) {
      const [oid, val] = derChildren(atv);
      if (decodeOID(oid) === OID_COMMON_NAME) cn = new TextDecoder().decode(val.value);
    }
  }
  return cn;
}

function parseCertificate(der) {
  const cert = derRead(der, 0, 0x30);
  if (cert.end !== der.length) chainErr('certificate has trailing data');
  const top = derChildren(cert);
  if (top.length !== 3) chainErr('malformed certificate');
  const [tbs, sigAlg, sigVal] = top;
  if (tbs.tag !== 0x30 || sigAlg.tag !== 0x30 || sigVal.tag !== 0x03) chainErr('malformed certificate');
  if (sigVal.value.length < 1 || sigVal.value[0] !== 0) chainErr('certificate signature BIT STRING has unused bits');
  const sigOid = decodeOID(derChildren(sigAlg)[0]);
  const fields = derChildren(tbs);
  let i = fields[0]?.tag === 0xa0 ? 1 : 0; // optional [0] version
  if (fields[i]?.tag !== 0x02) chainErr('malformed certificate serial');
  i += 1;
  const innerSigAlg = fields[i++];
  if (innerSigAlg?.tag !== 0x30) chainErr('malformed certificate');
  const innerSigOid = decodeOID(derChildren(innerSigAlg)[0]);
  const issuerEl = fields[i++];
  const validityEl = fields[i++];
  const subjectEl = fields[i++];
  const spkiEl = fields[i++];
  if (issuerEl?.tag !== 0x30 || validityEl?.tag !== 0x30 || subjectEl?.tag !== 0x30 || spkiEl?.tag !== 0x30) chainErr('malformed certificate');
  const validity = derChildren(validityEl);
  const spkiAlg = derChildren(derChildren(spkiEl)[0]);
  const keyAlgOid = decodeOID(spkiAlg[0]);
  const keyCurveOid = spkiAlg[1]?.tag === 0x06 ? decodeOID(spkiAlg[1]) : '';
  let basicConstraintsValid = false;
  let isCA = false;
  let unhandledCritical = false;
  const seen = new Set();
  for (; i < fields.length; i++) {
    if (fields[i].tag !== 0xa3) continue;
    for (const ext of derChildren(derRead(fields[i].value, 0, 0x30))) {
      const parts = derChildren(ext);
      const oid = decodeOID(parts[0]);
      if (seen.has(oid)) chainErr('certificate has a duplicate extension');
      seen.add(oid);
      const critical = parts.length === 3 && parts[1].tag === 0x01 && parts[1].value[0] !== 0;
      if (critical && !HANDLED_EXTENSIONS.has(oid)) unhandledCritical = true;
      if (oid === OID_BASIC_CONSTRAINTS) {
        const bc = derChildren(derRead(parts[parts.length - 1].value, 0, 0x30));
        basicConstraintsValid = true;
        isCA = bc.length > 0 && bc[0].tag === 0x01 && bc[0].value[0] !== 0;
      }
    }
  }
  if (sigOid !== innerSigOid) chainErr('certificate signature algorithm mismatch');
  return {
    der,
    tbs: tbs.raw,
    sigOid,
    signature: sigVal.value.subarray(1),
    issuer: issuerEl.raw,
    subject: subjectEl.raw,
    subjectCN: commonName(subjectEl),
    spki: spkiEl.raw,
    isP256: keyAlgOid === OID_EC_PUBLIC_KEY && keyCurveOid === OID_P256,
    notBefore: decodeTime(validity[0]),
    notAfter: decodeTime(validity[1]),
    basicConstraintsValid,
    isCA,
    unhandledCritical,
    hasSGXExtension: seen.has(OID_SGX_EXTENSION),
  };
}

function derSigToRaw(sig) {
  const seq = derRead(sig, 0, 0x30);
  if (seq.end !== sig.length) chainErr('malformed ECDSA signature');
  const ints = derChildren(seq);
  if (ints.length !== 2 || ints.some((x) => x.tag !== 0x02 || x.value.length === 0)) chainErr('malformed ECDSA signature');
  const fix = (v) => {
    if (v[0] & 0x80) chainErr('negative ECDSA integer');
    if (v.length > 1 && v[0] === 0 && !(v[1] & 0x80)) chainErr('ECDSA integer is not minimal');
    const x = v[0] === 0 ? v.subarray(1) : v;
    if (x.length > 32) chainErr('ECDSA integer too large');
    const out = new Uint8Array(32);
    out.set(x, 32 - x.length);
    return out;
  };
  const out = new Uint8Array(64);
  out.set(fix(ints[0].value), 0);
  out.set(fix(ints[1].value), 32);
  return out;
}

const ECDSA_P256 = { name: 'ECDSA', namedCurve: 'P-256' };
const ECDSA_SHA256 = { name: 'ECDSA', hash: 'SHA-256' };

async function importSPKI(spki) {
  return subtle().importKey('spki', spki, ECDSA_P256, false, ['verify']);
}

async function certSignedBy(cert, issuer) {
  try {
    const key = await importSPKI(issuer.spki);
    return await subtle().verify(ECDSA_SHA256, key, derSigToRaw(cert.signature), cert.tbs);
  } catch (err) {
    if (err instanceof DCAPError) throw err;
    return false;
  }
}

/** Strict PEM: only whitespace around CERTIFICATE blocks, no PEM headers. */
function pemCertificates(pemBytes) {
  let end = pemBytes.length;
  while (end > 0 && pemBytes[end - 1] === 0) end--;
  let rest = new TextDecoder('latin1').decode(pemBytes.subarray(0, end));
  const BEGIN = '-----BEGIN CERTIFICATE-----';
  const END = '-----END CERTIFICATE-----';
  const blocks = [];
  for (;;) {
    rest = rest.replace(/^[ \t\r\n]+/, '');
    if (!rest) break;
    if (!rest.startsWith(BEGIN)) chainErr('PCK certificate chain contains non-certificate PEM data');
    const stop = rest.indexOf(END);
    if (stop < 0) chainErr('PCK certificate chain contains malformed PEM data');
    const body = rest.slice(BEGIN.length, stop);
    if (!/^[A-Za-z0-9+/=\s]*$/.test(body)) chainErr('PCK certificate chain contains malformed PEM data');
    try {
      blocks.push(base64ToBytes(body));
    } catch {
      chainErr('PCK certificate chain contains malformed PEM data');
    }
    rest = rest.slice(stop + END.length);
  }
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
    // A failed load (e.g. no Web Crypto in an insecure context) is retried next call.
    pinnedRootPromise.catch(() => {
      pinnedRootPromise = undefined;
    });
  }
  return pinnedRootPromise;
}

function checkValidity(cert, nowMs, label) {
  if (nowMs < cert.notBefore || nowMs > cert.notAfter) chainErr(`${label} certificate is outside its validity window`);
}

async function verifyPCKChainWithRoot(chainPEM, root, nowMs) {
  const certs = pemCertificates(chainPEM).map((der) => parseCertificate(der));
  if (certs.length !== 2 && certs.length !== 3) {
    chainErr(`PCK certificate chain must be leaf, PCK CA, and optionally the root (got ${certs.length} certificates)`);
  }
  if (certs.length === 3 && !equalBytes(certs[2].der, root.der)) {
    chainErr('embedded root certificate does not match the pinned Intel SGX Root CA');
  }
  const [leaf, ca] = certs;
  for (const c of [leaf, ca]) {
    if (c.unhandledCritical) chainErr('PCK chain certificate has an unknown critical extension');
    if (c.sigOid !== OID_ECDSA_SHA256) chainErr('PCK chain certificate is not signed with ECDSA-SHA256');
  }
  if (!ca.basicConstraintsValid || !ca.isCA || !PCK_CA_CNS.has(ca.subjectCN)) {
    chainErr('PCK chain intermediate is not an Intel SGX PCK Platform/Processor CA');
  }
  if (leaf.isCA || leaf.subjectCN !== PCK_LEAF_CN || !leaf.hasSGXExtension) {
    chainErr('PCK chain leaf is not an Intel SGX PCK certificate');
  }
  if (!leaf.isP256) chainErr('PCK leaf public key is not ECDSA P-256');
  if (!equalBytes(ca.issuer, root.subject) || !equalBytes(leaf.issuer, ca.subject)) {
    chainErr('PCK certificate chain issuer/subject names do not link');
  }
  checkValidity(leaf, nowMs, 'PCK leaf');
  checkValidity(ca, nowMs, 'PCK CA');
  checkValidity(root, nowMs, 'Intel SGX Root CA');
  if (!(await certSignedBy(ca, root))) chainErr('PCK CA certificate is not signed by the pinned Intel SGX Root CA');
  if (!(await certSignedBy(leaf, ca))) chainErr('PCK leaf certificate is not signed by the PCK CA');
  return leaf;
}

/** Verifies the PCK chain to the pinned Intel SGX Root CA; returns the leaf certificate. */
export async function verifyPCKChain(chainPEM, nowMs = Date.now()) {
  return verifyPCKChainWithRoot(chainPEM, await pinnedIntelRoot(), nowMs);
}

function checkQEIdentity(qe) {
  if (!equalBytes(qe.subarray(QE_MRSIGNER_OFFSET, QE_MRSIGNER_OFFSET + 32), fromHex(TD_QE_MRSIGNER))) {
    fail(DCAP_ERR.QE_IDENTITY, "QE report MRSIGNER is not Intel's TD Quoting Enclave signer");
  }
  if (u16(qe, QE_ISVPRODID_OFFSET) !== TD_QE_ISVPRODID) fail(DCAP_ERR.QE_IDENTITY, 'QE report ISVPRODID is not the TD Quoting Enclave (2)');
  const want = fromHex(TD_QE_ATTRIBUTES);
  const mask = fromHex(TD_QE_ATTRIBUTES_MASK);
  for (let i = 0; i < want.length; i++) {
    if ((qe[QE_ATTRIBUTES_OFFSET + i] & mask[i]) !== want[i]) {
      fail(DCAP_ERR.QE_IDENTITY, 'QE report attributes do not match the TD Quoting Enclave identity');
    }
  }
  if (((u32(qe, QE_MISCSELECT_OFFSET) & TD_QE_MISCSELECT_MASK) >>> 0) !== TD_QE_MISCSELECT) {
    fail(DCAP_ERR.QE_IDENTITY, 'QE report MISCSELECT does not match the TD Quoting Enclave identity');
  }
  if (u16(qe, QE_ISVSVN_OFFSET) < TD_QE_MIN_ISVSVN) {
    fail(DCAP_ERR.QE_IDENTITY, `QE report ISVSVN is below the minimum TD Quoting Enclave version (${TD_QE_MIN_ISVSVN})`);
  }
}

function checkTDPolicy(body) {
  if (body[TD_ATTR_OFFSET] & 0x01) fail(DCAP_ERR.TD_POLICY, 'TD is a debug TD (TDATTRIBUTES.DEBUG=1); its memory is readable by the host');
  if (body.subarray(SEAM_ATTR_OFFSET, SEAM_ATTR_OFFSET + 8).some((b) => b !== 0)) {
    fail(DCAP_ERR.TD_POLICY, 'TD report SEAMATTRIBUTES is non-zero');
  }
}

async function verifyDCAPQuoteWithRoot(input, root, rootSha256, nowMs) {
  // Verify and report from one private copy, so a caller mutating its buffer
  // during the awaits below cannot change what was verified.
  const raw = input instanceof Uint8Array ? Uint8Array.from(input) : input;
  const q = parseTDXQuote(raw);
  const leaf = await verifyPCKChainWithRoot(q.pckChainPEM, root, nowMs);
  const pckKey = await importSPKI(leaf.spki);
  if (!(await subtle().verify(ECDSA_SHA256, pckKey, q.qeReportSig, q.qeReport))) {
    fail(DCAP_ERR.QE_SIGNATURE, 'QE report signature does not verify under PCK leaf key');
  }
  checkQEIdentity(q.qeReport);
  const bound = new Uint8Array(q.attestKey.length + q.qeAuthData.length);
  bound.set(q.attestKey, 0);
  bound.set(q.qeAuthData, q.attestKey.length);
  const binding = new Uint8Array(await subtle().digest('SHA-256', bound));
  const qeRD = q.qeReport.subarray(QE_REPORT_DATA_OFFSET, QE_REPORT_DATA_OFFSET + 64);
  if (!equalBytes(binding, qeRD.subarray(0, 32)) || !equalBytes(new Uint8Array(32), qeRD.subarray(32))) {
    fail(DCAP_ERR.QE_BINDING, 'QE report_data does not bind the quote attestation key');
  }
  const point = new Uint8Array(65);
  point[0] = 0x04;
  point.set(q.attestKey, 1);
  let attKey;
  try {
    attKey = await subtle().importKey('raw', point, ECDSA_P256, false, ['verify']);
  } catch {
    fail(DCAP_ERR.ATTESTATION_KEY, 'attestation key is not a valid P-256 point');
  }
  if (!(await subtle().verify(ECDSA_SHA256, attKey, q.quoteSig, q.signedData))) {
    fail(DCAP_ERR.QUOTE_SIGNATURE, 'TDX quote ECDSA-P256 signature does not verify under attestation key');
  }
  checkTDPolicy(q.tdBody);
  return { version: q.version, reportData: q.reportData, measurements: q.measurements, rootSha256 };
}

/**
 * Verifies an Intel TDX v4/v5 quote (raw bytes) against Intel DCAP and the
 * pinned Intel SGX Root CA at nowMs. Resolves to
 * { version, reportData, measurements, rootSha256 }; rejects with DCAPError.
 */
export async function verifyDCAPQuote(raw, nowMs = Date.now()) {
  return verifyDCAPQuoteWithRoot(raw, await pinnedIntelRoot(), INTEL_SGX_ROOT_CA_SHA256, nowMs);
}

/**
 * Test-only: verifies against a caller-supplied root (DER). Production code
 * must use verifyDCAPQuote, which trusts only the pinned Intel root.
 */
export async function verifyDCAPQuoteWithTestRootForTesting(raw, rootDer, nowMs) {
  const root = parseCertificate(rootDer);
  const rootSha256 = toHex(new Uint8Array(await subtle().digest('SHA-256', rootDer)));
  return verifyDCAPQuoteWithRoot(raw, root, rootSha256, nowMs);
}
