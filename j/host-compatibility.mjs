import HOST_CATALOG_FALLBACK from './host-catalog-fallback.json' with { type: 'json' };

const SAFETY_MARGIN_GB = 4;
const TIER_ORDER = { C: 1, B: 2, A: 3, S: 4 };

export const TRUSTED_AUTOTUNE_V4_PUBLIC_KEY_BASE64 = 'zTKDIdMmKKkO1Cgf5OdTzMOytVqW7U8SGsJ9XrzAltU=';
export const TRUSTED_AUTOTUNE_SIGNER_KEY_ID = 'streamvc-autotune-static-v4';

export const LIVE_CATALOG_CANDIDATES_URL = 'https://raw.githubusercontent.com/MalibuAI/malibu-core/main/catalog/static/autotune-candidates.json';
export const LIVE_CATALOG_SIG_URL = 'https://raw.githubusercontent.com/MalibuAI/malibu-core/main/catalog/static/autotune-candidates.json.sig';
export const LIVE_CATALOG_RELEASE_URL = 'https://raw.githubusercontent.com/MalibuAI/malibu-core/main/catalog/autotune/release.json';
export const LIVE_RATE_CARD_URL = 'https://api.malibu.tech/v1/rate-card';
export const LIVE_ROUTABILITY_URL = 'https://api.malibu.tech/v1/stats/routability';

export const RATE_CARD_KEY_ALIASES = Object.freeze({
  'nvidia/nemotron-3-nano-30b-a3b': 'nemotron-3-nano-30b-a3b',
  'qwen/qwen3-30b-a3b-instruct-2507': 'qwen3-30b-a3b-instruct-2507',
  'qwen/qwen3.5-27b': 'qwen3.5-27b',
  'qwen/qwen3.5-35b-a3b': 'qwen3.5-35b-a3b',
  'qwen/qwen3.6-27b': 'qwen3.6-27b',
  'qwen/qwen3.6-35b-a3b': 'qwen3.6-35b-a3b',
  'qwen/qwen3.8-27b': 'qwen3.8-27b',
  'qwen/qwen3.8-27b-uncensored': 'qwen3.8-27b-uncensored',
});

const DISPLAY_NAMES = Object.freeze({
  'cognitivecomputations/dolphin-mistral-24b-venice-edition': 'Dolphin Mistral 24B Venice',
  'deepseek/deepseek-v4-flash': 'DeepSeek V4 Flash',
  'deepseek/deepseek-v4-flash-abliterated': 'DeepSeek V4 Flash Abliterated',
  'google-gemma-4-26b-a4b-it': 'Gemma 4 26B-A4B',
  'meta-llama/llama-3.1-8b-instruct': 'Llama 3.1 8B Instruct',
  'meta-llama/llama-3.2-3b-instruct': 'Llama 3.2 3B Instruct',
  'minimaxai/minimax-m3.1-flash': 'MiniMax M3.1 Flash',
  'minimaxai/minimax-m3.1-flash-abliterated': 'MiniMax M3.1 Flash Abliterated',
  'mlx-community/qwen2-vl-2b-instruct-4bit': 'Qwen2-VL 2B',
  'nvidia/nemotron-3-nano-30b-a3b': 'Nemotron 3 Nano 30B-A3B',
  'openai/gpt-oss-120b': 'GPT-OSS 120B',
  'openai/gpt-oss-20b': 'GPT-OSS 20B',
  'openuncensored/inkling-2-mini-uncensored': 'Inkling 2 Mini Uncensored',
  'qwen/qwen3-30b-a3b-instruct-2507': 'Qwen3 30B-A3B Instruct',
  'qwen/qwen3.5-27b': 'Qwen3.5 27B',
  'qwen/qwen3.5-35b-a3b': 'Qwen3.5 35B-A3B',
  'qwen/qwen3.6-27b': 'Qwen3.6 27B',
  'qwen/qwen3.6-35b-a3b': 'Qwen3.6 35B-A3B',
  'qwen/qwen3.8-27b': 'Qwen3.8 27B',
  'qwen/qwen3.8-27b-uncensored': 'Qwen3.8 27B Uncensored',
  'qwen2.5-coder-32b-instruct': 'Qwen2.5 Coder 32B',
  'qwen3-32b': 'Qwen3 32B',
  'qwen3-8b': 'Qwen3 8B',
  'qwen3-coder-30b-a3b-instruct': 'Qwen3 Coder 30B-A3B',
  'thinkingmachines/inkling-2-mini': 'Inkling 2 Mini',
  'z-ai/glm-4.5-air': 'GLM-4.5 Air',
  'zai-org/glm-5.3-flash': 'GLM 5.3 Flash',
  'zai-org/glm-5.3-flash-uncensored': 'GLM 5.3 Flash Uncensored',
});

