import { HOST_CATALOG, parseCatalogSnapshot } from '../j/host-compatibility.mjs';

export const TRUSTED_AUTOTUNE_V4_PUBLIC_KEY_BASE64 = 'zTKDIdMmKKkO1Cgf5OdTzMOytVqW7U8SGsJ9XrzAltU=';

export const LIVE_CATALOG_CANDIDATES_URL = 'https://raw.githubusercontent.com/MalibuAI/malibu-core/main/catalog/static/autotune-candidates.json';
export const LIVE_CATALOG_SIG_URL = 'https://raw.githubusercontent.com/MalibuAI/malibu-core/main/catalog/static/autotune-candidates.json.sig';
export const LIVE_CATALOG_RELEASE_URL = 'https://raw.githubusercontent.com/MalibuAI/malibu-core/main/catalog/autotune/release.json';
export const LIVE_RATE_CARD_URL = 'https://api.malibu.tech/v1/rate-card';
export const LIVE_ROUTABILITY_URL = 'https://api.malibu.tech/v1/stats/routability';

const ED25519_SPKI_PREFIX = new Uint8Array([0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00]);

function base64ToBytes(b64) {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function verifyCatalogSignatureAndDigest(
  rawTextOrBytes,
  sigJson,
  releaseJson,
  { publicKeyBase64 = TRUSTED_AUTOTUNE_V4_PUBLIC_KEY_BASE64, expectedKeyId = null } = {},
) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return { ok: false, reason: 'webcrypto_unavailable' };
  const payloadBytes = typeof rawTextOrBytes === 'string'
    ? new TextEncoder().encode(rawTextOrBytes)
    : rawTextOrBytes;
  if (!(payloadBytes instanceof Uint8Array) || payloadBytes.byteLength === 0) {
    return { ok: false, reason: 'empty_payload' };
  }

  const expectedDigest = releaseJson?.feeds?.['autotune-candidates.json']?.sha256;
  if (typeof expectedDigest !== 'string' || !/^[0-9a-f]{64}$/i.test(expectedDigest)) {
    return { ok: false, reason: 'missing_release_digest' };
  }
  const actualDigest = bytesToHex(new Uint8Array(await subtle.digest('SHA-256', payloadBytes)));
  if (actualDigest.toLowerCase() !== expectedDigest.toLowerCase()) {
    return { ok: false, reason: 'digest_mismatch', actualDigest };
  }

  if (!sigJson || typeof sigJson !== 'object' || sigJson.alg !== 'ed25519' || typeof sigJson.signature !== 'string') {
    return { ok: false, reason: 'invalid_signature_envelope' };
  }
  const sigKeyId = typeof sigJson.key_id === 'string' ? sigJson.key_id.trim() : '';
  const releaseKeyId = typeof releaseJson?.feeds?.['autotune-candidates.json']?.signer_key_id === 'string'
    ? releaseJson.feeds['autotune-candidates.json'].signer_key_id.trim()
    : '';
  if (!sigKeyId || !releaseKeyId || releaseKeyId !== sigKeyId || (expectedKeyId && sigKeyId !== expectedKeyId)) {
    return { ok: false, reason: 'untrusted_signer_key' };
  }

  try {
    const rawPub = base64ToBytes(publicKeyBase64);
    if (rawPub.byteLength !== 32) return { ok: false, reason: 'invalid_public_key' };
    const spki = new Uint8Array(ED25519_SPKI_PREFIX.length + rawPub.length);
    spki.set(ED25519_SPKI_PREFIX);
    spki.set(rawPub, ED25519_SPKI_PREFIX.length);
    const cryptoKey = await subtle.importKey('spki', spki, 'Ed25519', false, ['verify']);
    const sigBytes = base64ToBytes(sigJson.signature);
    const verified = await subtle.verify('Ed25519', cryptoKey, sigBytes, payloadBytes);
    return verified ? { ok: true, sha256: actualDigest } : { ok: false, reason: 'signature_invalid' };
  } catch {
    return { ok: false, reason: 'signature_verify_error' };
  }
}

async function fetchWithTimeout(fetchImpl, url, accept, timeoutMs) {
  if (typeof fetchImpl !== 'function') return null;
  try {
    return await fetchImpl(url, {
      headers: { Accept: accept },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined,
    });
  } catch {
    return null;
  }
}

async function fetchTextOrNull(fetchImpl, url, timeoutMs) {
  const res = await fetchWithTimeout(fetchImpl, url, 'application/json, text/plain', timeoutMs);
  if (!res?.ok) return null;
  try {
    return await res.text();
  } catch {
    return null;
  }
}

async function fetchJsonOrNull(fetchImpl, url, timeoutMs) {
  const res = await fetchWithTimeout(fetchImpl, url, 'application/json', timeoutMs);
  if (!res?.ok) return null;
  try {
    return await res.json();
  } catch {
    return null;
  }
}

export async function loadLiveHostCatalog({
  fetchImpl = globalThis.fetch,
  timeoutMs = 4500,
  includeNetworkFeeds = true,
} = {}) {
  const [rawCandidates, sigJson, releaseJson, rateCard, routability] = await Promise.all([
    fetchTextOrNull(fetchImpl, LIVE_CATALOG_CANDIDATES_URL, timeoutMs),
    fetchJsonOrNull(fetchImpl, LIVE_CATALOG_SIG_URL, timeoutMs),
    fetchJsonOrNull(fetchImpl, LIVE_CATALOG_RELEASE_URL, timeoutMs),
    includeNetworkFeeds ? fetchJsonOrNull(fetchImpl, LIVE_RATE_CARD_URL, timeoutMs) : Promise.resolve(null),
    includeNetworkFeeds ? fetchJsonOrNull(fetchImpl, LIVE_ROUTABILITY_URL, timeoutMs) : Promise.resolve(null),
  ]);

  let catalog = HOST_CATALOG;
  let catalogSource = 'snapshot';
  if (rawCandidates && sigJson && releaseJson) {
    try {
      const verified = await verifyCatalogSignatureAndDigest(rawCandidates, sigJson, releaseJson);
      if (verified.ok) {
        const parsedCandidates = JSON.parse(rawCandidates);
        catalog = parseCatalogSnapshot(parsedCandidates, releaseJson, { feedSource: 'live' });
        catalogSource = 'live';
      }
    } catch {
      catalog = HOST_CATALOG;
      catalogSource = 'snapshot';
    }
  }

  return {
    catalog,
    rateCard: rateCard && typeof rateCard === 'object' ? rateCard : null,
    routability: routability && typeof routability === 'object' ? routability : null,
    sources: {
      catalog: catalogSource,
      rateCard: rateCard ? 'live' : 'unavailable',
      routability: routability ? 'live' : 'unavailable',
    },
  };
}
