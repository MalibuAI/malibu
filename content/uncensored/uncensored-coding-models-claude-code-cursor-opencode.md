---
title: Uncensored Coding Models for Claude Code, Cursor, and OpenCode
description: Wire Cursor, OpenCode, and Claude Code to Malibu uncensored coding models. Compare Qwen3 Coder, DeepSeek V4 Flash Abliterated, and GLM 5.3 endpoints and token pricing.
directAnswer: Point Cursor and OpenCode at https://api.malibu.tech/v1 (the OpenAI-compatible base URL) and set Claude Code ANTHROPIC_BASE_URL to https://api.malibu.tech, then pick an uncensored coding model such as Qwen3 Coder 30B A3B Instruct, DeepSeek V4 Flash Abliterated, or GLM 5.3 Flash Uncensored with your mp_ key.
updated: 2026-12-13
verifiedAt: 2026-12-13
breadcrumb: Uncensored Coding
ctaLabel: Create free API key
ctaHref: /console/keys/
faq: [{"q":"Can Cursor use uncensored coding models from Malibu?","a":"Yes. In Cursor Settings > Models, enable the OpenAI API key and override the base URL to https://api.malibu.tech/v1, then add a model ID such as qwen3-coder-30b-a3b-instruct or deepseek-v4-flash-abliterated. Your Malibu mp_ key authenticates every request."},{"q":"What base URL does Claude Code use with Malibu?","a":"Claude Code speaks the Anthropic Messages API, so set ANTHROPIC_BASE_URL to https://api.malibu.tech with no /v1 suffix. Keep ANTHROPIC_AUTH_TOKEN set to your mp_ key and choose a catalog model ID for ANTHROPIC_MODEL."},{"q":"Which uncensored model is cheapest for coding agents?","a":"MiniMax M3.1 Flash Abliterated is the lowest-cost uncensored route at $0.068 input and $0.136 output per 1M tokens. Qwen3 Coder 30B A3B Instruct costs $0.1175 and $0.235 and is tuned for tool calls and file edits."},{"q":"Do I need separate API keys for Cursor, OpenCode, and Claude Code?","a":"No. One Malibu mp_ key works across all three clients. Create additional keys only when you want separate spend tracking or rotation."}]
related: [{"href":"/uncensored/","title":"Uncensored Hub","description":"Browse uncensored and abliterated model routes and test them in the browser."},{"href":"/models/","title":"Models & Pricing","description":"Full rate card for coding, chat, and abliterated weights."},{"href":"/verify/","title":"TEE Verification Center","description":"Inspect attestation quotes and confidential compute proofs."},{"href":"/plans/","title":"Malibu Plans","description":"Compare token allowances across Starter, Builder, Pro, and Max."}]
---

# Uncensored Coding Models for Claude Code, Cursor, and OpenCode

Coding agents work best when the model follows repository conventions and finishes ordinary engineering tasks. A refactor that touches authentication, a fuzz harness, or a migration script can trip refusal filters on hosted chat models. Uncensored and abliterated weights keep the agent focused on the diff. Malibu exposes those weights through two API surfaces, so one mp_ key can drive Cursor, OpenCode, and Claude Code.

## Two base URLs, one key

Malibu speaks two protocols. Cursor, OpenCode, and OpenAI SDKs use the OpenAI-compatible Chat Completions base URL at https://api.malibu.tech/v1. Claude Code uses the Anthropic Messages API base URL at https://api.malibu.tech, with no /v1 suffix. Mixing the two is the most common setup error: a /v1 path on the Anthropic base URL will fail, and a missing /v1 on the OpenAI base URL returns 404s.

| Client | Protocol | Base URL | Auth |
| --- | --- | --- | --- |
| Cursor | OpenAI Chat Completions | https://api.malibu.tech/v1 | mp_ key |
| OpenCode | OpenAI Chat Completions | https://api.malibu.tech/v1 | mp_ key |
| Claude Code | Anthropic Messages | https://api.malibu.tech | mp_ key |

