// Pure helpers for Base USDC deposits, ABI encoding, and withdrawal calculations (#2709).
import {
  MEMBER_TIERS,
  MEMBER_TIER_WINDOW_DAYS,
  UNLIMITED_PLAN,
  WHOLESALE_MODELS,
  WHOLESALE_TIERS,
  formatDiscountBpsPct,
  normalizeMemberTierList,
  normalizeMemberTiersCatalog,
  unlimitedPlanModel,
} from '../../src/plans-data.mjs';
import {
  buildTierValue,
  paintTierValue,
  refreshTierValue,
  renderTierValue,
  renderValueModelButtonsHtml,
  renderValueWorkloadButtonsHtml,
  withLivePayg,
} from '../../src/tier-value.mjs';
import { CREATE_KEY_LABEL } from '../no-login-key.mjs';
import { OFFICIAL_MODEL_BENCHMARKS, formatBenchmarkUsd } from '../../src/pricing-benchmarks.mjs';

export const BASE_CHAIN_ID = 8453;
export const BASE_CHAIN_HEX = '0x2105';
export const BASE_USDC_CONTRACT = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
export const BASE_DEFAULT_MIN_CONFIRMATIONS = 2;
export const BASE_DEFAULT_MIN_DEPOSIT_USD = 1;
export const DEPOSIT_RAIL_BASE = 'base_usdc';
export const DEPOSIT_RAIL_TRON = 'tron_trc20';
export const DEPOSIT_RAIL_STRIPE = 'stripe_card';
export const TRON_USDT_CONTRACT = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
export const TRON_DEFAULT_MIN_CONFIRMATIONS = 19;
export const TRON_DEFAULT_MIN_DEPOSIT_USD = 5;
export const STRIPE_DEFAULT_MIN_TOPUP_USD = 10;
export const STRIPE_DEFAULT_MAX_TOPUP_USD = 500;
export const STRIPE_AUTO_RECHARGE_MIN_TRIGGER_USD = 1;
export const STRIPE_AUTO_RECHARGE_MAX_MONTHLY_CAP_USD = 10000;
export const BASE_USDC_PRESET_AMOUNTS = [9, 10, 19, 25, 50, 100, 250];
export const STRIPE_PRESET_AMOUNTS = [10, 19, 25, 50, 100, 250, 500];
export const VALID_PLAN_IDS = ['starter', 'builder', 'pro', 'max', 'unlimited', 'pass', 'pass_plus'];

export function getStripePresetAmounts(stripeMeta = null) {
  const minUsd = Number.isFinite(Number(stripeMeta?.minTopupUsd)) ? Number(stripeMeta.minTopupUsd) : STRIPE_DEFAULT_MIN_TOPUP_USD;
  const maxUsd = Number.isFinite(Number(stripeMeta?.maxTopupUsd)) ? Number(stripeMeta.maxTopupUsd) : STRIPE_DEFAULT_MAX_TOPUP_USD;
  const base = minUsd <= 9 ? [9, ...STRIPE_PRESET_AMOUNTS] : STRIPE_PRESET_AMOUNTS;
  return base.filter((amt) => amt >= minUsd && amt <= maxUsd);
}
export const MAX_USDC_UNITS = 1_000_000_000n; // $1,000.000000 (matches backend maxTopUp)
const MAX_UINT256 = (1n << 256n) - 1n;

export function formatUsd(raw, { minDecimals = 2, maxDecimals = 2 } = {}) {
  const n = Number(raw || 0);
  if (!Number.isFinite(n)) return '$0.00';
  return '$' + n.toLocaleString('en-US', {
    minimumFractionDigits: minDecimals,
    maximumFractionDigits: maxDecimals,
  });
}

export function formatUsdAmount(raw) {
  const n = Number(raw || 0);
  if (!Number.isFinite(n)) return '0.00';
  return n.toFixed(6).replace(/(\.\d{2})0+$/, '$1').replace(/\.$/, '');
}

export function formatPlanPrice(raw) {
  const n = Number(raw || 0);
  if (!Number.isFinite(n)) return '$0';
  const cents = Math.round(n * 100);
  const rounded = cents / 100;
  const isWhole = cents % 100 === 0;
  return formatUsd(rounded, { minDecimals: isWhole ? 0 : 2, maxDecimals: 2 });
}

export function usdcToUnits(rawAmount) {
  const s = String(rawAmount ?? '').trim();
  const match = s.match(/^(\d+)(?:\.(\d{1,6}))?$/);
  if (!match) throw new Error('Enter a valid USDC amount (up to 6 decimals).');
  const whole = BigInt(match[1]);
  const frac = BigInt((match[2] || '').padEnd(6, '0'));
  const units = whole * 1_000_000n + frac;
  if (units <= 0n) throw new Error('Amount must be greater than zero.');
  if (units > MAX_USDC_UNITS) throw new Error('Amount exceeds maximum single deposit ($1,000 USDC).');
  return units;
}

// Encodes ERC-20 transfer(address to, uint256 value) calldata for Base USDC.
export function encodeErc20TransferCalldata(toAddress, amountUnits) {
  const addr = String(toAddress || '').trim().replace(/^0x/i, '').toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(addr)) {
    throw new Error('Invalid destination Base address.');
  }
  const units = BigInt(amountUnits);
  if (units <= 0n) {
    throw new Error('Transfer amount must be positive.');
  }
  if (units > MAX_UINT256) {
    throw new Error('Transfer amount overflows uint256.');
  }
  const selector = 'a9059cbb';
  const paddedAddr = addr.padStart(64, '0');
  const paddedAmount = units.toString(16).padStart(64, '0');
  return '0x' + selector + paddedAddr + paddedAmount;
}

export function normalizeWalletError(err) {
  if (!err) return 'Wallet request failed.';
  if (err.code === 4001) return 'Cancelled in wallet.';
  return err.message || 'Wallet request failed.';
}

export function canWithdrawSummary(summary) {
  if (!summary) return false;
  return Boolean(summary.node_provider_eligible || Number(summary.affiliate_available_credits || 0) > 0);
}

// Whether an affiliate dashboard has a ready or pending commission. Any account
// that passes also passes hasWithdrawActivity.
export function hasAffiliatePayoutBalance(dashboard) {
  return Number(dashboard?.available_usdc || 0) > 0 || Number(dashboard?.pending_usdc || 0) > 0;
}

// Whether the account has anything to show in the Withdraw USDC card: a node,
// a ready or pending balance, a bound payout wallet, or a past withdrawal.
export function hasWithdrawActivity(summary) {
  if (!summary) return false;
  return canWithdrawSummary(summary)
    || Number(summary.total_withdrawable_usdc || 0) > 0
    || Number(summary.node_pending_usdc || 0) > 0
    || Number(summary.affiliate_pending_usdc || 0) > 0
    || Number(summary.unverified_node_count || 0) > 0
    || Boolean(summary.bound_wallet?.wallet_address)
    || (summary.recent_withdrawals || []).length > 0;
}

export function formatPayoutSummaryError(err) {
  return `Could not check node or affiliate withdrawals. ${err?.message || 'Reload to try again.'}`;
}

export function shouldShowPayoutLoadError({ withdrawShown = false, hasSummaryActivity = false } = {}) {
  return Boolean(withdrawShown || hasSummaryActivity);
}

export function isBaseHDRailEnabled(balance, intent = null) {
  return Boolean(intent?.dedicated_address || balance?.base_hd?.enabled);
}

export function getBaseHDMeta(balance, intent = null) {
  const enabled = isBaseHDRailEnabled(balance, intent);
  const src = intent || balance?.base_hd || {};
  const confRaw = Number(src.min_confirmations ?? balance?.base_hd?.min_confirmations);
  const minConfirmations = Number.isFinite(confRaw) && confRaw > 0 ? Math.floor(confRaw) : BASE_DEFAULT_MIN_CONFIRMATIONS;
  const minRaw = Number(src.min_deposit_usdc ?? balance?.base_hd?.min_deposit_usdc);
  const minDepositUsd = Number.isFinite(minRaw) && minRaw > 0 ? minRaw : BASE_DEFAULT_MIN_DEPOSIT_USD;
  const contract = String(src.usdc_contract || balance?.base_hd?.usdc_contract || BASE_USDC_CONTRACT).trim();
  const depositAddress = enabled
    ? String(intent?.deposit_address || balance?.base_hd?.deposit_address || '').trim()
    : '';
  return { enabled, depositAddress, minConfirmations, minDepositUsd, contract };
}

export function resolveBaseDepositAddressDisplay(balance, intent = null) {
  const meta = getBaseHDMeta(balance, intent);
  const address = meta.enabled
    ? meta.depositAddress
    : String(intent?.pay_to || balance?.deposit_address || '').trim();
  return {
    dedicated: meta.enabled,
    address,
    ready: /^0x[0-9a-fA-F]{40}$/.test(address),
    meta,
  };
}

export function shouldAutoFetchBaseHDIntent({
  acked = false,
  balance = null,
  intent = null,
  loading = false,
  autoAttempts = 0,
  maxAutoAttempts = 1,
} = {}) {
  return (
    Boolean(acked)
    && !loading
    && Number(autoAttempts) < Number(maxAutoAttempts)
    && isBaseHDRailEnabled(balance, intent)
    && !resolveBaseDepositAddressDisplay(balance, intent).ready
  );
}

export function formatBaseDepositHint(balance, intent = null, escFn = escapeBalanceHtml) {
  const meta = getBaseHDMeta(balance, intent);
  if (intent?.unique_usdc && !meta.enabled) {
    return {
      isHtml: true,
      content: `Tip: sending exact <code>${escFn(formatUsdAmount(intent.unique_usdc))} USDC</code> on Base matches your account automatically (~5s after ${meta.minConfirmations} confirmations).`,
    };
  }
  if (meta.enabled) {
    const minLabel = formatUsd(meta.minDepositUsd, { minDecimals: 0, maxDecimals: 2 });
    return {
      isHtml: false,
      content: `Dedicated to your account. Send any USDC amount from ${minLabel} up on Base from an exchange or wallet. Credits automatically after ${meta.minConfirmations} confirmations (~5s).`,
    };
  }
  return {
    isHtml: false,
    content: `Credits automatically after ${meta.minConfirmations} Base confirmations (~5s).`,
  };
}

