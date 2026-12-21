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
import { appendAttributionParams } from './referral-attribution.mjs';
import { loadRateCard } from './rate-card-source.mjs';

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

// Dec 2026 published PAYG rate snapshot (USD per 1M tokens). It is only the
// server-rendered fallback for the /plans/ table and calculator: the page
// replaces it with the live rate card (memberPaygRatesFromRateCard) and labels
// it as a snapshot while the live card is unavailable. Billing always applies
// your tier discount to current PAYG rates.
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

// Highest PAYG rate (USD per 1M tokens) /plans/ will show from the live card.
// A row above it is treated as broken and left out rather than displayed.
const MAX_PLAUSIBLE_USD_PER_MTOK = 1000;

function usdPerMtokFromCredits(credits, usdPerMillionCredits) {
  if (credits === null || credits === undefined || credits === '') return NaN;
  const n = Number(credits);
  if (!Number.isFinite(n) || n < 0) return NaN;
  const usd = (n * usdPerMillionCredits) / 1_000_000;
  return usd <= MAX_PLAUSIBLE_USD_PER_MTOK ? usd : NaN;
}

// memberPaygRatesFromRateCard(rateCard, modelIds) maps each covered model to
// its live PAYG rates in USD per 1M tokens ({ in, out, cached }), read from
// the public rate card (credits per 1M tokens / 1e6, scaled by
// usd_per_million_credits). Models without a usable row are left out, so the
// caller shows them as "Live PAYG" instead of a stale price. A row without a
// usable cache-hit rate bills cached input at the prompt rate.
export function memberPaygRatesFromRateCard(rateCard, modelIds = MEMBER_COVERED_MODELS.map((m) => m.apiId)) {
  const out = {};
  const rows = rateCard && typeof rateCard === 'object' ? rateCard.rows : null;
  if (!rows || typeof rows !== 'object') return out;
  const rawScale = rateCard.usd_per_million_credits;
  const scale = rawScale === null || rawScale === undefined ? 1 : Number(rawScale);
  if (!Number.isFinite(scale) || scale <= 0) return out;
  const own = (key) => (Object.prototype.hasOwnProperty.call(rows, key) ? rows[key] : null);
  for (const rawId of modelIds || []) {
    const id = String(rawId || '').trim();
    if (!id) continue;
    const row = own(id) || own(id.toLowerCase());
    if (!row || typeof row !== 'object') continue;
    const inRate = usdPerMtokFromCredits(row.prompt_rate_per_mtok, scale);
    const outRate = usdPerMtokFromCredits(row.completion_rate_per_mtok, scale);
    if (!(inRate > 0) || !(outRate > 0)) continue;
    const cachedRaw = usdPerMtokFromCredits(row.prompt_cache_hit_rate_per_mtok, scale);
    const cached = Number.isFinite(cachedRaw) && cachedRaw <= inRate ? cachedRaw : inRate;
    out[id] = Object.freeze({ in: inRate, out: outRate, cached });
  }
  return out;
}

// memberTiersCatalogState(catalog) reads the live plans catalog the same way
// Console Billing does: 'on' when it carries usable member tiers, 'off' only
// when it clearly reports member tiers switched off (no usable member_tiers,
// but the legacy plans list is present), and 'unknown' for a failed fetch or
// an unavailable, empty or malformed body. 'unknown' keeps the rendered page.
export function memberTiersCatalogState(catalog) {
  if (!catalog || typeof catalog !== 'object' || Array.isArray(catalog) || catalog.unavailable) return 'unknown';
  if (normalizeMemberTiersCatalog(catalog)) return 'on';
  return Array.isArray(catalog.plans) ? 'off' : 'unknown';
}

// Tiers in ascending deposit order, for table columns and calculator pills.
export function sortTiersByDeposit(tiers) {
  return [...(Array.isArray(tiers) ? tiers : [])].sort((a, b) => Number(a.priceUsd) - Number(b.priceUsd));
}

// Member rate card head: Model, Malibu PAYG, then one column per live tier.
// The largest tier keeps the highlighted column styling.
export function renderMemberRateHeadHtml(tiers) {
  const list = sortTiersByDeposit(tiers);
  const cols = list.map((t, i) => {
    const cls = i === list.length - 1 ? ' class="plans-col-max"' : '';
    return `<th scope="col"${cls}>${escapeText(t.shortName)} (${escapeText(formatDiscountBpsPct(t.discountBps))})</th>`;
  }).join('');
  return `<tr><th scope="col">Model</th><th scope="col">Malibu PAYG</th>${cols}</tr>`;
}

