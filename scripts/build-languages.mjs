/**
 * Writes the translated versions of PAGES (src/i18n/translate.mjs) into dist/
 * from the built English pages, and adds language links and hreflang tags to
 * every version. Runs after `vite build` and `seo:pages`; nothing is committed.
 *
 * Text lives in src/<language>/text.json. A new or reworded English block shows
 * in English until it gets an entry; this script lists it and `npm test` fails.
 * Pages without a translation get the language menu as well, and every page gets
 * the Resources menu.
 * It edits the built English pages too, so each run needs a fresh `npm run build`.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DomUtils, parseDocument } from 'htmlparser2';

import es from '../src/es/locale.mjs';
import id from '../src/id/locale.mjs';
import pt from '../src/pt/locale.mjs';
import tr from '../src/tr/locale.mjs';
import { localPath, PAGES, translateText, translateTree } from '../src/i18n/translate.mjs';
import vi from '../src/vi/locale.mjs';
import zh from '../src/zh/locale.mjs';
import { dom } from './lib/i18n-dom.mjs';
import { addResourcesMenu } from './lib/resources-menu.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://malibu.tech';
const META = /^(?:description|og:title|og:description|og:image:alt|twitter:title|twitter:description|twitter:image:alt)$/;
const withText = (locale) => ({ ...locale, dict: JSON.parse(readFileSync(join(ROOT, 'src', locale.dir, 'text.json'), 'utf8')) });
export const LANGUAGES = [withText(zh), withText(es), withText(pt), withText(tr), withText(vi), withText(id)];

const ENGLISH = { code: 'en', name: 'English', short: 'EN', menuLabel: 'Language' };
const GLOBE = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" aria-hidden="true"><circle cx="8" cy="8" r="6.5"/><path d="M1.5 8h13M8 1.5c2.2 2 2.8 4.3 2.8 6.5S10.2 12.5 8 14.5C5.8 12.5 5.2 10.2 5.2 8S5.8 3.5 8 1.5Z"/></svg>';

/** Puts the language menu into the nav. `versions` are the languages it lists, each with its `path`. */
function addMenu(html, page, versions, lang, translated) {
  const links = versions.map((v) => {
    const current = v.code === lang.code ? ' aria-current="true"' : '';
    const suggest = translated ? v.suggest : v.suggestHome;
    const hint = lang.code === 'en' && suggest ? ` data-suggest="${suggest}" data-suggest-close="${v.suggestClose}"` : '';
    return `\n        <a href="${v.path}" lang="${v.code}" hreflang="${v.code}" data-lang-switch${current}${hint}>${v.name}</a>`;
  }).join('');
  const note = translated ? '' : '\n        <p class="language-menu-note">This page is in English only. Other languages open the home page.</p>';
  const menu = `
    <details class="language-menu" data-language-menu="${translated ? 'page' : 'home'}" data-translated-pages="${PAGES.join(' ')}" translate="no">
      <summary aria-label="${lang.menuLabel}: ${lang.name}">${GLOBE}<span class="language-menu-short">${lang.short}</span><span class="language-menu-name">${lang.name}</span></summary>
      <div class="language-menu-list">${links}${note}
      </div>
    </details>`;
  const out = html.replace(/<div class="nav-links">[\s\S]*?<\/div>/, (navLinks) => navLinks + menu);
  if (out === html) throw new Error(`${page}: no nav links to put the language menu after`);
  return out;
}

/** Adds hreflang tags and the language menu. No `lang` means the English page. */
export function addLanguageLinks(html, page, lang = ENGLISH) {
  const versions = [{ ...ENGLISH, path: page }, ...LANGUAGES.map((l) => ({ ...l, path: localPath(page, l) }))];
  const alternates = [...versions, { code: 'x-default', path: page }]
    .map(({ code, path }) => `  <link rel="alternate" hreflang="${code}" href="${SITE}${path}" />\n`).join('');
  return addMenu(html.replace('</head>', () => `${alternates}</head>`), page, versions, lang, true);
}

/** The menu for a page that exists in English only: other languages open their home page. */
export function addHomeLanguageMenu(html, page) {
  const versions = [{ ...ENGLISH, path: page }, ...LANGUAGES.map((l) => ({ ...l, path: localPath('/', l) }))];
  return addMenu(html, page, versions, ENGLISH, false);
}

