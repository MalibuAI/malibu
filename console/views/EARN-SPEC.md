# Console Earn View Specification

**Status:** Canonical UI and client-contract spec for `/console/?view=earn` (source-only; not copied into `dist/` by Vite)
**Reconciled to:** `console/views/earn.js`, `console/views/earn-helpers.mjs`, `console/seller-session.mjs`, `console/seller-bind.mjs`, and `SPEC-056` v0.4.19.

This document specifies the Console Earn view's auth lifecycle, step state machine, Gateway contract, error-code parity, UI/security invariants, and test coverage. Normative backend rules live in `SPEC-056` and `SPEC-005` Appendix H.

---

## 1. Auth & Session Lifecycle

- **Wallet-first SIWE (`ml_seller_` session key):**
  - Visitors can sign in with an injected Base wallet (`window.ethereum`) without GitHub.
  - Flow: `eth_requestAccounts` -> `POST /v1/seller/auth/challenge` -> client verifies `challengeMatches(message, address, nonce, 8453)` (`malibu.tech`, `https://malibu.tech/seller/auth`, `Version: 1`, `Chain ID: 8453`, exact address and nonce) -> EIP-191 `personal_sign` (no gas, no transaction) -> `POST /v1/seller/auth/keys` with `{ address, nonce, signature, label: 'Malibu Console' }`.
  - Keys minted with label `Malibu Console` expire after 24 hours on the Gateway (`SPEC-056` v0.4.12). At the 20-key cap, the Gateway evicts the oldest live session key so Console sellers are never locked out.
  - The Console stores `{ key, wallet, payoutBound }` in `sessionStorage` under `malibu.earn.seller_session` (`console/seller-session.mjs`). It is never written to `localStorage`, cookies, or the URL.
  - Wallet sign-in automatically locks the signing Base address as the seller's payout wallet (`payout_wallet_bound: true`), completing Step 4 without a second signature.
- **Sign out and key revocation:**
  - Clicking **Sign out** calls `revokeSellerKey(key)` -> `DELETE /v1/seller/auth/keys/current` with `Authorization: Bearer <ml_seller_key>` and `keepalive: true` (best effort; 404 on older Gateways and 401 on expired/revoked keys are ignored), clears `malibu.earn.seller_session` and the onboarding timer, bumps `sessionGen`, wipes in-memory `ephemeralKey` and account state, and returns to Step 1 (or falls back to an active GitHub Console key if one is present).
  - Any `401 invalid_seller_key` response ends the wallet seller session immediately.
- **GitHub and Google OAuth with fresh `seller_bind` ticket (`SPEC-056` v0.4.19):**
  - Both Google OAuth (verified email) and GitHub OAuth are supported Console sign-in paths using the Console bearer key (`authMode() === 'key'`).
  - First-time payout-wallet binding for a Google or GitHub Console seller requires a fresh OAuth ticket (`GET /auth/google/start?action=seller_bind&return_to=...` or `GET /auth/github/start?action=seller_bind&return_to=...`) opened in a popup (`malibu-seller-bind`) so the in-memory provider key survives. `/console/auth/callback.html` reads `#seller_bind=<ticket>` from the URL fragment, strips the URL via `history.replaceState`, and posts the result over same-origin `BroadcastChannel('malibu-seller-bind')`. The Earn tab accepts only messages matching its generated `pendingBindState`, stores the ticket in `sessionStorage` (`malibu.earn.seller_bind`, 9.5 min local TTL vs 10 min server TTL), and sends it once in `X-Malibu-Seller-Bind-Ticket` alongside the SIWE signature on `POST /v1/seller/payout-wallet`.
  - If popups are blocked or time out (3 min), the user can continue in the same tab (`&sametab=1`), re-entering the provider key afterward.
  - A full-page Console GitHub sign-in (`action=mint`) may also return `#seller_bind=<ticket>` alongside `?handoff=`; `captureSignInTicket` strips the fragment immediately and saves the ticket only after handoff exchange succeeds.
