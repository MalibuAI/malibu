// Pure zero-dependency Pareto Frontier chart and auto-routing selector preview.
// Shared across public /models/ and /console/models using CSS custom properties.
import { escapeHtml, modelPageHref } from './models-data.mjs';
import { FRONTIER_BENCHMARK_SOURCE, FRONTIER_UPDATED_AT, lookupFrontierScore } from './frontier-benchmarks.mjs';
import { formatTelemetry, telemetryFor } from './models-stats.mjs';

export const FRONTIER_MIN_FLOOR = 20;
export const FRONTIER_MAX_FLOOR = 65;
export const FRONTIER_OBJECTIVES = Object.freeze(['cheapest', 'balanced', 'fastest']);

const X_TICK_CANDIDATES = [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 25, 50];
const Y_MIN = 20;
const Y_MAX = 70;
const Y_TICKS = [20, 30, 40, 50, 60, 70];

function parseUsdRate(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : NaN;
  if (typeof value !== 'string') return NaN;
  const cleaned = value.trim().replace(/[$,]/g, '');
  if (!cleaned) return NaN;
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : NaN;
}

export function formatFrontierUsd(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n >= 1) return `$${n.toFixed(Number.isInteger(n) ? 0 : 2)}`;
  if (n >= 0.1) return `$${n.toFixed(2)}`;
  return `$${Number(n.toPrecision(3))}`;
}

export function formatCap(cap) {
  const n = Number(cap);
  if (!Number.isFinite(n) || n <= 0) return '';
  return String(Number(n.toFixed(2)));
}

/**
 * Standard 3:1 input/output blended rate in USD per 1M tokens.
 */
export function blendedPricePer1M(inRate, outRate) {
  const inNum = Number(inRate);
  const outNum = Number(outRate);
  if (!Number.isFinite(inNum) || inNum <= 0 || !Number.isFinite(outNum) || outNum <= 0) {
    return NaN;
  }
  return (3 * inNum + outNum) / 4;
}

/**
 * Sort points by ascending blended price (x), descending intelligence (y),
 * and mark strictly undominated points on the Pareto frontier.
 */
export function computeParetoFrontier(rawPoints) {
  const clean = (Array.isArray(rawPoints) ? rawPoints : [])
    .filter((p) => p && Number.isFinite(p.x) && p.x > 0 && Number.isFinite(p.y) && p.y >= 0)
    .map((p) => ({ ...p, isPareto: false }));

  clean.sort((a, b) => {
    if (a.x !== b.x) return a.x - b.x;
    if (b.y !== a.y) return b.y - a.y;
    return String(a.id || '').localeCompare(String(b.id || ''));
  });

  let maxY = -Infinity;
  const frontier = [];
  for (const pt of clean) {
    if (pt.y > maxY) {
      pt.isPareto = true;
      maxY = pt.y;
      frontier.push(pt);
    }
  }
  return { points: clean, frontier };
}

/**
 * Format a Layer 2 auto-routing selector matching Relay grammar.
 */
export function buildAutoSelector({ floor = 45, cap = null, objective = 'balanced' } = {}) {
  const safeFloor = Math.min(
    FRONTIER_MAX_FLOOR,
    Math.max(FRONTIER_MIN_FLOOR, Math.round(Number(floor) || 45)),
  );
  const safeObj = FRONTIER_OBJECTIVES.includes(objective) ? objective : 'balanced';
  const capStr = cap != null && cap !== '' ? formatCap(cap) : '';
  return `aa:${safeFloor}${capStr ? `:${capStr}` : ''}:${safeObj}`;
}

function balancedScore(p) {
  // Higher intelligence per unit log-price wins balanced ranking.
  const denom = Math.log10(Math.max(p.x, 0.05) * 20);
  return denom > 0 ? p.y / denom : p.y;
}

/**
 * Evaluate which models satisfy a selector floor/cap and pick the recommended model.
 */
