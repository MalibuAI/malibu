import {
  MEMBER_COVERED_MODELS,
  MEMBER_TIERS,
  MEMBER_TIER_WINDOW_DAYS,
  PASS_BONUS_MODELS,
  PASS_DISCLOSURES,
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
  normalizeMemberTierList,
  normalizeMemberTiersCatalog,
  normalizePassCatalog,
  resolveMemberModelDisplay,
} from './plans-data.mjs';
import { buildDemandRankMap, normalizeDemandKey } from './demand-rank.mjs';
import { passSaleBadge } from './pass-sale.mjs';
import { wirePassSignIn } from './pass-signin.mjs';
import { loadRateCard } from './rate-card-source.mjs';
import { appendAttributionParams } from './referral-attribution.mjs';
import {
  buildTierValue,
  paintTierValue,
  paygFor,
  pickTierValue,
  refreshTierValue,
  withLivePayg,
} from './tier-value.mjs';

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

// The build writes each covered model's price into its rate table row and each
// tier into its card. The page starts from those, so a failed request leaves the
// built page as it is instead of bringing back the bundled snapshot.
function paygAttr(payg) {
  return payg ? `${payg.in},${payg.out},${payg.cached}` : '';
}

/** Covered models from [apiId, data-payg] pairs. An empty price stays unpriced. */
export function builtModels(rows) {
  if (!rows.length) return [...MEMBER_COVERED_MODELS];
  return rows.map(([apiId, value]) => {
    const [prompt, completion, cached] = String(value || '').split(',').map(Number);
    const payg = prompt > 0 && completion > 0 && cached >= 0 ? { in: prompt, out: completion, cached } : null;
    return { ...resolveMemberModelDisplay(apiId), apiId, payg };
  });
}

function readBuiltModels() {
  return builtModels([...document.querySelectorAll('#member-rate-tbody tr[data-rate-model]')]
    .map((row) => [row.dataset.rateModel, row.dataset.payg]));
}

function readBuiltTiers() {
  const tiers = normalizeMemberTierList([...document.querySelectorAll('[data-tier-value]')].map((region) => {
    const data = region.querySelector('[data-min-deposit]')?.dataset;
    return { tier: region.dataset.tierValue, min_deposit_credits: data?.minDeposit, discount_bps: data?.discountBps };
  }));
  return tiers.length ? tiers : MEMBER_TIERS;
}

