// Browser refresh for the prerendered unified model ledger, /models/ directory,
// filter/search/sort controls, Request ID copy buttons, and developer snippets.
import { bindCopyButtons, bindRowNavigation } from './pricing-row-actions.mjs';
import {
  buildEstimatorModels,
  buildPricingCatalog,
  canonicalCatalogId,
  computeEstimatorCost,
  renderAgentTokenCostBar,
  renderHomeModelRows,
  renderModelCards,
  renderPopularModelsBar,
  renderPricingTable,
  renderSnippetPanels,
  snippetModelId,
} from './models-data.mjs';
import { mountFrontierPanel } from './frontier-chart.mjs';
import { applyTelemetry, fetchModelStats, telemetryStripRenderer } from './models-stats.mjs';
import { loadDisplayRateCard, memberDisplayNoteText } from './member-display-prices.mjs';
import { isFallbackRateCard } from './rate-card-source.mjs';

const ROUTABILITY_URL = '/v1/stats/routability';
const ROUTER_STATS_URL = '/v1/stats/router.json';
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
  sort: 'default',
  view: 'table',
};
let frontierPanel = null;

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
  if (modelsState.filter === 'free' && el.dataset.free !== 'true') return false;
  if (modelsState.filter === 'discounted' && !(Number(el.dataset.discount) > 0)) return false;
  if (modelsState.filter === 'uncensored' && el.dataset.kind !== 'uncensored') return false;
  if (modelsState.filter === 'tee' && el.dataset.tee !== 'true') return false;
  if (modelsState.filter === 'router' && el.dataset.source !== 'router') return false;
  if (['text', 'image', 'video'].includes(modelsState.filter) && el.dataset.modality !== modelsState.filter) return false;

  const q = modelsState.query.trim().toLowerCase();
  if (!q) return true;
  const hay = el.dataset.search || el.textContent.toLowerCase();
  return hay.includes(q);
}

// renderPricingTable and renderModelCards stamp data-default-order on SSR and every live refresh.
function sortDirectoryElements(container, list) {
  const fallbackIdx = new Map(list.map((el, i) => [el, i]));
  const orderOf = (el) => {
    const raw = el.dataset.defaultOrder;
    const parsed = raw !== undefined && raw !== '' ? Number(raw) : NaN;
    return Number.isFinite(parsed) ? parsed : (fallbackIdx.get(el) ?? 99999);
  };
  const sorted = [...list].sort((a, b) => {
    if (modelsState.sort === 'default') {
      return orderOf(a) - orderOf(b);
    }
    if (modelsState.sort === 'uncensored-first') {
      const kindDiff = (a.dataset.kind === 'uncensored' ? 0 : 1) - (b.dataset.kind === 'uncensored' ? 0 : 1);
      if (kindDiff !== 0) return kindDiff;
      const liveDiff = (a.dataset.live === 'true' ? 0 : 1) - (b.dataset.live === 'true' ? 0 : 1);
      if (liveDiff !== 0) return liveDiff;
      const teeDiff = (a.dataset.tee === 'true' ? 0 : 1) - (b.dataset.tee === 'true' ? 0 : 1);
      if (teeDiff !== 0) return teeDiff;
      const volDiff = Number(b.dataset.vol || 0) - Number(a.dataset.vol || 0);
      if (volDiff !== 0) return volDiff;
      const ramA = Number(a.dataset.ram);
      const ramB = Number(b.dataset.ram);
      const ramNormA = Number.isFinite(ramA) && ramA < 99999 ? ramA : 0;
      const ramNormB = Number.isFinite(ramB) && ramB < 99999 ? ramB : 0;
      if (ramNormB !== ramNormA) return ramNormB - ramNormA;
      return String(a.dataset.modelName || '').localeCompare(String(b.dataset.modelName || ''));
    }
    if (modelsState.sort === 'discount-desc') return Number(b.dataset.discount || 0) - Number(a.dataset.discount || 0);
    if (modelsState.sort === 'ram-asc') return Number(a.dataset.ram) - Number(b.dataset.ram);
    if (modelsState.sort === 'price-asc') return Number(a.dataset.price) - Number(b.dataset.price);
    if (modelsState.sort === 'price-in-asc') return Number(a.dataset.priceIn) - Number(b.dataset.priceIn);
    if (modelsState.sort === 'vol-desc') return Number(b.dataset.vol) - Number(a.dataset.vol);
    return 0;
  });
  for (const el of sorted) container.appendChild(el);
}

