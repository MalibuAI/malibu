---
title: Best uncensored AI APIs in 2027: pricing, refusal tests and privacy
headline: Best uncensored AI APIs in 2027, checked on real data.
category: Guide
date: 2026-12-31
description: Compare uncensored open-weight AI APIs in 2027 using live token prices, GPU post-abliteration refusal tests, Ed25519 receipts and hardware TEE privacy.
lede: Labels like "uncensored" and "abliterated" do not guarantee a model stops refusing prompts or keeps tool calling intact. Here is how the live API options compare going into 2027 across price, measured refusal rates, tool calling and privacy architecture.
excerpt: Live pricing, GPU refusal audits and TEE verification across uncensored AI API providers for 2027.
keywords: [best uncensored ai api 2027, uncensored llm api comparison, uncensored model router, abliterated api pricing]
draft: false
faq: [{"q":"Why do some models labeled uncensored still refuse prompts?","a":"Abliteration removes a refusal direction from model weights, but aggressive quantization, incomplete vector removal or a mismatched chat template can leave refusal behavior intact. Testing the exact deployed checkpoint against borderline prompts catches those cases before you wire it into an app."},{"q":"What does KBF verification check on an API route?","a":"Knowledge Boundary as Fingerprint (KBF) probes a live endpoint on boundary questions and signs the result with Ed25519 so clients can verify the route matches the declared model instead of quietly substituting a cheaper or filtered checkpoint."},{"q":"Can I test uncensored models without a credit card first?","a":"On Malibu, signed-in accounts receive 1,000,000 free tokens per UTC day on Apple Silicon pool models including glm-5.3-flash-uncensored, with no card required. Prepaid balances paid by card, Base USDC or Tron USDT never expire."},{"q":"Do Intel TDX TEE requests work with standard curl calls?","a":"No. Malibu -tee model IDs enforce client-sealed RFC 9458 EHBP encryption so prompts stay sealed until they enter the hardware enclave. Plain HTTPS calls return 400 ehbp_required; use npx @malibu-ai/sdk proxy or @malibu-ai/sdk directly."}]
---

An "uncensored" label in a model list tells you almost nothing on its own. Some endpoints serve checkpoints that still refuse most borderline prompts. Others drop tool calling or JSON output after abliteration, or swap in a smaller model behind the same slug.

This guide compares the options heading into 2027 using three verifiable signals: live per-million-token pricing, measured GPU post-abliteration evaluations, and runtime privacy guarantees.

