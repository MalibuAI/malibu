// Pure helpers for per-key budgets (SPEC-052-R006), low-balance alerts
// (SPEC-052-R007) and the /console/balance/?topup=<amount> deep link.
//
// Budgets, spend and alert thresholds are integer credits of 1e-6 USDC on the
// gateway; the Console shows and accepts USDC amounts.

export const CREDITS_PER_USDC = 1_000_000;
export const MAX_BUDGET_CREDITS = 1_000_000_000_000_000; // 10^15, the gateway cap
export const BUDGET_WARN_PCT = 80;
export const TOPUP_MIN_USDC = 1;
export const TOPUP_MAX_USDC = 1000;

// usdcToCredits turns a USDC amount typed by a person ("12.5") into integer
// credits. It accepts up to 6 decimals and refuses anything else rather than
// rounding, so the saved budget is exactly what was typed.
export function usdcToCredits(raw) {
  const s = String(raw ?? '').trim();
  const m = s.match(/^(\d{1,10})(?:\.(\d{1,6}))?$/);
  if (!m) throw new Error('Enter a USDC amount, up to 6 decimals.');
  const credits = Number(m[1]) * CREDITS_PER_USDC + Number((m[2] || '').padEnd(6, '0'));
  if (!Number.isSafeInteger(credits) || credits > MAX_BUDGET_CREDITS) {
    throw new Error('That amount is too large.');
  }
  return credits;
}

// creditsToUsdc formats integer credits as a USDC amount with 2 to 6
// decimals, without a currency sign ("12.50", "0.000001").
export function creditsToUsdc(credits) {
  const n = Math.trunc(Number(credits));
  if (!Number.isSafeInteger(n) || n < 0) return '0.00';
  const whole = Math.floor(n / CREDITS_PER_USDC);
  const frac = String(Math.round(n % CREDITS_PER_USDC)).padStart(6, '0').replace(/0+$/, '').padEnd(2, '0');
  return `${whole}.${frac}`;
}

// budgetUsage describes a key's spend against its budget for the bar. A key
// without a budget has no bar.
export function budgetUsage(key) {
  const budget = key?.budget_credits;
  const spent = Math.max(0, Number(key?.spent_credits) || 0);
  if (budget === null || budget === undefined) return { limited: false, spent };
  const b = Math.max(0, Number(budget) || 0);
  const pct = b === 0 ? 100 : Math.min(100, (spent / b) * 100);
  return {
    limited: true,
    budget: b,
    spent,
    remaining: Math.max(0, b - spent),
    pct,
    exhausted: spent >= b,
    warn: pct >= BUDGET_WARN_PCT,
  };
}

// keysView normalizes GET /v1/keys. budgets is false when the billing backend
// cannot answer for budgets, in which case the Console hides them.
export function keysView(payload) {
  const data = Array.isArray(payload?.data) ? payload.data : Array.isArray(payload?.keys) ? payload.keys : [];
  return {
    keys: data,
    budgets: payload?.budgets_available === true,
    locked: payload?.current_key_locked === true,
  };
}

// isThisDeviceKey reports whether a listed key is the one stored on this
// device. key_prefix is the key's first 12 characters.
export function isThisDeviceKey(key, localKey) {
  if (key?.current === true) return true;
  const prefix = String(key?.key_prefix || key?.prefix || '');
  return prefix.length >= 8 && String(localKey || '').startsWith(prefix);
}

// featureUnavailable reports a gateway that does not serve a route yet (404),
// or answers that it is temporarily unavailable (503): the Console hides the
// section instead of showing an error.
export function featureUnavailable(err) {
  return err?.status === 404 || err?.status === 503;
}

// parseTopupParam reads ?topup=<amount> from a query string. It returns the
// amount as a plain decimal string when it is a positive USDC amount the
// deposit form accepts, and '' otherwise.
export function parseTopupParam(search) {
  let raw = '';
  try {
    raw = new URLSearchParams(search || '').get('topup') || '';
  } catch {
    return '';
  }
  const m = raw.trim().match(/^(\d{1,4})(?:\.(\d{1,2}))?$/);
  if (!m) return '';
  const n = Number(raw);
  if (!(n >= TOPUP_MIN_USDC && n <= TOPUP_MAX_USDC)) return '';
  return m[2] ? `${Number(m[1])}.${m[2]}` : String(Number(m[1]));
}

// alertView normalizes GET/PUT /v1/balance/alerts for the form.
export function alertView(payload) {
  const threshold = Number(payload?.threshold_credits) || 0;
  return {
    thresholdUsdc: threshold > 0 ? creditsToUsdc(threshold) : '',
    webhookUrl: typeof payload?.webhook_url === 'string' ? payload.webhook_url : '',
    masked: payload?.webhook_url_masked === true,
    enabled: payload?.enabled === true,
    secretSet: payload?.secret_set === true,
    lastResult: typeof payload?.last_result === 'string' ? payload.last_result : '',
    lastSentAt: payload?.last_sent_at || '',
    lastAttemptAt: payload?.last_attempt_at || '',
  };
}

// alertBody builds the PUT /v1/balance/alerts body from the form. An empty
// URL clears the webhook (and its secret) and disables the alert.
export function alertBody({ thresholdUsdc, webhookUrl, enabled, rotateSecret = false }) {
  const url = String(webhookUrl || '').trim();
  const thresholdText = String(thresholdUsdc ?? '').trim();
  const threshold = thresholdText === '' ? 0 : usdcToCredits(thresholdText);
  if (enabled && !url) throw new Error('Add a webhook URL to turn the alert on.');
  if (enabled && threshold <= 0) throw new Error('Set a threshold above zero to turn the alert on.');
  if (url && !/^https:\/\//i.test(url)) throw new Error('The webhook URL must start with https://');
  const body = { threshold_credits: threshold, webhook_url: url || null, enabled: Boolean(enabled && url) };
  if (rotateSecret && url) body.rotate_secret = true;
  return body;
}

const RESULT_TEXT = {
  timeout: 'timed out',
  tls_error: 'TLS error',
  connection_error: 'could not connect',
  invalid_url: 'invalid URL',
};

// describeAlertResult turns a delivery result into short text: "HTTP 204",
// "timed out", and so on.
export function describeAlertResult(result) {
  const r = String(result || '');
  if (!r) return '';
  const http = r.match(/^http_(\d{3})$/);
  if (http) return `HTTP ${http[1]}`;
  return RESULT_TEXT[r] || r.replace(/_/g, ' ');
}
