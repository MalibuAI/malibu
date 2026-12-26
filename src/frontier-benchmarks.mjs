// Calibrated Artificial Analysis Intelligence Index scores used for the
// Models Pareto Frontier view and Layer 2 auto-routing selectors.
// Source: Artificial Analysis Intelligence Index (checked 2026-12-26).

export const FRONTIER_BENCHMARK_SOURCE = 'Artificial Analysis Intelligence Index';
export const FRONTIER_UPDATED_AT = '2026-12-26';

export const AA_INTELLIGENCE_SCORES = Object.freeze({
  'claude-fable-5.2': 62,
  'gpt-6.3-astra': 61,
  'gemini-4-neon': 59,
  'claude-opus-5.5': 55,
  'gemini-4-carbon': 55,
  'claude-sonnet-5.5': 52,
  'kimi-k3.1-pro': 43,
  'deepseek-v4.1-flash-1214': 40,
  'glm-5.4': 37,
  'grok-4.7': 34,
  'glm-5.3-flash': 26,
  'qwen4-35b-a3b': 24,
});

const VARIANT_SUFFIX_RE = /(?:-tee|-uncensored|-free)$/i;

/**
 * Resolve the calibrated AA Intelligence Index score for a model ID.
 * Refuses to leak stock model scores onto -tee, -uncensored, or -free variants.
 */
export function lookupFrontierScore(id, canonicalize = null) {
  const raw = String(id || '').trim().toLowerCase();
  if (!raw) return null;
  const canonical = typeof canonicalize === 'function'
    ? String(canonicalize(raw) || raw).trim().toLowerCase()
    : raw;
  const bare = canonical.replace(/^[^/]+\//, '');
  const rawBare = raw.replace(/^[^/]+\//, '');

  const isVariant = VARIANT_SUFFIX_RE.test(raw)
    || VARIANT_SUFFIX_RE.test(canonical)
    || VARIANT_SUFFIX_RE.test(bare)
    || VARIANT_SUFFIX_RE.test(rawBare);

  for (const key of [canonical, raw, bare, rawBare]) {
    if (!key) continue;
    if (isVariant && !VARIANT_SUFFIX_RE.test(key)) continue;
    if (!isVariant && VARIANT_SUFFIX_RE.test(key)) continue;
    if (Object.hasOwn(AA_INTELLIGENCE_SCORES, key)) {
      return AA_INTELLIGENCE_SCORES[key];
    }
  }
  return null;
}
