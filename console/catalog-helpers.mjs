/**
 * Pure helpers for reading live model limits, capabilities, and reasoning
 * efforts directly from GET /v1/models in Console Models and Console Chat.
 */
import {
  buildDemandRankMap,
  isTeeModelId,
  minPositiveRank,
  normalizeDemandKey,
  positiveIntOrNull,
} from '../src/demand-rank.mjs';
import { parseFreeAccess } from './free-access-helpers.mjs';

export { positiveIntOrNull };

export const CANONICAL_REASONING_EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];

export function normalizeReasoningEfforts(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const v = String(item || '').trim().toLowerCase();
    if (!v || seen.has(v)) continue;
    seen.add(v);
    out.push(v);
  }
  return out;
}

function pickPositiveNumber(...values) {
  for (const v of values) {
    if (v === '' || v == null || typeof v === 'boolean') continue;
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 0;
}

export function extractLiveCapabilities(entry) {
  if (!entry || typeof entry !== 'object') {
    return {
      contextLength: 0,
      maxOutputTokens: 0,
      vision: false,
      tools: false,
      customTools: false,
      reasoning: false,
      supportedReasoningEfforts: [],
      responseFormat: false,
      available: true,
      routed: false,
    };
  }
  const capsIsArray = Array.isArray(entry.capabilities);
  const caps = (!capsIsArray && entry.capabilities && typeof entry.capabilities === 'object') ? entry.capabilities : {};
  const capTags = capsIsArray
    ? new Set(entry.capabilities.map((t) => String(t || '').trim().toLowerCase()).filter(Boolean))
    : null;
  const supportedReasoningEfforts = normalizeReasoningEfforts(
    caps.supported_reasoning_efforts ?? entry.supported_reasoning_efforts,
  );
  const reasoning = Boolean(caps.reasoning ?? entry.reasoning ?? capTags?.has('reasoning')) && supportedReasoningEfforts.length > 0;
  return {
    contextLength: pickPositiveNumber(entry.context_length, entry.max_context_tokens, caps.context_length, caps.max_context_tokens),
    maxOutputTokens: pickPositiveNumber(entry.max_output_tokens, caps.max_output_tokens),
    vision: Boolean(caps.vision ?? entry.vision ?? capTags?.has('vision')),
    tools: Boolean(caps.tools ?? entry.tools ?? capTags?.has('tools')),
    customTools: Boolean(caps.custom_tools ?? entry.custom_tools ?? capTags?.has('custom_tools')),
    reasoning,
    supportedReasoningEfforts: reasoning ? supportedReasoningEfforts : [],
    responseFormat: Boolean(caps.response_format ?? entry.response_format ?? capTags?.has('response_format')),
    available: entry.available !== false,
    routed: Boolean(entry.routed),
  };
}

/**
 * Indexes GET /v1/models entries by lowercase ID, canonicalized ID, and aliases.
 */
export function indexLiveModels(modelsResp, canonicalize = (s) => s) {
  const map = new Map();
  const list = Array.isArray(modelsResp?.data) ? modelsResp.data : (Array.isArray(modelsResp) ? modelsResp : []);
  const addKey = (key, record) => {
    const raw = String(key || '').trim().toLowerCase();
    if (!raw) return;
    if (!map.has(raw)) map.set(raw, record);
    const canon = String(canonicalize(raw) || '').trim().toLowerCase();
    if (canon && !map.has(canon)) map.set(canon, record);
  };
  for (const entry of list) {
    if (!entry?.id) continue;
    const record = { entry, caps: extractLiveCapabilities(entry) };
    addKey(entry.id, record);
    if (Array.isArray(entry.aliases)) {
      for (const alias of entry.aliases) addKey(alias, record);
    }
  }
  return map;
}

export function lookupLiveModel(liveIndex, item, canonicalize = (s) => s) {
  if (!liveIndex || !item) return null;
  const candidates = [item.id, item.serveId, ...(Array.isArray(item.aliases) ? item.aliases : [])];
  for (const c of candidates) {
    const raw = String(c || '').trim().toLowerCase();
    if (!raw) continue;
    if (liveIndex.has(raw)) return liveIndex.get(raw);
    const canon = String(canonicalize(raw) || '').trim().toLowerCase();
    if (canon && liveIndex.has(canon)) return liveIndex.get(canon);
  }
  return null;
}

/**
 * Enriches Console Models items with real context_length, max_output_tokens,
 * and capabilities directly from GET /v1/models.
 */
export function enrichCatalogWithLiveModels(items, modelsResp, canonicalize = (s) => s) {
  const liveIndex = indexLiveModels(modelsResp, canonicalize);
  return (Array.isArray(items) ? items : []).map((item) => {
    const match = lookupLiveModel(liveIndex, item, canonicalize);
    if (!match) return item;
    const { caps } = match;
    return {
      ...item,
      maxContextTokens: caps.contextLength || item.maxContextTokens,
      maxOutputTokens: caps.maxOutputTokens || item.maxOutputTokens || 0,
      vision: caps.vision || item.vision === true,
      liveCaps: caps,
    };
  });
}

export function formatReasoningEffortsLabel(efforts) {
  const list = normalizeReasoningEfforts(efforts);
  if (!list.length) return '';
  return `Reasoning (${list.join('/')})`;
}

export function formatContextWindow(tokens) {
  const n = Number(tokens);
  if (!Number.isFinite(n) || n <= 0) return '-';
  if (n >= 990_000) {
    const m = n / 1_000_000;
    if (m >= 0.99 && m <= 1.06) return '1M';
    return `${m.toFixed(1).replace(/\.0$/, '')}M`;
  }
  if (n >= 1000) {
    const k = n / 1000;
    if (k >= 100) return `${Math.round(k)}K`;
    if (Math.abs(k - Math.round(k)) < 0.05) return `${Math.round(k)}K`;
    return `${k.toFixed(1).replace(/\.0$/, '')}K`;
  }
  return String(Math.round(n));
}

function escapeHtmlText(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    '\'': '&#39;',
  }[ch]));
}

