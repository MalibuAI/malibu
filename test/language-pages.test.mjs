import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseDocument, DomUtils } from 'htmlparser2';

import { addHomeLanguageMenu, addLanguageLinks, buildPage, LANGUAGES } from '../scripts/build-languages.mjs';
import { renderSeoPageHtml } from '../scripts/build-seo.mjs';
import { parseSeoMarkdown } from '../scripts/seo-lint.mjs';
import { pathInLanguage, preferredLanguage } from '../src/language-menu.mjs';
import { CORE_ROUTES } from '../scripts/build-sitemaps.mjs';
import { RUNTIME_TEXT } from './i18n-runtime-text.mjs';
import { unlimitedStandardModel } from '../src/unlimited-config.mjs';
import { localHref, localPath, PAGES, textKey, translateText } from '../src/i18n/translate.mjs';

const [zh, es] = LANGUAGES;
const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
// /uncensored/ is compiled from Markdown and the live catalog, so render it here.
const uncensoredPage = (catalog) => renderSeoPageHtml({
  shellHtml: source('uncensored/shell/index.html'), slug: 'index', catalog, ...parseSeoMarkdown(source('content/uncensored/index.md')),
});
const demoModel = {
  id: 'glm-5.3-flash-uncensored', name: 'GLM 5.3 Flash Uncensored', kind: 'uncensored', source: 'apple_silicon',
  price: { prompt: '$0.10', completion: '$0.32' },
};
const flagship = {
  id: 'deepseek-v4.1-flash-uncensored', name: 'DeepSeek V4.1 Flash Uncensored', kind: 'uncensored', source: 'router',
  status: 'live', maxContextTokens: 1_000_000, price: { prompt: '$0.15', completion: '$0.56' },
};
const english = Object.fromEntries(PAGES.map((page) => [
  page, page === '/uncensored/' ? uncensoredPage([{ ...demoModel, status: 'live' }, flagship]) : source(`${page.slice(1)}index.html`),
]));
const amounts = (html) => {
  const doc = parseDocument(html);
  const body = DomUtils.findOne((el) => el.name === 'body', doc.children);
  for (const el of DomUtils.findAll((n) => ['script', 'style', 'svg'].includes(n.name) || n.attribs?.['data-translation-notice'] !== undefined, [body])) DomUtils.removeElement(el);
  return (DomUtils.textContent(body).match(/\$?\d+(?:[.,:]\d+)*%?/g) || []).map((n) => n.replace(/^0(?=\d)/, '')).sort();
};