- **Separate-account rule:**
  - A wallet SIWE sign-in and a GitHub Console sign-in are separate seller accounts. Offers and earnings stay with the account they were listed under.
  - If a GitHub seller is already signed in (`authMode() === 'key'`) and re-authenticates from the Earn sign-in dialog, the dialog restricts them to GitHub so they do not accidentally land in an empty wallet account.
  - If a `seller_bind` callback returns `?handoff=...`, it belongs to a different Malibu account; the callback reports `seller_bind_other_account` and never exchanges the handoff.

---

## 2. Screen & Step State Machine

**Closed to new listings (`LISTINGS_CLOSED = true` in `earn.js`):** steps 1 to 6 do not render, for invited partners too. The view shows "Earn is closed" with a seller sign-in. A signed-in seller with offers, or with earnings and no offers left, goes to Step 7 to pause or remove offers and withdraw. The rest of this section applies when `LISTINGS_CLOSED` is `false`.

The Earn view uses a 7-step progress rail (desktop) / compact header (mobile `< 1024px`). Steps ahead of the current step are locked (`aria-disabled="true"`) with a lock icon and reason hint; completed steps `< 6` can be revisited while onboarding (`state.step < 6`). If `GET /v1/seller/offers` returns existing offers on mount or sign-in, the view jumps directly to Step 7 (Live).

1. **Step 1 - Sign in:**
   - Pre-sign-in summary loaded without auth from `GET /v1/seller/providers`: live-routed provider names (`providerNamesLine`) and payout math (`payoutMathLine` using advertised discount bounds and `$1.00` minimum withdrawal).
   - Shows calm status banners when the marketplace is closed (`marketNotOpen`) or invite-only (`self_serve === false`).
   - Primary CTA opens the seller sign-in modal (wallet SIWE, GitHub, and collapsible CLI/agent SIWE curl instructions). No buyer privacy-tier text and no Sign out button when signed out.
2. **Step 2 - Add your key:**
   - Provider selector grouped into Direct labs and Surplus quota & cloud credits (routable providers only; `live_routing_supported === false` entries are hidden). Conditional Region selector (`requires_region`) and GCP project ID input (`requires_project`).
   - API key input (`type="password"` with Show/Hide toggle). The raw key lives only in the `ephemeralKey` closure and DOM input; never stored in `state`, `sessionStorage`, `localStorage`, or analytics.
   - Two required resale acknowledgements (`ack_provider_terms` and `ack_persists_state`) linking to `/terms/#selling-api-keys`; **Check key** stays disabled (`aria-disabled="true"`) until both are ticked and offer count `< 50` (`MAX_ACTIVE_OFFERS`).
   - **Check key** calls `POST /v1/seller/discover` (1-request live probe per candidate model). On success, shows `••••<last4>`, provider name, and passing models with latencies, plus **Change key** and **Set your price**.
3. **Step 3 - Set your price:**
   - Whole-number discount off Malibu's rate card, clamped to `[min_discount_percent, max_discount_percent]` (default `50%`, floor `5%` so Malibu keeps at least `5%` and sellers receive up to `95%`).
   - Key-wide default discount input plus per-model discount override inputs in the model table, showing buyer price (in / out per 1M tokens) and seller USDC payout (in / out per 1M tokens) from `GET /v1/rate-card` + `GET /v1/models` aliases.
   - **Market summary and "Match cheapest offer" (`SPEC-056` v0.4.15):** when `GET /v1/seller/providers` includes `market_summary`, each model with active eligible offers shows `Cheapest active: <N>% off` (privacy-floored, no seller counts or identities). Ticking **Match cheapest offer** syncs each model's discount to its `marketBestDiscount(market_summary, model_id, bounds)` value clamped to `[min_discount_percent, max_discount_percent]`; manually editing any discount input unchecks the toggle.
   - Models without a rate-card price are disabled and excluded from selection once the rate card is loaded (`rateCardState === 'ready'`).
   - Optional daily spend cap in USD (`0` = no Malibu-side cap).
