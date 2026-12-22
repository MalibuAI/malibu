/**
 * Writes the Simplified Chinese pages (ZH_PAGES in src/zh/translate.mjs) into
 * dist/ from the built English pages, and adds the language link and hreflang
 * tags to both versions. Runs after `vite build` and `seo:pages`; nothing is committed.
 *
 * Text lives in src/zh/text.json. A new or reworded English block shows in
 * English until it gets an entry, and this script lists it.
 * It edits the built English pages too, so each run needs a fresh `npm run build`.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DomUtils, parseDocument } from 'htmlparser2';

import { translateText, translateTree, ZH_PAGES } from '../src/zh/translate.mjs';
import { dom } from './lib/zh-dom.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://malibu.tech';
const META = /^(?:description|og:title|og:description|og:image:alt|twitter:title|twitter:description|twitter:image:alt)$/;
export const ZH_TEXT = JSON.parse(readFileSync(join(ROOT, 'src/zh/text.json'), 'utf8'));

const NOTICE = '本页为中文译文，仅供参考。如与英文版不一致，以<a href="PAGE" hreflang="en" data-lang-switch>英文版</a>及英文<a href="/terms/">服务条款</a>为准。Console 和文档目前仍为英文。';

/** Adds hreflang tags and the language link to one built page. */
export function addLanguageLinks(html, page, { zh = false } = {}) {
  const alternates = [
    ['en', page], ['zh-CN', ZH_PAGES[page]], ['x-default', page],
  ].map(([lang, path]) => `  <link rel="alternate" hreflang="${lang}" href="${SITE}${path}" />\n`).join('');
  const link = zh
    ? `<a href="${page}" lang="en" hreflang="en" data-lang-switch>English</a>`
    : `<a href="${ZH_PAGES[page]}" lang="zh-CN" hreflang="zh-CN" data-lang-switch>中文</a>`;
  return html
    .replace('</head>', () => `${alternates}</head>`)
    .replace(/(<div class="nav-links">[\s\S]*?)(\s*<\/div>)/, (_, open, close) => `${open}\n      ${link}${close}`);
}

/** The Chinese version of a built English page. */
export function buildZhPage(html, page, dict = ZH_TEXT, onMissing = null) {
  const doc = parseDocument(html, { decodeEntities: false });
  const find = (test) => DomUtils.findAll(test, doc.children);
  const decode = (value) => value.replace(/&amp;/g, '&');
  const encode = (value) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  find((el) => el.name === 'html')[0].attribs.lang = 'zh-CN';
  for (const el of find((node) => node.name === 'meta')) {
    const name = el.attribs.name || el.attribs.property || '';
    if (META.test(name)) {
      const next = translateText(decode(el.attribs.content), dict, onMissing);
      if (next) el.attribs.content = encode(next);
    } else if (name === 'og:locale') el.attribs.content = 'zh_CN';
    else if (name === 'og:url') el.attribs.content = SITE + ZH_PAGES[page];
  }
  for (const el of find((node) => node.name === 'link' && node.attribs.rel === 'canonical')) el.attribs.href = SITE + ZH_PAGES[page];
  for (const el of find((node) => node.name === 'link' && node.attribs.type === 'text/markdown')) el.attribs.hreflang = 'en';
  // Structured data stays with the English page it describes.
  for (const el of find((node) => node.name === 'script' && node.attribs.type === 'application/ld+json')) DomUtils.removeElement(el);

  const entityDom = {
    ...dom,
    text: (node) => decodeEntities(node.data),
    createText: (value) => dom.createText(value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')),
    attr: (el, name) => { const value = dom.attr(el, name); return value === null ? null : decodeEntities(value); },
    setAttr: (el, name, value) => dom.setAttr(el, name, encode(value)),
  };
  for (const el of [...find((node) => node.name === 'title' && node.parent?.name === 'head'), ...find((node) => node.name === 'body')]) {
    translateTree(el, dict, entityDom, onMissing);
  }

  const footer = find((el) => el.attribs?.class?.split(' ').includes('site-footer-bottom'))[0];
  let out = DomUtils.getOuterHTML(doc, { decodeEntities: false, encodeEntities: false });
  const open = footer && DomUtils.getOuterHTML(footer, { decodeEntities: false, encodeEntities: false });
  if (!open || !out.includes(open)) throw new Error(`${page}: no footer to hold the notice that English terms apply`);
  out = out.replace(open, () => `<p class="pricing-footnote" data-zh-notice>${NOTICE.replace('PAGE', page)}</p>\n${open}`);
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
  const missing = new Set();
  for (const page of Object.keys(ZH_PAGES)) {
    const file = join(ROOT, 'dist', page, 'index.html');
    const html = readFileSync(file, 'utf8');
    if (html.includes('data-lang-switch')) throw new Error(`${page} already has language links; run npm run build first`);
    const out = join(ROOT, 'dist', ZH_PAGES[page], 'index.html');
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, addLanguageLinks(buildZhPage(html, page, ZH_TEXT, (key) => missing.add(key)), page, { zh: true }));
    writeFileSync(file, addLanguageLinks(html, page));
  }
  console.log(`zh: wrote ${Object.keys(ZH_PAGES).length} pages, ${missing.size} text blocks left in English`);
  for (const key of missing) console.log(`  - ${key}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
