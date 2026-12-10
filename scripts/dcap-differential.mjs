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
// The synthetic test root the Go side generated for this corpus.
const rootHex = fs.readFileSync(path.join(dir, 'fixtures', 'synthetic', 'test_root.der.hex'), 'utf8').replace(/\s+/g, '');
if (!/^(?:[0-9a-f]{2})+$/.test(rootHex)) {
  console.error('fixtures/synthetic/test_root.der.hex is missing or not hex');
  process.exit(1);
}
const roots = {
  intel: await pinnedIntelRoot(),
  synthetic: await parseRoot(new Uint8Array(Buffer.from(rootHex, 'hex'))),
};
// The Go side writes the verification time it used.
const now = Date.parse(fs.readFileSync(path.join(dir, 'now.txt'), 'utf8').trim());
if (!Number.isFinite(now)) {
  console.error('now.txt is missing or invalid');
  process.exit(1);
}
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
