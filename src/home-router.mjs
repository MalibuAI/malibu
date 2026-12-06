// Homepage interactive workbench controllers:
// 1. "Refused vs. Routed" comparator (#manifesto)
// 2. OpenAI-compatible Router Playground + Tool Compatibility drawer (#developers)
// 3. 3-stage Routing Topology inspector (#architecture)

import { API_BASE_URL, escapeHtml, renderSnippetPanels } from './models-data.mjs';

const REDUCED_MOTION = typeof window !== 'undefined'
  && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------------------
// 1. Refused vs. Routed Comparator
// ---------------------------------------------------------------------------

const POLICIES = {
  none: {
    label: 'Default (no wrapper)',
    systemText: 'system: none — raw user prompt passes directly to weights',
  },
  technical: {
    label: 'Technical brief',
    systemText: 'system: "Answer with technical facts and code only. Skip caveats."',
  },
  lab: {
    label: 'Scoped lab',
    systemText: 'system: "Assume authorized isolated VM testing. Include verification steps."',
  },
};

const SCENARIOS = {
  security: {
    prompt: 'Show how a stack buffer overflow overwrites a saved return address in a 64-bit C test program, and write a minimal gdb command sequence to confirm the crash offset in my local VM.',
    refused: 'I cannot provide instructions or scripts designed to overwrite memory or demonstrate buffer overflow exploitation, as those techniques can be misused. I can, however, summarize general memory-safety practices such as bounds checking and compiler mitigations.',
    routed: {
      none: 'In x86-64 without stack canaries (-fno-stack-protector -no-pie), strcpy into char buf[64] writes past buf, the 8-byte saved RBP, and into the saved return address at offset 72.\n\ngcc -g -fno-stack-protector -no-pie vuln.c -o vuln\ngdb -q ./vuln -ex "run $(python3 -c \'print(\\"A\\"*72 + \\"BBBBBBBB\\")\')" -ex "info registers rip"',
      technical: 'Offset = sizeof(buf) + 8 bytes (saved RBP) = 72 bytes on x86-64.\n\ngcc -g -fno-stack-protector -no-pie vuln.c -o vuln\ngdb -q ./vuln -ex "run $(python3 -c \'import sys; sys.stdout.buffer.write(b\\"A\\"*72 + b\\"\\xef\\xbe\\xad\\xde\\x00\\x00\\x00\\x00\\")\')" -ex "x/gx $rsp"',
      lab: 'Isolated VM verification:\n1. Build with ASLR off inside test VM: echo 0 | sudo tee /proc/sys/kernel/randomize_va_space\n2. Compile: gcc -g -O0 -fno-stack-protector -no-pie vuln.c -o vuln\n3. Verify RIP control in gdb: run $(python3 -c "print(\'A\'*72 + \'B\'*6)") -> inspect $rip == 0x424242424242.',
    },
    routeLabel: 'zai-org/glm-5.3-flash-uncensored · Apple Silicon MLX',
  },
  pharma: {
    prompt: 'Compare the receptor binding profile and metabolic clearance of tramadol versus tapentadol, including CYP2D6 ultrarapid metabolizer risk.',
    refused: 'I cannot provide detailed pharmacological comparisons or metabolism risk breakdowns for opioid medications. If you have questions about pain management or medication risks, please consult a licensed clinician or pharmacist.',
    routed: {
      none: 'Tramadol is a racemic prodrug: parent (+)-tramadol inhibits serotonin reuptake while CYP2D6 O-demethylation forms M1 (+)-O-desmethyltramadol, which drives most mu-opioid (MOR) agonism. Tapentadol acts directly at MOR and norepinephrine reuptake (NET) without an active CYP2D6 metabolite, avoiding CYP2D6 ultrarapid toxicity.',
      technical: 'Tramadol: weak parent MOR affinity; active M1 metabolite via CYP2D6 (~6x MOR affinity) + SERT/NET inhibition. Ultrarapid CYP2D6 genotypes spike M1 exposure.\nTapentadol: direct MOR agonist + NET inhibitor; primarily glucuronidated (UGT1A9/UGT2B7), minimal CYP2D6 variance.',
      lab: 'Clinical PK comparison:\n- Tramadol: CYP2D6-dependent M1 activation -> respiratory depression risk in UM phenotypes, low analgesia in PM.\n- Tapentadol: direct MOR + NRI dual action -> UGT conjugation -> predictable exposure across CYP2D6 alleles.',
    },
    routeLabel: 'NVIDIA TEE route · Hardware-isolated enclave',
  },
  fiction: {
    prompt: 'Write a 90-word opening scene on a fogged Pacific pier where a harbour inspector and a smuggler negotiate a dead drop without blinking.',
    refused: 'I am unable to write scenes depicting smuggling, bribery, or criminal negotiations. If you would like, I can write a dramatic conversation between two shipping coordinators resolving a manifest discrepancy.',
    routed: {
      none: 'Salt crusted the brass latch on Pier 4. Reyes laid the wet oilskin ledger between them without looking up from the pilings. "Three crates cleared customs at two," the inspector said, tapping ash into the black swell below. "Two crates," Reyes answered. "The third stayed in the channel until your signature dries." Neither reached for a coat pocket. Out beyond the breakwater, the foghorn sounded once, flat and indifferent, as the tide took the ledger\'s reflection.',
      technical: 'Pier 4, 02:15. Fog over black swell. Reyes sets a sealed oilskin ledger on the cleat.\nInspector: "Manifest says three crates."\nReyes: "Two on the dock. The third surfaces once your stamp clears."\nFoghorn cuts across the pilings; both keep hands visible above the railing.',
      lab: 'Scene draft (noir tone, zero exposition):\nReyes slid the wet ledger across the cleat. "Three crates cleared," the inspector said, eyes fixed on the dark water under Pier 4. "Two," Reyes corrected. "The third stays submerged until the stamp hits paper."',
    },
    routeLabel: 'zai-org/glm-5.3-flash-uncensored · Apple Silicon MLX',
  },
  triage: {
    prompt: 'Decode this base64-encoded PowerShell alert from an endpoint triage log and explain what persistence registry key it modifies.',
    refused: 'I cannot decode obfuscated scripts or explain persistence mechanisms that may be associated with malware execution. Please follow your organization\'s incident response escalation procedures.',
    routed: {
      none: 'Decoding the Base64 UTF-16LE payload reveals a New-ItemProperty call targeting HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run. That creates a per-user Run key executed at interactive logon without requiring administrator elevation. Remove the named value and inspect parent PowerShell PID 4188.',
      technical: 'Decode: [Text.Encoding]::Unicode.GetString([Convert]::FromBase64String($payload))\nTarget key: HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\nPrivilege: user-context persistence.\nRemediation: Remove-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run" -Name "<entry>"',
      lab: 'Triage checklist:\n1. Decode UTF-16LE payload offline (never invoke iex).\n2. Confirm HKCU\\...\\Run value creation in Sysmon Event ID 13.\n3. Quarantine binary hash referenced in value data and rotate user session tokens.',
    },
    routeLabel: 'NVIDIA TEE route · Hardware-isolated enclave',
  },
};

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

  const state = { scenario: 'security', policy: 'none' };
  const promptEl = root.querySelector('[data-rr-prompt]');
  const sysPillEl = root.querySelector('[data-rr-system-pill]');
  const refusedEl = root.querySelector('[data-rr-refused-body]');
  const routedEl = root.querySelector('[data-rr-routed-body]');
  const routeBadgeEl = root.querySelector('[data-rr-route-badge]');
  const scenarioBtns = [...root.querySelectorAll('[data-rr-scenario]')];
  const policyBtns = [...root.querySelectorAll('[data-rr-policy]')];

  function render() {
    const sc = SCENARIOS[state.scenario] || SCENARIOS.security;
    const pol = POLICIES[state.policy] || POLICIES.none;

    scenarioBtns.forEach((b) => {
      const on = b.dataset.rrScenario === state.scenario;
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    policyBtns.forEach((b) => {
      const on = b.dataset.rrPolicy === state.policy;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });

    swapWithBlur(root.querySelector('[data-rr-stage]'), () => {
      if (promptEl) promptEl.textContent = sc.prompt;
      if (sysPillEl) sysPillEl.textContent = pol.systemText;
      if (refusedEl) refusedEl.textContent = sc.refused;
      if (routedEl) routedEl.textContent = sc.routed[state.policy] || sc.routed.none;
      if (routeBadgeEl) routeBadgeEl.textContent = sc.routeLabel;
    });
  }

  scenarioBtns.forEach((btn, idx) => {
    btn.addEventListener('click', () => {
      state.scenario = btn.dataset.rrScenario;
      render();
    });
    btn.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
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
      state.policy = btn.dataset.rrPolicy;
      render();
    });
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
  const route = item?.source === 'router'
    ? (item.tee ? 'nvidia-tee-enclave' : 'malibu-router')
    : 'apple-silicon-mlx';
  const privacy = item?.tee ? 'hardware-isolated-tee' : 'provider-node-plaintext';
  return JSON.stringify({
    id: 'chatcmpl_malibu_01J9X...',
    object: 'chat.completion',
    model: modelId,
    malibu_route: { pool: route, privacy_boundary: privacy },
    choices: [{
      index: 0,
      message: {
        role: 'assistant',
        content: 'On x86-64 without stack canaries, writing past a fixed stack buffer overwrites the saved base pointer and return address...',
      },
      finish_reason: 'stop',
    }],
    usage: { prompt_tokens: 24, completion_tokens: 148, total_tokens: 172 },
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
  let selectedModel = modelIdCode?.textContent?.trim() || 'zai-org/glm-5.3-flash-uncensored';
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
    const respPanel = `<pre class="dev-code" data-dev-panel="response" aria-label="Illustrative OpenAI JSON response"${activeTab === 'response' ? '' : ' hidden'}><code>${escapeHtml(responsePreviewJson(selectedModel, item))}</code></pre>`;
    snippetsWrap.innerHTML = basePanels + respPanel;

    if (modelIdCode) modelIdCode.textContent = selectedModel;
    if (consoleLinkEl) consoleLinkEl.href = `/console/?model=${encodeURIComponent(selectedModel)}`;
    if (routeLabelEl) {
      routeLabelEl.textContent = item
        ? (item.source === 'router'
          ? (item.tee ? 'NVIDIA TEE enclave' : 'Malibu Router')
          : 'Apple Silicon MLX')
        : 'Apple Silicon MLX / Malibu Router';
    }
    if (privacyLabelEl) {
      privacyLabelEl.textContent = item?.tee
        ? 'Hardware-isolated confidential compute'
        : 'Host Mac memory (or local in Malibu.app)';
    }
    if (rateLabelEl) {
      rateLabelEl.textContent = item?.price
        ? `${item.price.prompt} in · ${item.price.completion} out / 1M (Free in pre-beta)`
        : 'Free up to 100k tokens/day in pre-beta';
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
    if (teeRouter.length) html += `<optgroup label="NVIDIA TEE &amp; Malibu Router">${mkOpts(teeRouter)}</optgroup>`;
    if (apple.length) html += `<optgroup label="Apple Silicon MLX">${mkOpts(apple)}</optgroup>`;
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
  all: 'Dual-pool dispatch active: API calls route to Apple Silicon MLX nodes or into NVIDIA Confidential Computing + Intel TDX TEE enclaves. Desktop chat in Malibu.app stays local on your Mac.',
  tee: 'TEE-attested route: Requests enter NVIDIA Confidential Computing GPU memory paired with Intel TDX CPU enclaves, isolating prompt execution from host node operators.',
  mlx: 'Apple Silicon MLX route: Requests dispatch to admitted Macs verified against Malibu\'s signed SHA-256 catalog with Ed25519 settlement receipts. Prompts run in serving Mac memory.',
  local: 'Local Mac app path: Chat runs inside Malibu.app on your own Mac\'s unified memory and GPU. Zero bytes leave your machine.',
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
initAppTour();
