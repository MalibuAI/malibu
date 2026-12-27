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
 *  5. TD policy, in this order: MRSIGNERSEAM zero (Intel-signed TDX module),
 *     not a debug TD (TDATTRIBUTES.DEBUG == 0), no reserved TUD bits (1-7),
 *     not MIGRATABLE (bit 29), SEAMATTRIBUTES zero. (The Intel QE vendor ID is
 *     checked while parsing.)
 *
 * Not verified: TCB level / FMSPC status, QE Identity TCB levels beyond the
 * ISVSVN floor, and PCK CRLs (they need fresh Intel PCS collateral); reported
 * as tcb_status "not_evaluated".
 *
 * Behaviour matches verify/internal/tee/dcap.go and pckcert.go in
 * MalibuAI/malibu-core (SPEC-054-R006); both test suites run the shared vector
 * manifest test/fixtures/dcap/vectors.json.
 *
 * This is the internal core: it can verify against any root. Production code
 * imports src/tdx-dcap.mjs, which only ever uses the pinned Intel root.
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
const MRSIGNERSEAM_OFFSET = 64;
// Intel Quoting Enclave vendor ID in the quote header (bytes 12..28).
const INTEL_QE_VENDOR_ID = '939a7233f79c4ca9940a0db3957f0607';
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
  if (toHex(raw.subarray(12, 28)) !== INTEL_QE_VENDOR_ID) fail(DCAP_ERR.QE_IDENTITY, "quote QE vendor ID is not Intel's");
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

// ---- Strict Intel PCK certificate profile and PEM framing ----
//
// Mirrors verify/internal/tee/pckcert.go in MalibuAI/malibu-core function by
// function, so both verifiers accept exactly the same certificates:
//
//   Certificate ::= SEQUENCE { tbs, sigAlg, BIT STRING (0 unused) ECDSA-Sig-Value }
//   sigAlg      ::= exactly SEQUENCE { OID ecdsa-with-SHA256 } (no parameters)
//   TBS         ::= SEQUENCE { [0] INTEGER 2, serial, sigAlg (same bytes),
//                              issuer, validity, subject, spki, [3] extensions }
//   serial      ::= positive, minimally encoded INTEGER of at most 20 octets
//   Name        ::= SEQUENCE OF SET OF SEQUENCE { OID, PrintableString | UTF8String }
//   Time        ::= UTCTime YYMMDDHHMMSSZ | GeneralizedTime YYYYMMDDHHMMSSZ
//   spki        ::= exactly id-ecPublicKey / prime256v1 with an uncompressed point
//   Extension   ::= SEQUENCE { OID, [BOOLEAN TRUE], OCTET STRING }
//
// Only basicConstraints and keyUsage may be critical; extension OIDs must be
// unique; every element must be minimally DER-encoded and fully consumed.

const TAG = Object.freeze({
  BOOLEAN: 0x01, INTEGER: 0x02, BIT_STRING: 0x03, OCTET_STRING: 0x04, OID: 0x06,
  UTF8: 0x0c, PRINTABLE: 0x13, UTC_TIME: 0x17, GEN_TIME: 0x18, SEQUENCE: 0x30, SET: 0x31, CTX3: 0xa3,
});
const OID_COMMON_NAME = '2.5.4.3';
const OID_BASIC_CONSTRAINTS = '2.5.29.19';
const OID_KEY_USAGE = '2.5.29.15';
const OID_SGX_EXTENSION = '1.2.840.113741.1.13.1';
const MAX_SERIAL_BYTES = 20;
const DER_ECDSA_WITH_SHA256 = fromHex('300a06082a8648ce3d040302');
const DER_P256_SPKI_PREFIX = fromHex('3059301306072a8648ce3d020106082a8648ce3d030107034200' + '04');
const DER_VERSION_3 = fromHex('a003020102');

const certErr = (msg) => fail(DCAP_ERR.CHAIN, msg);

