/**
 * First-run activation config snippets, session-key pre-fill helpers, key
 * redaction, and HTTP 402 Malibu Plans upgrade CTA helpers for Console Keys,
 * Agent Docs, and Console Chat. All model IDs are canonical IDs from the
 * live /v1/models catalog. Static AGENT_SNIPPETS always use placeholders.
 */

export const STARTER_PLAN_HREF = '/console/balance/?plan=starter';
export const BUILDER_PLAN_HREF = '/console/balance/?plan=builder';
export const BALANCE_PAGE_HREF = '/console/balance/';
export const PLANS_PAGE_HREF = '/plans/';

export const FREE_QUICKSTART_MODEL = 'glm-5.3-flash-uncensored';

export const CANONICAL_SNIPPET_MODELS = {
  claudeCode: 'claude-sonnet-5.5',
  codex: 'gpt-6.2-astra',
  openCodePrimary: 'deepseek-v4.1-flash',
  openCodeSecondary: FREE_QUICKSTART_MODEL,
  openCodeQwen: 'qwen-4-35b-uncensored',
  cursor: FREE_QUICKSTART_MODEL,
  cline: 'deepseek-v4.1-flash',
  pi: FREE_QUICKSTART_MODEL,
  // Free-tier smoke test: Apple Silicon pool model covered by the 1M/day quota.
  smokeTest: FREE_QUICKSTART_MODEL,
  freeCurl: FREE_QUICKSTART_MODEL,
  freeDefault: FREE_QUICKSTART_MODEL,
  paidCurl: 'deepseek-v4.1-flash-uncensored',
};