/**
 * 'video' or 'image' for GET /v1/models entries that generate media, else
 * null. The single rule every Console surface uses: media models live in the
 * Images and Videos studios and cannot serve chat.
 */
export function mediaModelKind(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const mod = String(entry.modality || '').trim().toLowerCase();
  if (mod === 'video' || mod === 'video-generation') return 'video';
  if (mod === 'image' || mod === 'image-generation') return 'image';
  const caps = entry.capabilities;
  if (Array.isArray(caps)) {
    const list = caps.map((x) => String(x || '').trim().toLowerCase());
    if (list.includes('video_generation')) return 'video';
    if (list.includes('image_generation')) return 'image';
  } else if (caps && typeof caps === 'object') {
    if (caps.video_generation === true) return 'video';
    if (caps.image_generation === true) return 'image';
  }
  if (Array.isArray(entry.output_modalities)) {
    const outs = entry.output_modalities.map((m) => String(m || '').trim().toLowerCase());
    if (outs.length && !outs.includes('text')) {
      if (outs.includes('video')) return 'video';
      if (outs.includes('image')) return 'image';
    }
  }
  return null;
}

/** True for image and video generation models (see mediaModelKind). */
export function isMediaModelEntry(entry) {
  return mediaModelKind(entry) !== null;
}

/** Bearer prefix of a wallet session token (the gateway's walletSessionBearerPrefix). */
export const WALLET_SESSION_PREFIX = 'mps_';

/**
 * Headers for discovering live media models on GET /v1/models. The gateway
 * lists routed image and video models for anonymous callers and API keys,
 * but not for demo or wallet sessions, so those sessions discover models
 * anonymously. Generating still uses the session's own credentials.
 */
export function mediaModelsAuthHeaders(key) {
  const k = String(key || '').trim();
  if (!k || k.startsWith(WALLET_SESSION_PREFIX)) return {};
  return { Authorization: `Bearer ${k}` };
}

