import {
  API_BASE_URL,
  MEDIA_MODEL_CATALOG,
  buildPricingCatalog,
  canonicalCatalogId,
  consoleTryHref,
  escapeHtml,
  findCatalogItemBySlug,
  findUnpricedLiveModel,
  formatPlanPillHtml,
  isAutoRoutingId,
  macFitLabel,
  modelFamilyBadge,
  modelPageHref,
  mediaPriceText,
  mediaSnippets,
  renderPublicCapabilityBadgesHtml,
  snippets,
  memberPriceMarkHtml,
  memberPriceNoteText,
  paygPrice,
  relatedMemberNoteHtml,
} from './models-data.mjs';
import { deepseekComparisonHtml, resolvePriceComparison } from './pricing-benchmarks.mjs';
import { formatContextWindow, formatMediaUsd, normalizeReasoningEfforts } from '../console/catalog-helpers.mjs';
import { freeModelLimitLabel, freeModelOpenTo } from '../console/free-access-helpers.mjs';
import { candidateSlugs, checkBundle, serviceSummary, formatUtc } from './model-verify.mjs';
import { loadDisplayRateCard } from './member-display-prices.mjs';
import { isFallbackRateCard } from './rate-card-source.mjs';

const ROUTABILITY_URL = '/v1/stats/routability';
const ROUTER_STATS_URL = '/v1/stats/router.json';
const LIVE_MODELS_URL = '/v1/models';
const MEDIA_MODEL_IDS = new Set(MEDIA_MODEL_CATALOG.map((m) => m.id.toLowerCase()));

/**
 * Returns whether the model detail view should fetch KBF verification receipts.
 * Media studio models are not KBF-tested text models and 404 on /api/model-verify.
 */
export function shouldLoadKbf(itemOrSlug) {
  if (!itemOrSlug) return false;
  if (typeof itemOrSlug === 'object') {
    if (itemOrSlug.mediaStudio) return false;
    return shouldLoadKbf(itemOrSlug.id || itemOrSlug.serveId || '');
  }
  const id = String(itemOrSlug).trim().toLowerCase();
  // Auto has no checks of its own: they run on the models it picks.
  return Boolean(id) && !MEDIA_MODEL_IDS.has(id) && !isAutoRoutingId(id);
}

async function getJson(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return res.json();
}

export function extractRequestedSlug(pathname = '', search = '') {
  const params = new URLSearchParams(search);
  if (params.get('model')) return params.get('model').trim();
  const path = String(pathname || '').replace(/\/+$/, '');
  const match = path.match(/^\/models\/(.+)$/i);
  if (!match) return '';
  const seg = decodeURIComponent(match[1]);
  if (!seg || seg === 'detail' || seg === 'index.html') return '';
  return seg;
}

function requestedSlug() {
  return extractRequestedSlug(window.location.pathname, window.location.search);
}

function parseUsdNum(str) {
  if (!str) return NaN;
  const n = Number(String(str).replace(/^\$/, ''));
  return Number.isFinite(n) ? n : NaN;
}

function compactNum(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n >= 1e9) return (n / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M';
  if (n >= 1e4) return n.toLocaleString('en-US', { maximumFractionDigits: 0 });
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function fmtEstUsd(n) {
  if (!Number.isFinite(n)) return '—';
  if (n < 0.01) return '$' + n.toFixed(4);
  if (n < 10) return '$' + n.toFixed(2);
  return '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function renderPriceValue(current, original, extra = '') {
  if (!current) return '<span class="pricing-price-muted">—</span>';
  if (original) {
    return `<s class="pricing-price-orig">${escapeHtml(original)}</s> <span class="pricing-price-sale">${escapeHtml(current)}</span>`;
  }
  return `<span class="${escapeHtml(extra)}">${escapeHtml(current)}</span>`;
}

function copyIconSvg() {
  return '<span class="copy-icon-stack" aria-hidden="true">'
    + '<svg class="icon-copy" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="5" width="9" height="9" rx="1.6"/><path d="M3 11H2.6A1.6 1.6 0 0 1 1 9.4V2.6A1.6 1.6 0 0 1 2.6 1h6.8A1.6 1.6 0 0 1 11 2.6V3"/></svg>'
    + '<svg class="icon-check" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5L6.5 12L13 4.5"/></svg>'
    + '</span>';
}

function bindCopyHandlers(root) {
  root.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-copy-text]');
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    const val = btn.dataset.copyText;
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = val;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    btn.classList.add('is-copied');
    const lbl = btn.querySelector('[data-copy-label]');
    const prev = lbl?.textContent;
    if (lbl) lbl.textContent = 'Copied';
    setTimeout(() => {
      btn.classList.remove('is-copied');
      if (lbl && prev) lbl.textContent = prev;
    }, 1600);
  });
}

function ensureRobotsMeta(content) {
  let meta = document.querySelector('meta[name="robots"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'robots';
    document.head.appendChild(meta);
  }
  meta.content = content;
}

function renderNotFound(root, slug) {
  document.title = 'Malibu · Model Not Found';
  ensureRobotsMeta('noindex, follow');
  root.innerHTML = `
    <section class="model-detail-hero">
      <h1 style="margin:0 0 10px;">Model not found</h1>
      <p class="model-detail-summary">No model matching <code>${escapeHtml(slug || 'unknown')}</code> is published in the current pricing catalog.</p>
      <div class="model-detail-actions">
        <a href="/models/" class="home-btn home-btn-primary">Browse all models →</a>
        <a href="/console/" class="home-btn home-btn-ghost">Open Console</a>
      </div>
    </section>`;
}

