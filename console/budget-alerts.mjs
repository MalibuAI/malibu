// Pure helpers for per-key safety controls (SPEC-052-R006), low-balance alerts
// (SPEC-052-R007) and the /console/balance/?topup=<amount> deep link.
//
// Budgets, spend and alert thresholds are integer credits of 1e-6 USDC on the
// gateway; the Console shows and accepts USDC amounts.

export const CREDITS_PER_USDC = 1_000_000;
export const MAX_BUDGET_CREDITS = 1_000_000_000_000_000; // 10^15, the gateway cap
export const BUDGET_WARN_PCT = 80;
export const TOPUP_MIN_USDC = 1;
export const TOPUP_MAX_USDC = 1000;

export const VALID_BUDGET_INTERVALS = ['none', 'daily', 'weekly', 'monthly'];
export const MAX_KEY_ALLOWED_MODELS = 50;
export const MAX_KEY_ALLOWED_MODEL_LEN = 256;
export const MAX_KEY_SPEND_ALERT_THRESHOLDS = 10;
export const MAX_KEY_WEBHOOK_URL_LEN = 2048;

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

const INTERVAL_LABELS = {
  none: 'One-time cap (manual reset)',
  daily: 'Daily reset (00:00 UTC)',
  weekly: 'Weekly reset (Mon 00:00 UTC)',
  monthly: 'Monthly reset (1st 00:00 UTC)',
};

const INTERVAL_SHORT = {
  none: 'Total',
  daily: 'Daily UTC',
  weekly: 'Weekly UTC',
  monthly: 'Monthly UTC',
};

export function formatBudgetIntervalLabel(interval) {
  return INTERVAL_LABELS[String(interval || 'none').trim().toLowerCase()] || INTERVAL_LABELS.none;
}

export function formatBudgetIntervalShort(interval) {
  return INTERVAL_SHORT[String(interval || 'none').trim().toLowerCase()] || INTERVAL_SHORT.none;
}

export function formatBudgetPeriodStart(periodStart, interval) {
  const iv = String(interval || 'none').trim().toLowerCase();
  if (!periodStart || iv === 'none') return '';
  const ms = Date.parse(periodStart);
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `Period since ${yyyy}-${mm}-${dd} 00:00 UTC`;
}

export function normalizeKeyControls(key) {
  const rawInterval = String(key?.budget_interval || 'none').trim().toLowerCase();
  const interval = VALID_BUDGET_INTERVALS.includes(rawInterval) ? rawInterval : 'none';
  const periodStart = typeof key?.budget_period_start === 'string' ? key.budget_period_start : '';
  const allowedModels = Array.isArray(key?.allowed_models)
    ? key.allowed_models.map((m) => String(m || '').trim()).filter(Boolean)
    : [];
  const rawHook = typeof key?.spend_alert_webhook_url === 'string' ? key.spend_alert_webhook_url.trim() : '';
  const webhookMasked = rawHook.includes('…') || rawHook.includes('...') || rawHook.includes('***');
  const thresholdsPct = Array.isArray(key?.spend_alert_thresholds_pct)
    ? [...new Set(
      key.spend_alert_thresholds_pct
        .map((n) => Number(n))
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 100),
    )].sort((a, b) => a - b)
    : [];
  const secretSet = key?.spend_alert_secret_set === true;
  const hasSafetyControl = key?.budget_credits != null || allowedModels.length > 0 || rawHook !== '';
  return {
    interval,
    periodStart,
    allowedModels,
    webhookUrl: rawHook,
    webhookMasked,
    thresholdsPct,
    secretSet,
    hasSafetyControl,
  };
}

export function parseSpendAlertThresholds(raw) {
  const parts = Array.isArray(raw)
    ? raw.map((v) => String(v ?? '').trim()).filter(Boolean)
    : String(raw ?? '').split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return [];
  const seen = new Set();
  const out = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) {
      throw new Error('Alert thresholds must be whole percentages from 1 to 100.');
    }
    const n = Number(part);
    if (!Number.isInteger(n) || n < 1 || n > 100) {
      throw new Error('Alert thresholds must be whole percentages from 1 to 100.');
    }
    if (!seen.has(n)) {
      seen.add(n);
      out.push(n);
    }
  }
  if (out.length > MAX_KEY_SPEND_ALERT_THRESHOLDS) {
    throw new Error(`Select at most ${MAX_KEY_SPEND_ALERT_THRESHOLDS} alert thresholds.`);
  }
  return out.sort((a, b) => a - b);
}

