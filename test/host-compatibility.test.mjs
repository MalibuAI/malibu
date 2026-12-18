import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const require = createRequire(import.meta.url);

import {
  deriveBandwidthTier,
  enrichCompatibilityWithCanIRunSpeeds,
  evaluateHostCompatibility,
  fetchLiveHostBundle,
  HOST_CATALOG,
  parseCatalogSnapshot,
  RATE_CARD_KEY_ALIASES,
  resolveRateUsd,
} from '../j/host-compatibility.mjs';
import {
  LIVE_CATALOG_CANDIDATES_URL,
  LIVE_CATALOG_RELEASE_URL,
  LIVE_CATALOG_SIG_URL,
  LIVE_RATE_CARD_URL,
  LIVE_ROUTABILITY_URL,
  loadLiveHostCatalog,
  TRUSTED_AUTOTUNE_V4_PUBLIC_KEY_BASE64,
  verifyCatalogSignatureAndDigest,
} from '../api/_host-catalog-loader.mjs';
import { hostFitProfileText, hostFitSourceText, renderHostFitResults } from '../j/host-fit-render.mjs';
import { transformLiveHtml } from '../scripts/prerender-live.mjs';

test('derives Mac bandwidth tiers from chip family names', () => {
  assert.equal(deriveBandwidthTier('Apple M4'), 'C');
  assert.equal(deriveBandwidthTier('Apple M4 Pro'), 'B');
  assert.equal(deriveBandwidthTier('Apple M4 Max'), 'A');
  assert.equal(deriveBandwidthTier('Apple M4 Ultra'), 'S');
  assert.equal(deriveBandwidthTier('Hidden by browser'), 'C');
  assert.equal(deriveBandwidthTier('Apple M4 Prototype'), 'C');
  assert.equal(deriveBandwidthTier('Apple M4 Maximize'), 'C');
  assert.equal(deriveBandwidthTier('Apple M4 Professional'), 'C');
});

test('unsupported chip strings collapse to a finite Apple Silicon profile', () => {
  const result = evaluateHostCompatibility({ chip: 'Apple M4 Max exploit variant 123', ramGb: 32 });
  assert.equal(result.hardware.chip, 'Apple Silicon');
  assert.equal(result.hardware.bandwidthTier, 'C');
  assert.equal(result.hardware.meetsHostMinimumRam, true);
});

