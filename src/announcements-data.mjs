export const DEFAULT_ANNOUNCEMENTS = [
  {
    id: 'deepseek-v41-tee-2026-12',
    badge: 'NEW',
    text: 'DeepSeek V4.1 Flash Uncensored on Intel TDX & NVIDIA TEE ($0.29 in / $1.19 out per 1M)',
    href: '/console/?model=deepseek%2Fdeepseek-v4.1-flash-uncensored-tee',
  },
  {
    id: 'glm53-uncensored-2026-12',
    badge: 'LIVE',
    text: '52+ uncensored & frontier models live on Malibu Router, plus 100k free tokens/day on standard pool',
    href: '/models/',
  },
  {
    id: 'malibu-mac-app-2026-12',
    badge: 'MAC APP',
    text: 'Malibu for Mac: local AI (Chat, Swarms, Models) & join the network as a node',
    href: '/#app-tour',
  },
];

function isSafeAnnouncementHref(href) {
  if (typeof href !== 'string') return false;
  const trimmed = href.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//');
  }
  return trimmed.startsWith('https://');
}

export function normalizeAnnouncements(payload) {
  const list = Array.isArray(payload) ? payload : payload?.items;
  if (!Array.isArray(list)) return [];
  const out = [];
  const seen = new Set();
  for (const row of list) {
    if (!row || typeof row !== 'object') continue;
    const id = typeof row.id === 'string' ? row.id.trim() : '';
    const badge = typeof row.badge === 'string' ? row.badge.trim() : '';
    const text = typeof row.text === 'string' ? row.text.trim() : '';
    const href = typeof row.href === 'string' ? row.href.trim() : '';
    if (!id || !badge || !text || !isSafeAnnouncementHref(href)) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id, badge, text, href });
  }
  return out;
}
