import {
  AGENT_TOOLS,
  UNLIMITED_FUNNEL_CONFIG,
  buildAgentSetupPrompt,
  currentUnlimitedFeatures,
  effectiveCheckoutMode,
  fetchLiveSpeedTelemetry,
  resolveCheckoutHref,
  unlimitedStandardModel,
  unlimitedOverageRateText,
} from './unlimited-config.mjs';
import { CTA_LABELS, flagCopy, standardSummary } from './unlimited-copy.mjs';
import { captureAdAttribution } from './ad-attribution.mjs';
import { FIRST_MONTH_USD, SHARED_CODE, creatorHint, offerStarted } from './affiliate-share.mjs';
import { extractRefFromSearch } from './referral-attribution.mjs';

const FEATURES = currentUnlimitedFeatures();

/** Hides [data-feature] blocks whose flag is off and swaps trial copy. */
function applyFeatureFlags(features) {
  document.querySelectorAll('[data-feature]').forEach((node) => {
    node.hidden = !features[node.dataset.feature];
  });
  document.querySelectorAll('[data-copy]').forEach((node) => {
    const text = flagCopy(node.dataset.copy, features);
    if (text !== null) node.textContent = text;
  });
  // The static HTML names the model sold today (1214 since launch); the flag
  // still drives it so a rollback only needs plans-data.mjs.
  const model = unlimitedStandardModel(features);
  document.querySelectorAll('[data-model-name]').forEach((node) => { node.textContent = model.name; });
  document.querySelectorAll('[data-model-id]').forEach((node) => { node.textContent = model.id; });
  document.querySelectorAll('[data-model-href]').forEach((node) => { node.setAttribute('href', model.href); });
  document.querySelectorAll('[data-overage-rate]').forEach((node) => { node.textContent = unlimitedOverageRateText(features); });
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
        : 'Reference, not live: DeepSeek V4.1 Flash 1214 measured on api.malibu.tech, 40 streamed requests, 17 Dec 2026';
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

  const shown = new Map();
  const setState = (el, text, cls) => {
    // Compared with the last text written, not the page: translated pages change it.
    if (shown.get(el) === text) return;
    shown.set(el, text);
    el.textContent = text;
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

    const streams = `${UNLIMITED_FUNNEL_CONFIG.pricing.concurrentStreamsPerSeat} streams`;
    if (t >= dayStart && t < dayEnd) {
      setState(stateUs, seg && !seg.on ? `still running (${streams})` : `running (${streams})`, 'is-on');
    } else {
      setState(stateUs, `ready (${streams})`, '');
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

/** Copies getText() on click, or selects the text in `source` when the clipboard is blocked. */
function bindCopyButton(btn, source, getText) {
  if (!btn || !source) return;
  const label = btn.textContent;
  const flash = (text) => {
    btn.textContent = text;
    setTimeout(() => {
      btn.textContent = label;
    }, 1600);
  };
  const select = () => {
    const range = document.createRange();
    range.selectNodeContents(source);
    const sel = window.getSelection();
    if (sel) {
      sel.removeAllRanges();
      sel.addRange(range);
    }
    flash('Selected');
  };
  btn.addEventListener('click', () => {
    if (typeof navigator.clipboard?.writeText !== 'function') {
      select();
      return;
    }
    navigator.clipboard.writeText(getText()).then(() => flash('Copied'), select);
  });
}

function initQuickSetup() {
  const text = document.getElementById('unl-quick-text');
  bindCopyButton(document.getElementById('unl-quick-copy'), text, () => text.textContent.trim());

  // One play button until the first click; the native controls take over after.
  const video = document.getElementById('unl-quick-player');
  const play = document.getElementById('unl-quick-play');
  if (!video || !play) return;
  video.controls = false;
  play.hidden = false;
  play.addEventListener('click', () => {
    play.hidden = true;
    video.controls = true;
    video.focus();
    video.play().catch(() => {});
  });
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
    pre.textContent = buildAgentSetupPrompt(activeTool, activeProto, activePlan, FEATURES);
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
    const manual = document.getElementById('unl-manual');
    if (manual) {
      manual.open = true;
      manual.scrollIntoView();
    }
    return true;
  };

  if (!applyHash()) render();
  window.addEventListener('hashchange', applyHash);

  bindCopyButton(copyBtn, pre, () => buildAgentSetupPrompt(activeTool, activeProto, activePlan, FEATURES));
}

function initBillingToggle(visitSrc) {
  const toggleBtns = Array.from(document.querySelectorAll('[data-billing-cycle]'));
  const priceEl = document.getElementById('unl-std-price');
  const unitEl = document.getElementById('unl-std-unit');
  const summaryEl = document.getElementById('unl-std-summary');
  const ctaEl = document.getElementById('unl-std-cta');
  const skipEl = document.getElementById('unl-std-skip');
  const waysEl = document.getElementById('unl-std-ways');
  const proCtaEl = document.getElementById('unl-pro-cta');
  const promoWrap = document.querySelector('[data-unl-promo-wrap]');
  const promoInput = document.querySelector('[data-unl-promo-input]');
  const promoApply = document.querySelector('[data-unl-promo-apply]');
  const promoClear = document.querySelector('[data-unl-promo-clear]');
  const promoStatus = document.querySelector('[data-unl-promo-status]');

  const { pricing } = UNLIMITED_FUNNEL_CONFIG;
  const PROMO_RE = /^[A-Z0-9][A-Z0-9_-]{1,31}$/;
  const normPromo = (raw) => {
    const v = String(raw || '').trim().toUpperCase();
    return PROMO_RE.test(v) ? v : '';
  };

  let currentCycle = 'monthly';
  let activePromo = (() => {
    try {
      return normPromo(new URLSearchParams(window.location.search).get('promo'));
    } catch {
      return '';
    }
  })();

  // The shared code changes the first month only, so its price is known here.
  const firstMonthDeal = () => offerStarted() && activePromo === SHARED_CODE;
  const ctaLabels = (mode) => (mode === 'monthly' && firstMonthDeal()
    ? { full: `Get the first month for $${FIRST_MONTH_USD}`, short: `First month $${FIRST_MONTH_USD}` }
    : CTA_LABELS[mode]);

  const hintEl = document.querySelector('[data-unl-creator-hint]');
  const hint = creatorHint(extractRefFromSearch(window.location.search) ? { referred: true } : {});
  if (hintEl && hint) {
    hintEl.textContent = hint;
    hintEl.hidden = false;
  }

  const syncPromoUi = () => {
    if (promoInput && activePromo && !promoInput.value) promoInput.value = activePromo;
    if (promoClear) promoClear.hidden = !activePromo;
    if (promoWrap && activePromo) promoWrap.open = true;
    if (promoStatus) {
      promoStatus.classList.remove('is-err');
      promoStatus.textContent = activePromo
        ? `Code ${activePromo} will be checked at monthly or annual checkout (not the $1 trial).`
        : '';
    }
  };

  const baseSearchWithoutPromo = (() => {
    try {
      const p = new URLSearchParams(window.location.search);
      p.delete('promo');
      const s = p.toString();
      return s ? `?${s}` : '';
    } catch {
      return window.location.search;
    }
  })();

  const hrefOpts = (extra = {}) => ({
    src: visitSrc,
    search: baseSearchWithoutPromo,
    features: FEATURES,
    ...(activePromo ? { promo: activePromo } : {}),
    ...extra,
  });

  const syncAllLinks = () => {
    if (proCtaEl) proCtaEl.href = resolveCheckoutHref('pro', hrefOpts());

    // A promo code turns the $1 button into the $29 one: one button is enough.
    const oneButton = Boolean(activePromo) || !FEATURES.trialEnabled;
    document.querySelectorAll('[data-checkout-mode="choose"]').forEach((link) => {
      if (link !== skipEl) link.hidden = oneButton;
    });
    document.querySelectorAll('.unl-hero-micro').forEach((lines) => { lines.hidden = Boolean(activePromo); });

    document.querySelectorAll('[data-checkout-mode]').forEach((link) => {
      if (link === ctaEl) return;
      const asked = link.dataset.checkoutMode || 'trial';
      const preferred = activePromo && asked === 'trial' ? 'monthly' : asked;
      const mode = effectiveCheckoutMode(preferred, FEATURES);
      link.href = resolveCheckoutHref(mode, hrefOpts());
      if (CTA_LABELS[mode]) {
        const label = link.querySelector('[data-cta-label]') || link;
        label.textContent = ctaLabels(mode)[link.classList.contains('unl-btn--small') ? 'short' : 'full'];
      }
    });
  };

  const applyCycle = (cycle) => {
    currentCycle = cycle === 'annual' ? 'annual' : 'monthly';
    const annual = currentCycle === 'annual' && FEATURES.annualEnabled;
    toggleBtns.forEach((btn) => {
      btn.setAttribute('aria-pressed', btn.dataset.billingCycle === cycle ? 'true' : 'false');
    });

    const deal = !annual && firstMonthDeal();
    if (priceEl) priceEl.textContent = annual ? `$${pricing.annualUsd}` : `$${deal ? FIRST_MONTH_USD : pricing.monthlyUsd}`;
    if (unitEl) unitEl.textContent = annual ? `/year (${pricing.annualMonthsFree} months free)` : deal ? '/first month' : '/month';
    if (summaryEl) {
      summaryEl.innerHTML = standardSummary(annual ? 'annual' : 'monthly', FEATURES);
      if (activePromo) {
        const priceStrong = document.createElement('strong');
        priceStrong.textContent = annual ? `$${pricing.annualUsd}/yr` : `$${pricing.monthlyUsd}/mo`;
        const codeStrong = document.createElement('strong');
        codeStrong.textContent = activePromo;
        summaryEl.replaceChildren(
          ...(deal ? [`$${FIRST_MONTH_USD} for the first month, then `] : []),
          priceStrong,
          document.createTextNode(' with promo '),
          codeStrong,
          document.createTextNode(` (${deal ? 'card only, ' : ''}checked at checkout). Cancel in 1 click anytime.`),
        );
      }
    }
    if (ctaEl) {
      const desired = annual ? 'annual' : (activePromo ? 'monthly' : 'trial');
      const mode = effectiveCheckoutMode(desired, FEATURES);
      ctaEl.textContent = ctaLabels(mode).full;
      ctaEl.href = resolveCheckoutHref(mode, hrefOpts());
    }
    if (skipEl) {
      skipEl.hidden = annual || !FEATURES.trialEnabled || Boolean(activePromo);
    }
    // The two lines describe the two buttons above them.
    if (waysEl) waysEl.hidden = !skipEl || skipEl.hidden;
    syncAllLinks();
  };

  const submitPromo = () => {
    const raw = String(promoInput?.value || '').trim();
    if (!raw) {
      activePromo = '';
      syncPromoUi();
      applyCycle(currentCycle);
      return;
    }
    const clean = normPromo(raw);
    if (!clean) {
      if (promoStatus) {
        promoStatus.classList.add('is-err');
        promoStatus.textContent = 'Enter 2 to 32 letters, numbers, hyphens, or underscores.';
      }
      return;
    }
    activePromo = clean;
    if (promoInput) promoInput.value = clean;
    syncPromoUi();
    applyCycle(currentCycle);
  };

  promoApply?.addEventListener('click', submitPromo);
  promoInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitPromo();
    }
  });
  promoClear?.addEventListener('click', () => {
    activePromo = '';
    if (promoInput) promoInput.value = '';
    syncPromoUi();
    applyCycle(currentCycle);
  });

  toggleBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      applyCycle(btn.dataset.billingCycle === 'annual' ? 'annual' : 'monthly');
    });
  });

  syncPromoUi();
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
  captureAdAttribution();
  const visitSrc = getVisitSource();
  applyFeatureFlags(FEATURES);
  initLiveSpeed();
  initTimeline();
  initQuickSetup();
  initSetupTerminal();
  initBillingToggle(visitSrc);
  initStickyBar();
}
