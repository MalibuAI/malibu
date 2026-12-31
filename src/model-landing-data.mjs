// Model landing pages (/uncensored-deepseek/, /uncensored-glm/, ...).
// Copy only: every price, context window and capability on these pages comes
// from the live catalog at build time (scripts/build-model-landing.mjs), so no
// token rate may be written here. Keep FAQ answers free of dollar amounts.

import { FREE_DAILY_TOKENS, MEMBER_TIER_WINDOW_DAYS } from './plans-data.mjs';

export const MODEL_LANDING_UPDATED = '2026-12-31';

const FREE_TOKENS = FREE_DAILY_TOKENS.toLocaleString('en-US');

export const MODEL_LANDING_PAGES = Object.freeze([
  Object.freeze({
    slug: 'uncensored-deepseek',
    aliases: Object.freeze(['abliterated-deepseek']),
    family: 'DeepSeek',
    title: 'Uncensored DeepSeek V4.1 Flash 1214 API (2027 Guide)',
    breadcrumb: 'Uncensored DeepSeek',
    description: 'DeepSeek V4.1 Flash 1214 Uncensored API for 2027 over an OpenAI and Anthropic compatible endpoint: standard, Fast and TEE routes, live per-1M rates, signed Ed25519 receipts and copy-paste code.',
    lede: 'DeepSeek V4.1 Flash 1214 with its refusals removed, served over one OpenAI and Anthropic compatible key. Pick deepseek-v4.1-flash-1214-uncensored for daily cost, Fast for throughput, or TEE when prompts must stay inside an Intel TDX enclave.',
    primaryModel: 'deepseek-v4.1-flash-1214-uncensored',
    models: Object.freeze([
      'deepseek-v4.1-flash-1214-uncensored',
      'deepseek-v4.1-flash-1214-uncensored-fast',
      'deepseek-v4.1-flash-1214-uncensored-tee',
      'deepseek-v4.1-flash-uncensored',
    ]),
    variantNotes: Object.freeze({
      'deepseek-v4.1-flash-1214-uncensored': 'Standard route. Covered by Member Tiers.',
      'deepseek-v4.1-flash-1214-uncensored-fast': 'Same checkpoint on a faster route, billed at its own rate.',
      'deepseek-v4.1-flash-1214-uncensored-tee': 'Hardware TEE route. Needs an RFC 9458 EHBP client, such as npx @malibu-ai/sdk proxy.',
      'deepseek-v4.1-flash-uncensored': 'Earlier V4.1 Flash checkpoint, kept for existing integrations.',
    }),
    // Outside price list shown in the calculator next to Malibu's rates
    // (src/pricing-benchmarks.mjs). The official API sells only the stock model.
    referenceBenchmarks: Object.freeze([
      Object.freeze({ id: 'deepseek-v4.1-flash', note: 'stock model; the official API has no uncensored variant' }),
    ]),
    showTeeSnippet: true,
    related: Object.freeze([
      Object.freeze({ href: '/uncensored/deepseek-v41-uncensored-vs-glm-53-uncensored/', title: 'DeepSeek V4.1 vs. GLM 5.3 Uncensored' }),
      Object.freeze({ href: '/uncensored/private-tee-uncensored-ai/', title: 'Private TEE uncensored AI' }),
      Object.freeze({ href: '/uncensored/uncensored-coding-models-claude-code-cursor-opencode/', title: 'Uncensored models in Claude Code, Cursor and OpenCode' }),
    ]),
    faq: Object.freeze([
      Object.freeze({
        q: 'Which DeepSeek model ID should I use?',
        a: 'Use deepseek-v4.1-flash-1214-uncensored for most work: it is the standard route and Member Tiers discount it. Use the -fast ID when throughput matters more than price, and the -tee ID when prompts must be processed inside a hardware enclave.',
      }),
      Object.freeze({
        q: 'How do I call the TEE variant?',
        a: 'TEE models need client-sealed RFC 9458 EHBP encryption, so plain HTTPS requests return 400 ehbp_required. Run npx @malibu-ai/sdk proxy and point your client at http://127.0.0.1:8473/v1, or use @malibu-ai/sdk directly. The proxy checks the Intel TDX quote before it sends anything.',
      }),
      Object.freeze({
        q: 'How can I check that Malibu serves the model it lists?',
        a: 'Each route is probed and the result is signed with Ed25519. The badge on this page checks that signature in your browser, and malibu.tech/verify shows the full receipts, including TEE attestation for -tee routes.',
      }),
      Object.freeze({
        q: 'Does the Unlimited Plan cover the uncensored model?',
        a: 'No. The Unlimited Plan covers stock DeepSeek V4.1 Flash 1214. Uncensored, -fast and -tee requests on the same key bill at their own pay-as-you-go rates.',
      }),
    ]),
  }),
  Object.freeze({
    slug: 'uncensored-glm',
    aliases: Object.freeze([]),
    family: 'GLM',
    title: 'Uncensored GLM 5.3, 5.3 Flash & 5.4 API (2027)',
    breadcrumb: 'Uncensored GLM',
    description: 'Uncensored GLM 5.3 Flash, GLM 5.3 and GLM 5.4 API over one OpenAI and Anthropic compatible key, with live per-1M prices, free daily tokens on GLM 5.3 Flash and signed Ed25519 verification receipts.',
    lede: 'Three uncensored GLM models on one key: GLM 5.3 Flash Uncensored on Malibu\'s Apple Silicon pool (with a free daily token allowance), plus GLM 5.3 Uncensored and GLM 5.4 Uncensored for coding and harder reasoning.',
    primaryModel: 'glm-5.3-flash-uncensored',
    models: Object.freeze([
      'glm-5.3-flash-uncensored',
      'glm-5.3-uncensored',
      'glm-5.4-uncensored',
    ]),
    variantNotes: Object.freeze({
      'glm-5.3-flash-uncensored': 'Abliterated GLM 5.3 Flash weights on the Apple Silicon pool.',
      'glm-5.3-uncensored': 'Full GLM 5.3. Covered by Member Tiers.',
      'glm-5.4-uncensored': 'Newest GLM generation.',
    }),
    referenceBenchmarks: Object.freeze([]),
    showTeeSnippet: false,
    related: Object.freeze([
      Object.freeze({ href: '/uncensored/deepseek-v41-uncensored-vs-glm-53-uncensored/', title: 'DeepSeek V4.1 vs. GLM 5.3 Uncensored' }),
      Object.freeze({ href: '/uncensored/free-uncensored-ai-api/', title: 'Free uncensored AI API' }),
      Object.freeze({ href: '/uncensored/sillytavern-janitor-ai-uncensored-models/', title: 'SillyTavern and Janitor AI setup' }),
    ]),
    faq: Object.freeze([
      Object.freeze({
        q: 'Which GLM model is free to try?',
        a: `GLM 5.3 Flash Uncensored. Signed-in accounts get ${FREE_TOKENS} free tokens per UTC day on Apple Silicon pool models, with no card required. GLM 5.3 and GLM 5.4 Uncensored bill from prepaid credits.`,
      }),
      Object.freeze({
        q: 'Where do the GLM 5.3 Flash Uncensored weights come from?',
        a: 'They are abliterated GLM 5.3 Flash weights published by dealignai and converted to MLX by Solstice-AI. The base model is zai-org/GLM-5.3-Flash under the MIT license. The model page lists the exact revision.',
      }),
      Object.freeze({
        q: 'Do the GLM models support tool calls?',
        a: 'Yes. All three accept OpenAI-style tools definitions and return tool calls, so they work in coding agents and function-calling apps. The table on this page shows each model\'s context window and reasoning support.',
      }),
      Object.freeze({
        q: 'Which GLM model gets a Member Tier discount?',
        a: `GLM 5.3 Uncensored. Deposits made in the last ${MEMBER_TIER_WINDOW_DAYS} days set your tier and its discount; the calculator shows the price at each tier.`,
      }),
    ]),
  }),
  Object.freeze({
    slug: 'uncensored-kimi',
    aliases: Object.freeze([]),
    family: 'Kimi',
    title: 'Uncensored Kimi K3.1 Pro API',
    breadcrumb: 'Uncensored Kimi',
    description: 'Kimi K3.1 Pro Uncensored over an OpenAI and Anthropic compatible API, with live per-1M prices, a token-mix calculator, signed verification receipts and copy-paste code.',
    lede: 'Kimi K3.1 Pro with its refusals removed, for long-context synthesis and agent work. One OpenAI and Anthropic compatible key, billed from credits that never expire.',
    primaryModel: 'kimi-k3.1-pro-uncensored',
    models: Object.freeze(['kimi-k3.1-pro-uncensored']),
    variantNotes: Object.freeze({
      'kimi-k3.1-pro-uncensored': 'Uncensored Kimi K3.1 Pro.',
    }),
    referenceBenchmarks: Object.freeze([]),
    showTeeSnippet: false,
    related: Object.freeze([
      Object.freeze({ href: '/uncensored/abliterated-vs-uncensored/', title: 'Abliterated vs. uncensored models' }),
      Object.freeze({ href: '/uncensored/what-is-uncensored-ai/', title: 'What is uncensored AI?' }),
      Object.freeze({ href: '/uncensored/uncensored-coding-models-claude-code-cursor-opencode/', title: 'Uncensored models in coding agents' }),
    ]),
    faq: Object.freeze([
      Object.freeze({
        q: 'What is the model ID for Kimi K3.1 Pro Uncensored?',
        a: 'kimi-k3.1-pro-uncensored. Send it as the model field to https://api.malibu.tech/v1/chat/completions, or to /v1/messages for Anthropic-style clients.',
      }),
      Object.freeze({
        q: 'Can I use Kimi K3.1 Pro Uncensored in a coding agent?',
        a: 'Yes. It accepts OpenAI-style tools definitions, so Claude Code, Cline, OpenCode and Cursor can use it with a Malibu key. The table on this page lists its context window and the capabilities the live catalog reports.',
      }),
      Object.freeze({
        q: 'How do I pay for it?',
        a: 'Deposit credits by card, Base USDC or Tron USDT. Credits never expire and work across every Malibu model.',
      }),
    ]),
  }),
  Object.freeze({
    slug: 'uncensored-qwen',
    aliases: Object.freeze([]),
    family: 'Qwen',
    title: 'Uncensored Qwen 4 35B A3B API',
    breadcrumb: 'Uncensored Qwen',
    description: 'Qwen 4 35B A3B Uncensored over an OpenAI and Anthropic compatible API, with live per-1M prices, Member Tier discounts, signed verification receipts and copy-paste code.',
    lede: 'Qwen 4 35B A3B with its refusals removed. A mixture-of-experts model with about 3B active parameters per token, so input stays cheap on long prompts.',
    primaryModel: 'qwen-4-35b-uncensored',
    models: Object.freeze(['qwen-4-35b-uncensored']),
    variantNotes: Object.freeze({
      'qwen-4-35b-uncensored': 'Uncensored Qwen 4 35B A3B. Covered by Member Tiers. Also accepted as qwen-4-35b-a3b-uncensored.',
    }),
    referenceBenchmarks: Object.freeze([]),
    showTeeSnippet: false,
    related: Object.freeze([
      Object.freeze({ href: '/uncensored/qwen-4-35b-uncensored-vs-deepseek-v41-uncensored/', title: 'Qwen 4 35B vs. DeepSeek V4.1 Uncensored' }),
      Object.freeze({ href: '/uncensored/abliterated-vs-uncensored/', title: 'Abliterated vs. uncensored models' }),
      Object.freeze({ href: '/uncensored/free-uncensored-ai-api/', title: 'Free uncensored AI API' }),
    ]),
    faq: Object.freeze([
      Object.freeze({
        q: 'Which model ID should I send?',
        a: 'qwen-4-35b-uncensored. The longer form qwen-4-35b-a3b-uncensored is accepted too and bills the same.',
      }),
      Object.freeze({
        q: 'Is Qwen 4 35B Uncensored discounted for members?',
        a: 'Yes. It is one of the models Member Tiers cover; the calculator shows the price at each tier.',
      }),
      Object.freeze({
        q: 'Can I use it in coding agents?',
        a: 'Yes. It supports tool calls, and the same key works with OpenAI-compatible clients at https://api.malibu.tech/v1 and Anthropic-compatible clients at https://api.malibu.tech.',
      }),
    ]),
  }),
]);

export function modelLandingHref(slug) {
  return `/${slug}/`;
}