const CANIRUN_ADVISORY_MAP = Object.freeze({
  'google-gemma-4-26b-a4b-it': { modelId: 'gemma4-26b-a4b-it', quantization: 'Q4_K_M' },
  'meta-llama/llama-3.1-8b-instruct': { modelId: 'llama3.1-8b', quantization: 'Q4_K_M' },
  'meta-llama/llama-3.2-3b-instruct': { modelId: 'llama3.2-3b', quantization: 'Q4_K_M' },
  'nvidia/nemotron-3-nano-30b-a3b': { modelId: 'nemotron-nano-30b', quantization: 'Q4_K_M' },
  'openai/gpt-oss-20b': { modelId: 'gpt-oss-20b', quantization: 'Q4_K_M' },
  'qwen2.5-coder-32b-instruct': { modelId: 'qwen2.5-coder-32b', quantization: 'Q4_K_M' },
  'qwen3-32b': { modelId: 'qwen3-32b', quantization: 'Q4_K_M' },
  'qwen3-8b': { modelId: 'qwen3-8b', quantization: 'Q4_K_M' },
  'qwen3-coder-30b-a3b-instruct': { modelId: 'qwen3-coder-30b', quantization: 'Q4_K_M' },
});

const OMLX_SPEED_HINTS = Object.freeze([
  {
    rowKey: 'openai/gpt-oss-20b',
    chip: 'Apple M4',
    ramGb: 24,
    contextTokens: 4096,
    ppTps: 384,
    tgTps: 32.7,
    modelName: 'gpt-oss-20b-MXFP4-Q8',
    observedAt: '2026-08-20',
    sourceUrl: 'https://omlx.ai/benchmarks/performance?model=gpt-oss-20b-MXFP4-Q8',
  },
  {
    rowKey: 'openai/gpt-oss-20b',
    chip: 'Apple M4 Max',
    ramGb: 64,
    contextTokens: 4096,
    ppTps: 1511,
    tgTps: 110.5,
    modelName: 'gpt-oss-20b-MXFP4-Q8',
    observedAt: '2026-08-21',
    sourceUrl: 'https://omlx.ai/benchmarks/performance?model=gpt-oss-20b-MXFP4-Q8',
  },
  {
    rowKey: 'google-gemma-4-26b-a4b-it',
    chip: 'Apple M1 Pro',
    ramGb: 32,
    contextTokens: 4096,
    ppTps: 247.3,
    tgTps: 29.6,
    modelName: 'gemma-4-26B-A4B-it-qat-4bit',
    observedAt: '2026-08-21',
    sourceUrl: 'https://omlx.ai/benchmarks/performance?model=gemma-4-26B-A4B-it-qat-4bit',
  },
  {
    rowKey: 'google-gemma-4-26b-a4b-it',
    chip: 'Apple M5 Pro',
    ramGb: 48,
    contextTokens: 32768,
    ppTps: 1467,
    tgTps: 51.9,
    modelName: 'gemma-4-26B-A4B-it-qat-4bit',
    observedAt: '2026-08-19',
    sourceUrl: 'https://omlx.ai/benchmarks/performance?model=gemma-4-26B-A4B-it-qat-4bit',
  },
]);

