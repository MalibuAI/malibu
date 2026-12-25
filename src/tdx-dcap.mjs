/**
 * Public Intel DCAP verifier for Intel TDX v4/v5 quotes (Web Crypto, no npm
 * dependencies; runs in browsers and Node >= 20). Trusts only the pinned
 * Intel SGX Root CA. The implementation lives in ./tdx-dcap-core.mjs; only
 * tests import the core directly (to exercise policy under throwaway roots).
 */
import {
  pinnedIntelRoot,
  verifyDCAPQuoteWithRoot,
  verifyPCKChainWithRoot,
} from './tdx-dcap-core.mjs';

export {
  DCAPError,
  DCAP_ERR,
  INTEL_SGX_ROOT_CA_SHA256,
  MEASUREMENT_HEX_LENGTH,
  TCB_STATUS_NOT_EVALUATED,
  parsePCKCert,
  parsePEMChain,
  parseTDXQuote,
  parseTDXQuoteBody,
} from './tdx-dcap-core.mjs';

/**
 * Verifies an Intel TDX v4/v5 quote (raw bytes) against Intel DCAP and the
 * pinned Intel SGX Root CA at nowMs. Resolves to
 * { version, reportData, measurements, rootSha256 }; rejects with DCAPError.
 */
export async function verifyDCAPQuote(raw, nowMs = Date.now()) {
  return verifyDCAPQuoteWithRoot(raw, await pinnedIntelRoot(), nowMs);
}

/** Verifies a PEM PCK chain to the pinned Intel SGX Root CA; returns the parsed leaf. */
export async function verifyPCKChain(chainPEM, nowMs = Date.now()) {
  return verifyPCKChainWithRoot(chainPEM, await pinnedIntelRoot(), nowMs);
}

/** DER of the pinned Intel SGX Root CA (its SHA-256 checked against INTEL_SGX_ROOT_CA_SHA256). */
export async function pinnedIntelRootDER() {
  return (await pinnedIntelRoot()).raw;
}