test('sanitized fallback catalog and browser module contain zero internal terms or internal repo URLs', async () => {
  const [fallbackRaw, browserModuleRaw, serverLoaderRaw] = await Promise.all([
    readFile(new URL('../j/host-catalog-fallback.json', import.meta.url), 'utf8'),
    readFile(new URL('../j/host-compatibility.mjs', import.meta.url), 'utf8'),
    readFile(new URL('../api/_host-catalog-loader.mjs', import.meta.url), 'utf8'),
  ]);
  assert.equal(/\b(MacProvider|OpenRouter|streamvc)\b/i.test(fallbackRaw), false);
  assert.equal(/streamvc|malibu-core|raw\.githubusercontent\.com/i.test(browserModuleRaw), false);
  assert.equal(/streamvc/i.test(serverLoaderRaw), false);

  const result = evaluateHostCompatibility({ chip: 'Apple M3 Pro', ramGb: 36 });
  assert.equal(result.catalog.releaseId, HOST_CATALOG.releaseId);
  assert.equal(result.catalog.source, 'operator_curated_autotune_candidate_catalog');
  assert.equal(result.catalog.candidateCatalogSha256.length, 64);
  assert.equal(result.rows.length, HOST_CATALOG.rows.length);
  assert.equal(result.rows.every((row) => typeof row.key === 'string' && row.key.length > 0), true);
  assert.equal(result.rows.every((row) => typeof row.modelSha256 === 'string' && row.modelSha256.length === 64), true);
  assert.equal(result.rows.every((row) => row.canIRunModelId === undefined), true);
  assert.equal(result.rows.every((row) => row.canIRunQuantization === undefined), true);
  assert.ok(result.rows.some((row) => row.uncensored && row.buildLabel === 'Uncensored'));
  assert.ok(result.rows.some((row) => !row.uncensored && row.buildLabel === 'Stock'));
  assert.equal(HOST_CATALOG.rows.find((row) => row.key === 'google-gemma-4-26b-a4b-it')?.benchTps, 12.5);
  assert.equal(HOST_CATALOG.rows.find((row) => row.key === 'qwen3-8b')?.benchTps, 23.9);

  const parsedBench = parseCatalogSnapshot({
    version: 'bench-parse-check',
    rows: {
      'google-gemma-4-26b-a4b-it': {
        runtime_status: 'recommendable',
        min_ram_gb: 28,
        min_bandwidth_tier: 'C',
        model_id: 'mlx-community/gemma-4-26b-a4b-it-4bit',
        bench_gate: { provenance: { hardware: 'M5 32GB' } },
        notes: 'published 2026-07-07 P1: P1-01 bench M5 32GB 12.5 tok/s sustained.',
      },
      'qwen3-8b': {
        runtime_status: 'recommendable',
        min_ram_gb: 12,
        min_bandwidth_tier: 'C',
        model_id: 'mlx-community/Qwen3-8B-4bit',
        bench_gate: { provenance: { hardware: 'M5 32GB' } },
        notes: 'published 2026-07-07 P2-02: P2-02 bench M5 32GB 23.9 tok/s sustained.',
      },
    },
  });
  assert.equal(parsedBench.rows.find((row) => row.key === 'google-gemma-4-26b-a4b-it')?.benchTps, 12.5);
  assert.equal(parsedBench.rows.find((row) => row.key === 'qwen3-8b')?.benchTps, 23.9);
});

test('verifyCatalogSignatureAndDigest and loadLiveHostCatalog enforce Ed25519 signature and SHA-256 digest', async () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const spki = publicKey.export({ format: 'der', type: 'spki' });
  const pubB64 = Buffer.from(spki.subarray(12)).toString('base64');

  const payload = JSON.stringify({
    version: 'live-signed-v1',
    generated_at: '2026-12-15T00:00:00Z',
    source: 'operator_curated_autotune_candidate_catalog',
    rows: {
      'zai-org/glm-5.3-flash-uncensored': {
        runtime_status: 'recommendable',
        min_ram_gb: 243,
        min_bandwidth_tier: 'S',
        model_id: 'Solstice-AI/GLM-5.3-Flash-UNCENSORED-mlx-oQ4e-DFlash2',
        model_revision: 'abc',
        model_sha256: 'a'.repeat(64),
      },
    },
  });
  const sha256 = createHash('sha256').update(payload, 'utf8').digest('hex');
  const signature = sign(null, Buffer.from(payload, 'utf8'), privateKey).toString('base64');
  const sigJson = { key_id: 'autotune-test-signer-v4', alg: 'ed25519', signature };
  const releaseJson = { feeds: { 'autotune-candidates.json': { sha256, signer_key_id: 'autotune-test-signer-v4' } } };

  const okRes = await verifyCatalogSignatureAndDigest(payload, sigJson, releaseJson, { publicKeyBase64: pubB64 });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.sha256, sha256);

  const mismatchedKeyId = await verifyCatalogSignatureAndDigest(
    payload,
    sigJson,
    { feeds: { 'autotune-candidates.json': { sha256, signer_key_id: 'other-signer' } } },
    { publicKeyBase64: pubB64 },
  );
  assert.equal(mismatchedKeyId.ok, false);
  assert.equal(mismatchedKeyId.reason, 'untrusted_signer_key');

  const tampered = await verifyCatalogSignatureAndDigest(payload + ' ', sigJson, releaseJson, { publicKeyBase64: pubB64 });
  assert.equal(tampered.ok, false);

  const wrongDigest = await verifyCatalogSignatureAndDigest(
    payload,
    sigJson,
    { feeds: { 'autotune-candidates.json': { sha256: '0'.repeat(64), signer_key_id: 'autotune-test-signer-v4' } } },
    { publicKeyBase64: pubB64 },
  );
  assert.equal(wrongDigest.ok, false);
  assert.equal(wrongDigest.reason, 'digest_mismatch');

  // Production key rejects a non-production signature and loadLiveHostCatalog falls back safely.
  assert.equal(TRUSTED_AUTOTUNE_V4_PUBLIC_KEY_BASE64.length, 44);
  const rejectedLive = await loadLiveHostCatalog({
    fetchImpl: async (url) => {
      if (url.endsWith('autotune-candidates.json')) return { ok: true, async text() { return payload; } };
      if (url.endsWith('.sig')) return { ok: true, async json() { return sigJson; } };
      if (url.endsWith('release.json')) return { ok: true, async json() { return releaseJson; } };
      return { ok: false };
    },
  });
  assert.equal(rejectedLive.sources.catalog, 'snapshot');
  assert.equal(rejectedLive.catalog.releaseId, HOST_CATALOG.releaseId);
});

