# Malibu Data Processing Addendum (DPA) Template

This Data Processing Addendum ("DPA") supplements the Malibu Terms (https://malibu.tech/terms/) and Privacy Policy (https://malibu.tech/privacy/) when Customer ("Controller") uses Malibu ("Processor", Singapore; contact: team@malibu.tech) to process personal data.

## 1. Roles, Scope & Execution Boundary

1. **Roles:** Customer is Controller and Malibu is Processor for personal data in API payloads or billing records.
2. **Route Selection Controls Execution Boundary:**
   - **Confidential TEE (`*-tee`):** Runs inside attested Intel TDX / NVIDIA Confidential Compute enclaves using RAM-only RFC 9458 EHBP keys, strict ZDR, and post-request RAM zeroization.
   - **Routed & Community Apple Silicon Pools:** Non-`-tee` routes decrypt at Malibu's gateway over TLS to external endpoints or admitted Mac host RAM. Customer selects `*-tee` when enclave isolation is required.
3. **Excluded Data:** Not for HIPAA PHI or PCI-DSS cardholder data; Customer shall not submit PHI requiring a BAA.

## 2. Instructions & Training Prohibition

Malibu processes prompts solely to route inference, enforce limits/budgets, meter usage, and settle credits, and **never** uses prompts/outputs to train or fine-tune models or sell personal data.

## 3. Data Retention

- **Prompts/completions:** Zero DB persistence on Confidential TEE routes; 60s identical-retry cache and Mac prompt caches apply only where documented in Privacy Policy (skipped on TEE).
- **Operational logs:** Request/web logs ~14 days; service logs up to ~5 weeks; billing hashes kept for settlement integrity.

## 4. Security, Transfers & Deletion

Malibu maintains TLS, Intel TDX memory encryption, seccomp confinement, CI non-logging guards, KMS-encrypted gateway DBs, Ed25519 KBF weight verification, and breach notice without undue delay. EU/UK/Swiss GDPR Chapter V transfers incorporate EC Standard Contractual Clauses (Module Two), alongside Singapore PDPA 2012 protections. Request access, deletion, or a countersigned copy via `team@malibu.tech`.
