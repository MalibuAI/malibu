// Pure helpers for Base USDC deposits, ABI encoding, and withdrawal calculations (#2709).
import { WHOLESALE_TIERS } from '../../src/plans-data.mjs';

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
export const VALID_PLAN_IDS = ['starter', 'builder', 'pro', 'max'];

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
  if (!balance || typeof balance !== 'object') return false;
  return Array.isArray(balance.deposit_rails) && balance.deposit_rails.includes(DEPOSIT_RAIL_STRIPE);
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

export function buildAutoRechargePatch({ enabled, triggerUsd, rechargeUsd, monthlyCapUsd }, meta = {}) {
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

export function formatStripeError(err, fallback = 'Card payment request failed.') {
  const code = String(err?.body?.error?.code || err?.code || '').trim().toLowerCase();
  switch (code) {
    case 'key_budget_locked':
      return 'This API key has a spending budget, so it cannot start card top-ups or change auto-recharge. Sign in with GitHub or a wallet to manage billing.';
    case 'stripe_account_frozen':
      return 'Card top-ups and auto-recharge are paused while a payment dispute or clawback balance is open.';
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

export function renderSignedOutHtml(requestedPlanId = '', tiers = WHOLESALE_TIERS) {
  const tier = requestedPlanId ? (tiers || []).find((t) => t.id === requestedPlanId) : null;
  const heading = tier ? `Sign in to activate ${escapeBalanceHtml(tier.name)} ($${escapeBalanceHtml(tier.priceUsd)})` : 'Sign in to fund or withdraw Base USDC';
  const copy = tier
    ? `Sign in with GitHub or your crypto wallet (Phantom, MetaMask, Rabby, Coinbase Wallet) to fund $${escapeBalanceHtml(tier.priceUsd)} and activate ${escapeBalanceHtml(tier.name)}. 100% stays spendable as non-expiring universal credits across 80+ models.`
    : 'Sign in with GitHub or your crypto wallet (Phantom, MetaMask, Rabby, Coinbase Wallet) for Base USDC deposits, affiliate earnings, and node withdrawals, or create a keyless Base USDC API key.';
  return `<div class="panel" style="margin-top:0;"><h2>${heading}</h2><p class="hint">${copy}</p><div class="row"><button class="btn" type="button" data-account>Sign in (GitHub or Wallet)</button><button class="btn ghost" type="button" data-prepaid>Create keyless USDC key</button></div></div>`;
}

