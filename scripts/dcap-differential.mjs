#!/usr/bin/env node
/**
 * Go/JS differential check for the Intel DCAP verifier.
 *
 * Reads a mutation corpus written by malibu-core's Go test
 * TestDCAPDifferentialCorpus (verify/internal/tee/dcap_diff_test.go) and
 * checks that src/tdx-dcap-core.mjs returns the same outcome and error code
 * for every mutant.
 *
 *   node scripts/dcap-differential.mjs <corpus-dir>
 */
import fs from 'node:fs';
import path from 'node:path';
import { pinnedIntelRoot, parseRoot, verifyDCAPQuoteWithRoot } from '../src/tdx-dcap-core.mjs';

const dir = process.argv[2];
if (!dir) {
  console.error('usage: node scripts/dcap-differential.mjs <corpus-dir>');
  process.exit(64);
}
const fixtures = new URL('../test/fixtures/dcap/', import.meta.url);
const roots = {
  intel: await pinnedIntelRoot(),
  synthetic: await parseRoot(new Uint8Array(fs.readFileSync(new URL('synthetic/test_root.der', fixtures)))),
};
const now = Date.UTC(2026, 11, 10);
const lines = fs.readFileSync(path.join(dir, 'expected.txt'), 'utf8').trim().split('\n');
let diffs = 0;
for (const line of lines) {
  const [root, name, want] = line.split(' ');
  const raw = new Uint8Array(fs.readFileSync(path.join(dir, `${name}.bin`)));
  let got = 'VALID';
  try {
    await verifyDCAPQuoteWithRoot(raw, roots[root], now);
  } catch (err) {
    got = typeof err?.code === 'string' ? err.code : `UNCODED(${err?.name})`;
  }
  if (got !== want) {
    diffs++;
    if (diffs <= 20) console.error(`${name}: go=${want} js=${got}`);
  }
}
console.log(`${lines.length} mutants, ${diffs} differences`);
process.exit(diffs === 0 ? 0 : 1);
