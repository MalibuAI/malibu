---
title: Best Uncensored AI Models for SillyTavern and Janitor AI
description: Connect SillyTavern or Janitor AI to uncensored models at api.malibu.tech/v1, compare DeepSeek V4.1 and GLM 5.3 pricing, and pick TEE or pool routes.
directAnswer: Connect SillyTavern to https://api.malibu.tech/v1 (or Janitor AI to Custom Proxy / Other OpenAI API) with your Malibu API key (mp_...), then pick DeepSeek V4.1 Flash 1214 Uncensored (Fast) or Qwen 4 35B Uncensored for 1M-context roleplay or GLM 5.3 Flash Uncensored to start on the free daily pool allowance.
updated: 2026-12-13
verifiedAt: 2026-12-13
breadcrumb: SillyTavern & Janitor AI
ctaLabel: Create free API key
ctaHref: /console/keys/
faq: [{"q":"What API URL do SillyTavern and Janitor AI use for Malibu?","a":"In SillyTavern set the Custom (OpenAI-compatible) endpoint URL to https://api.malibu.tech/v1. In Janitor AI select OpenAI -> Custom Proxy / Other OpenAI API with https://api.malibu.tech/v1/chat/completions (or https://api.malibu.tech/v1 if your UI appends /chat/completions) and pass your Malibu mp_* API key."},{"q":"Which uncensored model fits long SillyTavern character cards and lorebooks?","a":"DeepSeek V4.1 Flash 1214 Uncensored (Fast) and Qwen 4 35B Uncensored both support 1M-token context windows with discounted cached input pricing, keeping long character sheets and World Info entries affordable across multi-turn chats."},{"q":"Can I run SillyTavern prompts inside confidential hardware TEE enclaves?","a":"Yes. Select deepseek-v4.1-flash-1214-uncensored-tee in your model field to route prompts inside attested Intel TDX / TEE enclaves inspectable at malibu.tech/verify."}]
related: [{"href":"/docs/guides/sillytavern","title":"SillyTavern Setup Guide","description":"Step-by-step endpoint settings and recommended weights for SillyTavern Chat Completion."},{"href":"/docs/guides/janitor-ai","title":"Janitor AI Proxy Guide","description":"Custom Proxy URL, model IDs, and tuning settings for Janitor AI."},{"href":"/uncensored/","title":"Uncensored AI Hub & Instant Demo","description":"Test non-TEE Apple Silicon pool weights in the browser before signing up."},{"href":"/verify/","title":"TEE Verification Center","description":"Inspect live Intel TDX attestation quotes, EHBP keys, and Confined ZDR proofs."}]
---

# Best Uncensored AI Models for SillyTavern and Janitor AI

Desktop roleplay frontends like **SillyTavern** and web character clients like **Janitor AI** let you supply your own OpenAI-compatible API endpoint instead of relying on heavily filtered consumer chat apps. Because these clients send full character cards, lorebooks, author notes, and long multi-turn dialogue in every request, you need models with large context windows, prompt cache discounts, and predictable instruction adherence.

Malibu exposes an OpenAI Chat Completions API at `https://api.malibu.tech/v1` with both free-allowance Apple Silicon pool models and pay-per-token hardware TEE routes.

## Quick Endpoint Settings (Both Clients)

In **SillyTavern** (`API Connections -> Chat Completion -> Custom (OpenAI-compatible)`):

- **Custom Endpoint (Base URL):** `https://api.malibu.tech/v1`
- **Custom API Key:** Your `mp_*` key from [Console API Keys](/console/keys/)
- **Streaming:** Enabled under User Settings

In **Janitor AI** (`API Settings -> OpenAI -> Custom Proxy / Other OpenAI API`):

- **Other API / Proxy URL:** `https://api.malibu.tech/v1/chat/completions` (or `https://api.malibu.tech/v1` if your interface appends `/chat/completions`)
- **API Key:** Your `mp_*` key from [Console API Keys](/console/keys/)
- **Context Length:** Match the chosen model limit in the live table below (200K context on GLM 5.3 Flash Uncensored; 1M context on DeepSeek V4.1 Flash 1214 Uncensored (Fast) and Qwen 4 35B Uncensored)

For exact field-by-field instructions, open the [SillyTavern documentation](/docs/guides/sillytavern) or [Janitor AI documentation](/docs/guides/janitor-ai).

## Recommended Uncensored Weights by Use Case

- **Zero-Cost Starter Roleplay ([GLM 5.3 Flash Uncensored](/models/glm-5.3-flash-uncensored/)):** Apple Silicon pool model included in the 1,000,000 free daily tokens quota for new GitHub or wallet accounts, testable right away in the [browser demo](/uncensored/#instant-try).
- **Large Lorebooks & 1M Context ([DeepSeek V4.1 Flash 1214 Uncensored (Fast)](/models/deepseek-v4.1-flash-uncensored/)):** Long-context creative prose with cached input rates listed in the live table below so recurring character cards stay low cost.
- **Balanced Dialogue & System Prompt Adherence ([Qwen 4 35B Uncensored](/models/qwen-4-35b-uncensored/)):** Steady formatting and instruction following over long multi-character contexts.
- **Hardware-Isolated Private Roleplay ([DeepSeek V4.1 Flash 1214 Uncensored TEE](/models/deepseek-v4.1-flash-1214-uncensored-tee/)):** Billed on its separate confidential TEE rate schedule in the live table below; executes inside attested Intel TDX / TEE enclaves inspectable at [malibu.tech/verify](/verify/).

## Live Uncensored Models & Pricing

<!--live:uncensored-table-->

## Practical Tips for SillyTavern & Janitor AI

1. **Enable Prompt Caching on Long Cards:** Keeping your static character card and system prompt unchanged at the top of each request lets Malibu apply cached input rates on supported models across multi-turn threads.
2. **Keep Temperature & Token Caps Practical:** Start around temperature `0.8` to `1.0` for fiction and cap `max_tokens` (such as `1024` or `2048`) so single turns finish predictably.
3. **Separate Confidential vs. Pool Routes:** Community Apple Silicon pool weights offer the 1M/day starter allowance and run in operator Mac RAM; pick a `-tee` SKU whenever sessions require hardware enclave isolation ([Verify Center](/verify/)). Standard legal boundaries (CSAM and illegal harm) still apply under [Terms](/terms/).
4. **Check Pay-As-You-Go vs. Malibu Plans:** Unspent Base USDC credits do not expire at month-end, and frequent roleplay users can cut per-token rates via [Malibu Plans](/plans/) tiers from `$9` to `$149`.
