export const THEME_STORAGE_KEY = 'malibu-console-theme';
export const THEME_COLOR = {
  dark: '#0B1117',
  light: '#F6F9FB',
};

const SUN_ICON = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="8" r="3"/><path d="M8 1.5v1.25M8 13.25v1.25M1.5 8h1.25M13.25 8h1.25M3.4 3.4l.9.9M11.7 11.7l.9.9M3.4 12.6l.9-.9M11.7 4.3l.9-.9"/></svg>';
const MOON_ICON = '<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.5 9.6A5.75 5.75 0 0 1 6.4 2.5a5.75 5.75 0 1 0 7.1 7.1Z"/></svg>';

/** Dark is the default; only a saved "light" switches Console to light mode. */
export function readStoredTheme(storage) {
  try {
    return storage?.getItem(THEME_STORAGE_KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

function safeStorage() {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function currentTheme() {
  if (typeof document === 'undefined') return 'dark';
  return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
}

function syncToggleButton(btn, theme) {
  const next = theme === 'dark' ? 'light' : 'dark';
  const label = `Switch to ${next} mode`;
  btn.innerHTML = next === 'light' ? SUN_ICON : MOON_ICON;
  btn.setAttribute('aria-label', label);
  btn.setAttribute('title', label);
  btn.setAttribute('aria-pressed', theme === 'light' ? 'true' : 'false');
}

export function applyTheme(theme) {
  const next = theme === 'light' ? 'light' : 'dark';
  if (typeof document === 'undefined') return next;
  document.documentElement.setAttribute('data-theme', next);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_COLOR[next]);
  document.querySelectorAll('[data-theme-toggle]').forEach((btn) => syncToggleButton(btn, next));
  return next;
}

export function setTheme(theme) {
  const next = theme === 'light' ? 'light' : 'dark';
  try {
    safeStorage()?.setItem(THEME_STORAGE_KEY, next);
  } catch {
    // Private browsing: keep the choice for this page load only.
  }
  return applyTheme(next);
}

export function toggleTheme() {
  return setTheme(currentTheme() === 'dark' ? 'light' : 'dark');
}

export function mountThemeToggles(root = document) {
  const theme = applyTheme(readStoredTheme(safeStorage()));
  const buttons = root.querySelectorAll('[data-theme-toggle]');
  buttons.forEach((btn) => {
    syncToggleButton(btn, theme);
    if (btn.dataset.themeBound === '1') return;
    btn.dataset.themeBound = '1';
    btn.addEventListener('click', () => {
      toggleTheme();
    });
  });
  return theme;
}
