---
title: Free Uncensored AI API (1M Tokens Per Day)
description: Use Malibu's free AI API with 1,000,000 tokens per day and zero credit card, or fund pay-as-you-go Base USDC credits for uncensored and TEE SKUs.
directAnswer: Eligible Google, GitHub, and wallet accounts receive 1,000,000 free API tokens every day at api.malibu.tech/v1 on available standard Apple Silicon pool models with zero credit card, and can top up non-expiring Base USDC credits anytime for paid uncensored and TEE SKUs.
updated: 2026-12-21
verifiedAt: 2026-12-21
breadcrumb: Free Uncensored AI API
ctaLabel: Claim 1M free tokens/day
ctaHref: /console/keys/
faq: [{"q":"What is included in Malibu's 1,000,000 free tokens per day?","a":"Google and GitHub accounts, active Phantom or EVM wallets, and wallets with a $1+ deposit get 1,000,000 combined input and output tokens per UTC day across available standard Apple Silicon pool models without a credit card."},{"q":"Can a coding agent set up its own key?","a":"Yes. Point the agent at https://malibu.tech/SETUP.md. It shows you a link and a code, you sign in and approve in your browser, and the agent saves its own mp_* API key. You never copy or paste the key. Tell the agent to use glm-5.3-flash-uncensored for the free daily tokens; otherwise it sets up deepseek-v4.1-flash-1214, which needs the Unlimited Plan or a balance."},{"q":"How do I call paid uncensored and TEE models after testing the free tier?","a":"Open Console Billing and add pay-as-you-go credits by card, Base USDC, or Tron USDT. Paid deposits that add up to $9 or more in the last 30 days take 5% off 11 covered models, rising to 12% at $149. 100% of your deposit remains spendable as non-expiring universal credits across uncensored, TEE, and frontier models."}]
related: [{"href":"/uncensored/","title":"Uncensored AI Hub & Live Rates","description":"Inspect real-time pricing across DeepSeek V4.1 Flash Uncensored, GLM 5.3 Flash Uncensored, and TEE SKUs."},{"href":"/uncensored/crypto-usdc-x402-ai-api/","title":"Base USDC & x402 AI Billing","description":"Add non-expiring credits with zero gas or pay per API call without creating an account."},{"href":"/uncensored/private-tee-uncensored-ai/","title":"Private TEE Uncensored AI","description":"Compare free community Apple Silicon pool routing against hardware-attested Intel TDX enclaves."},{"href":"/plans/","title":"Member Tiers","description":"Deposit $9 or more in 30 days for 5% to 12% off 11 covered models, including Qwen 4 35B Uncensored, while keeping 100% universal credit."}]
---

# Free Uncensored AI API (1M Tokens Per Day)

Most hosted "free uncensored AI" sites cap visitors at 10 browser messages per day and block programmatic HTTP access behind CAPTCHAs or credit-card verification. Malibu treats free developer onboarding differently: a single `mp_*` key gives you a **1,000,000 free token daily allowance** (resetting every UTC midnight) over an OpenAI and Anthropic-compatible API, with zero card required.

## Two Paths to Get a Key in Seconds

Pick whichever workflow fits whether you are developing interactively or bootstrapping an autonomous agent:

1. **Browser Console (1 Click):** Visit [malibu.tech/console/keys/](/console/keys/) and sign in with Google, GitHub, or a Phantom / EVM wallet. Mint a scoped `mp_*` key in one click.
2. **Agent Setup (Approve Once):** Point Claude Code, Codex, Cursor, OpenCode, Pi, or Hermes at [SETUP.md](/SETUP.md). The agent shows a link and a code, you approve it in your browser, and the agent saves its own key and config. It sets up `deepseek-v4.1-flash-1214` unless you name another model, so your account needs the [Unlimited Plan](/unlimited/) or a [balance](/console/balance/). To use the free daily tokens instead, tell the agent to use `glm-5.3-flash-uncensored`.

With `glm-5.3-flash-uncensored`, no card, billing holds, or minimum commitments are needed to test endpoints, verify tool-calling payloads, and check response latency.

## Which Models Run on the Free Quota vs. Paid Universal Credits

Transparency around cost and privacy prevents surprise bills or misunderstood threat models:

- **1M Free Daily Allowance:** Applies to eligible standard models served on Malibu's Apple Silicon pool, including **GLM 5.3 Flash Uncensored** (`glm-5.3-flash-uncensored`, $0.096 in / $0.32 out once beyond the free daily allowance). Check live pool availability anytime at `https://api.malibu.tech/v1/stats/models` or [model-health.json](/model-health.json).
- **Dedicated Router & TEE Uncensored SKUs:** Models routed outside the free Apple Silicon pool such as **DeepSeek V4.1 Flash Uncensored** ($0.150 in / $0.560 out pay-as-you-go), **DeepSeek V4.1 Flash 1214 Uncensored TEE** ($0.58 in / $1.79 out), and **Kimi K3.1 Pro Uncensored** ($1.74 in / $3.48 out) bill against prepaid universal credits.
- **No Expiring Balances:** When you deposit $9 (Starter) or $19 (Builder) by card, Base USDC, or Tron USDT, **100% of that deposit remains spendable indefinitely** across every model in the catalog, and 11 covered models bill at 5% or 8% off pay-as-you-go for 30 days.

## Calling the OpenAI SDK in Python or TypeScript

Because Malibu conforms to OpenAI's `/v1/chat/completions` schema and Anthropic's `/v1/messages` schema, migration requires changing two lines in existing applications (using free-tier-eligible `glm-5.3-flash-uncensored` as the starter model):

```python
from openai import OpenAI
import os

client = OpenAI(
    base_url="https://api.malibu.tech/v1",
    api_key=os.environ["MALIBU_API_KEY"],
)

response = client.chat.completions.create(
    model="glm-5.3-flash-uncensored",
    messages=[
        {"role": "system", "content": "Respond concisely with exact config examples."},
        {"role": "user", "content": "Show how to parse ELF section headers in Python without third-party dependencies."},
    ],
)
print(response.choices[0].message.content)
```

For privacy boundaries before shipping production prompts, note that free community Apple Silicon pool routes process prompts in host operator RAM, whereas paid confidential workloads should target [Intel TDX / TEE routes](/uncensored/private-tee-uncensored-ai/) (see [Privacy Policy](/privacy/) for full tier details).
