import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildUnifiedCatalog, canonicalCatalogId } from '../src/models-data.mjs';

// The 1017-era ids now serve the 1214 Fast build and roll up under it; the TEE model stays apart.
test('DeepSeek uncensored router aliases roll up to the service that serves them', () => {
  assert.equal(canonicalCatalogId('deepseek-v4.1-flash-1017-uncensored'), 'deepseek-v4.1-flash-uncensored');
  assert.equal(canonicalCatalogId('deepseek-v4-1-flash-1017-uncensored'), 'deepseek-v4.1-flash-uncensored');
  assert.equal(canonicalCatalogId('deepseek-v4.1-flash-1214-uncensored-tee'), 'deepseek-v4.1-flash-1214-uncensored-tee');

  const catalog = buildUnifiedCatalog({
    routerStats: {
      models: [{ id: 'deepseek-v4.1-flash-uncensored', name: 'deepseek-v4.1-flash-uncensored', requests_24h: 10, tokens_24h: 1000 }],
    },
  });
  const entry = catalog.find((m) => m.id === 'deepseek-v4.1-flash-uncensored');
  assert.ok(entry, 'canonical entry must exist in unified catalog');
  assert.equal(entry.name, 'DeepSeek V4.1 Flash Uncensored');
  assert.doesNotMatch(entry.name, /\(Fast\)/i);
});

test('retired TEE ids resolve to the 1214 TEE SKU', () => {
  assert.equal(canonicalCatalogId('deepseek-v4.1-flash-uncensored-tee'), 'deepseek-v4.1-flash-1214-uncensored-tee');
  assert.equal(canonicalCatalogId('deepseek/deepseek-v4.1-flash-uncensored-tee'), 'deepseek-v4.1-flash-1214-uncensored-tee');
});

// api.malibu.tech /v1/rate-card keys this row by its bare id (no vendor prefix), like gemini-4-neon;
// the build-time snapshot must use the same key so exact-key lookups match live data.
test('snapshot rate card keys the TEE row by the bare id the live rate card uses', async () => {
  const { readFile } = await import('node:fs/promises');
  const snap = JSON.parse(await readFile(new URL('../src/data/live-snapshot.json', import.meta.url), 'utf8'));
  const text = JSON.stringify(snap);
  assert.ok(text.includes('"deepseek-v4.1-flash-1214-uncensored-tee":{"completion_rate_per_mtok":1790000'));
  assert.ok(!text.includes('deepseek/deepseek-v4.1-flash-1214-uncensored-tee'));
  assert.ok(!text.includes('deepseek-v4.1-flash-uncensored-tee'));
});

test('no public surface retains the retired (Fast) label for deepseek-v4.1-flash-uncensored', async () => {
  const { existsSync, readdirSync, readFileSync, statSync } = await import('node:fs');
  const { join, extname } = await import('node:path');
  const { fileURLToPath } = await import('node:url');

  const root = fileURLToPath(new URL('..', import.meta.url));
  const scanDirs = ['src', 'content', 'docs', 'blog/posts', 'vs', 'affiliate', 'console', 'public'];
  const scanFiles = ['index.html', 'models/index.html', 'SETUP.md'];
  const textExts = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.md', '.mdx', '.html', '.txt', '.xml', '.json', '.css']);
  const skipDirs = new Set(['node_modules', '.git', 'dist']);
  const stale = [
    'DeepSeek V4.1 Flash 1214 Uncensored (Fast)',
    '`deepseek-v4.1-flash-uncensored` (Fast)',
  ];

  const hits = [];
  const checkFile = (absPath) => {
    if (!textExts.has(extname(absPath).toLowerCase())) return;
    const body = readFileSync(absPath, 'utf8');
    for (const s of stale) {
      if (body.includes(s)) hits.push(`${absPath}: ${s}`);
    }
  };
  const walk = (absDir) => {
    for (const entry of readdirSync(absDir)) {
      if (skipDirs.has(entry)) continue;
      const full = join(absDir, entry);
      const st = statSync(full);
      if (st.isDirectory()) walk(full);
      else if (st.isFile()) checkFile(full);
    }
  };

  for (const d of scanDirs) {
    const abs = join(root, d);
    if (existsSync(abs)) walk(abs);
  }
  for (const f of scanFiles) {
    const abs = join(root, f);
    if (existsSync(abs)) checkFile(abs);
  }
  assert.deepEqual(hits, []);
});
