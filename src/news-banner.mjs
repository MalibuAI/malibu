import { DEFAULT_ANNOUNCEMENTS, normalizeAnnouncements } from './announcements-data.mjs';

const NEWS_DISMISS_KEY = 'malibu_dismissed_news';

function createNewsBannerElements(doc) {
  const banner = doc.createElement('div');
  banner.className = 'news-banner';
  banner.setAttribute('role', 'region');
  banner.setAttribute('aria-label', 'Site announcements');
  banner.setAttribute('data-news-banner', '');

  const link = doc.createElement('a');
  link.className = 'news-banner-link';
  link.setAttribute('data-news-link', '');

  const badge = doc.createElement('span');
  badge.className = 'news-banner-badge';
  badge.setAttribute('data-news-badge', '');

  const text = doc.createElement('span');
  text.className = 'news-banner-text';
  text.setAttribute('data-news-text', '');

  const chevron = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  chevron.setAttribute('class', 'news-banner-chevron');
  chevron.setAttribute('width', '12');
  chevron.setAttribute('height', '12');
  chevron.setAttribute('viewBox', '0 0 12 12');
  chevron.setAttribute('fill', 'none');
  chevron.setAttribute('aria-hidden', 'true');
  const chevPath = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
  chevPath.setAttribute('d', 'M4.25 2.5 L7.75 6 L4.25 9.5');
  chevPath.setAttribute('stroke', 'currentColor');
  chevPath.setAttribute('stroke-width', '1.6');
  chevPath.setAttribute('stroke-linecap', 'round');
  chevPath.setAttribute('stroke-linejoin', 'round');
  chevron.appendChild(chevPath);

  link.append(badge, text, chevron);

  const controls = doc.createElement('div');
  controls.className = 'news-banner-controls';

  const nextBtn = doc.createElement('button');
  nextBtn.type = 'button';
  nextBtn.className = 'news-banner-next';
  nextBtn.setAttribute('data-news-next', '');
  nextBtn.setAttribute('aria-label', 'Next announcement');
  nextBtn.textContent = '›';

  const closeBtn = doc.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'news-banner-close';
  closeBtn.setAttribute('data-news-close', '');
  closeBtn.setAttribute('aria-label', 'Dismiss announcement');
  closeBtn.textContent = '×';

  controls.append(nextBtn, closeBtn);
  banner.append(link, controls);

  return { banner, link, badge, text, nextBtn, closeBtn };
}

/**
 * Hydrates a prerendered top coral announcement banner (for zero CLS) or
 * creates one if absent, and syncs live updates from /news.json.
 */
export function initNewsBanner({
  doc = typeof document !== 'undefined' ? document : null,
  win = typeof window !== 'undefined' ? window : null,
  fetchFn = typeof fetch === 'function' ? fetch : null,
  feedUrl = '/news.json',
} = {}) {
  if (!doc || !doc.querySelector('[data-nav-pill]')) return null;

  const existing = doc.querySelector('[data-news-banner]');
  if (existing?.dataset?.newsHydrated === '1') return null;

  let items = DEFAULT_ANNOUNCEMENTS.slice();
  const batchKey = () => items.map((item) => item.id).join('|');

  let nodes;
  if (existing) {
    const link = existing.querySelector('[data-news-link]');
    const badge = existing.querySelector('[data-news-badge]');
    const text = existing.querySelector('[data-news-text]');
    const nextBtn = existing.querySelector('[data-news-next]');
    const closeBtn = existing.querySelector('[data-news-close]');
    if (link && badge && text && nextBtn && closeBtn) {
      nodes = { banner: existing, link, badge, text, nextBtn, closeBtn };
    }
  }
  const hydratedFromSsr = Boolean(nodes);
  if (!nodes) {
    nodes = createNewsBannerElements(doc);
  }
  const { banner, link, badge, text, nextBtn, closeBtn } = nodes;
  banner.dataset.newsHydrated = '1';

  const removeBanner = () => {
    banner.remove();
    doc.body.classList.remove('has-news-banner');
  };

  try {
    if (win?.sessionStorage?.getItem(NEWS_DISMISS_KEY) === batchKey()) {
      if (hydratedFromSsr) removeBanner();
      return null;
    }
  } catch {
    // Ignore storage access restrictions
  }

  let idx = 0;
  let timer = null;
  const reducedMotion = typeof win?.matchMedia === 'function'
    && win.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const paintItem = (nextIdx) => {
    if (!items.length) return;
    idx = ((nextIdx % items.length) + items.length) % items.length;
    const item = items[idx];
    if (banner.getAttribute('data-news-id') !== item.id) {
      banner.setAttribute('data-news-id', item.id);
    }
    if (badge.textContent !== item.badge) badge.textContent = item.badge;
    if (text.textContent !== item.text) text.textContent = item.text;
    if (link.getAttribute('href') !== item.href) link.setAttribute('href', item.href);
    nextBtn.hidden = items.length <= 1;
  };

  const stopCycle = () => {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  };

  const startCycle = () => {
    stopCycle();
    if (reducedMotion || items.length <= 1) return;
    timer = setInterval(() => paintItem(idx + 1), 6500);
  };

  nextBtn.addEventListener('click', () => {
    paintItem(idx + 1);
    startCycle();
  });

  closeBtn.addEventListener('click', () => {
    stopCycle();
    try {
      win?.sessionStorage?.setItem(NEWS_DISMISS_KEY, batchKey());
    } catch {
      // Ignore storage access restrictions
    }
    removeBanner();
  });

  banner.addEventListener('mouseenter', stopCycle);
  banner.addEventListener('mouseleave', startCycle);
  banner.addEventListener('focusin', stopCycle);
  banner.addEventListener('focusout', startCycle);

  paintItem(0);
  if (!hydratedFromSsr) {
    if (existing) existing.remove();
    doc.body.prepend(banner);
  }
  doc.body.classList.add('has-news-banner');
  startCycle();

  const syncPromise = typeof fetchFn === 'function'
    ? fetchFn(feedUrl, { cache: 'no-cache' })
        .then((res) => (res && res.ok ? res.json() : null))
        .then((payload) => {
          if (!payload) return;
          const fresh = normalizeAnnouncements(payload);
          if (!fresh.length) {
            if (Array.isArray(payload?.items)) {
              stopCycle();
              removeBanner();
            }
            return;
          }
          const freshKey = fresh.map((item) => item.id).join('|');
          try {
            if (win?.sessionStorage?.getItem(NEWS_DISMISS_KEY) === freshKey) {
              stopCycle();
              removeBanner();
              return;
            }
          } catch {
            // Ignore storage access restrictions
          }
          if (freshKey !== batchKey() || JSON.stringify(fresh) !== JSON.stringify(items)) {
            items = fresh;
            paintItem(0);
            startCycle();
          }
        })
        .catch(() => {
          // Keep prerendered / embedded DEFAULT_ANNOUNCEMENTS on offline or network failure
        })
    : Promise.resolve();

  return { stopCycle, syncPromise };
}
