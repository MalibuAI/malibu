---
title: Best Uncensored AI Models for SillyTavern and Janitor AI
description: Connect SillyTavern or Janitor AI to uncensored models at api.malibu.tech/v1, compare DeepSeek V4.1 and GLM 5.3 pricing, and pick TEE or pool routes.
directAnswer: Connect SillyTavern or Janitor AI as a custom OpenAI-compatible endpoint pointing to https://api.malibu.tech/v1 with your Malibu API key (mp_...), then pick DeepSeek V4.1 Flash Uncensored or Qwen 4 35B Uncensored for 1M-context roleplay or GLM 5.3 Flash Uncensored to start free.
updated: 2026-12-13
verifiedAt: 2026-12-13
breadcrumb: SillyTavern & Janitor AI
ctaLabel: Create free API key
ctaHref: /console/keys/
faq: [{"q":"What API URL do SillyTavern and Janitor AI use for Malibu?","a":"Set the Custom OpenAI-compatible API endpoint URL to https://api.malibu.tech/v1 and paste your Malibu API key (mp_...) as the Bearer API key."},{"q":"Which uncensored model is best for long SillyTavern character cards and lorebooks?","a":"DeepSeek V4.1 Flash Uncensored and Qwen 4 35B Uncensored both support 1M-token context windows with prompt caching, keeping large multi-character histories and World Info entries intact."},{"q":"Can I run SillyTavern prompts inside confidential hardware TEE enclaves?","a":"Yes. Select deepseek-v4.1-flash-uncensored-tee in your SillyTavern or Janitor AI model field to route inference through attested Intel TDX and NVIDIA TEE enclaves verifiable at malibu.tech/verify."}]
related: [{"href":"/docs/guides/sillytavern","title":"SillyTavern Setup Guide","description":"Step-by-step screenshots and endpoint settings for SillyTavern Chat Completion."},{"href":"/docs/guides/janitor-ai","title":"Janitor AI Proxy Guide","description":"Reverse proxy URL, model IDs, and streaming toggles for Janitor AI."},{"href":"/uncensored/","title":"Uncensored AI Hub & Instant Demo","description":"Test non-TEE Apple Silicon pool weights in the browser before signing up."},{"href":"/verify/","title":"TEE Verification Center","description":"Inspect live Intel TDX attestation quotes, EHBP keys, and Confined ZDR proofs."}]
---

# Best Uncensored AI Models for SillyTavern and Janitor AI

Desktop roleplay frontends like **SillyTavern** and web character clients like **Janitor AI** let you supply your own OpenAI-compatible API endpoint instead of relying on heavily filtered consumer chat apps. Because these apps send full character cards, lorebooks, author notes, and long multi-turn dialogue in every request, you need models with long context windows, cached input discounts, and predictable refusal behavior.

Malibu exposes an OpenAI Chat Completions API at `https://api.malibu.tech/v1` with both free-allowance Apple Silicon pool models and pay-per-token hardware TEE routes.

## Quick Endpoint Settings (Both Clients)

In SillyTavern (`API Connections -> Chat Completion -> Custom (OpenAI-compatible)`) or Janitor AI (`API Settings -> OpenAI -> Reverse Proxy`):

- **Base URL:** `https://api.malibu.tech/v1`
- **API Key:** Your `mp_...` key from [Console API Keys](/console/keys/)
- **Streaming:** Enabled (`stream: true`)
- **Context Length:** Match the chosen model limit (`200K` for GLM 5.3 Flash Uncensored; up to `1M` for DeepSeek V4.1 Flash Uncensored and Qwen 4 35B Uncensored)

For exact field-by-field screenshots and troubleshooting tips, open the [SillyTavern documentation](/docs/guides/sillytavern) or [Janitor AI documentation](/docs/guides/janitor-ai).

## Recommended Uncensored Weights by Use Case

- **Zero-Cost Starter Roleplay ([GLM 5.3 Flash Uncensored](/models/glm-5.3-flash-uncensored/)):** `200K` context on Apple Silicon pool slots, included in the free daily token allowance for new keys and testable right away in the [browser demo](/uncensored/#instant-try).
- **Large Lorebooks & 1M Context ([DeepSeek V4.1 Flash Uncensored](/models/deepseek-v4.1-flash-uncensored/)):** Fast creative prose with cached input pricing so recurring character definitions and memory summaries stay cheap over long sessions.
- **Balanced Dialogue & System Prompt Adherence ([Qwen 4 35B Uncensored](/models/qwen-4-35b-uncensored/)):** `1M` context window with steady formatting when using strict JSON lore triggers or structured response templates.
- **Hardware-Isolated Private Roleplay ([DeepSeek V4.1 Flash Uncensored TEE](/models/deepseek-v4.1-flash-uncensored-tee/)):** Billed on its separate confidential TEE rate schedule in the live table below; executes inside attested Intel TDX / NVIDIA Confidential Compute enclaves verifiable at [malibu.tech/verify](/verify/).

## Live Uncensored Models & Pricing

<!--live:uncensored-table-->

## Practical Tips for SillyTavern & Janitor AI

1. **Enable Prompt Caching on Long Cards:** SillyTavern keeps system prompts and World Info entries stable at the top of the prompt prefix, allowing Malibu's cached input rate to cut costs on long multi-turn threads.
2. **Use Sticky Conversations:** Standard SillyTavern single-session chats keep consistent prefix ordering, whereas regenerating five swipes in a row benefits most from lower temperature (`0.7` to `0.85`) and `top_p` around `0.95`.
3. **Separate Confidential vs. Pool Routes:** Apple Silicon pool weights offer a free daily starter allowance and execute in host memory; pick `-tee` model IDs whenever you require hardware-isolated zero-data-retention guarantees.
4. **Check Pay-As-You-Go vs. Malibu Plans:** All Pay-As-You-Go usage bills per token with non-expiring universal credits funded via Base USDC or x402, and heavy daily users can compare discounted [Malibu Plans](/plans/) tiers from `$9` to `$149`.
