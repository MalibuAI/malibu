// Browser refresh for the prerendered unified model ledger, /models/ directory,
// filter/search/sort controls, Request ID copy buttons, and developer snippets.
import {
  buildUnifiedCatalog,
  renderHomeModelRows,
  renderModelCards,
  renderSnippetPanels,
  snippetModelId,
} from './models-data.mjs';

const ROUTABILITY_URL = '/v1/stats/routability';
const ROUTER_STATS_URL = '/v1/stats/router.json';
const RATE_CARD_URL = '/v1/rate-card';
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
let homeFilter = 'all';
let modelsState = {
  filter: 'all',
  query: '',
  liveOnly: false,
  sort: 'default',
};

function applyHomeFilter() {
  const container = document.querySelector('[data-live-home-models]');
  if (!container) return;
  const chips = [...container.querySelectorAll('.home-model-chip')];
  let visible = 0;
  for (const chip of chips) {
    const tags = (chip.dataset.routeTags || '').split(/\s+/);
    const match = homeFilter === 'all' || tags.includes(homeFilter);
    chip.hidden = !match;
    if (match) visible += 1;
  }
  const emptyEl = document.querySelector('[data-home-models-empty]');
  if (emptyEl) emptyEl.hidden = chips.length === 0 || visible > 0;
}

function applyModelsDirectoryFilters() {
  const container = document.querySelector('[data-live-model-cards]');
  if (!container) return;
  const cards = [...container.querySelectorAll('.model-card')];
  if (!cards.length) return;

  // Update live filter badge counts
  const counts = {
    all: 0,
    uncensored: 0,
    tee: 0,
    apple_silicon: 0,
    router: 0,
    text: 0,
    image: 0,
    video: 0,
  };
  let liveCount = 0;

  for (const card of cards) {
    const isLive = card.dataset.live === 'true';
    if (isLive) liveCount += 1;
    if (modelsState.liveOnly && !isLive) continue;
    counts.all += 1;
    if (card.dataset.kind === 'uncensored') counts.uncensored += 1;
    if (card.dataset.tee === 'true') counts.tee += 1;
    if (card.dataset.source === 'apple_silicon') counts.apple_silicon += 1;
    if (card.dataset.source === 'router') counts.router += 1;
    if (counts[card.dataset.modality] !== undefined) counts[card.dataset.modality] += 1;
  }

  for (const [k, v] of Object.entries(counts)) {
    document.querySelectorAll(`[data-dir-count="${k}"]`).forEach((el) => {
      el.textContent = String(v);
    });
  }

  // Filter visibility
  const q = modelsState.query.trim().toLowerCase();
  const visibleCards = [];
  for (const card of cards) {
    const isLive = card.dataset.live === 'true';
    let match = true;
    if (modelsState.liveOnly && !isLive) match = false;
    else if (modelsState.filter === 'uncensored' && card.dataset.kind !== 'uncensored') match = false;
    else if (modelsState.filter === 'tee' && card.dataset.tee !== 'true') match = false;
    else if (modelsState.filter === 'apple_silicon' && card.dataset.source !== 'apple_silicon') match = false;
    else if (modelsState.filter === 'router' && card.dataset.source !== 'router') match = false;
    else if (['text', 'image', 'video'].includes(modelsState.filter) && card.dataset.modality !== modelsState.filter) match = false;

    if (match && q) {
      const hay = card.dataset.search || card.textContent.toLowerCase();
      if (!hay.includes(q)) match = false;
    }

    card.hidden = !match;
    if (match) visibleCards.push(card);
  }

  // Sort visible cards cleanly in DOM order when user selects non-default sort
  if (modelsState.sort !== 'default') {
    const sorted = [...cards].sort((a, b) => {
      if (modelsState.sort === 'ram-asc') return Number(a.dataset.ram) - Number(b.dataset.ram);
      if (modelsState.sort === 'price-asc') return Number(a.dataset.price) - Number(b.dataset.price);
      if (modelsState.sort === 'vol-desc') return Number(b.dataset.vol) - Number(a.dataset.vol);
      return 0;
    });
    for (const card of sorted) container.appendChild(card);
  }

  setText('[data-models-summary-total]', String(cards.length));
  setText('[data-models-summary-live]', String(liveCount));
  const countText = visibleCards.length === cards.length
    ? `Showing all ${cards.length} models`
    : `Showing ${visibleCards.length} of ${cards.length} models`;
  setText('[data-models-count]', countText);

  const emptyEl = document.querySelector('[data-models-empty]');
  if (emptyEl) emptyEl.hidden = visibleCards.length > 0;
}

async function refresh() {
  let routability = null;
  const [routRes, routerRes, cardRes] = await Promise.allSettled([
    getJson(ROUTABILITY_URL),
    getJson(ROUTER_STATS_URL),
    rateCardCache ? Promise.resolve(rateCardCache) : getJson(RATE_CARD_URL),
  ]);

  if (routRes.status === 'fulfilled') routability = routRes.value;
  if (routerRes.status === 'fulfilled') routerStatsCache = routerRes.value;
  if (cardRes.status === 'fulfilled' && cardRes.value) rateCardCache = cardRes.value;

  if (!routability && !routerStatsCache) return; // keep prerendered HTML

  if (document.querySelector('[data-live-home-models]')) {
    setHtml('[data-live-home-models]', renderHomeModelRows(routability, rateCardCache, routerStatsCache));
    applyHomeFilter();
  }
  if (document.querySelector('[data-live-model-cards]')) {
    setHtml('[data-live-model-cards]', renderModelCards(routability, rateCardCache, routerStatsCache));
    applyModelsDirectoryFilters();
  }
  setText('[data-live-models-asof]', 'Live from the routability and router feeds. Updates every minute.');

  // Notify playground if present on homepage
  const unified = buildUnifiedCatalog({
    routability,
    routerStats: routerStatsCache,
    rateCard: rateCardCache,
    includeOffline: true,
  });
  window.dispatchEvent(new CustomEvent('malibu:models-updated', { detail: { items: unified } }));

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
  const searchInput = document.querySelector('[data-model-search]');
  const clearBtn = document.querySelector('[data-search-clear]');
  const liveToggle = document.querySelector('[data-live-only-toggle]');
  const sortSelect = document.querySelector('[data-model-sort]');
  const resetBtn = document.querySelector('[data-reset-model-filters]');

  if (!document.querySelector('[data-live-model-cards]')) return;

  // Read URL query filter (?filter=tee or ?pool=tee)
  const params = new URLSearchParams(window.location.search);
  const initialFilter = params.get('filter') || params.get('pool');
  if (initialFilter && filterBtns.some((b) => b.dataset.dirFilter === initialFilter)) {
    modelsState.filter = initialFilter;
  }

  function syncButtons() {
    filterBtns.forEach((b) => {
      b.setAttribute('aria-pressed', b.dataset.dirFilter === modelsState.filter ? 'true' : 'false');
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
    modelsState = { filter: 'all', query: '', liveOnly: false, sort: 'default' };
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
    const value = btn.getAttribute('data-copy-id');
    if (!value) return;
    const label = btn.querySelector('.copy-label');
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
      if (label) label.textContent = 'Copy ID';
    }, 1800);
  });
}

bindHomeFilters();
bindModelsDirectoryControls();
bindCopyButtons();
refresh();
setInterval(() => { if (!document.hidden) refresh(); }, POLL_MS);
