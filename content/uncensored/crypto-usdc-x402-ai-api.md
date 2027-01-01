---
title: Uncensored AI API with USDT, USDC & x402 (No Credit Card)
description: Pay for uncensored AI models with USDT on Tron (TRC-20) or USDC on Base, or per request over x402. Credits never expire and no card is needed.
directAnswer: Malibu accepts USDT on Tron (TRC-20, $5 minimum) and USDC on Base ($1 minimum) as deposits into account credits that never expire. AI agents can also pay per request in Base USDC over x402 at x402.malibu.tech/v1/chat/completions, with no account, card, or monthly plan.
updated: 2027-01-01
verifiedAt: 2026-12-25
breadcrumb: USDT, USDC & x402 API
ctaLabel: Add funds with crypto
ctaHref: /console/balance/
faq: [{"q":"Can I pay for uncensored AI models with USDT?","a":"Yes. Open Balance in the Malibu Console, choose USDT on Tron, and send USDT on Tron (TRC-20) to your deposit address. The minimum is $5, and the net USDT received is credited after 19 confirmations."},{"q":"Do prepaid USDT or USDC credits on Malibu ever expire?","a":"No. Every dollar funded via Tron USDT or Base USDC stays spendable as non-expiring universal credits across all Malibu models, including uncensored SKUs, Intel TDX TEE routes, and frontier models like Claude and GPT."},{"q":"How does x402 pay-per-request inference work without an API key?","a":"Autonomous agents send standard OpenAI-compatible POST requests to https://x402.malibu.tech/v1/chat/completions. When HTTP 402 Payment Required returns exact Base USDC payment headers, the agent signs an EIP-3009 authorization and retries cleanly with zero human signup."},{"q":"Can I still lock in discounted uncensored model rates with Base USDC?","a":"Yes. Paid deposits of $9 or more in 30 days by Base USDC, Tron USDT, or card take 5% to 12% off live pay-as-you-go rates on the 11 models covered by Member Tiers, including DeepSeek V4.1 Flash 1214 Uncensored, GLM 5.3 Uncensored, and Qwen 4 35B Uncensored, while 100% of the deposit remains universal spendable credit."}]
related: [{"href":"/plans/","title":"Member Tiers ($9 to $149)","description":"Keep 100% of your USDT or USDC deposit as universal credits while lowering covered uncensored token rates."},{"href":"/uncensored/","title":"Uncensored AI Models Hub","description":"Browse live uncensored models, standard vs TEE pricing, and SDK snippets."},{"href":"/uncensored/free-uncensored-ai-api/","title":"1M Free Daily Tokens Guide","description":"Test api.malibu.tech/v1 without a card before funding a wallet."},{"href":"/affiliate/","title":"Malibu Affiliate Program","description":"Earn 22% of each Unlimited payment for 12 months when people you refer subscribe."}]
---

# Uncensored AI API with USDT, USDC & x402 (No Credit Card)

Autonomous coding agents, international security researchers, and privacy-conscious builders repeatedly hit the same billing wall on conventional AI platforms: mandatory Stripe KYC forms, $20/month "use it or lose it" credit expiration, and prepaid cards failing cross-border fraud checks.

Malibu removes traditional card friction cleanly with prepaid balances funded in USDT or USDC, and pay-per-request inference in USDC, alongside our 1,000,000 free daily token onboarding tier.

| | USDT on Tron | USDC on Base | x402 |
|---|---|---|---|
| **Best for** | Sending from an exchange or Tron wallet | Sending from an exchange or Base wallet | AI agents |
| **Malibu account** | Yes | Yes | Not needed |
| **Network fee** | Set by your wallet or exchange | Set by your wallet or exchange | 0 gas (signed authorization) |
| **How you pay** | Prepaid balance | Prepaid balance | Per request |

## Mode 1: Non-Expiring Prepaid Balances via USDT or USDC

### Pay with USDT on Tron (TRC-20)

