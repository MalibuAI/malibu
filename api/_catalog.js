const API_ORIGIN = 'https://api.malibu.tech';
const DOCS_EXCLUDED_TERM = /\b(venice)\b/i;

function readSnapshotSafe() {
  try {
    // Static require lets Vercel NFT bundle the JSON fallback without making it a hard dependency.
    return require('../src/data/live-snapshot.json') || {};
  } catch (err) {
    console.warn('[api/_catalog] fallback snapshot unavailable:', err?.message || 'unknown');
    return {};
  }
}

async function fetchJsonOrNull(url, timeoutMs = 4500) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function loadCatalogInputs({ readSnapshot = readSnapshotSafe, fetchJson = fetchJsonOrNull } = {}) {
  const [liveRoutability, liveRouterStats, liveRateCard, liveModels] = await Promise.all([
    fetchJson(`${API_ORIGIN}/v1/stats/routability`),
    fetchJson(`${API_ORIGIN}/v1/stats/router.json`),
    fetchJson(`${API_ORIGIN}/v1/rate-card`),
    fetchJson(`${API_ORIGIN}/v1/models`),
  ]);

  const needSnapshot = !liveRoutability || !liveRouterStats || !liveRateCard || !liveModels;
  const snapshot = needSnapshot ? (readSnapshot() || {}) : {};

  const routability = liveRoutability || snapshot.routability || null;
  const routerStats = liveRouterStats || snapshot.routerStats || null;
  const rateCard = liveRateCard || snapshot.rateCard || null;
  const models = liveModels || snapshot.liveModels || null;

  // Fail closed instead of emitting misleading status:'off'/available:false if a required
  // live feed failed and the committed snapshot lacks that section.
  if (!routability || !routerStats || !rateCard || !models) {
    throw new Error('Required catalog feed unavailable and fallback snapshot incomplete');
  }

  return { routability, routerStats, rateCard, liveModels: models };
}

module.exports = {
  API_ORIGIN,
  DOCS_EXCLUDED_TERM,
  readSnapshotSafe,
  fetchJsonOrNull,
  loadCatalogInputs,
};