export function homeRecognizableRank(item) {
  const hay = `${item?.id || ''} ${item?.name || ''}`.toLowerCase();
  if (/(?:^|[\s/-])(openai|gpt|o[134])(?:\b|[-.])/.test(hay)) {
    return (hay.includes('gpt-oss') || (item?.modality && item.modality !== 'text')) ? 0.5 : 0;
  }
  if (/(?:^|[\s/-])(anthropic|claude)(?:\b|[-.])/.test(hay)) return 1;
  if (/(?:^|[\s/-])gemini(?:\b|[-.])/.test(hay)) return 2;
  if (/(?:^|[\s/-])deepseek(?:\b|[-.])/.test(hay)) {
    if (item?.tee || /-tee$/i.test(String(item?.id || ''))) return 3.75;
    return item?.kind === 'uncensored' ? 3.5 : 3;
  }
  return 4;
}

export function compareModelsByDemand(a, b) {
  const statusRank = (s) => (s === 'live' ? 0 : s === 'busy' ? 1 : 2);
  const statusDiff = statusRank(a?.status) - statusRank(b?.status);
  if (statusDiff !== 0) return statusDiff;
  const ra = positiveIntOrNull(a?.demandRank ?? a?.demand_rank);
  const rb = positiveIntOrNull(b?.demandRank ?? b?.demand_rank);
  if (ra != null || rb != null) {
    if (ra == null) return 1;
    if (rb == null) return -1;
    if (ra !== rb) return ra - rb;
  }
  // Never fall back to tokens24h (which includes Unlimited volume).
  const kindDiff = (a?.kind === 'uncensored' ? 0 : 1) - (b?.kind === 'uncensored' ? 0 : 1);
  if (kindDiff !== 0) return kindDiff;
  const recDiff = homeRecognizableRank(a) - homeRecognizableRank(b);
  if (recDiff !== 0) return recDiff;
  const ctxDiff = (Number(b?.maxContextTokens) || 0) - (Number(a?.maxContextTokens) || 0);
  if (ctxDiff !== 0) return ctxDiff;
  const ramDiff = (Number(b?.minRamGb) || 0) - (Number(a?.minRamGb) || 0);
  if (ramDiff !== 0) return ramDiff;
  return String(a?.name || '').localeCompare(String(b?.name || ''));
}

export function compareModelsUncensoredFirst(a, b) {
  const kindDiff = (a?.kind === 'uncensored' ? 0 : 1) - (b?.kind === 'uncensored' ? 0 : 1);
  if (kindDiff !== 0) return kindDiff;
  const statusRank = (s) => (s === 'live' ? 0 : s === 'busy' ? 1 : 2);
  const statusDiff = statusRank(a?.status) - statusRank(b?.status);
  if (statusDiff !== 0) return statusDiff;
  const teeDiff = (a?.tee ? 0 : 1) - (b?.tee ? 0 : 1);
  if (teeDiff !== 0) return teeDiff;
  const volDiff = (Number(b?.tokens24h) || 0) - (Number(a?.tokens24h) || 0);
  if (volDiff !== 0) return volDiff;
  const ctxDiff = (Number(b?.maxContextTokens) || 0) - (Number(a?.maxContextTokens) || 0);
  if (ctxDiff !== 0) return ctxDiff;
  const ramDiff = (Number(b?.minRamGb) || 0) - (Number(a?.minRamGb) || 0);
  if (ramDiff !== 0) return ramDiff;
  return String(a?.name || '').localeCompare(String(b?.name || ''));
}

/**
 * Builds the Console Models live list from GET /v1/models (only callable
 * models, never emitting offline catalog rows), enriched with pricing and
 * pool metadata from the priced catalog. Pass allowCatalogFallback: false
 * to return [] instead of falling back to non-offline priced items when
 * GET /v1/models is empty or missing.
 */
