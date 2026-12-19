import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { UNLIMITED_FUNNEL_CONFIG, resolveUnlimitedFeatures } from '../src/unlimited-config.mjs';
import {
  renderUnlimitedOfferHtml,
  renderUnlimitedSignedOutCardHtml,
  unlimitedImageInputNote,
} from '../console/views/unlimited-subscription.mjs';

const html = readFileSync(new URL('../unlimited/index.html', import.meta.url), 'utf8');

test('image input is on and every mention of it on the page is flag-gated and visible', () => {
  assert.equal(UNLIMITED_FUNNEL_CONFIG.features.imageInputEnabled, true);
  const body = html.slice(html.indexOf('<body'));
  const gated = [...body.matchAll(/<([a-z]+)[^<>]*\sdata-feature="imageInputEnabled"[^<>]*>/g)];
  assert.equal(gated.length, 3, 'spec row, model card and FAQ');
  // Flag-gated, so turning the flag off hides them again; visible without JS while it is on.
  for (const m of gated) assert.doesNotMatch(m[0], /\shidden[\s>]/);
  // The FAQ structured data carries the same answer.
  assert.match(html.slice(0, html.indexOf('<body')), /"name": "Can I send screenshots and images\?"/);
});

test('production follows the config flag, which is on', () => {
  assert.equal(resolveUnlimitedFeatures({ hostname: 'malibu.tech', search: '' }).imageInputEnabled, true);
  assert.equal(resolveUnlimitedFeatures({ hostname: 'x.vercel.app', search: '?unl_flags=imageInputEnabled' }).imageInputEnabled, true);
});

test('Console cards mention images only when the flag is on', () => {
  assert.equal(unlimitedImageInputNote({ imageInputEnabled: false }), '');
  assert.match(unlimitedImageInputNote(), /screenshots and images/);
  assert.match(unlimitedImageInputNote({ imageInputEnabled: true }), /screenshots and images/);
  assert.match(renderUnlimitedSignedOutCardHtml(), /screenshots and images/);
  assert.doesNotMatch(renderUnlimitedOfferHtml({ kind: 'monthly', features: { imageInputEnabled: false } }), /screenshot/);
  assert.match(renderUnlimitedOfferHtml({ kind: 'monthly', features: { imageInputEnabled: true } }), /screenshots and images/);
});
