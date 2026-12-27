/**
 * Pure filtering, status classification, summary, CSV export, and per-model
 * aggregation helpers for Console Activity (/v1/activity Request Inspector).
 */
import { SUGGESTED_TOPUP_HREF, SUGGESTED_TOPUP_LABEL, SUGGESTED_TOPUP_USD, suggestedTopupBenefitHtml } from '../topup-suggestion.mjs';

function escapeText(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    '\'': '&#39;',
  }[ch]));
}

export function extractHttpStatusCode(row) {
  if (!row || typeof row !== 'object') return 0;
  for (const candidate of [row.http_status, row.status_code]) {
    if (candidate === '' || candidate == null || typeof candidate === 'boolean') continue;
    const n = Number(candidate);
    if (Number.isInteger(n) && n >= 100 && n <= 599) return n;
  }
  const statusStr = String(row.status ?? '').trim();
  const match = statusStr.match(/\b([45]\d{2}|[123]\d{2})\b/);
  return match ? Number(match[1]) : 0;
}

export function classifyActivityStatus(row) {
  const httpCode = extractHttpStatusCode(row);
  const rawStatus = String(row?.status || (httpCode ? `HTTP ${httpCode}` : 'completed')).trim();
  const failureReason = String(row?.failure_reason || '').trim();
  const combined = [
    rawStatus,
    failureReason,
    row?.error,
    row?.error_code,
    row?.error_message,
  ].filter(Boolean).join(' ');

  const is402 = httpCode === 402
    || /\b402\b|payment_required|insufficient_balance|insufficient_funds|out_of_credits/i.test(combined);
  const isError = is402
    || (httpCode >= 400 && httpCode < 600)
    || /\b(err|error|errors|fail|failed|failure|cancel|cancelled|canceled|timeout|timed_out|denied|rejected|rate_limit|rate_limited|unavail|unavailable|invalid)\b|(_err|_error|_fail|_failed|_exceeded)\b/i.test(combined);

  let label = rawStatus || 'completed';
  if (rawStatus.toLowerCase() === 'error' && failureReason) {
    label = failureReason;
  }
  if (is402 && !/402/.test(label)) {
    label = `402 ${label}`;
  } else if (httpCode >= 400 && !String(label).includes(String(httpCode))) {
    label = `${httpCode} ${label}`;
  } else if (httpCode >= 200 && httpCode < 300 && !isError && rawStatus.toLowerCase() === 'ok') {
    label = `${httpCode} ok`;
  }

  return {
    httpCode,
    isError,
    is402,
    label,
  };
}

export function countActivityStatuses(requests) {
  const list = Array.isArray(requests) ? requests : [];
  let errors = 0;
  let balance402 = 0;
  for (const row of list) {
    const info = classifyActivityStatus(row);
    if (info.isError) errors += 1;
    if (info.is402) balance402 += 1;
  }
  return {
    all: list.length,
    errors,
    balance402,
  };
}