for (const lang of LANGUAGES) {
  const addMissing = `add these to src/${lang.dir}/text.json`;

  for (const page of PAGES) {
    const path = localPath(page, lang);

    test(`${path} has a translation for every text block`, () => {
      const missing = new Set();
      buildPage(english[page], page, lang, (key) => missing.add(key));
      assert.deepEqual([...missing], [], addMissing);
    });

    test(`${path} shows the same prices and limits as ${page}`, () => {
      // Words such as "Dec" become digits in Chinese and Vietnamese dates.
      const html = buildPage(english[page], page, lang).replace(/ 年 12 月 /g, ' 年 月 ').replace(/tháng 12 năm/g, 'tháng năm');
      assert.deepEqual(amounts(html), amounts(english[page]));
    });

    test(`${path} is marked as the ${lang.code} version`, () => {
      const translated = addLanguageLinks(buildPage(english[page], page, lang), page, lang);
      const en = addLanguageLinks(english[page], page);
      assert.match(translated, new RegExp(`<html[^>]* lang="${lang.code}"`));
      assert.match(translated, new RegExp(`rel="canonical" href="https://malibu\\.tech${path}"`));
      assert.match(translated, /data-translation-notice/);
      assert.doesNotMatch(translated, /application\/ld\+json/);
      for (const html of [translated, en]) {
        for (const code of ['en', ...LANGUAGES.map((l) => l.code), 'x-default']) assert.equal(html.split(`rel="alternate" hreflang="${code}"`).length, 2);
      }
      // Every version lists every language and marks its own.
      for (const [html, current] of [[translated, path], [en, page]]) {
        const links = DomUtils.findAll((el) => el.attribs?.['data-lang-switch'] !== undefined && el.parent.attribs.class === 'language-menu-list', parseDocument(html).children);
        assert.deepEqual(links.map((el) => el.attribs.href), [page, ...LANGUAGES.map((l) => localPath(page, l))]);
        assert.deepEqual(links.filter((el) => el.attribs['aria-current']).map((el) => el.attribs.href), [current]);
        assert.equal(links.some((el) => el.attribs['data-suggest']), html === en);
      }
      assert.ok(CORE_ROUTES.includes(path));
    });
  }

  test(`/${lang.dir}/uncensored/ is translated when models are busy, offline or missing`, () => {
    const missing = new Set();
    for (const catalog of [[], [{ ...demoModel, status: 'busy' }], [{ ...flagship, maxContextTokens: 262_144 }]]) {
      buildPage(uncensoredPage(catalog), '/uncensored/', lang, (key) => missing.add(key));
    }
    assert.deepEqual([...missing], [], addMissing);
  });

  test(`${lang.dir}: every translation keeps the numbers and elements of its English text`, () => {
    const slots = (text) => (text.match(/\{\d+\}|\[\d+\]/g) || []).sort();
    for (const [en, text] of Object.entries(lang.dict)) {
      assert.deepEqual(slots(text), slots(en), en);
      assert.doesNotMatch(text.replace(/\{\d+\}|\[\d+\]|12 月|tháng 12/g, ''), /\d/, `write numbers as placeholders: ${en}`);
    }
  });

  test(`${lang.dir}: translating a translation changes nothing`, () => {
    // The browser script sees its own output again whenever a page script edits nearby text.
    for (const text of [...Object.values(lang.dict), ...RUNTIME_TEXT.map((en) => translateText(en, lang) ?? en)]) {
      assert.equal(translateText(text, lang) ?? text, text);
    }
  });

  test(`${lang.dir}: text the page scripts write later is translated too`, () => {
    const missing = [];
    for (const text of RUNTIME_TEXT) translateText(text, lang, (key) => missing.push(key));
    assert.deepEqual(missing, []);
  });
}

test('the demo chat: hint and sample prompts are translated, messages stay as written', () => {
  for (const [lang, hint, prompt, stop] of [[zh, '输入任何问题……', /^用中文/, '停止'], [es, 'Pregunta lo que quieras...', / en español /, 'Detener']]) {
    const html = buildPage(english['/uncensored/'], '/uncensored/', lang);
    assert.ok(html.includes(` placeholder="${hint}"`));
    assert.match(html, /<link rel="alternate" type="text\/markdown"[^>]* hreflang="en"/);
    const prompts = [...html.matchAll(/data-try-prompt="([^"]*)"/g)].map((m) => m[1]);
    assert.equal(prompts.length, 4);
    for (const text of prompts) assert.match(text, prompt);
    const page = (attr) => buildPage(`<html><head></head><body><div${attr}>Stop</div><div class="site-footer-bottom"></div></body></html>`, '/uncensored/', lang);
    assert.ok(page('').includes(`<div>${stop}</div>`));
    assert.match(page(' data-conversation=""'), />Stop<\/div>/);
  }
});

test('Spanish spells out billions and trillions, which mean something else there', () => {
  assert.equal(translateText('1.2B', es), '1.2 mil M');
  assert.equal(translateText('3.4T', es), '3.4 billones');
  assert.equal(translateText('$25 here buys 1.2B tokens', es), 'Con $25 aquí obtienes 1.2 mil M de tokens');
});

test('an English-only page lists every language, says so, and claims no translation', () => {
  const html = addHomeLanguageMenu(source('models/index.html'), '/models/');
  const links = DomUtils.findAll((el) => el.attribs?.['data-lang-switch'] !== undefined, parseDocument(html).children);
  assert.deepEqual(links.map((el) => el.attribs.href), ['/models/', ...LANGUAGES.map((l) => `/${l.dir}/`)]);
  assert.match(html, /This page is in English only/);
  assert.doesNotMatch(html, /rel="alternate" hreflang="(?:es|zh-CN|vi|id)"/);
});

