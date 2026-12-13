import { MODEL_CATALOG } from './models-data.mjs';

const DEFAULT_DEMO_MODEL = {
  id: 'glm-5.3-flash-uncensored',
  name: 'GLM 5.3 Flash Uncensored',
  status: 'live',
};

const MAX_HISTORY_TURNS = 6;
const MAX_PROMPT_CHARS = 2000;

/**
 * Selects non-TEE, non-routed Apple Silicon pool uncensored models safe for
 * unauthenticated X-Demo-Token requests and instant browser trials.
 */
export function selectDemoPoolModels(catalog = MODEL_CATALOG) {
  const seen = new Set();
  const candidates = [];
  for (const item of Array.isArray(catalog) ? catalog : []) {
    if (!item || item.kind !== 'uncensored') continue;
    if (item.source === 'router') continue;
    const id = String(item.id || item.slug || '').trim();
    const name = String(item.name || id).trim();
    if (!id || id === 'default' || seen.has(id)) continue;
    if (item.tee || /(-tee|\btee\b)/i.test(id) || /\btee\b/i.test(name)) continue;
    seen.add(id);
    candidates.push({
      id,
      name,
      status: item.status || 'listed',
    });
  }

  if (!candidates.length) {
    return [{ ...DEFAULT_DEMO_MODEL }];
  }

  const nonOff = candidates.filter((m) => m.status !== 'off');
  const pool = nonOff.length ? nonOff : candidates;
  const rank = (m) => {
    if (m.status === 'live' && m.id === DEFAULT_DEMO_MODEL.id) return 0;
    if (m.status === 'live') return 1;
    if (m.id === DEFAULT_DEMO_MODEL.id) return 2;
    if (m.status === 'busy') return 3;
    return 4;
  };
  return pool.slice().sort((a, b) => rank(a) - rank(b));
}

/**
 * Maps gateway stream errors into plain-English guidance and upgrade state.
 */
export function classifyTryError(err) {
  const code = String(err?.code || '').toLowerCase();
  const status = Number(err?.status || 0);
  if (
    code === 'quota_exhausted'
    || code === 'demo_session_rate_limited'
    || code === 'demo_concurrency_exceeded'
    || code === 'insufficient_credits'
    || status === 402
  ) {
    return {
      message: 'Free browser demo turn limit reached. Create a free API key for 1,000,000 daily tokens on available Apple Silicon models.',
      showUpgradeCta: true,
    };
  }
  if (code === 'routed_model_demo_forbidden') {
    return {
      message: 'That model requires an API key. Pick GLM 5.3 Flash Uncensored above or mint a free key in Console.',
      showUpgradeCta: true,
    };
  }
  if (status === 429) {
    return {
      message: 'Demo slots are busy right now. Wait a few seconds or create a free API key in Console for dedicated limits.',
      showUpgradeCta: true,
    };
  }
  if (status === 503 || code === 'model_offline' || code === 'queue_full' || code === 'no_capacity') {
    return {
      message: 'This model slot is currently busy or offline. Try another model above or open Console.',
      showUpgradeCta: false,
    };
  }
  const raw = String(err?.message || '').trim();
  return {
    message: raw || 'Request failed before streaming began. Try again in a moment.',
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

  wrap.appendChild(label);
  wrap.appendChild(body);
  logEl.appendChild(wrap);
  logEl.scrollTop = logEl.scrollHeight;
  return body;
}

/**
 * Wires the instant-try demo widget inside /uncensored/.
 * Never mints a demo token on page load; session minting stays lazy on submit.
 */
export function initUncensoredTry({
  doc = typeof document !== 'undefined' ? document : null,
  streamFn,
  getAuthMode = () => 'anonymous',
  loadApiKey = () => '',
  catalog = MODEL_CATALOG,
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
  const promptButtons = [...root.querySelectorAll('[data-try-prompt]')];

  if (!modelEl || !formEl || !inputEl || !sendBtn || !stopBtn || !logEl || !statusEl) {
    return null;
  }

  if (!modelEl.options || modelEl.options.length === 0) {
    for (const m of selectDemoPoolModels(catalog)) {
      const opt = doc.createElement('option');
      opt.value = m.id;
      opt.textContent = m.name;
      modelEl.appendChild(opt);
    }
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

  const runPrompt = async (rawPrompt) => {
    if (busy) return;
    const prompt = String(rawPrompt || '').trim().slice(0, MAX_PROMPT_CHARS);
    if (!prompt) return;

    const model = String(modelEl.value || DEFAULT_DEMO_MODEL.id).trim();
    if (history.length === 0) {
      logEl.textContent = '';
    }
    if (upgradeCtaEl) {
      upgradeCtaEl.dataset.highlight = 'false';
    }

    appendMessageElement(doc, logEl, 'user', prompt);
    const assistantBody = appendMessageElement(doc, logEl, 'assistant', '');
    inputEl.value = '';

    const priorTurns = history.slice(-(MAX_HISTORY_TURNS * 2));
    const messages = [...priorTurns, { role: 'user', content: prompt }];

    controller = new AbortController();
    setBusy(true);
    const mode = getAuthMode();
    const hasKey = Boolean(mode === 'key' && loadApiKey());
    setStatus(hasKey ? 'Streaming with your saved API key...' : 'Starting zero-signup demo session...');

    const startedAt = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
    let firstTokenAt = null;
    let assembled = '';
    let doneEvent = null;

    try {
      for await (const ev of streamFn({
        model,
        messages,
        maxTokens: 768,
        signal: controller.signal,
      })) {
        if (ev.type === 'delta' && ev.text) {
          if (firstTokenAt === null) {
            firstTokenAt = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
            setStatus('Streaming response...');
          }
          assembled += ev.text;
          assistantBody.textContent = assembled;
          logEl.scrollTop = logEl.scrollHeight;
        } else if (ev.type === 'done') {
          doneEvent = ev;
        }
      }

      const finalReply = doneEvent?.content ?? assembled;
      assistantBody.textContent = finalReply || '(No text output returned.)';
      history.push({ role: 'user', content: prompt }, { role: 'assistant', content: finalReply });
      if (history.length > MAX_HISTORY_TURNS * 2) {
        history.splice(0, history.length - MAX_HISTORY_TURNS * 2);
      }

      const ttftMs = firstTokenAt !== null ? Math.max(1, firstTokenAt - startedAt) : null;
      const metricText = formatTryMetrics({
        ttftMs,
        usage: doneEvent?.usage || null,
        timing: doneEvent?.timing || null,
      });
      setStatus(metricText || 'Completed.');
    } catch (err) {
      if (err?.name === 'AbortError') {
        if (!assembled) {
          assistantBody.textContent = '(Generation stopped.)';
        }
        setStatus('Stopped.');
      } else {
        const info = classifyTryError(err);
        assistantBody.textContent = info.message;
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
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      runPrompt(inputEl.value);
    }
  });

  for (const btn of promptButtons) {
    btn.addEventListener('click', () => {
      const prompt = btn.getAttribute('data-try-prompt') || '';
      if (!prompt || busy) return;
      inputEl.value = prompt;
      runPrompt(prompt);
    });
  }

  return { runPrompt, history };
}