export function normalizeActivityRow(row) {
  if (!row || typeof row !== 'object') return null;
  const rawKind = String(row.kind || 'text').trim().toLowerCase();
  const kind = rawKind === 'image' || rawKind === 'video' ? rawKind : 'text';
  return {
    requestId: String(row.request_id || row.id || ''),
    createdAt: row.created_at ?? row.timestamp ?? row.ts ?? row.time ?? '',
    kind,
    model: row.model ? String(row.model) : null,
    keyId: row.key_id ? String(row.key_id) : null,
    keyPrefix: row.key_prefix ? String(row.key_prefix) : null,
    ttftMs: row.ttft_ms != null && Number.isFinite(Number(row.ttft_ms)) ? Number(row.ttft_ms) : null,
    totalLatencyMs: row.total_latency_ms != null && Number.isFinite(Number(row.total_latency_ms)) ? Number(row.total_latency_ms) : null,
    decodeTokPerS: row.decode_tok_per_s != null && Number.isFinite(Number(row.decode_tok_per_s)) ? Number(row.decode_tok_per_s) : null,
    promptTokens: row.prompt_tokens != null && Number.isFinite(Number(row.prompt_tokens)) ? Number(row.prompt_tokens) : null,
    cachedPromptTokens: row.cached_prompt_tokens != null && Number.isFinite(Number(row.cached_prompt_tokens)) ? Number(row.cached_prompt_tokens) : null,
    completionTokens: row.completion_tokens != null && Number.isFinite(Number(row.completion_tokens)) ? Number(row.completion_tokens) : null,
    costUsdMicros: row.cost_usd_micros != null && Number.isFinite(Number(row.cost_usd_micros)) ? Number(row.cost_usd_micros) : null,
    cacheSavingsUsdMicros: row.cache_savings_usd_micros != null && Number.isFinite(Number(row.cache_savings_usd_micros)) ? Number(row.cache_savings_usd_micros) : null,
    status: String(row.status || ''),
    httpStatus: row.http_status != null && Number.isFinite(Number(row.http_status)) ? Number(row.http_status) : null,
    failureReason: row.failure_reason ? String(row.failure_reason) : null,
    billingMode: row.billing_mode ? String(row.billing_mode).trim().toLowerCase() : null,
  };
}

/**
 * Billing label for an activity row: 'PAYG overflow' for an Unlimited Plan
 * request that busy slots or slow-lane pacing moved to PAYG billing
 * (billing_mode "payg_overflow"), else ''.
 */
export function activityBillingModeLabel(row) {
  return String(row?.billing_mode || '').trim().toLowerCase() === 'payg_overflow' ? 'PAYG overflow' : '';
}

export function filterActivityRequests(
  requests,
  {
    statusFilter = 'all',
    kindFilter = 'all',
    keyFilter = 'all',
    modelFilter = 'all',
    query = '',
    displayName = (s) => s,
  } = {},
) {
  const list = Array.isArray(requests) ? requests : [];
  const q = String(query || '').trim().toLowerCase();
  const wantKind = String(kindFilter || 'all').trim().toLowerCase();
  return list.filter((row) => {
    if (!row || typeof row !== 'object') return false;
    const info = classifyActivityStatus(row);
    if (statusFilter === 'ok' && info.isError) return false;
    if (statusFilter === 'errors' && !info.isError) return false;
    if (statusFilter === '402' && !info.is402) return false;

    const rawKind = String(row.kind || 'text').trim().toLowerCase();
    const rowKind = (rawKind === 'image' || rawKind === 'video') ? rawKind : 'text';
    if (wantKind !== 'all' && rowKind !== wantKind) return false;

    if (keyFilter !== 'all' && String(row.key_id || '') !== keyFilter) return false;

    const model = String(row.model || '');
    if (modelFilter !== 'all' && model !== modelFilter) return false;
    if (!q) return true;

    const reqId = String(row.request_id || row.id || '').toLowerCase();
    const keyText = [row.key_prefix, row.key_id].filter(Boolean).join(' ').toLowerCase();
    const statusText = [info.label, row.failure_reason, row.error, row.error_code, row.error_message]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return model.toLowerCase().includes(q)
      || String(displayName(model) || '').toLowerCase().includes(q)
      || reqId.includes(q)
      || keyText.includes(q)
      || rowKind.includes(q)
      || statusText.includes(q);
  });
}