test('16 GB base Mac fits only the small current catalog rows and surfaces 32 GB+ minimum advisory', () => {
  const result = evaluateHostCompatibility({ chip: 'Apple M2', ramGb: 16 });
  const fitted = result.rows.filter((row) => row.eligiblePreview).map((row) => row.key);
  assert.deepEqual(new Set(fitted), new Set([
    'qwen3-8b',
    'meta-llama/llama-3.1-8b-instruct',
    'meta-llama/llama-3.2-3b-instruct',
    'mlx-community/qwen2-vl-2b-instruct-4bit',
  ]));
  assert.equal(result.hardware.usableRamGb, 12);
  assert.equal(result.hardware.meetsHostMinimumRam, false);
  assert.match(hostFitProfileText(result), /Host minimum 32 GB\+/);
  assert.match(renderHostFitResults(result), /32 GB\+ unified memory and macOS 27\+/);
});

test('128 GB Max Mac fits every row except the Ultra-tier models', () => {
  const result = evaluateHostCompatibility({ chip: 'Apple M4 Max', ramGb: 128 });
  const blocked = result.rows.filter((row) => !row.eligiblePreview).map((row) => row.key);
  assert.deepEqual(new Set(blocked), new Set([
    'zai-org/glm-5.3-flash',
    'zai-org/glm-5.3-flash-uncensored',
    'deepseek/deepseek-v4-flash',
    'deepseek/deepseek-v4-flash-abliterated',
    'minimaxai/minimax-m3.1-flash',
  ]));
  assert.equal(result.rows.find((row) => row.key === 'zai-org/glm-5.3-flash').label, 'Needs higher tier');
  assert.equal(result.rows[0].key, 'openai/gpt-oss-120b');
  assert.equal(result.rows.some((row) => row.label === 'Needs more RAM'), false);
});

test('best pick is the strongest current model that fits', () => {
  assert.equal(evaluateHostCompatibility({ chip: 'Apple M5', ramGb: 32 }).rows[0].key, 'qwen/qwen3.6-35b-a3b');
  assert.equal(evaluateHostCompatibility({ chip: 'Apple M3 Pro', ramGb: 36 }).rows[0].key, 'qwen/qwen3.8-27b');
  assert.equal(evaluateHostCompatibility({ chip: 'Apple M3 Ultra', ramGb: 256 }).rows[0].key, 'zai-org/glm-5.3-flash-uncensored');

  const m5Ultra = evaluateHostCompatibility({ chip: 'Apple M5 Ultra', ramGb: 512 });
  assert.equal(m5Ultra.hardware.chip, 'Apple M5 Ultra');
  assert.equal(m5Ultra.hardware.bandwidthTier, 'S');
  assert.equal(m5Ultra.hardware.meetsHostMinimumRam, true);
  assert.equal(m5Ultra.rows[0].key, 'zai-org/glm-5.3-flash-uncensored');
  assert.equal(m5Ultra.compatibleCount, m5Ultra.rows.length);
});

