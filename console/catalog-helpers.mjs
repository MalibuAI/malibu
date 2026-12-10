/**
 * Pure helpers for reading live model limits, capabilities, and reasoning
 * efforts directly from GET /v1/models in Console Models and Console Chat.
 */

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
  const caps = entry.capabilities && typeof entry.capabilities === 'object' ? entry.capabilities : {};
  const supportedReasoningEfforts = normalizeReasoningEfforts(
    caps.supported_reasoning_efforts ?? entry.supported_reasoning_efforts,
  );
  const reasoning = Boolean(caps.reasoning ?? entry.reasoning) && supportedReasoningEfforts.length > 0;
  return {
    contextLength: Number(entry.context_length ?? entry.max_context_tokens ?? caps.context_length ?? caps.max_context_tokens ?? 0) || 0,
    maxOutputTokens: Number(entry.max_output_tokens ?? caps.max_output_tokens ?? 0) || 0,
    vision: Boolean(caps.vision ?? entry.vision),
    tools: Boolean(caps.tools ?? entry.tools),
    customTools: Boolean(caps.custom_tools ?? entry.custom_tools),
    reasoning,
    supportedReasoningEfforts: reasoning ? supportedReasoningEfforts : [],
    responseFormat: Boolean(caps.response_format ?? entry.response_format),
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
