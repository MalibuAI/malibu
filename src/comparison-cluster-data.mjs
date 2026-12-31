// Phase 2 comparison cluster data (/vs/routerplus-pass/, /vs/trustedrouter/,
// /vs/opencode-go/, /vs/vercel-token-pass/, /vs/glm-coding-plan/).
// Every Malibu plan figure derives from src/plans-data.mjs and
// src/unlimited-config.mjs; every Malibu token rate comes from the live catalog
// at build time in scripts/build-coding-plan.mjs. Competitor figures verified
// December 31, 2026 against public documentation.

import {
  FREE_DAILY_TOKENS,
  MEMBER_COVERED_MODELS,
  MEMBER_TIERS,
  MEMBER_TIER_WINDOW_DAYS,
  UNLIMITED_PLAN,
} from './plans-data.mjs';
import { UNLIMITED_FUNNEL_CONFIG } from './unlimited-config.mjs';

export const CODING_PLAN_SLUG = 'deepseek-coding-plan';
export const CLUSTER_UPDATED = '2026-12-31';
export const CLUSTER_VERIFIED_LABEL = 'Checked December 31, 2026';

const U_PRICE = UNLIMITED_PLAN.priceUsd;
const U_STREAMS = UNLIMITED_PLAN.maxConcurrentSlots;
const U_SEATS = UNLIMITED_PLAN.maxSeats;
const U_TOTAL_STREAMS = U_STREAMS * U_SEATS;
const U_MODEL = UNLIMITED_PLAN.modelName;
const U_DAILY_UNITS = `${UNLIMITED_PLAN.fairUseUnitsPerDay / 1_000_000}M`;
const U_ANNUAL = UNLIMITED_FUNNEL_CONFIG.pricing.annualUsd;
const U_TRIAL = UNLIMITED_FUNNEL_CONFIG.pricing.trialUsd;
const U_TRIAL_HRS = UNLIMITED_FUNNEL_CONFIG.pricing.trialHours;
const FREE_TOKENS = FREE_DAILY_TOKENS.toLocaleString('en-US');
const FREE_SHORT = `${FREE_DAILY_TOKENS / 1_000_000}M`;
export const COVERED_COUNT = MEMBER_COVERED_MODELS.length;
const MIN_DISC = MEMBER_TIERS[0].discountLabel;
const MAX_DISC = MEMBER_TIERS[MEMBER_TIERS.length - 1].discountLabel;
export const TIER_RANGE = `${MIN_DISC} to ${MAX_DISC} off ${COVERED_COUNT} covered models`;
const UNLIMITED_SUMMARY = `$${U_PRICE}/seat/mo (${U_STREAMS} concurrent streams, up to ${U_TOTAL_STREAMS} with ${U_SEATS} seats)`;

export const HARNESS_LINKS = Object.freeze([
  Object.freeze({ href: 'https://malibu.tech/docs/integrations/claude-code', title: 'Claude Code' }),
  Object.freeze({ href: 'https://malibu.tech/docs/integrations/codex-cli', title: 'Codex CLI' }),
  Object.freeze({ href: 'https://malibu.tech/docs/integrations/opencode', title: 'OpenCode' }),
  Object.freeze({ href: 'https://malibu.tech/docs/integrations/cline', title: 'Cline' }),
  Object.freeze({ href: 'https://malibu.tech/docs/integrations/cursor', title: 'Cursor' }),
  Object.freeze({ href: 'https://malibu.tech/docs/integrations/hermes', title: 'Hermes' }),
  Object.freeze({ href: 'https://malibu.tech/docs/integrations/deepseek-harness', title: 'DeepSeek Harness' }),
]);

export const HUB_COMPARISON_ROWS = Object.freeze([
  ['Malibu Unlimited Plan', '/unlimited/', `$${U_PRICE} / seat / mo`, U_MODEL, `${U_STREAMS} concurrent streams; no monthly cap (slower lane on heavy days)`, 'Subscription seat; PAYG balance on same key never expires', 'Ed25519 KBF verification + optional Intel TDX TEE/EHBP', true],
  ['Malibu PAYG + Member Tiers', '/plans/', 'Live rate card (below)', 'Full catalog (DeepSeek, GLM, Kimi, Qwen, Claude, GPT, uncensored)', `No rolling 5h or weekly cap; ${TIER_RANGE}`, `Deposited credits never expire; tiers last ${MEMBER_TIER_WINDOW_DAYS} days`, 'Ed25519 KBF verification + optional Intel TDX TEE/EHBP', true],
  ['OpenCode Go', '/vs/opencode-go/', '$10 / mo ($20 Teams, $40 Plus)', 'Rotating ~30 to 40 coding models (DeepSeek, GLM, Kimi, Qwen)', '20% per 5 hours; 50% per week rolling caps', 'Monthly allowance resets each cycle', 'Standard gateway routing', false],
  ['Vercel Token Pass', '/vs/vercel-token-pass/', '$5 / team / mo ($20 Plus)', 'Rotating open-weight roster on Vercel AI Gateway', '$100 list ($5, 20% 5h cap) or $200 list ($20, no 5h cap)', 'Unused monthly allowance expires', 'Policy-level ZDR (hardware TEE not documented in sources checked)', false],
  ['GLM Coding Plan (Z.ai)', '/vs/glm-coding-plan/', '$18 Lite / $80 Pro / $168 Max', 'Stock GLM-5.4, GLM-5.3, GLM-5.3-Flash only', 'Dual 5h & weekly credit caps; separate key from PAYG API', 'Unused credits expire each cycle', 'Intel TDX TEE not documented in sources checked', false],
  ['Baudwell Standard', '/vs/baudwell/', '$25 / stream / mo ($125 for 5)', 'DeepSeek V4.1 Flash 1017 default', '1 concurrent stream per subscription', 'Monthly subscription', 'No-training policy (hardware TEE not documented in sources checked)', false],
  ['OpenScale Lite', '/vs/openscale/', '$29 / mo', 'DeepSeek V4.1 Flash 1214 (separate key for 19 PAYG IDs)', '2 concurrent agents', 'Monthly subscription', 'Default 30-day body retention unless ZDR toggled on', false],
  ['TrustedRouter', '/vs/trustedrouter/', 'Base provider + 5.5% (12% signed receipts)', 'Multi-provider routed catalog', 'Metered PAYG (flat-rate pass not documented in sources checked)', 'Prepaid credits', 'Confidential Space TEE + JWS receipts', false],
  ['RouterPlus Pass', '/vs/routerplus-pass/', '$5 Pass / $10 Pass Plus / $50 Pass Max (new sign-ups waitlisted); 0% BYOK', 'DeepSeek pass tiers + multi-provider marketplace', 'No strict 5h/weekly cap advertised; new pass purchases paused', 'Active passes renew; prepaid marketplace credits', 'Standard gateway routing', false],
]);

