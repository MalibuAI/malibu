import { UNLIMITED_FUNNEL_CONFIG } from './unlimited-config.mjs';

export const DL_PENDING_PURCHASE_KEY = 'malibu.dl.pending_purchase';
export const DL_PURCHASES_KEY = 'malibu.dl.purchases';
const MAX_TRACKED_PURCHASES = 50;

const VALID_AUTH_METHODS = new Set(['github', 'google', 'wallet']);

function omitEmpty(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (v === undefined || v === null || v === '') continue;
    out[k] = v;
  }
  return out;
}

function getDataLayer(win = typeof window !== 'undefined' ? window : null) {
  if (!win) return null;
  if (!Array.isArray(win.dataLayer)) {
    win.dataLayer = [];
  }
  return win.dataLayer;
}

function roundUsd(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return Math.round(n * 100) / 100;
}

function cleanCoupon(raw) {
  if (raw == null) return undefined;
  const s = String(raw).trim();
  return s || undefined;
}

export function buildCatalogItem(itemId, { price, quantity = 1 } = {}) {
  const pricing = UNLIMITED_FUNNEL_CONFIG.pricing;
  const qty = Math.max(1, Math.floor(Number(quantity) || 1));
  switch (itemId) {
    case 'unlimited_trial':
      return {
        item_id: 'unlimited_trial',
        item_name: 'Unlimited Plan - 1-day trial',
        item_category: 'unlimited',
        price: roundUsd(price ?? pricing.trialUsd),
        quantity: 1,
      };
    case 'unlimited_monthly':
      return {
        item_id: 'unlimited_monthly',
        item_name: 'Unlimited Plan - monthly',
        item_category: 'unlimited',
        price: roundUsd(price ?? pricing.monthlyUsd),
        quantity: qty,
      };
    case 'unlimited_annual':
      return {
        item_id: 'unlimited_annual',
        item_name: 'Unlimited Plan - annual',
        item_category: 'unlimited',
        price: roundUsd(price ?? pricing.annualUsd),
        quantity: qty,
      };
    case 'balance_topup':
      return {
        item_id: 'balance_topup',
        item_name: 'Balance top-up',
        item_category: 'balance',
        price: roundUsd(price),
        quantity: 1,
      };
    default:
      return omitEmpty({
        item_id: String(itemId || 'unknown').slice(0, 64),
        price: roundUsd(price),
        quantity: qty,
      });
  }
}

export function unlimitedItemForMode(mode = 'monthly', seats = 1) {
  const normalized = String(mode || 'monthly').toLowerCase();
  if (normalized === 'trial') return buildCatalogItem('unlimited_trial');
  if (normalized === 'annual') return buildCatalogItem('unlimited_annual', { quantity: seats });
  return buildCatalogItem('unlimited_monthly', { quantity: seats });
}

/**
 * Low-level dataLayer push helper.
 * Clears ecommerce before every ecommerce push and omits empty optional keys.
 * Never pushes page_view or PII.
 */
export function track(event, params = {}, { win = typeof window !== 'undefined' ? window : null } = {}) {
  const eventName = String(event || '').trim();
  if (!eventName || eventName === 'page_view') return false;
  const dl = getDataLayer(win);
  if (!dl) return false;

  const cleaned = omitEmpty(params);
  if (cleaned.ecommerce && typeof cleaned.ecommerce === 'object') {
    const ecom = omitEmpty(cleaned.ecommerce);
    if (Array.isArray(ecom.items)) {
      ecom.items = ecom.items.map((item) => omitEmpty(item));
    }
    dl.push({ ecommerce: null });
    dl.push({ event: eventName, ...cleaned, ecommerce: ecom });
    return true;
  }

  dl.push({ event: eventName, ...cleaned });
  return true;
}

export function trackAuthComplete({ method, isNewAccount = false } = {}, opts) {
  const m = String(method || '').trim().toLowerCase();
  const safeMethod = VALID_AUTH_METHODS.has(m) ? m : undefined;
  return track(isNewAccount ? 'sign_up' : 'login', { method: safeMethod }, opts);
}

export function trackBeginCheckout({
  itemId,
  value,
  currency = 'USD',
  seats = 1,
  paymentType,
  coupon,
  items,
} = {}, opts) {
  const resolvedItems = Array.isArray(items) && items.length
    ? items
    : [buildCatalogItem(itemId || 'balance_topup', { price: value, quantity: seats })];
  const computedValue = value !== undefined
    ? roundUsd(value)
    : roundUsd(resolvedItems.reduce((sum, item) => sum + (Number(item.price) || 0) * (Number(item.quantity) || 1), 0));

  return track('begin_checkout', {
    payment_type: paymentType,
    ecommerce: omitEmpty({
      currency,
      value: computedValue,
      coupon: cleanCoupon(coupon),
      items: resolvedItems,
    }),
  }, opts);
}

