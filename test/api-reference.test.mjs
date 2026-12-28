import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { RESOURCES } from '../scripts/lib/resources-menu.mjs';

const html = readFileSync(new URL('../api-reference/index.html', import.meta.url), 'utf8');
const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);

test('every on-page link and Copy button on /api-reference/ has a target', () => {
  assert.equal(new Set(ids).size, ids.length, 'ids are unique');
  const targets = [...html.matchAll(/(?:href="#|data-copy=")([^"]+)"/g)].map((m) => m[1]);
  assert.ok(targets.length > 20);
  for (const id of targets) assert.ok(ids.includes(id), `missing #${id}`);
});

test('docs links on /api-reference/ point to pages that exist', () => {
  for (const [, path] of html.matchAll(/href="\/docs\/([^"#]+)"/g)) {
    const file = ['.mdx', '/index.mdx'].some((end) => existsSync(new URL(`../docs/${path}${end}`, import.meta.url)));
    assert.ok(file, `docs/${path} not found`);
  }
});

test('the Resources menu opens the API reference, and it names no internal hosts', () => {
  assert.ok(RESOURCES.some(([href]) => href === '/api-reference/'));
  assert.doesNotMatch(html, /macprovider|streamvc|coordinator/i);
});
