import { DEFAULT_ANNOUNCEMENTS, normalizeAnnouncements } from './announcements-data.mjs';
import { captureFirstTouchReferral } from './referral-attribution.mjs';

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  captureFirstTouchReferral();
}

const NEWS_DISMISS_KEY = 'malibu_dismissed_news';

function initNewsBanner() {
  if (typeof document === 'undefined') return;
  if (!document.querySelector('[data-nav-pill]')) return;
  if (document.querySelector('[data-news-banner]')) return;

  let items = DEFAULT_ANNOUNCEMENTS.slice();
  const batchKey = () => items.map((item) => item.id).join('|');

  try {
    if (window.sessionStorage?.getItem(NEWS_DISMISS_KEY) === batchKey()) return;
  } catch {
    // Ignore storage access restrictions
  }

  const banner = document.createElement('div');
  banner.className = 'news-banner';
  banner.setAttribute('role', 'region');
  banner.setAttribute('aria-label', 'Site announcements');
  banner.setAttribute('data-news-banner', '');

  const link = document.createElement('a');
  link.className = 'news-banner-link';
  link.setAttribute('data-news-link', '');

  const badge = document.createElement('span');
  badge.className = 'news-banner-badge';
  badge.setAttribute('data-news-badge', '');

  const text = document.createElement('span');
  text.className = 'news-banner-text';
  text.setAttribute('data-news-text', '');

  const chevron = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  chevron.setAttribute('class', 'news-banner-chevron');
  chevron.setAttribute('width', '12');
  chevron.setAttribute('height', '12');
  chevron.setAttribute('viewBox', '0 0 12 12');
  chevron.setAttribute('fill', 'none');
  chevron.setAttribute('aria-hidden', 'true');
  const chevPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  chevPath.setAttribute('d', 'M4.25 2.5 L7.75 6 L4.25 9.5');
  chevPath.setAttribute('stroke', 'currentColor');
  chevPath.setAttribute('stroke-width', '1.6');
  chevPath.setAttribute('stroke-linecap', 'round');
  chevPath.setAttribute('stroke-linejoin', 'round');
  chevron.appendChild(chevPath);

  link.append(badge, text, chevron);

  const controls = document.createElement('div');
  controls.className = 'news-banner-controls';

  const nextBtn = document.createElement('button');
  nextBtn.type = 'button';
  nextBtn.className = 'news-banner-next';
  nextBtn.setAttribute('data-news-next', '');
  nextBtn.setAttribute('aria-label', 'Next announcement');
  nextBtn.textContent = '›';

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'news-banner-close';
  closeBtn.setAttribute('data-news-close', '');
  closeBtn.setAttribute('aria-label', 'Dismiss announcement');
  closeBtn.textContent = '×';

  controls.append(nextBtn, closeBtn);
  banner.append(link, controls);

  let idx = 0;
  let timer = null;
  const reducedMotion = typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const paintItem = (nextIdx) => {
    if (!items.length) return;
    idx = ((nextIdx % items.length) + items.length) % items.length;
    const item = items[idx];
    badge.textContent = item.badge;
    text.textContent = item.text;
    link.setAttribute('href', item.href);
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
      window.sessionStorage?.setItem(NEWS_DISMISS_KEY, batchKey());
    } catch {
      // Ignore storage access restrictions
    }
    banner.remove();
    document.body.classList.remove('has-news-banner');
  });

  banner.addEventListener('mouseenter', stopCycle);
  banner.addEventListener('mouseleave', startCycle);
  banner.addEventListener('focusin', stopCycle);
  banner.addEventListener('focusout', startCycle);

  paintItem(0);
  document.body.prepend(banner);
  document.body.classList.add('has-news-banner');
  startCycle();

  if (typeof fetch === 'function') {
    fetch('/announcements.json', { cache: 'no-cache' })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        const fresh = normalizeAnnouncements(payload);
        if (!fresh.length) return;
        const freshKey = fresh.map((item) => item.id).join('|');
        try {
          if (window.sessionStorage?.getItem(NEWS_DISMISS_KEY) === freshKey) {
            stopCycle();
            banner.remove();
            document.body.classList.remove('has-news-banner');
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
        // Keep embedded DEFAULT_ANNOUNCEMENTS on offline or network failure
      });
  }
}

initNewsBanner();

/** Mobile nav toggle for marketing pages */
document.querySelectorAll('[data-nav-pill]').forEach((nav) => {
  const toggle = nav.querySelector('[data-nav-toggle]');
  const menu = nav.querySelector('[data-nav-menu]');
  if (!toggle || !menu) return;

  toggle.addEventListener('click', () => {
    const open = nav.classList.toggle('nav-open');
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  });

  menu.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', () => {
      nav.classList.remove('nav-open');
      toggle.setAttribute('aria-expanded', 'false');
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && nav.classList.contains('nav-open')) {
      nav.classList.remove('nav-open');
      toggle.setAttribute('aria-expanded', 'false');
    }
  });
});
