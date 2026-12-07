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

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  captureFirstTouchReferral();

  // Hydrate the hero referral generator input with the user's live Console code if signed in.
  try {
    const key = localStorage.getItem('malibu.mp.key');
    const codeInput = document.getElementById('ref-code-input');
    if (key && codeInput) {
      fetch('/api/mp/v1/affiliate/me', {
        headers: { Accept: 'application/json', Authorization: `Bearer ${key}` },
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          const clean = normalizeReferralSlug(data?.code || '');
          if (clean) codeInput.value = clean;
        })
        .catch(() => {});
    }
  } catch {
    // non-fatal on restricted storage
  }
}
