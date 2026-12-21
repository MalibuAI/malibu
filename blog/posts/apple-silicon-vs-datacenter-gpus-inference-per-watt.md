---
title: Apple Silicon vs datacenter GPUs for inference, per watt
headline: Apple Silicon vs datacenter GPUs, per watt.
category: Engineering
date: 2026-12-21
author: The Malibu team
description: A per-watt comparison of Apple Silicon and datacenter GPUs for LLM inference, with the three different questions people keep collapsing into one, where each platform genuinely wins, and the utilization number that decides the argument.
lede: Every few weeks someone posts a chart claiming a Mac Studio beats a datacenter GPU, and every few weeks someone posts the opposite chart. Both are usually measuring different things. Here is the honest version: what per-watt actually means for inference, where unified memory wins, where HBM wins, and the one number that settles it.
heroImage: /images/brand/blog-hero-pre-beta.svg
heroAlt: A stylized Malibu sunrise over the ocean, with two clusters of compute nodes above the horizon: a dense rack of tall nodes on one side and a scattered constellation of small Mac-shaped nodes on the other, both wired to the same rising sun.
ogImage: /images/brand/blog-hero-macbook-sunset-mesh.jpg
keywords: [apple silicon vs GPU inference, M-series inference efficiency, per watt inference, unified memory LLM, decentralized ai compute]
draft: false
---

Every few weeks someone posts a chart claiming a Mac Studio beats a datacenter GPU, and every few weeks someone posts the opposite chart. Both are usually measuring different things, and neither tells you what it costs to serve a token.

This post is our attempt to be precise about it. We run inference on Apple Silicon, so we have an obvious bias, and the honest way to handle that bias is to say up front where Macs lose. They lose in several places, clearly and permanently. They also win in places that matter more than the benchmark threads admit, and the reason is not raw throughput.

## Three different questions wearing the same word

"Per watt" gets used for at least three unrelated measurements. Almost every argument about Macs versus GPUs is two people answering different ones.

**Watts at the wall per token.** Total facility power divided by tokens produced. For a datacenter this includes cooling, power distribution losses, and the idle capacity held in reserve for peak load. For a Mac it includes the machine, its fan, and whatever else is plugged into the same strip.

**Tokens per second per dollar of hardware.** A capital efficiency question. It rewards hardware that is cheap and busy, and punishes hardware that is expensive and idle.

**Cost per million tokens to a buyer.** The only one that shows up on an invoice. It folds in hardware, power, utilization, and margin, and it is the number a developer actually cares about.

A Mac can win the second and lose the first. A datacenter GPU can win the first and lose the third, because the first assumes the GPU is saturated and the third has to survive the hours it is not.

## Where Apple Silicon genuinely wins

**Unified memory removes a whole class of work.** On a discrete GPU, weights live in device memory and every layer boundary that touches the host pays a copy. On Apple Silicon the CPU and GPU address the same pool. A model that fits stays resident, and there is no separate VRAM budget to plan around. For inference specifically, where the working set is the weights and they never move, this is a real structural advantage rather than a benchmark trick.

**Memory bandwidth per watt at the package level.** Inference decode is memory-bound, not compute-bound. Each generated token requires reading the active weights once. That makes bandwidth the binding constraint for single-stream generation, and it makes the ratio of bandwidth to power draw the number that matters. Apple Silicon's memory sits in the same package as the compute, which is a favorable arrangement for that ratio.

**The hardware already exists.** This is the part benchmarks ignore entirely. A datacenter GPU has to be bought, racked, powered, cooled, and depreciated before it serves its first token. The embodied energy and the embodied capital are both sunk costs that a per-watt chart quietly excludes. There are already a very large number of Apple Silicon machines in the world, most of them idle for the majority of the day. Serving inference on capacity that is otherwise asleep changes the denominator of every efficiency calculation, because the marginal cost of turning it on is electricity and nothing else.

**No facility multiplier.** A datacenter pays for cooling and power distribution on top of compute. A Mac on a desk pays for a fan. The gap between compute power and facility power is where a surprising amount of the real cost lives.

## Where datacenter GPUs genuinely win

**Absolute bandwidth and absolute FLOPS.** A top-end accelerator has more of both, by a wide margin. If your constraint is time to first token on a very large model, or raw tokens per second on a single stream, the accelerator wins and it is not close.

**Batching at high concurrency.** This is the big one. A GPU serving many concurrent requests amortizes the weight read across the batch, so throughput per weight-read climbs steeply with concurrency. A single Mac serving one request at a time gets no such amortization. At high concurrency, the accelerator's advantage compounds.

**Interconnect.** Models that do not fit on one device need fast links between devices. That is a solved problem in a datacenter and an open one on a desk.

**Serving stack maturity.** Continuous batching, paged attention, speculative decoding, and the rest of the modern inference toolkit were built for CUDA first. MLX and the Apple Silicon ecosystem are catching up quickly, but they started later.

None of these are going away. A network that pretends Macs beat GPUs at everything is lying to its providers.

## The number that actually decides it: utilization

Here is the part that reframes the whole comparison.

Per-watt figures assume the accelerator is busy. Datacenter GPUs are provisioned for peak, which means a meaningful fraction of the fleet sits idle waiting for the peak to arrive. That idle capacity still draws power, still occupies a rack, and still depreciates. The efficiency of a GPU is a function of how full it is, and the honest number is the average across a day, not the peak in a benchmark.

Macs have the opposite profile. They are provisioned for a person, not for a workload, and they are idle most of the time. A network that can schedule inference onto machines that would otherwise be asleep is not competing on peak throughput. It is competing on the utilization of capacity that already exists.

That is the entire thesis, and it is why the comparison has to be made at the network level rather than the device level. One Mac against one GPU is a loss. A large number of Macs against the idle fraction of a GPU fleet is a different question, and it is the question that matters for the models people actually run.

## What we publish and what we refuse to publish

We will not print a tokens-per-joule figure we have not measured on our own hardware. Fabricated efficiency numbers are the fastest way to lose the argument permanently, and there are enough of them in circulation already.

What we do publish is verifiable per request: the model that served it, the token counts, the price, and a signed receipt you can check independently. If you want to know what a workload costs on this network, you can run it and read the receipt. That is a stronger claim than any chart.

## Reading the rate card as an efficiency signal

Prices on the network are a decent proxy for where per-watt economics bite hardest. Small and mid-size models with efficient architectures are priced where they are because they are cheap to serve:

- `deepseek/deepseek-v4.1-flash` at $0.042 in / $0.175 out per 1M tokens
- `meta-llama/llama-3.2-3b-instruct` at $0.0135 / $0.027 per 1M tokens
- `gemma-4-26b-a4b-it` at $0.072 / $0.24 per 1M tokens
- `qwen2.5-coder-32b-instruct` at $0.425 / $0.85 per 1M tokens
- `anthropic/claude-sonnet-5.5` at $1.59 / $7.95 per 1M tokens

The pattern is not subtle. Sparse and small models, where the active parameter count per token is low, are where a memory-bound device with modest absolute bandwidth is most competitive. Frontier-scale dense models are where the accelerator's advantage is largest, and the price reflects that too.

## How to check any of this yourself

Do not take our word for the mechanics. Run a workload, read the receipt, verify the signature. The receipt tells you which model served the request and what it cost. If a provider is overcharging or misrepresenting what ran, the receipt is how you find out, and it is the same artifact whether the machine underneath is a Mac or anything else.

The per-watt argument will keep going in circles for as long as people compare peak numbers to average ones. The way out is not a better chart. It is a receipt per request and a network honest about where its hardware loses.