export function evaluateFrontierSelection(points, { floor = 45, cap = null, objective = 'balanced' } = {}) {
  const safeFloor = Math.min(
    FRONTIER_MAX_FLOOR,
    Math.max(FRONTIER_MIN_FLOOR, Math.round(Number(floor) || 45)),
  );
  const numericCap = cap != null && cap !== '' && Number.isFinite(Number(cap)) && Number(cap) > 0
    ? Number(cap)
    : null;
  const safeObj = FRONTIER_OBJECTIVES.includes(objective) ? objective : 'balanced';

  const evaluated = (Array.isArray(points) ? points : []).map((p) => ({
    ...p,
    isEligible: p.y >= safeFloor && (numericCap == null || p.x <= numericCap),
    isRecommended: false,
  }));

  const eligible = evaluated.filter((p) => p.isEligible);
  let recommended = null;

  if (eligible.length > 0) {
    if (safeObj === 'cheapest') {
      recommended = [...eligible].sort((a, b) => {
        if (a.x !== b.x) return a.x - b.x;
        if (b.y !== a.y) return b.y - a.y;
        return String(a.id || '').localeCompare(String(b.id || ''));
      })[0];
    } else if (safeObj === 'fastest') {
      const withTps = eligible.filter((p) => Number.isFinite(p.tps) && p.tps > 0);
      if (withTps.length > 0) {
        recommended = [...withTps].sort((a, b) => {
          if (b.tps !== a.tps) return b.tps - a.tps;
          if (a.x !== b.x) return a.x - b.x;
          return String(a.id || '').localeCompare(String(b.id || ''));
        })[0];
      }
    }

    if (!recommended) {
      const pool = eligible.some((p) => p.isPareto) ? eligible.filter((p) => p.isPareto) : eligible;
      recommended = [...pool].sort((a, b) => {
        const diff = balancedScore(b) - balancedScore(a);
        if (Math.abs(diff) > 1e-9) return diff;
        if (a.x !== b.x) return a.x - b.x;
        return String(a.id || '').localeCompare(String(b.id || ''));
      })[0];
    }

    if (recommended) recommended.isRecommended = true;
  }

  return {
    eligibleCount: eligible.length,
    recommended,
    points: evaluated,
  };
}

function shortLabel(name) {
  const s = String(name || '').trim();
  return s.length > 22 ? `${s.slice(0, 21)}…` : s;
}

function computePlotDomain(points, cap) {
  const xs = points.map((p) => p.x);
  if (Number.isFinite(cap) && cap > 0) xs.push(cap);
  const rawMin = xs.length ? Math.min(...xs) : 0.1;
  const rawMax = xs.length ? Math.max(...xs) : 10;
  const logMin = Math.floor((Math.log10(Math.max(rawMin, 0.02)) - 0.14) * 10) / 10;
  const logMax = Math.ceil((Math.log10(Math.max(rawMax, rawMin * 1.5, 0.5)) + 0.16) * 10) / 10;
  return { xMin: 10 ** logMin, xMax: 10 ** logMax, logMin, logMax };
}

function rectsOverlap(a, b) {
  return !(a.x2 < b.x1 || a.x1 > b.x2 || a.y2 < b.y1 || a.y1 > b.y2);
}

/**
 * Render an accessible, theme-tokenized SVG Pareto Frontier scatter chart.
 */
