import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { HOLIDAY_MASCOT, isHolidaySeason, swapHeroMascot } from '../src/holiday.mjs';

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

function runEarlyHeroScript(now, img) {
  const code = readFileSync(new URL('../public/holiday-hero.js', import.meta.url), 'utf8');
  const RealDate = Date;
  class FixedDate extends RealDate {
    constructor(...args) { super(...(args.length ? args : [now.getTime()])); }
  }
  const document = { querySelector: (sel) => (sel === 'img.home-hero-mascot' ? img : null) };
  vm.runInNewContext(code, { document, Date: FixedDate });
}
function attrImg() {
  const attrs = {};
  return {
    src: '/images/brand/sea-lion-hero-neutral.webp', width: 712, height: 756,
    getAttribute: (k) => (k in attrs ? attrs[k] : null),
    setAttribute: (k, v) => { attrs[k] = String(v); },
  };
}

test('early hero script uses the same season and plate as holiday.mjs', () => {
  const dates = [
    new Date(2026, 10, 30), new Date(2026, 11, 1), new Date(2026, 11, 31),
    new Date(2027, 0, 1), new Date(2027, 0, 6, 23, 59), new Date(2027, 0, 7), new Date(2027, 5, 1),
  ];
  for (const d of dates) {
    const img = attrImg();
    runEarlyHeroScript(d, img);
    const swapped = img.src === HOLIDAY_MASCOT.src;
    assert.equal(swapped, isHolidaySeason(d), d.toString());
    if (swapped) {
      assert.equal(img.width, HOLIDAY_MASCOT.width);
      assert.equal(img.height, HOLIDAY_MASCOT.height);
      assert.equal(img.getAttribute('data-holiday'), 'on');
    }
  }
});

test('homepage loads the early hero script right after the mascot, not deferred', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<img class="home-hero-mascot"[^>]*\/>\s*<script src="\/holiday-hero\.js"><\/script>/);
});