/** Reads one minimally encoded DER element at buf[0..]; returns { tag, raw, value, rest }. */
function derNext(buf) {
  if (buf.length < 2) certErr('DER truncated');
  const tag = buf[0];
  if ((tag & 0x1f) === 0x1f) certErr('DER high tag numbers unsupported');
  let n = buf[1];
  let hdr = 2;
  if (n & 0x80) {
    const k = n & 0x7f;
    if (k === 0 || k > 3 || buf.length < 2 + k) certErr('DER length unsupported');
    if (buf[2] === 0) certErr('DER length is not minimal');
    n = 0;
    for (let i = 0; i < k; i++) n = n * 256 + buf[2 + i];
    if (n < 0x80) certErr('DER length is not minimal');
    hdr += k;
  }
  if (buf.length - hdr < n) certErr('DER element overruns buffer');
  return { tag, raw: buf.subarray(0, hdr + n), value: buf.subarray(hdr, hdr + n), rest: buf.subarray(hdr + n) };
}

function derExpect(buf, tag) {
  const e = derNext(buf);
  if (e.tag !== tag) certErr('unexpected DER tag');
  return e;
}

function derChildren(value) {
  const out = [];
  let v = value;
  while (v.length > 0) {
    const e = derNext(v);
    out.push(e);
    v = e.rest;
  }
  return out;
}

function derOID(e) {
  const v = e?.value;
  if (!e || e.tag !== TAG.OID || v.length === 0 || v[v.length - 1] & 0x80) certErr('malformed OID');
  const parts = [];
  let cur = 0n;
  let start = true;
  for (const c of v) {
    if (start && c === 0x80) certErr('OID is not minimally encoded');
    if (cur > 1n << 56n) certErr('OID component too large');
    cur = (cur << 7n) | BigInt(c & 0x7f);
    start = false;
    if (!(c & 0x80)) {
      parts.push(cur);
      cur = 0n;
      start = true;
    }
  }
  const first = parts[0];
  const [a, b] = first < 40n ? [0n, first] : first < 80n ? [1n, first - 40n] : [2n, first - 80n];
  return [a, b, ...parts.slice(1)].join('.');
}

/** Magnitude of a positive, minimally encoded INTEGER of at most maxLen octets. */
function derPositiveInt(e, maxLen) {
  let v = e?.value;
  if (!e || e.tag !== TAG.INTEGER || v.length === 0) certErr('malformed INTEGER');
  if (v[0] & 0x80) certErr('negative INTEGER');
  if (v.length > 1 && v[0] === 0 && !(v[1] & 0x80)) certErr('INTEGER is not minimally encoded');
  if (v[0] === 0) v = v.subarray(1);
  if (v.length === 0 || v.length > maxLen || (v.length === 1 && v[0] === 0)) certErr('INTEGER out of range');
  return v;
}

function derPositiveIntOrZero(e) {
  if (e.tag === TAG.INTEGER && e.value.length === 1 && e.value[0] === 0) return 0;
  derPositiveInt(e, 4);
  return 1;
}

const DIGITS = /^[0-9]+$/;
function derTime(e) {
  const s = String.fromCharCode(...(e?.value ?? []));
  let year;
  let t;
  if (e?.tag === TAG.UTC_TIME && s.length === 13 && s[12] === 'Z' && DIGITS.test(s.slice(0, 12))) {
    year = Number(s.slice(0, 2));
    year += year >= 50 ? 1900 : 2000;
    t = s.slice(2);
  } else if (e?.tag === TAG.GEN_TIME && s.length === 15 && s[14] === 'Z' && DIGITS.test(s.slice(0, 14))) {
    year = Number(s.slice(0, 4));
    t = s.slice(4);
  } else {
    certErr('unsupported certificate time encoding');
  }
  const [mon, day, hh, mm, ss] = [0, 2, 4, 6, 8].map((i) => Number(t.slice(i, i + 2)));
  if (mon < 1 || mon > 12 || day < 1 || day > 31 || hh > 23 || mm > 59 || ss > 59) certErr('certificate time out of range');
  // Set the full year with the month and day in one call: Date.UTC maps years
  // 0-99 to 19xx, and 1900 is not a leap year while year 0 is (as in Go).
  const d = new Date(Date.UTC(2000, 0, 1, hh, mm, ss));
  d.setUTCFullYear(year, mon - 1, day);
  if (d.getUTCDate() !== day) certErr('certificate time out of range');
  return d.getTime();
}

