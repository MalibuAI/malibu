/**
 * Intel TCB appraisal of a DCAP-verified TDX quote from Intel's signed
 * collateral (TCB Info, QE Identity, PCK and root CRLs), every piece checked
 * here to the pinned Intel SGX Root CA, as the transport is untrusted.
 * UpToDate passes; the three *Needed statuses pass, labelled; anything else
 * is refused. A server-reported status is ignored.
 */
import { parsePEMChain, parsePCKCert } from './tdx-dcap.mjs';
import {
  parseCertificate,
  parseCRL,
  parsePEM,
  parseSGXExtension,
  isSignedBy,
  isValidAt,
  crlIsValid,
  allows,
  KEY_USAGE,
  fromLowerHex,
  equalBytes,
  OID,
  CLOCK_SKEW_MS,
} from './hop2-x509.mjs';

/** Collateral that cannot be trusted or is stale: the patch level was not appraised. */
export class TCBUnavailable extends Error {
  constructor(detail) {
    super(detail);
    this.name = 'TCBUnavailable';
  }
}

/** Intel's status for this platform is not acceptable. */
export class TCBRejected extends Error {
  constructor(status, detail) {
    super(detail);
    this.name = 'TCBRejected';
    this.status = status;
  }
}

export const ACCEPTED_TCB_STATUSES = Object.freeze(['UpToDate', 'SWHardeningNeeded', 'ConfigurationNeeded', 'ConfigurationAndSWHardeningNeeded']);
const SEVERITY = Object.freeze({
  UpToDate: 0, SWHardeningNeeded: 1, ConfigurationNeeded: 2, ConfigurationAndSWHardeningNeeded: 3,
  OutOfDate: 4, OutOfDateConfigurationNeeded: 5, Revoked: 6,
});

/**
 * The oldest Intel TCB evaluation accepted (same as the Malibu app). TCB Info
 * and QE Identity must both carry it or a newer one, and the same number, so
 * an older signed evaluation cannot be replayed or mixed in.
 */
export const MIN_TCB_EVALUATION_DATA_NUMBER = 20;

/** Plain words for an accepted status. */
export function tcbStatusSummary(status) {
  switch (status) {
    case 'UpToDate': return 'Intel reports this platform’s patch level as up to date.';
    case 'SWHardeningNeeded': return 'Intel reports software hardening is needed; accepted, as Intel advises mitigations in software.';
    case 'ConfigurationNeeded': return 'Intel reports a platform configuration change is needed; accepted.';
    case 'ConfigurationAndSWHardeningNeeded': return 'Intel reports configuration and software hardening are needed; accepted.';
    default: return `Intel reports ${status}.`;
  }
}

// ---- quote fields the appraisal needs ----

const QE_MISCSELECT_OFFSET = 16;
const QE_ATTRIBUTES_OFFSET = 48;
const QE_MRSIGNER_OFFSET = 128;
const QE_ISVPRODID_OFFSET = 256;
const QE_ISVSVN_OFFSET = 258;
const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

/**
 * Reads what the appraisal needs from a quote that src/tdx-dcap.mjs already
 * verified (parsed with its parseTDXQuote): the PCK leaf and CA, the SGX
 * extension, TEE_TCB_SVN, MRSIGNERSEAM, SEAMATTRIBUTES and the QE report.
 */
export function quoteTCBInputs(parsedQuote) {
  // The chain is split and read by the Go-parity parser behind src/tdx-dcap.mjs
  // (the one that verified it). That parser does not keep serial numbers, the
  // SGX extension's contents or a general key, which the CRL checks below
  // need, so src/hop2-x509.mjs reads the same DER too; both must agree on
  // every field they share, or the appraisal is skipped.
  const ders = parsePEMChain(parsedQuote.pckChainPEM);
  if (ders.length < 2) throw new TCBUnavailable('PCK chain is incomplete');
  const [pckLeaf, pckCA] = [ders[0], ders[1]].map((der) => {
    const ours = parseCertificate(der);
    const core = parsePCKCert(der);
    if (!pckFieldsAgree(ours, core)) throw new TCBUnavailable('PCK certificate parsers disagree');
    return ours;
  });
  const body = parsedQuote.tdBody;
  const qe = parsedQuote.qeReport;
  return {
    pckLeaf,
    pckCA,
    pck: parseSGXExtension(pckLeaf),
    teeTCBSVN: Array.from(body.subarray(0, 16)),
    mrSignerSeam: body.slice(64, 112),
    seamAttributes: body.slice(112, 120),
    qe: {
      miscSelect: u32(qe, QE_MISCSELECT_OFFSET),
      attributes: qe.slice(QE_ATTRIBUTES_OFFSET, QE_ATTRIBUTES_OFFSET + 16),
      mrSigner: qe.slice(QE_MRSIGNER_OFFSET, QE_MRSIGNER_OFFSET + 32),
      isvProdID: u16(qe, QE_ISVPRODID_OFFSET),
      isvSVN: u16(qe, QE_ISVSVN_OFFSET),
    },
  };
}

