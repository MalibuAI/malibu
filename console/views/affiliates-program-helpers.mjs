const CANONICAL_PLAN_ORDER = ['starter', 'builder', 'pro', 'max'];

const PLAN_TIER_LABELS = Object.freeze({
  starter: 'Starter Plan',
  builder: 'Builder Plan',
  pro: 'Pro Plan',
  max: 'Max Plan',
});

export function formatCentsUsd(cents) {
  const n = Number(cents || 0);
  if (!Number.isFinite(n)) return '$0.00';
  const sign = n < 0 ? '-' : '';
  const absDollars = Math.abs(n) / 100;
  return `${sign}$${absDollars.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatCreditsUsd(credits) {
  const n = Number(credits || 0);
  if (!Number.isFinite(n)) return '$0.00';
  const sign = n < 0 ? '-' : '';
  const absDollars = Math.abs(n) / 1_000_000;
  return `${sign}$${absDollars.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatBpsPct(bps) {
  const n = Number(bps || 0);
  if (!Number.isFinite(n)) return '0%';
  const pct = n / 100;
  return Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')}%`;
}

export function formatPlanTierLabel(tier) {
  const key = String(tier || '').trim().toLowerCase();
  if (!key) return 'Plan';
  if (PLAN_TIER_LABELS[key]) return PLAN_TIER_LABELS[key];
  return key.charAt(0).toUpperCase() + key.slice(1);
}

export function formatPlanBuyersSummary(planBuyersByTier) {
  const map = planBuyersByTier && typeof planBuyersByTier === 'object' ? planBuyersByTier : {};
  const seen = new Set();
  const rows = [];
  let totalCount = 0;

  for (const tier of CANONICAL_PLAN_ORDER) {
    if (Object.prototype.hasOwnProperty.call(map, tier)) {
      const count = Math.max(0, Math.floor(Number(map[tier]) || 0));
      seen.add(tier);
      totalCount += count;
      rows.push({ tier, label: formatPlanTierLabel(tier), count });
    }
  }

  const extras = Object.keys(map)
    .filter((k) => !seen.has(k))
    .sort((a, b) => a.localeCompare(b));
  for (const tier of extras) {
    const count = Math.max(0, Math.floor(Number(map[tier]) || 0));
    totalCount += count;
    rows.push({ tier, label: formatPlanTierLabel(tier), count });
  }

  return { rows, totalCount };
}

const MALIBU_ORIGIN = 'https://malibu.tech';

export function sanitizeMalibuProgramUrl(raw, fallback = '') {
  const candidate = String(raw ?? '').trim();
  if (!candidate) return fallback;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === 'https:' && parsed.origin === MALIBU_ORIGIN) {
      return parsed.toString();
    }
  } catch { /* fall through */ }
  return fallback;
}

export function buildDeviceAuthSnippet(code, intent = 'unlimited') {
  const cleanCode = String(code || 'YOUR_CODE').trim() || 'YOUR_CODE';
  const cleanIntent = intent === 'payg' || intent === 'plans' || intent === 'unlimited' ? intent : 'unlimited';
  const payload = JSON.stringify({
    client_name: 'my-app',
    ref: cleanCode,
    intent: cleanIntent,
  });
  const shellQuoted = payload.replace(/'/g, "'\\''");
  return [
    'curl -X POST https://api.malibu.tech/v1/auth/device/start \\',
    '  -H "Content-Type: application/json" \\',
    `  -d '${shellQuoted}'`,
  ].join('\n');
}

export function buildProviderSnippet() {
  return [
    'import OpenAI from "openai";',
    '',
    'const client = new OpenAI({',
    '  baseURL: "https://api.malibu.tech/v1",',
    '  apiKey: process.env.MALIBU_API_KEY,',
    '});',
  ].join('\n');
}

export function normalizeTimeseriesRows(buckets) {
  const list = Array.isArray(buckets) ? buckets : [];
  let maxScore = 0;
  for (const b of list) {
    const score = Math.max(
      Number(b?.clicks || 0),
      Number(b?.attributed || 0),
      Number(b?.unlimited_paid_invoices || 0),
      Number(b?.unlimited_share_cents || 0),
      Number(b?.payg_crypto_commission_credits || 0) / 10_000,
    );
    if (score > maxScore) maxScore = score;
  }

  return [...list]
    .sort((a, b) => String(b?.period || '').localeCompare(String(a?.period || '')))
    .map((b) => {
      const score = Math.max(
        Number(b?.clicks || 0),
        Number(b?.attributed || 0),
        Number(b?.unlimited_paid_invoices || 0),
        Number(b?.unlimited_share_cents || 0),
        Number(b?.payg_crypto_commission_credits || 0) / 10_000,
      );
      const barPct = maxScore > 0 ? Math.max(score > 0 ? 4 : 0, Math.round((score / maxScore) * 100)) : 0;
      return {
        period: String(b?.period || ''),
        clicks: Number(b?.clicks || 0),
        attributed: Number(b?.attributed || 0),
        unlimitedPaidInvoices: Number(b?.unlimited_paid_invoices || 0),
        unlimitedGrossCents: Number(b?.unlimited_gross_cents || 0),
        unlimitedShareCents: Number(b?.unlimited_share_cents || 0),
        paygCryptoGrossCredits: Number(b?.payg_crypto_gross_credits || 0),
        paygCryptoCommissionCredits: Number(b?.payg_crypto_commission_credits || 0),
        barPct,
      };
    });
}

export function statementStatusClass(status) {
  const s = String(status || '').trim().toLowerCase();
  return s === 'paid' || s === 'payable' ? 'pro' : '';
}
