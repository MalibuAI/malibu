import {
  AGENT_TOOLS,
  UNLIMITED_FUNNEL_CONFIG,
  buildAgentSetupPrompt,
  currentUnlimitedFeatures,
  effectiveCheckoutMode,
  fetchLiveSpeedTelemetry,
  resolveCheckoutHref,
  unlimitedStandardModel,
} from './unlimited-config.mjs';

const FEATURES = currentUnlimitedFeatures();
const { pricing: PRICE } = UNLIMITED_FUNNEL_CONFIG;

// CTA labels for the flow a link really opens (see effectiveCheckoutMode).
const CTA_LABELS = {
  trial: { full: `Try a day for $${PRICE.trialUsd}`, short: `Try for $${PRICE.trialUsd}` },
  monthly: { full: `Start at $${PRICE.monthlyUsd}/mo`, short: `$${PRICE.monthlyUsd}/mo` },
  annual: { full: `Start annual ($${PRICE.annualUsd}/yr)`, short: `$${PRICE.annualUsd}/yr` },
  balance: { full: `Get 30 days for $${PRICE.monthlyUsd}`, short: `Get it · $${PRICE.monthlyUsd}` },
  crypto: { full: `Pay with Base USDC / Tron USDT ($${PRICE.monthlyUsd} / 30d)`, short: `$${PRICE.monthlyUsd} / 30d` },
};

// Copy for spots that describe how to buy, keyed by what is live. The static
// HTML carries the shipped-flags text; these strings replace it.
export function flagCopy(key, features) {
  const m = PRICE.monthlyUsd;
  const t = PRICE.trialUsd;
  const h = PRICE.trialHours;
  const s = PRICE.concurrentStreamsPerSeat;
  const card = features.cardSubscriptionEnabled;
  const trial = features.trialEnabled;
  const annual = features.annualEnabled;
  const balanceTerms = `$${m} for 30 days, paid from your Base USDC or Tron USDT balance. No auto-renew.`;
  const yearly = annual ? ` ($${PRICE.annualUsd}/yr)` : '';
  const copy = {
    'hero-micro': trial ? `$${t} for ${h}h, then $${m}/mo · cancel in 1 click anytime`
      : card ? `$${m}/mo per seat · cancel in 1 click anytime` : balanceTerms,
    'pricing-intro': trial && annual ? `Start with a $${t} 1-day trial or save ${PRICE.annualMonthsFree} months with annual billing.`
      : trial ? `Start with a $${t} 1-day trial.`
        : annual ? `Save ${PRICE.annualMonthsFree} months with annual billing.`
          : card ? `$${m} a month per seat, cancel in 1 click.` : balanceTerms,
    closing: trial ? `${s} concurrent streams for $${m}/mo${yearly}. Start with a $${t} 1-day trial and cancel in 1 click anytime.`
      : card ? `${s} concurrent streams for $${m}/mo${yearly}. Cancel in 1 click anytime.`
        : `${s} concurrent streams for $${m} per 30 days.`,
    sticky: trial ? `$${t} for ${h}h · then $${m}/mo (${s} streams)` : card ? `$${m}/mo · ${s} streams` : `$${m} / 30 days · ${s} streams`,
    'std-summary': card
      ? `<strong>$${m}/mo auto-renew</strong> per seat. Cancel in 1 click anytime in Console; the plan runs to the end of the paid month.`
      : `<strong>$${m} for 30 days</strong>, paid from your Base USDC or Tron USDT balance. No auto-renew; renew from Console in the last 7 days.`,
  };
  return copy[key] ?? null;
}

/** Pricing-card summary for the chosen cycle under these flags (HTML from constants). */
export function standardSummary(cycle, features) {
  if (cycle === 'annual' && features.annualEnabled) {
    const perMonth = (PRICE.annualUsd / 12).toFixed(2);
    return `<strong>$${PRICE.annualUsd} billed yearly</strong> (equals $${perMonth}/mo, ${PRICE.annualMonthsFree} months free). Includes ${PRICE.concurrentStreamsPerSeat} concurrent streams and zero 5-hour or weekly lockouts.`;
  }
  if (features.trialEnabled) {
    return `<strong>$${PRICE.trialUsd} today for ${PRICE.trialHours}h trial</strong>, then $${PRICE.monthlyUsd}/mo auto-renew. Cancel in 1 click anytime in Console before ${PRICE.trialHours}h to pay nothing more.`;
  }
  return flagCopy('std-summary', features);
}

