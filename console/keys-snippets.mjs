/**
 * First-run activation config snippets, session-key pre-fill helpers, key
 * redaction, and HTTP 402 Malibu Plans upgrade CTA helpers for Console Keys,
 * Agent Docs, and Console Chat. All model IDs are canonical IDs from the
 * live /v1/models catalog. Static AGENT_SNIPPETS always use placeholders.
 */
import { UNLIMITED_PLAN } from '../src/plans-data.mjs';
import { SUGGESTED_TOPUP_HREF, SUGGESTED_TOPUP_LABEL, SUGGESTED_TOPUP_USD, suggestedTopupBenefitHtml } from './topup-suggestion.mjs';

export const PLANS_PAGE_HREF = '/plans/';

export const CANONICAL_SNIPPET_MODELS = {
  claudeCode: 'claude-sonnet-5.5',
  codex: 'gpt-6.2-astra',
  openCodePrimary: 'deepseek-v4.1-flash',
  openCodeSecondary: 'glm-5.3-flash-uncensored',
  openCodeQwen: 'qwen-4-35b-uncensored',
  cursor: 'glm-5.3-flash-uncensored',
  cline: 'deepseek-v4.1-flash',
  pi: 'glm-5.3-flash-uncensored',
  // Free-tier smoke test: Apple Silicon pool model covered by the 1M/day quota.
  smokeTest: 'glm-5.3-flash-uncensored',
  freeCurl: 'glm-5.3-flash-uncensored',
};

export const BALANCE_PAGE_HREF = '/console/balance/';
export const UNLIMITED_PAGE_HREF = '/unlimited/';
export const FREE_QUICKSTART_MODEL = CANONICAL_SNIPPET_MODELS.freeCurl;
const PAID_CURL_MODEL = 'deepseek-v4.1-flash-uncensored';
const UNLIMITED_MODEL = UNLIMITED_PLAN.model;

// The quickstart opens on 'unlimited', the model the Unlimited Plan covers.
const normalizeTier = (tier, fallback = 'free') => (['unlimited', 'paid', 'free'].includes(tier) ? tier : fallback);
const TIER_LABELS = { unlimited: UNLIMITED_PLAN.modelName, paid: 'Paid Credits', free: 'Free pool' };
function modelForTier(tier, paidModel) {
  if (tier === 'paid') return paidModel;
  return tier === 'unlimited' ? UNLIMITED_MODEL : FREE_QUICKSTART_MODEL;
}
// Where each unlimited-tier config goes, for tools that need a file or a setting.
const UNLIMITED_SETUP_HINTS = {
  'malibu-cli': 'Swap claude-code for codex, opencode, hermes or cursor. ',
  opencode: 'Save as opencode.json in your project or ~/.config/opencode/opencode.json. ',
  cursor: 'Enable Override OpenAI Base URL and add the model. ',
  cline: 'Select OpenAI Compatible in Cline provider settings. ',
  pi: 'Add Malibu as an OpenAI-compatible provider for Pi. ',
};