4. **Step 4 - Payout address:**
   - If already locked (`payoutLocked` from wallet SIWE sign-in or existing account), displays the locked Base address chip and **Go live**.
   - Otherwise (GitHub seller first bind), renders a 2-step bind checklist: (1) fresh GitHub sign-in popup for `X-Malibu-Seller-Bind-Ticket` (showing remaining minutes), (2) connect Base wallet + `personal_sign` SIWE message + `POST /v1/seller/payout-wallet`.
5. **Step 5 - Live check (Go live):**
   - Calls `POST /v1/seller/offers/bulk` via `createOffersInSequence`.
   - Clears `ephemeralKey` on success; retains it in memory on failure so **Try again** works without re-typing, and clears it on **Change key**, Sign out, or unmount.
   - Advances to Step 6 after 600 ms with celebration (confetti skipped under `prefers-reduced-motion`; optional chime on by default).
6. **Step 6 - Ready to earn:**
   - Summary card (active model count, pricing summary, daily cap, locked Base address), hold-window note from `sellerAccountStatus(state.earnings)`, any partial `notListed` models with retry instructions, and **Watch buyers arrive** -> Step 7.
7. **Step 7 - Live dashboard:**
   - Polls `offers`, `earnings`, `payouts`, and `health-log` every 10 seconds.
   - Displays overall offer status (`Live · in order book`, `Backing off`, `Paused`, `Paused after failures`), total earned USDC, recent paid requests (`50+` cap), today's spend vs daily cap.
   - **Frozen banner (`SPEC-056` R009):** when `earnings.frozen === true` or withdraw returns `423 seller_frozen`, shows fixed review copy with support link and disables **Withdraw USDC**. Never reads or displays `frozen_reason`.
   - **Payout card:** available, in-flight, paid, and converted API-credit totals, a 2-option payout destination picker (**USDC on Base** vs **Malibu API credits**), **Withdraw USDC** (`POST /v1/seller/payouts/withdraw` with `{ mode: 'sponsored', payout_address }`, enabled when `available >= minWithdrawUSDC` and not frozen), **Apply as API credits** (`POST /v1/seller/payouts/convert-credits` with `{ idempotency_key }`, enabled for Console buyer-capable accounts when `available >= $0.01` and not frozen; wallet-only sessions are informed to withdraw to Base USDC), and recent payouts with Basescan links.
   - **Seller account card (`SPEC-056` R007):** track (`Partner` / `Open`), trust level (`New` / `Established` / `Trusted`), payout hold window, pending balance, next unlock time in UTC, and voided amount when `> 0`. Hidden on older Gateways that omit `track`.
   - **Offers list:** per-offer status, inline discount repricing (`PATCH /v1/seller/offers/{id}`), Pause / Resume (`PATCH`), Check again (`POST /check-again` for `system:chronic_failure` offers only), and Remove (`DELETE` behind confirmation modal).
   - **Demand by model (`SPEC-056` v0.4.15):** displays per-model win rate and daily skip-reason breakdown (`won`, `outbid`, `backed off`, `hit cap`, `at concurrency limit`) from `earnings.demand_by_model` (`formatDemandRow`), or a calm empty state when no routing demand has been recorded yet today or on older Gateways.
   - **Health log & recent served requests:** collapsible health log on backing-off offers; anonymized feed of newest served requests (model, UTC time, USDC earned; no prompts, outputs, token counts, or buyer identity).

---

## 3. Gateway Contract & Error-Code Parity Table

All seller requests target `/api/mp/v1/seller/*` (proxied to Gateway `/v1/seller/*`).

### Legacy-Gateway Fallback Rules

