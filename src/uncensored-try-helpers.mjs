import {
  DEFAULT_CHAT_MODEL,
  PENDING_CHAT_KEY,
  PENDING_CHAT_TTL_MS,
  clearPendingChat,
  peekPendingChat,
  savePendingChat,
  takePendingChat,
} from '../console/pending-chat.mjs';

export {
  DEFAULT_CHAT_MODEL,
  PENDING_CHAT_KEY,
  PENDING_CHAT_TTL_MS,
  clearPendingChat,
  peekPendingChat,
  savePendingChat,
  takePendingChat,
};

const PREFERRED_DEMO_MODEL_ID = DEFAULT_CHAT_MODEL;
const MAX_HISTORY_TURNS = 6;
const MAX_PROMPT_CHARS = 2000;

/**
 * Builds the Console sign-in handoff URL for an anonymous prompt submit,
 * preserving ?ref= when present on the landing page URL.
 */
export function buildSignInChatHref(model, search = '') {
  const targetModel = String(model || '').trim() || DEFAULT_CHAT_MODEL;
  const params = new URLSearchParams();
  params.set('model', targetModel);
  params.set('signin', '1');
  try {
    const incoming = new URLSearchParams(search || '');
    const ref = String(incoming.get('ref') || '').trim();
    if (ref && ref.length <= 64 && /^[a-z0-9._-]+$/i.test(ref)) {
      params.set('ref', ref);
    }
  } catch {
    // Ignore malformed query strings.
  }
  return `/console/?${params.toString()}`;
}

/**
 * Picks the lowest-latency reasoning_effort supported by a demo pool model
 * ('none' when available, else 'low') so instant-try replies stream immediately.
 */
export function pickDemoReasoningEffort(item) {
  const raw = item?.liveCaps?.supportedReasoningEfforts
    ?? item?.capabilities?.supported_reasoning_efforts
    ?? item?.capabilities?.reasoning_efforts;
  if (!Array.isArray(raw) || raw.length === 0) return '';
  const efforts = raw
    .filter((e) => typeof e === 'string')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (efforts.includes('none')) return 'none';
  if (efforts.includes('low')) return 'low';
  return '';
}

/**
 * Selects non-TEE Apple Silicon pool uncensored models using an explicit
 * whitelist (`source === 'apple_silicon'`). Excludes truthy `item.tee`, `-tee`,
 * `router`, unknown-source, and `'off'` items, and returns `[]` when no
 * eligible pool model exists.
 */
export function selectDemoPoolModels(catalog = []) {
  const seen = new Set();
  const candidates = [];
  for (const item of Array.isArray(catalog) ? catalog : []) {
    if (!item || item.kind !== 'uncensored') continue;
    if (item.tee) continue;
    if (item.source !== 'apple_silicon') continue;
    const id = String(item.id || item.slug || '').trim();
    const name = String(item.name || id).trim();
    if (!id || id === 'default' || seen.has(id)) continue;
    if (/(-tee|\btee\b)/i.test(id) || /\btee\b/i.test(name)) continue;
    if (item.status === 'off') continue;

    seen.add(id);
    candidates.push({
      id,
      name,
      status: item.status || 'listed',
      reasoningEffort: pickDemoReasoningEffort(item),
    });
  }

  if (!candidates.length) {
    return [];
  }

  const rank = (m) => {
    if (m.status === 'live' && m.id === PREFERRED_DEMO_MODEL_ID) return 0;
    if (m.status === 'live') return 1;
    if (m.id === PREFERRED_DEMO_MODEL_ID) return 2;
    if (m.status === 'busy') return 3;
    return 4;
  };
  return candidates.slice().sort((a, b) => rank(a) - rank(b));
}

/**
 * Maps gateway stream errors into fixed public messages without echoing raw
 * server error text into the DOM.
 */
