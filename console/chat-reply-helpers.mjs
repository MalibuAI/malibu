export const MIN_REPLY_TOKENS = 64;
export const DEMO_MAX_REPLY_TOKENS = 512;
export const DEFAULT_REPLY_TOKENS = 4096;
export const MAX_REPLY_TOKENS = 16384;

export function resolveEffectiveReplyTokens({ requested, isDemo = false } = {}) {
  const ceiling = isDemo ? DEMO_MAX_REPLY_TOKENS : MAX_REPLY_TOKENS;
  const fallback = isDemo ? DEMO_MAX_REPLY_TOKENS : DEFAULT_REPLY_TOKENS;
  const raw = requested === '' || requested == null ? NaN : Number(requested);
  if (!Number.isFinite(raw) || raw <= 0) return fallback;
  return Math.min(ceiling, Math.max(MIN_REPLY_TOKENS, Math.round(raw)));
}

export function buildChatFinishNotice({
  finishReason,
  content,
  reasoning,
  maxTokens,
  isDemo = false,
} = {}) {
  if (finishReason !== 'length') return '';
  if (!String(content || '').trim()) {
    const action = isDemo
      ? 'Sign in for a higher limit, or set Reasoning effort to None.'
      : 'Raise Max tokens in Settings or lower Reasoning effort.';
    if (String(reasoning || '').trim()) {
      return `Stopped at the ${maxTokens}-token reply limit while reasoning before writing a final answer. ${action}`;
    }
    return `Stopped at the ${maxTokens}-token reply limit before writing a visible reply. ${action}`;
  }
  return `Stopped at the ${maxTokens}-token reply limit.`;
}

export function sanitizeStoredReasoningEffort(value, supportedEfforts) {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!normalized || !Array.isArray(supportedEfforts)) return '';
  const allowed = supportedEfforts
    .map((item) => (typeof item === 'string' ? item.trim().toLowerCase() : ''))
    .filter(Boolean);
  return allowed.includes(normalized) ? normalized : '';
}