/** Hides [data-feature] blocks whose flag is off and swaps trial copy. */
function applyFeatureFlags(features) {
  document.querySelectorAll('[data-feature]').forEach((node) => {
    node.hidden = !features[node.dataset.feature];
  });
  document.querySelectorAll('[data-copy]').forEach((node) => {
    const text = flagCopy(node.dataset.copy, features);
    if (text !== null) node.textContent = text;
  });
  // The static HTML names the model sold today; switch to 1214 (and say
  // "live") only once model1214Live is on.
  const model = unlimitedStandardModel(features);
  document.querySelectorAll('[data-model-name]').forEach((node) => { node.textContent = model.name; });
  document.querySelectorAll('[data-model-id]').forEach((node) => { node.textContent = model.id; });
  document.querySelectorAll('[data-model-href]').forEach((node) => { node.setAttribute('href', model.href); });
  document.querySelectorAll('[data-model-live]').forEach((node) => { node.hidden = !features.model1214Live; });
  document.querySelectorAll('.unl-pricing-grid').forEach((grid) => {
    const shown = Array.from(grid.children).filter((n) => !n.hidden);
    grid.classList.toggle('is-single', shown.length === 1);
  });
}

function getVisitSource() {
  try {
    const params = new URLSearchParams(window.location.search);
    const explicit = params.get('utm_source') || params.get('ref') || params.get('src');
    if (explicit) return explicit.toLowerCase().slice(0, 48);
  } catch {
    return '';
  }
  return '';
}

function initLiveSpeed() {
  const medianEl = document.getElementById('unl-speed-median');
  const p50El = document.getElementById('unl-speed-p50');
  const p95El = document.getElementById('unl-speed-p95');
  const statusEl = document.getElementById('unl-speed-status');
  if (!medianEl || !p50El || !p95El) return;

  fetchLiveSpeedTelemetry().then((metrics) => {
    medianEl.textContent = `${metrics.medianTokPerSec} tok/s`;
    p50El.textContent = `${metrics.p50TtftMs} ms`;
    p95El.textContent = `${metrics.p95TtftMs} ms`;
    if (statusEl) {
      statusEl.textContent = metrics.live
        // /v1/speed measures the model across all traffic, one attempt
        // per request. It does not include slot waits or slow-lane pacing, so it
        // must not be presented as what a subscriber sees end to end.
        ? `Live, model-wide, last ${metrics.windowHours}h. Excludes slot waits and slow-lane pacing.`
        : 'Reference figures, not live measurements';
    }
  });
}

function initTimeline() {
  const box = document.getElementById('unl-timeline');
  if (!box || !('IntersectionObserver' in window)) return;
  try {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  } catch {
    return;
  }

  const extras = box.querySelectorAll('[data-tl-anim]');
  extras.forEach((node) => {
    node.hidden = false;
  });

  const timeEl = box.querySelector('[data-tl-time]');
  const stateWin = box.querySelector('[data-tl-state="windowed"]');
  const stateUs = box.querySelector('[data-tl-state="malibu"]');
  const segNodes = Array.from(box.querySelectorAll('[data-tl-seg]'));
  const segs = segNodes.map((el) => ({
    on: el.dataset.tlSeg === 'on',
    a: parseFloat(el.style.left) / 100,
    w: parseFloat(el.style.width) / 100,
  }));
  if (!segs.length || !timeEl || !stateWin || !stateUs) return;

  const dayStart = segs[0].a;
  const dayEnd = segs[segs.length - 1].a + segs[segs.length - 1].w;
  let rafId = 0;
  let t0 = null;

  const setState = (el, text, cls) => {
    if (el.textContent !== text) el.textContent = text;
    el.className = `unl-tl-state${cls ? ` ${cls}` : ''}`;
  };

  const frame = (now) => {
    if (t0 === null) t0 = now - 0.32 * 16000;
    const t = ((now - t0) / 16000) % 1;
    const mins = Math.floor(t * 1440);
    box.style.setProperty('--t', t.toFixed(4));
    timeEl.textContent = `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')} UTC`;

    const seg = segs.find((s) => t >= s.a && t < s.a + s.w) || null;
    if (seg) {
      setState(stateWin, seg.on ? 'working' : 'locked out (5h window)', seg.on ? 'is-on' : 'is-wait');
    } else {
      setState(stateWin, 'idle', '');
    }

    if (t >= dayStart && t < dayEnd) {
      setState(stateUs, seg && !seg.on ? 'still running (2 streams)' : 'running (2 streams)', 'is-on');
    } else {
      setState(stateUs, 'ready (2 streams)', '');
    }

    rafId = window.requestAnimationFrame(frame);
  };

  new IntersectionObserver((entries) => {
    if (entries[0]?.isIntersecting) {
      if (!rafId) rafId = window.requestAnimationFrame(frame);
    } else if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
  }).observe(box);
}

