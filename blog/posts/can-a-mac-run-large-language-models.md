---
title: Can a Mac run large language models?
headline: Yes. Here is what actually fits, and why it pays.
category: Engineering
date: 2026-12-18
author: The Malibu team
description: Unified memory removes the VRAM ceiling that limits discrete GPUs, which is why Apple Silicon can serve large sparse models. A practical guide to what fits on which Mac, what a Mac is bad at, and how an idle machine turns into paid inference capacity.
lede: The picture most people have of a laptop running a language model is a fan at full tilt and one word per second. That picture was accurate once. It is not accurate now, and the reason comes down to one architectural difference that most comparisons skip past.
heroImage: /images/brand/blog-hero-pre-beta.svg
heroAlt: A stylized Malibu sunrise over the ocean with a single Mac on a desk, its unified memory pool drawn as one glowing reservoir shared by CPU and GPU, and a small stack of model weights resting inside it.
ogImage: /images/brand/blog-hero-macbook-sunset-mesh.jpg
keywords: [run llm on mac, apple silicon llm inference, mlx inference, unified memory llm, local llm serving]
draft: false
---

The question usually arrives with a picture attached: a laptop with its fans at full tilt, a model that answers one word at a time, a machine that was never meant to do this. That picture was accurate once. It is not accurate now, and the reason comes down to one architectural difference that most comparisons skip past.

## The difference is where the memory lives

On a discrete GPU, model weights live in VRAM. To serve a model you have to fit the weights, the KV cache, and the runtime into that fixed pool, and you move data across a bus to get it there. A 24 GB card is a 24 GB ceiling, no matter how much system memory sits next to it.

Apple Silicon does not work that way. The CPU and GPU share one pool of unified memory. Weights loaded into that pool are already where the GPU reads them. There is no separate VRAM budget to blow and no host-to-device copy of the weights on every step. The ceiling becomes the machine's total memory, and Apple sells machines with a lot of memory.

That is the mechanism. Everything else follows from it.

## Three numbers decide what fits

**Parameter count.** Weight memory scales with the number of parameters. A 1B model is small. A 120B model is not.

**Precision.** Quantization trades a little quality for a lot of memory. At 4-bit, weights cost roughly half a byte per parameter. At 8-bit, roughly a byte. So an 8B model lands near 4 GB at 4-bit, a 32B model near 16 GB, and a 120B model near 60 GB, before KV cache and runtime overhead.

**Active parameters per token.** Some models are sparse. A name like 30B-a3b means 30 billion total parameters with about 3 billion active per token. Memory tracks the total. Compute tracks the active slice.

Put those together and you get a rough map:

| Model shape | Weight memory at 4-bit | Fits comfortably on |
| --- | --- | --- |
| 1B to 3B dense | under 2 GB | any recent Mac |
| 8B dense | about 4 GB | 16 GB |
| 30B dense | about 16 GB | 32 GB |
| 70B dense | about 35 GB | 64 GB |
| 120B sparse | about 60 GB | 128 GB |

These are arithmetic, not benchmarks. Real memory use depends on the runtime, the quantization scheme, context length, and how many requests you keep in flight at once.

## Sparse models change the math twice

A sparse mixture-of-experts model splits its weights into experts and routes each token through a small subset of them. The catalog on Malibu shows the shape of this clearly: `nemotron-3.5-bolt-74b-a9b` carries 74 billion total parameters with roughly 9 billion active, `qwen3-30b-a3b-instruct-2507` carries 30 billion with roughly 3 billion active, and `openai/gpt-oss-120b` is a 120B sparse model.

Two consequences matter on a Mac.

First, compute per token follows the active slice, not the total. A 120B sparse model does not do 120B worth of arithmetic per token, which is why it can generate at a usable rate on hardware that would choke on a dense model of the same size.

Second, memory still follows the total. Every expert has to be resident somewhere. Sparsity buys you speed, not space. If you want the 120B sparse model, you still need the memory to hold it.

That trade is unusually good for Apple Silicon, because memory is the resource a Mac has and raw accelerator bandwidth is the resource it does not.

## What a Mac is not

Honesty matters more than enthusiasm here, so here is the other side.

Datacenter accelerators use high-bandwidth memory and interconnect built for throughput across many devices. A Mac is a single node. It does not train frontier-scale models, it does not do large-scale fine-tuning, and it does not compete on raw bandwidth with a rack of accelerators.

Long-context serving is also memory-hungry in a way people underestimate. The KV cache grows with context length and with batch size, so serving 32 concurrent requests at a long context can consume more memory than the weights themselves. A model that fits on paper may not fit under real load.

And a Mac is not a cluster. One machine is one machine. The interesting claim is not that a Mac beats a datacenter. It is that a Mac is good enough at a specific job, and there are a very large number of them sitting idle.

## Serving is a different job than chatting

Running a model locally for yourself is easy. Serving one is a different set of problems: admission control, batching, KV cache management, streaming responses, timeouts, model load and unload, and picking a quantization that leaves headroom for concurrency.

This is where most local-inference guides stop, and it is the part that actually matters if the machine is supposed to earn anything. A chat session has one user and no deadline pressure. A serving endpoint has many callers, and every one of them expects a stream that starts promptly and finishes.

## Where the paid part comes in

Malibu's premise is that mining state is serving state. A machine that is already running a model is already producing the thing buyers want. There is no separate proof-of-work loop burning cycles for nothing. Providers serve inference, buyers pay per token, and every response carries a signed Ed25519 receipt so the caller can verify which model actually served the request.

The rate card makes the range concrete. A few entries from the current catalog:

| Model | Input, per 1M tokens | Output, per 1M tokens |
| --- | --- | --- |
| `meta-llama/llama-3.2-3b-instruct` | $0.0135 | $0.027 |
| `deepseek/deepseek-v4.1-flash` | $0.042 | $0.175 |
| `openai/gpt-oss-120b` | $0.08 | $0.4 |
| `moonshotai/kimi-k3` | $1.99 | $9.95 |

The spread is the point. Small dense models run on small Macs and earn small amounts per token. Large sparse models need real memory and earn more. A machine that is already on, already paid for, and otherwise idle does not need to earn much to be worth running.

## What to actually do

If you have an Apple Silicon Mac, start by measuring what you have. Check total unified memory, then subtract room for the operating system, the KV cache, and the runtime. Pick a model that fits with headroom rather than one that fits exactly.

Then choose a runtime built for Apple Silicon. MLX is Apple's array framework for this hardware and it uses the unified memory model directly, which is why it is the common starting point. Quantize to 4-bit or 8-bit depending on how much room you have left, and test under concurrent load before you point real traffic at it.

Then decide whether the machine should be earning. The fleet of Apple Silicon Macs already sitting on desks is enormous, and most of them spend their day waiting for a human to type. Turning one into a provider is a software change, not a hardware purchase.

The answer to the original question is yes. The useful follow-up question is what you want the machine to do while it waits.
