// Shared model data and renderers for the homepage model ledger, the /models
// directory and the developer playground. Pure ESM: the Vite build imports it
// to prerender HTML from the live feeds, and the browser imports it to refresh
// the same markup from /v1/stats/routability and /v1/stats/router.json.
//
// "Live" comes only from the routability and router feeds. The rate card says
// what a model would cost; it never says a model is being served.

import { modelDisplayName } from '../j/network-routability.mjs';
import { normalizeRouterModels } from './network-router.mjs';
import { buildDemandRankMap as buildDemandRankMapBase, minPositiveRank } from './demand-rank.mjs';
import { resolvePriceComparison } from './pricing-benchmarks.mjs';
import { formatDiscountBpsPct } from './plans-data.mjs';
import {
  isMediaModelEntry,
  compareModelsByDemand,
  compareModelsUncensoredFirst,
  extractLiveCapabilities,
  formatContextWindow,
  formatMediaUsd,
  formatReasoningEffortsLabel,
  homeRecognizableRank,
  indexLiveModels,
  lookupLiveModel,
  mediaModelKind,
  normalizeReasoningEfforts,
  positiveIntOrNull,
} from '../console/catalog-helpers.mjs';
import { freeModelBadgeLabel, parseFreeAccess } from '../console/free-access-helpers.mjs';

export { compareModelsByDemand, compareModelsUncensoredFirst };

export const API_BASE_URL = 'https://api.malibu.tech/v1';
export const FREE_TIER_TOKENS_PER_DAY = 1000000;

// Unified-memory sizes Apple has shipped on Apple Silicon Macs.
const MAC_RAM_TIERS_GB = [8, 16, 18, 24, 32, 36, 48, 64, 96, 128, 192, 256, 512];
// Autotune keeps this much memory free for macOS on top of a row's floor
// (j/host-compatibility.mjs uses the same margin).
const PLANNER_MARGIN_GB = 4;

// Catalog facts for Apple Silicon models with verified Hugging Face provenance.
// Serve IDs, RAM floors and revisions come from the signed autotune catalog
// published-2026-11-30-glm53-sampled-uncapped-v299.
export const MODEL_CATALOG = Object.freeze([
  {
    slug: 'glm-5.3-flash-uncensored',
    legacySlugs: ['zai-org/glm-5.3-flash-uncensored', 'z-ai/glm-5.3-flash-uncensored'],
    name: 'GLM 5.3 Flash Uncensored',
    kind: 'uncensored',
    serveIds: ['Solstice-AI/GLM-5.3-Flash-UNCENSORED-mlx-oQ4e-DFlash2'],
    minRamGb: 243,
    capabilities: ['reasoning', 'tools'],
    summary: 'GLM 5.3 Flash with its refusal behaviour removed. Reasoning and tool calls.',
    provenance: {
      weights: 'dealignai/GLM-5.3-Flash-UNCENSORED-FP8',
      weightsNote: 'Uncensored (abliterated) weights published by dealignai',
      mlx: 'Solstice-AI/GLM-5.3-Flash-UNCENSORED-mlx-oQ4e-DFlash2',
      mlxNote: 'MLX oQ4e conversion by Solstice-AI',
      revision: 'bff40d24efb689d33e094083ce4a5d6835601730',
      base: 'zai-org/GLM-5.3-Flash',
      license: 'MIT',
    },
  },
  {
    slug: 'deepseek-v4-flash-abliterated',
    legacySlugs: ['deepseek/deepseek-v4-flash-abliterated'],
    name: 'DeepSeek V4 Flash Uncensored',
    kind: 'uncensored',
    serveIds: ['aug11/DeepSeek-V4-Flash-0731-MXFP4-MLX-abliterated'],
    minRamGb: 195,
    capabilities: ['reasoning', 'tools'],
    summary: 'DeepSeek V4 Flash abliterated open weights for coding, security analysis, and reasoning.',
    provenance: {
      mlx: 'aug11/DeepSeek-V4-Flash-0731-MXFP4-MLX-abliterated',
      mlxNote: 'MLX MXFP4 abliterated build in signed catalog',
      base: 'deepseek-ai/DeepSeek-V4-Flash',
    },
  },
  {
    slug: 'minimax-m3.1-flash-abliterated',
    legacySlugs: ['minimaxai/minimax-m3.1-flash-abliterated'],
    name: 'MiniMax M3.1 Flash Uncensored',
    kind: 'uncensored',
    serveIds: ['aug11/MiniMax-M3.1-Flash-oQ3e-mtp-abliterated'],
    minRamGb: 230,
    capabilities: ['reasoning', 'tools'],
    summary: 'MiniMax M3.1 Flash abliterated build with refusal vectors removed.',
    provenance: {
      mlx: 'aug11/MiniMax-M3.1-Flash-oQ3e-mtp-abliterated',
      mlxNote: 'MLX oQ3e MTP abliterated build in signed catalog',
      base: 'MiniMaxAI/MiniMax-M3.1-Flash',
    },
  },
  {
    slug: 'glm-5.3-flash',
    legacySlugs: ['zai-org/glm-5.3-flash', 'z-ai/glm-5.3-flash'],
    name: 'GLM 5.3 Flash',
    kind: 'stock',
    serveIds: ['Jundot/GLM-5.3-Flash-oQ4e-mtp'],
    minRamGb: 234,
    capabilities: ['reasoning', 'tools'],
    summary: 'Z.ai GLM 5.3 Flash as released. Agentic coding, reasoning and tool calls.',
    provenance: {
      weights: 'zai-org/GLM-5.3-Flash',
      weightsNote: 'Original weights from Z.ai',
      mlx: 'Jundot/GLM-5.3-Flash-oQ4e-mtp',
      mlxNote: 'MLX oQ4e conversion with MTP heads by Jundot',
      revision: '36defc5042d92a992a7948e83d6f110b8df69329',
      base: 'zai-org/GLM-5.3-Flash',
      license: 'MIT',
    },
  },
  {
    slug: 'inkling-2-mini-uncensored',
    legacySlugs: ['openuncensored/inkling-2-mini-uncensored'],
    name: 'Inkling 2 Mini Uncensored',
    kind: 'uncensored',
    serveIds: ['aug11/Inkling-2-Mini-oQ4e-mtp-uncensored'],
    minRamGb: 28,
    capabilities: ['reasoning', 'tools'],
    summary: 'Thinking Machines Inkling 2 Mini with refusal vectors removed (abliterated). 26.4B total, 3.4B active MoE.',
    provenance: {
      mlx: 'aug11/Inkling-2-Mini-oQ4e-mtp-uncensored',
      mlxNote: 'MLX oQ4e MTP uncensored conversion in signed catalog',
      base: 'thinkingmachines/Inkling-2-Mini',
      license: 'Apache-2.0, plus the Thinking Machines Model Acceptable Use Policy',
    },
  },
  {
    slug: 'inkling-2-mini',
    legacySlugs: ['thinkingmachines/inkling-2-mini', 'inkling-2-mini-oq4e-mtp'],
    name: 'Inkling 2 Mini',
    kind: 'stock',
    serveIds: ['mlx-community/Inkling-2-Mini-oQ4e-mtp'],
    minRamGb: 28,
    capabilities: ['reasoning', 'tools'],
    summary: 'Thinking Machines Inkling 2 Mini as released. 26.4B total, 3.4B active MoE; text only on Malibu.',
    provenance: {
      weights: 'thinkingmachines/Inkling-2-Mini',
      weightsNote: 'Original weights from Thinking Machines',
      mlx: 'mlx-community/Inkling-2-Mini-oQ4e-mtp',
      mlxNote: 'MLX oQ4e conversion by mlx-community',
      revision: '3eea042751cd296b7266628a8342c1749242e1fe',
      base: 'thinkingmachines/Inkling-2-Mini',
      license: 'Apache-2.0, plus the Thinking Machines Model Acceptable Use Policy',
    },
  },
  {
    slug: 'qwen3-8b',
    legacySlugs: [],
    name: 'Qwen3 8B',
    kind: 'stock',
    serveIds: ['mlx-community/Qwen3-8B-4bit'],
    minRamGb: 12,
    capabilities: ['tools'],
    summary: 'Alibaba Qwen3 8B as released. Small and quick; tool calls.',
    provenance: {
      weights: 'Qwen/Qwen3-8B',
      weightsNote: 'Original weights from the Qwen team',
      mlx: 'mlx-community/Qwen3-8B-4bit',
      mlxNote: 'MLX 4-bit conversion by mlx-community',
      revision: '545dc4251c05440727734bcd94334791f6ab0192',
      base: 'Qwen/Qwen3-8B',
      license: 'Apache-2.0',
    },
  },
  {
    slug: 'llama-3.2-3b-instruct',
    legacySlugs: ['meta-llama/llama-3.2-3b-instruct'],
    name: 'Llama 3.2 3B Instruct',
    kind: 'stock',
    serveIds: ['mlx-community/Llama-3.2-3B-Instruct-4bit'],
    minRamGb: 4,
    capabilities: [],
    summary: 'Meta Llama 3.2 3B Instruct as released. Fits an 8 GB Mac.',
    provenance: {
      weights: 'meta-llama/Llama-3.2-3B-Instruct',
      weightsNote: 'Original weights from Meta',
      mlx: 'mlx-community/Llama-3.2-3B-Instruct-4bit',
      mlxNote: 'MLX 4-bit conversion by mlx-community',
      revision: '7f0dc925e0d0afb0322d96f9255cfddf2ba5636e',
      base: 'meta-llama/Llama-3.2-3B-Instruct',
      license: 'Llama 3.2 Community License',
    },
  },
]);

// Image and video models served through POST /v1/images/* and
// POST /v1/videos. Sizes, durations, start-frame support and prices come
// from GET /v1/models at runtime; this list only names them.
export const MEDIA_MODEL_CATALOG = Object.freeze([
  { id: 'gpt-image-2', name: 'GPT Image 2', modality: 'image', summary: 'Image generation from a text prompt.' },
  { id: 'gpt-image-2-edit', name: 'GPT Image 2 Edit', modality: 'image', summary: 'Edits an uploaded image from a text prompt.' },
  { id: 'kling-3', name: 'Kling 3', modality: 'video', summary: 'Video generation from a text prompt.' },
  { id: 'kling-4.5-preview', name: 'Kling 4.5 Preview', modality: 'video', summary: 'Video generation from a text prompt with native audio (3 to 45 seconds).' },
  { id: 'wan-3', name: 'Wan 3', modality: 'video', summary: 'Video generation from a text prompt.' },
  { id: 'seedance-2.5', name: 'Seedance 2.5', modality: 'video', summary: 'Video generation from a text prompt.' },
  { id: 'seedance-2.0', name: 'Seedance 2.0', modality: 'video', summary: 'Video generation from a text prompt.' },
  { id: 'seedance-2.0-fast', name: 'Seedance 2.0 Fast', modality: 'video', summary: 'Video generation from a text prompt.' },
  { id: 'minimax-h3', name: 'MiniMax H3', modality: 'video', summary: 'Video generation from a text prompt.' },
  { id: 'wan-3-prime', name: 'Wan 3 Prime', modality: 'video', summary: 'Video generation from a text prompt.' },
  { id: 'seedance-2.5-flash', name: 'Seedance 2.5 Flash', modality: 'video', summary: 'Video generation from a text prompt.' },
  { id: 'veo-3.1-fast', name: 'Veo 3.1 Fast', modality: 'video', summary: 'Video generation from a text prompt.' },
  { id: 'gemini-omni-flash-1.1', name: 'Gemini Omni Flash 1.1', modality: 'video', summary: 'Video generation from a text prompt.' },
  { id: 'happyhorse-1.1', name: 'HappyHorse 1.1', modality: 'video', summary: 'Video generation from a text prompt.' },
  { id: 'ltx-2.5-pro', name: 'LTX 2.5 Pro', modality: 'video', summary: 'Video generation from a text prompt.' },
  { id: 'happywan-prime', name: 'HappyWan Prime', modality: 'video', summary: 'Video generation from a text prompt.' },
]);

const BY_SERVE_ID = new Map();
for (const entry of MODEL_CATALOG) {
  BY_SERVE_ID.set(entry.slug.toLowerCase(), entry);
  for (const id of (entry.legacySlugs || [])) BY_SERVE_ID.set(id.toLowerCase(), entry);
  for (const id of entry.serveIds) BY_SERVE_ID.set(id.toLowerCase(), entry);
}

export function catalogEntryFor(modelId) {
  if (typeof modelId !== 'string') return null;
  return BY_SERVE_ID.get(modelId.trim().toLowerCase()) || null;
}

export function smallestMacForRam(minRamGb) {
  if (minRamGb === null || minRamGb === undefined || minRamGb === '') return null;
  const n = Number(minRamGb);
  if (!Number.isFinite(n)) return null;
  const need = n + PLANNER_MARGIN_GB;
  return MAC_RAM_TIERS_GB.find((gb) => gb >= need) || null;
}

export function macFitLabel(minRamGb) {
  const gb = smallestMacForRam(minRamGb);
  return gb ? `Runs on Macs with ${gb} GB+ memory` : 'Needs more memory than any single Mac';
}

function usdPerMtok(credits, usdPerMillionCredits) {
  const n = Number(credits);
  const rate = Number(usdPerMillionCredits ?? 1);
  if (!Number.isFinite(n) || !Number.isFinite(rate)) return null;
  return (n * rate) / 1_000_000;
}

// fmtMemberUsd formats a top member tier price, rounded up so it never shows
// below what the member pays: cents from $10, 3 decimals from $1, else 3
// significant digits. It never shows above the pay-as-you-go price either.
function fmtMemberUsd(value, paygValue = null) {
  if (value === null || !Number.isFinite(value) || value <= 0) return fmtUsd(value);
  let shown;
  if (value >= 10) shown = Math.ceil(value * 100 - 1e-9) / 100;
  else if (value >= 1) shown = Math.ceil(value * 1000 - 1e-9) / 1000;
  else {
    const factor = 10 ** (2 - Math.floor(Math.log10(value)));
    shown = Number((Math.ceil(value * factor - 1e-9) / factor).toPrecision(3));
  }
  if (Number.isFinite(paygValue) && paygValue > 0 && shown >= paygValue) {
    // Cap at the pay-as-you-go display, unless that display rounds below the
    // member charge (possible only with a tiny discount).
    const cap = fmtUsd(paygValue);
    if (Number(cap.slice(1)) >= value) return cap;
    // Otherwise add digits, rounding up, until the price fits between the
    // member charge and the pay-as-you-go price.
    for (let digits = 4; digits <= 8; digits += 1) {
      const step = 10 ** (digits - 1 - Math.floor(Math.log10(value)));
      const finer = Math.ceil(value * step - 1e-9) / step;
      if (finer <= paygValue) return `$${Number(finer.toPrecision(digits))}`;
    }
  }
  if (shown >= 10) return `$${shown.toFixed(2)}`;
  if (shown >= 1) return `$${Number.isInteger(Math.round(shown * 1000) / 10) ? shown.toFixed(2) : shown.toFixed(3)}`;
  return fmtUsd(shown);
}

function fmtUsd(value) {
  if (value === null) return null;
  if (value >= 0.01) {
    const fixed2 = value.toFixed(2);
    const exact = Number(value.toPrecision(4)).toString();
    return '$' + (exact.length > fixed2.length ? exact : fixed2);
  }
  return '$' + Number(value.toPrecision(3)).toString();
}

const OFFICIAL_PHASE_A_ROUTER_RATES = Object.freeze({
  'deepseek-v4.1-flash-uncensored': {
    prompt_rate_per_mtok: 150000,
    completion_rate_per_mtok: 550000,
    prompt_cache_hit_rate_per_mtok: 30000,
  },
  'deepseek-v4.1-flash-1214-uncensored-tee': {
    prompt_rate_per_mtok: 580000,
    completion_rate_per_mtok: 1790000,
    prompt_cache_hit_rate_per_mtok: 82000,
  },
  'kimi-k3.1-pro-uncensored': {
    prompt_rate_per_mtok: 1690000,
    completion_rate_per_mtok: 3390000,
    prompt_cache_hit_rate_per_mtok: 190000,
  },
  'glm-5.3-uncensored': {
    prompt_rate_per_mtok: 1250000,
    completion_rate_per_mtok: 3150000,
    prompt_cache_hit_rate_per_mtok: 190000,
  },
  'qwen-4-35b-uncensored': {
    prompt_rate_per_mtok: 120000,
    completion_rate_per_mtok: 720000,
    prompt_cache_hit_rate_per_mtok: 30000,
  },
});