/** Validates a Name and returns its single CN ('' if none). */
function derName(e) {
  if (e?.tag !== TAG.SEQUENCE) certErr('malformed Name');
  let cn = '';
  let cnCount = 0;
  for (const rdn of derChildren(e.value)) {
    if (rdn.tag !== TAG.SET) certErr('malformed Name');
    const atvs = derChildren(rdn.value);
    if (atvs.length === 0) certErr('malformed Name');
    for (const atv of atvs) {
      if (atv.tag !== TAG.SEQUENCE) certErr('malformed Name');
      const kv = derChildren(atv.value);
      if (kv.length !== 2 || (kv[1].tag !== TAG.PRINTABLE && kv[1].tag !== TAG.UTF8)) certErr('unsupported Name attribute');
      if (derOID(kv[0]) === OID_COMMON_NAME) {
        // Raw bytes as a binary string: the CN is compared byte for byte (as in
        // Go), never decoded, so a BOM or invalid UTF-8 cannot alias a name.
        cn = String.fromCharCode(...kv[1].value);
        cnCount++;
      }
    }
  }
  if (cnCount > 1) certErr('Name has more than one common name');
  return cn;
}

function derBitString(e) {
  if (e?.tag !== TAG.BIT_STRING || e.value.length === 0 || e.value[0] > 7) certErr('malformed BIT STRING');
  const unused = e.value[0];
  const data = e.value.subarray(1);
  if (unused > 0 && (data.length === 0 || data[data.length - 1] & ((1 << unused) - 1))) certErr('malformed BIT STRING');
  return { unused, data };
}

/** Converts a DER ECDSA-Sig-Value to raw r || s. */
function ecdsaSigToRaw(der) {
  let seq;
  let ints;
  try {
    seq = derExpect(der, TAG.SEQUENCE);
    ints = derChildren(seq.value);
  } catch {
    certErr('malformed ECDSA signature');
  }
  if (seq.rest.length !== 0 || ints.length !== 2) certErr('malformed ECDSA signature');
  const out = new Uint8Array(64);
  ints.forEach((e, i) => {
    let v;
    try {
      v = derPositiveInt(e, 32);
    } catch {
      certErr('malformed ECDSA signature');
    }
    out.set(v, i * 32 + 32 - v.length);
  });
  return out;
}

function parseExtensions(c, wrapper) {
  let seq;
  try {
    seq = derExpect(wrapper, TAG.SEQUENCE);
  } catch {
    certErr('malformed extensions');
  }
  if (seq.rest.length !== 0) certErr('malformed extensions');
  const exts = derChildren(seq.value);
  if (exts.length === 0) certErr('malformed extensions');
  const seen = new Set();
  for (const ext of exts) {
    if (ext.tag !== TAG.SEQUENCE) certErr('malformed extension');
    const parts = derChildren(ext.value);
    let critical = false;
    let value;
    if (parts.length === 2 && parts[1].tag === TAG.OCTET_STRING) {
      value = parts[1];
    } else if (parts.length === 3 && parts[1].tag === TAG.BOOLEAN && parts[1].value.length === 1 && parts[1].value[0] === 0xff && parts[2].tag === TAG.OCTET_STRING) {
      critical = true;
      value = parts[2];
    } else {
      certErr('malformed extension');
    }
    const oid = derOID(parts[0]);
    if (seen.has(oid)) certErr('certificate has a duplicate extension');
    seen.add(oid);
    if (critical && oid !== OID_BASIC_CONSTRAINTS && oid !== OID_KEY_USAGE) certErr('PCK chain certificate has an unknown critical extension');
    if (oid === OID_BASIC_CONSTRAINTS) {
      let bc;
      try {
        bc = derExpect(value.value, TAG.SEQUENCE);
      } catch {
        certErr('malformed basicConstraints');
      }
      if (bc.rest.length !== 0) certErr('malformed basicConstraints');
      const items = derChildren(bc.value);
      let i = 0;
      if (i < items.length && items[i].tag === TAG.BOOLEAN) {
        if (!(items[i].value.length === 1 && items[i].value[0] === 0xff)) certErr('malformed basicConstraints');
        c.isCA = true;
        i++;
      }
      if (i < items.length) {
        derPositiveIntOrZero(items[i]);
        i++;
      }
      if (i !== items.length) certErr('malformed basicConstraints');
    } else if (oid === OID_KEY_USAGE) {
      let ku;
      let bits;
      try {
        ku = derNext(value.value);
        bits = derBitString(ku).data;
      } catch {
        certErr('malformed keyUsage');
      }
      if (ku.rest.length !== 0 || bits.length === 0) certErr('malformed keyUsage');
      c.hasKeyUsage = true;
      c.digitalSig = (bits[0] & 0x80) !== 0;
      c.keyCertSign = (bits[0] & 0x04) !== 0;
    } else if (oid === OID_SGX_EXTENSION) {
      c.hasSGXExt = true;
    }
  }
}

