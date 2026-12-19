import test from 'node:test';
import assert from 'node:assert/strict';

import { renderHubGuideHtml } from '../scripts/build-seo.mjs';

const count = (s, re) => (s.match(re) || []).length;

test('markdown tables in SEO guides are wrapped exactly once in .seo-table-wrap', () => {
  const md = [
    '# Title',
    '',
    'Intro.',
    '',
    '| Model | Price |',
    '| --- | --- |',
    '| a | $1 |',
    '',
    'Middle.',
    '',
    '| Other | Value |',
    '| --- | --- |',
    '| b | 2 |',
    '',
  ].join('\n');
  const html = renderHubGuideHtml(md);
  assert.equal(count(html, /<table>/g), 2);
  assert.equal(count(html, /<div class="seo-table-wrap"><table>/g), 2);
  assert.equal(count(html, /seo-table-wrap/g), 2, 'no nested or extra wrappers');
});

test('live-block substitutions are not touched by the table wrapper', () => {
  const md = '# T\n\n<!-- live:uncensored-table -->\n\ntext\n';
  const html = renderHubGuideHtml(md);
  assert.ok(html.includes('<a href="#live-models">'));
  assert.equal(count(html, /seo-table-wrap/g), 0);
});
