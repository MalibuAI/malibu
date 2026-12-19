/**
 * Seasonal holiday layer for marketing pages: a Santa hat on the brand mark,
 * the Santa-hat sea lion as the homepage hero, and light snowfall. Runs only from Dec 1 through Jan 6 (visitor's local
 * time), so it switches itself off without a follow-up deploy.
 * Styles live in src/brand.css under `html.is-holiday`.
 */

const HAT_SVG = `<svg class="brand-hat" viewBox="0 0 24 20" aria-hidden="true" focusable="false">
  <path d="M3.5 15.5 C6 8.5 10 3.5 16 3 C19.5 2.8 21 5.5 20.5 8.5 C19 6.8 17.2 6.6 16.2 8 C15 10 15.2 13 15.8 15.5 Z" fill="#F76B57"/>
  <path d="M8 6.2 C10.5 4.2 13.2 3.3 16 3.1 C14 3.8 11.6 5.2 10 7.4 Z" fill="#FF9A8A" opacity="0.6"/>
  <rect x="1.8" y="14.2" width="16" height="4.4" rx="2.2" fill="#FAFBFF"/>
  <circle cx="20.6" cy="9.4" r="2.5" fill="#FAFBFF"/>
</svg>`;

export function isHolidaySeason(now = new Date()) {
  const month = now.getMonth(); // 0-based
  const day = now.getDate();
  return month === 11 || (month === 0 && day <= 6);
}

// Mirrored in the inline scripts in index.html; test/holiday.test.mjs keeps them in step.
export const HOLIDAY_MASCOT = {
  src: '/images/brand/sea-lion-hero-christmas.webp',
  width: 769,
  height: 756,
};

// Set on <html> by the inline season script in index.html's <head>.
export const HERO_PENDING_CLASS = 'holiday-hero-pending';

function revealHero(doc) {
  doc.documentElement?.classList?.remove(HERO_PENDING_CLASS);
}

/**
 * Fallback swap of the homepage hero sea lion for the Santa-hat plate.
 * Inline scripts in index.html normally hide the hero, set the plate before
 * first paint and mark data-holiday, so this only runs if they did not. The
 * plate is loaded first and swapped in once it has loaded; if it fails, the
 * neutral sea lion stays. Either way the hero is revealed again.
 */
export function swapHeroMascot(doc = document, ImageCtor = globalThis.Image) {
  const img = doc.querySelector('img.home-hero-mascot');
  if (!img || img.dataset.holiday) return;
  if (typeof ImageCtor !== 'function') {
    revealHero(doc);
    return;
  }
  img.dataset.holiday = 'pending';
  const next = new ImageCtor();
  next.decoding = 'async';
  next.onload = () => {
    img.width = HOLIDAY_MASCOT.width;
    img.height = HOLIDAY_MASCOT.height;
    img.src = HOLIDAY_MASCOT.src;
    img.dataset.holiday = 'on';
    revealHero(doc);
  };
  next.onerror = () => {
    delete img.dataset.holiday;
    revealHero(doc);
  };
  next.src = HOLIDAY_MASCOT.src;
}

function addHats() {
  document.querySelectorAll('.brand-lockup .brand-mark-circle').forEach((mark) => {
    const lockup = mark.closest('.brand-lockup');
    if (!lockup || lockup.querySelector('.brand-hat')) return;
    mark.insertAdjacentHTML('afterend', HAT_SVG);
  });
}

function startSnow() {
  const canvas = document.createElement('canvas');
  canvas.className = 'holiday-snow';
  canvas.setAttribute('aria-hidden', 'true');
  // Size it inline too: pages without brand.css would otherwise lay the canvas out at its
  // device-pixel size (2x the viewport on retina phones) and make the page scroll sideways.
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:60';
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  let width = 0;
  let height = 0;
  let flakes = [];
  let raf = 0;
  let last = 0;

  const makeFlake = (anyY) => ({
    x: Math.random() * width,
    y: anyY ? Math.random() * height : -4,
    r: 0.9 + Math.random() * 1.9,
    speed: 14 + Math.random() * 26, // px per second
    drift: 4 + Math.random() * 10,
    phase: Math.random() * Math.PI * 2,
    alpha: 0.55 + Math.random() * 0.4,
  });

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // ~1 flake per 14k px², capped so large screens stay cheap.
    const target = Math.min(140, Math.max(40, Math.round((width * height) / 14000)));
    while (flakes.length < target) flakes.push(makeFlake(true));
    flakes.length = target;
  };

  const frame = (t) => {
    const dt = last ? Math.min((t - last) / 1000, 0.05) : 0;
    last = t;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#FAFBFF';
    for (const f of flakes) {
      f.y += f.speed * dt;
      f.phase += dt * 0.8;
      const x = f.x + Math.sin(f.phase) * f.drift;
      if (f.y - f.r > height) Object.assign(f, makeFlake(false));
      ctx.globalAlpha = f.alpha;
      ctx.beginPath();
      ctx.arc(x, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    raf = requestAnimationFrame(frame);
  };

  const play = () => {
    if (raf) return;
    last = 0;
    raf = requestAnimationFrame(frame);
  };
  const pause = () => {
    cancelAnimationFrame(raf);
    raf = 0;
  };

  resize();
  window.addEventListener('resize', resize, { passive: true });
  document.addEventListener('visibilitychange', () => (document.hidden ? pause() : play()));
  if (!document.hidden) play();
}

export function initHoliday(now = new Date()) {
  if (typeof document === 'undefined') return;
  if (!isHolidaySeason(now)) {
    // A load that straddles midnight into Jan 7 can leave the hero hidden.
    revealHero(document);
    return;
  }
  document.documentElement.classList.add('is-holiday');
  addHats();
  swapHeroMascot();
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (!reduceMotion) startSnow();
}
