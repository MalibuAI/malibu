---
title: Abliterated vs. Uncensored Models Explained
description: Understand how abliterated AI models suppress refusal vectors orthogonally vs supervised fine-tuning, and which uncensored models hold up on code and reasoning.
directAnswer: Abliterated models remove a model's learned refusal behavior by projecting out its linear refusal direction in activation space without re-training all weights, preserving reasoning and coding accuracy better than coarse fine-tunes while eliminating canned refusals.
updated: 2026-12-21
verifiedAt: 2026-12-21
breadcrumb: Abliterated vs. Uncensored
ctaLabel: Compare live models
ctaHref: /models/
faq: [{"q":"What does abliterated mean in open-weight AI models?","a":"Abliteration applies mechanistic interpretability: researchers compare hidden-state activations on harmless prompts vs commonly refused prompts, extract the single vector direction mediating refusal, and orthogonalize attention/MLP output weights against that direction."},{"q":"Does abliteration hurt coding or tool-calling accuracy?","a":"Good abliteration targets specific middle-to-late transformer layers and preserves orthogonal capabilities, avoiding catastrophic forgetting. Extreme or uncalibrated orthogonal edits can slightly lower calibration on strict JSON formatting, which is why Malibu tests function-calling support explicitly."},{"q":"Should I choose DeepSeek V4.1 Flash 1214 Uncensored (Fast) or GLM 5.3 Flash Uncensored?","a":"Choose DeepSeek V4.1 Flash 1214 Uncensored (Fast) when you want 1M context and strong coding or multi-step reasoning; choose GLM 5.3 Flash Uncensored for fast, low-cost chat and general assistant workflows; choose DeepSeek V4.1 Flash 1214 Uncensored TEE when prompts must stay inside Intel TDX / NVIDIA Confidential Compute."}]
related: [{"href":"/uncensored/","title":"Live Uncensored Catalog & Pricing","description":"Check current input/output prices, context windows, and availability across all uncensored SKUs."},{"href":"/uncensored/what-is-uncensored-ai/","title":"What Is Uncensored AI?","description":"Why standard aligned APIs trigger false-positive blocks on security, legal, and fiction prompts."},{"href":"/models/deepseek-v4.1-flash-uncensored/","title":"DeepSeek V4.1 Flash 1214 Uncensored (Fast)","description":"Exact pricing, 1M context specs, and OpenAI SDK snippets for DeepSeek V4.1 Flash 1214 Uncensored (Fast)."},{"href":"/models/glm-5.3-flash-uncensored/","title":"GLM 5.3 Flash Uncensored","description":"Fast Apple Silicon and router pricing plus cached input discounts for GLM 5.3 Flash Uncensored."}]
---

# Abliterated vs. Uncensored Models Explained

When developers browse open-weight catalogs looking for unfiltered inference, two labels show up side by side: **Uncensored** and **Abliterated**. Although many people treat them as synonyms, they describe different levels of engineering rigor. "Uncensored" describes an outcome (the model answers sensitive queries without canned disclaimers), whereas **abliteration** describes a specific weight-editing technique derived from mechanistic interpretability.

## How Refusal Lives Inside Transformer Residual Streams

Research on open-weight transformer models (starting with Arditi et al.'s 2024 work on refusal mediation) demonstrated a surprising structural property: across many aligned models, the decision to emit a refusal token sequence ("I cannot fulfill this request...") is largely governed by a single one-dimensional direction in the residual stream activation space across intermediate layers.

When a prompt triggers safety alignment:

1. Hidden states move along that specific refusal vector in middle transformer layers.
2. Attention heads and MLP projections propagate that signal to the final unembedding layer.
3. The token distribution spikes toward apology and refusal openers regardless of whether the surrounding prompt context was benign security testing, academic analysis, or fiction.

## Comparing Supervised Fine-Tuning vs. Weight Abliteration

Historically, community releases removed refusals using **Supervised Fine-Tuning (SFT)** or **Direct Preference Optimization (DPO)**:

- **How SFT/DPO Works:** Take the aligned model weights and run gradient updates over thousands of curated "compliant Q&A" conversations until refusal probabilities drop.
- **The Side Effect:** Gradient updates touch millions of parameters simultaneously. Unless the training set closely matches the exact pretraining distribution and post-training mix of the author's lab, SFT can flatten reasoning depth, break agentic tool schemas, or introduce repetitive phrasing.

**Abliteration** takes a surgical mathematical shortcut:

- **How Abliteration Works:** Feed two small calibration batches through the model, one set of benign instructions and one set of benign-phrased edge prompts the stock model typically refuses. Compute the difference-in-means vector at each transformer block's residual stream, normalize that direction `r`, and subtract its rank-1 projection `W_new = W - (W r) r^T` from residual-writing weight matrices (and optionally refine with brief recovery DPO).
- **The Benefit:** Because weights orthogonal to `r` remain mathematically untouched, mathematical reasoning, multi-file coding performance, and system-prompt obedience remain far closer to the original checkpoint.

## How Malibu Labels and Validates Uncensored Variants

On Malibu, both SFT-unaligned checkpoints and carefully abliterated models appear in the Uncensored catalog. Instead of forcing callers to guess quality or pricing from a raw repository tag, Malibu publishes exact model cards for every active SKU:

- **DeepSeek V4.1 Flash 1214 Uncensored (Fast)** (`deepseek-v4.1-flash-uncensored`): Full 1M token context, tool calling support, $0.150 in / $0.560 out per 1M tokens at standard pay-as-you-go rates, paid from non-expiring universal credits. Not covered by Malibu Plans.
- **DeepSeek V4.1 Flash 1214 Uncensored** (`deepseek-v4.1-flash-1214-uncensored`): A separate model ID that is covered by Malibu Plans, 5% to 12% off for 30 days after $9 to $149 of deposits.
- **DeepSeek V4.1 Flash 1214 Uncensored TEE** (`deepseek-v4.1-flash-1214-uncensored-tee`): Same uncensored reasoning profile routed exclusively inside hardware-attested Intel TDX / NVIDIA Confidential Compute enclaves ($0.58 in / $1.79 out per 1M tokens).
- **GLM 5.3 Flash Uncensored** (`glm-5.3-flash-uncensored`): Fast general-purpose uncensored variant at $0.096 in / $0.32 out per 1M tokens, eligible for Apple Silicon pool routing and free-allowance exploration.
- **Kimi K3.1 Pro Uncensored** (`kimi-k3.1-pro-uncensored`): Deeper synthesis and long-context reasoning at $1.74 in / $3.48 out per 1M tokens.

## Live Side-by-Side Uncensored Comparison

The matrix below reflects active uncensored models served right now, including their hardware isolation tier and context window:

<!--live:uncensored-table-->

## Practical Tips When Prompting Abliterated Models

Because abliterated checkpoints no longer rely on baked-in refusal templates, your `system` prompt carries direct control over output tone, formatting, and persona. Specify output structure explicitly (Markdown schema, JSON fields, or concise executive style) and pass standard OpenAI `tools` definitions whenever connecting an agent loop. Full code examples are documented in the [OpenAI SDK Guide](/docs/guides/openai-sdk) and every individual model page under [/models/](/models/).