const CANIRUN_SPEED_HINTS = Object.freeze([
  { rowKey: 'qwen3-8b', chip: 'Apple M4', ramGb: 32, tgTps: 17, observedAt: '2026-08-21' },
  { rowKey: 'meta-llama/llama-3.1-8b-instruct', chip: 'Apple M4', ramGb: 32, tgTps: 17, observedAt: '2026-08-21' },
  { rowKey: 'meta-llama/llama-3.2-3b-instruct', chip: 'Apple M4', ramGb: 32, tgTps: 39, observedAt: '2026-08-21' },
  { rowKey: 'qwen3-coder-30b-a3b-instruct', chip: 'Apple M4', ramGb: 32, tgTps: 49, observedAt: '2026-08-21' },
  { rowKey: 'google-gemma-4-26b-a4b-it', chip: 'Apple M4', ramGb: 32, tgTps: 37, observedAt: '2026-08-21' },
  { rowKey: 'qwen3-8b', chip: 'Apple M5', ramGb: 32, tgTps: 22, observedAt: '2026-08-21' },
  { rowKey: 'meta-llama/llama-3.1-8b-instruct', chip: 'Apple M5', ramGb: 32, tgTps: 22, observedAt: '2026-08-21' },
  { rowKey: 'meta-llama/llama-3.2-3b-instruct', chip: 'Apple M5', ramGb: 32, tgTps: 50, observedAt: '2026-08-21' },
  { rowKey: 'qwen3-coder-30b-a3b-instruct', chip: 'Apple M4 Max', ramGb: 128, tgTps: 223, observedAt: '2026-08-21' },
]);

const ED25519_SPKI_PREFIX = new Uint8Array([0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00]);

function base64ToBytes(b64) {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function verifyCatalogSignatureAndDigest(
  rawTextOrBytes,
  sigJson,
  releaseJson,
  { publicKeyBase64 = TRUSTED_AUTOTUNE_V4_PUBLIC_KEY_BASE64, expectedKeyId = TRUSTED_AUTOTUNE_SIGNER_KEY_ID } = {},
) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return { ok: false, reason: 'webcrypto_unavailable' };
  const payloadBytes = typeof rawTextOrBytes === 'string'
    ? new TextEncoder().encode(rawTextOrBytes)
    : rawTextOrBytes;
  if (!(payloadBytes instanceof Uint8Array) || payloadBytes.byteLength === 0) {
    return { ok: false, reason: 'empty_payload' };
  }

  const expectedDigest = releaseJson?.feeds?.['autotune-candidates.json']?.sha256;
  if (typeof expectedDigest !== 'string' || !/^[0-9a-f]{64}$/i.test(expectedDigest)) {
    return { ok: false, reason: 'missing_release_digest' };
  }
  const actualDigest = bytesToHex(new Uint8Array(await subtle.digest('SHA-256', payloadBytes)));
  if (actualDigest.toLowerCase() !== expectedDigest.toLowerCase()) {
    return { ok: false, reason: 'digest_mismatch', actualDigest };
  }

  if (!sigJson || typeof sigJson !== 'object' || sigJson.alg !== 'ed25519' || typeof sigJson.signature !== 'string') {
    return { ok: false, reason: 'invalid_signature_envelope' };
  }
  const releaseKeyId = releaseJson?.feeds?.['autotune-candidates.json']?.signer_key_id;
  if (sigJson.key_id !== expectedKeyId || (releaseKeyId && releaseKeyId !== expectedKeyId)) {
    return { ok: false, reason: 'untrusted_signer_key' };
  }

  try {
    const rawPub = base64ToBytes(publicKeyBase64);
    if (rawPub.byteLength !== 32) return { ok: false, reason: 'invalid_public_key' };
    const spki = new Uint8Array(ED25519_SPKI_PREFIX.length + rawPub.length);
    spki.set(ED25519_SPKI_PREFIX);
    spki.set(rawPub, ED25519_SPKI_PREFIX.length);
    const cryptoKey = await subtle.importKey('spki', spki, 'Ed25519', false, ['verify']);
    const sigBytes = base64ToBytes(sigJson.signature);
    const verified = await subtle.verify('Ed25519', cryptoKey, sigBytes, payloadBytes);
    return verified ? { ok: true, sha256: actualDigest } : { ok: false, reason: 'signature_invalid' };
  } catch {
    return { ok: false, reason: 'signature_verify_error' };
  }
}

function isUncensoredRow(key, modelId) {
  return /\b(uncensored|abliterated|venice)\b/i.test(String(key || ''))
    || /\b(uncensored|abliterated)\b/i.test(String(modelId || ''));
}