export function classifyTryError(err, { usedSavedKey = false, hasSavedKey = false } = {}) {
  const code = String(err?.code || '').toLowerCase();
  const status = Number(err?.status || 0);
  if (
    code === 'quota_exhausted'
    || code === 'demo_session_rate_limited'
    || code === 'demo_concurrency_exceeded'
    || code === 'insufficient_credits'
    || status === 402
  ) {
    if (usedSavedKey) {
      return {
        message: 'Your saved API key reached its quota or credit limit. Open Console to check usage or add credits.',
        showUpgradeCta: true,
      };
    }
    if (hasSavedKey) {
      return {
        message: 'Browser demo limit reached. Tick "Use my saved Console API key" above to continue with your key.',
        showUpgradeCta: false,
      };
    }
    return {
      message: 'Browser demo limit reached. Open Console API Keys to continue with your own key.',
      showUpgradeCta: true,
    };
  }
  if (code === 'routed_model_demo_forbidden') {
    return {
      message: 'That model requires an API key. Pick an available Apple Silicon model above or open Console API Keys.',
      showUpgradeCta: true,
    };
  }
  if (status === 429) {
    return {
      message: 'Demo slots are busy right now. Wait a few seconds or open Console API Keys for your own key limits.',
      showUpgradeCta: true,
    };
  }
  if (status === 503 || code === 'model_offline' || code === 'queue_full' || code === 'no_capacity') {
    return {
      message: 'This model slot is currently busy or offline. Try another model above or open Console.',
      showUpgradeCta: false,
    };
  }
  return {
    message: 'Request failed before streaming completed. Try again in a moment or open Console.',
    showUpgradeCta: false,
  };
}

/**
 * Formats observed TTFT, token count, and client-side decode speed.
 */
export function formatTryMetrics({ ttftMs = null, usage = null, timing = null } = {}) {
  const parts = [];
  if (Number.isFinite(ttftMs) && ttftMs > 0) {
    parts.push(ttftMs >= 1000 ? `First token ${(ttftMs / 1000).toFixed(1)}s` : `First token ${Math.round(ttftMs)}ms`);
  }
  const outTokens = Number(usage?.completion_tokens) || 0;
  const totalTokens = Number(usage?.total_tokens) || (Number(usage?.prompt_tokens) || 0) + outTokens;
  if (outTokens > 0) {
    parts.push(`${outTokens} output tokens`);
  } else if (totalTokens > 0) {
    parts.push(`${totalTokens} tokens`);
  }
  const decodeMs = Number(timing?.decodeMs);
  if (outTokens >= 6 && Number.isFinite(decodeMs) && decodeMs >= 120) {
    const tps = outTokens / (decodeMs / 1000);
    if (Number.isFinite(tps) && tps > 0 && tps < 2000) {
      parts.push(`${Math.round(tps)} tok/s`);
    }
  }
  return parts.join(' | ');
}

function appendMessageElement(doc, logEl, role, initialText) {
  const wrap = doc.createElement('div');
  wrap.className = `seo-try-msg seo-try-msg--${role}`;

  const label = doc.createElement('span');
  label.className = 'seo-try-msg-role';
  label.textContent = role === 'user' ? 'You' : (role === 'assistant' ? 'Model' : 'Notice');

  const body = doc.createElement('div');
  body.className = 'seo-try-msg-body';
  body.textContent = initialText || '';
  if (role === 'user') body.dataset.conversation = ''; // never translated on /zh/

  wrap.appendChild(label);
  wrap.appendChild(body);
  logEl.appendChild(wrap);
  logEl.scrollTop = logEl.scrollHeight;
  return body;
}

/**
 * Wires the sign-in-gated uncensored chat composer inside /uncensored/.
 * Anonymous visitors save their prompt and redirect to Console sign-in without
 * starting a demo stream. Signed-in visitors stream with their saved API key.
 */
