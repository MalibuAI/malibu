---
title: Uncensored AI Models & Developer API
description: Compare uncensored and abliterated AI models on Malibu. Get 1M free API tokens/day, hardware Intel TDX privacy routes, and transparent pricing.
directAnswer: Malibu routes open-weight uncensored and abliterated models (including DeepSeek V4.1 Flash Uncensored, GLM 5.3 Flash Uncensored, and Kimi K3.1 Pro Uncensored) over one OpenAI and Anthropic-compatible API at api.malibu.tech/v1, starting at 1,000,000 free tokens per day with optional Intel TDX TEE verification.
updated: 2026-12-25
verifiedAt: 2026-12-25
breadcrumb: Hub
ctaLabel: Get free API key
ctaHref: /console/keys/
faq: [{"category":"Models","q":"What uncensored AI models can I use on Malibu right now?","a":"Malibu serves abliterated and uncensored variants of DeepSeek V4.1 Flash Uncensored, DeepSeek V4.1 Flash 1214 Uncensored TEE, GLM 5.3 Flash Uncensored, Kimi K3.1 Pro Uncensored, and Qwen 4 35B Uncensored alongside frontier models on a single API key and browser chat."},{"category":"Free Tier","q":"Do uncensored AI models on Malibu include a free tier?","a":"Yes. You can test GLM 5.3 Flash Uncensored right in the hero composer without signing up, or mint an instant API key for 1,000,000 free tokens per UTC day across available standard Apple Silicon pool models with no credit card required."},{"category":"Pricing","q":"How do Member Tiers and non-expiring credits work?","a":"Starter ($9), Builder ($19), Pro ($49), and Max ($149) are set by paid deposits (Base USDC, Tron USDT, or card) in the last 30 days and take 5% to 12% off live pay-as-you-go rates on 11 covered models for 30 days while keeping 100% of your deposit spendable forever as universal credits across every model. Pay-per-request x402 is also supported."},{"category":"Clients & API","q":"Which apps, coding agents, and SDKs work with Malibu?","a":"Malibu exposes standard OpenAI (/v1/chat/completions) and Anthropic (/v1/messages) endpoints at api.malibu.tech. Point Claude Code, Cursor, Cline, OpenCode, SillyTavern, Janitor AI, or any OpenAI SDK at your mp_* key with zero proxy binary."},{"category":"Privacy","q":"How does privacy differ between TEE routes, local Mac, and community pool routes?","a":"Confidential TEE routes execute inside hardware-attested Intel TDX and NVIDIA Confidential Compute enclaves with RFC 9458 EHBP encryption and Confined ZDR proofs verifiable at malibu.tech/verify. Local chat in Malibu.app stays on your Mac. Standard Apple Silicon pool routes run in operator Mac memory and are labeled separately."},{"category":"Policy","q":"What content policies apply to uncensored models?","a":"Uncensored weights remove arbitrary moralizing, creative-writing blocks, and dual-use security refusals, not legal boundaries. CSAM, non-consensual sexual content involving real individuals, actionable instructions for physical violence, and unauthorized cyberattacks remain prohibited under our Terms of Service."}]
related: [{"href":"/uncensored/what-is-uncensored-ai/","title":"What Is Uncensored AI?","description":"How refusal suppression differs from base checkpoints, instruction fine-tuning, and safety boundaries."},{"href":"/uncensored/abliterated-vs-uncensored/","title":"Abliterated vs. Uncensored Models","description":"Why orthogonal weight ablation preserves coding and reasoning benchmarks better than brute-force fine-tunes."},{"href":"/uncensored/free-uncensored-ai-api/","title":"Free Uncensored AI API (1M Tokens/Day)","description":"Call api.malibu.tech/v1 without a credit card using Google, GitHub, or wallet sign-in."},{"href":"/uncensored/private-tee-uncensored-ai/","title":"Private Hardware TEE Uncensored AI","description":"Verify Intel TDX attestation quotes, RFC 9458 EHBP encryption, and Confined ZDR proofs at /verify/."},{"href":"/uncensored/crypto-usdc-x402-ai-api/","title":"Pay with USDC, USDT or x402","description":"Fund non-expiring credits with Base USDC or Tron USDT, or pay per request in USDC over HTTP 402."},{"href":"/uncensored/deepseek-v41-uncensored-vs-glm-53-uncensored/","title":"DeepSeek V4.1 vs. GLM 5.3 Uncensored","description":"Compare 1M free Apple Silicon pool access, pay-as-you-go rates, and TEE isolation across both families."},{"href":"/uncensored/qwen-4-35b-uncensored-vs-deepseek-v41-uncensored/","title":"Qwen 4 35B vs. DeepSeek V4.1 Uncensored","description":"Compare $0.72 vs $0.56 pay-as-you-go output rates, Member Tier discounts, and workload selection."}]
guideSummaries: {"Why Teams Use Malibu":"Fewer false refusals, with the privacy and cost of every route shown up front.","Live Uncensored Models & Pricing":"Prices refresh on every site build, with free JSON and CSV feeds.","Choosing Between Uncensored Route Tiers":"On your Mac, in a hardware enclave, or on the lower-cost community pool.","Quickstart: First Uncensored API Call in 30 Seconds":"One curl command, plus the setup for Claude Code, Cline and Cursor.","Pricing Structure: Free Allowance, Non-Expiring Credits & Member Tiers":"1M free tokens a day, credits that never expire, and up to 12% off 11 covered models.","Policy & Responsible Use":"What uncensored weights allow, and what stays prohibited."}
---

