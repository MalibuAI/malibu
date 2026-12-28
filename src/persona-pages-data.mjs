// Phase 2 persona landing pages (/coding-agents/, /students/, /founders/,
// /api-developers/).
// Copy and config only: every Malibu token rate, context window, capability,
// and route comes from the live catalog at build time in
// scripts/build-persona-pages.mjs. Every plan figure derives from
// src/plans-data.mjs and src/unlimited-config.mjs.

import {
  FREE_DAILY_TOKENS,
  MEMBER_COVERED_MODELS,
  MEMBER_TIERS,
  MEMBER_TIER_WINDOW_DAYS,
  UNLIMITED_PLAN,
} from './plans-data.mjs';
import { UNLIMITED_FUNNEL_CONFIG } from './unlimited-config.mjs';
import { CLUSTER_UPDATED, CLUSTER_VERIFIED_LABEL } from './comparison-cluster-data.mjs';

export const PERSONA_UPDATED = CLUSTER_UPDATED;
export const PERSONA_VERIFIED_LABEL = `Updated ${CLUSTER_VERIFIED_LABEL.replace(/^Checked\s+/i, '')}`;

const U_PRICE = UNLIMITED_PLAN.priceUsd;
const U_STREAMS = UNLIMITED_PLAN.maxConcurrentSlots;
const U_SEATS = UNLIMITED_PLAN.maxSeats;
const U_TOTAL_STREAMS = U_STREAMS * U_SEATS;
const U_MODEL = UNLIMITED_PLAN.modelName;
const U_MODEL_ID = UNLIMITED_PLAN.model;
const U_DAILY_UNITS = `${UNLIMITED_PLAN.fairUseUnitsPerDay / 1_000_000}M`;
const U_ANNUAL = UNLIMITED_FUNNEL_CONFIG.pricing.annualUsd;
const U_TRIAL = UNLIMITED_FUNNEL_CONFIG.pricing.trialUsd;
const U_TRIAL_HRS = UNLIMITED_FUNNEL_CONFIG.pricing.trialHours;
const FREE_TOKENS = FREE_DAILY_TOKENS.toLocaleString('en-US');
const FREE_SHORT = `${FREE_DAILY_TOKENS / 1_000_000}M`;
const COVERED_COUNT = MEMBER_COVERED_MODELS.length;
const MIN_DISC = MEMBER_TIERS[0].discountLabel;
const MAX_DISC = MEMBER_TIERS[MEMBER_TIERS.length - 1].discountLabel;
const STARTER_USD = MEMBER_TIERS[0].priceUsd;
const MAX_USD = MEMBER_TIERS[MEMBER_TIERS.length - 1].priceUsd;
const TIER_RANGE = `${MIN_DISC} to ${MAX_DISC} off ${COVERED_COUNT} covered models`;

const COVERED_SLUGS = new Set(MEMBER_COVERED_MODELS.map((m) => m.slug));

function buildVariantNote(modelId, description = '') {
  const parts = [];
  if (description) parts.push(description);
  if (modelId === U_MODEL_ID) parts.push(`Included in the $${U_PRICE}/mo Unlimited Plan.`);
  if (COVERED_SLUGS.has(modelId)) parts.push('Covered by Member Tiers.');
  return parts.join(' ');
}
export function personaPageHref(slug) {
  return `/${slug}/`;
}

export const PERSONA_LINKS = Object.freeze([
  Object.freeze({ slug: 'coding-agents', href: '/coding-agents/', title: 'Coding agents' }),
  Object.freeze({ slug: 'students', href: '/students/', title: 'Students' }),
  Object.freeze({ slug: 'founders', href: '/founders/', title: 'Founders' }),
  Object.freeze({ slug: 'api-developers', href: '/api-developers/', title: 'API developers' }),
]);