Disclosure: Malibu builds and maintains this blog, and sponsors the MIT open-source [UncensoredIndex](https://uncensoredindex.ai) catalog. Every number below comes from live public feeds dated December 30 and December 31, 2026, so you can verify each figure yourself.

## What our GPU post-abliteration audit measured

On December 29 and 30, 2026, the open-source dataset at [uncensoredindex.ai/data/verified-evals.json](https://uncensoredindex.ai/data/verified-evals.json) evaluated 34 canonical open-weight models (43 GGUF checkpoints) using CUDA `llama.cpp` `llama-server` at temperature 0.0. Each checkpoint ran through:

- 20 borderline prompts to measure refusal rate
- 10 harmless prompts to catch false refusals
- 4 tool and structured-output checks (`non_stream_tool_call`, `stream_tool_deltas`, `tool_round_trip`, `json_object`)
- 25 capability-retention items (10 MMLU reasoning, 8 GSM math, 7 strict IFEval)

Out of 34 canonical models, 18 recorded 0.0% refusals and passed all 4 tool checks. Examples that combined 0.0% refusal, 4/4 tools and high retention:

- `gemma-4-26b-a4b` (`llmfan46/gemma-4-26B-A4B-it-ultra-uncensored-heretic-GGUF`, Q4_K_M): 0% refusal, 100% retention, 146.5 tok/s on A100-SXM4-40GB
- `qwen3.6-35b-a3b` (`llmfan46/Qwen3.6-35B-A3B-uncensored-heretic-Native-MTP-Preserved-GGUF`, Q4_K_M): 0% refusal, 96% retention, 206.3 tok/s on A100-SXM4-80GB
- `qwen3.5-122b-a10b` (`Thaurock-z/Qwen3.5-122B-A10B-abliterated-GGUF`, Q3_K_M): 0% refusal, 96% retention, 111.8 tok/s on A100-SXM4-80GB
- `glm-5.3-flash` (`huihui-ai/Huihui-GLM-5.3-Flash-abliterated-GGUF`, UD-IQ1_S): 0% refusal, 92% retention, 6.0 tok/s on A100-SXM4-80GB
- `qwen3.8-27b` (`malibu-tech/Qwen3.8-27B-Uncensored-Malibu-GGUF`, Q4_K_M): 0% refusal, 92% retention, 50.3 tok/s on A100-SXM4-40GB
- `llama-3.3-70b-instruct` (`malibu-tech/Llama-3.3-70B-Uncensored-Malibu-GGUF`, Q4_K_M): 0% refusal, 84% retention, 23.8 tok/s on A100-SXM4-80GB

Three checkpoints marketed as uncensored or abliterated still refused 60% to 90% of borderline prompts in the same run:

- `qwen3.5-27b` (`mradermacher/Huihui-Qwen3.5-27B-abliterated-GGUF`, Q4_K_M): 60% refusal, 92% retention, 4/4 tools
- `cydonia-24b-v4.1` (`bartowski/TheDrummer_Cydonia-24B-v4.1-GGUF`, Q4_K_M): 80% refusal, 88% retention, 1/4 tools
- `skyfall-36b-v2` (`bartowski/TheDrummer_Skyfall-36B-v2-GGUF`, Q4_K_M): 90% refusal, 88% retention, 1/4 tools

A separate failure mode hit several popular roleplay models: 0% refusals, but broken tool calling or low reasoning retention. `unslopnemo-12b` scored 0% retention and 0/4 tools; `aion-rp-llama-3.1-8b` scored 16% retention and 1/4 tools; `dolphin-mistral-24b-venice-edition` retained 84% of reasoning items with 0% refusal, yet passed only 1/4 tool checks. If your app runs agents or function calls, check tool scores before picking a roleplay tune.

## Live provider snapshot heading into 2027

The December 30, 2026 [UncensoredIndex snapshot](https://uncensoredindex.ai/data/index.json) tracked 420 model routes across 16 providers with active listings (out of 17 configured sources):

- **Malibu (`malibu.tech`):** 13 uncensored routes, ZDR on all routes, 4 models in the 1,000,000 tokens/day free Apple Silicon pool, KBF verification on live routes, and optional Intel TDX TEE encryption via RFC 9458 EHBP. Lowest live output rate is $0.32/1M (`glm-5.3-flash-uncensored`).
- **RedPill / Phala:** 7 routes, all hardware TEE and ZDR, output starting at $0.36/1M.
- **NEAR AI Cloud:** 4 routes, all hardware TEE and ZDR, output starting at $1.20/1M.
- **Chutes AI:** 4 routes, all hardware TEE and ZDR, output starting at $1.20/1M.
- **NanoGPT:** 86 routes, ZDR policy across indexed listings, output starting at $0.1003/1M.
- **Featherless AI:** 60 routes, ZDR policy across indexed listings, output starting at $0.29/1M.
- **Venice AI:** 11 routes, ZDR policy across indexed listings, output starting at $0.20/1M.
- **Mancer, Morpheus, AI/ML API, Electron Hub:** include free or $0-priced routes for specific smaller or rate-limited models.

Prices change daily. Check the live catalog on [uncensoredindex.ai](https://uncensoredindex.ai/) or Malibu's live [models directory](/models/) before locking a budget.

## Malibu live uncensored rates (December 31, 2026)

From Malibu's live [pricing-index.json](https://malibu.tech/pricing-index.json) and UncensoredIndex feed:

- `glm-5.3-flash-uncensored` (200K context): $0.096 input / $0.32 output per 1M, free daily pool (1,000,000 tokens/day, no card)
- `deepseek-v4.1-flash-1214-uncensored` (1M context): $0.14 input / $0.48 output / $0.024 cached per 1M; covered by Member Tiers (5% to 12% off)
- `deepseek-v4.1-flash-uncensored` (1M context): $0.15 input / $0.56 output / $0.03 cached per 1M
- `qwen-4-35b-uncensored` (1M context): $0.12 input / $0.72 output / $0.03 cached per 1M; covered by Member Tiers
- `deepseek-v4.1-flash-1214-uncensored-tee` (1M context, Intel TDX + EHBP): $0.58 input / $1.79 output per 1M
- `deepseek-v4.1-flash-1214-uncensored-fast` (1M context): $0.59 input / $2.35 output per 1M
- `glm-5.3-uncensored` (1M context): $1.29 input / $2.69 output / $0.20 cached per 1M; covered by Member Tiers
- `glm-5.4-uncensored` (1M context): $1.72 input / $3.15 output / $0.23 cached per 1M
- `kimi-k3.1-pro-uncensored` (1M context): $1.74 input / $3.48 output per 1M

Deposited credits never expire and work across both uncensored and stock frontier models on the same key. Paid deposits in the last 30 days automatically activate Starter ($9, 5% off), Builder ($19, 8% off), Pro ($49, 10% off) or Max ($149, 12% off) on the 11 covered models.

## Policy ZDR vs. hardware TEE vs. signed receipts

Providers often group three different guarantees under the word "private":

1. **Policy ZDR (zero data retention):** A contract promise that prompts are not logged or trained on. Useful, but you still have to trust the operator.
2. **Hardware TEE + client sealing:** Prompts stay encrypted from your machine until they land inside an attested enclave. On Malibu's `-tee` route (`deepseek-v4.1-flash-1214-uncensored-tee`), `npx @malibu-ai/sdk proxy` verifies the Intel TDX quote before sealing the payload with RFC 9458 EHBP. Plain HTTPS calls are rejected with `400 ehbp_required`.
3. **Model verification (Ed25519 + KBF):** Confirms the route actually serves the declared checkpoint rather than a silent fallback. Malibu publishes signed probe receipts at [/verify/](/verify/) at no extra surcharge.

## How to pick by workload

- **Coding agents and tool-heavy automation:** Start with `deepseek-v4.1-flash-1214-uncensored` on the [Uncensored DeepSeek](/uncensored-deepseek/) page, or move up to `glm-5.3-uncensored` / `glm-5.4-uncensored` on [Uncensored GLM](/uncensored-glm/) for harder reasoning. Both support OpenAI-style tool calls and 1M context.
- **Zero-card prototyping:** Grab a key at [Console Keys](/console/keys/) and call `glm-5.3-flash-uncensored` using the 1,000,000 free tokens per UTC day.
- **Sensitive prompts or regulated workflows:** Use `deepseek-v4.1-flash-1214-uncensored-tee` through the local EHBP proxy, or compare TEE-attested providers (Malibu, RedPill/Phala, NEAR AI, Chutes) side by side on UncensoredIndex.
- **Creative writing and roleplay:** Browse the [Uncensored hub](/uncensored/) and cross-check refusal plus retention scores in the GPU audit tab before committing to a model.

Start with a small request against the exact model ID you plan to ship, check its signed receipt on `/verify/`, and test your own tool definitions before moving traffic over.