const KNOWN_LEGACY_VENDOR_PREFIXES = new Set([
  'anthropic',
  'openai',
  'google',
  'deepseek',
  'z-ai',
  'zai-org',
  'moonshotai',
  'qwen',
  'meta-llama',
  'minimaxai',
  'thinkingmachines',
  'openuncensored',
  'cognitivecomputations',
  'liquidai',
  'radixark',
  'ricursiveai',
  'hygaard',
  'prism-ml',
  'tencent',
]);

const ROUTER_CANONICAL_ALIASES = Object.freeze({
  'deepseek/deepseek-v4.1-flash-1214-uncensored': { canonicalSlug: 'deepseek-v4.1-flash-1214-uncensored', name: 'DeepSeek V4.1 Flash 1214 Uncensored' },
  'deepseek-v4.1-flash-1214-uncensored': { canonicalSlug: 'deepseek-v4.1-flash-1214-uncensored', name: 'DeepSeek V4.1 Flash 1214 Uncensored' },
  'deepseek-v4-1-flash-1214-uncensored': { canonicalSlug: 'deepseek-v4.1-flash-1214-uncensored', name: 'DeepSeek V4.1 Flash 1214 Uncensored' },
  'deepseek/deepseek-v4.1-flash-uncensored': { canonicalSlug: 'deepseek-v4.1-flash-uncensored', name: 'DeepSeek V4.1 Flash Uncensored' },
  'deepseek-v4.1-flash-uncensored': { canonicalSlug: 'deepseek-v4.1-flash-uncensored', name: 'DeepSeek V4.1 Flash Uncensored' },
  'deepseek-v4.1-flash-1017-uncensored': { canonicalSlug: 'deepseek-v4.1-flash-uncensored', name: 'DeepSeek V4.1 Flash Uncensored' },
  'deepseek-v4-1-flash-uncensored': { canonicalSlug: 'deepseek-v4.1-flash-uncensored', name: 'DeepSeek V4.1 Flash Uncensored' },
  'deepseek-v4-1-flash-1017-uncensored': { canonicalSlug: 'deepseek-v4.1-flash-uncensored', name: 'DeepSeek V4.1 Flash Uncensored' },
  'deepseek-v4.1-flash-abliterated': { canonicalSlug: 'deepseek-v4.1-flash-uncensored', name: 'DeepSeek V4.1 Flash Uncensored' },
  'deepseek/deepseek-v4.1-flash-1214-uncensored-tee': { canonicalSlug: 'deepseek-v4.1-flash-1214-uncensored-tee', name: 'DeepSeek V4.1 Flash 1214 Uncensored TEE' },
  // Retired ids of the TEE SKU (before the 1214 rename): stored activity rows and saved links still resolve.
  'deepseek/deepseek-v4.1-flash-uncensored-tee': { canonicalSlug: 'deepseek-v4.1-flash-1214-uncensored-tee', name: 'DeepSeek V4.1 Flash 1214 Uncensored TEE' },
  'deepseek-v4.1-flash-uncensored-tee': { canonicalSlug: 'deepseek-v4.1-flash-1214-uncensored-tee', name: 'DeepSeek V4.1 Flash 1214 Uncensored TEE' },
  'deepseek-v4.1-flash-1214-uncensored-tee': { canonicalSlug: 'deepseek-v4.1-flash-1214-uncensored-tee', name: 'DeepSeek V4.1 Flash 1214 Uncensored TEE' },
  'deepseek/deepseek-v4.1-flash': { canonicalSlug: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' },
  'deepseek-v4.1-flash': { canonicalSlug: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' },
  'deepseek-v4-1-flash': { canonicalSlug: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' },
  'deepseek/deepseek-v4.1-flash-1214': { canonicalSlug: 'deepseek-v4.1-flash-1214', name: 'DeepSeek V4.1 Flash 1214' },
  'deepseek-v4.1-flash-1214': { canonicalSlug: 'deepseek-v4.1-flash-1214', name: 'DeepSeek V4.1 Flash 1214' },
  'deepseek-v4-1-flash-1214': { canonicalSlug: 'deepseek-v4.1-flash-1214', name: 'DeepSeek V4.1 Flash 1214' },
  'deepseek/deepseek-v4-pro': { canonicalSlug: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro' },
  'deepseek-v4-pro': { canonicalSlug: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro' },
  'deepseek/deepseek-v4-pro-0813': { canonicalSlug: 'deepseek-v4-pro-0813', name: 'DeepSeek V4 Pro 0813' },
  'deepseek-v4-pro-0813': { canonicalSlug: 'deepseek-v4-pro-0813', name: 'DeepSeek V4 Pro 0813' },
  'deepseek/deepseek-v4-flash': { canonicalSlug: 'deepseek-v4-flash', name: 'DeepSeek V4 Flash' },
  'deepseek-ai/deepseek-v4-flash-0731': { canonicalSlug: 'deepseek-v4-flash', name: 'DeepSeek V4 Flash' },
  'tensorfold/deepseek-v4-flash-0731-mxfp4-mlx': { canonicalSlug: 'deepseek-v4-flash', name: 'DeepSeek V4 Flash' },
  'deepseek/deepseek-v4-flash-abliterated': { canonicalSlug: 'deepseek-v4-flash-abliterated', name: 'DeepSeek V4 Flash Uncensored' },
  'aug11/deepseek-v4-flash-0731-mxfp4-mlx-abliterated': { canonicalSlug: 'deepseek-v4-flash-abliterated', name: 'DeepSeek V4 Flash Uncensored' },
  'zai-org/glm-5.3-uncensored': { canonicalSlug: 'glm-5.3-uncensored', name: 'GLM 5.3 Uncensored' },
  'glm-5.3-uncensored': { canonicalSlug: 'glm-5.3-uncensored', name: 'GLM 5.3 Uncensored' },
  'glm-5.3-abliterated': { canonicalSlug: 'glm-5.3-uncensored', name: 'GLM 5.3 Uncensored' },
  'zai-org/glm-5.3-flash-uncensored': { canonicalSlug: 'glm-5.3-flash-uncensored', name: 'GLM 5.3 Flash Uncensored' },
  'z-ai/glm-5.3-flash-uncensored': { canonicalSlug: 'glm-5.3-flash-uncensored', name: 'GLM 5.3 Flash Uncensored' },
  'solstice-ai/glm-5.3-flash-uncensored-mlx-oq4e-dflash2': { canonicalSlug: 'glm-5.3-flash-uncensored', name: 'GLM 5.3 Flash Uncensored' },
  'glm-5-3-flash-uncensored': { canonicalSlug: 'glm-5.3-flash-uncensored', name: 'GLM 5.3 Flash Uncensored' },
  'zai-org/glm-5.3-flash': { canonicalSlug: 'glm-5.3-flash', name: 'GLM 5.3 Flash' },
  'z-ai/glm-5.3-flash': { canonicalSlug: 'glm-5.3-flash', name: 'GLM 5.3 Flash' },
  'jundot/glm-5.3-flash-oq4e-mtp': { canonicalSlug: 'glm-5.3-flash', name: 'GLM 5.3 Flash' },
  'z-ai/glm-5.3': { canonicalSlug: 'glm-5.3', name: 'GLM 5.3' },
  'glm-5.3': { canonicalSlug: 'glm-5.3', name: 'GLM 5.3' },
  'z-ai/glm-5.2': { canonicalSlug: 'glm-5.2', name: 'GLM 5.2' },
  'zai-org-glm-5-2': { canonicalSlug: 'glm-5.2', name: 'GLM 5.2' },
  'glm-5-2': { canonicalSlug: 'glm-5.2', name: 'GLM 5.2' },
  'glm-5.2': { canonicalSlug: 'glm-5.2', name: 'GLM 5.2' },
  'z-ai/glm-4.5-air': { canonicalSlug: 'glm-4.5-air', name: 'GLM 4.5 Air' },
  'moonshotai/kimi-k3.1-pro-uncensored': { canonicalSlug: 'kimi-k3.1-pro-uncensored', name: 'Kimi K3.1 Pro Uncensored' },
  'kimi-k3.1-pro-uncensored': { canonicalSlug: 'kimi-k3.1-pro-uncensored', name: 'Kimi K3.1 Pro Uncensored' },
  'kimi-k3.1-pro-abliterated': { canonicalSlug: 'kimi-k3.1-pro-uncensored', name: 'Kimi K3.1 Pro Uncensored' },
  'moonshotai/kimi-k3.1-pro-highspeed': { canonicalSlug: 'kimi-k3.1-pro-highspeed', name: 'Kimi K3.1 Pro Highspeed' },
  'kimi-k3.1-pro-highspeed': { canonicalSlug: 'kimi-k3.1-pro-highspeed', name: 'Kimi K3.1 Pro Highspeed' },
  'kimi-k3-1-pro-highspeed': { canonicalSlug: 'kimi-k3.1-pro-highspeed', name: 'Kimi K3.1 Pro Highspeed' },
  'moonshotai/kimi-k3.1-pro': { canonicalSlug: 'kimi-k3.1-pro', name: 'Kimi K3.1 Pro' },
  'kimi-k3.1-pro': { canonicalSlug: 'kimi-k3.1-pro', name: 'Kimi K3.1 Pro' },
  'kimi-k3-1-pro': { canonicalSlug: 'kimi-k3.1-pro', name: 'Kimi K3.1 Pro' },
  'moonshotai/kimi-k3': { canonicalSlug: 'kimi-k3', name: 'Kimi K3' },
  'kimi-k3': { canonicalSlug: 'kimi-k3', name: 'Kimi K3' },
  'xiaomi/mimo-v2.6-pro': { canonicalSlug: 'mimo-v2.6-pro', name: 'MiMo V2.6 Pro' },
  'mimo-v2.6-pro': { canonicalSlug: 'mimo-v2.6-pro', name: 'MiMo V2.6 Pro' },
  'mimo-v2-6-pro': { canonicalSlug: 'mimo-v2.6-pro', name: 'MiMo V2.6 Pro' },
  'qwen/qwen-4-35b-a3b-uncensored': { canonicalSlug: 'qwen-4-35b-uncensored', name: 'Qwen 4 35B Uncensored' },
  'qwen-4-35b-a3b-uncensored': { canonicalSlug: 'qwen-4-35b-uncensored', name: 'Qwen 4 35B Uncensored' },
  'qwen-4-35b-a3b-abliterated': { canonicalSlug: 'qwen-4-35b-uncensored', name: 'Qwen 4 35B Uncensored' },
  'qwen4-35b-a3b-uncensored': { canonicalSlug: 'qwen-4-35b-uncensored', name: 'Qwen 4 35B Uncensored' },
  'qwen-4-35b-uncensored': { canonicalSlug: 'qwen-4-35b-uncensored', name: 'Qwen 4 35B Uncensored' },
  'qwen/qwen3-coder-30b-a3b-instruct': { canonicalSlug: 'qwen3-coder-30b', name: 'Qwen3 Coder 30B' },
  'qwen3-coder-30b-a3b-instruct': { canonicalSlug: 'qwen3-coder-30b', name: 'Qwen3 Coder 30B' },
  'qwen/qwen3.6-35b-a3b': { canonicalSlug: 'qwen3.6-35b', name: 'Qwen3.6 35B' },
  'qwen3.6-35b-a3b': { canonicalSlug: 'qwen3.6-35b', name: 'Qwen3.6 35B' },
  'autisticaf/huihui-qwen3.8-27b-abliterated-mlx': { canonicalSlug: 'qwen3.8-27b-uncensored', name: 'Qwen3.8 27B Uncensored' },
  'mlx-community/qwen3-8b-4bit': { canonicalSlug: 'qwen3-8b', name: 'Qwen3 8B' },
  'mlx-community/llama-3.2-3b-instruct-4bit': { canonicalSlug: 'llama-3.2-3b-instruct', name: 'Llama 3.2 3B Instruct' },
  'meta-llama/llama-3.2-3b-instruct': { canonicalSlug: 'llama-3.2-3b-instruct', name: 'Llama 3.2 3B Instruct' },
  'meta-llama/llama-3.1-8b-instruct': { canonicalSlug: 'llama-3.1-8b-instruct', name: 'Llama 3.1 8B Instruct' },
  'anthropic/claude-opus-5.5': { canonicalSlug: 'claude-opus-5.5', name: 'Claude Opus 5.5' },
  'claude-opus-5.5': { canonicalSlug: 'claude-opus-5.5', name: 'Claude Opus 5.5' },
  'claude-opus-5-5': { canonicalSlug: 'claude-opus-5.5', name: 'Claude Opus 5.5' },
  'anthropic/claude-sonnet-5.5': { canonicalSlug: 'claude-sonnet-5.5', name: 'Claude Sonnet 5.5' },
  'claude-sonnet-5.5': { canonicalSlug: 'claude-sonnet-5.5', name: 'Claude Sonnet 5.5' },
  'claude-sonnet-5-5': { canonicalSlug: 'claude-sonnet-5.5', name: 'Claude Sonnet 5.5' },
  'anthropic/claude-sonnet-5': { canonicalSlug: 'claude-sonnet-5', name: 'Claude Sonnet 5' },
  'claude-sonnet-5': { canonicalSlug: 'claude-sonnet-5', name: 'Claude Sonnet 5' },
  'anthropic/claude-fable-5.2': { canonicalSlug: 'claude-fable-5.2', name: 'Claude Fable 5.2' },
  'claude-fable-5.2': { canonicalSlug: 'claude-fable-5.2', name: 'Claude Fable 5.2' },
  'claude-fable-5-2': { canonicalSlug: 'claude-fable-5.2', name: 'Claude Fable 5.2' },
  'anthropic/claude-fable-5.1': { canonicalSlug: 'claude-fable-5.1', name: 'Claude Fable 5.1' },
  'claude-fable-5.1': { canonicalSlug: 'claude-fable-5.1', name: 'Claude Fable 5.1' },
  'claude-fable-5-1': { canonicalSlug: 'claude-fable-5.1', name: 'Claude Fable 5.1' },
  'openai/gpt-6.2-astra': { canonicalSlug: 'gpt-6.2-astra', name: 'GPT-6.2 Astra' },
  'gpt-6.2-astra': { canonicalSlug: 'gpt-6.2-astra', name: 'GPT-6.2 Astra' },
  'openai-gpt-62-astra': { canonicalSlug: 'gpt-6.2-astra', name: 'GPT-6.2 Astra' },
  'openai/gpt-6.2-sol': { canonicalSlug: 'gpt-6.2-sol', name: 'GPT-6.2 Sol' },
  'gpt-6.2-sol': { canonicalSlug: 'gpt-6.2-sol', name: 'GPT-6.2 Sol' },
  'openai-gpt-62-sol': { canonicalSlug: 'gpt-6.2-sol', name: 'GPT-6.2 Sol' },
  'openai/gpt-6-astra': { canonicalSlug: 'gpt-6-astra', name: 'GPT-6 Astra' },
  'gpt-6-astra': { canonicalSlug: 'gpt-6-astra', name: 'GPT-6 Astra' },
  'openai-gpt-6-astra': { canonicalSlug: 'gpt-6-astra', name: 'GPT-6 Astra' },
  'openai/gpt-6.1-sol': { canonicalSlug: 'gpt-6.1-sol', name: 'GPT-6.1 Sol' },
  'gpt-6.1-sol': { canonicalSlug: 'gpt-6.1-sol', name: 'GPT-6.1 Sol' },
  'openai-gpt-61-sol': { canonicalSlug: 'gpt-6.1-sol', name: 'GPT-6.1 Sol' },
  'openai/gpt-5.6-sol': { canonicalSlug: 'gpt-5.6-sol', name: 'GPT-5.6 Sol' },
  'gpt-5.6-sol': { canonicalSlug: 'gpt-5.6-sol', name: 'GPT-5.6 Sol' },
  'openai-gpt-56-sol': { canonicalSlug: 'gpt-5.6-sol', name: 'GPT-5.6 Sol' },
  'openai/gpt-oss-120b': { canonicalSlug: 'gpt-oss-120b', name: 'GPT OSS 120B' },
  'openai/gpt-oss-20b': { canonicalSlug: 'gpt-oss-20b', name: 'GPT OSS 20B' },
  'google/gemini-4-neon': { canonicalSlug: 'gemini-4-neon', name: 'Gemini 4 Neon' },
  'gemini-4-neon': { canonicalSlug: 'gemini-4-neon', name: 'Gemini 4 Neon' },
  'google/gemini-4-carbon': { canonicalSlug: 'gemini-4-carbon', name: 'Gemini 4 Carbon' },
  'gemini-4-carbon': { canonicalSlug: 'gemini-4-carbon', name: 'Gemini 4 Carbon' },
  'google/gemini-4-argon': { canonicalSlug: 'gemini-4-argon', name: 'Gemini 4 Argon' },
  'gemini-4-argon': { canonicalSlug: 'gemini-4-argon', name: 'Gemini 4 Argon' },
  'x-ai/grok-4.7': { canonicalSlug: 'grok-4.7', name: 'Grok 4.7' },
  'grok-4.7': { canonicalSlug: 'grok-4.7', name: 'Grok 4.7' },
  'grok-4-7': { canonicalSlug: 'grok-4.7', name: 'Grok 4.7' },
  'google-gemma-4-26b-a4b-it': { canonicalSlug: 'gemma-4-26b-a4b-it', name: 'Gemma 4 26B A4B IT' },
  'openuncensored/inkling-2-mini-uncensored': { canonicalSlug: 'inkling-2-mini-uncensored', name: 'Inkling 2 Mini Uncensored' },
  'aug11/inkling-2-mini-oq4e-mtp-uncensored': { canonicalSlug: 'inkling-2-mini-uncensored', name: 'Inkling 2 Mini Uncensored' },
  'thinkingmachines/inkling-2-mini': { canonicalSlug: 'inkling-2-mini', name: 'Inkling 2 Mini' },
  'inkling-2-mini-oq4e-mtp': { canonicalSlug: 'inkling-2-mini', name: 'Inkling 2 Mini' },
  'mlx-community/inkling-2-mini-oq4e-mtp': { canonicalSlug: 'inkling-2-mini', name: 'Inkling 2 Mini' },
  'fal-ai/nano-banana-pro': { canonicalSlug: 'nano-banana-pro', name: 'Nano Banana Pro' },
  'nano-banana-pro': { canonicalSlug: 'nano-banana-pro', name: 'Nano Banana Pro' },
  'nano-banana-2': { canonicalSlug: 'nano-banana-2', name: 'Nano Banana 2' },
  'nano-banana-2.1': { canonicalSlug: 'nano-banana-2.1', name: 'Nano Banana 2.1' },
  'nano-banana-2-1': { canonicalSlug: 'nano-banana-2.1', name: 'Nano Banana 2.1' },
  'seedance-2.0': { canonicalSlug: 'seedance-2.0', name: 'Seedance 2.0' },
  'seedance-2-0-text-to-video': { canonicalSlug: 'seedance-2.0', name: 'Seedance 2.0' },
  'seedance-2.0-fast': { canonicalSlug: 'seedance-2.0-fast', name: 'Seedance 2.0 Fast' },
  'seedance-2-0-fast-text-to-video': { canonicalSlug: 'seedance-2.0-fast', name: 'Seedance 2.0 Fast' },
  'minimax-h3': { canonicalSlug: 'minimax-h3', name: 'MiniMax H3' },
  'minimax-h3-text-to-video': { canonicalSlug: 'minimax-h3', name: 'MiniMax H3' },
  'minimax-h3-max': { canonicalSlug: 'minimax-h3-max', name: 'MiniMax H3 Max' },
  'minimax-h3-max-text-to-video': { canonicalSlug: 'minimax-h3-max', name: 'MiniMax H3 Max' },
  'wan-3-prime': { canonicalSlug: 'wan-3-prime', name: 'Wan 3 Prime' },
  'wan-3-0-prime-text-to-video': { canonicalSlug: 'wan-3-prime', name: 'Wan 3 Prime' },
});

// Price of one model from the public rate card, in USD per 1M tokens. Uses the
// model's own row only; a model with no row shows no price instead of the
// card's `default` row. Official Phase A routed uncensored rates provide
// explicit per-model pricing when live /v1/rate-card omits those rows.
export function modelPageSlug(id) {
  const raw = String(id || '').trim().toLowerCase();
  const bare = raw.includes('/') ? raw.split('/').slice(1).join('/') : raw;
  return bare
    .replace(/[^a-z0-9.-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

export function modelPageHref(itemOrId) {
  const raw = typeof itemOrId === 'string'
    ? itemOrId
    : (itemOrId?.id || itemOrId?.serveId || '');
  const slug = modelPageSlug(raw);
  return slug ? `/models/${encodeURIComponent(slug)}/` : '/models/';
}

export function findCatalogItemBySlug(items, slug) {
  const list = Array.isArray(items) ? items : [];
  const raw = decodeURIComponent(String(slug || '')).trim().toLowerCase().replace(/^\/+|\/+$/g, '');
  if (!raw) return null;
  const norm = modelPageSlug(raw);
  const canonical = canonicalCatalogId(raw);
  const canonicalNorm = canonical ? modelPageSlug(canonical) : norm;
  return list.find((it) => {
    const idLower = String(it.id || '').toLowerCase();
    const serveLower = String(it.serveId || '').toLowerCase();
    const idSlug = modelPageSlug(it.id);
    const serveSlug = modelPageSlug(it.serveId);
    const aliasMatch = Array.isArray(it.aliases) && it.aliases.some((a) => {
      const al = String(a || '').toLowerCase();
      return al === raw || modelPageSlug(al) === norm || (canonical && al === canonical);
    });
    return idSlug === norm
      || serveSlug === norm
      || idSlug === canonicalNorm
      || serveSlug === canonicalNorm
      || idLower === raw
      || serveLower === raw
      || aliasMatch
      || (canonical && (idLower === canonical || serveLower === canonical));
  }) || null;
}

export function modelFamilyBadge(itemOrSlug) {
  const s = typeof itemOrSlug === 'string'
    ? itemOrSlug
    : `${itemOrSlug?.id || ''} ${itemOrSlug?.name || ''}`;
  const lower = String(s || '').toLowerCase();
  if (/\bglm\b|zai-org/.test(lower)) return { letter: 'Z', family: 'zai' };
  if (/claude|anthropic/.test(lower)) return { letter: 'C', family: 'anthropic' };
  if (/deepseek/.test(lower)) return { letter: 'D', family: 'deepseek' };
  if (/kimi|moonshot/.test(lower)) return { letter: 'K', family: 'moonshot' };
  if (/qwen/.test(lower)) return { letter: 'Q', family: 'qwen' };
  if (/minimax/.test(lower)) return { letter: 'M', family: 'minimax' };
  if (/mimo|xiaomi/.test(lower)) return { letter: 'M', family: 'xiaomi' };
  if (/inkling|thinkingmachines/.test(lower)) return { letter: 'I', family: 'inkling' };
  if (/llama|meta-llama/.test(lower)) return { letter: 'L', family: 'llama' };
  if (/gemini|gemma|google/.test(lower)) return { letter: 'G', family: 'google' };
  if (/grok|x-ai/.test(lower)) return { letter: 'X', family: 'xai' };
  if (/hermes|nousresearch/.test(lower)) return { letter: 'H', family: 'nous' };
  if (/flux|black-forest/.test(lower)) return { letter: 'F', family: 'flux' };
  if (/veo|wan|video|sora|kling|seedance/.test(lower)) return { letter: 'V', family: 'video' };
  if (/\bgpt\b|gpt-|openai/.test(lower)) return { letter: 'O', family: 'openai' };
  if (/dolphin|mistral/.test(lower)) return { letter: 'M', family: 'mistral' };
  const name = typeof itemOrSlug === 'string' ? itemOrSlug : (itemOrSlug?.name || 'M');
  const ch = String(name).trim().charAt(0).toUpperCase();
  return { letter: /[A-Z0-9]/.test(ch) ? ch : 'M', family: 'default' };
}

export function modelFamilyLogo(itemOrSlug) {
  const s = typeof itemOrSlug === 'string'
    ? itemOrSlug
    : `${itemOrSlug?.id || ''} ${itemOrSlug?.name || ''}`;
  const lower = String(s || '').toLowerCase();
  if (/gemma/.test(lower)) return { src: '/images/logos/models/gemma.svg', lift: false };
  if (/gemini|google|veo/.test(lower)) return { src: '/images/logos/models/gemini.svg', lift: false };
  if (/claude|anthropic/.test(lower)) return { src: '/images/logos/models/claude.svg', lift: false };
  if (/deepseek/.test(lower)) return { src: '/images/logos/models/deepseek.svg', lift: false };
  if (/\bglm\b|zai-org/.test(lower)) return { src: '/images/logos/models/glm.svg', lift: true };
  if (/kimi|moonshot/.test(lower)) return { src: '/images/logos/models/kimi.svg', lift: false };
  if (/qwen/.test(lower)) return { src: '/images/logos/models/qwen.svg', lift: true };
  if (/minimax/.test(lower)) return { src: '/images/logos/models/minimax.svg', lift: false };
  if (/grok|x-ai/.test(lower)) return { src: '/images/logos/models/grok.svg', lift: false };
  if (/llama|meta-llama/.test(lower)) return { src: '/images/logos/models/meta.svg', lift: false };
  if (/nemotron|nvidia/.test(lower)) return { src: '/images/logos/models/nvidia.svg', lift: false };
  if (/kling/.test(lower)) return { src: '/images/logos/models/kling.svg', lift: false };
  if (/seedance/.test(lower)) return { src: '/images/logos/models/bytedance.svg', lift: false };
  if (/\bwan\b|wan-/.test(lower)) return { src: '/images/logos/models/alibaba.svg', lift: false };
  if (/mimo|xiaomi/.test(lower)) return { src: '/images/logos/models/xiaomi.svg', lift: false };
  if (/mistral|dolphin/.test(lower)) return { src: '/images/logos/models/mistral.svg', lift: false };
  if (/lfm|liquidai/.test(lower)) return { src: '/images/logos/models/liquid.svg', lift: false };
  if (/flux|black-forest/.test(lower)) return { src: '/images/logos/models/flux.svg', lift: false };
  if (/\bgpt\b|gpt-|openai|sora/.test(lower)) return { src: '/images/logos/models/openai.svg', lift: false };
  return null;
}

export function isTeeModelId(id) {
  return /-tee$/i.test(String(id || '').trim());
}

// Auto presets (malibu/auto, malibu/auto-coding, ...) pick another model for
// each request, so they have no price of their own: the request is billed at
// the rate of the model that answers.
export function isAutoRoutingId(id) {
  return /^(?:auto|malibu\/auto(?:-[a-z0-9-]+)?)$/i.test(String(id || '').trim());
}

// Badge for a row with no discount against an official price.
export function neutralPriceLabel(item) {
  if (isAutoRoutingId(item.id)) return 'Varies by model';
  if (item.freeAccess && !item.price) return 'Free';
  if (item.tee) return 'NVIDIA TEE';
  return item.kind === 'uncensored' ? 'Uncensored' : 'Direct rate';
}

export function consoleTryHref(itemOrId) {
  const raw = typeof itemOrId === 'string'
    ? itemOrId
    : (itemOrId?.id || itemOrId?.serveId || '');
  const id = String(raw || '').trim();
  const modality = typeof itemOrId === 'object' ? itemOrId?.modality : '';
  if (modality === 'image' || modality === 'video') {
    const base = modality === 'image' ? '/console/images/' : '/console/videos/';
    return id ? `${base}?model=${encodeURIComponent(id)}` : base;
  }
  return id ? `/console/?model=${encodeURIComponent(id)}` : '/console/';
}

function positiveNum(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

// mediaPriceFromLive reads the pricing object GET /v1/models adds to media
// entries. It returns null when the gateway publishes no price.
export function mediaPriceFromLive(entry) {
  const p = entry?.pricing;
  if (!p || typeof p !== 'object') return null;
  if (p.unit === 'image') {
    const from = positiveNum(p.per_image_usd);
    const bySize = p.per_image_usd_by_size && typeof p.per_image_usd_by_size === 'object' ? p.per_image_usd_by_size : {};
    const cells = Object.values(bySize).flatMap((q) => (q && typeof q === 'object' ? Object.values(q) : []))
      .map(positiveNum).filter((v) => v != null);
    return from ? { unit: 'image', from, uniform: cells.length > 0 && cells.every((v) => v === from) } : null;
  }
  if (p.unit === 'second') {
    const from = positiveNum(p.per_second_usd);
    const bySize = p.usd_by_resolution_seconds && typeof p.usd_by_resolution_seconds === 'object' ? p.usd_by_resolution_seconds : {};
    const rates = p.per_second_usd_by_resolution && typeof p.per_second_usd_by_resolution === 'object' ? p.per_second_usd_by_resolution : {};
    const rateVals = Object.values(rates).map(positiveNum).filter((v) => v != null);
    const uniform = rateVals.length > 0 && rateVals.every((v) => v === from)
      && Object.keys(bySize).every((size) => rates[size] != null);
    return from ? { unit: 'second', from, uniform } : null;
  }
  return null;
}

// mediaSnippets returns curl, Python and TypeScript calls for a media
// studio model: POST /v1/images/edits for edit models, otherwise
// /v1/images/generations, or POST /v1/videos.
export function mediaSnippets(item) {
  const id = String(item?.id || '');
  const caps = item?.mediaCaps || {};
  if (item?.modality === 'video') {
    const size = Array.isArray(caps.sizes) && caps.sizes[0] ? caps.sizes[0] : '1280x720';
    const secs = Array.isArray(caps.seconds) && caps.seconds[0] ? String(caps.seconds[0]) : '5';
    return {
      curl: `curl -s ${API_BASE_URL}/videos \\\n  -H "Authorization: Bearer $MALIBU_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"model": "${id}", "prompt": "Slow dolly shot over a tide pool at sunrise", "size": "${size}", "seconds": "${secs}"}'`,
      python: `from openai import OpenAI\n\nclient = OpenAI(base_url="${API_BASE_URL}", api_key="<key>")\nvideo = client.videos.create(model="${id}", prompt="Slow dolly shot over a tide pool at sunrise", size="${size}", seconds="${secs}")\nprint(video.id, video.status)`,
      typescript: `import OpenAI from "openai";\n\nconst client = new OpenAI({ baseURL: "${API_BASE_URL}", apiKey: process.env.MALIBU_API_KEY });\nconst video = await client.videos.create({ model: "${id}", prompt: "Slow dolly shot over a tide pool at sunrise", size: "${size}", seconds: "${secs}" });\nconsole.log(video.id, video.status);`,
    };
  }
  const size = Array.isArray(caps.sizes) && caps.sizes[0] ? caps.sizes[0] : '1024x1024';
  if (caps.edits === true) {
    return {
      curl: `curl -s ${API_BASE_URL}/images/edits \\\n  -H "Authorization: Bearer $MALIBU_API_KEY" \\\n  -F model="${id}" \\\n  -F prompt="Make it golden hour, keep the composition" \\\n  -F size="${size}" \\\n  -F image="@input.png;type=image/png"`,
      python: `from openai import OpenAI\n\nclient = OpenAI(base_url="${API_BASE_URL}", api_key="<key>")\nresult = client.images.edit(model="${id}", image=open("input.png", "rb"), prompt="Make it golden hour, keep the composition", size="${size}")\nprint(len(result.data))`,
      typescript: `import fs from "node:fs";\nimport OpenAI from "openai";\n\nconst client = new OpenAI({ baseURL: "${API_BASE_URL}", apiKey: process.env.MALIBU_API_KEY });\nconst result = await client.images.edit({ model: "${id}", image: fs.createReadStream("input.png"), prompt: "Make it golden hour, keep the composition", size: "${size}" });\nconsole.log(result.data.length);`,
    };
  }
  return {
    curl: `curl -s ${API_BASE_URL}/images/generations \\\n  -H "Authorization: Bearer $MALIBU_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"model": "${id}", "prompt": "A lighthouse at dusk, film photo", "n": 1, "size": "${size}"}'`,
    python: `from openai import OpenAI\n\nclient = OpenAI(base_url="${API_BASE_URL}", api_key="<key>")\nresult = client.images.generate(model="${id}", prompt="A lighthouse at dusk, film photo", n=1, size="${size}")\nprint(len(result.data))`,
    typescript: `import OpenAI from "openai";\n\nconst client = new OpenAI({ baseURL: "${API_BASE_URL}", apiKey: process.env.MALIBU_API_KEY });\nconst result = await client.images.generate({ model: "${id}", prompt: "A lighthouse at dusk, film photo", n: 1, size: "${size}" });\nconsole.log(result.data.length);`,
  };
}

export function mediaPriceText(mediaPrice) {
  if (!mediaPrice) return 'Price shown in Console';
  const each = mediaPrice.unit === 'image' ? 'image' : 's';
  return `${mediaPrice.uniform ? '' : 'From '}${formatMediaUsd(mediaPrice.from)} / ${each}`;
}

export function canonicalCatalogId(id) {
  const lower = String(id || '').trim().toLowerCase();
  if (!lower) return '';
  const aliased = ROUTER_CANONICAL_ALIASES[lower]?.canonicalSlug?.toLowerCase();
  if (aliased && isTeeModelId(aliased) === isTeeModelId(lower)) return aliased;
  const cat = catalogEntryFor(lower);
  if (cat?.slug && isTeeModelId(cat.slug) === isTeeModelId(lower)) return cat.slug.toLowerCase();
  const slashIdx = lower.indexOf('/');
  if (slashIdx > 0 && lower.indexOf('/', slashIdx + 1) === -1) {
    const prefix = lower.slice(0, slashIdx);
    const bare = lower.slice(slashIdx + 1);
    if (KNOWN_LEGACY_VENDOR_PREFIXES.has(prefix) && bare) {
      const bareAlias = ROUTER_CANONICAL_ALIASES[bare]?.canonicalSlug?.toLowerCase();
      if (bareAlias && isTeeModelId(bareAlias) === isTeeModelId(lower)) return bareAlias;
      return bare;
    }
  }
  return lower;
}

export function listPrice(rateCard, slug) {
  if (!slug) return null;
  const rows = rateCard?.rows || {};
  const lower = slug.toLowerCase();
  const bare = lower.replace(/^[^/]+\//, '');
  const slugIsTee = isTeeModelId(lower);
  const canon = canonicalCatalogId(lower);
  const rawAlias = ROUTER_CANONICAL_ALIASES[lower];
  const alias = rawAlias && isTeeModelId(rawAlias.canonicalSlug) === slugIsTee ? rawAlias : null;
  const aliasSlug = alias?.canonicalSlug?.toLowerCase();
  const aliasBare = aliasSlug ? aliasSlug.replace(/^[^/]+\//, '') : '';
  const catEntry = catalogEntryFor(lower) || catalogEntryFor(canon);
  const legacyRow = catEntry?.legacySlugs?.map((ls) => rows[ls] || rows[ls.toLowerCase()]).find(Boolean) || null;
  let row = rows[slug]
    || rows[lower]
    || rows[canon]
    || rows[slug.replace(/^[^/]+\//, '')]
    || rows[bare]
    || rows[bare.replace(/^google-/, '')]
    || legacyRow
    || (alias ? (rows[alias.canonicalSlug] || rows[aliasSlug] || rows[aliasBare]) : null)
    || null;
  if (!row && canon) {
    const matchingKey = Object.keys(rows).find(
      (k) => k !== 'default' && isTeeModelId(k) === slugIsTee && canonicalCatalogId(k) === canon,
    );
    if (matchingKey) row = rows[matchingKey];
  }
  if (!row) {
    row = OFFICIAL_PHASE_A_ROUTER_RATES[canon]
      || OFFICIAL_PHASE_A_ROUTER_RATES[lower]
      || (alias ? OFFICIAL_PHASE_A_ROUTER_RATES[alias.canonicalSlug] : null);
  }
  if (!row) return null;
  const scale = rateCard?.usd_per_million_credits;
  const memberBps = Number(row.member_discount_bps);
  const isMemberPrice = Number.isInteger(memberBps) && memberBps > 0;
  const fmtPrice = isMemberPrice
    ? (value, paygCredits) => fmtMemberUsd(value, usdPerMtok(paygCredits, scale))
    : fmtUsd;
  const promptNum = usdPerMtok(row.prompt_rate_per_mtok, scale);
  const completionNum = usdPerMtok(row.completion_rate_per_mtok, scale);
  const prompt = fmtPrice(promptNum, row.payg_prompt_rate_per_mtok);
  const completion = fmtPrice(completionNum, row.payg_completion_rate_per_mtok);
  if (!prompt || !completion) return null;

  const out = { prompt, completion };
  if (row.prompt_cache_hit_rate_per_mtok != null) {
    const cachedNum = usdPerMtok(row.prompt_cache_hit_rate_per_mtok, scale);
    const cached = fmtPrice(cachedNum, row.payg_prompt_cache_hit_rate_per_mtok);
    if (cached) out.cached = cached;
  }

  const origPromptNum = row.original_prompt_rate_per_mtok != null ? usdPerMtok(row.original_prompt_rate_per_mtok, scale) : null;
  const origCompletionNum = row.original_completion_rate_per_mtok != null ? usdPerMtok(row.original_completion_rate_per_mtok, scale) : null;
  const origCachedNum = row.original_prompt_cache_hit_rate_per_mtok != null ? usdPerMtok(row.original_prompt_cache_hit_rate_per_mtok, scale) : null;

  if (origPromptNum != null && origPromptNum > promptNum) {
    const p = fmtUsd(origPromptNum);
    if (p) out.originalPrompt = p;
  }
  if (origCompletionNum != null && origCompletionNum > completionNum) {
    const p = fmtUsd(origCompletionNum);
    if (p) out.originalCompletion = p;
  }
  if (origCachedNum != null && row.prompt_cache_hit_rate_per_mtok != null) {
    const cachedNum = usdPerMtok(row.prompt_cache_hit_rate_per_mtok, scale);
    if (cachedNum != null && origCachedNum > cachedNum) {
      const p = fmtUsd(origCachedNum);
      if (p) out.originalCached = p;
    }
  }

  let discountPct = Number(row.discount_pct);
  if (!Number.isFinite(discountPct) || discountPct <= 0) {
    if (origCompletionNum && completionNum && origCompletionNum > completionNum) {
      discountPct = Math.round(((origCompletionNum - completionNum) / origCompletionNum) * 100);
    } else if (origPromptNum && promptNum && origPromptNum > promptNum) {
      discountPct = Math.round(((origPromptNum - promptNum) / origPromptNum) * 100);
    }
  }
  if (Number.isFinite(discountPct) && discountPct > 0) {
    out.discountPct = Math.round(discountPct);
  }

  // Member tiers are live: the hardcoded plan offers in
  // resolvePriceComparison step aside for the live member prices.
  if (rateCard?.member_tiers_live) out.memberTiersLive = true;

  // Top member tier price (src/member-display-prices.mjs): keep the
  // pay-as-you-go rates for the hover text.
  if (isMemberPrice) {
    out.memberDiscountBps = memberBps;
    const tier = String(rateCard?.member_display?.tier || '').trim();
    if (tier) out.memberTier = tier;
    // Who gets this price: the tier's deposit over the catalog's window.
    const minDeposit = Number(rateCard?.member_display?.min_deposit_usd);
    if (Number.isFinite(minDeposit) && minDeposit > 0) {
      out.memberMinDepositUsd = minDeposit;
      const days = Number(rateCard?.member_display?.window_days);
      out.memberWindowDays = Number.isInteger(days) && days > 0 ? days : 30;
    }
    const paygPrompt = fmtUsd(usdPerMtok(row.payg_prompt_rate_per_mtok, scale));
    const paygCompletion = fmtUsd(usdPerMtok(row.payg_completion_rate_per_mtok, scale));
    if (paygPrompt && paygCompletion) {
      out.payg = { prompt: paygPrompt, completion: paygCompletion };
      const paygCached = row.payg_prompt_cache_hit_rate_per_mtok != null
        ? fmtUsd(usdPerMtok(row.payg_prompt_cache_hit_rate_per_mtok, scale))
        : null;
      if (paygCached) out.payg.cached = paygCached;
    }
  }
  return out;
}

// paygPrice returns the pay-as-you-go view of a price from listPrice: the
// price itself for pay-as-you-go models, else its payg rates. For surfaces
// that are labelled pay-as-you-go or carry no member mark (JSON-LD, the
// agent cost bar, the popular strip, .md and llms text).
export function paygPrice(price) {
  if (!price || !price.memberDiscountBps) return price;
  // The comparison fields were computed from the member price; drop them so
  // the pay-as-you-go view recomputes its own.
  const {
    memberDiscountBps, memberTier, memberMinDepositUsd, memberWindowDays, payg, discountPct, originalPrompt, originalCompletion, originalCached, ...rest
  } = price;
  if (!payg) return null;
  const out = { ...rest, prompt: payg.prompt, completion: payg.completion };
  if (payg.cached) out.cached = payg.cached;
  else delete out.cached;
  return out;
}

// memberEligibilityText is " with $149+ deposited in the last 30 days" for a
// member price, or '' when the catalog gave no deposit.
export function memberEligibilityText(price) {
  const usd = price?.memberMinDepositUsd;
  if (!Number.isFinite(usd) || usd <= 0) return '';
  const label = Number.isInteger(usd) ? `$${usd}` : `$${usd.toFixed(2)}`;
  return ` with ${label}+ deposited in the last ${price.memberWindowDays || 30} days`;
}

// memberPriceNoteText is the one-line note under a single model's prices
// (model pages), or '' for a pay-as-you-go price. It reads like the list note
// (memberDisplayNoteText), including who gets the price.
export function memberPriceNoteText(price, { withPayg = true } = {}) {
  const bps = price?.memberDiscountBps;
  if (!Number.isInteger(bps) || bps <= 0) return '';
  const tier = price.memberTier ? `${price.memberTier.charAt(0).toUpperCase()}${price.memberTier.slice(1)}` : 'Top tier';
  const payg = withPayg && price.payg
    ? ` Pay-as-you-go: ${price.payg.prompt} in · ${price.payg.completion} out${price.payg.cached ? ` · ${price.payg.cached} cached` : ''} / 1M.`
    : '';
  return `* ${tier} member price: ${formatDiscountBpsPct(bps)} off pay-as-you-go${memberEligibilityText(price)}.${payg}`;
}

// relatedMemberNoteHtml is the note under a table of several models, or ''
// when none of them shows a member price.
export function relatedMemberNoteHtml(items = []) {
  const price = (Array.isArray(items) ? items : []).find((it) => it?.price?.memberDiscountBps)?.price;
  return price ? `<p class="pricing-member-note">${escapeHtml(memberPriceNoteText(price, { withPayg: false }))}</p>` : '';
}

// memberPriceShortNoteText is the note for a single price label with little
// room (the Console chat picker), or '' for a pay-as-you-go price.
export function memberPriceShortNoteText(price) {
  const bps = price?.memberDiscountBps;
  if (!Number.isInteger(bps) || bps <= 0) return '';
  const usd = price.memberMinDepositUsd;
  const who = Number.isFinite(usd) && usd > 0
    ? `with $${Number.isInteger(usd) ? usd : usd.toFixed(2)}+ deposited in ${price.memberWindowDays || 30} days`
    : 'on the top member tier';
  return `* ${formatDiscountBpsPct(bps)} off ${who}`;
}

// memberPriceMarkHtml is the small "*" on a model whose prices (input,
// output and cached) are shown at the top member tier; the note under the
// list explains it. Empty for any other price.
export function memberPriceMarkHtml(price) {
  const bps = price?.memberDiscountBps;
  if (!Number.isInteger(bps) || bps <= 0) return '';
  const pct = formatDiscountBpsPct(bps);
  const payg = price.payg
    ? ` Pay-as-you-go: ${price.payg.prompt} in · ${price.payg.completion} out / 1M.`
    : '';
  const title = `Top member tier prices, ${pct} off${memberEligibilityText(price)}.${payg}`;
  return `<span class="pricing-member-mark" title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}">*</span>`;
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function compactNum(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  if (abs >= 1e9) return (n / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B';
  if (abs >= 1e6) return (n / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M';
  if (abs >= 1e4) return n.toLocaleString('en-US', { maximumFractionDigits: 0 });
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

// Models the routability feed confirms right now. A model is listed only when
// at least one provider is serving-capable or routable; it is "live" when a
// provider can take a request now and "busy" when every serving slot is taken.
export function liveModelsFromRoutability(routability) {
  const models = Array.isArray(routability?.models) ? routability.models : [];
  const out = [];
  for (const m of models) {
    const state = String(m?.state || '').toLowerCase();
    if (state === 'offline') continue;
    const routable = num(m?.routable_provider_count);
    const capable = num(m?.serving_capable_provider_count);
    if (routable <= 0 && capable <= 0) continue;
    const modelId = typeof m?.model_id === 'string' ? m.model_id : '';
    if (!modelId) continue;
    out.push({
      modelId,
      entry: catalogEntryFor(modelId),
      status: routable > 0 ? 'live' : 'busy',
      routableProviders: routable,
      servingProviders: Math.max(capable, routable),
      slotsFree: m?.slots_free != null ? num(m.slots_free) : null,
      slotsTotal: m?.slots_total != null ? num(m.slots_total) : null,
      maxContextTokens: m?.max_context_tokens != null ? num(m.max_context_tokens) : null,
    });
  }
  const kindRank = (row) => (row.entry?.kind === 'uncensored' ? 0 : row.entry ? 1 : 2);
  out.sort((a, b) => kindRank(a) - kindRank(b)
    || (a.status === b.status ? 0 : a.status === 'live' ? -1 : 1)
    || (b.entry?.minRamGb ?? 0) - (a.entry?.minRamGb ?? 0));
  return out;
}

export function liveStatusFor(routability, entry) {
  const ids = new Set([entry.slug, ...(entry.legacySlugs || []), ...entry.serveIds].map((s) => s.toLowerCase()));
  return liveModelsFromRoutability(routability)
    .find((row) => ids.has(row.modelId.toLowerCase())) || null;
}

function lookupLiveModelStrictTee(liveIndex, item) {
  if (!liveIndex || !item) return null;
  const itemIsTeeId = isTeeModelId(item.id);
  const direct = lookupLiveModel(liveIndex, item, canonicalCatalogId);
  if (direct && isTeeModelId(direct.entry?.id) === itemIsTeeId) return direct;
  return null;
}

function liveEntryStatus(entry, caps) {
  if (caps?.available) return 'live';
  return Number(entry?.provider_count) > 0 ? 'busy' : 'off';
}

export function enrichPublicCatalogWithLiveModels(items, liveModels) {
  const list = Array.isArray(items) ? items : [];
  if (!liveModels) return list;
  const liveIndex = indexLiveModels(liveModels, canonicalCatalogId);
  if (!liveIndex.size) return list;
  return list.map((item) => {
    const match = lookupLiveModelStrictTee(liveIndex, item);
    if (!match) return item;
    const { entry, caps } = match;
    const liveStatus = liveEntryStatus(entry, caps);
    const nextAliases = [...new Set([
      ...(Array.isArray(item.aliases) ? item.aliases : []),
      ...(Array.isArray(entry?.aliases) ? entry.aliases.map((a) => String(a || '').trim()).filter(Boolean) : []),
    ])];
    let nextStatus = item.status;
    if (liveStatus === 'off') {
      nextStatus = 'off';
    } else if (item.status === 'off') {
      nextStatus = liveStatus;
    }
    return {
      ...item,
      aliases: nextAliases,
      status: nextStatus,
      maxContextTokens: caps.contextLength || item.maxContextTokens || null,
      maxOutputTokens: caps.maxOutputTokens || item.maxOutputTokens || null,
      vision: caps.vision || item.vision === true,
      liveCaps: caps,
      freeAccess: parseFreeAccess(entry) || item.freeAccess || null,
    };
  });
}

export function buildDemandRankMap(routerStats) {
  return buildDemandRankMapBase(routerStats, {
    canonicalize: canonicalCatalogId,
    aliases: ROUTER_CANONICAL_ALIASES,
  });
}

// Unified model directory combining live Apple Silicon routability, signed MLX
// catalog entries, live Malibu Router / NVIDIA TEE endpoints, and live /v1/models
// capability metadata.
export function buildUnifiedCatalog({ routability, routerStats, rateCard, liveModels = null, includeOffline = true } = {}) {
  const items = [];
  const seenSlugs = new Set();
  const mergedRouterIds = new Set();
  const routerModels = normalizeRouterModels(routerStats?.models);
  const demandRankByKey = buildDemandRankMap(routerStats);
  const routerById = new Map();
  for (const rm of routerModels) {
    const rawKey = rm.id.toLowerCase();
    const rawIsTee = Boolean(rm.tee) || isTeeModelId(rm.id);
    if (!routerById.has(rawKey)) routerById.set(rawKey, rm);
    const alias = ROUTER_CANONICAL_ALIASES[rawKey];
    const canonKey = (alias ? alias.canonicalSlug : (canonicalCatalogId(rm.id) || rm.id)).toLowerCase();
    if (isTeeModelId(canonKey) === rawIsTee && !routerById.has(canonKey)) {
      routerById.set(canonKey, rm);
    }
  }
  const hasLiveModelsFeed = liveModels != null && (Array.isArray(liveModels) || Array.isArray(liveModels?.data));
  const liveList = Array.isArray(liveModels?.data) ? liveModels.data : (Array.isArray(liveModels) ? liveModels : []);
  const liveTextList = liveList.filter((e) => e && typeof e === 'object' && String(e.id || '').trim() && !mediaModelKind(e));
  const liveTextIndex = hasLiveModelsFeed ? indexLiveModels(liveTextList, canonicalCatalogId) : null;

  // 0. Image and video models served by the gateway media APIs. A model
  // GET /v1/models does not list right now stays in the directory as off.
  const liveMediaIndex = indexLiveModels(liveModels, (x) => x);
  const pushMediaItem = (media, live) => {
    const listed = Boolean(live && mediaModelKind(live) === media.modality);
    const caps = listed ? extractLiveCapabilities(live) : null;
    const status = listed ? liveEntryStatus(live, caps) : 'off';
    if (status === 'off' && !includeOffline) return;
    seenSlugs.add(media.id.toLowerCase());
    items.push({
      id: media.id,
      serveId: media.id,
      aliases: listed && Array.isArray(live.aliases) ? live.aliases.filter(Boolean) : [],
      name: media.name,
      source: 'router',
      kind: 'stock',
      tee: false,
      modality: media.modality,
      status,
      routableProviders: 0,
      servingProviders: 0,
      slotsFree: null,
      slotsTotal: null,
      maxContextTokens: null,
      demandRank: null,
      tokens24h: 0,
      requests24h: 0,
      minRamGb: null,
      smallestMacGb: null,
      capabilities: [media.modality],
      mediaCaps: listed && live.capabilities && typeof live.capabilities === 'object' ? live.capabilities : null,
      mediaPrice: listed ? mediaPriceFromLive(live) : null,
      mediaPricing: listed && live.pricing && typeof live.pricing === 'object' ? live.pricing : null,
      mediaStudio: true,
      price: null,
      // Video models that take a start frame say so, matching the Start frame pill.
      summary: media.modality === 'video' && listed && live.capabilities?.input_reference === true
        ? 'Video generation from a text prompt or start frame image.'
        : media.summary,
      provenance: null,
    });
  };
  for (const media of MEDIA_MODEL_CATALOG) {
    const live = liveMediaIndex.get(media.id)?.entry || null;
    pushMediaItem(media, live);
  }
  for (const live of liveList) {
    const mod = mediaModelKind(live);
    const id = String(live?.id || '').trim();
    if (!mod || !id || seenSlugs.has(id.toLowerCase())) continue;
    pushMediaItem({
      id,
      name: ROUTER_CANONICAL_ALIASES[id.toLowerCase()]?.name || modelDisplayName(id),
      modality: mod,
      summary: mod === 'video'
        ? 'Video generation from a text prompt.'
        : (live?.capabilities?.edits ? 'Edits an uploaded image from a text prompt.' : 'Image generation from a text prompt.'),
    }, live);
  }

  // 1. Live Apple Silicon models from routability
  const liveApple = liveModelsFromRoutability(routability);
  for (const row of liveApple) {
    const entry = row.entry;
    const slug = entry ? entry.slug : row.modelId;
    const key = slug.toLowerCase();
    seenSlugs.add(key);
    const kind = entry?.kind || (/uncensored|abliterated/i.test(slug) ? 'uncensored' : 'stock');
    const slugIsTee = isTeeModelId(slug);
    const canonKey = (canonicalCatalogId(slug) || slug).toLowerCase();
    const candidateMatch = routerById.get(key) || (isTeeModelId(canonKey) === slugIsTee ? routerById.get(canonKey) : null);
    const rMatch = candidateMatch && (Boolean(candidateMatch.tee) || isTeeModelId(candidateMatch.id)) === slugIsTee
      ? candidateMatch
      : null;
    if (rMatch) mergedRouterIds.add(rMatch.id.toLowerCase());
    const appleDemandRank = minPositiveRank(
      demandRankByKey.get(key),
      isTeeModelId(canonKey) === slugIsTee ? demandRankByKey.get(canonKey) : null,
    );
    items.push({
      id: slug,
      serveId: row.modelId,
      aliases: [...new Set([...(entry?.legacySlugs || []), ...(entry?.serveIds || [])].filter((a) => a.toLowerCase() !== key))],
      name: entry ? entry.name : modelDisplayName(row.modelId),
      source: 'apple_silicon',
      kind,
      tee: Boolean(rMatch?.tee),
      modality: 'text',
      status: row.status,
      routableProviders: row.routableProviders,
      servingProviders: row.servingProviders,
      slotsFree: row.slotsFree,
      slotsTotal: row.slotsTotal,
      maxContextTokens: row.maxContextTokens,
      demandRank: appleDemandRank,
      tokens24h: rMatch?.tokens_24h || 0,
      requests24h: rMatch?.requests_24h || 0,
      minRamGb: entry?.minRamGb ?? null,
      smallestMacGb: entry ? smallestMacForRam(entry.minRamGb) : null,
      capabilities: entry?.capabilities || [],
      price: listPrice(rateCard, slug),
      summary: entry?.summary || 'Open-weight MLX model served by admitted Apple Silicon Macs.',
      provenance: entry?.provenance || null,
    });
  }

  // 2. Malibu Router & NVIDIA TEE models from /v1/stats/router.json (deduped via canonical aliases)
  for (const rm of routerModels) {
    const rawKey = rm.id.toLowerCase();
    if (mergedRouterIds.has(rawKey)) continue;
    const alias = ROUTER_CANONICAL_ALIASES[rawKey];
    const canonicalSlug = alias ? alias.canonicalSlug : canonicalCatalogId(rm.id) || rm.id;
    const key = canonicalSlug.toLowerCase();
    if (seenSlugs.has(key)) {
      const existing = items.find((it) => it.id.toLowerCase() === key);
      if (existing) {
        existing.tokens24h += rm.tokens_24h || 0;
        existing.requests24h += rm.requests_24h || 0;
        existing.demandRank = minPositiveRank(existing.demandRank, rm.demand_rank);
        existing.tee = existing.tee || Boolean(rm.tee);
      }
      continue;
    }
    const liveMatch = hasLiveModelsFeed
      ? lookupLiveModelStrictTee(liveTextIndex, { id: canonicalSlug, serveId: canonicalSlug, aliases: [rm.id] })
      : null;
    const rmStatus = hasLiveModelsFeed
      ? (liveMatch ? liveEntryStatus(liveMatch.entry, liveMatch.caps) : 'off')
      : 'live';
    if (!includeOffline && rmStatus === 'off') continue;

    seenSlugs.add(key);
    const entry = catalogEntryFor(canonicalSlug);
    const kind = rm.uncensored || entry?.kind === 'uncensored' || /uncensored|abliterated/i.test(canonicalSlug)
      ? 'uncensored'
      : 'stock';
    const rmCaps = (rm.capabilities || rm.context_length || rm.max_output_tokens)
      ? extractLiveCapabilities(rm)
      : null;
    items.push({
      id: canonicalSlug,
      serveId: canonicalSlug,
      aliases: rm.id.toLowerCase() !== key ? [rm.id] : [],
      name: alias ? alias.name : (ROUTER_CANONICAL_ALIASES[key]?.name || rm.name),
      source: 'router',
      kind,
      tee: Boolean(rm.tee) || isTeeModelId(canonicalSlug),
      modality: rm.modality || 'text',
      status: rmStatus,
      routableProviders: 0,
      servingProviders: 0,
      slotsFree: null,
      slotsTotal: null,
      maxContextTokens: rmCaps?.contextLength || null,
      maxOutputTokens: rmCaps?.maxOutputTokens || null,
      vision: Boolean(rmCaps?.vision),
      liveCaps: rmCaps,
      demandRank: positiveIntOrNull(rm.demand_rank),
      tokens24h: rm.tokens_24h || 0,
      requests24h: rm.requests_24h || 0,
      minRamGb: null,
      smallestMacGb: null,
      capabilities: rm.modality === 'text' ? ['chat'] : [rm.modality],
      price: listPrice(rateCard, canonicalSlug),
      summary: (Boolean(rm.tee) || isTeeModelId(canonicalSlug))
        ? 'Hardware-isolated confidential compute route on the Malibu TEE router.'
        : `Routed ${rm.modality || 'text'} model on the Malibu AI router.`,
      provenance: entry?.provenance || null,
    });
  }

  // 3. Offline Apple Silicon catalog entries (for /models/ provenance view)
  if (includeOffline) {
    for (const entry of MODEL_CATALOG) {
      const key = entry.slug.toLowerCase();
      if (seenSlugs.has(key)) continue;
      seenSlugs.add(key);
      items.push({
        id: entry.slug,
        serveId: entry.serveIds[0],
        aliases: [...new Set([...(entry.legacySlugs || []), ...entry.serveIds].filter((a) => a.toLowerCase() !== key))],
        name: entry.name,
        source: 'apple_silicon',
        kind: entry.kind,
        tee: false,
        modality: 'text',
        status: 'off',
        routableProviders: 0,
        servingProviders: 0,
        slotsFree: null,
        slotsTotal: null,
        maxContextTokens: null,
        demandRank: null,
        tokens24h: 0,
        requests24h: 0,
        minRamGb: entry.minRamGb,
        smallestMacGb: smallestMacForRam(entry.minRamGb),
        capabilities: entry.capabilities || [],
        price: listPrice(rateCard, entry.slug),
        summary: entry.summary,
        provenance: entry.provenance || null,
      });
    }
  }

  // 4. Direct /v1/models text entries not yet covered by routability, router.json, or MODEL_CATALOG
  for (const live of liveTextList) {
    const rawId = String(live.id || '').trim();
    const rawLower = rawId.toLowerCase();
    const alias = ROUTER_CANONICAL_ALIASES[rawLower] || null;
    const canonicalSlug = alias ? alias.canonicalSlug : (canonicalCatalogId(rawId) || rawId);
    const key = canonicalSlug.toLowerCase();
    if (seenSlugs.has(key)) continue;
    const caps = extractLiveCapabilities(live);
    const st = liveEntryStatus(live, caps);
    if (st === 'off' && !includeOffline) continue;
    seenSlugs.add(key);
    const catEntry = catalogEntryFor(canonicalSlug);
    const isApple = live.owned_by === 'macprovider' || (!live.routed && !live.owned_by && Boolean(catEntry));
    const tee = isTeeModelId(canonicalSlug);
    const kind = catEntry?.kind || (/uncensored|abliterated|dolphin/i.test(canonicalSlug) ? 'uncensored' : 'stock');
    const aliases = [...new Set([
      ...(rawLower !== key ? [rawId] : []),
      ...(Array.isArray(live.aliases) ? live.aliases.map((a) => String(a || '').trim()).filter((a) => a && a.toLowerCase() !== key) : []),
    ])];
    items.push({
      id: canonicalSlug,
      serveId: canonicalSlug,
      aliases,
      name: alias?.name || ROUTER_CANONICAL_ALIASES[key]?.name || catEntry?.name || modelDisplayName(canonicalSlug),
      source: isApple ? 'apple_silicon' : 'router',
      kind,
      tee,
      modality: 'text',
      status: st,
      routableProviders: 0,
      servingProviders: 0,
      slotsFree: null,
      slotsTotal: null,
      maxContextTokens: caps.contextLength || null,
      maxOutputTokens: caps.maxOutputTokens || null,
      vision: caps.vision,
      liveCaps: caps,
      demandRank: null,
      tokens24h: 0,
      requests24h: 0,
      minRamGb: catEntry?.minRamGb ?? null,
      smallestMacGb: catEntry ? smallestMacForRam(catEntry.minRamGb) : null,
      capabilities: ['chat'],
      price: listPrice(rateCard, canonicalSlug),
      summary: tee
        ? 'Hardware-isolated confidential compute route on the Malibu TEE router.'
        : (isApple ? (catEntry?.summary || 'Open-weight MLX model served by admitted Apple Silicon Macs.') : 'Routed text model on the Malibu AI router.'),
      provenance: catEntry?.provenance || null,
    });
  }

  const enriched = enrichPublicCatalogWithLiveModels(items, liveModels);
  const finalItems = includeOffline ? enriched : enriched.filter((it) => it.status !== 'off');

  finalItems.sort(compareModelsByDemand);

  return finalItems;
}

function canonicalPricingKey(slug) {
  return String(slug || '').toLowerCase().replace(/^[^/]+\//, '').replace(/^google-/, '');
}

// Complete pricing catalog merging live Apple Silicon routability, signed MLX
// entries, live Router/TEE models, live /v1/models capabilities, and every
// distinct model row from rateCard.
export function buildPricingCatalog({ routability, routerStats, rateCard, liveModels = null } = {}) {
  const items = buildUnifiedCatalog({ routability, routerStats, rateCard, liveModels, includeOffline: true });
  const seenKeys = new Set();
  for (const it of items) {
    seenKeys.add(it.id.toLowerCase());
    seenKeys.add(canonicalPricingKey(it.id));
  }

  const rateSources = { ...OFFICIAL_PHASE_A_ROUTER_RATES, ...(rateCard?.rows || {}) };
  for (const slug of Object.keys(rateSources)) {
    if (slug === 'default') continue;
    const lower = slug.toLowerCase();
    const canon = canonicalPricingKey(slug);
    const displaySlug = canonicalCatalogId(slug) || slug;
    const displayLower = displaySlug.toLowerCase();
    const displayCanon = canonicalPricingKey(displaySlug);
    if (
      seenKeys.has(lower)
      || seenKeys.has(canon)
      || seenKeys.has(displayLower)
      || seenKeys.has(displayCanon)
    ) continue;
    seenKeys.add(lower);
    seenKeys.add(canon);
    seenKeys.add(displayLower);
    seenKeys.add(displayCanon);

    const price = listPrice(rateCard, slug) || listPrice(rateCard, displaySlug);
    const kind = /uncensored|abliterated|dolphin/i.test(displaySlug) ? 'uncensored' : 'stock';
    const isAppleMlx = Boolean(catalogEntryFor(displaySlug)) || /-mlx\b/i.test(displaySlug);
    const isTee = /-tee$/i.test(displaySlug);
    const source = isAppleMlx ? 'apple_silicon' : 'router';
    items.push({
      id: displaySlug,
      serveId: displaySlug,
      aliases: lower !== displayLower ? [slug] : [],
      name: ROUTER_CANONICAL_ALIASES[lower]?.name || modelDisplayName(displaySlug),
      source,
      kind,
      tee: isTee,
      modality: 'text',
      status: 'off',
      routableProviders: 0,
      servingProviders: 0,
      slotsFree: null,
      slotsTotal: null,
      maxContextTokens: null,
      demandRank: null,
      tokens24h: 0,
      requests24h: 0,
      minRamGb: null,
      smallestMacGb: null,
      capabilities: ['chat'],
      price,
      summary: isTee
        ? 'Hardware-isolated confidential compute route on the Malibu TEE router. Requires an RFC 9458 EHBP client (plain HTTPS returns 400 ehbp_required).'
        : (source === 'router'
          ? 'Routed model with published per-token pricing on the Malibu AI router.'
          : 'Listed open-weight MLX model with published per-token pricing on Apple Silicon nodes.'),
      provenance: null,
    });
  }

  const enrichedItems = enrichPublicCatalogWithLiveModels(items, liveModels);
  // Media studio models are listed with or without a published price.
  const pricedItems = enrichedItems.filter((it) => it.price != null || it.mediaStudio);

  pricedItems.sort(compareModelsByDemand);

  return pricedItems;
}

// The live text model behind a /models/<slug>/ page that has no listed price
// (Auto, free models), or null. Matches ids in the /v1/models feed only, never
// aliases, so it cannot stand in for a priced or media model.
export function findUnpricedLiveModel(feeds, slug) {
  const data = feeds.liveModels?.data;
  const raw = String(slug || '').trim().toLowerCase();
  if (!raw || !Array.isArray(data)) return null;
  const idOf = (entry) => String(entry?.id || '').trim().toLowerCase();
  const matches = data.filter((entry) => idOf(entry)
    && !isMediaModelEntry(entry)
    && (idOf(entry) === raw || modelPageSlug(idOf(entry)) === raw));
  const entry = matches.find((e) => idOf(e) === raw)
    || matches.find((e) => idOf(e) === `malibu/${raw}`)
    || matches[0];
  if (!entry) return null;
  const id = idOf(entry);
  const items = buildUnifiedCatalog({ ...feeds, includeOffline: false });
  const item = items.find((it) => it.id.toLowerCase() === id)
    || items.find((it) => it.id.toLowerCase() === canonicalCatalogId(id));
  if (!item || item.mediaStudio || item.modality !== 'text') return null;
  // From this entry itself: catalog matching also goes through aliases.
  return { ...item, freeAccess: parseFreeAccess(entry) };
}

export function unifiedModelMatchesFilter(item, filter = 'all', query = '', liveOnly = false) {
  if (liveOnly && item.status === 'off') return false;
  if (filter === 'free' && !item.freeAccess) return false;
  if (filter === 'discounted' && !(resolvePriceComparison(item.id, item.price, canonicalCatalogId).discountPct > 0)) return false;
  if (filter === 'uncensored' && item.kind !== 'uncensored') return false;
  if (filter === 'tee' && !item.tee) return false;
  if (filter === 'apple_silicon' && item.source !== 'apple_silicon') return false;
  if (filter === 'router' && item.source !== 'router') return false;
  if (['text', 'image', 'video'].includes(filter) && item.modality !== filter) return false;

  const q = String(query || '').trim().toLowerCase();
  if (!q) return true;
  const hay = [
    item.name,
    item.id,
    item.serveId,
    ...(Array.isArray(item.aliases) ? item.aliases : []),
    item.summary,
    item.kind,
    item.modality,
    item.tee ? 'tee nvidia confidential' : '',
    item.freeAccess ? `free daily free ${item.freeAccess.tierLabel || ''}` : '',
    item.source === 'apple_silicon' ? 'apple silicon mac mlx' : 'malibu router',
    item.provenance?.weights || '',
    item.provenance?.mlx || '',
    item.provenance?.base || '',
    item.provenance?.license || '',
  ].join(' ').toLowerCase();
  return hay.includes(q);
}

// The model ID the developer snippets use: prefers a live uncensored Apple
// Silicon model, then a live uncensored Router model, then any live model,
// otherwise the catalog uncensored GLM.
export function snippetModelId(routability, routerStats = null) {
  const live = liveModelsFromRoutability(routability).filter((row) => row.status === 'live');
  const pick = live.find((row) => row.entry?.kind === 'uncensored') || live[0];
  if (pick) return pick.entry?.slug || canonicalCatalogId(pick.modelId) || pick.modelId;
  const routerModels = normalizeRouterModels(routerStats?.models);
  const routerPick = routerModels.find((m) => m.uncensored && m.modality === 'text')
    || routerModels.find((m) => m.modality === 'text');
  if (routerPick) return canonicalCatalogId(routerPick.id) || routerPick.id;
  return MODEL_CATALOG[0].slug;
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function statusPill(item) {
  if (item.source === 'router') {
    const tipAttr = item.tee
      ? ' title="Requires an RFC 9458 EHBP client (npx @malibu-ai/sdk proxy, @malibu-ai/sdk, or the Malibu iOS App). Plain HTTPS returns 400 ehbp_required."'
      : '';
    if (item.status === 'live') {
      const label = item.tee ? 'Live · NVIDIA TEE' : 'Live · Router';
      return `<span class="model-status" data-status="live"${tipAttr}>${escapeHtml(label)}</span>`;
    }
    const label = item.tee ? 'TEE Router · Listed' : 'Malibu Router · Listed';
    return `<span class="model-status" data-status="off"${tipAttr}>${escapeHtml(label)}</span>`;
  }
  if (item.status === 'live') {
    const who = item.servingProviders === 1 ? '1 Mac' : `${item.servingProviders} Macs`;
    return `<span class="model-status" data-status="live">Live now · ${escapeHtml(who)}</span>`;
  }
  if (item.status === 'busy') {
    return '<span class="model-status" data-status="busy">Serving · all slots busy</span>';
  }
  return '<span class="model-status" data-status="off">No Mac serving right now</span>';
}

function kindBadge(kind) {
  if (kind === 'uncensored') return '<span class="model-kind" data-kind="uncensored">Uncensored</span>';
  if (kind === 'stock') return '<span class="model-kind" data-kind="stock">Stock</span>';
  return '';
}

function routeBadgesHtml(item) {
  const parts = [kindBadge(item.kind)];
  if (item.source === 'apple_silicon') {
    parts.push('<span class="route-pill route-pill--mac">Apple Silicon</span>');
  } else if (item.tee) {
    parts.push('<span class="route-pill route-pill--tee" title="Hardware-attested Intel TDX and NVIDIA TEE route">NVIDIA TEE</span>');
    parts.push('<span class="route-pill route-pill--ehbp" title="Requires an RFC 9458 EHBP client (npx @malibu-ai/sdk proxy, @malibu-ai/sdk, or the Malibu iOS App). Plain HTTPS returns 400 ehbp_required.">EHBP required</span>');
  } else {
    parts.push('<span class="route-pill route-pill--router">Malibu Router</span>');
  }
  if (item.modality && item.modality !== 'text') {
    parts.push(`<span class="route-pill">${escapeHtml(item.modality)}</span>`);
  }
  return parts.filter(Boolean).join('');
}

function listPriceText(price, item = null) {
  if (item && (item.modality === 'image' || item.modality === 'video')) return item.status === 'off' ? '—' : mediaPriceText(item.mediaPrice);
  if (!price) return 'See rate card';
  return `${price.prompt} in · ${price.completion} out / 1M`;
}

function parseUsdNum(usdStr) {
  if (!usdStr) return NaN;
  const n = Number(String(usdStr).replace(/^\$/, ''));
  return Number.isFinite(n) ? n : NaN;
}

function itemSearchBlob(item) {
  const p = item.provenance;
  const lc = item.liveCaps;
  return [
    item.name,
    item.id,
    item.serveId,
    ...(Array.isArray(item.aliases) ? item.aliases : []),
    item.summary,
    item.kind,
    item.modality,
    item.tee ? 'tee nvidia confidential' : '',
    item.freeAccess ? `free daily free ${item.freeAccess.tierLabel || ''}` : '',
    item.source === 'apple_silicon' ? 'apple silicon mac mlx' : 'malibu router',
    lc?.vision || item.vision ? 'vision image input multimodal' : '',
    lc?.tools ? 'tools function calling' : '',
    lc?.customTools ? 'custom tools' : '',
    lc?.reasoning ? `reasoning ${(lc.supportedReasoningEfforts || []).join(' ')}` : '',
    p?.weights || '',
    p?.mlx || '',
    p?.base || '',
    p?.license || '',
  ].join(' ').toLowerCase();
}

export function renderPublicCapabilityBadgesHtml(item, { detailed = false } = {}) {
  const mod = item?.modality || 'text';
  if (mod === 'image' || mod === 'video') {
    const label = mod === 'image' ? 'Image generation' : 'Video generation';
    const mc = item?.mediaCaps && typeof item.mediaCaps === 'object' ? item.mediaCaps : null;
    const pills = [`<span class="pub-cap-pill pub-cap-pill--mod">${escapeHtml(label)}</span>`];
    if (mc?.edits === true) {
      pills.push('<span class="pub-cap-pill" title="Accepts an image to edit">Edits</span>');
    }
    if (mc?.input_reference === true) {
      pills.push('<span class="pub-cap-pill" title="Accepts a start frame image">Start frame</span>');
    }
    return pills.length === 1 ? pills[0] : `<div class="pub-cap-list">${pills.join('')}</div>`;
  }

  const lc = item?.liveCaps && typeof item.liveCaps === 'object' ? item.liveCaps : null;
  const fallbackCaps = new Set(Array.isArray(item?.capabilities) ? item.capabilities.map((c) => String(c || '').toLowerCase()) : []);
  const ctx = lc?.contextLength || item?.maxContextTokens || 0;
  const maxOut = lc?.maxOutputTokens || item?.maxOutputTokens || 0;
  const hasVision = Boolean(lc ? lc.vision : (item?.vision === true || fallbackCaps.has('vision')));
  const hasTools = Boolean(lc ? lc.tools : fallbackCaps.has('tools'));
  const hasCustomTools = Boolean(lc?.customTools);
  const efforts = lc ? normalizeReasoningEfforts(lc.supportedReasoningEfforts) : [];
  const hasReasoning = Boolean(lc ? (lc.reasoning && efforts.length > 0) : fallbackCaps.has('reasoning'));

  const parts = [];
  if (ctx > 0) {
    const ctxTitle = maxOut > 0
      ? `Context window: ${ctx.toLocaleString('en-US')} tokens, max output: ${maxOut.toLocaleString('en-US')} tokens`
      : `Context window: ${ctx.toLocaleString('en-US')} tokens`;
    parts.push(`<span class="pub-cap-pill pub-cap-pill--ctx" title="${escapeHtml(ctxTitle)}">${escapeHtml(formatContextWindow(ctx))} ctx</span>`);
  }
  if (maxOut > 0) {
    parts.push(`<span class="pub-cap-pill pub-cap-pill--out" title="Max output: ${escapeHtml(maxOut.toLocaleString('en-US'))} tokens">${escapeHtml(formatContextWindow(maxOut))} out</span>`);
  }
  if (hasVision) {
    parts.push('<span class="pub-cap-pill pub-cap-pill--vision" title="Supports image / vision input">Vision</span>');
  }
  if (hasTools) {
    parts.push('<span class="pub-cap-pill pub-cap-pill--tools" title="Supports function tool calling">Tools</span>');
  }
  if (hasCustomTools) {
    parts.push('<span class="pub-cap-pill pub-cap-pill--custom" title="Supports native custom tool calling">Custom tools</span>');
  }
  if (hasReasoning) {
    const label = detailed && efforts.length ? formatReasoningEffortsLabel(efforts) : 'Reasoning';
    const tip = efforts.length
      ? `Supported reasoning_effort: ${efforts.join(', ')}`
      : 'Supports reasoning';
    parts.push(`<span class="pub-cap-pill pub-cap-pill--reasoning" title="${escapeHtml(tip)}">${escapeHtml(label)}</span>`);
  }
  if (!parts.length) {
    return '<span class="pricing-mod-badge" title="Text">T</span>';
  }
  return `<div class="pub-cap-list">${parts.join('')}</div>`;
}

function detailsHtmlFor(item) {
  const p = item.provenance;
  if (!p) return '';
  let provRows = '';
  if (p.weights) {
    provRows += `<dt>Weights</dt><dd>${hfLink(p.weights)}${p.weightsNote ? `<br><span class="note">${escapeHtml(p.weightsNote)}</span>` : ''}</dd>`;
  }
  if (p.mlx) {
    const revNote = p.revision ? ` · revision <code>${escapeHtml(p.revision.slice(0, 12))}</code>` : '';
    provRows += `<dt>MLX build</dt><dd>${hfLink(p.mlx)}${p.mlxNote || revNote ? `<br><span class="note">${escapeHtml(p.mlxNote || '')}${revNote}</span>` : ''}</dd>`;
  }
  if (p.base) {
    provRows += `<dt>Base model</dt><dd>${hfLink(p.base)}</dd>`;
  }
  if (p.license) {
    provRows += `<dt>License</dt><dd>${escapeHtml(p.license)}</dd>`;
  }
  return provRows
    ? `<details class="model-provenance"><summary>Weights, MLX build &amp; license</summary><dl class="model-provenance-dl">${provRows}</dl></details>`
    : '';
}

function factRows(item) {
  let html = '';
  if (item.source === 'apple_silicon' && item.minRamGb != null) {
    const gb = item.smallestMacGb;
    html += `<dt>Fits</dt><dd>${escapeHtml(gb ? `Macs with ${gb} GB+ memory` : 'Needs cluster memory')}</dd>`;
  } else if (item.source === 'router') {
    html += `<dt>Privacy</dt><dd>${escapeHtml(item.tee ? 'Hardware TEE enclave' : 'Malibu Router endpoint')}</dd>`;
    if (item.tokens24h > 0) {
      html += `<dt>24h</dt><dd>${escapeHtml(compactNum(item.tokens24h))} tok routed</dd>`;
    }
  }
  html += `<dt>List</dt><dd>${escapeHtml(listPriceText(item.price, item))}</dd>`;
  html += `<dt>Quota</dt><dd class="model-free">${escapeHtml(item.source === 'apple_silicon' ? '1M/day on Community pool (eligible accounts)' : 'Pay-as-you-go API rate')}</dd>`;
  return html;
}

function teeShieldSvg() {
  return '<span class="pricing-tee-shield" title="NVIDIA TEE attested. EHBP required: use npx @malibu-ai/sdk proxy, @malibu-ai/sdk, or the Malibu iOS App. Plain HTTPS returns 400 ehbp_required." aria-label="NVIDIA TEE attested">'
    + '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z"/><polyline points="9 12 11 14 15 10"/>'
    + '</svg></span>';
}

export function isConsoleRoutable(item) {
  return item.source === 'apple_silicon' && item.status === 'live' && item.modality === 'text';
}

function formatPriceCell(current, original, extraClass = '') {
  if (!current) return '<span class="pricing-price-muted">—</span>';
  if (original) {
    return `<span class="pricing-price-pair"><s class="pricing-price-orig">${escapeHtml(original)}</s><span class="pricing-price-sale">${escapeHtml(current)}</span></span>`;
  }
  return `<span class="pricing-price-main${extraClass ? ` ${extraClass}` : ''}">${escapeHtml(current)}</span>`;
}

export function formatPlanPillHtml(cmp) {
  if (!cmp?.planBest || !(cmp.planDiscountPct > 0)) return '';
  const suffix = cmp.planBaseline ? ` (vs ${escapeHtml(cmp.planBaseline)})` : '';
  return `<a class="pricing-plan-pill" href="/plans/">-${cmp.planDiscountPct}% on Plans${suffix}</a>`;
}

function renderDiscountBadgeHtml(cmp, { greenBadgeOnly = false, fallbackLabel = '', extraLabel = '' } = {}) {
  if (greenBadgeOnly) {
    if (cmp.discountPct > 0) {
      const extra = extraLabel ? `<span class="pricing-neutral-pill">${escapeHtml(extraLabel)}</span>` : '';
      return `<div class="pricing-discount-stack"><span class="pricing-discount-pill">-${cmp.discountPct}%</span>${extra}</div>`;
    }
    if (fallbackLabel) {
      return `<div class="pricing-discount-stack"><span class="pricing-neutral-pill">${escapeHtml(fallbackLabel)}</span></div>`;
    }
    return '<span class="pricing-price-muted">-</span>';
  }
  if (cmp.discountPct > 0) {
    const planLink = cmp.planDiscountPct && cmp.planDiscountPct > cmp.discountPct
      ? formatPlanPillHtml(cmp)
      : '';
    return `<div class="pricing-discount-stack"><span class="pricing-discount-pill">-${cmp.discountPct}%</span><span class="pricing-discount-sub">vs ${escapeHtml(cmp.benchmarkBasis)}</span>${planLink}</div>`;
  }
  if (cmp.planBest && cmp.planDiscountPct > 0) {
    const planRatesHtml = cmp.planBestPrompt && cmp.planBestCompletion
      ? `<span class="pricing-discount-sub">${escapeHtml(cmp.planBestPrompt)}/${escapeHtml(cmp.planBestCompletion)}</span>`
      : '';
    return `<div class="pricing-discount-stack">${formatPlanPillHtml(cmp)}${planRatesHtml}</div>`;
  }
  return '<span class="pricing-price-muted">-</span>';
}

function renderPricingRow(item, opts = {}) {
  const {
    rowClass = 'pricing-row',
    includeDetails = false,
    includeCapabilities = false,
    includeConsoleAction = false,
    telemetryStrip = null,
    filterTags = '',
    discountLabel = 'vs Reference',
    greenBadgeOnly = false,
    priceComparison = null,
    fallbackDiscountLabel = '',
    extraDiscountLabel = '',
    neutralCatalogDot = false,
    defaultOrder = null,
  } = opts;

  const pageHref = modelPageHref(item);
  const badge = modelFamilyBadge(item);
  const logo = modelFamilyLogo(item);
  const monogramHtml = logo
    ? `<span class="pricing-monogram pricing-monogram--logo" data-family="${escapeHtml(badge.family)}" aria-hidden="true"><img class="pricing-monogram-img${logo.lift ? ' bcl-logo-img--lift' : ''}" src="${escapeHtml(logo.src)}" alt="" width="18" height="18" loading="lazy" decoding="async" /></span>`
    : `<span class="pricing-monogram" data-family="${escapeHtml(badge.family)}" aria-hidden="true">${escapeHtml(badge.letter)}</span>`;
  const detailsHtml = includeDetails ? detailsHtmlFor(item) : '';
  const searchBlob = itemSearchBlob(item);
  const inNum = parseUsdNum(item.price?.prompt);
  const outNum = parseUsdNum(item.price?.completion);
  const cacheNum = parseUsdNum(item.price?.cached);
  const priceAttr = Number.isFinite(outNum) ? outNum : 99999;
  const priceInAttr = Number.isFinite(inNum) ? inNum : 99999;

  const cmp = priceComparison || resolvePriceComparison(item.id, item.price, canonicalCatalogId);
  const showRef = cmp.discountPct > 0;
  const inputCell = formatPriceCell(item.price?.prompt, showRef ? cmp.officialPrompt : null);
  const outputCell = formatPriceCell(item.price?.completion, showRef ? cmp.officialCompletion : null, 'pricing-price-out');
  const cachedCell = formatPriceCell(item.price?.cached, showRef ? item.price?.originalCached : null);
  const discountCell = renderDiscountBadgeHtml(cmp, { greenBadgeOnly, fallbackLabel: fallbackDiscountLabel, extraLabel: extraDiscountLabel });

  const liveDot = item.status === 'live'
    ? '<span class="pricing-live-dot" title="Live now" aria-label="Live now"></span>'
    : (neutralCatalogDot
      ? '<span class="pricing-catalog-dot" aria-hidden="true"></span>'
      : (item.status === 'busy' ? '<span class="pricing-busy-dot" title="Slots busy" aria-label="Slots busy"></span>' : ''));
  const shield = item.tee ? teeShieldSvg() : '';
  const ehbpBadge = item.tee
    ? '<span class="pricing-ehbp-pill" title="Requires an RFC 9458 EHBP client (npx @malibu-ai/sdk proxy, @malibu-ai/sdk, or the Malibu iOS App). Plain HTTPS returns 400 ehbp_required.">EHBP required</span>'
    : '';
  const freeBadge = item.freeAccess
    ? `<span class="pricing-free-pill" title="${escapeHtml(freeModelBadgeLabel(item.freeAccess))}">FREE</span>`
    : '';

  const mod = item.modality || 'text';
  const capabilitiesCell = includeCapabilities ? renderPublicCapabilityBadgesHtml(item) : '';
  const consoleLinkHtml = includeConsoleAction && (mod === 'text' || (item.mediaStudio && item.status !== 'off'))
    ? `<a class="pricing-console-link" href="${escapeHtml(consoleTryHref(item))}" aria-label="Try ${escapeHtml(item.name)} in Console">Try in Console</a>`
    : '';
  // Media prices are per image or per second, not per token: one cell
  // across the three token columns, with its unit spelled out.
  const priceCellsHtml = item.mediaStudio
    ? `<td class="pricing-cell-num pricing-cell-media" colspan="3" data-label="Price">${formatPriceCell(listPriceText(null, item))}</td>`
    : `<td class="pricing-cell-num" data-label="Input">${inputCell}</td>`
      + `<td class="pricing-cell-num" data-label="Output">${outputCell}</td>`
      + `<td class="pricing-cell-num" data-label="Cached input">${cachedCell}</td>`;
  const trailingCapsHtml = includeCapabilities
    ? `<td class="pricing-cell-num pricing-cell-caps" data-label="Capabilities">${capabilitiesCell}</td>`
    : '';

  return `<tr class="${escapeHtml(rowClass)}"`
    + (filterTags ? ` data-route-tags="${escapeHtml(filterTags)}"` : '')
    + ` data-model-href="${escapeHtml(pageHref)}"`
    + ` data-model-slug="${escapeHtml(item.id)}"`
    + ` data-model-name="${escapeHtml(item.name)}"`
    + ` data-source="${escapeHtml(item.source)}"`
    + ` data-kind="${escapeHtml(item.kind)}"`
    + ` data-tee="${item.tee ? 'true' : 'false'}"`
    + ` data-free="${item.freeAccess ? 'true' : 'false'}"`
    + (item.freeAccess?.minTier ? ` data-free-tier="${escapeHtml(item.freeAccess.minTier)}"` : '')
    + ` data-modality="${escapeHtml(item.modality)}"`
    + ` data-live="${item.status !== 'off' ? 'true' : 'false'}"`
    + ` data-ram="${item.minRamGb ?? 99999}"`
    + ` data-price="${priceAttr}"`
    + ` data-price-in="${priceInAttr}"`
    + ` data-price-in-num="${Number.isFinite(inNum) ? inNum : ''}"`
    + ` data-price-out-num="${Number.isFinite(outNum) ? outNum : ''}"`
    + ` data-price-cache-num="${Number.isFinite(cacheNum) ? cacheNum : ''}"`
    + (item.price?.memberDiscountBps
      ? ' data-member-price="true"'
        + ` data-payg-in-num="${escapeHtml(String(parseUsdNum(item.price.payg?.prompt)))}"`
        + ` data-payg-out-num="${escapeHtml(String(parseUsdNum(item.price.payg?.completion)))}"`
        + ` data-payg-cache-num="${item.price.payg?.cached ? escapeHtml(String(parseUsdNum(item.price.payg.cached))) : ''}"`
      : '')
    + ` data-discount="${cmp.discountPct || 0}"`
    + ` data-vol="${item.tokens24h || 0}"`
    + (defaultOrder != null ? ` data-default-order="${defaultOrder}"` : '')
    + ` data-search="${escapeHtml(searchBlob)}">`
    + `<td class="pricing-cell-model" data-label="Model">`
    + `<div class="pricing-model-cell-flex">`
    + monogramHtml
    + `<div class="pricing-model-stack">`
    + `<div class="pricing-model-top">`
    // One "*" by the name marks every price in the row (input, output, cached);
    // the wrapper keeps it on the name's last line.
    + `<span class="pricing-model-name"><a class="pricing-row-link" href="${escapeHtml(pageHref)}">${escapeHtml(item.name)}</a>${memberPriceMarkHtml(item.price)}</span>`
    + `${liveDot}${shield}${ehbpBadge}${freeBadge}`
    + `</div>`
    + `<button type="button" class="pricing-id-copy" data-copy-id="${escapeHtml(item.id)}" aria-label="Copy model ID ${escapeHtml(item.id)}" title="Click to copy model ID">`
    + `<code class="pricing-id-code">${escapeHtml(item.id)}</code>${copyIconSvg()}<span class="pricing-copied-tag" aria-hidden="true">Copied</span>`
    + `</button>`
    + (typeof telemetryStrip === 'function' ? telemetryStrip(item, 'pricing-telemetry') : '')
    + detailsHtml
    + `</div>`
    + `</div>`
    + `</td>`
    + priceCellsHtml
    + `<td class="pricing-cell-num pricing-cell-discount" data-label="${escapeHtml(discountLabel)}">${discountCell}</td>`
    + trailingCapsHtml
    + `<td class="pricing-cell-action">${consoleLinkHtml}<a class="pricing-row-chevron" href="${escapeHtml(pageHref)}" aria-label="View ${escapeHtml(item.name)} details">›</a></td>`
    + `</tr>`;
}

// renderHomeModelRow is one row of the homepage model table (6 columns: model,
// input, output, cached input, vs official prices, link). The /uncensored/
// pages use the same row; badgeLabel adds a pill there, beside any discount.
export function renderHomeModelRow(item, { badgeLabel = '', defaultOrder = null } = {}) {
  const cmp = resolvePriceComparison(item.id, item.price, canonicalCatalogId);
  const filterTags = [
    item.source,
    item.kind,
    item.modality,
    item.tee ? 'tee' : '',
    cmp.discountPct > 0 ? 'discounted' : '',
  ].filter(Boolean).join(' ');
  return renderPricingRow(item, {
    rowClass: 'pricing-row home-model-row',
    includeDetails: false,
    filterTags,
    discountLabel: 'vs Official prices',
    greenBadgeOnly: true,
    priceComparison: cmp,
    extraDiscountLabel: badgeLabel,
    fallbackDiscountLabel: badgeLabel || (item.tee ? 'NVIDIA TEE' : (item.kind === 'uncensored' ? 'Uncensored' : 'Direct rate')),
    defaultOrder,
  });
}

export function renderHomeModelRows(routability, rateCard, routerStats = null, liveModels = null) {
  const allLive = buildUnifiedCatalog({ routability, routerStats, rateCard, liveModels, includeOffline: false });
  const hasPricedRows = allLive.some((it) => it.price != null || it.mediaStudio);
  const rows = [...(hasPricedRows ? allLive.filter((it) => it.price != null || it.mediaStudio) : allLive)]
    .sort(compareModelsByDemand);
  if (!rows.length) {
    return '<tr class="home-models-empty-row"><td colspan="6" class="home-models-empty-cell">No model is taking network requests at this moment. Inspect <a href="/models/">the full model catalog</a> or <a href="/network/">live network status</a>.</td></tr>';
  }
  return rows.map((item, idx) => renderHomeModelRow(item, { defaultOrder: idx })).join('');
}

function hfLink(repo) {
  return `<a href="https://huggingface.co/${escapeHtml(repo)}" rel="noopener" target="_blank"><code>${escapeHtml(repo)}</code></a>`;
}

function copyIconSvg() {
  return '<span class="copy-icon-stack" aria-hidden="true">'
    + '<svg class="icon-copy" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="5" width="9" height="9" rx="1.6"/><path d="M3 11H2.6A1.6 1.6 0 0 1 1 9.4V2.6A1.6 1.6 0 0 1 2.6 1h6.8A1.6 1.6 0 0 1 11 2.6V3"/></svg>'
    + '<svg class="icon-check" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5L6.5 12L13 4.5"/></svg>'
    + '</span>';
}

// telemetryStrip(item, className) returns the live-telemetry strip HTML
// (see src/models-stats.mjs). Passed in rather than imported to keep this
// module free of a cycle with models-stats.mjs.
export function renderModelCards(routability, rateCard, routerStats = null, liveModels = null, telemetryStrip = null) {
  const items = buildPricingCatalog({ routability, routerStats, rateCard, liveModels });
  return items.map((item, idx) => {
    const consoleHref = consoleTryHref(item);
    const isTextModel = (item.modality || 'text') === 'text';
    const privacyHtml = item.source === 'router'
      ? (item.tee
        ? 'Hardware-isolated NVIDIA TEE enclave. Requires an RFC 9458 EHBP client (<a href="/docs/cli/malibu-proxy">npx @malibu-ai/sdk proxy</a>, <code>@malibu-ai/sdk</code>, or the Malibu iOS App); plain HTTPS returns <code>400 ehbp_required</code>.'
        : 'Routed endpoint (check Privacy Policy)')
      : 'Local Mac app stays local; network Macs see plaintext';

    const detailsHtml = detailsHtmlFor(item);
    const searchBlob = itemSearchBlob(item);
    const parsedOut = parseUsdNum(item.price?.completion);
    const parsedIn = parseUsdNum(item.price?.prompt);
    const priceAttr = Number.isFinite(parsedOut) ? parsedOut : 99999;
    const priceInAttr = Number.isFinite(parsedIn) ? parsedIn : 99999;
    const ctx = item.liveCaps?.contextLength || item.maxContextTokens || 0;
    const maxOut = item.liveCaps?.maxOutputTokens || item.maxOutputTokens || 0;
    const limitsText = ctx > 0
      ? `${formatContextWindow(ctx)} ctx${maxOut > 0 ? ` · ${formatContextWindow(maxOut)} max out` : ''}`
      : '';

    const cmp = resolvePriceComparison(item.id, item.price, canonicalCatalogId);
    const showRef = cmp.discountPct > 0;
    const cardPriceHtml = item.price && !(item.modality === 'image' || item.modality === 'video')
      ? `${showRef && cmp.officialPrompt && cmp.officialCompletion ? `<s class="pricing-price-orig">${escapeHtml(cmp.officialPrompt)} / ${escapeHtml(cmp.officialCompletion)}</s> ` : ''}`
        + `<span class="pricing-price-sale">${escapeHtml(item.price.prompt)} in · ${escapeHtml(item.price.completion)} out / 1M</span>`
        + (item.price?.cached ? ` · ${escapeHtml(item.price.cached)} cached` : '')
        + memberPriceMarkHtml(item.price)
        + (cmp.discountPct > 0 ? ` <span class="pricing-discount-pill">-${cmp.discountPct}% vs ${escapeHtml(cmp.benchmarkBasis)}</span>` : '')
        + (cmp.planBest && cmp.planDiscountPct > 0 ? ` ${formatPlanPillHtml(cmp)}` : '')
      : escapeHtml(listPriceText(item.price, item));

    const pageHref = modelPageHref(item);
    return `<article class="model-card" id="${escapeHtml(item.id.replace(/[^a-z0-9]+/gi, '-'))}"`
      + ` data-model-slug="${escapeHtml(item.id)}"`
      + ` data-model-name="${escapeHtml(item.name)}"`
      + ` data-source="${escapeHtml(item.source)}"`
      + ` data-kind="${escapeHtml(item.kind)}"`
      + ` data-tee="${item.tee ? 'true' : 'false'}"`
      + ` data-modality="${escapeHtml(item.modality)}"`
      + ` data-live="${item.status !== 'off' ? 'true' : 'false'}"`
      + ` data-ram="${item.minRamGb ?? 99999}"`
      + ` data-price="${priceAttr}"`
      + ` data-price-in="${priceInAttr}"`
      + ` data-discount="${cmp.discountPct || 0}"`
      + ` data-vol="${item.tokens24h || 0}"`
      + ` data-default-order="${idx}"`
      + ` data-search="${escapeHtml(searchBlob)}">`
      + `<header class="model-card-head"><div><h3 class="model-card-title"><a class="pricing-row-link" href="${escapeHtml(pageHref)}">${escapeHtml(item.name)}</a></h3><div class="model-badges">${routeBadgesHtml(item)}</div></div></header>`
      + `<p class="model-summary">${escapeHtml(item.summary)}</p>`
      + `<div class="model-live" data-model-live>${statusPill(item)}</div>`
      + `<div class="model-id-bar"><code>${escapeHtml(item.id)}</code>`
      + `<button type="button" class="copy-id-btn" data-copy-id="${escapeHtml(item.id)}" aria-label="Copy model ID ${escapeHtml(item.id)}">${copyIconSvg()}<span class="copy-label">Copy model ID</span></button></div>`
      + '<dl>'
      + `<dt>Privacy</dt><dd>${privacyHtml}</dd>`
      + (item.source === 'apple_silicon' && item.minRamGb != null
        ? `<dt>Mac fit</dt><dd>${escapeHtml(macFitLabel(item.minRamGb))} (floor ${escapeHtml(item.minRamGb)} GB)</dd>`
        : `<dt>Route pool</dt><dd>${escapeHtml(item.tee ? 'NVIDIA TEE confidential compute' : 'Malibu AI Router')} · ${escapeHtml(item.modality)}</dd>`)
      + (limitsText ? `<dt>Limits</dt><dd class="model-limits-val">${escapeHtml(limitsText)}</dd>` : '')
      + (item.tokens24h > 0
        ? `<dt>24h volume</dt><dd>${escapeHtml(compactNum(item.tokens24h))} tokens · ${escapeHtml(compactNum(item.requests24h))} req</dd>`
        : '')
      + (item.slotsTotal != null && item.slotsTotal > 0
        ? `<dt>Live slots</dt><dd>${escapeHtml(`${item.slotsFree ?? 0}/${item.slotsTotal} free`)}${ctx ? ` · ${escapeHtml(formatContextWindow(ctx))} ctx` : ''}</dd>`
        : '')
      + (typeof telemetryStrip === 'function' ? `<dt>24h speed</dt><dd>${telemetryStrip(item, 'model-card-telemetry')}</dd>` : '')
      + `<dt>${item.price?.memberDiscountBps ? 'Price' : 'List price'}</dt><dd>${cardPriceHtml}</dd>`
      + `<dt>Quota tier</dt><dd class="model-free">${escapeHtml(item.source === 'apple_silicon' ? '1M/day on Community pool (GitHub, wallet, email key, or $1+ deposit)' : 'Pay-as-you-go API rate')}</dd>`
      + `<dt>Capabilities</dt><dd>${renderPublicCapabilityBadgesHtml(item, { detailed: true })}</dd>`
      + '</dl>'
      + detailsHtml
      + `<footer class="model-card-foot"><a class="model-launch-btn" href="${escapeHtml(pageHref)}">Model page →</a>${isTextModel || (item.mediaStudio && item.status !== 'off')
        ? `<a class="model-launch-btn" href="${escapeHtml(consoleHref)}">Try in Console →</a>`
        : '<a class="model-launch-btn model-launch-btn--api" href="/console/keys/">Get API key →</a>'}</footer>`
      + '</article>';
  }).join('');
}

export function renderPricingTable(routability, rateCard, routerStats = null, liveModels = null, telemetryStrip = null) {
  const items = buildPricingCatalog({ routability, routerStats, rateCard, liveModels });
  return items.map((item, idx) => renderPricingRow(item, {
    rowClass: 'pricing-row',
    includeDetails: false,
    includeCapabilities: false,
    includeConsoleAction: false,
    telemetryStrip,
    discountLabel: 'vs Official prices',
    greenBadgeOnly: true,
    neutralCatalogDot: true,
    defaultOrder: idx,
    fallbackDiscountLabel: item.tee ? 'NVIDIA TEE' : (item.kind === 'uncensored' ? 'Uncensored' : 'Direct rate'),
  })).join('');
}

export const AGENT_TOKEN_MIX = Object.freeze({
  cachedPct: 0.97,
  uncachedPct: 0.02,
  outputPct: 0.01,
});

const AGENT_COST_CARD_SPECS = Object.freeze([
  { id: 'deepseek-v4.1-flash', badge: 'Coding flagship' },
  { id: 'glm-5.3-flash-uncensored', badge: '1M free tokens/day' },
  { id: 'deepseek-v4.1-flash-uncensored', badge: 'Uncensored coding' },
  { id: 'deepseek-v4.1-flash-1214-uncensored-tee', requireTee: true, badge: 'Confidential enclave' },
]);

function fmtMixUsd(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '—';
  return `~$${n.toFixed(3)}`;
}

export function buildEstimatorModels(catalog = []) {
  const seenIds = new Set();
  const duplicateIds = new Set();
  const rawList = Array.isArray(catalog) ? catalog : [];
  for (const it of rawList) {
    if (!it?.id) continue;
    const key = String(it.id).toLowerCase();
    if (seenIds.has(key)) duplicateIds.add(key);
    else seenIds.add(key);
  }

  return rawList.map((it) => {
    // The estimator is labelled pay-as-you-go: member models use their payg rates.
    const price = paygPrice(it?.price);
    if (!it?.id || !price?.prompt || !price?.completion) return null;
    const key = String(it.id).toLowerCase();
    if (duplicateIds.has(key)) return null;
    const inRate = parseUsdNum(price.prompt);
    const outRate = parseUsdNum(price.completion);
    if (!Number.isFinite(inRate) || !Number.isFinite(outRate)) return null;
    const parsedCache = price.cached != null ? parseUsdNum(price.cached) : null;
    const cacheRate = parsedCache != null && Number.isFinite(parsedCache) && parsedCache >= 0 ? parsedCache : null;
    return {
      id: it.id,
      serveId: it.serveId || it.id,
      name: it.name,
      tee: Boolean(it.tee),
      inRate,
      outRate,
      cacheRate,
      consoleRoutable: it.status === 'live' && it.modality === 'text',
    };
  }).filter(Boolean);
}

export function computeEstimatorCost(model, { inputM = 0, outputM = 0, cachePct = 0 } = {}) {
  const pctNum = Number(cachePct);
  const clampedPct = Number.isFinite(pctNum) ? Math.max(0, Math.min(100, pctNum)) : 0;
  const inM = Number.isFinite(Number(inputM)) && Number(inputM) >= 0 ? Number(inputM) : 0;
  const outM = Number.isFinite(Number(outputM)) && Number(outputM) >= 0 ? Number(outputM) : 0;
  const cacheFrac = clampedPct / 100;
  const uncachedInM = inM * (1 - cacheFrac);
  const cachedInM = inM * cacheFrac;
  const effectiveCacheRate = model?.cacheRate != null ? model.cacheRate : (model?.inRate || 0);
  const uncachedCost = uncachedInM * (model?.inRate || 0);
  const cachedCost = cachedInM * effectiveCacheRate;
  const outputCost = outM * (model?.outRate || 0);
  const totalCost = uncachedCost + cachedCost + outputCost;
  const baselineNoCacheCost = inM * (model?.inRate || 0) + outputCost;
  const savings = Math.max(0, baselineNoCacheCost - totalCost);
  return {
    uncachedInM,
    cachedInM,
    effectiveCacheRate,
    uncachedCost,
    cachedCost,
    outputCost,
    totalCost,
    savings,
  };
}

export function computeAgentTokenCostCards(catalog = []) {
  const items = Array.isArray(catalog) ? catalog : [];

  const cards = [];
  for (const spec of AGENT_COST_CARD_SPECS) {
    const wantTee = Boolean(spec.requireTee);
    const matching = items.filter((item) => {
      if (!item?.id) return false;
      const id = String(item.id).toLowerCase();
      if (id !== spec.id) return false;
      if (wantTee && !id.endsWith('-tee')) return false;
      return Boolean(item.tee) === wantTee;
    });
    if (matching.length !== 1) continue;
    const item = matching[0];
    // This bar is labelled "live PAYG rates".
    const price = paygPrice(item.price);
    if (!price?.prompt || !price?.completion || price?.cached == null) continue;
    const inRate = parseUsdNum(price.prompt);
    const outRate = parseUsdNum(price.completion);
    const cachedRate = parseUsdNum(price.cached);
    if (!Number.isFinite(inRate) || !Number.isFinite(outRate) || !Number.isFinite(cachedRate) || cachedRate < 0) continue;

    const paygMix = (
      AGENT_TOKEN_MIX.cachedPct * cachedRate
      + AGENT_TOKEN_MIX.uncachedPct * inRate
      + AGENT_TOKEN_MIX.outputPct * outRate
    );

    cards.push({
      id: item.id,
      name: item.name,
      href: modelPageHref(item),
      badge: spec.badge,
      tee: Boolean(item.tee),
      freeDaily: spec.id === 'glm-5.3-flash-uncensored',
      inRate,
      cachedRate,
      outRate,
      paygMix,
    });
  }
  return cards;
}

export function renderAgentTokenCostBar(catalog = []) {
  const cards = computeAgentTokenCostCards(catalog);
  if (!cards.length) return '';
  const maxMix = Math.max(...cards.map((c) => c.paygMix), 0.001);

  const cardsHtml = cards.map((card) => {
    const widthPct = Math.max(8, Math.min(100, Math.round((card.paygMix / maxMix) * 100)));
    const subNote = card.tee
      ? '(PAYG · Intel TDX / TEE)'
      : card.freeDaily
        ? '(PAYG · plus 1M free tokens/day)'
        : '(PAYG · 97/2/1 mix)';
    const rateSummary = `<strong>${escapeHtml(fmtMixUsd(card.paygMix))} / 1M</strong> <span class="agent-cost-sub">${subNote}</span>`;

    return `<article class="agent-cost-card${card.tee ? ' is-tee' : ''}">`
      + `<div class="agent-cost-card-top">`
      + `<a class="agent-cost-name" href="${escapeHtml(card.href)}">${escapeHtml(card.name)}</a>`
      + `<span class="agent-cost-tag">${escapeHtml(card.badge)}</span>`
      + `</div>`
      + `<div class="agent-cost-price">${rateSummary}</div>`
      + `<div class="agent-cost-meter" aria-hidden="true"><span class="agent-cost-meter-fill" style="width:${widthPct}%"></span></div>`
      + `<div class="agent-cost-id"><code>${escapeHtml(card.id)}</code></div>`
      + `</article>`;
  }).join('');

  return `<div class="agent-cost-head">`
    + `<div>`
    + `<div class="pricing-eyebrow">WHAT 1M CODING-AGENT TOKENS COST</div>`
    + `<p class="agent-cost-lead">97% of all tokens cached, 2% uncached input, 1% output at live PAYG rates (<a href="#cost-estimator">Monthly Cost Estimator</a>).</p>`
    + `</div>`
    + `<a href="/plans/" class="agent-cost-plans-link">See Member Tiers (5% to 12% off) →</a>`
    + `</div>`
    + `<div class="agent-cost-grid">${cardsHtml}</div>`;
}

const POPULAR_MODEL_SPECS = Object.freeze([
  { id: 'claude-opus-5.5', logo: '/images/logos/models/claude.svg', label: 'Claude Opus 5.5' },
  { id: 'gpt-6.2-astra', logo: '/images/logos/models/openai.svg', label: 'GPT 6.2 Astra' },
  { id: 'gemini-4-neon', logo: '/images/logos/models/gemini.svg', label: 'Gemini 4 Neon' },
  { id: 'deepseek-v4.1-flash', logo: '/images/logos/models/deepseek.svg', label: 'DeepSeek V4.1 Flash' },
]);

export function computePopularModelCards(catalog = []) {
  const items = Array.isArray(catalog) ? catalog : [];
  const cards = [];
  for (const spec of POPULAR_MODEL_SPECS) {
    const matching = items.filter((item) => {
      if (!item?.id || item.tee) return false;
      const canonical = canonicalCatalogId(String(item.id).trim().toLowerCase());
      return canonical === spec.id;
    });
    if (matching.length !== 1) continue;
    const item = matching[0];
    // The strip carries no member mark, so it compares pay-as-you-go.
    const cmp = resolvePriceComparison(item.id, paygPrice(item.price), canonicalCatalogId);
    if (!(cmp.discountPct > 0)) continue;
    cards.push({
      id: item.id,
      name: spec.label,
      href: modelPageHref(item),
      logo: spec.logo,
      discountPct: cmp.discountPct,
    });
  }
  return cards;
}

export function renderPopularModelsBar(catalog = []) {
  const cards = computePopularModelCards(catalog);
  if (!cards.length) return '';
  const itemsHtml = cards.map((card) => (
    `<a class="popular-model-item" href="${escapeHtml(card.href)}">`
    + `<span class="popular-model-logo"><img src="${escapeHtml(card.logo)}" alt="" width="18" height="18" loading="lazy" decoding="async" /></span>`
    + `<span class="popular-model-name">${escapeHtml(card.name)}</span>`
    + `<span class="pricing-discount-pill">${card.discountPct}% off</span>`
    + `</a>`
  )).join('');

  return `<div class="popular-models-head"><span class="popular-models-title">Popular models</span></div>`
    + `<div class="popular-models-grid">${itemsHtml}</div>`;
}

export function snippets(modelId, systemPrompt = null) {
  const id = modelId;
  const messages = systemPrompt
    ? [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: 'Explain how a stack buffer overflow overwrites a return address.' },
      ]
    : [{ role: 'user', content: 'Explain how a stack buffer overflow overwrites a return address.' }];

  const msgJsonCompact = JSON.stringify(messages);
  const pyMsgs = systemPrompt
    ? `[\n        {"role": "system", "content": ${JSON.stringify(systemPrompt)}},\n        {"role": "user", "content": "Explain how a stack buffer overflow overwrites a return address."},\n    ]`
    : `[{"role": "user", "content": "Explain how a stack buffer overflow overwrites a return address."}]`;
  const tsMsgs = systemPrompt
    ? `[\n    { role: "system", content: ${JSON.stringify(systemPrompt)} },\n    { role: "user", content: "Explain how a stack buffer overflow overwrites a return address." },\n  ]`
    : `[{ role: "user", content: "Explain how a stack buffer overflow overwrites a return address." }]`;

  return {
    curl: `curl ${API_BASE_URL}/chat/completions \\
  -H "Authorization: Bearer $MALIBU_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "${id}",
    "messages": ${msgJsonCompact}
  }'`,
    python: `import os
from openai import OpenAI

client = OpenAI(
    base_url="${API_BASE_URL}",
    api_key=os.environ["MALIBU_API_KEY"],
)

reply = client.chat.completions.create(
    model="${id}",
    messages=${pyMsgs},
)
print(reply.choices[0].message.content)`,
    typescript: `import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "${API_BASE_URL}",
  apiKey: process.env.MALIBU_API_KEY,
});

const reply = await client.chat.completions.create({
  model: "${id}",
  messages: ${tsMsgs},
});
console.log(reply.choices[0].message.content);`,
  };
}

export function renderSnippetPanels(modelId, systemPrompt = null) {
  const s = snippets(modelId, systemPrompt);
  const panel = (key, label, code, hidden) => `<pre class="dev-code" data-dev-panel="${key}" aria-label="${label} example"${hidden ? ' hidden' : ''}><code>${escapeHtml(code)}</code></pre>`;
  return panel('curl', 'curl', s.curl, false)
    + panel('python', 'Python', s.python, true)
    + panel('typescript', 'TypeScript', s.typescript, true);
}
