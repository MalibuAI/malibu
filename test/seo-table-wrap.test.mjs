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

test('the hub guide folds each section into a closed card with its summary line', () => {
  const md = '# T\n\nIntro.\n\n## Cost & Credits\n\nCost text.\n\n## Policy\n\nPolicy text.\n';
  const html = renderHubGuideHtml(md, { 'Cost & Credits': 'Free < paid.' });
  assert.equal(count(html, /<details class="uhub-guide-card">/g), 2);
  assert.doesNotMatch(html, /<details[^>]* open/);
  assert.match(html, /<h3>Cost &amp; Credits<\/h3>\s*<span class="uhub-guide-teaser">Free &lt; paid\.<\/span>/);
  assert.match(html, /Intro\.[\s\S]*Cost text\.[\s\S]*<h3>Policy<\/h3>[\s\S]*Policy text\./);
  assert.equal(count(html, /uhub-guide-teaser/g), 1);
  // A summary whose section was renamed fails the build instead of vanishing.
  assert.throws(() => renderHubGuideHtml(md, { Polices: 'x' }), /no matching section/);
});
