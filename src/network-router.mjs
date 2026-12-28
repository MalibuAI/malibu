// Combines public network overview counters and daily history with Malibu
// router volume. /v1/stats/overview may already include direct routed traffic
// (indicated by non-zero routed_tokens_in_total, routed_tokens_out_total, or
// routed_requests_total), while /v1/stats/router.json reports total relay
// traffic (direct + wholesale), so overlapping routed counts are deduplicated
// rather than summed twice, and all-time totals are reconciled against the
// merged 90-day + today UTC series so all-time is never below any sub-window.

export const DEFAULT_ROUTER_STATS_URL = 'https://api.malibu.tech/v1/stats/router.json';
export const DEFAULT_LIVE_MODELS_URL = 'https://api.malibu.tech/v1/models';

function nonNegativeInt(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : 0;
}

function isIsoDay(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

const ALLOWED_MODALITIES = new Set(['text', 'image', 'video']);

export const ROUTER_SLUG_ALIASES = Object.freeze({
  'deepseek-v4-1-flash-1214-uncensored': { id: 'deepseek-v4.1-flash-1214-uncensored', name: 'DeepSeek V4.1 Flash 1214 Uncensored' },
  'deepseek-v4.1-flash-1214-uncensored': { id: 'deepseek-v4.1-flash-1214-uncensored', name: 'DeepSeek V4.1 Flash 1214 Uncensored' },
  'deepseek/deepseek-v4.1-flash-1214-uncensored': { id: 'deepseek-v4.1-flash-1214-uncensored', name: 'DeepSeek V4.1 Flash 1214 Uncensored' },
  'deepseek-v4-1-flash-1214': { id: 'deepseek-v4.1-flash-1214', name: 'DeepSeek V4.1 Flash 1214' },
  'deepseek-v4.1-flash-1214': { id: 'deepseek-v4.1-flash-1214', name: 'DeepSeek V4.1 Flash 1214' },
  'deepseek/deepseek-v4.1-flash-1214': { id: 'deepseek-v4.1-flash-1214', name: 'DeepSeek V4.1 Flash 1214' },
  'deepseek-v4-1-flash': { id: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' },
  'deepseek-v4.1-flash': { id: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' },
  'deepseek/deepseek-v4.1-flash': { id: 'deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash' },
  'deepseek-v4-1-flash-uncensored': { id: 'deepseek-v4.1-flash-uncensored', name: 'DeepSeek V4.1 Flash Uncensored' },
  'deepseek-v4-1-flash-1017-uncensored': { id: 'deepseek-v4.1-flash-uncensored', name: 'DeepSeek V4.1 Flash Uncensored' },
  'deepseek-v4.1-flash-1017-uncensored': { id: 'deepseek-v4.1-flash-uncensored', name: 'DeepSeek V4.1 Flash Uncensored' },
  'deepseek-v4.1-flash-uncensored': { id: 'deepseek-v4.1-flash-uncensored', name: 'DeepSeek V4.1 Flash Uncensored' },
  'deepseek/deepseek-v4.1-flash-uncensored': { id: 'deepseek-v4.1-flash-uncensored', name: 'DeepSeek V4.1 Flash Uncensored' },
  'deepseek-v4.1-flash-1214-uncensored-tee': { id: 'deepseek-v4.1-flash-1214-uncensored-tee', name: 'DeepSeek V4.1 Flash 1214 Uncensored TEE' },
  'deepseek/deepseek-v4.1-flash-1214-uncensored-tee': { id: 'deepseek-v4.1-flash-1214-uncensored-tee', name: 'DeepSeek V4.1 Flash 1214 Uncensored TEE' },
  'qwen-4-35b-a3b-uncensored': { id: 'qwen-4-35b-uncensored', name: 'Qwen 4 35B Uncensored' },
  'qwen4-35b-a3b-uncensored': { id: 'qwen-4-35b-uncensored', name: 'Qwen 4 35B Uncensored' },
  'qwen-4-35b-uncensored': { id: 'qwen-4-35b-uncensored', name: 'Qwen 4 35B Uncensored' },
  'qwen3-coder-30b-a3b-instruct': { id: 'qwen3-coder-30b', name: 'Qwen3 Coder 30B' },
  'qwen3.6-35b-a3b': { id: 'qwen3.6-35b', name: 'Qwen3.6 35B' },
  'claude-sonnet-5-5': { id: 'claude-sonnet-5.5', name: 'Claude Sonnet 5.5' },
  'claude-sonnet-5.5': { id: 'claude-sonnet-5.5', name: 'Claude Sonnet 5.5' },
  'claude-sonnet-5-6': { id: 'claude-sonnet-5.6', name: 'Claude Sonnet 5.6' },
  'claude-sonnet-5.6': { id: 'claude-sonnet-5.6', name: 'Claude Sonnet 5.6' },
  'claude-opus-5-5': { id: 'claude-opus-5.5', name: 'Claude Opus 5.5' },
  'claude-opus-5.5': { id: 'claude-opus-5.5', name: 'Claude Opus 5.5' },
  'claude-opus-5-6': { id: 'claude-opus-5.6', name: 'Claude Opus 5.6' },
  'claude-opus-5.6': { id: 'claude-opus-5.6', name: 'Claude Opus 5.6' },
  'claude-fable-5-2': { id: 'claude-fable-5.2', name: 'Claude Fable 5.2' },
  'claude-fable-5.2': { id: 'claude-fable-5.2', name: 'Claude Fable 5.2' },
  'claude-fable-5-1': { id: 'claude-fable-5.1', name: 'Claude Fable 5.1' },
  'claude-fable-5.1': { id: 'claude-fable-5.1', name: 'Claude Fable 5.1' },
  'kimi-k3-1-pro-highspeed': { id: 'kimi-k3.1-pro-highspeed', name: 'Kimi K3.1 Pro Highspeed' },
  'kimi-k3.1-pro-highspeed': { id: 'kimi-k3.1-pro-highspeed', name: 'Kimi K3.1 Pro Highspeed' },
  'kimi-k3-1-pro': { id: 'kimi-k3.1-pro', name: 'Kimi K3.1 Pro' },
  'kimi-k3.1-pro': { id: 'kimi-k3.1-pro', name: 'Kimi K3.1 Pro' },
  'kimi-k3.1-pro-uncensored': { id: 'kimi-k3.1-pro-uncensored', name: 'Kimi K3.1 Pro Uncensored' },
  'glm-5-3-flash-uncensored': { id: 'glm-5.3-flash-uncensored', name: 'GLM 5.3 Flash Uncensored' },
  'glm-5.3-flash-uncensored': { id: 'glm-5.3-flash-uncensored', name: 'GLM 5.3 Flash Uncensored' },
  'glm-5-3-flash': { id: 'glm-5.3-flash', name: 'GLM 5.3 Flash' },
  'glm-5.3-flash': { id: 'glm-5.3-flash', name: 'GLM 5.3 Flash' },
  'glm-5-3': { id: 'glm-5.3', name: 'GLM 5.3' },
  'glm-5.3': { id: 'glm-5.3', name: 'GLM 5.3' },
  'glm-5-2': { id: 'glm-5.2', name: 'GLM 5.2' },
  'zai-org-glm-5-2': { id: 'glm-5.2', name: 'GLM 5.2' },
  'glm-5.2': { id: 'glm-5.2', name: 'GLM 5.2' },
  'openai-gpt-62-astra': { id: 'gpt-6.2-astra', name: 'GPT-6.2 Astra' },
  'gpt-6-2-astra': { id: 'gpt-6.2-astra', name: 'GPT-6.2 Astra' },
  'gpt-6.2-astra': { id: 'gpt-6.2-astra', name: 'GPT-6.2 Astra' },
  'openai-gpt-62-sol': { id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol' },
  'gpt-6-2-sol': { id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol' },
  'gpt-6.2-sol': { id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol' },
  'openai-gpt-61-sol': { id: 'gpt-6.1-sol', name: 'GPT-6.1 Sol' },
  'gpt-6-1-sol': { id: 'gpt-6.1-sol', name: 'GPT-6.1 Sol' },
  'gpt-6.1-sol': { id: 'gpt-6.1-sol', name: 'GPT-6.1 Sol' },
  'openai-gpt-6-astra': { id: 'gpt-6-astra', name: 'GPT-6 Astra' },
  'gpt-6-astra': { id: 'gpt-6-astra', name: 'GPT-6 Astra' },
  'openai-gpt-56-sol': { id: 'gpt-5.6-sol', name: 'GPT-5.6 Sol' },
  'gpt-5-6-sol': { id: 'gpt-5.6-sol', name: 'GPT-5.6 Sol' },
  'gpt-5.6-sol': { id: 'gpt-5.6-sol', name: 'GPT-5.6 Sol' },
  'grok-4-7': { id: 'grok-4.7', name: 'Grok 4.7' },
  'grok-4.7': { id: 'grok-4.7', name: 'Grok 4.7' },
  'mimo-v2-6-pro': { id: 'mimo-v2.6-pro', name: 'MiMo V2.6 Pro' },
  'mimo-v2.6-pro': { id: 'mimo-v2.6-pro', name: 'MiMo V2.6 Pro' },
  'google-gemma-4-26b-a4b-it': { id: 'gemma-4-26b-a4b-it', name: 'Gemma 4 26B A4B IT' },
  'nano-banana-2-1': { id: 'nano-banana-2.1', name: 'Nano Banana 2.1' },
  'nano-banana-2.1': { id: 'nano-banana-2.1', name: 'Nano Banana 2.1' },
  'seedance-2-0-text-to-video': { id: 'seedance-2.0', name: 'Seedance 2.0' },
  'seedance-2-0-fast-text-to-video': { id: 'seedance-2.0-fast', name: 'Seedance 2.0 Fast' },
  'minimax-h3-text-to-video': { id: 'minimax-h3', name: 'MiniMax H3' },
  'minimax-h3-max-text-to-video': { id: 'minimax-h3-max', name: 'MiniMax H3 Max' },
  'wan-3-0-prime-text-to-video': { id: 'wan-3-prime', name: 'Wan 3 Prime' },
  'tencent/hy4.1-flash': { id: 'hy4.1-flash', name: 'Tencent HY 4.1 Flash' },
  'hy4.1-flash': { id: 'hy4.1-flash', name: 'Tencent HY 4.1 Flash' },
  'hy-4-1-flash': { id: 'hy4.1-flash', name: 'Tencent HY 4.1 Flash' },
  'minimax/h3-max/image-to-video': { id: 'minimax-h3-max-image-to-video', name: 'MiniMax H3 Max Image-to-Video' },
  'minimax-h3-max-image-to-video': { id: 'minimax-h3-max-image-to-video', name: 'MiniMax H3 Max Image-to-Video' },
  'minimax/h3/image-to-video': { id: 'minimax-h3-image-to-video', name: 'MiniMax H3 Image-to-Video' },
  'minimax-h3-image-to-video': { id: 'minimax-h3-image-to-video', name: 'MiniMax H3 Image-to-Video' },
  'qwen-3.8-27b': { id: 'qwen3.8-27b', name: 'Qwen3.8 27B' },
  'qwen3.8-27b': { id: 'qwen3.8-27b', name: 'Qwen3.8 27B' },
  'qwen-3-8-27b': { id: 'qwen3.8-27b', name: 'Qwen3.8 27B' },
});

const VENDOR_PREFIX_RE = /^(?:anthropic|openai|google|deepseek|z-ai|zai-org|moonshotai|qwen|meta-llama|minimaxai|minimax|tencent|thinkingmachines|openuncensored|cognitivecomputations|liquidai|radixark|ricursiveai|hygaard|prism-ml|x-ai|xiaomi|fal-ai)\//i;

export function canonicalRouterSlug(rawId) {
  const trimmed = String(rawId || '').trim();
  if (!trimmed) return { id: '', name: '' };
  const lower = trimmed.toLowerCase();
  const isTee = /-tee$/i.test(lower);
  if (ROUTER_SLUG_ALIASES[lower] && /-tee$/i.test(ROUTER_SLUG_ALIASES[lower].id) === isTee) {
    return ROUTER_SLUG_ALIASES[lower];
  }
  const stemInput = isTee ? lower.slice(0, -4) : lower;
  const hadKnownVendorPrefix = VENDOR_PREFIX_RE.test(stemInput);
  let stem = stemInput.replace(VENDOR_PREFIX_RE, '');
  if (hadKnownVendorPrefix) stem = stem.replace(/\//g, '-');
  const directStemAlias = ROUTER_SLUG_ALIASES[stem];
  if (directStemAlias && !/-tee$/i.test(directStemAlias.id)) {
    return {
      id: isTee ? `${directStemAlias.id}-tee` : directStemAlias.id,
      name: directStemAlias.name ? (isTee ? `${directStemAlias.name} TEE` : directStemAlias.name) : '',
    };
  }
  stem = stem
    .replace(/^(?:zai-org|z-ai)-/, '')
    .replace(/^openai-gpt-(56|61|62|63)\b/, (_, d) => `gpt-${d[0]}.${d[1]}`)
    .replace(/^openai-(?=gpt\b)/, '')
    .replace(/\bgpt-(56|61|62|63)\b/, (_, d) => `gpt-${d[0]}.${d[1]}`)
    .replace(/^qwen4-/, 'qwen-4-')
    .replace(/^qwen-3\.8-/, 'qwen3.8-')
    .replace(/^qwen-3-8-/, 'qwen3.8-')
    .replace(/\bv4-1\b/g, 'v4.1')
    .replace(/\bv2-6\b/g, 'v2.6')
    .replace(/\bk3-1\b/g, 'k3.1')
    .replace(/\bglm-5-([234])\b/g, 'glm-5.$1')
    .replace(/\bgpt-(5|6)-([1236])\b/g, 'gpt-$1.$2')
    .replace(/\b(sonnet|opus|fable)-5-([1256])\b/g, '$1-5.$2')
    .replace(/\bgrok-(\d+)-(\d+)\b/g, 'grok-$1.$2')
    .replace(/\bnano-banana-2-1\b/g, 'nano-banana-2.1');
  const normStemAlias = ROUTER_SLUG_ALIASES[stem];
  if (normStemAlias && !/-tee$/i.test(normStemAlias.id)) {
    return {
      id: isTee ? `${normStemAlias.id}-tee` : normStemAlias.id,
      name: normStemAlias.name ? (isTee ? `${normStemAlias.name} TEE` : normStemAlias.name) : '',
    };
  }
  return { id: isTee ? `${stem}-tee` : stem, name: '' };
}

export function cleanRouterDisplayName(rawName, canonicalId) {
  const alias = ROUTER_SLUG_ALIASES[String(canonicalId || '').toLowerCase()];
  if (alias?.name) return alias.name;
  const src = String(rawName || canonicalId || '').trim();
  if (!src) return 'Unknown Model';
  return src
    .replace(/\bGpt\s+(\d+(?:\.\d+)?)/g, 'GPT-$1')
    .replace(/\bGpt\b/g, 'GPT')
    .replace(/\bGlm\b/g, 'GLM')
    .replace(/\bDeepseek\b/g, 'DeepSeek')
    .replace(/\bMinimax\b/g, 'MiniMax')
    .replace(/\bMimo\b/g, 'MiMo')
    .replace(/\bOss\b/g, 'OSS')
    .replace(/\bTee\b/g, 'TEE')
    .replace(/\bV(\d+)\s+(\d+)\b/g, 'V$1.$2')
    .replace(/\b(Sonnet|Opus|Fable|GLM|Kimi\s+K\d?|Nano\s+Banana|Grok)\s+(\d+)\s+(\d+)\b/g, '$1 $2.$3');
}

export function normalizeRouterModels(models) {
  if (!Array.isArray(models)) return [];
  const out = [];
  const seen = new Set();
  for (const item of models) {
    if (!item || typeof item !== 'object') continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const seenKey = id.toLowerCase();
    if (!id || seen.has(seenKey)) continue;
    seen.add(seenKey);
    const name = typeof item.name === 'string' && item.name.trim() ? item.name.trim() : id;
    const modality = ALLOWED_MODALITIES.has(item.modality) ? item.modality : 'text';
    const entry = {
      id,
      name,
      modality,
      uncensored: Boolean(item.uncensored),
      tee: Boolean(item.tee) || /-tee$/i.test(id),
      tokens_24h: nonNegativeInt(item.tokens_24h),
      requests_24h: nonNegativeInt(item.requests_24h),
      tokens_total: nonNegativeInt(item.tokens_total),
      requests_total: nonNegativeInt(item.requests_total),
    };
    if (typeof item.state === 'string' && item.state.trim()) {
      entry.state = item.state.trim();
    }
    const demandRank = nonNegativeInt(item.demand_rank);
    if (demandRank > 0) entry.demand_rank = demandRank;
    const ctxLen = nonNegativeInt(item.context_length ?? item.max_context_tokens);
    const maxOut = nonNegativeInt(item.max_output_tokens);
    if (ctxLen > 0) entry.context_length = ctxLen;
    if (maxOut > 0) entry.max_output_tokens = maxOut;
    if (item.capabilities && typeof item.capabilities === 'object') {
      entry.capabilities = item.capabilities;
    }
    out.push(entry);
  }
  return out;
}

/**
 * Merges hyphen/dot/vendor alias rows from router.json into unique canonical
 * models, summing 24h and all-time traffic across aliases without collapsing
 * distinct TEE (-tee) SKUs or modalities.
 */
export function canonicalizeRouterModels(models) {
  const normalized = normalizeRouterModels(models);
  const byKey = new Map();
  for (const item of normalized) {
    const itemSlugIsTee = /-tee$/i.test(item.id);
    const isTee = Boolean(item.tee) || itemSlugIsTee;
    const canon = canonicalRouterSlug(item.id);
    const finalId = canon.id || item.id.toLowerCase();
    const key = `${item.modality}:${itemSlugIsTee ? 'tee' : 'std'}:${finalId}`;
    const displayName = canon.name || cleanRouterDisplayName(item.name, finalId);

    const existing = byKey.get(key);
    if (!existing) {
      const next = {
        ...item,
        id: finalId,
        name: displayName,
        tee: isTee,
        uncensored: Boolean(item.uncensored) || /uncensored|abliterated/i.test(finalId),
      };
      if (item.id.toLowerCase() !== finalId) {
        next.aliases = [item.id];
      }
      byKey.set(key, next);
      continue;
    }

    existing.tokens_24h += item.tokens_24h;
    existing.requests_24h += item.requests_24h;
    existing.tokens_total += item.tokens_total;
    existing.requests_total += item.requests_total;
    existing.uncensored = existing.uncensored || Boolean(item.uncensored);
    // Never mark a merged non-'-tee' row as TEE if any constituent alias row is non-TEE.
    existing.tee = /-tee$/i.test(existing.id) || (existing.tee && isTee);
    if (item.demand_rank > 0) {
      existing.demand_rank = existing.demand_rank > 0
        ? Math.min(existing.demand_rank, item.demand_rank)
        : item.demand_rank;
    }
    if (!existing.context_length && item.context_length) {
      existing.context_length = item.context_length;
    }
    if (!existing.max_output_tokens && item.max_output_tokens) {
      existing.max_output_tokens = item.max_output_tokens;
    }
    if (!existing.capabilities && item.capabilities) {
      existing.capabilities = item.capabilities;
    }
    if (existing.state && isLiveModelEntry(item) && !isLiveModelEntry(existing)) {
      existing.state = item.state;
    } else if (!item.state && existing.state && !isLiveModelEntry(existing)) {
      delete existing.state;
    }
    if (item.id.toLowerCase() !== existing.id.toLowerCase()) {
      const aliases = existing.aliases ? [...existing.aliases] : [];
      if (!aliases.some((a) => a.toLowerCase() === item.id.toLowerCase())) {
        aliases.push(item.id);
      }
      existing.aliases = aliases;
    }
  }
  return [...byKey.values()];
}

export function todayPaceSummary(todayUtc) {
  if (!todayUtc || typeof todayUtc !== 'object' || !isIsoDay(todayUtc.t)) return null;
  const input = nonNegativeInt(todayUtc.input_tokens);
  const output = nonNegativeInt(todayUtc.output_tokens);
  const tokens = nonNegativeInt(todayUtc.tokens) || (input + output);
  const requests = nonNegativeInt(todayUtc.requests);
  const elapsedSeconds = nonNegativeInt(todayUtc.elapsed_seconds);
  if (tokens <= 0 && requests <= 0) return null;
  // Only project a 24h pace once at least 30 minutes of the UTC day have elapsed.
  const projectedTokens = elapsedSeconds >= 1800 && tokens > 0
    ? Math.round((tokens / elapsedSeconds) * 86400)
    : null;
  const projectedRequests = elapsedSeconds >= 1800 && requests > 0
    ? Math.round((requests / elapsedSeconds) * 86400)
    : null;
  return {
    t: todayUtc.t,
    tokens,
    input_tokens: input,
    output_tokens: output,
    requests,
    elapsed_seconds: elapsedSeconds,
    projected_tokens: projectedTokens,
    ...(projectedRequests !== null ? { projected_requests: projectedRequests } : {}),
  };
}

function sumDailyPoints(series) {
  const pts = series && Array.isArray(series.points) ? series.points : [];
  let requests = 0;
  let input = 0;
  let output = 0;
  for (const pt of pts) {
    if (!pt || !isIsoDay(pt.t)) continue;
    requests += nonNegativeInt(pt.requests);
    input += nonNegativeInt(pt.input_tokens);
    output += nonNegativeInt(pt.output_tokens);
  }
  return { requests, input, output, tokens: input + output, count: pts.length };
}

function mergeDailySeries(baseSeries, routerSeries, { overlapRouted = false } = {}) {
  const basePoints = baseSeries && Array.isArray(baseSeries.points) ? baseSeries.points : [];
  const routerPoints = routerSeries && Array.isArray(routerSeries.points) ? routerSeries.points : [];
  if (!routerPoints.length) return baseSeries;

  const byDay = new Map();
  for (const pt of basePoints) {
    if (!pt || !isIsoDay(pt.t)) continue;
    byDay.set(pt.t, {
      t: pt.t,
      requests: nonNegativeInt(pt.requests),
      input_tokens: nonNegativeInt(pt.input_tokens),
      output_tokens: nonNegativeInt(pt.output_tokens),
    });
  }

  for (const pt of routerPoints) {
    if (!pt || !isIsoDay(pt.t)) continue;
    const prev = byDay.get(pt.t);
    if (prev) {
      if (overlapRouted) {
        prev.requests = Math.max(prev.requests, nonNegativeInt(pt.requests));
        prev.input_tokens = Math.max(prev.input_tokens, nonNegativeInt(pt.input_tokens));
        prev.output_tokens = Math.max(prev.output_tokens, nonNegativeInt(pt.output_tokens));
      } else {
        prev.requests += nonNegativeInt(pt.requests);
        prev.input_tokens += nonNegativeInt(pt.input_tokens);
        prev.output_tokens += nonNegativeInt(pt.output_tokens);
      }
    } else {
      byDay.set(pt.t, {
        t: pt.t,
        requests: nonNegativeInt(pt.requests),
        input_tokens: nonNegativeInt(pt.input_tokens),
        output_tokens: nonNegativeInt(pt.output_tokens),
      });
    }
  }

  const merged = [...byDay.values()].sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
  return { ...(baseSeries || {}), points: merged };
}

export function mergeRouterStats(overview, routerStats, { liveModels = null } = {}) {
  if (!overview || typeof overview !== 'object') return overview;
  if (!routerStats || typeof routerStats !== 'object') return overview;

  const extraIn = nonNegativeInt(routerStats.tokens_in_total);
  const extraOut = nonNegativeInt(routerStats.tokens_out_total);
  const extraTotal = nonNegativeInt(routerStats.tokens_total) || (extraIn + extraOut);
  const extraReqs = nonNegativeInt(routerStats.requests_total);
  const tokens24h = nonNegativeInt(routerStats.tokens_24h);
  const tokensIn24h = nonNegativeInt(routerStats.tokens_in_24h);
  const tokensOut24h = nonNegativeInt(routerStats.tokens_out_24h);
  const requests24h = nonNegativeInt(routerStats.requests_24h);
  const today = todayPaceSummary(routerStats.today_utc);
  const models = canonicalizeRouterModels(routerStats.models);
  const hasDaily = Boolean(
    routerStats.daily_90d &&
    Array.isArray(routerStats.daily_90d.points) &&
    routerStats.daily_90d.points.length > 0,
  );

  if (!extraIn && !extraOut && !extraTotal && !extraReqs && !tokens24h && !requests24h && !today && !models.length && !hasDaily) {
    return overview;
  }

  const baseNet = overview.network && typeof overview.network === 'object' ? overview.network : {};
  const network = { ...baseNet };

  const baseRoutedIn = nonNegativeInt(baseNet.routed_tokens_in_total);
  const baseRoutedOut = nonNegativeInt(baseNet.routed_tokens_out_total);
  const baseRoutedTotal = baseRoutedIn + baseRoutedOut;
  const baseRoutedReqs = nonNegativeInt(baseNet.routed_requests_total);
  const overlapRouted = baseRoutedTotal > 0 || baseRoutedReqs > 0;

  const baseTs = overview.timeseries && typeof overview.timeseries === 'object' ? overview.timeseries : null;
  const baseDaily = baseTs ? baseTs.daily_90d : null;
  const mergedDaily = hasDaily
    ? mergeDailySeries(baseDaily, routerStats.daily_90d, { overlapRouted })
    : (baseDaily || undefined);

  // Reconcile all-time totals against the merged 90d + today UTC series so
  // truncated raw relay_events windows in router.json can never make all-time
  // totals smaller than the 30d/90d daily sum + today live bar, without
  // double-counting yesterday across UTC midnight skew or misattributing
  // extra reasoning tokens onto prompt (input) tokens.
  const ovDailySums = sumDailyPoints(baseDaily);
  const mergedDailySums = sumDailyPoints(mergedDaily);
  const rawTodayObj = routerStats.today_utc && typeof routerStats.today_utc === 'object'
    ? routerStats.today_utc
    : null;
  const rawTodayIso = rawTodayObj && isIsoDay(rawTodayObj.t) ? rawTodayObj.t : (today?.t || null);
  const mergedPoints = mergedDaily && Array.isArray(mergedDaily.points) ? mergedDaily.points : [];
  const hasTodayNotInDaily = Boolean(
    rawTodayIso && !mergedPoints.some((p) => p?.t === rawTodayIso),
  );
  const todayIn = hasTodayNotInDaily ? nonNegativeInt(rawTodayObj?.input_tokens) : 0;
  const todayOut = hasTodayNotInDaily ? nonNegativeInt(rawTodayObj?.output_tokens) : 0;
  const todayTok = hasTodayNotInDaily
    ? Math.max(nonNegativeInt(rawTodayObj?.tokens), todayIn + todayOut)
    : 0;
  const todayReqs = hasTodayNotInDaily ? nonNegativeInt(rawTodayObj?.requests) : 0;

  const baseAllIn = nonNegativeInt(baseNet.tokens_in_total);
  const baseAllOut = nonNegativeInt(baseNet.tokens_out_total);
  const baseAllTok = nonNegativeInt(baseNet.tokens_served_total);
  const baseAllReqs = nonNegativeInt(baseNet.requests_total);

  // Determine which UTC days already included inside overview's cumulative
  // baseAll* counters are also present in mergedDaily / today_utc, handling
  // UTC midnight skew where router.json rolls over to D before overview (still on D-1).
  // When !overlapRouted (pool-only overview), overview's counters exclude router
  // traffic, so baseAll* only covers ovDailySums plus any open pool UTC day.
  const ovDay = typeof overview.generated_at === 'string' && isIsoDay(overview.generated_at.slice(0, 10))
    ? overview.generated_at.slice(0, 10)
    : null;
  const baseDailyDays = new Set(
    (baseDaily && Array.isArray(baseDaily.points) ? baseDaily.points : [])
      .map((p) => p?.t)
      .filter(isIsoDay),
  );
  let extraCoveredIn = 0;
  let extraCoveredOut = 0;
  let extraCoveredTok = 0;
  let extraCoveredReqs = 0;
  if (overlapRouted) {
    for (const pt of mergedPoints) {
      if (!pt || !isIsoDay(pt.t) || baseDailyDays.has(pt.t)) continue;
      if (!ovDay || pt.t <= ovDay) {
        const pIn = nonNegativeInt(pt.input_tokens);
        const pOut = nonNegativeInt(pt.output_tokens);
        extraCoveredIn += pIn;
        extraCoveredOut += pOut;
        extraCoveredTok += pIn + pOut;
        extraCoveredReqs += nonNegativeInt(pt.requests);
      }
    }
  }
  const todayInBaseAll = overlapRouted && hasTodayNotInDaily && (!ovDay || rawTodayIso <= ovDay);
  const canInferPre90d = overlapRouted && ovDailySums.count > 0 && (hasTodayNotInDaily || Boolean(ovDay));
  const pre90dIn = canInferPre90d
    ? Math.max(0, baseAllIn - ovDailySums.input - extraCoveredIn - (todayInBaseAll ? todayIn : 0))
    : 0;
  const pre90dOut = canInferPre90d
    ? Math.max(0, baseAllOut - ovDailySums.output - extraCoveredOut - (todayInBaseAll ? todayOut : 0))
    : 0;
  const pre90dTok = canInferPre90d
    ? Math.max(0, baseAllTok - ovDailySums.tokens - extraCoveredTok - (todayInBaseAll ? todayTok : 0))
    : 0;
  const pre90dReqs = canInferPre90d
    ? Math.max(0, baseAllReqs - ovDailySums.requests - extraCoveredReqs - (todayInBaseAll ? todayReqs : 0))
    : 0;

  const hasWindowEvidence = mergedDailySums.count > 0 || hasTodayNotInDaily;
  const seriesFloorIn = hasWindowEvidence ? (mergedDailySums.input + todayIn + pre90dIn) : 0;
  const seriesFloorOut = hasWindowEvidence ? (mergedDailySums.output + todayOut + pre90dOut) : 0;
  const seriesFloorTok = hasWindowEvidence
    ? Math.max(seriesFloorIn + seriesFloorOut, mergedDailySums.tokens + todayTok + pre90dTok)
    : 0;
  const seriesFloorReqs = hasWindowEvidence ? (mergedDailySums.requests + todayReqs + pre90dReqs) : 0;

  if (extraIn > 0 || 'tokens_in_total' in baseNet || seriesFloorIn > 0) {
    const poolIn = Math.max(0, baseAllIn - baseRoutedIn);
    network.tokens_in_total = Math.max(poolIn + Math.max(baseRoutedIn, extraIn), seriesFloorIn, tokensIn24h);
  }
  if (extraOut > 0 || 'tokens_out_total' in baseNet || seriesFloorOut > 0) {
    const poolOut = Math.max(0, baseAllOut - baseRoutedOut);
    network.tokens_out_total = Math.max(poolOut + Math.max(baseRoutedOut, extraOut), seriesFloorOut, tokensOut24h);
  }
  if (extraTotal > 0 || 'tokens_served_total' in baseNet || seriesFloorTok > 0) {
    const poolTotal = Math.max(0, baseAllTok - baseRoutedTotal);
    const directTotal = poolTotal + Math.max(baseRoutedTotal, extraTotal);
    const inOutSum = nonNegativeInt(network.tokens_in_total) + nonNegativeInt(network.tokens_out_total);
    network.tokens_served_total = Math.max(directTotal, seriesFloorTok, inOutSum, tokens24h);
  }
  if (extraReqs > 0 || 'requests_total' in baseNet || seriesFloorReqs > 0) {
    const poolReqs = Math.max(0, baseAllReqs - baseRoutedReqs);
    network.requests_total = Math.max(poolReqs + Math.max(baseRoutedReqs, extraReqs), seriesFloorReqs, requests24h);
  }
  if (tokens24h > 0) {
    network.tokens_24h = tokens24h;
  }
  if (tokensIn24h > 0) {
    network.tokens_in_24h = tokensIn24h;
  }
  if (tokensOut24h > 0) {
    network.tokens_out_24h = tokensOut24h;
  }
  if (requests24h > 0) {
    network.requests_24h = requests24h;
  }
  if (models.length > 0 || 'models_serving' in baseNet || liveModels) {
    const counted = countLiveModels({
      overviewNetwork: baseNet,
      router: { models },
      liveModels,
    });
    network.models_total_count = counted.total;
    const catalogKeys = new Set(models.map((m) => `${m.modality}:${/-tee$/i.test(m.id) ? 'tee' : 'std'}:${m.id.toLowerCase()}`));
    const gwList = extractLiveModelsList(liveModels);
    if (gwList && gwList.length > 0) {
      for (const entry of gwList) {
        if (!entry || typeof entry !== 'object') continue;
        const rawId = String(entry.id || '').trim();
        if (!rawId || isVirtualOrQuotaWrapperEntry(entry, rawId)) continue;
        const mod = inferGatewayModality(entry);
        const canonId = canonicalRouterSlug(rawId).id || rawId.toLowerCase();
        catalogKeys.add(`${mod}:${/-tee$/i.test(canonId) ? 'tee' : 'std'}:${canonId}`);
      }
    }
    network.models_catalog_count = Math.max(counted.total, catalogKeys.size);
  }

  const timeseries = baseTs || mergedDaily
    ? { ...(baseTs || {}), ...(mergedDaily ? { daily_90d: mergedDaily } : {}) }
    : undefined;

  return {
    ...overview,
    network,
    router: {
      generated_at: typeof routerStats.generated_at === 'string' ? routerStats.generated_at : '',
      tokens_total: extraTotal,
      tokens_in_total: extraIn,
      tokens_out_total: extraOut,
      requests_total: extraReqs,
      tokens_24h: tokens24h,
      tokens_in_24h: tokensIn24h,
      tokens_out_24h: tokensOut24h,
      requests_24h: requests24h,
      today_utc: today,
      models,
    },
    ...(timeseries ? { timeseries } : {}),
  };
}

export function isLiveModelEntry(model) {
  if (!model || typeof model !== 'object') return false;
  const state = typeof model.state === 'string' ? model.state.trim().toLowerCase() : '';
  return state !== 'offline' && state !== 'off' && state !== 'unknown';
}

function extractLiveModelsList(liveModels) {
  if (Array.isArray(liveModels)) return liveModels;
  if (liveModels && Array.isArray(liveModels.data)) return liveModels.data;
  return null;
}

export function isVirtualOrQuotaWrapperEntry(entry, rawId) {
  const lower = rawId.toLowerCase();
  if (lower === 'default' || lower === 'malibu/auto' || lower === 'auto') return true;
  if (entry?.free_access && typeof entry.free_access === 'object') return true;
  if (/-free$/i.test(lower)) return true;
  return false;
}

export function isGatewayModelAvailable(entry) {
  if (!entry || typeof entry !== 'object') return false;
  const id = String(entry.id || '').trim();
  if (!id || isVirtualOrQuotaWrapperEntry(entry, id)) return false;
  if (typeof entry.available === 'boolean') return entry.available;
  if (entry.capabilities && typeof entry.capabilities.available === 'boolean') {
    return entry.capabilities.available;
  }
  if (typeof entry.provider_count === 'number') return entry.provider_count > 0;
  return true;
}

export function inferGatewayModality(entry) {
  if (ALLOWED_MODALITIES.has(entry?.modality)) return entry.modality;
  if (ALLOWED_MODALITIES.has(entry?.type)) return entry.type;
  const unit = entry?.pricing?.unit;
  if (unit === 'image') return 'image';
  if (unit === 'second' || unit === 'video') return 'video';
  return 'text';
}

export function countLiveModels({
  overviewNetwork = {},
  router = {},
  healthModels = null,
  liveModels = null,
} = {}) {
  const routerModels = canonicalizeRouterModels(router?.models);
  const routerCount = routerModels.filter(isLiveModelEntry).length;
  const hasHealthModels = Array.isArray(healthModels) && healthModels.length > 0;
  const macCount = hasHealthModels
    ? healthModels.filter(isLiveModelEntry).length
    : nonNegativeInt(overviewNetwork?.models_serving);

  const gatewayList = extractLiveModelsList(liveModels);
  if (gatewayList && gatewayList.length > 0) {
    // /v1/models is already the unified gateway catalog across both the Apple
    // Silicon Mac Pool (mapped to public slugs) and Malibu Router endpoints;
    // do not re-add raw HuggingFace MLX build IDs from healthModels on top.
    const liveKeys = new Set();
    for (const entry of gatewayList) {
      if (!entry || typeof entry !== 'object') continue;
      const rawId = String(entry.id || '').trim();
      if (!rawId || isVirtualOrQuotaWrapperEntry(entry, rawId)) continue;
      const mod = inferGatewayModality(entry);
      const canonId = canonicalRouterSlug(rawId).id || rawId.toLowerCase();
      const isTee = /-tee$/i.test(canonId);
      const key = `${mod}:${isTee ? 'tee' : 'std'}:${canonId}`;
      if (isGatewayModelAvailable(entry)) {
        liveKeys.add(key);
      }
    }
    return {
      total: liveKeys.size,
      macCount,
      routerCount: Math.max(0, liveKeys.size - macCount),
    };
  }

  const serverTotal = nonNegativeInt(overviewNetwork?.models_total_count);
  const total = hasHealthModels
    ? (macCount + routerCount)
    : (serverTotal || (macCount + routerCount));
  return { total, macCount, routerCount };
}