/** Parses a certificate in the strict Intel PCK profile (throws DCAPError 'chain'). */
export function parsePCKCert(der) {
  const cert = derExpect(der, TAG.SEQUENCE);
  if (cert.rest.length !== 0) certErr('certificate has trailing data');
  const top = derChildren(cert.value);
  if (top.length !== 3 || top[0].tag !== TAG.SEQUENCE || !equalBytes(top[1].raw, DER_ECDSA_WITH_SHA256)) {
    certErr('certificate is not an ECDSA-SHA256 X.509 certificate');
  }
  let bs;
  try {
    bs = derBitString(top[2]);
  } catch {
    certErr('malformed certificate signature');
  }
  if (bs.unused !== 0) certErr('malformed certificate signature');
  const c = {
    raw: der, tbs: top[0].raw, sig: ecdsaSigToRaw(bs.data),
    isCA: false, hasKeyUsage: false, keyCertSign: false, digitalSig: false, hasSGXExt: false,
  };
  const f = derChildren(top[0].value);
  if (f.length !== 8 || !equalBytes(f[0].raw, DER_VERSION_3)) certErr('certificate is not a v3 certificate in the Intel profile');
  derPositiveInt(f[1], MAX_SERIAL_BYTES);
  if (!equalBytes(f[2].raw, DER_ECDSA_WITH_SHA256)) certErr('certificate signature algorithm mismatch');
  derName(f[3]);
  c.issuer = f[3].raw;
  if (f[4].tag !== TAG.SEQUENCE) certErr('malformed validity');
  const validity = derChildren(f[4].value);
  if (validity.length !== 2) certErr('malformed validity');
  c.notBefore = derTime(validity[0]);
  c.notAfter = derTime(validity[1]);
  c.subjectCN = derName(f[5]);
  c.subject = f[5].raw;
  if (f[6].raw.length !== DER_P256_SPKI_PREFIX.length + 64 || !equalBytes(f[6].raw.subarray(0, DER_P256_SPKI_PREFIX.length), DER_P256_SPKI_PREFIX)) {
    certErr('certificate public key is not an uncompressed ECDSA P-256 key');
  }
  c.point = f[6].raw.subarray(DER_P256_SPKI_PREFIX.length - 1); // 0x04 || X || Y
  if (f[7].tag !== TAG.CTX3) certErr('certificate extensions missing');
  parseExtensions(c, f[7].value);
  return c;
}

const ECDSA_P256 = { name: 'ECDSA', namedCurve: 'P-256' };
const ECDSA_SHA256 = { name: 'ECDSA', hash: 'SHA-256' };

/** Imports an uncompressed P-256 point; throws DCAPError(code) if it is not on the curve. */
async function importPoint(point, code, what) {
  try {
    return await subtle().importKey('raw', point, ECDSA_P256, false, ['verify']);
  } catch {
    return fail(code, `${what} is not a valid P-256 point`);
  }
}