export function renderFrontierSvg(
  { points = [], frontier = [], floor = 45, cap = null, selectedId = '' } = {},
  { width = 880, height = 400 } = {},
) {
  const pad = { top: 26, right: 32, bottom: 54, left: 56 };
  const plotW = Math.max(100, width - pad.left - pad.right);
  const plotH = Math.max(100, height - pad.top - pad.bottom);

  const numericCap = cap != null && cap !== '' && Number.isFinite(Number(cap)) && Number(cap) > 0
    ? Number(cap)
    : null;
  const domain = computePlotDomain(points, numericCap);

  const scaleX = (x) => {
    const lx = Math.log10(Math.max(x, domain.xMin));
    const t = (lx - domain.logMin) / (domain.logMax - domain.logMin || 1);
    return pad.left + Math.max(0, Math.min(1, t)) * plotW;
  };
  const scaleY = (y) => {
    const t = (y - Y_MIN) / (Y_MAX - Y_MIN);
    return pad.top + (1 - Math.max(0, Math.min(1, t))) * plotH;
  };

  const floorY = scaleY(Math.min(Y_MAX, Math.max(Y_MIN, Number(floor) || 45)));
  const capX = numericCap != null ? scaleX(numericCap) : null;

  const shadeX = pad.left;
  const shadeW = Math.max(0, (capX != null ? capX : pad.left + plotW) - pad.left);
  const shadeY = pad.top;
  const shadeH = Math.max(0, floorY - pad.top);

  const xTicks = X_TICK_CANDIDATES.filter((t) => t >= domain.xMin * 0.999 && t <= domain.xMax * 1.001);
  const xGrid = xTicks.map((t) => {
    const x = scaleX(t).toFixed(1);
    return `<line class="fr-grid" x1="${x}" y1="${pad.top}" x2="${x}" y2="${pad.top + plotH}" />`
      + `<text class="fr-tick" x="${x}" y="${pad.top + plotH + 20}" text-anchor="middle">${escapeHtml(formatFrontierUsd(t))}</text>`;
  }).join('');

  const yGrid = Y_TICKS.map((t) => {
    const y = scaleY(t).toFixed(1);
    return `<line class="fr-grid" x1="${pad.left}" y1="${y}" x2="${pad.left + plotW}" y2="${y}" />`
      + `<text class="fr-tick" x="${pad.left - 12}" y="${(Number(y) + 4).toFixed(1)}" text-anchor="end">${t}</text>`;
  }).join('');

  const frontierSorted = (Array.isArray(frontier) && frontier.length
    ? frontier
    : points.filter((p) => p.isPareto))
    .slice()
    .sort((a, b) => a.x - b.x);
  const frontierPolyline = frontierSorted.length >= 2
    ? `<polyline class="fr-frontier-line" fill="none" points="${frontierSorted.map((p) => `${scaleX(p.x).toFixed(1)},${scaleY(p.y).toFixed(1)}`).join(' ')}" />`
    : '';

  const floorLine = `<line class="fr-threshold-line" x1="${pad.left}" y1="${floorY.toFixed(1)}" x2="${pad.left + plotW}" y2="${floorY.toFixed(1)}" />`
    + `<text class="fr-threshold-label" x="${pad.left + 8}" y="${Math.max(pad.top + 13, floorY - 6).toFixed(1)}">Floor: AA ${Math.round(Number(floor) || 45)}</text>`;

  const capLine = capX != null
    ? `<line class="fr-threshold-line fr-threshold-line--cap" x1="${capX.toFixed(1)}" y1="${pad.top}" x2="${capX.toFixed(1)}" y2="${pad.top + plotH}" />`
      + `<text class="fr-threshold-label" x="${Math.min(pad.left + plotW - 6, capX - 6).toFixed(1)}" y="${pad.top + 13}" text-anchor="${capX > pad.left + 80 ? 'end' : 'start'}">Cap: ${escapeHtml(formatFrontierUsd(numericCap))}</text>`
    : '';

  // Draw dots with non-Pareto behind Pareto behind recommended. Opening a dot
  // must not reorder them, or keyboard users lose their place.
  const drawOrder = [...points].sort((a, b) => {
    const rank = (p) => (p.isRecommended ? 2 : (p.isPareto ? 1 : 0));
    return rank(a) - rank(b);
  });

  const placedBoxes = [];
  const labelEls = [];
  const pointEls = [];

  for (const p of drawOrder) {
    const cx = scaleX(p.x);
    const cy = scaleY(p.y);
    const isSelected = p.id === selectedId;
    const cls = [
      'fr-point',
      p.isPareto ? 'is-pareto' : 'is-dominated',
      p.isEligible ? 'is-eligible' : 'is-ineligible',
      p.isRecommended ? 'is-recommended' : '',
      isSelected ? 'is-selected' : '',
    ].filter(Boolean).join(' ');
    const r = p.isRecommended || isSelected ? 7 : (p.isPareto ? 6 : 4.5);
    const ring = (p.isRecommended || isSelected)
      ? `<circle class="fr-ring" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(r + 5).toFixed(1)}" />`
      : '';
    const aria = `${p.name}: AA ${p.y}, ${formatFrontierUsd(p.x)} blended per 1M tokens${p.isPareto ? ', Pareto optimal' : ''}${p.isRecommended ? ', recommended by selector' : ''}`;

    pointEls.push(
      `<g class="${cls}" role="button" tabindex="0" data-frontier-id="${escapeHtml(p.id)}" aria-label="${escapeHtml(aria)}">`
      + `<circle class="fr-hit" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="15" />`
      + ring
      + `<circle class="fr-dot" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r}" />`
      + `</g>`,
    );
  }

  // Greedy collision-avoidance labels, prioritizing selected -> recommended -> Pareto.
  const labelCandidates = [...points].sort((a, b) => {
    const rank = (p) => (p.id === selectedId ? 4 : (p.isRecommended ? 3 : (p.isPareto ? 2 : 0)));
    return rank(b) - rank(a);
  });

  for (const p of labelCandidates) {
    if (!p.isPareto && !p.isRecommended && p.id !== selectedId) continue;
    const cx = scaleX(p.x);
    const cy = scaleY(p.y);
    const text = shortLabel(p.name);
    const estW = Math.max(44, text.length * 6.4);
    const estH = 14;

    const offsets = [
      { dx: 11, dy: 4, anchor: 'start' },
      { dx: -11, dy: 4, anchor: 'end' },
      { dx: 0, dy: -12, anchor: 'middle' },
      { dx: 0, dy: 20, anchor: 'middle' },
    ];

    for (const off of offsets) {
      const lx = cx + off.dx;
      const ly = cy + off.dy;
      const x1 = off.anchor === 'start' ? lx : (off.anchor === 'end' ? lx - estW : lx - estW / 2);
      const x2 = x1 + estW;
      const y1 = ly - estH + 3;
      const y2 = ly + 3;
      if (x1 < pad.left + 2 || x2 > pad.left + plotW - 2 || y1 < pad.top + 2 || y2 > pad.top + plotH - 2) {
        continue;
      }
      const box = { x1: x1 - 3, y1: y1 - 2, x2: x2 + 3, y2: y2 + 2 };
      if (placedBoxes.some((b) => rectsOverlap(box, b))) continue;
      placedBoxes.push(box);
      const cls = `fr-label${p.isRecommended || p.id === selectedId ? ' fr-label--strong' : ''}`;
      labelEls.push(`<text class="${cls}" x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${off.anchor}">${escapeHtml(text)}</text>`);
      break;
    }
  }

  return `<svg class="fr-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="Pareto frontier chart comparing model intelligence against blended price per 1M tokens">`
    + `<rect class="fr-plot-bg" x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" rx="4" />`
    + (shadeW > 0 && shadeH > 0
      ? `<rect class="fr-eligible-zone" x="${shadeX.toFixed(1)}" y="${shadeY.toFixed(1)}" width="${shadeW.toFixed(1)}" height="${shadeH.toFixed(1)}" />`
      : '')
    + xGrid
    + yGrid
    + floorLine
    + capLine
    + frontierPolyline
    + `<g class="fr-labels" aria-hidden="true">${labelEls.join('')}</g>`
    + `<g class="fr-points">${pointEls.join('')}</g>`
    + `<text class="fr-axis-title" x="${(pad.left + plotW / 2).toFixed(1)}" y="${height - 12}" text-anchor="middle">Blended $/1M tokens (3:1 in/out, log scale)</text>`
    + `<text class="fr-axis-title" transform="translate(16 ${(pad.top + plotH / 2).toFixed(1)}) rotate(-90)" text-anchor="middle">AA Intelligence Index</text>`
    + `</svg>`;
}

