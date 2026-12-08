import { API_KEY_STORAGE_KEY } from './wallet-auth.mjs';
import {
  WHOLESALE_MODELS,
  WHOLESALE_TIERS,
  WORKLOAD_PRESETS,
  blendedRatePerMillion,
  computeTokenPower,
  formatBlendedUsd,
  formatCompactTokens,
} from './plans-data.mjs';

export {
  WHOLESALE_MODELS,
  WHOLESALE_TIERS,
  WORKLOAD_PRESETS,
  blendedRatePerMillion,
  computeTokenPower,
  formatBlendedUsd,
  formatCompactTokens,
};

const SUBSCRIBE_ENDPOINT = 'https://api.malibu.tech/v1/plans/subscribe';

function readStoredApiKey() {
  try {
    return localStorage.getItem(API_KEY_STORAGE_KEY) || '';
  } catch {
    return '';
  }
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
  const bonusEl = document.getElementById('calc-bonus-pool');
  const totalWithBonusEl = document.getElementById('calc-total-bonus');
  const malibuBarEl = document.getElementById('calc-bar-malibu');
  const boundlessBarEl = document.getElementById('calc-bar-boundless');
  const footnoteEl = document.getElementById('calc-mix-footnote');
  const ctaEl = document.getElementById('calc-activate-cta');

  let state = {
    tierId: 'builder',
    workloadId: 'agentic',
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
    if (boundlessTokensEl) boundlessTokensEl.textContent = `${formatCompactTokens(res.boundlessTokens)} tokens`;
    if (boundlessMetaEl) {
      boundlessMetaEl.textContent = `${res.model.boundlessNote} · ${formatBlendedUsd(res.boundlessBlendedPerM)} / 1M blended`;
    }
    if (multiplierEl) {
      if (res.multiplier >= 1.02) {
        multiplierEl.textContent = `${res.multiplier.toFixed(1)}x more tokens on Malibu`;
      } else if (res.multiplier >= 0.98) {
        multiplierEl.textContent = 'Parity per token + instant uncensored access';
      } else {
        multiplierEl.textContent = `${res.multiplier.toFixed(2)}x ratio · instant uncensored access (no application)`;
      }
    }
    if (bonusEl) {
      bonusEl.textContent = `+${formatCompactTokens(res.bonusMonthlyTokens)} / mo (${res.tier.dailyBonusLabel} uncensored pool)`;
    }
    if (totalWithBonusEl) {
      totalWithBonusEl.textContent = `${formatCompactTokens(res.totalWithBonusTokens)} total tokens`;
    }

    const maxTokens = Math.max(res.malibuTokens, res.boundlessTokens, 1);
    if (malibuBarEl) {
      malibuBarEl.style.width = `${Math.max(4, Math.min(100, (res.malibuTokens / maxTokens) * 100)).toFixed(1)}%`;
    }
    if (boundlessBarEl) {
      boundlessBarEl.style.width = `${Math.max(4, Math.min(100, (res.boundlessTokens / maxTokens) * 100)).toFixed(1)}%`;
    }
    if (footnoteEl) {
      footnoteEl.textContent = `Workload mix: ${res.workload.mixText}. Budget: $${res.budgetUsd} universal credits on ${res.model.name}. Boundless cached input modeled at 25% of published input rate when cache applies; Malibu credits never expire.`;
    }
    if (ctaEl) {
      ctaEl.setAttribute('href', `/console/balance/?plan=${encodeURIComponent(res.tier.id)}`);
      ctaEl.textContent = `Activate ${res.tier.shortName} ($${res.budgetUsd}/mo) →`;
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
      state = { ...state, workloadId: btn.dataset.calcWorkload || 'agentic' };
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

function initSubscribeButtons() {
  const buttons = [...document.querySelectorAll('[data-activate-tier]')];
  if (!buttons.length) return;

  const setCardFeedback = (tierId, message, { tone = 'info', linkHref = '', linkText = '' } = {}) => {
    const slot = document.querySelector(`[data-tier-status="${tierId}"]`);
    if (!slot) return;
    slot.innerHTML = '';
    slot.hidden = !message;
    slot.dataset.tone = tone;
    if (!message) return;

    const span = document.createElement('span');
    span.textContent = message;
    slot.appendChild(span);

    if (linkHref && linkText) {
      const sep = document.createTextNode(' ');
      const a = document.createElement('a');
      a.href = linkHref;
      a.textContent = linkText;
      a.className = 'plans-status-link';
      slot.appendChild(sep);
      slot.appendChild(a);
    }
  };

  for (const btn of buttons) {
    const tierId = btn.dataset.activateTier;
    const balanceUrl = `/console/balance/?plan=${encodeURIComponent(tierId)}`;

    btn.addEventListener('click', async (event) => {
      const apiKey = readStoredApiKey();
      if (!apiKey) {
        event.preventDefault();
        window.location.href = balanceUrl;
        return;
      }

      event.preventDefault();
      const prevLabel = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Activating…';
      setCardFeedback(tierId, '');

      try {
        const res = await fetch(SUBSCRIBE_ENDPOINT, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({ tier: tierId, auto_renew: true }),
        });

        const payload = await res.json().catch(() => ({}));

        if (res.ok) {
          btn.textContent = 'Pass Active ✓';
          setCardFeedback(
            tierId,
            `${payload?.plan?.name || 'Wholesale Pass'} active with 100% universal credits credited.`,
            { tone: 'ok', linkHref: '/console/balance/', linkText: 'Open Billing →' },
          );
          return;
        }

        if (res.status === 402) {
          btn.disabled = false;
          btn.textContent = prevLabel;
          setCardFeedback(
            tierId,
            payload?.error?.message || 'Insufficient Base USDC balance for this pass.',
            { tone: 'warn', linkHref: balanceUrl, linkText: 'Deposit Base USDC →' },
          );
          return;
        }

        if (res.status === 401 || res.status === 403) {
          btn.disabled = false;
          btn.textContent = prevLabel;
          setCardFeedback(
            tierId,
            'Session expired. Sign in to activate this pass.',
            { tone: 'warn', linkHref: balanceUrl, linkText: 'Sign in in Billing →' },
          );
          return;
        }

        btn.disabled = false;
        btn.textContent = prevLabel;
        setCardFeedback(
          tierId,
          payload?.error?.message || `Could not activate pass right now (${res.status}).`,
          { tone: 'err', linkHref: balanceUrl, linkText: 'Open Billing →' },
        );
      } catch {
        btn.disabled = false;
        btn.textContent = prevLabel;
        setCardFeedback(
          tierId,
          'Network error reaching api.malibu.tech. Activate from Console Billing instead.',
          { tone: 'err', linkHref: balanceUrl, linkText: 'Open Billing →' },
        );
      }
    });
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  initCalculator();
  initSubscribeButtons();
}
