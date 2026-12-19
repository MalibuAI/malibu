---
title: Can a Mac run large language models?
headline: Can a Mac run large language models? Yes, and the interesting part is serving them.
category: Explainer
date: 2026-12-15
author: The Malibu team
description: Apple Silicon Macs run large language models because unified memory removes the copy step between CPU and GPU. Here is what fits, what does not, and why serving is a different job than chatting.
lede: A Mac is not a datacenter GPU, and it does not need to be. Unified memory and MLX make Apple Silicon genuinely good at holding large open models in memory, and the honest limits show up in throughput, not in whether it works at all.
heroImage: /images/brand/blog-hero-pre-beta.svg
heroAlt: A stylized Malibu sunrise over the ocean, with a single laptop silhouette on the shoreline and a faint mesh of connected nodes rising above the horizon, suggesting one machine serving into a wider network.
ogImage: /images/brand/blog-hero-macbook-sunset-mesh.jpg
keywords: [run llm on mac, apple silicon llm inference, mlx, unified memory, local llm serving]
draft: false
---

Yes. A modern Apple Silicon Mac can load and run large language models, including models with tens of billions of parameters, and it can do it without a discrete GPU. The more useful question is what "run" means: a chat window on your desk and a serving endpoint on a network have very different requirements.

## Why unified memory changes the math

On a typical desktop with a discrete GPU, model weights live in GPU memory and everything else lives in system memory. Moving a model across that boundary is a copy, and the copy is slow. On Apple Silicon, the CPU, GPU, and Neural Engine share one memory pool. The weights sit in that pool once, and the GPU reads them directly.

That has two consequences that matter for inference:

- **Capacity is the headline.** A laptop with a large unified memory configuration can hold a model that would not fit on a consumer GPU with the same price tag. Memory capacity, not raw compute, is usually what decides whether a model runs at all.
- **Bandwidth is the tradeoff.** Datacenter accelerators pair their memory with much wider buses. Token generation is memory-bandwidth bound, so a Mac will not match a datacenter GPU on tokens per second per box. It was never going to.

## What fits on one machine

The arithmetic is straightforward. Quantized weights take roughly half a byte per parameter at 4-bit, so a 30B model lands somewhere around 15 to 18 GB before you add the KV cache and runtime overhead. A 70B model at the same precision lands around 35 to 40 GB. Larger memory configurations hold larger models; smaller ones hold smaller models. There is no magic in it, and no benchmark needed to reason about whether a given model fits.

MLX, Apple's array framework for Apple Silicon, is built around this memory model. It keeps arrays in unified memory, compiles work for the GPU, and ships quantization support, which is why you see MLX-format weights in the wild and in model catalogs. A model published as an MLX build is already shaped for this hardware.

## The honest limits

It is worth being specific about where a Mac loses, because the answer to "can it run" is not the same as "should it serve everything."

- **Peak throughput per machine.** A single Mac serves fewer concurrent requests per second than a datacenter accelerator. If your workload is a firehose of short chat turns at high concurrency, a Mac is the wrong tool.
- **Memory bandwidth.** Generation speed tracks bandwidth. Wider datacenter memory buses win that comparison, and no amount of software changes the physics.
- **Thermals and duty cycle.** A laptop under sustained load will throttle and will eventually want to sleep. A machine that is awake and idle is a great provider; a machine that is being carried around in a backpack is not.
- **Multi-node scaling.** There is no interconnect here that rivals a datacenter fabric. One Mac is one box.

Where a Mac wins is capacity per dollar, power draw per token, and the fact that the hardware already exists. Two hundred million Apple Silicon Macs are already deployed. Most of them are idle most of the day.

## Serving is a different job than chatting

A chat session is one user, one request at a time, and a human waiting. Serving is continuous batching, a KV cache that has to be managed across concurrent requests, admission control, timeouts, and accounting. The model is the same; the surrounding system is not.

This is the part that trips up most local-LLM setups. A script that loads weights and generates text is a demo. A provider needs a scheduler, a queue, a way to report what it did, and a way for a buyer to check that report. Malibu's provider software handles that layer, and every response carries a signed receipt so the buyer can verify which model served the request.

## What the catalog looks like

The rate card spans a wide range, from tiny models that fit almost anywhere to frontier models that need real memory. A sample of the current catalog, in USD per 1M tokens (input / output):

| Model | Input | Output |
|---|---|---|
| liquidai/lfm3-1.7b | $0.0135 | $0.027 |
| meta-llama/llama-3.2-3b-instruct | $0.0135 | $0.027 |
| prism-ml/ternary-bonsai-2-2b-mlx-2bit | $0.0135 | $0.027 |
| qwen3-30b-a3b-instruct-2507 | $0.072 | $0.24 |
| nemotron-3.5-bolt-74b-a9b | $0.068 | $0.136 |
| openai/gpt-oss-120b | $0.08 | $0.4 |
| moonshotai/kimi-k3 | $1.99 | $9.95 |

That spread is the point. A network of Macs does not have to serve the largest model in the catalog to be useful. It has to serve the models that fit its memory, at a price that reflects the power it actually draws.

## Why this matters for a network

A datacenter has to be built: land, permits, grid interconnection, cooling, and a multi-year construction schedule. A Mac provider is already plugged in. The gap between "I have an idle machine" and "I am serving paid inference" is software, not concrete.

Malibu's design treats mining state and serving state as the same thing. A provider that is online and staked is available to serve, and the work it does is metered and receipted. That is what turns a pile of laptops into capacity a buyer can actually route to.

## Try it

If you have an Apple Silicon Mac, the fastest way to see the answer for yourself is to point an OpenAI-compatible client at `api.malibu.tech`, change one URL, and send a request. If you would rather be on the supply side, the provider software runs on the machine you already own. Either way, the question stops being theoretical the moment the first token comes back.