- **Pricing & acknowledgements (`discountBounds`, `buildOfferRequests`, `discountPatchBody`):**
  - When `GET /v1/seller/providers` includes a non-empty `seller_terms_version` (`newApi === true`), the Console sends a single `POST /v1/seller/offers/bulk` request with `discount_percent`, optional `model_discounts`, `ack_provider_terms: true`, and `ack_persists_state: true`, and reprices with `{ discount_percent }`.
  - When `seller_terms_version` is absent (older Gateway that rejects unknown fields), the Console derives integer discount bounds by rounding inward from `[min_multiplier, max_multiplier]` (default cap `50%`), groups models by distinct discount into sequential legacy bulk requests sending only `{ pricing_mode: 'cost_multiplier', cost_multiplier }`, and reprices with `{ pricing_mode: 'cost_multiplier', cost_multiplier }`.
- **Optional R007/R009 fields:** if `GET /v1/seller/earnings` omits `track`, `trust_level`, `hold_window_hours`, or `total_earned_usdc`, the account card and hold sentence stay hidden and total earned falls back to `available_usdc + paid_usdc`.
- **Sign-out revoke:** `DELETE /v1/seller/auth/keys/current` ignores `404` on older Gateways and `401` on expired/revoked keys.
- **Not-open detection (`isNotOpenYet`):** HTTP `404`/`503` or codes `payouts_not_configured`, `seller_transfer_verifier_unavailable`, `seller_ledger_unavailable`, `seller_marketplace_unavailable` render a calm status banner instead of an error box.

### Error-Code Parity Table

Every error code below MUST have an entry in `ERROR_COPY` (`console/views/earn-helpers.mjs`) with plain, actionable copy and no em/en dashes. Server `error.message` text is never rendered directly (upstream provider errors can echo key material).

