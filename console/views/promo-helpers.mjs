// Pure helpers for promo codes across /unlimited/, Console Unlimited checkout,
// Console PAYG top-ups (Base USDC, Tron TRC-20, opt-in Stripe Card), and Studio
// balance clarity (D1/D3/D5). Zero dependencies and safe in Node tests.

export const PROMO_STORAGE_KEY = 'malibu.console.promo_code';

const PROMO_CODE_RE = /^[A-Z0-9][A-Z0-9_-]{1,31}$/;

export const STUDIO_BONUS_CLARITY_NOTE =
  'Bonus credits apply to standard routed and media models. Crypto-only media, Member Tiers, Unlimited Plan, and Fleet use paid balance.';

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[c]));
}

export function normalizePromoInput(raw) {
  const code = String(raw ?? '').trim().toUpperCase();
  return PROMO_CODE_RE.test(code) ? code : '';
}

function defaultSessionStorage() {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

export function readStoredPromoCode(storage = defaultSessionStorage()) {
  if (!storage) return '';
  try {
    return normalizePromoInput(storage.getItem(PROMO_STORAGE_KEY) || '');
  } catch {
    return '';
  }
}

export function saveStoredPromoCode(raw, storage = defaultSessionStorage()) {
  const code = normalizePromoInput(raw);
  if (!storage) return code;
  try {
    if (code) storage.setItem(PROMO_STORAGE_KEY, code);
    else storage.removeItem(PROMO_STORAGE_KEY);
  } catch {
    /* private mode or storage disabled */
  }
  return code;
}

export function clearStoredPromoCode(storage = defaultSessionStorage()) {
  if (!storage) return;
  try {
    storage.removeItem(PROMO_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export function resolveInitialPromoCode({ search = '', storage = defaultSessionStorage() } = {}) {
  try {
    const params = new URLSearchParams(String(search || ''));
    const fromUrl = normalizePromoInput(params.get('promo') || '');
    if (fromUrl) {
      saveStoredPromoCode(fromUrl, storage);
      return fromUrl;
    }
  } catch {
    /* ignore malformed query */
  }
  return readStoredPromoCode(storage);
}

export function formatCentsUsd(cents) {
  const n = Number(cents);
  if (!Number.isFinite(n)) return '$0.00';
  const usd = n / 100;
  return Number.isInteger(usd) ? `$${usd}` : `$${usd.toFixed(2)}`;
}

export function formatCreditsUsd(credits) {
  const n = Number(credits);
  if (!Number.isFinite(n)) return '$0.00';
  const usd = n / 1_000_000;
  return Number.isInteger(usd) ? `$${usd}` : `$${usd.toFixed(2)}`;
}

export function formatPromoError(err, fallback = 'Could not apply promo code.') {
  const code = String(err?.body?.error?.code || err?.code || '').trim().toLowerCase();
  switch (code) {
    case 'promo_invalid':
      return 'Promo code is invalid or inactive.';
    case 'promo_not_started':
      return 'This promo code is not active yet.';
    case 'promo_expired':
      return 'This promo code has expired.';
    case 'promo_used_up':
      return 'This code is used up, or a checkout with it is still open. If you just left the checkout, go back to it, or try the code again in about 35 minutes.';
    case 'promo_trial_unsupported':
      return 'Promo codes apply to monthly or annual billing, not the $1 trial.';
    case 'promo_first_purchase_only':
      return 'This promo code is only valid on a first purchase.';
    case 'promo_ineligible':
    case 'promo_ineligible_rail':
      return 'This promo code does not apply to the selected plan or payment method.';
    case 'promo_self_redeem':
      return 'This promo code cannot be redeemed by its partner account.';
    case 'promo_discount_out_of_bounds':
      return 'This promo discount is outside allowed bounds for the selected option.';
    case 'promo_min_deposit_not_met':
      return 'Deposit amount is below the minimum required for this promo code.';
    case 'promo_claim_not_found':
      return 'That pending promo claim was already settled or cancelled.';
    case 'promo_signin_required':
      return 'Sign in with GitHub, Google, or a crypto wallet to use promo codes.';
    case 'rate_limited':
      return 'Too many promo checks. Wait a moment and try again.';
    case 'promos_unavailable':
      return 'Promo validation is temporarily unavailable. Try again shortly.';
    default:
      return err?.message || fallback;
  }
}

export function formatUnlimitedPromoSummary(validation, { mode = 'monthly' } = {}) {
  if (!validation || validation.valid !== true) return '';
  const code = normalizePromoInput(validation.code);
  const net = formatCentsUsd(validation.net_cents);
  const saved = formatCentsUsd(validation.discount_cents);
  const list = formatCentsUsd(validation.subtotal_cents);
  const unit = mode === 'annual' ? 'year' : 'month';
  return `${code} applied: ${net} today (save ${saved} off ${list}), then ${list}/${unit}.`;
}

export function formatPaygBonusLabel(info = {}) {
  const kind = String(info.kind || '').toLowerCase();
  if (kind === 'bonus_percent' || Number(info.bonus_bps) > 0) {
    const pctNum = (Number(info.bonus_bps) || 0) / 100;
    const pct = Number.isInteger(pctNum) ? String(pctNum) : pctNum.toFixed(2).replace(/\.?0+$/, '');
    const cap = Number(info.max_bonus_credits) > 0 ? ` (up to ${formatCreditsUsd(info.max_bonus_credits)})` : '';
    return `+${pct}% bonus credits${cap}`;
  }
  const fixed = Number(info.promo_bonus_credits ?? info.bonus_credits ?? 0);
  if (fixed > 0) {
    return `+${formatCreditsUsd(fixed)} bonus credits`;
  }
  return 'bonus credits';
}

export function formatPaygPromoPreview(validation, rail = '') {
  if (!validation || validation.valid !== true) return '';
  const code = normalizePromoInput(validation.code);
  const minCredits = Number(validation.min_deposit_credits) || 0;
  const bonusCredits = Number(validation.bonus_credits) || 0;
  const minText = minCredits > 0 ? ` on a deposit of ${formatCreditsUsd(minCredits)}+` : '';
  const bonusLabel = bonusCredits > 0 ? `+${formatCreditsUsd(bonusCredits)} bonus credits` : formatPaygBonusLabel(validation);
  if (rail === 'stripe_card') {
    if (bonusCredits > 0) {
      return `${code} applied: ${bonusLabel} unlocked after you spend your deposit and a 24h hold.`;
    }
    return `${code} ready: ${formatPaygBonusLabel(validation)}${minText}. Bonus unlocks after spend and a 24h hold.`;
  }
  return `${code} ready: ${formatPaygBonusLabel(validation)}${minText} in one transaction.`;
}

export function formatRemainingCountdown(expiresIso, nowMs = Date.now()) {
  const expMs = Date.parse(String(expiresIso || ''));
  if (!Number.isFinite(expMs)) return '';
  const diffSec = Math.floor((expMs - nowMs) / 1000);
  if (diffSec <= 0) return 'Expired';
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  if (hrs >= 24) {
    const days = Math.floor(hrs / 24);
    const remHrs = hrs % 24;
    return remHrs > 0 ? `${days}d ${remHrs}h left` : `${days}d left`;
  }
  if (hrs > 0) return mins > 0 ? `${hrs}h ${mins}m left` : `${hrs}h left`;
  if (mins > 0) return `${mins}m left`;
  return '<1m left';
}

export function renderCryptoClaimBannerHtml(claim, { nowMs = Date.now(), busy = false } = {}) {
  if (!claim || !claim.claim_id || !claim.promo_code) return '';
  const code = normalizePromoInput(claim.promo_code) || String(claim.promo_code);
  const railLabel = claim.rail === 'tron_trc20' ? 'Tron USDT' : 'Base USDC';
  const bonusText = formatPaygBonusLabel(claim);
  const minUsd = Number(claim.min_deposit_credits) > 0 ? formatCreditsUsd(claim.min_deposit_credits) : '$0';
  const countdown = formatRemainingCountdown(claim.expires_at_utc, nowMs);
  const expired = countdown === 'Expired';
  return `<div class="promo-claim-banner${expired ? ' is-expired' : ''}" data-promo-claim-banner="${esc(claim.claim_id)}" role="region" aria-label="Active crypto promo claim">
      <div class="promo-claim-top">
        <div class="promo-claim-title">
          <span class="badge pro">${esc(code)}</span>
          <strong>${esc(bonusText)}</strong>
          <span class="promo-claim-rail">${esc(railLabel)}</span>
        </div>
        <div class="promo-claim-meta">
          ${countdown ? `<span class="promo-claim-ttl" data-promo-claim-ttl="${esc(claim.expires_at_utc || '')}">${esc(countdown)}</span>` : ''}
          <button type="button" class="btn ghost sm" data-promo-cancel-claim="${esc(claim.claim_id)}" ${busy ? 'disabled' : ''}>Cancel</button>
        </div>
      </div>
      <p class="promo-claim-rule">Min ${esc(minUsd)} in one transaction; split deposits do not combine. Transfers sent before claiming do not qualify.</p>
    </div>`;
}

export function renderPendingStripeGrantsHtml(grants = [], { nowMs = Date.now() } = {}) {
  const list = Array.isArray(grants) ? grants.filter((g) => g && g.promo_code && g.status === 'pending') : [];
  if (!list.length) return '';
  const rows = list.slice(0, 5).map((g) => {
    const code = normalizePromoInput(g.promo_code) || String(g.promo_code);
    const bonus = formatCreditsUsd(g.bonus_credits);
    const reqSpend = formatCreditsUsd(g.required_paid_spend_credits || g.deposit_credits);
    const countdown = formatRemainingCountdown(g.unlock_after_utc, nowMs);
    const holdText = countdown && countdown !== 'Expired' ? `Hold: ${countdown}` : 'Hold complete, awaiting spend';
    return `<div class="promo-grant-row">
      <div class="promo-grant-head">
        <span><span class="badge">${esc(code)}</span> <strong>+${esc(bonus)}</strong> pending</span>
        <span class="hint">${esc(holdText)}</span>
      </div>
      <div class="hint">Unlocks after ${esc(reqSpend)} metered paid spend and the 24h hold.</div>
    </div>`;
  }).join('');
  return `<div class="promo-pending-grants" data-promo-pending-grants role="region" aria-label="Pending card promo bonuses">
    <div class="promo-pending-head">Pending card bonus${list.length === 1 ? '' : 'es'}</div>
    ${rows}
  </div>`;
}

export function parseBalanceSplit(balance) {
  if (!balance || typeof balance !== 'object') {
    return { known: false, paidUsd: null, bonusUsd: 0 };
  }
  const bonusRaw = balance.credit_balance ?? 0;
  const bonusNum = Number(bonusRaw);
  const bonusUsd = Number.isFinite(bonusNum) && bonusNum > 0 ? bonusNum : 0;

  // Prefer the exact server-separated paid-only balance field.
  if (balance.usdc_available != null && balance.usdc_available !== '') {
    const paidNum = Number(balance.usdc_available);
    if (Number.isFinite(paidNum)) {
      return { known: true, paidUsd: Math.max(0, paidNum), bonusUsd };
    }
  }
  // When only combined `available` is present, subtract `credit_balance` so
  // bonus credits are never double-counted into Paid.
  if (balance.available != null && balance.available !== '') {
    const combinedNum = Number(balance.available);
    if (Number.isFinite(combinedNum)) {
      return { known: true, paidUsd: Math.max(0, combinedNum - bonusUsd), bonusUsd };
    }
  }
  // Legacy single-number fields have no guaranteed paid/bonus split contract;
  // display them directly as Balance without subtracting `credit_balance`.
  const legacyRaw = balance.balance_usd ?? balance.usd ?? balance.available_usd;
  if (legacyRaw != null && legacyRaw !== '') {
    const legacyNum = Number(legacyRaw);
    if (Number.isFinite(legacyNum)) {
      return { known: true, paidUsd: Math.max(0, legacyNum), bonusUsd: 0 };
    }
  }
  return { known: false, paidUsd: null, bonusUsd: 0 };
}

function fmtCompactUsd(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '$0.00';
  return `$${v.toFixed(2)}`;
}

export function resolveUnlimitedCheckoutPromo({ mode = 'monthly', seats = 1, promoState = null, rawInput = null } = {}) {
  if (mode === 'trial') {
    return { ok: true, promoCode: '', error: '' };
  }
  if (promoState?.checking) {
    return { ok: false, promoCode: '', error: 'Wait for promo code validation to finish before subscribing.' };
  }
  const hasRawInput = rawInput != null;
  const trimmedRaw = hasRawInput ? String(rawInput).trim() : '';
  const targetRaw = hasRawInput ? trimmedRaw : String(promoState?.code || '').trim();
  if (!targetRaw) {
    return { ok: true, promoCode: '', error: '' };
  }
  const targetCode = normalizePromoInput(targetRaw);
  const result = promoState?.result;
  const validatedCode = result?.valid === true ? normalizePromoInput(result.code) : '';
  const modeMatches = !result?.mode || result.mode === mode;
  const seatsMatches = !result?.seats || Number(result.seats) === Number(seats);
  if (!targetCode || !validatedCode || validatedCode !== targetCode || !modeMatches || !seatsMatches) {
    return { ok: false, promoCode: '', error: 'Click Apply to validate your promo code, or Clear it before subscribing.' };
  }
  return { ok: true, promoCode: validatedCode, error: '' };
}

export function resolveStripeCheckoutPromo({ promoState = null, rawInput = null } = {}) {
  if (promoState?.checking) {
    return { ok: false, promoCode: '', error: 'Wait for promo code validation to finish before paying.' };
  }
  const hasRawInput = rawInput != null;
  const trimmedRaw = hasRawInput ? String(rawInput).trim() : '';
  const targetRaw = hasRawInput ? trimmedRaw : String(promoState?.code || '').trim();
  if (!targetRaw) {
    return { ok: true, promoCode: '', error: '' };
  }
  const targetCode = normalizePromoInput(targetRaw);
  const result = promoState?.result;
  const validatedCode = result?.valid === true ? normalizePromoInput(result.code) : '';
  if (!targetCode || !validatedCode || result?.rail !== 'stripe_card' || validatedCode !== targetCode) {
    return { ok: false, promoCode: '', error: 'Click Apply to validate your promo code for this amount, or Clear it before paying.' };
  }
  return { ok: true, promoCode: validatedCode, error: '' };
}

export function formatStudioBalanceLabel(balance) {
  const split = parseBalanceSplit(balance);
  if (!split.known) return '';
  if (split.bonusUsd > 0) {
    return `Paid ${fmtCompactUsd(split.paidUsd)} · Bonus ${fmtCompactUsd(split.bonusUsd)}`;
  }
  return `Balance ${fmtCompactUsd(split.paidUsd)}`;
}
