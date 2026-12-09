import { DEFAULT_NEWS_FEED } from './generated/news-fallback.mjs';
import { hasForbiddenTerms, isSafeNewsHref, selectWebBannerItems } from './news-feed.mjs';

export const DEFAULT_ANNOUNCEMENTS = Object.freeze(selectWebBannerItems(DEFAULT_NEWS_FEED));

export function normalizeAnnouncements(payload) {
  const list = Array.isArray(payload) ? payload : payload?.items;
  if (!Array.isArray(list)) return [];

  // Unified /news.json items carry cta_url, surfaces, or date+summary.
  const isUnifiedFeed = list.some(
    (row) => row && typeof row === 'object' && ('cta_url' in row || 'surfaces' in row || 'pinned_banner' in row),
  );
  if (isUnifiedFeed) {
    return selectWebBannerItems(payload);
  }

  const out = [];
  const seen = new Set();
  for (const row of list) {
    if (!row || typeof row !== 'object') continue;
    const id = typeof row.id === 'string' ? row.id.trim() : '';
    const badge = typeof row.badge === 'string' ? row.badge.trim() : '';
    const text = typeof (row.banner_text ?? row.text) === 'string' ? (row.banner_text ?? row.text).trim() : '';
    const href = typeof (row.cta_url ?? row.href) === 'string' ? (row.cta_url ?? row.href).trim() : '';
    if (!id || !badge || !text || !isSafeNewsHref(href, { allowAnyHttps: true })) continue;
    if (hasForbiddenTerms(`${badge} ${text}`)) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id, badge, text, href, ...(row.pinned_banner ? { pinned: true } : {}) });
  }
  const pinnedIdx = out.findIndex((item) => item.pinned);
  if (pinnedIdx > 0) {
    const [pinned] = out.splice(pinnedIdx, 1);
    out.unshift(pinned);
  }
  return out;
}