export const COMPARISON_PAGES = Object.freeze([
  Object.freeze({
    slug: 'routerplus-pass',
    competitor: 'RouterPlus',
    breadcrumb: 'RouterPlus Pass',
    title: 'Malibu vs. RouterPlus Pass',
    description: `Compare Malibu Unlimited ($${U_PRICE}/mo, ${U_STREAMS} streams, open now), Member Tiers, Ed25519 KBF verification, and Intel TDX TEE privacy against RouterPlus Pass ($5 Pass, $10 Pass Plus, $50 Pass Max, waitlisted) and BYOK routing.`,
    lede: `RouterPlus lists $5 Pass, $10 Pass Plus, and $50 Pass Max tiers (currently paused/waitlisted for new sign-ups while active passes renew), alongside prepaid marketplace credits and 0% BYOK routing. Malibu is open now with flat-rate $${U_PRICE}/mo Unlimited, published live PAYG rates, uncensored models, Ed25519 weight verification, and Intel TDX TEE routes.`,
    sources: 'routerplus.com public site and marketplace notes, api.malibu.tech/v1/rate-card, and malibu.tech/verify/',
    sourceLinks: Object.freeze([
      Object.freeze({ label: 'routerplus.com', href: 'https://routerplus.com' }),
      Object.freeze({ label: 'api.malibu.tech/v1/rate-card', href: 'https://api.malibu.tech/v1/rate-card' }),
      Object.freeze({ label: 'malibu.tech/verify/', href: 'https://malibu.tech/verify/' }),
    ]),
    ctaPrimary: Object.freeze({ href: '/console/keys/', label: 'Get API key' }),
    ctaSecondary: Object.freeze({ href: '/deepseek-coding-plan/', label: 'Compare coding plans' }),
    modelIds: Object.freeze([
      'deepseek-v4.1-flash-1214',
      'kimi-k3.1-pro',
      'deepseek-v4.1-flash-1214-uncensored',
      'deepseek-v4.1-flash-1214-uncensored-tee',
    ]),
    proof: Object.freeze([
      Object.freeze({ metric: `$${U_PRICE}/mo Unlimited`, desc: `${U_STREAMS} concurrent streams on ${U_MODEL} with no monthly token cap.` }),
      Object.freeze({ metric: 'Ed25519 + KBF proofs', desc: 'Browser-checked signed receipts and KBF weight verification at /verify/.' }),
      Object.freeze({ metric: 'Intel TDX + EHBP', desc: 'Client-sealed RFC 9458 requests inside hardware-attested TEE enclaves.' }),
      Object.freeze({ metric: `${FREE_SHORT} free / day`, desc: 'Start on GLM 5.3 Flash Uncensored with no card. Paid credits never expire.' }),
    ]),
    rows: Object.freeze([
      ['Core billing model', `Non-expiring PAYG credits, Member Tiers (${TIER_RANGE} for ${MEMBER_TIER_WINDOW_DAYS} days), and $${U_PRICE}/mo Unlimited Plan (open now)`, '$5 RouterPlus Pass, $10 Pass Plus, and $50 Pass Max (new purchases paused/waitlisted as of Dec 31, 2026; active passes renew), plus prepaid marketplace credits and 0% BYOK'],
      ['Free daily tier', `${FREE_TOKENS} free tokens/day on Apple Silicon pool models (no card)`, `No standing ${FREE_SHORT}/day free uncensored API quota documented in the sources checked`],
      ['Bring Your Own Key', 'Unified Malibu key (no external vendor accounts required)', 'Zero platform inference fee when routing existing OpenAI, Anthropic, Bedrock, or Azure keys'],
      ['Model verification', 'Live Ed25519 signed receipts and KBF weight checks at /verify/', 'Not documented in the sources checked'],
      ['Hardware TEE privacy', 'Intel TDX TEE routes with RFC 9458 EHBP encryption via npx @malibu-ai/sdk proxy (live status at /verify/)', 'Intel TDX attestation and EHBP client sealing not documented in the sources checked'],
      ['Uncensored weights', 'DeepSeek, GLM, Kimi, and Qwen abliterated variants with instant access', 'Curated marketplace roster (not focused on uncensored weights)'],
      ['Payment rails', 'Card, Base USDC (0 gas), Tron USDT, and x402 HTTP 402', 'Prepaid marketplace credits and direct vendor billing on BYOK'],
    ]),
    highlights: Object.freeze([
      ['01 · Predictable Coding', 'Flat-rate Unlimited plus non-expiring credits', `Run ${U_MODEL} across ${U_STREAMS} concurrent streams for $${U_PRICE}/mo with no monthly token cap. Heavy days queue in a slower lane, and deposited credits never expire.`],
      ['02 · Cryptographic Proof', 'Live Ed25519 KBF weight verification', 'Malibu probes routes, signs results with Ed25519, and publishes KBF weight checks so you can verify receipts in the browser or with npx @malibu-ai/sdk verify.'],
      ['03 · Hardware Enclaves', 'Client-sealed Intel TDX TEE', 'Switch to a -tee model ID and seal payloads locally with RFC 9458 EHBP encryption. Plain HTTPS calls to -tee routes return 400 ehbp_required.'],
      ['04 · Uncensored Access', 'Instant open-weight models on one key', `Use abliterated DeepSeek, GLM, Kimi, and Qwen alongside frontier APIs. Start with ${FREE_SHORT} free tokens per UTC day on GLM 5.3 Flash Uncensored.`],
    ]),
    fitTitle: 'Where RouterPlus fits',
    fitBody: 'If your organization already holds negotiated credits or enterprise contracts with OpenAI, Anthropic, AWS Bedrock, or Azure and wants zero-fee BYOK routing with failover across those keys, RouterPlus targets that workflow. Malibu fits buyers who want one funded account with published live rates, flat-rate DeepSeek coding loops, uncensored models, and verifiable TEE privacy.',
    faq: Object.freeze([
      Object.freeze({ q: 'How does RouterPlus Pass pricing compare to Malibu?', a: `RouterPlus lists $5 Pass, $10 Pass Plus, and $50 Pass Max tiers (waitlisted for new sign-ups as checked Dec 31, 2026, while existing passes renew) alongside prepaid marketplace credits and 0% BYOK routing. Malibu is open now with live PAYG rates, non-expiring credits, Member Tiers (${TIER_RANGE} for ${MEMBER_TIER_WINDOW_DAYS} days), and the $${U_PRICE}/mo Unlimited Plan (${U_STREAMS} concurrent streams on ${U_MODEL}).` }),
      Object.freeze({ q: 'Does Malibu require separate vendor API keys?', a: `No. One Malibu mp_* key reaches uncensored models, frontier models, hardware TEE routes, and the ${FREE_SHORT}/day free Apple Silicon pool without bringing outside vendor accounts.` }),
      Object.freeze({ q: 'How can I verify model weights and privacy on Malibu?', a: 'Every route publishes Ed25519-signed receipts and KBF weight checks at malibu.tech/verify/. Dedicated -tee routes run inside Intel TDX enclaves using RFC 9458 EHBP via npx @malibu-ai/sdk proxy.' }),
    ]),
  }),
  Object.freeze({
    slug: 'trustedrouter',
    competitor: 'TrustedRouter',
    breadcrumb: 'TrustedRouter',
    title: 'Malibu vs. TrustedRouter',
    description: `Compare Malibu's built-in Ed25519 KBF verification, Intel TDX + EHBP enclaves, and $${U_PRICE}/mo Unlimited Plan against TrustedRouter's 5.5% standard and 12% signed-receipt fees.`,
    lede: `Both routers back privacy claims with hardware attestation and signed receipts instead of policy text alone. TrustedRouter charges 5.5% above base provider cost (12% for signed receipts). Malibu includes Ed25519 KBF verification at no extra surcharge, adds RFC 9458 EHBP sealing on Intel TDX routes, and pairs PAYG credits with Member Tiers and a $${U_PRICE}/mo Unlimited Plan.`,
    sources: 'TrustedRouter public pricing and receipt SDK docs, api.malibu.tech/v1/rate-card, and malibu.tech/verify/',
    sourceLinks: Object.freeze([
      Object.freeze({ label: 'TrustedRouter Rust SDK docs', href: 'https://docs.rs/trustedrouter' }),
      Object.freeze({ label: 'api.malibu.tech/v1/rate-card', href: 'https://api.malibu.tech/v1/rate-card' }),
      Object.freeze({ label: 'malibu.tech/verify/', href: 'https://malibu.tech/verify/' }),
    ]),
    ctaPrimary: Object.freeze({ href: '/verify/', label: 'Inspect /verify/' }),
    ctaSecondary: Object.freeze({ href: '/console/keys/', label: 'Get API key' }),
    modelIds: Object.freeze([
      'deepseek-v4.1-flash',
      'deepseek-v4.1-flash-1214-uncensored',
      'deepseek-v4.1-flash-1214-uncensored-tee',
    ]),
    proof: Object.freeze([
      Object.freeze({ metric: '0% receipt fee', desc: 'Ed25519 receipts and KBF verification included vs TrustedRouter 12% managed receipt fee.' }),
      Object.freeze({ metric: 'EHBP + Intel TDX', desc: 'Client-sealed RFC 9458 encryption bound to 64-byte Intel TDX v4/v5 report_data.' }),
      Object.freeze({ metric: `$${U_PRICE}/mo Unlimited`, desc: `${U_STREAMS} concurrent streams on ${U_MODEL} plus Member Tiers (${MIN_DISC} to ${MAX_DISC} off).` }),
      Object.freeze({ metric: `${FREE_SHORT} free / day`, desc: 'Test GLM 5.3 Flash Uncensored daily with no card, or pay via Base USDC, Tron USDT, or x402.' }),
    ]),
    rows: Object.freeze([
      ['Platform fee structure', `All-in live PAYG rates (no receipt surcharge), Member Tiers (${TIER_RANGE} for ${MEMBER_TIER_WINDOW_DAYS} days), and $${U_PRICE}/mo Unlimited Plan`, 'Base provider cost + 5.5% on standard prepaid text and embeddings; ~20% markup on video; custom enterprise subscriptions'],
      ['Signed receipts fee', 'Included (Ed25519 receipts and KBF weight verification at /verify/)', '12% total managed fee for signed JWS inference receipts'],
      ['TEE & encryption design', 'Intel TDX TEE routes with client-sealed RFC 9458 EHBP via npx @malibu-ai/sdk proxy; Confined ZDR proofs (live status at /verify/)', 'Gateway runs inside Confidential Space TEEs with signed JWS proofs (Python, Rust, Go, Swift SDKs)'],
      ['Flat-rate coding plan', `Unlimited Plan: ${UNLIMITED_SUMMARY} on ${U_MODEL}`, 'Developer flat-rate coding subscription not documented in the sources checked (enterprise plans custom)'],
      ['Free daily allowance', `${FREE_TOKENS} free tokens/day on Apple Silicon pool models (no card)`, `Standing ${FREE_SHORT}/day free API quota not documented in the sources checked`],
      ['Uncensored models', 'Abliterated DeepSeek, GLM, Kimi, and Qwen routes alongside frontier APIs', 'Focuses on compliance-oriented frontier and open-weight routing'],
      ['Billing & settlement', 'Non-expiring credits by card, Base USDC (0 gas), Tron USDT, and x402 HTTP 402', 'Prepaid developer credits and custom enterprise contracts'],
    ]),
    highlights: Object.freeze([
      ['01 · No Receipt Surcharge', 'Ed25519 receipts included by default', 'Malibu does not gate signed receipts behind a 12% tier. Verify live signatures and KBF proofs in the browser or via npx @malibu-ai/sdk verify.'],
      ['02 · End-to-End Sealing', 'RFC 9458 EHBP channel binding', 'On -tee models, the local proxy verifies the Intel TDX quote before sealing your prompt and response with HPKE bound to 64-byte report_data.'],
      ['03 · Coding Economics', 'Flat-rate Unlimited plus Member Tiers', `Percentage markups add up in heavy agent loops. Pair $${U_PRICE}/mo Unlimited (${U_STREAMS} streams) with ${TIER_RANGE}.`],
      ['04 · Open Weights & Crypto', 'Uncensored models and x402 billing', `Run abliterated DeepSeek, GLM, Kimi, and Qwen alongside Claude and GPT on one key. Fund without a card via Base USDC, Tron USDT, or x402.`],
    ]),
    fitTitle: 'Where TrustedRouter fits',
    fitBody: 'If your compliance team requires TrustedRouter existing JWS receipt SDKs in Rust, Swift, Go, or Python, or has already approved Google Cloud Confidential Space gateways, TrustedRouter covers those requirements. Check live Intel TDX quote verification status at /verify/ before adopting -tee routes.',
    faq: Object.freeze([
      Object.freeze({ q: 'Does Malibu charge an extra percentage fee for signed receipts?', a: 'No. Live Ed25519-signed receipts and KBF weight verification at malibu.tech/verify/ are included at no surcharge. TrustedRouter charges 5.5% standard and 12% total for managed signed receipts.' }),
      Object.freeze({ q: 'How do the TEE architectures differ?', a: 'TrustedRouter runs its gateway in Confidential Space TEEs with signed JWS proofs. Malibu serves dedicated Intel TDX model routes sealed client-side with RFC 9458 EHBP via npx @malibu-ai/sdk proxy (live status at /verify/).' }),
      Object.freeze({ q: 'Does Malibu also offer a flat-rate coding plan?', a: `Yes. Malibu Unlimited is $${U_PRICE}/seat/mo for ${U_STREAMS} concurrent streams of ${U_MODEL}, alongside non-expiring PAYG credits and Member Tiers.` }),
    ]),
  }),
  Object.freeze({
    slug: 'opencode-go',
    competitor: 'OpenCode Go',
    breadcrumb: 'OpenCode Go',
    title: 'Malibu vs. OpenCode Go',
    description: `Compare Malibu Unlimited ($${U_PRICE}/mo, ${U_STREAMS} streams, no 5-hour cap) and non-expiring PAYG credits against OpenCode Go ($10), Teams ($20/member), and Plus ($40) rolling caps.`,
    lede: `OpenCode Go bundles a rotating roster of coding models at $10/mo (Teams $20/member, Plus $40/mo) with 20% 5-hour and 50% weekly rolling caps. Malibu Unlimited runs ${U_STREAMS} concurrent streams of ${U_MODEL} for $${U_PRICE}/mo with no hard weekly stop, plus non-expiring PAYG credits, uncensored models, and Intel TDX TEE routes on one key.`,
    sources: 'opencode.ai public Go subscription docs and api.malibu.tech/v1/rate-card',
    sourceLinks: Object.freeze([
      Object.freeze({ label: 'opencode.ai', href: 'https://opencode.ai' }),
      Object.freeze({ label: 'api.malibu.tech/v1/rate-card', href: 'https://api.malibu.tech/v1/rate-card' }),
    ]),
    ctaPrimary: Object.freeze({ href: '/unlimited/', label: 'See Malibu Unlimited' }),
    ctaSecondary: Object.freeze({ href: 'https://malibu.tech/docs/integrations/opencode', label: 'OpenCode guide' }),
    modelIds: Object.freeze([
      'deepseek-v4.1-flash-1214',
      'glm-5.3',
      'kimi-k3.1-pro',
    ]),
    proof: Object.freeze([
      Object.freeze({ metric: 'No 5h / weekly stop', desc: 'Unlimited eases heavy days into a slower lane instead of blocking at 20% per 5h or 50% per week.' }),
      Object.freeze({ metric: `${U_STREAMS} streams / $${U_PRICE}`, desc: `Parallel subagents on ${U_MODEL}, up to ${U_TOTAL_STREAMS} streams across ${U_SEATS} seats.` }),
      Object.freeze({ metric: 'One key everywhere', desc: 'Works in OpenCode, Claude Code, Codex CLI, Cline, Cursor, Hermes, and DeepSeek Harness.' }),
      Object.freeze({ metric: 'Ed25519 + TEE option', desc: 'Signed receipts at /verify/, Intel TDX EHBP routes, and uncensored weights on one key.' }),
    ]),
    rows: Object.freeze([
      ['Subscription pricing', `Unlimited Plan: $${U_PRICE}/seat/mo ($${U_TRIAL} ${U_TRIAL_HRS}h trial, $${U_ANNUAL}/yr, or 30d via Base USDC / Tron USDT)`, 'Go $10/mo, Teams $20/member/mo, Plus $40/mo (annual Go ~$9/mo)'],
      ['Rolling window limits', `No 5h or weekly hard stop; ${U_DAILY_UNITS} weighted full-speed units per rolling 24h, then slower lane (no overages)`, '20% of monthly model allowance per 5 hours; 50% per week (resets Mondays 00:00 UTC)'],
      ['Concurrent streams', `${U_STREAMS} concurrent streams per $${U_PRICE} seat (up to ${U_TOTAL_STREAMS} with ${U_SEATS} seats)`, 'Metered against monthly model dollar allowance pool'],
      ['Models covered', `Unlimited covers ${U_MODEL}; same key reaches the full Malibu catalog (Claude, GPT, Gemini, GLM, Kimi, Qwen, uncensored, TEE) on PAYG`, 'Rotating ~30 to 40 coding models (DeepSeek, GLM, Kimi, Qwen, MiniMax); flagship Claude/OpenAI require separate Console PAYG'],
      ['Credit expiration', `Deposited PAYG credits never expire; Member Tiers last ${MEMBER_TIER_WINDOW_DAYS} days (${MIN_DISC} to ${MAX_DISC} off)`, 'Monthly subscription pools reset each billing cycle'],
      ['Privacy & verification', 'Ed25519 KBF verification (/verify/) + Intel TDX TEE routes with RFC 9458 EHBP', 'Intel TDX attestation and EHBP client sealing not documented in the sources checked'],
      ['Free tier & payments', `${FREE_SHORT} free tokens/day (no card); card, Base USDC, Tron USDT, and x402`, `Standing ${FREE_SHORT}/day free uncensored pool not documented in the sources checked`],
    ]),
    highlights: Object.freeze([
      ['01 · Burst Without Lockouts', 'Keep shipping past a 5-hour sprint', `A 20% 5-hour ceiling stops heavy afternoon sessions cold. Malibu Unlimited ($${U_PRICE}/mo) gives ${U_DAILY_UNITS} weighted full-speed units per rolling 24h across ${U_STREAMS} streams, then uses a slower lane without lockouts.`],
      ['02 · Drop-In OpenCode', 'Use OpenCode plus every other coding tool', 'Configure Malibu in opencode.json via @ai-sdk/openai-compatible at https://api.malibu.tech/v1, and keep the same key across Claude Code, Codex CLI, Cline, Cursor, Hermes, and DeepSeek Harness.'],
      ['03 · One Unified Balance', 'No split balance for Claude or GPT', `Call frontier or uncensored models on the same key with non-expiring credits, discounted ${TIER_RANGE} through Member Tiers.`],
      ['04 · Verifiable Inference', 'Ed25519 receipts and Intel TDX TEEs', 'Inspect signed receipts and KBF weight proofs at /verify/, or seal sensitive repos on -tee routes via npx @malibu-ai/sdk proxy.'],
    ]),
    fitTitle: 'Where OpenCode Go fits',
    fitBody: `If you want the lowest flat monthly fee ($10/mo) for steady, lighter sessions across GLM, Kimi, DeepSeek, and Qwen inside OpenCode and rarely hit 20% 5-hour or 50% weekly limits, OpenCode Go costs less upfront. If you burst harder, run ${U_STREAMS} parallel streams, need uncensored weights or hardware TEE enclaves, or want non-expiring credits, Malibu fits better.`,
    faq: Object.freeze([
      Object.freeze({ q: 'Can I use Malibu inside OpenCode?', a: 'Yes. Add Malibu in opencode.json using @ai-sdk/openai-compatible pointed at https://api.malibu.tech/v1, or paste https://malibu.tech/SETUP.md into OpenCode.' }),
      Object.freeze({ q: 'How do rolling limits differ?', a: `OpenCode Go caps usage at 20% per 5 hours and 50% per week. Malibu Unlimited ($${U_PRICE}/mo) has no monthly token cap and moves heavy days past the rolling 24h allowance to a slower lane instead of locking you out.` }),
      Object.freeze({ q: 'Which is cheaper for light solo coding?', a: `If you stay inside OpenCode Go windows under $10/mo, Go costs less upfront than $${U_PRICE}/mo Unlimited. On Malibu, lighter users can start with ${FREE_SHORT} free tokens/day on GLM 5.3 Flash Uncensored or deposit non-expiring PAYG credits.` }),
    ]),
  }),
  Object.freeze({
    slug: 'vercel-token-pass',
    competitor: 'Vercel Token Pass',
    breadcrumb: 'Vercel Token Pass',
    title: 'Malibu vs. Vercel Token Pass',
    description: `Compare Malibu's non-expiring credits, $${U_PRICE}/mo Unlimited Plan (${U_STREAMS} streams), Intel TDX + EHBP enclaves, and uncensored models against Vercel Token Pass ($5 and $20/team/mo).`,
    lede: `Vercel Token Pass adds a shared $100 ($5/team/mo) or $200 ($20/team/mo) monthly expiring allowance with policy ZDR for Vercel AI Gateway teams. Malibu pairs non-expiring PAYG credits and a $${U_PRICE}/mo Unlimited Plan with hardware-attested Intel TDX TEE enclaves, Ed25519 KBF verification, uncensored models, and crypto billing.`,
    sources: 'vercel.com AI Gateway Token Pass docs and api.malibu.tech/v1/rate-card',
    sourceLinks: Object.freeze([
      Object.freeze({ label: 'vercel.com AI Gateway', href: 'https://vercel.com/docs/ai-gateway' }),
      Object.freeze({ label: 'api.malibu.tech/v1/rate-card', href: 'https://api.malibu.tech/v1/rate-card' }),
    ]),
    ctaPrimary: Object.freeze({ href: '/console/keys/', label: 'Get API key' }),
    ctaSecondary: Object.freeze({ href: '/deepseek-coding-plan/', label: 'Compare coding plans' }),
    modelIds: Object.freeze([
      'deepseek-v4.1-flash-1214',
      'glm-5.3-flash-uncensored',
      'kimi-k3.1-pro',
    ]),
    proof: Object.freeze([
      Object.freeze({ metric: 'Credits never expire', desc: 'Every deposited dollar stays spendable vs monthly Token Pass allowances that reset to zero.' }),
      Object.freeze({ metric: 'No monthly cap', desc: `Unlimited ($${U_PRICE}/mo, ${U_STREAMS} streams) queues heavy days instead of returning 429/403 cap errors.` }),
      Object.freeze({ metric: 'Hardware TEE + EHBP', desc: 'Intel TDX enclaves with RFC 9458 sealing and live Ed25519 receipts at /verify/.' }),
      Object.freeze({ metric: 'Uncensored + crypto', desc: `${FREE_SHORT} free tokens/day on GLM 5.3 Flash Uncensored plus Base USDC, Tron USDT, and x402.` }),
    ]),
    rows: Object.freeze([
      ['Pricing tiers', `Unlimited Plan: ${UNLIMITED_SUMMARY}; PAYG from $0 minimum with Member Tiers (${TIER_RANGE})`, 'Token Pass: $5/team/mo ($100 list) · Plus: $20/team/mo ($200 list); requires Vercel Hobby or Pro team'],
      ['5-hour & monthly limits', 'Unlimited has no 5h or monthly token cap (slower lane on heavy days); PAYG runs until balance reaches $0', 'Token Pass ($5): 20% 5-hour cap (429 on scoped keys); Plus ($20): no 5h cap; both return 403 once monthly allowance ends'],
      ['Expiration & rollover', 'Deposited PAYG credits never expire', 'Unused allowance expires each billing period (no rollover)'],
      ['Privacy architecture', 'Intel TDX TEE routes with client-sealed RFC 9458 EHBP + Ed25519 KBF verification (live status at /verify/)', 'Policy-level Zero Data Retention (ZDR) across Vercel AI Gateway and model providers'],
      ['Uncensored weights', 'DeepSeek, GLM, Kimi, and Qwen abliterated variants with instant access', 'Rotating curated selection of stock open-weight models'],
      ['SDK & coding agents', '@malibu-ai/ai-sdk-provider, OpenAI/Anthropic compatible; Claude Code, Codex, Cline, OpenCode, Cursor, Hermes, DeepSeek Harness', 'Native Vercel AI Gateway / CLI integration; Claude Code, Codex, Pi, Cline, Command Code'],
      ['Free tier & payments', `${FREE_SHORT} free tokens/day (no card); card, Base USDC, Tron USDT, and x402`, 'Add-on to Vercel Hobby or Pro team billing'],
    ]),
    highlights: Object.freeze([
      ['01 · No Monthly Expiration', 'Keep every dollar you deposit', `Token Pass allowances vanish at renewal if your team ships less that month. Malibu deposited credits never expire and trigger ${TIER_RANGE} for ${MEMBER_TIER_WINDOW_DAYS} days.`],
      ['02 · Beyond Policy ZDR', 'Hardware-attested TEE plus EHBP', 'When policy ZDR is not enough, route -tee requests through Intel TDX enclaves with RFC 9458 client sealing and verify proofs at /verify/.'],
      ['03 · Uncapped Volume', `${U_STREAMS} concurrent streams without 403 ceilings`, `Heavy agent weeks burn through a $100 or $200 list allowance fast. Malibu Unlimited ($${U_PRICE}/seat/mo) keeps ${U_MODEL} running without 403 stops.`],
      ['04 · Open Weights & Crypto', 'Full catalog with @malibu-ai/ai-sdk-provider', `Use abliterated DeepSeek, GLM, Kimi, and Qwen plus frontier APIs. Start with ${FREE_SHORT} free tokens/day or pay over Base USDC, Tron USDT, or x402.`],
    ]),
    fitTitle: 'Where Vercel Token Pass fits',
    fitBody: 'If your team already deploys on Vercel and wants a $5 or $20/mo shared open-weight allowance wired into Vercel OIDC credentials, Token Pass is strong value inside its $100/$200 monthly list caps. Malibu fits better when you need non-expiring credits, uncapped DeepSeek coding loops, uncensored models, or hardware-attested TEE privacy.',
    faq: Object.freeze([
      Object.freeze({ q: 'Do Vercel Token Pass allowances roll over?', a: 'No. Unused Token Pass ($5/team/mo, $100 list) and Plus ($20/team/mo, $200 list) allowances expire each billing cycle. Malibu deposited PAYG credits never expire.' }),
      Object.freeze({ q: 'How does privacy differ from Vercel Token Pass?', a: 'Vercel Token Pass enforces policy-level ZDR. Malibu adds Intel TDX TEE routes sealed client-side with RFC 9458 EHBP plus Ed25519 KBF verification at malibu.tech/verify/.' }),
      Object.freeze({ q: 'Can I use Malibu with the Vercel AI SDK?', a: 'Yes. Install @malibu-ai/ai-sdk-provider or point any OpenAI-compatible client at https://api.malibu.tech/v1 without needing a Vercel team.' }),
    ]),
  }),
  Object.freeze({
    slug: 'glm-coding-plan',
    competitor: 'GLM Coding Plan',
    breadcrumb: 'GLM Coding Plan',
    title: 'Malibu vs. GLM Coding Plan',
    description: `Compare Malibu's ${FREE_SHORT}/day free GLM 5.3 Flash Uncensored, Member Tiers, $${U_PRICE}/mo Unlimited Plan, and TEE routes against Z.ai GLM Coding Plan Lite ($18), Pro ($80), and Max ($168).`,
    lede: `Z.ai GLM Coding Plan sells GLM-only monthly subscriptions at $18 (Lite), $80 (Pro), and $168 (Max) with dual 5-hour and weekly credit caps and a key separate from its PAYG API. Malibu gives you ${FREE_SHORT} free tokens/day on GLM 5.3 Flash Uncensored, one key for GLM plus DeepSeek, Kimi, Qwen, Claude, and TEE routes, and non-expiring credits.`,
    sources: 'z.ai public GLM Coding Plan docs and api.malibu.tech/v1/rate-card',
    sourceLinks: Object.freeze([
      Object.freeze({ label: 'z.ai', href: 'https://z.ai' }),
      Object.freeze({ label: 'api.malibu.tech/v1/rate-card', href: 'https://api.malibu.tech/v1/rate-card' }),
    ]),
    ctaPrimary: Object.freeze({ href: '/uncensored-glm/', label: 'See Uncensored GLM' }),
    ctaSecondary: Object.freeze({ href: '/console/keys/', label: 'Get API key' }),
    modelIds: Object.freeze([
      'glm-5.3-flash-uncensored',
      'glm-5.3',
      'glm-5.3-uncensored',
    ]),
    proof: Object.freeze([
      Object.freeze({ metric: `${FREE_SHORT} free GLM / day`, desc: 'GLM 5.3 Flash Uncensored on the Apple Silicon pool with no card or subscription.' }),
      Object.freeze({ metric: 'One key, full catalog', desc: 'No split between a coding-plan key and a developer API key. Mix GLM, DeepSeek, Kimi, Qwen, and Claude.' }),
      Object.freeze({ metric: `Member Tiers (${MIN_DISC}-${MAX_DISC})`, desc: 'Covers both GLM 5.3 and GLM 5.3 Uncensored; deposited credits never expire.' }),
      Object.freeze({ metric: 'Ed25519 + Intel TDX', desc: 'Live KBF weight verification at /verify/ and hardware-attested TEE routes via EHBP.' }),
    ]),
    rows: Object.freeze([
      ['Monthly tiers', `Free tier + PAYG; Member Tiers (${TIER_RANGE}, ${MEMBER_TIER_WINDOW_DAYS}d); Unlimited Plan $${U_PRICE}/mo (${U_STREAMS} streams, ${U_MODEL})`, 'Lite $18/mo, Pro $80/mo, Max $168/mo (quarterly ~20% off, annual ~30% off)'],
      ['Credit quotas & windows', 'PAYG credits never expire; Unlimited has no 5h or weekly hard-stop cap (slower lane on heavy days)', 'Lite 2,000/5h & 10,000/wk; Pro 12,000/5h & 60,000/wk; Max 28,000/5h & 140,000/wk; unused credits expire'],
      ['Models included', 'GLM 5.3 Flash Uncensored, GLM 5.3, GLM 5.3 Uncensored, plus DeepSeek, Kimi, Qwen, Claude, GPT, and TEE routes', 'Stock GLM-5.4, GLM-5.3, and GLM-5.3-Flash only (no DeepSeek, Kimi, Claude, or uncensored variants)'],
      ['Off-peak pricing', 'Flat published live rates around the clock (no timezone window to track)', '50% credit discount outside Mon-Fri 14:00-18:00 UTC+8; optional add-on credit packs'],
      ['API key separation', 'Single mp_* key for coding tools, app API traffic, PAYG, and Unlimited', 'Coding-plan subscription key is separate from standard metered Z.ai developer API balance'],
      ['MCP & extra tools', 'Standard OpenAI/Anthropic tools and function calling across coding tools', 'Includes Z.ai MCP tools (Web Search, Vision Understanding, Web Reader, Zread)'],
      ['Privacy & verification', 'Ed25519 KBF verification (/verify/) + Intel TDX TEE routes with RFC 9458 EHBP', 'Intel TDX attestation and EHBP client sealing not documented in the sources checked'],
      ['Free tier & payments', `${FREE_SHORT} free tokens/day (no card); card, Base USDC, Tron USDT, and x402`, 'Paid plans only; optional credit packs'],
    ]),
    highlights: Object.freeze([
      ['01 · Free + Uncensored GLM', 'Try GLM 5.3 Flash Uncensored free daily', `Signed-in accounts get ${FREE_TOKENS} free tokens per UTC day on glm-5.3-flash-uncensored. Step up to glm-5.3 or glm-5.3-uncensored with ${MIN_DISC} to ${MAX_DISC} Member Tier discounts.`],
      ['02 · One Key, No Splits', 'Stop juggling separate plan and API keys', `Mixing a Z.ai Coding Plan key with metered API calls triggers balance errors. One Malibu mp_* key covers coding tools, backend API traffic, $${U_PRICE}/mo Unlimited, and non-expiring credits.`],
      ['03 · Multi-Model Routing', 'Switch out of GLM whenever a task needs it', 'Route bulk edits to DeepSeek V4.1 Flash 1214, architecture to Claude Sonnet or Kimi K3.1 Pro, and long-context prompts to Qwen 4 35B Uncensored on the same balance.'],
      ['04 · Verifiable Privacy', 'Ed25519 receipts and Intel TDX TEE routes', 'Verify signed receipts and KBF proofs at /verify/, or route sensitive prompts to -tee enclaves over RFC 9458 EHBP via npx @malibu-ai/sdk proxy.'],
    ]),
    fitTitle: 'Where GLM Coding Plan fits',
    fitBody: 'If you code solely with stock GLM-5.4 and GLM-5.3, work mainly outside peak hours (Mon-Fri 14:00-18:00 UTC+8) to catch the 50% credit discount, and want Z.ai bundled MCP Web Search, Vision, Web Reader, and Zread tools, GLM Coding Plan fits neatly. Malibu fits better for free daily GLM, uncensored weights, non-expiring multi-model credits, or hardware TEE privacy.',
    faq: Object.freeze([
      Object.freeze({ q: 'Can I use GLM 5.3 Flash without a subscription on Malibu?', a: `Yes. Signed-in accounts get ${FREE_TOKENS} free tokens per UTC day on glm-5.3-flash-uncensored (Apple Silicon pool) with no card. GLM 5.3 and GLM 5.3 Uncensored bill from non-expiring credits discounted ${MIN_DISC} to ${MAX_DISC} by Member Tiers.` }),
      Object.freeze({ q: 'Do I need separate keys for a coding plan and API calls?', a: 'No. One Malibu mp_* key covers Unlimited, non-expiring PAYG credits, Member Tiers, uncensored models, and TEE routes. Z.ai separates its coding-plan key from its metered API balance.' }),
      Object.freeze({ q: 'How do Z.ai quotas compare to Malibu Unlimited?', a: `Z.ai offers Lite ($18/mo: 2,000/5h, 10,000/wk), Pro ($80/mo: 12,000/5h, 60,000/wk), and Max ($168/mo: 28,000/5h, 140,000/wk) with unused credits expiring. Malibu Unlimited is $${U_PRICE}/seat/mo for ${U_STREAMS} concurrent streams of ${U_MODEL} with no monthly cap.` }),
    ]),
  }),
]);