export function buildLiveModelsList({
  modelsResp,
  enrichedPricedItems = [],
  canonicalize = (s) => s,
  modelDisplayName = (s) => s,
  lookupPrice = null,
  allowCatalogFallback = true,
  routerStats = null,
} = {}) {
  const fallbackLive = () => (Array.isArray(enrichedPricedItems) ? enrichedPricedItems : []).filter((it) => it.status !== 'off');
  const sourceArray = Array.isArray(modelsResp)
    ? modelsResp
    : (Array.isArray(modelsResp?.data) ? modelsResp.data : []);
  const rawList = sourceArray.filter((entry) => entry && typeof entry === 'object' && String(entry.id || '').trim() && !isMediaModelEntry(entry));
  if (!rawList.length) {
    return allowCatalogFallback ? fallbackLive() : [];
  }

  const pricedByKey = new Map();
  for (const item of (Array.isArray(enrichedPricedItems) ? enrichedPricedItems : [])) {
    for (const key of [item.id, item.serveId, canonicalize(item.id)]) {
      const k = String(key || '').trim().toLowerCase();
      if (k && !pricedByKey.has(k)) pricedByKey.set(k, item);
    }
  }
  const rankMap = routerStats ? buildDemandRankMap(routerStats, { canonicalize }) : null;
  const resolveFallbackDemandRank = (candidates, entryIsTee) => {
    if (!rankMap || !rankMap.size) return null;
    let best = null;
    for (const raw of candidates) {
      const k = String(raw || '').trim().toLowerCase();
      if (!k) continue;
      if (isTeeModelId(k) === entryIsTee && rankMap.has(k)) {
        best = minPositiveRank(best, rankMap.get(k));
      }
      const norm = normalizeDemandKey(k);
      if (norm && isTeeModelId(norm) === entryIsTee && rankMap.has(norm)) {
        best = minPositiveRank(best, rankMap.get(norm));
      }
    }
    return best;
  };

  const out = [];
  const seen = new Set();
  for (const entry of rawList) {
    const id = String(entry?.id || '').trim();
    if (!id) continue;
    const lower = id.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);

    const caps = extractLiveCapabilities(entry);
    const aliases = Array.isArray(entry.aliases)
      ? entry.aliases.map((a) => (a == null ? '' : String(a).trim())).filter(Boolean)
      : [];
    const lookupKeys = [id, ...aliases, canonicalize(id)];
    let matched = null;
    for (const k of lookupKeys) {
      const hit = pricedByKey.get(String(k || '').toLowerCase());
      if (hit) {
        matched = hit;
        break;
      }
    }

    const isApple = entry.owned_by === 'macprovider' || matched?.source === 'apple_silicon';
    const kind = matched?.kind || (/uncensored|abliterated|dolphin/i.test(id) ? 'uncensored' : 'stock');
    const tee = matched?.tee || /-tee$/i.test(id);
    const price = matched?.price || (typeof lookupPrice === 'function' ? lookupPrice(entry) : null);
    const freeAccess = parseFreeAccess(entry) || matched?.freeAccess || null;

    out.push({
      ...(matched || {}),
      id,
      serveId: id,
      aliases,
      name: matched?.name || modelDisplayName(id),
      source: isApple ? 'apple_silicon' : 'router',
      kind,
      tee,
      modality: matched?.modality || entry.modality || 'text',
      status: caps.available ? 'live' : (Number(entry?.provider_count) > 0 ? 'busy' : 'off'),
      maxContextTokens: caps.contextLength || matched?.maxContextTokens || 0,
      maxOutputTokens: caps.maxOutputTokens || matched?.maxOutputTokens || 0,
      vision: caps.vision,
      liveCaps: caps,
      freeAccess,
      demandRank: positiveIntOrNull(matched?.demandRank) ?? resolveFallbackDemandRank(lookupKeys, Boolean(tee)),
      price,
    });
  }

  out.sort(compareModelsByDemand);

  return out;
}

/**
 * Renders live capability badges (context window, max output, Tools, Custom tools,
 * Reasoning with supported_reasoning_efforts tooltip) for the Console Chat picker.
 */
