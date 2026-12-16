/**
 * Typed configuration, feature flags, and backend adapter hooks for
 * https://malibu.tech/unlimited/
 *
 * Track B backend PRs flip live billing, telemetry, MCP, and search endpoints
 * by updating this config or returning live flags from the coordinator without
 * changing page layout or component structure.
 */

export const UNLIMITED_FUNNEL_CONFIG = Object.freeze({
  brand: Object.freeze({
    name: 'Malibu',
    planName: 'Unlimited Plan',
    plansFamilyName: 'Malibu Plans',
    logoMarkWhite: '/logo-mark-white.png',
    canonicalUrl: 'https://malibu.tech/unlimited/',
  }),

  pricing: Object.freeze({
    trialUsd: 1,
    trialHours: 24,
    monthlyUsd: 25,
    annualUsd: 250,
    annualMonthsFree: 2,
    proMonthlyUsd: 99,
    proKimiMonthlyAllowanceUsd: 300,
    proKimiDailyCapUsd: 50,
    concurrentStreamsPerSeat: 2,
    baudwellStreamsPer25: 1,
    apiEquivalentPerSeatUsd: 300,
    codingTokensRange: '1.7B to 2.5B+',
    fairUseUnitsPerPeriod: 100_000_000,
    fairUseUnitsPerDay: 15_000_000,
    freeDailyTokens: 1_000_000,
    freeSearchPerDay: 50,
  }),

  models: Object.freeze({
    standardId: 'deepseek-v4.1-flash',
    standardName: 'DeepSeek V4.1 Flash',
    earlyAccessId: 'deepseek-v4.1-flash-1214',
    earlyAccessName: 'DeepSeek V4.1 Flash 1214',
    proPrimaryId: 'kimi-k3.1-pro',
    proPrimaryName: 'Kimi K3.1 Pro',
    proAdaptiveId: 'adaptive',
  }),

  features: Object.freeze({
    trialEnabled: true,
    annualEnabled: true,
    proTierEnabled: true,
    cryptoPayEnabled: true,
    wildcardAliasingEnabled: true,
    accountMcpEnabled: true,
    hostedSearchEnabled: true,
    liveSpeedEnabled: true,
  }),

  endpoints: Object.freeze({
    apiBase: 'https://api.malibu.tech',
    openaiBase: 'https://api.malibu.tech/v1',
    anthropicBase: 'https://api.malibu.tech',
    responsesBase: 'https://api.malibu.tech/v1',
    mcpAccount: 'https://api.malibu.tech/mcp/account',
    speedTelemetry: '/v1/speed',
    checkoutTrial: '/console/balance/?plan=unlimited&mode=trial',
    checkoutMonthly: '/console/balance/?plan=unlimited&billing=monthly',
    checkoutAnnual: '/console/balance/?plan=unlimited&billing=annual',
    checkoutPro: '/console/balance/?plan=unlimited-pro',
    checkoutCrypto: '/console/balance/?plan=unlimited&payment=crypto',
    cancelPlan: '/console/balance/?action=cancel-unlimited',
    setupGuide: '/SETUP.md',
    modelsCatalog: '/models/',
    plansPage: '/plans/',
    verifyPage: '/verify/',
  }),

  telemetryFallback: Object.freeze({
    medianTokPerSec: 108,
    p50TtftMs: 240,
    p95TtftMs: 520,
    windowHours: 24,
    live: false,
  }),
});

export const AGENT_TOOLS = Object.freeze([
  { id: 'claude-code', label: 'Claude Code', defaultProtocol: 'messages' },
  { id: 'opencode', label: 'OpenCode', defaultProtocol: 'chat' },
  { id: 'codex', label: 'Codex', defaultProtocol: 'responses' },
  { id: 'cline', label: 'Cline', defaultProtocol: 'chat' },
  { id: 'roo-code', label: 'Roo Code', defaultProtocol: 'chat' },
  { id: 'pi', label: 'Pi', defaultProtocol: 'chat' },
  { id: 'hermes', label: 'Hermes', defaultProtocol: 'chat' },
  { id: 'other', label: 'Other tools', defaultProtocol: 'chat' },
]);

export const PROTOCOLS = Object.freeze([
  { id: 'messages', label: '/v1/messages', desc: 'Anthropic Messages' },
  { id: 'chat', label: '/v1/chat/completions', desc: 'OpenAI Chat' },
  { id: 'responses', label: '/v1/responses', desc: 'OpenAI Responses' },
]);

/**
 * Resolve a checkout URL with optional attribution query parameters preserved.
 */
