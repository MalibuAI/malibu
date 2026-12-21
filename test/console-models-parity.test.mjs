import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const ROOT = new URL('../', import.meta.url).pathname;
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');

test('Console models view uses /models/ family logos, status dot, TEE shield, pills, and white prices', () => {
  const modelsJs = read('console/views/models.js');
  assert.match(modelsJs, /modelFamilyLogo/);
  assert.match(modelsJs, /bcl-logo-img--lift/);
  assert.match(modelsJs, /pricing-monogram--logo/);
  assert.match(modelsJs, /pricing-monogram-img/);
  assert.match(modelsJs, /pricing-live-dot/);
  assert.match(modelsJs, /pricing-tee-shield/);
  assert.match(modelsJs, /pricing-discount-pill/);
  assert.match(modelsJs, /pricing-neutral-pill/);
  assert.match(modelsJs, /pricing-price-orig/);
  assert.match(modelsJs, /pricing-price-sale/);
  assert.match(modelsJs, /pricing-price-main/);
  assert.match(modelsJs, /pricing-id-copy/);
  assert.match(modelsJs, /copy-icon-stack/);
  assert.match(modelsJs, /pricing-telemetry/);
  assert.match(modelsJs, /c-models-controls/);
  assert.match(modelsJs, /c-pricing-table-wrap/);
  assert.match(modelsJs, /vs Official prices/);
  // Output column must render white (#FAFBFF via .pricing-price-main), never inline yellow.
  assert.doesNotMatch(modelsJs, /color:\s*#FFC629/i);
  assert.doesNotMatch(modelsJs, /fmtPrice\(item\.price\?\.completion,[^)]*'color:/);
});

test('Console CSS defines exact /models/ surface, border, and typography colors', () => {
  const css = read('console/console.css');
  for (const token of [
    '#103A45',
    '#0B313A',
    '#0A2F38',
    'rgba(255, 224, 220, 0.56)',
    '#60AB9A',
    '#87CEB5',
    '#FAFBFF',
    '#143A45',
    '.pricing-monogram--logo',
    '.bcl-logo-img--lift',
    '.c-filter-pill[aria-pressed="true"]',
    '.c-pricing-table-wrap',
    '.model-telemetry {',
    '.model-telemetry .mt-val',
    '.model-telemetry .mt-muted',
    '.c-pricing-table .pricing-telemetry',
  ]) {
    assert.ok(css.includes(token), `console/console.css missing ${token}`);
  }
});

test('parseUsdNum sorts non-numeric price placeholders last instead of as 0', async () => {
  const modelsSrc = read('console/views/models.js');
  const match = modelsSrc.match(/export function parseUsdNum\(value\) \{[\s\S]*?\n\}/);
  assert.ok(match, 'parseUsdNum helper not found in console/views/models.js');
  const parseUsdNum = Function(`${match[0].replace('export ', '')} return parseUsdNum;`)();
  assert.equal(parseUsdNum(''), Infinity);
  assert.equal(parseUsdNum(null), Infinity);
  assert.equal(parseUsdNum(undefined), Infinity);
  assert.equal(parseUsdNum('-'), Infinity);
  assert.equal(parseUsdNum('N/A'), Infinity);
  assert.equal(parseUsdNum('TBA'), Infinity);
  assert.equal(parseUsdNum('...'), Infinity);
  assert.equal(parseUsdNum('$0'), 0);
  assert.equal(parseUsdNum('$0.124'), 0.124);
  assert.equal(parseUsdNum('$1,200.50'), 1200.5);
  assert.ok(parseUsdNum('$0.12') < parseUsdNum('-'));
  assert.ok(parseUsdNum('$99.00') < parseUsdNum('N/A'));
});

test('compareDefaultModels orders uncensored before stock, live before busy, tee first, then 24h volume', () => {
  const modelsSrc = read('console/views/models.js');
  const match = modelsSrc.match(/export function compareDefaultModels\(a, b\) \{[\s\S]*?\n\}/);
  assert.ok(match, 'compareDefaultModels helper not found in console/views/models.js');
  const compareDefaultModels = Function(`${match[0].replace('export ', '')} return compareDefaultModels;`)();
  const sample = [
    { id: 'stock-live', name: 'Stock Live', kind: 'stock', status: 'live', tee: false, tokens24h: 9999 },
    { id: 'unc-busy', name: 'Uncensored Busy', kind: 'uncensored', status: 'busy', tee: true, tokens24h: 9999 },
    { id: 'unc-live-low', name: 'Uncensored Live Low', kind: 'uncensored', status: 'live', tee: false, tokens24h: 10 },
    { id: 'unc-live-high', name: 'Uncensored Live High', kind: 'uncensored', status: 'live', tee: false, tokens24h: 500 },
    { id: 'unc-live-tee', name: 'Uncensored Live TEE', kind: 'uncensored', status: 'live', tee: true, tokens24h: 1 },
  ];
  const ordered = [...sample].sort(compareDefaultModels).map((m) => m.id);
  assert.deepEqual(ordered, [
    'unc-live-tee',
    'unc-live-high',
    'unc-live-low',
    'unc-busy',
    'stock-live',
  ]);
});

test('every model logo SVG referenced by modelFamilyLogo exists in public/', () => {
  const modelsData = read('src/models-data.mjs');
  const start = modelsData.indexOf('export function modelFamilyLogo');
  assert.ok(start > 0, 'modelFamilyLogo not found in src/models-data.mjs');
  const end = modelsData.indexOf('\n}', start);
  const block = modelsData.slice(start, end);
  const srcs = [...block.matchAll(/src:\s*'(\/images\/logos\/models\/[^']+)'/g)].map((m) => m[1]);
  assert.ok(srcs.length >= 10, `expected >= 10 model logo paths, got ${srcs.length}`);
  for (const src of srcs) {
    const filePath = join(ROOT, 'public', src);
    assert.ok(existsSync(filePath), `missing logo asset: public${src}`);
  }
});