export function buildBaseDepositIntentPayload({
  rail = DEPOSIT_RAIL_BASE,
  mode = 'address',
  senderAddress = '',
  amount = '10',
  omitAmount = false,
  senderSignature = '',
  tsUtc = 0,
} = {}) {
  const normalizedRail = String(rail || DEPOSIT_RAIL_BASE).trim().toLowerCase();
  return {
    ...(normalizedRail && normalizedRail !== DEPOSIT_RAIL_BASE ? { rail: normalizedRail } : {}),
    mode,
    ...(senderAddress ? { sender_address: senderAddress } : {}),
    ...(!omitAmount ? { amount: String(amount || '10') } : {}),
    ...(senderSignature ? { sender_signature: senderSignature } : {}),
    ...(tsUtc ? { ts_utc: Number(tsUtc) } : {}),
  };
}

export function buildBaseDepositTxFields({ intentId = '', txHash, signature = '', tsUtc = 0 } = {}) {
  return {
    ...(intentId ? { intent_id: intentId } : {}),
    tx_hash: txHash,
    ...(signature ? { signature } : {}),
    ...(tsUtc ? { ts_utc: Number(tsUtc) } : {}),
  };
}

export function isTronRailEnabled(balance) {
  if (!balance || typeof balance !== 'object') return false;
  if (Array.isArray(balance.deposit_rails) && balance.deposit_rails.includes(DEPOSIT_RAIL_TRON)) {
    return true;
  }
  return Boolean(balance.tron_trc20?.enabled);
}

export function normalizeTronTxId(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(s) ? s : '';
}

export function getTronDepositMeta(balance, intent = null) {
  const src = intent || balance?.tron_trc20 || {};
  const confRaw = Number(src.min_confirmations ?? balance?.tron_trc20?.min_confirmations);
  const minConfirmations = Number.isFinite(confRaw) && confRaw > 0 ? Math.floor(confRaw) : TRON_DEFAULT_MIN_CONFIRMATIONS;
  const minRaw = Number(src.min_deposit_usdt ?? balance?.tron_trc20?.min_deposit_usdt);
  const minDepositUsd = Number.isFinite(minRaw) && minRaw > 0 ? minRaw : TRON_DEFAULT_MIN_DEPOSIT_USD;
  const contract = String(src.usdt_contract || balance?.tron_trc20?.usdt_contract || TRON_USDT_CONTRACT).trim();
  return { minConfirmations, minDepositUsd, contract };
}

export function isStripeRailEnabled(balance) {
  if (!balance || typeof balance !== 'object' || balance.card_payments_disabled === true) return false;
  return Array.isArray(balance.deposit_rails) && balance.deposit_rails.includes(DEPOSIT_RAIL_STRIPE);
}

export const CARD_PAYMENTS_DISABLED_COPY = 'Card payments are not available for this account. Top up with USDC on Base or USDT on Tron (TRC-20) instead.';

/** Copy for the closed Card rail: an account that cannot spend is not told to top up. */
export function cardPaymentsDisabledCopy(meta) {
  const owed = Number(meta?.clawbackOwedUsd) || 0;
  if (!meta?.disputeFrozen && !meta?.accountFrozen && !(owed > 0)) return CARD_PAYMENTS_DISABLED_COPY;
  const owedText = owed > 0 ? ` Outstanding clawback balance: ${formatUsd(owed)}.` : '';
  return `Card payments are not available for this account, and its balance cannot be spent while the account is under payment review.${owedText} Contact support before you top up with crypto.`;
}

/** Badge for the Card rail in the add-funds panel. */
export function stripeRailBadge(meta) {
  if (meta?.accountDisabled) return 'Card · Not available';
  return meta?.enabled ? 'Card · Stripe' : 'Card · Coming soon';
}

export function getStripeCardMeta(balance) {
  const enabled = isStripeRailEnabled(balance);
  const desc = balance?.stripe_card || {};
  const minRaw = Number(desc.min_topup_usd);
  const minTopupUsd = Number.isFinite(minRaw) && minRaw > 0 ? Math.round(minRaw * 100) / 100 : STRIPE_DEFAULT_MIN_TOPUP_USD;
  const maxRaw = Number(desc.max_topup_usd);
  const maxTopupUsd = Number.isFinite(maxRaw) && maxRaw >= minTopupUsd ? Math.round(maxRaw * 100) / 100 : Math.max(STRIPE_DEFAULT_MAX_TOPUP_USD, minTopupUsd);
  const clawbackRaw = Number(balance?.stripe_clawback_owed_usd);
  const clawbackOwedUsd = Number.isFinite(clawbackRaw) && clawbackRaw > 0 ? Math.round(clawbackRaw * 100) / 100 : 0;
  return {
    enabled,
    currency: String(desc.currency || 'USD').trim().toUpperCase() || 'USD',
    minTopupUsd,
    maxTopupUsd,
    autoRechargeSupported: desc.auto_recharge_supported !== false,
    disputeFrozen: Boolean(balance?.stripe_dispute_frozen),
    // Card payments are off for this account; crypto top-ups still work.
    accountDisabled: balance?.card_payments_disabled === true,
    accountFrozen: balance?.account_frozen === true,
    clawbackOwedUsd,
  };
}

export function parseWholeCentUsd(raw, label = 'Amount') {
  const s = String(raw ?? '').trim();
  const match = s.match(/^(\d+)(?:\.(\d{1,2}))?$/);
  if (!match) {
    throw new Error(`${label} must be a whole-cent USD amount (up to 2 decimals).`);
  }
  const cents = Number(match[1]) * 100 + Number((match[2] || '').padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents <= 0) {
    throw new Error(`${label} must be greater than zero.`);
  }
  return cents / 100;
}

export function validateStripeTopupAmount(raw, meta = {}) {
  const minUsd = Number.isFinite(Number(meta.minTopupUsd)) && Number(meta.minTopupUsd) > 0
    ? Number(meta.minTopupUsd)
    : STRIPE_DEFAULT_MIN_TOPUP_USD;
  const maxUsd = Number.isFinite(Number(meta.maxTopupUsd)) && Number(meta.maxTopupUsd) >= minUsd
    ? Number(meta.maxTopupUsd)
    : Math.max(STRIPE_DEFAULT_MAX_TOPUP_USD, minUsd);
  const amount = parseWholeCentUsd(raw, 'Top-up amount');
  if (amount < minUsd || amount > maxUsd) {
    throw new Error(`Card top-up must be between ${formatUsd(minUsd)} and ${formatUsd(maxUsd)}.`);
  }
  return amount;
}

function formatWholeCentField(raw, fallback = '') {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  const rounded = Math.round(n * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
}

export function normalizeAutoRechargeView(payload, meta = {}) {
  const p = payload && typeof payload === 'object' ? payload : {};
  const minUsd = Number.isFinite(Number(meta.minTopupUsd)) && Number(meta.minTopupUsd) > 0
    ? Number(meta.minTopupUsd)
    : STRIPE_DEFAULT_MIN_TOPUP_USD;
  const maxUsd = Number.isFinite(Number(meta.maxTopupUsd)) && Number(meta.maxTopupUsd) >= minUsd
    ? Number(meta.maxTopupUsd)
    : Math.max(STRIPE_DEFAULT_MAX_TOPUP_USD, minUsd);
  const defaultRecharge = Math.min(maxUsd, Math.max(minUsd, 25));
  const defaultCap = Math.min(STRIPE_AUTO_RECHARGE_MAX_MONTHLY_CAP_USD, Math.max(defaultRecharge, 200));
  const spentRaw = Number(p.monthly_spent_usd);
  const clawbackRaw = Number(p.clawback_owed_usd);
  return {
    enabled: p.enabled === true,
    triggerUsd: formatWholeCentField(p.trigger_usd, '5'),
    rechargeUsd: formatWholeCentField(p.recharge_usd, formatWholeCentField(defaultRecharge, '25')),
    monthlyCapUsd: formatWholeCentField(p.monthly_cap_usd, formatWholeCentField(defaultCap, '200')),
    monthlySpentUsd: Number.isFinite(spentRaw) && spentRaw > 0 ? Math.round(spentRaw * 100) / 100 : 0,
    monthlyPeriod: String(p.monthly_period || '').trim(),
    hasPaymentMethod: p.has_payment_method === true,
    cardBrand: String(p.card_brand || '').trim(),
    cardLast4: String(p.card_last4 || '').trim(),
    circuitOpen: p.circuit_open === true,
    consecutiveFailures: Math.max(0, Math.trunc(Number(p.consecutive_failures) || 0)),
    lastErrorCode: String(p.last_error_code || '').trim(),
    cooldownUntil: String(p.cooldown_until || '').trim(),
    lastRechargedAt: String(p.last_recharged_at || '').trim(),
    disputeFrozen: p.dispute_frozen === true,
    clawbackOwedUsd: Number.isFinite(clawbackRaw) && clawbackRaw > 0 ? Math.round(clawbackRaw * 100) / 100 : 0,
  };
}

/**
 * With cards off for the account the panel only shows while auto-recharge is
 * on, so the buyer can turn it off before card payments could return.
 */
export function autoRechargePanelVisible(meta, { enabled = false, unavailable = false } = {}) {
  if (unavailable || !meta?.autoRechargeSupported) return false;
  return Boolean(meta.enabled || (meta.accountDisabled && enabled));
}

/** Status line while cards are off for the account; '' when it does not apply. */
export function autoRechargeCardsOffNotice(meta, { enabled = false, editable = true } = {}) {
  if (!meta?.accountDisabled || !enabled) return '';
  return `Card payments are not available for this account, so auto-recharge is paused.${editable ? ' Untick it and save to turn it off for good.' : ''}`;
}

export function buildAutoRechargePatch({ enabled, triggerUsd, rechargeUsd, monthlyCapUsd }, meta = {}) {
  if (meta.accountDisabled) {
    // Cards are off for the account: it can only be turned off, amounts unchanged.
    if (enabled) throw new Error(cardPaymentsDisabledCopy(meta));
    return { enabled: false };
  }
  const minUsd = Number.isFinite(Number(meta.minTopupUsd)) && Number(meta.minTopupUsd) > 0
    ? Number(meta.minTopupUsd)
    : STRIPE_DEFAULT_MIN_TOPUP_USD;
  const maxUsd = Number.isFinite(Number(meta.maxTopupUsd)) && Number(meta.maxTopupUsd) >= minUsd
    ? Number(meta.maxTopupUsd)
    : Math.max(STRIPE_DEFAULT_MAX_TOPUP_USD, minUsd);
  const trigger = parseWholeCentUsd(triggerUsd, 'Trigger balance');
  if (trigger < STRIPE_AUTO_RECHARGE_MIN_TRIGGER_USD) {
    throw new Error(`Trigger balance must be at least ${formatUsd(STRIPE_AUTO_RECHARGE_MIN_TRIGGER_USD)}.`);
  }
  const recharge = parseWholeCentUsd(rechargeUsd, 'Recharge amount');
  if (recharge < minUsd || recharge > maxUsd) {
    throw new Error(`Recharge amount must be between ${formatUsd(minUsd)} and ${formatUsd(maxUsd)}.`);
  }
  const monthlyCap = parseWholeCentUsd(monthlyCapUsd, 'Monthly cap');
  if (monthlyCap < recharge) {
    throw new Error('Monthly cap must be at least the recharge amount.');
  }
  if (monthlyCap > STRIPE_AUTO_RECHARGE_MAX_MONTHLY_CAP_USD) {
    throw new Error(`Monthly cap cannot exceed ${formatUsd(STRIPE_AUTO_RECHARGE_MAX_MONTHLY_CAP_USD)}.`);
  }
  return {
    enabled: Boolean(enabled),
    trigger_usd: trigger,
    recharge_usd: recharge,
    monthly_cap_usd: monthlyCap,
  };
}

export function parseStripeReturnParam(search) {
  try {
    const val = String(new URLSearchParams(search || '').get('stripe') || '').trim().toLowerCase();
    return val === 'success' || val === 'cancel' ? val : '';
  } catch {
    return '';
  }
}

export function isSafeStripeCheckoutUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || '').trim());
    if (u.protocol !== 'https:' || u.username || u.password) return false;
    return u.hostname.toLowerCase() === 'checkout.stripe.com';
  } catch {
    return false;
  }
}

