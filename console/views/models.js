import { authMode, ensureDemoToken, getMyPlan, getStatus, getDisplayRateCard, listModels, listPublicModels } from '../api.js';
import { memberDisplayNoteText } from '../../src/member-display-prices.mjs';
import {
  buildLiveModelsList,
  enrichCatalogWithLiveModels,
  formatContextWindow,
  formatReasoningEffortsLabel,
} from '../catalog-helpers.mjs';
import {
  DAILY_FREE_RESET_TEXT,
  freeModelLimitLabel,
  freeModelOpenTo,
  isFreeModelUnlocked,
  parseFreeAccessAccountStatus,
} from '../free-access-helpers.mjs';
import { modelDisplayName } from '../../j/network-routability.mjs';
import {
  buildPricingCatalog,
  canonicalCatalogId,
  compareModelsByDemand,
  compareModelsUncensoredFirst,
  listPrice,
  memberPriceMarkHtml,
  modelFamilyBadge,
  modelFamilyLogo,
  modelPageHref,
  neutralPriceLabel,
  unifiedModelMatchesFilter,
} from '../../src/models-data.mjs';
import { resolvePriceComparison } from '../../src/pricing-benchmarks.mjs';
import { applyTelemetry, fetchModelStats, renderTelemetryStrip } from '../../src/models-stats.mjs';
import { mountFrontierPanel } from '../../src/frontier-chart.mjs';

export const title = 'Models';

export function parseUsdNum(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return Infinity;
  const cleaned = raw.replace(/[^0-9.]/g, '');
  if (!cleaned) return Infinity;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : Infinity;
}

export function compareDefaultModels(a, b) {
  return compareModelsByDemand(a, b);
}

function teeShieldSvg() {
  return '<span class="pricing-tee-shield" title="NVIDIA TEE attested" aria-label="NVIDIA TEE attested">'
    + '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6l7-3z"/><polyline points="9 12 11 14 15 10"/>'
    + '</svg></span>';
}

function copyIconSvg() {
  return '<span class="copy-icon-stack" aria-hidden="true">'
    + '<svg class="icon-copy" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="5" width="9" height="9" rx="1.6"/><path d="M3 11H2.6A1.6 1.6 0 0 1 1 9.4V2.6A1.6 1.6 0 0 1 2.6 1h6.8A1.6 1.6 0 0 1 11 2.6V3"/></svg>'
    + '<svg class="icon-check" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5L6.5 12L13 4.5"/></svg>'
    + '</span>';
}