function readVisibleFrontierItems() {
  const rows = [...document.querySelectorAll('[data-live-pricing-rows] .pricing-row')];
  return rows
    .filter((row) => !row.hidden)
    .map((row) => {
      const inRate = Number(row.dataset.priceInNum);
      const outRate = Number(row.dataset.priceOutNum);
      return {
        id: row.dataset.modelSlug || '',
        name: row.dataset.modelName || row.dataset.modelSlug || '',
        href: row.dataset.modelHref || '/models/',
        modality: row.dataset.modality || 'text',
        status: row.dataset.live === 'true' ? 'live' : 'off',
        inRate: Number.isFinite(inRate) ? inRate : NaN,
        outRate: Number.isFinite(outRate) ? outRate : NaN,
      };
    });
}

function syncModelsViewDisplay(visibleCount) {
  const tableWrap = document.querySelector('[data-models-table-view]');
  const frontierWrap = document.querySelector('[data-models-frontier-view]');
  const sortSelect = document.querySelector('[data-model-sort]');
  const emptyEl = document.querySelector('[data-models-empty]');
  const isFrontier = modelsState.view === 'frontier';

  document.querySelectorAll('[data-models-mode]').forEach((btn) => {
    btn.setAttribute('aria-pressed', btn.dataset.modelsMode === modelsState.view ? 'true' : 'false');
  });
  if (sortSelect) sortSelect.hidden = isFrontier;
  if (tableWrap) tableWrap.hidden = isFrontier || visibleCount === 0;
  if (emptyEl) emptyEl.hidden = isFrontier || visibleCount > 0;
  if (frontierWrap) {
    frontierWrap.hidden = !isFrontier;
    if (isFrontier && frontierPanel) {
      frontierPanel.update({
        items: readVisibleFrontierItems(),
        telemetry: modelStatsCache,
        filter: modelsState.filter,
        query: modelsState.query,
      });
    }
  }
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
    free: 0,
    discounted: 0,
    uncensored: 0,
    tee: 0,
    router: 0,
    text: 0,
    image: 0,
    video: 0,
  };
  let liveCount = 0;

  for (const el of sourceItems) {
    const isLive = el.dataset.live === 'true';
    if (isLive) liveCount += 1;
    counts.all += 1;
    if (el.dataset.free === 'true') counts.free += 1;
    if (Number(el.dataset.discount) > 0) counts.discounted += 1;
    if (el.dataset.kind === 'uncensored') counts.uncensored += 1;
    if (el.dataset.tee === 'true') counts.tee += 1;
    if (el.dataset.source === 'router') counts.router += 1;
    if (counts[el.dataset.modality] !== undefined) counts[el.dataset.modality] += 1;
  }

  for (const [k, v] of Object.entries(counts)) {
    document.querySelectorAll(`[data-dir-count="${k}"]`).forEach((el) => {
      el.textContent = String(v);
    });
  }
  document.querySelectorAll('[data-dir-filter="free"]').forEach((btn) => {
    btn.hidden = counts.free === 0;
  });
  if (modelsState.filter === 'free' && counts.free === 0) {
    modelsState.filter = 'all';
    document.querySelectorAll('[data-dir-filter]').forEach((b) => {
      b.setAttribute('aria-pressed', b.dataset.dirFilter === 'all' ? 'true' : 'false');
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

  if (cardGrid) {
    cardGrid.hidden = true;
  }

  syncModelsViewDisplay(visibleCount);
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
    // The estimator is labelled pay-as-you-go: member rows carry payg numbers.
    const member = row.dataset.memberPrice === 'true';
    const inRate = Number(member ? row.dataset.paygInNum : row.dataset.priceInNum);
    const outRate = Number(member ? row.dataset.paygOutNum : row.dataset.priceOutNum);
    if (!Number.isFinite(inRate) || !Number.isFinite(outRate)) return null;
    const rawCache = member ? row.dataset.paygCacheNum : row.dataset.priceCacheNum;
    const cacheRate = rawCache !== '' && Number.isFinite(Number(rawCache)) ? Number(rawCache) : null;
    return {
      id: row.dataset.modelSlug || '',
      serveId: row.dataset.modelSlug || '',
      name: row.dataset.modelName || row.dataset.modelSlug || '',
      inRate,
      outRate,
      cacheRate,
      consoleRoutable: row.dataset.live === 'true' && row.dataset.modality === 'text',
    };
  }).filter(Boolean);
}

