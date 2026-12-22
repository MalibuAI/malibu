import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildZip } from '../scripts/build-brand-kit.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('brand kit zip holds every file intact', () => {
  const files = [
    { name: 'README.txt', data: Buffer.from('Malibu brand kit\n') },
    { name: 'logo/mark.svg', data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>\n'.repeat(50)) },
  ];
  const zip = buildZip(files);
  // Walk the local file headers and inflate each entry.
  let offset = 0;
  for (const f of files) {
    assert.equal(zip.readUInt32LE(offset), 0x04034b50);
    const packedSize = zip.readUInt32LE(offset + 18);
    const nameLen = zip.readUInt16LE(offset + 26);
    const name = zip.subarray(offset + 30, offset + 30 + nameLen).toString('utf8');
    const start = offset + 30 + nameLen;
    assert.equal(name, f.name);
    assert.deepEqual(inflateRawSync(zip.subarray(start, start + packedSize)), f.data);
    offset = start + packedSize;
  }
  assert.equal(zip.readUInt32LE(offset), 0x02014b50, 'central directory follows the last entry');
  const end = zip.length - 22;
  assert.equal(zip.readUInt32LE(end), 0x06054b50);
  assert.equal(zip.readUInt16LE(end + 10), files.length);
  assert.equal(zip.readUInt32LE(end + 16), offset);
});

test('docs Brand pages link only to brand files that exist, and the build makes the zip', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.match(pkg.scripts.build, /brand:build/);
  const docsDir = join(ROOT, 'docs', 'brand');
  const links = new Set();
  for (const name of readdirSync(docsDir)) {
    const mdx = readFileSync(join(docsDir, name), 'utf8');
    for (const m of mdx.matchAll(/https:\/\/malibu\.tech\/brand\/([\w./-]+)/g)) links.add(m[1]);
    // Page links are written without the /docs prefix; the docs export adds it.
    for (const m of mdx.matchAll(/\]\(\/(brand\/[\w-]+)\)/g)) {
      assert.ok(existsSync(join(ROOT, 'docs', `${m[1]}.mdx`)), `missing docs page ${m[1]}`);
    }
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
