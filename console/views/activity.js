import {
  getActivity, getUsage, getRateCard, listApiKeys, listModels, authMode, saveKey, loadKey,
  isInvalidLocalCredential, formatTokenCount, formatMicroUsd, estimateUsageRowUsd,
} from '../api.js';
import { invalidLocalKeyRecovery, clearFailedRecovery } from '../credential-state.mjs';
import { isThisDeviceKey, keysView } from '../budget-alerts.mjs';
import { modelDisplayName } from '../../j/network-routability.mjs';
import {
  activityBillingModeLabel,
  aggregateActivityByModel,
  aggregateActivitySummary,
  buildActivityCsv,
  classifyActivityStatus,
  countActivityStatuses,
  extractActivityErrorCode,
  filterActivityRequests,
  formatActivityError,
  formatCacheSavingsMicros,
  formatDecodeSpeed,
  formatLatencyMs,
  normalizeActivityRow,
  renderActivityBreakdownHtml,
  renderBalance402CalloutHtml,
  rowExactCostUsd,
} from './activity-helpers.mjs';

export const title = 'Activity';

const LEGACY_WINDOW = { '24h': 'today', '7d': '7d', '30d': '30d' };

function reqTimestamp(r) {
  const raw = r?.created_at ?? r?.timestamp ?? r?.ts ?? r?.time;
  if (typeof raw === 'number') return raw > 1e12 ? raw : raw * 1000;
  if (typeof raw === 'string') {
    const t = Date.parse(raw);
    if (Number.isFinite(t)) return t;
  }
  return 0;
}