test('candidate rows stay out of the host preview', () => {
  assert.equal(HOST_CATALOG.rows.some((row) => row.key === 'prism-ml/ternary-bonsai-2-2b-mlx-2bit'), false);
  assert.equal(HOST_CATALOG.rows.every((row) => row.runtimeStatus === 'recommendable'), true);
});

test('high-RAM base Macs still respect catalog bandwidth tiers', () => {
  const result = evaluateHostCompatibility({ chip: 'Apple M4', ramGb: 128 });
  const qwen32 = result.rows.find((row) => row.key === 'qwen3-32b');
  const qwenCoder32 = result.rows.find((row) => row.key === 'qwen2.5-coder-32b-instruct');
  assert.equal(qwen32.eligiblePreview, false);
  assert.equal(qwen32.label, 'Needs higher tier');
  assert.equal(qwenCoder32.eligiblePreview, false);
  assert.equal(qwenCoder32.label, 'Needs higher tier');
});

test('rejects impossible memory profiles', () => {
  assert.throws(
    () => evaluateHostCompatibility({ chip: 'Apple M4', ramGb: 2 }),
    /ramGb must be a number from 4 to 512/,
  );
});

test('adds oMLX observed speed hints and enforces matching chip guard for catalog benchmarks', async () => {
  const result = evaluateHostCompatibility({ chip: 'Apple M4', ramGb: 32 });
  const gptOss = result.rows.find((row) => row.key === 'openai/gpt-oss-20b');
  assert.equal(gptOss.eligiblePreview, true);
  assert.equal(gptOss.advisorySpeed.source, 'omlx');
  assert.equal(gptOss.advisorySpeed.usedForAdmission, false);
  assert.equal(gptOss.advisorySpeed.tgTps, 32.7);
  assert.match(gptOss.speedLabel, /Observed ~33 tok\/s · oMLX 4k/);

  // On Apple M4, an M3 Ultra benchmark does not leak onto another chip even after enrichCompatibilityWithCanIRunSpeeds.
  const enrichedM4 = await enrichCompatibilityWithCanIRunSpeeds(result);
  const inklingM4 = enrichedM4.rows.find((row) => row.key === 'thinkingmachines/inkling-2-mini');
  assert.equal(inklingM4.advisorySpeed, null);

  const ultra = evaluateHostCompatibility({ chip: 'Apple M3 Ultra', ramGb: 256 });
  const glmUnc = ultra.rows.find((row) => row.key === 'zai-org/glm-5.3-flash-uncensored');
  assert.equal(glmUnc.advisorySpeed.source, 'catalog_bench');
  assert.match(glmUnc.speedLabel, /Measured ~42 tok\/s · Apple M3 Ultra/);
});

