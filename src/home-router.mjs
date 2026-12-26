// Homepage routing savings animation, and the Mac app tour on /host/.

const REDUCED_MOTION = typeof window !== 'undefined'
  && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function initRoutingSavings() {
  const root = document.querySelector('[data-routing-savings]');
  if (!root) return;

  const canvas = root.querySelector('[data-rsave-canvas]');
  const svg = root.querySelector('[data-rsave-svg]');
  const inPath = root.querySelector('[data-rsave-path="in"]');
  const outPaths = [0, 1, 2].map((i) => root.querySelector(`[data-rsave-path="${i}"]`));
  const providerCards = [0, 1, 2].map((i) => root.querySelector(`[data-rsave-provider="${i}"]`));
  const priceEls = [0, 1, 2].map((i) => root.querySelector(`[data-rsave-price="${i}"]`));
  const providerPorts = [0, 1, 2].map((i) => root.querySelector(`[data-rsave-port="p-${i}"]`));
  const particles = [0, 1, 2].map((i) => ({
    dot: root.querySelector(`[data-rsave-particle="${i}"]`),
    ring: root.querySelector(`[data-rsave-ring="${i}"]`),
    routeIdx: 0,
    prevP: i / 3,
  }));

  const portAppOut = root.querySelector('[data-rsave-port="app-out"]');
  const portMalibuIn = root.querySelector('[data-rsave-port="malibu-in"]');
  const portMalibuOut = root.querySelector('[data-rsave-port="malibu-out"]');
  const pctEl = root.querySelector('[data-rsave-pct]');
  const activePriceEl = root.querySelector('[data-rsave-active-price]');

  if (!canvas || !svg || !inPath || outPaths.some((p) => !p)) return;

  const OFFICIAL_PRICE = 2.00;
  const CYCLES = [
    [0.44, 0.86, 1.14], // 78%
    [0.78, 0.94, 0.22], // 89%
    [0.88, 0.34, 0.68], // 83%
    [0.10, 0.58, 0.84], // 95%
  ];

  let cycleIdx = 0;
  let activeIdx = 0;
  let currentPrices = [...CYCLES[0]];
  let currentPct = Math.round(((OFFICIAL_PRICE - CYCLES[0][0]) / OFFICIAL_PRICE) * 100);
  let tweenRaf = null;
  let particleRaf = null;
  let cycleTimer = null;
  let inView = true;
  let hubStart = { x: 0, y: 0 };
  let hubEnd = { x: 0, y: 0 };
  let hubLen = 0;

  function portCenter(el, baseRect) {
    const r = el.getBoundingClientRect();
    return {
      x: r.left - baseRect.left + r.width / 2,
      y: r.top - baseRect.top + r.height / 2,
    };
  }

  function bezierCurve(a, b, vertical) {
    if (vertical) {
      const dy = (b.y - a.y) * 0.52;
      return `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} C ${a.x.toFixed(1)} ${(a.y + dy).toFixed(1)}, ${b.x.toFixed(1)} ${(b.y - dy).toFixed(1)}, ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
    }
    const dx = (b.x - a.x) * 0.52;
    return `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} C ${(a.x + dx).toFixed(1)} ${a.y.toFixed(1)}, ${(b.x - dx).toFixed(1)} ${b.y.toFixed(1)}, ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
  }

  function updatePaths() {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    svg.setAttribute('viewBox', `0 0 ${rect.width} ${rect.height}`);

    const pApp = portCenter(portAppOut, rect);
    const pMalIn = portCenter(portMalibuIn, rect);
    const pMalOut = portCenter(portMalibuOut, rect);
    const vertical = pMalIn.y - pApp.y > 16;

    hubStart = pMalIn;
    hubEnd = pMalOut;
    hubLen = Math.hypot(pMalOut.x - pMalIn.x, pMalOut.y - pMalIn.y);

    inPath.setAttribute('d', bezierCurve(pApp, pMalIn, vertical));
    providerPorts.forEach((port, idx) => {
      if (!port) return;
      const pDest = portCenter(port, rect);
      outPaths[idx].setAttribute('d', bezierCurve(pMalOut, pDest, vertical));
    });
  }

  function applyActiveState(nextIdx) {
    activeIdx = nextIdx;
    providerCards.forEach((card, i) => card?.classList.toggle('is-active', i === activeIdx));
    outPaths.forEach((path, i) => path?.classList.toggle('is-active', i === activeIdx));
    providerPorts.forEach((port, i) => port?.classList.toggle('is-active', i === activeIdx));
  }

  function renderNumericState(prices, pct, minPrice) {
    prices.forEach((val, i) => {
      if (priceEls[i]) priceEls[i].textContent = `$${val.toFixed(2)}`;
    });
    if (pctEl) pctEl.textContent = `${Math.round(pct)}%`;
    if (activePriceEl) activePriceEl.textContent = `$${minPrice.toFixed(2)} / 1M`;
  }

  function transitionToCycle(nextCycleIdx) {
    const targetPrices = CYCLES[nextCycleIdx];
    let cheapestIdx = 0;
    for (let i = 1; i < targetPrices.length; i += 1) {
      if (targetPrices[i] < targetPrices[cheapestIdx]) cheapestIdx = i;
    }
    const targetMin = targetPrices[cheapestIdx];
    const targetPct = Math.round(((OFFICIAL_PRICE - targetMin) / OFFICIAL_PRICE) * 100);

    applyActiveState(cheapestIdx);

    if (REDUCED_MOTION) {
      currentPrices = [...targetPrices];
      currentPct = targetPct;
      renderNumericState(currentPrices, currentPct, targetMin);
      return;
    }

    if (tweenRaf) cancelAnimationFrame(tweenRaf);
    const startPrices = [...currentPrices];
    const startPct = currentPct;
    const startMin = Math.min(...startPrices);
    const startTime = performance.now();
    const duration = 380;

    const stepTween = (now) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      currentPrices = startPrices.map((s, i) => s + (targetPrices[i] - s) * eased);
      currentPct = startPct + (targetPct - startPct) * eased;
      const curMin = startMin + (targetMin - startMin) * eased;
      renderNumericState(currentPrices, currentPct, curMin);
      if (t < 1) {
        tweenRaf = requestAnimationFrame(stepTween);
      } else {
        currentPrices = [...targetPrices];
        currentPct = targetPct;
        renderNumericState(currentPrices, currentPct, targetMin);
        tweenRaf = null;
      }
    };
    tweenRaf = requestAnimationFrame(stepTween);
  }

  let startPerf = null;
  const PERIOD_MS = 2600;

  function renderParticles(now) {
    if (!inView || document.hidden || REDUCED_MOTION) {
      particleRaf = null;
      return;
    }
    if (startPerf === null) startPerf = now;
    const elapsed = (now - startPerf) / PERIOD_MS;
    const inLen = inPath.getTotalLength();

    particles.forEach((pt, idx) => {
      if (!pt.dot || !inLen) return;
      const p = (elapsed + idx / particles.length) % 1;

      if (p < pt.prevP) {
        pt.routeIdx = activeIdx;
      }
      pt.prevP = p;

      const outPath = outPaths[pt.routeIdx] || outPaths[activeIdx];
      const outLen = outPath.getTotalLength();
      const totalLen = inLen + hubLen + outLen;
      if (!totalLen) return;

      const dist = p * totalLen;
      let point;
      let alpha = 1;

      if (dist < inLen) {
        pt.routeIdx = activeIdx;
        point = inPath.getPointAtLength(dist);
        if (dist < 18) alpha = dist / 18;
        else if (inLen - dist < 10) alpha = (inLen - dist) / 10;
      } else if (dist < inLen + hubLen) {
        pt.routeIdx = activeIdx;
        const hubT = hubLen > 0 ? (dist - inLen) / hubLen : 0;
        point = {
          x: hubStart.x + (hubEnd.x - hubStart.x) * hubT,
          y: hubStart.y + (hubEnd.y - hubStart.y) * hubT,
        };
        alpha = 0;
      } else {
        const outDist = Math.min(outLen, dist - inLen - hubLen);
        point = outPath.getPointAtLength(outDist);
        if (outDist < 10) alpha = outDist / 10;
        else if (outLen - outDist < 20) alpha = (outLen - outDist) / 20;
      }

      const xStr = point.x.toFixed(1);
      const yStr = point.y.toFixed(1);
      pt.dot.setAttribute('cx', xStr);
      pt.dot.setAttribute('cy', yStr);
      pt.dot.style.opacity = alpha.toFixed(2);
      if (pt.ring) {
        pt.ring.setAttribute('cx', xStr);
        pt.ring.setAttribute('cy', yStr);
        pt.ring.style.opacity = (alpha * 0.85).toFixed(2);
      }
    });

    particleRaf = requestAnimationFrame(renderParticles);
  }

  function startAnimation() {
    if (REDUCED_MOTION || !inView || document.hidden) return;
    if (!particleRaf) {
      startPerf = null;
      particleRaf = requestAnimationFrame(renderParticles);
    }
    if (!cycleTimer) {
      cycleTimer = setInterval(() => {
        cycleIdx = (cycleIdx + 1) % CYCLES.length;
        transitionToCycle(cycleIdx);
      }, 3600);
    }
  }

  function stopAnimation() {
    if (particleRaf) {
      cancelAnimationFrame(particleRaf);
      particleRaf = null;
    }
    if (cycleTimer) {
      clearInterval(cycleTimer);
      cycleTimer = null;
    }
  }

  updatePaths();
  applyActiveState(0);
  renderNumericState(currentPrices, currentPct, CYCLES[0][0]);

  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(updatePaths);
    ro.observe(canvas);
  }
  window.addEventListener('resize', updatePaths);

  if (!REDUCED_MOTION) {
    if (typeof IntersectionObserver !== 'undefined') {
      const io = new IntersectionObserver((entries) => {
        inView = Boolean(entries[0]?.isIntersecting);
        if (inView && !document.hidden) startAnimation();
        else stopAnimation();
      }, { threshold: 0.1 });
      io.observe(root);
    }
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stopAnimation();
      else startAnimation();
    });
    startAnimation();
  }
}

