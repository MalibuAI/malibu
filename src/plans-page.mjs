import {
  MEMBER_COVERED_MODELS,
  MEMBER_TIERS,
  MEMBER_TIER_WINDOW_DAYS,
  WHOLESALE_MODELS,
  WHOLESALE_TIERS,
  WORKLOAD_PRESETS,
  blendedRatePerMillion,
  computeMemberSavings,
  computeTokenPower,
  discountedRate,
  formatBlendedUsd,
  formatCompactTokens,
  formatDiscountBpsPct,
  formatMemberUsdRate,
  normalizeMemberTiersCatalog,
} from './plans-data.mjs';
import { buildDemandRankMap, normalizeDemandKey } from './demand-rank.mjs';
import { appendAttributionParams } from './referral-attribution.mjs';

export {
  MEMBER_COVERED_MODELS,
  MEMBER_TIERS,
  MEMBER_TIER_WINDOW_DAYS,
  WHOLESALE_MODELS,
  WHOLESALE_TIERS,
  WORKLOAD_PRESETS,
  blendedRatePerMillion,
  computeMemberSavings,
  computeTokenPower,
  discountedRate,
  formatBlendedUsd,
  formatCompactTokens,
  formatDiscountBpsPct,
  formatMemberUsdRate,
  normalizeMemberTiersCatalog,
};

// Dec 2026 published PAYG rate snapshot (USD per 1M tokens) for the /plans/
// estimator and SSR table; live billing applies your tier discount to current PAYG rates.
export const MEMBER_RATE_CARD_SNAPSHOT = Object.freeze({
  'deepseek/deepseek-v4.1-flash-1214': Object.freeze({ in: 0.099, out: 0.395, cached: 0.002 }),
  'deepseek/deepseek-v4.1-flash-1214-uncensored': Object.freeze({ in: 0.140, out: 0.480, cached: 0.024 }),
  'z-ai/glm-5.3': Object.freeze({ in: 0.550, out: 2.150, cached: 0.090 }),
  'zai-org/glm-5.3-uncensored': Object.freeze({ in: 1.290, out: 2.690, cached: 0.200 }),
  'qwen-4-35b-a3b-uncensored': Object.freeze({ in: 0.120, out: 0.720, cached: 0.030 }),
  'deepseek/deepseek-v4-pro-0813': Object.freeze({ in: 1.200, out: 2.450, cached: 0.120 }),
  'gpt-6-astra': Object.freeze({ in: 4.190, out: 20.950, cached: 0.420 }),
  'gpt-6.2-astra': Object.freeze({ in: 3.890, out: 19.490, cached: 0.290 }),
  'gpt-6.1-sol': Object.freeze({ in: 1.090, out: 3.790, cached: 0.100 }),
  'gpt-6.2-sol': Object.freeze({ in: 1.150, out: 2.690, cached: 0.100 }),
  'x-ai/grok-4.7': Object.freeze({ in: 2.490, out: 7.490, cached: 0.650 }),
});

export function appendAttributionToBalanceHref(href, search = '') {
  const raw = String(href || '');
  if (!raw.startsWith('/console/balance/')) return raw;
  return appendAttributionParams(raw, search);
}

export function buildPlanCheckoutHref(planId, search = '') {
  const base = `/console/balance/?plan=${encodeURIComponent(String(planId || ''))}`;
  return appendAttributionToBalanceHref(base, search);
}

function escapeText(value) {
  return String(value ?? '').replace(/[&<>"]/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
  }[ch]));
}