## Which uncensored models fit coding agents

Qwen3 Coder 30B A3B Instruct is the default recommendation for agentic editing. It is instruction tuned for tool calls and multi-file edits, and at $0.1175 input and $0.235 output per 1M tokens it stays affordable across an entire workday. DeepSeek V4 Flash Abliterated at $0.096/$0.22 is a good second route for debugging and security review, where refusal behavior can interrupt analysis of legacy code. GLM 5.3 Flash Uncensored at $0.096/$0.32 offers a different generation style for patch proposals and review comments. MiniMax M3.1 Flash Abliterated at $0.068/$0.136 is the lowest-cost entry for high-volume lint fixes, test scaffolding, and repetitive refactors.

Qwen2.5 Coder 32B Instruct at $0.425/$0.85 is the premium code model in the catalog. Use it for architecture planning or complicated migrations where the extra spend is justified. For most agent loops, the 30B A3B model has the better cost profile.

## Cursor setup

Open Cursor Settings, go to Models, and add a custom OpenAI API key. Enable the base URL override and enter https://api.malibu.tech/v1. Paste your Malibu mp_ key, then add the model ID you want, for example qwen3-coder-30b-a3b-instruct or deepseek-v4-flash-abliterated. Disable models you do not plan to call so the picker stays short.

## OpenCode setup

OpenCode accepts an OpenAI-compatible provider block. Point baseURL at https://api.malibu.tech/v1 and keep the key in an environment variable:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "provider": {
    "malibu": {
      "npm": "@ai-sdk/openai-compatible",
      "options": {
        "baseURL": "https://api.malibu.tech/v1",
        "apiKey": "{env:MALIBU_API_KEY}"
      },
      "models": {
        "qwen3-coder-30b-a3b-instruct": {},
        "deepseek-v4-flash-abliterated": {}
      }
    }
  }
}
```

Export MALIBU_API_KEY with your mp_ key before launching the agent. If OpenCode appends /chat/completions automatically, the /v1 base URL is correct. If your build expects the full path, use https://api.malibu.tech/v1/chat/completions instead.

## Claude Code setup

Claude Code uses the Anthropic Messages API, so the base URL stops at the host. Set the environment variables in your shell profile or project environment:

```bash
export ANTHROPIC_BASE_URL="https://api.malibu.tech"
export ANTHROPIC_AUTH_TOKEN="mp_your_key"
export ANTHROPIC_MODEL="qwen3-coder-30b-a3b-instruct"
```

Do not add /v1 to ANTHROPIC_BASE_URL. Choose a catalog model ID that fits your workload, and keep a second uncensored route available for sessions that need a different style. One key covers all three clients, so switching tools does not require a new account.

## Live Models & Pricing

<!--live:uncensored-table-->

| Model | Input per 1M | Output per 1M |
| --- | --- | --- |
| qwen3-coder-30b-a3b-instruct | $0.1175 | $0.235 |
| deepseek-v4-flash-abliterated | $0.096 | $0.22 |
| glm-5.3-flash-uncensored | $0.096 | $0.32 |
| minimax-m3.1-flash-abliterated | $0.068 | $0.136 |
| qwen2.5-coder-32b-instruct | $0.425 | $0.85 |

Usage is billed per token against Malibu Plans. Check /plans/ for included allowances, and create a key at /console/keys/ to start with the free tier.

## Verification and data handling

Before sending proprietary source code, review /privacy/ and /terms/. If your workload requires confidential hardware, check /verify/ for currently available TEE routes and attestation quotes before wiring a client. Keep separate keys per machine when you want clean spend tracking, and rotate any key that has been pasted into a shared configuration file.

## Related reading

Browse /uncensored/ for the full uncensored catalog and /models/ for the complete rate card. The /docs section covers client-specific settings, and /verify/ explains how to inspect attestation data for confidential routes.