function normalizeHardwareChip(rawHardware) {
  const s = String(rawHardware || '').trim();
  if (!s) return null;
  const m = s.match(/\bM([1-5])(?:\s+(Pro|Max|Ultra))?\b/i);
  if (!m) return null;
  const suffix = m[2] ? ` ${m[2][0].toUpperCase()}${m[2].slice(1).toLowerCase()}` : '';
  return `Apple M${m[1]}${suffix}`;
}

function extractBenchDecodeTps(row) {
  if (Number.isFinite(row?.bench_tps) && row.bench_tps > 0) return Number(row.bench_tps);
  const notes = `${row?.bench_gate?.provenance?.notes || ''} ${row?.notes || ''}`;
  if (!notes.trim()) return null;
  const rangeMatch = notes.match(/(?:native\s+)?decode\s+(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)\s*tok\/s/i);
  if (rangeMatch) {
    const low = Number(rangeMatch[1]);
    const high = Number(rangeMatch[2]);
    if (Number.isFinite(low) && Number.isFinite(high)) return Math.round(((low + high) / 2) * 10) / 10;
  }
  const singleMatch = notes.match(/(?:decode|bench[^.\n]*|~)\s*(\d+(?:\.\d+)?)\s*tok\/s/i)
    || notes.match(/(\d+(?:\.\d+)?)\s*tok\/s\s+(?:sustained|measured|at\s+\d+K|on\s+one\s+row)/i);
  if (singleMatch) {
    const n = Number(singleMatch[1]);
    if (Number.isFinite(n) && n > 0 && n <= 1000) return n;
  }
  return null;
}

export function parseCatalogSnapshot(candidatesJson, releaseJson = null, { feedSource = 'snapshot' } = {}) {
  if (!candidatesJson || typeof candidatesJson !== 'object' || !candidatesJson.rows || typeof candidatesJson.rows !== 'object') {
    throw new Error('invalid autotune candidates catalog');
  }
  const feedMeta = releaseJson?.feeds?.['autotune-candidates.json'] || {};
  const rows = Object.entries(candidatesJson.rows)
    .filter(([, row]) => row && row.runtime_status === 'recommendable')
    .map(([key, row]) => {
      const benchTps = extractBenchDecodeTps(row);
      const benchChip = row.bench_chip || normalizeHardwareChip(row.bench_gate?.provenance?.hardware);
      const uncensored = isUncensoredRow(key, row.model_id);
      return Object.freeze({
        key,
        name: DISPLAY_NAMES[key] || key,
        modelId: row.model_id,
        modelRevision: row.model_revision,
        modelSha256: row.model_sha256,
        minRamGb: Number(row.min_ram_gb) || 0,
        minBandwidthTier: row.min_bandwidth_tier || 'C',
        provenance: row.provenance_source || row.bench_gate?.provenance?.source || 'catalog',
        benchTps,
        benchChip,
        uncensored,
        buildLabel: uncensored ? 'Uncensored' : 'Stock',
        runtimeStatus: row.runtime_status,
      });
    });

  return Object.freeze({
    releaseId: candidatesJson.version || releaseJson?.release_id || 'unknown',
    generatedAt: candidatesJson.generated_at || releaseJson?.generated_at || '',
    policyVersion: candidatesJson.policy_version || releaseJson?.policy_version || 'autotune-policy-v1',
    candidateCatalogSha256: feedMeta.sha256 || candidatesJson.candidateCatalogSha256 || '',
    source: candidatesJson.source || 'operator_curated_autotune_candidate_catalog',
    feedSource,
    rows: Object.freeze(rows),
  });
}

export const HOST_CATALOG = parseCatalogSnapshot(HOST_CATALOG_FALLBACK, null, { feedSource: 'snapshot' });

async function fetchWithTimeout(fetchImpl, url, accept, timeoutMs) {
  if (typeof fetchImpl !== 'function') return null;
  try {
    return await fetchImpl(url, {
      headers: { Accept: accept },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined,
    });
  } catch {
    return null;
  }
}