function renderLoadError(root, slug) {
  ensureRobotsMeta('noindex, follow');
  root.innerHTML = `
    <section class="model-detail-hero">
      <h1 style="margin:0 0 10px;">Could not load this model</h1>
      <p class="model-detail-summary">Live details for <code>${escapeHtml(slug || 'unknown')}</code> are not available right now. Reload the page to try again.</p>
      <div class="model-detail-actions">
        <a href="/models/" class="home-btn home-btn-primary">Browse all models →</a>
        <a href="/console/" class="home-btn home-btn-ghost">Open Console</a>
      </div>
    </section>`;
}

// Decides what /models/<slug>/ shows once the live feeds have settled. Priced
// and media models win. A model without a price is shown only when that is
// known to be true: Auto, a free model, or a fully loaded rate card without it.
export function resolveModelPage(feeds, slug) {
  const items = buildPricingCatalog(feeds);
  const priced = findCatalogItemBySlug(items, slug);
  if (priced) return { view: 'detail', item: priced, items };
  if (!feeds.liveModels) return { view: 'loadError', item: null, items };
  const item = findUnpricedLiveModel(feeds, slug);
  if (!item) return { view: 'notFound', item: null, items };
  const cardLoaded = Boolean(feeds.rateCard) && !isFallbackRateCard(feeds.rateCard);
  if (item.price || item.freeAccess || isAutoRoutingId(item.id) || cardLoaded) return { view: 'detail', item, items };
  return { view: 'loadError', item: null, items };
}

