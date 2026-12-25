// Synthetic Hop-2 evidence for tests. Every key here is generated at test
// time and discarded; nothing is real evidence, and no name, certificate or
// claim identifies any real platform, host or operator. Certificate common
// names imitate Intel's PCK profile (the verifier checks them) under an
// organization that says it is a synthetic test CA.
import { webcrypto as crypto } from 'node:crypto';

const subtle = crypto.subtle;
const enc = new TextEncoder();

export const hex = (b) => Buffer.from(b).toString('hex');
export const unhex = (h) => new Uint8Array(Buffer.from(h, 'hex'));
export const b64 = (b) => Buffer.from(b).toString('base64');
export const b64url = (b) => Buffer.from(b).toString('base64url');
export const sha256 = async (b) => new Uint8Array(await subtle.digest('SHA-256', typeof b === 'string' ? enc.encode(b) : b));
export const concat = (...p) => {
  const out = new Uint8Array(p.reduce((n, x) => n + x.length, 0));
  let o = 0;
  for (const x of p) {
    out.set(x, o);
    o += x.length;
  }
  return out;
};

// ---- DER encoding ----
function len(n) {
  if (n < 0x80) return [n];
  const bytes = [];
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return [0x80 | bytes.length, ...bytes];
}
export const tlv = (tag, content) => concat(new Uint8Array([tag, ...len(content.length)]), content);
export const seq = (...c) => tlv(0x30, concat(...c));
const set = (...c) => tlv(0x31, concat(...c));
const oid = (h) => tlv(0x06, unhex(h));
const utf8 = (s) => tlv(0x0c, enc.encode(s));
const octet = (b) => tlv(0x04, b);
const bitstring = (b, unused = 0) => tlv(0x03, concat(new Uint8Array([unused]), b));
const ctx = (n, c) => tlv(0xa0 | n, c);
function intBytes(b) {
  let s = 0;
  while (s < b.length - 1 && b[s] === 0) s++;
  b = b.subarray(s);
  return tlv(0x02, b[0] & 0x80 ? concat(new Uint8Array([0]), b) : b);
}
const int = (n) => {
  const bytes = [];
  do {
    bytes.unshift(n & 0xff);
    n = Math.floor(n / 256);
  } while (n > 0);
  return intBytes(new Uint8Array(bytes));
};
function utcTime(ms) {
  const d = new Date(ms);
  const p = (x) => String(x).padStart(2, '0');
  return tlv(0x17, enc.encode(`${p(d.getUTCFullYear() % 100)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`));
}

const OIDS = {
  ecPublicKey: '2a8648ce3d0201',
  p256: '2a8648ce3d030107',
  p384: '2b81040022',
  ecdsaSHA256: '2a8648ce3d040302',
  ecdsaSHA384: '2a8648ce3d040303',
  cn: '550403',
  o: '55040a',
  basicConstraints: '551d13',
  keyUsage: '551d0f',
  sgx: '2a864886f84d010d01',
};
export const KU = { digitalSignature: 0x80, keyCertSign: 0x04, cRLSign: 0x02 };

export const name = (cn, o = 'Synthetic Test CA (not Intel)') => seq(set(seq(oid(OIDS.cn), utf8(cn))), set(seq(oid(OIDS.o), utf8(o))));

// ---- keys and signatures ----
export async function keyPair(curve = 'P-256') {
  const kp = await subtle.generateKey({ name: 'ECDSA', namedCurve: curve }, true, ['sign', 'verify']);
  return { ...kp, curve, point: new Uint8Array(await subtle.exportKey('raw', kp.publicKey)) };
}

export async function signRaw(key, data, hash = 'SHA-256') {
  if (key.rsa) return new Uint8Array(await subtle.sign({ name: 'RSASSA-PKCS1-v1_5' }, key.privateKey, data));
  return new Uint8Array(await subtle.sign({ name: 'ECDSA', hash }, key.privateKey, data));
}

