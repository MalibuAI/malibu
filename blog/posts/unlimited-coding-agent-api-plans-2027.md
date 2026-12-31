---
title: Unlimited coding agent API plans in 2027: caps compared
headline: Flat-rate coding agent API plans in 2027, side by side.
category: Guide
date: 2026-12-31
description: Compare Malibu Unlimited ($29/mo, 5 streams, no 5h cap) against OpenCode Go, Vercel Token Pass, GLM Coding Plan, Baudwell, OpenScale and RouterPlus Pass.
lede: Most flat-rate coding plans restrict heavy sessions with 5-hour or weekly cutoffs. Here is how seven plans heading into 2027 handle pricing, rolling caps, model access and overflow billing, checked against public docs on December 31, 2026.
excerpt: Pricing, rolling window caps, stream limits and overflow rules across flat-rate coding agent API plans for 2027.
keywords: [unlimited coding agent api 2027, deepseek coding plan comparison, flat rate coding api, opencode go alternative]
draft: false
faq: [{"q":"Does Malibu Unlimited stop requests with a 5-hour or weekly lockout?","a":"No. Each $29/seat/mo seat includes 5 concurrent streams on DeepSeek V4.1 Flash 1214 with 8M weighted full-speed units per rolling 24 hours. Past that daily allowance, requests queue in a slower lane instead of hitting a hard weekly cutoff or overage bill."},{"q":"What happens if I call an uncensored or Claude model on the same Malibu key?","a":"Unlimited covers stock DeepSeek V4.1 Flash 1214 only. Other models on the same key, including uncensored, -fast, -tee, GLM, Kimi and Claude routes, bill from your non-expiring PAYG credit balance at published rates."},{"q":"Are RouterPlus Passes open for new sign-ups?","a":"As checked on routerplus.com on December 31, 2026, new purchases for the $5, $10 and $50 RouterPlus Pass tiers are temporarily paused with a waitlist while capacity scales. Existing passes continue to work and renew."},{"q":"Which coding plan is cheapest for light solo use?","a":"OpenCode Go starts at $10/mo and Vercel Token Pass starts at $5/team/mo on an existing Vercel team. Both cost less upfront than Malibu Unlimited ($29/mo) if you stay comfortably inside their rolling 5-hour, weekly and monthly allowance caps."}]
---

Flat-rate coding API plans solve a real annoyance: agent loops burn millions of input tokens while reading files and running tests. The catch is almost always in the rate-limit rules, not the headline price.

A $10 plan with a 20% 5-hour cap stalls mid-afternoon when you run parallel subagents. An expiring monthly allowance vanishes if you ship less that month. Comparing plans by price alone misses the limit that actually stops your work.

Below is how seven coding-agent API plans compare as of December 31, 2026, using Malibu's canonical plan terms and public competitor documentation.

## Side-by-side comparison

| Plan | Price | Core models | Cap or window rule | Unused balance / key model |
| --- | --- | --- | --- | --- |
| [Malibu Unlimited](/unlimited/) | $29/seat/mo ($1 24h trial) | DeepSeek V4.1 Flash 1214 | 5 concurrent streams; 8M weighted units per rolling 24h, then slower lane; no monthly cap | Same key reaches full catalog on non-expiring PAYG |
| [Malibu PAYG + Member Tiers](/plans/) | Live rate card ($9 to $149 tiers) | Full catalog (DeepSeek, GLM, Kimi, Qwen, Claude, GPT, uncensored) | No rolling 5h or weekly cap; 5% to 12% off 11 covered models | Deposited credits never expire |
| [OpenCode Go](/vs/opencode-go/) | $10/mo ($20 Teams, $40 Plus) | Rotating ~30 to 40 coding models | 20% per 5h, 50% per week rolling caps | Monthly allowance resets each cycle |
| [Vercel Token Pass](/vs/vercel-token-pass/) | $5/team/mo ($20 Plus) | Rotating open-weight roster on Vercel AI Gateway | $100 list (20% 5h cap) or $200 list (no 5h cap); 403 at cap | Unused allowance expires each period |
| [GLM Coding Plan (Z.ai)](/vs/glm-coding-plan/) | $18 Lite / $80 Pro / $168 Max | Stock GLM-5.4, GLM-5.3, GLM-5.3-Flash only | Dual 5h and weekly credit caps | Unused credits expire; separate key from PAYG |
| Baudwell Standard | $25/stream/mo ($125 for 5) | DeepSeek V4.1 Flash 1017 default | 1 concurrent stream per subscription | Monthly subscription |
| OpenScale Lite | $29/mo | DeepSeek V4.1 Flash 1214 | 2 concurrent agents | Separate key for PAYG IDs; 30-day body retention default unless ZDR enabled |
| [RouterPlus Pass](/vs/routerplus-pass/) | $5 Pass / $10 Plus / $50 Max (waitlisted) | DeepSeek / marketplace roster | No strict 5h/weekly cap advertised; new sales paused | Active passes renew; core site lists prepaid credits + 0% BYOK |

