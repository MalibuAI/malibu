// Relay for the public attestation collateral the /verify page needs to check
// Hop-2 (GPU host) evidence in the browser. Intel PCS and NVIDIA's CRL host
// send no CORS headers, so the browser cannot fetch them itself.
//
// The relay is untrusted transport: the page checks every signature itself
// (Intel collateral to the pinned Intel SGX Root CA, NVIDIA's JWKS and root
// CRL to the pinned NVIDIA root key). It fetches only the fixed public URLs
// below, takes no URL from the caller, sends no credentials, refuses
// redirects and bounds every body.
//
//   GET /api/tee-collateral?source=intel&fmspc=<12 hex>&ca=platform|processor
//   GET /api/tee-collateral?source=nvidia

const INTEL_PCS = 'https://api.trustedservices.intel.com';
const INTEL_ROOT_CRL = 'https://certificates.trustedservices.intel.com/IntelSGXRootCA.der';
const NVIDIA_JWKS = 'https://nras.attestation.nvidia.com/.well-known/jwks.json';
const NVIDIA_ROOT_CRL = 'https://crl.ndis.nvidia.com/crl-nras/nv-nras-l1-root.crl';
const MAX_BYTES = 1024 * 1024;
const MAX_JWKS_BYTES = 4 * 1024 * 1024;
const MAX_CRL_BYTES = 256 * 1024;
const MAX_CHAIN_HEADER = 16 * 1024;
const TIMEOUT_MS = 8000;

async function readBounded(resp, maxBytes) {
  const len = Number(resp.headers.get('content-length'));
  if (Number.isFinite(len) && len > maxBytes) throw new Error('source body too large');
  const reader = resp.body?.getReader?.();
  if (!reader) {
    const buf = new Uint8Array(await resp.arrayBuffer());
    if (buf.byteLength > maxBytes) throw new Error('source body too large');
    return buf;
  }
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      try { await reader.cancel(); } catch {}
      throw new Error('source body too large');
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c)));
}

async function get(url, maxBytes, signal, header) {
  const resp = await fetch(url, { signal, redirect: 'error', credentials: 'omit', headers: { 'Accept-Encoding': 'identity' } });
  if (resp.status !== 200) {
    resp.body?.cancel().catch(() => {});
    throw new Error(`source returned HTTP ${resp.status}`);
  }
  const chain = header ? String(resp.headers.get(header) || '') : '';
  if (header && (!chain || chain.length > MAX_CHAIN_HEADER)) {
    resp.body?.cancel().catch(() => {});
    throw new Error('source issuer chain header missing');
  }
  const body = await readBounded(resp, maxBytes);
  return { body: Buffer.from(body).toString('base64'), chain };
}

module.exports = async function handler(req, res) {
  const send = (status, body, cache = 'no-store') => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', cache);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(JSON.stringify(body));
  };
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return send(405, { error: 'method_not_allowed' });
  }
  const url = new URL(req.url || '/', 'http://relay.invalid');
  const source = url.searchParams.get('source');
  const fmspc = url.searchParams.get('fmspc') || '';
  const ca = url.searchParams.get('ca') || '';
  if (source === 'intel' && (!/^[0-9a-f]{12}$/.test(fmspc) || (ca !== 'platform' && ca !== 'processor'))) {
    return send(400, { error: 'invalid_request', detail: 'fmspc must be 12 lowercase hex and ca platform or processor' });
  }
  if (source !== 'intel' && source !== 'nvidia') return send(400, { error: 'invalid_request', detail: 'source must be intel or nvidia' });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    // Successful answers are cached briefly so the page does not hammer the
    // sources; revocation lists are re-read at least hourly.
    const cache = 'public, max-age=300, s-maxage=3600';
    if (source === 'nvidia') {
      const [jwks, crl] = await Promise.all([
        get(NVIDIA_JWKS, MAX_JWKS_BYTES, controller.signal),
        get(NVIDIA_ROOT_CRL, MAX_CRL_BYTES, controller.signal),
      ]);
      return send(200, { status: 'OK', jwks_base64: jwks.body, root_crl_base64: crl.body }, cache);
    }
    const [tcb, qe, pckCRL, rootCRL] = await Promise.all([
      get(`${INTEL_PCS}/tdx/certification/v4/tcb?fmspc=${fmspc}`, MAX_BYTES, controller.signal, 'TCB-Info-Issuer-Chain'),
      get(`${INTEL_PCS}/tdx/certification/v4/qe/identity`, MAX_BYTES, controller.signal, 'SGX-Enclave-Identity-Issuer-Chain'),
      get(`${INTEL_PCS}/sgx/certification/v4/pckcrl?ca=${ca}&encoding=der`, MAX_BYTES, controller.signal),
      get(INTEL_ROOT_CRL, MAX_CRL_BYTES, controller.signal),
    ]);
    return send(200, {
      status: 'OK',
      tcb_info_base64: tcb.body,
      tcb_info_issuer_chain: tcb.chain,
      qe_identity_base64: qe.body,
      qe_identity_issuer_chain: qe.chain,
      pck_crl_base64: pckCRL.body,
      root_crl_base64: rootCRL.body,
    }, cache);
  } catch (err) {
    return send(200, { status: 'UNAVAILABLE', detail: err?.name === 'AbortError' ? 'source request timed out' : 'collateral unavailable' });
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
};
