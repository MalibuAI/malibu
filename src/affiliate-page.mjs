import { captureFirstTouchReferral, normalizeReferralSlug } from './referral-attribution.mjs';
import { buildAffiliateSeoSnippets, normalizeRefCode } from './affiliate-seo-kit.mjs';
import {
  API_KEY_STORAGE_KEY,
  clearWalletAuthSession,
  formatShortAddress,
  mountWalletSignInButtons,
  readWalletAuthSession,
} from './wallet-auth.mjs';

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

    if (usersOut) usersOut.textContent = `${users} ${users === 1 ? 'user' : 'users'}`;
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
  const walletBtnsEl = document.getElementById('aff-wallet-buttons');
  const walletStatusEl = document.getElementById('aff-wallet-status');
  const walletBadgeEl = document.getElementById('ref-wallet-badge');
  const signoutBtn = document.getElementById('aff-wallet-signout');
  if (!consoleEl) return;

  const setWalletStatus = (msg, isErr = false) => {
    if (!walletStatusEl) return;
    walletStatusEl.textContent = msg || '';
    walletStatusEl.hidden = !msg;
    walletStatusEl.classList.toggle('is-err', Boolean(isErr));
  };

  const syncWalletBadge = () => {
    const wSession = readWalletAuthSession();
    if (walletBadgeEl) {
      if (wSession) {
        walletBadgeEl.textContent = `${wSession.walletName || (wSession.chain === 'solana' ? 'Solana' : 'EVM')} · ${formatShortAddress(wSession.address)}`;
        walletBadgeEl.hidden = false;
      } else {
        walletBadgeEl.hidden = true;
      }
    }
    if (signoutBtn) {
      let hasKey = false;
      try {
        hasKey = Boolean(localStorage.getItem(API_KEY_STORAGE_KEY));
      } catch {
        hasKey = false;
      }
      signoutBtn.hidden = !hasKey;
    }
  };

  const setSignedIn = (slug, tierLabel) => {
    if (codeInput) codeInput.value = slug;
    if (tierBadge && tierLabel) tierBadge.textContent = tierLabel;
    consoleEl.dataset.authState = 'signed-in';
    syncWalletBadge();
    if (heroPrimaryCta) {
      heroPrimaryCta.setAttribute('href', '#aff-link-console');
      heroPrimaryCta.textContent = 'Copy your referral link →';
    }
    window.dispatchEvent(new CustomEvent('malibu:ref-change', { detail: { slug } }));
  };

  const setSignedOut = () => {
    if (codeInput) codeInput.value = '';
    consoleEl.dataset.authState = 'signed-out';
    if (walletBadgeEl) walletBadgeEl.hidden = true;
    if (signoutBtn) signoutBtn.hidden = true;
    setWalletStatus('');
    if (heroPrimaryCta) {
      heroPrimaryCta.setAttribute('href', '/console/?view=affiliates');
      heroPrimaryCta.textContent = 'Get your referral link →';
    }
    window.dispatchEvent(new CustomEvent('malibu:ref-change', { detail: { slug: '' } }));
  };

  const loadAffiliateForKey = async (key) => {
    if (!key) return false;
    try {
      const r = await fetch('/api/mp/v1/affiliate/me', {
        headers: { Accept: 'application/json', Authorization: `Bearer ${key}` },
      });
      if (!r.ok) return false;
      const data = await r.json();
      const clean = normalizeReferralSlug(data?.code || '');
      if (!clean) return false;
      const activePaying = Number(data?.active_paying_referrals ?? data?.active_referrals ?? 0);
      const isBoosted = (data?.tier && String(data.tier).toLowerCase() !== 'starter') || activePaying >= 5;
      setSignedIn(clean, isBoosted ? 'TIER 2 · 20%' : 'STARTER · 10%');
      return true;
    } catch {
      return false;
    }
  };

  if (copyBtn && codeInput) {
    copyBtn.addEventListener('click', () => {
      const slug = normalizeReferralSlug(codeInput.value);
      if (!slug) return;
      void copyTextWithFeedback(`https://malibu.tech/?ref=${slug}`, copyBtn, 'Copy referral link');
    });
  }

  signoutBtn?.addEventListener('click', () => {
    try {
      localStorage.removeItem(API_KEY_STORAGE_KEY);
    } catch {
      // non-fatal
    }
    clearWalletAuthSession();
    setSignedOut();
  });

  if (walletBtnsEl) {
    void mountWalletSignInButtons({
      container: walletBtnsEl,
      buttonClass: 'aff-wallet-btn',
      detectedClass: 'is-detected',
      badgeClass: 'aff-wallet-chain',
      notDetectedMessage: (w) => `${w.name} not detected. Install or unlock the browser extension, or use GitHub below.`,
      onStatus: (m, isErr) => setWalletStatus(m, isErr),
      onSignedIn: async (verified) => {
        const immediateSlug = normalizeReferralSlug(verified?.referral_code || '');
        if (immediateSlug) {
          setSignedIn(immediateSlug, 'STARTER · 10%');
        }
        const loaded = await loadAffiliateForKey(verified.api_key);
        if (!loaded && !immediateSlug) {
          syncWalletBadge();
          setWalletStatus('Signed in, but could not load your referral link yet. Refresh or open Console.', true);
        }
      },
    }).catch(() => {});
  }

  try {
    const key = localStorage.getItem(API_KEY_STORAGE_KEY);
    if (key) void loadAffiliateForKey(key);
  } catch {
    // non-fatal on restricted storage
  }
}