// Member rate card body. rates maps apiId -> { in, out } in USD per 1M
// tokens; a model with no rate shows "Live PAYG" and its tier discounts.
export function renderMemberRateBodyHtml(models, tiers, rates = {}) {
  const list = sortTiersByDeposit(tiers);
  const lastIdx = list.length - 1;
  const cell = (i, inner) => `<td${i === lastIdx ? ' class="plans-col-max"' : ''}>${inner}</td>`;
  const rowsHtml = (models || []).map((m) => {
    const payg = rates && Object.prototype.hasOwnProperty.call(rates, m.apiId) ? rates[m.apiId] : null;
    const name = m.slug
      ? `<a href="/models/${encodeURIComponent(m.slug)}/" class="plans-model-link">${escapeText(m.name)}</a>`
      : escapeText(m.name);
    const head = `<td>
        <strong>${name}</strong>
        <span class="plans-rate-sub">${escapeText(m.apiId)}</span>
      </td>`;
    if (!payg) {
      const pills = list.map((t, i) => cell(i, `<span class="plans-savings-pill">-${escapeText(formatDiscountBpsPct(t.discountBps))}</span>`)).join('');
      return `<tr>${head}<td><span class="plans-rate">Live PAYG</span></td>${pills}</tr>`;
    }
    const fmtPair = (bps) => `${formatMemberUsdRate(discountedRate(payg.in, bps))} / ${formatMemberUsdRate(discountedRate(payg.out, bps))}`;
    const tierCells = list.map((t, i) => cell(i, `<span class="plans-rate">${escapeText(fmtPair(t.discountBps))}</span>`)).join('');
    return `<tr>${head}<td><span class="plans-rate">${escapeText(fmtPair(0))}</span></td>${tierCells}</tr>`;
  }).join('');
  const excludedCells = list.map((t, i) => cell(i, '<span class="plans-rate-muted">PAYG</span>')).join('');
  const excludedRow = `<tr class="plans-rate-row-excluded">
    <td>
      <strong>Claude models &amp; TEE routes</strong>
      <span class="plans-rate-sub plans-rate-sub--sans">Excluded from member discounts</span>
    </td>
    <td><span class="plans-rate">Standard PAYG</span></td>${excludedCells}</tr>`;
  return `${rowsHtml}${excludedRow}`;
}

// Calculator tier pills, one per live tier.
export function renderCalcTierButtonsHtml(tiers, selectedId) {
  return sortTiersByDeposit(tiers).map((t) => (
    `<button type="button" data-calc-tier="${escapeText(t.id)}" aria-pressed="${t.id === selectedId ? 'true' : 'false'}">$${escapeText(t.priceUsd)} · ${escapeText(t.shortName)} (${escapeText(t.discountLabel)})</button>`
  )).join('');
}

// Neutral /plans/ state for when member tiers are switched off: hide every
// [data-member-tiers-only] block (tier cards and deposit buttons, calculator,
// member rate card, FAQ, closing CTA), show the [data-member-tiers-off]
// notice, and drop the discount claim from the heading and the title.
export const MEMBER_TIERS_OFF_TITLE = 'Malibu Plans · Pay-as-you-go credits that never expire';

export function applyMemberTiersOff(doc) {
  if (!doc) return;
  doc.documentElement?.setAttribute('data-member-tiers', 'off');
  for (const el of doc.querySelectorAll('[data-member-tiers-only]')) el.hidden = true;
  for (const el of doc.querySelectorAll('[data-member-tiers-off]')) el.hidden = false;
  for (const el of doc.querySelectorAll('[data-member-tiers-off-text]')) {
    el.textContent = el.getAttribute('data-member-tiers-off-text') || '';
  }
  doc.title = MEMBER_TIERS_OFF_TITLE;
}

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

// Snapshot fallback for one model, used only while the live card has no
// usable row for it (the footnote then says so).
function snapshotRatesFor(modelId) {
  return MEMBER_RATE_CARD_SNAPSHOT[modelId]
    || MEMBER_RATE_CARD_SNAPSHOT['deepseek/deepseek-v4.1-flash-1214'];
}

