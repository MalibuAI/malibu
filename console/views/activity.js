import {
  getUsage, getRateCard, authMode, saveKey, isInvalidLocalCredential,
  formatTokenCount, formatMicroUsd, estimateUsageRowUsd,
} from '../api.js';
import { invalidLocalKeyRecovery, clearFailedRecovery } from '../credential-state.mjs';
import { modelDisplayName } from '../../j/network-routability.mjs';

export const title = 'Activity';

function reqTimestamp(r) {
  const raw = r?.created_at ?? r?.timestamp ?? r?.ts ?? r?.time;
  if (typeof raw === 'number') return raw > 1e12 ? raw : raw * 1000;
  if (typeof raw === 'string') {
    const t = Date.parse(raw);
    if (Number.isFinite(t)) return t;
  }
  return 0;
}

export function mount(root, { navigate, esc, openSignIn, openAccount, onAuthChanged }) {
  let period = 'today';
  let modelFilter = 'all';
  let query = '';
  let cachedRequests = [];
  let cachedRateCard = null;

  root.innerHTML = `
    <div class="home-top-bar">
      <p class="sub">Server gateway request log across Chat, Agent, and API calls (up to 20 recent requests, 14-day retention).</p>
      <div class="home-top-actions">
        <button class="btn ghost" type="button" data-export-csv>Export CSV</button>
        <button class="btn" type="button" data-go="chat">Open Chat →</button>
      </div>
    </div>
    <div class="filter-bar">
      <div class="seg-group" role="group" aria-label="Time window">
        <button class="seg-btn active" type="button" data-period="today">Today</button>
        <button class="seg-btn" type="button" data-period="7d">7d</button>
        <button class="seg-btn" type="button" data-period="30d">30d</button>
      </div>
      <select data-model-filter aria-label="Filter by model">
        <option value="all">All models</option>
      </select>
      <input type="search" data-search placeholder="Filter by model or request ID…" aria-label="Search requests" />
    </div>
    <div data-content class="empty">Loading…</div>`;

  const el = root.querySelector('[data-content]');
  const modelSelectEl = root.querySelector('[data-model-filter]');
  const searchEl = root.querySelector('[data-search]');

  function visibleRows() {
    const q = query.trim().toLowerCase();
    return cachedRequests.filter((r) => {
      const model = String(r.model || '');
      if (modelFilter !== 'all' && model !== modelFilter) return false;
      if (!q) return true;
      const reqId = String(r.request_id || r.id || '').toLowerCase();
      return model.toLowerCase().includes(q)
        || modelDisplayName(model).toLowerCase().includes(q)
        || reqId.includes(q);
    });
  }

  function drawTable() {
    const rows = visibleRows();
    if (!rows.length) {
      el.className = 'empty';
      el.innerHTML = `<p>No matching requests in this window.</p><p class="hint">Gateway activity updates automatically across Chat and API requests.</p>`;
      return;
    }
    el.className = 'panel';
    el.innerHTML = `
      <div class="table-scroll">
        <table class="table">
          <thead>
            <tr>
              <th>Model / Request ID</th>
              <th>Time</th>
              <th>Prompt</th>
              <th>Completion</th>
              <th>Cached</th>
              <th>Est. Cost</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((r) => {
              const ts = reqTimestamp(r);
              const timeStr = ts ? new Date(ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '—';
              const reqId = r.request_id || r.id || '';
              const pTok = Number(r.prompt_tokens) || 0;
              const cTok = Number(r.completion_tokens) || 0;
              const cached = Number(r.cached_prompt_tokens) || 0;
              const cost = estimateUsageRowUsd(r, cachedRateCard);
              const status = String(r.status || 'completed');
              const ok = !/err|fail|cancel/i.test(status);
              return `<tr>
                <td>
                  <strong>${esc(modelDisplayName(r.model || 'Unknown model'))}</strong>
                  ${reqId ? `<span class="req-id">${esc(reqId)}</span>` : ''}
                </td>
                <td class="mono-cell">${esc(timeStr)}</td>
                <td class="mono-cell">${formatTokenCount(pTok)}</td>
                <td class="mono-cell">${formatTokenCount(cTok)}</td>
                <td class="mono-cell">${formatTokenCount(cached)}</td>
                <td class="mono-cell">${cost != null ? esc(formatMicroUsd(cost)) : '—'}</td>
                <td><span class="badge ${ok ? 'pro' : ''}">${esc(status)}</span></td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>`;
  }

  async function load() {
    if (authMode() !== 'key') {
      el.className = 'empty';
      el.innerHTML = `
        <p>Sign in with GitHub, Phantom/EVM wallet, or save an API key to inspect account request logs.</p>
        <button class="btn" type="button" data-signin>Sign in</button>`;
      return;
    }
    try {
      const [usage, rateCard] = await Promise.all([
        getUsage(period),
        getRateCard().catch(() => null),
      ]);
      cachedRequests = Array.isArray(usage?.recent_requests) ? usage.recent_requests : [];
      cachedRateCard = rateCard;
      const uniqueModels = [...new Set(cachedRequests.map((r) => r.model).filter(Boolean))];
      modelSelectEl.innerHTML = '<option value="all">All models</option>'
        + uniqueModels.map((m) => `<option value="${esc(m)}" ${modelFilter === m ? 'selected' : ''}>${esc(modelDisplayName(m))}</option>`).join('');
      drawTable();
    } catch (e) {
      if (isInvalidLocalCredential(e?.status, e?.body)) {
        if (saveKey('')) {
          onAuthChanged?.();
          load();
          return;
        }
        el.className = 'empty err';
        el.textContent = invalidLocalKeyRecovery.title + ' ' + clearFailedRecovery.hint;
        return;
      }
      el.className = 'empty err';
      el.textContent = e?.message || 'Could not load activity.';
    }
  }

  function exportCsv() {
    const rows = visibleRows();
    if (!rows.length) return;
    const header = ['timestamp', 'model', 'request_id', 'prompt_tokens', 'completion_tokens', 'cached_prompt_tokens', 'est_cost_usd', 'status'];
    const lines = [header.join(',')];
    for (const r of rows) {
      const ts = reqTimestamp(r);
      const cost = estimateUsageRowUsd(r, cachedRateCard);
      const cells = [
        ts ? new Date(ts).toISOString() : '',
        r.model || '',
        r.request_id || r.id || '',
        Number(r.prompt_tokens) || 0,
        Number(r.completion_tokens) || 0,
        Number(r.cached_prompt_tokens) || 0,
        cost != null ? cost.toFixed(6) : '',
        r.status || 'completed',
      ].map((v) => `"${String(v).replace(/"/g, '""')}"`);
      lines.push(cells.join(','));
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `malibu-activity-${period}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  const onClick = (e) => {
    const pBtn = e.target.closest('[data-period]');
    if (pBtn) {
      period = pBtn.dataset.period;
      root.querySelectorAll('[data-period]').forEach((b) => b.classList.toggle('active', b.dataset.period === period));
      load();
      return;
    }
    if (e.target.closest('[data-export-csv]')) {
      exportCsv();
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
  const onModelChange = () => { modelFilter = modelSelectEl.value; drawTable(); };
  const onSearch = () => { query = searchEl.value || ''; drawTable(); };

  root.addEventListener('click', onClick);
  modelSelectEl.addEventListener('change', onModelChange);
  searchEl.addEventListener('input', onSearch);
  load();

  return () => {
    root.removeEventListener('click', onClick);
    modelSelectEl.removeEventListener('change', onModelChange);
    searchEl.removeEventListener('input', onSearch);
  };
}