function initMemberCalculator(liveTiers = null) {
  const tierBtns = [...document.querySelectorAll('[data-calc-tier]')];
  const workloadBtns = [...document.querySelectorAll('[data-calc-workload]')];
  const modelSelect = document.getElementById('calc-model-select');
  const modelBtns = [...document.querySelectorAll('[data-calc-model]')];
  if (!tierBtns.length || !workloadBtns.length || (!modelSelect && !modelBtns.length)) return null;

  const memberTokensEl = document.getElementById('calc-member-tokens');
  const memberMetaEl = document.getElementById('calc-member-meta');
  const paygTokensEl = document.getElementById('calc-payg-tokens');
  const paygMetaEl = document.getElementById('calc-payg-meta');
  const savingsPillEl = document.getElementById('calc-multiplier');
  const equivEl = document.getElementById('calc-equiv');
  const creditBudgetEl = document.getElementById('calc-credit-budget');
  const extraTokensEl = document.getElementById('calc-extra-tokens');
  const memberBarEl = document.getElementById('calc-bar-member');
  const paygBarEl = document.getElementById('calc-bar-payg');
  const footnoteEl = document.getElementById('calc-mix-footnote');
  const ctaEl = document.getElementById('calc-activate-cta');

  let tiers = Array.isArray(liveTiers) && liveTiers.length ? liveTiers : MEMBER_TIERS;
  let state = {
    tierId: 'builder',
    workloadId: 'coding',
    modelId: modelSelect?.value || MEMBER_COVERED_MODELS[0].apiId,
  };

  const syncPressed = () => {
    for (const btn of tierBtns) {
      btn.setAttribute('aria-pressed', String(btn.dataset.calcTier === state.tierId));
    }
    for (const btn of workloadBtns) {
      btn.setAttribute('aria-pressed', String(btn.dataset.calcWorkload === state.workloadId));
    }
    for (const btn of modelBtns) {
      btn.setAttribute('aria-pressed', String(btn.dataset.calcModel === state.modelId));
    }
    if (modelSelect && modelSelect.value !== state.modelId) {
      modelSelect.value = state.modelId;
    }
  };

  const render = () => {
    const paygRates = MEMBER_RATE_CARD_SNAPSHOT[state.modelId]
      || MEMBER_RATE_CARD_SNAPSHOT['deepseek/deepseek-v4.1-flash-1214'];
    const res = computeMemberSavings({ ...state, tiers, paygRates });
    if (memberTokensEl) memberTokensEl.textContent = `${formatCompactTokens(res.memberTokens)} tokens`;
    if (memberMetaEl) {
      memberMetaEl.textContent = `${res.tier.shortName} (${res.discountLabel} off) · ${formatBlendedUsd(res.memberBlendedPerM)} / 1M blended`;
    }
    if (paygTokensEl) paygTokensEl.textContent = `${formatCompactTokens(res.paygTokens)} tokens`;
    if (paygMetaEl) {
      paygMetaEl.textContent = `Standard PAYG · ${formatBlendedUsd(res.paygBlendedPerM)} / 1M blended`;
    }
    if (savingsPillEl) {
      savingsPillEl.textContent = `${res.discountLabel} off live PAYG`;
    }
    if (equivEl) {
      equivEl.textContent = `$${res.paygEquivUsd.toFixed(2)} of tokens for $${res.budgetUsd}`;
    }
    if (creditBudgetEl) {
      creditBudgetEl.textContent = `$${res.budgetUsd} non-expiring universal credits`;
    }
    if (extraTokensEl) {
      extraTokensEl.textContent = `+${formatCompactTokens(res.extraTokens)} extra tokens (+$${res.savedValueUsd.toFixed(2)} value)`;
    }
    const maxTokens = Math.max(res.memberTokens, res.paygTokens, 1);
    if (memberBarEl) {
      memberBarEl.style.width = `${Math.max(4, Math.min(100, (res.memberTokens / maxTokens) * 100)).toFixed(1)}%`;
    }
    if (paygBarEl) {
      paygBarEl.style.width = `${Math.max(4, Math.min(100, (res.paygTokens / maxTokens) * 100)).toFixed(1)}%`;
    }
    if (footnoteEl) {
      const promptPct = Math.round(res.workload.promptPct * 100);
      const completionPct = Math.round(res.workload.completionPct * 100);
      const mix = res.workload.cachedPct
        ? `${res.workload.mixText}`
        : `${promptPct}% prompt / ${completionPct}% completion, no cache hits`;
      footnoteEl.textContent = `${mix} on ${res.model.name} (${res.model.apiId}). Live PAYG rate ${formatMemberUsdRate(res.paygRates.in)} / ${formatMemberUsdRate(res.paygRates.out)} per 1M. 100% of deposit stays spendable forever.`;
    }
    if (ctaEl) {
      const search = typeof window !== 'undefined' ? window.location.search : '';
      ctaEl.setAttribute('href', buildPlanCheckoutHref(res.tier.id, search));
      ctaEl.textContent = `Deposit $${res.budgetUsd} (${res.tier.shortName}) →`;
    }
  };

  for (const btn of tierBtns) {
    btn.addEventListener('click', () => {
      state = { ...state, tierId: btn.dataset.calcTier || 'builder' };
      syncPressed();
      render();
    });
  }
  for (const btn of workloadBtns) {
    btn.addEventListener('click', () => {
      state = { ...state, workloadId: btn.dataset.calcWorkload || 'coding' };
      syncPressed();
      render();
    });
  }
  for (const btn of modelBtns) {
    btn.addEventListener('click', () => {
      state = { ...state, modelId: btn.dataset.calcModel || MEMBER_COVERED_MODELS[0].apiId };
      syncPressed();
      render();
    });
  }
  if (modelSelect) {
    modelSelect.addEventListener('change', () => {
      state = { ...state, modelId: modelSelect.value || MEMBER_COVERED_MODELS[0].apiId };
      syncPressed();
      render();
    });
  }

  syncPressed();
  render();

  return {
    updateTiers(nextTiers) {
      if (Array.isArray(nextTiers) && nextTiers.length) {
        tiers = nextTiers;
        for (const btn of tierBtns) {
          const match = tiers.find((t) => t.id === btn.dataset.calcTier);
          if (match) btn.textContent = `$${match.priceUsd} · ${match.shortName} (${match.discountLabel})`;
        }
        render();
      }
    },
  };
}