// "GLM 5.3 ($0.550 / $2.150)" -> "GLM 5.3 ($0.600 / $2.200)" for live rates
// { in, out } in USD per 1M tokens.
export function withPriceLabel(label, rates) {
  const name = String(label || '').replace(/\s*\(\$[^)]*\)\s*$/, '').trim();
  return `${name} (${formatMemberUsdRate(rates.in)} / ${formatMemberUsdRate(rates.out)})`;
}

export const SNAPSHOT_RATE_LABEL = 'Dec 2026 published PAYG rate';
export const LIVE_RATE_LABEL = 'Live PAYG rate';

function initMemberCalculator() {
  const tierGroup = document.getElementById('calc-tier-group');
  const workloadBtns = [...document.querySelectorAll('[data-calc-workload]')];
  const modelSelect = document.getElementById('calc-model-select');
  const modelBtns = [...document.querySelectorAll('[data-calc-model]')];
  if (!tierGroup || !workloadBtns.length || (!modelSelect && !modelBtns.length)) return null;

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

  let tiers = MEMBER_TIERS;
  // Live PAYG rates by apiId; null until the live rate card has loaded.
  let liveRates = null;
  let state = {
    tierId: 'builder',
    workloadId: 'coding',
    modelId: modelSelect?.value || MEMBER_COVERED_MODELS[0].apiId,
  };

  const syncPressed = () => {
    for (const btn of tierGroup.querySelectorAll('[data-calc-tier]')) {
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
    const live = liveRates && Object.prototype.hasOwnProperty.call(liveRates, state.modelId)
      ? liveRates[state.modelId]
      : null;
    const paygRates = live || snapshotRatesFor(state.modelId);
    const rateLabel = live ? LIVE_RATE_LABEL : SNAPSHOT_RATE_LABEL;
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
      footnoteEl.textContent = `${mix} on ${res.model.name} (${res.model.apiId}). ${rateLabel} ${formatMemberUsdRate(res.paygRates.in)} / ${formatMemberUsdRate(res.paygRates.out)} per 1M. 100% of deposit stays spendable forever.`;
    }
    if (ctaEl) {
      const search = typeof window !== 'undefined' ? window.location.search : '';
      ctaEl.setAttribute('href', buildPlanCheckoutHref(res.tier.id, search));
      ctaEl.textContent = `Deposit $${res.budgetUsd} (${res.tier.shortName}) →`;
    }
  };

  tierGroup.addEventListener('click', (event) => {
    const btn = event.target?.closest?.('[data-calc-tier]');
    if (!btn || !tierGroup.contains(btn)) return;
    state = { ...state, tierId: btn.dataset.calcTier || 'builder' };
    syncPressed();
    render();
  });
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
    // Rebuild the tier pills from the live tiers, keeping the selection when
    // that tier still exists (else the recommended or first live tier).
    updateTiers(nextTiers) {
      if (!Array.isArray(nextTiers) || !nextTiers.length) return;
      tiers = nextTiers;
      if (!tiers.some((t) => t.id === state.tierId)) {
        const fallback = tiers.find((t) => t.recommended) || sortTiersByDeposit(tiers)[0];
        state = { ...state, tierId: fallback.id };
      }
      tierGroup.innerHTML = renderCalcTierButtonsHtml(tiers, state.tierId);
      syncPressed();
      render();
    },
    updateRates(nextRates) {
      if (!nextRates || typeof nextRates !== 'object') return;
      liveRates = nextRates;
      // Model picker labels carry the snapshot price; swap in the live one.
      for (const option of modelSelect ? [...modelSelect.options] : []) {
        if (!Object.prototype.hasOwnProperty.call(liveRates, option.value)) continue;
        const r = liveRates[option.value];
        option.textContent = withPriceLabel(option.textContent, r);
      }
      render();
    },
  };
}

function setRateSourceNote(doc, isLive) {
  const el = doc.getElementById('member-rate-source');
  if (!el) return;
  el.textContent = isLive
    ? 'Prices from the live Malibu rate card.'
    : 'Prices from the published December 2026 rate card. Billing always uses the live rate card.';
}

