import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { UNLIMITED_FUNNEL_CONFIG, resolveUnlimitedFeatures } from '../src/unlimited-config.mjs';
import {
  renderUnlimitedOfferHtml,
  renderUnlimitedSignedOutCardHtml,
  renderUnlimitedSignedOutPanelHtml,
  unlimitedImageInputNote,
} from '../console/views/unlimited-subscription.mjs';

const html = readFileSync(new URL('../unlimited/index.html', import.meta.url), 'utf8');

test('image input is on and every mention of it on the page is flag-gated and visible', () => {
  assert.equal(UNLIMITED_FUNNEL_CONFIG.features.imageInputEnabled, true);
  const body = html.slice(html.indexOf('<body'));
  const gated = [...body.matchAll(/<([a-z]+)[^<>]*\sdata-feature="imageInputEnabled"[^<>]*>/g)];
  assert.equal(gated.length, 2, 'spec row and FAQ');
  // Flag-gated, so turning the flag off hides them again; visible without JS while it is on.
  for (const m of gated) assert.doesNotMatch(m[0], /\shidden[\s>]/);
  // Neither sits inside a statically hidden ancestor.
  for (const m of gated) {
    const before = body.slice(0, m.index);
    const openHidden = [...before.matchAll(/<(article|section|div|ul|dl|details)\b[^<>]*\shidden[\s>]/g)].filter((h) => {
      const tag = h[1];
      const rest = before.slice(h.index);
      return (rest.match(new RegExp(`<${tag}[\\s>]`, 'g')) || []).length > (rest.match(new RegExp(`</${tag}>`, 'g')) || []).length;
    });
    assert.equal(openHidden.length, 0, `gated copy at ${m.index} is inside a hidden block`);
  }
  // Structured data in <head> cannot follow the flag, so the claim stays out of it.
  assert.doesNotMatch(html.slice(0, html.indexOf('<body')), /screenshot|image input/i);
});

test('the page script hides flag-gated copy when its flag is off, and shows it when on', () => {
  const script = readFileSync(new URL('../src/unlimited.js', import.meta.url), 'utf8');
  const m = script.match(/function applyFeatureFlags\(features\) \{\n  document\.querySelectorAll\('\[data-feature\]'\)\.forEach\(\(node\) => \{\n([^\n]+)\n  \}\);/);
  assert.ok(m, 'applyFeatureFlags toggles [data-feature] nodes');
  const toggle = new Function('node', 'features', m[1]);
  for (const on of [false, true]) {
    for (const startHidden of [false, true]) {
      const node = { dataset: { feature: 'imageInputEnabled' }, hidden: startHidden };
      toggle(node, { imageInputEnabled: on });
      assert.equal(node.hidden, !on);
    }
  }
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
  // A resolved flag that is off (preview override) hides it on the signed-out surfaces too.
  assert.doesNotMatch(renderUnlimitedSignedOutCardHtml({ imageInputEnabled: false }), /screenshot/);
  assert.doesNotMatch(renderUnlimitedSignedOutPanelHtml({ features: { imageInputEnabled: false } }), /screenshot/);
  assert.match(renderUnlimitedSignedOutPanelHtml(), /screenshots and images/);
  assert.doesNotMatch(renderUnlimitedOfferHtml({ kind: 'monthly', features: { imageInputEnabled: false } }), /screenshot/);
  assert.match(renderUnlimitedOfferHtml({ kind: 'monthly', features: { imageInputEnabled: true } }), /screenshots and images/);
});
