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

test('image input ships off and every mention of it on the page is flag-gated and hidden', () => {
  assert.equal(UNLIMITED_FUNNEL_CONFIG.features.imageInputEnabled, false);
  const body = html.slice(html.indexOf('<body'));
  const gated = [...body.matchAll(/<([a-z]+)[^<>]*\sdata-feature="imageInputEnabled"[^<>]*>/g)];
  assert.equal(gated.length, 3, 'spec row, model card and FAQ');
  for (const m of gated) assert.match(m[0], /\shidden[\s>]/);
  let visible = body;
  for (let i = 0; i < 5; i += 1) {
    visible = visible.replace(/<([a-z]+)[^<>]*\shidden[^<>]*>(?:(?!<\1[\s>])[\s\S])*?<\/\1>/g, '');
  }
  assert.doesNotMatch(visible, /[Ss]creenshot|[Ii]mage input|WebP/);
  // The FAQ structured data must not promise it before the flag flips.
  assert.doesNotMatch(html.slice(0, html.indexOf('<body')), /screenshot|image input/i);
});

test('QA can preview the image copy with ?unl_flags=imageInputEnabled on preview hosts only', () => {
  assert.equal(resolveUnlimitedFeatures({ hostname: 'x.vercel.app', search: '?unl_flags=imageInputEnabled' }).imageInputEnabled, true);
  assert.equal(resolveUnlimitedFeatures({ hostname: 'malibu.tech', search: '?unl_flags=imageInputEnabled' }).imageInputEnabled, false);
});

test('Console cards mention images only when the flag is on', () => {
  assert.equal(unlimitedImageInputNote(), '');
  assert.match(unlimitedImageInputNote({ imageInputEnabled: true }), /screenshots and images/);
  assert.doesNotMatch(renderUnlimitedSignedOutCardHtml(), /screenshot/);
  assert.doesNotMatch(renderUnlimitedOfferHtml({ kind: 'monthly', features: {} }), /screenshot/);
  assert.match(renderUnlimitedOfferHtml({ kind: 'monthly', features: { imageInputEnabled: true } }), /screenshots and images/);
});