/** The fields src/hop2-x509.mjs and the Go-parity PCK parser both read are identical. */
export function pckFieldsAgree(ours, core) {
  return ours.subjectCN === core.subjectCN && ours.isCA === core.isCA
    && equalBytes(ours.subject, core.subject) && equalBytes(ours.issuer, core.issuer)
    && equalBytes(ours.tbs, core.tbs) && equalBytes(ours.publicKey, core.point)
    && ours.notBefore === core.notBefore && ours.notAfter === core.notAfter
    && ours.extensions.has(OID.sgxExtensions) === core.hasSGXExt;
}

/** Which Intel PCK CA issued the PCK certificate (selects the PCK CRL). */
export function pckCAKind(pckCA) {
  if (pckCA.subjectCN === 'Intel SGX PCK Platform CA') return 'platform';
  if (pckCA.subjectCN === 'Intel SGX PCK Processor CA') return 'processor';
  return '';
}

// ---- signed JSON ----

const isWS = (c) => c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09;

/**
 * The exact bytes of a top-level member's value in a JSON object, or null
 * when the document is not an object or names the key other than once.
 */
export function rawTopLevelMember(bytes, key) {
  const b = bytes;
  let i = 0;
  const skipSpace = () => { while (i < b.length && isWS(b[i])) i++; };
  const skipString = () => {
    if (b[i] !== 0x22) return false;
    i++;
    while (i < b.length) {
      if (b[i] === 0x5c) { i += 2; continue; }
      if (b[i] === 0x22) { i++; return true; }
      i++;
    }
    return false;
  };
  const skipValue = () => {
    skipSpace();
    if (i >= b.length) return false;
    if (b[i] === 0x22) return skipString();
    if (b[i] === 0x7b || b[i] === 0x5b) {
      let depth = 0;
      while (i < b.length) {
        const c = b[i];
        if (c === 0x22) { if (!skipString()) return false; continue; }
        if (c === 0x7b || c === 0x5b) depth++;
        else if (c === 0x7d || c === 0x5d) {
          depth--;
          if (depth === 0) { i++; return true; }
        }
        i++;
      }
      return false;
    }
    while (i < b.length && b[i] !== 0x2c && b[i] !== 0x7d && b[i] !== 0x5d) i++;
    return true;
  };
  const dec = new TextDecoder();
  skipSpace();
  if (b[i] !== 0x7b) return null;
  i++;
  let found = null;
  let count = 0;
  for (;;) {
    skipSpace();
    if (b[i] === 0x7d) break;
    const ks = i;
    if (!skipString()) return null;
    let name;
    try {
      name = JSON.parse(dec.decode(b.subarray(ks, i)));
    } catch {
      return null;
    }
    skipSpace();
    if (b[i] !== 0x3a) return null;
    i++;
    skipSpace();
    const vs = i;
    if (!skipValue()) return null;
    let ve = i;
    while (ve > vs && isWS(b[ve - 1])) ve--;
    if (name === key) {
      count++;
      found = b.subarray(vs, ve);
    }
    skipSpace();
    if (b[i] === 0x2c) { i++; continue; }
    if (b[i] === 0x7d) break;
    return null;
  }
  return count === 1 ? found : null;
}

function parseJSONBytes(bytes) {
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return undefined;
  }
}

/**
 * Verifies the ECDSA P-256 signature over the exact bytes of `member` with
 * the first certificate of the PEM `chain`: an Intel SGX TCB Signing
 * end-entity certificate (KeyUsage with digitalSignature, not a CA) issued by
 * the pinned root, current, and not on the root CRL. Returns the member's bytes.
 */
