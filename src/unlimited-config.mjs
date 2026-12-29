/**
 * Typed configuration, feature flags, and backend adapter hooks for
 * https://malibu.tech/unlimited/
 *
 * Track B backend PRs flip live billing, telemetry, MCP, and search endpoints
 * by updating this config or returning live flags from the coordinator without
 * changing page layout or component structure.
 */

import { codexMalibuCommand } from './codex-command.mjs';
import {
  FREE_DAILY_TOKENS,
  UNLIMITED_PLAN,
  UNLIMITED_SEAT_PRICE_USD,
  UNLIMITED_MODEL_1214_LIVE,
  UNLIMITED_MODEL_CHOICES,
  unlimitedPlanModel,
} from './plans-data.mjs';
import {
  extractAttributionParams,
  normalizeAttributionCode,
  normalizeReferralSlug,
} from './referral-attribution.mjs';

export const UNLIMITED_FUNNEL_CONFIG = Object.freeze({
  brand: Object.freeze({
    name: 'Malibu',
    planName: 'Unlimited Plan',
    plansFamilyName: 'Member Tiers',
    logoMarkWhite: '/logo-mark-white.png',
    canonicalUrl: 'https://malibu.tech/unlimited/',
  }),

  pricing: Object.freeze({
    trialUsd: 1,
    trialHours: 24,
    monthlyUsd: UNLIMITED_SEAT_PRICE_USD,
    annualUsd: UNLIMITED_SEAT_PRICE_USD * 10,
    annualMonthsFree: 2,
    maxSeats: UNLIMITED_PLAN.maxSeats,
    proMonthlyUsd: 99,
    proKimiMonthlyAllowanceUsd: 300,
    proKimiDailyCapUsd: 50,
    concurrentStreamsPerSeat: UNLIMITED_PLAN.maxConcurrentSlots,
    otherProviderStreamsPer25: 1,
    apiEquivalentPerSeatUsd: 300,
    fairUseUnitsPerPeriod: UNLIMITED_PLAN.fairUseUnitsPerPeriod,
    fairUseUnitsPerDay: UNLIMITED_PLAN.fairUseUnitsPerDay,
    slowLaneStartUnitsPerHour: UNLIMITED_PLAN.slowLaneStartUnitsPerHour,
    slowLaneFloorUnitsPerHour: UNLIMITED_PLAN.slowLaneFloorUnitsPerHour,
    freeDailyTokens: FREE_DAILY_TOKENS,
    freeSearchPerDay: 50,
  }),

  models: Object.freeze({
    // The model Unlimited covers once model1214Live is on.
    standardId: UNLIMITED_MODEL_CHOICES.live1214.id,
    standardName: UNLIMITED_MODEL_CHOICES.live1214.name,
    // The model Unlimited covers while model1214Live is off.
    currentId: UNLIMITED_MODEL_CHOICES.current.id,
    currentName: UNLIMITED_MODEL_CHOICES.current.name,
    proPrimaryId: 'kimi-k3.1-pro',
    proPrimaryName: 'Kimi K3.1 Pro',
    proAdaptiveId: 'adaptive',
  }),

  // Flags must match what is deployed in production. Each one stays false
  // until the backend it depends on is live, so the page and Console never
  // offer a flow the API cannot complete.
  features: Object.freeze({
    // Wave 1. Card subscriptions: POST /v1/plans/unlimited/checkout (monthly),
    // /cancel, /seats, /portal and the extended GET /v1/plans/me. Off: Console
    // keeps today's 30-day balance activation as the only way to buy.
    cardSubscriptionEnabled: true,
    // Wave 1. $1 24h trial checkout (needs cardSubscriptionEnabled).
    trialEnabled: true,
    // Wave 1. Annual checkout (needs cardSubscriptionEnabled).
    annualEnabled: true,
    // Live today: 30-day activation paid from Base USDC / Tron USDT balance.
    cryptoPayEnabled: true,
    // Wave 1. Public GET /v1/speed telemetry.
    liveSpeedEnabled: false,
    // Wave 1. Unlimited covers DeepSeek V4.1 Flash 1214. Set in
    // plans-data.mjs (UNLIMITED_MODEL_1214_LIVE) so the plan model, excluded
    // variants and overage rates switch with it. Off: the page and Console
    // name the model sold today, and nothing says "live".
    model1214Live: UNLIMITED_MODEL_1214_LIVE,
    // Image input on the Unlimited model (screenshots, diagrams). On: the
    // page and Console say so. Turn off to hide that copy again (the page
    // script sets hidden on every [data-feature] node whose flag is off).
    imageInputEnabled: true,
    // Wave 2.
    proTierEnabled: false,
    wildcardAliasingEnabled: false,
    accountMcpEnabled: false,
    hostedSearchEnabled: false,
  }),

  endpoints: Object.freeze({
    apiBase: 'https://api.malibu.tech',
    openaiBase: 'https://api.malibu.tech/v1',
    anthropicBase: 'https://api.malibu.tech',
    responsesBase: 'https://api.malibu.tech/v1',
    mcpAccount: 'https://api.malibu.tech/mcp/account',
    // Through the site's /api/mp/* proxy to the API (vercel.json on main;
    // the Console uses the same proxy), so it is same-origin under the CSP.
    speedTelemetry: '/api/mp/v1/speed',
    // go=checkout: the Console opens Stripe Checkout as soon as the account
    // is known (after sign-in when needed), with no extra click.
    checkoutTrial: '/console/balance/?plan=unlimited&mode=trial&go=checkout',
    checkoutMonthly: '/console/balance/?plan=unlimited&billing=monthly&go=checkout',
    // No go=checkout: the buyer picks how to pay in Console first.
    checkoutChoose: '/console/balance/?plan=unlimited&billing=monthly',
    checkoutAnnual: '/console/balance/?plan=unlimited&billing=annual&go=checkout',
    checkoutPro: '/console/balance/?plan=unlimited-pro',
    checkoutCrypto: '/console/balance/?plan=unlimited&payment=crypto',
    checkoutBalance: '/console/balance/?plan=unlimited',
    cancelPlan: '/console/balance/?action=cancel-unlimited',
    apiCheckout: '/v1/plans/unlimited/checkout',
    apiCancel: '/v1/plans/unlimited/cancel',
    apiResume: '/v1/plans/unlimited/resume',
    apiSeats: '/v1/plans/unlimited/seats',
    apiPortal: '/v1/plans/unlimited/portal',
    apiPlanStatus: '/v1/plans/me',
    setupGuide: '/SETUP.md',
    modelsCatalog: '/models/',
    plansPage: '/plans/',
    verifyPage: '/verify/',
  }),

  // Reference figures shown until liveSpeedEnabled. Measured 2026-12-17 (UTC)
  // against https://api.malibu.tech/v1/chat/completions, model
  // deepseek-v4.1-flash-1214: 40 sequential streamed requests, max_tokens 400,
  // 40/40 OK. TTFT is when the first streamed chunk reached the client; tok/s
  // counts tokens after the first chunk over first-to-last chunk time.
  telemetryFallback: Object.freeze({
    medianTokPerSec: 241,
    p50TtftMs: 2284,
    p95TtftMs: 3551,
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

const FEATURE_KEYS = Object.freeze(Object.keys(UNLIMITED_FUNNEL_CONFIG.features));

/**
 * True on hosts where QA may turn flags on with ?unl_flags=a,b (Vercel
 * previews and local dev). Production hosts always use the shipped flags.
 */
export function isFeaturePreviewHost(hostname = '') {
  const host = String(hostname || '').trim().toLowerCase();
  return host === 'localhost'
    || host === '127.0.0.1'
    || host === '[::1]'
    || host.endsWith('.localhost')
    || host.endsWith('.vercel.app');
}

/**
 * Effective feature flags. Dependent flags are forced off when the flow they
 * need is off: trial and annual checkout both need card subscriptions.
 */
export function resolveUnlimitedFeatures({ hostname = '', search = '' } = {}) {
  const out = { ...UNLIMITED_FUNNEL_CONFIG.features };
  if (isFeaturePreviewHost(hostname)) {
    let requested = '';
    try {
      requested = new URLSearchParams(search || '').get('unl_flags') || '';
    } catch {
      requested = '';
    }
    for (const raw of requested.split(',')) {
      const key = raw.trim();
      if (FEATURE_KEYS.includes(key)) out[key] = true;
    }
  }
  if (!out.cardSubscriptionEnabled) {
    out.trialEnabled = false;
    out.annualEnabled = false;
  }
  return Object.freeze(out);
}

/** The model Unlimited covers under these flags: { id, name, href, payg }. */
export function unlimitedStandardModel(features = currentUnlimitedFeatures()) {
  const { id, name, payg } = unlimitedPlanModel(Boolean(features?.model1214Live));
  return Object.freeze({ id, name, href: `/models/${id}/`, payg });
}

/** Overage text for the fair-use FAQ, e.g. "$0.042 / $0.175 per 1M". */
export function unlimitedOverageRateText(features = currentUnlimitedFeatures()) {
  const { payg } = unlimitedStandardModel(features);
  return `$${payg.in.toFixed(3)} / $${payg.out.toFixed(3)} per 1M`;
}

/** Flags for the current page (browser) or the shipped flags (Node). */
export function currentUnlimitedFeatures() {
  try {
    if (typeof window !== 'undefined' && window.location) {
      return resolveUnlimitedFeatures({ hostname: window.location.hostname, search: window.location.search });
    }
  } catch {
    /* fall through */
  }
  return resolveUnlimitedFeatures();
}

/**
 * The checkout mode a CTA should really link to under the given flags: a
 * trial or annual CTA falls back to monthly, and monthly falls back to the
 * 30-day balance activation until card subscriptions are live.
 */
export function effectiveCheckoutMode(mode = 'trial', features = UNLIMITED_FUNNEL_CONFIG.features) {
  const f = features || {};
  // The 30-day balance activation is always available; resolving it again
  // must not turn it into a card checkout.
  if (mode === 'balance') return 'balance';
  if (mode === 'pro') return f.proTierEnabled ? 'pro' : 'balance';
  if (mode === 'crypto') return f.cryptoPayEnabled ? 'crypto' : 'balance';
  if (!f.cardSubscriptionEnabled) return 'balance';
  if (mode === 'trial' && !f.trialEnabled) return 'monthly';
  if (mode === 'annual' && !f.annualEnabled) return 'monthly';
  return ['trial', 'monthly', 'annual', 'choose'].includes(mode) ? mode : 'monthly';
}

/**
 * Resolve a checkout URL with optional attribution query parameters preserved.
 * Pass opts.features to apply flag fallbacks (see effectiveCheckoutMode).
 */
export function resolveCheckoutHref(mode = 'trial', opts = {}) {
  const map = {
    trial: UNLIMITED_FUNNEL_CONFIG.endpoints.checkoutTrial,
    monthly: UNLIMITED_FUNNEL_CONFIG.endpoints.checkoutMonthly,
    choose: UNLIMITED_FUNNEL_CONFIG.endpoints.checkoutChoose,
    annual: UNLIMITED_FUNNEL_CONFIG.endpoints.checkoutAnnual,
    pro: UNLIMITED_FUNNEL_CONFIG.endpoints.checkoutPro,
    crypto: UNLIMITED_FUNNEL_CONFIG.endpoints.checkoutCrypto,
    balance: UNLIMITED_FUNNEL_CONFIG.endpoints.checkoutBalance,
  };
  const resolved = opts.features ? effectiveCheckoutMode(mode, opts.features) : mode;
  const base = map[resolved] || map.trial;
  const params = [];
  const src = String(opts.src || '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 48);
  if (src) params.push(`src=${encodeURIComponent(src)}`);
  const seats = Math.floor(Number(opts.seats));
  if (Number.isFinite(seats) && seats > 1) params.push(`seats=${encodeURIComponent(String(seats))}`);
  const fromSearch = opts.search ? extractAttributionParams(opts.search) : { ref: '', partner: '', promo: '' };
  const ref = normalizeReferralSlug(opts.ref ?? '') || fromSearch.ref;
  const partner = normalizeAttributionCode(opts.partner ?? '') || fromSearch.partner;
  const promo = normalizeAttributionCode(opts.promo ?? '') || fromSearch.promo;
  if (ref) params.push(`ref=${encodeURIComponent(ref)}`);
  if (partner) params.push(`partner=${encodeURIComponent(partner)}`);
  if (promo) params.push(`promo=${encodeURIComponent(promo)}`);
  if (!params.length) return base;
  return `${base}${base.includes('?') ? '&' : '?'}${params.join('&')}`;
}

/**
 * Fetch 24h speed telemetry from /v1/speed with a clean fallback when the
 * backend endpoint is not yet deployed.
 */
export async function fetchLiveSpeedTelemetry(fetchImpl = globalThis.fetch, features = currentUnlimitedFeatures()) {
  const fallback = { ...UNLIMITED_FUNNEL_CONFIG.telemetryFallback };
  if (!features?.liveSpeedEnabled || typeof fetchImpl !== 'function') {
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
export function buildAgentSetupPrompt(toolId = 'claude-code', protocol = 'messages', planMode = 'standard', features = currentUnlimitedFeatures()) {
  const { endpoints, models } = UNLIMITED_FUNNEL_CONFIG;
  const mcpOn = Boolean(features?.accountMcpEnabled);
  const aliasOn = Boolean(features?.wildcardAliasingEnabled);
  const isPro = planMode === 'pro';
  const standardId = unlimitedStandardModel(features).id;
  const mainModel = isPro ? models.proAdaptiveId : standardId;
  const fastModel = standardId;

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
    ...(mcpOn ? [`Account MCP (optional): ${endpoints.mcpAccount}`] : []),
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
            : [
                `ANTHROPIC_DEFAULT_OPUS_MODEL=${mainModel}`,
                `ANTHROPIC_DEFAULT_SONNET_MODEL=${mainModel}`,
                `ANTHROPIC_DEFAULT_HAIKU_MODEL=${mainModel}`,
                `CLAUDE_CODE_SUBAGENT_MODEL=${mainModel}`,
                ...(aliasOn ? ['Wildcard aliasing (optional): enable on your Unlimited key in Console to route default Claude model names automatically.'] : []),
              ]),
          ...(mcpOn ? [`Account MCP: claude mcp add --transport http malibu-account ${endpoints.mcpAccount}`] : []),
        ],
        [
          'Export ANTHROPIC_BASE_URL, ANTHROPIC_AUTH_TOKEN (sourced from ~/.config/malibu/api_key), ANTHROPIC_MODEL, the ANTHROPIC_DEFAULT_*_MODEL variables and CLAUDE_CODE_SUBAGENT_MODEL in my shell profile or ~/.claude/settings.json env block, so background calls and subagents also use the plan model instead of billing pay-as-you-go.',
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
        'Add a separate codex-malibu command for Malibu Unlimited Plan. Leave my normal codex command alone.',
        [
          `Base URL: ${endpoints.responsesBase}`,
          'Wire API: responses (/v1/responses)',
          'Env key: MALIBU_API_KEY',
          `Model: ${mainModel}`,
        ],
        [
          'If ~/.config/malibu/api_key is missing or empty, stop and ask me to save my key there with chmod 600. Never print the key.',
          'If my shell startup file does not load MALIBU_API_KEY yet, add: export MALIBU_API_KEY="${MALIBU_API_KEY:-$(cat ~/.config/malibu/api_key 2>/dev/null)}"',
          `Add this alias to the same file, on one line: alias codex-malibu='${codexMalibuCommand(mainModel)}'. If codex-malibu is already defined, show me the old line with any key hidden and ask before you replace it.`,
          'Leave ~/.codex/config.toml untouched, and do not use OPENAI_BASE_URL, because Codex can ignore it.',
          'Test with the full command from the alias, followed by: exec --skip-git-repo-check "Reply with the single word: ready". Load MALIBU_API_KEY from the key file for that one command.',
          'Check that the test output says "provider: malibu". If it names another provider, tell me that a default profile in ~/.codex/config.toml overrides it. If the test worked, tell me to open a new terminal and run codex-malibu.',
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