async function fetchTextOrNull(fetchImpl, url, timeoutMs) {
  const res = await fetchWithTimeout(fetchImpl, url, 'application/json, text/plain', timeoutMs);
  if (!res?.ok) return null;
  try {
    return await res.text();
  } catch {
    return null;
  }
}

async function fetchJsonOrNull(fetchImpl, url, timeoutMs) {
  const res = await fetchWithTimeout(fetchImpl, url, 'application/json', timeoutMs);
  if (!res?.ok) return null;
  try {
    return await res.json();
  } catch {
    return null;
  }
}

export async function loadLiveHostCatalog({
  fetchImpl = globalThis.fetch,
  timeoutMs = 4500,
  includeNetworkFeeds = true,
} = {}) {
  const [rawCandidates, sigJson, releaseJson, rateCard, routability] = await Promise.all([
    fetchTextOrNull(fetchImpl, LIVE_CATALOG_CANDIDATES_URL, timeoutMs),
    fetchJsonOrNull(fetchImpl, LIVE_CATALOG_SIG_URL, timeoutMs),
    fetchJsonOrNull(fetchImpl, LIVE_CATALOG_RELEASE_URL, timeoutMs),
    includeNetworkFeeds ? fetchJsonOrNull(fetchImpl, LIVE_RATE_CARD_URL, timeoutMs) : Promise.resolve(null),
    includeNetworkFeeds ? fetchJsonOrNull(fetchImpl, LIVE_ROUTABILITY_URL, timeoutMs) : Promise.resolve(null),
  ]);

  let catalog = HOST_CATALOG;
  let catalogSource = 'snapshot';
  if (rawCandidates && sigJson && releaseJson) {
    try {
      const verified = await verifyCatalogSignatureAndDigest(rawCandidates, sigJson, releaseJson);
      if (verified.ok) {
        const parsedCandidates = JSON.parse(rawCandidates);
        catalog = parseCatalogSnapshot(parsedCandidates, releaseJson, { feedSource: 'live' });
        catalogSource = 'live';
      }
    } catch {
      catalog = HOST_CATALOG;
      catalogSource = 'snapshot';
    }
  }

  return {
    catalog,
    rateCard: rateCard && typeof rateCard === 'object' ? rateCard : null,
    routability: routability && typeof routability === 'object' ? routability : null,
    sources: {
      catalog: catalogSource,
      rateCard: rateCard ? 'live' : 'unavailable',
      routability: routability ? 'live' : 'unavailable',
    },
  };
}

export async function fetchLiveHostBundle({ fetchImpl = globalThis.fetch, timeoutMs = 4500 } = {}) {
  const bundle = await fetchJsonOrNull(fetchImpl, '/api/host-compatibility', timeoutMs);
  if (bundle?.catalog?.rows?.length) {
    return {
      catalog: bundle.catalog,
      rateCard: bundle.rateCard || null,
      routability: bundle.routability || null,
      sources: bundle.sources || { catalog: 'live' },
    };
  }
  return {
    catalog: HOST_CATALOG,
    rateCard: null,
    routability: null,
    sources: { catalog: 'snapshot', rateCard: 'unavailable', routability: 'unavailable' },
  };
}

function normalizeChip(chip) {
  if (typeof chip !== 'string') return 'Apple Silicon';
  const compact = chip.replace(/\s+/g, ' ').trim();
  if (!compact) return 'Apple Silicon';
  const match = compact.match(/^apple\s+m([1-5])(?:\s+(pro|max|ultra))?$/i);
  if (!match) return 'Apple Silicon';
  const suffix = match[2] ? ` ${match[2][0].toUpperCase()}${match[2].slice(1).toLowerCase()}` : '';
  return `Apple M${match[1]}${suffix}`;
}

export function deriveBandwidthTier(chip) {
  const value = normalizeChip(chip).toLowerCase();
  const match = value.match(/^apple\s+m[1-5](?:\s+(pro|max|ultra))?$/);
  if (!match) return 'C';
  if (match[1] === 'ultra') return 'S';
  if (match[1] === 'max') return 'A';
  if (match[1] === 'pro') return 'B';
  return 'C';
}

function chipGeneration(chip) {
  const match = normalizeChip(chip).match(/\bM([1-5])\b/i);
  return match ? Number(match[1]) : 0;
}

