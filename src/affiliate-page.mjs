import { captureFirstTouchReferral, normalizeReferralSlug } from './referral-attribution.mjs';

export function computeAffiliateProjection({ users = 25, spend = 150, routedPct = 30, tier = 'pro' } = {}) {
  const cleanUsers = Math.max(1, Number(users) || 0);
  const cleanSpend = Math.max(0, Number(spend) || 0);
  const cleanRouted = Math.min(100, Math.max(0, Number(routedPct) || 0));
  const cleanFleet = 100 - cleanRouted;

  const boostedTier = String(tier || '').toLowerCase() !== 'starter';
  const fleetBps = boostedTier ? 2000 : 1000;
  const routedBps = boostedTier ? 1000 : 500;
  const effectiveBps = (cleanFleet * fleetBps + cleanRouted * routedBps) / 100;
  const effectiveRate = effectiveBps / 10000;
  const effectiveRatePct = effectiveBps / 100;

  const monthlyUsdc = cleanUsers * cleanSpend * effectiveRate;
  const yearlyUsdc = monthlyUsdc * 12;
  const creditBonusUsdc = monthlyUsdc * 0.10;
  const monthlyCredit = monthlyUsdc + creditBonusUsdc;

  return {
    effectiveRatePct,
    monthlyUsdc,
    yearlyUsdc,
    creditBonusUsdc,
    monthlyCredit,
  };
}

function formatWholeUsd(amount) {
  return '$' + Math.round(amount).toLocaleString('en-US');
}

function initCalculator() {
  const usersInput = document.getElementById('calc-users');
  const spendInput = document.getElementById('calc-spend');
  const mixInput = document.getElementById('calc-mix');
  if (!usersInput || !spendInput || !mixInput) return;

  const usersOut = document.getElementById('calc-users-val');
  const spendOut = document.getElementById('calc-spend-val');
  const mixOut = document.getElementById('calc-mix-val');
  const monthlyOut = document.getElementById('calc-monthly-val');
  const yearlyOut = document.getElementById('calc-yearly-val');
  const rateOut = document.getElementById('calc-rate-val');
  const creditOut = document.getElementById('calc-credit-val');
  const starterBtn = document.getElementById('tier-btn-starter');
  const proBtn = document.getElementById('tier-btn-pro');

  let selectedTier = 'pro';
  let userOverrodeTier = false;

  const syncTierButtons = () => {
    const isBoosted = selectedTier !== 'starter';
    if (starterBtn) starterBtn.setAttribute('aria-pressed', String(!isBoosted));
    if (proBtn) proBtn.setAttribute('aria-pressed', String(isBoosted));
  };

  const render = () => {
    const users = Number(usersInput.value) || 1;
    const spend = Number(spendInput.value) || 10;
    const routedPct = Number(mixInput.value) || 0;
    const fleetPct = 100 - routedPct;

    if (!userOverrodeTier) {
      selectedTier = users >= 5 ? 'pro' : 'starter';
      syncTierButtons();
    }

    const res = computeAffiliateProjection({ users, spend, routedPct, tier: selectedTier });

    if (usersOut) usersOut.textContent = `${users} ${users === 1 ? 'developer' : 'developers'}`;
    if (spendOut) spendOut.textContent = `${formatWholeUsd(spend)} / mo`;
    if (mixOut) mixOut.textContent = `${fleetPct}% Fleet / ${routedPct}% Routed`;
    if (monthlyOut) monthlyOut.textContent = formatWholeUsd(res.monthlyUsdc);
    if (yearlyOut) yearlyOut.textContent = `${formatWholeUsd(res.yearlyUsdc)} / yr`;
    if (rateOut) rateOut.textContent = `${res.effectiveRatePct.toFixed(1)}%`;
    if (creditOut) creditOut.textContent = `${formatWholeUsd(res.monthlyCredit)} / mo`;
  };

  starterBtn?.addEventListener('click', () => {
    selectedTier = 'starter';
    userOverrodeTier = true;
    syncTierButtons();
    render();
  });

  proBtn?.addEventListener('click', () => {
    selectedTier = 'pro';
    userOverrodeTier = true;
    syncTierButtons();
    render();
  });

  usersInput.addEventListener('input', render);
  spendInput.addEventListener('input', render);
  mixInput.addEventListener('input', render);

  syncTierButtons();
  render();
}

function initReferralConsole() {
  const consoleEl = document.getElementById('aff-link-console');
  const codeInput = document.getElementById('ref-code-input');
  const copyBtn = document.getElementById('ref-copy-btn');
  const tierBadge = document.getElementById('ref-tier-badge');
  const heroPrimaryCta = document.getElementById('hero-primary-cta');
  if (!consoleEl) return;

  const setSignedIn = (slug, tierLabel) => {
    if (codeInput) codeInput.value = slug;
    if (tierBadge && tierLabel) tierBadge.textContent = tierLabel;
    consoleEl.dataset.authState = 'signed-in';
    if (heroPrimaryCta) {
      heroPrimaryCta.setAttribute('href', '#aff-link-console');
      heroPrimaryCta.textContent = 'Copy your referral link →';
    }
  };

  if (copyBtn && codeInput) {
    copyBtn.addEventListener('click', async () => {
      const slug = normalizeReferralSlug(codeInput.value);
      if (!slug) return;
      const fullUrl = `https://malibu.tech/?ref=${slug}`;
      try {
        await navigator.clipboard.writeText(fullUrl);
      } catch {
        codeInput.select();
        document.execCommand('copy');
      }
      const prev = copyBtn.textContent;
      copyBtn.textContent = 'Copied ✓';
      setTimeout(() => {
        copyBtn.textContent = prev || 'Copy link';
      }, 1800);
    });
  }

  try {
    const key = localStorage.getItem('malibu.mp.key');
    if (!key) return;
    fetch('/api/mp/v1/affiliate/me', {
      headers: { Accept: 'application/json', Authorization: `Bearer ${key}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const clean = normalizeReferralSlug(data?.code || '');
        if (!clean) return;
        const isBoosted = (data?.tier && String(data.tier).toLowerCase() !== 'starter') || Number(data?.active_referrals || 0) >= 5;
        setSignedIn(clean, isBoosted ? 'TIER 2 · 20%' : 'STARTER · 10%');
      })
      .catch(() => {});
  } catch {
    // non-fatal on restricted storage
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  captureFirstTouchReferral();
  initCalculator();
  initReferralConsole();
}