function nonNegativeNum(val) {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function rowExactCostUsd(row, rateCard = null, estimateUsdFn = null) {
  if (!row || typeof row !== 'object') return null;
  if ('cost_usd_micros' in row) {
    if (row.cost_usd_micros == null) return null;
    const micros = Number(row.cost_usd_micros);
    return Number.isFinite(micros) && micros >= 0 ? micros / 1e6 : null;
  }
  return typeof estimateUsdFn === 'function' ? estimateUsdFn(row, rateCard) : null;
}

export function formatLatencyMs(ms) {
  if (ms === '' || ms == null || typeof ms === 'boolean') return '—';
  const n = Number(ms);
  if (!Number.isFinite(n) || n < 0) return '—';
  if (n >= 1000) return `${(n / 1000).toFixed(2)} s`;
  return `${Math.round(n)} ms`;
}

export function formatDecodeSpeed(tokPerS) {
  if (tokPerS === '' || tokPerS == null || typeof tokPerS === 'boolean') return '—';
  const n = Number(tokPerS);
  if (!Number.isFinite(n) || n <= 0) return '—';
  return `${n.toFixed(1)} tok/s`;
}

export function formatCacheSavingsMicros(micros, formatUsdFn = null) {
  if (micros === '' || micros == null || typeof micros === 'boolean') return '';
  const n = Number(micros);
  if (!Number.isFinite(n) || n <= 0) return '';
  const usd = n / 1e6;
  if (typeof formatUsdFn === 'function') return formatUsdFn(usd);
  if (usd >= 1) return `$${usd.toFixed(2)}`;
  if (usd >= 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(6).replace(/0+$/, '').replace(/\.$/, '.00')}`;
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

export function aggregateActivitySummary(rows) {
  const list = Array.isArray(rows) ? rows : [];
  let okCount = 0;
  let errorCount = 0;
  let billedUsd = 0;
  let billedCount = 0;
  let cacheSavingsUsd = 0;
  const ttfts = [];
  const latencies = [];
  const speeds = [];
  const kinds = { text: 0, image: 0, video: 0 };

  for (const row of list) {
    if (!row || typeof row !== 'object') continue;
    const info = classifyActivityStatus(row);
    if (info.isError) errorCount += 1;
    else okCount += 1;

    const k = String(row.kind || 'text').trim().toLowerCase();
    if (k === 'image') kinds.image += 1;
    else if (k === 'video') kinds.video += 1;
    else kinds.text += 1;

    if (row.cost_usd_micros != null && Number.isFinite(Number(row.cost_usd_micros))) {
      const m = Number(row.cost_usd_micros);
      if (m >= 0) {
        billedUsd += m / 1e6;
        billedCount += 1;
      }
    }
    if (row.cache_savings_usd_micros != null && Number.isFinite(Number(row.cache_savings_usd_micros))) {
      const s = Number(row.cache_savings_usd_micros);
      if (s > 0) cacheSavingsUsd += s / 1e6;
    }
    if (row.ttft_ms != null && Number.isFinite(Number(row.ttft_ms)) && Number(row.ttft_ms) >= 0) {
      ttfts.push(Number(row.ttft_ms));
    }
    if (row.total_latency_ms != null && Number.isFinite(Number(row.total_latency_ms)) && Number(row.total_latency_ms) >= 0) {
      latencies.push(Number(row.total_latency_ms));
    }
    if (row.decode_tok_per_s != null && Number.isFinite(Number(row.decode_tok_per_s)) && Number(row.decode_tok_per_s) > 0) {
      speeds.push(Number(row.decode_tok_per_s));
    }
  }

  return {
    totalRequests: list.length,
    okCount,
    errorCount,
    billedUsd,
    billedCount,
    cacheSavingsUsd,
    medianTtftMs: median(ttfts),
    medianLatencyMs: median(latencies),
    medianDecodeTokPerS: median(speeds),
    kinds,
  };
}

const ACTIVITY_ERROR_MESSAGES = {
  activity_rate_limited: 'Activity read limit reached (30 requests per minute). Wait a moment and retry.',
  invalid_cursor: 'Activity pagination cursor expired or no longer matches this window.',
  key_budget_locked: 'This restricted API key can inspect only its own requests.',
  ambiguous_key_id: 'That key prefix matches multiple keys; select a specific key.',
  activity_unavailable: 'Request activity is temporarily unavailable. Retry shortly.',
};

export function extractActivityErrorCode(err) {
  return String(err?.code || err?.body?.error?.code || '').trim().toLowerCase();
}

export function formatActivityError(err) {
  const code = extractActivityErrorCode(err);
  if (code && ACTIVITY_ERROR_MESSAGES[code]) {
    return ACTIVITY_ERROR_MESSAGES[code];
  }
  return String(err?.message || 'Could not load request activity.');
}

function rowTimestampIso(row) {
  const raw = row?.created_at ?? row?.timestamp ?? row?.ts ?? row?.time;
  if (typeof raw === 'number') {
    const ms = raw > 1e12 ? raw : raw * 1000;
    return Number.isFinite(ms) ? new Date(ms).toISOString() : '';
  }
  if (typeof raw === 'string') {
    const t = Date.parse(raw);
    return Number.isFinite(t) ? new Date(t).toISOString() : '';
  }
  return '';
}

function csvCell(val) {
  return `"${String(val ?? '').replace(/"/g, '""')}"`;
}

