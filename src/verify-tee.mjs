/**
 * Client- and server-side Intel TDX + EHBP (SPEC-054) attestation verifier.
 * Zero external dependencies — uses Web Crypto SHA-256 (`globalThis.crypto.subtle`).
 */

export const REPORT_DATA_SIZE = 64;
const TDX_QUOTE_HEADER_SIZE = 48;
const TDX_BODY_REPORT_DATA_OFFSET = 520;
const TDX_QUOTE_V5_BODY_DESCRIPTOR = 6;

export function hexToBytes(hex) {
  const clean = String(hex || '').trim().toLowerCase();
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

/**
 * Extracts 64-byte report_data and quote version (4 or 5) from a hex-encoded Intel TDX quote.
 */
export function parseTDXQuoteReportData(quoteHex) {
  const raw = hexToBytes(quoteHex);
  if (!raw || raw.length < 2) {
    return { error: 'TDX quote is empty or invalid hex' };
  }
  const version = raw[0] | (raw[1] << 8);
  let off;
  if (version === 4) {
    off = TDX_QUOTE_HEADER_SIZE + TDX_BODY_REPORT_DATA_OFFSET;
  } else if (version === 5) {
    off = TDX_QUOTE_HEADER_SIZE + TDX_QUOTE_V5_BODY_DESCRIPTOR + TDX_BODY_REPORT_DATA_OFFSET;
  } else {
    return { error: `Unsupported TDX quote version ${version}`, version };
  }
  if (raw.length < off + REPORT_DATA_SIZE) {
    return { error: 'TDX quote truncated before report_data', version };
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

  const checks = [];
  const reasons = [];
  const pass = (name, detail) => checks.push({ name, passed: true, detail });
  const fail = (name, reason) => {
    checks.push({ name, passed: false, detail: reason });
    reasons.push(reason);
  };

  let computedKeysHex = '';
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
      if (!constantTimeEqual(keySum, rdBytes.slice(0, 32))) {
        fail('report_data_keys_binding', 'report_data[0:32] does not match SHA256(ohttp-keys)');
      } else {
        pass('report_data_keys_binding', 'report_data[0:32] == SHA256(ohttp-keys)');
      }

      const confStr = String(bundle?.confinement_hash || '').trim();
      const zero32 = new Uint8Array(32);
      if (confStr) {
        const confBytes = hexToBytes(confStr);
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

      const wantConf = String(expectedConfinementHash || '').trim();
      if (wantConf) {
        const wantBytes = hexToBytes(wantConf);
        if (!wantBytes || wantBytes.length !== 32 || !constantTimeEqual(wantBytes, rdBytes.slice(32, 64))) {
          fail('expected_confinement_hash', 'report_data[32:64] does not match pinned confinement hash');
        } else {
          pass('expected_confinement_hash', bytesToHex(wantBytes));
        }
      }

      if (bundle?.attested || requireAttested || String(bundle?.quote || '').trim()) {
        if (!bundle?.attested || !String(bundle?.quote || '').trim()) {
          fail('tdx_quote_present', 'TDX hardware attestation quote is missing or unattested');
        } else {
          const parsed = parseTDXQuoteReportData(bundle.quote);
          if (parsed.error) {
            fail('tdx_quote_parse', parsed.error);
          } else {
            quoteVersion = parsed.version;
            if (!constantTimeEqual(parsed.reportData, rdBytes)) {
              fail('tdx_quote_report_data_binding', 'TDX quote embedded report_data does not match report_data_hex');
            } else {
              pass('tdx_quote_report_data_binding', `Intel TDX v${parsed.version} quote report_data verified`);
            }
          }
        }
      }
    }
  }

  if (requireRAMOnlyKey) {
    if (!bundle?.ram_only_key) {
      fail('ram_only_key', 'enclave does not report ram_only_key=true');
    } else {
      pass('ram_only_key', 'ephemeral RAM-only HPKE keypair');
    }
  }

  const valid = reasons.length === 0;
  return {
    valid,
    status: valid ? 'VALID' : 'INVALID',
    ohttp_keys_sha256: computedKeysHex,
    quote_version: quoteVersion,
    checks,
    reasons,
  };
}