test('resolveRateUsd and evaluateHostCompatibility join exact and allowlisted rate-card rows and routability supply', () => {
  const rateCard = {
    usd_per_million_credits: 1,
    rows: {
      default: { prompt_rate_per_mtok: 13500, completion_rate_per_mtok: 27000 },
      'qwen2-vl-2b-instruct': { prompt_rate_per_mtok: 40000, completion_rate_per_mtok: 120000 },
      'qwen3.6-35b-a3b': { prompt_rate_per_mtok: 120000, completion_rate_per_mtok: 480000 },
      'zai-org/glm-5.3-flash-uncensored': { prompt_rate_per_mtok: 18500, completion_rate_per_mtok: 88000 },
      'deepseek/deepseek-v4.1-flash-1214-uncensored-tee': { prompt_rate_per_mtok: 580000, completion_rate_per_mtok: 1790000 },
      'collision-test-leaf': { prompt_rate_per_mtok: 999000, completion_rate_per_mtok: 999000 },
    },
  };
  assert.equal(RATE_CARD_KEY_ALIASES['qwen/qwen3.6-35b-a3b'], 'qwen3.6-35b-a3b');
  assert.equal(RATE_CARD_KEY_ALIASES['mlx-community/qwen2-vl-2b-instruct-4bit'], 'qwen2-vl-2b-instruct');
  assert.equal(resolveRateUsd('unknown-vendor/collision-test-leaf', rateCard), null);
  assert.equal(resolveRateUsd('default', rateCard), null);
  assert.equal(resolveRateUsd('deepseek/deepseek-v4.1-flash-uncensored', rateCard), null);
  assert.deepEqual(resolveRateUsd('mlx-community/qwen2-vl-2b-instruct-4bit', rateCard), { prompt: 0.04, completion: 0.12 });
  assert.deepEqual(resolveRateUsd('zai-org/glm-5.3-flash-uncensored', rateCard), { prompt: 0.0185, completion: 0.088 });

  const result = evaluateHostCompatibility(
    { chip: 'Apple M5', ramGb: 32 },
    {
      rateCard,
      routability: {
        models: [
          {
            model_id: 'mlx-community/Qwen3.6-35B-A3B-4bit',
            state: 'operational',
            routable_provider_count: 2,
            serving_capable_provider_count: 2,
            provider_count: 2,
            slots_free: 4,
            slots_total: 8,
          },
        ],
      },
    },
  );
  const top = result.rows[0];
  assert.equal(top.key, 'qwen/qwen3.6-35b-a3b');
  assert.equal(top.rateUsd.prompt, 0.12);
  assert.equal(top.rateUsd.completion, 0.48);
  assert.equal(top.supply.activeMacs, 2);
  assert.equal(top.supply.needsSupply, false);

  const schemaMismatch = evaluateHostCompatibility(
    { chip: 'Apple M5', ramGb: 32 },
    {
      rateCard,
      routability: { models: [{ slug: 'unexpected-field-only' }] },
    },
  );
  assert.equal(schemaMismatch.rows[0].supply, null);

  const html = renderHostFitResults(result);
  assert.match(html, /\$0\.12\/\$0\.48 per 1M/);
  assert.match(html, /2 active Macs/);
  assert.doesNotMatch(html, /Speed estimate pending/);
});

test('prerender-live transformLiveHtml hydrates host-fit regions with live catalog, rateCard, and routability', () => {
  const html = '<p id="fit-profile"><!--live:host-fit-profile--><!--/live:host-fit-profile--></p>'
    + '<p id="fit-source"><!--live:host-fit-source--><!--/live:host-fit-source--></p>'
    + '<div id="fit-results"><!--live:host-fit--><!--/live:host-fit--></div>';
  const rendered = transformLiveHtml(html, {
    hostCatalog: parseCatalogSnapshot({
      version: 'live-prerender-v1',
      generated_at: '2026-12-15T00:00:00Z',
      source: 'operator_curated_autotune_candidate_catalog',
      rows: {
        'qwen/qwen3.6-35b-a3b': {
          runtime_status: 'recommendable',
          min_ram_gb: 28,
          min_bandwidth_tier: 'C',
          model_id: 'mlx-community/Qwen3.6-35B-A3B-4bit',
          model_revision: 'rev1',
          model_sha256: 'c'.repeat(64),
        },
      },
    }, { feeds: { 'autotune-candidates.json': { sha256: 'd'.repeat(64) } } }, { feedSource: 'live' }),
    routability: {
      models: [{ model_id: 'mlx-community/Qwen3.6-35B-A3B-4bit', routable_provider_count: 3 }],
    },
    rateCard: {
      usd_per_million_credits: 1,
      rows: { 'qwen3.6-35b-a3b': { prompt_rate_per_mtok: 120000, completion_rate_per_mtok: 480000 } },
    },
    overview: { network: {} },
  });
  assert.match(rendered, /Apple M4 · 32 GB unified memory/);
  assert.match(rendered, /Malibu verified live catalog/);
  assert.match(rendered, /\$0\.12\/\$0\.48 per 1M/);
  assert.match(rendered, /3 active Macs/);
});

