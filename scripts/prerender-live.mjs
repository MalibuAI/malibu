#!/usr/bin/env node
/**
 * Build-time prerender of live network data into static HTML.
 *
 * vite.config.js calls loadLiveData() once per build and transformLiveHtml()
 * on every HTML page. Regions marked <!--live:NAME-->…<!--/live:NAME--> are
 * replaced, and network counters marked data-metric="…" get their values, so
 * crawlers and no-JS visitors see real rows. Page scripts refresh the same
 * regions from the live feeds after load.
 *
 * If a feed cannot be fetched during the build, the committed snapshot in
 * src/data/live-snapshot.json is used and the page says which time it shows.
 *
 *   node scripts/prerender-live.mjs --refresh-snapshot   # rewrite the snapshot
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  buildPricingCatalog,
  modelPageHref,
  modelPageSlug,
  renderAgentTokenCostBar,
  renderHomeModelRows,
  renderModelCards,
  renderPopularModelsBar,
  renderPricingTable,
  renderSnippetPanels,
  snippetModelId,
  escapeHtml,
  listPrice,
  memberPriceMarkHtml,
  paygPrice,
} from '../src/models-data.mjs';
import { parseUsdPrice } from '../src/pricing-benchmarks.mjs';
import { telemetryStripRenderer } from '../src/models-stats.mjs';
import { HOST_CATALOG, evaluateHostCompatibility } from '../j/host-compatibility.mjs';
import { loadLiveHostCatalog } from '../api/_host-catalog-loader.mjs';
import {
  hostFitProfileText,
  hostFitSourceText,
  renderHostFitResults,
} from '../j/host-fit-render.mjs';
import { DEFAULT_LIVE_MODELS_URL, DEFAULT_ROUTER_STATS_URL, mergeRouterStats } from '../src/network-router.mjs';
import {
  buildTierValue,
  renderTierValue,
  renderValueModelButtonsHtml,
  renderValueWorkloadButtonsHtml,
  withLivePayg,
} from '../src/tier-value.mjs';
import { applyTopTierDisplayPrices, memberDisplayNoteText, PLANS_CATALOG_API_PATH } from '../src/member-display-prices.mjs';
import { DEFAULT_MEMBER_TIERS_CATALOG, UNLIMITED_PLAN, normalizeMemberTiersCatalog } from '../src/plans-data.mjs';
import {
  renderMemberRateRowsHtml,
  renderTierCardModelsSectionHtml,
} from '../src/plans-page.mjs';
import { loadRateCard } from '../src/rate-card-source.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SNAPSHOT_PATH = join(root, 'src', 'data', 'live-snapshot.json');
const API = 'https://api.malibu.tech';
const FEEDS = {
  routability: `${API}/v1/stats/routability`,
  overview: `${API}/v1/stats/overview`,
  rateCard: `${API}/v1/rate-card`, // read through loadRateCard (merged view first)
  // member_tiers drives the member prices on visible price lists
  // (src/member-display-prices.mjs); the plain card stays in data.rateCard.
  plansCatalog: `${API}${PLANS_CATALOG_API_PATH}`,
};
const ROUTER_STATS_URL = process.env.VITE_MALIBU_ROUTER_STATS_URL || DEFAULT_ROUTER_STATS_URL;
const LIVE_MODELS_URL = process.env.VITE_MALIBU_LIVE_MODELS_URL || DEFAULT_LIVE_MODELS_URL;
// Default profile the /host fit preview shows before the visitor's Mac is
// detected; matches the page's preselected 32 GB+ minimum options.
const HOST_DEFAULT_PROFILE = { chip: 'Apple M4', ramGb: 32 };

async function fetchJson(url, timeoutMs, attempts = 2) {
  let lastErr;
  for (let i = 0; i < attempts; i += 1) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}

function readSnapshot() {
  return JSON.parse(readFileSync(SNAPSHOT_PATH, 'utf8'));
}

export async function loadLiveData({ timeoutMs = 15000, offline = process.env.MALIBU_PRERENDER_OFFLINE === '1' } = {}) {
  const snapshot = readSnapshot();
  const data = {};
  const sources = {};
  for (const [key, url] of Object.entries(FEEDS)) {
    if (!offline) {
      try {
        data[key] = key === 'rateCard'
          ? await loadRateCard((u) => fetchJson(u, timeoutMs), API)
          : await fetchJson(url, timeoutMs);
        sources[key] = 'live';
        continue;
      } catch (err) {
        console.warn(`[prerender-live] ${key}: ${err.message}; using committed snapshot`);
      }
    }
    data[key] = snapshot[key];
    sources[key] = 'snapshot';
  }
  if (!offline && ROUTER_STATS_URL) {
    try {
      data.routerStats = await fetchJson(ROUTER_STATS_URL, timeoutMs);
      sources.routerStats = 'live';
    } catch (err) {
      console.warn(`[prerender-live] routerStats: ${err.message}; continuing without router stats`);
      data.routerStats = snapshot.routerStats || null;
      sources.routerStats = 'snapshot';
    }
  } else {
    data.routerStats = snapshot.routerStats || null;
    sources.routerStats = 'snapshot';
  }
  if (!offline && LIVE_MODELS_URL) {
    try {
      data.liveModels = await fetchJson(LIVE_MODELS_URL, timeoutMs);
      sources.liveModels = 'live';
    } catch (err) {
      console.warn(`[prerender-live] liveModels: ${err.message}; continuing without live /v1/models metadata`);
      data.liveModels = snapshot.liveModels || null;
      sources.liveModels = 'snapshot';
    }
  } else {
    data.liveModels = snapshot.liveModels || null;
    sources.liveModels = 'snapshot';
  }
  if (!offline) {
    try {
      const liveHost = await loadLiveHostCatalog({ timeoutMs, includeNetworkFeeds: false });
      data.hostCatalog = liveHost.catalog;
      sources.hostCatalog = liveHost.sources.catalog;
    } catch (err) {
      console.warn(`[prerender-live] hostCatalog: ${err.message}; using committed snapshot`);
      data.hostCatalog = HOST_CATALOG;
      sources.hostCatalog = 'snapshot';
    }
  } else {
    data.hostCatalog = HOST_CATALOG;
    sources.hostCatalog = 'snapshot';
  }
  data.sources = sources;
  return data;
}

function replaceRegion(html, name, content) {
  const re = new RegExp(`(<!--live:${name}-->)[\\s\\S]*?(<!--/live:${name}-->)`, 'g');
  return html.replace(re, (_, open, close) => `${open}${content}${close}`);
}

// <!--live:model-rate:MODEL_ID-->fallback<!--/live:model-rate:MODEL_ID--> is one
// model's "in / out" price, with the "*" on a member price. The fallback stays
// when the model has no rate.
function replaceModelRates(html, rateCard) {
  return html.replace(/(<!--live:model-rate:([\w./-]+)-->)([\s\S]*?)(<!--\/live:model-rate:\2-->)/g, (_, open, id, fallback, close) => {
    const price = listPrice(rateCard, id);
    const content = price
      ? `${escapeHtml(price.prompt)} / ${escapeHtml(price.completion)}${memberPriceMarkHtml(price)}`
      : fallback;
    return `${open}${content}${close}`;
  });
}

// <!--live:model-savings:MODEL_ID:IN/OUT-->fallback<!--/live:model-savings--> is
// how far the shown price is below another price (USD per 1M in / out), such as
// "57%", with the "*" when it is a member price: the smaller of the two savings,
// rounded down, so the claim holds for both. Use it on pages with the member
// note. The fallback stays when the model has no rate or a rate of zero.
function replaceModelSavings(html, rateCard) {
  return html.replace(/(<!--live:model-savings:([\w./-]+):([\d.]+)\/([\d.]+)-->)([\s\S]*?)(<!--\/live:model-savings-->)/g, (_, open, id, input, output, fallback, close) => {
    const price = listPrice(rateCard, id);
    const [priceIn, priceOut] = [parseUsdPrice(price?.prompt), parseUsdPrice(price?.completion)];
    const saved = Math.min(1 - priceIn / Number(input), 1 - priceOut / Number(output));
    const content = priceIn > 0 && priceOut > 0 && Number.isFinite(saved)
      ? `${Math.max(0, Math.floor(saved * 100 + 1e-9))}%${memberPriceMarkHtml(price)}`
      : fallback;
    return `${open}${content}${close}`;
  });
}

// Same compact format as nfmt() in src/network.js.
function nfmt(n) {
  if (n === null || n === undefined || n === '') return '—';
  const num = Number(n);
  if (!Number.isFinite(num)) return '—';
  const abs = Math.abs(num);
  if (abs >= 1e12) return (num / 1e12).toFixed(2).replace(/\.?0+$/, '') + 'T';
  if (abs >= 1e9) return (num / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B';
  if (abs >= 1e6) return (num / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M';
  if (abs >= 1e4) return num.toLocaleString('en-US', { maximumFractionDigits: 0 });
  return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

const NETWORK_METRICS = [
  'tokens_served_total', 'requests_total', 'nodes_online', 'bandwidth_gb_per_s',
  'gpu_cores_total', 'cpu_cores_total', 'unified_ram_gb_total', 'models_serving',
  'tokens_in_total', 'tokens_out_total', 'tokens_24h', 'requests_24h',
  'models_total_count', 'models_catalog_count', 'network_power_kw',
];

function fillNetworkMetrics(html, overview) {
  const n = overview?.network || {};
  const router = overview?.router || {};
  const derived = {
    ...n,
    today_tokens_utc: router?.today_utc?.tokens,
    today_requests_utc: router?.today_utc?.requests,
    router_models_count: Array.isArray(router.models) ? router.models.length : undefined,
    router_tee_count: Array.isArray(router.models) ? router.models.filter((m) => m.tee).length : undefined,
  };
  let out = html;
  for (const name of [...NETWORK_METRICS, 'today_tokens_utc', 'today_requests_utc', 'router_models_count', 'router_tee_count']) {
    if (derived[name] === undefined) continue;
    const re = new RegExp(`(data-metric="${name}"[^>]*>)—(<)`, 'g');
    out = out.replace(re, `$1${escapeHtml(nfmt(derived[name]))}$2`);
  }
  return out;
}

function asOfText(feed, source) {
  const at = typeof feed?.generated_at === 'string' ? feed.generated_at : null;
  if (!at) return '';
  const when = at.replace('T', ' ').replace(/:\d\dZ$/, ' UTC').replace(/Z$/, ' UTC');
  return source === 'live'
    ? `Snapshot from the live feed at ${when}. Refreshes in your browser.`
    : `Saved snapshot from ${when}. Refreshes in your browser.`;
}

export function renderModelsItemListJsonLd(catalog = []) {
  const seen = new Set();
  const itemListElement = [];
  for (const item of Array.isArray(catalog) ? catalog : []) {
    if (!item || !item.id || item.id === 'default') continue;
    const slug = modelPageSlug(item.id);
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);

    const availability = item.status === 'off'
      ? 'https://schema.org/OutOfStock'
      : 'https://schema.org/InStock';
    const listed = paygPrice(item.price);
    const inUsd = listed?.prompt ? Number(String(listed.prompt).replace(/^\$/, '')) : NaN;
    const outUsd = listed?.completion ? Number(String(listed.completion).replace(/^\$/, '')) : NaN;
    const unitQty = { '@type': 'QuantitativeValue', value: 1000000, unitText: 'tokens' };
    const priceSpec = [];
    if (Number.isFinite(inUsd)) {
      priceSpec.push({
        '@type': 'UnitPriceSpecification',
        name: 'Input tokens per 1M',
        price: inUsd.toFixed(4).replace(/\.?0+$/, ''),
        priceCurrency: 'USD',
        referenceQuantity: unitQty,
      });
    }
    if (Number.isFinite(outUsd)) {
      priceSpec.push({
        '@type': 'UnitPriceSpecification',
        name: 'Output tokens per 1M',
        price: outUsd.toFixed(4).replace(/\.?0+$/, ''),
        priceCurrency: 'USD',
        referenceQuantity: unitQty,
      });
    }
    const app = {
      '@type': 'SoftwareApplication',
      name: item.name || item.id,
      identifier: item.id,
      applicationCategory: 'AI Inference Model',
      url: `https://malibu.tech${modelPageHref(item.id)}`,
      ...(priceSpec.length
        ? {
            offers: {
              '@type': 'Offer',
              priceCurrency: 'USD',
              availability,
              priceSpecification: priceSpec,
            },
          }
        : {}),
    };
    itemListElement.push({
      '@type': 'ListItem',
      position: itemListElement.length + 1,
      item: app,
    });
  }
  const payload = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'Malibu AI Models & Pricing Catalog',
    url: 'https://malibu.tech/models/',
    numberOfItems: itemListElement.length,
    itemListElement,
  };
  const safeJson = JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  return `<script type="application/ld+json">${safeJson}</script>`;
}

export function transformLiveHtml(html, data) {
  if (!html.includes('<!--live:') && !html.includes('data-metric=')) return html;
  const { routability, rateCard: plainRateCard, overview, routerStats = null, liveModels = null, sources = {} } = data;
  // Visible price lists show member models at the top member tier price;
  // JSON-LD below keeps pay-as-you-go through price.payg.
  const rateCard = applyTopTierDisplayPrices(plainRateCard, data.plansCatalog);
  let out = html;
  out = replaceRegion(out, 'home-models', renderHomeModelRows(routability, rateCard, routerStats, liveModels));
  out = replaceRegion(out, 'pricing-rows', renderPricingTable(routability, rateCard, routerStats, liveModels, telemetryStripRenderer(null)));
  out = replaceRegion(out, 'model-cards', renderModelCards(routability, rateCard, routerStats, liveModels, telemetryStripRenderer(null)));
  out = replaceRegion(out, 'models-asof', escapeHtml(asOfText(routability, sources.routability)));
  if (
    out.includes('<!--live:member-rate-rows-->')
    || out.includes('<!--live:member-tier-models-->')
    || out.includes('<!--live:member-value-models-->')
  ) {
    const livePlans = normalizeMemberTiersCatalog(data.plansCatalog)
      || normalizeMemberTiersCatalog(DEFAULT_MEMBER_TIERS_CATALOG);
    if (livePlans?.models?.length && livePlans?.tiers?.length) {
      const pricedModels = withLivePayg(livePlans.models, plainRateCard);
      out = replaceRegion(out, 'member-rate-rows', renderMemberRateRowsHtml(pricedModels, livePlans.tiers, routerStats));
      out = replaceRegion(out, 'member-tier-models', renderTierCardModelsSectionHtml(livePlans.models, routerStats));
      const value = buildTierValue(pricedModels, livePlans.tiers, livePlans.windowDays);
      if (value) {
        const view = renderTierValue(value);
        out = replaceRegion(out, 'member-value-head', escapeHtml(view.headline));
        out = replaceRegion(out, 'member-value-note', view.noteHtml);
        out = replaceRegion(out, 'member-value-models', renderValueModelButtonsHtml(value.choices, value.model.apiId));
        out = replaceRegion(out, 'member-value-workloads', renderValueWorkloadButtonsHtml(value.workloadId));
        for (const [id, html] of Object.entries(view.cards)) out = replaceRegion(out, `member-value-${id}`, html);
      }
    }
  }
  out = replaceModelRates(out, rateCard);
  out = replaceModelSavings(out, rateCard);
  if (out.includes('<!--live:unlimited-seat-price-->')) {
    out = replaceRegion(out, 'unlimited-seat-price', `$${UNLIMITED_PLAN.priceUsd}/mo`);
  }
  // The note explains the "*": only on a page whose price list has one.
  out = replaceRegion(out, 'member-price-note', out.includes('class="pricing-member-mark"') ? escapeHtml(memberDisplayNoteText(rateCard)) : '');
  if (out.includes('<!--live:models-') || out.includes('<!--live:agent-cost-bar-->') || out.includes('<!--live:popular-models-->')) {
    const catalog = buildPricingCatalog({ routability, rateCard, routerStats, liveModels });
    const activeCount = catalog.filter((m) => m.status !== 'off').length;
    out = replaceRegion(out, 'models-jsonld', renderModelsItemListJsonLd(catalog));
    out = replaceRegion(out, 'models-total', String(catalog.length));
    out = replaceRegion(out, 'models-live', String(activeCount));
    out = replaceRegion(out, 'models-count-label', `Showing all ${catalog.length} models`);
    out = replaceRegion(out, 'agent-cost-bar', renderAgentTokenCostBar(catalog));
    out = replaceRegion(out, 'popular-models', renderPopularModelsBar(catalog));
  }
  const modelId = snippetModelId(routability, routerStats);
  out = replaceRegion(out, 'dev-snippets', renderSnippetPanels(modelId));
  out = replaceRegion(out, 'dev-model-id', escapeHtml(modelId));
  if (out.includes('<!--live:host-fit')) {
    const fit = evaluateHostCompatibility(HOST_DEFAULT_PROFILE, {
      catalog: data.hostCatalog || HOST_CATALOG,
      // Provider earnings: the plain pay-as-you-go card.
      rateCard: plainRateCard,
      routability,
    });
    out = replaceRegion(out, 'host-fit', renderHostFitResults(fit));
    out = replaceRegion(out, 'host-fit-profile', escapeHtml(hostFitProfileText(fit)));
    out = replaceRegion(out, 'host-fit-source', escapeHtml(hostFitSourceText(fit)));
  }
  if (out.includes('data-metric=')) {
    const combinedOverview = mergeRouterStats(overview, routerStats, { liveModels });
    out = fillNetworkMetrics(out, combinedOverview);
    out = replaceRegion(out, 'network-asof', escapeHtml(asOfText(overview, sources.overview)));
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href && process.argv.includes('--refresh-snapshot')) {
  const data = await loadLiveData({ timeoutMs: 15000 });
  if (Object.values(data.sources).some((s) => s !== 'live')) {
    console.error('A live feed failed; snapshot not rewritten.');
    process.exit(1);
  }
  delete data.overview.timeseries;
  delete data.routability.providers;
  const snapshot = {
    note: 'Build-time fallback used only when the live feeds cannot be fetched during the build. Refresh with: node scripts/prerender-live.mjs --refresh-snapshot',
    routability: data.routability,
    overview: data.overview,
    rateCard: data.rateCard,
    ...(data.plansCatalog ? { plansCatalog: data.plansCatalog } : {}),
    ...(data.routerStats ? { routerStats: data.routerStats } : {}),
  };
  writeFileSync(SNAPSHOT_PATH, JSON.stringify(snapshot, null, 2) + '\n');
  console.log(`Snapshot written: routability ${data.routability.generated_at}`);
}