function renderMediaDetail(root, item, allItems) {
  const isVideo = item.modality === 'video';
  document.title = `${item.name} · ${isVideo ? 'Video' : 'Image'} API & Pricing · Malibu`;
  const badge = modelFamilyBadge(item);
  const caps = item.mediaCaps || {};
  const pricing = item.mediaPricing || {};
  const live = item.status !== 'off';
  const snips = mediaSnippets(item);
  const list = (arr) => (Array.isArray(arr) && arr.length ? arr.join(', ') : '—');
  const usd = (v) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? formatMediaUsd(n) : null;
  };

  // Exact prices: per image by size and quality, or per job by size and
  // duration, straight from GET /v1/models.
  let priceRows = '';
  if (isVideo) {
    const table = pricing.usd_by_resolution_seconds && typeof pricing.usd_by_resolution_seconds === 'object' ? pricing.usd_by_resolution_seconds : {};
    for (const [size, bySecs] of Object.entries(table)) {
      for (const [secs, v] of Object.entries(bySecs || {})) {
        const p = usd(v);
        if (p) priceRows += `<tr><td>${escapeHtml(size)}</td><td>${escapeHtml(secs)} s</td><td class="pricing-cell-num">${escapeHtml(p)}</td></tr>`;
      }
    }
  } else {
    const table = pricing.per_image_usd_by_size && typeof pricing.per_image_usd_by_size === 'object' ? pricing.per_image_usd_by_size : {};
    for (const [size, byQ] of Object.entries(table)) {
      for (const [quality, v] of Object.entries(byQ || {})) {
        const p = usd(v);
        if (p) priceRows += `<tr><td>${escapeHtml(size)}</td><td>${escapeHtml(quality)}</td><td class="pricing-cell-num">${escapeHtml(p)}</td></tr>`;
      }
    }
  }

  const related = allItems.filter((it) => it.mediaStudio && it.id !== item.id && it.modality === item.modality);
  const statusLabel = item.status === 'live' ? 'Live now' : (item.status === 'busy' ? 'Busy' : 'Not live right now');

  root.innerHTML = `
    <section class="model-detail-hero">
      <div class="model-detail-hero-top">
        <div class="model-detail-title-wrap">
          <span class="pricing-monogram pricing-monogram--lg" data-family="${escapeHtml(badge.family)}" aria-hidden="true">${escapeHtml(badge.letter)}</span>
          <div style="min-width:0;">
            <div class="model-detail-badges">
              <span class="payg-pill ${item.status === 'live' ? 'payg-pill--live' : ''}">${item.status === 'live' ? '<span class="payg-dot"></span>' : ''}${escapeHtml(statusLabel)}</span>
              <span class="payg-pill">${isVideo ? 'Video' : 'Image'}</span>
            </div>
            <h1>${escapeHtml(item.name)}</h1>
            <button type="button" class="pricing-id-copy" data-copy-text="${escapeHtml(item.id)}" aria-label="Copy model ID ${escapeHtml(item.id)}" title="Click to copy model ID">
              <code class="pricing-id-code" style="color:#FFC629;font-size:13px;">${escapeHtml(item.id)}</code>${copyIconSvg()}<span class="pricing-copied-tag" data-copy-label>Copy model ID</span>
            </button>
            <div class="model-detail-caps-bar" aria-label="Model capabilities">${renderPublicCapabilityBadgesHtml(item, { detailed: true })}</div>
          </div>
        </div>
      </div>

      <p class="model-detail-summary">${escapeHtml(item.summary || '')}</p>

      <div class="model-detail-actions">
        ${live ? `<a class="home-btn home-btn-primary" href="${escapeHtml(consoleTryHref(item))}">Try in Console →</a>` : ''}
        <a class="home-btn ${live ? 'home-btn-ghost' : 'home-btn-primary'}" href="/console/keys/">Get API key →</a>
        <a class="home-btn home-btn-ghost" href="/docs/api/${isVideo ? 'videos' : 'images'}">API docs →</a>
      </div>
    </section>

    <section class="model-detail-stats" aria-label="Media pricing and specifications">
      <div class="model-detail-stat">
        <div class="model-detail-stat-lbl">${isVideo ? 'Price / second' : 'Price / image'}</div>
        <div class="model-detail-stat-val">${escapeHtml(item.mediaPrice ? mediaPriceText(item.mediaPrice) : '—')}</div>
        <div class="model-detail-stat-sub">${isVideo ? 'Charged only when the job completes' : 'Failed or timed-out jobs refund in full'}</div>
      </div>
      <div class="model-detail-stat">
        <div class="model-detail-stat-lbl">Sizes</div>
        <div class="model-detail-stat-val" style="font-size:16px;">${escapeHtml(list(caps.sizes))}</div>
        <div class="model-detail-stat-sub">First listed is the default</div>
      </div>
      <div class="model-detail-stat">
        <div class="model-detail-stat-lbl">${isVideo ? 'Durations' : 'Qualities'}</div>
        <div class="model-detail-stat-val" style="font-size:16px;">${escapeHtml(isVideo ? list((caps.seconds || []).map((n) => `${n} s`)) : list(caps.qualities))}</div>
        <div class="model-detail-stat-sub">${isVideo
          ? escapeHtml(caps.input_reference === true ? 'Accepts a start frame image' : 'Text prompt only')
          : escapeHtml(`Up to ${Number(caps.max_images) || 1} image${Number(caps.max_images) === 1 ? '' : 's'} per request${caps.edits === true ? ' · accepts edits' : ''}`)}</div>
      </div>
    </section>

    ${priceRows ? `
    <section class="model-detail-section" aria-label="Exact prices">
      <h2>Exact prices</h2>
      <div class="pricing-table-wrap">
        <table class="pricing-table">
          <thead><tr><th scope="col">Size</th><th scope="col">${isVideo ? 'Duration' : 'Quality'}</th><th scope="col" class="pricing-th-num">${isVideo ? 'Price per job' : 'Price per image'}</th></tr></thead>
          <tbody>${priceRows}</tbody>
        </table>
      </div>
    </section>` : ''}

    <section class="model-detail-section" aria-label="API call">
      <h2>Call it from the API</h2>
      <p class="hint" style="margin:0;">OpenAI-compatible endpoint at <code>${escapeHtml(API_BASE_URL)}</code>. Pass your Malibu key via <code>Authorization: Bearer ...</code>.</p>
      <div class="model-detail-code-tabs">
        <div class="est-cache-pills" role="group" aria-label="Snippet language">
          <button type="button" data-snip-tab="curl" aria-pressed="true">curl</button>
          <button type="button" data-snip-tab="python" aria-pressed="false">Python</button>
          <button type="button" data-snip-tab="typescript" aria-pressed="false">TypeScript</button>
        </div>
        <button type="button" class="copy-id-btn" data-copy-snippet><span data-copy-label>Copy snippet</span></button>
      </div>
      <pre class="dev-code" data-snip-panel="curl"><code>${escapeHtml(snips.curl)}</code></pre>
      <pre class="dev-code" data-snip-panel="python" hidden><code>${escapeHtml(snips.python)}</code></pre>
      <pre class="dev-code" data-snip-panel="typescript" hidden><code>${escapeHtml(snips.typescript)}</code></pre>
    </section>

    ${related.length ? `
    <section class="model-detail-section" aria-label="Other ${isVideo ? 'video' : 'image'} models">
      <div class="models-results-row" style="margin-bottom:12px;">
        <h2 style="margin:0;">Other ${isVideo ? 'video' : 'image'} models</h2>
        <a href="/models/" style="color:#FFC629;font-size:13.5px;">Full pricing directory →</a>
      </div>
      <div class="pricing-table-wrap">
        <table class="pricing-table">
          <thead><tr><th scope="col">Model</th><th scope="col" class="pricing-th-num">Price</th><th scope="col" class="pricing-th-action"><span class="sr-only">Details</span></th></tr></thead>
          <tbody>
            ${related.map((r) => {
              const rHref = modelPageHref(r);
              return `<tr class="pricing-row" data-model-href="${escapeHtml(rHref)}">
                <td class="pricing-cell-model"><a class="pricing-row-link" href="${escapeHtml(rHref)}">${escapeHtml(r.name)}</a> <code class="pricing-id-code" style="font-size:11.5px;color:rgba(250,251,255,0.52);">${escapeHtml(r.id)}</code></td>
                <td class="pricing-cell-num">${escapeHtml(r.status === 'off' ? '—' : mediaPriceText(r.mediaPrice))}</td>
                <td class="pricing-cell-action"><a class="pricing-row-chevron" href="${escapeHtml(rHref)}" aria-label="View ${escapeHtml(r.name)}">›</a></td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    </section>` : ''}
  `;

  let activeLang = 'curl';
  root.querySelectorAll('[data-snip-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeLang = btn.dataset.snipTab;
      root.querySelectorAll('[data-snip-tab]').forEach((b) => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'));
      root.querySelectorAll('[data-snip-panel]').forEach((p) => { p.hidden = p.dataset.snipPanel !== activeLang; });
    });
  });
  const copySnipBtn = root.querySelector('[data-copy-snippet]');
  copySnipBtn?.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(snips[activeLang] || ''); } catch {}
    const lbl = copySnipBtn.querySelector('[data-copy-label]');
    if (lbl) lbl.textContent = 'Copied';
    setTimeout(() => { if (lbl) lbl.textContent = 'Copy snippet'; }, 1500);
  });
  root.querySelectorAll('tr[data-model-href]').forEach((tr) => {
    tr.addEventListener('click', (e) => {
      if (e.target.closest('a, button')) return;
      window.location.assign(tr.dataset.modelHref);
    });
  });
}

// What the price and quota tiles say for a live model without a price of its
// own: Auto, free models, and models with no listed price.
export function unpricedCopy(item) {
  if (item.price) return null;
  if (isAutoRoutingId(item.id)) {
    return {
      price: 'Varies',
      priceSub: 'Rate of the model that answers',
      pool: 'Auto routing',
      quotaTitle: 'Pay-As-You-Go',
      quotaSub: 'Each request bills at the rate of the model that answers',
      summary: 'Auto picks a model for you. You pay the listed rate of the model that answers, and the X-Malibu-Auto-Model response header tells you which one it was.',
    };
  }
  const free = item.freeAccess;
  if (free) {
    const quota = freeModelLimitLabel(free, 'requests/day');
    return {
      price: 'Free',
      priceSub: quota,
      pool: null,
      quotaTitle: quota,
      quotaSub: freeModelOpenTo(free),
      summary: null,
    };
  }
  return {
    price: null,
    priceSub: 'No listed price right now',
    pool: null,
    quotaTitle: 'Pay-As-You-Go',
    quotaSub: 'No listed price right now',
    summary: null,
  };
}

function renderDetail(root, item, allItems) {
  if (item.mediaStudio) {
    renderMediaDetail(root, item, allItems);
    return;
  }
  document.title = `${item.name} · Pricing & API · Malibu`;
  const badge = modelFamilyBadge(item);
  const isTextModel = (item.modality || 'text') === 'text';
  const unpriced = unpricedCopy(item);
  const consoleHref = consoleTryHref(item);
  const snips = snippets(item.id);
  const ctxTokens = item.liveCaps?.contextLength || item.maxContextTokens || 0;
  const maxOutTokens = item.liveCaps?.maxOutputTokens || item.maxOutputTokens || 0;
  const reasoningEfforts = normalizeReasoningEfforts(item.liveCaps?.supportedReasoningEfforts);
  const capsBadgesHtml = renderPublicCapabilityBadgesHtml(item, { detailed: true });
  const poolLabel = unpriced?.pool || (item.source === 'apple_silicon'
    ? 'Apple Silicon MLX'
    : (item.tee ? 'NVIDIA TEE' : 'Malibu Router'));
  const statusLabel = item.status === 'live'
    ? 'Live now'
    : (item.status === 'busy' ? 'Slots busy' : 'Listed API rate');
  const capacitySub = item.source === 'apple_silicon'
    ? (item.slotsTotal
      ? `${item.slotsFree ?? 0}/${item.slotsTotal} free slots${item.smallestMacGb ? ` · Macs ${item.smallestMacGb} GB+` : ''}`
      : (item.smallestMacGb ? macFitLabel(item.smallestMacGb) : 'Apple Silicon community pool'))
    : (item.tokens24h > 0
      ? `${compactNum(item.tokens24h)} tok · ${compactNum(item.requests24h)} req (24h)`
      : (item.tee ? 'Hardware-isolated TEE enclave' : 'OpenAI-compatible Malibu Router'));

  const quotaTitle = unpriced?.quotaTitle || (item.source === 'apple_silicon' ? '1M/day Mac Pool' : 'Pay-As-You-Go');
  const quotaSub = unpriced?.quotaSub || (item.source === 'apple_silicon'
    ? 'Free daily tokens with Google, GitHub, active wallet, or $1+ deposit (subject to live slots), then USDC Base x402'
    : 'Bills per million tokens via Card (Stripe), USDC on Base, or USDT on Tron');

  const prov = item.provenance;
  const cmp = resolvePriceComparison(item.id, item.price, canonicalCatalogId);
  const showRef = cmp.discountPct > 0;
  // The estimator is labelled pay-as-you-go: member models use payg rates.
  const estPrice = paygPrice(item.price);
  const inRate = parseUsdNum(estPrice?.prompt);
  const outRate = parseUsdNum(estPrice?.completion);
  const cacheRateRaw = parseUsdNum(estPrice?.cached);
  const cacheRate = Number.isFinite(cacheRateRaw) ? cacheRateRaw : inRate;

  const related = allItems
    .filter((it) => it.id !== item.id)
    .filter((it) => it.kind === item.kind || it.source === item.source)
    .slice(0, 4);

  root.innerHTML = `
    <section class="model-detail-hero">
      <div class="model-detail-hero-top">
        <div class="model-detail-title-wrap">
          <span class="pricing-monogram pricing-monogram--lg" data-family="${escapeHtml(badge.family)}" aria-hidden="true">${escapeHtml(badge.letter)}</span>
          <div style="min-width:0;">
            <div class="model-detail-badges">
              <span class="payg-pill ${item.status === 'live' ? 'payg-pill--live' : ''}">${item.status === 'live' ? '<span class="payg-dot"></span>' : ''}${escapeHtml(statusLabel)}</span>
              <span class="payg-pill">${escapeHtml(poolLabel)}</span>
              ${isAutoRoutingId(item.id) ? '' : item.kind === 'uncensored' ? '<span class="model-kind" data-kind="uncensored">Uncensored</span>' : '<span class="model-kind" data-kind="stock">Stock</span>'}
              ${item.tee ? '<span class="payg-pill">TEE Attested</span>' : ''}
              ${cmp.discountPct > 0 ? `<span class="pricing-discount-pill">-${cmp.discountPct}% vs ${escapeHtml(cmp.benchmarkBasis)}</span>` : ''}
              ${cmp.planBest && cmp.planDiscountPct > 0 ? formatPlanPillHtml(cmp) : ''}
            </div>
            <h1>${escapeHtml(item.name)}</h1>
            <button type="button" class="pricing-id-copy" data-copy-text="${escapeHtml(item.id)}" aria-label="Copy model ID ${escapeHtml(item.id)}" title="Click to copy model ID">
              <code class="pricing-id-code" style="color:#FFC629;font-size:13px;">${escapeHtml(item.id)}</code>${copyIconSvg()}<span class="pricing-copied-tag" data-copy-label>Copy model ID</span>
            </button>
            <div class="model-detail-caps-bar" aria-label="Model capabilities and token limits">${capsBadgesHtml}</div>
          </div>
        </div>
      </div>

      <p class="model-detail-summary">${escapeHtml(unpriced?.summary || item.summary || 'Open-weight model available through the unified OpenAI-compatible Malibu API.')}</p>

      <div class="model-detail-actions">
        ${isTextModel ? `<a class="home-btn home-btn-primary" href="${escapeHtml(consoleHref)}">Try in Console →</a>` : ''}
        <a class="home-btn ${isTextModel ? 'home-btn-ghost' : 'home-btn-primary'}" href="/console/keys/">Get API key →</a>
        <a class="home-btn home-btn-ghost" href="/console/?view=balance">Add USDC credits →</a>
        ${item.source === 'apple_silicon' ? '<a class="home-btn home-btn-ghost" href="/host/">Run local on Mac →</a>' : ''}
      </div>
    </section>

    <section class="model-detail-stats" aria-label="Token pricing and specifications">
      <div class="model-detail-stat">
        <div class="model-detail-stat-lbl">Input / 1M</div>
        <div class="model-detail-stat-val">${renderPriceValue(unpriced ? unpriced.price : item.price?.prompt, showRef ? cmp.officialPrompt : null)}${memberPriceMarkHtml(item.price)}</div>
        <div class="model-detail-stat-sub">${showRef && cmp.officialPrompt ? `vs ${escapeHtml(cmp.officialPrompt)} ${escapeHtml(cmp.benchmarkLabel)}` : escapeHtml(unpriced?.priceSub || 'Standard prompt tokens')}</div>
      </div>
      <div class="model-detail-stat">
        <div class="model-detail-stat-lbl">Output / 1M</div>
        <div class="model-detail-stat-val">${renderPriceValue(unpriced ? unpriced.price : item.price?.completion, showRef ? cmp.officialCompletion : null, 'pricing-price-out')}${memberPriceMarkHtml(item.price)}</div>
        <div class="model-detail-stat-sub">${showRef && cmp.officialCompletion ? `vs ${escapeHtml(cmp.officialCompletion)} ${escapeHtml(cmp.benchmarkLabel)}` : escapeHtml(unpriced?.priceSub || 'Generated tokens')}</div>
      </div>
      <div class="model-detail-stat">
        <div class="model-detail-stat-lbl">Cached Input / 1M</div>
        <div class="model-detail-stat-val">${renderPriceValue(unpriced ? unpriced.price : item.price?.cached, showRef ? item.price?.originalCached : null)}${item.price?.cached ? memberPriceMarkHtml(item.price) : ''}</div>
        <div class="model-detail-stat-sub">${unpriced ? escapeHtml(unpriced.priceSub) : 'With <code>X-MacProvider-Conversation</code>'}</div>
      </div>
      <div class="model-detail-stat">
        <div class="model-detail-stat-lbl">Context &amp; Output</div>
        <div class="model-detail-stat-val">${escapeHtml(ctxTokens ? formatContextWindow(ctxTokens) : '—')}</div>
        <div class="model-detail-stat-sub">${escapeHtml(maxOutTokens ? `Max output: ${formatContextWindow(maxOutTokens)} tokens` : (item.capabilities?.join(' · ') || 'chat'))}${reasoningEfforts.length ? ` · Efforts: ${escapeHtml(reasoningEfforts.join(', '))}` : ''}</div>
      </div>
      <div class="model-detail-stat">
        <div class="model-detail-stat-lbl">Routing Pool</div>
        <div class="model-detail-stat-val" style="font-size:16px;">${escapeHtml(poolLabel)}</div>
        <div class="model-detail-stat-sub">${escapeHtml(capacitySub)}</div>
      </div>
      <div class="model-detail-stat">
        <div class="model-detail-stat-lbl">Payment &amp; Quota</div>
        <div class="model-detail-stat-val" style="font-size:16px;">${escapeHtml(quotaTitle)}</div>
        <div class="model-detail-stat-sub">${escapeHtml(quotaSub)}</div>
      </div>
    </section>
    ${memberPriceNoteText(item.price) ? `<p class="pricing-member-note">${escapeHtml(memberPriceNoteText(item.price))}</p>` : ''}
    ${deepseekComparisonHtml(item)}

    <section class="model-detail-section" aria-label="One-line API integration">
      <h2>One-line API switch</h2>
      <p class="hint" style="margin:0;">OpenAI-compatible endpoint at <code>https://api.malibu.tech/v1</code>. Pass your Malibu key via <code>Authorization: Bearer ...</code>.</p>
      <div class="model-detail-code-tabs">
        <div class="est-cache-pills" role="group" aria-label="Snippet language">
          <button type="button" data-snip-tab="curl" aria-pressed="true">curl</button>
          <button type="button" data-snip-tab="python" aria-pressed="false">Python</button>
          <button type="button" data-snip-tab="typescript" aria-pressed="false">TypeScript</button>
        </div>
        <button type="button" class="copy-id-btn" data-copy-snippet><span data-copy-label>Copy snippet</span></button>
      </div>
      <pre class="dev-code" data-snip-panel="curl"><code>${escapeHtml(snips.curl)}</code></pre>
      <pre class="dev-code" data-snip-panel="python" hidden><code>${escapeHtml(snips.python)}</code></pre>
      <pre class="dev-code" data-snip-panel="typescript" hidden><code>${escapeHtml(snips.typescript)}</code></pre>
    </section>

    ${Number.isFinite(inRate) && Number.isFinite(outRate) ? `
    <section class="cost-estimator" data-detail-estimator aria-label="Model monthly cost estimator">
      <div class="cost-estimator-head">
        <h2>Estimate monthly spend for ${escapeHtml(item.name)}</h2>
        <p class="hint" style="margin:0;">Exact Pay-As-You-Go math at listed rates${item.source === 'apple_silicon' ? ' (after optional 1M/day Mac pool tokens on eligible accounts)' : ''}.</p>
      </div>
      <div class="cost-estimator-grid">
        <div class="est-controls">
          <div class="est-slider-field">
            <div class="est-slider-head">
              <label for="detail-in-m">Input volume</label>
              <output for="detail-in-m" data-d-in-val>10M tokens</output>
            </div>
            <input id="detail-in-m" type="range" min="1" max="500" step="1" value="10" data-d-in />
          </div>
          <div class="est-slider-field">
            <div class="est-slider-head">
              <label for="detail-out-m">Output volume</label>
              <output for="detail-out-m" data-d-out-val>2M tokens</output>
            </div>
            <input id="detail-out-m" type="range" min="1" max="200" step="1" value="2" data-d-out />
          </div>
          <div class="est-slider-field">
            <div class="est-slider-head">
              <label>Sticky conversation cache hit</label>
            </div>
            <div class="est-cache-pills" role="group">
              <button type="button" data-d-cache="0" aria-pressed="false">0%</button>
              <button type="button" data-d-cache="50" aria-pressed="true">50%</button>
              <button type="button" data-d-cache="80" aria-pressed="false">80%</button>
            </div>
          </div>
        </div>
        <div class="est-summary">
          <div class="est-summary-kicker">Monthly pay-as-you-go estimate</div>
          <div class="est-total" data-d-total>—</div>
          <dl class="est-breakdown">
            <div><dt>Input cost</dt><dd data-d-in-cost>—</dd></div>
            <div><dt>Output cost</dt><dd data-d-out-cost>—</dd></div>
            <div><dt>Cache savings</dt><dd class="est-savings" data-d-savings>—</dd></div>
          </dl>
          <a href="/console/?view=balance" class="home-btn home-btn-primary">Fund USDC balance →</a>
        </div>
      </div>
    </section>` : ''}

    ${(prov || item.minRamGb != null) ? `
    <section class="model-detail-section" aria-label="Weights provenance and local compatibility">
      <h2>Weights provenance &amp; Apple Silicon fit</h2>
      <dl class="model-detail-prov-dl">
        ${prov?.weights ? `<dt>Weights</dt><dd><a href="https://huggingface.co/${escapeHtml(prov.weights)}" target="_blank" rel="noopener"><code>${escapeHtml(prov.weights)}</code></a>${prov.weightsNote ? `<br><span class="hint">${escapeHtml(prov.weightsNote)}</span>` : ''}</dd>` : ''}
        ${prov?.mlx ? `<dt>MLX Conversion</dt><dd><a href="https://huggingface.co/${escapeHtml(prov.mlx)}" target="_blank" rel="noopener"><code>${escapeHtml(prov.mlx)}</code></a>${prov.revision ? `<br><span class="hint">Revision <code>${escapeHtml(prov.revision.slice(0, 12))}</code></span>` : ''}</dd>` : ''}
        ${prov?.base ? `<dt>Base Release</dt><dd><a href="https://huggingface.co/${escapeHtml(prov.base)}" target="_blank" rel="noopener"><code>${escapeHtml(prov.base)}</code></a></dd>` : ''}
        ${prov?.license ? `<dt>License</dt><dd>${escapeHtml(prov.license)}</dd>` : ''}
        ${item.minRamGb != null ? `<dt>Local Mac Fit</dt><dd>${escapeHtml(macFitLabel(item.minRamGb))} (minimum floor ${escapeHtml(String(item.minRamGb))} GB). <a href="/host/">Download Malibu for Mac →</a></dd>` : ''}
      </dl>
    </section>` : ''}

    ${related.length ? `
    <section class="model-detail-section" aria-label="Other models on Malibu">
      <div class="models-results-row" style="margin-bottom:12px;">
        <h2 style="margin:0;">Related models</h2>
        <a href="/models/" style="color:#FFC629;font-size:13.5px;">Full pricing directory →</a>
      </div>
      <div class="pricing-table-wrap">
        <table class="pricing-table">
          <thead>
            <tr>
              <th scope="col">Model</th>
              <th scope="col" class="pricing-th-num">Input</th>
              <th scope="col" class="pricing-th-num">Output</th>
              <th scope="col">Pool</th>
              <th scope="col" class="pricing-th-action"><span class="sr-only">Details</span></th>
            </tr>
          </thead>
          <tbody>
            ${related.map((r) => {
              const rHref = modelPageHref(r);
              const rBadge = modelFamilyBadge(r);
              const rPool = r.source === 'apple_silicon' ? 'Apple Silicon' : (r.tee ? 'NVIDIA TEE' : 'Router');
              return `<tr class="pricing-row" data-model-href="${escapeHtml(rHref)}">
                <td class="pricing-cell-model">
                  <div class="pricing-model-cell-flex">
                    <span class="pricing-monogram" data-family="${escapeHtml(rBadge.family)}" aria-hidden="true">${escapeHtml(rBadge.letter)}</span>
                    <div class="pricing-model-stack">
                      <span class="pricing-model-name"><a class="pricing-row-link" href="${escapeHtml(rHref)}">${escapeHtml(r.name)}</a>${memberPriceMarkHtml(r.price)}</span>
                      <code class="pricing-id-code" style="font-size:11.5px;color:rgba(250,251,255,0.52);">${escapeHtml(r.id)}</code>
                    </div>
                  </div>
                </td>
                <td class="pricing-cell-num">${escapeHtml(r.price?.prompt || '—')}</td>
                <td class="pricing-cell-num"><span class="pricing-price-out">${escapeHtml(r.price?.completion || '—')}</span></td>
                <td class="pricing-cell-meta">${escapeHtml(rPool)}</td>
                <td class="pricing-cell-action"><a class="pricing-row-chevron" href="${escapeHtml(rHref)}" aria-label="View ${escapeHtml(r.name)}">›</a></td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>${relatedMemberNoteHtml(related)}
      </div>
    </section>` : ''}
  `;

  // Snippet tab wiring
  let activeLang = 'curl';
  root.querySelectorAll('[data-snip-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeLang = btn.dataset.snipTab;
      root.querySelectorAll('[data-snip-tab]').forEach((b) => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'));
      root.querySelectorAll('[data-snip-panel]').forEach((p) => {
        p.hidden = p.dataset.snipPanel !== activeLang;
      });
    });
  });
  const copySnipBtn = root.querySelector('[data-copy-snippet]');
  copySnipBtn?.addEventListener('click', async () => {
    const code = snips[activeLang] || '';
    try { await navigator.clipboard.writeText(code); } catch {}
    const lbl = copySnipBtn.querySelector('[data-copy-label]');
    if (lbl) lbl.textContent = 'Copied';
    setTimeout(() => { if (lbl) lbl.textContent = 'Copy snippet'; }, 1500);
  });

  // Related row clicks
  root.querySelectorAll('tr[data-model-href]').forEach((tr) => {
    tr.addEventListener('click', (e) => {
      if (e.target.closest('a, button')) return;
      window.location.assign(tr.dataset.modelHref);
    });
  });

  // Scoped Cost Estimator
  if (Number.isFinite(inRate) && Number.isFinite(outRate)) {
    let inM = 10;
    let outM = 2;
    let cachePct = 50;
    const inEl = root.querySelector('[data-d-in]');
    const outEl = root.querySelector('[data-d-out]');
    const cacheBtns = [...root.querySelectorAll('[data-d-cache]')];

    const paintEst = () => {
      const hitFrac = cachePct / 100;
      const inCost = inM * ((1 - hitFrac) * inRate + hitFrac * cacheRate);
      const outCost = outM * outRate;
      const uncachedIn = inM * inRate;
      const saved = Math.max(0, uncachedIn - inCost);
      root.querySelector('[data-d-in-val]').textContent = `${inM}M tokens`;
      root.querySelector('[data-d-out-val]').textContent = `${outM}M tokens`;
      root.querySelector('[data-d-total]').textContent = fmtEstUsd(inCost + outCost);
      root.querySelector('[data-d-in-cost]').textContent = fmtEstUsd(inCost);
      root.querySelector('[data-d-out-cost]').textContent = fmtEstUsd(outCost);
      root.querySelector('[data-d-savings]').textContent = saved > 0 ? `-${fmtEstUsd(saved)}` : '$0.00';
    };
    inEl?.addEventListener('input', () => { inM = Number(inEl.value) || 1; paintEst(); });
    outEl?.addEventListener('input', () => { outM = Number(outEl.value) || 1; paintEst(); });
    cacheBtns.forEach((b) => {
      b.addEventListener('click', () => {
        cachePct = Number(b.dataset.dCache) || 0;
        cacheBtns.forEach((x) => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
        paintEst();
      });
    });
    paintEst();
  }
}

// Live KBF status strip. Fetched once per slug; re-mounted after each render
// because renderDetail replaces the whole root. Signatures are checked here
// against the pinned signer, same as /verify/.
const kbfRequests = new Map();
function loadKbf(slug) {
  if (!kbfRequests.has(slug)) {
    kbfRequests.set(slug, fetch(`/api/model-verify?model=${encodeURIComponent(slug)}`, {
      headers: { Accept: 'application/json' },
      credentials: 'omit',
    })
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null));
  }
  return kbfRequests.get(slug);
}

