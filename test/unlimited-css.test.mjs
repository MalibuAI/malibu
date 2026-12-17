import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const css = readFileSync(join(process.cwd(), 'src/unlimited.css'), 'utf8');

test('flag-gated landing blocks stay hidden even when a class sets display', () => {
  assert.match(css, /\[data-feature\]\[hidden\],\n\[data-model-live\]\[hidden\] \{\n  display: none !important;/);
});

test('a single visible pricing card is centered', () => {
  assert.match(css, /\.unl-pricing-grid\.is-single/);
});
