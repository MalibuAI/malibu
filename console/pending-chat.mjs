export const PENDING_CHAT_KEY = 'malibu.console.pending_chat';
export const PENDING_CHAT_TTL_MS = 30 * 60 * 1000;
export const DEFAULT_CHAT_MODEL = 'glm-5.3-flash-uncensored';

const MAX_PENDING_PROMPT_CHARS = 2000;
const PENDING_MODEL_RE = /^[a-zA-Z0-9._:/-]+$/;

const resolveStore = (s) => {
  try { return s || globalThis.sessionStorage || null; } catch { return null; }
};

function normalizePendingModel(raw) {
  if (raw === undefined || raw === null || raw === '') return DEFAULT_CHAT_MODEL;
  if (typeof raw !== 'string') return '';
  const model = raw.trim();
  if (!model) return DEFAULT_CHAT_MODEL;
  if (model.length > 160 || !PENDING_MODEL_RE.test(model)) return '';
  return model;
}

export function normalizePendingChat(raw, now = Date.now()) {
  let obj = raw;
  if (typeof raw === 'string') {
    try { obj = JSON.parse(raw); } catch { return null; }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  if (typeof obj.prompt !== 'string') return null;
  const prompt = obj.prompt.trim().slice(0, MAX_PENDING_PROMPT_CHARS);
  if (!prompt) return null;
  const ts = Number(obj.ts);
  if (!Number.isFinite(ts) || ts <= 0) return null;
  const current = Number.isFinite(now) ? now : Date.now();
  if (current - ts > PENDING_CHAT_TTL_MS || ts - current > 5 * 60 * 1000) return null;
  const model = normalizePendingModel(obj.model);
  if (!model) return null;
  return { model, prompt, ts };
}

export function savePendingChat({ model, prompt, ts = Date.now() } = {}, storage) {
  if (typeof prompt !== 'string') return null;
  const cleanPrompt = prompt.trim().slice(0, MAX_PENDING_PROMPT_CHARS);
  if (!cleanPrompt) return null;
  const safeModel = normalizePendingModel(model) || DEFAULT_CHAT_MODEL;
  const record = {
    model: safeModel,
    prompt: cleanPrompt,
    ts: Number.isFinite(ts) && ts > 0 ? ts : Date.now(),
  };
  try { resolveStore(storage)?.setItem?.(PENDING_CHAT_KEY, JSON.stringify(record)); } catch {}
  return record;
}

export function peekPendingChat(storage, now = Date.now()) {
  try {
    const store = resolveStore(storage);
    const raw = store?.getItem?.(PENDING_CHAT_KEY);
    if (!raw) return null;
    const normalized = normalizePendingChat(raw, now);
    if (!normalized) {
      store?.removeItem?.(PENDING_CHAT_KEY);
      return null;
    }
    return normalized;
  } catch { return null; }
}

export function takePendingChat(storage, now = Date.now()) {
  try {
    const store = resolveStore(storage);
    const raw = store?.getItem?.(PENDING_CHAT_KEY);
    store?.removeItem?.(PENDING_CHAT_KEY);
    if (!raw) return null;
    return normalizePendingChat(raw, now);
  } catch { return null; }
}

export function clearPendingChat(storage) {
  try { resolveStore(storage)?.removeItem?.(PENDING_CHAT_KEY); } catch {}
}