export function mount(root, { navigate, esc, toast }) {
  let activeFilter = 'all';
  let activeSort = 'default';
  let activeView = 'table';
  let searchQuery = '';
  let liveItems = [];
  let freeAccessStatus = null;
  let loaded = false;
  let modelStats = null;
  let frontierPanel = null;
  let disposed = false;
  // The note under the table that explains the "*" on member prices.
  let memberNote = '';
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

  function capabilityKeywordsFor(item) {
    const kws = [];
    if (isVisionModel(item)) kws.push('vision');
    if (hasTools(item)) kws.push('tools');
    if (hasCustomTools(item)) kws.push('custom tools');
    if (hasReasoning(item)) kws.push('reasoning');
    return kws;
  }

  function modelSpecsTitle(item) {
    const parts = [];
    if (item.maxContextTokens) parts.push(`Context: ${formatContextWindow(item.maxContextTokens)}`);
    if (item.maxOutputTokens) parts.push(`Max output: ${formatContextWindow(item.maxOutputTokens)}`);
    const caps = [];
    if (isVisionModel(item)) caps.push('Vision');
    if (hasTools(item)) caps.push('Tools');
    if (hasCustomTools(item)) caps.push('Custom tools');
    const efforts = reasoningEffortsFor(item);
    if (efforts.length) caps.push(formatReasoningEffortsLabel(efforts));
    else if (hasReasoning(item)) caps.push('Reasoning');
    if (caps.length) parts.push(caps.join(', '));
    return parts.join(' | ');
  }

  root.innerHTML = `
    <div class="home-top-bar">
      <p class="sub">Live models available to call right now, with discounted token pricing vs official APIs. Click any ID to copy or click a row for specs.</p>
      <div class="home-top-actions">
        <button class="btn ghost" type="button" data-go="balance">View Pricing (5% to 12% off 11 models with Member Tiers)</button>
        <button class="btn" type="button" data-go="balance">+ Add credits</button>
      </div>
    </div>
    <div class="c-models-controls">
      <div class="c-models-controls-top">
        <div class="c-models-search-wrap">
          <label for="c-model-search" class="sr-only">Search models by name, Request ID, weights repo, or license</label>
          <input id="c-model-search" type="search" data-search placeholder="Search model name, Request ID, weights repo, or license..." autocomplete="off" spellcheck="false" />
          <button type="button" class="c-models-search-clear" data-search-clear hidden aria-label="Clear search">Clear</button>
        </div>
        <div class="c-models-controls-right">
          <div class="c-view-toggle" role="group" aria-label="Models display view">
            <button type="button" class="c-view-btn" data-console-view="table" aria-pressed="true">Price list</button>
            <button type="button" class="c-view-btn" data-console-view="frontier" aria-pressed="false">Find best value</button>
          </div>
          <label for="c-model-sort" class="sr-only">Sort models</label>
          <select id="c-model-sort" class="c-models-sort-select" data-model-sort>
            <option value="default">Sort: Most used</option>
            <option value="uncensored-first">Sort: Uncensored &amp; live first</option>
            <option value="discount-desc">Sort: Biggest discount</option>
            <option value="price-asc">Sort: Lowest output price</option>
            <option value="price-in-asc">Sort: Lowest input price</option>
            <option value="vol-desc">Sort: Highest 24h volume (all traffic)</option>
          </select>
        </div>
      </div>
      <div class="c-models-filter-bar" role="group" aria-label="Filter models">
        <button type="button" class="c-filter-pill" data-dir-filter="all" aria-pressed="true">All <span data-dir-count="all">0</span></button>
        <button type="button" class="c-filter-pill" data-dir-filter="free" aria-pressed="false" hidden>Free <span data-dir-count="free">0</span></button>
        <button type="button" class="c-filter-pill" data-dir-filter="discounted" aria-pressed="false">Discounted <span data-dir-count="discounted">0</span></button>
        <button type="button" class="c-filter-pill" data-dir-filter="uncensored" aria-pressed="false">Uncensored <span data-dir-count="uncensored">0</span></button>
        <button type="button" class="c-filter-pill" data-dir-filter="tee" aria-pressed="false">TEE Attested <span data-dir-count="tee">0</span></button>
        <button type="button" class="c-filter-pill" data-dir-filter="router" aria-pressed="false">Malibu Router <span data-dir-count="router">0</span></button>
        <button type="button" class="c-filter-pill" data-dir-filter="apple_silicon" aria-pressed="false">Community Pool <span data-dir-count="apple_silicon">0</span></button>
        <button type="button" class="c-filter-pill" data-dir-filter="vision" aria-pressed="false">Vision <span data-dir-count="vision">0</span></button>
        <button type="button" class="c-filter-pill" data-dir-filter="tools" aria-pressed="false">Tools <span data-dir-count="tools">0</span></button>
        <button type="button" class="c-filter-pill" data-dir-filter="reasoning" aria-pressed="false">Reasoning <span data-dir-count="reasoning">0</span></button>
      </div>
    </div>
    <div data-free-usage-slot hidden></div>
    <div data-content class="c-models-empty">Loading live models and pricing...</div>
    <p class="c-member-note" data-member-price-note hidden></p>
    <p class="c-member-note">DeepSeek V4.1 Flash savings, up to 86%, compare with DeepSeek's peak API price, uncached. Its off-peak price is half.</p>`;

  const el = root.querySelector('[data-content]');
  const freeUsageSlot = root.querySelector('[data-free-usage-slot]');
  const noteEl = root.querySelector('[data-member-price-note]');
  const searchEl = root.querySelector('[data-search]');
  const clearBtn = root.querySelector('[data-search-clear]');
  const sortEl = root.querySelector('[data-model-sort]');
  const filterBtns = [...root.querySelectorAll('[data-dir-filter]')];
  const viewBtns = [...root.querySelectorAll('[data-console-view]')];

  function disposeFrontier() {
    if (frontierPanel) {
      frontierPanel.dispose();
      frontierPanel = null;
    }
  }

  function syncControls() {
    for (const btn of filterBtns) {
      btn.setAttribute('aria-pressed', btn.dataset.dirFilter === activeFilter ? 'true' : 'false');
    }
    for (const btn of viewBtns) {
      btn.setAttribute('aria-pressed', btn.dataset.consoleView === activeView ? 'true' : 'false');
    }
    if (sortEl) {
      sortEl.hidden = activeView === 'frontier';
    }
    if (clearBtn) {
      clearBtn.hidden = !searchQuery;
    }
  }

  function updateCounts(items, cmpMap) {
    const counts = {
      all: 0,
      free: 0,
      discounted: 0,
      uncensored: 0,
      tee: 0,
      router: 0,
      apple_silicon: 0,
      vision: 0,
      tools: 0,
      reasoning: 0,
    };
    for (const it of items) {
      counts.all += 1;
      if (it.freeAccess) counts.free += 1;
      const cmp = cmpMap.get(it);
      if (cmp && cmp.discountPct > 0) counts.discounted += 1;
      if (it.kind === 'uncensored') counts.uncensored += 1;
      if (it.tee) counts.tee += 1;
      if (it.source === 'router') counts.router += 1;
      if (it.source === 'apple_silicon') counts.apple_silicon += 1;
      if (isVisionModel(it)) counts.vision += 1;
      if (hasTools(it)) counts.tools += 1;
      if (hasReasoning(it)) counts.reasoning += 1;
    }
    for (const [key, val] of Object.entries(counts)) {
      const span = root.querySelector(`[data-dir-count="${key}"]`);
      if (span) span.textContent = String(val);
    }
    const freeFilterBtn = root.querySelector('[data-dir-filter="free"]');
    if (freeFilterBtn) freeFilterBtn.hidden = counts.free === 0;
    if (activeFilter === 'free' && counts.free === 0) {
      activeFilter = 'all';
      syncControls();
    }
  }

  function fmtPrice(cur, orig) {
    if (!cur) return '<span class="pricing-price-muted">-</span>';
    if (orig) return `<span class="pricing-price-pair"><s class="pricing-price-orig">${esc(orig)}</s><span class="pricing-price-sale">${esc(cur)}</span></span>`;
    return `<span class="pricing-price-main">${esc(cur)}</span>`;
  }

  function renderFreeUsageStrip() {
    if (!freeUsageSlot) return;
    if (activeView !== 'table' || activeFilter !== 'free' || !freeAccessStatus?.enabled) {
      freeUsageSlot.innerHTML = '';
      freeUsageSlot.hidden = true;
      return;
    }
    if (freeAccessStatus.entitled) {
      const stateClass = freeAccessStatus.isExhausted ? ' is-exhausted' : (freeAccessStatus.isWarn ? ' is-warn' : '');
      const remainingLabel = freeAccessStatus.isExhausted
        ? 'Daily cap reached'
        : `${freeAccessStatus.remainingToday} left`;
      freeUsageSlot.innerHTML = `<div class="free-usage-box free-usage-box--table${stateClass}" data-free-usage-bar>
        <div class="free-usage-head">
          <span class="free-usage-title">Today's free usage (${esc(freeAccessStatus.tierLabel)})</span>
          <span class="free-usage-counts">${freeAccessStatus.usedToday} / ${freeAccessStatus.dailyLimit} reqs used · ${esc(remainingLabel)} · resets ${DAILY_FREE_RESET_TEXT}</span>
        </div>
        <div class="free-usage-track" role="progressbar" aria-label="Daily free requests used" aria-valuenow="${freeAccessStatus.usedToday}" aria-valuemin="0" aria-valuemax="${freeAccessStatus.dailyLimit}">
          <div class="free-usage-fill${stateClass}" style="width:${freeAccessStatus.pct.toFixed(1)}%"></div>
        </div>
      </div>`;
    } else {
      freeUsageSlot.innerHTML = `<div class="free-usage-box free-usage-box--table free-usage-unentitled" data-free-usage-unentitled>
        <div class="free-usage-head">
          <span class="free-usage-title">Unlock Daily FREE Models</span>
          <span class="free-usage-counts">Sign in with GitHub or Google for Test Drive (25 reqs/day, no card). Add a $5+ deposit or activate a Starter Plan or Builder Plan for Entry Paid (100 reqs/day).</span>
        </div>
      </div>`;
    }
    freeUsageSlot.hidden = false;
  }

  function draw() {
    syncControls();
    const sourceItems = liveItems;
    const cmpMap = new Map();
    for (const it of sourceItems) {
      cmpMap.set(it, resolvePriceComparison(it.id, it.price, canonicalCatalogId));
    }
    updateCounts(sourceItems, cmpMap);

    const q = searchQuery.trim().toLowerCase();
    const filtered = sourceItems.filter((it) => {
      const cmp = cmpMap.get(it);
      if (activeFilter === 'vision' && !isVisionModel(it)) return false;
      if (activeFilter === 'tools' && !hasTools(it)) return false;
      if (activeFilter === 'reasoning' && !hasReasoning(it)) return false;
      if (activeFilter === 'discounted' && !(cmp && cmp.discountPct > 0)) return false;
      const baseFilter = ['vision', 'tools', 'reasoning', 'discounted'].includes(activeFilter) ? 'all' : activeFilter;
      if (!unifiedModelMatchesFilter(it, baseFilter, '', false)) return false;
      if (!q) return true;
      if (unifiedModelMatchesFilter(it, baseFilter, searchQuery, false)) return true;
      return capabilityKeywordsFor(it).some((kw) => kw.includes(q));
    });

    if (activeSort === 'default') {
      filtered.sort(compareDefaultModels);
    } else if (activeSort === 'uncensored-first') {
      filtered.sort(compareModelsUncensoredFirst);
    } else {
      filtered.sort((a, b) => {
        if (activeSort === 'discount-desc') {
          return (cmpMap.get(b)?.discountPct || 0) - (cmpMap.get(a)?.discountPct || 0);
        }
        if (activeSort === 'price-asc') {
          return parseUsdNum(a.price?.completion) - parseUsdNum(b.price?.completion);
        }
        if (activeSort === 'price-in-asc') {
          return parseUsdNum(a.price?.prompt) - parseUsdNum(b.price?.prompt);
        }
        if (activeSort === 'vol-desc') {
          return (Number(b.tokens24h) || 0) - (Number(a.tokens24h) || 0);
        }
        return 0;
      });
    }

    if (activeView === 'frontier') {
      el.className = 'c-frontier-wrap';
      if (!frontierPanel) {
        frontierPanel = mountFrontierPanel(el, {
          canonicalize: canonicalCatalogId,
          onResetFilters: () => {
            activeFilter = 'all';
            activeSort = 'default';
            searchQuery = '';
            if (searchEl) searchEl.value = '';
            if (sortEl) sortEl.value = 'default';
            syncControls();
            if (loaded) draw();
          },
          onShowTable: () => {
            activeView = 'table';
            disposeFrontier();
            syncControls();
            if (loaded) draw();
          },
          onCopy: (text) => toast?.(`Copied ${text}`),
          variant: 'console',
        });
      }
      frontierPanel.update({
        items: filtered.map((it) => {
          const inRate = parseUsdNum(it.price?.prompt);
          const outRate = parseUsdNum(it.price?.completion);
          return {
            id: it.id,
            name: it.name,
            href: modelPageHref(it),
            modality: it.modality || 'text',
            status: it.status,
            inRate: Number.isFinite(inRate) ? inRate : NaN,
            outRate: Number.isFinite(outRate) ? outRate : NaN,
          };
        }),
        telemetry: modelStats,
        filter: activeFilter,
        query: searchQuery,
      });
      if (noteEl) {
        noteEl.textContent = '';
        noteEl.hidden = true;
      }
      renderFreeUsageStrip();
      return;
    }

    disposeFrontier();
    renderFreeUsageStrip();

    if (!filtered.length) {
      el.className = 'c-models-empty';
      el.innerHTML = liveItems.length
        ? '<p>No live models match your current filter or search query.</p><button type="button" class="btn ghost" data-reset-model-filters>Reset filters</button>'
        : '<p>No live models are available right now.</p>';
      if (noteEl) {
        noteEl.textContent = '';
        noteEl.hidden = true;
      }
      return;
    }

    el.className = 'c-pricing-table-wrap';
    const liveIdMap = new Map();
    for (const it of liveItems) {
      if (it?.id) {
        liveIdMap.set(String(it.id).toLowerCase(), it);
        const canon = canonicalCatalogId(it.id);
        if (canon) liveIdMap.set(canon.toLowerCase(), it);
      }
    }
    el.innerHTML = `
      <table class="c-pricing-table" aria-label="Live models and discounted per-million-token pricing vs official APIs">
        <thead>
          <tr>
            <th scope="col">Model</th>
            <th scope="col" class="pricing-th-num">Input / 1M</th>
            <th scope="col" class="pricing-th-num">Output / 1M</th>
            <th scope="col" class="pricing-th-num">Cached input</th>
            <th scope="col" class="pricing-th-num">vs Official prices</th>
            <th scope="col" class="pricing-th-action"><span class="sr-only">Details</span></th>
          </tr>
        </thead>
        <tbody>
          ${filtered.map((item) => {
            const badge = modelFamilyBadge(item);
            const logo = modelFamilyLogo(item);
            const monogramHtml = logo
              ? `<span class="pricing-monogram pricing-monogram--logo" data-family="${esc(badge.family)}" aria-hidden="true"><img class="pricing-monogram-img${logo.lift ? ' bcl-logo-img--lift' : ''}" src="${esc(logo.src)}" alt="" width="18" height="18" loading="lazy" decoding="async" /></span>`
              : `<span class="pricing-monogram" data-family="${esc(badge.family)}" aria-hidden="true">${esc(badge.letter)}</span>`;
            const pageHref = modelPageHref(item);
            const cmp = cmpMap.get(item) || resolvePriceComparison(item.id, item.price, canonicalCatalogId);
            const showRef = cmp.discountPct > 0;
            const fallbackLabel = neutralPriceLabel(item);
            const discountHtml = showRef
              ? `<div class="pricing-discount-stack"><span class="pricing-discount-pill" title="vs ${esc(cmp.benchmarkBasis)}">-${cmp.discountPct}%</span></div>`
              : `<div class="pricing-discount-stack"><span class="pricing-neutral-pill">${esc(fallbackLabel)}</span></div>`;
            const liveDot = item.status === 'live'
              ? '<span class="pricing-live-dot" title="Live now" aria-label="Live now"></span>'
              : (item.status === 'busy'
                ? '<span class="pricing-busy-dot" title="Slots busy" aria-label="Slots busy"></span>'
                : '');
            const shield = item.tee ? teeShieldSvg() : '';
            const specsTitle = modelSpecsTitle(item);
            const freeAccess = item.freeAccess || null;
            const freeStatusActive = Boolean(freeAccess && freeAccessStatus?.enabled);
            const freeUnlocked = freeStatusActive
              ? (freeAccessStatus.entitled && isFreeModelUnlocked(freeAccess.minTier, freeAccessStatus.tier))
              : null;
            const freeBadgesHtml = freeAccess
              ? (freeStatusActive
                ? (freeUnlocked
                  ? `<span class="badge-free">FREE</span><span class="free-state-pill is-unlocked">Unlocked</span><span class="free-tier-pill">${freeAccessStatus.remainingToday} left today · ${freeAccessStatus.dailyLimit} reqs/day</span>`
                  : `<span class="badge-free">FREE</span><span class="free-state-pill is-locked">Locked</span><span class="free-req-pill">Requires ${esc(freeAccess.requirement)}</span>`)
                : `<span class="badge-free">FREE</span><span class="free-tier-pill">${esc(freeModelLimitLabel(freeAccess))}</span><span class="free-tier-pill">${esc(freeModelOpenTo(freeAccess))}</span>`)
              : '';
            const idControlHtml = freeStatusActive && !freeUnlocked
              ? `<span class="pricing-id-locked" title="Locked: requires ${esc(freeAccess.requirement)}"><code class="pricing-id-code">${esc(item.id)}</code><span class="pricing-id-locked-hint">Locked</span></span>`
              : `<button type="button" class="pricing-id-copy" data-copy-id="${esc(item.id)}" aria-label="Copy model ID ${esc(item.id)}" title="Click to copy model ID">
                      <code class="pricing-id-code">${esc(item.id)}</code>${copyIconSvg()}<span class="pricing-copied-tag" aria-hidden="true">Copied</span>
                    </button>`;
            const paidAltSlug = freeAccess?.paidAlternative || '';
            const paidAltTarget = paidAltSlug
              ? (liveIdMap.get(paidAltSlug.toLowerCase()) || liveIdMap.get(canonicalCatalogId(paidAltSlug).toLowerCase()) || null)
              : null;
            const paidAltHtml = paidAltSlug
              ? (paidAltTarget
                ? `<div class="free-model-meta"><span class="free-model-alt">Paid: <a class="linkish" href="${esc(modelPageHref(paidAltTarget))}">${esc(paidAltSlug)}</a></span></div>`
                : `<div class="free-model-meta"><span class="free-model-alt">Paid: <code>${esc(paidAltSlug)}</code></span></div>`)
              : '';
            return `<tr class="c-model-row pricing-row" data-model-href="${esc(pageHref)}"${freeStatusActive ? ` data-free-model-state="${freeUnlocked ? 'unlocked' : 'locked'}"` : ''}>
              <td class="pricing-cell-model" data-label="Model">
                <div class="pricing-model-cell-flex">
                  ${monogramHtml}
                  <div class="pricing-model-stack">
                    <div class="pricing-model-top">
                      <span class="pricing-model-name"><a class="pricing-row-link" href="${esc(pageHref)}"${specsTitle ? ` title="${esc(specsTitle)}"` : ''}>${esc(item.name)}</a>${memberPriceMarkHtml(item.price)}</span>
                      ${liveDot}${shield}${freeBadgesHtml}
                    </div>
                    ${idControlHtml}
                    ${paidAltHtml}
                    ${renderTelemetryStrip(item, modelStats, 'pricing-telemetry')}
                  </div>
                </div>
              </td>
              <td class="pricing-cell-num" data-label="Input / 1M">${fmtPrice(item.price?.prompt, showRef ? cmp.officialPrompt : null)}</td>
              <td class="pricing-cell-num" data-label="Output / 1M">${fmtPrice(item.price?.completion, showRef ? cmp.officialCompletion : null)}</td>
              <td class="pricing-cell-num" data-label="Cached input">${fmtPrice(item.price?.cached, showRef ? item.price?.originalCached : null)}</td>
              <td class="pricing-cell-num pricing-cell-discount" data-label="vs Official prices">${discountHtml}</td>
              <td class="pricing-cell-action"><a class="pricing-row-chevron" href="${esc(pageHref)}" aria-label="View ${esc(item.name)} details">›</a></td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>`;

    if (noteEl) {
      const showNote = Boolean(memberNote && filtered.some((it) => it.price?.memberDiscountBps));
      noteEl.textContent = showNote ? memberNote : '';
      noteEl.hidden = !showNote;
    }
  }

  async function load() {
    try {
      const isKeyAuth = authMode() === 'key';
      if (!isKeyAuth) await ensureDemoToken().catch(() => null);
      // Telemetry loads on its own so a slow /v1/stats/models never holds
      // the catalog: rows render with placeholders and are patched in place.
      fetchModelStats().then((stats) => {
        if (disposed || !stats) return;
        modelStats = stats;
        if (loaded) {
          if (activeView === 'frontier' && frontierPanel) frontierPanel.update({ telemetry: modelStats });
          else applyTelemetry(el, modelStats);
        }
      });
      // Guest/demo sessions scope /v1/models to the demo allowlist (hiding
      // routed and -free models), so use the public catalog for both the
      // table and the Frontier chart when no API key is active.
      const modelsPromise = isKeyAuth
        ? listModels()
        : listPublicModels().catch(() => listModels());
      let modelsFetchErr = null;
      const [routability, routerStats, rateCard, status, modelsResp, planData] = await Promise.all([
        fetch('/v1/stats/routability', { headers: { Accept: 'application/json' } }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        fetch('/v1/stats/router.json', { headers: { Accept: 'application/json' } }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
        getDisplayRateCard().catch(() => null),
        getStatus().catch(() => null),
        modelsPromise.catch((err) => {
          modelsFetchErr = err || new Error('Could not load live models.');
          return null;
        }),
        isKeyAuth ? getMyPlan().catch(() => null) : Promise.resolve(null),
      ]);
      if (disposed) return;
      if (modelsFetchErr) throw modelsFetchErr;
      freeAccessStatus = parseFreeAccessAccountStatus(planData);
      const rawLiveModels = Array.isArray(modelsResp)
        ? modelsResp
        : (Array.isArray(modelsResp?.data) ? modelsResp.data : null);
      if (!rawLiveModels) {
        throw new Error('Could not load live models.');
      }
      const addVisionId = (id) => {
        const raw = String(id || '').trim().toLowerCase();
        if (!raw) return;
        visionIds.add(raw);
        const canon = canonicalCatalogId(raw);
        if (canon) visionIds.add(canon);
      };
      visionIds.clear();
      for (const m of rawLiveModels) {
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
      memberNote = rateCard ? memberDisplayNoteText(rateCard) : '';
      const buildItems = (resp) => {
        const baseItems = buildPricingCatalog({ routability, routerStats, rateCard, liveModels: resp });
        const items = enrichCatalogWithLiveModels(baseItems, resp, canonicalCatalogId);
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
        return buildLiveModelsList({
          modelsResp: resp,
          enrichedPricedItems: items,
          canonicalize: canonicalCatalogId,
          modelDisplayName,
          allowCatalogFallback: false,
          routerStats,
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
        }).filter((item) => item && item.status !== 'off');
      };
      liveItems = buildItems(modelsResp);
      loaded = true;
      draw();
    } catch (e) {
      if (disposed) return;
      if (freeUsageSlot) {
        freeUsageSlot.innerHTML = '';
        freeUsageSlot.hidden = true;
      }
      el.className = 'c-models-empty err';
      el.innerHTML = `<p>${esc(e?.message || 'Could not load live models.')}</p><p style="margin-top:10px;"><button type="button" class="linkish" data-retry-models>Retry</button></p>`;
      if (noteEl) {
        noteEl.textContent = '';
        noteEl.hidden = true;
      }
    }
  }

  const onSearch = () => {
    searchQuery = searchEl.value || '';
    syncControls();
    if (loaded) draw();
  };
  const onSort = () => {
    activeSort = sortEl?.value || 'default';
    if (loaded) draw();
  };
  const onKeydown = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const active = document.activeElement;
    if (e.key === '/' && searchEl && active !== searchEl) {
      const tag = active?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active?.isContentEditable) return;
      if (document.querySelector('dialog[open], .modal-backdrop.open, [role="dialog"].open, [data-whats-new-root]:not([hidden])')) return;
      if (active?.closest?.('[role="dialog"], dialog[open]')) return;
      e.preventDefault();
      searchEl.focus();
    } else if (e.key === 'Escape' && active === searchEl && searchQuery) {
      searchQuery = '';
      searchEl.value = '';
      syncControls();
      if (loaded) draw();
    }
  };
  const onClick = (e) => {
    const retryBtn = e.target.closest('[data-retry-models]');
    if (retryBtn) {
      e.preventDefault();
      el.className = 'c-models-empty';
      el.textContent = 'Loading live models and pricing...';
      load();
      return;
    }
    const viewBtn = e.target.closest('[data-console-view]');
    if (viewBtn) {
      e.preventDefault();
      const nextView = viewBtn.dataset.consoleView === 'frontier' ? 'frontier' : 'table';
      if (nextView !== activeView) {
        activeView = nextView;
        if (activeView === 'table') disposeFrontier();
        syncControls();
        if (loaded) draw();
      }
      return;
    }
    const filterBtn = e.target.closest('[data-dir-filter]');
    if (filterBtn) {
      e.preventDefault();
      activeFilter = filterBtn.dataset.dirFilter || 'all';
      syncControls();
      if (loaded) draw();
      return;
    }
    const clearSearchBtn = e.target.closest('[data-search-clear]');
    if (clearSearchBtn) {
      e.preventDefault();
      searchQuery = '';
      if (searchEl) {
        searchEl.value = '';
        searchEl.focus();
      }
      syncControls();
      if (loaded) draw();
      return;
    }
    const resetBtn = e.target.closest('[data-reset-model-filters]');
    if (resetBtn) {
      e.preventDefault();
      activeFilter = 'all';
      activeSort = 'default';
      searchQuery = '';
      if (searchEl) searchEl.value = '';
      if (sortEl) sortEl.value = 'default';
      syncControls();
      if (loaded) draw();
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
      const selection = window.getSelection?.();
      if (selection && String(selection).trim().length > 0) return;
      const href = row.dataset.modelHref;
      if (!href) return;
      if (e.metaKey || e.ctrlKey) window.open(href, '_blank', 'noopener');
      else window.location.assign(href);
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
  sortEl?.addEventListener('change', onSort);
  document.addEventListener('keydown', onKeydown);
  root.addEventListener('click', onClick);
  load();

  return () => {
    disposed = true;
    disposeFrontier();
    searchEl.removeEventListener('input', onSearch);
    sortEl?.removeEventListener('change', onSort);
    document.removeEventListener('keydown', onKeydown);
    root.removeEventListener('click', onClick);
  };
}