export function sortMemberModelsByDemand(models, routerStats = null) {
  const list = Array.isArray(models) ? models : [];
  if (!list.length) return [];
  const rankMap = buildDemandRankMap(routerStats);
  if (!rankMap.size) return [...list];
  const lookupRank = (m) => {
    const candidates = [m?.apiId, m?.slug];
    for (const c of candidates) {
      const raw = String(c || '').trim().toLowerCase();
      if (!raw) continue;
      if (rankMap.has(raw)) return rankMap.get(raw);
      const norm = normalizeDemandKey(raw);
      if (norm && rankMap.has(norm)) return rankMap.get(norm);
    }
    return null;
  };
  return list
    .map((m, idx) => ({ m, idx, rank: lookupRank(m) }))
    .sort((a, b) => {
      if (a.rank != null || b.rank != null) {
        if (a.rank == null) return 1;
        if (b.rank == null) return -1;
        if (a.rank !== b.rank) return a.rank - b.rank;
      }
      return a.idx - b.idx;
    })
    .map((x) => x.m);
}

const MODEL_CHECK_SVG = '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3.5 8.5 L6.5 11.5 L12.5 4.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function formatTierCardModelName(name) {
  const safe = escapeText(name);
  return safe.replace(/^(GPT-\d+(?:\.\d+)?)\b/, '<span class="plans-nowrap">$1</span>');
}

export function renderTierCardModelsSectionHtml(models, routerStats = null) {
  const sorted = sortMemberModelsByDemand(models, routerStats);
  if (!sorted.length) return '';
  const top = sorted.slice(0, 4);
  const rest = sorted.slice(4);
  const renderItems = (items) => items.map((m) => `<li>
                ${MODEL_CHECK_SVG}
                <span>${formatTierCardModelName(m.name)}</span>
              </li>`).join('\n              ');
  const topHtml = `<ul class="plans-card-list plans-card-list--models" aria-label="Top covered models">
              ${renderItems(top)}
            </ul>`;
  if (!rest.length) return topHtml;
  return `${topHtml}
            <details class="plans-models-more" data-models-more>
              <summary><span class="plans-models-more-closed">+ ${rest.length} more covered models</span><span class="plans-models-more-open">Show fewer models</span><svg class="plans-models-more-chevron" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M3 4.5 L6 7.5 L9 4.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></summary>
              <ul class="plans-card-list plans-card-list--models" aria-label="More covered models">
                ${renderItems(rest)}
              </ul>
            </details>`;
}

export function renderCalcModelOptionsHtml(models, routerStats = null) {
  const sorted = sortMemberModelsByDemand(models, routerStats);
  if (!sorted.length) return '';
  return sorted.map((m) => {
    const payg = m.payg || MEMBER_RATE_CARD_SNAPSHOT[m.apiId] || null;
    const label = payg
      ? `${m.name} (${formatMemberUsdRate(payg.in)} / ${formatMemberUsdRate(payg.out)})`
      : m.name;
    return `<option value="${escapeText(m.apiId)}">${escapeText(label)}</option>`;
  }).join('\n              ');
}