function isDisallowedWebhookHost(hostname) {
  const host = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
    const parts = host.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  if (host.includes(':')) {
    if (
      host === '::1'
      || host === '::'
      || host.startsWith('fe80:')
      || /^f[cd][0-9a-f]{2}:/i.test(host)
      || host.includes('::ffff:')
    ) {
      return true;
    }
  }
  return false;
}

export function validateKeyWebhookUrl(raw) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return null;
  if (trimmed.length > MAX_KEY_WEBHOOK_URL_LEN) {
    throw new Error(`Webhook URL must be at most ${MAX_KEY_WEBHOOK_URL_LEN} characters.`);
  }
  let u;
  try {
    u = new URL(trimmed);
  } catch {
    throw new Error('Enter a valid https:// webhook URL on port 443.');
  }
  if (
    u.protocol !== 'https:'
    || u.username
    || u.password
    || u.hash
    || !u.hostname
    || (u.port !== '' && u.port !== '443')
    || isDisallowedWebhookHost(u.hostname)
  ) {
    throw new Error('Webhook URL must use https:// on port 443 with a public host name, no credentials, and no fragment.');
  }
  return trimmed;
}

export function buildKeyBudgetPatch({ budgetUsdc, interval = 'none' }) {
  const iv = String(interval || 'none').trim().toLowerCase();
  if (!VALID_BUDGET_INTERVALS.includes(iv)) {
    throw new Error('Budget reset interval must be none, daily, weekly, or monthly.');
  }
  const budgetText = String(budgetUsdc ?? '').trim();
  const budgetCredits = budgetText === '' ? null : usdcToCredits(budgetText);
  return {
    budget_credits: budgetCredits,
    budget_interval: iv,
    reset_spent: false,
  };
}

export function buildKeyAllowedModelsPatch(models) {
  const list = Array.isArray(models) ? models : [];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const trimmed = String(raw ?? '').trim();
    if (!trimmed) continue;
    if (trimmed.length > MAX_KEY_ALLOWED_MODEL_LEN) {
      throw new Error(`Model IDs must be at most ${MAX_KEY_ALLOWED_MODEL_LEN} characters.`);
    }
    const dedupKey = trimmed.toLowerCase();
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    out.push(trimmed);
  }
  if (out.length > MAX_KEY_ALLOWED_MODELS) {
    throw new Error(`Select at most ${MAX_KEY_ALLOWED_MODELS} allowed models per key.`);
  }
  return { allowed_models: out };
}

export function buildKeySpendAlertPatch({ webhookUrl, thresholdsRaw, rotateSecret = false }) {
  const url = validateKeyWebhookUrl(webhookUrl);
  const thresholds = parseSpendAlertThresholds(thresholdsRaw);
  if (!url) {
    if (rotateSecret) {
      throw new Error('Save an HTTPS webhook URL before rotating its signing secret.');
    }
    return {
      spend_alert_webhook_url: null,
      spend_alert_thresholds_pct: [],
    };
  }
  if (!thresholds.length) {
    throw new Error('Select at least one percentage threshold (for example 80 or 100) to enable webhook alerts.');
  }
  const patch = {
    spend_alert_webhook_url: url,
    spend_alert_thresholds_pct: thresholds,
  };
  if (rotateSecret) patch.rotate_spend_alert_secret = true;
  return patch;
}

const KEY_POLICY_ERROR_MESSAGES = {
  invalid_budget: 'Enter a valid non-negative USDC budget amount.',
  invalid_allowed_models: 'Allowed models must list at most 50 valid model IDs.',
  invalid_budget_interval: 'Budget reset interval must be none, daily, weekly, or monthly.',
  invalid_webhook_url: 'Webhook URL must be https:// on port 443 with a public host name, no credentials, and no fragment.',
  invalid_spend_alert: 'Spend alert thresholds must be up to 10 whole percentages between 1 and 100.',
  key_budget_locked: 'This API key has safety controls, so it cannot change key policies or other keys. Sign in with Google, GitHub or a wallet to manage them.',
  key_budgets_unavailable: 'Key safety controls are temporarily unavailable. Retry shortly.',
  api_key_not_found: 'API key was not found or has already been revoked.',
};

export function formatKeyPolicyError(err) {
  const code = String(err?.code || err?.body?.error?.code || '').trim().toLowerCase();
  if (code && KEY_POLICY_ERROR_MESSAGES[code]) {
    return KEY_POLICY_ERROR_MESSAGES[code];
  }
  return String(err?.message || 'Could not save key controls.');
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
