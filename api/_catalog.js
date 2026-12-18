const API_ORIGIN = 'https://api.malibu.tech';

async function fetchJsonOrNull(url, timeoutMs = 4500) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

// Routed models are priced in the merged view (signed rows plus routed rows);
// fall back to the plain signed card so signed prices never regress.
async function fetchRateCard(fetchJson) {
  let merged = null;
  try {
    merged = await fetchJson(`${API_ORIGIN}/v1/rate-card?include_routed=1`);
  } catch {
    merged = null; // fall through to the plain card
  }
  if (merged && typeof merged === 'object' && merged.rows && typeof merged.rows === 'object' && Object.keys(merged.rows).length > 0) return merged;
  return fetchJson(`${API_ORIGIN}/v1/rate-card`);
}

async function loadCatalogInputs({ fetchJson = fetchJsonOrNull } = {}) {
  const [routability, routerStats, rateCard, liveModels] = await Promise.all([
    fetchJson(`${API_ORIGIN}/v1/stats/routability`),
    fetchJson(`${API_ORIGIN}/v1/stats/router.json`),
    fetchRateCard(fetchJson),
    fetchJson(`${API_ORIGIN}/v1/models`),
  ]);

  // Require rateCard plus live status/capabilities from routerStats or liveModels
  // so transient failure on one non-critical feed (e.g. Apple Silicon routability)
  // does not take down all GEO endpoints, while avoiding misleading all-off payloads.
  if (!rateCard || (!routerStats && !liveModels)) {
    throw new Error('Required live catalog feed unavailable');
  }

  return { routability, routerStats, rateCard, liveModels };
}

module.exports = {
  API_ORIGIN,
  fetchJsonOrNull,
  loadCatalogInputs,
};
