/**
 * The language menu in the site nav, and a one-line suggestion when the
 * visitor's browser prefers another language we have. The markup and every word
 * come from scripts/build-languages.mjs, so a new language needs no change here.
 */
const CHOICE_KEY = 'malibu_language';
const base = (code) => String(code).toLowerCase().split('-')[0];

/** The first browser language that the site has, or null. */
export function preferredLanguage(browserLanguages, siteCodes) {
  for (const wanted of browserLanguages || []) {
    const match = siteCodes.find((code) => base(code) === base(wanted));
    if (match) return match;
  }
  return null;
}

const remember = (win, code) => {
  try { win.localStorage.setItem(CHOICE_KEY, code); } catch { /* storage may be blocked */ }
};
const remembered = (win) => {
  try { return win.localStorage.getItem(CHOICE_KEY); } catch { return null; }
};

/** The address to open instead of `path` for a visitor who chose the language at `home`. */
export function pathInLanguage(path, translatedPages, home) {
  return translatedPages.includes(path) ? home + path.slice(1) : null;
}

export function initLanguageMenu({ doc = document, win = window } = {}) {
  const menu = doc.querySelector('[data-language-menu]');
  if (!menu) return;
  const links = [...menu.querySelectorAll('a[hreflang]')];
  const translated = menu.dataset.languageMenu === 'page';
  const chosen = () => links.find((link) => link.hreflang === remembered(win))?.hreflang; // ignores languages we no longer have
  const go = (link) => {
    remember(win, link.hreflang);
    if (!translated) return; // the home page has other sections
    link.href = link.getAttribute('href').split(/[?#]/)[0] + win.location.search + win.location.hash;
  };
  // The notice on translated pages links to the English version too.
  doc.querySelectorAll('a[data-lang-switch]').forEach((link) => link.addEventListener('click', () => go(link)));
  doc.addEventListener('click', (e) => { if (!menu.contains(e.target)) menu.open = false; });
  doc.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !menu.open) return;
    menu.open = false;
    menu.querySelector('summary').focus();
  });

  if (doc.documentElement.lang !== 'en') {
    if (!chosen()) remember(win, doc.documentElement.lang); // opening a shared link never overrides a choice
    return;
  }

  // Many pages are English only, so their links lead back to the chosen language.
  const follow = (e) => {
    const home = links.find((link) => link.hreflang === chosen() && link.hreflang !== 'en');
    const target = e.target.closest?.('a[href]');
    if (!home || !target || target.origin !== win.location.origin || target.matches('[data-lang-switch]')) return;
    const path = pathInLanguage(target.pathname, menu.dataset.translatedPages.split(' '), `/${home.getAttribute('href').split('/')[1]}/`);
    if (path && target.pathname !== win.location.pathname) target.pathname = path;
  };
  doc.addEventListener('click', follow, true);
  doc.addEventListener('auxclick', follow, true);

  // Suggest only on English pages, and never again after any choice.
  if (chosen()) return;
  const code = preferredLanguage(win.navigator.languages, links.map((link) => link.hreflang));
  const link = links.find((item) => item.hreflang === code);
  if (!link?.dataset.suggest) return;

  const box = doc.createElement('div');
  box.className = 'language-suggestion';
  box.lang = code;
  const open = doc.createElement('a');
  open.href = link.getAttribute('href');
  open.hreflang = code;
  open.textContent = link.dataset.suggest;
  open.addEventListener('click', () => { go(link); open.href = link.href; });
  const close = doc.createElement('button');
  close.type = 'button';
  close.setAttribute('aria-label', link.dataset.suggestClose);
  close.textContent = '×';
  close.addEventListener('click', () => { remember(win, 'en'); box.remove(); });
  box.append(open, close);
  menu.closest('nav').append(box);
}
