---
title: "Uncensored Coding: Claude Code, Cursor & OpenCode"
description: Wire Cursor, OpenCode, and Claude Code to uncensored coding models on Malibu. Compare live endpoints, verified model IDs, and TEE options.
directAnswer: Point Cursor and OpenCode at https://api.malibu.tech/v1 (OpenAI Chat Completions) and set Claude Code ANTHROPIC_BASE_URL to https://api.malibu.tech, then authenticate with your mp_ key and select a live uncensored route such as deepseek-v4.1-flash-uncensored or glm-5.3-flash-uncensored.
updated: 2026-12-14
verifiedAt: 2026-12-14
breadcrumb: Uncensored Coding
ctaLabel: Create free API key
ctaHref: /console/keys/
faq: [{"q":"Can Cursor use uncensored coding models from Malibu?","a":"Yes. In Cursor Settings > Models, enable the OpenAI API key, set the base URL override to https://api.malibu.tech/v1, and add a live catalog model ID such as deepseek-v4.1-flash-uncensored or glm-5.3-flash-uncensored authenticated with your Malibu mp_ key. When routing Claude models in Cursor, prefix the model ID with anthropic/ (for example anthropic/claude-sonnet-5.5) so Cursor routes through Malibu."},{"q":"What base URL does Claude Code use with Malibu?","a":"Claude Code speaks the Anthropic Messages API, so set ANTHROPIC_BASE_URL to https://api.malibu.tech with no /v1 suffix. Keep ANTHROPIC_AUTH_TOKEN set to your mp_ key and choose a live catalog model ID for ANTHROPIC_MODEL."},{"q":"Where can I check current token pricing for uncensored coding routes?","a":"Live per-token rates for every served model ID appear in the Live Models & Pricing table on this page and on /models/, pulled directly from the active rate card at build time."},{"q":"Do I need separate API keys for Cursor, OpenCode, and Claude Code?","a":"No. One Malibu mp_ key works across all three clients. Create additional keys only when you want separate spend tracking or key rotation."}]
related: [{"href":"/uncensored/","title":"Uncensored Hub","description":"Browse uncensored and abliterated model routes and test them in the browser."},{"href":"/models/","title":"Models & Pricing","description":"Full live rate card for coding, chat, and uncensored weights."},{"href":"/docs/guides/openai-sdk","title":"OpenAI & Agent SDK Guide","description":"Base URLs, headers, and streaming examples for coding tools."},{"href":"/verify/","title":"TEE Verification Center","description":"Inspect attestation quotes and confidential compute proofs."}]
---

# Uncensored Coding Models for Claude Code, Cursor, and OpenCode

Coding agents work best when the underlying weights follow repository conventions and finish normal engineering tasks cleanly. A refactor that touches authentication code, a fuzz harness, a scraper, or a migration script can trip strict refusal filters on consumer chat endpoints. Uncensored and abliterated weights keep the coding loop focused on your diff. Malibu serves those routes across two compatible protocols so one `mp_` key can drive Cursor, OpenCode, and Claude Code side by side.

## Two base URLs, one key

Malibu exposes two API wire surfaces on the same host. Cursor, OpenCode, and OpenAI SDK integrations connect to the OpenAI-compatible Chat Completions base URL at `https://api.malibu.tech/v1`. Claude Code connects to the Anthropic Messages API base URL at `https://api.malibu.tech`, without the `/v1` suffix. Mixing those base URLs is the most common configuration mistake: adding `/v1` onto `ANTHROPIC_BASE_URL` breaks Messages requests, while omitting `/v1` from an OpenAI client returns 404 errors.

| Client | Protocol | Base URL | Auth |
| --- | --- | --- | --- |
| Cursor | OpenAI Chat Completions | https://api.malibu.tech/v1 | `mp_` key |
| OpenCode | OpenAI Chat Completions | https://api.malibu.tech/v1 | `mp_` key |
| Claude Code | Anthropic Messages | https://api.malibu.tech | `mp_` key |

## Picking live uncensored weights for coding

