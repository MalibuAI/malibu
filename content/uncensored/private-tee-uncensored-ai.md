---
title: Private TEE Uncensored AI vs. Standard Routes
description: Learn how Malibu isolates private uncensored inference inside Intel TDX and NVIDIA TEEs with RFC 9458 EHBP, OS confinement, and public DCAP checks.
directAnswer: Malibu's confidential TEE routes bind RFC 9458 EHBP request body encryption to hardware-attested Intel TDX v4/v5 report_data and Confined ZDR Tier 1/2 OS sandboxing, verifiable live at malibu.tech/verify, contrasting clearly with non-TEE community Apple Silicon pool routes.
updated: 2026-12-13
verifiedAt: 2026-12-13
breadcrumb: Private TEE Uncensored AI
ctaLabel: Inspect live TDX proof
ctaHref: /verify/
faq: [{"q":"What can I actually verify at malibu.tech/verify today?","a":"You can fetch the live RFC 9458 EHBP HPKE key config and Intel TDX DCAP quote and event log from api.malibu.tech, confirm the PCK certificate chain to the pinned Intel SGX Root CA, check TD policy and quote signatures, and verify SHA256(ohttp-keys) || confinement_hash inside the 64-byte report_data field. Because TCB level is unchecked and RTMR3 is unpinned, live verification returns status PARTIAL honestly."},{"q":"What does Confined ZDR Tier 1 and Tier 2 add beyond standard TEE hosting?","a":"Tier 1 enforces ephemeral RAM-only HPKE keys, Go clear() RAM zeroization after request handling, Linux seccomp-bpf and Landlock ABI v1-v3 syscalls, macOS Seatbelt socket restrictions, and CI non-logging checks. Tier 2 adds exhaustive BFS formal state-machine proofs of zero-data-retention invariants and reproducible Go Linux builds."},{"q":"When should I choose a TEE route instead of community Apple Silicon pool models?","a":"Always choose confidential TEE routes (or local Mac inference in Malibu.app) for proprietary codebases, legal discovery, medical notes, API keys, or sensitive internal research. Standard community Apple Silicon pool routes process prompts in host operator memory and carry a lower cost profile accordingly."}]
related: [{"href":"/verify/","title":"Public Verification Center","description":"Run live Intel TDX DCAP and RTMR replay verification directly in your browser or via CLI."},{"href":"/uncensored/","title":"Uncensored AI Hub & Live Catalog","description":"Filter live uncensored models by TEE isolation vs Apple Silicon MLX routing."},{"href":"/docs/network/confined-zdr","title":"Confined ZDR & EHBP Docs","description":"Full cryptographic specification for EHBP channel binding and formal BFS proofs."},{"href":"/models/deepseek-v4.1-flash-1214-uncensored-tee/","title":"DeepSeek V4.1 Flash 1214 Uncensored TEE","description":"Live pricing, 1M context window, and SDK examples for the TEE-isolated uncensored route."}]
---

# Private TEE Uncensored AI vs. Standard Routes

Unaligned weights only solve half of the problem for developers working with proprietary or sensitive material. If an API server logs prompts for analytics, buffers plaintext request bodies in shared reverse proxies, or relies solely on policy promises instead of cryptographic isolation, confidential work remains exposed.

Most providers ask users to trust a "Zero Data Retention" checkbox in a dashboard. Malibu takes the verification path instead: publishing **live hardware attestation quotes, encrypted body key bindings, OS confinement hashes, and formal state-machine proofs** so any client can verify the route before sending data.

## Three Distinct Privacy Boundaries on Malibu

Malibu never merges isolated hardware enclaves and community GPUs under a blurred marketing label. Every SKU in our catalog falls into one of three explicit execution boundaries:

1. **Local Apple Silicon in Malibu.app:** Models run locally inside Malibu's Mac application with zero external network calls for inference.
2. **Confidential Hardware TEE Routes (Intel TDX & NVIDIA Confidential Compute):** Marked explicitly as TEE SKUs such as [DeepSeek V4.1 Flash 1214 Uncensored TEE](/models/deepseek-v4.1-flash-1214-uncensored-tee/) ($0.45 in / $1.79 out per 1M tokens, 1M context). Requests travel under **RFC 9458 EHBP** body encryption directly into an attested runtime.
3. **Standard Community Apple Silicon Pool Routes:** Open-weight MLX instances hosted by vetted operator Macs under Ed25519 signed receipts. Prompts reside in host Mac RAM while generating tokens, meaning operators technically have memory access. Do not submit confidential secrets, PII, or unredacted customer records to community pool routes.

## Inside the Cryptographic & OS Confinement Stack

Even inside a cloud enclave, standard HTTP servers can leak prompt material through debug logs, crash dumps, or swap files. Malibu's confidential router enforces two layers of defense:

- **RFC 9458 EHBP Channel Binding:** Clients obtain HPKE public keys (`DHKEM(X25519, HKDF-SHA256)` + `AES-256-GCM`) and verify that `SHA256(ohttp-keys) || confinement_hash` equals the 64-byte `report_data` signed inside the Intel TDX v4/v5 quote.
- **Confined ZDR Tier 1 (Runtime Hardening):** Ephemeral RAM-only HPKE key pairs, explicit Go `clear()` memory zeroization on request completion, strict ZDR cache/store stripping, Linux `seccomp-bpf` + `Landlock` ABI v1-v3 syscall isolation + `prctl(PR_SET_DUMPABLE, 0)`, macOS Seatbelt `(vnode-type SOCKET)` sandboxing on signed Mac workers, and CI non-logging assertions.
- **Confined ZDR Tier 2 (Formal Verification & Reproducible Builds):** Exhaustive BFS state-machine proofs covering four ZDR invariants across key lifecycle and request teardown, paired with reproducible Go Linux build metadata cross-checked on `/verify/`.

## Honest Attestation Status Today

At [malibu.tech/verify](/verify/) (or from your shell via `malibu-verify tee` and `GET https://malibu.tech/api/tee-attestation`), Malibu inspects `api.malibu.tech` running `dstack 0.6.7` on Intel TDX live in production:

- **What verifies live today:** PCK certificate chain anchored to the pinned Intel SGX Root CA, TD Quoting Enclave identity, Intel DCAP ECDSA quote signature, TD policy flags, RTMR0-3 event log replay (`compose_hash`), and `ohttp_keys_sha256` inside `report_data`.
- **Why live verification reports `PARTIAL`:** Hardware TCB level is currently unchecked and `RTMR3` is unpinned (matching exit code `3` in `malibu-verify tee` and `status: "PARTIAL"` from `/api/tee-attestation`), so Malibu surfaces that limitation transparently rather than overstating full TCB sign-off.

To test a confidential uncensored prompt immediately, mint an API key at [Console Keys](/console/keys/) and target `deepseek-v4.1-flash-1214-uncensored-tee`, or audit the full specification in [Confined ZDR & EHBP Docs](/docs/network/confined-zdr).