const KBF_TONE = { pass: 'is-pass', fail: 'is-fail', warn: 'is-warn', muted: 'is-muted' };
let kbfMountSeq = 0;

async function mountKbf(root, modelId) {
  const seq = ++kbfMountSeq;
  let data = null;
  let slug = '';
  for (const cand of candidateSlugs(modelId)) {
    data = await loadKbf(cand);
    if (data?.services?.some((s) => s.service_slug === cand)) {
      slug = cand;
      break;
    }
  }
  const svc = slug ? data.services.find((s) => s.service_slug === slug) : null;
  const check = svc ? await checkBundle(data) : null;
  if (seq !== kbfMountSeq) return; // a newer render owns the strip
  root.querySelector('.model-detail-kbf')?.remove();
  if (!svc) return;
  const sum = serviceSummary(svc, { genuine: check.genuine });
  const strip = document.createElement('section');
  strip.className = `model-detail-kbf ${KBF_TONE[sum.tone] || ''}`;
  strip.setAttribute('aria-label', 'Live model verification');
  const text = document.createElement('div');
  text.className = 'model-detail-kbf-text';
  const label = document.createElement('strong');
  label.textContent = sum.label;
  const sub = document.createElement('span');
  sub.textContent = sum.checkedAt
    ? `Signature checked in your browser, probed ${formatUtc(sum.checkedAt)}. KBF, prompt bloat, stream, tool call and billing checks.`
    : (check.pinned ? 'No verified receipt yet.' : 'Receipts are not shown as verified until the signer key is pinned.');
  text.append(label, sub);
  const link = document.createElement('a');
  link.className = 'home-btn home-btn-ghost';
  link.href = `/verify/#${encodeURIComponent(slug)}`;
  link.textContent = 'View signed receipt →';
  strip.append(text, link);
  const hero = root.querySelector('.model-detail-hero');
  if (hero) hero.after(strip);
  else root.prepend(strip);
}