Every coding agent needs reliable tool-calling output, clear diff formatting, and enough context budget to keep source files and test output in view. Instead of hardcoding static model rankings or token prices here, compare the live rate card below and match the catalog ID to your session goals:

- **`deepseek-v4.1-flash-uncensored`**: Fast long-context general and debugging route suited to multi-file edits, shell automation, and security reviews.
- **`glm-5.3-flash-uncensored`**: Alternate uncensored family with strong instruction following for patch proposals, repository migrations, and code review comments, also testable in the [browser demo](/uncensored/#instant-try).
- **`qwen-4-35b-uncensored`**: Balanced dialogue and structured formatting across multi-turn agent loops and specification-heavy tasks.
- **`kimi-k3.1-pro-uncensored`**: Higher-capacity reasoning option when tackling complex architectural changes or cross-module refactors.
- **`deepseek-v4.1-flash-1214-uncensored-tee`**: Billed on its separate confidential TEE rate schedule in the live table below; executes inside attested Intel TDX enclaves for proprietary source code.

## Cursor setup

Open Cursor Settings, navigate to Models, and add your custom API key. Turn on the OpenAI base URL override and enter `https://api.malibu.tech/v1`. Paste your Malibu `mp_` key, then add example catalog IDs (check GET /v1/models or the live table below for current availability) such as `deepseek-v4.1-flash-uncensored`, `glm-5.3-flash-uncensored`, or `qwen-4-35b-uncensored`. If you also route Claude models via Malibu in Cursor, prefix those model names with `anthropic/` (such as `anthropic/claude-sonnet-5.5` or `anthropic/claude-opus-5.5`) so Cursor does not route them straight to official Anthropic APIs. Uncheck unused built-in entries if you want a clean model picker inside Agent and Edit modes.

## OpenCode setup

OpenCode accepts custom OpenAI-compatible providers in `opencode.json`. Set `baseURL` to `https://api.malibu.tech/v1`, read your key from an environment variable, and list the catalog IDs from GET /v1/models or the live table below that you want in your workspace:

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
        "deepseek-v4.1-flash-uncensored": {},
        "glm-5.3-flash-uncensored": {},
        "qwen-4-35b-uncensored": {}
      }
    }
  }
}
```

Export `MALIBU_API_KEY` with your `mp_` key in your shell before starting OpenCode. OpenCode forwards tool definitions through the standard Chat Completions schema, and you can review additional client patterns in the [OpenAI & Agent SDK guide](/docs/guides/openai-sdk).

## Claude Code setup

Claude Code uses the Anthropic Messages interface, so set `ANTHROPIC_BASE_URL` to the root API host with no trailing `/v1`:

```bash
export ANTHROPIC_BASE_URL="https://api.malibu.tech"
export ANTHROPIC_AUTH_TOKEN="mp_your_key"
export ANTHROPIC_MODEL="deepseek-v4.1-flash-uncensored"
```

Keep one `mp_` key across your coding tools, or mint per-machine keys on the [API keys](/console/keys/) page for cleaner usage tracking and easy revocation.

## Live Models & Pricing

Rates below per 1M tokens are injected at build time from the live catalog rate card. Always check this table or the full catalog for current availability and pricing.

<!--live:uncensored-table-->

Usage is billed from your universal credit balance, at [Member Tier](/plans/) rates on covered models when a tier is active, and new accounts receive the documented free daily quota from [API keys](/console/keys/).

## Verification and data handling

Removing refusal filters from model weights removes one layer of output guardrails, so keep operational guardrails in your local environment: run coding agents inside containers or isolated git worktrees, review shell commands before execution, and exclude `.env` credentials from prompt context. Before routing sensitive repositories, review the [privacy policy](/privacy/) and [terms](/terms/), and use a `-tee` model route verified through the [TEE Verification Center](/verify/) when workloads require hardware attestation.

## Related reading

Explore all uncensored routes on the [uncensored hub](/uncensored/), inspect full token pricing on [Models & Pricing](/models/), check integration guides in the [OpenAI & Agent SDK guide](/docs/guides/openai-sdk), and inspect attestation records at the [TEE Verification Center](/verify/).
