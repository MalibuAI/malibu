// Hop-2 evidence digests, the /verify deep link the Malibu app emits, and the
// public evidence route on api.malibu.tech.
import { fromLowerHex } from './hop2-x509.mjs';

export const EVIDENCE_PATH_PREFIX = '/v1/ehbp/upstream-evidence/';
export const VERIFY_PAGE_URL = 'https://malibu.tech/verify/';

const DIGEST_RE = /^sha256:([0-9a-f]{64})$/;

/** `sha256:<64 lowercase hex>` to the 64 hex characters, else null. Nothing else is accepted. */
export function parseEvidenceDigest(value) {
  if (typeof value !== 'string') return null;
  const m = DIGEST_RE.exec(value);
  return m ? m[1] : null;
}

/**
 * Reads the deep link `?evidence=sha256:<hex>` (the format the Malibu app's
 * MalibuConfig.verifyURL emits). The parameter must appear exactly once;
 * returns { digest }, { error }, or {} when absent.
 */
export function parseEvidenceParam(search) {
  let params;
  try {
    params = new URLSearchParams(typeof search === 'string' ? search : '');
  } catch {
    return { error: 'The page address could not be read.' };
  }
  const values = params.getAll('evidence');
  if (values.length === 0) return {};
  if (values.length > 1) return { error: 'The link names more than one evidence digest.' };
  const digest = parseEvidenceDigest(values[0]);
  return digest ? { digest } : { error: 'The evidence digest in the link must be sha256: followed by 64 lowercase hex characters.' };
}

export function verifyURLFor(digestHex) {
  return fromLowerHex(digestHex, 32) ? `${VERIFY_PAGE_URL}?evidence=sha256:${digestHex}` : null;
}
