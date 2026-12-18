// Public rate-card source for pages, the Console and the prerender.
//
// Routed models are priced in the merged view,
// GET /v1/rate-card?include_routed=1, which carries the signed rows plus the
// routed rows. The plain card holds signed rows only, so routed models moved
// out of the signed card would show no price there. The merged view is read
// first; if it fails or has no rows, the plain card is used so prices for signed rows never
// regress.
export const RATE_CARD_PATH = '/v1/rate-card';
export const RATE_CARD_MERGED_PATH = '/v1/rate-card?include_routed=1';

function hasRows(card) {
  return Boolean(card && typeof card === 'object' && card.rows && typeof card.rows === 'object' && Object.keys(card.rows).length > 0);
}

// loadRateCard(getJson, base) returns the merged card, else the plain card.
// getJson(url) must resolve to parsed JSON or throw.
export async function loadRateCard(getJson, base = '') {
  try {
    const merged = await getJson(`${base}${RATE_CARD_MERGED_PATH}`);
    if (hasRows(merged)) return merged;
  } catch {
    // fall through to the plain card
  }
  return getJson(`${base}${RATE_CARD_PATH}`);
}
