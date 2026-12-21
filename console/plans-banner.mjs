export const PLANS_BANNER_DISMISSED_KEY = 'malibu_plans_banner_dismissed_v1';
export const PLANS_BANNER_STARTER_HREF = '/console/balance/?plan=starter';
export const PLANS_BANNER_BUILDER_HREF = '/console/balance/?plan=builder';
export const PLANS_BANNER_PLANS_HREF = '/plans/';
export const PLANS_BANNER_COPY =
  'Deposit $9 to $149 over 30 days to unlock 5% to 12% off 11 covered models automatically. 100% stays spendable as non-expiring credits.';
export const PLANS_BANNER_STARTER_CTA_LABEL = 'Starter Plan ($9)';
export const PLANS_BANNER_CTA_LABEL = 'Builder Plan ($19) →';
export const PLANS_BANNER_SECONDARY_LABEL = 'See plans';
export const PAST_DUE_BANNER_COPY =
  'Your Unlimited Plan payment failed. Update your card to keep your 2 concurrent streams active.';
export const PAST_DUE_BANNER_CTA_LABEL = 'Update card to keep Unlimited active →';
export const PAST_DUE_FALLBACK_HREF = '/console/balance/?plan=unlimited';

/** Returns whether the user has dismissed the Malibu Plans conversion banner. */
export function isPlansBannerDismissed(storage = globalThis.localStorage) {
  try {
    return storage?.getItem?.(PLANS_BANNER_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

/** Persists dismissal of the Malibu Plans conversion banner in localStorage. */
export function dismissPlansBanner(storage = globalThis.localStorage) {
  try {
    storage?.setItem?.(PLANS_BANNER_DISMISSED_KEY, '1');
    return true;
  } catch {
    return false;
  }
}

/** Checks whether the /v1/plans/me payload reports an active Malibu Plan or member tier. */
export function hasActiveWholesalePass(planData) {
  if (!planData || planData.unavailable) return false;
  if (planData?.unlimited?.active === true) return true;
  if (String(planData?.member?.tier || '').trim()) return true;
  const tier = String(planData?.subscription?.tier || planData?.tier || '').trim().toLowerCase();
  return Boolean(planData.active && (tier || planData.subscription));
}

/** Checks whether the /v1/plans/me payload reports an Unlimited card renewal in past_due or unpaid status. */
export function hasPastDueUnlimited(planData) {
  if (!planData || planData.unavailable) return false;
  const status = String(planData?.unlimited?.subscription_status || '').trim().toLowerCase();
  return status === 'past_due' || status === 'unpaid';
}

/** Determines whether the conversion banner should remain visible. */
export function shouldShowPlansBanner({ dismissed = false, planData = null } = {}) {
  if (dismissed) return false;
  if (hasPastDueUnlimited(planData)) return false;
  if (hasActiveWholesalePass(planData)) return false;
  return true;
}

/** Renders the non-dismissible Unlimited past_due alert banner HTML. */
export function renderPastDueBannerHtml() {
  return `<div class="plans-banner past-due-banner" data-past-due-banner role="alert" aria-live="polite">
  <span class="plans-banner-copy">${PAST_DUE_BANNER_COPY}</span>
  <span class="plans-banner-actions">
    <button class="past-due-banner-cta" type="button" data-past-due-portal>${PAST_DUE_BANNER_CTA_LABEL}</button>
  </span>
</div>`;
}

/** Renders the compact 1-line Malibu Plans conversion banner HTML. */
export function renderPlansBannerHtml() {
  return `<div class="plans-banner" data-plans-banner role="region" aria-label="Malibu Plans offer">
  <span class="plans-banner-copy">${PLANS_BANNER_COPY}</span>
  <span class="plans-banner-actions">
    <a class="plans-banner-cta-starter" href="${PLANS_BANNER_STARTER_HREF}" data-plans-banner-starter>${PLANS_BANNER_STARTER_CTA_LABEL}</a>
    <a class="plans-banner-cta" href="${PLANS_BANNER_BUILDER_HREF}" data-plans-banner-cta>${PLANS_BANNER_CTA_LABEL}</a>
    <a class="plans-banner-secondary" href="${PLANS_BANNER_PLANS_HREF}" data-plans-banner-plans>${PLANS_BANNER_SECONDARY_LABEL}</a>
    <button class="plans-banner-dismiss" type="button" data-plans-banner-dismiss aria-label="Dismiss Malibu Plans banner" title="Dismiss">&times;</button>
  </span>
</div>`;
}

/**
 * Mounts the dismissible Malibu Plans banner into slotEl without blocking
 * initial render. Fails open while plan status is loading and hides if
 * dismissed or if getMyPlan() reports an active Malibu Plan.
 */
export function mountPlansBanner(
  slotEl,
  {
    isSignedIn = () => false,
    fetchPlan = null,
    storage = globalThis.localStorage,
  } = {},
) {
  if (!slotEl) {
    const noop = () => {};
    noop.refresh = () => {};
    return noop;
  }

  let disposed = false;
  let inFlight = false;

  function hideBanner() {
    if (slotEl.innerHTML !== '') slotEl.innerHTML = '';
  }

  function showBanner() {
    if (!slotEl.querySelector('[data-plans-banner]')) {
      slotEl.innerHTML = renderPlansBannerHtml();
    }
  }

  function onClick(e) {
    const dismissBtn = e.target?.closest?.('[data-plans-banner-dismiss]');
    if (!dismissBtn) return;
    e.preventDefault();
    dismissPlansBanner(storage);
    hideBanner();
  }

  async function refresh() {
    if (disposed) return;
    if (isPlansBannerDismissed(storage)) {
      hideBanner();
      return;
    }
    showBanner();
    if (!isSignedIn?.() || typeof fetchPlan !== 'function' || inFlight) return;
    inFlight = true;
    try {
      const planData = await fetchPlan();
      if (!disposed && !shouldShowPlansBanner({ dismissed: isPlansBannerDismissed(storage), planData })) {
        hideBanner();
      }
    } catch {
      // Fail open: keep banner visible when plan lookup fails or is unavailable.
    } finally {
      inFlight = false;
    }
  }

  slotEl.addEventListener('click', onClick);
  refresh();

  const dispose = () => {
    disposed = true;
    slotEl.removeEventListener('click', onClick);
  };
  dispose.refresh = refresh;
  return dispose;
}

/**
 * Mounts the global non-dismissible Unlimited past_due alert banner into slotEl.
 * Independent of promo banner dismissal state. Calls onUpdateCard when clicked
 * (or falls back to /console/balance/?plan=unlimited).
 */
export function mountPastDueBanner(
  slotEl,
  {
    isSignedIn = () => false,
    fetchPlan = null,
    onUpdateCard = null,
  } = {},
) {
  if (!slotEl) {
    const noop = () => {};
    noop.refresh = () => {};
    return noop;
  }

  let disposed = false;
  let gen = 0;
  let actionBusy = false;

  function hideBanner() {
    if (slotEl.innerHTML !== '') slotEl.innerHTML = '';
  }

  function showBanner() {
    if (!slotEl.querySelector?.('[data-past-due-banner]')) {
      slotEl.innerHTML = renderPastDueBannerHtml();
    }
  }

  async function onClick(e) {
    const btn = e.target?.closest?.('[data-past-due-portal]');
    if (!btn || actionBusy) return;
    e.preventDefault();
    actionBusy = true;
    btn.disabled = true;
    try {
      if (typeof onUpdateCard === 'function') {
        await onUpdateCard();
      } else {
        globalThis.location?.assign?.(PAST_DUE_FALLBACK_HREF);
      }
    } catch {
      globalThis.location?.assign?.(PAST_DUE_FALLBACK_HREF);
    } finally {
      actionBusy = false;
      if (!disposed) btn.disabled = false;
    }
  }

  async function refresh() {
    if (disposed) return;
    const myGen = ++gen;
    if (!isSignedIn?.() || typeof fetchPlan !== 'function') {
      hideBanner();
      return;
    }
    try {
      const planData = await fetchPlan();
      if (disposed || myGen !== gen) return;
      if (!isSignedIn?.()) {
        hideBanner();
        return;
      }
      if (hasPastDueUnlimited(planData)) {
        showBanner();
      } else {
        hideBanner();
      }
    } catch {
      // Fail closed on network errors: do not show a payment failure alert falsely.
    }
  }

  slotEl.addEventListener('click', onClick);
  refresh();

  const dispose = () => {
    disposed = true;
    gen += 1;
    slotEl.removeEventListener('click', onClick);
  };
  dispose.refresh = refresh;
  return dispose;
}
