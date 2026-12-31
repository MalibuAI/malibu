import { initNewsBanner } from './news-banner.mjs';
import { captureFirstTouchReferral } from './referral-attribution.mjs';
import { initCommunityDock } from './community-dock.mjs';
import { initHoliday } from './holiday.mjs';
import { initLanguageMenu } from './language-menu.mjs';
import { initResourcesMenu } from './resources-menu.mjs';

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  captureFirstTouchReferral();
  initNewsBanner();
  initCommunityDock();
  initHoliday();
  initLanguageMenu();
  initResourcesMenu();
  const translated = {
    'zh-CN': () => import('./zh/runtime.mjs'),
    es: () => import('./es/runtime.mjs'),
    'pt-BR': () => import('./pt/runtime.mjs'),
    tr: () => import('./tr/runtime.mjs'),
    vi: () => import('./vi/runtime.mjs'),
    id: () => import('./id/runtime.mjs'),
  };
  translated[document.documentElement.lang]?.().then(({ start }) => start());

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
}