function refreshEstimatorOptions(itemsFromCatalog = null) {
  const select = document.querySelector('[data-est-model]');
  if (!select) return;

  let priced = [];
  if (Array.isArray(itemsFromCatalog) && itemsFromCatalog.length) {
    priced = buildEstimatorModels(itemsFromCatalog);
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

  setText('[data-est-input-label]', `${inputM}M tokens`);
  setText('[data-est-output-label]', `${outputM}M tokens`);

  if (!model) {
    setText('[data-est-total]', '$0.00');
    return;
  }

  const {
    uncachedCost,
    cachedCost,
    outputCost,
    totalCost,
    savings,
  } = computeEstimatorCost(model, {
    inputM,
    outputM,
    cachePct: estimatorState.cachePct,
  });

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
  if (modelsState.view === 'frontier' && frontierPanel) {
    frontierPanel.update({
      items: readVisibleFrontierItems(),
      telemetry: modelStatsCache,
      filter: modelsState.filter,
      query: modelsState.query,
    });
  }
}

async function refresh() {
  refreshTelemetry();
  let routability = null;
  const [routRes, routerRes, cardRes, liveModelsRes] = await Promise.allSettled([
    getJson(ROUTABILITY_URL),
    getJson(ROUTER_STATS_URL),
    rateCardCache && !isFallbackRateCard(rateCardCache) ? Promise.resolve(rateCardCache) : loadDisplayRateCard(getJson),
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
  // The note explains the "*": show it only next to a list that has one.
  const note = rateCardCache ? memberDisplayNoteText(rateCardCache) : '';
  document.querySelectorAll('[data-member-price-note]').forEach((el) => {
    const scope = el.closest('section') || el.parentElement;
    el.textContent = note && scope?.querySelector('.pricing-member-mark') ? note : '';
  });
  setText('[data-live-models-asof]', 'Live from the routability, router, models, and pricing feeds. Updates every minute.');

  // Notify playground & cost estimator
  const pricingCatalog = buildPricingCatalog({
    routability,
    routerStats: routerStatsCache,
    rateCard: rateCardCache,
    liveModels: liveModelsCache,
  });
  if (document.querySelector('[data-live-agent-cost-bar]')) {
    const costBarHtml = renderAgentTokenCostBar(pricingCatalog);
    if (costBarHtml) setHtml('[data-live-agent-cost-bar]', costBarHtml);
  }
  if (document.querySelector('[data-live-popular-models]')) {
    const popularHtml = renderPopularModelsBar(pricingCatalog);
    if (popularHtml) setHtml('[data-live-popular-models]', popularHtml);
  }
  refreshEstimatorOptions(pricingCatalog);

  if (document.querySelector('[data-live-dev-snippets]')) {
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
  const viewBtns = [...document.querySelectorAll('[data-models-mode]')];
  const frontierWrap = document.querySelector('[data-models-frontier-view]');
  const searchInput = document.querySelector('[data-model-search]');
  const clearBtn = document.querySelector('[data-search-clear]');
  const sortSelect = document.querySelector('[data-model-sort]');
  const resetBtn = document.querySelector('[data-reset-model-filters]');

  if (!document.querySelector('[data-live-pricing-rows]') && !document.querySelector('[data-live-model-cards]')) return;

  // Read URL query filter (?filter=tee or ?pool=tee) and view (?view=frontier)
  const params = new URLSearchParams(window.location.search);
  const initialFilter = params.get('filter') || params.get('pool');
  if (initialFilter && filterBtns.some((b) => b.dataset.dirFilter === initialFilter)) {
    modelsState.filter = initialFilter;
  }
  if (params.get('view') === 'frontier' && frontierWrap) {
    modelsState.view = 'frontier';
  }

  function resetAllFilters() {
    modelsState = { ...modelsState, filter: 'all', query: '', sort: 'default' };
    if (searchInput) searchInput.value = '';
    if (sortSelect) sortSelect.value = 'default';
    syncButtons();
    applyModelsDirectoryFilters();
  }

  if (frontierWrap && !frontierPanel) {
    frontierPanel = mountFrontierPanel(frontierWrap, {
      canonicalize: canonicalCatalogId,
      onResetFilters: resetAllFilters,
      onShowTable: () => {
        modelsState.view = 'table';
        syncButtons();
        applyModelsDirectoryFilters();
      },
      variant: 'public',
    });
  }

  viewBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      modelsState.view = btn.dataset.modelsMode === 'frontier' ? 'frontier' : 'table';
      syncButtons();
      applyModelsDirectoryFilters();
    });
  });

  document.querySelector('[data-open-model-picker]')?.addEventListener('click', (event) => {
    if (!frontierWrap || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    modelsState.view = 'frontier';
    // A leftover filter or search could open the picker with nothing plotted.
    resetAllFilters();
    window.history.replaceState(null, '', event.currentTarget.getAttribute('href'));
    document.querySelector('#pricing-table')?.scrollIntoView({ block: 'start' });
    document.querySelector('[data-models-mode="frontier"]')?.focus({ preventScroll: true });
  });

  function syncButtons() {
    filterBtns.forEach((b) => {
      b.setAttribute('aria-pressed', b.dataset.dirFilter === modelsState.filter ? 'true' : 'false');
    });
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

  resetBtn?.addEventListener('click', resetAllFilters);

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
      const pct = Number(btn.dataset.estCache);
      estimatorState.cachePct = Number.isFinite(pct) ? Math.max(0, Math.min(100, pct)) : 0;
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
