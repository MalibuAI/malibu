// Browser refresh for the prerendered unified model ledger, /models/ directory,
// filter/search/sort controls, Request ID copy buttons, and developer snippets.
import {
  buildPricingCatalog,
  renderHomeModelRows,
  renderModelCards,
  renderPricingTable,
  renderSnippetPanels,
  snippetModelId,
} from './models-data.mjs';
import { applyTelemetry, fetchModelStats, telemetryStripRenderer } from './models-stats.mjs';

const ROUTABILITY_URL = '/v1/stats/routability';
const ROUTER_STATS_URL = '/v1/stats/router.json';
const RATE_CARD_URL = '/v1/rate-card';
const LIVE_MODELS_URL = '/v1/models';
const POLL_MS = 60000;

async function getJson(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return res.json();
}

function setHtml(selector, html) {
  document.querySelectorAll(selector).forEach((el) => { el.innerHTML = html; });
}

function setText(selector, text) {
  document.querySelectorAll(selector).forEach((el) => { el.textContent = text; });
}

let rateCardCache = null;
let routerStatsCache = null;
let liveModelsCache = null;
let modelStatsCache = null;
let homeFilter = 'all';
let modelsState = {
  filter: 'all',
  query: '',
  liveOnly: false,
  sort: 'default',
  view: 'table',
};

let estimatorState = {
  modelId: '',
  inputM: 10,
  outputM: 2,
  cachePct: 50,
  pricedModels: [],
};

function applyHomeFilter() {
  const container = document.querySelector('[data-live-home-models]');
  if (!container) return;
  const rows = [...container.querySelectorAll('[data-route-tags]')];
  const wrap = document.querySelector('[data-home-models-wrap]');
  let visible = 0;
  for (const row of rows) {
    const tags = (row.dataset.routeTags || '').split(/\s+/);
    const match = homeFilter === 'all' || tags.includes(homeFilter);
    row.hidden = !match;
    if (match) visible += 1;
  }
  const hasFilterMismatch = rows.length > 0 && visible === 0;
  if (wrap) wrap.hidden = hasFilterMismatch;
  const emptyEl = document.querySelector('[data-home-models-empty]');
  if (emptyEl) emptyEl.hidden = !hasFilterMismatch;
}

function itemMatchesDirectoryState(el) {
  const isLive = el.dataset.live === 'true';
  if (modelsState.liveOnly && !isLive) return false;
  if (modelsState.filter === 'discounted' && !(Number(el.dataset.discount) > 0)) return false;
  if (modelsState.filter === 'uncensored' && el.dataset.kind !== 'uncensored') return false;
  if (modelsState.filter === 'tee' && el.dataset.tee !== 'true') return false;
  if (modelsState.filter === 'apple_silicon' && el.dataset.source !== 'apple_silicon') return false;
  if (modelsState.filter === 'router' && el.dataset.source !== 'router') return false;
  if (['text', 'image', 'video'].includes(modelsState.filter) && el.dataset.modality !== modelsState.filter) return false;

  const q = modelsState.query.trim().toLowerCase();
  if (!q) return true;
  const hay = el.dataset.search || el.textContent.toLowerCase();
  return hay.includes(q);
}

function sortDirectoryElements(container, list) {
  if (modelsState.sort === 'default') return;
  const sorted = [...list].sort((a, b) => {
    if (modelsState.sort === 'discount-desc') return Number(b.dataset.discount || 0) - Number(a.dataset.discount || 0);
    if (modelsState.sort === 'ram-asc') return Number(a.dataset.ram) - Number(b.dataset.ram);
    if (modelsState.sort === 'price-asc') return Number(a.dataset.price) - Number(b.dataset.price);
    if (modelsState.sort === 'price-in-asc') return Number(a.dataset.priceIn) - Number(b.dataset.priceIn);
    if (modelsState.sort === 'vol-desc') return Number(b.dataset.vol) - Number(a.dataset.vol);
    return 0;
  });
  for (const el of sorted) container.appendChild(el);
}

