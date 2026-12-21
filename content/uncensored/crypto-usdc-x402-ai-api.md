---
title: USDC & x402 Uncensored AI API (No Credit Card)
description: Fund non-expiring AI credits with zero-gas Base USDC or pay per request over HTTP 402 x402 for uncensored and frontier models without subscriptions.
directAnswer: Malibu accepts gas-free Base USDC deposits into non-expiring universal account credits alongside accountless HTTP 402 pay-per-request inference over x402 at x402.malibu.tech/v1/chat/completions, giving developers and AI agents programmatic access without cards or monthly lock-in.
updated: 2026-12-13
verifiedAt: 2026-12-13
breadcrumb: USDC & x402 API
ctaLabel: Fund with Base USDC
ctaHref: /console/keys/
faq: [{"q":"Do prepaid Base USDC credits on Malibu ever expire?","a":"No. Every dollar funded via Base USDC stays spendable as non-expiring universal credits across all Malibu models, including uncensored SKUs, Intel TDX TEE routes, and frontier models like Claude and GPT."},{"q":"How does x402 pay-per-request inference work without an API key?","a":"Autonomous agents send standard OpenAI-compatible POST requests to https://x402.malibu.tech/v1/chat/completions. When HTTP 402 Payment Required returns exact Base USDC payment headers, the agent signs an EIP-3009 authorization and retries cleanly with zero human signup."},{"q":"Can I still lock in discounted uncensored model rates with Base USDC?","a":"Yes. Paid deposits of $9 or more in 30 days by Base USDC, Tron USDT, or card take 5% to 12% off live pay-as-you-go rates on the 11 Malibu Plans covered models, including DeepSeek V4.1 Flash 1214 Uncensored, GLM 5.3 Uncensored, and Qwen 4 35B Uncensored, while 100% of the deposit remains universal spendable credit."}]
related: [{"href":"/plans/","title":"Malibu Plans ($9 to $149)","description":"Keep 100% of your Base USDC deposit as universal credits while lowering covered uncensored token rates."},{"href":"/uncensored/","title":"Uncensored AI Models Hub","description":"Browse live uncensored models, standard vs TEE pricing, and SDK snippets."},{"href":"/uncensored/free-uncensored-ai-api/","title":"1M Free Daily Tokens Guide","description":"Test api.malibu.tech/v1 without a card before funding a wallet."},{"href":"/affiliate/","title":"Malibu Affiliate Program","description":"Earn up to 20% lifetime Base USDC commission on settled usage from referred developers and agents."}]
---

# USDC & x402 Uncensored AI API (No Credit Card)

Autonomous coding agents, international security researchers, and privacy-conscious builders repeatedly hit the same billing wall on conventional AI platforms: mandatory Stripe KYC forms, $20/month "use it or lose it" credit expiration, and prepaid cards failing cross-border fraud checks.

Malibu removes traditional card friction cleanly with two native Base USDC settlement modes alongside our 1,000,000 free daily token onboarding tier.

## Mode 1: Non-Expiring Prepaid Balances via Base USDC (0 Gas)

When you sign in to [Malibu Console](/console/) with a Phantom or EVM wallet, balances are stored natively in USD credits funded (and withdrawable) over Base USDC using gasless EIP-3009 `transferWithAuthorization`:

- **No Expiration:** Credits deposited on December 13 stay valid next year across every model in the catalog.
- **Universal Spend Across Every Tier:** Use the same balance on **DeepSeek V4.1 Flash 1214 Uncensored (Fast)**, **DeepSeek V4.1 Flash 1214 Uncensored TEE**, **GLM 5.3 Flash Uncensored**, **Kimi K3.1 Pro Uncensored**, and frontier models including Claude, GPT, and Gemini.
- **No Subscription Waste:** You never pay monthly idle fees during weeks your agent isn't calling inference.

If you run high volume on uncensored open-weight models, your Base USDC deposits also count toward **Malibu Plans**: paid deposits over the last 30 days take a member discount off live pay-as-you-go rates on 11 covered models, with nothing to subscribe to and your full deposit kept as credits:

- **Starter Plan ($9 deposited in 30 days):** 5% off (`deepseek-v4.1-flash-1214-uncensored` drops from $0.140 / $0.480 to **$0.133 in / $0.456 out** per 1M tokens) plus keeps **$9.00** in universal credits.
- **Builder Plan ($19 deposited in 30 days):** 8% off (`deepseek-v4.1-flash-1214-uncensored` drops to **$0.129 in / $0.442 out** per 1M tokens; `qwen-4-35b-uncensored` drops to **$0.110 in / $0.662 out**) plus keeps **$19.00** in universal credits.
- **Pro Plan ($49) & Max Plan ($149):** 10% and 12% off on the same 11 covered models, with $49 or $149 kept as non-expiring universal credits for continuous production swarms.

`deepseek-v4.1-flash-uncensored` (Fast) and TEE routes are not covered and bill at standard pay-as-you-go.

## Mode 2: Accountless Pay-Per-Request Over HTTP 402 (`x402.malibu.tech`)

AI agents with a funded Base USDC wallet don't even need an API key or pre-deposited balance. Malibu exposes an **x402** pay-per-request gateway at `https://x402.malibu.tech/v1/chat/completions`:

1. Agent posts an OpenAI-formatted request directly to `https://x402.malibu.tech/v1/chat/completions`.
2. Gateway responds with `HTTP 402 Payment Required` specifying the exact USDC amount and recipient details on Base.
3. Agent signs an EIP-3009 transfer authorization and retries the HTTP call with the payment header.
4. Malibu streams tokens immediately and settles the request atomically without user registration, OAuth cookies, or balance pre-funding.

Machine discovery endpoints are always public:
- Gateway service metadata: `https://x402.malibu.tech/.well-known/x402`
- Concise agent instructions: `https://x402.malibu.tech/llms.txt`
- Real-time unit prices across all models: [pricing-index.json](/pricing-index.json)

## Programmatic Setup in Existing Tools

For balance-funded keys (`api.malibu.tech/v1`), connect with any standard client, and if you refer teams or open-source developers via [malibu.tech/affiliate/](/affiliate/), both parties benefit cleanly (referred accounts get +10% bonus credit up to $20 on their first deposit, and affiliates earn up to 20% commission paid out in Base USDC). Explore live rates on the [Uncensored AI Hub](/uncensored/) or pick your starting plan on [Malibu Plans](/plans/).