export async function rsaKeyPair() {
  const kp = await subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  return { ...kp, rsa: true, spki: new Uint8Array(await subtle.exportKey('spki', kp.publicKey)) };
}

function rawToDer(raw) {
  const h = raw.length / 2;
  return seq(intBytes(raw.subarray(0, h)), intBytes(raw.subarray(h)));
}

function spki(point) {
  const curveOID = point.length === 65 ? OIDS.p256 : OIDS.p384;
  return seq(seq(oid(OIDS.ecPublicKey), oid(curveOID)), bitstring(point));
}

function keyUsageExt(bits) {
  // Unused trailing bits in the single KeyUsage octet.
  let unused = 0;
  while (unused < 7 && !(bits & (1 << unused))) unused++;
  return seq(oid(OIDS.keyUsage), tlv(0x01, new Uint8Array([0xff])), octet(bitstring(new Uint8Array([bits]), unused)));
}

const basicConstraintsExt = (ca, pathLen) => seq(oid(OIDS.basicConstraints), tlv(0x01, new Uint8Array([0xff])),
  octet(ca ? seq(tlv(0x01, new Uint8Array([0xff])), ...(pathLen === undefined ? [] : [int(pathLen)])) : seq()));

/** An X.509 v3 certificate. `signer` is the issuer key pair; `hash` picks ecdsa-with-SHA256/384. */
export async function makeCert({ serial, issuer, subject, notBefore, notAfter, point, spkiDER, signer, hash = 'SHA-256', ca = false, pathLen, ku, extraExts = [], version = 2 }) {
  const alg = signer.rsa ? seq(oid('2a864886f70d01010b'), tlv(0x05, new Uint8Array(0))) : seq(oid(hash === 'SHA-256' ? OIDS.ecdsaSHA256 : OIDS.ecdsaSHA384));
  const exts = [basicConstraintsExt(ca, pathLen)];
  if (ku !== undefined) exts.push(keyUsageExt(ku));
  exts.push(...extraExts);
  const tbs = seq(
    ctx(0, int(version)),
    intBytes(unhex(serial)),
    alg,
    issuer,
    seq(utcTime(notBefore), utcTime(notAfter)),
    subject,
    spkiDER || spki(point),
    ctx(3, seq(...exts)),
  );
  const sig = await signRaw(signer, tbs, hash);
  return seq(tbs, alg, bitstring(signer.rsa ? sig : rawToDer(sig)));
}

export async function makeCRL({ issuer, thisUpdate, nextUpdate, revoked = [], signer, hash = 'SHA-256' }) {
  const alg = seq(oid(hash === 'SHA-256' ? OIDS.ecdsaSHA256 : OIDS.ecdsaSHA384));
  const parts = [int(1), alg, issuer, utcTime(thisUpdate), utcTime(nextUpdate)];
  if (revoked.length) parts.push(seq(...revoked.map((s) => seq(intBytes(unhex(s)), utcTime(thisUpdate)))));
  const tbs = seq(...parts);
  const sig = await signRaw(signer, tbs, hash);
  return seq(tbs, alg, bitstring(rawToDer(sig)));
}

function sgxExtension({ fmspc, pceID, cpuSVN, pceSVN }) {
  const comps = cpuSVN.map((v, i) => seq(oid(`${OIDS.sgx}02${(i + 1).toString(16).padStart(2, '0')}`), int(v)));
  comps.push(seq(oid(`${OIDS.sgx}0211`), int(pceSVN)));
  comps.push(seq(oid(`${OIDS.sgx}0212`), octet(new Uint8Array(cpuSVN))));
  const value = seq(
    seq(oid(`${OIDS.sgx}01`), octet(new Uint8Array(16).fill(0x5a))),
    seq(oid(`${OIDS.sgx}02`), seq(...comps)),
    seq(oid(`${OIDS.sgx}03`), octet(unhex(pceID))),
    ...(fmspc ? [seq(oid(`${OIDS.sgx}04`), octet(unhex(fmspc)))] : []),
  );
  return seq(oid(OIDS.sgx), octet(value));
}