/**
 * Copy for `card_payments_paused`: too many card payments failed. The API message
 * names the end of the pause as `after YYYY-MM-DD HH:MM UTC` (SPEC-052-R008); the
 * buyer sees it in local time. A pause never lasts longer than 24 hours.
 */
export function cardPaymentsPausedCopy(err) {
  const raw = String(err?.body?.error?.message || err?.message || '');
  const m = raw.match(/\bafter (\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}) UTC\b/);
  const until = m ? new Date(`${m[1]}T${m[2]}:00Z`) : null;
  const when = until && !Number.isNaN(until.getTime())
    ? `after ${until.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}`
    : 'within 24 hours';
  return `Too many card payments failed, so new card payments are paused. You can pay by card again ${when}.`;
}

export function formatStripeError(err, fallback = 'Card payment request failed.') {
  const code = String(err?.body?.error?.code || err?.code || '').trim().toLowerCase();
  switch (code) {
    case 'key_budget_locked':
      return 'This API key has a spending budget, so it cannot start card top-ups or change auto-recharge. Sign in with Google, GitHub or a wallet to manage billing.';
    case 'stripe_account_frozen':
      return 'Card top-ups and auto-recharge are paused while a payment dispute or clawback balance is open.';
    case 'card_payments_disabled':
      return 'Card payments are not available for this account.';
    case 'card_payments_paused':
      return `${cardPaymentsPausedCopy(err)} Crypto top-ups still work.`;
    case 'no_payment_method':
      return 'Complete a card top-up with "Save card for auto-recharge" checked before turning on auto-recharge.';
    case 'invalid_amount':
      return 'Enter a whole-cent USD amount within the allowed card top-up bounds.';
    case 'invalid_auto_recharge':
      return 'Auto-recharge bounds are invalid. Trigger must be at least $1, recharge within top-up bounds, and monthly cap at least the recharge amount.';
    case 'stripe_unavailable':
      return 'Card top-ups are temporarily unavailable. Try again shortly.';
    case 'stripe_upstream_error':
      return 'Could not start Stripe Checkout right now. Try again shortly.';
    default:
      return err?.message || fallback;
  }
}

export function parsePlanParam(search) {
  try {
    const raw = String(new URLSearchParams(search || '').get('plan') || '').trim().toLowerCase();
    return VALID_PLAN_IDS.includes(raw) ? raw : '';
  } catch { return ''; }
}

export function resolvePlanDepositPrefill({ shortfallUsd = 0, stripeMeta = null } = {}) {
  const shortfall = Number(shortfallUsd);
  if (!Number.isFinite(shortfall) || shortfall <= 0) return { depositAmount: '', stripeAmount: '', stripeClampedToMin: false };
  const minUsd = Number.isFinite(Number(stripeMeta?.minTopupUsd)) && Number(stripeMeta.minTopupUsd) > 0 ? Number(stripeMeta.minTopupUsd) : STRIPE_DEFAULT_MIN_TOPUP_USD;
  const maxUsd = Number.isFinite(Number(stripeMeta?.maxTopupUsd)) && Number(stripeMeta.maxTopupUsd) >= minUsd ? Number(stripeMeta.maxTopupUsd) : Math.max(STRIPE_DEFAULT_MAX_TOPUP_USD, minUsd);
  const stripeRounded = Math.round(Math.min(maxUsd, Math.max(minUsd, shortfall)) * 100) / 100;
  return {
    depositAmount: shortfall.toFixed(2),
    stripeAmount: Number.isInteger(stripeRounded) ? String(stripeRounded) : stripeRounded.toFixed(2),
    stripeClampedToMin: shortfall < minUsd,
  };
}

export function isBaseRailEnabled(balance) {
  return !balance || typeof balance !== 'object' || !Array.isArray(balance.deposit_rails) ? true : balance.deposit_rails.includes(DEPOSIT_RAIL_BASE);
}

export function describeAcceptedDepositRails(balance) {
  const rails = [];
  if (isStripeRailEnabled(balance)) rails.push('Card');
  if (isBaseRailEnabled(balance)) rails.push('Base USDC');
  if (isTronRailEnabled(balance)) rails.push('Tron USDT');
  if (!rails.length) return 'deposited credits';
  if (rails.length === 1) return rails[0];
  if (rails.length === 2) return `${rails[0]} or ${rails[1]}`;
  return `${rails.slice(0, -1).join(', ')}, or ${rails[rails.length - 1]}`;
}

