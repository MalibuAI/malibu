const ALLOWED_ORIGINS = new Set([
  'https://api.malibu.tech',
  'https://staging-api.malibu.tech',
]);

const MAX_KEYS_BYTES = 64 * 1024;
const MAX_ATTESTATION_BYTES = 1024 * 1024;

function resolveAttestationOrigin() {
  const envOrigin = String(process.env.MALIBU_TEE_ATTESTATION_ORIGIN || '').trim().replace(/\/+$/, '');
  if (envOrigin && ALLOWED_ORIGINS.has(envOrigin)) {
    return envOrigin;
  }
  return 'https://api.malibu.tech';
}

async function readBoundedBytes(response, maxBytes) {
  if (!response.body || typeof response.body.getReader !== 'function') {
    const buf = new Uint8Array(await response.arrayBuffer());
    if (buf.byteLength > maxBytes) {
      throw new Error(`upstream body exceeds ${maxBytes} bytes`);
    }
    return buf;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      try { await reader.cancel(); } catch {}
      throw new Error(`upstream body exceeds ${maxBytes} bytes`);
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return merged;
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

  // Imported before fetching so the response bodies are read as soon as the
  // headers arrive (a pause there can crash undici on larger bodies).
  const { trimASCII, asciiLower, verifyAttestationBundle } = await import('../src/verify-tee.mjs');
  const origin = resolveAttestationOrigin();
  const checkedAt = new Date().toISOString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const [keysResp, attResp] = await Promise.all([
      fetch(`${origin}/.well-known/hpke-keys`, {
        signal: controller.signal,
        redirect: 'error',
        headers: { Accept: 'application/ohttp-keys', 'Accept-Encoding': 'identity' },
      }),
      fetch(`${origin}/v1/ehbp/attestation`, {
        signal: controller.signal,
        redirect: 'error',
        headers: { Accept: 'application/json', 'Accept-Encoding': 'identity' },
      }),
    ]);

    // Same rules as the Go CLI (fetchBytes in malibu-core verify/internal/tee):
    // status 200 only, exactly one ASCII Content-Type without a comma (fetch()
    // joins repeated headers with ", ", so any comma is refused), no
    // Content-Encoding other than identity.
    if (keysResp.status !== 200 || attResp.status !== 200) {
      return sendJSON(200, {
        status: 'UNAVAILABLE',
        checked_at: checkedAt,
        origin,
        detail: `Upstream endpoints returned keys=${keysResp.status}, attestation=${attResp.status}`,
      }, 'no-store');
    }

    const mediaType = (resp) => {
      const ct = String(resp.headers.get('content-type') || '');
      return /[^\x00-\x7f]|,/.test(ct) ? '' : asciiLower(trimASCII(ct.split(';')[0]));
    };
    const identity = (resp) => {
      const ce = resp.headers.get('content-encoding');
      return ce === null || asciiLower(trimASCII(ce)) === 'identity';
    };
    const keysCT = mediaType(keysResp);
    const attCT = mediaType(attResp);
    if (!identity(keysResp) || !identity(attResp)) {
      return sendJSON(200, {
        status: 'UNAVAILABLE',
        checked_at: checkedAt,
        origin,
        detail: 'Unexpected upstream Content-Encoding',
      }, 'no-store');
    }
    if (keysCT !== 'application/ohttp-keys' || attCT !== 'application/json') {
      return sendJSON(200, {
        status: 'UNAVAILABLE',
        checked_at: checkedAt,
        origin,
        detail: `Unexpected upstream content types (keys=${keysCT || 'none'}, attestation=${attCT || 'none'})`,
      }, 'no-store');
    }

    const [keysBytes, attBytes] = await Promise.all([
      readBoundedBytes(keysResp, MAX_KEYS_BYTES),
      readBoundedBytes(attResp, MAX_ATTESTATION_BYTES),
    ]);
    // Verify the body bytes exactly as served (no decoding or BOM stripping
    // first) so the relay, the browser and the Go CLI all parse the same bytes.
    const verification = await verifyAttestationBundle(keysBytes, attBytes, {
      requireAttested: true,
      requireRAMOnlyKey: true,
    });

    const cacheHeader = verification.valid ? 'public, max-age=15' : 'no-store';
    return sendJSON(200, {
      status: verification.status,
      checked_at: checkedAt,
      origin,
      ohttp_keys_base64: Buffer.from(keysBytes).toString('base64'),
      // The body bytes exactly as served; the page re-verifies them. (Not
      // re-serialized: a deeply nested body would overflow JSON.stringify.)
      bundle_base64: Buffer.from(attBytes).toString('base64'),
      verification,
    }, cacheHeader);
  } catch (err) {
    return sendJSON(200, {
      status: 'UNAVAILABLE',
      checked_at: checkedAt,
      origin,
      detail: err?.name === 'AbortError' ? 'Upstream attestation request timed out' : 'Live TEE attestation endpoint unreachable',
    }, 'no-store');
  } finally {
    clearTimeout(timer);
  }
};