export function buildActivityCsv(rows, { rateCard = null, estimateUsdFn = null } = {}) {
  const list = Array.isArray(rows) ? rows : [];
  const header = [
    'timestamp',
    'request_id',
    'kind',
    'model',
    'key_id',
    'key_prefix',
    'status',
    'http_status',
    'failure_reason',
    'ttft_ms',
    'total_latency_ms',
    'decode_tok_per_s',
    'prompt_tokens',
    'cached_prompt_tokens',
    'completion_tokens',
    'cost_usd',
    'cache_savings_usd',
    'billing_mode',
  ];
  const lines = [header.join(',')];
  for (const r of list) {
    const cost = rowExactCostUsd(r, rateCard, estimateUsdFn);
    const savingsMicros = r?.cache_savings_usd_micros != null && Number.isFinite(Number(r.cache_savings_usd_micros))
      ? Number(r.cache_savings_usd_micros) / 1e6
      : null;
    const cells = [
      rowTimestampIso(r),
      r?.request_id || r?.id || '',
      r?.kind || 'text',
      r?.model || '',
      r?.key_id || '',
      r?.key_prefix || '',
      r?.status || 'completed',
      r?.http_status ?? '',
      r?.failure_reason || '',
      r?.ttft_ms ?? '',
      r?.total_latency_ms ?? '',
      r?.decode_tok_per_s ?? '',
      r?.prompt_tokens ?? '',
      r?.cached_prompt_tokens ?? '',
      r?.completion_tokens ?? '',
      cost != null ? cost.toFixed(6) : '',
      savingsMicros != null ? savingsMicros.toFixed(6) : '',
      r?.billing_mode || '',
    ].map(csvCell);
    lines.push(cells.join(','));
  }
  return lines.join('\n');
}

export function aggregateActivityByModel(requests, rateCard, estimateUsdFn) {
  const list = Array.isArray(requests) ? requests : [];
  const byModel = new Map();

  for (const row of list) {
    if (!row || typeof row !== 'object') continue;
    const model = String(row.model || 'Unknown model').trim() || 'Unknown model';
    const info = classifyActivityStatus(row);
    const promptTokens = nonNegativeNum(row.prompt_tokens);
    const completionTokens = nonNegativeNum(row.completion_tokens);
    const cachedTokens = nonNegativeNum(row.cached_prompt_tokens);
    const totalTokens = nonNegativeNum(row.total_tokens) || (promptTokens + completionTokens);
    const cost = rowExactCostUsd(row, rateCard, estimateUsdFn);

    let acc = byModel.get(model);
    if (!acc) {
      acc = {
        model,
        requests: 0,
        errorCount: 0,
        balance402Count: 0,
        promptTokens: 0,
        completionTokens: 0,
        cachedTokens: 0,
        totalTokens: 0,
        estSpendUsd: 0,
        hasCost: false,
      };
      byModel.set(model, acc);
    }

    acc.requests += 1;
    if (info.isError) acc.errorCount += 1;
    if (info.is402) acc.balance402Count += 1;
    acc.promptTokens += promptTokens;
    acc.completionTokens += completionTokens;
    acc.cachedTokens += cachedTokens;
    acc.totalTokens += totalTokens;
    if (cost != null && Number.isFinite(cost) && cost >= 0) {
      acc.estSpendUsd += cost;
      acc.hasCost = true;
    }
  }

  return [...byModel.values()].sort((a, b) => (
    (b.estSpendUsd - a.estSpendUsd)
    || (b.totalTokens - a.totalTokens)
    || (b.requests - a.requests)
    || a.model.localeCompare(b.model)
  ));
}