test('loadLiveHostCatalog and fetchLiveHostBundle fall back cleanly on network errors', async () => {
  const fallback = await loadLiveHostCatalog({ fetchImpl: async () => { throw new Error('offline'); } });
  assert.equal(fallback.catalog.releaseId, HOST_CATALOG.releaseId);
  assert.equal(fallback.sources.catalog, 'snapshot');

  const parsed = parseCatalogSnapshot({
    version: 'live-v999',
    generated_at: '2026-12-15T00:00:00Z',
    source: 'operator_curated_autotune_candidate_catalog',
    rows: {
      'zai-org/glm-5.3-flash-uncensored': {
        runtime_status: 'recommendable',
        min_ram_gb: 243,
        min_bandwidth_tier: 'S',
        model_id: 'Solstice-AI/GLM-5.3-Flash-UNCENSORED-mlx-oQ4e-DFlash2',
        model_revision: 'abc',
        model_sha256: 'a'.repeat(64),
      },
    },
  }, { feeds: { 'autotune-candidates.json': { sha256: 'b'.repeat(64) } } }, { feedSource: 'live' });

  const bundle = await fetchLiveHostBundle({
    fetchImpl: async () => ({
      ok: true,
      async json() { return { catalog: parsed, rateCard: { rows: {} }, routability: { models: [] }, sources: { catalog: 'live' } }; },
    }),
  });
  assert.equal(bundle.catalog.releaseId, 'live-v999');
  assert.match(hostFitSourceText(evaluateHostCompatibility({ chip: 'Apple M3 Ultra', ramGb: 256 }, bundle)), /verified live catalog/);
});

test('uses checked-in CanIRun estimates only as an advisory fallback', async () => {
  const base = evaluateHostCompatibility({ chip: 'Apple M4', ramGb: 32 });
  const beforeCount = base.compatibleCount;
  const calls = [];
  const enriched = await enrichCompatibilityWithCanIRunSpeeds(base, {
    fetchImpl: async () => calls.push('unexpected fetch'),
  });
  const qwen = enriched.rows.find((row) => row.key === 'qwen3-8b');
  const gptOss = enriched.rows.find((row) => row.key === 'openai/gpt-oss-20b');
  assert.equal(enriched.compatibleCount, beforeCount);
  assert.equal(qwen.advisorySpeed.source, 'canirun');
  assert.equal(qwen.advisorySpeed.usedForAdmission, false);
  assert.equal(qwen.advisorySpeed.modelId, qwen.modelId);
  assert.equal(qwen.advisorySpeed.modelSha256, qwen.modelSha256);
  assert.match(qwen.speedLabel, /Estimated ~17 tok\/s · CanIRun/);
  assert.equal(gptOss.advisorySpeed.source, 'omlx');
  assert.deepEqual(calls, []);
});