function safeHref(raw) {
  const s = String(raw || '').trim();
  if (!s) return '/models/';
  if (s.startsWith('/') && !s.startsWith('//')) return s;
  try {
    const u = new URL(s);
    if (u.protocol === 'https:') return u.toString();
  } catch {}
  return '/models/';
}

/**
 * Convert catalog items into chart points using live/DOM rates and optional telemetry.
 */
export function buildFrontierPoints(items, { telemetry = null, canonicalize = null } = {}) {
  const raw = [];
  const seen = new Set();
  for (const item of Array.isArray(items) ? items : []) {
    if (!item || item.modality && item.modality !== 'text') continue;
    const id = String(item.id || item.slug || '').trim();
    if (!id) continue;
    const canon = typeof canonicalize === 'function' ? canonicalize(id) : id;
    if (seen.has(canon)) continue;

    const score = lookupFrontierScore(id, canonicalize);
    if (score == null) continue;

    const inRate = Number.isFinite(item.inRate) ? item.inRate : parseUsdRate(item.price?.prompt);
    const outRate = Number.isFinite(item.outRate) ? item.outRate : parseUsdRate(item.price?.completion);
    const x = blendedPricePer1M(inRate, outRate);
    if (!Number.isFinite(x) || x <= 0) continue;

    seen.add(canon);
    const entry = telemetryFor(telemetry, id);
    const fmt = formatTelemetry(entry);
    const tps = entry?.decodeTokPerSP50 != null && Number.isFinite(entry.decodeTokPerSP50)
      ? entry.decodeTokPerSP50
      : null;

    raw.push({
      id,
      name: item.name || id,
      href: item.href || modelPageHref(item),
      inRate,
      outRate,
      x,
      y: score,
      tps,
      tpsLabel: fmt.state === 'live' ? fmt.tps : '—',
      ttftLabel: fmt.state === 'live' ? fmt.ttft : '—',
      live: item.status !== 'off',
    });
  }
  return computeParetoFrontier(raw);
}