function applyModelsDirectoryFilters() {
  const tableBody = document.querySelector('[data-live-pricing-rows]');
  const cardGrid = document.querySelector('[data-live-model-cards]');
  const tableWrap = document.querySelector('[data-models-table-view]');
  const rows = tableBody ? [...tableBody.querySelectorAll('.pricing-row')] : [];
  const cards = cardGrid ? [...cardGrid.querySelectorAll('.model-card')] : [];
  const sourceItems = rows.length ? rows : cards;
  if (!sourceItems.length) return;

  // Update live filter badge counts
  const counts = {
    all: 0,
    discounted: 0,
    uncensored: 0,
    tee: 0,
    apple_silicon: 0,
    router: 0,
    text: 0,
    image: 0,
    video: 0,
  };
  let liveCount = 0;

  for (const el of sourceItems) {
    const isLive = el.dataset.live === 'true';
    if (isLive) liveCount += 1;
    if (modelsState.liveOnly && !isLive) continue;
    counts.all += 1;
    if (Number(el.dataset.discount) > 0) counts.discounted += 1;
    if (el.dataset.kind === 'uncensored') counts.uncensored += 1;
    if (el.dataset.tee === 'true') counts.tee += 1;
    if (el.dataset.source === 'apple_silicon') counts.apple_silicon += 1;
    if (el.dataset.source === 'router') counts.router += 1;
    if (counts[el.dataset.modality] !== undefined) counts[el.dataset.modality] += 1;
  }

  for (const [k, v] of Object.entries(counts)) {
    document.querySelectorAll(`[data-dir-count="${k}"]`).forEach((el) => {
      el.textContent = String(v);
    });
  }

  let visibleTotal = 0;
  for (const row of rows) {
    const match = itemMatchesDirectoryState(row);
    row.hidden = !match;
    if (match) visibleTotal += 1;
  }

  let visibleCardsCount = 0;
  for (const card of cards) {
    const match = itemMatchesDirectoryState(card);
    card.hidden = !match;
    if (match) visibleCardsCount += 1;
  }

  if (tableBody && rows.length) sortDirectoryElements(tableBody, rows);
  if (cardGrid && cards.length) sortDirectoryElements(cardGrid, cards);

  const visibleCount = rows.length ? visibleTotal : visibleCardsCount;
  const totalCount = sourceItems.length;

  setText('[data-models-summary-total]', String(totalCount));
  setText('[data-models-summary-live]', String(liveCount));
  const countText = visibleCount === totalCount
    ? `Showing all ${totalCount} models`
    : `Showing ${visibleCount} of ${totalCount} models`;
  setText('[data-models-count]', countText);

  if (tableWrap && cardGrid) {
    tableWrap.hidden = modelsState.view !== 'table' || visibleCount === 0;
    cardGrid.hidden = modelsState.view !== 'cards' || visibleCount === 0;
  }

  const emptyEl = document.querySelector('[data-models-empty]');
  if (emptyEl) emptyEl.hidden = visibleCount > 0;
}

function fmtRate(rate) {
  if (!Number.isFinite(rate)) return '—';
  if (rate >= 0.01) {
    const fixed2 = rate.toFixed(2);
    const exact = Number(rate.toPrecision(4)).toString();
    return `$${exact.length > fixed2.length ? exact : fixed2}`;
  }
  return `$${Number(rate.toPrecision(3))}`;
}

function fmtCurrency(amount) {
  if (!Number.isFinite(amount)) return '—';
  if (amount >= 10) return `$${amount.toFixed(2)}`;
  if (amount >= 0.1) return `$${amount.toFixed(2)}`;
  return `$${amount.toFixed(3)}`;
}

function readPricedModelsFromDom() {
  const rows = [...document.querySelectorAll('[data-live-pricing-rows] .pricing-row')];
  return rows.map((row) => {
    const inRate = Number(row.dataset.priceInNum);
    const outRate = Number(row.dataset.priceOutNum);
    if (!Number.isFinite(inRate) || !Number.isFinite(outRate)) return null;
    const rawCache = row.dataset.priceCacheNum;
    const cacheRate = rawCache !== '' && Number.isFinite(Number(rawCache)) ? Number(rawCache) : null;
    return {
      id: row.dataset.modelSlug || '',
      serveId: row.dataset.modelSlug || '',
      name: row.dataset.modelName || row.dataset.modelSlug || '',
      inRate,
      outRate,
      cacheRate,
      consoleRoutable: row.dataset.source === 'apple_silicon' && row.dataset.live === 'true' && row.dataset.modality === 'text',
    };
  }).filter(Boolean);
}

