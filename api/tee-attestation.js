const ALLOWED_ORIGINS = new Set([
  'https://api.malibu.tech',
  'https://staging-api.malibu.tech',
]);

function resolveAttestationOrigin() {
  const envOrigin = String(process.env.MALIBU_TEE_ATTESTATION_ORIGIN || '').trim().replace(/\/+$/, '');
  if (envOrigin && ALLOWED_ORIGINS.has(envOrigin)) {
    return envOrigin;
  }
  return 'https://api.malibu.tech';
}

module.exports = async function handler(req, res) {
  const sendJSON = (status, body, cacheControl = 'no-store') => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', cacheControl);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(JSON.stringify(body));
  };

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendJSON(405, { error: 'method_not_allowed' });
  }

  const origin = resolveAttestationOrigin();
  const checkedAt = new Date().toISOString();

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const [keysResp, attResp] = await Promise.all([
      fetch(`${origin}/.well-known/hpke-keys`, { signal: controller.signal, headers: { Accept: 'application/ohttp-keys' } }),
      fetch(`${origin}/v1/ehbp/attestation`, { signal: controller.signal, headers: { Accept: 'application/json' } }),
    ]);
    clearTimeout(timer);

    if (!keysResp.ok || !attResp.ok) {
      return sendJSON(200, {
        status: 'UNAVAILABLE',
        checked_at: checkedAt,
        origin,
        detail: `Upstream endpoints returned keys=${keysResp.status}, attestation=${attResp.status}`,
      }, 'public, max-age=15');
    }

    const keysBytes = new Uint8Array(await keysResp.arrayBuffer());
    const bundle = await attResp.json();
    const { verifyAttestationBundle } = await import('../src/verify-tee.mjs');
    const verification = await verifyAttestationBundle(keysBytes, bundle, {
      requireAttested: true,
      requireRAMOnlyKey: true,
    });

    return sendJSON(200, {
      status: verification.status,
      checked_at: checkedAt,
      origin,
      ohttp_keys_base64: Buffer.from(keysBytes).toString('base64'),
      bundle,
      verification,
    }, 'public, max-age=15');
  } catch (err) {
    return sendJSON(200, {
      status: 'UNAVAILABLE',
      checked_at: checkedAt,
      origin,
      detail: err?.name === 'AbortError' ? 'Upstream attestation request timed out' : 'Live TEE attestation endpoint unreachable',
    }, 'no-store');
  }
};