export function renderActivityBreakdownHtml(
  breakdown,
  {
    esc = escapeText,
    displayName = (s) => s,
    formatTokens = (n) => String(n),
    formatUsd = (n) => `$${Number(n || 0).toFixed(4)}`,
  } = {},
) {
  const rows = Array.isArray(breakdown) ? breakdown : [];
  if (!rows.length) return '';

  let totalReqs = 0;
  let totalErrors = 0;
  let totalTokens = 0;
  let totalSpend = 0;
  let anyCost = false;
  for (const r of rows) {
    totalReqs += r.requests;
    totalErrors += r.errorCount;
    totalTokens += r.totalTokens;
    if (r.hasCost) {
      totalSpend += r.estSpendUsd;
      anyCost = true;
    }
  }

  const itemsHtml = rows.map((r) => `
    <div class="activity-model-card" data-activity-model="${esc(r.model)}">
      <div class="activity-model-head">
        <strong class="activity-model-name">${esc(displayName(r.model))}</strong>
        <span class="activity-model-spend">${r.hasCost ? esc(formatUsd(r.estSpendUsd)) : '-'}</span>
      </div>
      <div class="activity-model-meta">
        <span>${r.requests} req</span>
        <span>${esc(formatTokens(r.totalTokens))} tok (${esc(formatTokens(r.promptTokens))} in / ${esc(formatTokens(r.completionTokens))} out)</span>
        ${r.errorCount > 0 ? `<span class="activity-err-pill">${r.errorCount} err</span>` : ''}
      </div>
    </div>`).join('');

  return `
    <section class="panel activity-breakdown" data-activity-breakdown aria-label="Per-model spend and token breakdown">
      <div class="activity-breakdown-head">
        <div class="lbl">Per-model spend &amp; tokens</div>
        <div class="activity-breakdown-totals">
          <span><strong>${totalReqs}</strong> req</span>
          <span><strong>${esc(formatTokens(totalTokens))}</strong> tokens</span>
          <span><strong>${anyCost ? esc(formatUsd(totalSpend)) : '-'}</strong> spend</span>
          ${totalErrors > 0 ? `<span class="activity-err-pill">${totalErrors} failed</span>` : ''}
        </div>
      </div>
      <div class="activity-model-grid">${itemsHtml}</div>
    </section>`;
}

export function renderBalance402CalloutHtml(count402 = 0) {
  const prefix = count402 > 0
    ? `${count402} request${count402 === 1 ? '' : 's'} returned 402 Insufficient Balance.`
    : 'Requests return 402 when your prepaid balance or daily free quota is exhausted.';
  return `
    <div class="activity-402-callout" data-activity-402-callout role="status">
      <div class="activity-402-copy">
        <strong>${escapeText(prefix)}</strong>
        <span>Add $${SUGGESTED_TOPUP_USD} to get ${suggestedTopupBenefitHtml()}</span>
      </div>
      <div class="activity-402-actions">
        <a class="btn sm" href="${SUGGESTED_TOPUP_HREF}">${SUGGESTED_TOPUP_LABEL} →</a>
        <a class="btn ghost sm" href="/plans/">See pricing</a>
      </div>
    </div>`;
}