function speedHintLabel(hint) {
  if (!hint) return null;
  if (hint.source === 'omlx') {
    const prefix = hint.confidence === 'exact' ? 'Observed' : 'Nearby';
    return `${prefix} ~${Math.round(hint.tgTps)} tok/s · oMLX ${Math.round(hint.contextTokens / 1024)}k`;
  }
  if (hint.source === 'catalog_bench') {
    const chipTail = hint.benchmarkChip ? ` · ${hint.benchmarkChip}` : '';
    return `Measured ~${Math.round(hint.tgTps)} tok/s${chipTail}`;
  }
  if (hint.source === 'canirun') {
    return `Estimated ~${Math.round(hint.tgTps)} tok/s · CanIRun`;
  }
  return null;
}

function compareOmlxHints(a, b, hardware) {
  const chip = normalizeChip(hardware.chip);
  const exactA = normalizeChip(a.chip) === chip ? 1 : 0;
  const exactB = normalizeChip(b.chip) === chip ? 1 : 0;
  if (exactB !== exactA) return exactB - exactA;
  const tierDeltaA = TIER_ORDER[deriveBandwidthTier(chip)] - TIER_ORDER[deriveBandwidthTier(a.chip)];
  const tierDeltaB = TIER_ORDER[deriveBandwidthTier(chip)] - TIER_ORDER[deriveBandwidthTier(b.chip)];
  if (tierDeltaA !== tierDeltaB) return tierDeltaA - tierDeltaB;
  const genDeltaA = Math.abs(chipGeneration(chip) - chipGeneration(a.chip));
  const genDeltaB = Math.abs(chipGeneration(chip) - chipGeneration(b.chip));
  if (genDeltaA !== genDeltaB) return genDeltaA - genDeltaB;
  return Math.abs(hardware.ramGb - a.ramGb) - Math.abs(hardware.ramGb - b.ramGb);
}

function findOmlxSpeedHint(row, hardware) {
  const hardwareTier = deriveBandwidthTier(hardware.chip);
  const candidates = OMLX_SPEED_HINTS
    .filter((hint) => hint.rowKey === row.key)
    .filter((hint) => hint.ramGb <= hardware.ramGb)
    .filter((hint) => TIER_ORDER[deriveBandwidthTier(hint.chip)] <= TIER_ORDER[hardwareTier])
    .sort((a, b) => compareOmlxHints(a, b, hardware));
  const hint = candidates[0];
  if (!hint) return null;
  const exact = normalizeChip(hint.chip) === normalizeChip(hardware.chip);
  return {
    source: 'omlx',
    confidence: exact ? 'exact' : 'nearby',
    usedForAdmission: false,
    tgTps: hint.tgTps,
    ppTps: hint.ppTps,
    contextTokens: hint.contextTokens,
    benchmarkChip: hint.chip,
    benchmarkRamGb: hint.ramGb,
    modelName: hint.modelName,
    observedAt: hint.observedAt,
    sourceUrl: hint.sourceUrl,
  };
}

function findCatalogBenchHint(row, hardwareChip) {
  if (!Number.isFinite(row.benchTps) || row.benchTps <= 0) return null;
  if (!row.benchChip || normalizeChip(row.benchChip) !== normalizeChip(hardwareChip)) return null;
  return {
    source: 'catalog_bench',
    confidence: 'measured',
    usedForAdmission: false,
    tgTps: row.benchTps,
    benchmarkChip: row.benchChip,
  };
}

function findCanIRunSpeedHint(row, hardware) {
  const mapping = CANIRUN_ADVISORY_MAP[row.key];
  if (!mapping) return null;
  const hardwareTier = deriveBandwidthTier(hardware.chip);
  const candidates = CANIRUN_SPEED_HINTS
    .filter((hint) => hint.rowKey === row.key)
    .filter((hint) => hint.ramGb <= hardware.ramGb)
    .filter((hint) => TIER_ORDER[deriveBandwidthTier(hint.chip)] <= TIER_ORDER[hardwareTier])
    .sort((a, b) => compareOmlxHints(a, b, hardware));
  const hint = candidates[0];
  if (!hint) return null;
  return {
    source: 'canirun',
    confidence: 'estimated',
    usedForAdmission: false,
    tgTps: hint.tgTps,
    benchmarkChip: hint.chip,
    benchmarkRamGb: hint.ramGb,
    modelId: row.modelId,
    modelSha256: row.modelSha256,
    modelName: row.name,
    quantization: mapping.quantization,
    observedAt: hint.observedAt,
    sourceUrl: 'https://canirun.ai/',
  };
}