function refreshEstimatorOptions(itemsFromCatalog = null) {
  const select = document.querySelector('[data-est-model]');
  if (!select) return;

  let priced = [];
  if (Array.isArray(itemsFromCatalog) && itemsFromCatalog.length) {
    priced = itemsFromCatalog.map((it) => {
      if (!it.price?.prompt || !it.price?.completion) return null;
      const inRate = Number(String(it.price.prompt).replace(/^\$/, ''));
      const outRate = Number(String(it.price.completion).replace(/^\$/, ''));
      const cacheRate = it.price.cached ? Number(String(it.price.cached).replace(/^\$/, '')) : null;
      if (!Number.isFinite(inRate) || !Number.isFinite(outRate)) return null;
      return {
        id: it.id,
        serveId: it.serveId || it.id,
        name: it.name,
        inRate,
        outRate,
        cacheRate,
        consoleRoutable: it.source === 'apple_silicon' && it.status === 'live' && it.modality === 'text',
      };
    }).filter(Boolean);
  } else {
    priced = readPricedModelsFromDom();
  }

  if (!priced.length) return;
  estimatorState.pricedModels = priced;

  const prev = estimatorState.modelId || select.value;
  select.innerHTML = priced.map((m) => (
    `<option value="${m.id.replace(/"/g, '&quot;')}">${m.name.replace(/</g, '&lt;')} (${fmtRate(m.inRate)} in / ${fmtRate(m.outRate)} out)</option>`
  )).join('');

  if (priced.some((m) => m.id === prev)) {
    estimatorState.modelId = prev;
  } else {
    estimatorState.modelId = priced[0].id;
  }
  select.value = estimatorState.modelId;
  renderCostEstimator();
}

function renderCostEstimator() {
  const root = document.querySelector('[data-cost-estimator]');
  if (!root) return;
  const model = estimatorState.pricedModels.find((m) => m.id === estimatorState.modelId)
    || estimatorState.pricedModels[0];

  const inputM = estimatorState.inputM;
  const outputM = estimatorState.outputM;
  const cacheFrac = estimatorState.cachePct / 100;

  setText('[data-est-input-label]', `${inputM}M tokens`);
  setText('[data-est-output-label]', `${outputM}M tokens`);

  if (!model) {
    setText('[data-est-total]', '$0.00');
    return;
  }

  const uncachedInM = inputM * (1 - cacheFrac);
  const cachedInM = inputM * cacheFrac;
  const effectiveCacheRate = model.cacheRate != null ? model.cacheRate : model.inRate;

  const uncachedCost = uncachedInM * model.inRate;
  const cachedCost = cachedInM * effectiveCacheRate;
  const outputCost = outputM * model.outRate;
  const totalCost = uncachedCost + cachedCost + outputCost;
  const baselineNoCacheCost = inputM * model.inRate + outputCost;
  const savings = Math.max(0, baselineNoCacheCost - totalCost);

  setText('[data-est-total]', fmtCurrency(totalCost));
  const cacheStr = model.cacheRate != null ? `${fmtRate(model.cacheRate)} cached` : 'standard input rate';
  setText('[data-est-rate-line]', `${model.name} · ${fmtRate(model.inRate)}/1M in · ${fmtRate(model.outRate)}/1M out · ${cacheStr}`);
  setText('[data-est-uncached-cost]', fmtCurrency(uncachedCost));
  setText('[data-est-cached-cost]', fmtCurrency(cachedCost));
  setText('[data-est-output-cost]', fmtCurrency(outputCost));
  setText('[data-est-savings]', savings > 0 ? `-${fmtCurrency(savings)} saved` : '$0.00');

  const link = root.querySelector('[data-est-console-link]');
  if (link) {
    if (model.consoleRoutable) {
      link.href = `/console/?model=${encodeURIComponent(model.serveId || model.id)}`;
      link.textContent = 'Open in console →';
    } else {
      link.href = '/console/keys/';
      link.textContent = 'Get API key →';
    }
  }
}

// The telemetry feed is fetched on its own so a slow or pre-deploy
// /v1/stats/models never delays the catalog render. Strips are prerendered
// with a neutral placeholder and patched in place when numbers arrive.
async function refreshTelemetry() {
  const stats = await fetchModelStats();
  if (stats) modelStatsCache = stats;
  applyTelemetry(document, modelStatsCache);
}

