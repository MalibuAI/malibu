// Relay for the public attestation collateral the /verify page needs to check
// Hop-2 (GPU host) evidence in the browser. Intel PCS and NVIDIA's CRL host
// send no CORS headers, so the browser cannot fetch them itself.
//
// The relay is untrusted transport: the page checks every signature itself
// (Intel collateral to the pinned Intel SGX Root CA, NVIDIA's JWKS and root
// CRL to the pinned NVIDIA root key), so the relay cannot forge a result,
// though it can withhold one. It fetches only the fixed public URLs below,
// takes no URL from the caller, sends no credentials, refuses redirects and
// bounds every body.
//
//   GET /api/tee-collateral?source=intel&fmspc=<12 hex>&ca=platform|processor
//   GET /api/tee-collateral?source=nvidia[&fresh=1]
//
// Only these parameters are accepted, each once; a valid request in another
// order is redirected to the canonical query. `fresh=1` asks this instance
// for a new upstream copy (the page asks once when NVIDIA's keys or CRL look
// stale); it is honoured at most once per key per minute, shares any fetch
// in flight, and is never cached downstream.

const INTEL_PCS = 'https://api.trustedservices.intel.com';
const INTEL_ROOT_CRL = 'https://certificates.trustedservices.intel.com/IntelSGXRootCA.der';
const NVIDIA_JWKS = 'https://nras.attestation.nvidia.com/.well-known/jwks.json';
const NVIDIA_ROOT_CRL = 'https://crl.ndis.nvidia.com/crl-nras/nv-nras-l1-root.crl';
// Raw body caps; base64 adds a third, and every answer must stay under the
// platform's 4.5 MB response limit.
const MAX_TCB_BYTES = 512 * 1024;
const MAX_QE_BYTES = 128 * 1024;
const MAX_PCK_CRL_BYTES = 1024 * 1024;
const MAX_JWKS_BYTES = 2 * 1024 * 1024;
const MAX_CRL_BYTES = 256 * 1024;
const MAX_CHAIN_HEADER = 16 * 1024;
const TIMEOUT_MS = 8000;

const OK_TTL_MS = 10 * 60 * 1000;
const FAIL_TTL_MS = 30 * 1000;
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX = 30; // requests per IP per window, per instance
const MAX_TRACKED_IPS = 10000;
const MAX_CACHE_ENTRIES = 512;
const FRESH_MIN_AGE_MS = 60 * 1000;

// Successful answers are cached briefly downstream; revocation lists are
// re-read at least hourly. Failures are cached for 30 seconds.
const CACHE_OK = 'public, max-age=300, s-maxage=3600';
const CACHE_FAIL = 'public, max-age=30, s-maxage=30';

const cache = new Map(); // key -> { until, fetchedAt, value } | { until, error }
const inflight = new Map(); // key -> Promise
const lastFresh = new Map(); // key -> when its last fresh fetch started
const hits = new Map(); // ip -> { start, count }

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

async function get(url, maxBytes, header) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const resp = await fetch(url, { signal: controller.signal, redirect: 'error', credentials: 'omit', headers: { 'Accept-Encoding': 'identity' } });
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
  } finally {
    clearTimeout(timer);
  }
}

function remember(key, entry) {
  cache.delete(key); // re-insert so Map order is oldest-written first
  if (cache.size >= MAX_CACHE_ENTRIES) {
    const now = Date.now();
    for (const [k, v] of cache) if (v.until <= now) cache.delete(k);
    for (const k of cache.keys()) {
      if (cache.size < MAX_CACHE_ENTRIES) break;
      cache.delete(k);
    }
  }
  cache.set(key, entry);
}

/**
 * One cached, coalesced fetch per key: successes for OK_TTL_MS, failures for
 * FAIL_TTL_MS. Every request for a key shares one in-flight fetch.
 *
 * `fresh` asks for a new upstream copy, but is honoured only when the cached
 * copy is at least FRESH_MIN_AGE_MS old and no other fresh fetch for the key
 * started in that window; otherwise it is an ordinary request. A failed fresh
 * fetch never replaces a good cached copy (that copy is answered instead) and
 * is not cached itself.
 */