function escapeBalanceHtml(v) {
  return String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function pctOff(base, next) {
  if (!Number.isFinite(base) || !Number.isFinite(next) || base <= 0 || next >= base) return 0;
  return Math.round(((base - next) / base) * 100);
}

// Plan card token line: cache-aware range first, zero-cache figure as the floor.
export function formatTierTokensLine(tier) {
  const uncached = String(tier?.headlineTokens ?? '');
  const cached = String(tier?.headlineTokensCached ?? '');
  if (!cached) return `${uncached} Flash tokens`;
  return `${cached} Flash tokens with caching · ${uncached} without`;
}

// Legacy plan rates keep the off-peak comparison: against the peak price they
// would show more than the site-wide "up to" figure.
function planBenchmark(modelId) {
  const bench = OFFICIAL_MODEL_BENCHMARKS[modelId];
  return bench?.offPeak || bench;
}

export function formatFlashTierSummary(rateTier) {
  const flash = WHOLESALE_MODELS[0];
  const r = rateTier === 't1' ? flash.t1 : flash.t2;
  const bench = planBenchmark(flash.id);
  const inPct = pctOff(bench?.in, r.in);
  const outPct = pctOff(bench?.out, r.out);
  const pctLabel = inPct > 0 && outPct > 0 ? `(-${inPct}% in / -${outPct}% out vs ${bench.refLabel || 'official'})` : '';
  return `DeepSeek Flash $${r.in.toFixed(3)}/$${r.out.toFixed(3)}${pctLabel ? ` ${pctLabel}` : ''}`;
}

function formatPlanUnits(n) {
  const num = Number(n);
  if (!Number.isFinite(num) || num <= 0) return '0';
  if (num >= 1_000_000_000) {
    return `${(num / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B`;
  }
  if (num >= 1_000_000) return `${Math.round(num / 1_000_000)}M`;
  if (num >= 1_000) return `${Math.round(num / 1_000)}K`;
  return String(Math.round(num));
}

export function renderPlanIncludedRowsHtml() {
  const head = '<div class="pass-included-row is-head" aria-hidden="true"><span>Model</span><span>Starter</span><span>Builder+</span><span>PAYG</span><span>Savings</span></div>';
  const rows = WHOLESALE_MODELS.map((m) => {
    const t1 = `$${m.t1.in.toFixed(3)} / $${m.t1.out.toFixed(3)}`;
    const t2 = `$${m.t2.in.toFixed(3)} / $${m.t2.out.toFixed(3)}`;
    const hasPayg = Boolean(m?.payg && m.payg.in != null && m.payg.out != null);
    const bench = m.openMarket === false ? null : planBenchmark(m.id);
    const hasBench = Boolean(bench && bench.in != null && bench.out != null);
    const refIn = hasBench ? bench.in : (hasPayg ? m.payg.in : m.t2.in);
    const refOut = hasBench ? bench.out : (hasPayg ? m.payg.out : m.t2.out);
    const inPct = pctOff(refIn, m.t2.in);
    const outPct = pctOff(refOut, m.t2.out);
    const origHtml = hasBench
      ? ` <s class="c-orig-price" title="${escapeBalanceHtml(bench.basis || 'Official API rate')}">${escapeBalanceHtml(formatBenchmarkUsd(bench.in))}/${escapeBalanceHtml(formatBenchmarkUsd(bench.out))}</s>`
      : '';
    const refLabel = hasBench ? (bench.refLabel || 'official') : 'PAYG';
    const badgeText = (hasBench || hasPayg)
      ? (inPct > 0 && outPct > 0
        ? `-${inPct}% in / -${outPct}% out vs ${refLabel}`
        : `-${outPct}% out vs ${refLabel}`)
      : '';
    const paygVal = hasPayg
      ? `$${m.payg.in.toFixed(3)} / $${m.payg.out.toFixed(3)}${origHtml}`
      : 'n/a';
    const badgeHtml = badgeText ? `<span class="c-discount-badge">${escapeBalanceHtml(badgeText)}</span>` : '';
    return `<div class="pass-included-row"><strong class="pass-included-model">${escapeBalanceHtml(m.name)}</strong><span class="pass-rate-cell" data-label="Starter">${t1}</span><span class="pass-rate-cell is-accent" data-label="Builder+">${t2}</span><span class="pass-rate-cell is-muted" data-label="PAYG">${paygVal}</span><span class="pass-included-savings" data-label="Savings">${badgeHtml}</span></div>`;
  }).join('');
  return `${head}${rows}`;
}

function formatUnlimitedExcludedVariantsHtml(baseModel = UNLIMITED_PLAN.model) {
  const cleanBase = String(baseModel || UNLIMITED_PLAN.model).replace(/^deepseek\//i, '') || UNLIMITED_PLAN.model;
  return (UNLIMITED_PLAN.excludedVariants || [])
    .map((v) => (v === '-1214' ? `${cleanBase}-1214` : v))
    .map((v) => `<code>${escapeBalanceHtml(v)}</code>`)
    .join(', ');
}

export function renderUnlimitedSpecsGridHtml({
  model = UNLIMITED_PLAN.model,
  maxConcurrentSlots = UNLIMITED_PLAN.maxConcurrentSlots,
  durationDays = UNLIMITED_PLAN.durationDays,
  priceUsd = UNLIMITED_PLAN.priceUsd,
  fairUseLimit = UNLIMITED_PLAN.fairUseUnitsPerPeriod,
  dailyCapUnits = UNLIMITED_PLAN.fairUseUnitsPerDay,
  slowLane = true,
} = {}) {
  const safeModel = String(model || UNLIMITED_PLAN.model).replace(/^deepseek\//i, '') || UNLIMITED_PLAN.model;
  const planModel = unlimitedPlanModel();
  const flashModel = WHOLESALE_MODELS.find((m) => m.id === safeModel || m.apiId === safeModel)
    || (safeModel === planModel.id ? planModel : WHOLESALE_MODELS.find((m) => m.id === UNLIMITED_PLAN.model));
  const modelName = flashModel?.name || (safeModel === UNLIMITED_PLAN.model ? UNLIMITED_PLAN.modelName : safeModel);
  const paygRateSuffix = (flashModel?.payg?.in != null && flashModel?.payg?.out != null)
    ? ` ($${flashModel.payg.in.toFixed(3)}/$${flashModel.payg.out.toFixed(3)})`
    : '';
  const exclList = formatUnlimitedExcludedVariantsHtml(safeModel);
  const full1214Id = `${safeModel}-1214`;
  const periodLabel = fairUseLimit > 0 ? `${formatPlanUnits(fairUseLimit)} eq. units/${durationDays}d` : 'No monthly token cap';
  const pastDaily = slowLane
    ? 'On very heavy days requests keep running in a slower lane instead of stopping; never billed extra. A paced request may wait or get HTTP 429 with <code>Retry-After</code>.'
    : `Excess bills at PAYG${escapeBalanceHtml(paygRateSuffix)}.`;
  return `<dl class="unlimited-specs-grid">
      <div><dt>Covered model</dt><dd><strong>${escapeBalanceHtml(modelName)}</strong> (<code>${escapeBalanceHtml(safeModel)}</code>, standard speed). Excludes ${exclList}.</dd></div>
      <div><dt>Concurrency &amp; queue</dt><dd><strong>${escapeBalanceHtml(maxConcurrentSlots)} concurrent slots</strong>, no 5-hour or weekly resets. Extra requests wait briefly for a free slot; send <code>X-Wait-For-Slot: false</code> for HTTP 429.</dd></div>
      <div><dt>Allowance &amp; slow lane</dt><dd><strong>${escapeBalanceHtml(periodLabel)}</strong>. ${pastDaily}</dd></div>
      <div><dt>Billing &amp; API key</dt><dd>${escapeBalanceHtml(formatPlanPrice(priceUsd))} per seat, consumed fee. Card subscription: renews automatically each month (or year), cancel in 1 click. Base USDC or Tron USDT balance: 30 days, renew by hand in the last 7 days. Works on your same API key with PAYG, <code>-tee</code>, 1M/day free models, and any Member Tier.</dd></div>
    </dl>`;
}

// opts.unlimitedPanelHtml / opts.unlimitedCardHtml replace the 30-day Unlimited
// copy while card subscriptions are on (see unlimited-subscription.mjs).
export function renderSignedOutHtml(requestedPlanId = '', tiers = WHOLESALE_TIERS, opts = {}) {
  if (String(requestedPlanId || '').trim().toLowerCase() === 'unlimited' && opts.unlimitedPanelHtml) {
    return opts.unlimitedPanelHtml;
  }
  if (String(requestedPlanId || '').trim().toLowerCase() === 'unlimited') {
    const exclHtml = formatUnlimitedExcludedVariantsHtml(UNLIMITED_PLAN.model);
    const specsGrid = renderUnlimitedSpecsGridHtml();
    const unlimitedPreview = `<div class="panel" style="margin-top:14px;">
      <div class="billing-col-head"><h2>What Unlimited Plan ($${escapeBalanceHtml(UNLIMITED_PLAN.priceUsd)} / ${UNLIMITED_PLAN.durationDays}d) includes</h2><a href="/plans/#unlimited" class="btn ghost sm">Full plan specs ↗</a></div>
      <p class="hint" style="margin:0;">Consumed subscription fee for flat-rate ${escapeBalanceHtml(UNLIMITED_PLAN.modelName)} across ${UNLIMITED_PLAN.maxConcurrentSlots} concurrent slots, built for Claude Code, Codex, Cline, Cursor, OpenCode, and Pi.</p>
      ${specsGrid}
    </div>`;
    return `<div class="panel" style="margin-top:0;"><h2>Sign in to activate ${escapeBalanceHtml(UNLIMITED_PLAN.name)} ($${escapeBalanceHtml(UNLIMITED_PLAN.priceUsd)} / ${UNLIMITED_PLAN.durationDays}d)</h2><p class="hint">Sign in with Google, GitHub or your crypto wallet (Phantom, MetaMask, Rabby, Coinbase Wallet) to pay the $${escapeBalanceHtml(UNLIMITED_PLAN.priceUsd)} monthly subscription fee by card (renews automatically, cancel in 1 click) or for 30 days from a Base USDC or Tron USDT balance (renew by hand) for flat-rate ${escapeBalanceHtml(UNLIMITED_PLAN.modelName)} across ${UNLIMITED_PLAN.maxConcurrentSlots} concurrent coding-agent slots (no monthly token cap, a slower lane on very heavy days; excludes ${exclHtml}). Consumed on activation, stackable with Starter to Max Member Tiers.</p><div class="row"><button class="btn" type="button" data-account>Sign in</button></div></div>${unlimitedPreview}`;
  }
  const unlimitedCard = opts.unlimitedCardHtml || `<div class="pass-unlimited-card" style="margin-top:12px;">
      <div class="pass-unlimited-top">
        <div>
          <div class="pass-unlimited-kicker">Flat-rate subscription fee · Consumed (not credits)</div>
          <div class="pass-unlimited-title-row"><strong>${escapeBalanceHtml(UNLIMITED_PLAN.name)}</strong><span class="badge pro">Open</span></div>
          <p class="pass-unlimited-sub"><strong>No monthly token cap</strong> on <strong>${escapeBalanceHtml(UNLIMITED_PLAN.modelName)}</strong> across <strong>${UNLIMITED_PLAN.maxConcurrentSlots} concurrent slots</strong>: a slower lane on very heavy days instead of a lockout or overage bill. <a href="/plans/#unlimited" class="pass-unlimited-link">Full specs ↗</a></p>
        </div>
        <div class="pass-unlimited-action">
          <div class="pass-unlimited-price">$${escapeBalanceHtml(UNLIMITED_PLAN.priceUsd)}<span> / ${UNLIMITED_PLAN.durationDays}d</span></div>
          <button type="button" class="btn ghost sm" data-account>Sign in to activate</button>
        </div>
      </div>
      ${renderUnlimitedSpecsGridHtml()}
    </div>`;
  const memberCatalog = opts.memberTiers || null;
  if (memberCatalog) {
    const parsedMemberTiers = normalizeMemberTierList(memberCatalog.tiers);
    const normalizedMemberTiers = parsedMemberTiers.length ? parsedMemberTiers : MEMBER_TIERS;
    const memberStatus = {
      enabled: true,
      windowDays: memberCatalog.windowDays || MEMBER_TIER_WINDOW_DAYS,
      tiers: normalizedMemberTiers,
      models: memberCatalog.models || [],
      tier: '',
      discountBps: 0,
      discountLabel: '0%',
      deposits30dCredits: 0,
      deposits30dUsd: 0,
    };
    const mTier = requestedPlanId ? memberStatus.tiers.find((t) => t.id === requestedPlanId) : null;
    const fmtTierUsd = (usd) => formatUsd(usd, { minDecimals: Number.isInteger(usd) ? 0 : 2, maxDecimals: 2 });
    const heading = mTier
      ? `Sign in to deposit for ${escapeBalanceHtml(mTier.name)} (${escapeBalanceHtml(mTier.discountLabel)} off)`
      : 'Sign in to add funds (Card, Base USDC, Tron USDT) or manage plans';
    const sortedByBps = [...memberStatus.tiers].sort((a, b) => a.discountBps - b.discountBps);
    const minDiscountLabel = sortedByBps[0]?.discountLabel || '';
    const maxDiscountLabel = sortedByBps[sortedByBps.length - 1]?.discountLabel || '';
    const rangeLabel = minDiscountLabel === maxDiscountLabel
      ? minDiscountLabel
      : `${minDiscountLabel} to ${maxDiscountLabel}`;
    const copy = mTier
      ? `Sign in with Google, GitHub or your crypto wallet to deposit ${escapeBalanceHtml(fmtTierUsd(mTier.priceUsd))} by Card ($${STRIPE_DEFAULT_MIN_TOPUP_USD} min), Base USDC, or Tron USDT. Paid deposits over ${escapeBalanceHtml(memberStatus.windowDays)} days unlock ${escapeBalanceHtml(mTier.name)} automatically, and 100% stays spendable as non-expiring universal credits.`
      : `Sign in with Google, GitHub or your crypto wallet to fund with Card (Stripe), Base USDC, or Tron USDT. Deposits over ${escapeBalanceHtml(memberStatus.windowDays)} days unlock ${escapeBalanceHtml(rangeLabel)} off ${escapeBalanceHtml(memberStatus.models.length)} covered models automatically.`;
    const previewTiers = memberStatus.tiers.map((t) => {
      const priceLabel = escapeBalanceHtml(fmtTierUsd(t.priceUsd));
      return `<div class="pass-tier-card ${t.id === requestedPlanId ? 'is-requested' : ''}">
      <div class="pass-tier-head"><strong>${escapeBalanceHtml(t.shortName)}</strong><span class="badge ${t.recommended ? 'pro' : ''}">${escapeBalanceHtml(t.badge)}</span></div>
      ${renderTierCardValueHtml(t, { value: opts.tierValue, windowDays: memberStatus.windowDays, modelCount: memberStatus.models.length })}
      <div class="pass-tier-desc">${priceLabel} kept forever as credits</div>
    </div>`;
    }).join('');
    const plansPreview = `<div class="panel" style="margin-top:14px;">
      <div class="billing-col-head"><h2>What you get with Member Tiers</h2><a href="/plans/" class="btn ghost sm">Compare rates ↗</a></div>
      <p class="hint" style="margin:0 0 10px;">Paid deposits (Stripe card, Base USDC, Tron USDT) over the last ${escapeBalanceHtml(memberStatus.windowDays)} days unlock Starter, Builder, Pro, or Max automatically. 100% stays spendable as non-expiring universal credits. Claude models and <code>-tee</code> routes stay on standard PAYG.</p>
      <div data-tier-value-slot>${renderTierValuePickerHtml(opts.tierValue)}</div>
      <div class="pass-tier-grid">${previewTiers}</div>
      <div data-tier-value-note-slot>${renderTierValueNoteHtml(opts.tierValue)}</div>
      <div class="pass-included-strip" style="margin-top:14px;">
        ${renderMemberTiersIncludedHtml(memberStatus)}
      </div>
      ${unlimitedCard}
    </div>`;
    return `<div class="panel" style="margin-top:0;"><h2>${heading}</h2><p class="hint">${copy}</p><div class="row"><button class="btn" type="button" data-account>Sign in</button><button class="btn ghost" type="button" data-prepaid>${CREATE_KEY_LABEL}</button></div></div>${plansPreview}`;
  }
  const tier = requestedPlanId ? (tiers || []).find((t) => t.id === requestedPlanId) : null;
  const heading = tier ? `Sign in to activate ${escapeBalanceHtml(tier.name)} ($${escapeBalanceHtml(tier.priceUsd)})` : 'Sign in to add funds (Card, Base USDC, Tron USDT) or manage plans';
  const copy = tier
    ? `Sign in with Google, GitHub or your crypto wallet (Phantom, MetaMask, Rabby, Coinbase Wallet) to fund $${escapeBalanceHtml(tier.priceUsd)} and activate ${escapeBalanceHtml(tier.name)} by Card ($${STRIPE_DEFAULT_MIN_TOPUP_USD} min), Base USDC, or Tron USDT. 100% stays spendable as non-expiring universal credits across all live models.`
    : 'Sign in with Google, GitHub or your crypto wallet (Phantom, MetaMask, Rabby, Coinbase Wallet) to fund with Card (Stripe), Base USDC, or Tron USDT, unlock Member Tiers, or withdraw earnings. Or create an API key without signing in: pay as you go, but it cannot be recovered if you lose it.';
  const previewTiers = (tiers || []).map((t) => `<div class="pass-tier-card ${t.id === requestedPlanId ? 'is-requested' : ''}">
      <div class="pass-tier-head"><strong>${escapeBalanceHtml(t.shortName)}</strong><span class="badge ${t.badge === 'Most Popular' ? 'pro' : ''}">${escapeBalanceHtml(t.badge || t.headlineTokens)}</span></div>
      <div class="pass-tier-price">$${escapeBalanceHtml(t.priceUsd)}<span style="font-size:11px;color:var(--color-ink-3);font-weight:400;"> / 30d</span></div>
      <div class="pass-tier-tokens">${escapeBalanceHtml(formatTierTokensLine(t))}</div>
      <div class="pass-tier-rate">${escapeBalanceHtml(formatFlashTierSummary(t.rateTier))}</div>
      <div class="pass-tier-desc">$${escapeBalanceHtml(t.creditsUsd)} kept forever as credits</div>
    </div>`).join('');
  const plansPreview = `<div class="panel" style="margin-top:14px;">
    <div class="billing-col-head"><h2>What you get with Member Tiers</h2><a href="/plans/" class="btn ghost sm">Compare rates ↗</a></div>
    <p class="hint" style="margin:0 0 10px;">Every Member Tier (Starter, Builder, Pro, Max) keeps 100% of your deposit as non-expiring universal credits spendable across all catalog models. Member rates (USD per 1M in/out) apply for 30 days on the 3 models below; Claude, GPT, Gemini, and <code>-tee</code> models use their published PAYG rates.</p>
    <div class="pass-included-strip">
      <div class="pass-included-grid">${renderPlanIncludedRowsHtml()}</div>
    </div>
    <div class="pass-tier-grid" style="margin-top:12px;">${previewTiers}</div>
    ${unlimitedCard}
  </div>`;
  return `<div class="panel" style="margin-top:0;"><h2>${heading}</h2><p class="hint">${copy}</p><div class="row"><button class="btn" type="button" data-account>Sign in</button><button class="btn ghost" type="button" data-prepaid>${CREATE_KEY_LABEL}</button></div></div>${plansPreview}`;
}

/**
 * What each tier buys at the live pay-as-you-go prices, for the tier cards.
 * Null without a live price, and the cards then show the discount alone.
 * unlimitedModel is the model a running Unlimited plan covers: a deposit does
 * not pay for it, so it is not offered.
 */
export function liveTierValue(memberTiers, rateCard, previous = null, unlimitedModel = '') {
  if (!memberTiers?.models?.length || !memberTiers.tiers?.length) return null;
  const models = withLivePayg(memberTiers.models.map((m) => ({ ...m, payg: null })), rateCard)
    .map((m) => (unlimitedModel && m.apiId.replace(/^deepseek\//i, '') === unlimitedModel ? { ...m, payg: null } : m));
  const next = buildTierValue(models, memberTiers.tiers, memberTiers.windowDays);
  return next && previous ? refreshTierValue(previous, next) : next;
}

/** Headline with the model and workload buttons, shown above the tier cards. */
export function renderTierValuePickerHtml(value) {
  if (!value) return '';
  return `<div class="tier-value-picker">
    <h3 id="value-head" aria-live="polite">${escapeBalanceHtml(renderTierValue(value).headline)}</h3>
    <div><span class="tier-value-label">Model</span>
      <div id="value-models" class="tier-value-options" role="group" aria-label="Model">${renderValueModelButtonsHtml(value.choices, value.model.apiId)}</div></div>
    <div><span class="tier-value-label">How you use it</span>
      <div id="value-workloads" class="tier-value-options" role="group" aria-label="How you use it">${renderValueWorkloadButtonsHtml(value.workloadId)}</div></div>
  </div>`;
}

export function renderTierValueNoteHtml(value) {
  return value ? `<p id="value-note" class="hint tier-value-note">${renderTierValue(value).noteHtml}</p>` : '';
}

function tierCardValueInnerHtml(tier, { value = null, windowDays, modelCount }) {
  const html = value ? renderTierValue(value).cards[tier.id] : '';
  if (html) return `<div class="plans-value" data-tier-value="${escapeBalanceHtml(tier.id)}">${html}</div>`;
  const price = formatUsd(tier.priceUsd, { minDecimals: Number.isInteger(tier.priceUsd) ? 0 : 2, maxDecimals: 2 });
  return `<div class="pass-tier-price">${escapeBalanceHtml(price)}<span style="font-size:11px;color:var(--color-ink-3);font-weight:400;"> / ${escapeBalanceHtml(windowDays)}d</span></div>
      <div class="pass-tier-tokens">${escapeBalanceHtml(tier.discountLabel)} off live PAYG on ${escapeBalanceHtml(modelCount)} models</div>`;
}

/** Price and benefit lines of one tier card. */
export function renderTierCardValueHtml(tier, opts) {
  return `<div class="pass-tier-value" data-tier-card-value="${escapeBalanceHtml(tier.id)}">${tierCardValueInnerHtml(tier, opts)}</div>`;
}

/**
 * Updates only the value parts of the tier cards, so buttons and inputs around
 * them keep their state. An existing picker keeps its buttons and focus.
 */
export function paintTierCardValues(root, { value, previous, tiers, windowDays, modelCount }) {
  for (const tier of tiers) {
    const region = root.querySelector(`[data-tier-card-value="${tier.id}"]`);
    if (region) region.innerHTML = tierCardValueInnerHtml(tier, { value, windowDays, modelCount });
  }
  const slot = root.querySelector('[data-tier-value-slot]');
  if (!slot) return;
  if (value && previous && slot.firstElementChild) {
    paintTierValue(root, value, previous);
    return;
  }
  slot.innerHTML = renderTierValuePickerHtml(value);
  root.querySelector('[data-tier-value-note-slot]').innerHTML = renderTierValueNoteHtml(value);
}

export function isMemberTiersEnabled(catalog) {
  return normalizeMemberTiersCatalog(catalog) !== null;
}

export function parseMemberTierStatus(planData, catalog = null) {
  const normalized = normalizeMemberTiersCatalog(catalog);
  if (!normalized) {
    return {
      enabled: false,
      windowDays: MEMBER_TIER_WINDOW_DAYS,
      tiers: [],
      models: [],
      tier: '',
      tierObj: null,
      tierLabel: '',
      discountBps: 0,
      discountLabel: '0%',
      activeUntilUtc: '',
      activeUntilDate: '',
      deposits30dCredits: 0,
      deposits30dUsd: 0,
      nextTier: '',
      nextTierObj: null,
      nextTierLabel: '',
      nextTierShortfallCredits: 0,
      nextTierShortfallUsd: 0,
      progressPct: 0,
      isMax: false,
    };
  }
  const m = planData?.member && typeof planData.member === 'object' ? planData.member : {};
  const tierId = String(m.tier || '').trim().toLowerCase();
  const tierObj = tierId ? normalized.tiers.find((t) => t.id === tierId) || null : null;
  const rawDiscountBps = m.discount_bps;
  const parsedDiscountBps = (rawDiscountBps === null || rawDiscountBps === undefined || rawDiscountBps === '')
    ? NaN
    : Number(rawDiscountBps);
  const discountBps = Math.max(
    0,
    Number.isFinite(parsedDiscountBps) ? Math.round(parsedDiscountBps) : (tierObj?.discountBps || 0),
  );
  const activeUntilUtc = String(m.active_until_utc || '').trim();
  let activeUntilDate = '';
  if (activeUntilUtc) {
    const d = new Date(activeUntilUtc);
    if (!Number.isNaN(d.getTime())) activeUntilDate = d.toLocaleDateString();
  }
  const deposits30dCredits = Math.max(0, Number(m.deposits_30d_credits ?? 0) || 0);
  const deposits30dUsd = deposits30dCredits / 1_000_000;
  const highestTier = normalized.tiers[normalized.tiers.length - 1] || null;
  const isMax = Boolean(tierObj && highestTier && tierObj.id === highestTier.id);
  const nextTierIdRaw = String(m.next_tier || '').trim().toLowerCase();
  const nextTierObj = isMax
    ? null
    : (nextTierIdRaw ? normalized.tiers.find((t) => t.id === nextTierIdRaw) || null : null);
  const nextTierId = nextTierObj ? nextTierObj.id : '';
  const rawShortfallInput = m.next_tier_shortfall_credits;
  const rawShortfall = (rawShortfallInput === null || rawShortfallInput === undefined || rawShortfallInput === '')
    ? NaN
    : Number(rawShortfallInput);
  const nextTierShortfallCredits = nextTierObj
    ? (Number.isFinite(rawShortfall) && rawShortfall >= 0
      ? rawShortfall
      : Math.max(0, nextTierObj.minDepositCredits - deposits30dCredits))
    : 0;
  const nextTierShortfallUsd = nextTierShortfallCredits > 0
    ? Math.max(0.01, Math.ceil((nextTierShortfallCredits / 1_000_000) * 100) / 100)
    : 0;
  const progressPct = isMax
    ? 100
    : nextTierObj && nextTierObj.minDepositCredits > 0
      ? Math.min(100, Math.max(0, Math.round((deposits30dCredits / nextTierObj.minDepositCredits) * 100)))
      : 0;

  return {
    enabled: true,
    windowDays: normalized.windowDays,
    tiers: normalized.tiers,
    models: normalized.models,
    tier: tierId,
    tierObj,
    tierLabel: tierObj?.name || (tierId ? `${tierId.charAt(0).toUpperCase()}${tierId.slice(1)} Plan` : ''),
    discountBps,
    discountLabel: formatDiscountBpsPct(discountBps),
    activeUntilUtc,
    activeUntilDate,
    deposits30dCredits,
    deposits30dUsd,
    nextTier: nextTierId,
    nextTierObj,
    nextTierLabel: nextTierObj?.name || (nextTierId ? `${nextTierId.charAt(0).toUpperCase()}${nextTierId.slice(1)} Plan` : ''),
    nextTierShortfallCredits,
    nextTierShortfallUsd,
    progressPct,
    isMax,
  };
}

export function computeMemberTierDepositUsd(tierObj, deposits30dCredits = 0, { minReachedTopupUsd = STRIPE_DEFAULT_MIN_TOPUP_USD } = {}) {
  const minTopupNum = Number(minReachedTopupUsd);
  const minTopup = Number.isFinite(minTopupNum) && minTopupNum > 0
    ? minTopupNum
    : STRIPE_DEFAULT_MIN_TOPUP_USD;
  const rawMinCredits = tierObj?.minDepositCredits;
  const rawPrice = tierObj?.priceUsd;
  const minCredits = Number.isFinite(Number(rawMinCredits)) && Number(rawMinCredits) > 0
    ? Number(rawMinCredits)
    : (Number.isFinite(Number(rawPrice)) && Number(rawPrice) > 0 ? Number(rawPrice) * 1_000_000 : NaN);
  const curNum = Number(deposits30dCredits);
  const cur = Number.isFinite(curNum) && curNum > 0 ? curNum : 0;
  if (!Number.isFinite(minCredits)) return Math.round(minTopup * 100) / 100;
  const diff = minCredits - cur;
  if (diff > 0) return Math.max(0.01, Math.ceil((diff / 1_000_000) * 100) / 100);
  const full = Number(rawPrice);
  const safeFull = Number.isFinite(full) && full > 0 ? full : minCredits / 1_000_000;
  const suggested = Number.isFinite(safeFull) && safeFull > 0 ? Math.min(safeFull, minTopup) : minTopup;
  return Math.round(suggested * 100) / 100;
}

export function renderMemberTiersProgressHtml(status, escFn = escapeBalanceHtml) {
  if (!status?.enabled) return '';
  const depositsLabel = formatUsd(status.deposits30dUsd);
  const windowDays = status.windowDays || MEMBER_TIER_WINDOW_DAYS;
  const tiersSortedByBps = Array.isArray(status.tiers) && status.tiers.length
    ? [...status.tiers].sort((a, b) => (Number(a.discountBps) || 0) - (Number(b.discountBps) || 0))
    : [];
  const minPctLabel = tiersSortedByBps[0]?.discountLabel || '';
  const maxPctLabel = tiersSortedByBps[tiersSortedByBps.length - 1]?.discountLabel || '';
  const rangeCopy = minPctLabel && maxPctLabel
    ? (minPctLabel === maxPctLabel ? `${minPctLabel} off` : `${minPctLabel} to ${maxPctLabel} off`)
    : 'member discounts on';
  const rawPct = Number(status.progressPct);
  const safePct = Number.isFinite(rawPct) ? Math.min(100, Math.max(0, Math.round(rawPct))) : 0;
  const rawShortfallUsd = Number(status.nextTierShortfallUsd);
  const safeShortfallUsd = Number.isFinite(rawShortfallUsd) && rawShortfallUsd > 0 ? rawShortfallUsd : 0;

  let headline = '';
  let actionHtml = '';
  if (status.isMax) {
    headline = `Top tier unlocked (${status.discountLabel} off live PAYG${status.activeUntilDate ? ` through ${status.activeUntilDate}` : ''}).`;
  } else if (status.nextTierObj && safeShortfallUsd > 0) {
    // Offer the next tier and the one after it, each with the exact amount left.
    const followingTier = status.tiers[status.tiers.findIndex((t) => t.id === status.nextTierObj.id) + 1];
    const offers = [{ tier: status.nextTierObj, usd: safeShortfallUsd }];
    if (followingTier) offers.push({ tier: followingTier, usd: computeMemberTierDepositUsd(followingTier, status.deposits30dCredits) });
    const amount = (usd) => formatUsd(usd, { minDecimals: Number.isInteger(usd) ? 0 : 2, maxDecimals: 2 });
    const more = status.deposits30dUsd > 0 ? ' more' : '';
    const [first, second] = offers;
    const current = status.tierObj
      ? `${status.tierLabel} (${status.discountLabel} off${status.activeUntilDate ? ` through ${status.activeUntilDate}` : ''}). `
      : '';
    headline = `${current}Deposit ${amount(first.usd)}${more} to get ${first.tier.discountLabel} off${second ? `, or ${amount(second.usd)}${more} to get ${second.tier.discountLabel} off` : ''} ${status.models.length} models for ${windowDays} days.`;
    const buttons = offers.map(({ tier, usd }, i) => `<button type="button" class="btn ${i < offers.length - 1 ? 'ghost ' : ''}sm" data-member-deposit-usd="${escFn(usd.toFixed(2))}" data-member-deposit-tier="${escFn(tier.id)}">${escFn(tier.shortName)}: add ${escFn(amount(usd))}</button>`);
    actionHtml = `<div class="member-progress-actions">${buttons.join('')}</div>`;
  } else {
    headline = `Deposits in the last ${windowDays} days automatically unlock ${rangeCopy} ${status.models.length} covered models.`;
  }

  return `<div class="member-progress-card" data-member-progress>
    <div class="member-progress-head">
      <div class="member-progress-copy">
        <strong>${escFn(depositsLabel)} deposited in last ${escFn(windowDays)} days</strong>
        <span>${escFn(headline)}</span>
      </div>
      ${actionHtml}
    </div>
    <div class="member-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${safePct}" aria-label="Progress to next member tier">
      <div class="member-progress-fill" style="width:${safePct}%;"></div>
    </div>
    <p class="hint member-progress-note">Every paid deposit (Card, Base USDC, or Tron USDT) whose ${escFn(windowDays)}-day total meets or exceeds a threshold restarts the ${escFn(windowDays)}-day lock. Refunds and open or lost disputes remove that deposit from tier math. Promo credits do not count.</p>
  </div>`;
}

export function renderMemberTiersIncludedHtml(status, escFn = escapeBalanceHtml) {
  const models = Array.isArray(status?.models) ? status.models : [];
  const activeBps = Number(status?.discountBps || 0);
  const maxBps = Array.isArray(status?.tiers) && status.tiers.length
    ? Math.max(0, ...status.tiers.map((t) => Number(t?.discountBps) || 0))
    : 0;
  const colLabel = activeBps > 0
    ? `Your discount: -${formatDiscountBpsPct(activeBps)}`
    : (maxBps > 0 ? `Up to ${formatDiscountBpsPct(maxBps)} off live PAYG` : 'Member discount on live PAYG');
  const badgeText = activeBps > 0
    ? `${formatDiscountBpsPct(activeBps)} off live PAYG`
    : (maxBps > 0 ? `Up to ${formatDiscountBpsPct(maxBps)} off live PAYG` : 'Discounted PAYG');

  const chipsHtml = models.map((m) => `<div class="member-model-item">
      <span class="member-model-name">${escFn(m.name)}</span>
      <span class="member-model-rate"><strong>${escFn(badgeText)}</strong></span>
    </div>`).join('');

  return `<div class="pass-included-head">
    <strong>${escFn(models.length)} covered models (${escFn(colLabel)})</strong>
    <span>Applied automatically to live PAYG · Claude models, <code>-tee</code> routes, and unlisted models stay on standard PAYG</span>
  </div>
  <div class="member-model-grid" data-member-models-grid>${chipsHtml}</div>`;
}

export function parseLegacyPlanSummary(planData) {
  const sub = planData?.subscription || null;
  const activeTierId = String(sub?.tier || '').toLowerCase();
  const isActive = Boolean(planData?.active && activeTierId);
  const expiresRaw = sub?.expires_at_utc || '';
  const autoRenew = sub?.auto_renew === true;
  const uncommittedCredits = Number(planData?.uncommitted_deposit_credits ?? 0);
  const uncommittedUsd = Number.isFinite(uncommittedCredits) && uncommittedCredits > 0
    ? uncommittedCredits / 1_000_000
    : 0;
  let formattedDate = '';
  if (expiresRaw) {
    const d = new Date(expiresRaw);
    if (!Number.isNaN(d.getTime())) {
      formattedDate = d.toLocaleDateString();
    }
  }
  return {
    sub,
    activeTierId,
    isActive,
    expiresRaw,
    formattedDate,
    autoRenew,
    uncommittedCredits,
    uncommittedUsd,
  };
}

export function renderLegacyPlanNoticeHtml(planSummary, escFn = escapeBalanceHtml) {
  if (!planSummary?.isActive || !planSummary?.sub) return '';
  const tierId = String(planSummary.activeTierId || '').toLowerCase();
  if (!tierId || tierId === 'unlimited' || planSummary.sub.billing_mode === 'subscription_fee') return '';
  const tierObj = WHOLESALE_TIERS.find((t) => t.id === tierId);
  if (!tierObj) return '';
  const expiryText = planSummary.formattedDate ? ` through ${planSummary.formattedDate}` : '';
  return `<div class="member-legacy-notice" data-legacy-plan-notice role="status">
    <strong>Legacy ${escFn(tierObj.name)} active${escFn(expiryText)}</strong>
    <span>You keep the lower of your legacy fixed rate and your member rate per token class until expiry.</span>
  </div>`;
}

export function parseUnlimitedPlanSummary(planData, catalog = null, nowMs = Date.now()) {
  const raw = planData?.unlimited || {};
  const cat = catalog?.unlimited || {};
  const active = Boolean(raw.active);
  const priceCredits = Number(cat.price_credits ?? UNLIMITED_PLAN.priceCredits);
  // A renewal keeps the seats of the current plan, so it costs all of them.
  const agents = active ? Math.max(1, Math.floor(Number(raw.agents) || 1)) : 1;
  const priceUsd = agents * (Number.isFinite(priceCredits) && priceCredits > 0 ? priceCredits / 1_000_000 : UNLIMITED_PLAN.priceUsd);
  // 0 (or absent) means the plan has no monthly token cap.
  const fairUseLimit = Math.max(0, Number(raw.fair_use_units_per_period ?? UNLIMITED_PLAN.fairUseUnitsPerPeriod) || 0);
  const fairUseUnits = Math.max(0, Number(raw.fair_use_units ?? 0) || 0);
  const fairUsePct = fairUseLimit > 0 ? Math.min(100, Math.round((fairUseUnits / fairUseLimit) * 100)) : 0;
  const hasDailyLimit = raw.fair_use_units_per_day !== undefined && raw.fair_use_units_per_day !== null;
  const fairUseDailyLimit = hasDailyLimit ? Math.max(0, Number(raw.fair_use_units_per_day) || 0) : 0;
  const fairUseUnits24h = Math.max(0, Number(raw.fair_use_units_24h ?? 0) || 0);
  const fairUseDailyPct = fairUseDailyLimit > 0 ? Math.min(100, Math.round((fairUseUnits24h / fairUseDailyLimit) * 100)) : 0;
  const fairUseDailyExceeded = Boolean(raw.fair_use_daily_exceeded);
  const slowLane = Boolean(raw.slow_lane);
  const slowLaneUnitsPerHour = Math.max(0, Number(raw.slow_lane_units_per_hour ?? 0) || 0);

  const formatDate = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString();
  };

  const renewableFromRaw = String(raw.renewable_from_utc || '').trim();
  const renewableFromMs = renewableFromRaw ? Date.parse(renewableFromRaw) : NaN;
  const isInRenewalWindow = active && Number.isFinite(renewableFromMs) && nowMs >= renewableFromMs;

  const hasCatalog = Boolean(catalog && !catalog.unavailable && catalog.unlimited);
  const salesEnabled = hasCatalog && cat.sales_enabled === true;
  const soldOut = hasCatalog && cat.sold_out === true;

  const rawModel = String(raw.model || UNLIMITED_PLAN.model).trim();
  const model = rawModel.replace(/^deepseek\//i, '') || UNLIMITED_PLAN.model;
  const durationDays = Math.max(1, Math.floor(Number(cat.duration_days ?? UNLIMITED_PLAN.durationDays) || UNLIMITED_PLAN.durationDays));
  const promptTokens = Math.max(0, Number(raw.prompt_tokens ?? 0) || 0);
  const cachedPromptTokens = Math.min(promptTokens, Math.max(0, Number(raw.cached_prompt_tokens ?? 0) || 0));
  const completionTokens = Math.max(0, Number(raw.completion_tokens ?? 0) || 0);
  const totalTokens = promptTokens + completionTokens;
  const cacheHitPct = promptTokens > 0 ? Math.min(100, Math.round((cachedPromptTokens / promptTokens) * 100)) : 0;

  return {
    active,
    model,
    durationDays,
    maxConcurrentSlots: Math.max(1, Number(raw.max_concurrent_slots ?? cat.max_concurrent_slots ?? UNLIMITED_PLAN.maxConcurrentSlots) || UNLIMITED_PLAN.maxConcurrentSlots),
    priceUsd,
    periodStartUtc: String(raw.period_start_utc || '').trim(),
    periodEndUtc: String(raw.period_end_utc || '').trim(),
    periodEndDate: formatDate(raw.period_end_utc),
    paidThroughUtc: String(raw.paid_through_utc || raw.period_end_utc || '').trim(),
    paidThroughDate: formatDate(raw.paid_through_utc || raw.period_end_utc),
    renewableFromUtc: renewableFromRaw,
    renewableFromDate: formatDate(renewableFromRaw),
    isInRenewalWindow,
    requests: Math.max(0, Number(raw.requests ?? 0) || 0),
    promptTokens,
    cachedPromptTokens,
    completionTokens,
    totalTokens,
    cacheHitPct,
    fairUseUnits,
    fairUseLimit,
    fairUsePct,
    fairUseExceeded: Boolean(raw.fair_use_exceeded),
    fairUseUnits24h,
    fairUseDailyLimit,
    fairUseDailyLimitExplicit: hasDailyLimit,
    fairUseDailyPct,
    fairUseDailyExceeded,
    slowLane,
    slowLaneUnitsPerHour,
    hasCatalog,
    salesEnabled,
    soldOut,
    walletEnabled: hasCatalog && cat.wallet_enabled === true,
    trialSold: hasCatalog && cat.trial_enabled === true,
    renewalLocked: raw.renewal_locked === true,
    subscriptionsUnavailable: raw.subscriptions_unavailable === true,
    agents,
  };
}

export function resolveUnlimitedCardView(u, { planInFlight = false } = {}) {
  let badgeText = 'Open';
  let badgeClass = 'pro';
  if (u.active) {
    if (u.fairUseExceeded || (u.fairUseDailyExceeded && !u.slowLane)) {
      badgeText = 'Active · Standard PAYG overflow';
      badgeClass = '';
    } else if (u.slowLane) {
      badgeText = 'Active · Slow lane';
      badgeClass = '';
    } else {
      badgeText = 'Active';
      badgeClass = 'pro';
    }
  } else if (!u.hasCatalog) {
    badgeText = 'Availability unavailable';
    badgeClass = '';
  } else if (!u.salesEnabled) {
    badgeText = 'Sales paused';
    badgeClass = '';
  } else if (u.soldOut) {
    badgeText = 'Sold out';
    badgeClass = '';
  }

  const days = u.durationDays || UNLIMITED_PLAN.durationDays;
  let ctaLabel = `Activate (${formatPlanPrice(u.priceUsd)} / ${days}d)`;
  let ctaDisabled = Boolean(planInFlight) || !u.hasCatalog || !u.salesEnabled || (!u.active && u.soldOut);
  if (u.active) {
    if (u.isInRenewalWindow) {
      if (!u.hasCatalog) {
        ctaLabel = 'Availability unavailable';
        ctaDisabled = true;
      } else {
        ctaLabel = u.salesEnabled ? `Renew (${formatPlanPrice(u.priceUsd)} / ${days}d)` : 'Renewals paused';
        ctaDisabled = Boolean(planInFlight) || !u.salesEnabled;
      }
    } else {
      ctaLabel = u.renewableFromDate ? `Renewable from ${u.renewableFromDate}` : 'Active';
      ctaDisabled = true;
    }
  } else if (!u.hasCatalog) {
    ctaLabel = 'Unavailable';
  } else if (!u.salesEnabled) {
    ctaLabel = 'Sales paused';
  } else if (u.soldOut) {
    ctaLabel = 'Sold out';
  }
  if (u.renewalLocked || u.subscriptionsUnavailable) {
    if (!u.active) {
      badgeText = 'Not available';
      badgeClass = '';
    }
    ctaLabel = u.active ? 'Does not renew' : 'Not available';
    ctaDisabled = true;
  }

  return { badgeText, badgeClass, ctaLabel, ctaDisabled };
}

export function formatPlanSubscribeError(err, planObj, balance = null, uncommittedUsd = 0) {
  const code = String(err?.code || err?.body?.error?.code || '').trim().toLowerCase();
  const isUnlimited = planObj?.id === 'unlimited';
  const planName = planObj?.name || (isUnlimited ? UNLIMITED_PLAN.name : 'Member Tier');
  const priceUsd = Number(planObj?.priceUsd || (isUnlimited ? UNLIMITED_PLAN.priceUsd : 0));

  if (err?.status === 402 || code === 'insufficient_deposit') {
    const errShortfallCredits = Number(err?.body?.error?.shortfall_credits ?? err?.body?.shortfall_credits ?? 0);
    const diff = priceUsd - Number(uncommittedUsd || 0);
    const computedShortfall = Number.isFinite(diff) && diff > 0 ? Math.max(0.01, Math.ceil(diff * 100) / 100) : 0;
    const shortfall = errShortfallCredits > 0
      ? Math.max(0.01, Math.ceil((errShortfallCredits / 1_000_000) * 100) / 100)
      : computedShortfall;
    const needed = shortfall > 0 ? shortfall : priceUsd;
    const railsLabel = describeAcceptedDepositRails(balance);
    if (isUnlimited) {
      return {
        shortfallUsd: needed,
        clearPending: false,
        message: `Insufficient uncommitted paid balance. Deposit ${formatUsd(needed)} more (${railsLabel}) below to pay the ${formatUsd(priceUsd)} Unlimited Plan subscription fee.`,
      };
    }
    return {
      shortfallUsd: needed,
      clearPending: false,
      message: `Insufficient uncommitted qualifying deposit. Deposit ${formatUsd(needed)} more (${railsLabel}) below to activate ${planName} (previously committed balance stays spendable forever but does not fund a new 30-day cycle).`,
    };
  }

  switch (code) {
    case 'plans_replaced_by_member_tiers':
      return {
        shortfallUsd: 0,
        clearPending: true,
        refreshCatalog: true,
        message: 'Member Tiers unlock automatically from your 30-day deposits. Use Add balance below to unlock member discounts on covered models.',
      };
    case 'plan_not_renewed':
      return { shortfallUsd: 0, clearPending: true, message: 'Malibu does not renew this plan for your account, so it cannot be bought again. Pay as you go still works.' };
    case 'subscriptions_unavailable':
      return { shortfallUsd: 0, clearPending: true, message: 'Subscriptions are not available for this account. Questions: team@malibu.tech' };
    case 'plan_sales_closed':
      return { shortfallUsd: 0, clearPending: true, message: 'Unlimited Plan sales are paused right now.' };
    case 'plan_sold_out':
      return { shortfallUsd: 0, clearPending: true, message: 'Unlimited Plan capacity is temporarily full right now. Try again shortly.' };
    case 'plan_downgrade_not_allowed':
      return { shortfallUsd: 0, clearPending: true, message: 'Cannot downgrade while a higher tier is active.' };
    case 'plan_already_active':
      return {
        shortfallUsd: 0,
        clearPending: true,
        message: isUnlimited
          ? 'The Unlimited Plan is already active on your account and can be renewed within 7 days of the end of the period.'
          : `${planName} is already active on your account.`,
      };
    case 'plan_idempotency_conflict':
      return { shortfallUsd: 0, clearPending: true, message: 'Activation request conflicted with a previous attempt. Refresh your plan status and try again.' };
    case 'auto_renew_unsupported':
      return { shortfallUsd: 0, clearPending: true, message: 'An Unlimited Plan paid from your balance renews by hand. For automatic renewal, subscribe by card.' };
    default:
      return { shortfallUsd: 0, clearPending: err?.status === 409, message: err?.message || `Could not activate ${planName}.` };
  }
}

export function resolvePlanShortfallRailActions({ shortfallUsd = 0, balance = null, stripeMeta = null } = {}) {
  const rawShortfall = Number(shortfallUsd);
  if (!Number.isFinite(rawShortfall) || rawShortfall <= 0) return [];
  const stripe = stripeMeta || getStripeCardMeta(balance);
  const prefill = resolvePlanDepositPrefill({ shortfallUsd: rawShortfall, stripeMeta: stripe });
  const railsList = Array.isArray(balance?.deposit_rails) ? balance.deposit_rails : null;
  const stripeEnabled = stripe.enabled && (!railsList || railsList.includes(DEPOSIT_RAIL_STRIPE));
  const baseEnabled = !railsList || railsList.includes(DEPOSIT_RAIL_BASE);
  const actions = [];
  let maxCardNote = '';
  if (stripeEnabled) {
    const stripeAmt = Number(prefill.stripeAmount || prefill.depositAmount || rawShortfall);
    const maxCardUsd = Number(stripe.maxTopupUsd) > 0 ? Number(stripe.maxTopupUsd) : STRIPE_DEFAULT_MAX_TOPUP_USD;
    if (rawShortfall <= maxCardUsd && stripeAmt <= maxCardUsd) {
      actions.push({
        rail: DEPOSIT_RAIL_STRIPE,
        amountUsd: stripeAmt,
        label: `Pay ${formatUsd(stripeAmt)} by Card`,
        note: prefill.stripeClampedToMin
          ? `Card min is ${formatUsd(stripe.minTopupUsd)}; extra ${formatUsd(Math.max(0, stripeAmt - rawShortfall))} stays as spendable credit.`
          : '',
      });
    } else {
      maxCardNote = `Single card top-up max is ${formatUsd(maxCardUsd)}.`;
    }
  }
  const baseAmt = Number(prefill.depositAmount || rawShortfall);
  if (baseEnabled) {
    actions.push({
      rail: DEPOSIT_RAIL_BASE,
      amountUsd: baseAmt,
      label: `Pay ${formatUsd(baseAmt)} Base USDC`,
      note: maxCardNote,
    });
  }
  if (isTronRailEnabled(balance)) {
    const tronMeta = getTronDepositMeta(balance);
    const tronMin = Number.isFinite(tronMeta?.minDepositUsd) && tronMeta.minDepositUsd > 0
      ? tronMeta.minDepositUsd
      : TRON_DEFAULT_MIN_DEPOSIT_USD;
    const tronAmt = Math.max(baseAmt, tronMin);
    const notes = [!baseEnabled ? maxCardNote : '', tronAmt > baseAmt + 1e-6 ? `Tron TRC-20 min is ${formatUsd(tronMin)}.` : ''].filter(Boolean);
    actions.push({
      rail: DEPOSIT_RAIL_TRON,
      amountUsd: tronAmt,
      label: `Pay ${formatUsd(tronAmt)} Tron USDT`,
      note: notes.join(' '),
    });
  }
  return actions;
}

export function resolveConfirmBarMode({ hasTier = false, shortfallUsd = 0, planInFlight = false } = {}) {
  if (!hasTier) {
    return { visible: false, showConfirm: false, confirmDisabled: false, showPayActions: false };
  }
  if (Number(shortfallUsd) > 0) {
    return { visible: true, showConfirm: false, confirmDisabled: true, showPayActions: true };
  }
  return { visible: true, showConfirm: true, confirmDisabled: Boolean(planInFlight), showPayActions: false };
}

export function applyStripeReturnPlanState({ stripeReturn, requestedPlanId, savePendingPlan, clearRequestedPlan } = {}) {
  if (stripeReturn === 'success') {
    if (requestedPlanId) savePendingPlan?.(requestedPlanId);
    return requestedPlanId || '';
  }
  if (stripeReturn === 'cancel') {
    clearRequestedPlan?.();
    return '';
  }
  return requestedPlanId || '';
}

// Set by the affiliate payout button: open the closed Withdraw row on arrival.
const OPEN_WITHDRAW_KEY = 'malibu.open_withdraw';
export function requestOpenWithdraw() {
  try { sessionStorage.setItem(OPEN_WITHDRAW_KEY, '1'); } catch {}
}
export function takeOpenWithdraw() {
  try {
    const asked = sessionStorage.getItem(OPEN_WITHDRAW_KEY) === '1';
    sessionStorage.removeItem(OPEN_WITHDRAW_KEY);
    return asked;
  } catch { return false; }
}
