import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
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