export function renderChatCapabilityBadgesHtml(liveCaps, esc = escapeHtmlText) {
  if (!liveCaps || typeof liveCaps !== 'object') return '';
  const parts = [];
  if (liveCaps.contextLength > 0) {
    const title = liveCaps.maxOutputTokens > 0
      ? `Context: ${liveCaps.contextLength.toLocaleString('en-US')} tokens, max output: ${liveCaps.maxOutputTokens.toLocaleString('en-US')} tokens`
      : `Context: ${liveCaps.contextLength.toLocaleString('en-US')} tokens`;
    parts.push(`<span class="chat-cap-pill chat-cap-ctx" title="${esc(title)}">${esc(formatContextWindow(liveCaps.contextLength))}</span>`);
  }
  if (liveCaps.maxOutputTokens > 0) {
    parts.push(`<span class="chat-cap-pill chat-cap-out" title="Max output: ${esc(liveCaps.maxOutputTokens.toLocaleString('en-US'))} tokens">${esc(formatContextWindow(liveCaps.maxOutputTokens))} out</span>`);
  }
  if (liveCaps.tools) {
    parts.push('<span class="chat-cap-pill chat-cap-tools" title="Supports function tool calling">Tools</span>');
  }
  if (liveCaps.customTools) {
    parts.push('<span class="chat-cap-pill chat-cap-custom-tools" title="Supports native type=custom tool passthrough">Custom tools</span>');
  }
  if (liveCaps.reasoning && Array.isArray(liveCaps.supportedReasoningEfforts) && liveCaps.supportedReasoningEfforts.length) {
    const tip = `Supported reasoning_effort values: ${liveCaps.supportedReasoningEfforts.join(', ')}`;
    parts.push(`<span class="chat-cap-pill chat-cap-reasoning" title="${esc(tip)}">Reasoning</span>`);
  }
  return parts.join('');
}

/**
 * Summarizes live free-pool slot and capacity telemetry from GET /v1/status
 * so Console Chat and Console Keys show real queue capacity vs funded priority.
 */
export function summarizeFreePoolStatus(
  statusPayload,
  { selectedModelId = '', canonicalize = (s) => s, displayName = (s) => s } = {},
) {
  const readyProviders = Math.max(0, Math.trunc(Number(statusPayload?.pool?.ready) || 0));
  const totalProviders = Math.max(0, Math.trunc(Number(statusPayload?.pool?.total_providers) || 0));
  const rawModels = Array.isArray(statusPayload?.models) ? statusPayload.models : [];

  const models = [];
  let totalSlots = 0;
  let freeSlots = 0;
  for (const m of rawModels) {
    const id = String(m?.id || '').trim();
    if (!id) continue;
    const mTotal = Math.max(0, Math.trunc(Number(m?.total_slots) || 0));
    const mFree = mTotal > 0 ? Math.max(0, Math.min(mTotal, Math.trunc(Number(m?.slots_free) || 0))) : 0;
    totalSlots += mTotal;
    freeSlots += mFree;
    const canon = String(canonicalize(id) || id).trim().toLowerCase();
    models.push({ id, canonicalId: canon, name: String(displayName(id) || id), freeSlots: mFree, totalSlots: mTotal, available: m?.available !== false, degraded: Boolean(m?.degraded) });
  }
  const findModel = (targetId) => {
    const raw = String(targetId || '').trim().toLowerCase();
    if (!raw) return null;
    const canon = String(canonicalize(raw) || raw).trim().toLowerCase();
    return models.find((m) => m.id.toLowerCase() === raw || m.canonicalId === canon || m.name.toLowerCase() === raw) || null;
  };
  const selected = findModel(selectedModelId);
  const flagship = findModel('glm-5.3-flash-uncensored') || models[0] || null;
  return { available: Boolean(statusPayload) && (models.length > 0 || totalProviders > 0), status: String(statusPayload?.status || '').trim().toLowerCase(), degraded: Boolean(statusPayload?.degraded), readyProviders, totalProviders, freeSlots, totalSlots, models, selected, flagship, focus: selected || flagship };
}

/**
 * A media price in dollars: cents when the amount is whole cents ($0.40,
 * $2.50), otherwise up to 4 decimals with trailing zeros trimmed
 * ($0.0571, $0.005).
 */
export function formatMediaUsd(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v < 0) return '';
  const cents = Math.round(v * 100);
  if (Math.abs(v * 100 - cents) < 1e-9) return '$' + (cents / 100).toFixed(2);
  // Media prices are whole micro-dollars (1 credit = 1 µUSD), so six
  // decimals are exact; anything smaller is shown as a bound, never "$0.".
  if (v < 0.000001) return '< $0.000001';
  return '$' + v.toFixed(6).replace(/0+$/, '');
}
