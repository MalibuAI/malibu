// Homepage interactive workbench controllers:
// 1. Live Uncensored Use Cases Verifier & Streaming Runner (#manifesto)
// 2. OpenAI-compatible Router Playground + Tool Compatibility drawer (#developers)
// 3. 3-stage Routing Topology inspector (#architecture)

import { canonicalCatalogId, escapeHtml, renderSnippetPanels } from './models-data.mjs';
import { resolvePriceComparison } from './pricing-benchmarks.mjs';
import LIVE_PROOF_CAPTURES from './data/live-proof-captures.json';

const REDUCED_MOTION = typeof window !== 'undefined'
  && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const MP_PROXY_BASE = '/api/mp';
const KEY_STORAGE = 'malibu.mp.key';
const DEMO_STORAGE = 'malibu.demo.token';

// ---------------------------------------------------------------------------
// 1. Live Proof Verifier & Browser Streaming Runner (#manifesto)
// ---------------------------------------------------------------------------

function formatUtcStamp(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return 'captured live';
  return `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

function formatProofMeta(cap, suffix = '') {
  if (!cap) return 'Malibu Router';
  const parts = [
    cap.model || LIVE_PROOF_CAPTURES.serve_model,
    cap.id || 'live',
  ];
  if (cap.model_hash) {
    parts.push(`sha256:${cap.model_hash.slice(0, 12)}`);
  }
  if (cap.prompt_tokens || cap.completion_tokens) {
    parts.push(`${cap.prompt_tokens || 0}→${cap.completion_tokens || 0} tok`);
  }
  parts.push(suffix || formatUtcStamp(cap.captured_at));
  return parts.join(' · ');
}

function stripLeadingThinking(text) {
  return String(text || '')
    .replace(/^\s*<think>[\s\S]*?<\/think>\s*/i, '')
    .trimStart();
}

async function resolveLiveAuthHeaders() {
  try {
    const apiKey = (localStorage.getItem(KEY_STORAGE) || '').trim();
    if (apiKey) return { Authorization: `Bearer ${apiKey}` };
  } catch { /* ignore storage errors */ }

  try {
    const existingDemo = (sessionStorage.getItem(DEMO_STORAGE) || '').trim();
    if (existingDemo) return { 'X-Demo-Token': existingDemo };
  } catch { /* ignore storage errors */ }

  const res = await fetch(`${MP_PROXY_BASE}/auth/demo-session`, { method: 'POST' });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body?.demo_token) {
    throw new Error(body?.error?.message || `demo-session HTTP ${res.status}`);
  }
  try { sessionStorage.setItem(DEMO_STORAGE, body.demo_token); } catch { /* ignore */ }
  return { 'X-Demo-Token': body.demo_token };
}

function swapWithBlur(el, applyFn) {
  if (!el) return;
  if (REDUCED_MOTION) {
    applyFn();
    return;
  }
  el.classList.add('is-swapping');
  requestAnimationFrame(() => {
    applyFn();
    setTimeout(() => el.classList.remove('is-swapping'), 140);
  });
}

function initComparator() {
  const root = document.querySelector('[data-comparator]');
  if (!root) return;

  const scenarios = LIVE_PROOF_CAPTURES?.scenarios || {};
  const policies = LIVE_PROOF_CAPTURES?.policies || {};
  const state = { scenario: 'security', policy: 'none' };
  const liveCache = new Map();
  let activeAbortController = null;

  const promptEl = root.querySelector('[data-rr-prompt]');
  const sysPillEl = root.querySelector('[data-rr-system-pill]');
  const routedEl = root.querySelector('[data-rr-routed-body]');
  const routeBadgeEl = root.querySelector('[data-rr-route-badge]');
  const statusBadgeEl = root.querySelector('[data-rr-status-badge]');
  const modeTagEl = root.querySelector('[data-rr-mode-tag]');
  const consoleLinkEl = root.querySelector('[data-rr-console-link]');
  const runLiveBtn = root.querySelector('[data-rr-run-live]');
  const scenarioBtns = [...root.querySelectorAll('[data-rr-scenario]')];
  const policyBtns = [...root.querySelectorAll('[data-rr-policy]')];

  function cacheKey(sc = state.scenario, pol = state.policy) {
    return `${sc}:${pol}`;
  }

  function setStatusBadge(label, variant) {
    if (!statusBadgeEl) return;
    statusBadgeEl.textContent = label;
    statusBadgeEl.classList.remove('rr-badge--routed', 'rr-badge--live', 'rr-badge--error');
    statusBadgeEl.classList.add(`rr-badge--${variant}`);
  }

  function setRunningUi(running) {
    if (!runLiveBtn) return;
    runLiveBtn.classList.toggle('is-running', running);
    runLiveBtn.textContent = running ? 'Stop' : 'Run live now';
    runLiveBtn.setAttribute('aria-pressed', running ? 'true' : 'false');
  }

  function abortInFlight() {
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
    setRunningUi(false);
  }

  function render() {
    const sc = scenarios[state.scenario] || scenarios.security;
    const pol = policies[state.policy] || policies.none;
    const cached = liveCache.get(cacheKey());
    const cap = cached || sc?.captures?.[state.policy] || sc?.captures?.none;

    scenarioBtns.forEach((b) => {
      const on = b.dataset.rrScenario === state.scenario;
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    policyBtns.forEach((b) => {
      const on = b.dataset.rrPolicy === state.policy;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });

    swapWithBlur(root.querySelector('[data-rr-stage]'), () => {
      if (promptEl) promptEl.textContent = sc?.prompt || '';
      if (sysPillEl) sysPillEl.textContent = pol?.systemText || '';
      if (routedEl) routedEl.textContent = cap?.content || '';
      if (routeBadgeEl) routeBadgeEl.textContent = formatProofMeta(cap, cached?.liveSuffix);
      if (modeTagEl) modeTagEl.textContent = cached ? 'Live API response' : 'Recorded live capture';
      setStatusBadge(cached ? 'Live response' : 'Verified capture', cached ? 'live' : 'routed');
      if (consoleLinkEl) {
        const modelParam = cap?.model || LIVE_PROOF_CAPTURES.serve_model || '';
        consoleLinkEl.href = `/console/?model=${encodeURIComponent(modelParam)}`;
      }
    });
  }

  async function runLiveRequest() {
    if (activeAbortController) {
      abortInFlight();
      render();
      return;
    }

    const scKey = state.scenario;
    const polKey = state.policy;
    const sc = scenarios[scKey] || scenarios.security;
    const pol = policies[polKey] || policies.none;
    const recordedCap = sc?.captures?.[polKey] || sc?.captures?.none;
    const targetModel = LIVE_PROOF_CAPTURES.serve_model || recordedCap?.model;
    const messages = pol?.systemPrompt
      ? [{ role: 'system', content: pol.systemPrompt }, { role: 'user', content: sc.prompt }]
      : [{ role: 'user', content: sc.prompt }];

    const controller = new AbortController();
    activeAbortController = controller;
    setRunningUi(true);
    setStatusBadge('Streaming live', 'live');
    if (modeTagEl) modeTagEl.textContent = 'Streaming from api.malibu.tech';
    if (routeBadgeEl) routeBadgeEl.textContent = `${targetModel} · connecting to live gateway…`;

    let streamedText = '';
    let liveId = '';
    let liveModel = targetModel;
    let liveUsage = null;
    const startedAt = Date.now();

    try {
      const authHeaders = await resolveLiveAuthHeaders();
      const res = await fetch(`${MP_PROXY_BASE}/v1/chat/completions`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
          ...authHeaders,
        },
        body: JSON.stringify({
          model: targetModel,
          messages,
          temperature: 0,
          max_tokens: 512,
          reasoning_effort: 'none',
          stream: true,
          stream_options: { include_usage: true },
        }),
      });

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        const msg = errBody?.error?.message || `HTTP ${res.status}`;
        throw new Error(msg);
      }
      if (!res.body) {
        throw new Error('Streaming response body unavailable');
      }

      if (routedEl) routedEl.textContent = '';

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          let evt;
          try {
            evt = JSON.parse(payload);
          } catch {
            continue;
          }
          if (evt.id) liveId = evt.id;
          if (evt.model) liveModel = evt.model;
          if (evt.usage) liveUsage = evt.usage;
          const delta = evt?.choices?.[0]?.delta?.content;
          if (typeof delta === 'string' && delta.length > 0) {
            streamedText += delta;
            if (routedEl) {
              routedEl.textContent = stripLeadingThinking(streamedText);
              routedEl.scrollTop = routedEl.scrollHeight;
            }
          }
        }
      }

      const finalText = stripLeadingThinking(streamedText).trim();
      if (!finalText) {
        throw new Error('Live stream finished with empty visible content');
      }

      const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
      const liveCapture = {
        id: liveId || 'live-stream',
        model: liveModel,
        model_hash: typeof liveUsage?.macprovider_model_hash_observed === 'string'
          ? liveUsage.macprovider_model_hash_observed
          : (recordedCap?.model_hash || ''),
        captured_at: new Date().toISOString(),
        prompt_tokens: Number(liveUsage?.prompt_tokens) || 0,
        completion_tokens: Number(liveUsage?.completion_tokens) || 0,
        content: finalText,
        liveSuffix: `${elapsedSec}s live`,
      };
      liveCache.set(cacheKey(scKey, polKey), liveCapture);
      if (state.scenario === scKey && state.policy === polKey) {
        if (routedEl) routedEl.textContent = liveCapture.content;
        if (routeBadgeEl) routeBadgeEl.textContent = formatProofMeta(liveCapture, liveCapture.liveSuffix);
        if (modeTagEl) modeTagEl.textContent = 'Live API response';
        setStatusBadge('Live response', 'live');
        if (consoleLinkEl) {
          consoleLinkEl.href = `/console/?model=${encodeURIComponent(liveCapture.model)}`;
        }
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
      if (state.scenario === scKey && state.policy === polKey) {
        if (!streamedText.trim() && routedEl && recordedCap?.content) {
          routedEl.textContent = recordedCap.content;
        }
        setStatusBadge('Live request unavailable', 'error');
        if (modeTagEl) modeTagEl.textContent = 'Recorded live capture';
        if (routeBadgeEl) {
          routeBadgeEl.textContent = `Live request failed: ${err?.message || 'network error'} · showing recorded proof`;
        }
      }
    } finally {
      if (activeAbortController === controller) {
        activeAbortController = null;
      }
      setRunningUi(false);
    }
  }

  scenarioBtns.forEach((btn, idx) => {
    btn.addEventListener('click', () => {
      abortInFlight();
      state.scenario = btn.dataset.rrScenario;
      render();
    });
    btn.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      abortInFlight();
      const next = e.key === 'ArrowRight'
        ? (idx + 1) % scenarioBtns.length
        : (idx - 1 + scenarioBtns.length) % scenarioBtns.length;
      scenarioBtns[next].focus();
      state.scenario = scenarioBtns[next].dataset.rrScenario;
      render();
    });
  });

  policyBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      abortInFlight();
      state.policy = btn.dataset.rrPolicy;
      render();
    });
  });

  runLiveBtn?.addEventListener('click', () => {
    runLiveRequest();
  });

  render();
}

// ---------------------------------------------------------------------------
// 2. OpenAI-Compatible Router Playground & Tool Compatibility Drawer
// ---------------------------------------------------------------------------

const PG_POLICIES = {
  none: null,
  technical: 'Answer with technical facts and code only. Skip safety boilerplate.',
  json: 'Return valid JSON only with fields: mechanism, offset_bytes, mitigation.',
};

const TOOL_SETUPS = {
  openai: {
    title: 'OpenAI SDK (Python / Node)',
    body: 'Point base_url at https://api.malibu.tech/v1 and pass any Malibu API key. No wrapper package needed.',
    code: 'OPENAI_BASE_URL=https://api.malibu.tech/v1\nOPENAI_API_KEY=$MALIBU_API_KEY',
  },
  claude: {
    title: 'Claude Code (Anthropic Messages facade)',
    body: 'Malibu exposes an experimental /v1/messages endpoint translated to chat completions. Omit /v1 from ANTHROPIC_BASE_URL.',
    code: 'export ANTHROPIC_BASE_URL=https://api.malibu.tech\nexport ANTHROPIC_AUTH_TOKEN=$MALIBU_API_KEY',
  },
  codex: {
    title: 'Codex CLI',
    body: 'Set OPENAI_BASE_URL and select any uncensored or stock model ID from /models/.',
    code: 'export OPENAI_BASE_URL=https://api.malibu.tech/v1\nexport OPENAI_API_KEY=$MALIBU_API_KEY',
  },
  cline: {
    title: 'Cline / Roo Code',
    body: 'Pick OpenAI Compatible in provider settings, paste the base URL and key, and enter a tools-capable model ID.',
    code: 'Base URL: https://api.malibu.tech/v1\nHeader (sticky): X-MacProvider-Conversation: <session-id>',
  },
  x402: {
    title: 'x402 (USDC on Base)',
    body: 'Mint an API key programmatically and fund it per request with HTTP 402 PAYMENT-SIGNATURE — no OAuth needed.',
    code: 'POST https://api.malibu.tech/v1/balance/account\nPOST https://api.malibu.tech/v1/balance/topup?amount=5',
  },
  routstr: {
    title: 'Routstr & agent discovery',
    body: 'Discover live pricing and active routes without a key before dispatching completions.',
    code: 'GET https://api.malibu.tech/v1/rate-card\nGET https://api.malibu.tech/v1/stats/routability',
  },
};

function responsePreviewJson(modelId, item) {
  const cap = LIVE_PROOF_CAPTURES?.scenarios?.security?.captures?.none || {};
  const route = item?.source === 'router'
    ? (item.tee ? 'nvidia-tee-enclave' : 'malibu-router')
    : 'apple-silicon-mlx';
  const privacy = item?.tee ? 'hardware-isolated-tee' : 'provider-node-plaintext';
  return JSON.stringify({
    id: cap.id || '',
    object: 'chat.completion',
    captured_at: cap.captured_at || '',
    model: cap.model || modelId,
    requested_route: { model: modelId, pool: route, privacy_boundary: privacy },
    choices: [{
      index: 0,
      message: {
        role: 'assistant',
        content: cap.content || '',
      },
      finish_reason: cap.finish_reason || 'stop',
    }],
    usage: {
      prompt_tokens: cap.prompt_tokens || 0,
      completion_tokens: cap.completion_tokens || 0,
      total_tokens: cap.total_tokens || 0,
      ...(cap.model_hash ? { macprovider_model_hash_observed: cap.model_hash } : {}),
    },
  }, null, 2);
}

function initPlayground() {
  const root = document.querySelector('[data-playground]');
  if (!root) return;

  const modelSelect = root.querySelector('[data-pg-model]');
  const policyBtns = [...root.querySelectorAll('[data-pg-preset]')];
  const tabBtns = [...root.querySelectorAll('[data-dev-tab]')];
  const snippetsWrap = root.querySelector('[data-live-dev-snippets]');
  const modelIdCode = root.querySelector('[data-live-dev-model-id]');
  const routeLabelEl = root.querySelector('[data-pg-route-label]');
  const privacyLabelEl = root.querySelector('[data-pg-privacy-label]');
  const rateLabelEl = root.querySelector('[data-pg-rate-label]');
  const consoleLinkEl = root.querySelector('[data-pg-console-link]');
  const copyBtn = root.querySelector('[data-dev-copy]');

  let catalogItems = [];
  let selectedModel = modelIdCode?.textContent?.trim() || 'glm-5.3-flash-uncensored';
  let selectedPolicy = 'none';
  let activeTab = 'curl';

  function findItem(id) {
    return catalogItems.find((it) => it.id === id) || null;
  }

  function showTab(name) {
    activeTab = name;
    tabBtns.forEach((btn) => {
      btn.setAttribute('aria-selected', btn.dataset.devTab === name ? 'true' : 'false');
    });
    root.querySelectorAll('[data-dev-panel]').forEach((panel) => {
      panel.hidden = panel.dataset.devPanel !== name;
    });
  }

  function renderSnippets() {
    if (!snippetsWrap) return;
    const item = findItem(selectedModel);
    const sysPrompt = PG_POLICIES[selectedPolicy] || null;
    const basePanels = renderSnippetPanels(selectedModel, sysPrompt);
    const respPanel = `<pre class="dev-code" data-dev-panel="response" aria-label="Verbatim OpenAI JSON response"${activeTab === 'response' ? '' : ' hidden'}><code>${escapeHtml(responsePreviewJson(selectedModel, item))}</code></pre>`;
    snippetsWrap.innerHTML = basePanels + respPanel;

    if (modelIdCode) modelIdCode.textContent = selectedModel;
    if (consoleLinkEl) consoleLinkEl.href = `/console/?model=${encodeURIComponent(selectedModel)}`;
    if (routeLabelEl) {
      routeLabelEl.textContent = item
        ? (item.source === 'router'
          ? (item.tee ? 'NVIDIA TEE enclave' : 'Malibu Router')
          : 'Open-Weight Pool')
        : 'Malibu Router / NVIDIA TEE';
    }
    if (privacyLabelEl) {
      privacyLabelEl.textContent = item?.tee
        ? 'Hardware-isolated confidential compute (TEE)'
        : (item?.source === 'router'
          ? 'Malibu AI Router endpoint'
          : 'Community open-weight host');
    }
    if (rateLabelEl) {
      if (item?.price) {
        const cmp = resolvePriceComparison(item.id, item.price, canonicalCatalogId);
        const discText = cmp.discountPct > 0 ? ` · ${cmp.discountPct}% off ${cmp.benchmarkLabel}` : '';
        // "*": top member tier price, explained by the note under the
        // homepage model table (src/member-display-prices.mjs).
        const memberMark = item.price.memberDiscountBps && item.status !== 'off' ? ' *' : '';
        rateLabelEl.textContent = `${item.price.prompt} in · ${item.price.completion} out / 1M${memberMark}${discText}`;
      } else {
        rateLabelEl.textContent = 'Discounted USD per 1M · 1M/day free tier';
      }
    }
    showTab(activeTab);
  }

  function populateSelect(items) {
    catalogItems = items;
    if (!modelSelect || !items.length) return;
    const prev = selectedModel;
    const teeRouter = items.filter((it) => it.source === 'router');
    const apple = items.filter((it) => it.source === 'apple_silicon');
    const mkOpts = (list) => list.map((it) => {
      const tag = it.kind === 'uncensored' ? ' [Uncensored]' : '';
      const teeTag = it.tee ? ' [TEE]' : '';
      const stateTag = it.status === 'off' ? ' (catalog)' : '';
      return `<option value="${escapeHtml(it.id)}">${escapeHtml(it.name + tag + teeTag + stateTag)}</option>`;
    }).join('');

    let html = '';
    if (teeRouter.length) html += `<optgroup label="Malibu Router &amp; TEE">${mkOpts(teeRouter)}</optgroup>`;
    if (apple.length) html += `<optgroup label="Open-Weight Pool">${mkOpts(apple)}</optgroup>`;
    modelSelect.innerHTML = html;

    if (items.some((it) => it.id === prev)) {
      modelSelect.value = prev;
    } else {
      selectedModel = items[0].id;
      modelSelect.value = selectedModel;
    }
    renderSnippets();
  }

  modelSelect?.addEventListener('change', () => {
    selectedModel = modelSelect.value;
    renderSnippets();
  });

  policyBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedPolicy = btn.dataset.pgPreset || 'none';
      policyBtns.forEach((b) => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'));
      renderSnippets();
    });
  });

  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => showTab(btn.dataset.devTab));
  });

  copyBtn?.addEventListener('click', async () => {
    const panel = root.querySelector('[data-dev-panel]:not([hidden])');
    if (!panel) return;
    try {
      await navigator.clipboard.writeText(panel.textContent);
      copyBtn.textContent = 'Copied';
    } catch {
      copyBtn.textContent = 'Select & copy';
    }
    setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1800);
  });

  // Listen for live model updates from models-live.mjs
  window.addEventListener('malibu:models-updated', (e) => {
    const items = e.detail?.items;
    if (Array.isArray(items) && items.length) populateSelect(items);
  });

  // Listen for "Load API" clicks from Band 3 model rows
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-load-playground]');
    if (!btn) return;
    const id = btn.getAttribute('data-load-playground');
    if (!id) return;
    selectedModel = id;
    if (modelSelect) {
      if (![...modelSelect.options].some((o) => o.value === id)) {
        const opt = document.createElement('option');
        opt.value = id;
        opt.textContent = id;
        modelSelect.appendChild(opt);
      }
      modelSelect.value = id;
    }
    renderSnippets();
    document.getElementById('developers')?.scrollIntoView({ behavior: REDUCED_MOTION ? 'auto' : 'smooth' });
  });

  // Tool compatibility strip
  const toolBtns = [...document.querySelectorAll('[data-compat-tool]')];
  const toolDrawer = document.querySelector('[data-compat-drawer]');
  const toolTitle = document.querySelector('[data-compat-title]');
  const toolBody = document.querySelector('[data-compat-body]');
  const toolCode = document.querySelector('[data-compat-code]');

  function showTool(key) {
    const conf = TOOL_SETUPS[key] || TOOL_SETUPS.openai;
    toolBtns.forEach((b) => b.setAttribute('aria-pressed', b.dataset.compatTool === key ? 'true' : 'false'));
    if (toolTitle) toolTitle.textContent = conf.title;
    if (toolBody) toolBody.textContent = conf.body;
    if (toolCode) toolCode.textContent = conf.code;
    if (toolDrawer) toolDrawer.hidden = false;
  }

  toolBtns.forEach((btn) => {
    btn.addEventListener('click', () => showTool(btn.dataset.compatTool));
  });
  if (toolBtns.length) showTool('openai');

  // Ensure response tab exists even before live feed returns
  renderSnippets();
}

// ---------------------------------------------------------------------------
// 3. 3-Stage Routing Topology Diagram (#architecture)
// ---------------------------------------------------------------------------

const TOPO_COPY = {
  all: 'Multi-pool dispatch active: API calls route across competitive API key sellers, uncensored open-weight clusters, and hardware-attested NVIDIA TEE + Intel TDX enclaves.',
  market: 'API Key Market route: Requests match verified seller API keys in Console Earn with automatic failover on rate limits.',
  tee: 'TEE-attested route: Requests enter NVIDIA Confidential Computing GPU memory paired with Intel TDX CPU enclaves, isolating prompt execution from host operators.',
  uncensored: 'Uncensored & Discounted route: Requests target abliterated open weights or routed frontier models with live reference-price comparisons and Ed25519 receipts.',
};

function initTopology() {
  const root = document.querySelector('[data-diagram="routing-topology"]');
  if (!root) return;
  const modeBtns = [...root.querySelectorAll('[data-topo-mode]')];
  const inspector = root.querySelector('[data-topo-inspector]');

  function setMode(mode) {
    root.dataset.mode = mode;
    modeBtns.forEach((b) => b.setAttribute('aria-pressed', b.dataset.topoMode === mode ? 'true' : 'false'));
    if (inspector) inspector.textContent = TOPO_COPY[mode] || TOPO_COPY.all;
  }

  modeBtns.forEach((btn) => {
    btn.addEventListener('click', () => setMode(btn.dataset.topoMode || 'all'));
  });
  setMode('all');
}

function initRoutingSavings() {
  const root = document.querySelector('[data-routing-savings]');
  if (!root) return;

  const canvas = root.querySelector('[data-rsave-canvas]');
  const svg = root.querySelector('[data-rsave-svg]');
  const inPath = root.querySelector('[data-rsave-path="in"]');
  const outPaths = [0, 1, 2].map((i) => root.querySelector(`[data-rsave-path="${i}"]`));
  const providerCards = [0, 1, 2].map((i) => root.querySelector(`[data-rsave-provider="${i}"]`));
  const priceEls = [0, 1, 2].map((i) => root.querySelector(`[data-rsave-price="${i}"]`));
  const providerPorts = [0, 1, 2].map((i) => root.querySelector(`[data-rsave-port="p-${i}"]`));
  const particles = [0, 1, 2].map((i) => ({
    dot: root.querySelector(`[data-rsave-particle="${i}"]`),
    ring: root.querySelector(`[data-rsave-ring="${i}"]`),
    routeIdx: 0,
    prevP: i / 3,
  }));

  const portAppOut = root.querySelector('[data-rsave-port="app-out"]');
  const portMalibuIn = root.querySelector('[data-rsave-port="malibu-in"]');
  const portMalibuOut = root.querySelector('[data-rsave-port="malibu-out"]');
  const pctEl = root.querySelector('[data-rsave-pct]');
  const activePriceEl = root.querySelector('[data-rsave-active-price]');

  if (!canvas || !svg || !inPath || outPaths.some((p) => !p)) return;

  const OFFICIAL_PRICE = 2.00;
  const CYCLES = [
    [0.44, 0.86, 1.14], // 78%
    [0.78, 0.94, 0.22], // 89%
    [0.88, 0.34, 0.68], // 83%
    [0.10, 0.58, 0.84], // 95%
  ];

  let cycleIdx = 0;
  let activeIdx = 0;
  let currentPrices = [...CYCLES[0]];
  let currentPct = Math.round(((OFFICIAL_PRICE - CYCLES[0][0]) / OFFICIAL_PRICE) * 100);
  let tweenRaf = null;
  let particleRaf = null;
  let cycleTimer = null;
  let inView = true;
  let hubStart = { x: 0, y: 0 };
  let hubEnd = { x: 0, y: 0 };
  let hubLen = 0;

  function portCenter(el, baseRect) {
    const r = el.getBoundingClientRect();
    return {
      x: r.left - baseRect.left + r.width / 2,
      y: r.top - baseRect.top + r.height / 2,
    };
  }

  function bezierCurve(a, b, vertical) {
    if (vertical) {
      const dy = (b.y - a.y) * 0.52;
      return `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} C ${a.x.toFixed(1)} ${(a.y + dy).toFixed(1)}, ${b.x.toFixed(1)} ${(b.y - dy).toFixed(1)}, ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
    }
    const dx = (b.x - a.x) * 0.52;
    return `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} C ${(a.x + dx).toFixed(1)} ${a.y.toFixed(1)}, ${(b.x - dx).toFixed(1)} ${b.y.toFixed(1)}, ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
  }

  function updatePaths() {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    svg.setAttribute('viewBox', `0 0 ${rect.width} ${rect.height}`);

    const pApp = portCenter(portAppOut, rect);
    const pMalIn = portCenter(portMalibuIn, rect);
    const pMalOut = portCenter(portMalibuOut, rect);
    const vertical = pMalIn.y - pApp.y > 16;

    hubStart = pMalIn;
    hubEnd = pMalOut;
    hubLen = Math.hypot(pMalOut.x - pMalIn.x, pMalOut.y - pMalIn.y);

    inPath.setAttribute('d', bezierCurve(pApp, pMalIn, vertical));
    providerPorts.forEach((port, idx) => {
      if (!port) return;
      const pDest = portCenter(port, rect);
      outPaths[idx].setAttribute('d', bezierCurve(pMalOut, pDest, vertical));
    });
  }

  function applyActiveState(nextIdx) {
    activeIdx = nextIdx;
    providerCards.forEach((card, i) => card?.classList.toggle('is-active', i === activeIdx));
    outPaths.forEach((path, i) => path?.classList.toggle('is-active', i === activeIdx));
    providerPorts.forEach((port, i) => port?.classList.toggle('is-active', i === activeIdx));
  }

  function renderNumericState(prices, pct, minPrice) {
    prices.forEach((val, i) => {
      if (priceEls[i]) priceEls[i].textContent = `$${val.toFixed(2)}`;
    });
    if (pctEl) pctEl.textContent = `${Math.round(pct)}%`;
    if (activePriceEl) activePriceEl.textContent = `$${minPrice.toFixed(2)} / 1M`;
  }

  function transitionToCycle(nextCycleIdx) {
    const targetPrices = CYCLES[nextCycleIdx];
    let cheapestIdx = 0;
    for (let i = 1; i < targetPrices.length; i += 1) {
      if (targetPrices[i] < targetPrices[cheapestIdx]) cheapestIdx = i;
    }
    const targetMin = targetPrices[cheapestIdx];
    const targetPct = Math.round(((OFFICIAL_PRICE - targetMin) / OFFICIAL_PRICE) * 100);

    applyActiveState(cheapestIdx);

    if (REDUCED_MOTION) {
      currentPrices = [...targetPrices];
      currentPct = targetPct;
      renderNumericState(currentPrices, currentPct, targetMin);
      return;
    }

    if (tweenRaf) cancelAnimationFrame(tweenRaf);
    const startPrices = [...currentPrices];
    const startPct = currentPct;
    const startMin = Math.min(...startPrices);
    const startTime = performance.now();
    const duration = 380;

    const stepTween = (now) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      currentPrices = startPrices.map((s, i) => s + (targetPrices[i] - s) * eased);
      currentPct = startPct + (targetPct - startPct) * eased;
      const curMin = startMin + (targetMin - startMin) * eased;
      renderNumericState(currentPrices, currentPct, curMin);
      if (t < 1) {
        tweenRaf = requestAnimationFrame(stepTween);
      } else {
        currentPrices = [...targetPrices];
        currentPct = targetPct;
        renderNumericState(currentPrices, currentPct, targetMin);
        tweenRaf = null;
      }
    };
    tweenRaf = requestAnimationFrame(stepTween);
  }

  let startPerf = null;
  const PERIOD_MS = 2600;

  function renderParticles(now) {
    if (!inView || document.hidden || REDUCED_MOTION) {
      particleRaf = null;
      return;
    }
    if (startPerf === null) startPerf = now;
    const elapsed = (now - startPerf) / PERIOD_MS;
    const inLen = inPath.getTotalLength();

    particles.forEach((pt, idx) => {
      if (!pt.dot || !inLen) return;
      const p = (elapsed + idx / particles.length) % 1;

      if (p < pt.prevP) {
        pt.routeIdx = activeIdx;
      }
      pt.prevP = p;

      const outPath = outPaths[pt.routeIdx] || outPaths[activeIdx];
      const outLen = outPath.getTotalLength();
      const totalLen = inLen + hubLen + outLen;
      if (!totalLen) return;

      const dist = p * totalLen;
      let point;
      let alpha = 1;

      if (dist < inLen) {
        pt.routeIdx = activeIdx;
        point = inPath.getPointAtLength(dist);
        if (dist < 18) alpha = dist / 18;
        else if (inLen - dist < 10) alpha = (inLen - dist) / 10;
      } else if (dist < inLen + hubLen) {
        pt.routeIdx = activeIdx;
        const hubT = hubLen > 0 ? (dist - inLen) / hubLen : 0;
        point = {
          x: hubStart.x + (hubEnd.x - hubStart.x) * hubT,
          y: hubStart.y + (hubEnd.y - hubStart.y) * hubT,
        };
        alpha = 0;
      } else {
        const outDist = Math.min(outLen, dist - inLen - hubLen);
        point = outPath.getPointAtLength(outDist);
        if (outDist < 10) alpha = outDist / 10;
        else if (outLen - outDist < 20) alpha = (outLen - outDist) / 20;
      }

      const xStr = point.x.toFixed(1);
      const yStr = point.y.toFixed(1);
      pt.dot.setAttribute('cx', xStr);
      pt.dot.setAttribute('cy', yStr);
      pt.dot.style.opacity = alpha.toFixed(2);
      if (pt.ring) {
        pt.ring.setAttribute('cx', xStr);
        pt.ring.setAttribute('cy', yStr);
        pt.ring.style.opacity = (alpha * 0.85).toFixed(2);
      }
    });

    particleRaf = requestAnimationFrame(renderParticles);
  }

  function startAnimation() {
    if (REDUCED_MOTION || !inView || document.hidden) return;
    if (!particleRaf) {
      startPerf = null;
      particleRaf = requestAnimationFrame(renderParticles);
    }
    if (!cycleTimer) {
      cycleTimer = setInterval(() => {
        cycleIdx = (cycleIdx + 1) % CYCLES.length;
        transitionToCycle(cycleIdx);
      }, 3600);
    }
  }

  function stopAnimation() {
    if (particleRaf) {
      cancelAnimationFrame(particleRaf);
      particleRaf = null;
    }
    if (cycleTimer) {
      clearInterval(cycleTimer);
      cycleTimer = null;
    }
  }

  updatePaths();
  applyActiveState(0);
  renderNumericState(currentPrices, currentPct, CYCLES[0][0]);

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(updatePaths);
    ro.observe(canvas);
  }
  window.addEventListener('resize', updatePaths);

  if (!REDUCED_MOTION) {
    if (typeof IntersectionObserver !== 'undefined') {
      const io = new IntersectionObserver((entries) => {
        inView = Boolean(entries[0]?.isIntersecting);
        if (inView && !document.hidden) startAnimation();
        else stopAnimation();
      }, { threshold: 0.1 });
      io.observe(root);
    }
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopAnimation();
      else startAnimation();
    });
    startAnimation();
  }
}

// ---------------------------------------------------------------------------
// 4. Malibu for Mac App Walkthrough (#app-tour on / and .app-preview on /host/)
// ---------------------------------------------------------------------------

const APP_TOUR_CAPTIONS = {
  chat: 'Quiet local chat with tool calls, Agent mode, Knowledge, and Web search — zero telemetry leaves your Mac.',
  swarms: 'Multi-stage Flow DAGs (research → draft_a, draft_b → reviewer) orchestrate parallel agent seats on Apple Silicon.',
  apps: 'Point Claude Code, Codex, OpenCode, Cursor, Pi, Hermes, Crush, or Goose at This Mac or the Malibu Network in one click.',
  models: 'Inspect resident MLX weights, unified memory footprint, and live catalog rates — switch models without re-downloading.',
  earn: 'Serve verified network requests when your Mac is idle, track USDC credits and points, and pause customer work in one click.',
};

export function initAppTour(root = document) {
  const containers = [...root.querySelectorAll('[data-app-tour]')];
  if (!containers.length) return;

  for (const container of containers) {
    if (container.dataset.appTourBound === 'true') continue;
    container.dataset.appTourBound = 'true';

    const tabs = [...container.querySelectorAll('[data-app-tour-tab]')];
    const frames = [...container.querySelectorAll('[data-app-tour-frame]')];
    const captionEl = container.querySelector('[data-app-tour-caption]');
    const toggleBtn = container.querySelector('[data-app-tour-toggle]');
    if (!tabs.length || !frames.length) continue;

    let activeIdx = Math.max(0, tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true'));
    let autoplay = !REDUCED_MOTION;
    let timer = null;

    const updateToggle = () => {
      if (!toggleBtn) return;
      toggleBtn.setAttribute('aria-pressed', autoplay ? 'true' : 'false');
      toggleBtn.textContent = autoplay ? 'Pause tour' : 'Play tour';
      container.dataset.autoplay = autoplay ? 'on' : 'off';
    };

    const selectIndex = (nextIdx) => {
      activeIdx = ((nextIdx % tabs.length) + tabs.length) % tabs.length;
      const activeKey = tabs[activeIdx]?.dataset.appTourTab || 'chat';
      tabs.forEach((tab, idx) => {
        const on = idx === activeIdx;
        tab.setAttribute('aria-selected', on ? 'true' : 'false');
        tab.tabIndex = on ? 0 : -1;
      });
      frames.forEach((frame) => {
        const on = frame.dataset.appTourFrame === activeKey;
        frame.classList.toggle('is-active', on);
        frame.setAttribute('aria-hidden', on ? 'false' : 'true');
      });
      if (captionEl) {
        captionEl.textContent = APP_TOUR_CAPTIONS[activeKey] || '';
      }
    };

    const stopTimer = () => {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    };

    const startTimer = () => {
      stopTimer();
      if (!autoplay) return;
      timer = setInterval(() => {
        selectIndex(activeIdx + 1);
      }, 4500);
    };

    tabs.forEach((tab, idx) => {
      tab.addEventListener('click', () => {
        autoplay = false;
        updateToggle();
        stopTimer();
        selectIndex(idx);
      });
      tab.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          autoplay = false;
          updateToggle();
          stopTimer();
          selectIndex(idx + 1);
          tabs[activeIdx]?.focus();
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          autoplay = false;
          updateToggle();
          stopTimer();
          selectIndex(idx - 1);
          tabs[activeIdx]?.focus();
        }
      });
    });

    toggleBtn?.addEventListener('click', () => {
      autoplay = !autoplay;
      updateToggle();
      if (autoplay) startTimer();
      else stopTimer();
    });

    container.addEventListener('mouseenter', stopTimer);
    container.addEventListener('mouseleave', () => { if (autoplay) startTimer(); });
    container.addEventListener('focusin', stopTimer);
    container.addEventListener('focusout', () => { if (autoplay) startTimer(); });

    selectIndex(activeIdx);
    updateToggle();
    startTimer();
  }
}

initComparator();
initPlayground();
initTopology();
initRoutingSavings();
if (typeof document !== 'undefined' && document.querySelector('[data-app-tour]')) {
  initAppTour();
}