async function certSignedBy(cert, issuer) {
  if (!equalBytes(cert.issuer, issuer.subject)) return false;
  return subtle().verify(ECDSA_SHA256, issuer.key, cert.sig, cert.tbs);
}

async function withKey(cert) {
  cert.key = await importPoint(cert.point, DCAP_ERR.CHAIN, 'certificate public key');
  return cert;
}

const PEM_BEGIN = '-----BEGIN CERTIFICATE-----';
const PEM_END = '-----END CERTIFICATE-----';
const BASE64_LINE = /^[A-Za-z0-9+/=]+$/;
/** Canonical, padded base64 (matches Go's base64.StdEncoding.Strict plus re-encoding). */
function strictBase64(s) {
  if (s.length === 0 || s.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(s)) {
    fail(DCAP_ERR.CHAIN, 'PCK certificate chain contains non-canonical base64');
  }
  const bin = globalThis.atob(s);
  if (bin.length === 0 || globalThis.btoa(bin) !== s) fail(DCAP_ERR.CHAIN, 'PCK certificate chain contains non-canonical base64');
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Strict PEM CERTIFICATE framing: lines end in LF or CRLF, blank lines may
 * separate blocks, BEGIN/END lines are exact, body lines hold only base64
 * characters, and the base64 is canonical and padded. Trailing NUL bytes are ignored.
 */
export function parsePEMChain(pemBytes) {
  let end = pemBytes.length;
  while (end > 0 && pemBytes[end - 1] === 0) end--;
  const text = String.fromCharCode(...pemBytes.subarray(0, end));
  const certs = [];
  let body = '';
  let inBlock = false;
  for (let line of text.split('\n')) {
    if (line.endsWith('\r')) line = line.slice(0, -1);
    if (!inBlock && line === '') continue;
    if (!inBlock && line === PEM_BEGIN) {
      inBlock = true;
      body = '';
    } else if (inBlock && line === PEM_END) {
      certs.push(strictBase64(body));
      inBlock = false;
    } else if (inBlock && line !== '' && BASE64_LINE.test(line)) {
      body += line;
    } else {
      fail(DCAP_ERR.CHAIN, 'PCK certificate chain contains malformed or non-certificate PEM data');
    }
  }
  if (inBlock) fail(DCAP_ERR.CHAIN, 'PCK certificate chain has an unterminated PEM block');
  return certs;
}

let pinnedRootPromise;
/** The pinned Intel SGX Root CA, parsed with its key imported. */
export async function pinnedIntelRoot() {
  if (!pinnedRootPromise) {
    pinnedRootPromise = (async () => {
      const der = base64ToBytes(INTEL_SGX_ROOT_CA_DER_B64);
      const sum = new Uint8Array(await subtle().digest('SHA-256', der));
      if (toHex(sum) !== INTEL_SGX_ROOT_CA_SHA256) throw new Error('embedded Intel SGX Root CA fingerprint mismatch');
      return withKey(parsePCKCert(der));
    })();
    // A failed load (e.g. no Web Crypto in an insecure context) is retried next call.
    pinnedRootPromise.catch(() => {
      pinnedRootPromise = undefined;
    });
  }
  return pinnedRootPromise;
}

function checkValidity(cert, nowMs, label) {
  if (!Number.isFinite(nowMs)) certErr('verification time is not a finite number');
  if (nowMs < cert.notBefore || nowMs > cert.notAfter) certErr(`${label} certificate is outside its validity window`);
}

export async function verifyPCKChainWithRoot(chainPEM, root, nowMs) {
  const ders = parsePEMChain(chainPEM);
  if (ders.length !== 2 && ders.length !== 3) {
    certErr(`PCK certificate chain must be leaf, PCK CA, and optionally the root (got ${ders.length} certificates)`);
  }
  if (ders.length === 3 && !equalBytes(ders[2], root.raw)) {
    certErr('embedded root certificate does not match the pinned Intel SGX Root CA');
  }
  const leaf = parsePCKCert(ders[0]);
  const ca = parsePCKCert(ders[1]);
  await withKey(leaf);
  await withKey(ca);
  if (!ca.isCA || !ca.hasKeyUsage || !ca.keyCertSign || !PCK_CA_CNS.has(ca.subjectCN)) {
    certErr('PCK chain intermediate is not an Intel SGX PCK Platform/Processor CA');
  }
  if (leaf.isCA || leaf.subjectCN !== PCK_LEAF_CN || !leaf.hasSGXExt || (leaf.hasKeyUsage && !leaf.digitalSig)) {
    certErr('PCK chain leaf is not an Intel SGX PCK certificate');
  }
  checkValidity(leaf, nowMs, 'PCK leaf');
  checkValidity(ca, nowMs, 'PCK CA');
  checkValidity(root, nowMs, 'Intel SGX Root CA');
  if (!(await certSignedBy(ca, root))) certErr('PCK CA certificate is not signed by the pinned Intel SGX Root CA');
  if (!(await certSignedBy(leaf, ca))) certErr('PCK leaf certificate is not signed by the PCK CA');
  return leaf;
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
  if (body.subarray(MRSIGNERSEAM_OFFSET, MRSIGNERSEAM_OFFSET + MEASUREMENT_SIZE).some((b) => b !== 0)) {
    fail(DCAP_ERR.TD_POLICY, 'TD report MRSIGNERSEAM is non-zero (TDX module not signed by Intel)');
  }
  if (body[TD_ATTR_OFFSET] & 0x01) fail(DCAP_ERR.TD_POLICY, 'TD is a debug TD (TDATTRIBUTES.DEBUG=1); its memory is readable by the host');
  // Bits 1-7 are reserved TD-under-debug bits; bit 29 (byte 3, 0x20) is MIGRATABLE.
  if (body[TD_ATTR_OFFSET] & 0xfe) fail(DCAP_ERR.TD_POLICY, 'TD report TDATTRIBUTES has reserved TUD bits set');
  if (body[TD_ATTR_OFFSET + 3] & 0x20) fail(DCAP_ERR.TD_POLICY, 'TD is migratable (TDATTRIBUTES.MIGRATABLE=1); a migration TD could export its state');
  if (body.subarray(SEAM_ATTR_OFFSET, SEAM_ATTR_OFFSET + 8).some((b) => b !== 0)) {
    fail(DCAP_ERR.TD_POLICY, 'TD report SEAMATTRIBUTES is non-zero');
  }
}

/**
 * Verifies a TDX quote against Intel DCAP with the given parsed root (from
 * pinnedIntelRoot or, in tests only, a test root via parseTestRoot).
 */
export async function verifyDCAPQuoteWithRoot(input, root, nowMs) {
  // Verify and report from one private copy, so a caller mutating its buffer
  // during the awaits below cannot change what was verified.
  const raw = input instanceof Uint8Array ? Uint8Array.from(input) : input;
  const q = parseTDXQuote(raw);
  const leaf = await verifyPCKChainWithRoot(q.pckChainPEM, root, nowMs);
  if (!(await subtle().verify(ECDSA_SHA256, leaf.key, q.qeReportSig, q.qeReport))) {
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
  const attKey = await importPoint(point, DCAP_ERR.ATTESTATION_KEY, 'attestation key');
  if (!(await subtle().verify(ECDSA_SHA256, attKey, q.quoteSig, q.signedData))) {
    fail(DCAP_ERR.QUOTE_SIGNATURE, 'TDX quote ECDSA-P256 signature does not verify under attestation key');
  }
  checkTDPolicy(q.tdBody);
  const rootSha256 = toHex(new Uint8Array(await subtle().digest('SHA-256', root.raw)));
  return { version: q.version, reportData: q.reportData, measurements: q.measurements, rootSha256 };
}

/** Parses a DER root certificate in the strict profile and imports its key (tests use this for test roots). */
export async function parseRoot(der) {
  return withKey(parsePCKCert(der));
}
