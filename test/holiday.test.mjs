import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { HERO_PENDING_CLASS, HOLIDAY_MASCOT, isHolidaySeason, swapHeroMascot } from '../src/holiday.mjs';

test('holiday layer runs Dec 1 through Jan 6 only', () => {
  assert.equal(isHolidaySeason(new Date(2026, 10, 30)), false);
  assert.equal(isHolidaySeason(new Date(2026, 11, 1)), true);
  assert.equal(isHolidaySeason(new Date(2026, 11, 25)), true);
  assert.equal(isHolidaySeason(new Date(2027, 0, 6)), true);
  assert.equal(isHolidaySeason(new Date(2027, 0, 7)), false);
});

function fakeDoc(img) {
  return { querySelector: (sel) => (sel === 'img.home-hero-mascot' ? img : null) };
}
function fakeImg() {
  return { src: '/images/brand/sea-lion-hero-neutral.webp', width: 712, height: 756, dataset: {} };
}
function recordingImage() {
  const made = [];
  class FakeImage { constructor() { made.push(this); } }
  return { FakeImage, made };
}

test('holiday hero plate ships in public/', () => {
  assert.ok(existsSync(new URL(`../public${HOLIDAY_MASCOT.src}`, import.meta.url)));
});

test('hero sea lion swaps to the Santa-hat plate only after it loads', () => {
  const img = fakeImg();
  const { FakeImage, made } = recordingImage();
  swapHeroMascot(fakeDoc(img), FakeImage);
  assert.equal(made.length, 1);
  assert.equal(made[0].src, HOLIDAY_MASCOT.src);
  assert.equal(img.src, '/images/brand/sea-lion-hero-neutral.webp');
  made[0].onload();
  assert.equal(img.src, HOLIDAY_MASCOT.src);
  assert.equal(img.width, 769);
  assert.equal(img.height, 756);
  swapHeroMascot(fakeDoc(img), FakeImage);
  assert.equal(made.length, 1, 'does not swap twice');
});

test('hero keeps the neutral sea lion if the holiday plate fails to load', () => {
  const img = fakeImg();
  const { FakeImage, made } = recordingImage();
  swapHeroMascot(fakeDoc(img), FakeImage);
  made[0].onerror();
  assert.equal(img.src, '/images/brand/sea-lion-hero-neutral.webp');
  assert.equal(img.dataset.holiday, undefined);
});

test('pages without the hero are left alone', () => {
  const { FakeImage, made } = recordingImage();
  swapHeroMascot(fakeDoc(null), FakeImage);
  assert.equal(made.length, 0);
});


const HTML = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
function inlineScript(attr) {
  const m = HTML.match(new RegExp(`<script ${attr}>([\\s\\S]*?)</script>`));
  assert.ok(m, `inline <script ${attr}> present`);
  return m[1];
}
function classList() {
  const set = new Set();
  return { add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c), set };
}
function fixedDate(now) {
  return class extends Date {
    constructor(...args) { super(...(args.length ? args : [now.getTime()])); }
  };
}
function attrImg() {
  const attrs = {};
  return {
    src: '/images/brand/sea-lion-hero-neutral.webp', width: 712, height: 756, attrs,
    getAttribute: (k) => (k === 'src' ? '/images/brand/sea-lion-hero-neutral.webp' : k in attrs ? attrs[k] : null),
    setAttribute: (k, v) => { attrs[k] = String(v); },
    removeAttribute: (k) => { delete attrs[k]; },
  };
}
function runInline(attr, { now = new Date(2026, 11, 19), html = classList(), img = attrImg() } = {}) {
  const document = { documentElement: { classList: html }, querySelector: (s) => (s === 'img.home-hero-mascot' ? img : null) };
  vm.runInNewContext(inlineScript(attr), { document, Date: fixedDate(now) });
  return { html, img };
}

test('head script hides the hero on exactly the same days as isHolidaySeason', () => {
  const dates = [
    new Date(2026, 10, 30, 23, 59), new Date(2026, 11, 1), new Date(2026, 11, 31),
    new Date(2027, 0, 1), new Date(2027, 0, 6, 23, 59), new Date(2027, 0, 7), new Date(2027, 5, 1),
  ];
  for (const now of dates) {
    const { html } = runInline('data-holiday-season', { now });
    assert.equal(html.contains(HERO_PENDING_CLASS), isHolidaySeason(now), now.toString());
  }
});

test('head season script runs before the stylesheet; hero script right after the mascot', () => {
  const head = HTML.slice(0, HTML.indexOf('</head>'));
  assert.ok(head.indexOf('<script data-holiday-season>') > -1);
  assert.ok(head.indexOf('<script data-holiday-season>') < head.indexOf('<link rel="stylesheet" href="/src/styles.css"'));
  assert.match(HTML, /<img class="home-hero-mascot"[^>]*\/>\s*<script data-holiday-hero>/);
  const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
  assert.match(css, new RegExp(`html\\.${HERO_PENDING_CLASS} \\.home-hero-mascot \\{\\s*opacity: 0;`));
});

test('hero script swaps to the plate and reveals only after it loads', () => {
  const html = classList();
  html.add(HERO_PENDING_CLASS);
  const { img } = runInline('data-holiday-hero', { html });
  assert.equal(img.src, HOLIDAY_MASCOT.src);
  assert.equal(img.width, HOLIDAY_MASCOT.width);
  assert.equal(img.height, HOLIDAY_MASCOT.height);
  assert.equal(img.attrs['data-holiday'], 'on');
  assert.equal(html.contains(HERO_PENDING_CLASS), true, 'still hidden while loading');
  img.onload();
  assert.equal(html.contains(HERO_PENDING_CLASS), false);
});

test('hero script falls back to the neutral sea lion and reveals it on error', () => {
  const html = classList();
  html.add(HERO_PENDING_CLASS);
  const { img } = runInline('data-holiday-hero', { html });
  img.onerror();
  assert.equal(img.src, '/images/brand/sea-lion-hero-neutral.webp');
  assert.equal(img.width, 712);
  assert.equal(img.attrs['data-holiday'], undefined);
  assert.equal(html.contains(HERO_PENDING_CLASS), false);
});

test('hero script does nothing out of season', () => {
  const { img } = runInline('data-holiday-hero');
  assert.equal(img.src, '/images/brand/sea-lion-hero-neutral.webp');
});

test('fallback swap reveals the hero whether the plate loads or fails', () => {
  for (const outcome of ['onload', 'onerror']) {
    const html = classList();
    html.add(HERO_PENDING_CLASS);
    const img = fakeImg();
    const { FakeImage, made } = recordingImage();
    swapHeroMascot({ documentElement: { classList: html }, querySelector: () => img }, FakeImage);
    made[0][outcome]();
    assert.equal(html.contains(HERO_PENDING_CLASS), false, outcome);
  }
});
