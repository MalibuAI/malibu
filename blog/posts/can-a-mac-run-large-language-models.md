---
title: Can a Mac run a large language model? The memory math
headline: Can a Mac run a large language model? The memory math.
category: Engineering
date: 2026-12-23
author: The Malibu team
description: A Mac can serve a 100B-class open model today. The limit is unified memory and bandwidth, not compute. Here is the arithmetic, and where Apple Silicon honestly loses.
lede: Serving an LLM on a Mac is a memory problem wearing a compute costume. Weights, KV cache, and headroom decide what fits. Bandwidth decides how fast it comes out. Everything else is configuration.
heroImage: /images/brand/blog-hero-pre-beta.svg
heroAlt: A stylized MacBook on a sunset-lit desk with a mesh of glowing nodes rising from its screen, each node tagged with a model size from 3B to 120B, and a memory gauge beside it showing how much unified memory each one needs.
ogImage: /images/brand/blog-hero-macbook-sunset-mesh.jpg
keywords: [run llm on mac, apple silicon llm inference, unified memory llm, local llm memory requirements, mixture of experts inference]
draft: false
---

A Mac can run a large language model. It has been able to for a while. The interesting question in late 2026 is a different one: which models, at what speed, and whether the machine sitting idle on your desk is worth more to you serving tokens than it is doing nothing.

The answer to all three comes down to memory, not compute.

## Decode is a bandwidth problem wearing a compute costume

Training is compute-bound. Serving mostly is not.

When a model generates a token, it has to read the weights that participate in that token's forward pass. Every token. So the ceiling on single-stream generation speed is roughly:

    tokens per second <= effective memory bandwidth / bytes of active weights

That is the whole story for single-stream decode. A model that occupies 15 GB on a machine sustaining 400 GB/s tops out near 26 tokens per second, and real numbers land below that ceiling because of KV cache traffic, attention, sampling, and framework overhead.

Prefill, the part that reads your prompt, is the opposite. It is compute-bound and parallel, which is why a long prompt can take longer than the answer that follows it.

Apple Silicon's defining property here is unified memory. The CPU and GPU address the same pool, so a model does not have to be split across a small VRAM budget and system RAM. The defining limitation is bandwidth: the higher-end Apple chips sustain hundreds of gigabytes per second, well below the HBM on datacenter accelerators. That gap is real, and it is the honest reason a Mac is not a substitute for a batched GPU server.

But that is a much narrower claim than "cannot run a large model." Most of the world's inference is not a batched GPU server.

## The arithmetic you actually need

Weights dominate. Multiply parameter count by bytes per parameter:

| Parameters | 4-bit (~0.5 B/param) | 8-bit (~1 B/param) | bf16 (~2 B/param) |
|---|---|---|---|
| 3B | ~1.5 GB | ~3 GB | ~6 GB |
| 8B | ~4 GB | ~8 GB | ~16 GB |
| 30B | ~15 GB | ~30 GB | ~60 GB |
| 120B | ~60 GB | ~120 GB | ~240 GB |

Then add two things people forget:

1. **KV cache.** It grows with context length, layer count, and concurrency. A short chat turn costs little. A 100k-token context on a large model costs several gigabytes.
2. **Runtime overhead.** Activations, scratch buffers, the tokenizer, the framework itself. Leave room.

A practical rule: pick a quantization where weights plus KV cache plus overhead land at roughly 70 to 80 percent of your unified memory. The remaining headroom is what keeps the machine from swapping, and swapping turns a fast model into a slow one.

By that rule, a 64 GB Mac comfortably serves 30B-class models at 4-bit and can squeeze a 120B-class model at 4-bit if the context stays modest. A 128 GB machine does the 120B class with room to breathe. An 8B model at 4-bit runs on almost anything.

## Sparse models change the fit-versus-speed trade

Dense models scale badly on a memory-bound machine: every parameter is read for every token. Mixture-of-experts models break that link. Total parameters set the memory footprint; a much smaller active set does the per-token work.

That is why the catalog has so many `-a3b` and `-a9b` names in it. A 30B model with roughly 3B active parameters occupies 30B worth of memory but reads far less per token, so it generates faster than a dense 30B would on the same machine.

The catalog carries these models at prices that reflect it:

| Model | Input $/1M | Output $/1M |
|---|---|---|
| deepseek/deepseek-v4.1-flash | 0.042 | 0.175 |
| qwen3-30b-a3b-instruct-2507 | 0.072 | 0.24 |
| nemotron-3-nano-30b-a3b | 0.08 | 0.16 |
| openai/gpt-oss-120b | 0.08 | 0.4 |
| moonshotai/kimi-k3.1-pro | 0.45 | 2.95 |
| anthropic/claude-sonnet-5.5 | 1.59 | 7.95 |
| anthropic/claude-fable-5.2 | 6.19 | 30.95 |

A 120B-class open model at eight cents per million input tokens is the number worth sitting with. That price exists because the hardware serving it did not have to be bought for the purpose.

## Where the Mac loses, plainly

Three places, and none of them are going away:

- **Concurrency.** A datacenter accelerator serves many sequences at once by batching, which amortizes weight reads across requests. A single Mac serves a handful. Per-token cost on a Mac is excellent when the machine is otherwise idle and poor when you need to serve a thousand users at once.
- **Prefill on long prompts.** Compute-bound work is where the accelerator's advantage is largest. Long-document and long-context workloads feel this first.
- **Scale-out.** Multiple Macs can cooperate, but the interconnect is a network, not NVLink. Tensor parallelism across machines costs more than it saves for most models.

The honest framing: a Mac is not competing with a batched cluster for the same request. It is competing with being switched off.

## From "it runs" to "it earns"

This is the part that changes the economics. On Malibu, mining state is serving state. There is no separate proof-of-work loop burning cycles next to the inference server. A provider that lists a model and serves requests is doing the network's work by definition, and the signed receipt attached to each response is the record of it.

That collapses two things that used to be separate: the machine that earns and the machine that answers. You do not buy hardware to mine and then buy different hardware to serve. You point the machine you already have at a model that fits in its memory, and it starts answering.

The endpoint is OpenAI-compatible at `api.malibu.tech`, so a client that already speaks that shape changes one URL. Pricing runs through Member Tiers (Starter, Builder, Pro, Max) for deposit discounts, and the Unlimited Plan for flat-rate coding-agent use.

## How to find out on your own machine

1. Pick a model whose 4-bit footprint plus KV cache fits in about 75 percent of your unified memory.
2. Measure prefill and decode separately. They have different bottlenecks, and averaging them hides both.
3. Watch memory pressure during a long context, not during a short one. That is where the swap shows up.
4. If the numbers hold, list it. The catalog already spans 1.7B to 120B, and the distance between "runs on my desk" and "served a paying request" is one configuration file.

The Mac in your bag can serve a model that would have needed a rack a few years ago. It will not serve it to a thousand people at once, and it does not need to. It needs to serve it well enough that leaving it idle stops being the obvious choice.
