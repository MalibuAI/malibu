/**
 * First-run activation config snippets, session-key pre-fill helpers, key
 * redaction, and HTTP 402 Malibu Plans upgrade CTA helpers for Console Keys,
 * Agent Docs, and Console Chat. All model IDs are canonical IDs from the
 * live /v1/models catalog. Static AGENT_SNIPPETS always use placeholders.
 */

export const BUILDER_PLAN_HREF = '/console/balance/?plan=builder';
export const PLANS_PAGE_HREF = '/plans/';

export const CANONICAL_SNIPPET_MODELS = {
  claudeCode: 'anthropic/claude-sonnet-5.5',
  codex: 'openai/gpt-6.2-astra',
  openCodePrimary: 'deepseek/deepseek-v4.1-flash',
  openCodeSecondary: 'zai-org/glm-5.3-flash-uncensored',
  openCodeQwen: 'qwen/qwen-4-35b-a3b-uncensored',
  cursor: 'zai-org/glm-5.3-flash-uncensored',
  cline: 'deepseek/deepseek-v4.1-flash',
  pi: 'zai-org/glm-5.3-flash-uncensored',
  // Free-tier smoke test: Apple Silicon pool model covered by the 1M/day quota.
  smokeTest: 'zai-org/glm-5.3-flash-uncensored',
  freeCurl: 'zai-org/glm-5.3-flash-uncensored',
};

export const AGENT_SNIPPETS = [
  {
    id: 'curl-free',
    label: 'curl (free)',
    endpoint: '/v1/chat/completions',
    note: 'Free within your 1M tokens/day quota (GitHub or wallet sign-in) on the Apple Silicon pool, subject to live slots.',
    code: [
      'curl https://api.malibu.tech/v1/chat/completions \\',
      '  -H "Authorization: Bearer $MALIBU_API_KEY" \\',
      '  -H "Content-Type: application/json" \\',
      `  -d '{"model":"${CANONICAL_SNIPPET_MODELS.freeCurl}","messages":[{"role":"user","content":"Say hi"}]}'`,
    ].join('\n'),
  },
  {
    id: 'claude-code',
    label: 'Claude Code',
    endpoint: '/v1/messages',
    note: 'Paid model: Claude Sonnet 5.5 bills from your credit balance. Routes Anthropic Messages requests through https://api.malibu.tech.',
    code: [
      'export ANTHROPIC_BASE_URL="https://api.malibu.tech"',
      'export ANTHROPIC_AUTH_TOKEN="$MALIBU_API_KEY"',
      `export ANTHROPIC_MODEL="${CANONICAL_SNIPPET_MODELS.claudeCode}"`,
      'claude',
    ].join('\n'),
  },
  {
    id: 'codex-cli',
    label: 'Codex CLI',
    endpoint: '/v1/responses',
    note: 'Routes OpenAI Responses requests through https://api.malibu.tech/v1.',
    code: [
      'export OPENAI_BASE_URL="https://api.malibu.tech/v1"',
      'export OPENAI_API_KEY="$MALIBU_API_KEY"',
      `codex -m "${CANONICAL_SNIPPET_MODELS.codex}"`,
    ].join('\n'),
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    endpoint: 'opencode.json',
    note: 'Save as opencode.json in your project or ~/.config/opencode/opencode.json.',
    code: JSON.stringify(
      {
        $schema: 'https://opencode.ai/config.json',
        provider: {
          malibu: {
            npm: '@ai-sdk/openai-compatible',
            name: 'Malibu',
            options: {
              baseURL: 'https://api.malibu.tech/v1',
              apiKey: '{env:MALIBU_API_KEY}',
            },
            models: {
              [CANONICAL_SNIPPET_MODELS.openCodePrimary]: {
                name: 'DeepSeek V4.1 Flash',
              },
              [CANONICAL_SNIPPET_MODELS.openCodeSecondary]: {
                name: 'GLM 5.3 Flash Uncensored',
              },
              [CANONICAL_SNIPPET_MODELS.openCodeQwen]: {
                name: 'Qwen 4 35B A3B Uncensored',
              },
            },
          },
        },
        model: `malibu/${CANONICAL_SNIPPET_MODELS.openCodePrimary}`,
      },
      null,
      2,
    ),
  },
  {
    id: 'cursor',
    label: 'Cursor',
    endpoint: 'Settings > Models',
    note: 'Enable Override OpenAI Base URL and add a canonical Malibu model ID.',
    code: [
      'OpenAI Base URL: https://api.malibu.tech/v1',
      'OpenAI API Key:  $MALIBU_API_KEY',
      `Model ID:        ${CANONICAL_SNIPPET_MODELS.cursor}`,
    ].join('\n'),
  },
  {
    id: 'cline',
    label: 'Cline',
    endpoint: 'OpenAI Compatible',
    note: 'Select OpenAI Compatible in Cline provider settings.',
    code: [
      'API Provider: OpenAI Compatible',
      'Base URL:     https://api.malibu.tech/v1',
      'API Key:      $MALIBU_API_KEY',
      `Model ID:     ${CANONICAL_SNIPPET_MODELS.cline}`,
    ].join('\n'),
  },
  {
    id: 'pi',
    label: 'Pi',
    endpoint: '~/.pi/agent/models.json',
    note: 'Add Malibu as a custom OpenAI-compatible provider for Pi.',
    code: JSON.stringify(
      {
        providers: {
          malibu: {
            baseUrl: 'https://api.malibu.tech/v1',
            api: 'openai-completions',
            apiKey: 'MALIBU_API_KEY',
            models: [
              {
                id: CANONICAL_SNIPPET_MODELS.pi,
                name: 'GLM 5.3 Flash Uncensored',
              },
              {
                id: CANONICAL_SNIPPET_MODELS.openCodePrimary,
                name: 'DeepSeek V4.1 Flash',
              },
            ],
          },
        },
      },
      null,
      2,
    ),
  },
];