| Code | HTTP / Source | Category | Auth Prompt |
|---|---|---|---|
| `invalid_key` | 400/401 Gateway probe | Key & provider | No |
| `vendor_not_supported` | 400 Gateway | Key & provider | No |
| `provider_protocol_unsupported` | 400 Gateway | Key & provider | No |
| `no_servable_models` | 400 Gateway discover | Key & provider | No |
| `rate_limited` | 429 Gateway probe | Key & provider | No |
| `provider_quota_exhausted` | 400/402/429 Gateway probe (R002) | Key & provider | No |
| `credential_reported` | 403 Gateway deny list (R008) | Key & provider | No |
| `duplicate_offer_for_credential` | 409 Gateway create | Offer | No |
| `provider_probe_failed` | 422/502 Gateway probe | Key & provider | No |
| `github_identity_required` | 401/403 Gateway auth | Auth | Yes |
| `seller_console_auth_required` | 401/403 Gateway auth | Auth | Yes |
| `missing_bearer_token` | 401 Gateway auth | Auth | Yes |
| `seller_management_key_forbidden` | 403 Gateway auth | Auth | Yes |
| `invalid_seller_key` | 401 Gateway auth (R003) | Auth | Yes |
| `too_many_seller_keys` | 409 Gateway key mint (R003) | Auth | No |
| `seller_account_deleted` | 403 Gateway key mint and offer create | Auth | No |
| `invalid_wallet_address` | Client / 400 Gateway | Wallet & bind | No |
| `wallet_not_found` | Client (`!window.ethereum`) | Wallet & bind | No |
| `wallet_connect_failed` | Client wallet provider | Wallet & bind | No |
| `wallet_connect_rejected` | Client wallet code 4001 | Wallet & bind | No |
| `seller_frozen` | 423 Gateway / Coordinator (R009) | Account & payout | No |
| `seller_payout_self_dealing` | 403 Coordinator ledger | Account & payout | No |
| `seller_session_storage_blocked` | Client `sessionStorage` | Auth | No |
| `seller_probe_rate_limited` | 429 Gateway probe budget | Key & provider | No |
| `min_payout_not_met` | 400 Gateway / Coordinator | Account & payout | No |
| `seller_payout_minimum_not_met` | 400 Coordinator ledger | Account & payout | No |
| `seller_payout_insufficient_available` | 409 Coordinator ledger | Account & payout | No |
| `seller_payout_already_in_flight` | 409 Coordinator ledger | Account & payout | No |
| `seller_payout_velocity_exceeded` | 429 Coordinator 24h cap | Account & payout | No |
| `seller_payout_wallet_required` | 412 Gateway offer create | Wallet & bind | No |
| `seller_payout_wallet_mismatch` | 409 Coordinator ledger | Wallet & bind | No |
| `seller_transfer_verifier_unavailable` | 503 Coordinator | Not open | No |
| `seller_terms_ack_required` | 400 Gateway create (R003) | Offer | No |
| `invalid_pricing` | 400 Gateway / client (R004) | Offer | No |
| `seller_ledger_unavailable` | 503 Gateway / Coordinator | Not open | No |
| `payout_cap_exceeded` | 400/429 Coordinator | Account & payout | No |
| `payout_address_required` | 400 Gateway | Wallet & bind | No |
| `payouts_not_configured` | 503 Coordinator | Not open | No |
| `seller_marketplace_unavailable` | 503 Gateway | Not open | No |
| `seller_self_serve_closed` | 403 Gateway (R003/R007) | Account & payout | No |
| `payout_address_mismatch` | 409 Gateway / Coordinator | Wallet & bind | No |
| `invalid_payout_address` | 400 Gateway | Wallet & bind | No |
| `offer_not_found` | 404 Gateway | Offer | No |
| `seller_fresh_signin_required` | 401 Gateway bind (R003) | Wallet & bind | No |
| `seller_bind_ticket_failed` | Callback / Gateway | Wallet & bind | No |
| `seller_bind_other_account` | Callback handoff mismatch | Wallet & bind | No |
| `seller_auth_unavailable` | 503 Gateway bind/auth | Wallet & bind | No |
| `payout_wallet_signature_required` | 400 Gateway bind | Wallet & bind | No |
| `payout_wallet_locked` | 409 Gateway / Coordinator | Wallet & bind | No |
| `siwe_verification_failed` | 401 Gateway SIWE | Wallet & bind | No |
| `seller_challenge_rate_limited` | 429 Gateway challenge | Wallet & bind | No |
| `popup_blocked` | Client `window.open` | Wallet & bind | No |
| `seller_bind_signin_timeout` | Client 3-min popup timeout | Wallet & bind | No |
| `wallet_sign_failed` | Client `personal_sign` | Wallet & bind | No |
| `wallet_timeout` | Client `eth_requestAccounts` / `personal_sign` (60s timeout) | Wallet & bind | No |
| `challenge_mismatch` | Client `challengeMatches` | Wallet & bind | No |
| `payout_wallet_in_use` | Client mapped 409 on bind | Wallet & bind | No |
| `wallet_signature_rejected` | Client wallet code 4001 | Wallet & bind | No |
| `seller_key_not_for_inference` | 403 Gateway buyer routes | Auth | No |
| `seller_withdraw_rate_limited` | 429 Gateway 1-min cap | Account & payout | No |
| `seller_credit_convert_requires_console_account` | 403 Gateway / Coordinator (H.2) | Account & payout | No |
| `seller_credit_convert_minimum_not_met` | 400 Coordinator (H.2) | Account & payout | No |
| `seller_credit_convert_idempotency_conflict` | 409 Coordinator (H.2) | Account & payout | No |
| `network_error` | Client `fetch` rejection | Transport | No |

---

## 4. UI & Security Invariants

- **No supply or secret disclosure:**
  - Never display upstream model IDs (`upstream_model`), supplier routing hints, or raw server error messages (`errorMessage` always ignores `_serverMessage`).
  - Never read or display operator `frozen_reason` text (`sellerAccountStatus` ignores it; frozen banner uses fixed copy).
  - Never include raw API keys or wallet addresses in analytics events (`trackEvent`) or storage (`ephemeralKey` stays closure-only).