# Uncensored AI Models & Developer API

## Why Teams Use Malibu

Teams building defensive security tooling, mature interactive fiction, compliance red-teaming suites, and domain research frequently hit false-positive refusals on standard hosted APIs. Malibu solves this by serving curated uncensored and abliterated open-weight models behind a standard OpenAI and Anthropic interface at `https://api.malibu.tech/v1`, while making every route's privacy boundary and token cost explicit before you send a byte.

Instead of hiding routing mechanics or locking credits behind expiring monthly subscriptions, every model on Malibu publishes exact per-million-token rates, cached input discounts, context windows, and its hardware execution tier directly in our catalog and machine-readable pricing feeds.

## Live Uncensored Models & Pricing

The live models table updates during every site build from live router state and published rate cards. Click any model name to inspect its full parameter specs, code snippets, cached pricing, and live availability.

<!--live:uncensored-table-->

Prefer machine-readable discovery for routing scripts or coding agents? Fetch live pricing and health JSON anytime without authentication:

- Normalized price index: [pricing-index.json](/pricing-index.json) and [pricing-index.csv](/pricing-index.csv)
- Live model availability and capabilities: [model-health.json](/model-health.json)
- Agent model summary: [llms-full.txt](/llms-full.txt)
- Provider comparisons: [Compare Malibu vs. other AI routers and cloud APIs](/vs/)

## Choosing Between Uncensored Route Tiers

Not every workload has the same threat model or cost sensitivity. Malibu separates execution into three transparent tiers so you never have to guess where a prompt is processed:

1. **Local Mac execution in Malibu.app:** When using local chat on your own Mac in Malibu.app, prompts remain on-device with zero external inference transit (see [Privacy Policy](/privacy/); Mac node operators can also host pool models at [Host a Mac](/host/)).
2. **Confidential Hardware TEE routes:** Models marked TEE (such as DeepSeek V4.1 Flash 1214 Uncensored TEE) terminate inside hardware-attested Intel TDX and NVIDIA Confidential Compute environments with RFC 9458 EHBP request body encryption and Confined Zero Data Retention (ZDR) Tier 1 and Tier 2 protections. Live attestation quotes, HPKE keys, and replay verification commands are public at [malibu.tech/verify](/verify/).
3. **Standard Apple Silicon pool routes:** High-throughput community and fleet nodes run MLX models at lower cost and power the 1,000,000 free daily tokens tier. Prompts on community pool routes process in the host Mac's memory rather than a hardware enclave, so do not submit regulated secrets or PII to non-TEE community routes.

## Quickstart: First Uncensored API Call in 30 Seconds

Any OpenAI SDK or HTTP client works by pointing `base_url` at `https://api.malibu.tech/v1` and passing a `mp_*` key from [Console API Keys](/console/keys/) or the [agent setup prompt](/SETUP.md).

```bash
curl https://api.malibu.tech/v1/chat/completions \
  -H "Authorization: Bearer $MALIBU_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "deepseek-v4.1-flash-uncensored",
    "messages": [
      {"role": "user", "content": "Explain SSRF bypass techniques against metadata endpoints and show Nginx mitigation rules."}
    ]
  }'
```

For coding agents that prefer Anthropic's SDK format (`Claude Code`, `Cline`, `Cursor`, `OpenCode`), point `ANTHROPIC_BASE_URL` at `https://api.malibu.tech` and pass the same `mp_*` key. No proxy binary, wrapper daemon, or custom transport library is required.

No key yet? Send a test prompt to available non-TEE Apple Silicon weights without creating an account:

<!--live:instant-try-->

## Pricing Structure: Free Allowance, Non-Expiring Credits & Member Tiers

- **Free Daily Allowance:** Eligible Google, GitHub, and Phantom or EVM wallet accounts receive 1,000,000 free tokens per UTC day (combined input + output) on available standard Apple Silicon pool models without adding a card.
- **Pay-As-You-Go Universal Credits:** Fund your account by card, USDT on Tron (TRC-20, $5 minimum), or USDC on Base (0 gas via EIP-3009), or pay per individual request in Base USDC over x402 at `https://x402.malibu.tech/v1/chat/completions`. Account credits never expire.
- **Member Tiers (Starter, Builder, Pro, Max):** Paid deposits of $9, $19, $49, or $149 in the last 30 days (Base USDC, Tron USDT, or card) take 5%, 8%, 10%, or 12% off live pay-as-you-go rates on 11 covered models, including `deepseek-v4.1-flash-1214-uncensored`, `glm-5.3-uncensored`, and `qwen-4-35b-uncensored`, with nothing to subscribe to. Every cent of your deposit stays 100% spendable as non-expiring universal credits across every model in the catalog, including TEE routes and frontier models. See [Member Tiers](/plans/) for exact tier math.

## Policy & Responsible Use

Uncensored weights remove arbitrary moralizing, creative-writing blocks, and dual-use security refusals, not legal boundaries. CSAM, non-consensual sexual content involving real individuals, actionable instructions for physical violence, and automated cyberattacks against unauthorized systems remain prohibited under our [Terms of Service](/terms/).