export function renderMemberRateRowsHtml(models, tiers = MEMBER_TIERS, routerStats = null) {
  const list = sortMemberModelsByDemand(models, routerStats);
  const byId = new Map((Array.isArray(tiers) ? tiers : MEMBER_TIERS).map((t) => [t.id, t]));
  const starter = byId.get('starter') || MEMBER_TIERS[0];
  const builder = byId.get('builder') || MEMBER_TIERS[1];
  const pro = byId.get('pro') || MEMBER_TIERS[2];
  const max = byId.get('max') || MEMBER_TIERS[3];

  const rowsHtml = list.map((m) => {
    const payg = m.payg || MEMBER_RATE_CARD_SNAPSHOT[m.apiId] || null;
    if (!payg) {
      return `<tr>
        <td>
          <strong>${escapeText(m.name)}</strong>
          <span class="plans-rate-sub">${escapeText(m.apiId)}</span>
        </td>
        <td><span class="plans-rate">Live PAYG</span></td>
        <td><span class="plans-savings-pill">-${escapeText(formatDiscountBpsPct(starter.discountBps))}</span></td>
        <td><span class="plans-savings-pill">-${escapeText(formatDiscountBpsPct(builder.discountBps))}</span></td>
        <td><span class="plans-savings-pill">-${escapeText(formatDiscountBpsPct(pro.discountBps))}</span></td>
        <td class="plans-col-max"><span class="plans-savings-pill">-${escapeText(formatDiscountBpsPct(max.discountBps))}</span></td>
      </tr>`;
    }
    const fmtPair = (bps) => `${formatMemberUsdRate(discountedRate(payg.in, bps))} / ${formatMemberUsdRate(discountedRate(payg.out, bps))}`;
    return `<tr>
      <td>
        <strong><a href="/models/${encodeURIComponent(m.slug)}/" class="plans-model-link">${escapeText(m.name)}</a></strong>
        <span class="plans-rate-sub">${escapeText(m.apiId)}</span>
      </td>
      <td><span class="plans-rate">${escapeText(fmtPair(0))}</span></td>
      <td><span class="plans-rate">${escapeText(fmtPair(starter.discountBps))}</span></td>
      <td><span class="plans-rate">${escapeText(fmtPair(builder.discountBps))}</span></td>
      <td><span class="plans-rate">${escapeText(fmtPair(pro.discountBps))}</span></td>
      <td class="plans-col-max"><span class="plans-rate">${escapeText(fmtPair(max.discountBps))}</span></td>
    </tr>`;
  }).join('');

  const claudeRow = `<tr class="plans-rate-row-excluded">
    <td>
      <strong>Claude models &amp; TEE routes</strong>
      <span class="plans-rate-sub plans-rate-sub--sans">Excluded from member discounts</span>
    </td>
    <td><span class="plans-rate">Standard PAYG</span></td>
    <td><span class="plans-rate-muted">PAYG</span></td>
    <td><span class="plans-rate-muted">PAYG</span></td>
    <td><span class="plans-rate-muted">PAYG</span></td>
    <td class="plans-col-max"><span class="plans-rate-muted">PAYG</span></td>
  </tr>`;

  return `${rowsHtml}${claudeRow}`;
}

function hydrateRateTable(live, routerStats = null) {
  const tbody = document.getElementById('member-rate-tbody');
  if (!tbody || !live?.models?.length || !live?.tiers?.length) return;
  const byId = new Map(live.tiers.map((t) => [t.id, t]));
  const starter = byId.get('starter') || MEMBER_TIERS[0];
  const builder = byId.get('builder') || MEMBER_TIERS[1];
  const pro = byId.get('pro') || MEMBER_TIERS[2];
  const max = byId.get('max') || MEMBER_TIERS[3];

  const setTh = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };
  setTh('th-starter', `Starter (${formatDiscountBpsPct(starter.discountBps)})`);
  setTh('th-builder', `Builder (${formatDiscountBpsPct(builder.discountBps)})`);
  setTh('th-pro', `Pro (${formatDiscountBpsPct(pro.discountBps)})`);
  setTh('th-max', `Max (${formatDiscountBpsPct(max.discountBps)})`);

  tbody.innerHTML = renderMemberRateRowsHtml(live.models, live.tiers, routerStats);
}

function reorderCalculatorSelect(models, routerStats = null) {
  const select = document.getElementById('calc-model-select');
  if (!select || !Array.isArray(models) || !models.length) return;
  if (document.activeElement === select) return;
  const sorted = sortMemberModelsByDemand(models, routerStats);
  if (!sorted.length) return;
  const optionsByValue = new Map([...select.options].map((opt) => [opt.value, opt]));
  const currentVal = select.value;
  for (const m of sorted) {
    const opt = optionsByValue.get(m.apiId);
    if (opt) select.appendChild(opt);
  }
  if (currentVal && optionsByValue.has(currentVal)) {
    select.value = currentVal;
  }
}