// Intel issues the TCB Signing certificate directly from the SGX Root CA (no
// intermediate), so the signer must be issued by the pinned root itself.
async function signedBody(body, member, chainPEM, root, rootCRL, nowMs, what) {
  const raw = rawTopLevelMember(body, member);
  const sigRaw = rawTopLevelMember(body, 'signature');
  const sigHex = sigRaw ? parseJSONBytes(sigRaw) : undefined;
  const sig = typeof sigHex === 'string' ? fromLowerHex(sigHex.toLowerCase(), 64) : null;
  if (!raw || !sig) throw new TCBUnavailable(`${what} is malformed`);
  let signer;
  try {
    const pems = parsePEM(chainPEM);
    signer = parseCertificate(pems[0]);
  } catch {
    signer = null;
  }
  const ok = signer
    && signer.subjectCN === 'Intel SGX TCB Signing'
    && signer.keyUsage !== null && allows(signer, KEY_USAGE.digitalSignature)
    && !signer.isCA
    && isValidAt(signer, nowMs)
    && !rootCRL.revokedSerials.has(signer.serial)
    && signer.publicKey.length === 65
    && (await isSignedBy(signer, root));
  if (!ok) throw new TCBUnavailable(`${what} signer does not chain to the Intel SGX Root CA`);
  let verified = false;
  try {
    const key = await globalThis.crypto.subtle.importKey('raw', signer.publicKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    verified = await globalThis.crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, sig, raw);
  } catch {
    verified = false;
  }
  if (!verified) throw new TCBUnavailable(`${what} signature does not verify`);
  return raw;
}

// ---- collateral JSON shape ----

const isInt = (v) => Number.isInteger(v);
const isStr = (v) => typeof v === 'string';
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const svnList = (l) => Array.isArray(l) && l.every((c) => isObj(c) && isInt(c.svn));
const advisories = (v) => v === undefined || v === null || (Array.isArray(v) && v.every(isStr));
const isvLevels = (l) => Array.isArray(l) && l.every((x) => isObj(x) && isObj(x.tcb) && isInt(x.tcb.isvsvn) && isStr(x.tcbStatus) && advisories(x.advisoryIDs));
const moduleShape = (m) => isObj(m) && isStr(m.mrsigner) && isStr(m.attributes) && isStr(m.attributesMask);

function tcbInfoValid(t) {
  return isObj(t) && isStr(t.id) && isInt(t.version) && isStr(t.issueDate) && isStr(t.nextUpdate)
    && isStr(t.fmspc) && isStr(t.pceId) && isInt(t.tcbEvaluationDataNumber)
    && (t.tdxModule === undefined || t.tdxModule === null || moduleShape(t.tdxModule))
    && (t.tdxModuleIdentities === undefined || t.tdxModuleIdentities === null
      || (Array.isArray(t.tdxModuleIdentities) && t.tdxModuleIdentities.every((m) => moduleShape(m) && isStr(m.id) && isvLevels(m.tcbLevels))))
    && Array.isArray(t.tcbLevels)
    && t.tcbLevels.every((l) => isObj(l) && isObj(l.tcb) && svnList(l.tcb.sgxtcbcomponents) && isInt(l.tcb.pcesvn)
      && (l.tcb.tdxtcbcomponents === undefined || l.tcb.tdxtcbcomponents === null || svnList(l.tcb.tdxtcbcomponents))
      && isStr(l.tcbStatus) && advisories(l.advisoryIDs));
}

function qeIdentityValid(q) {
  return isObj(q) && isStr(q.id) && isInt(q.version) && isStr(q.issueDate) && isStr(q.nextUpdate)
    && isInt(q.tcbEvaluationDataNumber) && isStr(q.miscselect) && isStr(q.miscselectMask)
    && isStr(q.attributes) && isStr(q.attributesMask) && isStr(q.mrsigner) && isInt(q.isvprodid) && isvLevels(q.tcbLevels);
}

// ISO 8601 internet date-time without fractional seconds (Foundation's default ISO8601DateFormatter).
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/;
function isoMs(s) {
  if (!isStr(s) || !ISO_RE.test(s)) return NaN;
  return Date.parse(s);
}

function checkCurrent(issue, next, nowMs, what) {
  const issued = isoMs(issue);
  const nextUpdate = isoMs(next);
  if (!(issued <= nowMs + CLOCK_SKEW_MS && nowMs <= nextUpdate + CLOCK_SKEW_MS)) {
    throw new TCBUnavailable(`${what} is expired or not yet valid`);
  }
}