export function mount(root, { navigate, esc, toast, openSignIn, openAccount, onAuthChanged }) {
  let period = '24h';
  let statusFilter = 'all';
  let kindFilter = 'all';
  let keyFilter = 'all';
  let modelFilter = 'all';
  let query = '';

  let cachedRequests = [];
  let cachedRateCard = null;
  let accountKeys = [];
  let catalogModels = [];
  let keyLocked = false;
  let lockedKeyId = '';
  let legacyFallback = false;
  let windowStart = '';
  let hasMore = false;
  let nextCursor = '';
  let loadingMore = false;
  let expandedReqId = '';
  let disposed = false;
  let loadGeneration = 0;
  let cachedUnfilteredCounts = null;
  let cachedCountsScope = '';

  root.innerHTML = `
    <div class="home-top-bar">
      <div>
        <p class="sub" style="margin-bottom:4px;">Paginated gateway request inspector across fleet, routed/TEE, image, and video jobs.</p>
        <p class="hint" data-window-note style="margin:0;"></p>
      </div>
      <div class="home-top-actions">
        <button class="btn ghost" type="button" data-refresh>Refresh</button>
        <button class="btn ghost" type="button" data-export-csv>Export CSV</button>
        <button class="btn" type="button" data-go="chat">Open Chat →</button>
      </div>
    </div>
    <div class="filter-bar">
      <div class="seg-group" role="group" aria-label="Time window">
        <button class="seg-btn active" type="button" data-period="24h">24h</button>
        <button class="seg-btn" type="button" data-period="7d">7d</button>
        <button class="seg-btn" type="button" data-period="30d">30d</button>
      </div>
      <div class="seg-group" role="group" aria-label="Request status" title="Counts reflect loaded requests in the current scope">
        <button class="seg-btn active" type="button" data-status-filter="all">All <span class="seg-count" data-status-count="all">0</span></button>
        <button class="seg-btn" type="button" data-status-filter="ok">OK <span class="seg-count" data-status-count="ok">0</span></button>
        <button class="seg-btn" type="button" data-status-filter="errors">Errors <span class="seg-count" data-status-count="errors">0</span></button>
        <button class="seg-btn" type="button" data-status-filter="402">402 <span class="seg-count" data-status-count="402">0</span></button>
      </div>
      <div class="seg-group" role="group" aria-label="Request kind">
        <button class="seg-btn active" type="button" data-kind-filter="all">All types</button>
        <button class="seg-btn" type="button" data-kind-filter="text">Text</button>
        <button class="seg-btn" type="button" data-kind-filter="image">Image</button>
        <button class="seg-btn" type="button" data-kind-filter="video">Video</button>
      </div>
      <select data-key-filter aria-label="Filter by API key">
        <option value="all">All keys</option>
      </select>
      <select data-model-filter aria-label="Filter by model">
        <option value="all">All models</option>
      </select>
      <input type="search" data-search placeholder="Filter by model, request ID, key, or error…" aria-label="Search requests" />
    </div>
    <p class="hint" data-key-scope-hint hidden style="margin:0 0 12px;"></p>
    <div data-callout-402></div>
    <div data-activity-summary></div>
    <div data-breakdown></div>
    <div data-content class="empty">Loading…</div>
    <div data-pagination class="activity-pagination" hidden></div>`;

  const el = root.querySelector('[data-content]');
  const summaryEl = root.querySelector('[data-activity-summary]');
  const breakdownEl = root.querySelector('[data-breakdown]');
  const callout402El = root.querySelector('[data-callout-402]');
  const paginationEl = root.querySelector('[data-pagination]');
  const windowNoteEl = root.querySelector('[data-window-note]');
  const keyScopeHintEl = root.querySelector('[data-key-scope-hint]');
  const keySelectEl = root.querySelector('[data-key-filter]');
  const modelSelectEl = root.querySelector('[data-model-filter]');
  const searchEl = root.querySelector('[data-search]');

  function visibleRows() {
    return filterActivityRequests(cachedRequests, {
      statusFilter,
      kindFilter,
      keyFilter: legacyFallback ? keyFilter : 'all',
      modelFilter: legacyFallback ? modelFilter : 'all',
      query,
      displayName: modelDisplayName,
    });
  }

  function countsScopeKey() {
    return `${period}|${keyFilter}|${modelFilter}|${legacyFallback ? 'legacy' : 'live'}`;
  }

  function updateStatusCounts() {
    const scope = countsScopeKey();
    if (legacyFallback || statusFilter === 'all') {
      const counts = countActivityStatuses(cachedRequests);
      cachedUnfilteredCounts = {
        all: counts.all,
        ok: Math.max(0, counts.all - counts.errors),
        errors: counts.errors,
        402: counts.balance402,
      };
      cachedCountsScope = scope;
    }
    const displayCounts = (cachedUnfilteredCounts && cachedCountsScope === scope) ? cachedUnfilteredCounts : null;
    for (const k of ['all', 'ok', 'errors', '402']) {
      const node = root.querySelector(`[data-status-count="${k}"]`);
      if (!node) continue;
      const displayCount = statusFilter === '402' && k === '402' && !legacyFallback
        ? filterActivityRequests(cachedRequests, { statusFilter: '402' }).length
        : (displayCounts ? displayCounts[k] : null);
      if (displayCount != null) {
        node.hidden = false;
        node.textContent = String(displayCount);
      } else {
        node.textContent = '';
        node.hidden = true;
      }
    }
  }

  function renderFilterOptions() {
    if (legacyFallback) {
      keyFilter = 'all';
      keySelectEl.innerHTML = '<option value="all">All keys (legacy mode)</option>';
      keySelectEl.disabled = true;
      keySelectEl.title = 'Per-key filtering requires /v1/activity.';
      keyScopeHintEl.hidden = true;
    } else if (keyLocked && lockedKeyId) {
      const currentKey = accountKeys.find((k) => k.key_id === lockedKeyId);
      const label = currentKey?.key_prefix || lockedKeyId;
      keySelectEl.innerHTML = `<option value="${esc(lockedKeyId)}" selected>${esc(label)} (this key only)</option>`;
      keySelectEl.disabled = true;
      keySelectEl.title = 'This key has safety controls and can inspect only its own requests.';
      keyFilter = lockedKeyId;
      keyScopeHintEl.hidden = false;
      keyScopeHintEl.textContent = 'Scoped view: this restricted key can inspect only its own requests. Sign in with Google, GitHub or a wallet to inspect all keys.';
    } else {
      keySelectEl.disabled = false;
      keySelectEl.title = '';
      keyScopeHintEl.hidden = true;
      const seenKeys = new Map();
      for (const k of accountKeys) {
        if (k?.key_id) seenKeys.set(k.key_id, k.key_prefix || k.key_id);
      }
      for (const r of cachedRequests) {
        if (r?.key_id && !seenKeys.has(r.key_id)) {
          seenKeys.set(r.key_id, r.key_prefix || r.key_id);
        }
      }
      const keyOpts = [...seenKeys.entries()].map(([id, prefix]) => (
        `<option value="${esc(id)}" ${keyFilter === id ? 'selected' : ''}>${esc(prefix)}</option>`
      ));
      keySelectEl.innerHTML = `<option value="all">All keys</option>${keyOpts.join('')}`;
    }

    const modelIds = new Set(catalogModels);
    for (const r of cachedRequests) {
      if (r?.model) modelIds.add(r.model);
    }
    if (modelFilter !== 'all') modelIds.add(modelFilter);
    const sortedModels = [...modelIds].sort((a, b) => modelDisplayName(a).localeCompare(modelDisplayName(b)) || a.localeCompare(b));
    modelSelectEl.innerHTML = '<option value="all">All models</option>'
      + sortedModels.map((m) => `<option value="${esc(m)}" ${modelFilter === m ? 'selected' : ''}>${esc(modelDisplayName(m))}</option>`).join('');
  }

  function renderSummaryStrip(rows) {
    if (!rows.length) {
      summaryEl.innerHTML = '';
      return;
    }
    const s = aggregateActivitySummary(rows);
    const savingsText = s.cacheSavingsUsd > 0 ? `${formatMicroUsd(s.cacheSavingsUsd)} cache saved` : 'Metadata view only';
    const billedText = s.billedCount > 0 ? formatMicroUsd(s.billedUsd) : (legacyFallback ? 'Est. below' : '—');
    const errorSub = s.errorCount > 0 ? `${s.okCount} ok · ${s.errorCount} failed` : `${s.okCount} succeeded`;
    const loadedScopeHint = hasMore ? ' (loaded)' : '';
    summaryEl.innerHTML = `
      <div class="activity-kpi-grid" aria-label="Loaded request metrics">
        <div class="activity-kpi-card">
          <div class="lbl">Requests shown${esc(loadedScopeHint)}</div>
          <div class="val">${esc(String(s.totalRequests))}</div>
          <div class="hint">${esc(errorSub)}</div>
        </div>
        <div class="activity-kpi-card">
          <div class="lbl">Billed spend</div>
          <div class="val">${esc(billedText)}</div>
          <div class="hint">${esc(savingsText)}</div>
        </div>
        <div class="activity-kpi-card">
          <div class="lbl">Median TTFT</div>
          <div class="val">${esc(formatLatencyMs(s.medianTtftMs))}</div>
          <div class="hint">Total median ${esc(formatLatencyMs(s.medianLatencyMs))}</div>
        </div>
        <div class="activity-kpi-card">
          <div class="lbl">Median speed</div>
          <div class="val">${esc(formatDecodeSpeed(s.medianDecodeTokPerS))}</div>
          <div class="hint">${s.kinds.text} text · ${s.kinds.image} image · ${s.kinds.video} video</div>
        </div>
      </div>`;
  }

  function renderInspectorDetailHtml(rawRow) {
    const n = normalizeActivityRow(rawRow);
    const statusInfo = classifyActivityStatus(rawRow);
    const ts = reqTimestamp(rawRow);
    const utcStr = ts ? new Date(ts).toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC') : '—';
    const promptTok = n.promptTokens ?? 0;
    const cachedTok = n.cachedPromptTokens ?? 0;
    const cacheHitPct = promptTok > 0 && cachedTok > 0 ? `${((cachedTok / promptTok) * 100).toFixed(0)}% hit` : '0%';
    const exactUsd = rowExactCostUsd(rawRow, cachedRateCard, estimateUsageRowUsd);
    const savingsText = formatCacheSavingsMicros(n.cacheSavingsUsdMicros, formatMicroUsd);
    const httpLabel = n.httpStatus != null ? String(n.httpStatus) : '— (routed/media lane)';

    return `
      <tr class="inspector-detail-row" data-inspector-detail="${esc(n.requestId)}">
        <td colspan="7">
          <div class="inspector-detail-box">
            <div class="inspector-detail-head">
              <div>
                <span class="lbl">Request ID</span>
                <code class="inspector-req-code">${esc(n.requestId || '—')}</code>
              </div>
              <button class="btn ghost sm" type="button" data-copy-req="${esc(n.requestId)}">Copy ID</button>
            </div>
            <div class="inspector-meta-grid">
              <div><span class="lbl">Timestamp (UTC)</span><span>${esc(utcStr)}</span></div>
              <div><span class="lbl">Lane Kind</span><span>${esc(n.kind)}</span></div>
              <div><span class="lbl">Model</span><span>${esc(n.model || 'Unknown model')}</span></div>
              <div><span class="lbl">API Key</span><span>${esc(n.keyPrefix || n.keyId || 'Allowance / Plan')}</span></div>
              ${activityBillingModeLabel(rawRow) ? `<div><span class="lbl">Billing</span><span>${esc(activityBillingModeLabel(rawRow))} (credit balance, PAYG rates)</span></div>` : ''}
              <div><span class="lbl">TTFT</span><span>${esc(formatLatencyMs(n.ttftMs))}</span></div>
              <div><span class="lbl">Total Latency</span><span>${esc(formatLatencyMs(n.totalLatencyMs))}</span></div>
              <div><span class="lbl">Decode Speed</span><span>${esc(formatDecodeSpeed(n.decodeTokPerS))}</span></div>
              <div><span class="lbl">Tokens (In / Cached / Out)</span><span>${n.promptTokens != null ? formatTokenCount(n.promptTokens) : '—'} / ${n.cachedPromptTokens != null ? `${formatTokenCount(n.cachedPromptTokens)} (${cacheHitPct})` : '—'} / ${n.completionTokens != null ? formatTokenCount(n.completionTokens) : '—'}</span></div>
              <div><span class="lbl">Prepaid Charge</span><span>${exactUsd != null ? esc(formatMicroUsd(exactUsd)) : '— (not prepaid-billed / pending)'}${savingsText ? ` · saved ${esc(savingsText)}` : ''}</span></div>
              <div><span class="lbl">HTTP Status</span><span>${esc(httpLabel)}</span></div>
              <div><span class="lbl">Status</span><span>${esc(statusInfo.label)}</span></div>
              <div><span class="lbl">Failure Reason</span><span>${esc(n.failureReason || '—')}</span></div>
            </div>
            <p class="hint" style="margin:10px 0 0;">Metadata view only. This log shows request timings, token counts, and charges, without prompts or completions.</p>
          </div>
        </td>
      </tr>`;
  }

  function renderPagination() {
    if (legacyFallback || (!hasMore && !loadingMore)) {
      paginationEl.hidden = true;
      paginationEl.innerHTML = '';
      return;
    }
    paginationEl.hidden = false;
    paginationEl.innerHTML = `
      <span class="hint">Showing ${cachedRequests.length} request${cachedRequests.length === 1 ? '' : 's'}</span>
      <button class="btn ghost" type="button" data-load-more ${loadingMore ? 'disabled' : ''}>
        ${loadingMore ? 'Loading more…' : 'Load more'}
      </button>`;
  }

  function drawTable() {
    updateStatusCounts();
    const parsedWindowStart = windowStart ? Date.parse(windowStart) : NaN;
    if (Number.isFinite(parsedWindowStart) && !legacyFallback) {
      const startIso = new Date(parsedWindowStart).toISOString().slice(0, 10);
      windowNoteEl.textContent = `Window starts ${startIso} UTC (14-day retention max). Click any row to inspect metadata.`;
    } else if (legacyFallback) {
      windowNoteEl.textContent = 'Legacy /v1/usage preview (gateway upgrade required for cursor pagination).';
    } else {
      windowNoteEl.textContent = '';
    }

    const rows = visibleRows();
    const visible402Count = rows.filter((r) => classifyActivityStatus(r).is402).length;
    callout402El.innerHTML = (statusFilter === '402' || visible402Count > 0)
      ? renderBalance402CalloutHtml(visible402Count)
      : '';

    renderSummaryStrip(rows);
    const breakdown = aggregateActivityByModel(rows, cachedRateCard, estimateUsageRowUsd);
    breakdownEl.innerHTML = renderActivityBreakdownHtml(breakdown, {
      esc,
      displayName: modelDisplayName,
      formatTokens: formatTokenCount,
      formatUsd: formatMicroUsd,
    });

    if (!rows.length) {
      el.className = 'empty';
      const emptyMsg = statusFilter === '402'
        ? (hasMore
          ? `No 402 Balance errors in the loaded ${cachedRequests.length} error requests. Load more to check earlier errors.`
          : 'No 402 Balance errors in this window.')
        : (statusFilter === 'errors'
          ? (hasMore
            ? `No error requests matched filters in the loaded ${cachedRequests.length} requests. Load more to check earlier entries.`
            : 'No error requests in this window.')
          : 'No matching requests in this window.');
      el.innerHTML = `<p>${esc(emptyMsg)}</p><p class="hint">Gateway activity updates automatically across Chat and API requests once settled.</p>`;
      renderPagination();
      return;
    }

    el.className = 'panel';
    el.innerHTML = `
      <div class="table-scroll">
        <table class="table activity-table">
          <thead>
            <tr>
              <th>Model / Request ID</th>
              <th>Key</th>
              <th>Time</th>
              <th>Latency / Speed</th>
              <th>Tokens</th>
              <th>Cost</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((r) => {
              const n = normalizeActivityRow(r);
              const ts = reqTimestamp(r);
              const timeStr = ts ? new Date(ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '-';
              const reqId = n.requestId;
              const isOpen = Boolean(reqId && expandedReqId === reqId);
              const cost = rowExactCostUsd(r, cachedRateCard, estimateUsageRowUsd);
              const savings = formatCacheSavingsMicros(n.cacheSavingsUsdMicros, formatMicroUsd);
              const statusInfo = classifyActivityStatus(r);
              const badgeCls = statusInfo.isError ? 'badge err' : 'badge pro';
              const ttftStr = n.ttftMs != null ? `${formatLatencyMs(n.ttftMs)} TTFT` : '';
              const totalStr = formatLatencyMs(n.totalLatencyMs);
              const speedStr = n.decodeTokPerS != null ? formatDecodeSpeed(n.decodeTokPerS) : '';
              const latencyPrimary = ttftStr || totalStr;
              const latencySecondary = [ttftStr ? totalStr : '', speedStr].filter(Boolean).join(' · ');

              const tokensPrimary = (n.promptTokens != null || n.completionTokens != null)
                ? `${formatTokenCount(n.promptTokens ?? 0)} / ${formatTokenCount(n.completionTokens ?? 0)}`
                : '—';
              const tokensSecondary = n.cachedPromptTokens > 0
                ? `${formatTokenCount(n.cachedPromptTokens)} cached`
                : '';

              return `<tr class="inspector-row ${isOpen ? 'is-open' : ''}" data-inspector-row="${esc(reqId)}" tabindex="0" aria-expanded="${isOpen ? 'true' : 'false'}">
                <td>
                  <div class="activity-cell-main">
                    <strong>${esc(modelDisplayName(n.model || 'Unknown model'))}</strong>
                    ${n.kind !== 'text' ? `<span class="badge kind">${esc(n.kind)}</span>` : ''}
                    ${activityBillingModeLabel(r) ? `<span class="badge overflow" title="Unlimited Plan slots were busy or slow-lane paced, so this request was billed to your credit balance at PAYG rates.">${esc(activityBillingModeLabel(r))}</span>` : ''}
                  </div>
                  ${reqId ? `<span class="req-id">${esc(reqId)}</span>` : ''}
                </td>
                <td class="mono-cell">${esc(n.keyPrefix || '—')}</td>
                <td class="mono-cell">${esc(timeStr)}</td>
                <td class="mono-cell">
                  <div>${esc(latencyPrimary)}</div>
                  ${latencySecondary ? `<div class="cell-sub">${esc(latencySecondary)}</div>` : ''}
                </td>
                <td class="mono-cell">
                  <div>${esc(tokensPrimary)}</div>
                  ${tokensSecondary ? `<div class="cell-sub">${esc(tokensSecondary)}</div>` : ''}
                </td>
                <td class="mono-cell">
                  <div>${cost != null ? esc(formatMicroUsd(cost)) : '<span class="cell-sub">—</span>'}</div>
                  ${savings ? `<div class="cell-sub is-savings">-${esc(savings)} cache</div>` : ''}
                </td>
                <td><span class="${badgeCls}">${esc(statusInfo.label)}</span></td>
              </tr>${isOpen ? renderInspectorDetailHtml(r) : ''}`;
            }).join('')}
          </tbody>
        </table>
      </div>`;
    renderPagination();
  }

  function serverStatusParam() {
    if (statusFilter === 'ok') return 'ok';
    if (statusFilter === 'errors' || statusFilter === '402') return 'error';
    return 'all';
  }

  async function load({ append = false } = {}) {
    if (authMode() !== 'key') {
      breakdownEl.innerHTML = '';
      summaryEl.innerHTML = '';
      callout402El.innerHTML = '';
      paginationEl.hidden = true;
      windowNoteEl.textContent = '';
      keyScopeHintEl.hidden = true;
      el.className = 'empty';
      el.innerHTML = `
        <p>Sign in with GitHub, Phantom/EVM wallet, or save an API key to inspect account request logs.</p>
        <button class="btn" type="button" data-signin>Sign in</button>`;
      return;
    }

    const gen = append ? loadGeneration : ++loadGeneration;
    if (!append) {
      hasMore = false;
      nextCursor = '';
      loadingMore = false;
      el.className = 'empty';
      el.textContent = 'Loading…';
    } else {
      loadingMore = true;
      renderPagination();
    }

    try {
      let activityResp = null;
      let keysResp = null;
      let modelsResp = null;
      let rateCardResp = cachedRateCard;

      const reqKeyId = keyFilter !== 'all' ? keyFilter : '';
      const reqModel = modelFilter !== 'all' ? modelFilter : '';

      if (append) {
        activityResp = await getActivity({
          window: period,
          status: serverStatusParam(),
          model: reqModel,
          keyId: reqKeyId,
          limit: 25,
          cursor: nextCursor,
        });
      } else {
        const [actRes, rcRes, keysRes, modsRes] = await Promise.allSettled([
          getActivity({
            window: period,
            status: serverStatusParam(),
            model: reqModel,
            keyId: reqKeyId,
            limit: 25,
          }),
          cachedRateCard ? Promise.resolve(cachedRateCard) : getRateCard(),
          listApiKeys(),
          listModels(),
        ]);

        if (disposed || gen !== loadGeneration) return;

        if (rcRes.status === 'fulfilled') rateCardResp = rcRes.value;
        if (keysRes.status === 'fulfilled') {
          keysResp = keysRes.value;
          const kv = keysView(keysResp);
          accountKeys = kv.keys;
          keyLocked = kv.locked;
          const localKey = loadKey();
          lockedKeyId = accountKeys.find((k) => isThisDeviceKey(k, localKey))?.key_id || '';
        }
        if (modsRes.status === 'fulfilled') {
          modelsResp = modsRes.value;
          catalogModels = Array.isArray(modelsResp?.data)
            ? modelsResp.data.map((m) => String(m?.id || '').trim()).filter((id) => id && !id.startsWith('pool/'))
            : [];
        }

        if (actRes.status === 'fulfilled') {
          legacyFallback = false;
          activityResp = actRes.value;
        } else if (actRes.reason?.status === 404) {
          legacyFallback = true;
          const usage = await getUsage(LEGACY_WINDOW[period] || 'today');
          if (disposed || gen !== loadGeneration) return;
          cachedRequests = Array.isArray(usage?.recent_requests) ? usage.recent_requests : [];
          cachedRateCard = rateCardResp;
          windowStart = '';
          hasMore = false;
          nextCursor = '';
          renderFilterOptions();
          drawTable();
          return;
        } else {
          throw actRes.reason;
        }
      }

      if (disposed || gen !== loadGeneration) return;

      cachedRateCard = rateCardResp;
      windowStart = activityResp?.window_start || '';
      const incoming = Array.isArray(activityResp?.data) ? activityResp.data : [];
      if (append) {
        const seenIds = new Set(cachedRequests.map((r) => r?.request_id || r?.id).filter(Boolean));
        for (const r of incoming) {
          const rid = r?.request_id || r?.id;
          if (!rid || !seenIds.has(rid)) {
            if (rid) seenIds.add(rid);
            cachedRequests.push(r);
          }
        }
      } else {
        cachedRequests = incoming;
      }
      hasMore = Boolean(activityResp?.has_more && activityResp?.next_cursor);
      nextCursor = activityResp?.next_cursor || '';
      loadingMore = false;
      renderFilterOptions();
      drawTable();
    } catch (e) {
      if (disposed || gen !== loadGeneration) return;
      loadingMore = false;
      if (isInvalidLocalCredential(e?.status, e?.body)) {
        hasMore = false;
        nextCursor = '';
        paginationEl.hidden = true;
        if (saveKey('')) {
          onAuthChanged?.();
          load();
          return;
        }
        el.className = 'empty err';
        el.textContent = invalidLocalKeyRecovery.title + ' ' + clearFailedRecovery.hint;
        return;
      }
      const msg = formatActivityError(e);
      if (extractActivityErrorCode(e) === 'invalid_cursor') {
        hasMore = false;
        nextCursor = '';
        paginationEl.hidden = false;
        paginationEl.innerHTML = `<span class="err">${esc(msg)}</span> <button class="btn ghost sm" type="button" data-refresh>Reload from latest</button>`;
        return;
      }
      summaryEl.innerHTML = '';
      breakdownEl.innerHTML = '';
      paginationEl.hidden = true;
      el.className = 'empty err';
      el.textContent = msg;
    }
  }

  function exportCsv() {
    const rows = visibleRows();
    if (!rows.length) return;
    const csv = buildActivityCsv(rows, { rateCard: cachedRateCard, estimateUsdFn: estimateUsageRowUsd });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `malibu-activity-${period}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  const onClick = async (e) => {
    const pBtn = e.target.closest('[data-period]');
    if (pBtn) {
      period = pBtn.dataset.period || '24h';
      root.querySelectorAll('[data-period]').forEach((b) => b.classList.toggle('active', b.dataset.period === period));
      load();
      return;
    }
    const sBtn = e.target.closest('[data-status-filter]');
    if (sBtn) {
      statusFilter = sBtn.dataset.statusFilter || 'all';
      root.querySelectorAll('[data-status-filter]').forEach((b) => b.classList.toggle('active', b.dataset.statusFilter === statusFilter));
      if (legacyFallback) drawTable();
      else load();
      return;
    }
    const kBtn = e.target.closest('[data-kind-filter]');
    if (kBtn) {
      kindFilter = kBtn.dataset.kindFilter || 'all';
      root.querySelectorAll('[data-kind-filter]').forEach((b) => b.classList.toggle('active', b.dataset.kindFilter === kindFilter));
      drawTable();
      return;
    }
    if (e.target.closest('[data-refresh]')) {
      load();
      return;
    }
    if (e.target.closest('[data-load-more]')) {
      if (!loadingMore && hasMore && nextCursor) load({ append: true });
      return;
    }
    if (e.target.closest('[data-export-csv]')) {
      exportCsv();
      return;
    }
    const copyBtn = e.target.closest('[data-copy-req]');
    if (copyBtn) {
      const reqId = copyBtn.dataset.copyReq || '';
      if (!reqId) return;
      try {
        if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
        await navigator.clipboard.writeText(reqId);
        toast?.('Request ID copied.');
      } catch {
        toast?.('Could not copy request ID.', 'error');
      }
      return;
    }
    const rowEl = e.target.closest('[data-inspector-row]');
    if (rowEl && !e.target.closest('button, a')) {
      const reqId = rowEl.dataset.inspectorRow || '';
      expandedReqId = expandedReqId === reqId ? '' : reqId;
      drawTable();
      return;
    }
    if (e.target.closest('[data-signin]')) {
      (openSignIn || openAccount)?.();
      return;
    }
    const go = e.target.closest('[data-go]');
    if (go) {
      e.preventDefault();
      navigate(go.dataset.go);
    }
  };

  const onKeyDown = (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const rowEl = e.target.closest('[data-inspector-row]');
    if (!rowEl || e.target !== rowEl) return;
    e.preventDefault();
    const reqId = rowEl.dataset.inspectorRow || '';
    expandedReqId = expandedReqId === reqId ? '' : reqId;
    drawTable();
  };

  const onKeyChange = () => {
    keyFilter = keySelectEl.value || 'all';
    if (legacyFallback) drawTable();
    else load();
  };
  const onModelChange = () => {
    modelFilter = modelSelectEl.value || 'all';
    if (legacyFallback) drawTable();
    else load();
  };
  const onSearch = () => {
    query = searchEl.value || '';
    drawTable();
  };

  root.addEventListener('click', onClick);
  root.addEventListener('keydown', onKeyDown);
  keySelectEl.addEventListener('change', onKeyChange);
  modelSelectEl.addEventListener('change', onModelChange);
  searchEl.addEventListener('input', onSearch);
  load();

  return () => {
    disposed = true;
    root.removeEventListener('click', onClick);
    root.removeEventListener('keydown', onKeyDown);
    keySelectEl.removeEventListener('change', onKeyChange);
    modelSelectEl.removeEventListener('change', onModelChange);
    searchEl.removeEventListener('input', onSearch);
  };
}