export const AGENT_SNIPPETS = [
  {
    id: 'curl-free',
    label: 'curl',
    endpoint: '/v1/chat/completions',
    freeNote: 'Runs free inside your 1M tokens/day quota (GitHub, wallet, or instant-signup key) on GLM 5.3 Flash Uncensored.',
    paidNote: 'Paid uncensored route: DeepSeek V4.1 Flash Uncensored. Billed from your non-expiring credit balance across 80+ models (Starter $9 or Builder $19).',
    codeForTier(tier) {
      const model = tier === 'paid' ? CANONICAL_SNIPPET_MODELS.paidCurl : FREE_QUICKSTART_MODEL;
      return [
        'curl https://api.malibu.tech/v1/chat/completions \\',
        '  -H "Authorization: Bearer $MALIBU_API_KEY" \\',
        '  -H "Content-Type: application/json" \\',
        `  -d '{"model":"${model}","messages":[{"role":"user","content":"Say hi"}]}'`,
      ].join('\n');
    },
    code: [
      'curl https://api.malibu.tech/v1/chat/completions \\',
      '  -H "Authorization: Bearer $MALIBU_API_KEY" \\',
      '  -H "Content-Type: application/json" \\',
      `  -d '{"model":"${FREE_QUICKSTART_MODEL}","messages":[{"role":"user","content":"Say hi"}]}'`,
    ].join('\n'),
  },
  {
    id: 'claude-code',
    label: 'Claude Code',
    endpoint: '/v1/messages',
    freeNote: 'Free 1M/day default: sets both ANTHROPIC_MODEL and ANTHROPIC_SMALL_FAST_MODEL to glm-5.3-flash-uncensored so background checks stay free.',
    paidNote: 'Paid model: Claude Sonnet 5.5 (claude-sonnet-5.5) bills from your credit balance while ANTHROPIC_SMALL_FAST_MODEL stays free on glm-5.3-flash-uncensored via https://api.malibu.tech.',
    codeForTier(tier) {
      if (tier === 'paid') {
        return [
          'export ANTHROPIC_BASE_URL="https://api.malibu.tech"',
          'export ANTHROPIC_AUTH_TOKEN="$MALIBU_API_KEY"',
          `export ANTHROPIC_MODEL="${CANONICAL_SNIPPET_MODELS.claudeCode}"`,
          `export ANTHROPIC_SMALL_FAST_MODEL="${FREE_QUICKSTART_MODEL}"`,
          'claude',
        ].join('\n');
      }
      return [
        'export ANTHROPIC_BASE_URL="https://api.malibu.tech"',
        'export ANTHROPIC_AUTH_TOKEN="$MALIBU_API_KEY"',
        `export ANTHROPIC_MODEL="${FREE_QUICKSTART_MODEL}"`,
        `export ANTHROPIC_SMALL_FAST_MODEL="${FREE_QUICKSTART_MODEL}"`,
        'claude',
      ].join('\n');
    },
    code: [
      'export ANTHROPIC_BASE_URL="https://api.malibu.tech"',
      'export ANTHROPIC_AUTH_TOKEN="$MALIBU_API_KEY"',
      `export ANTHROPIC_MODEL="${FREE_QUICKSTART_MODEL}"`,
      `export ANTHROPIC_SMALL_FAST_MODEL="${FREE_QUICKSTART_MODEL}"`,
      'claude',
    ].join('\n'),
  },
  {
    id: 'codex-cli',
    label: 'Codex CLI',
    endpoint: '/v1/responses',
    freeNote: 'Free 1M/day default: runs Codex CLI on glm-5.3-flash-uncensored via https://api.malibu.tech/v1.',
    paidNote: 'Paid model: GPT-6.2 Astra bills from your credit balance via https://api.malibu.tech/v1.',
    codeForTier(tier) {
      const model = tier === 'paid' ? CANONICAL_SNIPPET_MODELS.codex : FREE_QUICKSTART_MODEL;
      return [
        'export OPENAI_BASE_URL="https://api.malibu.tech/v1"',
        'export OPENAI_API_KEY="$MALIBU_API_KEY"',
        `codex -m "${model}"`,
      ].join('\n');
    },
    code: [
      'export OPENAI_BASE_URL="https://api.malibu.tech/v1"',
      'export OPENAI_API_KEY="$MALIBU_API_KEY"',
      `codex -m "${FREE_QUICKSTART_MODEL}"`,
    ].join('\n'),
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    endpoint: 'opencode.json',
    freeNote: 'Save as opencode.json in your project or ~/.config/opencode/opencode.json. Defaults to free glm-5.3-flash-uncensored.',
    paidNote: 'Save as opencode.json in your project or ~/.config/opencode/opencode.json. Defaults to paid deepseek-v4.1-flash.',
    codeForTier(tier) {
      const primary = tier === 'paid' ? CANONICAL_SNIPPET_MODELS.openCodePrimary : FREE_QUICKSTART_MODEL;
      const models = tier === 'paid'
        ? {
            [CANONICAL_SNIPPET_MODELS.openCodePrimary]: { name: 'DeepSeek V4.1 Flash' },
            [CANONICAL_SNIPPET_MODELS.paidCurl]: { name: 'DeepSeek V4.1 Flash Uncensored' },
            [CANONICAL_SNIPPET_MODELS.openCodeQwen]: { name: 'Qwen 4 35B A3B Uncensored' },
            [FREE_QUICKSTART_MODEL]: { name: 'GLM 5.3 Flash Uncensored' },
          }
        : {
            [FREE_QUICKSTART_MODEL]: { name: 'GLM 5.3 Flash Uncensored' },
            [CANONICAL_SNIPPET_MODELS.paidCurl]: { name: 'DeepSeek V4.1 Flash Uncensored' },
            [CANONICAL_SNIPPET_MODELS.openCodePrimary]: { name: 'DeepSeek V4.1 Flash' },
            [CANONICAL_SNIPPET_MODELS.openCodeQwen]: { name: 'Qwen 4 35B A3B Uncensored' },
          };
      return JSON.stringify(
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
              models,
            },
          },
          model: `malibu/${primary}`,
        },
        null,
        2,
      );
    },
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
              [FREE_QUICKSTART_MODEL]: {
                name: 'GLM 5.3 Flash Uncensored',
              },
              [CANONICAL_SNIPPET_MODELS.paidCurl]: {
                name: 'DeepSeek V4.1 Flash Uncensored',
              },
              [CANONICAL_SNIPPET_MODELS.openCodePrimary]: {
                name: 'DeepSeek V4.1 Flash',
              },
              [CANONICAL_SNIPPET_MODELS.openCodeQwen]: {
                name: 'Qwen 4 35B A3B Uncensored',
              },
            },
          },
        },
        model: `malibu/${FREE_QUICKSTART_MODEL}`,
      },
      null,
      2,
    ),
  },
  {
    id: 'cursor',
    label: 'Cursor',
    endpoint: 'Settings > Models',
    freeNote: 'Enable Override OpenAI Base URL and add free glm-5.3-flash-uncensored.',
    paidNote: 'Enable Override OpenAI Base URL and add paid deepseek-v4.1-flash-uncensored (or any ID from GET /v1/models).',
    codeForTier(tier) {
      const model = tier === 'paid' ? CANONICAL_SNIPPET_MODELS.paidCurl : FREE_QUICKSTART_MODEL;
      return [
        'OpenAI Base URL: https://api.malibu.tech/v1',
        'OpenAI API Key:  $MALIBU_API_KEY',
        `Model ID:        ${model}`,
      ].join('\n');
    },
    code: [
      'OpenAI Base URL: https://api.malibu.tech/v1',
      'OpenAI API Key:  $MALIBU_API_KEY',
      `Model ID:        ${FREE_QUICKSTART_MODEL}`,
    ].join('\n'),
  },
  {
    id: 'cline',
    label: 'Cline',
    endpoint: 'OpenAI Compatible',
    freeNote: 'Select OpenAI Compatible in Cline provider settings. Defaults to free glm-5.3-flash-uncensored.',
    paidNote: 'Select OpenAI Compatible in Cline provider settings. Uses paid deepseek-v4.1-flash.',
    codeForTier(tier) {
      const model = tier === 'paid' ? CANONICAL_SNIPPET_MODELS.cline : FREE_QUICKSTART_MODEL;
      return [
        'API Provider: OpenAI Compatible',
        'Base URL:     https://api.malibu.tech/v1',
        'API Key:      $MALIBU_API_KEY',
        `Model ID:     ${model}`,
      ].join('\n');
    },
    code: [
      'API Provider: OpenAI Compatible',
      'Base URL:     https://api.malibu.tech/v1',
      'API Key:      $MALIBU_API_KEY',
      `Model ID:     ${FREE_QUICKSTART_MODEL}`,
    ].join('\n'),
  },
  {
    id: 'pi',
    label: 'Pi',
    endpoint: '~/.pi/agent/models.json',
    freeNote: 'Add Malibu as an OpenAI-compatible provider for Pi with free glm-5.3-flash-uncensored first.',
    paidNote: 'Add Malibu as an OpenAI-compatible provider for Pi with paid deepseek-v4.1-flash-uncensored first.',
    codeForTier(tier) {
      const list = tier === 'paid'
        ? [
            { id: CANONICAL_SNIPPET_MODELS.paidCurl, name: 'DeepSeek V4.1 Flash Uncensored' },
            { id: CANONICAL_SNIPPET_MODELS.openCodePrimary, name: 'DeepSeek V4.1 Flash' },
            { id: FREE_QUICKSTART_MODEL, name: 'GLM 5.3 Flash Uncensored' },
          ]
        : [
            { id: FREE_QUICKSTART_MODEL, name: 'GLM 5.3 Flash Uncensored' },
            { id: CANONICAL_SNIPPET_MODELS.paidCurl, name: 'DeepSeek V4.1 Flash Uncensored' },
            { id: CANONICAL_SNIPPET_MODELS.openCodePrimary, name: 'DeepSeek V4.1 Flash' },
          ];
      return JSON.stringify(
        {
          providers: {
            malibu: {
              baseUrl: 'https://api.malibu.tech/v1',
              api: 'openai-completions',
              apiKey: 'MALIBU_API_KEY',
              models: list,
            },
          },
        },
        null,
        2,
      );
    },
    code: JSON.stringify(
      {
        providers: {
          malibu: {
            baseUrl: 'https://api.malibu.tech/v1',
            api: 'openai-completions',
            apiKey: 'MALIBU_API_KEY',
            models: [
              {
                id: FREE_QUICKSTART_MODEL,
                name: 'GLM 5.3 Flash Uncensored',
              },
              {
                id: CANONICAL_SNIPPET_MODELS.paidCurl,
                name: 'DeepSeek V4.1 Flash Uncensored',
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
 * Defaults to tier='free' (glm-5.3-flash-uncensored) so new users get instant
 * HTTP 200 responses before adding credits.
 */
export function renderAgentSnippet(snippetId, { apiKey = '', tier = 'free' } = {}) {
  const snippet = AGENT_SNIPPETS.find((s) => s.id === snippetId) || AGENT_SNIPPETS[0];
  const selectedTier = tier === 'paid' ? 'paid' : 'free';
  const rawCode = typeof snippet.codeForTier === 'function' ? snippet.codeForTier(selectedTier) : snippet.code;
  const key = normalizeSessionKey(apiKey);
  if (!key) return rawCode;

  if (snippet.id === 'claude-code' || snippet.id === 'codex-cli') {
    const escaped = escapeShellDoubleQuoted(key);
    return rawCode.replace('"$MALIBU_API_KEY"', () => `"${escaped}"`);
  }
  if (snippet.id === 'curl-free') {
    const escaped = escapeShellDoubleQuoted(key);
    return rawCode.replace('Bearer $MALIBU_API_KEY"', () => `Bearer ${escaped}"`);
  }
  if (snippet.id === 'opencode') {
    const parsed = JSON.parse(rawCode);
    parsed.provider.malibu.options.apiKey = key;
    return JSON.stringify(parsed, null, 2);
  }
  if (snippet.id === 'pi') {
    const parsed = JSON.parse(rawCode);
    parsed.providers.malibu.apiKey = key;
    return JSON.stringify(parsed, null, 2);
  }
  return rawCode.replace('$MALIBU_API_KEY', () => key);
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

/**
 * Renders an inline HTTP 429 CTA for already signed-in API key users so Chat
 * never loops back to openSignIn() on quota or rate limits.
 */
export function renderQuotaExhaustedCtaHtml({ msg = '', code = '' } = {}) {
  const isRateOrConcurrency = code === 'account_concurrency_exceeded' || code === 'account_request_rate_exceeded';
  const title = isRateOrConcurrency
    ? 'Free-tier concurrency or rate limit reached'
    : 'Daily 1M free quota reached';
  const copy = msg || (isRateOrConcurrency
    ? 'Wait a moment to retry, or add credits for higher concurrency and priority routing.'
    : 'Deposit $9 (Starter Plan) or $19 (Builder Plan) to keep chatting. 100% stays spendable as non-expiring universal credits.');
  return `<div class="upgrade-402-box" data-quota-429 role="status">
  <div class="upgrade-402-title">${escapeHtmlText(title)}</div>
  <p class="upgrade-402-copy">${escapeHtmlText(copy)}</p>
  <div class="upgrade-402-actions">
    <a class="btn upgrade-402-cta" href="${BALANCE_PAGE_HREF}" data-quota-balance-link>Add credits in Billing →</a>
    <a class="btn ghost" href="${STARTER_PLAN_HREF}" data-quota-starter-link>Starter Plan ($9)</a>
    <a class="btn ghost" href="${PLANS_PAGE_HREF}" data-quota-plans-link>See plans</a>
  </div>
</div>`;
}

export function formatPoolStatusStripHtml(poolSummary, { esc = escapeHtmlText } = {}) {
  if (!poolSummary?.available) return '';
  const focus = poolSummary.focus && Number(poolSummary.focus.totalSlots) > 0 ? poolSummary.focus : null;
  const ready = Number(poolSummary.readyProviders) || 0;
  const totalFree = Number(poolSummary.freeSlots) || 0;
  const totalSlots = Number(poolSummary.totalSlots) || 0;
  if (!focus && totalSlots <= 0) {
    return `<div class="keys-pool-strip" data-quickstart-pool-status role="status">
      <span class="keys-pool-dot" aria-hidden="true"></span>
      <span class="keys-pool-text">${ready} ready node${ready === 1 ? '' : 's'} online. Funded credits route without free-queue waits across 80+ models.</span>
      <a class="keys-pool-link" href="${STARTER_PLAN_HREF}">Starter Plan ($9) →</a>
    </div>`;
  }
  const busy = focus ? focus.freeSlots === 0 : (totalSlots > 0 && totalFree === 0);
  const modelText = focus && focus.totalSlots > 0
    ? `${focus.name}: ${focus.freeSlots}/${focus.totalSlots} slots free`
    : `${totalFree}/${totalSlots} slots free`;
  const poolTail = totalSlots > 0 && focus && totalSlots !== focus.totalSlots
    ? ` (${totalFree}/${totalSlots} pool total across ${ready} ready node${ready === 1 ? '' : 's'})`
    : ` (${ready} ready node${ready === 1 ? '' : 's'})`;
  const priorityHint = busy
    ? 'Free queue is busy right now. Funded credits skip shared queues.'
    : 'Funded credits skip free-queue limits across 80+ models.';
  return `<div class="keys-pool-strip${busy ? ' is-busy' : ''}" data-quickstart-pool-status role="status">
    <span class="keys-pool-dot${busy ? ' is-busy' : ''}" aria-hidden="true"></span>
    <span class="keys-pool-text"><strong>Live free pool:</strong> ${esc(modelText)}${esc(poolTail)}. ${esc(priorityHint)}</span>
    <a class="keys-pool-link" href="${STARTER_PLAN_HREF}">Starter Plan ($9) →</a>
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
  {
    getApiKey = () => '',
    getPoolStatus = () => null,
    esc = escapeHtmlText,
    toast = null,
    defaultId = AGENT_SNIPPETS[0].id,
    defaultTier = 'free',
  } = {},
) {
  if (!containerEl) return () => {};
  let activeId = AGENT_SNIPPETS.some((s) => s.id === defaultId) ? defaultId : AGENT_SNIPPETS[0].id;
  let activeTier = defaultTier === 'paid' ? 'paid' : 'free';
  let currentPoolSummary = getPoolStatus?.() || null;

  function render() {
    const active = AGENT_SNIPPETS.find((s) => s.id === activeId) || AGENT_SNIPPETS[0];
    const key = normalizeSessionKey(getApiKey?.());
    const code = renderAgentSnippet(active.id, { apiKey: key, tier: activeTier });
    const keyHint = key
      ? 'Pre-filled with your current session key. Never commit raw keys to git.'
      : 'Using $MALIBU_API_KEY placeholder. Sign in or paste a key to pre-fill.';
    const noteText = activeTier === 'paid'
      ? (active.paidNote || active.note)
      : (active.freeNote || active.note);
    const poolHtml = formatPoolStatusStripHtml(currentPoolSummary, { esc });

    const tabsHtml = AGENT_SNIPPETS.map((s) => `
      <button type="button" class="keys-tab${s.id === active.id ? ' active' : ''}" data-snippet-tab="${esc(s.id)}" role="tab" aria-selected="${s.id === active.id ? 'true' : 'false'}">
        ${esc(s.label)}
      </button>`).join('');

    containerEl.innerHTML = `
      <div class="panel keys-quickstart" data-quickstart-panel style="margin-top:20px;">
        <div class="keys-quickstart-head">
          <div>
            <h2 style="margin-bottom:4px;">First API call in 10 seconds</h2>
            <p class="hint" style="margin:0;">Start on free 1M/day (<code>${esc(FREE_QUICKSTART_MODEL)}</code>) for an instant 200 OK, or switch to Paid Credits for 80+ frontier and uncensored models.</p>
          </div>
          <span class="keys-endpoint-pill" data-snippet-endpoint>${esc(active.endpoint)}</span>
        </div>
        <div class="quickstart-tier-row" role="group" aria-label="Quickstart model tier">
          <button type="button" class="quickstart-tier-btn${activeTier === 'free' ? ' active' : ''}" data-quickstart-tier="free" aria-pressed="${activeTier === 'free' ? 'true' : 'false'}">
            Free 1M/day (<code>${esc(FREE_QUICKSTART_MODEL)}</code>)
          </button>
          <button type="button" class="quickstart-tier-btn${activeTier === 'paid' ? ' active' : ''}" data-quickstart-tier="paid" aria-pressed="${activeTier === 'paid' ? 'true' : 'false'}">
            Paid Credits (80+ models)
          </button>
        </div>
        ${poolHtml}
        <div class="keys-tabs" role="tablist" aria-label="Agent config snippets">${tabsHtml}</div>
        <p class="hint" data-snippet-note style="margin:10px 0 8px;">${esc(noteText)}${activeTier === 'paid' ? ` <a class="linkish" href="${STARTER_PLAN_HREF}">Add $9 Starter Plan</a> or <a class="linkish" href="${BUILDER_PLAN_HREF}">$19 Builder Plan</a>.` : ''}</p>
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
    const tierBtn = e.target?.closest?.('[data-quickstart-tier]');
    if (tierBtn) {
      e.preventDefault();
      activeTier = tierBtn.dataset.quickstartTier === 'paid' ? 'paid' : 'free';
      render();
      return;
    }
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
      const text = renderAgentSnippet(snippet.id, { apiKey: getApiKey?.(), tier: activeTier });
      try {
        if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
        await navigator.clipboard.writeText(text);
        toast?.(`${snippet.label} (${activeTier === 'paid' ? 'Paid Credits' : 'Free 1M/day'}) snippet copied.`);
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
  dispose.setPoolStatus = (summary) => {
    currentPoolSummary = summary || null;
    render();
  };
  return dispose;
}

export const FALLBACK_SORT_PRESETS = [
  {
    id: 'models-fallback',
    label: 'Fallback array (models: [...])',
    endpoint: 'POST /v1/chat/completions',
    note: 'Pass 1 to 5 candidates in models: [...]. Fails over before streaming starts when a candidate is busy or unavailable, with zero double-charging (omit Idempotency-Key and X-Request-ID for multi-candidate failover).',
    code: [
      'curl https://api.malibu.tech/v1/chat/completions \\',
      '  -H "Authorization: Bearer $MALIBU_API_KEY" \\',
      '  -H "Content-Type: application/json" \\',
      '  -d \'{',
      '    "models": [',
      '      "glm-5.3-flash-uncensored",',
      '      "deepseek-v4.1-flash-uncensored"',
      '    ],',
      '    "messages": [{"role": "user", "content": "Say hi"}]',
      '  }\'',
    ].join('\n'),
  },
  {
    id: 'sort-routing',
    label: 'X-Malibu-Sort (latency / price)',
    endpoint: 'X-Malibu-Sort',
    note: 'Reorder candidates dynamically using X-Malibu-Sort: latency, throughput, price, or privacy. Supported on /v1/chat/completions, /v1/messages, and /v1/responses. Invalid values fail closed with 400 invalid_sort_header.',
    code: [
      'curl https://api.malibu.tech/v1/chat/completions \\',
      '  -H "Authorization: Bearer $MALIBU_API_KEY" \\',
      '  -H "Content-Type: application/json" \\',
      '  -H "X-Malibu-Sort: latency" \\',
      '  -d \'{',
      '    "models": [',
      '      "glm-5.3-flash-uncensored",',
      '      "deepseek-v4.1-flash-uncensored"',
      '    ],',
      '    "messages": [{"role": "user", "content": "Say hi"}]',
      '  }\'',
    ].join('\n'),
  },
  {
    id: 'sort-privacy',
    label: 'Strict TEE privacy',
    endpoint: 'X-Malibu-Sort: privacy',
    note: 'Pins candidate selection and failover strictly to attested Intel TDX and NVIDIA TEE routes. Returns 400 privacy_mode_unsatisfied if no TEE route qualifies, never falling back to non-TEE nodes.',
    code: [
      'curl https://api.malibu.tech/v1/chat/completions \\',
      '  -H "Authorization: Bearer $MALIBU_API_KEY" \\',
      '  -H "Content-Type: application/json" \\',
      '  -H "X-Malibu-Sort: privacy" \\',
      '  -d \'{',
      '    "models": [',
      '      "deepseek-v4.1-flash-uncensored-tee",',
      '      "qwen3.8-27b"',
      '    ],',
      '    "messages": [{"role": "user", "content": "Say hi"}]',
      '  }\'',
    ].join('\n'),
  },
];

export function renderFallbackSortSnippet(presetId, { apiKey = '' } = {}) {
  const preset = FALLBACK_SORT_PRESETS.find((p) => p.id === presetId) || FALLBACK_SORT_PRESETS[0];
  const key = normalizeSessionKey(apiKey);
  if (!key) return preset.code;
  const escaped = escapeShellDoubleQuoted(key);
  return preset.code.replace('Bearer $MALIBU_API_KEY"', () => `Bearer ${escaped}"`);
}

export function mountFallbackSortPanel(
  containerEl,
  { getApiKey = () => '', esc = escapeHtmlText, toast = null, defaultId = FALLBACK_SORT_PRESETS[0].id } = {},
) {
  if (!containerEl) return () => {};
  let activeId = FALLBACK_SORT_PRESETS.some((p) => p.id === defaultId) ? defaultId : FALLBACK_SORT_PRESETS[0].id;

  function render() {
    const active = FALLBACK_SORT_PRESETS.find((p) => p.id === activeId) || FALLBACK_SORT_PRESETS[0];
    const key = normalizeSessionKey(getApiKey?.());
    const code = renderFallbackSortSnippet(active.id, { apiKey: key });
    const tabsHtml = FALLBACK_SORT_PRESETS.map((p) => `
      <button type="button" class="keys-tab${p.id === active.id ? ' active' : ''}" data-fallback-tab="${esc(p.id)}" role="tab" aria-selected="${p.id === active.id ? 'true' : 'false'}">
        ${esc(p.label)}
      </button>`).join('');

    containerEl.innerHTML = `
      <div class="panel keys-quickstart" data-fallback-sort-panel style="margin-top:20px;">
        <div class="keys-quickstart-head">
          <div>
            <h2 style="margin-bottom:4px;">Model fallback array &amp; routing sort</h2>
            <p class="hint" style="margin:0;">Send <code>models: [...]</code> for pre-stream failover and <code>X-Malibu-Sort</code> to rank by latency, throughput, price, or strict TEE privacy. <a class="linkish" href="/docs/guides/openai-sdk#model-fallback-array-and-x-malibu-sort">Docs →</a></p>
          </div>
          <span class="keys-endpoint-pill">${esc(active.endpoint)}</span>
        </div>
        <div class="keys-tabs" role="tablist" aria-label="Fallback and sort presets">${tabsHtml}</div>
        <p class="hint" data-fallback-note style="margin:10px 0 8px;">${esc(active.note)}</p>
        <pre class="code-pre" data-fallback-code></pre>
        <div class="row" style="margin-top:10px;align-items:center;gap:12px;">
          <button class="btn ghost" type="button" data-copy-fallback="${esc(active.id)}">Copy preset</button>
          <span class="hint" style="margin:0;">Works on <code>/v1/chat/completions</code>, <code>/v1/messages</code>, and <code>/v1/responses</code>.</span>
        </div>
      </div>`;

    const codeEl = containerEl.querySelector('[data-fallback-code]');
    if (codeEl) codeEl.textContent = code;
  }

  const onClick = async (e) => {
    const tab = e.target?.closest?.('[data-fallback-tab]');
    if (tab) {
      e.preventDefault();
      activeId = tab.dataset.fallbackTab || activeId;
      render();
      return;
    }
    const copyBtn = e.target?.closest?.('[data-copy-fallback]');
    if (copyBtn) {
      e.preventDefault();
      const preset = FALLBACK_SORT_PRESETS.find((p) => p.id === copyBtn.dataset.copyFallback) || FALLBACK_SORT_PRESETS[0];
      const text = renderFallbackSortSnippet(preset.id, { apiKey: getApiKey?.() });
      try {
        if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
        await navigator.clipboard.writeText(text);
        toast?.(`${preset.label} preset copied.`);
      } catch {
        toast?.('Could not copy preset.', 'error');
      }
    }
  };

  containerEl.addEventListener('click', onClick);
  render();
  const dispose = () => containerEl.removeEventListener('click', onClick);
  dispose.refresh = render;
  return dispose;
}

/**
 * "Switch from another gateway" migration tabs. Each entry is the exact
 * base_url + api_key swap as a diff. Snippets always use the $MALIBU_API_KEY
 * placeholder and are never pre-filled, so no key material reaches the DOM.
 */
export const GATEWAY_MIGRATIONS = [
  {
    id: 'litellm',
    label: 'LiteLLM',
    note: 'LiteLLM config.yaml model_list entry. The openai/ prefix selects the OpenAI-compatible client.',
    code: [
      '  litellm_params:',
      '-   model: openai/gpt-4o-mini',
      '-   api_key: os.environ/OPENAI_API_KEY',
      '+   model: openai/glm-5.3-flash-uncensored',
      '+   api_base: https://api.malibu.tech/v1',
      '+   api_key: os.environ/MALIBU_API_KEY',
    ].join('\n'),
  },
  {
    id: 'vercel-ai-sdk',
    label: 'Vercel AI SDK',
    note: 'Swap the OpenAI provider for @ai-sdk/openai-compatible pointed at Malibu.',
    code: [
      "- import { openai } from '@ai-sdk/openai';",
      "+ import { createOpenAICompatible } from '@ai-sdk/openai-compatible';",
      "+ const malibu = createOpenAICompatible({ name: 'malibu', baseURL: 'https://api.malibu.tech/v1', apiKey: process.env.MALIBU_API_KEY });",
      "- model: openai('gpt-4o-mini'),",
      "+ model: malibu('MODEL_ID'),",
    ].join('\n'),
  },
  {
    id: 'portkey',
    label: 'Portkey',
    note: 'Replace the Portkey gateway URL and drop the x-portkey-* headers.',
    code: [
      '- baseURL: "https://api.portkey.ai/v1", apiKey: process.env.PORTKEY_API_KEY, defaultHeaders: { "x-portkey-provider": "openai" }',
      '+ baseURL: "https://api.malibu.tech/v1", apiKey: process.env.MALIBU_API_KEY',
    ].join('\n'),
  },
  {
    id: 'cloudflare-ai-gateway',
    label: 'Cloudflare AI Gateway',
    note: 'Replace the account/gateway URL with Malibu. Model IDs come from GET /v1/models.',
    code: [
      '- base_url="https://gateway.ai.cloudflare.com/v1/<account_id>/<gateway>/openai", api_key=os.environ["OPENAI_API_KEY"]',
      '+ base_url="https://api.malibu.tech/v1", api_key=os.environ["MALIBU_API_KEY"]',
    ].join('\n'),
  },
  {
    id: 'helicone',
    label: 'Helicone',
    note: 'Replace the Helicone proxy URL and drop the Helicone-Auth header.',
    code: [
      '- base_url="https://oai.helicone.ai/v1", default_headers={"Helicone-Auth": f"Bearer {HELICONE_API_KEY}"}',
      '+ base_url="https://api.malibu.tech/v1", api_key=os.environ["MALIBU_API_KEY"]',
    ].join('\n'),
  },
];

/**
 * Mounts the "Switch from another gateway" tabbed panel. Snippet text is set
 * with textContent and copied verbatim; it is never pre-filled with a key.
 */
export function mountGatewayMigrationPanel(
  containerEl,
  { esc = escapeHtmlText, toast = null, defaultId = GATEWAY_MIGRATIONS[0].id } = {},
) {
  if (!containerEl) return () => {};
  let activeId = GATEWAY_MIGRATIONS.some((m) => m.id === defaultId) ? defaultId : GATEWAY_MIGRATIONS[0].id;

  function render() {
    const active = GATEWAY_MIGRATIONS.find((m) => m.id === activeId) || GATEWAY_MIGRATIONS[0];
    const tabsHtml = GATEWAY_MIGRATIONS.map((m) => `
      <button type="button" class="keys-tab${m.id === active.id ? ' active' : ''}" data-migration-tab="${esc(m.id)}" role="tab" aria-selected="${m.id === active.id ? 'true' : 'false'}">
        ${esc(m.label)}
      </button>`).join('');
    containerEl.innerHTML = `
      <div class="panel keys-quickstart" data-migration-panel style="margin-top:20px;">
        <div class="keys-quickstart-head">
          <div>
            <h2 style="margin-bottom:4px;">Switch from another gateway</h2>
            <p class="hint" style="margin:0;">Change the base URL and key. Your request code stays the same.</p>
          </div>
          <span class="keys-endpoint-pill">https://api.malibu.tech/v1</span>
        </div>
        <div class="keys-tabs" role="tablist" aria-label="Gateway migration snippets">${tabsHtml}</div>
        <p class="hint" data-migration-note style="margin:10px 0 8px;">${esc(active.note)}</p>
        <pre class="code-pre" data-migration-code></pre>
        <div class="row" style="margin-top:10px;align-items:center;gap:12px;">
          <button class="btn ghost" type="button" data-copy-migration="${esc(active.id)}">Copy new lines</button>
          <span class="hint" style="margin:0;">Set MALIBU_API_KEY in your environment first.</span>
        </div>
      </div>`;
    const codeEl = containerEl.querySelector('[data-migration-code]');
    if (codeEl) codeEl.textContent = active.code;
  }

  const onClick = async (e) => {
    const tab = e.target?.closest?.('[data-migration-tab]');
    if (tab) {
      e.preventDefault();
      activeId = tab.dataset.migrationTab || activeId;
      render();
      return;
    }
    const copyBtn = e.target?.closest?.('[data-copy-migration]');
    if (copyBtn) {
      e.preventDefault();
      const m = GATEWAY_MIGRATIONS.find((x) => x.id === copyBtn.dataset.copyMigration) || GATEWAY_MIGRATIONS[0];
      try {
        if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
        await navigator.clipboard.writeText(migrationNewLines(m.code));
        toast?.(`${m.label} config copied.`);
      } catch {
        toast?.('Could not copy the new lines.', 'error');
      }
    }
  };

  containerEl.addEventListener('click', onClick);
  render();
  const dispose = () => containerEl.removeEventListener('click', onClick);
  dispose.refresh = render;
  return dispose;
}

// The lines a reader pastes: unchanged and added lines without diff markers.
export function migrationNewLines(code) {
  return String(code)
    .split('\n')
    .filter((line) => !line.startsWith('-'))
    .map((line) => line.replace(/^[+ ] ?/, ''))
    .join('\n');
}

export const AGENT_SETUP_HREF = '/SETUP.md';

/** Static HTML for the "15-second Agent Setup (No Browser)" card. */
export function renderAgentSetupCardHtml() {
  return `<div class="panel keys-quickstart" data-agent-setup-card style="margin-top:20px;">
  <h2 style="margin-bottom:4px;">15-second Agent Setup (No Browser)</h2>
  <p class="hint" style="margin:0 0 10px;">Paste one prompt into Claude Code, Cursor, Codex, Pi, OpenCode, or Hermes. The agent asks for your email, gets a key with 1M free tokens a day, and writes its own config. No card. Needs a macOS or Linux shell.</p>
  <a class="btn ghost" href="${AGENT_SETUP_HREF}" data-agent-setup-link>Open SETUP.md</a>
</div>`;
}