/** `value` equals hex `expected`, both masked by hex `mask` when given. */
function sameMasked(value, expected, mask) {
  const lower = String(expected).toLowerCase();
  const want = fromLowerHex(lower);
  if (!want || want.length !== value.length) return false;
  if (mask === undefined || mask === null) return equalBytes(value, want);
  const m = fromLowerHex(String(mask).toLowerCase());
  if (!m || m.length !== value.length) return false;
  for (let i = 0; i < value.length; i++) if ((value[i] & m[i]) !== (want[i] & m[i])) return false;
  return true;
}

/**
 * Appraises a DCAP-verified quote with Intel collateral.
 *
 * `collateral` = { tcbInfo, qeIdentity, pckCRL, rootCRL } as bytes, plus
 * `tcbInfoIssuerChain` and `qeIdentityIssuerChain` as PEM text.
 * Resolves to { status, advisoryIDs, fmspc, tcbEvaluationDataNumber }.
 * Throws TCBUnavailable (collateral untrusted or stale) or TCBRejected.
 */
export async function appraiseTCB(inputs, collateral, nowMs, rootDER) {
  let root;
  try {
    root = parseCertificate(rootDER);
  } catch {
    throw new TCBUnavailable('pinned root is unreadable');
  }
  let rootCRL;
  let pckCRL;
  try {
    rootCRL = parseCRL(collateral.rootCRL);
  } catch {
    rootCRL = null;
  }
  if (!rootCRL || !(await crlIsValid(rootCRL, root, nowMs))) throw new TCBUnavailable('Intel root CA CRL is not valid');
  try {
    pckCRL = parseCRL(collateral.pckCRL);
  } catch {
    pckCRL = null;
  }
  if (!pckCRL || !(await crlIsValid(pckCRL, inputs.pckCA, nowMs))) throw new TCBUnavailable('Intel PCK CRL is not valid');
  if (rootCRL.revokedSerials.has(inputs.pckCA.serial)) throw new TCBRejected('Revoked', 'the PCK CA certificate is revoked');
  if (pckCRL.revokedSerials.has(inputs.pckLeaf.serial)) throw new TCBRejected('Revoked', 'the platform’s PCK certificate is revoked');

  const tcbBody = await signedBody(collateral.tcbInfo, 'tcbInfo', collateral.tcbInfoIssuerChain, root, rootCRL, nowMs, 'TCB Info');
  const qeBody = await signedBody(collateral.qeIdentity, 'enclaveIdentity', collateral.qeIdentityIssuerChain, root, rootCRL, nowMs, 'QE Identity');
  const tcbInfo = parseJSONBytes(tcbBody);
  if (!tcbInfoValid(tcbInfo)) throw new TCBUnavailable('TCB Info is malformed');
  const qeIdentity = parseJSONBytes(qeBody);
  if (!qeIdentityValid(qeIdentity)) throw new TCBUnavailable('QE Identity is malformed');
  checkCurrent(tcbInfo.issueDate, tcbInfo.nextUpdate, nowMs, 'TCB Info');
  checkCurrent(qeIdentity.issueDate, qeIdentity.nextUpdate, nowMs, 'QE Identity');
  if (tcbInfo.id !== 'TDX' || tcbInfo.version !== 3) throw new TCBUnavailable('TCB Info is not TDX v3');
  if (tcbInfo.fmspc.toLowerCase() !== inputs.pck.fmspc || tcbInfo.pceId.toLowerCase() !== inputs.pck.pceID) {
    throw new TCBUnavailable('TCB Info is for a different platform');
  }
  if (qeIdentity.id !== 'TD_QE' || qeIdentity.version !== 2) throw new TCBUnavailable('QE Identity is not TD_QE v2');
  if (tcbInfo.tcbEvaluationDataNumber < MIN_TCB_EVALUATION_DATA_NUMBER) {
    throw new TCBUnavailable('TCB Info is from an older Intel TCB evaluation than this page accepts');
  }
  if (qeIdentity.tcbEvaluationDataNumber !== tcbInfo.tcbEvaluationDataNumber) {
    throw new TCBUnavailable('TCB Info and QE Identity are from different Intel TCB evaluations');
  }

  // Platform level: the first (highest) level this platform meets. With a
  // TDX module major version (TEE_TCB_SVN[1]) above 0, TEE_TCB_SVN[0..1] are
  // appraised against the module identity, so the comparison starts at 2.
  const tee = inputs.teeTCBSVN;
  const tdxStart = tee[1] > 0 ? 2 : 0;
  const platform = tcbInfo.tcbLevels.find((level) => {
    const sgx = level.tcb.sgxtcbcomponents;
    const tdx = level.tcb.tdxtcbcomponents;
    if (sgx.length !== 16 || !Array.isArray(tdx) || tdx.length !== 16) return false;
    for (let i = 0; i < 16; i++) if (inputs.pck.cpuSVN[i] < sgx[i].svn) return false;
    if (inputs.pck.pceSVN < level.tcb.pcesvn) return false;
    for (let i = tdxStart; i < 16; i++) if (tee[i] < tdx[i].svn) return false;
    return true;
  });
  if (!platform) throw new TCBRejected('OutOfDate', 'no Intel TCB level matches this platform');
  const statuses = [platform.tcbStatus];
  const adv = new Set(platform.advisoryIDs || []);

  if (tee[1] === 0) {
    const m = tcbInfo.tdxModule;
    if (!m || !sameMasked(inputs.mrSignerSeam, m.mrsigner) || !sameMasked(inputs.seamAttributes, m.attributes, m.attributesMask)) {
      throw new TCBRejected('Revoked', 'TDX module identity does not match Intel’s');
    }
  } else {
    const id = `TDX_${tee[1].toString(16).toUpperCase().padStart(2, '0')}`;
    const identity = (tcbInfo.tdxModuleIdentities || []).find((x) => x.id.toUpperCase() === id);
    if (!identity || !sameMasked(inputs.mrSignerSeam, identity.mrsigner) || !sameMasked(inputs.seamAttributes, identity.attributes, identity.attributesMask)) {
      throw new TCBRejected('Revoked', 'TDX module identity does not match Intel’s');
    }
    const level = identity.tcbLevels.find((l) => tee[0] >= l.tcb.isvsvn);
    if (!level) throw new TCBRejected('OutOfDate', 'TDX module is below every Intel TCB level');
    statuses.push(level.tcbStatus);
    for (const a of level.advisoryIDs || []) adv.add(a);
  }

  const misc = /^[0-9a-fA-F]{1,8}$/.test(qeIdentity.miscselect) ? parseInt(qeIdentity.miscselect, 16) : NaN;
  const miscMask = /^[0-9a-fA-F]{1,8}$/.test(qeIdentity.miscselectMask) ? parseInt(qeIdentity.miscselectMask, 16) : NaN;
  if (!sameMasked(inputs.qe.mrSigner, qeIdentity.mrsigner)
    || inputs.qe.isvProdID !== qeIdentity.isvprodid
    || !sameMasked(inputs.qe.attributes, qeIdentity.attributes, qeIdentity.attributesMask)
    || Number.isNaN(misc) || Number.isNaN(miscMask)
    || ((inputs.qe.miscSelect & miscMask) >>> 0) !== ((misc & miscMask) >>> 0)) {
    throw new TCBRejected('Revoked', 'Quoting Enclave does not match Intel’s QE identity');
  }
  const qeLevel = qeIdentity.tcbLevels.find((l) => inputs.qe.isvSVN >= l.tcb.isvsvn);
  if (!qeLevel) throw new TCBRejected('OutOfDate', 'Quoting Enclave is below every Intel TCB level');
  statuses.push(qeLevel.tcbStatus);
  for (const a of qeLevel.advisoryIDs || []) adv.add(a);

  if (!statuses.every((s) => Object.hasOwn(SEVERITY, s))) throw new TCBRejected('Unknown', 'Intel reported an unknown TCB status');
  const worst = statuses.reduce((a, b) => (SEVERITY[b] > SEVERITY[a] ? b : a));
  if (!ACCEPTED_TCB_STATUSES.includes(worst)) throw new TCBRejected(worst, `Intel reports this platform as ${worst}`);
  return {
    status: worst,
    advisoryIDs: [...adv].sort(),
    fmspc: inputs.pck.fmspc,
    tcbEvaluationDataNumber: tcbInfo.tcbEvaluationDataNumber,
  };
}