export function initUncensoredTry({
  doc = typeof document !== 'undefined' ? document : null,
  streamFn,
  getAuthMode = () => 'anonymous',
  loadApiKey = () => '',
  catalog = [],
  storage = undefined,
  locationObj = typeof location !== 'undefined' ? location : null,
  navigate = null,
  now = () => Date.now(),
} = {}) {
  if (!doc || typeof streamFn !== 'function') return null;
  const root = doc.querySelector('[data-instant-try]');
  if (!root || root.dataset.bound === 'true') return null;
  root.dataset.bound = 'true';

  const modelEl = root.querySelector('#seo-try-model');
  const formEl = root.querySelector('#seo-try-form');
  const inputEl = root.querySelector('#seo-try-input');
  const sendBtn = root.querySelector('#seo-try-send');
  const stopBtn = root.querySelector('#seo-try-stop');
  const logEl = root.querySelector('#seo-try-log');
  const statusEl = root.querySelector('#seo-try-status');
  const upgradeCtaEl = root.querySelector('#seo-try-upgrade');
  const continueEl = root.querySelector('#seo-try-continue');
  const keyNoticeEl = root.querySelector('#seo-try-key-notice');
  const promptButtons = [...root.querySelectorAll('[data-try-prompt]')];

  if (!modelEl || !formEl || !inputEl || !sendBtn || !stopBtn || !logEl || !statusEl) {
    return null;
  }

  const syncContinueLink = () => {
    if (!continueEl) return;
    const selected = String(modelEl.value || '').trim();
    continueEl.href = selected ? `/console/?model=${encodeURIComponent(selected)}` : '/console/';
  };

  const selectedReasoningEffort = () => {
    const selected = String(modelEl.value || '').trim();
    const options = modelEl.options ? [...modelEl.options] : [];
    const opt = options.find((o) => String(o?.value || '').trim() === selected) || null;
    return String(opt?.dataset?.reasoningEffort || opt?.getAttribute?.('data-reasoning-effort') || '').trim().toLowerCase();
  };

  if ((!modelEl.options || modelEl.options.length === 0) && Array.isArray(catalog) && catalog.length > 0) {
    for (const m of selectDemoPoolModels(catalog)) {
      const opt = doc.createElement('option');
      opt.value = m.id;
      opt.textContent = m.name;
      if (m.reasoningEffort) {
        if (opt.dataset) opt.dataset.reasoningEffort = m.reasoningEffort;
        opt.setAttribute?.('data-reasoning-effort', m.reasoningEffort);
      }
      modelEl.appendChild(opt);
    }
  }
  syncContinueLink();
  modelEl.addEventListener('change', syncContinueLink);

  if (root.dataset.demoUnavailable === 'true' || !String(modelEl.value || '').trim()) {
    modelEl.disabled = true;
    inputEl.disabled = true;
    sendBtn.disabled = true;
    for (const btn of promptButtons) btn.disabled = true;
    return { runPrompt: async () => {}, history: [] };
  }

  const readSavedKey = () => {
    if (getAuthMode() !== 'key') return '';
    return String(loadApiKey() || '').trim();
  };

  const hasSavedKey = () => {
    try {
      return Boolean(readSavedKey());
    } catch {
      return false;
    }
  };

  if (keyNoticeEl && hasSavedKey()) {
    keyNoticeEl.hidden = false;
  }

  const history = [];
  let controller = null;
  let busy = false;

  const setBusy = (nextBusy) => {
    busy = nextBusy;
    sendBtn.disabled = nextBusy;
    inputEl.disabled = nextBusy;
    stopBtn.hidden = !nextBusy;
    stopBtn.disabled = !nextBusy;
  };

  const setStatus = (text, isError = false) => {
    statusEl.textContent = text;
    if (isError) {
      statusEl.dataset.state = 'error';
    } else {
      delete statusEl.dataset.state;
    }
  };

  const pushTurnHistory = (prompt, replyText) => {
    history.push({ role: 'user', content: prompt }, { role: 'assistant', content: replyText });
    if (history.length > MAX_HISTORY_TURNS * 2) {
      history.splice(0, history.length - MAX_HISTORY_TURNS * 2);
    }
  };

  const redirectToConsoleSignIn = (model, prompt) => {
    const targetModel = String(model || '').trim() || DEFAULT_CHAT_MODEL;
    savePendingChat({ model: targetModel, prompt, ts: now() }, storage);
    const href = buildSignInChatHref(targetModel, locationObj?.search || '');
    if (typeof navigate === 'function') {
      navigate(href);
    } else if (typeof locationObj?.assign === 'function') {
      locationObj.assign(href);
    }
  };

  const runPrompt = async (rawPrompt) => {
    if (busy) return;
    const prompt = String(rawPrompt || '').trim().slice(0, MAX_PROMPT_CHARS);
    const model = String(modelEl.value || '').trim() || DEFAULT_CHAT_MODEL;
    if (!prompt) return;

    let savedKey = '';
    try {
      savedKey = readSavedKey();
    } catch {
      setStatus('Request failed before streaming completed. Try again in a moment or open Console.', true);
      return;
    }

    if (!savedKey) {
      redirectToConsoleSignIn(model, prompt);
      return;
    }

    if (upgradeCtaEl) {
      upgradeCtaEl.dataset.highlight = 'false';
    }

    controller = new AbortController();
    setBusy(true);

    const startedAt = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
    let firstTokenAt = null;
    let assembled = '';
    let doneEvent = null;
    let assistantBody = null;

    try {
      if (getAuthMode() === 'key' && keyNoticeEl) keyNoticeEl.hidden = false;

      if (history.length === 0) {
        logEl.textContent = '';
      }
      logEl.hidden = false;
      syncContinueLink();
      if (continueEl) {
        continueEl.hidden = false;
      }
      appendMessageElement(doc, logEl, 'user', prompt);
      assistantBody = appendMessageElement(doc, logEl, 'assistant', '');
      inputEl.value = '';

      const priorTurns = history.slice(-(MAX_HISTORY_TURNS * 2));
      const messages = [...priorTurns, { role: 'user', content: prompt }];

      const reasoningEffort = selectedReasoningEffort();
      let sawReasoning = false;
      setStatus('Streaming with your saved API key...');

      for await (const ev of streamFn({
        model,
        // Signed-in visitors always stream with their saved API key.
        useDemo: false,
        messages,
        maxTokens: 768,
        signal: controller.signal,
        ...(reasoningEffort ? { reasoningEffort } : {}),
      })) {
        if (ev.type === 'reasoning' && ev.text) {
          if (firstTokenAt === null && !sawReasoning) {
            sawReasoning = true;
            setStatus('Thinking...');
            if (!assembled) {
              assistantBody.textContent = 'Thinking...';
              logEl.scrollTop = logEl.scrollHeight;
            }
          }
        } else if (ev.type === 'delta' && ev.text) {
          if (firstTokenAt === null) {
            firstTokenAt = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
            setStatus('Streaming response...');
          }
          assembled += ev.text;
          assistantBody.dataset.conversation = '';
          assistantBody.textContent = assembled;
          logEl.scrollTop = logEl.scrollHeight;
        } else if (ev.type === 'done') {
          doneEvent = ev;
        }
      }

      const finalReply = doneEvent?.content ?? assembled;
      const fallbackReply = sawReasoning
        ? '(Model spent its reply budget on internal reasoning before answering. Try a shorter prompt or open Console Chat.)'
        : '(No text output returned.)';
      const renderedReply = finalReply || fallbackReply;
      if (finalReply) assistantBody.dataset.conversation = '';
      assistantBody.textContent = renderedReply;
      pushTurnHistory(prompt, renderedReply);

      const ttftMs = firstTokenAt !== null ? Math.max(1, firstTokenAt - startedAt) : null;
      const metricText = formatTryMetrics({
        ttftMs,
        usage: doneEvent?.usage || null,
        timing: doneEvent?.timing || null,
      });
      if (!finalReply && sawReasoning) {
        setStatus(metricText ? `No visible reply returned (${metricText}).` : 'No visible reply returned.', true);
      } else {
        setStatus(metricText || 'Completed.');
      }
    } catch (err) {
      if (err?.name === 'AbortError') {
        const stoppedText = assembled || '(Generation stopped.)';
        if (assistantBody) assistantBody.textContent = stoppedText;
        pushTurnHistory(prompt, stoppedText);
        setStatus('Stopped.');
      } else {
        const info = classifyTryError(err, { usedSavedKey: true, hasSavedKey: true });
        if (assistantBody) {
          delete assistantBody.dataset.conversation;
          assistantBody.textContent = info.message;
        }
        setStatus(info.message, true);
        if (info.showUpgradeCta && upgradeCtaEl) {
          upgradeCtaEl.dataset.highlight = 'true';
        }
      }
    } finally {
      controller = null;
      setBusy(false);
    }
  };

  formEl.addEventListener('submit', (event) => {
    event.preventDefault();
    runPrompt(inputEl.value);
  });

  stopBtn.addEventListener('click', () => {
    if (controller) controller.abort();
  });

  inputEl.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      runPrompt(inputEl.value);
    }
  });

  for (const btn of promptButtons) {
    btn.addEventListener('click', () => {
      const prompt = btn.getAttribute('data-try-prompt') || '';
      if (!prompt || busy) return;
      runPrompt(prompt);
    });
  }

  return { runPrompt, history };
}