function initCalculator() {
  const slider = document.getElementById('unl-seats');
  if (!slider) return;

  const seatsChip = document.getElementById('unl-seats-n');
  const outStreams = document.getElementById('unl-calc-streams');
  const outStreamsLabel = document.getElementById('unl-calc-streams-label');
  const outPrice = document.getElementById('unl-calc-price');
  const outUnits = document.getElementById('unl-calc-units');
  const outApiValue = document.getElementById('unl-calc-api');
  const barPay = document.getElementById('unl-bar-pay');
  const barApi = document.getElementById('unl-bar-api');
  const barPayVal = document.getElementById('unl-bar-pay-v');
  const barApiVal = document.getElementById('unl-bar-api-v');

  const { monthlyUsd, concurrentStreamsPerSeat, apiEquivalentPerSeatUsd, fairUseUnitsPerPeriod } = UNLIMITED_FUNNEL_CONFIG.pricing;
  const maxSeats = Number(slider.max) || 10;

  const update = () => {
    const seats = Number(slider.value) || 1;
    const streams = seats * concurrentStreamsPerSeat;
    const flatCost = seats * monthlyUsd;
    const apiCost = seats * apiEquivalentPerSeatUsd;
    const maxApi = maxSeats * apiEquivalentPerSeatUsd;

    if (seatsChip) seatsChip.textContent = String(seats);
    if (outStreams) outStreams.textContent = String(streams);
    if (outStreamsLabel) outStreamsLabel.textContent = `concurrent streams (${PRICE.concurrentStreamsPerSeat} per $${PRICE.monthlyUsd} seat)`;
    if (outPrice) outPrice.textContent = `$${flatCost}`;
    if (outUnits) outUnits.textContent = `${Math.round((seats * fairUseUnitsPerPeriod) / 1_000_000)}M`;
    if (outApiValue) outApiValue.textContent = `~$${apiCost.toLocaleString('en-US')}`;

    if (barPay) barPay.style.width = `${Math.max(2, (flatCost / maxApi) * 100).toFixed(1)}%`;
    if (barApi) barApi.style.width = `${Math.max(6, (apiCost / maxApi) * 100).toFixed(1)}%`;
    if (barPayVal) barPayVal.textContent = `$${flatCost}/mo`;
    if (barApiVal) barApiVal.textContent = `~$${apiCost.toLocaleString('en-US')}/mo`;
  };

  slider.addEventListener('input', update);
  update();
}

function initSetupTerminal() {
  const pre = document.getElementById('unl-snippet');
  const tabBtns = Array.from(document.querySelectorAll('[data-setup-tool]'));
  const protoBtns = Array.from(document.querySelectorAll('[data-setup-proto]'));
  const planBtns = Array.from(document.querySelectorAll('[data-setup-plan]'));
  const copyBtn = document.getElementById('unl-copy-btn');
  if (!pre || !tabBtns.length) return;

  let activeTool = 'claude-code';
  let activeProto = 'messages';
  let activePlan = 'standard';

  const render = () => {
    pre.textContent = buildAgentSetupPrompt(activeTool, activeProto, activePlan);
    tabBtns.forEach((btn) => {
      btn.setAttribute('aria-selected', btn.dataset.setupTool === activeTool ? 'true' : 'false');
    });
    protoBtns.forEach((btn) => {
      btn.setAttribute('aria-pressed', btn.dataset.setupProto === activeProto ? 'true' : 'false');
    });
    planBtns.forEach((btn) => {
      btn.setAttribute('aria-pressed', btn.dataset.setupPlan === activePlan ? 'true' : 'false');
    });
  };

  tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTool = btn.dataset.setupTool || 'claude-code';
      const meta = AGENT_TOOLS.find((t) => t.id === activeTool);
      if (meta?.defaultProtocol) activeProto = meta.defaultProtocol;
      render();
    });
  });

  protoBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      activeProto = btn.dataset.setupProto || 'chat';
      render();
    });
  });

  planBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      activePlan = btn.dataset.setupPlan === 'pro' ? 'pro' : 'standard';
      render();
    });
  });

  const applyHash = () => {
    const hash = window.location.hash.replace(/^#/, '');
    if (!hash.startsWith('setup-')) return false;
    const candidate = hash.slice('setup-'.length);
    const match = AGENT_TOOLS.find((t) => t.id === candidate);
    if (!match) return false;
    activeTool = match.id;
    activeProto = match.defaultProtocol;
    render();
    const section = document.getElementById('setup');
    if (section) section.scrollIntoView();
    return true;
  };

  if (!applyHash()) render();
  window.addEventListener('hashchange', applyHash);

  if (copyBtn) {
    copyBtn.addEventListener('click', () => {
      const text = buildAgentSetupPrompt(activeTool, activeProto, activePlan);
      const done = () => {
        copyBtn.textContent = 'Copied';
        setTimeout(() => {
          copyBtn.textContent = 'Copy prompt';
        }, 1600);
      };
      const fallback = () => {
        const range = document.createRange();
        range.selectNodeContents(pre);
        const sel = window.getSelection();
        if (sel) {
          sel.removeAllRanges();
          sel.addRange(range);
        }
        copyBtn.textContent = 'Selected';
      };
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        navigator.clipboard.writeText(text).then(done, fallback);
      } else {
        fallback();
      }
    });
  }
}