// ---------------------------------------------------------------------------
// Malibu for Mac app walkthrough (.app-preview on /host/)
// ---------------------------------------------------------------------------

const APP_TOUR_CAPTIONS = {
  chat: 'Quiet local chat with tool calls, Agent mode, Knowledge, and Web search — zero telemetry leaves your Mac.',
  swarms: 'Multi-stage Flow DAGs (research → draft_a, draft_b → reviewer) orchestrate parallel agent seats on Apple Silicon.',
  apps: 'Point Claude Code, Codex, OpenCode, Cursor, Pi, Hermes, Crush, or Goose at This Mac or the Malibu Network in one click.',
  models: 'Inspect resident MLX weights, unified memory footprint, and live catalog rates — switch models without re-downloading.',
  earn: 'Serve verified network requests when your Mac is idle, track USDC credits and points, and pause customer work in one click.',
};

export function initAppTour(root = document) {
  const containers = [...root.querySelectorAll('[data-app-tour]')];
  if (!containers.length) return;

  for (const container of containers) {
    if (container.dataset.appTourBound === 'true') continue;
    container.dataset.appTourBound = 'true';

    const tabs = [...container.querySelectorAll('[data-app-tour-tab]')];
    const frames = [...container.querySelectorAll('[data-app-tour-frame]')];
    const captionEl = container.querySelector('[data-app-tour-caption]');
    const toggleBtn = container.querySelector('[data-app-tour-toggle]');
    if (!tabs.length || !frames.length) continue;

    let activeIdx = Math.max(0, tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true'));
    let autoplay = !REDUCED_MOTION;
    let timer = null;

    const updateToggle = () => {
      if (!toggleBtn) return;
      toggleBtn.setAttribute('aria-pressed', autoplay ? 'true' : 'false');
      toggleBtn.textContent = autoplay ? 'Pause tour' : 'Play tour';
      container.dataset.autoplay = autoplay ? 'on' : 'off';
    };

    const selectIndex = (nextIdx) => {
      activeIdx = ((nextIdx % tabs.length) + tabs.length) % tabs.length;
      const activeKey = tabs[activeIdx]?.dataset.appTourTab || 'chat';
      tabs.forEach((tab, idx) => {
        const on = idx === activeIdx;
        tab.setAttribute('aria-selected', on ? 'true' : 'false');
        tab.tabIndex = on ? 0 : -1;
      });
      frames.forEach((frame) => {
        const on = frame.dataset.appTourFrame === activeKey;
        frame.classList.toggle('is-active', on);
        frame.setAttribute('aria-hidden', on ? 'false' : 'true');
      });
      if (captionEl) {
        captionEl.textContent = APP_TOUR_CAPTIONS[activeKey] || '';
      }
    };

    const stopTimer = () => {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    };

    const startTimer = () => {
      stopTimer();
      if (!autoplay) return;
      timer = setInterval(() => {
        selectIndex(activeIdx + 1);
      }, 4500);
    };

    tabs.forEach((tab, idx) => {
      tab.addEventListener('click', () => {
        autoplay = false;
        updateToggle();
        stopTimer();
        selectIndex(idx);
      });
      tab.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          autoplay = false;
          updateToggle();
          stopTimer();
          selectIndex(idx + 1);
          tabs[activeIdx]?.focus();
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          autoplay = false;
          updateToggle();
          stopTimer();
          selectIndex(idx - 1);
          tabs[activeIdx]?.focus();
        }
      });
    });

    toggleBtn?.addEventListener('click', () => {
      autoplay = !autoplay;
      updateToggle();
      if (autoplay) startTimer();
      else stopTimer();
    });

    container.addEventListener('mouseenter', stopTimer);
    container.addEventListener('mouseleave', () => { if (autoplay) startTimer(); });
    container.addEventListener('focusin', stopTimer);
    container.addEventListener('focusout', () => { if (autoplay) startTimer(); });

    selectIndex(activeIdx);
    updateToggle();
    startTimer();
  }
}

initRoutingSavings();
if (typeof document !== 'undefined' && document.querySelector('[data-app-tour]')) {
  initAppTour();
}