const pem = (der) => `-----BEGIN CERTIFICATE-----\n${b64(der).match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;

// ---- constants ----
export const NOW = Date.UTC(2026, 11, 25, 12, 0, 0);
const YEAR = 365 * 24 * 3600 * 1000;
const DAY = 24 * 3600 * 1000;
const T0 = Date.UTC(2026, 0, 1);
const QE_VENDOR = '939a7233f79c4ca9940a0db3957f0607';
const TD_QE_MRSIGNER = 'dc9e2a7c6f948f17474e34a7fc43ed030f7c1563f1babddf6340c82e0e54a8c5';
export const PLATFORM = { fmspc: '00a06f000000', pceID: '0000', cpuSVN: [5, 4, 2, 2, 4, 1, 0, 5, 0, 0, 0, 0, 0, 0, 0, 0], pceSVN: 13 };
export const TEE_TCB_SVN = [3, 1, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

/** The synthetic Intel side: root, PCK CA, PCK leaf, TCB signer and their keys. */
export async function makeIntel(opts = {}) {
  const rootKey = await keyPair();
  const caKey = await keyPair();
  const leafKey = await keyPair();
  const tcbKey = await keyPair();
  const rootName = name('Synthetic SGX Root CA');
  const caName = name('Intel SGX PCK Platform CA');
  const rootDER = await makeCert({ serial: '01', issuer: rootName, subject: rootName, notBefore: T0, notAfter: T0 + 10 * YEAR, point: rootKey.point, signer: rootKey, ca: true, ku: KU.keyCertSign | KU.cRLSign });
  const caDER = await makeCert({ serial: '3039', issuer: rootName, subject: caName, notBefore: T0, notAfter: T0 + 10 * YEAR, point: caKey.point, signer: rootKey, ca: true, ku: KU.keyCertSign | KU.cRLSign });
  const leafSerial = opts.leafSerial || '4bc9237e29affe149f32489749c35e155f0ad58e';
  const leafDER = await makeCert({
    serial: leafSerial, issuer: caName, subject: name('Intel SGX PCK Certificate'), notBefore: T0, notAfter: T0 + 7 * YEAR,
    point: leafKey.point, signer: caKey, ku: KU.digitalSignature, extraExts: [sgxExtension(opts.platform || PLATFORM)],
  });
  const tcbDER = await makeCert({ serial: '0a0b', issuer: rootName, subject: name('Intel SGX TCB Signing'), notBefore: T0, notAfter: T0 + 7 * YEAR, point: tcbKey.point, signer: rootKey, ku: KU.digitalSignature });
  return { rootKey, caKey, leafKey, tcbKey, rootName, caName, rootDER, caDER, leafDER, tcbDER, leafSerial, caSerial: '3039' };
}

/** A signed TDX v4 quote under the synthetic Intel side. */
export async function makeQuote(intel, { reportData, mrtd, rtmr, tdAttributes, teeTCBSVN = TEE_TCB_SVN }) {
  const header = new Uint8Array(48);
  header.set([4, 0, 2, 0, 0x81, 0, 0, 0], 0);
  header.set(unhex(QE_VENDOR), 12);
  const body = new Uint8Array(584);
  body.set(teeTCBSVN, 0);
  body.set(tdAttributes || [0, 0, 0, 0x10, 0, 0, 0, 0], 120);
  body.set([0xe7, 0x18, 0x06, 0, 0, 0, 0, 0], 128);
  body.set(unhex(mrtd), 136);
  rtmr.forEach((r, i) => body.set(unhex(r), 328 + 48 * i));
  body.set(reportData, 520);
  const signed = concat(header, body);
  const attKey = await keyPair();
  const attPub = attKey.point.subarray(1);
  const quoteSig = await signRaw(attKey, signed);
  const qeAuth = new Uint8Array(32).fill(7);
  const qe = new Uint8Array(384);
  qe[48] = 0x11;
  qe.set(unhex(TD_QE_MRSIGNER), 128);
  qe.set([2, 0], 256);
  qe.set([4, 0], 258);
  qe.set(await sha256(concat(attPub, qeAuth)), 320);
  const qeSig = await signRaw(intel.leafKey, qe);
  const chain = enc.encode(pem(intel.leafDER) + pem(intel.caDER) + pem(intel.rootDER));
  const u16 = (n) => new Uint8Array([n & 0xff, n >> 8]);
  const u32 = (n) => new Uint8Array([n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff, n >>> 24]);
  const certData = concat(qe, qeSig, u16(qeAuth.length), qeAuth, u16(5), u32(chain.length), chain);
  const sigData = concat(quoteSig, attPub, u16(6), u32(certData.length), certData);
  return concat(signed, u32(sigData.length), sigData);
}

const ISO = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');

/** Intel collateral for the synthetic platform; options change statuses and revocations. */
export async function makeCollateral(intel, opts = {}) {
  const issueDate = ISO(opts.issueDate ?? NOW - 5 * DAY);
  const nextUpdate = ISO(opts.nextUpdate ?? NOW + 25 * DAY);
  const evalNum = opts.tcbEvaluationDataNumber ?? 20;
  const comps = (a) => a.map((svn) => ({ svn }));
  const tcbInfo = {
    id: 'TDX', version: 3, issueDate, nextUpdate, fmspc: opts.fmspc ?? PLATFORM.fmspc, pceId: '0000', tcbType: 0, tcbEvaluationDataNumber: evalNum,
    tdxModule: { mrsigner: '0'.repeat(96), attributes: '0000000000000000', attributesMask: 'FFFFFFFFFFFFFFFF' },
    tdxModuleIdentities: [{
      id: 'TDX_01', mrsigner: '0'.repeat(96), attributes: '0000000000000000', attributesMask: 'FFFFFFFFFFFFFFFF',
      tcbLevels: [{ tcb: { isvsvn: 3 }, tcbDate: '2026-01-01T00:00:00Z', tcbStatus: opts.moduleStatus ?? 'UpToDate' }],
    }],
    tcbLevels: [
      { tcb: { sgxtcbcomponents: comps(PLATFORM.cpuSVN), pcesvn: 13, tdxtcbcomponents: comps([0, 0, opts.platformTdxSvn2 ?? 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) }, tcbDate: '2026-01-01T00:00:00Z', tcbStatus: opts.platformStatus ?? 'UpToDate', advisoryIDs: opts.advisoryIDs },
      { tcb: { sgxtcbcomponents: comps(new Array(16).fill(0)), pcesvn: 0, tdxtcbcomponents: comps(new Array(16).fill(0)) }, tcbDate: '2025-01-01T00:00:00Z', tcbStatus: 'OutOfDate', advisoryIDs: ['INTEL-SA-00000'] },
    ],
  };
  const qeIdentity = {
    id: 'TD_QE', version: 2, issueDate, nextUpdate, tcbEvaluationDataNumber: opts.qeEvaluationDataNumber ?? evalNum,
    miscselect: '00000000', miscselectMask: 'FFFFFFFF', attributes: '11000000000000000000000000000000', attributesMask: 'FBFFFFFFFFFFFFFF0000000000000000',
    mrsigner: TD_QE_MRSIGNER.toUpperCase(), isvprodid: 2, tcbLevels: [{ tcb: { isvsvn: 4 }, tcbDate: '2026-01-01T00:00:00Z', tcbStatus: opts.qeStatus ?? 'UpToDate' }],
  };
  const signedJSON = async (member, obj) => {
    const text = JSON.stringify(obj);
    const sig = await signRaw(opts.tcbSigner || intel.tcbKey, enc.encode(text));
    return enc.encode(`{"${member}":${text},"signature":"${hex(sig)}"}`);
  };
  const crlNext = opts.crlNextUpdate ?? NOW + 25 * DAY;
  return {
    tcbInfo: await signedJSON('tcbInfo', tcbInfo),
    tcbInfoIssuerChain: pem(intel.tcbDER) + pem(intel.rootDER),
    qeIdentity: await signedJSON('enclaveIdentity', qeIdentity),
    qeIdentityIssuerChain: pem(intel.tcbDER) + pem(intel.rootDER),
    pckCRL: await makeCRL({ issuer: intel.caName, thisUpdate: NOW - 5 * DAY, nextUpdate: crlNext, revoked: opts.revokeLeaf ? ['3039', intel.leafSerial] : ['3039'], signer: intel.caKey }),
    rootCRL: await makeCRL({ issuer: intel.rootName, thisUpdate: NOW - 5 * DAY, nextUpdate: crlNext, revoked: opts.revokeCA ? [intel.caSerial] : [], signer: intel.rootKey }),
  };
}

/** The synthetic NVIDIA side: root key, intermediate, signing leaf, JWKS and root CRL. */
export async function makeNvidia(opts = {}) {
  const rootKey = await keyPair('P-384');
  // NVIDIA's real intermediate holds an RSA key and signs its leaves with RSA.
  const intKey = opts.rsaIntermediate ? await rsaKeyPair() : await keyPair('P-384');
  const leafKey = await keyPair('P-384');
  const o = 'Synthetic Test CA (not NVIDIA)';
  const rootName = name('Synthetic NRAS Root CA', o);
  const intName = name('Synthetic NRAS Intermediate', o);
  const rootDER = await makeCert({ serial: '01', issuer: rootName, subject: rootName, notBefore: T0, notAfter: T0 + 10 * YEAR, point: rootKey.point, signer: rootKey, hash: 'SHA-384', ca: true, pathLen: opts.rootPathLen, ku: KU.keyCertSign | KU.cRLSign });
  const intDER = await makeCert({ serial: '7777', issuer: rootName, subject: intName, notBefore: T0, notAfter: T0 + 5 * YEAR, point: intKey.point, spkiDER: intKey.spki, signer: rootKey, hash: 'SHA-384', ca: true, pathLen: opts.intPathLen, ku: KU.keyCertSign | KU.cRLSign });
  const leafDER = await makeCert({ serial: '8888', issuer: intName, subject: name('Synthetic NRAS Signing', o), notBefore: opts.leafNotBefore ?? T0, notAfter: opts.leafNotAfter ?? T0 + 2 * YEAR, point: leafKey.point, signer: intKey, hash: 'SHA-384', ca: Boolean(opts.leafCA), ku: opts.leafKU ?? KU.digitalSignature });
  const kid = 'synthetic-nras-kid';
  const x5c = opts.withRoot ? [leafDER, intDER, rootDER] : [leafDER, intDER];
  const jwks = enc.encode(JSON.stringify({ keys: [{ kty: 'EC', kid, crv: 'P-384', x5c: x5c.map(b64) }] }));
  const rootCRL = await makeCRL({ issuer: rootName, thisUpdate: NOW - 5 * DAY, nextUpdate: opts.crlNextUpdate ?? NOW + 25 * DAY, revoked: opts.revokeIntermediate ? ['7777'] : ['1234'], signer: rootKey, hash: 'SHA-384' });
  return { rootKey, intKey, leafKey, kid, jwks, rootCRL, rootKeysHex: [hex(rootKey.point)] };
}

export async function jwt(nvidia, payload, { kid = nvidia.kid, key = nvidia.leafKey, alg = 'ES384' } = {}) {
  const h = b64url(enc.encode(JSON.stringify({ alg, kid, typ: 'JWT' })));
  const p = b64url(enc.encode(JSON.stringify(payload)));
  const sig = await signRaw(key, enc.encode(`${h}.${p}`), 'SHA-384');
  return `${h}.${p}.${b64url(sig)}`;
}

export const GPU_CLAIMS = Object.freeze({
  measres: 'success', dbgstat: 'disabled', secboot: true, hwmodel: 'SYNTHETIC GPU', ueid: '1',
  'x-nvidia-gpu-driver-version': '1.0.0', 'x-nvidia-gpu-vbios-version': '0.0.0',
  'x-nvidia-gpu-attestation-report-signature-verified': true, 'x-nvidia-gpu-arch-check': true,
});

/**
 * A complete synthetic evidence bundle and everything needed to verify it.
 * `mutate` hooks let tests change the binding, tokens or envelope before
 * (or after) the quote is signed.
 */
export async function makeEvidence(opts = {}) {
  const intel = opts.intel || (await makeIntel());
  const nvidia = opts.nvidia || (await makeNvidia());
  const layout = opts.layout || 'legacy';
  const nonce = hex(await sha256(`nonce-${opts.seed || 0}`));
  const e2e = b64(await sha256('synthetic e2e public key'));
  const n = await sha256(concat(enc.encode(nonce), enc.encode(e2e)));
  const nHex = hex(n);
  const spkiHex = hex(await sha256('synthetic tls spki'));
  const mrtd = 'b'.repeat(96);
  const rtmr = ['c', 'd', 'e', 'f'].map((c) => c.repeat(96));
  const iat = Math.floor((opts.tokenIssuedAt ?? NOW - 60 * 1000) / 1000);
  const common = { iss: 'https://nras.attestation.nvidia.com', iat, nbf: iat, exp: iat + 3600, eat_nonce: nHex };
  const gpuCount = opts.gpuCount ?? 1;
  const gpuTokens = [];
  const submods = {};
  for (let i = 0; i < gpuCount; i++) {
    const t = await jwt(nvidia, { ...common, ...GPU_CLAIMS, ...(opts.gpuClaims || {}) }, opts.gpuJwtOpts);
    gpuTokens.push(t);
    submods[`GPU-${i}`] = ['DIGEST', ['SHA256', hex(await sha256(t))]];
  }
  const overall = await jwt(nvidia, { ...common, 'x-nvidia-overall-att-result': true, submods, ...(opts.overallClaims || {}) });
  const binding = {
    scheme: 'synthetic', e2e_pubkey_b64: e2e, report_data_layout: layout, nras_nonce_hex: nHex, spki_sha256: spkiHex,
    mrtd, rtmr3: rtmr[3], gpu_count: opts.boundGPUCount ?? gpuCount,
  };
  let first32 = n;
  if (layout === 'workload') {
    Object.assign(binding, {
      workload_id: 'synthetic-workload', workload_config_id: 'synthetic-config', image_digest: hex(await sha256('synthetic image')),
      gpu_evidence_raw_sha256: hex(await sha256('gpu raw')), nvswitch_evidence_raw_sha256: hex(await sha256('nvswitch raw')),
    });
    first32 = await sha256(concat(n, unhex(binding.image_digest), await sha256(binding.workload_id), await sha256(binding.workload_config_id), unhex(binding.gpu_evidence_raw_sha256), unhex(binding.nvswitch_evidence_raw_sha256)));
  }
  const reportData = concat(first32, unhex(spkiHex));
  const quote = await makeQuote(intel, { reportData, mrtd, rtmr, tdAttributes: opts.tdAttributes });
  const verifiedAt = opts.verifiedAt ?? NOW - 60 * 1000;
  const env = {
    v: 1, policy_sha256: 'a'.repeat(64), instance_id: 'synthetic-instance', nonce,
    verified_at: ISO(verifiedAt), expires_at: ISO(verifiedAt + (opts.ttl ?? 10 * 60 * 1000)),
    cpu: { type: 'intel-tdx', quote: b64(quote), tcb_status: 'UpToDate' },
    gpu: [{ type: 'nvidia-eat', token: overall }, ...gpuTokens.map((token) => ({ type: 'nvidia-eat-gpu', token }))],
    binding,
  };
  if (opts.mutate) opts.mutate(env);
  const raw = enc.encode(JSON.stringify(env));
  const digest = hex(await sha256(raw));
  const collateral = opts.collateral === null ? null : await makeCollateral(intel, opts.collateralOpts);
  return { intel, nvidia, env, raw, digest, collateral, quote };
}