- **Stale async response dropping:**
  - `sessionGen` increments on every sign-in and sign-out; `loadExistingOffers`, `refreshLiveDashboard`, `runDiscover`, `runLiveCheckAndCreateOffers` (`createOffersInSequence` `isCurrent`), and `sendWithdraw` drop replies whose `gen !== sessionGen` or after `destroyed === true`.
  - Wallet sign-in (`signInAttempt`) and bind (`bindAttempt`) drop cancelled or superseded wallet promises.
- **Preview host gating:**
  - Simulated preview data and preview controls are enabled only on `localhost`, `127.0.0.1`, `[::1]`, and Vercel branch previews (`*-git-*.vercel.app`). Never enabled on `malibu.tech` or via query string.
- **Responsive & brand standards:**
  - Desktop rail (`>= 1024px`) switches cleanly to compact mobile header (`<= 1023px`); Step 3 pricing table collapses to a 2-column stacked card layout at `<= 640px` with zero horizontal overflow at `375px`.
  - Uses Malibu brand palette tokens (`--ocean-night-deep`, `--sunset-coral`, `--malibu-gold`, `--seafoam-teal`, `--ice-white`), `Hanken Grotesk` + `JetBrains Mono` (`tabular-nums`), plain human copy with no em/en dashes, and `prefers-reduced-motion` support.

---

## 5. Test & Preview Matrix

- **Automated unit & contract tests (`test/console-earn.test.mjs`):**
  - Preview host allowlist and no query-string preview bypass.
  - 1:1 parity between `ERROR_COPY` and the Section 3 error-code table in this spec, plus no em/en dashes and no raw server-message echo.
  - Discount pricing bounds, inward legacy-Gateway rounding, `buildOfferRequests` sequential execution, `discountPatchBody`, and rate-card alias resolution.
  - Wallet SIWE `challengeMatches`, `malibu.earn.seller_session` `sessionStorage` isolation, `revokeSellerKey` on Sign out, and stale-response dropping via `sessionGen`.
  - GitHub `seller_bind` popup state matching, callback fragment stripping, non-exchange of foreign handoffs, and same-tab fallback.
  - Live dashboard status summaries, `50+` recent-requests cap, trust/hold/frozen account status parsing (`sellerAccountStatus`), and per-offer action guards.
- **Preview controls (local & Vercel branch previews only):**
  - Step jumps (`Step 1` .. `Step 7`), error states (`invalid_key`, `seller_console_auth_required`), not-open states (`listings`, `invite-only`, `payouts`), live offer states (`live`, `backing_off`, `retired`, `paused`), Step 4 bind states (`signin`, `signed`, `locked`, `expired`, `conflict`, `rejected`), sign-in modal states (`modal`, `wallet error`, `wallet`), account trust/hold states (`partner`, `new`, `established`, `trusted`, `frozen`, `voided`), Gateway mode toggles (`5-80%` vs legacy `5-50%`), `+ Paid request`, `50+ requests, no cap`, and `Replay celebration`.

---

## 6. Planned Extensions

Short tracking placeholders for upcoming Earn increments (updated in this spec alongside each track):

1. **Track 1 - Expanded Provider Allowlist & Searchable Selector:** Replace the Step 2 `<select>` with a searchable combobox supporting 40+ curated providers and a `Verified` curation-tier badge, keeping 375px mobile usability.
2. **Track 2 - Market Intelligence:** Show non-supply-disclosing cheapest active market discount per model and a "Match cheapest offer" option in Step 3, plus per-model demand / win-rate signals on the Live dashboard.
3. **Track 3 - Malibu API Credit Payouts:** Add an optional payout destination converting matured seller earnings into non-withdrawable Malibu buyer API credits alongside USDC on Base.
4. **Track 4 - Additional Seller Sign-In Rails:** Extend seller auth and fresh wallet-bind re-auth to Google OAuth and evaluate additional verified identity rails.
5. **Track 5 - Seller CLI (`malibu sell`):** Wrap SIWE challenge/key-mint, local `--check-only` probing, offer creation, and sign-out key revocation in `@malibu-ai/sdk`.