export function resolveCheckoutHref(mode = 'trial', opts = {}) {
  const map = {
    trial: UNLIMITED_FUNNEL_CONFIG.endpoints.checkoutTrial,
    monthly: UNLIMITED_FUNNEL_CONFIG.endpoints.checkoutMonthly,
    annual: UNLIMITED_FUNNEL_CONFIG.endpoints.checkoutAnnual,
    pro: UNLIMITED_FUNNEL_CONFIG.endpoints.checkoutPro,
    crypto: UNLIMITED_FUNNEL_CONFIG.endpoints.checkoutCrypto,
  };
  const base = map[mode] || map.trial;
  const params = [];
  if (opts.src) params.push(`src=${encodeURIComponent(String(opts.src).slice(0, 48))}`);
  if (opts.seats && Number(opts.seats) > 1) params.push(`seats=${encodeURIComponent(String(opts.seats))}`);
  if (!params.length) return base;
  return `${base}${base.includes('?') ? '&' : '?'}${params.join('&')}`;
}

/**
 * Fetch 24h speed telemetry from /v1/speed with a clean fallback when the
 * backend endpoint is not yet deployed.
 */
export async function fetchLiveSpeedTelemetry(fetchImpl = globalThis.fetch) {
  const fallback = { ...UNLIMITED_FUNNEL_CONFIG.telemetryFallback };
  if (!UNLIMITED_FUNNEL_CONFIG.features.liveSpeedEnabled || typeof fetchImpl !== 'function') {
    return fallback;
  }

  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), 3000) : null;

  try {
    const res = await fetchImpl(UNLIMITED_FUNNEL_CONFIG.endpoints.speedTelemetry, {
      headers: { Accept: 'application/json' },
      signal: controller ? controller.signal : undefined,
    });
    if (!res || !res.ok) return fallback;
    const data = await res.json();
    const median = Number(data?.median_tok_s ?? data?.medianTokPerSec);
    const p50 = Number(data?.p50_ttft_ms ?? data?.p50TtftMs);
    const p95 = Number(data?.p95_ttft_ms ?? data?.p95TtftMs);
    if (!Number.isFinite(median) || !Number.isFinite(p50) || !Number.isFinite(p95)) {
      return fallback;
    }
    return {
      medianTokPerSec: Math.round(median),
      p50TtftMs: Math.round(p50),
      p95TtftMs: Math.round(p95),
      windowHours: Number(data?.window_hours ?? 24) || 24,
      live: true,
    };
  } catch {
    return fallback;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Build a copy-safe agent setup prompt that keeps API keys in $MALIBU_API_KEY
 * or ~/.config/malibu/api_key and never writes raw secrets into git-tracked files.
 */
export function buildAgentSetupPrompt(toolId = 'claude-code', protocol = 'messages', planMode = 'standard') {
  const { endpoints, models } = UNLIMITED_FUNNEL_CONFIG;
  const isPro = planMode === 'pro';
  const mainModel = isPro ? models.proAdaptiveId : models.standardId;
  const fastModel = models.standardId;

  const protoBase = protocol === 'messages' ? endpoints.anthropicBase : endpoints.openaiBase;
  const protoPath =
    protocol === 'messages'
      ? '/v1/messages (Anthropic Messages API)'
      : protocol === 'responses'
        ? '/v1/responses (OpenAI Responses API)'
        : '/v1/chat/completions (OpenAI Chat Completions)';

  const securityRules = [
    'Read my API key from $MALIBU_API_KEY (or ~/.config/malibu/api_key with chmod 600). Never hardcode the key in git-tracked files.',
    'Keep my existing provider profiles intact and back up any config file before editing.',
    'Run one short verification request and print the model ID and HTTP status, never the key.',
  ];

  const baseDetails = [
    `Base URL: ${protoBase}`,
    `Protocol: ${protoPath}`,
    'API key env var: $MALIBU_API_KEY (stored in ~/.config/malibu/api_key)',
    `Primary model: ${mainModel}`,
    ...(isPro ? [`Subagent / fast model: ${fastModel}`] : []),
    `Account MCP (optional): ${endpoints.mcpAccount}`,
  ];

  const formatPrompt = (intro, details, steps) => {
    const allSteps = steps.concat(securityRules).map((step, i) => `${i + 1}. ${step}`);
    return [
      intro,
      '',
      'Details:',
      ...details.map((d) => `- ${d}`),
      '',
      'Steps:',
      ...allSteps,
    ].join('\n');
  };

  switch (toolId) {
    case 'claude-code':
      return formatPrompt(
        'Configure Claude Code to use Malibu Unlimited Plan.',
        [
          `ANTHROPIC_BASE_URL=${endpoints.anthropicBase}`,
          'ANTHROPIC_AUTH_TOKEN=$MALIBU_API_KEY',
          `ANTHROPIC_MODEL=${mainModel}`,
          ...(isPro
            ? [
                `ANTHROPIC_DEFAULT_OPUS_MODEL=${mainModel}`,
                `ANTHROPIC_DEFAULT_SONNET_MODEL=${fastModel}`,
                `ANTHROPIC_DEFAULT_HAIKU_MODEL=${fastModel}`,
                `CLAUDE_CODE_SUBAGENT_MODEL=${fastModel}`,
              ]
            : ['Wildcard aliasing (optional): enable on your Unlimited key in Console to route default Claude model names automatically.']),
          `Account MCP: claude mcp add --transport http malibu-account ${endpoints.mcpAccount}`,
        ],
        [
          'Export ANTHROPIC_BASE_URL, ANTHROPIC_AUTH_TOKEN (sourced from ~/.config/malibu/api_key), and ANTHROPIC_MODEL in my shell profile or ~/.claude/settings.json env block.',
          'Verify with: claude -p "Reply with the single word: ready".',
        ],
      );

    case 'opencode':
      return formatPrompt(
        'Configure OpenCode to use Malibu Unlimited Plan as a custom provider.',
        baseDetails,
        [
          'Add a "malibu" provider in opencode.json using @ai-sdk/openai-compatible with the Base URL above and apiKey set to {env:MALIBU_API_KEY}.',
          isPro
            ? `Register ${mainModel} as the default model and ${fastModel} as small_model and for subagents.`
            : `Set ${mainModel} as the default model.`,
        ],
      );

    case 'codex':
      return formatPrompt(
        'Configure Codex CLI with a dedicated "malibu" profile for Malibu Unlimited Plan.',
        [
          `Base URL: ${endpoints.responsesBase}`,
          'Wire API: responses (/v1/responses)',
          'Env key: MALIBU_API_KEY',
          `Model: ${mainModel}`,
          'Context window: 1000000',
        ],
        [
          `Create ~/.codex/malibu.config.toml with model_provider = "malibu", model = "${mainModel}", model_context_window = 1000000, and [model_providers.malibu] pointing to base_url = "${endpoints.responsesBase}", env_key = "MALIBU_API_KEY", wire_api = "responses".`,
          'Leave ~/.codex/config.toml untouched and test with: codex exec -p malibu "Reply with the single word: ready".',
        ],
      );

    case 'cline':
      return formatPrompt(
        'Configure Cline to use Malibu Unlimited Plan.',
        baseDetails,
        [
          'Open Cline Settings -> API Provider -> choose OpenAI Compatible (or Anthropic if using /v1/messages).',
          `Set Base URL to ${protoBase}, Model ID to ${mainModel}, and paste the key read from ~/.config/malibu/api_key.`,
        ],
      );

    case 'roo-code':
      return formatPrompt(
        'Configure Roo Code with a Malibu Unlimited Plan profile.',
        baseDetails,
        [
          'Add a new API Configuration Profile named "Malibu Unlimited" with Provider set to OpenAI Compatible.',
          `Enter Base URL ${protoBase}, Model ${mainModel}, and load the API key from ~/.config/malibu/api_key.`,
        ],
      );

    case 'pi':
      return formatPrompt(
        'Configure Pi coding agent to use Malibu Unlimited Plan.',
        baseDetails,
        [
          'Add a custom provider entry for Malibu in ~/.pi/agent/models.json with baseUrl set to the Base URL above and apiKey referencing MALIBU_API_KEY.',
          `Select ${mainModel} as the active model and verify with a short prompt.`,
        ],
      );

    case 'hermes':
      return formatPrompt(
        'Configure Hermes Agent to use Malibu Unlimited Plan.',
        [
          ...baseDetails,
          'Official plugin: hermes plugins install malibu',
        ],
        [
          'Install or enable the Malibu provider plugin (hermes plugins install malibu) and export MALIBU_API_KEY from ~/.config/malibu/api_key.',
          `Run with: hermes --provider malibu --model ${mainModel}.`,
        ],
      );

    default:
      return formatPrompt(
        'Configure my coding agent to use Malibu Unlimited Plan.',
        [
          ...baseDetails,
          `Anthropic base URL: ${endpoints.anthropicBase}`,
          `OpenAI / Responses base URL: ${endpoints.openaiBase}`,
        ],
        [
          'Detect which coding tool or IDE extension is active in this workspace and configure it using its documented custom provider format.',
          'If settings live in a GUI dialog, print the exact Base URL, model ID, and env var name to enter.',
        ],
      );
  }
}
