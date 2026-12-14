import { mergeRouterStats } from './network-router.mjs';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const isTouch = matchMedia('(hover: none)').matches || matchMedia('(pointer: coarse)').matches;

const hero = document.querySelector('[data-hero-root]');
if (hero && !isTouch && !reduced) {
  window.addEventListener('mousemove', (e) => {
    const r = hero.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    if (x < -0.1 || x > 1.1 || y < -0.1 || y > 1.1) return;
    hero.style.setProperty('--mx', ((x - 0.5) * 2).toFixed(3));
    hero.style.setProperty('--my', ((y - 0.5) * 2).toFixed(3));
  }, { passive: true });
}

const STATS_URL = '/v1/stats/overview';
const ROUTER_STATS_URL = '/v1/stats/router.json';
const STATUS_URL = '/api/mp/v1/status';

function nfmt(n) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '—';
  const num = Number(n);
  if (!Number.isFinite(num)) return '—';
  const abs = Math.abs(num);
  if (abs >= 1e12) return (num / 1e12).toFixed(2).replace(/\.?0+$/, '') + 'T';
  if (abs >= 1e9) return (num / 1e9).toFixed(2).replace(/\.?0+$/, '') + 'B';
  if (abs >= 1e6) return (num / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'M';
  if (abs >= 1e4) return num.toLocaleString('en-US', { maximumFractionDigits: 0 });
  return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function paintMetric(name, value) {
  document.querySelectorAll(`[data-metric="${name}"]`).forEach((el) => {
    el.textContent = value;
  });
}

let routerEtag = '';
let cachedRouterStats = null;

async function fetchRouterStats() {
  try {
    const headers = { Accept: 'application/json' };
    if (routerEtag) headers['If-None-Match'] = routerEtag;
    const res = await fetch(ROUTER_STATS_URL, { headers, cache: 'no-cache' });
    if (res.status === 304) return cachedRouterStats;
    if (!res.ok) return cachedRouterStats;
    const etag = res.headers.get('etag');
    if (etag) routerEtag = etag;
    cachedRouterStats = await res.json();
    return cachedRouterStats;
  } catch {
    return cachedRouterStats;
  }
}

async function refreshLiveStats() {
  try {
    const [statsRes, statusRes, routerStats] = await Promise.all([
      fetch(STATS_URL, { cache: 'no-store' }).catch(() => null),
      fetch(STATUS_URL, { cache: 'no-store' }).catch(() => null),
      fetchRouterStats(),
    ]);

    let overview = statsRes?.ok ? await statsRes.json().catch(() => null) : null;
    if (!overview && routerStats) {
      overview = { network: {} };
    }
    const merged = overview ? mergeRouterStats(overview, routerStats) : null;
    const n = merged?.network || {};
    const router = merged?.router || {};

    let poolReady = null;
    let poolBusy = null;
    let poolTotal = null;
    if (statusRes?.ok) {
      const s = await statusRes.json().catch(() => null);
      const ready = Number(s?.pool?.ready);
      const busy = Number(s?.pool?.busy);
      const total = Number(s?.pool?.total_providers);
      if (Number.isFinite(ready) && ready >= 0) poolReady = ready;
      if (Number.isFinite(busy) && busy >= 0) poolBusy = busy;
      if (Number.isFinite(total) && total > 0) poolTotal = total;
    }
    const nodes = (n.nodes_online > 0 ? n.nodes_online : null) ?? poolTotal ?? poolReady;

    if (nodes != null) {
      paintMetric('nodes_online', nfmt(nodes));
    }
    if (poolReady != null && poolTotal != null && poolTotal > 0) {
      const breakdown = poolBusy > 0
        ? `${nfmt(poolReady)} ready · ${nfmt(poolBusy)} busy`
        : `${nfmt(poolReady)} ready`;
      paintMetric('nodes_breakdown', breakdown);
    }
    if (n.tokens_served_total != null) {
      paintMetric('tokens_served_total', nfmt(n.tokens_served_total));
    }
    if (n.requests_total != null) {
      paintMetric('requests_total', nfmt(n.requests_total));
    }
    if (n.models_serving != null) {
      paintMetric('models_serving', nfmt(n.models_serving));
    }
    if (n.unified_ram_gb_total != null) {
      paintMetric('unified_ram_gb_total', nfmt(n.unified_ram_gb_total));
    }
    if (n.bandwidth_gb_per_s != null) {
      paintMetric('bandwidth_gb_per_s', nfmt(n.bandwidth_gb_per_s));
    }

    const tok24 = Number(n.tokens_24h || router.tokens_24h || 0);
    const req24 = Number(n.requests_24h || router.requests_24h || 0);
    if (tok24 > 0) {
      paintMetric('tokens_24h', nfmt(tok24));
      const runRateSub = document.querySelector('[data-metric="run_rate_sub"]');
      if (runRateSub) {
        runRateSub.textContent = '~' + nfmt(tok24 * 30) + '/mo pace · ' + nfmt(req24) + ' req';
      }
    }

    const macCount = Number(n.models_serving || 0);
    const routerModels = Array.isArray(router.models) ? router.models : [];
    const isTeeModel = (m) => (typeof m?.tee === 'boolean' ? m.tee : /-tee$/i.test(String(m?.id || m?.slug || '')));
    const routerCount = routerModels.length;
    const teeCount = routerModels.filter(isTeeModel).length;
    const totalModels = Number(n.models_total_count || (macCount + routerCount));
    if (totalModels > 0) {
      paintMetric('models_total_count', nfmt(totalModels));
      const splitSub = document.querySelector('[data-metric="models_split_sub"]');
      if (splitSub && (macCount > 0 || routerCount > 0)) {
        splitSub.textContent = teeCount > 0
          ? nfmt(routerCount) + ' router · ' + nfmt(teeCount) + ' TEE-attested'
          : nfmt(routerCount) + ' router · ' + nfmt(macCount) + ' open-weight pool';
      }
    }

    if (routerModels.length) {
      paintMetric('router_models_count', nfmt(routerModels.length));
      paintMetric('router_tee_count', nfmt(teeCount));
    }
  } catch {
    // Keep prerendered metrics on transient network errors
  }
}

refreshLiveStats();
if (!reduced) {
  setInterval(() => {
    if (!document.hidden) refreshLiveStats();
  }, 20000);
}