export function resolveRateUsd(rowKey, rateCard) {
  const rows = rateCard?.rows;
  if (!rows || typeof rows !== 'object') return null;
  const alias = RATE_CARD_KEY_ALIASES[rowKey];
  const raw = rows[rowKey] || (alias ? rows[alias] : null);
  if (!raw || typeof raw !== 'object') return null;
  const usdPerMillionCredits = Number(rateCard.usd_per_million_credits);
  if (!Number.isFinite(usdPerMillionCredits) || usdPerMillionCredits <= 0) return null;
  const promptCredits = Number(raw.prompt_rate_per_mtok);
  const completionCredits = Number(raw.completion_rate_per_mtok);
  if (!Number.isFinite(promptCredits) || !Number.isFinite(completionCredits)) return null;
  return {
    prompt: (promptCredits / 1_000_000) * usdPerMillionCredits,
    completion: (completionCredits / 1_000_000) * usdPerMillionCredits,
  };
}

function resolveSupply(row, routability) {
  const models = Array.isArray(routability?.models) ? routability.models : null;
  if (!models) return null;
  const targetId = String(row.modelId || '').toLowerCase();
  const targetKey = String(row.key || '').toLowerCase();
  const match = models.find((m) => {
    const id = String(m?.model_id || m?.id || '').toLowerCase();
    return id && (id === targetId || id === targetKey);
  });
  if (!match) {
    return { activeMacs: 0, providerCount: 0, slotsFree: 0, slotsTotal: 0, state: 'unserved', needsSupply: true };
  }
  const activeMacs = Number(match.routable_provider_count ?? match.serving_capable_provider_count ?? 0) || 0;
  return {
    activeMacs,
    providerCount: Number(match.provider_count ?? activeMacs) || 0,
    slotsFree: Number(match.slots_free ?? 0) || 0,
    slotsTotal: Number(match.slots_total ?? 0) || 0,
    state: String(match.state || 'unknown'),
    needsSupply: activeMacs === 0,
  };
}

function gradeFor(headroomGb, tierFits) {
  if (!tierFits) return { grade: 'T', fit: 'future', label: 'Needs higher tier' };
  if (headroomGb >= 16) return { grade: 'S', fit: 'great', label: 'Fits with headroom' };
  if (headroomGb >= 8) return { grade: 'A', fit: 'good', label: 'Fits catalog' };
  if (headroomGb >= 0) return { grade: 'B', fit: 'tight', label: 'Tight fit' };
  return { grade: 'F', fit: 'future', label: 'Needs more RAM' };
}

// Newer model families rank first among rows of similar size.
const FAMILY_RECENCY = Object.freeze([
  [/glm-5\.3/, 6], [/deepseek-v4/, 6], [/qwen3\.8/, 5], [/qwen3\.6/, 4], [/gemma-4/, 3], [/qwen3\.5/, 2],
]);

function familyRecency(key) {
  const hit = FAMILY_RECENCY.find(([pattern]) => pattern.test(key));
  return hit ? hit[1] : 0;
}

// Best pick is the strongest model that fits: larger catalog rows first,
// then newer families, then headroom. Rows that do not fit sort last.
function rowScore(row, verdict) {
  if (verdict.fit === 'future') return 0;
  const fitBonus = { great: 20, good: 10, tight: 0 }[verdict.fit] ?? 0;
  const measured = row.provenance === 'measured_single_host' ? 5 : 0;
  return 1000 + row.minRamGb * 4 + familyRecency(row.key) * 10 + fitBonus + measured;
}