/** A built English page in another language. */
export function buildPage(html, page, lang, onMissing = null) {
  const doc = parseDocument(html, { decodeEntities: false });
  const find = (test) => DomUtils.findAll(test, doc.children);
  const decode = (value) => value.replace(/&amp;/g, '&');
  const encode = (value) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  find((el) => el.name === 'html')[0].attribs.lang = lang.code;
  for (const el of find((node) => node.name === 'meta')) {
    const name = el.attribs.name || el.attribs.property || '';
    if (META.test(name)) {
      const next = translateText(decode(el.attribs.content), lang, onMissing);
      if (next) el.attribs.content = encode(next);
    } else if (name === 'og:locale') el.attribs.content = lang.ogLocale;
    else if (name === 'og:url') el.attribs.content = SITE + localPath(page, lang);
  }
  for (const el of find((node) => node.name === 'link' && node.attribs.rel === 'canonical')) el.attribs.href = SITE + localPath(page, lang);
  for (const el of find((node) => node.name === 'link' && node.attribs.type === 'text/markdown')) el.attribs.hreflang = 'en';
  // Structured data stays with the English page it describes.
  for (const el of find((node) => node.name === 'script' && node.attribs.type === 'application/ld+json')) DomUtils.removeElement(el);

  // The language's own sea lion, all year: without these scripts and with data-holiday set, the Santa-hat swap leaves it alone.
  const mascot = lang.mascot && find((el) => el.name === 'img' && el.attribs.class === 'home-hero-mascot')[0];
  if (mascot) {
    mascot.attribs.src = lang.mascot;
    mascot.attribs['data-holiday'] = 'off';
    for (const el of find((node) => node.name === 'script' && ('data-holiday-season' in node.attribs || 'data-holiday-hero' in node.attribs))) DomUtils.removeElement(el);
  }

  const entityDom = {
    ...dom,
    text: (node) => decodeEntities(node.data),
    createText: (value) => dom.createText(value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')),
    attr: (el, name) => { const value = dom.attr(el, name); return value === null ? null : decodeEntities(value); },
    setAttr: (el, name, value) => dom.setAttr(el, name, encode(value)),
  };
  for (const el of [...find((node) => node.name === 'title' && node.parent?.name === 'head'), ...find((node) => node.name === 'body')]) {
    translateTree(el, lang, entityDom, onMissing);
  }

  const footer = find((el) => el.attribs?.class?.split(' ').includes('site-footer-bottom'))[0];
  let out = DomUtils.getOuterHTML(doc, { decodeEntities: false, encodeEntities: false });
  const open = footer && DomUtils.getOuterHTML(footer, { decodeEntities: false, encodeEntities: false });
  if (!open || !out.includes(open)) throw new Error(`${page}: no footer to hold the notice that English terms apply`);
  out = out.replace(open, () => `<p class="pricing-footnote" data-translation-notice>${lang.notice.replace('PAGE', page)}</p>\n${open}`);
  return out;
}

function decodeEntities(value) {
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', rarr: '→', larr: '←', uarr: '↑', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', hellip: '…', times: '×', copy: '©', infin: '∞' };
  return value
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&([a-z]+);/gi, (all, name) => named[name] ?? all);
}

function main() {
  const english = PAGES.map((page) => {
    const file = join(ROOT, 'dist', page, 'index.html');
    const html = readFileSync(file, 'utf8');
    if (html.includes('data-lang-switch')) throw new Error(`${page} already has language links; run npm run build first`);
    return { page, file, html: addResourcesMenu(html, page) };
  });
  for (const lang of LANGUAGES) {
    const missing = new Set();
    for (const { page, html } of english) {
      const out = join(ROOT, 'dist', localPath(page, lang), 'index.html');
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, addLanguageLinks(buildPage(html, page, lang, (key) => missing.add(key)), page, lang));
    }
    console.log(`${lang.dir}: wrote ${PAGES.length} pages, ${missing.size} text blocks left in English`);
    for (const key of missing) console.log(`  - ${key}`);
  }
  for (const { page, file, html } of english) writeFileSync(file, addLanguageLinks(html, page));

  const done = new Set([...PAGES, ...LANGUAGES.flatMap((lang) => PAGES.map((page) => localPath(page, lang)))]);
  let others = 0;
  for (const name of readdirSync(join(ROOT, 'dist'), { recursive: true })) {
    if (!/(^|[\\/])index\.html$/.test(name)) continue;
    const page = `/${name.replaceAll('\\', '/').slice(0, -'index.html'.length)}`;
    const file = join(ROOT, 'dist', name);
    const html = done.has(page) ? '' : readFileSync(file, 'utf8');
    if (!html.includes('<nav data-nav-pill')) continue; // Console and docs have their own nav
    writeFileSync(file, addHomeLanguageMenu(addResourcesMenu(html, page), page));
    others += 1;
  }
  console.log(`languages: added the menu to ${others} English-only pages`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