async function init() {
  const root = document.querySelector('[data-model-detail-root]');
  if (!root) return;
  bindCopyHandlers(root);
  const slug = requestedSlug();
  const isPrerendered = root.dataset.prerendered === 'true';
  let kbfSlug = slug;

  if (!isPrerendered) {
    const initialItems = buildPricingCatalog({});
    const initialMatch = findCatalogItemBySlug(initialItems, slug);
    if (initialMatch) {
      renderDetail(root, initialMatch, initialItems);
      kbfSlug = initialMatch.id;
    }
  } else {
    // Wire interactive snippet tabs on prerendered DOM before live feeds finish loading.
    let activeLang = 'curl';
    root.querySelectorAll('[data-snip-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeLang = btn.dataset.snipTab;
        root.querySelectorAll('[data-snip-tab]').forEach((b) => b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'));
        root.querySelectorAll('[data-snip-panel]').forEach((p) => {
          p.hidden = p.dataset.snipPanel !== activeLang;
        });
      });
    });
    const copySnipBtn = root.querySelector('[data-copy-snippet]');
    copySnipBtn?.addEventListener('click', async () => {
      const activePanel = root.querySelector(`[data-snip-panel="${activeLang}"] code`);
      const code = activePanel?.textContent || '';
      if (!code) return;
      try { await navigator.clipboard.writeText(code); } catch {}
      const lbl = copySnipBtn.querySelector('[data-copy-label]');
      if (lbl) lbl.textContent = 'Copied';
      setTimeout(() => { if (lbl) lbl.textContent = 'Copy snippet'; }, 1500);
    });
  }

  if (shouldLoadKbf(kbfSlug)) mountKbf(root, kbfSlug);

  const [routability, routerStats, rateCard, liveModels] = await Promise.all([
    getJson(ROUTABILITY_URL).catch(() => null),
    getJson(ROUTER_STATS_URL).catch(() => null),
    loadDisplayRateCard(getJson).catch(() => null),
    getJson(LIVE_MODELS_URL).catch(() => null),
  ]);

  const anyLiveFeed = Boolean(routability || routerStats || rateCard || liveModels);
  if (isPrerendered && !anyLiveFeed) return;

  const { view, item: match, items } = resolveModelPage({ routability, routerStats, rateCard, liveModels }, slug);
  if (view !== 'detail') {
    if (!isPrerendered) (view === 'loadError' ? renderLoadError : renderNotFound)(root, slug);
    return;
  }
  renderDetail(root, match, items);
  if (shouldLoadKbf(match)) mountKbf(root, match.id);
}

if (typeof document !== 'undefined') {
  init();
}
