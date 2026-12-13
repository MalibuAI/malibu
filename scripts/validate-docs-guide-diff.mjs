import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * Verifies that `curr` differs from `orig` solely by registering a single new
 * `guides/<slug>` string entry inside `navigation.groups[].pages`.
 */
export function assertSingleGuideNavAddition(orig, curr, slug) {
  assert.ok(/^[a-z0-9][a-z0-9-]*$/.test(String(slug || '')), `Invalid guide slug: ${slug}`);
  const target = `guides/${slug}`;
  const normalized = structuredClone(curr);
  let addedCount = 0;

  for (const group of normalized?.navigation?.groups || []) {
    if (!Array.isArray(group.pages)) continue;
    group.pages = group.pages.filter((page) => {
      assert.equal(typeof page, 'string', `Expected string page entry in docs.json, got ${typeof page}`);
      if (page === target) {
        addedCount += 1;
        return false;
      }
      return true;
    });
  }

  assert.equal(addedCount, 1, `docs/docs.json must register ${target} once (found ${addedCount})`);
  assert.deepEqual(normalized, orig, `docs/docs.json may only add ${target} to navigation.groups[].pages`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const slug = process.argv[2];
  const orig = JSON.parse(execFileSync('git', ['show', 'HEAD:docs/docs.json'], { encoding: 'utf8' }));
  const curr = JSON.parse(readFileSync('docs/docs.json', 'utf8'));
  assertSingleGuideNavAddition(orig, curr, slug);
  console.log(`validate-docs-guide-diff: OK (guides/${slug})`);
}