export function evaluateHostCompatibility(input = {}, options = {}) {
  const chip = normalizeChip(input.chip);
  const ramGb = Number(input.ramGb);
  if (!Number.isFinite(ramGb) || ramGb < 4 || ramGb > 512) {
    const err = new Error('ramGb must be a number from 4 to 512');
    err.statusCode = 400;
    err.code = 'invalid_ram_gb';
    throw err;
  }

  const catalog = options?.catalog?.rows?.length ? options.catalog : HOST_CATALOG;
  const rateCard = options?.rateCard || null;
  const routability = options?.routability || null;

  const roundedRamGb = Math.round(ramGb);
  const bandwidthTier = deriveBandwidthTier(chip);
  const usableRamGb = Math.max(0, roundedRamGb - SAFETY_MARGIN_GB);

  const rows = catalog.rows.map((row) => {
    const headroomGb = usableRamGb - row.minRamGb;
    const tierFits = TIER_ORDER[bandwidthTier] >= TIER_ORDER[row.minBandwidthTier];
    const verdict = gradeFor(headroomGb, tierFits);
    const advisorySpeed = findOmlxSpeedHint(row, { chip, ramGb: roundedRamGb })
      || findCatalogBenchHint(row, chip);
    const rateUsd = resolveRateUsd(row.key, rateCard);
    const supply = resolveSupply(row, routability);
    return {
      ...row,
      uncensored: Boolean(row.uncensored ?? isUncensoredRow(row.key, row.modelId)),
      buildLabel: row.buildLabel || (isUncensoredRow(row.key, row.modelId) ? 'Uncensored' : 'Stock'),
      grade: verdict.grade,
      fit: verdict.fit,
      label: verdict.label,
      headroomGb,
      tierFits,
      eligiblePreview: verdict.fit !== 'future',
      advisorySpeed,
      speedLabel: speedHintLabel(advisorySpeed),
      rateUsd,
      supply,
      score: rowScore(row, verdict),
    };
  }).sort((a, b) => {
    if (b.eligiblePreview !== a.eligiblePreview) return Number(b.eligiblePreview) - Number(a.eligiblePreview);
    return b.score - a.score || a.name.localeCompare(b.name);
  });
  const compatibleRows = rows.filter((row) => row.eligiblePreview);
  const maxCatalogMinRamGb = catalog.rows.reduce((max, row) => Math.max(max, row.minRamGb), 0);
  let catalogCeiling = {
    state: 'within_current_preview',
    message: 'Preview reflects the current Malibu catalog and live network demand.',
    maxCatalogMinRamGb,
  };
  if (usableRamGb > maxCatalogMinRamGb + 24 && compatibleRows.length === rows.length) {
    catalogCeiling = {
      state: 'above_current_preview',
      message: 'This Mac fits every current catalog model.',
      maxCatalogMinRamGb,
    };
  } else if (usableRamGb > maxCatalogMinRamGb + 24) {
    catalogCeiling = {
      state: 'high_memory_tier_limited',
      message: 'This Mac has memory for larger catalog rows, though S/A/B-tier models require Pro, Max, or Ultra silicon.',
      maxCatalogMinRamGb,
    };
  }

  return {
    catalog: {
      releaseId: catalog.releaseId,
      generatedAt: catalog.generatedAt,
      policyVersion: catalog.policyVersion,
      candidateCatalogSha256: catalog.candidateCatalogSha256 || '',
      source: catalog.source,
      feedSource: catalog.feedSource || 'snapshot',
    },
    hardware: {
      chip,
      ramGb: roundedRamGb,
      usableRamGb,
      bandwidthTier,
      safetyMarginGb: SAFETY_MARGIN_GB,
      meetsHostMinimumRam: roundedRamGb >= 32,
    },
    compatibleCount: compatibleRows.length,
    catalogCeiling,
    rows,
  };
}

export async function enrichCompatibilityWithCanIRunSpeeds(result) {
  return {
    ...result,
    rows: result.rows.map((row) => {
      const advisorySpeed = row.advisorySpeed
        || (row.eligiblePreview ? findCanIRunSpeedHint(row, result.hardware) : null)
        || findCatalogBenchHint(row, result.hardware.chip);
      return {
        ...row,
        advisorySpeed,
        speedLabel: speedHintLabel(advisorySpeed),
      };
    }),
  };
}