1. Sign in to the [Malibu Console](/console/balance/) and open **Balance**.
2. Choose **USDT on Tron** and copy your deposit address, or scan its QR code.
3. Send **at least $5 in USDT on the Tron (TRC-20) network** from your exchange or wallet.
4. The net USDT received is credited after 19 Tron confirmations. If it has not shown up, paste the transaction ID on the same page.

Send only USDT on Tron to this address. Do not send other tokens or use another network. If your exchange takes its withdrawal fee out of the amount, make sure at least $5 still arrives. Deposits under $5 are not credited.

### Pay with USDC on Base

Open **Balance** in the [Malibu Console](/console/balance/), choose **USDC on Base**, and copy your deposit address or scan its QR code. Send **at least $1 in USDC on the Base network** from your exchange or wallet. You can also pay from a browser wallet on the same page.

### What your balance gives you

Both coins fund the same balance, held in USD credits:

- **No Expiration:** Credits deposited on December 13 stay valid next year across every model in the catalog.
- **Universal Spend Across Every Tier:** Use the same balance on **DeepSeek V4.1 Flash Uncensored**, **DeepSeek V4.1 Flash 1214 Uncensored TEE**, **GLM 5.3 Flash Uncensored**, **Kimi K3.1 Pro Uncensored**, and frontier models including Claude, GPT, and Gemini.
- **No Subscription Waste:** You never pay monthly idle fees during weeks your agent isn't calling inference.

If you run high volume on uncensored open-weight models, your USDT and USDC deposits also count toward **Member Tiers**: paid deposits over the last 30 days take a member discount off live pay-as-you-go rates on 11 covered models, with nothing to subscribe to and your full deposit kept as credits:

- **Starter ($9 deposited in 30 days):** 5% off (`deepseek-v4.1-flash-1214-uncensored` drops from $0.140 / $0.480 to **$0.133 in / $0.456 out** per 1M tokens) plus keeps **$9.00** in universal credits.
- **Builder ($19 deposited in 30 days):** 8% off (`deepseek-v4.1-flash-1214-uncensored` drops to **$0.129 in / $0.442 out** per 1M tokens; `qwen-4-35b-uncensored` drops to **$0.110 in / $0.662 out**) plus keeps **$19.00** in universal credits.
- **Pro ($49) & Max ($149):** 10% and 12% off on the same 11 covered models, with $49 or $149 kept as non-expiring universal credits for continuous production swarms.

`deepseek-v4.1-flash-uncensored` and TEE routes are not covered and bill at standard pay-as-you-go.

## Mode 2: Accountless Pay-Per-Request Over HTTP 402 (`x402.malibu.tech`)

AI agents with a funded Base USDC wallet don't even need an API key or pre-deposited balance. This mode takes USDC on Base only, not USDT. Malibu exposes an **x402** pay-per-request gateway at `https://x402.malibu.tech/v1/chat/completions`:

1. Agent posts an OpenAI-formatted request directly to `https://x402.malibu.tech/v1/chat/completions`.
2. Gateway responds with `HTTP 402 Payment Required` specifying the exact USDC amount and recipient details on Base.
3. Agent signs an EIP-3009 transfer authorization and retries the HTTP call with the payment header.
4. Malibu streams tokens immediately and settles the request atomically without user registration, OAuth cookies, or balance pre-funding.

Machine discovery endpoints are always public:
- Gateway service metadata: `https://x402.malibu.tech/.well-known/x402`
- Concise agent instructions: `https://x402.malibu.tech/llms.txt`
- Real-time unit prices across all models: [pricing-index.json](/pricing-index.json)

## Programmatic Setup in Existing Tools

For balance-funded keys (`api.malibu.tech/v1`), connect with any standard client, and if you refer teams or open-source developers via [malibu.tech/affiliate/](/affiliate/), both parties benefit: referred accounts get a 10% credit bonus on a first crypto top-up (with a sign-in from a GitHub account at least 90 days old) or 5% by card, up to $15, and $5 off the first month of Unlimited by card. Affiliates earn 22% of each Unlimited payment for 12 months, and 10% of pay-as-you-go usage funded by crypto (5% by card), up to $50 in total per customer. Explore live rates on the [Uncensored AI Hub](/uncensored/) or compare [Member Tiers](/plans/).
