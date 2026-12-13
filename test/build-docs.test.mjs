import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

test('scripts/build-docs.mjs exports natively with --base-path /docs and avoids brittle HTML regex rewrites', () => {
  const src = fs.readFileSync(path.join(rootDir, 'scripts', 'build-docs.mjs'), 'utf8');
  assert.match(src, /mintlify@4\.3\.161 export --base-path \/docs --output/);
  assert.doesNotMatch(src, /function prefixAbsolutePaths/);
  assert.doesNotMatch(src, /THEME_TOGGLE_FALLBACK/);
  assert.match(src, /function assertBasePathExport/);
  assert.match(src, /var b="\/docs";/);
  assert.match(src, /"basePath":"\/docs"/);
});
