/**
 * Pure filtering, status classification, and per-model spend aggregation
 * helpers for Console Activity (console/views/activity.js).
 */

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
  const combined = [
    rawStatus,
    row?.error,
    row?.error_code,
    row?.error_message,
  ].filter(Boolean).join(' ');

  const is402 = httpCode === 402
    || /\b402\b|payment_required|insufficient_balance|insufficient_funds|out_of_credits/i.test(combined);
  const isError = is402
    || (httpCode >= 400 && httpCode < 600)
    || /\b(err|error|errors|fail|failed|failure|cancel|cancelled|canceled|timeout|timed_out|denied|rejected|rate_limit|rate_limited|unavail|unavailable|invalid)\b|(_err|_error|_fail|_failed)\b/i.test(combined);

  let label = rawStatus || 'completed';
  if (is402 && !/402/.test(label)) {
    label = `402 ${label}`;
  } else if (httpCode >= 400 && !String(label).includes(String(httpCode))) {
    label = `${httpCode} ${label}`;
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

export function filterActivityRequests(
  requests,
  {
    statusFilter = 'all',
    modelFilter = 'all',
    query = '',
    displayName = (s) => s,
  } = {},
) {
  const list = Array.isArray(requests) ? requests : [];
  const q = String(query || '').trim().toLowerCase();
  return list.filter((row) => {
    if (!row || typeof row !== 'object') return false;
    const info = classifyActivityStatus(row);
    if (statusFilter === 'errors' && !info.isError) return false;
    if (statusFilter === '402' && !info.is402) return false;

    const model = String(row.model || '');
    if (modelFilter !== 'all' && model !== modelFilter) return false;
    if (!q) return true;

    const reqId = String(row.request_id || row.id || '').toLowerCase();
    const statusText = [info.label, row.error, row.error_code, row.error_message].filter(Boolean).join(' ').toLowerCase();
    return model.toLowerCase().includes(q)
      || String(displayName(model) || '').toLowerCase().includes(q)
      || reqId.includes(q)
      || statusText.includes(q);
  });
}

function nonNegativeNum(val) {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : 0;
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
    const cost = typeof estimateUsdFn === 'function' ? estimateUsdFn(row, rateCard) : null;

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
          <span><strong>${anyCost ? esc(formatUsd(totalSpend)) : '-'}</strong> est. spend</span>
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
        <span>Activate Starter Plan ($9), Builder Plan ($19), Pro Plan, or Max Plan and keep 100% as non-expiring universal credits.</span>
      </div>
      <div class="activity-402-actions">
        <a class="btn sm" href="/console/balance/?plan=builder">Activate Builder Plan ($19) →</a>
        <a class="btn ghost sm" href="/plans/">Compare plans</a>
      </div>
    </div>`;
}