function escapeHtmlText(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    '\'': '&#39;',
  }[ch]));
}

function normalizeSessionKey(rawKey) {
  const value = String(rawKey || '').trim();
  if (!value || /[\x00-\x1f\x7f\u2028\u2029]/.test(value)) return '';
  return value;
}

function escapeShellDoubleQuoted(value) {
  return String(value).replace(/[\\"$`]/g, '\\$&');
}

/**
 * Renders a coding-agent snippet, pre-filling the active session key when
 * provided (with safe escaping) and falling back to $MALIBU_API_KEY otherwise.
 */
export function renderAgentSnippet(snippetId, { apiKey = '' } = {}) {
  const snippet = AGENT_SNIPPETS.find((s) => s.id === snippetId) || AGENT_SNIPPETS[0];
  const key = normalizeSessionKey(apiKey);
  if (!key) return snippet.code;

  if (snippet.id === 'claude-code' || snippet.id === 'codex-cli') {
    const escaped = escapeShellDoubleQuoted(key);
    return snippet.code.replace('"$MALIBU_API_KEY"', () => `"${escaped}"`);
  }
  if (snippet.id === 'curl-free') {
    const escaped = escapeShellDoubleQuoted(key);
    return snippet.code.replace('Bearer $MALIBU_API_KEY"', () => `Bearer ${escaped}"`);
  }
  if (snippet.id === 'opencode') {
    const parsed = JSON.parse(snippet.code);
    parsed.provider.malibu.options.apiKey = key;
    return JSON.stringify(parsed, null, 2);
  }
  if (snippet.id === 'pi') {
    const parsed = JSON.parse(snippet.code);
    parsed.providers.malibu.apiKey = key;
    return JSON.stringify(parsed, null, 2);
  }
  return snippet.code.replace('$MALIBU_API_KEY', () => key);
}

/**
 * Redacts active key material and any mp_* bearer token from error text so
 * raw keys never leak into DOM error elements.
 */
export function sanitizeKeyErrorText(message, rawKey = '') {
  let out = String(message || '').trim();
  if (!out) return 'Request failed.';
  const key = String(rawKey || '').trim();
  if (key.length >= 8 && out.includes(key)) {
    out = out.split(key).join('[redacted]');
  }
  out = out.replace(/(?<![A-Za-z0-9_-])mp_[A-Za-z0-9_-]{8,}(?![A-Za-z0-9_-])/g, '[redacted]');
  return out;
}

/**
 * Renders an inline HTTP 402 upgrade CTA linking directly to
 * /console/balance/?plan=builder with official Malibu Plans copy.
 */
export function renderInsufficientBalanceCtaHtml({ model = '' } = {}) {
  const modelLabel = model ? ` for <code>${escapeHtmlText(model)}</code>` : '';
  return `<div class="upgrade-402-box" data-upgrade-402 role="status">
  <div class="upgrade-402-title">Paid routed model requires credits${modelLabel}</div>
  <p class="upgrade-402-copy">Starter Plan $9 or Builder Plan $19. 100% kept as non-expiring universal credits.</p>
  <div class="upgrade-402-actions">
    <a class="btn upgrade-402-cta" href="${BUILDER_PLAN_HREF}" data-upgrade-402-link>Upgrade with Malibu Plans →</a>
    <a class="btn ghost" href="${PLANS_PAGE_HREF}">See plans</a>
  </div>
</div>`;
}

export function formatKeyTestOutcome(result) {
  if (!result || typeof result !== 'object') {
    return { kind: 'error', summary: 'Key test failed.', showPlansLink: false };
  }
  const latency = Number.isFinite(result.latencyMs) ? `${result.latencyMs}ms` : '';
  const metaParts = [];
  if (Number.isFinite(result.modelCount) && result.modelCount > 0) {
    metaParts.push(`${result.modelCount} live models`);
  }
  if (result.planLabel) {
    metaParts.push(result.quotaLabel ? `${result.planLabel} (${result.quotaLabel})` : result.planLabel);
  }
  const extra = metaParts.length ? ` · ${metaParts.join(' · ')}` : '';
  if (result.ok) {
    const model = result.model || CANONICAL_SNIPPET_MODELS.smokeTest;
    return {
      kind: 'ok',
      summary: `HTTP ${result.status || 200} OK · ${model}${latency ? ` · ${latency}` : ''}${extra}`,
      showPlansLink: false,
    };
  }
  if (result.status === 402 || result.code === 'insufficient_balance') {
    return {
      kind: 'payment',
      summary: (result.message || 'HTTP 402: Balance or Malibu Plan limit reached.') + (latency ? ` (${latency})` : '') + extra,
      showPlansLink: true,
    };
  }
  return {
    kind: 'error',
    summary: result.message || `HTTP ${result.status || 0}: Key test failed.`,
    showPlansLink: false,
  };
}

/**
 * Mounts the shared tabbed "First API call in 10 seconds" quickstart panel
 * into containerEl (used by both console/views/keys.js and console/views/agent-docs.js).
 */
export function mountAgentSnippetsPanel(
  containerEl,
  { getApiKey = () => '', esc = escapeHtmlText, toast = null, defaultId = AGENT_SNIPPETS[0].id } = {},
) {
  if (!containerEl) return () => {};
  let activeId = AGENT_SNIPPETS.some((s) => s.id === defaultId) ? defaultId : AGENT_SNIPPETS[0].id;

  function render() {
    const active = AGENT_SNIPPETS.find((s) => s.id === activeId) || AGENT_SNIPPETS[0];
    const key = normalizeSessionKey(getApiKey?.());
    const code = renderAgentSnippet(active.id, { apiKey: key });
    const keyHint = key
      ? 'Pre-filled with your current session key. Never commit raw keys to git.'
      : 'Using $MALIBU_API_KEY placeholder. Sign in or paste a key to pre-fill.';

    const tabsHtml = AGENT_SNIPPETS.map((s) => `
      <button type="button" class="keys-tab${s.id === active.id ? ' active' : ''}" data-snippet-tab="${esc(s.id)}" role="tab" aria-selected="${s.id === active.id ? 'true' : 'false'}">
        ${esc(s.label)}
      </button>`).join('');

    containerEl.innerHTML = `
      <div class="panel keys-quickstart" data-quickstart-panel style="margin-top:20px;">
        <div class="keys-quickstart-head">
          <div>
            <h2 style="margin-bottom:4px;">First API call in 10 seconds</h2>
            <p class="hint" style="margin:0;">Copy a ready-to-run config using canonical IDs from <code>GET /v1/models</code>.</p>
          </div>
          <span class="keys-endpoint-pill" data-snippet-endpoint>${esc(active.endpoint)}</span>
        </div>
        <div class="keys-tabs" role="tablist" aria-label="Agent config snippets">${tabsHtml}</div>
        <p class="hint" data-snippet-note style="margin:10px 0 8px;">${esc(active.note)}</p>
        <pre class="code-pre" data-snippet-code></pre>
        <div class="row" style="margin-top:10px;align-items:center;gap:12px;">
          <button class="btn ghost" type="button" data-copy-snippet="${esc(active.id)}">Copy snippet</button>
          <span class="hint" style="margin:0;">${esc(keyHint)}</span>
        </div>
      </div>`;

    const codeEl = containerEl.querySelector('[data-snippet-code]');
    if (codeEl) codeEl.textContent = code;
  }

  const onClick = async (e) => {
    const tab = e.target?.closest?.('[data-snippet-tab]');
    if (tab) {
      e.preventDefault();
      activeId = tab.dataset.snippetTab || activeId;
      render();
      return;
    }
    const copyBtn = e.target?.closest?.('[data-copy-snippet]');
    if (copyBtn) {
      e.preventDefault();
      const snippet = AGENT_SNIPPETS.find((s) => s.id === copyBtn.dataset.copySnippet) || AGENT_SNIPPETS[0];
      const text = renderAgentSnippet(snippet.id, { apiKey: getApiKey?.() });
      try {
        if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
        await navigator.clipboard.writeText(text);
        toast?.(`${snippet.label} snippet copied.`);
      } catch {
        toast?.('Could not copy snippet.', 'error');
      }
    }
  };

  containerEl.addEventListener('click', onClick);
  render();

  const dispose = () => {
    containerEl.removeEventListener('click', onClick);
  };
  dispose.refresh = render;
  return dispose;
}
