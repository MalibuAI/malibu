import { authMode, ensureDemoToken, getStatus, getRateCard, listModels, formatTokenCount } from '../api.js';
import {
  buildPricingCatalog,
  canonicalCatalogId,
  modelFamilyBadge,
  modelPageHref,
  unifiedModelMatchesFilter,
} from '../../src/models-data.mjs';

export const title = 'Models';

export function mount(root, { navigate, esc, toast }) {
  let activeFilter = 'all';
  let searchQuery = '';
  let allItems = [];
  const visionIds = new Set();

  function isVisionModel(item) {
    const id = String(item?.id || '').toLowerCase();
    const serveId = String(item?.serveId || '').toLowerCase();
    if (visionIds.has(id) || (serveId && visionIds.has(serveId))) return true;
    if (item?.vision === true) return true;
    if (Array.isArray(item?.capabilities)) return item.capabilities.includes('vision');
    return item?.capabilities?.vision === true;
  }

  root.innerHTML = `
    <div class="home-top-bar">
      <p class="sub">Unified pay-as-you-go token pricing across Apple Silicon MLX nodes and Malibu Router / TEE endpoints. Hover any ID to copy or click a row for specs &amp; snippets.</p>
      <div class="home-top-actions">
        <a class="btn ghost" href="/models/">Full Catalog ↗</a>
        <button class="btn" type="button" data-go="balance">+ Add credits</button>
      </div>
    </div>
    <div class="filter-bar">
      <input type="search" data-search placeholder="Search model name or API ID…" aria-label="Search models" />
      <select data-filter aria-label="Pool filter">
        <option value="all">All models</option>
        <option value="apple_silicon">Apple Silicon MLX (Console + API)</option>
        <option value="router">Malibu Router / TEE (API)</option>
        <option value="vision">Vision</option>
        <option value="uncensored">Uncensored only</option>
        <option value="tee">TEE Attested</option>
      </select>
    </div>
    <div data-content class="empty">Loading live catalog and pricing…</div>`;

  const el = root.querySelector('[data-content]');
  const searchEl = root.querySelector('[data-search]');
  const filterEl = root.querySelector('[data-filter]');

  function fmtPrice(cur, orig, extra = '') {
    if (!cur) return '<span style="color:rgba(250,251,255,0.42);">—</span>';
    if (orig) return `<s class="c-orig-price">${esc(orig)}</s><span class="c-sale-price">${esc(cur)}</span>`;
    return `<span${extra ? ` style="${extra}"` : ''}>${esc(cur)}</span>`;
  }

  function draw() {
    const filtered = allItems.filter((it) => {
      if (activeFilter === 'vision' && !isVisionModel(it)) return false;
      const baseFilter = activeFilter === 'vision' ? 'all' : activeFilter;
      return unifiedModelMatchesFilter(it, baseFilter, searchQuery, false);
    });
    if (!filtered.length) {
      el.className = 'empty';
      el.innerHTML = '<p>No models match that filter.</p>';
      return;
    }

    el.className = 'panel';
    el.innerHTML = `
      <div class="models-results-row" style="margin-bottom:10px;">
        <span class="hint" style="margin:0;">Showing <strong>${filtered.length}</strong> models · click a row for its model page, or hover an ID to copy</span>
        <span class="models-unit-label">USD per 1M tokens</span>
      </div>
      <div class="table-scroll">
        <table class="table">
          <thead>
            <tr>
              <th>Model</th>
              <th style="text-align:right;">Input</th>
              <th style="text-align:right;">Output</th>
              <th style="text-align:right;">Cached input</th>
              <th style="text-align:right;">Context</th>
              <th>Pool</th>
              <th style="text-align:right;">Discount</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${filtered.map((item) => {
              const badge = modelFamilyBadge(item);
              const pageHref = modelPageHref(item);
              const poolLabel = item.source === 'apple_silicon'
                ? 'Apple Silicon'
                : (item.tee ? 'NVIDIA TEE' : 'Malibu Router');
              const ctxLabel = item.maxContextTokens ? formatTokenCount(item.maxContextTokens) : '—';
              const discountHtml = item.price?.discountPct > 0
                ? `<span class="c-sale-price">${item.price.discountPct}% off</span>`
                : '<span style="color:rgba(250,251,255,0.42);">—</span>';
              const visionHtml = isVisionModel(item)
                ? '<span class="c-badge-vision" title="Supports image attachments">Vision</span>'
                : '';
              return `<tr class="c-model-row" data-model-href="${esc(pageHref)}">
                <td>
                  <div class="c-model-flex">
                    <span class="c-monogram" aria-hidden="true">${esc(badge.letter)}</span>
                    <div style="min-width:0;">
                      <div>
                        <a class="c-model-link" href="${esc(pageHref)}">${esc(item.name)}</a>${visionHtml}
                      </div>
                      <button type="button" class="c-id-copy" data-copy-id="${esc(item.id)}" title="Click to copy model ID">
                        <span>${esc(item.id)}</span>
                        <span class="c-copy-ico" aria-hidden="true">⧉</span>
                      </button>
                    </div>
                  </div>
                </td>
                <td class="mono-cell" style="text-align:right;">${fmtPrice(item.price?.prompt, item.price?.originalPrompt)}</td>
                <td class="mono-cell" style="text-align:right;">${fmtPrice(item.price?.completion, item.price?.originalCompletion, 'color:#FFC629;')}</td>
                <td class="mono-cell" style="text-align:right;">${fmtPrice(item.price?.cached, item.price?.originalCached)}</td>
                <td class="mono-cell" style="text-align:right;">${esc(ctxLabel)}</td>
                <td>${esc(poolLabel)}</td>
                <td class="mono-cell" style="text-align:right;">${discountHtml}</td>
                <td style="text-align:right;"><a class="c-chevron" href="${esc(pageHref)}" aria-label="View ${esc(item.name)}">›</a></td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>`;
  }

  async function load() {
    try {
      if (authMode() !== 'key') await ensureDemoToken().catch(() => null);
      const [routability, routerStats, rateCard, status, modelsResp] = await Promise.all([
        fetch('/v1/stats/routability', { headers: { Accept: 'application/json' } }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch('/v1/stats/router.json', { headers: { Accept: 'application/json' } }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        getRateCard().catch(() => null),
        getStatus().catch(() => null),
        listModels().catch(() => null),
      ]);
      const addVisionId = (id) => {
        const raw = String(id || '').trim().toLowerCase();
        if (!raw) return;
        visionIds.add(raw);
        const canon = canonicalCatalogId(raw);
        if (canon) visionIds.add(canon);
      };
      visionIds.clear();
      for (const m of (modelsResp?.data || [])) {
        if (m?.capabilities?.vision === true && m.id) addVisionId(m.id);
      }
      for (const m of (status?.models || [])) {
        if ((m?.vision === true || m?.capabilities?.vision === true) && m.id) addVisionId(m.id);
      }
      for (const m of (routerStats?.models || [])) {
        if ((m?.vision === true || m?.capabilities?.vision === true) && (m.id || m.slug)) {
          addVisionId(m.id || m.slug);
        }
      }
      const items = buildPricingCatalog({ routability, routerStats, rateCard });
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
    const copyBtn = e.target.closest('[data-copy-id]');
    if (copyBtn) {
      e.preventDefault();
      e.stopPropagation();
      const id = copyBtn.dataset.copyId;
      navigator.clipboard?.writeText(id).then(
        () => {
          copyBtn.classList.add('is-copied');
          toast?.(`Copied ${id}`);
          setTimeout(() => copyBtn.classList.remove('is-copied'), 1500);
        },
        () => toast?.('Could not copy model ID', 'error'),
      );
      return;
    }
    const row = e.target.closest('tr[data-model-href]');
    if (row && !e.target.closest('a, button')) {
      window.location.assign(row.dataset.modelHref);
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