export const RAW_AGENT_SNIPPETS = [
  {
    id: 'curl-free',
    label: 'curl',
    endpoint: '/v1/chat/completions',
    freeNote: 'Runs free inside your 1M tokens/day quota (Google, GitHub, active wallet, or $1+ deposited wallet) on GLM 5.3 Flash Uncensored.',
    paidNote: 'Paid uncensored route: DeepSeek V4.1 Flash Uncensored. Billed from your non-expiring credit balance across all live models.',
    codeForTier(tier) {
      const model = modelForTier(tier, PAID_CURL_MODEL);
      return [
        'curl https://api.malibu.tech/v1/chat/completions \\',
        '  -H "Authorization: Bearer $MALIBU_API_KEY" \\',
        '  -H "Content-Type: application/json" \\',
        `  -d '{"model":"${model}","messages":[{"role":"user","content":"Say hi"}]}'`,
      ].join('\n');
    },
  },
  {
    id: 'malibu-cli',
    label: 'Malibu CLI',
    endpoint: 'npm install, login, connect',
    freeNote: 'Three commands: malibu login signs you in from your browser and saves a key, then malibu connect writes the config for claude-code, codex, opencode or hermes (cursor prints the settings). malibu disconnect restores it. Free pool model: glm-5.3-flash-uncensored.',
    paidNote: 'Three commands: malibu login signs you in from your browser and saves a key, then malibu connect writes the config for claude-code, codex, opencode or hermes (cursor prints the settings). malibu disconnect restores it. Any model from GET /v1/models works with --model.',
    codeForTier(tier) {
      const model = modelForTier(tier, CANONICAL_SNIPPET_MODELS.openCodePrimary);
      return [
        'npm install -g @malibu-ai/sdk',
        'malibu login   # browser sign-in; saves a key for https://api.malibu.tech',
        `malibu connect claude-code --model ${model}`,
      ].join('\n');
    },
  },
  {
    id: 'claude-code',
    label: 'Claude Code',
    endpoint: '/v1/messages',
    freeNote: 'Free 1M/day default: sets both ANTHROPIC_MODEL and ANTHROPIC_SMALL_FAST_MODEL to glm-5.3-flash-uncensored so background checks stay free.',
    paidNote: 'Paid frontier route: bills from your credit balance while ANTHROPIC_SMALL_FAST_MODEL stays free on glm-5.3-flash-uncensored via https://api.malibu.tech.',
    codeForTier(tier) {
      const model = modelForTier(tier, CANONICAL_SNIPPET_MODELS.claudeCode);
      return [
        'export ANTHROPIC_BASE_URL="https://api.malibu.tech"',
        'export ANTHROPIC_AUTH_TOKEN="$MALIBU_API_KEY"',
        `export ANTHROPIC_MODEL="${model}"`,
        `export ANTHROPIC_SMALL_FAST_MODEL="${tier === 'unlimited' ? model : FREE_QUICKSTART_MODEL}"`,
        // Without these, /model aliases and subagents call Claude models the plan does not cover.
        ...(tier === 'unlimited'
          ? ['ANTHROPIC_DEFAULT_OPUS_MODEL', 'ANTHROPIC_DEFAULT_SONNET_MODEL', 'ANTHROPIC_DEFAULT_HAIKU_MODEL', 'CLAUDE_CODE_SUBAGENT_MODEL'].map((name) => `export ${name}="${model}"`)
          : []),
        // The free and paid snippet models have 200K here, but Claude Code assumes 1M for them.
        `export CLAUDE_CODE_AUTO_COMPACT_WINDOW=${tier === 'unlimited' ? UNLIMITED_PLAN.contextLength : 200000}`,
        'claude',
      ].join('\n');
    },
  },
  {
    id: 'codex-cli',
    label: 'Codex CLI',
    endpoint: '/v1/responses',
    freeNote: 'Free 1M/day default: runs Codex CLI on glm-5.3-flash-uncensored via https://api.malibu.tech/v1.',
    paidNote: 'Paid model: GPT-6.2 Astra bills from your credit balance via https://api.malibu.tech/v1.',
    codeForTier(tier) {
      const model = modelForTier(tier, CANONICAL_SNIPPET_MODELS.codex);
      return [
        // Codex can ignore OPENAI_BASE_URL and call OpenAI, so the provider is set per run.
        'export MALIBU_API_KEY="$MALIBU_API_KEY"',
        'codex -c model_provider=malibu \\',
        '  -c model_providers.malibu.name=Malibu \\',
        '  -c model_providers.malibu.base_url=https://api.malibu.tech/v1 \\',
        '  -c model_providers.malibu.env_key=MALIBU_API_KEY \\',
        '  -c model_providers.malibu.wire_api=responses \\',
        `  -m "${model}"`,
      ].join('\n');
    },
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    endpoint: 'opencode.json',
    freeNote: 'Save as opencode.json in your project or ~/.config/opencode/opencode.json. Defaults to free glm-5.3-flash-uncensored.',
    paidNote: 'Save as opencode.json in your project or ~/.config/opencode/opencode.json. Defaults to paid deepseek-v4.1-flash.',
    codeForTier(tier) {
      const primary = modelForTier(tier, CANONICAL_SNIPPET_MODELS.openCodePrimary);
      const ordered = [
        [FREE_QUICKSTART_MODEL, 'GLM 5.3 Flash Uncensored'],
        [PAID_CURL_MODEL, 'DeepSeek V4.1 Flash Uncensored'],
        [CANONICAL_SNIPPET_MODELS.openCodePrimary, 'DeepSeek V4.1 Flash'],
        [CANONICAL_SNIPPET_MODELS.openCodeQwen, 'Qwen 4 35B A3B Uncensored'],
      ];
      if (tier === 'paid') ordered.unshift(ordered.splice(2, 1)[0]);
      if (tier === 'unlimited') ordered.unshift([UNLIMITED_MODEL, UNLIMITED_PLAN.modelName]);
      return JSON.stringify(
        {
          $schema: 'https://opencode.ai/config.json',
          provider: {
            malibu: {
              npm: '@ai-sdk/openai-compatible',
              name: 'Malibu',
              options: { baseURL: 'https://api.malibu.tech/v1', apiKey: '{env:MALIBU_API_KEY}' },
              models: Object.fromEntries(ordered.map(([id, name]) => [id, { name }])),
            },
          },
          model: `malibu/${primary}`,
        },
        null,
        2,
      );
    },
  },
  {
    id: 'cursor',
    label: 'Cursor',
    endpoint: 'Settings > Models',
    freeNote: 'Enable Override OpenAI Base URL and add free glm-5.3-flash-uncensored. For Malibu-routed Claude models in Cursor, prefix with anthropic/ (for example anthropic/claude-sonnet-5.5 or anthropic/claude-opus-5.5) so Cursor does not bypass Malibu for official Anthropic APIs.',
    paidNote: 'Enable Override OpenAI Base URL and add paid deepseek-v4.1-flash-uncensored (or any ID from GET /v1/models). For Malibu-routed Claude models, prefix with anthropic/ (for example anthropic/claude-sonnet-5.5 or anthropic/claude-opus-5.5) so Cursor routes through Malibu instead of official Anthropic APIs.',
    codeForTier(tier) {
      const model = modelForTier(tier, PAID_CURL_MODEL);
      return [
        'OpenAI Base URL: https://api.malibu.tech/v1',
        'OpenAI API Key:  $MALIBU_API_KEY',
        `Model ID:        ${model}`,
        'Claude models:   anthropic/claude-sonnet-5.5 (prefix required in Cursor)',
      ].join('\n');
    },
  },
  {
    id: 'cline',
    label: 'Cline',
    endpoint: 'OpenAI Compatible',
    freeNote: 'Select OpenAI Compatible in Cline provider settings. Defaults to free glm-5.3-flash-uncensored.',
    paidNote: 'Select OpenAI Compatible in Cline provider settings. Uses paid deepseek-v4.1-flash.',
    codeForTier(tier) {
      const model = modelForTier(tier, CANONICAL_SNIPPET_MODELS.cline);
      return [
        'API Provider: OpenAI Compatible',
        'Base URL:     https://api.malibu.tech/v1',
        'API Key:      $MALIBU_API_KEY',
        `Model ID:     ${model}`,
      ].join('\n');
    },
  },
  {
    id: 'pi',
    label: 'Pi',
    endpoint: '~/.pi/agent/models.json',
    freeNote: 'Add Malibu as an OpenAI-compatible provider for Pi with free glm-5.3-flash-uncensored first.',
    paidNote: 'Add Malibu as an OpenAI-compatible provider for Pi with paid deepseek-v4.1-flash-uncensored first.',
    codeForTier(tier) {
      const list = [
        { id: FREE_QUICKSTART_MODEL, name: 'GLM 5.3 Flash Uncensored' },
        { id: PAID_CURL_MODEL, name: 'DeepSeek V4.1 Flash Uncensored' },
        { id: CANONICAL_SNIPPET_MODELS.openCodePrimary, name: 'DeepSeek V4.1 Flash' },
      ];
      if (tier === 'paid') list.unshift(list.splice(1, 1)[0]);
      if (tier === 'unlimited') list.unshift({ id: UNLIMITED_MODEL, name: UNLIMITED_PLAN.modelName });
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
  },
];

export const AGENT_SNIPPETS = RAW_AGENT_SNIPPETS.map((s) => ({
  ...s,
  code: s.codeForTier('free'),
}));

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
 * Tiers: 'unlimited' (the Unlimited Plan model), 'paid', or 'free' when omitted.
 */
export function renderAgentSnippet(snippetId, { apiKey = '', tier = 'free' } = {}) {
  const snippet = AGENT_SNIPPETS.find((s) => s.id === snippetId) || AGENT_SNIPPETS[0];
  const selectedTier = normalizeTier(tier);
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
 * Add Funds with the suggested top-up filled in.
 */
export function renderInsufficientBalanceCtaHtml({ model = '', modelId = '', unlimited = '' } = {}) {
  const planFirst = unlimited === 'offer' && modelId === UNLIMITED_PLAN.model;
  const modelLabel = model ? ` for <code>${escapeHtmlText(model)}</code>` : '';
  return `<div class="upgrade-402-box" data-upgrade-402 role="status">
  <div class="upgrade-402-title">Paid routed model requires credits${modelLabel}</div>
  <p class="upgrade-402-copy">${planFirst ? `The Unlimited Plan covers this model for $${UNLIMITED_PLAN.priceUsd} a month. Or add` : 'Add'} $${SUGGESTED_TOPUP_USD} to get ${suggestedTopupBenefitHtml({ modelId })}</p>
  <div class="upgrade-402-actions">
    ${planFirst ? `<a class="btn upgrade-402-cta" href="${UNLIMITED_PAGE_HREF}" data-upgrade-402-unlimited-link>See Unlimited →</a>` : ''}<a class="btn ${planFirst ? 'ghost' : 'upgrade-402-cta'}" href="${SUGGESTED_TOPUP_HREF}" data-upgrade-402-link>${SUGGESTED_TOPUP_LABEL} →</a>
    <a class="btn ghost" href="${PLANS_PAGE_HREF}">See pricing</a>
  </div>
</div>`;
}

/**
 * `unlimited` is unlimitedChatState(): 'offer' may sell the plan, 'covered'
 * points a subscriber at the model the plan covers, '' says nothing about it.
 */
export function renderQuotaExhaustedCtaHtml({
  msg = '',
  code = '',
  unlimited = '',
  showPlanSwitch = false,
  paidAlternative = '',
  paidAlternativeLabel = '',
} = {}) {
  if (code === 'insufficient_balance') return renderInsufficientBalanceCtaHtml();
  const cleanPaidAlt = String(paidAlternative || '').trim();
  if (cleanPaidAlt) {
    const altLabel = String(paidAlternativeLabel || cleanPaidAlt).trim() || cleanPaidAlt;
    const altCopy = msg || `Your daily free request limit was reached and your balance was not charged. Requests reset at 00:00 UTC, or switch to ${altLabel} (${cleanPaidAlt}) to continue right away.`;
    return `<div class="upgrade-402-box upgrade-402-box--free" data-quota-429 data-paid-alt-429 role="status"><div class="upgrade-402-title">Daily free limit reached</div><p class="upgrade-402-copy">${escapeHtmlText(altCopy)}</p><div class="upgrade-402-actions"><button type="button" class="btn upgrade-402-cta" data-quota-switch-paid data-paid-model="${escapeHtmlText(cleanPaidAlt)}">Switch to ${escapeHtmlText(altLabel)}</button><a class="btn ghost" href="${BALANCE_PAGE_HREF}" data-quota-balance-link>Add credits in Billing →</a><a class="btn ghost" href="${PLANS_PAGE_HREF}" data-quota-plans-link>See pricing</a></div></div>`;
  }
  const isRate = code === 'account_concurrency_exceeded' || code === 'account_request_rate_exceeded';
  const isFreeQuota = code === 'quota_exhausted' || code === 'provisional_quota_exceeded';
  const title = isFreeQuota ? 'Daily 1M free quota reached' : (isRate ? 'Free-tier concurrency or rate limit reached' : 'Rate or capacity limit reached');
  const offer = isFreeQuota && unlimited === 'offer';
  const switchToPlan = isFreeQuota && unlimited === 'covered' && showPlanSwitch;
  const quotaLead = offer
    ? `The Unlimited Plan covers ${UNLIMITED_PLAN.modelName} for $${UNLIMITED_PLAN.priceUsd} a month. `
    : (switchToPlan ? `Your Unlimited Plan covers ${UNLIMITED_PLAN.modelName}. Switch to it to keep going. ` : '');
  const copyHtml = msg ? escapeHtmlText(msg) : (isFreeQuota ? `${escapeHtmlText(`Your account may also be prepaid-only. ${quotaLead}${quotaLead ? 'For other models, add' : 'Add'} $${SUGGESTED_TOPUP_USD} to get`)} ${suggestedTopupBenefitHtml({ excludeModel: offer ? UNLIMITED_PLAN.model : '' })}` : 'Wait a moment to retry, or inspect your balance and account capacity in Pricing & Billing.');
  return `<div class="upgrade-402-box" data-quota-429 role="status"><div class="upgrade-402-title">${escapeHtmlText(title)}</div><p class="upgrade-402-copy">${copyHtml}</p><div class="upgrade-402-actions">${offer ? `<a class="btn upgrade-402-cta" href="${UNLIMITED_PAGE_HREF}" data-quota-unlimited-link>See Unlimited →</a>` : ''}${switchToPlan ? `<button type="button" class="btn upgrade-402-cta" data-quota-switch-plan>Switch to ${escapeHtmlText(UNLIMITED_PLAN.modelName)}</button>` : ''}<a class="btn ${offer || switchToPlan ? 'ghost' : 'upgrade-402-cta'}" href="${BALANCE_PAGE_HREF}" data-quota-balance-link>Add credits in Billing →</a><a class="btn ghost" href="${SUGGESTED_TOPUP_HREF}" data-quota-topup-link>${SUGGESTED_TOPUP_LABEL}</a><a class="btn ghost" href="${PLANS_PAGE_HREF}" data-quota-plans-link>See pricing</a></div></div>`;
}

export function renderRoutedBillingCtaHtml({
  model = '',
  code = 'routed_model_billing_unsupported',
  freeModel = FREE_QUICKSTART_MODEL,
  freeModelLabel = 'GLM 5.3 Flash Uncensored',
  showFreeSwitch = true,
  modelId = '',
  unlimited = '',
} = {}) {
  const safeCode = String(code || 'routed_model_billing_unsupported').trim() || 'routed_model_billing_unsupported';
  const cleanModel = String(model || '').trim();
  const cleanFreeModel = String(freeModel || FREE_QUICKSTART_MODEL).trim() || FREE_QUICKSTART_MODEL;
  const cleanFreeLabel = String(freeModelLabel || 'GLM 5.3 Flash Uncensored').trim() || 'GLM 5.3 Flash Uncensored';
  const escFreeLabel = escapeHtmlText(cleanFreeLabel);
  const switchBtn = showFreeSwitch
    ? `<button type="button" class="btn ghost" data-routed-switch-free data-free-model="${escapeHtmlText(cleanFreeModel)}">Switch to ${escFreeLabel}</button>`
    : '';

  let title;
  let copy;
  let primaryCta;
  if (safeCode === 'routed_model_demo_forbidden') {
    title = cleanModel ? `${cleanModel} requires a signed-in account with credits` : 'This paid model requires a signed-in account with credits';
    copy = `Guest demo sessions only work on free models such as ${cleanFreeLabel}. Sign in and add credits to use paid models.`;
    primaryCta = `<button type="button" class="btn upgrade-402-cta" data-routed-signin-link>Sign in →</button>`;
  } else if (safeCode === 'routed_model_wallet_session_forbidden') {
    title = cleanModel ? `${cleanModel} requires prepaid credits or a plan` : 'This paid model requires prepaid credits or a plan';
    copy = `Wallet sessions need a funded credit balance to call paid models. Add credits in Pricing & Billing or switch to ${cleanFreeLabel} for free.`;
    primaryCta = `<a class="btn upgrade-402-cta" href="${BALANCE_PAGE_HREF}" data-routed-billing-link>Add credits in Billing →</a>`;
  } else {
    title = cleanModel ? `${cleanModel} requires credits or a plan` : 'This paid model requires credits or a plan';
    // Lead with the plan only when it unlocks the model that was refused.
    const offer = unlimited === 'offer';
    const planFirst = offer && modelId === UNLIMITED_PLAN.model;
    const credits = 'add pay-as-you-go credits or reach a Member Tier (Starter $9 or Builder $19)';
    copy = planFirst
      ? `The Unlimited Plan covers this model for $${UNLIMITED_PLAN.priceUsd} a month. Or ${credits}.`
      : `To use this model, ${credits}.${offer ? ` The Unlimited Plan covers only ${UNLIMITED_PLAN.modelName}.` : ''}`;
    const planCta = offer ? `<a class="btn ${planFirst ? 'upgrade-402-cta' : 'ghost'}" href="${UNLIMITED_PAGE_HREF}" data-routed-unlimited-link>See Unlimited →</a>` : '';
    const creditsCta = `<a class="btn ${planFirst ? 'ghost' : 'upgrade-402-cta'}" href="${BALANCE_PAGE_HREF}" data-routed-billing-link>Add credits in Billing →</a>`;
    primaryCta = planFirst ? planCta + creditsCta : creditsCta + planCta;
  }

  return `<div class="upgrade-402-box" data-routed-billing-403="${escapeHtmlText(safeCode)}" role="status"><div class="upgrade-402-title">${escapeHtmlText(title)}</div><p class="upgrade-402-copy">${escapeHtmlText(copy)}</p><div class="upgrade-402-actions">${primaryCta}${switchBtn}<a class="btn ghost" href="${PLANS_PAGE_HREF}">See pricing</a></div></div>`;
}

export function formatPoolStatusStripHtml(poolSummary, { esc = escapeHtmlText } = {}) {
  if (!poolSummary?.available) return '';
  const focus = poolSummary.focus && Number(poolSummary.focus.totalSlots) > 0 ? poolSummary.focus : null;
  const ready = Number(poolSummary.readyProviders) || 0;
  const totalFree = Number(poolSummary.freeSlots) || 0;
  const totalSlots = Number(poolSummary.totalSlots) || 0;
  if (!focus && totalSlots <= 0) {
    return `<div class="keys-pool-strip" data-quickstart-pool-status role="status"><span class="keys-pool-dot" aria-hidden="true"></span><span class="keys-pool-text">${ready} ready node${ready === 1 ? '' : 's'} online. Funded credits route without free-queue waits across all live models.</span><a class="keys-pool-link" href="${SUGGESTED_TOPUP_HREF}">${SUGGESTED_TOPUP_LABEL} →</a></div>`;
  }
  const busy = focus ? focus.freeSlots === 0 : (totalSlots > 0 && totalFree === 0);
  const modelText = focus && focus.totalSlots > 0 ? `${focus.name}: ${focus.freeSlots}/${focus.totalSlots} slots free` : `${totalFree}/${totalSlots} slots free`;
  const poolTail = totalSlots > 0 && focus && totalSlots !== focus.totalSlots ? ` (${totalFree}/${totalSlots} pool total across ${ready} ready node${ready === 1 ? '' : 's'})` : ` (${ready} ready node${ready === 1 ? '' : 's'})`;
  const priorityHint = busy ? 'Free queue is busy right now. Funded credits skip shared queues.' : 'Funded credits skip free-queue limits across all live models.';
  return `<div class="keys-pool-strip${busy ? ' is-busy' : ''}" data-quickstart-pool-status role="status"><span class="keys-pool-dot${busy ? ' is-busy' : ''}" aria-hidden="true"></span><span class="keys-pool-text"><strong>Live free pool:</strong> ${esc(modelText)}${esc(poolTail)}. ${esc(priorityHint)}</span><a class="keys-pool-link" href="${SUGGESTED_TOPUP_HREF}">${SUGGESTED_TOPUP_LABEL} →</a></div>`;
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
      summary: (result.message || 'HTTP 402: Balance or tier limit reached.') + (latency ? ` (${latency})` : '') + extra,
      showPlansLink: true,
    };
  }
  if (result.code === 'routed_model_billing_unsupported') {
    return {
      kind: 'payment',
      summary: 'Paid model requires credits (free 1M/day quota applies to free models).' + (latency ? ` (${latency})` : '') + extra,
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
    defaultTier = 'unlimited',
  } = {},
) {
  if (!containerEl) return () => {};
  let activeId = AGENT_SNIPPETS.some((s) => s.id === defaultId) ? defaultId : AGENT_SNIPPETS[0].id;
  let activeTier = normalizeTier(defaultTier, 'unlimited');
  let currentPoolSummary = getPoolStatus?.() || null;

  function render() {
    const active = AGENT_SNIPPETS.find((s) => s.id === activeId) || AGENT_SNIPPETS[0];
    const key = normalizeSessionKey(getApiKey?.());
    const code = renderAgentSnippet(active.id, { apiKey: key, tier: activeTier });
    const keyHint = active.id === 'malibu-cli'
      ? 'malibu login creates and saves a key for you, so this snippet holds none.'
      : key
      ? 'Pre-filled with your current session key. Never commit raw keys to git.'
      : 'Using $MALIBU_API_KEY placeholder. Sign in or paste a key to pre-fill.';
    const noteText = activeTier === 'unlimited'
      ? `${UNLIMITED_SETUP_HINTS[active.id] || ''}Uses ${UNLIMITED_PLAN.modelName}, which the Unlimited Plan covers for $${UNLIMITED_PLAN.priceUsd} a month. You can also pay as you go from a balance.`
      : ((activeTier === 'paid' ? active.paidNote : active.freeNote) || active.note);
    const poolHtml = activeTier === 'free' ? formatPoolStatusStripHtml(currentPoolSummary, { esc }) : '';
    const tierBtnHtml = (tier, labelHtml) => `<button type="button" class="quickstart-tier-btn${activeTier === tier ? ' active' : ''}" data-quickstart-tier="${tier}" aria-pressed="${activeTier === tier ? 'true' : 'false'}">${labelHtml}</button>`;

    const tabsHtml = AGENT_SNIPPETS.map((s) => `
      <button type="button" class="keys-tab${s.id === active.id ? ' active' : ''}" data-snippet-tab="${esc(s.id)}" role="tab" aria-selected="${s.id === active.id ? 'true' : 'false'}">
        ${esc(s.label)}
      </button>`).join('');

    containerEl.innerHTML = `
      <div class="panel keys-quickstart" data-quickstart-panel style="margin-top:20px;">
        <div class="keys-quickstart-head">
          <div>
            <h2 style="margin-bottom:4px;">First API call in 10 seconds</h2>
            <p class="hint" style="margin:0;">Start on ${esc(UNLIMITED_PLAN.modelName)} with the Unlimited Plan, or switch to Paid Credits for all live frontier and uncensored models.</p>
          </div>
          <span class="keys-endpoint-pill" data-snippet-endpoint>${esc(active.endpoint)}</span>
        </div>
        <div class="quickstart-tier-row" role="group" aria-label="Quickstart model tier">
          ${tierBtnHtml('unlimited', `Unlimited Plan (<code>${esc(UNLIMITED_MODEL)}</code>)`)}
          ${tierBtnHtml('paid', 'Paid Credits (all live models)')}
          ${tierBtnHtml('free', 'Free pool (limited)')}
        </div>
        <div data-quickstart-pool-slot>${poolHtml}</div>
        <div class="keys-tabs" role="tablist" aria-label="Agent config snippets">${tabsHtml}</div>
        <p class="hint" data-snippet-note style="margin:10px 0 8px;">${esc(noteText)}${activeTier === 'paid' ? ` <a class="linkish" href="${SUGGESTED_TOPUP_HREF}">${SUGGESTED_TOPUP_LABEL}</a> and get ${suggestedTopupBenefitHtml()}` : ''}${activeTier === 'unlimited' ? ` <a class="linkish" href="${UNLIMITED_PAGE_HREF}">See Unlimited</a>.` : ''}</p>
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
      activeTier = normalizeTier(tierBtn.dataset.quickstartTier, activeTier);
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
      await copyTextWithToast(
        text,
        `${snippet.label} (${TIER_LABELS[activeTier]}) snippet copied.`,
        'Could not copy snippet.',
        toast,
      );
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
    const slot = containerEl.querySelector?.('[data-quickstart-pool-slot]');
    if (slot) slot.innerHTML = activeTier === 'free' ? formatPoolStatusStripHtml(currentPoolSummary, { esc }) : '';
    else render();
  };
  return dispose;
}

const fallbackCurl = (models, sortHeader = '') => [
  'curl https://api.malibu.tech/v1/chat/completions \\',
  '  -H "Authorization: Bearer $MALIBU_API_KEY" \\',
  '  -H "Content-Type: application/json" \\',
  ...(sortHeader ? [`  -H "X-Malibu-Sort: ${sortHeader}" \\`] : []),
  `  -d '${JSON.stringify({ models, messages: [{ role: 'user', content: 'Say hi' }] })}'`,
].join('\n');

async function copyTextWithToast(text, successMsg, failMsg, toast) {
  try {
    if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
    await navigator.clipboard.writeText(text);
    toast?.(successMsg);
  } catch {
    toast?.(failMsg, 'error');
  }
}

export const FALLBACK_SORT_PRESETS = [
  { id: 'models-fallback', label: 'Fallback array (models: [...])', endpoint: 'POST /v1/chat/completions', note: 'Pass 1 to 5 candidates in models: [...]. Fails over pre-stream when a candidate is busy or unavailable, with zero double-charging (omit Idempotency-Key and X-Request-ID for multi-candidate failover).', code: fallbackCurl(['glm-5.3-flash-uncensored', 'deepseek-v4.1-flash-uncensored']) },
  { id: 'sort-routing', label: 'X-Malibu-Sort (latency / price)', endpoint: 'X-Malibu-Sort', note: 'Reorder candidates dynamically using X-Malibu-Sort: latency, throughput, price, or privacy on /v1/chat/completions, /v1/messages, and /v1/responses (400 invalid_sort_header on invalid values).', code: fallbackCurl(['glm-5.3-flash-uncensored', 'deepseek-v4.1-flash-uncensored'], 'latency') },
  { id: 'sort-privacy', label: 'Strict TEE privacy', endpoint: 'X-Malibu-Sort: privacy', note: 'Pins candidate selection and failover strictly to attested Intel TDX and NVIDIA TEE `-tee` routes. Returns 400 privacy_mode_unsatisfied if no TEE route qualifies, never falling back to non-TEE nodes.', code: fallbackCurl(['deepseek-v4.1-flash-1214-uncensored-tee'], 'privacy') },
];

export function renderFallbackSortSnippet(presetId, { apiKey = '' } = {}) {
  const preset = FALLBACK_SORT_PRESETS.find((p) => p.id === presetId) || FALLBACK_SORT_PRESETS[0];
  const key = normalizeSessionKey(apiKey);
  if (!key) return preset.code;
  const escaped = escapeShellDoubleQuoted(key);
  return preset.code.replace('Bearer $MALIBU_API_KEY"', () => `Bearer ${escaped}"`);
}

export function mountFallbackSortPanel(containerEl, { getApiKey = () => '', esc = escapeHtmlText, toast = null, defaultId = FALLBACK_SORT_PRESETS[0].id } = {}) {
  if (!containerEl) return () => {};
  let activeId = FALLBACK_SORT_PRESETS.some((p) => p.id === defaultId) ? defaultId : FALLBACK_SORT_PRESETS[0].id;
  function render() {
    const active = FALLBACK_SORT_PRESETS.find((p) => p.id === activeId) || FALLBACK_SORT_PRESETS[0];
    const code = renderFallbackSortSnippet(active.id, { apiKey: normalizeSessionKey(getApiKey?.()) });
    const tabsHtml = FALLBACK_SORT_PRESETS.map((p) => `<button type="button" class="keys-tab${p.id === active.id ? ' active' : ''}" data-fallback-tab="${esc(p.id)}" role="tab" aria-selected="${p.id === active.id ? 'true' : 'false'}">${esc(p.label)}</button>`).join('');
    containerEl.innerHTML = `<div class="panel keys-quickstart" data-fallback-sort-panel style="margin-top:20px;"><div class="keys-quickstart-head"><div><h2 style="margin-bottom:4px;">Model fallback array &amp; routing sort</h2><p class="hint" style="margin:0;">Send <code>models: [...]</code> for pre-stream failover and <code>X-Malibu-Sort</code> to rank by latency, throughput, price, or strict TEE privacy. <a class="linkish" href="/docs/guides/openai-sdk#model-fallback-array-and-x-malibu-sort">Docs →</a></p></div><span class="keys-endpoint-pill">${esc(active.endpoint)}</span></div><div class="keys-tabs" role="tablist" aria-label="Fallback and sort presets">${tabsHtml}</div><p class="hint" data-fallback-note style="margin:10px 0 8px;">${esc(active.note)}</p><pre class="code-pre" data-fallback-code></pre><div class="row" style="margin-top:10px;align-items:center;gap:12px;"><button class="btn ghost" type="button" data-copy-fallback="${esc(active.id)}">Copy preset</button><span class="hint" style="margin:0;">Works on <code>/v1/chat/completions</code>, <code>/v1/messages</code>, and <code>/v1/responses</code>.</span></div></div>`;
    const codeEl = containerEl.querySelector('[data-fallback-code]');
    if (codeEl) codeEl.textContent = code;
  }
  const onClick = async (e) => {
    const tab = e.target?.closest?.('[data-fallback-tab]');
    if (tab) { e.preventDefault(); activeId = tab.dataset.fallbackTab || activeId; render(); return; }
    const copyBtn = e.target?.closest?.('[data-copy-fallback]');
    if (copyBtn) {
      e.preventDefault();
      const preset = FALLBACK_SORT_PRESETS.find((p) => p.id === copyBtn.dataset.copyFallback) || FALLBACK_SORT_PRESETS[0];
      await copyTextWithToast(renderFallbackSortSnippet(preset.id, { apiKey: getApiKey?.() }), `${preset.label} preset copied.`, 'Could not copy preset.', toast);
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

/** Static HTML for the agent setup card. */
export function renderAgentSetupCardHtml() {
  return `<div class="panel keys-quickstart" data-agent-setup-card style="margin-top:20px;">
  <h2 style="margin-bottom:4px;">Set up your coding agent</h2>
  <p class="hint" style="margin:0 0 10px;">Paste one prompt into Claude Code, Cursor, Codex, Pi, OpenCode, or Hermes. The agent shows a link and a code, you approve it in your browser, and it saves its key and writes its own config. It uses ${UNLIMITED_PLAN.model} unless you name another model, so you need the Unlimited Plan or a balance. Needs a macOS or Linux shell.</p>
  <a class="btn ghost" href="${AGENT_SETUP_HREF}" data-agent-setup-link>Open SETUP.md</a>
</div>`;
}