function initBillingToggle(visitSrc) {
  const toggleBtns = Array.from(document.querySelectorAll('[data-billing-cycle]'));
  const priceEl = document.getElementById('unl-std-price');
  const unitEl = document.getElementById('unl-std-unit');
  const summaryEl = document.getElementById('unl-std-summary');
  const ctaEl = document.getElementById('unl-std-cta');
  const skipEl = document.getElementById('unl-std-skip');
  const cryptoEl = document.getElementById('unl-std-crypto');
  const proCtaEl = document.getElementById('unl-pro-cta');

  const { pricing } = UNLIMITED_FUNNEL_CONFIG;

  const applyCycle = (cycle) => {
    const annual = cycle === 'annual' && FEATURES.annualEnabled;
    toggleBtns.forEach((btn) => {
      btn.setAttribute('aria-pressed', btn.dataset.billingCycle === cycle ? 'true' : 'false');
    });

    if (priceEl) priceEl.textContent = annual ? `$${pricing.annualUsd}` : `$${pricing.monthlyUsd}`;
    if (unitEl) unitEl.textContent = annual ? `/year (${pricing.annualMonthsFree} months free)` : '/month';
    if (summaryEl) summaryEl.innerHTML = standardSummary(annual ? 'annual' : 'monthly', FEATURES);
    if (ctaEl) {
      const mode = effectiveCheckoutMode(annual ? 'annual' : 'trial', FEATURES);
      ctaEl.textContent = CTA_LABELS[mode].full;
      ctaEl.href = resolveCheckoutHref(mode, { src: visitSrc, features: FEATURES });
    }
    if (skipEl) {
      skipEl.hidden = annual || !FEATURES.trialEnabled;
      skipEl.href = resolveCheckoutHref('monthly', { src: visitSrc, features: FEATURES });
    }
  };

  if (cryptoEl) cryptoEl.href = resolveCheckoutHref('crypto', { src: visitSrc, features: FEATURES });
  if (proCtaEl) proCtaEl.href = resolveCheckoutHref('pro', { src: visitSrc, features: FEATURES });

  document.querySelectorAll('[data-checkout-mode]').forEach((link) => {
    const asked = link.dataset.checkoutMode || 'trial';
    const mode = effectiveCheckoutMode(asked, FEATURES);
    link.href = resolveCheckoutHref(mode, { src: visitSrc, features: FEATURES });
    if (mode !== asked && CTA_LABELS[mode]) {
      if (link.closest('.unl-hero-micro')) link.hidden = true;
    }
    // The static label is the shipped-flags one; set the label for the flow
    // this link really opens.
    if (CTA_LABELS[mode] && !link.closest('.unl-hero-micro')) {
      const label = link.querySelector('[data-cta-label]') || link;
      label.textContent = CTA_LABELS[mode][link.classList.contains('unl-btn--small') ? 'short' : 'full'];
    }
  });

  toggleBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      applyCycle(btn.dataset.billingCycle === 'annual' ? 'annual' : 'monthly');
    });
  });

  applyCycle('monthly');
}

function initStickyBar() {
  const sticky = document.getElementById('unl-sticky');
  const heroCta = document.getElementById('unl-hero-cta');
  const pricing = document.getElementById('pricing');
  if (!sticky || !heroCta || !pricing || !('IntersectionObserver' in window)) return;

  const visible = { hero: true, pricing: false };
  const sync = () => {
    const show = !visible.hero && !visible.pricing;
    sticky.classList.toggle('is-visible', show);
    sticky.setAttribute('aria-hidden', show ? 'false' : 'true');
    const link = sticky.querySelector('a');
    if (link) link.tabIndex = show ? 0 : -1;
  };

  const io = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.target === heroCta) visible.hero = entry.isIntersecting;
      if (entry.target === pricing) visible.pricing = entry.isIntersecting;
    });
    sync();
  });

  io.observe(heroCta);
  io.observe(pricing);
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const visitSrc = getVisitSource();
  applyFeatureFlags(FEATURES);
  initLiveSpeed();
  initTimeline();
  initCalculator();
  initSetupTerminal();
  initBillingToggle(visitSrc);
  initStickyBar();
}