For full source links and per-competitor breakdowns, see the [DeepSeek Coding Plan comparison hub](/deepseek-coding-plan/).

## How Malibu Unlimited handles heavy days

Each [Malibu Unlimited](/unlimited/) seat is $29/month (or $1 for a 24-hour trial that renews unless canceled inside 24 hours). You can stack up to 5 seats on one account for 25 concurrent streams total.

Instead of hard 5-hour lockouts or surprise overage charges, each seat tracks weighted full-speed units over a rolling 24-hour window:

- **Full-speed allowance:** 8M weighted units per rolling 24 hours per seat
- **Weights:** `1x` output and reasoning, `0.25x` uncached input, `0.005x` cached input
- **Past 8M units:** requests move to a slower lane (400k easing to 200k units/hr per seat) until the rolling 24-hour total drops back under 8M
- **Parallel streams:** 5 concurrent requests per seat; up to 2 extra wait briefly before a retryable `429`

Because cached prompt tokens only count at `0.005x`, agent loops with high cache hit rates stretch much further than raw token totals suggest.

## Where each competitor fits better

No single plan wins every workflow:

- **OpenCode Go ($10/mo):** Cheaper upfront for light, steady solo coding inside OpenCode when you rarely touch the 20% 5-hour or 50% weekly ceilings.
- **Vercel Token Pass ($5 or $20/team/mo):** Good value if your team already bills on Vercel Hobby/Pro and wants a shared open-weight allowance with Vercel OIDC credentials inside the $100 or $200 list cap.
- **GLM Coding Plan ($18 to $168/mo):** Fits teams standardizing on stock GLM models who work outside peak UTC+8 hours for the 50% credit discount and want Z.ai's bundled MCP search and vision tools.
- **RouterPlus Pass ($5, $10, $50):** Waitlisted for new sign-ups as of December 31, 2026, though RouterPlus's core BYOK marketplace suits teams that already have negotiated OpenAI, Anthropic, Bedrock or Azure contracts and want 0% platform markup across those keys.
- **Malibu Unlimited ($29/mo) + [Malibu Pass](/passes/):** Choose Unlimited when you burst hard with parallel coding agents on DeepSeek V4.1 Flash 1214 and do not want 5-hour cutoffs. If you prefer a smaller hard-capped monthly card plan, Malibu Pass ($4.99/mo, 104.2M units) and Malibu Pass Plus ($9.99/mo, 216.7M units) stop cleanly at 100% unless you opt in to PAYG overflow.

## One key across coding tools

All Malibu plans share one `mp_*` key across Claude Code, Codex CLI, OpenCode, Cline, Cursor, Hermes and DeepSeek Harness. You can keep `deepseek-v4.1-flash-1214` on Unlimited for routine edits, tests and refactors, and call stronger or uncensored models from the same key when a task needs them.

Follow the [coding agents hub](/coding-agents/) or paste `https://malibu.tech/SETUP.md` into your CLI tool to wire it up in a couple of minutes.
