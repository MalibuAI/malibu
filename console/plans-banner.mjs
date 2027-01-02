import { UNLIMITED_FUNNEL_CONFIG, currentUnlimitedFeatures, unlimitedStandardModel } from '../src/unlimited-config.mjs';
import { formatUtc, unlimitedOfferState } from './views/unlimited-subscription.mjs';

export const PLANS_BANNER_DISMISSED_KEY = 'malibu_plans_banner_dismissed_v1';
export const PLANS_BANNER_STARTER_HREF = '/console/balance/?plan=starter';
export const PLANS_BANNER_BUILDER_HREF = '/console/balance/?plan=builder';
export const PLANS_BANNER_PLANS_HREF = '/plans/';
export const PLANS_BANNER_COPY =
  'Deposit $9 to $149 over 30 days to unlock 5% to 12% off 11 covered models automatically. 100% stays spendable as non-expiring credits.';
export const PLANS_BANNER_STARTER_CTA_LABEL = 'Starter ($9)';
export const PLANS_BANNER_CTA_LABEL = 'Builder ($19) →';
export const PLANS_BANNER_SECONDARY_LABEL = 'See pricing';
export const PAST_DUE_BANNER_COPY =
  'Your Unlimited Plan payment failed. Update your card to keep your concurrent streams active.';
export const PAST_DUE_BANNER_CTA_LABEL = 'Update card to keep Unlimited active →';
export const PAST_DUE_FALLBACK_HREF = '/console/balance/?plan=unlimited';

export const UNLIMITED_BANNER_PAYG_LABEL = 'Or pay as you go: deposit $9 or more in 30 days for 5% to 12% off 11 models';
// These open the plan card on Billing, not ?go=checkout: the renewal terms are
// read there before Stripe opens.
export const UNLIMITED_BANNER_HREFS = Object.freeze({
  trial: '/console/balance/?plan=unlimited&mode=trial&src=console-banner',
  monthly: '/console/balance/?plan=unlimited&billing=monthly&src=console-banner',
  manage: '/console/balance/?plan=unlimited',
});

// Each offer is dismissed on its own, so closing the trial offer does not hide
// "your plan ends on ..." later. No id is the deposit banner's original key.
function bannerDismissKey(id) {
  return id ? `malibu_unlimited_banner_dismissed_v1:${id}` : PLANS_BANNER_DISMISSED_KEY;
}

/** Returns whether the user has dismissed this banner offer. */
export function isPlansBannerDismissed(storage = globalThis.localStorage, id = '') {
  try {
    return storage?.getItem?.(bannerDismissKey(id)) === '1';
  } catch {
    return false;
  }
}

/** Persists dismissal of this banner offer in localStorage. */
export function dismissPlansBanner(storage = globalThis.localStorage, id = '') {
  try {
    storage?.setItem?.(bannerDismissKey(id), '1');
    return true;
  } catch {
    return false;
  }
}