// Re-render the member rate card from the live tiers and live PAYG rates.
// rates is null when the live card could not be read: the server-rendered
// snapshot rows stay, with only the tier columns refreshed.
function hydrateRateTable(doc, { tiers, models, rates }) {
  const thead = doc.getElementById('member-rate-thead');
  const tbody = doc.getElementById('member-rate-tbody');
  if (!thead || !tbody || !tiers?.length || !models?.length) return;
  thead.innerHTML = renderMemberRateHeadHtml(tiers);
  tbody.innerHTML = renderMemberRateBodyHtml(models, tiers, rates || MEMBER_RATE_CARD_SNAPSHOT);
  setRateSourceNote(doc, Boolean(rates));
}

function applyLiveTierText(doc, live) {
  const countEl = doc.getElementById('member-model-count');
  if (countEl) countEl.textContent = String(live.models.length);
  const windowEl = doc.getElementById('member-window-days');
  if (windowEl) windowEl.textContent = String(live.windowDays);

  const liveIds = new Set(live.tiers.map((t) => t.id));
  for (const card of doc.querySelectorAll('[data-tier-card]')) {
    // A tier the live catalog no longer lists loses its card and deposit button.
    card.hidden = !liveIds.has(card.getAttribute('data-tier-card'));
  }
  for (const t of live.tiers) {
    const pctEl = doc.querySelector(`[data-tier-discount="${t.id}"]`);
    if (pctEl) pctEl.textContent = `${t.discountLabel} off`;
    const minEl = doc.querySelector(`[data-tier-deposit="${t.id}"]`);
    if (minEl) minEl.textContent = `$${t.priceUsd}`;
  }
}

async function getJson(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return res.json();
}

// hydrateLivePlans({ doc, calc, fetchJson }) reads the live plans catalog and
// the live rate card (merged ?include_routed=1 view via loadRateCard), then:
// member tiers off -> neutral page; member tiers on -> live tiers, columns and
// cards; live rate card -> live prices. Anything unreadable keeps the
// server-rendered page. Returns the catalog state it acted on.
export async function hydrateLivePlans({ doc, calc = null, fetchJson = getJson } = {}) {
  const [catalogRes, cardRes] = await Promise.allSettled([
    fetchJson('/api/mp/v1/plans/catalog'),
    loadRateCard(fetchJson),
  ]);
  const catalog = catalogRes.status === 'fulfilled' ? catalogRes.value : null;
  const state = memberTiersCatalogState(catalog);
  if (state === 'off') {
    applyMemberTiersOff(doc);
    return state;
  }

  const live = state === 'on' ? normalizeMemberTiersCatalog(catalog) : null;
  const card = cardRes.status === 'fulfilled' ? cardRes.value : null;
  const models = live?.models || MEMBER_COVERED_MODELS;
  const liveRates = memberPaygRatesFromRateCard(card, models.map((m) => m.apiId));
  const rates = Object.keys(liveRates).length ? liveRates : null;

  if (live) {
    applyLiveTierText(doc, live);
    calc?.updateTiers(live.tiers);
  }
  if (rates) calc?.updateRates(rates);
  if (live || rates) {
    hydrateRateTable(doc, { tiers: live?.tiers || MEMBER_TIERS, models, rates });
  }
  return state;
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
  // Every tier covers the same models, so a "more models" toggle opens and
  // closes the toggles of the cards in the same grid row, keeping that row the
  // same height. Cards in other rows (2-column tablets, stacked phones) are
  // left alone, so a tap never moves the card the reader is looking at.
  // offsetTop ignores the featured card's translateY lift.
  const modelToggles = [...document.querySelectorAll('details[data-models-more]')];
  const rowOf = (toggle) => toggle.closest('.plans-tier-card')?.offsetTop ?? NaN;
  modelToggles.forEach((toggle) => {
    toggle.addEventListener('toggle', () => {
      const row = rowOf(toggle);
      modelToggles.forEach((other) => {
        if (other === toggle || other.open === toggle.open) return;
        if (Math.abs(rowOf(other) - row) < 2) other.open = toggle.open;
      });
    });
  });
  const calc = initMemberCalculator();
  hydrateLivePlans({ doc: document, calc }).catch(() => {
    // Keep the server-rendered page if hydration fails.
  });
}