/**
 * Wires the tabbed quickstart snippet switcher and copy button on /uncensored/.
 */
export function initHubQuickstart({
  doc = typeof document !== 'undefined' ? document : null,
  nav = typeof navigator !== 'undefined' ? navigator : null,
} = {}) {
  if (!doc || typeof doc.querySelector !== 'function') return null;
  const root = doc.querySelector('[data-uhub-tabs]');
  if (!root || root.dataset.bound === 'true') return null;
  root.dataset.bound = 'true';

  const tabs = [...root.querySelectorAll('[data-uhub-tab]')];
  const panels = [...root.querySelectorAll('[data-uhub-panel]')];
  const copyBtn = root.querySelector('[data-uhub-copy]');

  const selectTab = (tabId) => {
    for (const btn of tabs) {
      const active = btn.getAttribute('data-uhub-tab') === tabId;
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
      btn.setAttribute('tabindex', active ? '0' : '-1');
    }
    for (const panel of panels) {
      panel.hidden = panel.getAttribute('data-uhub-panel') !== tabId;
    }
  };

  for (const btn of tabs) {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-uhub-tab');
      if (id) selectTab(id);
    });
    // ARIA tabs pattern: arrows/Home/End move focus and selection between tabs.
    btn.addEventListener('keydown', (event) => {
      const idx = tabs.indexOf(btn);
      const last = tabs.length - 1;
      const next = { ArrowRight: idx === last ? 0 : idx + 1, ArrowLeft: idx === 0 ? last : idx - 1, Home: 0, End: last }[event.key];
      if (next === undefined) return;
      event.preventDefault?.();
      const target = tabs[next];
      const id = target.getAttribute('data-uhub-tab');
      if (id) selectTab(id);
      target.focus?.();
    });
  }

  if (copyBtn) {
    const copyLabel = copyBtn.textContent;
    let copyResetTimer = null;
    copyBtn.addEventListener('click', async () => {
      const activePanel = panels.find((p) => !p.hidden) || panels[0];
      const codeEl = activePanel?.querySelector('code');
      const text = codeEl?.textContent || '';
      if (!text || !nav?.clipboard?.writeText) return;
      try {
        await nav.clipboard.writeText(text);
        copyBtn.textContent = 'Copied';
        clearTimeout(copyResetTimer);
        copyResetTimer = setTimeout(() => {
          copyBtn.textContent = copyLabel;
        }, 1600);
      } catch {
        // Ignore clipboard permission errors in restricted browsers.
      }
    });
  }

  return { selectTab };
}