test('checked-in CanIRun advisory schema cannot carry remote status or grades', async () => {
  const enriched = await enrichCompatibilityWithCanIRunSpeeds(evaluateHostCompatibility({ chip: 'Apple M5', ramGb: 32 }));
  const canirunRows = enriched.rows.filter((row) => row.advisorySpeed?.source === 'canirun');
  assert.equal(canirunRows.length > 0, true);
  assert.equal(canirunRows.every((row) => row.advisorySpeed.modelId === row.modelId), true);
  assert.equal(canirunRows.every((row) => row.advisorySpeed.modelSha256 === row.modelSha256), true);
  assert.equal(canirunRows.every((row) => row.advisorySpeed.modelName === row.name), true);
  assert.equal(canirunRows.every((row) => row.advisorySpeed.quantization === 'Q4_K_M'), true);
  assert.equal(canirunRows.every((row) => row.advisorySpeed.status === undefined), true);
  assert.equal(canirunRows.every((row) => row.advisorySpeed.grade === undefined), true);
  assert.equal(canirunRows.every((row) => row.advisorySpeed.tgTps > 0 && row.advisorySpeed.tgTps <= 1000), true);
  assert.equal(canirunRows.every((row) => row.advisorySpeed.usedForAdmission === false), true);
});

test('host preview does not expose internal tier or pseudo-speed targets and defaults to 32 GB', async () => {
  const html = await readFile(new URL('../host/index.html', import.meta.url), 'utf8');
  assert.equal(html.includes('tok/s target'), false);
  assert.equal(html.includes('tok/s gate'), false);
  assert.equal(html.includes('fit-tier'), false);
  assert.equal(html.includes('fit-stats'), false);
  assert.equal(html.includes('minSustainedTps'), false);
  assert.equal(html.includes('Detected locally'), false);
  assert.match(html, /<option value="32" selected>32 GB<\/option>/);
  assert.match(html, /fetchLiveHostBundle/);
  assert.match(html, /Confirm values/);
});

test('host compatibility handler serves GET live bundle and accepts POST byte JSON bodies', async () => {
  const handler = require('../api/host-compatibility.js');
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (url === LIVE_RATE_CARD_URL) {
      return {
        ok: true,
        async json() {
          return {
            usd_per_million_credits: 1,
            rows: { 'qwen3.6-35b-a3b': { prompt_rate_per_mtok: 80000, completion_rate_per_mtok: 720000 } },
          };
        },
      };
    }
    if (url === LIVE_ROUTABILITY_URL) {
      return {
        ok: true,
        async json() {
          return {
            models: [{ model_id: 'mlx-community/Qwen3.6-35B-A3B-4bit', routable_provider_count: 1, slots_free: 2, slots_total: 4 }],
          };
        },
      };
    }
    if (url === LIVE_CATALOG_CANDIDATES_URL || url === LIVE_CATALOG_SIG_URL || url === LIVE_CATALOG_RELEASE_URL) {
      return { ok: false, status: 404 };
    }
    throw new Error(`Unexpected outbound fetch in unit test: ${url}`);
  };

  try {
    const getReq = { method: 'GET', headers: {} };
    const getRes = {
      headers: {},
      setHeader(key, value) { this.headers[key.toLowerCase()] = value; },
      end(value) { this.body = value; },
    };
    await handler(getReq, getRes);
    assert.equal(getRes.statusCode, 200);
    assert.match(getRes.headers['cache-control'], /s-maxage=300/);
    const getBody = JSON.parse(getRes.body);
    assert.ok(Array.isArray(getBody.catalog?.rows));
    assert.ok(getBody.catalog.rows.length > 0);
    assert.equal(getBody.sources.rateCard, 'live');
    assert.equal(getBody.sources.routability, 'live');

    const req = {
      method: 'POST',
      headers: { 'x-forwarded-for': '203.0.113.88' },
      body: Buffer.from(JSON.stringify({ hardware: { chip: 'Apple M4', ramGb: 32 } })),
      socket: { remoteAddress: '127.0.0.1' },
    };
    const res = {
      headers: {},
      setHeader(key, value) { this.headers[key.toLowerCase()] = value; },
      end(value) { this.body = value; },
    };
    await handler(req, res);
    const body = JSON.parse(res.body);
    assert.equal(res.statusCode, 200);
    assert.equal(body.hardware.chip, 'Apple M4');
    assert.equal(body.hardware.ramGb, 32);
    assert.equal(body.hardware.meetsHostMinimumRam, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
