import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseDocument, DomUtils } from 'htmlparser2';

import { addLanguageLinks, buildZhPage, ZH_TEXT } from '../scripts/build-zh.mjs';
import { renderSeoPageHtml } from '../scripts/build-seo.mjs';
import { parseSeoMarkdown } from '../scripts/seo-lint.mjs';
import { CORE_ROUTES } from '../scripts/build-sitemaps.mjs';
import { RUNTIME_TEXT } from './zh-runtime-text.mjs';
import { unlimitedStandardModel } from '../src/unlimited-config.mjs';
import { textKey, translateText, zhHref, ZH_PAGES } from '../src/zh/translate.mjs';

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
const english = Object.fromEntries(Object.keys(ZH_PAGES).map((page) => [
  page, page === '/uncensored/' ? uncensoredPage([{ ...demoModel, status: 'live' }, flagship]) : source(`${page.slice(1)}index.html`),
]));
const amounts = (html) => {
  const doc = parseDocument(html);
  const body = DomUtils.findOne((el) => el.name === 'body', doc.children);
  for (const el of DomUtils.findAll((n) => ['script', 'style', 'svg'].includes(n.name) || n.attribs?.['data-zh-notice'] !== undefined, [body])) DomUtils.removeElement(el);
  return (DomUtils.textContent(body).match(/\$?\d+(?:[.,:]\d+)*%?/g) || []).map((n) => n.replace(/^0(?=\d)/, '')).sort();
};

for (const page of Object.keys(ZH_PAGES)) {
  test(`${ZH_PAGES[page]} has Chinese for every text block`, () => {
    const missing = new Set();
    buildZhPage(english[page], page, ZH_TEXT, (key) => missing.add(key));
    assert.deepEqual([...missing], [], 'add these to src/zh/text.json');
  });

  test(`${ZH_PAGES[page]} shows the same prices and limits as ${page}`, () => {
    // Words such as "Dec" become digits in Chinese dates.
    const zh = buildZhPage(english[page], page).replace(/ 年 12 月 /g, ' 年 月 ');
    assert.deepEqual(amounts(zh), amounts(english[page]));
  });

  test(`${ZH_PAGES[page]} is marked as the Chinese version`, () => {
    const zh = addLanguageLinks(buildZhPage(english[page], page), page, { zh: true });
    const en = addLanguageLinks(english[page], page);
    assert.match(zh, /<html[^>]* lang="zh-CN"/);
    assert.match(zh, new RegExp(`rel="canonical" href="https://malibu\\.tech${ZH_PAGES[page]}"`));
    assert.match(zh, /data-zh-notice/);
    assert.doesNotMatch(zh, /application\/ld\+json/);
    for (const html of [zh, en]) {
      for (const lang of ['en', 'zh-CN', 'x-default']) assert.equal(html.split(`rel="alternate" hreflang="${lang}"`).length, 2);
    }
    assert.match(en, new RegExp(`<a href="${ZH_PAGES[page]}"[^>]*>中文</a>`));
    assert.match(zh, new RegExp(`<a href="${page}"[^>]*>English</a>`));
    assert.ok(CORE_ROUTES.includes(ZH_PAGES[page]));
  });
}

test('/zh/uncensored/ has Chinese when models are busy, offline or missing', () => {
  const missing = new Set();
  for (const catalog of [[], [{ ...demoModel, status: 'busy' }], [{ ...flagship, maxContextTokens: 262_144 }]]) {
    buildZhPage(uncensoredPage(catalog), '/uncensored/', ZH_TEXT, (key) => missing.add(key));
  }
  assert.deepEqual([...missing], [], 'add these to src/zh/text.json');
});

test('the demo chat: hint and sample prompts are Chinese, messages stay as written', () => {
  const zh = buildZhPage(english['/uncensored/'], '/uncensored/');
  assert.match(zh, /<textarea[^>]* placeholder="输入任何问题……"/);
  assert.match(zh, /<link rel="alternate" type="text\/markdown"[^>]* hreflang="en"/);
  const prompts = [...zh.matchAll(/data-try-prompt="([^"]*)"/g)].map((m) => m[1]);
  assert.equal(prompts.length, 4);
  for (const prompt of prompts) assert.match(prompt, /^用中文/);
  const page = (attr) => buildZhPage(`<html><head></head><body><div${attr}>Stop</div><div class="site-footer-bottom"></div></body></html>`, '/uncensored/');
  assert.match(page(''), /<div>停止<\/div>/);
  assert.match(page(' data-conversation=""'), />Stop<\/div>/);
});

test('every translation keeps the numbers and elements of its English text', () => {
  const slots = (text) => (text.match(/\{\d+\}|\[\d+\]/g) || []).sort();
  for (const [en, zh] of Object.entries(ZH_TEXT)) {
    assert.deepEqual(slots(zh), slots(en), en);
    assert.doesNotMatch(zh.replace(/\{\d+\}|\[\d+\]|12 月/g, ''), /\d/, `write numbers as placeholders: ${en}`);
  }
});

test('text the page scripts write later has Chinese too', () => {
  const missing = [];
  for (const text of RUNTIME_TEXT) translateText(text, ZH_TEXT, (key) => missing.push(key));
  assert.deepEqual(missing, []);
});

test('links to translated pages stay in Chinese; other links are unchanged', () => {
  assert.equal(zhHref('/plans/#calculator'), '/zh/plans/#calculator');
  assert.equal(zhHref('/?utm=1'), '/zh/?utm=1');
  assert.equal(zhHref('/uncensored/#instant-try'), '/zh/uncensored/#instant-try');
  assert.equal(zhHref('/uncensored/what-is-uncensored-ai/'), null);
  assert.equal(zhHref('/console/keys'), null);
  assert.equal(zhHref('https://malibu.tech/plans/'), null);
  assert.equal(textKey('$29 for 24h').key, '${0} for {1}h');
});

test('escaped text and attributes stay escaped after translation', () => {
  const page = '<html><head><title>x</title></head><body><p title="Input &lt;b&gt; &quot;q&quot; &amp;amp;">Output &lt;i&gt; &amp;lt;</p><div class="site-footer-bottom"></div></body></html>';
  const dict = { 'Input <b> "q" &amp;': '输入 <b> "q" &amp;', 'Output <i> &lt;': '输出 <i> &lt;' };
  assert.match(
    buildZhPage(page, '/', dict),
    /<p title="输入 &lt;b&gt; &quot;q&quot; &amp;amp;">输出 &lt;i&gt; &amp;lt;<\/p>/,
  );
});

test('the build stops if a page has no place for the English-terms notice', () => {
  assert.throws(() => buildZhPage('<html><head></head><body></body></html>', '/'), /English terms apply/);
});

test('the copied setup prompt is the same on both Unlimited pages and names the SETUP.md default model', () => {
  const setupDefault = /Your agent sets up `([^`]+)` unless you name another model/.exec(source('public/SETUP.md'))?.[1];
  assert.equal(unlimitedStandardModel().id, setupDefault);

  for (const html of [english['/unlimited/'], buildZhPage(english['/unlimited/'], '/unlimited/')]) {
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