function initTierValue(models, tiers) {
  let state = buildTierValue(models, tiers);
  if (!state || !document.getElementById('value-models')) return null;
  document.getElementById('calculator')?.addEventListener('click', (event) => {
    const next = pickTierValue(state, event.target);
    if (!next) return;
    paintTierValue(document, next, state);
    state = next;
  });
  return {
    update(nextModels, nextTiers, windowDays) {
      const built = buildTierValue(nextModels, nextTiers, windowDays);
      if (!built) return;
      const next = refreshTierValue(state, built);
      paintTierValue(document, next, state);
      state = next;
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

export function renderMemberRateRowsHtml(models, tiers = MEMBER_TIERS, routerStats = null) {
  const list = sortMemberModelsByDemand(models, routerStats);
  const byId = new Map((Array.isArray(tiers) ? tiers : MEMBER_TIERS).map((t) => [t.id, t]));
  const starter = byId.get('starter') || MEMBER_TIERS[0];
  const builder = byId.get('builder') || MEMBER_TIERS[1];
  const pro = byId.get('pro') || MEMBER_TIERS[2];
  const max = byId.get('max') || MEMBER_TIERS[3];

  const rowsHtml = list.map((m) => {
    const payg = paygFor(m);
    if (!payg) {
      return `<tr data-rate-model="${escapeText(m.apiId)}" data-payg="">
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
    return `<tr data-rate-model="${escapeText(m.apiId)}" data-payg="${paygAttr(payg)}">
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

export function renderPassSectionCardsHtml(passCatalog) {
  if (!passCatalog?.visible) return '';
  return passCatalog.tiers.filter((t) => t.ctaMode !== 'hidden').map((t) => {
    const isPlus = t.id === 'pass_plus';
    const badge = passCatalog.waitlistLine
      ? `<span class="plans-pass-badge${t.ctaMode === 'buy' ? '' : ' plans-pass-badge--sold'}">${escapeText(passSaleBadge(t))}</span>`
      : t.soldOut
      ? '<span class="plans-pass-badge plans-pass-badge--sold">Round 1 sold out</span>'
      : `<span class="plans-pass-badge">Round 1 · ${escapeText(t.batchSeats)} seats</span>`;
    const cta = t.ctaMode === 'buy'
      ? `<a href="${escapeText(`/console/balance/?plan=${encodeURIComponent(t.id)}&go=checkout`)}" class="plans-card-cta ${isPlus ? 'plans-card-cta--primary' : 'plans-card-cta--outline'}">Get ${escapeText(t.name)}</a>`
      : t.ctaMode === 'sale'
      ? `<a href="${escapeText(`/console/balance/?plan=${encodeURIComponent(t.id)}&seat=1`)}" class="plans-card-cta plans-card-cta--outline">On the waitlist? Sign in</a>`
      : `<a href="${escapeText(`/console/balance/?plan=${encodeURIComponent(t.id)}&waitlist=1`)}" class="plans-card-cta plans-card-cta--outline">${passCatalog.waitlistLine ? 'Join the waitlist' : 'Join Round 2 waitlist'}</a>`;
    return `<article class="plans-pass-card${isPlus ? ' plans-pass-card--plus' : ''}" data-pass-card="${escapeText(t.id)}">
      <div class="plans-pass-head">
        <h3 class="plans-pass-name">${escapeText(t.name)}</h3>
        ${badge}
      </div>
      <div class="plans-pass-price-row">
        <span class="plans-pass-price">$${escapeText(t.priceUsd.toFixed(2))}</span>
        <span class="plans-pass-unit">/ month</span>
      </div>
      <ul class="plans-pass-specs">
        <li>Up to $${escapeText(t.peakValueUsd)} DeepSeek Peak value (${escapeText(t.unitsLabel)} weighted units, hard monthly cap)</li>
        <li>${escapeText(t.maxConcurrentSlots)} concurrent streams · ${escapeText(t.rpmLimit)} RPM</li>
        <li><a href="/passes/#limits">Up to 20% of your month in any 24 hours</a></li>
        <li>Hard stop at 100% with opt-in PAYG overflow</li>
      </ul>
      ${cta}
    </article>`;
  }).join('');
}

function hydratePassSection(data) {
  const section = document.querySelector('[data-pass-section]');
  if (!section) return;
  const passCatalog = normalizePassCatalog(data);
  if (!passCatalog.visible) {
    section.hidden = true;
    return;
  }
  const grid = section.querySelector('[data-pass-grid]');
  const bonus = section.querySelector('[data-pass-bonus]');
  const disclosures = section.querySelector('[data-pass-disclosures]');
  if (grid) grid.innerHTML = renderPassSectionCardsHtml(passCatalog);
  if (bonus) {
    const models = PASS_BONUS_MODELS.map((m) => `${m.name} (${m.note})`).join(', ');
    bonus.textContent = `Included daily free model: ${models}. DeepSeek V4.1 Flash 1214 Uncensored Free is included with Malibu Unlimited ($29), Pro, and Max Member Tiers.`;
  }
  if (disclosures) {
    disclosures.textContent = PASS_DISCLOSURES.join(' ');
  }
  section.hidden = false;
  const pageSearch = window.location.search || '';
  if (pageSearch) {
    section.querySelectorAll('a[href^="/console/balance/"]').forEach((link) => {
      const current = link.getAttribute('href');
      const next = appendAttributionToBalanceHref(current, pageSearch);
      if (next !== current) link.setAttribute('href', next);
    });
  }
}

async function hydrateLiveMemberTiers(value, built, builtTiers) {
  try {
    const getJson = async (url) => {
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json();
    };
    const [data, rateCard] = await Promise.all([
      getJson('/api/mp/v1/plans/catalog').catch(() => null),
      loadRateCard(getJson, '/api/mp').catch(() => null),
    ]);
    hydratePassSection(data);
    const catalog = normalizeMemberTiersCatalog(data);
    const builtById = new Map(built.map((m) => [m.apiId, m]));
    const models = withLivePayg(
      catalog ? catalog.models.map((m) => ({ ...m, payg: builtById.get(m.apiId)?.payg })) : built,
      rateCard,
    );
    value?.update(models, catalog?.tiers || builtTiers, catalog?.windowDays);
    // Without the live catalog, keep the tiers and models the build wrote.
    if (!catalog) return;
    const live = { ...catalog, models };

    const countEl = document.getElementById('member-model-count');
    if (countEl) countEl.textContent = String(live.models.length);
    const windowEl = document.getElementById('member-window-days');
    if (windowEl) windowEl.textContent = String(live.windowDays);

    const { ordered: ssrOrdered, sameSet } = orderModelsLikeSsr(live.models);
    const currentOrder = ssrOrdered.map((m) => m.apiId).join(',');
    hydrateRateTable({ ...live, models: ssrOrdered }, null);
    if (!sameSet) {
      hydrateTierCardLists(ssrOrdered, null);
    }

    fetch('/v1/stats/router.json', { headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((routerStats) => {
        if (!routerStats) return;
        const nextOrder = sortMemberModelsByDemand(live.models, routerStats).map((m) => m.apiId).join(',');
        if (nextOrder === currentOrder) return;
        hydrateRateTable(live, routerStats);
        hydrateTierCardLists(live.models, routerStats);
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
  wirePassSignIn();
  const built = readBuiltModels();
  const builtTiers = readBuiltTiers();
  hydrateLiveMemberTiers(initTierValue(built, builtTiers), built, builtTiers);
}
