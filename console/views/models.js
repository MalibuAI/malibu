import { getStatus, getRateCard, formatTokenCount } from '../api.js';
import {
  buildPricingCatalog,
  unifiedModelMatchesFilter,
  isConsoleRoutable,
} from '../../src/models-data.mjs';

export const title = 'Models';

export function mount(root, { navigate, esc, toast }) {
  let activeFilter = 'all';
  let searchQuery = '';
  let allItems = [];

  root.innerHTML = `
    <div class="home-top-bar">
      <p class="sub">Unified live pricing across Apple Silicon MLX nodes and Malibu Router / TEE endpoints.</p>
      <div class="home-top-actions">
        <a class="btn ghost" href="/models/">Full Rate Card ↗</a>
        <button class="btn" type="button" data-go="balance">+ Add credits</button>
      </div>
    </div>
    <div class="filter-bar">
      <input type="search" data-search placeholder="Search model name or API ID…" aria-label="Search models" />
      <select data-filter aria-label="Pool filter">
        <option value="all">All models</option>
        <option value="apple_silicon">Apple Silicon MLX (Console + API)</option>
        <option value="router">Malibu Router / TEE (API)</option>
        <option value="uncensored">Uncensored only</option>
        <option value="tee">TEE Attested</option>
      </select>
    </div>
    <div data-content class="empty">Loading live catalog and pricing…</div>`;

  const el = root.querySelector('[data-content]');
  const searchEl = root.querySelector('[data-search]');
  const filterEl = root.querySelector('[data-filter]');

  function draw() {
    const filtered = allItems.filter((it) => unifiedModelMatchesFilter(it, activeFilter, searchQuery, false));
    if (!filtered.length) {
      el.className = 'empty';
      el.innerHTML = `<p>No models match that filter.</p>`;
      return;
    }

    el.className = 'panel';
    el.innerHTML = `
      <div class="hint" style="margin:0 0 10px;">
        Showing <strong>${filtered.length}</strong> models. Interactive <strong>Chat →</strong> routes directly to live Apple Silicon MLX nodes; Malibu Router / TEE models bill via API key or x402 USDC.
      </div>
      <div class="table-scroll">
        <table class="table">
          <thead>
            <tr>
              <th>Model</th>
              <th>Pool / Privacy</th>
              <th>Capacity</th>
              <th>Input / 1M</th>
              <th>Output / 1M</th>
              <th>Cached / 1M</th>
              <th>Context</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            ${filtered.map((item) => {
              const consoleOk = isConsoleRoutable(item);
              const poolLabel = item.source === 'apple_silicon'
                ? 'Apple Silicon MLX'
                : (item.tee ? 'NVIDIA TEE' : 'Malibu Router');
              const capLabel = item.source === 'apple_silicon'
                ? (item.slotsTotal ? `${item.slotsFree ?? 0}/${item.slotsTotal} slots` : (item.status === 'live' ? 'Live' : 'Offline'))
                : (item.status === 'live' ? 'Router Live' : 'Listed');
              const ctxLabel = item.maxContextTokens ? formatTokenCount(item.maxContextTokens) : '—';
              const actionHtml = consoleOk
                ? `<button type="button" class="btn" style="padding:6px 10px;font-size:12px;" data-chat-model="${esc(item.serveId || item.id)}">Chat →</button>`
                : (item.source === 'apple_silicon'
                    ? `<button type="button" class="btn ghost" style="padding:6px 10px;font-size:12px;" data-copy-id="${esc(item.serveId || item.id)}">Copy ID</button>`
                    : `<button type="button" class="btn ghost" style="padding:6px 10px;font-size:12px;" data-sdk-model="${esc(item.serveId || item.id)}">API →</button>`);
              return `<tr>
                <td>
                  <strong>${esc(item.name)}</strong>
                  ${item.kind === 'uncensored' ? '<span class="badge" style="margin-left:6px;">Uncensored</span>' : ''}
                  <span class="req-id">${esc(item.serveId || item.id)}</span>
                </td>
                <td>${esc(poolLabel)}</td>
                <td class="mono-cell">${esc(capLabel)}</td>
                <td class="mono-cell">${esc(item.price?.prompt || '—')}</td>
                <td class="mono-cell">${esc(item.price?.completion || '—')}</td>
                <td class="mono-cell">${esc(item.price?.cached || '—')}</td>
                <td class="mono-cell">${esc(ctxLabel)}</td>
                <td>${actionHtml}</td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>`;
  }

  async function load() {
    try {
      const [routability, routerStats, rateCard, status] = await Promise.all([
        fetch('/v1/stats/routability', { headers: { Accept: 'application/json' } }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch('/v1/stats/router.json', { headers: { Accept: 'application/json' } }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        getRateCard().catch(() => null),
        getStatus().catch(() => null),
      ]);
      const items = buildPricingCatalog({ routability, routerStats, rateCard });
      // Ensure any live /v1/status Mac pool model missing from routability snapshot is marked routable.
      const statusMap = new Map((status?.models || []).map((m) => [String(m.id || '').toLowerCase(), m]));
      for (const item of items) {
        const s = statusMap.get(String(item.serveId || item.id || '').toLowerCase());
        if (s && s.available !== false && item.source === 'apple_silicon') {
          item.status = 'live';
          if (s.slots_free != null) item.slotsFree = s.slots_free;
          if (s.total_slots != null) item.slotsTotal = s.total_slots;
        }
      }
      allItems = items;
      draw();
    } catch (e) {
      el.className = 'empty err';
      el.textContent = e?.message || 'Could not load live models.';
    }
  }

  const onSearch = () => {
    searchQuery = searchEl.value || '';
    draw();
  };
  const onFilter = () => {
    activeFilter = filterEl.value || 'all';
    draw();
  };
  const onClick = (e) => {
    const chatBtn = e.target.closest('[data-chat-model]');
    if (chatBtn) {
      navigate('chat', { model: chatBtn.dataset.chatModel });
      return;
    }
    const sdkBtn = e.target.closest('[data-sdk-model]');
    if (sdkBtn) {
      navigator.clipboard?.writeText(sdkBtn.dataset.sdkModel).catch(() => {});
      toast?.(`Copied ${sdkBtn.dataset.sdkModel} · opening Agent SDK`);
      navigate('agent-docs');
      return;
    }
    const copyBtn = e.target.closest('[data-copy-id]');
    if (copyBtn) {
      navigator.clipboard?.writeText(copyBtn.dataset.copyId).then(
        () => toast?.('Copied model ID'),
        () => toast?.('Could not copy model ID', 'error'),
      );
      return;
    }
    const go = e.target.closest('[data-go]');
    if (go) {
      e.preventDefault();
      navigate(go.dataset.go);
    }
  };

  searchEl.addEventListener('input', onSearch);
  filterEl.addEventListener('change', onFilter);
  root.addEventListener('click', onClick);
  load();

  return () => {
    searchEl.removeEventListener('input', onSearch);
    filterEl.removeEventListener('change', onFilter);
    root.removeEventListener('click', onClick);
  };
}