/**
 * Return filter-aware empty-state copy when no matching models have AA scores.
 */
export function frontierEmptyStateCopy({ filter = 'all', query = '', matchingItemCount = 0 } = {}) {
  const n = Number.isFinite(Number(matchingItemCount)) && Number(matchingItemCount) > 0
    ? Math.floor(Number(matchingItemCount))
    : 0;
  if (n > 0) {
    if (filter === 'uncensored') {
      return n === 1
        ? "Uncensored models aren't scored on Artificial Analysis, so they aren't plotted here. View the matching model in the price list."
        : `Uncensored models aren't scored on Artificial Analysis, so they aren't plotted here. View all ${n} matching models in the price list.`;
    }
    if (filter === 'tee') {
      return n === 1
        ? "TEE-attested variants aren't scored separately on Artificial Analysis, so they aren't plotted here. View the matching model in the price list."
        : `TEE-attested variants aren't scored separately on Artificial Analysis, so they aren't plotted here. View all ${n} matching models in the price list.`;
    }
    if (filter === 'image') {
      return n === 1
        ? "Image models aren't scored on the Artificial Analysis text intelligence index. View the image model in the price list."
        : `Image models aren't scored on the Artificial Analysis text intelligence index. View all ${n} image models in the price list.`;
    }
    if (filter === 'video') {
      return n === 1
        ? "Video models aren't scored on the Artificial Analysis text intelligence index. View the video model in the price list."
        : `Video models aren't scored on the Artificial Analysis text intelligence index. View all ${n} video models in the price list.`;
    }
    if (filter === 'free') {
      return n === 1
        ? "Free-pool models aren't scored separately on Artificial Analysis, so they aren't plotted here. View the matching model in the price list."
        : `Free-pool models aren't scored separately on Artificial Analysis, so they aren't plotted here. View all ${n} matching models in the price list.`;
    }
    return n === 1
      ? "The matching model doesn't have an Artificial Analysis score yet. View it in the price list."
      : `None of the ${n} matching models have an Artificial Analysis score yet. View them in the price list.`;
  }
  if (String(query || '').trim()) {
    return 'No models match that search.';
  }
  return 'No calibrated models match the current search or filter.';
}