async function refresh() {
  refreshTelemetry();
  let routability = null;
  const [routRes, routerRes, cardRes, liveModelsRes] = await Promise.allSettled([
    getJson(ROUTABILITY_URL),
    getJson(ROUTER_STATS_URL),
    rateCardCache ? Promise.resolve(rateCardCache) : getJson(RATE_CARD_URL),
    getJson(LIVE_MODELS_URL),
  ]);

  if (routRes.status === 'fulfilled') routability = routRes.value;
  if (routerRes.status === 'fulfilled') routerStatsCache = routerRes.value;
  if (cardRes.status === 'fulfilled' && cardRes.value) rateCardCache = cardRes.value;
  if (liveModelsRes.status === 'fulfilled' && liveModelsRes.value) liveModelsCache = liveModelsRes.value;

  if (!routability && !routerStatsCache && !rateCardCache && !liveModelsCache) return; // keep prerendered HTML

  if (document.querySelector('[data-live-home-models]')) {
    setHtml('[data-live-home-models]', renderHomeModelRows(routability, rateCardCache, routerStatsCache, liveModelsCache));
    applyHomeFilter();
  }
  if (document.querySelector('[data-live-pricing-rows]')) {
    setHtml('[data-live-pricing-rows]', renderPricingTable(routability, rateCardCache, routerStatsCache, liveModelsCache, telemetryStripRenderer(modelStatsCache)));
  }
  if (document.querySelector('[data-live-model-cards]')) {
    setHtml('[data-live-model-cards]', renderModelCards(routability, rateCardCache, routerStatsCache, liveModelsCache, telemetryStripRenderer(modelStatsCache)));
  }
  if (document.querySelector('[data-live-pricing-rows]') || document.querySelector('[data-live-model-cards]')) {
    applyModelsDirectoryFilters();
  }
  setText('[data-live-models-asof]', 'Live from the routability, router, models, and pricing feeds. Updates every minute.');

  // Notify playground & cost estimator
  const pricingCatalog = buildPricingCatalog({
    routability,
    routerStats: routerStatsCache,
    rateCard: rateCardCache,
    liveModels: liveModelsCache,
  });
  refreshEstimatorOptions(pricingCatalog);
  window.dispatchEvent(new CustomEvent('malibu:models-updated', { detail: { items: pricingCatalog } }));

  // Fallback snippet sync if home-router.mjs is not loaded
  const snippetsEl = document.querySelector('[data-live-dev-snippets]');
  if (snippetsEl && !document.querySelector('[data-playground]')) {
    const modelId = snippetModelId(routability, routerStatsCache);
    setHtml('[data-live-dev-snippets]', renderSnippetPanels(modelId));
    setText('[data-live-dev-model-id]', modelId);
  }
}

