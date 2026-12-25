---
title: Switching off the OpenAI API without changing your code
headline: One URL change, and your code runs on a different cloud.
category: Engineering
date: 2026-12-25
author: The Malibu team
description: api.malibu.tech speaks the OpenAI chat completions dialect, including streaming, tool calls, and JSON schema. Here is the migration, the model ID mapping, and the parts that actually bite.
lede: Most teams stay on an inference provider because of the plumbing, not the model. The client library is wired in, the retry logic knows the error shape, and nobody wants to spend a sprint on a migration that ships zero user-visible features. Malibu's API is OpenAI-compatible, so the plumbing stays and the base URL changes.
heroImage: /images/brand/blog-hero-pre-beta.svg
heroAlt: A stylized Malibu sunrise over the ocean with a constellation of Mac nodes above the horizon, one node lit coral and connected by a single bright line to a terminal window, showing a base URL being swapped.
ogImage: /images/brand/blog-hero-macbook-sunset-mesh.jpg
keywords: [openai compatible api, drop-in openai replacement, openai api migration, apple silicon inference, malibu api]
draft: false
---

Every inference migration starts the same way: someone opens the client library, finds the constructor, and realizes the hard part is not the request. It is everything wrapped around the request. Retries. Streaming parsers. The tool-call loop. The JSON schema validator that took a week to get right. That wrapper is the lock-in, and it is the reason teams keep paying a bill they have been meaning to renegotiate for six months.

Malibu's API is OpenAI-compatible. The base URL is `https://api.malibu.tech/v1`, the request and response shapes match the chat completions dialect you already parse, and the migration is a base URL plus a model string. This post is the practical version of that claim: what is covered, what will break first, and what to check before you move traffic.

## What compatible means here

The compatibility surface is the one production code actually touches:

- **Chat completions.** The same `messages` array, the same `choices` array in the response, the same `finish_reason` values.
- **Streaming.** Server-sent events with `data:` chunks and a terminating `[DONE]`, so an existing SSE parser works unchanged.
- **Tool calls.** `tools` and `tool_choice` on the way in, `tool_calls` on the way out, including the incremental deltas during streaming.
- **Structured output.** `response_format` with a JSON schema, for the endpoints where you need a shape rather than prose.
- **Bearer auth.** `Authorization: Bearer $MALIBU_API_KEY`, same header, different key.

If your integration lives inside those five things, the cutover is an afternoon. If it depends on provider-specific surfaces like fine-tuning jobs, batch endpoints, or an assistants API, read the last section before you start.

## The migration, in three languages

Python, using the official client:

```python
import os
from openai import OpenAI

client = OpenAI(
    base_url="https://api.malibu.tech/v1",
    api_key=os.environ["MALIBU_API_KEY"],
)

stream = client.chat.completions.create(
    model="deepseek/deepseek-v4.1-flash",
    messages=[{"role": "user", "content": "Summarize this diff in three bullets."}],
    stream=True,
)

for chunk in stream:
    delta = chunk.choices[0].delta.content
    if delta:
        print(delta, end="")
```

Node, same client, same shape:

```js
import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "https://api.malibu.tech/v1",
  apiKey: process.env.MALIBU_API_KEY,
});

const stream = await client.chat.completions.create({
  model: "moonshotai/kimi-k3.1-pro",
  messages: [{ role: "user", content: "Summarize this diff in three bullets." }],
  stream: true,
});
```

And raw HTTP, for the services where the SDK is a liability:

```bash
curl https://api.malibu.tech/v1/chat/completions \
  -H "Authorization: Bearer $MALIBU_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "qwen2.5-coder-32b-instruct",
    "messages": [{"role": "user", "content": "hello"}],
    "stream": true
  }'
```

That is the whole diff. The rest of this post is about the two things that will actually cost you time: model IDs and cost accounting.

## The first thing that breaks: model IDs

Malibu model IDs are namespaced as `publisher/model`, because the catalog is a marketplace rather than a single vendor's lineup. A stale model string is the most common first error during a cutover, and it is a boring one to debug if you are not expecting it.

A few representative entries from the live rate card, priced per 1M tokens:

| Model ID | Input | Output |
|---|---|---|
| `meta-llama/llama-3.2-3b-instruct` | $0.0135 | $0.027 |
| `deepseek/deepseek-v4.1-flash` | $0.042 | $0.175 |
| `gemma-4-26b-a4b-it` | $0.072 | $0.24 |
| `openai/gpt-oss-120b` | $0.08 | $0.4 |
| `qwen2.5-coder-32b-instruct` | $0.425 | $0.85 |
| `moonshotai/kimi-k3.1-pro` | $0.45 | $2.95 |
| `anthropic/claude-sonnet-5.5` | $1.59 | $7.95 |
| `anthropic/claude-opus-5.5` | $2.64 | $13.2 |
| `gpt-6.2-astra` | $3.99 | $19.99 |
| `anthropic/claude-fable-5.2` | $6.19 | $30.95 |

Two practical notes. First, keep a fallback list rather than a single model string: the catalog is wide enough that a cheaper model often handles the easy 80 percent of your traffic, and routing by task is the fastest cost win available. Second, log the response body during the cutover window. A wrong model ID comes back as an error that names the model, and that message is faster to read than a stack trace from your retry wrapper.

## What changes in your cost model

Pricing is published per model, per million tokens, split into input and output. There is no opaque credit system to reverse engineer: the rate card is the bill. Deposits map to Member Tiers (Starter, Builder, Pro, Max) that discount usage, and the Unlimited Plan covers flat-rate coding-agent work if your traffic looks like an agent loop rather than a product surface. The Pricing page has the current numbers for both.

The accounting detail that surprises people is the same one that surprises them everywhere: input tokens include the full prompt on every turn. A long system prompt plus a long conversation history is billed on each request, not once. If you are moving from a provider where you had tuned that down, re-measure before you assume the new bill looks like the old one.

## The part you did not have before

Every response comes back with a signed Ed25519 receipt you can check independently with `malibu-verify`. It answers a question your current provider leaves you guessing on: which model actually served this request, and can I prove it later. The mechanics are in [the receipt post](/blog/signed-inference-receipt); the short version is that verification is a local command, not a support ticket.

## Cutover checklist

1. Put the base URL and key in environment variables, and keep the old provider behind a flag for a week.
2. Map every model string in your codebase, including the ones hiding in test fixtures and eval harnesses.
3. Re-run your eval set against the new models. Same prompts, same scoring, and read the diffs rather than the aggregate score.
4. Re-measure token accounting on your longest prompts, since input tokens repeat every turn.
5. Turn on receipt verification in staging so the check is wired before you need it.
6. Shift traffic by percentage, not all at once, and watch the error rate per model rather than in aggregate.

## What you should not expect

Compatibility is about the wire format, not about behavior. A model on this catalog is not a behavioral clone of whatever you were calling before, even when the name looks familiar. Latency and throughput vary by which provider machine serves a given request, so benchmark your own workload instead of trusting a leaderboard. And if your integration depends on fine-tuning, batch jobs, or an assistants-style abstraction, check the current API surface before you plan the migration, because those are not part of the compatibility promise.

The point of the compatible endpoint is narrower than a full platform swap. It is that the plumbing you already wrote keeps working, so the decision about which model serves your traffic becomes a config change you can make on a Tuesday, and reverse on a Wednesday if the evals disagree.
