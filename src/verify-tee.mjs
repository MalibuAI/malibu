/**
 * Client- and server-side Intel TDX + EHBP (SPEC-054) attestation verifier.
 *
 * Scope: performs structural Intel TDX v4/v5 quote parsing (`tee_type`, v5
 * `body_type`/`body_size`) and constant-time Web Crypto SHA-256 `report_data`
 * binding verification (`SHA256(ohttp-keys) || confinement_hash`).
 * Does NOT verify Intel DCAP ECDSA-P256 / PCK certificate chains; always
 * reports `quote_signature_verified: false`.
 */

export const REPORT_DATA_SIZE = 64;
const TDX_QUOTE_HEADER_SIZE = 48;
const TDX_TEE_TYPE_TDX = 0x00000081;
const TDX_BODY_REPORT_DATA_OFFSET = 520;
const TDX_QUOTE_V5_BODY_DESCRIPTOR = 6;
const TDX_V5_BODY_TYPE_TD10 = 2;
const TDX_V5_BODY_SIZE_TD10 = 584;
const TDX_V5_BODY_TYPE_TD15 = 3;
const TDX_V5_BODY_SIZE_TD15 = 648;

export function hexToBytes(hex) {
  if (typeof hex !== 'string') return null;
  const clean = hex.trim().toLowerCase();
  if (!clean || clean.length % 2 !== 0 || !/^[0-9a-f]+$/.test(clean)) {
    return null;
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function constantTimeEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function sha256Bytes(data) {
  const buf = await globalThis.crypto.subtle.digest('SHA-256', data);
  return new Uint8Array(buf);
}

function readUInt16LE(bytes, offset) {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readUInt32LE(bytes, offset) {
  return (
    bytes[offset] |
    (bytes[offset + 1] << 8) |
    (bytes[offset + 2] << 16) |
    (bytes[offset + 3] << 24)
  ) >>> 0;
}

/**
 * Extracts 64-byte report_data and quote version (4 or 5) from a hex-encoded
 * Intel TDX quote, validating tee_type == 0x00000081 and v5 body_type/body_size.
 */
export function parseTDXQuoteReportData(quoteHex) {
  const raw = hexToBytes(quoteHex);
  if (!raw || raw.length < TDX_QUOTE_HEADER_SIZE) {
    return { error: 'TDX quote is empty, invalid hex, or shorter than 48-byte header' };
  }
  const version = readUInt16LE(raw, 0);
  const teeType = readUInt32LE(raw, 4);
  if (teeType !== TDX_TEE_TYPE_TDX) {
    return { error: `Unexpected quote tee_type 0x${teeType.toString(16).padStart(8, '0')} (want TDX 0x00000081)`, version };
  }
  let off;
  if (version === 4) {
    if (raw.length < TDX_QUOTE_HEADER_SIZE + TDX_V5_BODY_SIZE_TD10) {
      return { error: 'TDX v4 quote truncated before end of TD 1.0 body', version };
    }
    off = TDX_QUOTE_HEADER_SIZE + TDX_BODY_REPORT_DATA_OFFSET;
  } else if (version === 5) {
    if (raw.length < TDX_QUOTE_HEADER_SIZE + TDX_QUOTE_V5_BODY_DESCRIPTOR) {
      return { error: 'TDX v5 quote truncated before body descriptor', version };
    }
    const bodyType = readUInt16LE(raw, TDX_QUOTE_HEADER_SIZE);
    const bodySize = readUInt32LE(raw, TDX_QUOTE_HEADER_SIZE + 2);
    if (bodyType === TDX_V5_BODY_TYPE_TD10) {
      if (bodySize !== TDX_V5_BODY_SIZE_TD10) {
        return { error: `TDX v5 TD1.0 body_size=${bodySize}, want ${TDX_V5_BODY_SIZE_TD10}`, version };
      }
    } else if (bodyType === TDX_V5_BODY_TYPE_TD15) {
      if (bodySize !== TDX_V5_BODY_SIZE_TD15) {
        return { error: `TDX v5 TD1.5 body_size=${bodySize}, want ${TDX_V5_BODY_SIZE_TD15}`, version };
      }
    } else {
      return { error: `Unsupported TDX v5 body_type ${bodyType} (want TD1.0=2 or TD1.5=3)`, version };
    }
    if (raw.length < TDX_QUOTE_HEADER_SIZE + TDX_QUOTE_V5_BODY_DESCRIPTOR + bodySize) {
      return { error: 'TDX v5 quote truncated before end of TD body', version };
    }
    off = TDX_QUOTE_HEADER_SIZE + TDX_QUOTE_V5_BODY_DESCRIPTOR + TDX_BODY_REPORT_DATA_OFFSET;
  } else {
    return { error: `Unsupported TDX quote version ${version}`, version };
  }
  return {
    version,
    reportData: raw.slice(off, off + REPORT_DATA_SIZE),
  };
}

/**
 * Verifies cryptographic binding between RFC 9458 ohttp-keys bytes and a
 * Malibu /v1/ehbp/attestation JSON bundle.
 */
export async function verifyAttestationBundle(ohttpKeysBytes, bundle, opts = {}) {
  const {
    expectedConfinementHash = '',
    requireAttested = true,
    requireRAMOnlyKey = true,
  } = opts;

  const boundary = typeof bundle?.boundary === 'string' ? bundle.boundary.trim().toLowerCase() : '';
  const ramOnlyKey = bundle?.ram_only_key === true;
  const attested = bundle?.attested === true;
  const keyId = typeof bundle?.key_id === 'string' ? bundle.key_id : '';
  const confinementHash = typeof bundle?.confinement_hash === 'string' ? bundle.confinement_hash.trim().toLowerCase() : '';

  const checks = [];
  const reasons = [];
  const pass = (name, detail) => checks.push({ name, passed: true, detail });
  const fail = (name, reason) => {
    checks.push({ name, passed: false, detail: reason });
    reasons.push(reason);
  };

  let computedKeysHex = '';
  let reportDataHex = '';
  let quoteVersion = null;

  if (!ohttpKeysBytes || ohttpKeysBytes.length === 0) {
    fail('ohttp_keys_present', 'ohttp-keys payload is empty');
  } else {
    const keySum = await sha256Bytes(ohttpKeysBytes);
    computedKeysHex = bytesToHex(keySum);

    const claimedKeys = hexToBytes(bundle?.ohttp_keys_sha256);
    if (!claimedKeys || claimedKeys.length !== 32 || !constantTimeEqual(keySum, claimedKeys)) {
      fail('ohttp_keys_sha256', 'bundle ohttp_keys_sha256 does not match SHA256(ohttp-keys)');
    } else {
      pass('ohttp_keys_sha256', computedKeysHex);
    }

    const rdBytes = hexToBytes(bundle?.report_data_hex);
    if (!rdBytes || rdBytes.length !== REPORT_DATA_SIZE) {
      fail('report_data_format', 'report_data_hex must be 128 hex characters (64 bytes)');
    } else {
      reportDataHex = bytesToHex(rdBytes);
      if (!constantTimeEqual(keySum, rdBytes.slice(0, 32))) {
        fail('report_data_keys_binding', 'report_data[0:32] does not match SHA256(ohttp-keys)');
      } else {
        pass('report_data_keys_binding', 'report_data[0:32] == SHA256(ohttp-keys)');
      }

      const zero32 = new Uint8Array(32);
      if (confinementHash) {
        const confBytes = hexToBytes(confinementHash);
        if (!confBytes || confBytes.length !== 32) {
          fail('confinement_hash_format', 'confinement_hash must be 64 hex characters');
        } else if (!constantTimeEqual(confBytes, rdBytes.slice(32, 64))) {
          fail('report_data_confinement_binding', 'report_data[32:64] does not match confinement_hash');
        } else {
          pass('report_data_confinement_binding', bytesToHex(confBytes));
        }
      } else if (!constantTimeEqual(zero32, rdBytes.slice(32, 64))) {
        fail('report_data_confinement_binding', 'report_data[32:64] is non-zero without confinement_hash');
      } else {
        pass('report_data_confinement_binding', 'zeroed (no confinement profile hash declared)');
      }

      const wantConf = typeof expectedConfinementHash === 'string' ? expectedConfinementHash.trim() : '';
      if (wantConf) {
        const wantBytes = hexToBytes(wantConf);
        if (!wantBytes || wantBytes.length !== 32 || !constantTimeEqual(wantBytes, rdBytes.slice(32, 64))) {
          fail('expected_confinement_hash', 'report_data[32:64] does not match pinned confinement hash');
        } else {
          pass('expected_confinement_hash', bytesToHex(wantBytes));
        }
      }

      if (requireAttested) {
        if (boundary !== 'tee' && boundary !== 'enclave') {
          fail('enclave_boundary', `boundary "${boundary}" is not a hardware enclave (want "tee" or "enclave")`);
        } else {
          pass('enclave_boundary', boundary);
        }
      }

      const hasQuote = typeof bundle?.quote === 'string' && bundle.quote.trim().length > 0;
      if (attested || requireAttested || hasQuote) {
        if (!attested || !hasQuote) {
          fail('tdx_quote_present', 'TDX hardware attestation quote is missing or unattested');
        } else {
          const parsed = parseTDXQuoteReportData(bundle.quote);
          if (parsed.version !== undefined) quoteVersion = parsed.version;
          if (parsed.error) {
            fail('tdx_quote_parse', parsed.error);
          } else if (!constantTimeEqual(parsed.reportData, rdBytes)) {
            fail('tdx_quote_report_data_binding', 'TDX quote embedded report_data does not match report_data_hex');
          } else {
            pass('tdx_quote_report_data_binding', `TDX v${parsed.version} report_data binding matches (Intel DCAP PCK signature not verified in browser)`);
          }
        }
      }
    }
  }

  if (requireRAMOnlyKey) {
    if (!ramOnlyKey) {
      fail('ram_only_key', 'enclave does not report ram_only_key=true');
    } else {
      pass('ram_only_key', 'ephemeral RAM-only HPKE keypair');
    }
  }

  const valid = reasons.length === 0;
  return {
    valid,
    status: valid ? 'VALID' : 'INVALID',
    quote_signature_verified: false,
    key_id: keyId,
    ohttp_keys_sha256: computedKeysHex,
    report_data_hex: reportDataHex,
    confinement_hash: confinementHash,
    boundary,
    ram_only_key: ramOnlyKey,
    attested,
    quote_version: quoteVersion,
    checks,
    reasons,
  };
}