/**
 * Mount an interactive Pareto Frontier panel inside `container`.
 */
export function mountFrontierPanel(container, {
  canonicalize = null,
  onResetFilters = null,
  onShowTable = null,
  onCopy = null,
  variant = 'public',
} = {}) {
  const state = {
    floor: 45,
    cap: '',
    objective: 'balanced',
    selectedId: '',
    items: [],
    telemetry: null,
    filter: 'all',
    query: '',
  };

  let shellRendered = false;

  function ensureShell() {
    if (shellRendered) return;
    shellRendered = true;
    const rootCls = variant === 'console' ? 'fr-panel fr-panel--console' : 'fr-panel fr-panel--public';
    container.innerHTML = `
      <div class="${rootCls}" data-frontier-panel>
        <div class="fr-toolbar">
          <div class="fr-control fr-control--slider">
            <div class="fr-control-head">
              <label for="fr-floor-${variant}">Min intelligence</label>
              <output for="fr-floor-${variant}" data-fr-floor-out>AA ${state.floor}</output>
            </div>
            <input id="fr-floor-${variant}" type="range" min="${FRONTIER_MIN_FLOOR}" max="${FRONTIER_MAX_FLOOR}" step="1" value="${state.floor}" data-fr-floor />
          </div>

          <div class="fr-control">
            <label for="fr-cap-${variant}">Max blended price</label>
            <select id="fr-cap-${variant}" class="fr-select" data-fr-cap>
              <option value="">Any price</option>
              <option value="0.5">Up to $0.50 / 1M</option>
              <option value="1">Up to $1.00 / 1M</option>
              <option value="2.5">Up to $2.50 / 1M</option>
              <option value="5">Up to $5.00 / 1M</option>
              <option value="10">Up to $10.00 / 1M</option>
            </select>
          </div>

          <div class="fr-control">
            <span class="fr-control-lbl">Objective</span>
            <div class="fr-obj-group" role="group" aria-label="Auto-routing objective">
              <button type="button" class="fr-obj-btn" data-fr-objective="cheapest" aria-pressed="false">Cheapest</button>
              <button type="button" class="fr-obj-btn" data-fr-objective="balanced" aria-pressed="true">Balanced</button>
              <button type="button" class="fr-obj-btn" data-fr-objective="fastest" aria-pressed="false">Fastest</button>
            </div>
          </div>

          <div class="fr-selector-box">
            <div class="fr-selector-top">
              <span class="fr-control-lbl">Auto-route selector</span>
              <span class="fr-match-count" data-fr-match-count aria-live="polite"></span>
            </div>
            <div class="fr-selector-row">
              <code class="fr-selector-code" data-fr-selector>aa:45:balanced</code>
              <button type="button" class="fr-copy-btn" data-fr-copy-selector>Copy</button>
            </div>
          </div>
        </div>

        <div class="fr-canvas-wrap" data-fr-canvas></div>
        <div class="fr-inspector" data-fr-inspector aria-live="polite"></div>

        <div class="fr-legend-row">
          <div class="fr-legend">
            <span class="fr-legend-item"><span class="fr-swatch fr-swatch--frontier"></span>Pareto frontier</span>
            <span class="fr-legend-item"><span class="fr-swatch fr-swatch--eligible"></span>Matches selector</span>
            <span class="fr-legend-item"><span class="fr-swatch fr-swatch--rec"></span>Recommended</span>
          </div>
          <p class="fr-footnote">Scores: ${escapeHtml(FRONTIER_BENCHMARK_SOURCE)} (${escapeHtml(FRONTIER_UPDATED_AT)}). Blended price uses a 3:1 input/output ratio. Only calibrated models are plotted; switch to Price list for the full catalog.</p>
        </div>
      </div>
    `;
  }

  function renderChartAndInspector(restoreFocusId = '') {
    ensureShell();
    const canvas = container.querySelector('[data-fr-canvas]');
    const focusedPointId = !restoreFocusId && canvas?.contains(document.activeElement)
      ? (document.activeElement?.dataset?.frontierId || '')
      : '';
    const effectiveFocusId = restoreFocusId || focusedPointId;
    const inspector = container.querySelector('[data-fr-inspector]');
    const floorOut = container.querySelector('[data-fr-floor-out]');
    const selectorEl = container.querySelector('[data-fr-selector]');
    const matchEl = container.querySelector('[data-fr-match-count]');

    const selector = buildAutoSelector({ floor: state.floor, cap: state.cap, objective: state.objective });
    if (floorOut) floorOut.textContent = `AA ${state.floor}`;
    if (selectorEl) selectorEl.textContent = selector;

    container.querySelectorAll('[data-fr-objective]').forEach((btn) => {
      btn.setAttribute('aria-pressed', btn.dataset.frObjective === state.objective ? 'true' : 'false');
    });

    const { points: frontierPoints, frontier } = buildFrontierPoints(state.items, {
      telemetry: state.telemetry,
      canonicalize,
    });

    if (!frontierPoints.length) {
      const emptyCopy = frontierEmptyStateCopy({
        filter: state.filter,
        query: state.query,
        matchingItemCount: state.items.length,
      });
      if (matchEl) matchEl.textContent = '0 calibrated';
      if (canvas) {
        canvas.innerHTML = `<div class="fr-empty">
          <p>${escapeHtml(emptyCopy)}</p>
          <div class="fr-empty-actions">
            <button type="button" class="fr-action-btn" data-fr-reset>Reset filters</button>
            <button type="button" class="fr-action-btn fr-action-btn--primary" data-fr-show-table>View price list</button>
          </div>
        </div>`;
      }
      if (inspector) inspector.innerHTML = '';
      return;
    }

    const evaluated = evaluateFrontierSelection(frontierPoints, {
      floor: state.floor,
      cap: state.cap,
      objective: state.objective,
    });

    // selectedId is only set when the user opens a dot; otherwise the card
    // follows the top pick for the current controls.
    const active = evaluated.points.find((p) => p.id === state.selectedId)
      || evaluated.recommended;

    if (matchEl) {
      matchEl.textContent = evaluated.eligibleCount === 0
        ? 'No match'
        : `${evaluated.eligibleCount} match${evaluated.eligibleCount === 1 ? '' : 'es'}`;
    }

    if (canvas) {
      canvas.innerHTML = renderFrontierSvg({
        points: evaluated.points,
        frontier,
        floor: state.floor,
        cap: state.cap,
        selectedId: active?.id || '',
      });
      if (effectiveFocusId) {
        const match = [...canvas.querySelectorAll('[data-frontier-id]')].find(
          (el) => el.dataset.frontierId === effectiveFocusId,
        );
        match?.focus?.();
      }
    }

    if (inspector && !active) {
      inspector.innerHTML = '<p>No model matches these settings. Lower the minimum intelligence or raise the price cap.</p>';
    }

    if (inspector && active) {
      const consoleHref = `/console/?model=${encodeURIComponent(active.id)}`;
      const liveStat = active.tps != null
        ? `<div class="fr-stat"><span class="fr-stat-lbl">Speed</span><span class="fr-stat-val">${escapeHtml(active.tpsLabel)} tok/s</span></div>`
          + `<div class="fr-stat"><span class="fr-stat-lbl">TTFT</span><span class="fr-stat-val">${escapeHtml(active.ttftLabel)}</span></div>`
        : '';
      inspector.innerHTML = `
        <div class="fr-inspector-head">
          <div class="fr-inspector-title">
            <span class="fr-inspector-name">${escapeHtml(active.name)}</span>
            ${active.isPareto ? '<span class="fr-pill fr-pill--frontier">Pareto optimal</span>' : ''}
            ${active.isRecommended ? '<span class="fr-pill fr-pill--rec">Selected</span>' : ''}
          </div>
          <code class="fr-inspector-id">${escapeHtml(active.id)}</code>
        </div>
        <div class="fr-inspector-stats">
          <div class="fr-stat"><span class="fr-stat-lbl">AA score</span><span class="fr-stat-val">${active.y}</span></div>
          <div class="fr-stat"><span class="fr-stat-lbl">Input / 1M</span><span class="fr-stat-val">${escapeHtml(formatFrontierUsd(active.inRate))}</span></div>
          <div class="fr-stat"><span class="fr-stat-lbl">Output / 1M</span><span class="fr-stat-val">${escapeHtml(formatFrontierUsd(active.outRate))}</span></div>
          <div class="fr-stat"><span class="fr-stat-lbl">Blended / 1M</span><span class="fr-stat-val">${escapeHtml(formatFrontierUsd(active.x))}</span></div>
          ${liveStat}
        </div>
        <div class="fr-inspector-actions">
          <button type="button" class="fr-action-btn" data-fr-copy-id="${escapeHtml(active.id)}">Copy ID</button>
          <a class="fr-action-btn" href="${escapeHtml(safeHref(active.href))}">Specs</a>
          <a class="fr-action-btn fr-action-btn--primary" href="${escapeHtml(consoleHref)}">Open in console</a>
        </div>
      `;
    }
  }

  function copyText(text, btn) {
    if (!text) return;
    navigator.clipboard?.writeText(text).then(
      () => {
        if (btn) {
          const orig = btn.textContent;
          btn.textContent = 'Copied';
          btn.classList.add('is-copied');
          setTimeout(() => {
            btn.textContent = orig;
            btn.classList.remove('is-copied');
          }, 1400);
        }
        onCopy?.(text);
      },
      () => {},
    );
  }

  function onInput(e) {
    if (e.target.matches('[data-fr-floor]')) {
      state.floor = Math.round(Number(e.target.value) || 45);
      state.selectedId = '';
      renderChartAndInspector();
    }
  }

  function onChange(e) {
    if (e.target.matches('[data-fr-cap]')) {
      state.cap = e.target.value || '';
      state.selectedId = '';
      renderChartAndInspector();
    }
  }

  function onClick(e) {
    const objBtn = e.target.closest('[data-fr-objective]');
    if (objBtn) {
      state.objective = objBtn.dataset.frObjective || 'balanced';
      state.selectedId = '';
      renderChartAndInspector();
      return;
    }
    const copySelBtn = e.target.closest('[data-fr-copy-selector]');
    if (copySelBtn) {
      const sel = buildAutoSelector({ floor: state.floor, cap: state.cap, objective: state.objective });
      copyText(sel, copySelBtn);
      return;
    }
    const copyIdBtn = e.target.closest('[data-fr-copy-id]');
    if (copyIdBtn) {
      copyText(copyIdBtn.dataset.frCopyId, copyIdBtn);
      return;
    }
    const resetBtn = e.target.closest('[data-fr-reset]');
    if (resetBtn) {
      onResetFilters?.();
      return;
    }
    const tableBtn = e.target.closest('[data-fr-show-table]');
    if (tableBtn) {
      onShowTable?.();
      return;
    }
    const pt = e.target.closest('[data-frontier-id]');
    if (pt) {
      state.selectedId = pt.dataset.frontierId || '';
      renderChartAndInspector();
    }
  }

  function onKeydown(e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const pt = e.target.closest?.('[data-frontier-id]');
    if (!pt) return;
    e.preventDefault();
    state.selectedId = pt.dataset.frontierId || '';
    renderChartAndInspector(state.selectedId);
  }

  container.addEventListener('input', onInput);
  container.addEventListener('change', onChange);
  container.addEventListener('click', onClick);
  container.addEventListener('keydown', onKeydown);

  return {
    update({ items, telemetry, filter, query } = {}) {
      if (Array.isArray(items)) state.items = items;
      if (telemetry !== undefined) state.telemetry = telemetry;
      if (filter !== undefined) state.filter = String(filter || 'all');
      if (query !== undefined) state.query = String(query ?? '');
      renderChartAndInspector();
    },
    dispose() {
      container.removeEventListener('input', onInput);
      container.removeEventListener('change', onChange);
      container.removeEventListener('click', onClick);
      container.removeEventListener('keydown', onKeydown);
    },
  };
}