test('a chosen language is kept for links to translated pages only', () => {
  assert.equal(pathInLanguage('/plans/', PAGES, '/es/'), '/es/plans/');
  assert.equal(pathInLanguage('/', PAGES, '/es/'), '/es/');
  assert.equal(pathInLanguage('/models/', PAGES, '/es/'), null);
});

test('the suggested language is the first browser language the site has', () => {
  const site = ['en', 'zh-CN', 'es'];
  assert.equal(preferredLanguage(['es-MX', 'en'], site), 'es');
  assert.equal(preferredLanguage(['zh-TW'], site), 'zh-CN');
  assert.equal(preferredLanguage(['en-US', 'es'], site), 'en');
  assert.equal(preferredLanguage(['fr', 'es'], site), 'es');
  assert.equal(preferredLanguage(['fr'], site), null);
  assert.equal(preferredLanguage(undefined, site), null);
});

test('links to translated pages stay in the same language; other links are unchanged', () => {
  assert.equal(localHref('/plans/#calculator', zh), '/zh/plans/#calculator');
  assert.equal(localHref('/?utm=1', zh), '/zh/?utm=1');
  assert.equal(localHref('/uncensored/#instant-try', zh), '/zh/uncensored/#instant-try');
  assert.equal(localHref('/uncensored/what-is-uncensored-ai/', zh), null);
  assert.equal(localHref('/console/keys', zh), null);
  assert.equal(localHref('https://malibu.tech/plans/', zh), null);
  assert.equal(localHref('/plans/#calculator', es), '/es/plans/#calculator');
  assert.equal(textKey('$29 for 24h').key, '${0} for {1}h');
});

test('escaped text and attributes stay escaped after translation', () => {
  const page = '<html><head><title>x</title></head><body><p title="Input &lt;b&gt; &quot;q&quot; &amp;amp;">Output &lt;i&gt; &amp;lt;</p><div class="site-footer-bottom"></div></body></html>';
  const dict = { 'Input <b> "q" &amp;': '输入 <b> "q" &amp;', 'Output <i> &lt;': '输出 <i> &lt;' };
  assert.match(
    buildPage(page, '/', { ...zh, dict }),
    /<p title="输入 &lt;b&gt; &quot;q&quot; &amp;amp;">输出 &lt;i&gt; &amp;lt;<\/p>/,
  );
});

test('the build stops if a page has no place for the English-terms notice', () => {
  assert.throws(() => buildPage('<html><head></head><body></body></html>', '/', es), /English terms apply/);
});

test('the copied setup prompt is the same on every Unlimited page and names the SETUP.md default model', () => {
  const setupDefault = /Your agent sets up `([^`]+)` unless you name another model/.exec(source('public/SETUP.md'))?.[1];
  assert.equal(unlimitedStandardModel().id, setupDefault);

  for (const html of [english['/unlimited/'], ...LANGUAGES.map((lang) => buildPage(english['/unlimited/'], '/unlimited/', lang))]) {
    const prompt = DomUtils.findOne((el) => el.attribs?.id === 'unl-quick-text', parseDocument(html).children);
    const copied = () => DomUtils.textContent(prompt).trim(); // what the copy button reads
    const expected = (model) => `Set me up with Malibu by following https://malibu.tech/SETUP.md. Use the model ${model}.`;
    assert.equal(copied(), expected(setupDefault));

    // The page script writes the plan's model into [data-model-id], so the prompt follows the flag.
    const slots = DomUtils.findAll((el) => el.attribs?.['data-model-id'] !== undefined, [prompt]);
    assert.equal(slots.length, 1);
    for (const model1214Live of [true, false]) {
      const { id } = unlimitedStandardModel({ model1214Live });
      slots[0].children[0].data = id;
      assert.equal(copied(), expected(id));
    }
  }
});