export const PERSONA_PAGES = Object.freeze([
  Object.freeze({
    slug: 'coding-agents',
    breadcrumb: 'Coding Agents',
    title: 'One API Key for Every Coding Agent',
    metaTitle: 'Malibu for Coding Agents: Claude Code, Codex CLI, OpenCode & Cline',
    description: `Connect Claude Code, Codex CLI, OpenCode, Cline, Cursor, and Hermes to one key. Compare Malibu Unlimited ($${U_PRICE}/seat/mo, ${U_STREAMS} streams on ${U_MODEL}) against Member Tiers and live PAYG rates.`,
    pills: Object.freeze([PERSONA_VERIFIED_LABEL, 'OpenAI + Anthropic + Responses', 'Live catalog rates']),
    lede: `Run Claude Code, Codex CLI, OpenCode, Cline, Cursor, and Hermes on one Malibu key. Route high-volume loops through ${U_MODEL} on the Unlimited Plan ($${U_PRICE}/seat/mo, ${U_STREAMS} concurrent streams), or call Claude, GPT, GLM, Kimi, Qwen, and uncensored routes from non-expiring credits.`,
    ctaPrimary: Object.freeze({ href: '/console/keys/', label: 'Get API key' }),
    ctaSecondary: Object.freeze({ href: '/deepseek-coding-plan/', label: 'Compare coding plans' }),
    heroNote: `One mp_* key works across /v1/chat/completions, /v1/responses, and /v1/messages. Start free with ${FREE_TOKENS} daily tokens on Apple Silicon pool models, no card required.`,
    modelIds: Object.freeze([
      'deepseek-v4.1-flash-1214',
      'deepseek-v4.1-flash',
      'glm-5.3',
      'claude-sonnet-5.5',
      'gpt-6.2-astra',
      'deepseek-v4.1-flash-1214-uncensored-tee',
    ]),
    variantNotes: Object.freeze({
      'deepseek-v4.1-flash-1214': buildVariantNote('deepseek-v4.1-flash-1214', 'Primary high-volume coding route.'),
      'deepseek-v4.1-flash': buildVariantNote('deepseek-v4.1-flash', 'Low-cost coding route with cached prompt pricing.'),
      'glm-5.3': buildVariantNote('glm-5.3', 'Multi-turn coding and tool-calling route.'),
      'claude-sonnet-5.5': buildVariantNote('claude-sonnet-5.5', 'Frontier reasoning and architecture calls on pay-as-you-go credits.'),
      'gpt-6.2-astra': buildVariantNote('gpt-6.2-astra', 'Frontier coding and planning route.'),
      'deepseek-v4.1-flash-1214-uncensored-tee': buildVariantNote('deepseek-v4.1-flash-1214-uncensored-tee', 'Intel TDX enclave route. Needs RFC 9458 EHBP via npx @malibu-ai/sdk proxy.'),
    }),
    referenceBenchmarks: Object.freeze([
      Object.freeze({ id: 'deepseek-v4.1-flash', note: 'DeepSeek API peak uncached rate (off-peak is half price)' }),
    ]),
    mixHeading: 'Compare Unlimited against PAYG on your coding loop',
    mixIntro: `Set your monthly uncached input, cached input, and output tokens. Malibu prices come from the live rate card at build time. Above $${U_PRICE}/mo on ${U_MODEL}, the Unlimited Plan keeps spend flat.`,
    proof: Object.freeze([
      Object.freeze({ metric: `$${U_PRICE} / seat / mo`, desc: `${U_STREAMS} concurrent streams on ${U_MODEL}, up to ${U_TOTAL_STREAMS} streams with ${U_SEATS} seats.` }),
      Object.freeze({ metric: '3 wire protocols', desc: '/v1/chat/completions, /v1/responses, and /v1/messages from one mp_* key.' }),
      Object.freeze({ metric: `${MIN_DISC} to ${MAX_DISC} off`, desc: `Member Tiers apply automatically on ${COVERED_COUNT} covered models for ${MEMBER_TIER_WINDOW_DAYS} days.` }),
      Object.freeze({ metric: 'No 5h lockouts', desc: `${U_DAILY_UNITS} weighted full-speed units per rolling 24h, then a slower lane with no overages.` }),
    ]),
    tableHeading: 'Models built for coding-agent loops',
    tableIntro: 'Mix cheap loop models with frontier review models on the same key and balance. Verification links check signed Ed25519 receipts in your browser.',
    highlightsHeading: 'Built around how coding agents run',
    highlights: Object.freeze([
      Object.freeze({
        tag: '01 · Unlimited vs. PAYG',
        heading: 'Pick flat-rate seats or non-expiring credits',
        body: `Lighter weeks pay less on pay-as-you-go credits that never expire, discounted ${TIER_RANGE}. When parallel subagents burn past $${U_PRICE}/mo on ${U_MODEL}, a $${U_PRICE}/mo Unlimited seat ($${U_TRIAL} ${U_TRIAL_HRS}h trial, $${U_ANNUAL}/yr) caps spend with no monthly token limit.`,
      }),
      Object.freeze({
        tag: '02 · Multi-Model Routing',
        heading: 'Cheap edits, frontier reviews',
        body: 'Point bulk edits, test generation, and tool loops at DeepSeek V4.1 Flash 1214 or GLM 5.3. Escalate tricky diffs and architecture plans to Claude Sonnet 5.5 or GPT-6.2 Astra on the same key without juggling provider accounts.',
      }),
      Object.freeze({
        tag: '03 · Zero-Drift Setup',
        heading: 'Connect tools in three commands',
        body: 'Use malibu login and malibu connect to wire Claude Code, Codex CLI, OpenCode, Cline, Cursor, or Hermes, or copy the provider config below. Keep existing vendor profiles intact by using dedicated Malibu profiles.',
      }),
      Object.freeze({
        tag: '04 · Optional TEE Privacy',
        heading: 'Keep sensitive repos inside enclaves',
        body: 'Standard coding routes run over direct HTTPS with Ed25519 receipts at /verify/. For private codebases or security reviews, switch the model ID to a -tee route behind the local EHBP proxy.',
      }),
    ]),
    snippetsHeading: 'Quickstart for coding agents',
    snippetsIntro: 'Install the Malibu CLI or export your key directly. Keep API keys in ~/.config/malibu/api_key or environment variables, never in git-tracked files.',
    snippets: Object.freeze([
      Object.freeze({
        id: 'cli',
        label: 'CLI setup',
        code: `# Sign in and connect your coding tool in one pass
malibu login
malibu connect claude-code --model ${U_MODEL_ID}
malibu connect opencode --model ${U_MODEL_ID}

# Keep default settings untouched when disconnecting:
# malibu disconnect claude-code`,
      }),
      Object.freeze({
        id: 'claude',
        label: 'Claude Code',
        code: `export ANTHROPIC_BASE_URL="https://api.malibu.tech"
export ANTHROPIC_AUTH_TOKEN="$MALIBU_API_KEY"
export ANTHROPIC_MODEL="${U_MODEL_ID}"
export ANTHROPIC_DEFAULT_OPUS_MODEL="${U_MODEL_ID}"
export ANTHROPIC_DEFAULT_SONNET_MODEL="${U_MODEL_ID}"
export ANTHROPIC_DEFAULT_HAIKU_MODEL="${U_MODEL_ID}"
export CLAUDE_CODE_SUBAGENT_MODEL="${U_MODEL_ID}"

claude -p "Reply with the single word: ready"`,
      }),
      Object.freeze({
        id: 'codex',
        label: 'Codex CLI',
        code: `# ~/.codex/malibu.config.toml (dedicated profile)
model_provider = "malibu"
model = "${U_MODEL_ID}"
model_context_window = 1000000

[model_providers.malibu]
base_url = "https://api.malibu.tech/v1"
env_key = "MALIBU_API_KEY"
wire_api = "responses"

# Run without overwriting your default config:
# codex exec -p malibu "Summarize the test failures."`,
      }),
      Object.freeze({
        id: 'opencode',
        label: 'OpenCode / Cline',
        code: `// opencode.json (OpenAI-compatible)
{
  "provider": {
    "malibu": {
      "npm": "@ai-sdk/openai-compatible",
      "options": {
        "baseURL": "https://api.malibu.tech/v1",
        "apiKey": "{env:MALIBU_API_KEY}"
      },
      "models": {
        "${U_MODEL_ID}": { "name": "${U_MODEL}" }
      }
    }
  }
}`,
      }),
    ]),
    relatedHeading: 'Integration guides and plan comparisons',
    related: Object.freeze([
      Object.freeze({ href: '/deepseek-coding-plan/', title: 'DeepSeek Coding Plan comparison hub' }),
      Object.freeze({ href: '/docs/integrations/claude-code', title: 'Claude Code guide' }),
      Object.freeze({ href: '/docs/integrations/codex-cli', title: 'Codex CLI guide' }),
      Object.freeze({ href: '/docs/integrations/opencode', title: 'OpenCode guide' }),
      Object.freeze({ href: '/docs/integrations/cline', title: 'Cline guide' }),
      Object.freeze({ href: '/docs/integrations/cursor', title: 'Cursor guide' }),
      Object.freeze({ href: '/docs/integrations/hermes', title: 'Hermes Agent guide' }),
      Object.freeze({ href: '/docs/integrations/deepseek-harness', title: 'DeepSeek Harness guide' }),
    ]),
    faq: Object.freeze([
      Object.freeze({
        q: 'Which coding tools work with one Malibu API key?',
        a: 'Claude Code, Codex CLI, OpenCode, Cline, Cursor, Hermes, Roo Code, and DeepSeek Harness all work with one mp_* key because Malibu exposes /v1/chat/completions, /v1/responses, and /v1/messages.',
      }),
      Object.freeze({
        q: 'Does the Unlimited Plan stop my session after a 5-hour sprint?',
        a: `No. Unlimited gives ${U_DAILY_UNITS} weighted full-speed units per rolling 24 hours across ${U_STREAMS} concurrent streams per $${U_PRICE} seat. Past that allowance, requests queue in a slower lane with no overage charges and no monthly token cap.`,
      }),
      Object.freeze({
        q: 'Can I call Claude, GPT, or uncensored models with the same key?',
        a: `Yes. Unlimited covers ${U_MODEL}. Calls to Claude, GPT, GLM, Kimi, Qwen, uncensored, or -tee models on the same key bill from your non-expiring pay-as-you-go credit balance, with Member Tiers discounting ${TIER_RANGE}.`,
      }),
      Object.freeze({
        q: 'Why should I set ANTHROPIC_DEFAULT_*_MODEL in Claude Code?',
        a: 'Claude Code uses separate model variables for subagents and background calls. Setting them to deepseek-v4.1-flash-1214 keeps those calls inside your Unlimited seat instead of billing another model on pay-as-you-go credits.',
      }),
    ]),
    bottomCta: Object.freeze({
      title: `Run ${U_STREAMS} parallel coding streams for $${U_PRICE}/mo`,
      body: `Start with a $${U_TRIAL} ${U_TRIAL_HRS}h trial, or fund non-expiring PAYG credits for multi-model routing.`,
      primary: Object.freeze({ href: '/console/keys/', label: 'Get API key' }),
      secondary: Object.freeze({ href: '/unlimited/', label: 'Unlimited details' }),
    }),
  }),

  Object.freeze({
    slug: 'students',
    breadcrumb: 'Students',
    title: 'Free Daily AI API and Low-Cost Credits for Students',
    metaTitle: 'Malibu for Students: Free Daily AI API & Non-Expiring PAYG Credits',
    description: `Build class projects, hackathons, and research tools with ${FREE_SHORT} free daily tokens on Apple Silicon pool models, daily -free API routes, and non-expiring pay-as-you-go credits with no subscription.`,
    pills: Object.freeze([PERSONA_VERIFIED_LABEL, `${FREE_SHORT} free tokens/day`, 'No card required']),
    lede: `Most student AI projects stall on expiring monthly subscriptions or hard credit-card walls. Sign in with GitHub, Google, or email to get daily -free routes plus ${FREE_TOKENS} free tokens per UTC day on Apple Silicon pool models, and top up non-expiring pay-as-you-go credits only when a project outgrows the free tier.`,
    ctaPrimary: Object.freeze({ href: '/console/keys/', label: 'Start free' }),
    ctaSecondary: Object.freeze({ href: '/docs/getting-started/daily-free-models', label: 'Daily free models docs' }),
    heroNote: `Free quotas reset daily at 00:00 UTC and return HTTP 429 at the cap instead of silently charging your balance.`,
    modelIds: Object.freeze([
      'glm-5.3-flash-uncensored',
      'deepseek-v4.1-flash',
      'deepseek-v4.1-flash-1214',
      'llama-3.2-3b-instruct',
      'qwen3-8b',
      'qwen-4-35b-uncensored',
    ]),
    variantNotes: Object.freeze({
      'glm-5.3-flash-uncensored': buildVariantNote('glm-5.3-flash-uncensored', `Apple Silicon pool route. Draws on ${FREE_SHORT} free tokens/day.`),
      'deepseek-v4.1-flash': buildVariantNote('deepseek-v4.1-flash', 'Low-cost PAYG coding and coursework model.'),
      'deepseek-v4.1-flash-1214': buildVariantNote('deepseek-v4.1-flash-1214', 'Strong coding route.'),
      'llama-3.2-3b-instruct': buildVariantNote('llama-3.2-3b-instruct', 'Lightweight Apple Silicon pool model for fast prototyping.'),
      'qwen3-8b': buildVariantNote('qwen3-8b', 'Compact Apple Silicon pool model for classification and tutoring apps.'),
      'qwen-4-35b-uncensored': buildVariantNote('qwen-4-35b-uncensored', 'Long-context open-weight model.'),
    }),
    referenceBenchmarks: Object.freeze([
      Object.freeze({ id: 'deepseek-v4.1-flash', note: 'DeepSeek API peak uncached rate (off-peak is half price)' }),
    ]),
    mixHeading: 'Estimate a semester project budget',
    mixIntro: 'Most coursework and weekend hackathons fit well inside the free daily quota or a few dollars of credits. Adjust the sliders to check real pay-as-you-go totals from the live rate card.',
    proof: Object.freeze([
      Object.freeze({ metric: `${FREE_SHORT} free / day`, desc: 'Daily token quota on Apple Silicon pool models with verified GitHub, Google, or email signup.' }),
      Object.freeze({ metric: 'Daily -free routes', desc: '25 reqs/day on verified free accounts, 100/day at $5+ deposit or Starter/Builder, 250/day at Pro/Max/Unlimited.' }),
      Object.freeze({ metric: 'Zero expiry', desc: 'Deposited credits never expire, so leftover hackathon funds wait for next semester.' }),
      Object.freeze({ metric: 'Hard HTTP 429 cap', desc: 'Daily free quotas never silently fall back to billing your paid credit balance.' }),
    ]),
    tableHeading: 'Free-pool and student-budget models',
    tableIntro: 'Use Apple Silicon pool models during daily free quotas, or spend pennies per million tokens on DeepSeek and Qwen. Check authenticated GET /v1/models for currently active -free route IDs.',
    highlightsHeading: 'Designed for coursework, labs, and hackathons',
    highlights: Object.freeze([
      Object.freeze({
        tag: '01 · No Surprise Bills',
        heading: 'Safe daily caps reset at 00:00 UTC',
        body: 'Daily -free model IDs return HTTP 429 with an X-Malibu-Paid-Alternative header once you hit the daily request cap. Your code never triggers accidental paid charges overnight while testing loops.',
      }),
      Object.freeze({
        tag: '02 · Skip Fixed Passes',
        heading: 'Credits survive quiet exam weeks',
        body: `Fixed monthly coding passes expire when you stop coding during midterms. On Malibu, a $${STARTER_USD} deposit unlocks Starter (${MIN_DISC} off ${COVERED_COUNT} covered models for ${MEMBER_TIER_WINDOW_DAYS} days) and keeps every dollar spendable indefinitely.`,
      }),
      Object.freeze({
        tag: '03 · Drop-In Libraries',
        heading: 'Use standard OpenAI and Anthropic SDKs',
        body: 'Point the official Python or Node SDK at https://api.malibu.tech/v1 for assignments, notebooks, and capstone backends. Every route supports JSON mode and function calling where listed in the catalog.',
      }),
      Object.freeze({
        tag: '04 · Check the Models',
        heading: 'Inspect weights and receipts for research',
        body: 'Every route publishes Ed25519-signed receipts and KBF weight checks at malibu.tech/verify/, making it easy to document which exact checkpoint produced your evaluation outputs.',
      }),
    ]),
    snippetsHeading: 'Student quickstart',
    snippetsIntro: 'List active -free IDs from GET /v1/models, or call the Apple Silicon pool with your free key.',
    snippets: Object.freeze([
      Object.freeze({
        id: 'list-free',
        label: 'List -free IDs',
        code: `# Daily -free IDs are returned only for authenticated requests.
# Each entry includes free_access.min_tier and paid_alternative.
curl -s https://api.malibu.tech/v1/models \\
  -H "Authorization: Bearer $MALIBU_API_KEY" | \\
  jq '.data[] | select(.free_access != null) | {id, free_access}'`,
      }),
      Object.freeze({
        id: 'python',
        label: 'Python',
        code: `import os
from openai import OpenAI

client = OpenAI(
    base_url="https://api.malibu.tech/v1",
    api_key=os.environ["MALIBU_API_KEY"],
)

resp = client.chat.completions.create(
    model="glm-5.3-flash-uncensored",
    messages=[{"role": "user", "content": "Walk through Dijkstra's algorithm with a 5-node example."}],
)
print(resp.choices[0].message.content)`,
      }),
      Object.freeze({
        id: 'node',
        label: 'Node.js',
        code: `import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "https://api.malibu.tech/v1",
  apiKey: process.env.MALIBU_API_KEY,
});

const resp = await client.chat.completions.create({
  model: "glm-5.3-flash-uncensored",
  messages: [{ role: "user", content: "Generate 5 unit test cases for a binary search function." }],
});
console.log(resp.choices[0].message.content);`,
      }),
    ]),
    relatedHeading: 'Helpful guides for getting started',
    related: Object.freeze([
      Object.freeze({ href: '/docs/getting-started/daily-free-models', title: 'Daily FREE Models reference' }),
      Object.freeze({ href: '/uncensored/free-uncensored-ai-api/', title: 'Free 1M tokens/day guide' }),
      Object.freeze({ href: '/models/', title: 'Live model catalog and status' }),
      Object.freeze({ href: '/plans/', title: 'Pricing and Member Tiers' }),
      Object.freeze({ href: '/coding-agents/', title: 'Malibu for Coding Agents' }),
      Object.freeze({ href: '/api-developers/', title: 'Malibu for API Developers' }),
    ]),
    faq: Object.freeze([
      Object.freeze({
        q: 'Do I need a credit card or .edu email to start free?',
        a: `No. Sign in with a verified GitHub, Google, or email account to get daily -free API routes (25 requests/day) and ${FREE_TOKENS} free tokens per UTC day on Apple Silicon pool models like glm-5.3-flash-uncensored.`,
      }),
      Object.freeze({
        q: 'Will Malibu charge me when I hit a daily free limit?',
        a: 'No. Daily -free routes return HTTP 429 with X-Malibu-Paid-Alternative instead of charging your credit balance or switching models automatically.',
      }),
      Object.freeze({
        q: 'Do unused credits expire over summer or winter break?',
        a: `No. Any funds you deposit stay spendable as non-expiring universal credits across the full model catalog. Member Tier discounts last ${MEMBER_TIER_WINDOW_DAYS} days from qualifying deposits.`,
      }),
      Object.freeze({
        q: 'How do I find which -free models are active right now?',
        a: 'Call authenticated GET https://api.malibu.tech/v1/models and filter for entries where free_access is non-null. The lineup may rotate over time, so check the live list before you hardcode a model name.',
      }),
    ]),
    bottomCta: Object.freeze({
      title: 'Build your next project without a subscription',
      body: `Grab a free key for ${FREE_SHORT} daily pool tokens and daily -free routes, or deposit only what you use.`,
      primary: Object.freeze({ href: '/console/keys/', label: 'Get free API key' }),
      secondary: Object.freeze({ href: '/models/', label: 'Browse models' }),
    }),
  }),

  Object.freeze({
    slug: 'founders',
    breadcrumb: 'Founders',
    title: 'One Verifiable AI API for Startups and Small Teams',
    metaTitle: 'Malibu for Founders: Unified API, KBF Verification & Intel TDX TEE Privacy',
    description: `Ship frontier and uncensored models through one OpenAI/Anthropic-compatible API with live Ed25519 KBF weight verification, optional Intel TDX + EHBP enclaves, and predictable spend.`,
    pills: Object.freeze([PERSONA_VERIFIED_LABEL, 'Ed25519 KBF verified', 'Intel TDX + EHBP']),
    lede: 'Stop managing five vendor billing accounts, shifting rate cards, and unverified proxy claims. Malibu puts frontier models, open-weight uncensored models, live Ed25519 KBF weight verification, and optional Intel TDX TEE enclaves behind one API with credits that never expire.',
    ctaPrimary: Object.freeze({ href: '/console/keys/', label: 'Get API key' }),
    ctaSecondary: Object.freeze({ href: '/verify/', label: 'Inspect /verify/' }),
    heroNote: `One balance funds product traffic and internal engineering tools. Stack up to ${U_SEATS} Unlimited seats (${U_TOTAL_STREAMS} concurrent streams) on ${U_MODEL}.`,
    modelIds: Object.freeze([
      'claude-sonnet-5.5',
      'gpt-6.2-astra',
      'deepseek-v4.1-flash-1214',
      'deepseek-v4.1-flash-1214-uncensored',
      'deepseek-v4.1-flash-1214-uncensored-tee',
      'kimi-k3.1-pro',
    ]),
    variantNotes: Object.freeze({
      'claude-sonnet-5.5': buildVariantNote('claude-sonnet-5.5', 'Frontier reasoning and production product workflows.'),
      'gpt-6.2-astra': buildVariantNote('gpt-6.2-astra', 'Frontier coding and synthesis route.'),
      'deepseek-v4.1-flash-1214': buildVariantNote('deepseek-v4.1-flash-1214', 'Cost-efficient coding and agent work.'),
      'deepseek-v4.1-flash-1214-uncensored': buildVariantNote('deepseek-v4.1-flash-1214-uncensored', 'Abliterated route for security, research, and unfiltered apps.'),
      'deepseek-v4.1-flash-1214-uncensored-tee': buildVariantNote('deepseek-v4.1-flash-1214-uncensored-tee', 'Intel TDX enclave route with RFC 9458 EHBP client sealing.'),
      'kimi-k3.1-pro': buildVariantNote('kimi-k3.1-pro', 'Long-context synthesis and document workflows.'),
    }),
    referenceBenchmarks: Object.freeze([
      Object.freeze({ id: 'deepseek-v4.1-flash', note: 'DeepSeek API peak uncached rate (off-peak is half price)' }),
    ]),
    mixHeading: 'Forecast monthly inference spend',
    mixIntro: `Model product traffic before committing budget. Member Tiers scale automatically from ${MIN_DISC} to ${MAX_DISC} off across ${COVERED_COUNT} covered models based on deposits over the last ${MEMBER_TIER_WINDOW_DAYS} days.`,
    proof: Object.freeze([
      Object.freeze({ metric: 'Full catalog', desc: 'Frontier, open-weight, uncensored, and TEE models on one OpenAI and Anthropic-compatible endpoint.' }),
      Object.freeze({ metric: 'Ed25519 + KBF', desc: 'Live signed receipts and weight verification at malibu.tech/verify/, included on every route.' }),
      Object.freeze({ metric: 'Intel TDX + EHBP', desc: 'Client-sealed RFC 9458 requests bound to 64-byte hardware report_data on -tee routes.' }),
      Object.freeze({ metric: 'Predictable spend', desc: `Non-expiring credits, ${MAX_DISC} off at Max ($${MAX_USD}/30d deposit), or flat $${U_PRICE}/seat/mo Unlimited.` }),
    ]),
    tableHeading: 'Production frontier, uncensored, and TEE routes',
    tableIntro: 'Mix routes per feature in your app instead of switching vendors. Hardware TEE routes are strictly isolated under -tee model IDs and reject unencrypted HTTPS with 400 ehbp_required.',
    highlightsHeading: 'Why teams consolidate onto Malibu',
    highlights: Object.freeze([
      Object.freeze({
        tag: '01 · Independent Proof',
        heading: 'Answer buyer security questions with receipts',
        body: 'Instead of asking enterprise customers to trust a marketing page, point them to malibu.tech/verify/. Live Ed25519 receipts, KBF weight checks, and Intel DCAP quote verification let security teams check claims directly.',
      }),
      Object.freeze({
        tag: '02 · Hardware Privacy',
        heading: 'Turn on Intel TDX enclaves only where needed',
        body: 'Run ordinary traffic on low-cost standard routes, and send regulated or sensitive customer payloads to -tee models sealed client-side with RFC 9458 EHBP via @malibu-ai/sdk.',
      }),
      Object.freeze({
        tag: '03 · Zero Vendor Lock-In',
        heading: 'Swap models by changing one string',
        body: 'Because Malibu mirrors OpenAI and Anthropic request shapes, switching between Claude, GPT, DeepSeek, Kimi, GLM, and uncensored weights is a single model field change with zero SDK rewrite.',
      }),
      Object.freeze({
        tag: '04 · Flexible Treasury',
        heading: 'Card, Base USDC, Tron USDT, or x402',
        body: 'Fund one shared team balance by card, gas-free Base USDC, or Tron USDT, with credits that never expire. Autonomous agents can also pay per call via HTTP 402 at x402.malibu.tech.',
      }),
    ]),
    snippetsHeading: 'Verify weights and seal sensitive payloads',
    snippetsIntro: 'Check live route signatures from CI or run the local EHBP proxy for hardware-attested -tee calls.',
    snippets: Object.freeze([
      Object.freeze({
        id: 'verify',
        label: 'Verify receipts',
        code: `# Verify Ed25519 model receipts and KBF proofs locally
npx @malibu-ai/sdk verify

# Inspect live rate card and model health feeds
curl -s https://api.malibu.tech/v1/rate-card | head -c 400`,
      }),
      Object.freeze({
        id: 'tee',
        label: 'TEE via EHBP proxy',
        code: `# Plain HTTPS calls to -tee routes return 400 ehbp_required.
# The local proxy checks the Intel TDX quote and seals payloads with HPKE.
# Ensure MALIBU_API_KEY is exported in your shell before starting the proxy.
npx @malibu-ai/sdk proxy

# Send customer-sensitive traffic to the local sealed endpoint:
curl http://127.0.0.1:8473/v1/chat/completions \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "deepseek-v4.1-flash-1214-uncensored-tee",
    "messages": [{"role": "user", "content": "Extract contract renewal dates and notice periods."}]
  }'`,
      }),
      Object.freeze({
        id: 'python',
        label: 'Standard API (Python)',
        code: `import os
from openai import OpenAI

client = OpenAI(
    base_url="https://api.malibu.tech/v1",
    api_key=os.environ["MALIBU_API_KEY"],
)

resp = client.chat.completions.create(
    model="claude-sonnet-5.5",
    messages=[{"role": "user", "content": "Draft release notes for our v2.4 webhook retry fix."}],
)
print(resp.choices[0].message.content)`,
      }),
    ]),
    relatedHeading: 'Verification, architecture, and pricing',
    related: Object.freeze([
      Object.freeze({ href: '/verify/', title: 'Public verification center (/verify/)' }),
      Object.freeze({ href: '/docs/network/confined-zdr', title: 'Confined ZDR & EHBP architecture' }),
      Object.freeze({ href: '/uncensored/private-tee-uncensored-ai/', title: 'Private TEE uncensored AI guide' }),
      Object.freeze({ href: '/vs/trustedrouter/', title: 'Malibu vs. TrustedRouter' }),
      Object.freeze({ href: '/plans/', title: 'Member Tiers and Pricing' }),
      Object.freeze({ href: '/api-developers/', title: 'Malibu for API Developers' }),
    ]),
    faq: Object.freeze([
      Object.freeze({
        q: 'How does Malibu prove a route is serving the weights it advertises?',
        a: 'Malibu probes live routes, signs results with Ed25519, and publishes KBF weight checks at malibu.tech/verify/. You can verify signatures directly in the browser or with npx @malibu-ai/sdk verify, included on every route.',
      }),
      Object.freeze({
        q: 'Are -tee routes isolated from standard routes?',
        a: 'Yes. Dedicated -tee model IDs require client-sealed RFC 9458 EHBP encryption via npx @malibu-ai/sdk proxy or @malibu-ai/sdk. Sending a plain HTTPS request to a -tee model returns 400 ehbp_required rather than falling back to an unencrypted route.',
      }),
      Object.freeze({
        q: 'Can one account cover both our production API and our engineers?',
        a: `Yes. Fund a non-expiring balance for production models (with ${TIER_RANGE} for ${MEMBER_TIER_WINDOW_DAYS} days on qualifying deposits) and add up to ${U_SEATS} Unlimited seats (${U_TOTAL_STREAMS} concurrent streams) on ${U_MODEL} for engineering coding agents.`,
      }),
      Object.freeze({
        q: 'What payment methods work for startups?',
        a: 'Pay by card, gas-free Base USDC, or Tron USDT in Console Balance, or pay per request without an account using HTTP 402 at x402.malibu.tech.',
      }),
    ]),
    bottomCta: Object.freeze({
      title: 'Consolidate your AI stack on one verifiable key',
      body: 'Inspect live Ed25519 proofs and Intel TDX quotes before routing a single production request.',
      primary: Object.freeze({ href: '/console/keys/', label: 'Get API key' }),
      secondary: Object.freeze({ href: '/verify/', label: 'Open /verify/' }),
    }),
  }),

  Object.freeze({
    slug: 'api-developers',
    breadcrumb: 'API Developers',
    title: 'Drop-In OpenAI and Anthropic API with Live Pricing and Receipts',
    metaTitle: 'Malibu for API Developers: /v1/chat/completions, /v1/responses & /v1/messages',
    description: 'Integrate /v1/chat/completions, /v1/responses, and /v1/messages from one mp_* key. Live per-1M pricing, prompt caching, KBF weight receipts, and Python, Node.js, and curl snippets.',
    pills: Object.freeze([PERSONA_VERIFIED_LABEL, 'Tri-protocol API', 'Prompt caching']),
    lede: 'Point existing OpenAI, Anthropic, or Vercel AI SDK clients at api.malibu.tech with zero schema rewrites. Every endpoint serves published live per-1M rates with cached input discounts, signed Ed25519 KBF weight receipts, and optional Intel TDX EHBP encryption.',
    ctaPrimary: Object.freeze({ href: '/console/keys/', label: 'Get API key' }),
    ctaSecondary: Object.freeze({ href: '/docs', label: 'Read API docs' }),
    heroNote: 'Machine-readable feeds: /v1/rate-card, /v1/models, /pricing-index.json, /model-health.json, and /openapi.json.',
    modelIds: Object.freeze([
      'deepseek-v4.1-flash-1214',
      'deepseek-v4.1-flash',
      'glm-5.3-flash-uncensored',
      'qwen-4-35b-uncensored',
      'claude-sonnet-5.5',
      'gpt-6.2-astra',
      'deepseek-v4.1-flash-1214-uncensored-tee',
    ]),
    variantNotes: Object.freeze({
      'deepseek-v4.1-flash-1214': buildVariantNote('deepseek-v4.1-flash-1214', 'Tri-protocol route with prompt caching.'),
      'deepseek-v4.1-flash': buildVariantNote('deepseek-v4.1-flash', 'High-throughput coding and extraction route.'),
      'glm-5.3-flash-uncensored': buildVariantNote('glm-5.3-flash-uncensored', `Apple Silicon pool route (${FREE_SHORT} free tokens/day).`),
      'qwen-4-35b-uncensored': buildVariantNote('qwen-4-35b-uncensored', 'MoE model with low cached input cost.'),
      'claude-sonnet-5.5': buildVariantNote('claude-sonnet-5.5', 'Anthropic frontier route on PAYG credits.'),
      'gpt-6.2-astra': buildVariantNote('gpt-6.2-astra', 'OpenAI frontier route.'),
      'deepseek-v4.1-flash-1214-uncensored-tee': buildVariantNote('deepseek-v4.1-flash-1214-uncensored-tee', 'Intel TDX enclave route. Requires RFC 9458 EHBP via local proxy.'),
    }),
    referenceBenchmarks: Object.freeze([
      Object.freeze({ id: 'deepseek-v4.1-flash', note: 'DeepSeek API peak uncached rate (off-peak is half price)' }),
    ]),
    mixHeading: 'Price cached vs. uncached traffic',
    mixIntro: 'Move the cached input slider to measure how prompt caching lowers per-request costs. Rates come from the live rate card at the last site build.',
    proof: Object.freeze([
      Object.freeze({ metric: '3 endpoints', desc: '/v1/chat/completions, /v1/responses, and /v1/messages on one mp_* API key.' }),
      Object.freeze({ metric: 'Prompt caching', desc: 'Published cached input rates per 1M tokens across supported coding and agent models.' }),
      Object.freeze({ metric: 'KBF receipts', desc: 'Ed25519-signed inference and weight receipts checkable in browser or CLI.' }),
      Object.freeze({ metric: 'Open feeds', desc: 'Unauthenticated /v1/rate-card, /v1/speed, /pricing-index.json, and /openapi.json.' }),
    ]),
    tableHeading: 'Live developer pricing table',
    tableIntro: 'USD per 1M tokens from the live rate card at build time. Always fetch GET https://api.malibu.tech/v1/rate-card for programmatic billing checks (1,000,000 credits = $1 USD).',
    highlightsHeading: 'Built for clean integrations',
    highlights: Object.freeze([
      Object.freeze({
        tag: '01 · Tri-Protocol Parity',
        heading: 'One base URL per SDK family',
        body: 'Use https://api.malibu.tech/v1 for OpenAI Chat Completions (/v1/chat/completions) and Responses (/v1/responses), or https://api.malibu.tech for Anthropic Messages (/v1/messages). Tool calls, streaming SSE, and JSON mode stay intact.',
      }),
      Object.freeze({
        tag: '02 · Prompt Caching',
        heading: 'Pay a fraction on repeated prefixes',
        body: 'Long system prompts, repo maps, and conversation histories hit cached input pricing automatically where providers support prefix caching. Each model row above lists input and output rates, plus a cached input rate where the route publishes one.',
      }),
      Object.freeze({
        tag: '03 · Verifiable Receipts',
        heading: 'Audit routes from your browser or CI',
        body: 'Malibu exposes Ed25519-signed receipts and KBF weight proofs at /api/model-verify and malibu.tech/verify/, included on every route. Check integrity in CI with npx @malibu-ai/sdk verify.',
      }),
      Object.freeze({
        tag: '04 · Programmatic Billing',
        heading: 'Credits, rate feeds, or HTTP 402',
        body: 'Read live pricing from /v1/rate-card and latency from /v1/speed without a key. Fund non-expiring credits by card, Base USDC, or Tron USDT, or pay per request over x402 at x402.malibu.tech/v1/chat/completions.',
      }),
    ]),
    snippetsHeading: 'Python, Node.js, and curl snippets',
    snippetsIntro: 'Swap the base URL and API key in any standard SDK. Use the Messages tab for Anthropic SDKs or the TEE tab for sealed enclave calls.',
    snippets: Object.freeze([
      Object.freeze({
        id: 'python',
        label: 'Python',
        code: `import os
from openai import OpenAI

client = OpenAI(
    base_url="https://api.malibu.tech/v1",
    api_key=os.environ["MALIBU_API_KEY"],
)

resp = client.chat.completions.create(
    model="deepseek-v4.1-flash-1214",
    messages=[{"role": "user", "content": "Return JSON with status and summary for this deploy log."}],
)
print(resp.choices[0].message.content)`,
      }),
      Object.freeze({
        id: 'node',
        label: 'Node.js',
        code: `import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "https://api.malibu.tech/v1",
  apiKey: process.env.MALIBU_API_KEY,
});

const resp = await client.responses.create({
  model: "deepseek-v4.1-flash-1214",
  input: "Write a strict Zod schema for a webhook payload with event, id, and timestamp.",
});
console.log(resp.output_text);`,
      }),
      Object.freeze({
        id: 'curl',
        label: 'curl (Messages)',
        code: `curl https://api.malibu.tech/v1/messages \\
  -H "x-api-key: $MALIBU_API_KEY" \\
  -H "anthropic-version: 2023-06-01" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "claude-sonnet-5.5",
    "max_tokens": 512,
    "messages": [{"role": "user", "content": "Explain why HTTP 429 Retry-After beats blind retries."}]
  }'`,
      }),
      Object.freeze({
        id: 'tee',
        label: 'TEE via proxy',
        code: `# -tee routes require client-sealed RFC 9458 EHBP.
# Ensure MALIBU_API_KEY is exported in your shell before starting the proxy.
npx @malibu-ai/sdk proxy

curl http://127.0.0.1:8473/v1/chat/completions \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "deepseek-v4.1-flash-1214-uncensored-tee",
    "messages": [{"role": "user", "content": "Redact PII and summarize this support ticket."}]
  }'`,
      }),
    ]),
    relatedHeading: 'API docs and machine-readable specs',
    related: Object.freeze([
      Object.freeze({ href: '/docs/guides/openai-sdk', title: 'OpenAI SDK guide' }),
      Object.freeze({ href: '/openapi.json', title: 'OpenAPI 3.1 specification' }),
      Object.freeze({ href: 'https://api.malibu.tech/v1/rate-card', title: 'Live rate card JSON' }),
      Object.freeze({ href: '/pricing-index.json', title: 'Normalized pricing-index.json' }),
      Object.freeze({ href: '/model-health.json', title: 'Live model-health.json' }),
      Object.freeze({ href: '/verify/', title: 'KBF & Ed25519 receipts (/verify/)' }),
    ]),
    faq: Object.freeze([
      Object.freeze({
        q: 'Which API endpoints does Malibu support?',
        a: 'Malibu supports /v1/chat/completions (OpenAI Chat Completions), /v1/responses (OpenAI Responses), and /v1/messages (Anthropic Messages) using one mp_* key.',
      }),
      Object.freeze({
        q: 'How do I read live pricing programmatically?',
        a: 'Fetch https://api.malibu.tech/v1/rate-card (no key required, 1,000,000 credits = $1 USD) or https://malibu.tech/pricing-index.json. Live health and latency telemetry are published at /model-health.json and https://api.malibu.tech/v1/speed.',
      }),
      Object.freeze({
        q: 'Does prompt caching work automatically?',
        a: 'Yes on routes that publish a cached input rate. Repeated prefixes such as system prompts and codebase context bill at the lower cached per-1M rate listed in the rate card and table above.',
      }),
      Object.freeze({
        q: 'What happens if I call a -tee model without the EHBP proxy?',
        a: 'The gateway rejects the request with HTTP 400 ehbp_required. Run npx @malibu-ai/sdk proxy and point requests to http://127.0.0.1:8473/v1, or encrypt with @malibu-ai/sdk directly.',
      }),
    ]),
    bottomCta: Object.freeze({
      title: 'Ship against one OpenAI and Anthropic endpoint',
      body: 'Create an mp_* key in seconds and pull live pricing directly from /v1/rate-card.',
      primary: Object.freeze({ href: '/console/keys/', label: 'Get API key' }),
      secondary: Object.freeze({ href: '/docs', label: 'Read docs' }),
    }),
  }),
]);