function bindTierCardModelToggles() {
  // Every tier covers the same models, so a "more models" toggle opens and
  // closes the toggles of the cards in the same grid row, keeping that row the
  // same height. Cards in other rows (2-column tablets, stacked phones) are
  // left alone, so a tap never moves the card the reader is looking at.
  // offsetTop ignores the featured card's translateY lift.
  const rowOf = (toggle) => toggle.closest('.plans-tier-card')?.offsetTop ?? NaN;
  document.querySelectorAll('details[data-models-more]').forEach((toggle) => {
    if (toggle.dataset.toggleBound) return;
    toggle.dataset.toggleBound = '1';
    toggle.addEventListener('toggle', () => {
      const row = rowOf(toggle);
      document.querySelectorAll('details[data-models-more]').forEach((other) => {
        if (other === toggle || other.open === toggle.open) return;
        if (Math.abs(rowOf(other) - row) < 2) other.open = toggle.open;
      });
    });
  });
}

function hydrateTierCardLists(models, routerStats = null) {
  if (!Array.isArray(models) || !models.length) return;
  const html = renderTierCardModelsSectionHtml(models, routerStats);
  if (!html) return;
  const regions = document.querySelectorAll('[data-tier-models-region]');
  if (!regions.length) return;
  regions.forEach((region) => {
    const wasOpen = Boolean(region.querySelector('details[data-models-more]')?.open);
    region.innerHTML = html;
    if (wasOpen) {
      const nextDetails = region.querySelector('details[data-models-more]');
      if (nextDetails) nextDetails.open = true;
    }
  });
  bindTierCardModelToggles();
}

function orderModelsLikeSsr(models) {
  const list = Array.isArray(models) ? models : [];
  if (!list.length || typeof document === 'undefined') return { ordered: [...list], sameSet: false };
  const ssrIds = [...document.querySelectorAll('#member-rate-tbody tr:not(.plans-rate-row-excluded) .plans-rate-sub')]
    .map((el) => String(el.textContent || '').trim())
    .filter(Boolean);
  if (!ssrIds.length) return { ordered: [...list], sameSet: false };
  const ssrIndex = new Map(ssrIds.map((id, idx) => [id, idx]));
  const ordered = list
    .map((m, idx) => ({ m, idx, ssrPos: ssrIndex.has(m.apiId) ? ssrIndex.get(m.apiId) : Infinity }))
    .sort((a, b) => (a.ssrPos !== b.ssrPos ? a.ssrPos - b.ssrPos : a.idx - b.idx))
    .map((x) => x.m);
  const sameSet = ssrIds.length === list.length && ordered.every((m, idx) => m.apiId === ssrIds[idx]);
  return { ordered, sameSet };
}

async function hydrateLiveMemberTiers(calc) {
  try {
    const catalogRes = await fetch('/api/mp/v1/plans/catalog', { headers: { Accept: 'application/json' } });
    if (!catalogRes.ok) return;
    const data = await catalogRes.json();
    const live = normalizeMemberTiersCatalog(data);
    if (!live) return;

    const countEl = document.getElementById('member-model-count');
    if (countEl) countEl.textContent = String(live.models.length);
    const windowEl = document.getElementById('member-window-days');
    if (windowEl) windowEl.textContent = String(live.windowDays);

    for (const t of live.tiers) {
      const pctEl = document.querySelector(`[data-tier-discount="${t.id}"]`);
      if (pctEl) pctEl.textContent = `${t.discountLabel} off`;
      const minEl = document.querySelector(`[data-tier-deposit="${t.id}"]`);
      if (minEl) minEl.textContent = `$${t.priceUsd}`;
    }

    const { ordered: ssrOrdered, sameSet } = orderModelsLikeSsr(live.models);
    const currentOrder = ssrOrdered.map((m) => m.apiId).join(',');
    hydrateRateTable({ ...live, models: ssrOrdered }, null);
    if (!sameSet) {
      hydrateTierCardLists(ssrOrdered, null);
    }
    calc?.updateTiers(live.tiers);

    fetch('/v1/stats/router.json', { headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((routerStats) => {
        if (!routerStats) return;
        const nextOrder = sortMemberModelsByDemand(live.models, routerStats).map((m) => m.apiId).join(',');
        if (nextOrder === currentOrder) return;
        hydrateRateTable(live, routerStats);
        hydrateTierCardLists(live.models, routerStats);
        reorderCalculatorSelect(live.models, routerStats);
      })
      .catch(() => {});
  } catch {
    // Keep SSR Member Tiers view if the live catalog cannot be fetched.
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const pageSearch = window.location.search || '';
  if (pageSearch) {
    document.querySelectorAll('a[href^="/console/balance/"]').forEach((link) => {
      const current = link.getAttribute('href');
      const next = appendAttributionToBalanceHref(current, pageSearch);
      if (next !== current) link.setAttribute('href', next);
    });
  }
  bindTierCardModelToggles();
  const calc = initMemberCalculator();
  hydrateLiveMemberTiers(calc);
}