function cached(key, load, { fresh = false } = {}) {
  const now = Date.now();
  const hit = cache.get(key);
  const live = hit && hit.until > now ? hit : null;
  if (inflight.has(key)) return inflight.get(key);
  if (fresh) {
    const recentCopy = hit?.value !== undefined && now - hit.fetchedAt < FRESH_MIN_AGE_MS;
    const recentFresh = now - (lastFresh.get(key) ?? -Infinity) < FRESH_MIN_AGE_MS;
    if (recentCopy || recentFresh) fresh = false;
  }
  if (!fresh && live) return live.error ? Promise.reject(live.error) : Promise.resolve(live.value);
  if (fresh) lastFresh.set(key, now);
  const p = load().then(
    (value) => {
      remember(key, { until: Date.now() + OK_TTL_MS, fetchedAt: Date.now(), value });
      return value;
    },
    (error) => {
      if (fresh) {
        const good = cache.get(key);
        if (good?.value !== undefined && good.until > Date.now()) return good.value;
        throw error;
      }
      remember(key, { until: Date.now() + FAIL_TTL_MS, error });
      throw error;
    },
  ).finally(() => {
    if (inflight.get(key) === p) inflight.delete(key);
  });
  inflight.set(key, p);
  return p;
}

// The client address. On Vercel the edge overwrites x-real-ip and
// x-forwarded-for with the address it saw (a client cannot set them), so
// x-real-ip is trusted here. Off Vercel these headers may be client-set: the
// per-IP limit is then advisory, and upstream fetches stay bounded by the
// cache, the shared in-flight fetch and the fresh=1 throttle, not by it.
function clientIP(req) {
  const h = req.headers || {};
  const real = typeof h['x-real-ip'] === 'string' ? h['x-real-ip'].trim() : '';
  if (real) return real.slice(0, 64);
  const fwd = typeof h['x-forwarded-for'] === 'string' ? h['x-forwarded-for'].split(',')[0].trim() : '';
  return (fwd || req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

/**
 * A fixed-window per-IP limit, kept in this instance's memory. When the table
 * is full, expired windows go first, then the oldest; live limits are never
 * all reset at once.
 */
function rateLimited(ip, now = Date.now()) {
  let h = hits.get(ip);
  if (!h || now - h.start >= RATE_WINDOW_MS) {
    hits.delete(ip);
    if (hits.size >= MAX_TRACKED_IPS) {
      for (const [k, v] of hits) if (now - v.start >= RATE_WINDOW_MS) hits.delete(k);
      for (const k of hits.keys()) {
        if (hits.size < MAX_TRACKED_IPS) break;
        hits.delete(k);
      }
    }
    h = { start: now, count: 0 };
    hits.set(ip, h);
  }
  h.count++;
  return h.count > RATE_MAX;
}

/**
 * Parses the query against the allowlist. Returns { error } for a bad
 * request, else { source, fmspc, ca, fresh, canonical } where canonical is
 * the query string the request should have used.
 */
function parseQuery(search) {
  const raw = search.startsWith('?') ? search.slice(1) : search;
  const params = new URLSearchParams(raw);
  const allowed = new Set(['source', 'fmspc', 'ca', 'fresh']);
  const seen = new Set();
  for (const [k] of params) {
    if (!allowed.has(k)) return { error: `unknown parameter ${JSON.stringify(k.slice(0, 32))}` };
    if (seen.has(k)) return { error: `parameter ${k} given more than once` };
    seen.add(k);
  }
  const source = params.get('source');
  if (source === 'nvidia') {
    if (seen.has('fmspc') || seen.has('ca')) return { error: 'fmspc and ca apply only to source=intel' };
    const fresh = params.get('fresh');
    if (fresh !== null && fresh !== '1') return { error: 'fresh must be 1' };
    const canonical = fresh ? 'source=nvidia&fresh=1' : 'source=nvidia';
    return { source, fresh: Boolean(fresh), canonical, raw };
  }
  if (source === 'intel') {
    const fmspc = params.get('fmspc') || '';
    const ca = params.get('ca') || '';
    if (seen.has('fresh')) return { error: 'fresh applies only to source=nvidia' };
    if (!/^[0-9a-f]{12}$/.test(fmspc) || (ca !== 'platform' && ca !== 'processor')) {
      return { error: 'fmspc must be 12 lowercase hex and ca platform or processor' };
    }
    return { source, fmspc, ca, fresh: false, canonical: `source=intel&fmspc=${fmspc}&ca=${ca}`, raw };
  }
  return { error: 'source must be intel or nvidia' };
}

async function nvidiaAnswer(fresh) {
  const [jwks, crl] = await Promise.all([
    cached('nvidia:jwks', () => get(NVIDIA_JWKS, MAX_JWKS_BYTES), { fresh }),
    cached('nvidia:crl', () => get(NVIDIA_ROOT_CRL, MAX_CRL_BYTES), { fresh }),
  ]);
  return { status: 'OK', jwks_base64: jwks.body, root_crl_base64: crl.body };
}

async function intelAnswer(fmspc, ca) {
  // QE Identity and the root CRL do not depend on the platform, the PCK CRL
  // only on its CA, TCB Info on the FMSPC: each is cached under its own key.
  const [tcb, qe, pckCRL, rootCRL] = await Promise.all([
    cached(`intel:tcb:${fmspc}`, () => get(`${INTEL_PCS}/tdx/certification/v4/tcb?fmspc=${fmspc}`, MAX_TCB_BYTES, 'TCB-Info-Issuer-Chain')),
    cached('intel:qe', () => get(`${INTEL_PCS}/tdx/certification/v4/qe/identity`, MAX_QE_BYTES, 'SGX-Enclave-Identity-Issuer-Chain')),
    cached(`intel:pckcrl:${ca}`, () => get(`${INTEL_PCS}/sgx/certification/v4/pckcrl?ca=${ca}&encoding=der`, MAX_PCK_CRL_BYTES)),
    cached('intel:rootcrl', () => get(INTEL_ROOT_CRL, MAX_CRL_BYTES)),
  ]);
  return {
    status: 'OK',
    tcb_info_base64: tcb.body,
    tcb_info_issuer_chain: tcb.chain,
    qe_identity_base64: qe.body,
    qe_identity_issuer_chain: qe.chain,
    pck_crl_base64: pckCRL.body,
    root_crl_base64: rootCRL.body,
  };
}

async function handler(req, res) {
  const send = (status, body, cacheControl = 'no-store') => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', cacheControl);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(JSON.stringify(body));
  };
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return send(405, { error: 'method_not_allowed' });
  }
  const url = new URL(req.url || '/', 'http://relay.invalid');
  const q = parseQuery(url.search);
  if (q.error) return send(400, { error: 'invalid_request', detail: q.error });
  if (q.raw !== q.canonical) {
    res.statusCode = 308;
    res.setHeader('Location', `/api/tee-collateral?${q.canonical}`);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.end();
  }
  if (rateLimited(clientIP(req))) {
    res.setHeader('Retry-After', String(Math.ceil(RATE_WINDOW_MS / 1000)));
    return send(429, { error: 'rate_limited' });
  }
  try {
    const body = q.source === 'nvidia' ? await nvidiaAnswer(q.fresh) : await intelAnswer(q.fmspc, q.ca);
    return send(200, body, q.fresh ? 'no-store' : CACHE_OK);
  } catch (err) {
    return send(200, { status: 'UNAVAILABLE', detail: err?.name === 'AbortError' ? 'source request timed out' : 'collateral unavailable' }, q.fresh ? 'no-store' : CACHE_FAIL);
  }
}

module.exports = handler;
// Tests only: clear this instance's caches and counters.
module.exports._cacheSizeForTests = () => cache.size;
module.exports._resetForTests = () => {
  cache.clear();
  inflight.clear();
  lastFresh.clear();
  hits.clear();
};
