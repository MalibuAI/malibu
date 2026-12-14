import { authMode, ensureDemoToken, getStatus, getRateCard, listModels } from '../api.js';
import {
  buildLiveModelsList,
  enrichCatalogWithLiveModels,
  formatContextWindow,
  formatReasoningEffortsLabel,
} from '../catalog-helpers.mjs';
import { modelDisplayName } from '../../j/network-routability.mjs';
import {
  buildPricingCatalog,
  canonicalCatalogId,
  listPrice,
  modelFamilyBadge,
  modelPageHref,
  unifiedModelMatchesFilter,
} from '../../src/models-data.mjs';
import { resolvePriceComparison } from '../../src/pricing-benchmarks.mjs';
import { applyTelemetry, fetchModelStats, renderTelemetryStrip } from '../../src/models-stats.mjs';

export const title = 'Models';

export function mount(root, { navigate, esc, toast }) {
  let activeFilter = 'all';
  let catalogScope = 'live';
  let searchQuery = '';
  let liveItems = [];
  let allItems = [];
  let loaded = false;
  let modelStats = null;
  let disposed = false;
  const visionIds = new Set();

  function isVisionModel(item) {
    if (item?.liveCaps?.vision === true) return true;
    const id = String(item?.id || '').toLowerCase();
    const serveId = String(item?.serveId || '').toLowerCase();
    if (visionIds.has(id) || (serveId && visionIds.has(serveId))) return true;
    if (item?.vision === true) return true;
    if (Array.isArray(item?.capabilities)) return item.capabilities.includes('vision');
    return item?.capabilities?.vision === true;
  }

  function hasTools(item) {
    if (item?.liveCaps?.tools === true) return true;
    if (Array.isArray(item?.capabilities)) return item.capabilities.includes('tools');
    return item?.capabilities?.tools === true;
  }

  function hasCustomTools(item) {
    return item?.liveCaps?.customTools === true || item?.capabilities?.custom_tools === true;
  }

  function reasoningEffortsFor(item) {
    if (Array.isArray(item?.liveCaps?.supportedReasoningEfforts) && item.liveCaps.supportedReasoningEfforts.length) {
      return item.liveCaps.supportedReasoningEfforts;
    }
    if (Array.isArray(item?.capabilities?.supported_reasoning_efforts)) {
      return item.capabilities.supported_reasoning_efforts;
    }
    return [];
  }

  function hasReasoning(item) {
    if (item?.liveCaps?.reasoning === true || reasoningEffortsFor(item).length > 0) return true;
    if (Array.isArray(item?.capabilities)) return item.capabilities.includes('reasoning');
    return item?.capabilities?.reasoning === true;
  }

  root.innerHTML = `
    <div class="home-top-bar">
      <p class="sub">Live model capabilities, limits, and discounted token pricing vs reference rates across Malibu Router and NVIDIA TEE endpoints. Click any ID to copy or click a row for specs.</p>
      <div class="home-top-actions">
        <button class="btn ghost" type="button" data-go="balance">View Plans (up to 95% off)</button>
        <a class="btn ghost" href="/models/">Full Catalog ↗</a>
        <button class="btn" type="button" data-go="balance">+ Add credits</button>
      </div>
    </div>
    <div class="filter-bar">
      <div class="scope-toggle" role="group" aria-label="Catalog scope">
        <button type="button" class="scope-btn is-active" data-scope="live" aria-pressed="true">Live</button>
        <button type="button" class="scope-btn" data-scope="all" aria-pressed="false">All priced catalog</button>
      </div>
      <input type="search" data-search placeholder="Search model name or API ID…" aria-label="Search models" />
      <select data-filter aria-label="Pool filter">
        <option value="all">All models</option>
        <option value="discounted">Discounted vs Reference</option>
        <option value="uncensored">Uncensored only</option>
        <option value="tee">TEE Attested</option>
        <option value="router">Malibu Router / TEE (API)</option>
        <option value="apple_silicon">Community Pool (Console + API)</option>
        <option value="vision">Vision</option>
        <option value="tools">Tools</option>
        <option value="reasoning">Reasoning</option>
      </select>
    </div>
    <div data-content class="empty">Loading live catalog and pricing…</div>`;

  const el = root.querySelector('[data-content]');
  const searchEl = root.querySelector('[data-search]');
  const filterEl = root.querySelector('[data-filter]');
  const liveScopeBtn = root.querySelector('[data-scope="live"]');
  const allScopeBtn = root.querySelector('[data-scope="all"]');

  function fmtPrice(cur, orig, extra = '') {
    if (!cur) return '<span style="color:rgba(250,251,255,0.42);">-</span>';
    if (orig) return `<s class="c-orig-price">${esc(orig)}</s><span class="c-sale-price">${esc(cur)}</span>`;
    return `<span${extra ? ` style="${extra}"` : ''}>${esc(cur)}</span>`;
  }

  function syncScopeButtons() {
    if (liveScopeBtn) {
      liveScopeBtn.classList.toggle('is-active', catalogScope === 'live');
      liveScopeBtn.setAttribute('aria-pressed', catalogScope === 'live' ? 'true' : 'false');
      liveScopeBtn.textContent = liveItems.length ? `Live (${liveItems.length})` : 'Live';
    }
    if (allScopeBtn) {
      allScopeBtn.classList.toggle('is-active', catalogScope === 'all');
      allScopeBtn.setAttribute('aria-pressed', catalogScope === 'all' ? 'true' : 'false');
      allScopeBtn.textContent = allItems.length ? `All priced catalog (${allItems.length})` : 'All priced catalog';
    }
  }

  function draw() {
    syncScopeButtons();
    const sourceList = catalogScope === 'live' ? liveItems : allItems;
    const filtered = sourceList.filter((it) => {
      if (activeFilter === 'vision' && !isVisionModel(it)) return false;
      if (activeFilter === 'tools' && !hasTools(it)) return false;
      if (activeFilter === 'reasoning' && !hasReasoning(it)) return false;
      if (activeFilter === 'discounted' && !(resolvePriceComparison(it.id, it.price, canonicalCatalogId).discountPct > 0)) return false;
      const baseFilter = ['vision', 'tools', 'reasoning', 'discounted'].includes(activeFilter) ? 'all' : activeFilter;
      return unifiedModelMatchesFilter(it, baseFilter, searchQuery, false);
    });
    if (!filtered.length) {
      el.className = 'empty';
      el.innerHTML = catalogScope === 'live'
        ? '<p>No live models match that filter.</p><p style="margin-top:10px;"><button type="button" class="linkish" data-scope="all">Show all priced catalog</button></p>'
        : '<p>No models match that filter.</p>';
      return;
    }

    const scopeCopy = catalogScope === 'live'
      ? `Showing <strong>${filtered.length}</strong> live callable models from <code>GET /v1/models</code>`
      : `Showing <strong>${filtered.length}</strong> priced catalog entries (including offline/upcoming rows)`;

    el.className = 'panel';
    el.innerHTML = `
      <div class="models-results-row" style="margin-bottom:10px;">
        <span class="hint" style="margin:0;">${scopeCopy} · click a row for its model page, or hover an ID to copy</span>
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
              <th style="text-align:right;">Max output</th>
              <th>Pool</th>
              <th style="text-align:right;">vs Reference</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${filtered.map((item) => {
              const badge = modelFamilyBadge(item);
              const pageHref = modelPageHref(item);
              const poolLabel = item.source === 'apple_silicon'
                ? 'Community Pool'
                : (item.tee ? 'NVIDIA TEE' : 'Malibu Router');
              const ctxLabel = item.maxContextTokens ? formatContextWindow(item.maxContextTokens) : '-';
              const maxOutLabel = item.maxOutputTokens ? formatContextWindow(item.maxOutputTokens) : '-';
              const cmp = resolvePriceComparison(item.id, item.price, canonicalCatalogId);
              const planTitle = cmp.planBaseline ? `View Malibu Plans (-${cmp.planDiscountPct}% vs ${cmp.planBaseline})` : 'View Malibu Plans';
              const planBtnHtml = cmp.planBest && cmp.planDiscountPct > 0
                ? `<button type="button" class="c-plan-pill" data-go="balance" title="${esc(planTitle)}">-${cmp.planDiscountPct}% Plan${cmp.discountPct === 0 && cmp.planBaseline ? ` (${esc(cmp.planBaseline)})` : ''}</button>`
                : '';
              const discountHtml = cmp.discountPct > 0
                ? `<div class="c-discount-stack"><span class="c-discount-badge">-${cmp.discountPct}%</span><span class="c-discount-sub">vs ${esc(cmp.benchmarkLabel)}</span>${planBtnHtml}</div>`
                : (planBtnHtml
                  ? `<div class="c-discount-stack">${planBtnHtml}</div>`
                  : '<span style="color:rgba(250,251,255,0.42);">-</span>');
              const offlineBadge = item.status === 'off'
                ? '<span class="c-badge-cap c-badge-off" title="Priced in catalog; no node serving right now">Offline</span>'
                : '';
              const capBadges = [];
              if (isVisionModel(item)) {
                capBadges.push('<span class="c-badge-vision" title="Supports image attachments">Vision</span>');
              }
              if (hasTools(item)) {
                capBadges.push('<span class="c-badge-cap" title="Supports function tool calls">Tools</span>');
              }
              if (hasCustomTools(item)) {
                capBadges.push('<span class="c-badge-cap c-badge-custom-tools" title="Supports native type=custom tool passthrough">Custom tools</span>');
              }
              const efforts = reasoningEffortsFor(item);
              if (efforts.length) {
                const effortsTitle = `Supported reasoning_effort values: ${efforts.join(', ')}`;
                capBadges.push(`<span class="c-badge-cap c-badge-reasoning" title="${esc(effortsTitle)}">${esc(formatReasoningEffortsLabel(efforts))}</span>`);
              }
              return `<tr class="c-model-row" data-model-href="${esc(pageHref)}">
                <td>
                  <div class="c-model-flex">
                    <span class="c-monogram" aria-hidden="true">${esc(badge.letter)}</span>
                    <div style="min-width:0;">
                      <div>
                        <a class="c-model-link" href="${esc(pageHref)}">${esc(item.name)}</a>${offlineBadge}
                      </div>
                      ${capBadges.length ? `<div class="c-cap-row">${capBadges.join('')}</div>` : ''}
                      <button type="button" class="c-id-copy" data-copy-id="${esc(item.id)}" title="Click to copy model ID">
                        <span>${esc(item.id)}</span>
                        <span class="c-copy-ico" aria-hidden="true">⧉</span>
                      </button>
                      ${renderTelemetryStrip(item, modelStats, 'c-telemetry')}
                    </div>
                  </div>
                </td>
                <td class="mono-cell" style="text-align:right;">${fmtPrice(item.price?.prompt, cmp.officialPrompt)}</td>
                <td class="mono-cell" style="text-align:right;">${fmtPrice(item.price?.completion, cmp.officialCompletion, 'color:#FFC629;')}</td>
                <td class="mono-cell" style="text-align:right;">${fmtPrice(item.price?.cached, item.price?.originalCached)}</td>
                <td class="mono-cell" style="text-align:right;">${esc(ctxLabel)}</td>
                <td class="mono-cell" style="text-align:right;">${esc(maxOutLabel)}</td>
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
      // Telemetry loads on its own so a slow /v1/stats/models never holds
      // the catalog: rows render with placeholders and are patched in place.
      fetchModelStats().then((stats) => {
        if (disposed || !stats) return;
        modelStats = stats;
        if (loaded) applyTelemetry(el, modelStats);
      });
      const [routability, routerStats, rateCard, status, modelsResp] = await Promise.all([
        fetch('/v1/stats/routability', { headers: { Accept: 'application/json' } }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch('/v1/stats/router.json', { headers: { Accept: 'application/json' } }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        getRateCard().catch(() => null),
        getStatus().catch(() => null),
        listModels().catch(() => null),
      ]);
      if (disposed) return;
      const addVisionId = (id) => {
        const raw = String(id || '').trim().toLowerCase();
        if (!raw) return;
        visionIds.add(raw);
        const canon = canonicalCatalogId(raw);
        if (canon) visionIds.add(canon);
      };
      visionIds.clear();
      for (const m of (Array.isArray(modelsResp?.data) ? modelsResp.data : [])) {
        if (m?.capabilities?.vision === true && m.id) addVisionId(m.id);
      }
      for (const m of (Array.isArray(status?.models) ? status.models : [])) {
        if ((m?.vision === true || m?.capabilities?.vision === true) && m.id) addVisionId(m.id);
      }
      for (const m of (Array.isArray(routerStats?.models) ? routerStats.models : [])) {
        if ((m?.vision === true || m?.capabilities?.vision === true) && (m.id || m.slug)) {
          addVisionId(m.id || m.slug);
        }
      }
      const baseItems = buildPricingCatalog({ routability, routerStats, rateCard });
      const items = enrichCatalogWithLiveModels(baseItems, modelsResp, canonicalCatalogId);
      const statusModels = Array.isArray(status?.models) ? status.models : [];
      const statusMap = new Map(statusModels.map((m) => [String(m?.id || '').toLowerCase(), m]));
      for (const item of items) {
        const s = statusMap.get(String(item.serveId || item.id || '').toLowerCase());
        if (s && s.available !== false && item.source === 'apple_silicon') {
          item.status = 'live';
          if (s.slots_free != null) item.slotsFree = s.slots_free;
          if (s.total_slots != null) item.slotsTotal = s.total_slots;
        }
      }
      allItems = items;
      liveItems = buildLiveModelsList({
        modelsResp,
        enrichedPricedItems: items,
        canonicalize: canonicalCatalogId,
        modelDisplayName,
        lookupPrice: (entry) => {
          const candidates = [entry.id, ...(Array.isArray(entry.aliases) ? entry.aliases : [])]
            .map((c) => (c == null ? '' : String(c).trim()))
            .filter(Boolean);
          for (const c of candidates) {
            const p = listPrice(rateCard, c);
            if (p) return p;
          }
          return null;
        },
      });
      loaded = true;
      draw();
    } catch (e) {
      if (disposed) return;
      el.className = 'empty err';
      el.textContent = e?.message || 'Could not load live models.';
    }
  }

  const onSearch = () => {
    searchQuery = searchEl.value || '';
    if (loaded) draw();
  };
  const onFilter = () => {
    activeFilter = filterEl.value || 'all';
    if (loaded) draw();
  };
  const onClick = (e) => {
    const scopeBtn = e.target.closest('[data-scope]');
    if (scopeBtn) {
      e.preventDefault();
      const next = scopeBtn.dataset.scope;
      if (next === 'live' || next === 'all') {
        catalogScope = next;
        syncScopeButtons();
        if (loaded) draw();
      }
      return;
    }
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
      e.stopPropagation();
      navigate(go.dataset.go);
    }
  };

  searchEl.addEventListener('input', onSearch);
  filterEl.addEventListener('change', onFilter);
  root.addEventListener('click', onClick);
  load();

  return () => {
    disposed = true;
    searchEl.removeEventListener('input', onSearch);
    filterEl.removeEventListener('change', onFilter);
    root.removeEventListener('click', onClick);
  };
}