async function copyTextWithFeedback(text, btn, fallbackLabel) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const tmp = document.createElement('textarea');
    tmp.value = text;
    tmp.setAttribute('readonly', '');
    tmp.style.position = 'fixed';
    tmp.style.opacity = '0';
    document.body.appendChild(tmp);
    tmp.select();
    document.execCommand('copy');
    tmp.remove();
  }
  if (!btn) return;
  const prev = btn.textContent;
  btn.textContent = 'Copied ✓';
  setTimeout(() => {
    btn.textContent = prev || fallbackLabel;
  }, 1800);
}

export function initSeoKit({ doc = document, win = window } = {}) {
  const refInput = doc.getElementById('seo-kit-ref');
  const urlEl = doc.getElementById('seo-kit-uncensored-url');
  const htmlOut = doc.getElementById('seo-kit-html-out');
  const mdOut = doc.getElementById('seo-kit-md-out');
  const openHubEl = doc.getElementById('seo-kit-open-hub');
  const copyHtmlBtn = doc.getElementById('seo-kit-copy-html');
  const copyMdBtn = doc.getElementById('seo-kit-copy-md');
  if (!refInput || !htmlOut || !mdOut) return null;

  const initialCode = normalizeRefCode(doc.getElementById('aff-code-input')?.value || '');
  if (!refInput.value && initialCode) refInput.value = initialCode;

  let current = buildAffiliateSeoSnippets(refInput.value);
  const render = (raw) => {
    current = buildAffiliateSeoSnippets(raw);
    if (urlEl) urlEl.textContent = current.isCustom ? current.uncensoredUrl : 'https://malibu.tech/uncensored/';
    if (openHubEl) openHubEl.setAttribute('href', current.isCustom ? `/uncensored/?ref=${encodeURIComponent(current.handle)}` : '/uncensored/');
    htmlOut.textContent = current.htmlBadge;
    mdOut.textContent = current.markdownSnippet;
  };

  refInput.addEventListener('input', () => render(refInput.value));
  win.addEventListener('malibu:ref-change', (ev) => {
    const slug = normalizeRefCode(ev?.detail?.slug || '');
    if (slug && !refInput.value) {
      refInput.value = slug;
    }
    render(refInput.value || slug);
  });

  copyHtmlBtn?.addEventListener('click', () => copyTextWithFeedback(current.htmlBadge, copyHtmlBtn, 'Copy HTML'));
  copyMdBtn?.addEventListener('click', () => copyTextWithFeedback(current.markdownSnippet, copyMdBtn, 'Copy Markdown'));
  render(refInput.value);
  return { getCurrent: () => current };
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  captureFirstTouchReferral();
  initCalculator();
  initReferralConsole();
  initSeoKit();
}
