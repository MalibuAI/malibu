import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildZip } from '../scripts/build-brand-kit.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('brand kit zip round-trips through unzip', () => {
  const dir = mkdtempSync(join(tmpdir(), 'brand-kit-'));
  const files = [
    { name: 'README.txt', data: Buffer.from('Malibu brand kit\n') },
    { name: 'logo/mark.svg', data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>\n'.repeat(50)) },
  ];
  const zipPath = join(dir, 'kit.zip');
  writeFileSync(zipPath, buildZip(files));
  execFileSync('unzip', ['-q', zipPath, '-d', join(dir, 'out')]);
  for (const f of files) {
    assert.deepEqual(readFileSync(join(dir, 'out', f.name)), f.data);
  }
});

test('docs Brand pages link only to brand files that exist, and the build makes the zip', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.match(pkg.scripts.build, /brand:build/);
  const docsDir = join(ROOT, 'docs', 'brand');
  const links = new Set();
  for (const name of readdirSync(docsDir)) {
    const mdx = readFileSync(join(docsDir, name), 'utf8');
    for (const m of mdx.matchAll(/https:\/\/malibu\.tech\/brand\/([\w./-]+)/g)) links.add(m[1]);
    for (const m of mdx.matchAll(/src="\/(images\/brand\/[\w.-]+)"/g)) {
      assert.ok(readFileSync(join(ROOT, 'docs', m[1])).length > 0, `missing docs image ${m[1]}`);
    }
  }
  assert.ok(links.has('malibu-brand-kit.zip'));
  for (const link of links) {
    if (link === 'malibu-brand-kit.zip') continue;
    assert.ok(readFileSync(join(ROOT, 'public', 'brand', link)).length > 0, `missing public/brand/${link}`);
  }
});