function bindHomeFilters() {
  const btns = [...document.querySelectorAll('[data-home-filter]')];
  if (!btns.length) return;
  btns.forEach((btn) => {
    btn.addEventListener('click', () => {
      homeFilter = btn.dataset.homeFilter || 'all';
      btns.forEach((b) => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'));
      applyHomeFilter();
    });
  });
}

function bindModelsDirectoryControls() {
  const filterBtns = [...document.querySelectorAll('[data-dir-filter]')];
  const viewBtns = [...document.querySelectorAll('[data-models-view]')];
  const searchInput = document.querySelector('[data-model-search]');
  const clearBtn = document.querySelector('[data-search-clear]');
  const liveToggle = document.querySelector('[data-live-only-toggle]');
  const sortSelect = document.querySelector('[data-model-sort]');
  const resetBtn = document.querySelector('[data-reset-model-filters]');

  if (!document.querySelector('[data-live-pricing-rows]') && !document.querySelector('[data-live-model-cards]')) return;

  // Read URL query filter (?filter=tee or ?pool=tee) and view (?view=cards)
  const params = new URLSearchParams(window.location.search);
  const initialFilter = params.get('filter') || params.get('pool');
  if (initialFilter && filterBtns.some((b) => b.dataset.dirFilter === initialFilter)) {
    modelsState.filter = initialFilter;
  }
  const initialView = params.get('view');
  if (initialView === 'cards' || initialView === 'table') {
    modelsState.view = initialView;
  }

  function syncButtons() {
    filterBtns.forEach((b) => {
      b.setAttribute('aria-pressed', b.dataset.dirFilter === modelsState.filter ? 'true' : 'false');
    });
    viewBtns.forEach((b) => {
      b.setAttribute('aria-pressed', b.dataset.modelsView === modelsState.view ? 'true' : 'false');
    });
    if (liveToggle) {
      liveToggle.setAttribute('aria-pressed', modelsState.liveOnly ? 'true' : 'false');
    }
    if (clearBtn) {
      clearBtn.hidden = !modelsState.query;
    }
  }

  filterBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      modelsState.filter = btn.dataset.dirFilter || 'all';
      syncButtons();
      applyModelsDirectoryFilters();
    });
  });

  viewBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      modelsState.view = btn.dataset.modelsView || 'table';
      syncButtons();
      applyModelsDirectoryFilters();
    });
  });

  liveToggle?.addEventListener('click', () => {
    modelsState.liveOnly = !modelsState.liveOnly;
    syncButtons();
    applyModelsDirectoryFilters();
  });

  searchInput?.addEventListener('input', () => {
    modelsState.query = searchInput.value;
    syncButtons();
    applyModelsDirectoryFilters();
  });

  clearBtn?.addEventListener('click', () => {
    modelsState.query = '';
    if (searchInput) {
      searchInput.value = '';
      searchInput.focus();
    }
    syncButtons();
    applyModelsDirectoryFilters();
  });

  sortSelect?.addEventListener('change', () => {
    modelsState.sort = sortSelect.value || 'default';
    applyModelsDirectoryFilters();
  });

  resetBtn?.addEventListener('click', () => {
    modelsState = { filter: 'all', query: '', liveOnly: false, sort: 'default', view: modelsState.view };
    if (searchInput) searchInput.value = '';
    if (sortSelect) sortSelect.value = 'default';
    syncButtons();
    applyModelsDirectoryFilters();
  });

  // Keyboard "/" shortcut focuses search on desktop
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && searchInput && document.activeElement !== searchInput) {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      e.preventDefault();
      searchInput.focus();
    } else if (e.key === 'Escape' && document.activeElement === searchInput && modelsState.query) {
      modelsState.query = '';
      searchInput.value = '';
      syncButtons();
      applyModelsDirectoryFilters();
    }
  });

  syncButtons();
  applyModelsDirectoryFilters();
}

function bindCopyButtons() {
  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-copy-id]');
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    const value = btn.getAttribute('data-copy-id');
    if (!value) return;
    const label = btn.querySelector('.copy-label');
    if (label && !btn.dataset.copyOrigLabel) {
      btn.dataset.copyOrigLabel = label.textContent || 'Copy model ID';
    }
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = value;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    btn.classList.add('is-copied');
    if (label) label.textContent = 'Copied';
    setTimeout(() => {
      btn.classList.remove('is-copied');
      if (label) label.textContent = btn.dataset.copyOrigLabel || 'Copy model ID';
    }, 1600);
  });
}

function bindRowNavigation() {
  document.addEventListener('click', (e) => {
    const row = e.target.closest('tr[data-model-href]');
    if (!row) return;
    if (e.target.closest('a, button, [data-copy-id], input, select')) return;
    const selection = window.getSelection?.();
    if (selection && String(selection).trim().length > 0) return;
    const href = row.dataset.modelHref;
    if (!href) return;
    if (e.metaKey || e.ctrlKey) window.open(href, '_blank', 'noopener');
    else window.location.assign(href);
  });
}

function initCostEstimator() {
  const root = document.querySelector('[data-cost-estimator]');
  if (!root) return;
  const select = root.querySelector('[data-est-model]');
  const inSlider = root.querySelector('[data-est-input-m]');
  const outSlider = root.querySelector('[data-est-output-m]');
  const cacheBtns = [...root.querySelectorAll('[data-est-cache]')];

  refreshEstimatorOptions();

  select?.addEventListener('change', () => {
    estimatorState.modelId = select.value;
    renderCostEstimator();
  });
  inSlider?.addEventListener('input', () => {
    estimatorState.inputM = Number(inSlider.value) || 10;
    renderCostEstimator();
  });
  outSlider?.addEventListener('input', () => {
    estimatorState.outputM = Number(outSlider.value) || 2;
    renderCostEstimator();
  });
  cacheBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      estimatorState.cachePct = Number(btn.dataset.estCache) || 0;
      cacheBtns.forEach((b) => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'));
      renderCostEstimator();
    });
  });
}

bindHomeFilters();
bindModelsDirectoryControls();
bindCopyButtons();
bindRowNavigation();
initCostEstimator();
refresh();
setInterval(() => { if (!document.hidden) refresh(); }, POLL_MS);