function readPurchaseIds(storage) {
  try {
    const raw = storage?.getItem?.(DL_PURCHASES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string' && x) : [];
  } catch {
    return [];
  }
}

function recordPurchaseId(transactionId, storage) {
  const id = String(transactionId || '').trim();
  if (!id) return false;
  const ids = readPurchaseIds(storage);
  if (ids.includes(id)) return false;
  ids.push(id);
  const trimmed = ids.slice(-MAX_TRACKED_PURCHASES);
  try {
    storage?.setItem?.(DL_PURCHASES_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage errors
  }
  return true;
}

function hasTrackedPurchase(transactionId, storage) {
  const id = String(transactionId || '').trim();
  if (!id) return false;
  return readPurchaseIds(storage).includes(id);
}

export function savePendingPurchase(payload = {}, {
  storage = typeof localStorage !== 'undefined' ? localStorage : null,
  nowMs = Date.now(),
} = {}) {
  const txId = String(payload.transactionId || payload.transaction_id || '').trim();
  if (!txId) return null;
  const resolvedItems = Array.isArray(payload.items) && payload.items.length
    ? payload.items
    : [buildCatalogItem(payload.itemId || 'balance_topup', { price: payload.value, quantity: payload.seats || 1 })];
  const computedValue = payload.value !== undefined
    ? roundUsd(payload.value)
    : roundUsd(resolvedItems.reduce((sum, item) => sum + (Number(item.price) || 0) * (Number(item.quantity) || 1), 0));

  const record = omitEmpty({
    transaction_id: txId,
    payment_type: payload.paymentType || payload.payment_type || 'card',
    currency: payload.currency || 'USD',
    value: computedValue,
    coupon: cleanCoupon(payload.coupon),
    items: resolvedItems,
    saved_at: new Date(nowMs).toISOString(),
  });
  try {
    storage?.setItem?.(DL_PENDING_PURCHASE_KEY, JSON.stringify(record));
  } catch {
    // ignore storage errors
  }
  return record;
}

export function clearPendingPurchase({
  storage = typeof localStorage !== 'undefined' ? localStorage : null,
} = {}) {
  try {
    storage?.removeItem?.(DL_PENDING_PURCHASE_KEY);
  } catch {
    // ignore storage errors
  }
}

const PENDING_PURCHASE_TTL_MS = 24 * 60 * 60 * 1000;

function isSafeTransactionId(id) {
  const s = String(id || '').trim();
  if (!s) return false;
  // Reject EVM addresses/tx hashes (0x + 40..64 hex) and 64-hex Tron tx hashes.
  if (/^0x[0-9a-fA-F]{40,64}$/.test(s)) return false;
  if (/^[0-9a-fA-F]{64}$/.test(s)) return false;
  return true;
}

export function consumePendingPurchaseAndTrack({
  storage = typeof localStorage !== 'undefined' ? localStorage : null,
  win = typeof window !== 'undefined' ? window : null,
  nowMs = Date.now(),
} = {}) {
  let pending = null;
  try {
    const raw = storage?.getItem?.(DL_PENDING_PURCHASE_KEY);
    if (raw) pending = JSON.parse(raw);
  } catch {
    pending = null;
  }
  if (!pending || typeof pending !== 'object' || !pending.transaction_id) {
    clearPendingPurchase({ storage });
    return false;
  }
  const savedAtMs = pending.saved_at ? Date.parse(pending.saved_at) : NaN;
  if (Number.isFinite(savedAtMs) && nowMs - savedAtMs > PENDING_PURCHASE_TTL_MS) {
    clearPendingPurchase({ storage });
    return false;
  }
  if (!isSafeTransactionId(pending.transaction_id)) {
    clearPendingPurchase({ storage });
    return false;
  }
  if (hasTrackedPurchase(pending.transaction_id, storage)) {
    clearPendingPurchase({ storage });
    return false;
  }

  const ok = track('purchase', {
    payment_type: pending.payment_type,
    ecommerce: omitEmpty({
      transaction_id: pending.transaction_id,
      currency: pending.currency || 'USD',
      value: roundUsd(pending.value),
      coupon: cleanCoupon(pending.coupon),
      items: pending.items,
    }),
  }, { win });
  if (ok) {
    recordPurchaseId(pending.transaction_id, storage);
    clearPendingPurchase({ storage });
  }
  return ok;
}

/**
 * Tracks a confirmed non-redirect purchase (e.g. HTTP 200 credited crypto deposit).
 * Callers must pass an internal intent ID (never a wallet address or tx hash).
 */
export function trackDirectPurchase({
  transactionId,
  value,
  currency = 'USD',
  paymentType,
  coupon,
  items,
} = {}, {
  storage = typeof localStorage !== 'undefined' ? localStorage : null,
  win = typeof window !== 'undefined' ? window : null,
} = {}) {
  const txId = String(transactionId || '').trim();
  if (!isSafeTransactionId(txId)) return false;
  if (hasTrackedPurchase(txId, storage)) return false;

  const resolvedItems = Array.isArray(items) && items.length
    ? items
    : [buildCatalogItem('balance_topup', { price: value })];

  const ok = track('purchase', {
    payment_type: paymentType,
    ecommerce: omitEmpty({
      transaction_id: txId,
      currency,
      value: roundUsd(value),
      coupon: cleanCoupon(coupon),
      items: resolvedItems,
    }),
  }, { win });
  if (ok) {
    recordPurchaseId(txId, storage);
  }
  return ok;
}

export function trackPlanActivated({
  planId,
  paymentType = 'balance',
  planPrice,
  currency = 'USD',
} = {}, opts) {
  const id = String(planId || '').trim().toLowerCase();
  if (!id) return false;
  const numericPrice = Number(planPrice);
  const hasCharge = Number.isFinite(numericPrice) && numericPrice > 0;
  const payload = {
    plan_id: id,
    payment_type: paymentType,
    ...(hasCharge ? { plan_price: roundUsd(numericPrice), currency } : {}),
  };
  return track('plan_activated', payload, opts);
}

const DEPOSIT_STEPS = new Set([
  'opened', 'address_shown', 'address_failed', 'copied', 'help_opened',
  'not_found', 'other_network', 'wallet_opened', 'found', 'added',
]);

/** One step of a crypto deposit. Carries no address, amount or transaction ID. */
export function trackDepositStep(step, rail, opts) {
  const paymentType = { base_usdc: 'base_usdc', tron_trc20: 'tron_usdt' }[rail];
  if (!DEPOSIT_STEPS.has(step) || !paymentType) return false;
  return track('deposit_step', { deposit_step: step, payment_type: paymentType }, opts);
}
