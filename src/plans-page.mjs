import {
  WHOLESALE_MODELS,
  WHOLESALE_TIERS,
  WORKLOAD_PRESETS,
  blendedRatePerMillion,
  computeTokenPower,
  formatBlendedUsd,
  formatCompactTokens,
} from './plans-data.mjs';
import { appendAttributionParams } from './referral-attribution.mjs';

export {
  WHOLESALE_MODELS,
  WHOLESALE_TIERS,
  WORKLOAD_PRESETS,
  blendedRatePerMillion,
  computeTokenPower,
  formatBlendedUsd,
  formatCompactTokens,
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

function initCalculator() {
  const tierBtns = [...document.querySelectorAll('[data-calc-tier]')];
  const workloadBtns = [...document.querySelectorAll('[data-calc-workload]')];
  const modelBtns = [...document.querySelectorAll('[data-calc-model]')];
  if (!tierBtns.length || !workloadBtns.length || !modelBtns.length) return;

  const malibuTokensEl = document.getElementById('calc-malibu-tokens');
  const malibuMetaEl = document.getElementById('calc-malibu-meta');
  const boundlessTokensEl = document.getElementById('calc-boundless-tokens');
  const boundlessMetaEl = document.getElementById('calc-boundless-meta');
  const multiplierEl = document.getElementById('calc-multiplier');
  const boundlessEquivEl = document.getElementById('calc-boundless-equiv');
  const creditBudgetEl = document.getElementById('calc-credit-budget');
  const paygTokensEl = document.getElementById('calc-payg-tokens');
  const malibuBarEl = document.getElementById('calc-bar-malibu');
  const boundlessBarEl = document.getElementById('calc-bar-boundless');
  const footnoteEl = document.getElementById('calc-mix-footnote');
  const ctaEl = document.getElementById('calc-activate-cta');

  let state = {
    tierId: 'builder',
    workloadId: 'coding',
    modelId: 'deepseek-v4.1-flash',
  };

  const syncPressed = () => {
    for (const btn of tierBtns) {
      btn.setAttribute('aria-pressed', String(btn.dataset.calcTier === state.tierId));
    }
    for (const btn of workloadBtns) {
      btn.setAttribute('aria-pressed', String(btn.dataset.calcWorkload === state.workloadId));
    }
    for (const btn of modelBtns) {
      btn.setAttribute('aria-pressed', String(btn.dataset.calcModel === state.modelId));
    }
  };

  const render = () => {
    const res = computeTokenPower(state);

    if (malibuTokensEl) malibuTokensEl.textContent = `${formatCompactTokens(res.malibuTokens)} tokens`;
    if (malibuMetaEl) {
      malibuMetaEl.textContent = `${res.tier.rateTierLabel} · ${formatBlendedUsd(res.malibuBlendedPerM)} / 1M blended`;
    }
    const openMarket = res.model.openMarket !== false;
    // A cached mix has no like-for-like market comparison when the market rate
    // publishes no cached-input price.
    const noCachedComparator = openMarket && !(res.boundlessTokens > 0);
    const comparable = openMarket && !noCachedComparator;
    if (boundlessTokensEl) boundlessTokensEl.textContent = comparable ? `${formatCompactTokens(res.boundlessTokens)} tokens` : 'n/a';
    if (boundlessMetaEl) {
      boundlessMetaEl.textContent = comparable
        ? `${res.model.boundlessNote} · ${formatBlendedUsd(res.boundlessBlendedPerM)} / 1M blended`
        : noCachedComparator
          ? `${res.model.boundlessNote} · no published cached-input rate to compare`
          : 'No open-access PAYG rate for this uncensored model';
    }
    if (multiplierEl) {
      if (noCachedComparator) {
        multiplierEl.textContent = `${formatBlendedUsd(res.malibuBlendedPerM)} / 1M blended with caching`;
      } else if (!openMarket) {
        multiplierEl.textContent = 'Instant uncensored access, no application';
      } else if (res.multiplier >= 1.02) {
        multiplierEl.textContent = `${res.multiplier.toFixed(1)}x more tokens on Malibu`;
      } else if (res.multiplier >= 0.98) {
        multiplierEl.textContent = 'Parity per token + instant uncensored access';
      } else {
        multiplierEl.textContent = `${res.multiplier.toFixed(2)}x ratio · instant uncensored access (no application)`;
      }
    }
    if (boundlessEquivEl) {
      const equivDollars = Math.round(res.boundlessEquivUsd).toLocaleString('en-US');
      boundlessEquivEl.textContent = comparable
        ? `$${equivDollars} worth at market PAYG for $${res.budgetUsd}`
        : noCachedComparator
          ? `$${res.budgetUsd} of credits at member rates, cached input at ${formatBlendedUsd(Math.min(res.malibuRates.cached, res.malibuRates.in))} / 1M`
          : `$${res.budgetUsd} of credits at member rates, with no application`;
    }
    if (creditBudgetEl) {
      creditBudgetEl.textContent = `$${res.budgetUsd} non-expiring universal credits`;
    }
    if (paygTokensEl) {
      paygTokensEl.textContent = `${formatCompactTokens(res.paygTokens)} tokens (${formatBlendedUsd(res.paygBlendedPerM)} / 1M blended)`;
    }

    const maxTokens = Math.max(res.malibuTokens, res.boundlessTokens, 1);
    if (malibuBarEl) {
      malibuBarEl.style.width = `${Math.max(4, Math.min(100, (res.malibuTokens / maxTokens) * 100)).toFixed(1)}%`;
    }
    if (boundlessBarEl) {
      boundlessBarEl.style.width = comparable
        ? `${Math.max(4, Math.min(100, (res.boundlessTokens / maxTokens) * 100)).toFixed(1)}%`
        : '0%';
    }
    if (footnoteEl) {
      const promptPct = Math.round(res.workload.promptPct * 100);
      const completionPct = Math.round(res.workload.completionPct * 100);
      const mix = res.workload.cachedPct
        ? `${res.workload.mixText}, cached input at ${formatBlendedUsd(Math.min(res.malibuRates.cached, res.malibuRates.in))} / 1M`
        : `${promptPct}% prompt / ${completionPct}% completion, no cache hits`;
      footnoteEl.textContent = `${mix} on ${res.model.name} (${res.model.apiId}). Credit-purchased plan tokens only; 100% of deposit stays spendable forever.`;
    }
    if (ctaEl) {
      const search = typeof window !== 'undefined' ? window.location.search : '';
      ctaEl.setAttribute('href', buildPlanCheckoutHref(res.tier.id, search));
      ctaEl.textContent = `Get ${res.tier.shortName} ($${res.budgetUsd}) →`;
    }
  };

  for (const btn of tierBtns) {
    btn.addEventListener('click', () => {
      state = { ...state, tierId: btn.dataset.calcTier || 'builder' };
      syncPressed();
      render();
    });
  }
  for (const btn of workloadBtns) {
    btn.addEventListener('click', () => {
      state = { ...state, workloadId: btn.dataset.calcWorkload || 'coding' };
      syncPressed();
      render();
    });
  }
  for (const btn of modelBtns) {
    btn.addEventListener('click', () => {
      state = { ...state, modelId: btn.dataset.calcModel || 'deepseek-v4.1-flash' };
      syncPressed();
      render();
    });
  }

  syncPressed();
  render();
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
  initCalculator();
}
