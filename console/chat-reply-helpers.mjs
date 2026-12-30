export const MIN_REPLY_TOKENS = 64;
export const DEMO_MAX_REPLY_TOKENS = 512;
export const DEFAULT_REPLY_TOKENS = 4096;
export const MAX_REPLY_TOKENS = 16384;
export const REPLY_TOKEN_PRESETS = Object.freeze([1024, 2048, 4096, 8192, 16384]);

export function resolveEffectiveReplyTokens({ requested, isDemo = false } = {}) {
  const ceiling = isDemo ? DEMO_MAX_REPLY_TOKENS : MAX_REPLY_TOKENS;
  const fallback = isDemo ? DEMO_MAX_REPLY_TOKENS : DEFAULT_REPLY_TOKENS;
  const raw = requested === '' || requested == null ? NaN : Number(requested);
  if (!Number.isFinite(raw) || raw <= 0) return fallback;
  return Math.min(ceiling, Math.max(MIN_REPLY_TOKENS, Math.round(raw)));
}

export function buildReplyTokenOptions({ current, isDemo = false } = {}) {
  if (isDemo) {
    return [{
      value: String(DEMO_MAX_REPLY_TOKENS),
      label: `${DEMO_MAX_REPLY_TOKENS} (demo)`,
      custom: false,
    }];
  }
  const effective = resolveEffectiveReplyTokens({ requested: current, isDemo: false });
  const values = [...REPLY_TOKEN_PRESETS];
  if (!values.includes(effective)) {
    values.push(effective);
    values.sort((a, b) => a - b);
  }
  return values.map((v) => {
    const custom = !REPLY_TOKEN_PRESETS.includes(v);
    return {
      value: String(v),
      label: custom ? `Max: ${v} (custom)` : `Max: ${v}`,
      custom,
    };
  });
}

export function splitFinishNoticeSettingsLink(notice, { signedIn = false } = {}) {
  const text = String(notice || '');
  if (!text) return [];
  if (!signedIn) return [{ type: 'text', text }];
  const match = /\bSettings\b/.exec(text);
  if (!match) return [{ type: 'text', text }];
  const parts = [];
  if (match.index > 0) parts.push({ type: 'text', text: text.slice(0, match.index) });
  parts.push({ type: 'settings-link', text: match[0] });
  const after = match.index + match[0].length;
  if (after < text.length) parts.push({ type: 'text', text: text.slice(after) });
  return parts;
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
