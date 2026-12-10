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

  const origin = resolveAttestationOrigin();
  const checkedAt = new Date().toISOString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const { trimASCII, asciiLower, verifyAttestationBundle } = await import('../src/verify-tee.mjs');

    // Same rules as the Go CLI (fetchBytes in malibu-core verify/internal/tee):
    // status 200 only, exactly one ASCII Content-Type without a comma (fetch()
    // joins repeated headers with ", ", so any comma is refused), no
    // Content-Encoding other than identity. Each body is read as soon as its
    // own headers pass, with no await in between: leaving a received body
    // unread can crash undici when the upstream closes the connection.
    const mediaType = (resp) => {
      const ct = String(resp.headers.get('content-type') || '');
      return /[^\x00-\x7f]|,/.test(ct) ? '' : asciiLower(trimASCII(ct.split(';')[0]));
    };
    const identity = (resp) => {
      const ce = resp.headers.get('content-encoding');
      return ce === null || asciiLower(trimASCII(ce)) === 'identity';
    };
    const get = async (path, accept, maxBytes) => {
      const resp = await fetch(`${origin}${path}`, {
        signal: controller.signal,
        redirect: 'error',
        headers: { Accept: accept, 'Accept-Encoding': 'identity' },
      });
      const out = { status: resp.status, ct: mediaType(resp), identity: identity(resp) };
      if (out.status !== 200 || !out.identity || out.ct !== accept) {
        resp.body?.cancel().catch(() => {});
        return out;
      }
      out.bytes = await readBoundedBytes(resp, maxBytes);
      return out;
    };
    const [keys, att] = await Promise.all([
      get('/.well-known/hpke-keys', 'application/ohttp-keys', MAX_KEYS_BYTES),
      get('/v1/ehbp/attestation', 'application/json', MAX_ATTESTATION_BYTES),
    ]);
    const unavailable = (detail) => sendJSON(200, { status: 'UNAVAILABLE', checked_at: checkedAt, origin, detail }, 'no-store');
    if (keys.status !== 200 || att.status !== 200) {
      return unavailable(`Upstream endpoints returned keys=${keys.status}, attestation=${att.status}`);
    }
    if (!keys.identity || !att.identity) {
      return unavailable('Unexpected upstream Content-Encoding');
    }
    if (!keys.bytes || !att.bytes) {
      return unavailable(`Unexpected upstream content types (keys=${keys.ct || 'none'}, attestation=${att.ct || 'none'})`);
    }
    const keysBytes = keys.bytes;
    const attBytes = att.bytes;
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
    // Stop the other upstream request if one failed early; a slow body
    // would otherwise keep the connection open past the timeout.
    controller.abort();
  }
};