/** Checks whether the /v1/plans/me payload reports an active Malibu Plan or member tier. */
export function hasActiveWholesalePass(planData) {
  if (!planData || planData.unavailable) return false;
  if (planData?.unlimited?.active === true) return true;
  if (planData?.pass?.active === true) return true;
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

/**
 * The banner for this visitor, or null for none. Unlimited comes first; the
 * deposit banner is only used while card subscriptions are off.
 */
export function resolvePlansBanner(planData, { signedIn = false, features = currentUnlimitedFeatures(), nowMs = Date.now() } = {}) {
  if (hasPastDueUnlimited(planData)) return null;
  if (!features.cardSubscriptionEnabled) {
    return hasActiveWholesalePass(planData) ? null : { id: '', html: renderPlansBannerHtml() };
  }
  const state = unlimitedOfferState(planData, { signedIn, features, nowMs });
  if (state.kind === 'none') return null;
  const html = renderUnlimitedBannerHtml(state, features);
  // The end date is in the id, so a later period's notice shows again.
  if (state.kind === 'renewal-off') return { id: `renewal-off:${Date.parse(state.endsIso) || 'unknown'}`, html };
  return hasActiveWholesalePass(planData) ? null : { id: state.kind, html };
}

/** Renders the Unlimited banner for an unlimitedOfferState() result. */
export function renderUnlimitedBannerHtml({ kind, trialEnded = false, trialActive = false, endsIso = '' }, features = currentUnlimitedFeatures()) {
  const { trialUsd, trialHours, monthlyUsd } = UNLIMITED_FUNNEL_CONFIG.pricing;
  const offer = `${unlimitedStandardModel(features).name} for $${monthlyUsd}/month, no monthly token cap.`;
  let copy = `Unlimited: ${offer}`;
  let cta = `Get Unlimited, $${monthlyUsd}/mo`;
  let href = UNLIMITED_BANNER_HREFS.monthly;
  if (kind === 'renewal-off') {
    const when = formatUtc(endsIso, { withTime: trialActive });
    copy = `Your Unlimited ${trialActive ? 'trial' : 'plan'} ends ${when ? `on ${when}` : 'at the end of this period'} and will not renew.`;
    cta = 'Turn renewal back on';
    href = UNLIMITED_BANNER_HREFS.manage;
  } else if (kind === 'ended') {
    copy = trialEnded
      ? `Your Unlimited trial has ended. Keep ${offer}`
      : `Your Unlimited plan has ended. Get back ${offer}`;
    cta = `Continue for $${monthlyUsd}/mo`;
  } else if (kind === 'trial') {
    copy += ` Try it for $${trialUsd} for ${trialHours} hours, then it renews at $${monthlyUsd}/month unless you cancel.`;
    cta = `Start $${trialUsd} trial`;
    href = UNLIMITED_BANNER_HREFS.trial;
  }
  const payg = kind === 'renewal-off' ? ''
    : ` <a class="plans-banner-secondary plans-banner-note" href="${PLANS_BANNER_PLANS_HREF}" data-plans-banner-plans>${UNLIMITED_BANNER_PAYG_LABEL}</a>`;
  return `<div class="plans-banner" data-plans-banner data-unlimited-banner="${kind}" role="region" aria-label="Unlimited Plan">
  <span class="plans-banner-copy">${copy}${payg}</span>
  <span class="plans-banner-actions">
    <a class="plans-banner-cta-starter" href="${href}" data-unlimited-banner-cta>${cta}</a>
    <button class="plans-banner-dismiss" type="button" data-plans-banner-dismiss aria-label="Dismiss Unlimited Plan banner" title="Dismiss">&times;</button>
  </span>
</div>`;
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
  return `<div class="plans-banner" data-plans-banner role="region" aria-label="Member Tiers offer">
  <span class="plans-banner-copy">${PLANS_BANNER_COPY}</span>
  <span class="plans-banner-actions">
    <a class="plans-banner-cta-starter" href="${PLANS_BANNER_STARTER_HREF}" data-plans-banner-starter>${PLANS_BANNER_STARTER_CTA_LABEL}</a>
    <a class="plans-banner-cta" href="${PLANS_BANNER_BUILDER_HREF}" data-plans-banner-cta>${PLANS_BANNER_CTA_LABEL}</a>
    <a class="plans-banner-secondary" href="${PLANS_BANNER_PLANS_HREF}" data-plans-banner-plans>${PLANS_BANNER_SECONDARY_LABEL}</a>
    <button class="plans-banner-dismiss" type="button" data-plans-banner-dismiss aria-label="Dismiss Member Tiers banner" title="Dismiss">&times;</button>
  </span>
</div>`;
}

/**
 * Mounts the dismissible plan banner into slotEl. The offer depends on the
 * account, so a signed-in visitor sees nothing until getMyPlan() answers. If
 * it fails, the last answer for the same key (getKey) stays; without one there
 * is no Unlimited offer. dispose.suppress() hides the banner while the page
 * shows its own prompt, until dispose.refresh().
 */
export function mountPlansBanner(
  slotEl,
  {
    isSignedIn = () => false,
    fetchPlan = null,
    getKey = () => '',
    storage = globalThis.localStorage,
    features = currentUnlimitedFeatures(),
  } = {},
) {
  if (!slotEl) {
    const noop = () => {};
    noop.refresh = () => {};
    noop.suppress = () => {};
    return noop;
  }

  let disposed = false;
  let gen = 0;
  let shownId = null;
  // The last plan answer and the key it belongs to.
  let known = null;

  function paint(banner) {
    if (!banner || isPlansBannerDismissed(storage, banner.id)) {
      shownId = null;
      if (slotEl.innerHTML !== '') slotEl.innerHTML = '';
    } else if (shownId !== banner.id) {
      shownId = banner.id;
      slotEl.innerHTML = banner.html;
    }
  }

  function onClick(e) {
    const dismissBtn = e.target?.closest?.('[data-plans-banner-dismiss]');
    if (!dismissBtn || shownId === null) return;
    e.preventDefault();
    dismissPlansBanner(storage, shownId);
    // Also drops a plan request in flight, so it cannot bring the banner back
    // when storage is blocked.
    gen += 1;
    paint(null);
  }

  async function refresh() {
    if (disposed) return;
    const myGen = ++gen;
    const signedIn = Boolean(isSignedIn?.());
    const key = getKey();
    if (known && known.key !== key) {
      known = null;
      paint(null);
    }
    let planData = null;
    if (signedIn && typeof fetchPlan === 'function') {
      try {
        planData = await fetchPlan();
      } catch {
        planData = null;
      }
      if (disposed || myGen !== gen) return;
      // The key changed while waiting, so this answer is another account's.
      if (key !== getKey()) {
        await refresh();
        return;
      }
      if (planData && !planData.unavailable) known = { key, planData };
      else planData = known?.planData ?? planData;
    }
    paint(resolvePlansBanner(planData, { signedIn, features }));
  }

  slotEl.addEventListener('click', onClick);
  refresh();

  const dispose = () => {
    disposed = true;
    slotEl.removeEventListener('click', onClick);
  };
  dispose.refresh = refresh;
  dispose.suppress = () => {
    gen += 1;
    paint(null);
  };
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
