import {
  authMode,
  bindPayoutWallet,
  cancelPlanAutoRenew,
  createDepositIntent,
  createPayoutWalletChallenge,
  createPrepaidAccount,
  createStripeCheckout,
  formatTokenCount,
  getAutoRecharge,
  getBalance,
  getBuyerGifts,
  getMyPlan,
  getPayoutSummary,
  getPlansCatalog,
  getRateCard,
  getStake,
  getUsage,
  quotaPct,
  requestUSDCWithdrawal,
  saveKey,
  submitDepositTx,
  subscribePlan,
  updateAutoRecharge,
  getBalanceAlert,
  saveBalanceAlert,
  testBalanceAlert,
  listApiKeys,
  createUnlimitedCheckout,
  createUnlimitedWalletCheckout,
  loadKey,
  cancelUnlimitedSubscription,
  resumeUnlimitedSubscription,
  updateUnlimitedSeats,
  createUnlimitedPortalSession,
  validatePromoCode,
  claimCryptoPromo,
  getActivePromos,
  cancelCryptoPromoClaim,
  getUnlimitedBusyBehavior,
  updateUnlimitedBusyBehavior,
  getPassStatus,
  getPassWaitlist,
  createPassCheckout,
  setPassPaygFallback,
  cancelPassSubscription,
  joinPassWaitlist,
} from '../api.js';
import { renderBuyerGiftsHtml } from './buyer-gifts.mjs';
import { CREATE_KEY_LABEL, createNoLoginKey } from '../no-login-key.mjs';
import {
  STUDIO_BONUS_CLARITY_NOTE,
  clearStoredPromoCode,
  formatPaygPromoPreview,
  formatPromoError,
  normalizePromoInput,
  renderCryptoClaimBannerHtml,
  renderPendingStripeGrantsHtml,
  resolveInitialPromoCode,
  resolveStripeCheckoutPromo,
  resolveUnlimitedCheckoutPromo,
  saveStoredPromoCode,
} from './promo-helpers.mjs';
import {
  alertBody, alertView, describeAlertResult, featureUnavailable, keysView, parseTopupParam,
} from '../budget-alerts.mjs';
import { SHARED_CODE } from '../../src/affiliate-share.mjs';
import { DEFAULT_MEMBER_TIERS_CATALOG, UNLIMITED_MODEL_CHOICES, UNLIMITED_PLAN, WHOLESALE_TIERS, getPassTierById, normalizeMemberTiersCatalog, normalizePassCatalog, resolveMemberCatalog } from '../../src/plans-data.mjs';
import { openPassPopup, passNotEligibleHtml, passReturnSearch, passSwitchAccountHtml } from '../../src/pass-signin.mjs';
import { renderQRSvg } from '../../src/qr-svg.mjs';
import {
  readWalletAuthSession,
  findEvmProviderForWallet,
  formatShortAddress,
} from '../../src/wallet-auth.mjs';
import {
  clearPendingPlan,
  peekPendingPlan,
  sanitizeConsoleReturnPath,
  savePendingPlan,
  startGitHubSignIn,
  takePendingPlan,
} from '../auth.js';
import { UNLIMITED_FUNNEL_CONFIG, currentUnlimitedFeatures } from '../../src/unlimited-config.mjs';
import {
  clearPendingPurchase,
  consumePendingPurchaseAndTrack,
  savePendingPurchase,
  trackBeginCheckout,
  trackDepositStep,
  trackDirectPurchase,
  trackPlanActivated,
  unlimitedItemForMode,
} from '../../src/datalayer.mjs';
import {
  UNLIMITED_RETURN_PATHS,
  unlimitedReturnUrl,
  clampSeats,
  formatUnlimitedSubscriptionError,
  unlimitedCheckoutUnavailableReason,
  formatUtc,
  isSafeStripePortalUrl,
  parseUnlimitedFunnelParams,
  parseUnlimitedSubscription,
  unlimitedCancelledMessage,
  closeRefusedTrial,
  refusedTrialClosedMessage,
  loadPlan,
  unlimitedAutoCheckoutDecision,
  unlimitedAutoCheckoutKind,
  unlimitedTrialUsedNoticeHtml,
  renderUnlimitedOfferHtml,
  renderUnlimitedSavingsHtml,
  unlimitedOncePayButtonHtml,
  unlimitedPayListHtml,
  unlimitedPayMethods,
  pickPayMethod,
  PAY_ICONS,
  UNLIMITED_ONCE_TERMS,
  UNLIMITED_CHECKOUT_SUCCESS_MESSAGE,
  UNLIMITED_WALLET_SUCCESS_MESSAGE,
  isInAppBrowser,
  unlimitedOfferNeedsSignIn,
  unlimitedBillingContext,
  unlimitedCardMode,
  unlimitedSignedOutOptions,
  renderUnlimitedSubscriptionHtml,
  resolveUnlimitedCheckoutIntent,
  billingPlanLine,
  initialBillingTab,
  isUnlimitedDeepLink,
  renderUnlimitedPointerCardHtml,
  renderBillingPointerCardHtml,
} from './unlimited-subscription.mjs';
import {
  DEPOSIT_COINS,
  depositAddedUsd,
  depositAmountLine,
  depositRailNote,
  depositStatusView,
  parseDepositTxId,
  renderDepositAddedHtml,
  renderDepositPanelHtml,
} from './deposit-panel.mjs';
import {
  BASE_CHAIN_HEX,
  BASE_CHAIN_ID,
  BASE_USDC_CONTRACT,
  DEPOSIT_RAIL_BASE,
  DEPOSIT_RAIL_STRIPE,
  DEPOSIT_RAIL_TRON,
  STRIPE_AUTO_RECHARGE_MAX_MONTHLY_CAP_USD,
  STRIPE_AUTO_RECHARGE_MIN_TRIGGER_USD,
  STRIPE_DEFAULT_MIN_TOPUP_USD,
  applyStripeReturnPlanState,
  buildAutoRechargePatch,
  canWithdrawSummary,
  formatPayoutSummaryError,
  hasWithdrawActivity,
  shouldShowPayoutLoadError,
  computeMemberTierDepositUsd,
  describeAcceptedDepositRails,
  encodeErc20TransferCalldata,
  formatFlashTierSummary,
  formatTierTokensLine,
  formatPlanPrice,
  formatPlanSubscribeError,
  formatStripeError,
  formatUsd,
  formatUsdAmount,
  getBaseHDMeta,
  isMemberTiersEnabled,
  parseLegacyPlanSummary,
  parseMemberTierStatus,
  renderLegacyPlanNoticeHtml,
  renderMemberTiersIncludedHtml,
  renderMemberTiersProgressHtml,
  liveTierValue,
  paintTierCardValues,
  renderTierCardValueHtml,
  renderPlanIncludedRowsHtml,
  renderSignedOutHtml,
  renderUnlimitedSpecsGridHtml,
  getStripeCardMeta,
  cardPaymentsDisabledCopy,
  autoRechargePanelVisible,
  autoRechargeCardsOffNotice,
  getStripePresetAmounts,
  getTronDepositMeta,
  isBaseHDRailEnabled,
  isSafeStripeCheckoutUrl,
  isStripeRailEnabled,
  isBaseRailEnabled,
  isTronRailEnabled,
  takeOpenWithdraw,
  normalizeAutoRechargeView,
  normalizeWalletError,
  parsePlanParam,
  parseStripeReturnParam,
  parseUnlimitedPlanSummary,
  resolveBaseDepositAddressDisplay,
  resolveConfirmBarMode,
  resolvePlanDepositPrefill,
  resolvePlanShortfallRailActions,
  resolveUnlimitedCardView,
  shouldAutoFetchBaseHDIntent,
  usdcToUnits,
  validateStripeTopupAmount,
} from './balance-helpers.mjs';
import { evaluateUpgradePromptState, renderUpgradePromptHtml } from './upgrade-prompt.mjs';
import { createBusyBehaviorPanel } from './unlimited-busy-behavior.mjs';
import {
  passErrorMessage,
  PASS_SETUP_PROMPT,
  passCheckoutDecision,
  renderPassFallbackHtml,
  renderPassPanelHtml,
  renderPassSignedOutHtml,
  requestedPassId,
  wantsPassCheckout,
} from './pass-panel.mjs';
import { SUGGESTED_TOPUP_USD } from '../topup-suggestion.mjs';
import { paintTierValue, pickTierValue } from '../../src/tier-value.mjs';

// The model the account's current Unlimited period covers. A period bought
// before the 1214 switch keeps its model until it renews.
function unlimitedModelName(model) {
  const id = String(model || '').replace(/^deepseek\//i, '');
  const choice = Object.values(UNLIMITED_MODEL_CHOICES).find((c) => c.id === id);
  return choice ? choice.name : UNLIMITED_PLAN.modelName;
}

export const title = 'Pricing & Billing';
const BILLING_TAB_OFFER = `Unlimited, $${UNLIMITED_FUNNEL_CONFIG.pricing.monthlyUsd}`;

function esc(s) {
  return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

async function ensureBaseChain(wallet) {
  try {
    await wallet.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: BASE_CHAIN_HEX }],
    });
  } catch (err) {
    if (err?.code === 4902) {
      await wallet.request({
        method: 'wallet_addEthereumChain',
        params: [{
          chainId: BASE_CHAIN_HEX,
          chainName: 'Base',
          nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
          rpcUrls: ['https://mainnet.base.org'],
          blockExplorerUrls: ['https://basescan.org'],
        }],
      });
      return;
    }
    throw err;
  }
}

async function selectEvmAccount(wallet, wSession = null, { requireSessionMatch = false } = {}) {
  const accounts = await wallet.request({ method: 'eth_requestAccounts' });
  const list = Array.isArray(accounts) ? accounts.map((a) => String(a || '').trim()).filter(Boolean) : [];
  if (!list.length) throw new Error('Wallet did not return an EVM account.');
  if (wSession?.chain === 'evm' && wSession?.address) {
    const matched = list.find((a) => a.toLowerCase() === wSession.address.toLowerCase());
    if (matched) return matched;
    if (requireSessionMatch) {
      throw new Error(`Active account (${formatShortAddress(list[0])}) does not match your signed-in EVM wallet (${formatShortAddress(wSession.address)}). Switch account in ${wSession.walletName || 'your wallet'} first.`);
    }
  }
  return list[0];
}

// In-app browsers (Telegram, Instagram, ...) can drop the Console sign-in.
// Telegram's own browser does not always name itself in the user agent, so
// also look for the bridge object it injects.
function detectInAppBrowser() {
  try {
    return isInAppBrowser(navigator.userAgent) || typeof window.TelegramWebviewProxy !== 'undefined';
  } catch {
    return false;
  }
}

// An Unlimited purchase waiting for its deposit: { rail, account, base, paid }.
// `base` is the paid balance before the deposit; `paid` is set once Stripe took
// the money. Only read together with the pending plan, so a reload resumes it.
const UNLIMITED_DEPOSIT_KEY = 'malibu.unlimited_deposit';
function saveUnlimitedDeposit(deposit) {
  try { sessionStorage.setItem(UNLIMITED_DEPOSIT_KEY, JSON.stringify(deposit)); } catch {}
}
function clearUnlimitedDeposit() {
  try { sessionStorage.removeItem(UNLIMITED_DEPOSIT_KEY); } catch {}
}
function takeUnlimitedDeposit() {
  try {
    const deposit = JSON.parse(sessionStorage.getItem(UNLIMITED_DEPOSIT_KEY) || 'null');
    clearUnlimitedDeposit();
    return deposit && typeof deposit === 'object' ? deposit : null;
  } catch { return null; }
}

export function mount(root, { openAccount, openSignIn, onAuthChanged, onPlanLoaded, toast, navigate, pageMode = 'balance' }) {
  const isUnlimitedMode = pageMode === 'unlimited';
  const signedIn = authMode() === 'key';
  const inAppBrowser = detectInAppBrowser();
  const rawUrlPlanId = (() => {
    try {
      return parsePlanParam(window.location.search);
    } catch {
      return '';
    }
  })();
  // On Pricing & Billing (pageMode === 'balance'), ignore a stale ?plan=unlimited
  // param so clicking Pricing & Billing always leads with PAYG and Member Tiers.
  const urlPlanId = !isUnlimitedMode && rawUrlPlanId === UNLIMITED_PLAN.id ? '' : rawUrlPlanId;
  // Links from /passes/ and Pricing lead with the Pass instead of deposits.
  const urlPassId = isUnlimitedMode ? '' : requestedPassId(urlPlanId);
  // A top-up link without a plan replaces a plan chosen earlier.
  const urlTopup = parseTopupParam(window.location.search);
  if (urlTopup && !urlPlanId) clearPendingPlan();
  let creatingKey = false;
  const setCreatingKey = (busy) => {
    creatingKey = busy;
    root.querySelectorAll('[data-prepaid]').forEach((node) => { node.disabled = busy; });
  };
  async function handleCreatePrepaid() {
    if (creatingKey) return;
    const keepBalanceView = !signedIn && Boolean(urlTopup || urlPlanId || peekPendingPlan());
    setCreatingKey(true);
    try {
      const choice = await createNoLoginKey({ create: createPrepaidAccount, save: saveKey, hasCurrentKey: signedIn });
      if (choice === 'keep') {
        setCreatingKey(false);
        return;
      }
      onAuthChanged?.();
      navigate?.(keepBalanceView ? 'balance' : 'keys');
    } catch (err) {
      toast?.(err?.message || 'Could not create an API key.', 'error');
      setCreatingKey(false);
    }
  }

  if (!signedIn) {
    if (urlPlanId) savePendingPlan(urlPlanId);
    let disposed = false;
    // With card subscriptions on, signed-out copy describes the subscription
    // (renewal terms included) instead of the 30-day balance activation.
    const signedOutOpts = unlimitedSignedOutOptions(currentUnlimitedFeatures(), window.location.search, { inAppBrowser });
    const targetPlan = isUnlimitedMode ? UNLIMITED_PLAN.id : (urlPlanId || (peekPendingPlan() === UNLIMITED_PLAN.id ? '' : peekPendingPlan()));
    // First paint shows the built-in member tiers; the live catalog then
    // replaces them (or restores the legacy plans if member tiers are off).
    let memberTiers = normalizeMemberTiersCatalog(DEFAULT_MEMBER_TIERS_CATALOG);
    let rateCard = null;
    let tierValue = null;
    let passCatalog = null;
    let passCatalogFailed = false;
    const paintSignedOut = () => {
      const active = root.contains(document.activeElement) ? document.activeElement : null;
      const focusAttr = ['data-account', 'data-prepaid', 'data-value-model', 'data-value-workload', 'data-open-unlimited', 'data-open-billing', 'data-pass-github']
        .find((name) => active?.hasAttribute(name));
      const focusValue = focusAttr ? active.getAttribute(focusAttr) : '';
      if (isUnlimitedMode) {
        root.innerHTML = `${renderSignedOutHtml(UNLIMITED_PLAN.id, undefined, signedOutOpts)}${renderBillingPointerCardHtml()}`;
      } else if (urlPassId) {
        root.innerHTML = `${renderPassSignedOutHtml(urlPassId, { catalog: passCatalog, failed: passCatalogFailed, seat: new URLSearchParams(window.location.search).get('seat') === '1' })}`;
        // The sign-in card stands alone; the other states also point to Unlimited.
        if (!root.innerHTML.includes('data-pass-github')) root.innerHTML += renderUnlimitedPointerCardHtml();
      } else {
        tierValue = liveTierValue(memberTiers, rateCard, tierValue);
        root.innerHTML = renderSignedOutHtml(targetPlan, undefined, {
          ...signedOutOpts,
          unlimitedCardHtml: renderUnlimitedPointerCardHtml(),
          memberTiers,
          tierValue,
        });
      }
      if (creatingKey) setCreatingKey(true);
      if (focusAttr) {
        [...root.querySelectorAll(`[${focusAttr}]`)].find((node) => node.getAttribute(focusAttr) === focusValue)?.focus?.();
      }
    };
    paintSignedOut();
    if (!isUnlimitedMode) {
      getPlansCatalog()
        .then((catalog) => {
          if (disposed) return;
          if (urlPassId) {
            passCatalog = catalog;
            passCatalogFailed = !catalog || catalog.unavailable;
            paintSignedOut();
            return;
          }
          if (!catalog || catalog.unavailable) return;
          // Re-render with the live member tiers, or with the legacy plans only
          // when the catalog clearly reports them (member tiers off). A 404,
          // an empty or a malformed body keeps the built-in member tiers.
          const live = normalizeMemberTiersCatalog(catalog);
          if (!live && !Array.isArray(catalog.plans)) return;
          memberTiers = live;
          paintSignedOut();
        })
        .catch(() => {
          // Without a Pass link, the built-in member-tier preview stays.
          if (disposed || !urlPassId) return;
          passCatalogFailed = true;
          paintSignedOut();
        });
      getRateCard()
        .then((card) => {
          if (disposed) return;
          rateCard = card;
          if (!memberTiers || urlPassId) return;
          const previous = tierValue;
          tierValue = liveTierValue(memberTiers, rateCard, previous);
          paintTierCardValues(root, {
            value: tierValue, previous, tiers: memberTiers.tiers, windowDays: memberTiers.windowDays, modelCount: memberTiers.models.length,
          });
        })
        .catch(() => { /* without live prices the cards show the discounts alone */ });
    }
    const onSignedOutClick = (e) => {
      if (e.target.closest('[data-open-unlimited]')) {
        navigate?.('unlimited');
        return;
      }
      if (e.target.closest('[data-open-billing]')) {
        navigate?.('balance');
        return;
      }
      const picked = pickTierValue(tierValue, e.target);
      if (picked) {
        paintTierValue(root, picked, tierValue);
        tierValue = picked;
        return;
      }
      // The Pass card shows the same Privacy, Terms and privacy note as the sign-in dialog.
      if (e.target.closest('[data-pass-github]')) {
        startGitHubSignIn({ search: passReturnSearch(window.location.search) });
        return;
      }
      if (e.target.closest('[data-pass-add-credits]')) {
        clearPendingPlan();
        return;
      }
      if (e.target.closest('[data-account]')) {
        if (isUnlimitedMode) savePendingPlan(UNLIMITED_PLAN.id);
        openAccount?.();
      }
      const pre = e.target.closest('[data-prepaid]');
      if (pre) handleCreatePrepaid();
    };
    root.addEventListener('click', onSignedOutClick);
    return () => {
      disposed = true;
      root.removeEventListener('click', onSignedOutClick);
    };
  }

  // go=checkout from /unlimited/: cover the Console with a plain "opening
  // checkout" screen so the buyer goes from the button to Stripe without
  // seeing the billing page load and scroll. Removed if checkout is not
  // started (used trial, sold out, error) or after a timeout.
  let passCheckoutAsked = wantsPassCheckout(urlPassId, window.location.search);
  const autoCheckoutOverlay = (() => {
    const asked = isUnlimitedMode ? unlimitedAutoCheckoutKind(parseUnlimitedFunnelParams(window.location.search)) : '';
    if (!asked && !passCheckoutAsked) return null;
    const node = document.createElement('div');
    node.className = 'unl-autocheckout';
    node.setAttribute('role', 'status');
    node.setAttribute('aria-live', 'polite');
    node.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:var(--color-canvas);color:var(--color-ink);font:500 16px/1.5 var(--font-sans);text-align:center;padding:24px;';
    const initialPromo = resolveInitialPromoCode({ search: window.location.search });
    const passPlan = passCheckoutAsked ? getPassTierById(urlPassId) : null;
    const subLabel = passPlan
      ? `${passPlan.name}: $${passPlan.priceUsd} a month until you cancel`
      : initialPromo && asked !== 'trial'
      ? `Checking promo ${initialPromo}…`
      : (asked === 'trial' ? '$1 for 24 hours, then $29 a month' : asked === 'annual' ? '$290 a year' : '$29 a month');
    node.innerHTML = `<div style="width:28px;height:28px;border-radius:50%;border:3px solid var(--color-line-strong);border-top-color:var(--color-accent);animation:unl-spin .8s linear infinite"></div><div>Opening secure checkout…</div><div data-autocheckout-sub style="font-size:13px;color:var(--color-ink-3)"></div><button type="button" class="unl-autocheckout-escape" data-autocheckout-promo>Have a promo code? Edit before paying</button><style>@keyframes unl-spin{to{transform:rotate(360deg)}}@media (prefers-reduced-motion:reduce){.unl-autocheckout [style*=unl-spin]{animation:none}}</style>`;
    const subEl = node.querySelector('[data-autocheckout-sub]');
    if (subEl) subEl.textContent = `${subLabel} · Stripe`;
    if (passPlan) node.querySelector('[data-autocheckout-promo]')?.remove();
    document.body.appendChild(node);
    return node;
  })();
  let autoCheckoutOverlayTimer = autoCheckoutOverlay ? setTimeout(() => removeAutoCheckoutOverlay(), 15000) : 0;
  function removeAutoCheckoutOverlay() {
    if (autoCheckoutOverlayTimer) clearTimeout(autoCheckoutOverlayTimer);
    autoCheckoutOverlayTimer = 0;
    autoCheckoutOverlay?.remove();
  }

  const sharedConfirmHtml = `
    <!-- Shared confirm bar: handles Unlimited balance activation and legacy plan confirmations. -->
    <div class="pass-confirm-bar" data-pass-confirm hidden role="region" aria-label="Confirm plan activation">
      <div class="pass-confirm-copy" data-pass-confirm-copy></div>
      <div class="pass-confirm-actions">
        <div class="pass-confirm-pay-actions" data-pass-confirm-pay-actions hidden></div>
        <button type="button" class="btn sm" data-pass-confirm-submit>Confirm</button>
        <button type="button" class="btn ghost sm" data-pass-confirm-cancel>Cancel</button>
      </div>
    </div>
    <p class="hint" data-pass-status role="status" style="min-height:1.4em;margin-top:8px;"></p>`;

  const trialUsedSlotHtml = `<div data-trial-used-slot role="status"></div><div data-buyer-gifts role="status"></div>`;

  const billingStatsHtml = `
    <div class="billing-stats">
      <div class="billing-stat">
        <span class="lbl">Plan</span>
        <div class="val" data-plan-name>—</div>
        <div class="hint" data-plan-note></div>
      </div>
      <div class="billing-stat">
        <span class="lbl">Balance</span>
        <div class="val" data-usdc-val>—</div>
        <div class="hint" data-usdc-hint>Spent in order: credit, then paid balance.</div>
        <div class="billing-credit"><span>Bonus credit <strong data-credit-val>—</strong></span> <span class="hint" data-allowance-hint>Bonus credits + daily quota are used before paid balance.</span></div>
      </div>
    </div>`;

  const unlimitedSectionHtml = `
    <div id="billing-panel-unlimited" data-billing-panel="unlimited">
      <p class="hint" data-unlimited-status role="status"></p>
      <div data-unlimited-savings></div>
      <div class="unl-card-shell" data-unlimited-shell>
        <div data-unlimited-wrap><p class="hint">Loading your plan…</p></div>
        <section class="unl-busy" data-unlimited-busy aria-labelledby="unl-busy-title" hidden></section>
      </div>
    </div>`;

  const addBalanceSectionHtml = `
    <div id="billing-panel-add" data-billing-panel="add">
      <!-- ADD BALANCE -->
      <section class="panel billing-col" aria-labelledby="add-funds-title">
        <div class="billing-col-head">
          <h2 id="add-funds-title" tabindex="-1">Add balance</h2>
        </div>

        <div class="dep-load" data-pay-load>
          <p class="hint dep-say" data-pay-load-status role="status">Loading ways to pay…</p>
          <button type="button" class="btn ghost sm" data-retry-balance hidden>Retry</button>
        </div>

        <div class="deposit-rail-tabs pay-list" data-rail-tabs role="group" aria-labelledby="pay-choose-title" hidden>
          <p class="dep-line" id="pay-choose-title">How do you want to pay?</p>
          <button type="button" class="pay-row deposit-rail-tab" data-rail-tab="stripe_card">
            <span class="pay-ico">${PAY_ICONS.card}</span>
            <span class="pay-text"><strong>Card, Alipay or WeChat Pay</strong> <span class="rail-soon-pill" data-stripe-soon-pill hidden>Coming soon</span><small data-rail-note="stripe_card">Stripe shows what works in your region</small></span>
          </button>
          <button type="button" class="pay-row deposit-rail-tab" data-rail-tab="base_usdc">
            <span class="pay-ico">${PAY_ICONS.base_usdc}</span>
            <span class="pay-text"><strong>USDC on Base</strong><small data-rail-note="base_usdc">${depositRailNote(DEPOSIT_RAIL_BASE)}</small></span>
          </button>
          <button type="button" class="pay-row deposit-rail-tab" data-rail-tab="tron_trc20">
            <span class="pay-ico">${PAY_ICONS.tron_trc20}</span>
            <span class="pay-text"><strong>USDT on Tron</strong><small data-rail-note="tron_trc20">${depositRailNote(DEPOSIT_RAIL_TRON)}</small></span>
          </button>
        </div>

        <div class="dep-head" data-pay-head hidden>
          <span class="pay-ico" data-pay-head-icon></span>
          <strong data-pay-head-title tabindex="-1"></strong>
          <button type="button" class="dep-link" data-pay-change>Change</button>
        </div>

        <div data-pay-promos hidden>
        <div class="payg-promo-bar" data-payg-promo-bar>
          <button type="button" class="unl-link-btn payg-promo-toggle" data-payg-promo-toggle>Have a promo code?</button>
          <div data-payg-promo-controls hidden>
            <div class="payg-promo-row">
              <input type="text" class="payg-promo-input" data-payg-promo-input maxlength="32" autocomplete="off" spellcheck="false" placeholder="PROMO CODE" aria-label="Deposit promo code" />
              <button type="button" class="btn ghost sm" data-payg-promo-apply>Activate claim</button>
              <button type="button" class="btn ghost sm" data-payg-promo-clear hidden>Clear</button>
            </div>
            <p class="hint payg-promo-status" data-payg-promo-status role="status"></p>
          </div>
        </div>
        <div data-promo-claim-slot></div>
        <div data-promo-pending-grants-slot></div>
        </div>

        ${renderDepositPanelHtml(DEPOSIT_RAIL_BASE)}
        ${renderDepositPanelHtml(DEPOSIT_RAIL_TRON)}
        ${renderDepositAddedHtml()}

        <div data-rail-panel="stripe_card" hidden>
          <div class="stripe-coming-soon" data-stripe-coming-soon>
            <div class="stripe-coming-soon-head">
              <span class="stripe-coming-soon-title">Card top-up &amp; auto-recharge</span>
              <span class="badge soon" data-stripe-soon-badge>Coming soon</span>
            </div>
            <p data-stripe-soon-copy>Credit and debit card top-ups via Stripe Checkout, plus optional off-session auto-recharge, are rolling out soon. In the meantime, top up with USDC on Base or USDT on Tron (TRC-20).</p>
            <div class="row" style="margin:0;">
              <button type="button" class="btn ghost sm" data-switch-rail="base_usdc">Use USDC on Base</button>
              <button type="button" class="btn ghost sm" data-switch-rail="tron_trc20" data-switch-tron-btn hidden>Use USDT on Tron</button>
            </div>
          </div>

          <div data-stripe-live hidden>
            <div class="stripe-alert-banner" data-stripe-frozen-banner role="alert" hidden>
              <strong>Card billing paused</strong>
              <span data-stripe-frozen-copy>Card top-ups are suspended while a payment dispute is open.</span>
            </div>
            <p class="hint" data-stripe-locked-hint hidden>This key has a spending budget, so it cannot start card top-ups. Sign in with Google, GitHub or a wallet to add funds by card.</p>

            <form data-stripe-form>
              <div class="preset-chips" data-stripe-presets role="group" aria-label="Quick card top-up amounts"></div>

              <div class="field" style="margin-top:12px;">
                <label for="stripe-amount">Amount in USD</label>
                <input id="stripe-amount" type="number" inputmode="decimal" min="10" max="500" step="0.01" value="25" required />
                <p class="hint" data-stripe-bounds-hint style="margin:6px 0 0;">Min $10.00 · Max $500.00 · 100% credit-net ($1.00 = 1,000,000 credits).</p>
              </div>

              <label class="ack-check" style="margin-top:10px;">
                <input type="checkbox" data-stripe-save-pm />
                <span>Save card for auto-recharge</span>
              </label>

              <div class="row" style="margin-top:12px;">
                <button class="btn" type="submit" data-stripe-checkout-btn>Continue to Stripe Checkout</button>
              </div>
              <p class="hint" data-stripe-status role="status" style="min-height:1.4em;margin-top:8px;"></p>
            </form>
          </div>
        </div>
      </section>
    </div>`;

    const memberTiersHtml = `
    <section class="panel billing-col billing-tiers-panel" data-pass-panel hidden aria-labelledby="pass-title">
      <div class="billing-col-head">
        <h2 id="pass-title">Member Tier discounts</h2>
        <span class="badge" data-pass-badge>No active plan</span>
      </div>
      <div class="pass-meta-row" data-pass-meta>
        <div class="pass-meta-items">
          <span data-pass-expiry>30-day Member Tier. Paid deposits over the last 30 days ($9/$19/$49/$149) unlock automatic discounts; 100% remains spendable as non-expiring universal credits.</span>
          <span data-pass-bonus></span>
        </div>
        <div class="row" style="margin:0;">
          <a href="/plans/" class="btn ghost sm">Compare rates</a>
          <button type="button" class="btn ghost sm" data-pass-scroll-add-funds>Custom amount ↑</button>
          <button type="button" class="btn ghost sm" data-pass-cancel hidden>Turn off auto-renew</button>
        </div>
      </div>
      <div data-member-legacy-slot></div>
      <div data-member-progress-slot></div>
      <div data-tier-value-slot></div>
      <div class="pass-tier-grid" data-pass-grid></div>
      <div data-tier-value-note-slot></div>
    </section>`;

    const includedRatesStripHtml = `
      <div class="pass-included-strip" style="margin-top:14px;" data-pass-included-strip hidden aria-label="Included in every Member Tier">
        <div class="pass-included-head">
          <strong>Included in every Member Tier</strong>
          <span>100% kept as non-expiring credits · USD per 1M in/out (Claude, GPT, Gemini, and -tee use published PAYG rates)</span>
        </div>
        <div class="pass-included-grid">
          ${renderPlanIncludedRowsHtml()}
        </div>
      </div>`;

    const billingExtrasHtml = `
    <div class="billing-more">
    <!-- AUTO-RECHARGE (SPEC-052-R008); gated on deposit_rails.includes('stripe_card') -->
    <details class="billing-row" data-auto-recharge-panel hidden aria-labelledby="ar-title">
      <summary class="billing-col-head">
        <h2 id="ar-title">Auto-recharge</h2>
        <span class="badge" data-ar-badge>Off</span>
      </summary>
      <p class="hint">Automatically charge your saved card when available balance drops below your trigger amount. Subject to a UTC monthly spending cap.</p>

      <div class="stripe-alert-banner" data-ar-dispute-banner role="alert" hidden>
        <strong>Auto-recharge paused (dispute open)</strong>
        <span data-ar-dispute-copy>Auto-recharge is unavailable while a payment dispute or clawback balance is open.</span>
      </div>

      <div class="stripe-alert-banner warn" data-ar-circuit-banner role="alert" hidden>
        <strong>Auto-recharge paused after card decline</strong>
        <span data-ar-circuit-copy>Auto-recharge paused automatically after card charge failures. Update your card with a new top-up and re-enable when ready.</span>
      </div>

      <p class="hint" data-ar-locked-hint hidden>This key has a spending budget, so it can view auto-recharge settings but cannot change them. Sign in with Google, GitHub or a wallet to manage auto-recharge.</p>

      <div class="ar-summary-bar" data-ar-summary>
        <span data-ar-card-summary>No saved card yet. Complete a card top-up with &ldquo;Save card for auto-recharge&rdquo; checked first.</span>
        <span data-ar-monthly-summary></span>
      </div>

      <form data-ar-form>
        <label class="ack-check" style="margin-bottom:14px;">
          <input type="checkbox" data-ar-enabled />
          <span>Enable automatic card recharge</span>
        </label>

        <div class="ar-fields-grid">
          <div class="field" style="margin:0;">
            <label for="ar-trigger">When balance drops below (USD)</label>
            <input id="ar-trigger" type="number" inputmode="decimal" min="${STRIPE_AUTO_RECHARGE_MIN_TRIGGER_USD}" step="0.01" placeholder="5" required />
          </div>
          <div class="field" style="margin:0;">
            <label for="ar-recharge">Recharge amount (USD)</label>
            <input id="ar-recharge" type="number" inputmode="decimal" min="10" max="500" step="0.01" placeholder="25" required />
          </div>
          <div class="field" style="margin:0;">
            <label for="ar-monthly-cap">Monthly cap (USD)</label>
            <input id="ar-monthly-cap" type="number" inputmode="decimal" min="10" max="${STRIPE_AUTO_RECHARGE_MAX_MONTHLY_CAP_USD}" step="0.01" placeholder="200" required />
          </div>
        </div>

        <div class="row" style="margin-top:14px;">
          <button class="btn" type="submit" data-ar-save>Save auto-recharge</button>
        </div>
      </form>
      <p class="hint" data-ar-status role="status" style="min-height:1.4em;margin-top:8px;"></p>
    </details>

    <!-- LOW-BALANCE ALERT (SPEC-052-R007); hidden until the gateway answers -->
    <details class="billing-row" data-alert-panel hidden aria-labelledby="alert-title">
      <summary class="billing-col-head">
        <h2 id="alert-title">Low-balance alert</h2>
        <span class="badge" data-alert-badge>Off</span>
      </summary>
      <p class="hint">Malibu posts a signed <code>balance.low</code> webhook when your available balance drops below the threshold: once per drop, and at most once an hour. <a class="linkish" href="/docs/guides/payments#low-balance-alerts">Webhook format and signature →</a></p>
      <p class="hint" data-alert-locked hidden>This key has a budget, so it can see this alert but not change or test it. Sign in with Google, GitHub or a wallet to manage it.</p>
      <form data-alert-form>
        <div class="field">
          <label for="alert-threshold">Alert below (USDC)</label>
          <input id="alert-threshold" type="text" inputmode="decimal" autocomplete="off" placeholder="10" />
        </div>
        <div class="field">
          <label for="alert-url">Webhook URL</label>
          <input id="alert-url" type="url" autocomplete="off" spellcheck="false" placeholder="https://example.com/hooks/malibu" />
          <p class="hint" style="margin:6px 0 0;">HTTPS on port 443 with a public host name. Leave empty to remove the webhook.</p>
        </div>
        <label class="row" style="gap:8px;align-items:center;margin-top:12px;">
          <input type="checkbox" data-alert-enabled /> Send the alert
        </label>
        <div class="row">
          <button class="btn" type="submit" data-alert-save>Save alert</button>
          <button class="btn ghost" type="button" data-alert-test>Send test alert</button>
          <button class="btn ghost" type="button" data-alert-rotate>New signing secret</button>
        </div>
      </form>
      <div class="key-box" data-alert-secret hidden style="margin-top:12px;">
        <div class="lbl">Signing secret · shown once</div>
        <div class="row" style="margin-top:0;">
          <code data-alert-secret-value></code>
          <button class="btn ghost" type="button" data-alert-secret-copy>Copy</button>
        </div>
        <p class="hint" style="margin:6px 0 0;">Save it now. Use it to check the <code>Malibu-Signature</code> header on every alert.</p>
      </div>
      <p class="hint" data-alert-status role="status" style="min-height:1.4em;margin-top:8px;"></p>
    </details>

      <!-- WITHDRAW USDC (NODES + AFFILIATES, WHEN RELEVANT) -->
      <!-- Hidden until hasWithdrawActivity passes or the user opens it. -->
      <details class="billing-row" aria-labelledby="withdraw-title" data-withdraw-panel hidden>
        <summary class="billing-col-head">
          <h2 id="withdraw-title" tabindex="-1">Withdraw USDC</h2>
          <span class="badge" data-elig-badge>Checking eligibility…</span>
        </summary>

        <p class="hint" data-elig-desc style="margin:0 0 12px;">
          Node and matured Affiliate USDC withdraw here.
        </p>

        <div class="withdraw-breakdown">
          <div class="wb-row"><span>Node earnings (ready)</span><strong data-node-ready>$0.00</strong></div>
          <div class="wb-row"><span>Affiliate USDC (cleared)</span><strong data-aff-ready>$0.00</strong></div>
          <div class="wb-row total"><span>Withdrawable</span><strong data-withdraw-max>$0.00</strong></div>
          <div class="wb-pending" data-withdraw-pending hidden></div>
        </div>

        <form data-withdraw-form>
          <div class="field" style="margin-top:14px;" data-payouts-only>
            <label for="withdraw-amount">Amount to withdraw (USDC)</label>
            <div class="input-with-max">
              <input id="withdraw-amount" type="number" inputmode="decimal" min="1" step="0.01" placeholder="10.00" />
              <button type="button" class="btn ghost sm" data-fill-max>Max</button>
            </div>
          </div>

          <div class="field" style="margin-top:14px;">
            <label>To wallet · Base</label>
            <div class="key-box address-readout" data-bound-wallet-box>
              <code data-bound-wallet>No Base wallet bound yet</code>
              <button class="btn ghost sm" type="button" data-copy-bound hidden>Copy</button>
            </div>
            <div class="row" style="margin-top:8px;">
              <button class="btn ghost sm" type="button" data-bind-wallet>Connect &amp; bind wallet (EIP-712)</button>
            </div>
          </div>

          <div class="fee-arrival-note" data-payouts-only>
            <span>✓ Network fee’s on us</span>
            <span>· Base USDC arrives in ~5s once processed</span>
          </div>

          <div class="row" style="margin-top:12px;" data-payouts-only>
            <button class="btn" type="submit" data-review-withdraw disabled>Review withdrawal</button>
          </div>
          <p class="hint" data-withdraw-status role="status" style="min-height:1.4em;margin-top:8px;"></p>
        </form>

        <div data-recent-withdrawals-wrap hidden style="margin-top:16px;">
          <div class="lbl" style="margin-bottom:6px;">Recent Base USDC withdrawals</div>
          <div data-recent-withdrawals></div>
        </div>
      </details>
    </div>
      <p class="hint">Need a separate account for an agent? <button type="button" class="linkish" data-prepaid>${CREATE_KEY_LABEL}</button>. It starts empty, without this balance.</p>
    <p class="hint billing-host-links" data-show-withdraw-row hidden>Host a node or earn commissions? <button type="button" class="linkish" data-show-withdraw>Show withdrawals</button></p>


    <!-- REVIEW WITHDRAWAL MODAL -->
    <div class="modal-backdrop" data-withdraw-modal hidden>
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="rw-title">
        <h2 id="rw-title">Confirm Base USDC withdrawal</h2>
        <p class="hint">Review your destination address and amounts before submitting.</p>
        <div class="withdraw-breakdown" data-review-details></div>
        <div class="actions" style="margin-top:16px;">
          <button class="btn" type="button" data-confirm-withdraw>Confirm &amp; submit</button>
          <button class="btn ghost" type="button" data-cancel-withdraw>Cancel</button>
        </div>
      </div>
    </div>`;

  if (isUnlimitedMode) {
    root.innerHTML = `${trialUsedSlotHtml}${sharedConfirmHtml}${unlimitedSectionHtml}${renderBillingPointerCardHtml()}`;
  } else {
    const passSlotHtml = '<div data-pass-panel-slot></div>';
    const passTopSlotHtml = '<div data-pass-panel-top-slot></div>';
    // Add balance comes before everything that loads later, so nothing pushes it down for non-Pass PAYG users.
    root.innerHTML = `${urlPassId ? passSlotHtml : ''}${urlPassId ? '' : passTopSlotHtml}${trialUsedSlotHtml}${billingStatsHtml}${sharedConfirmHtml}${addBalanceSectionHtml}<p class="hint billing-payout-error" data-payout-load-error role="status"></p><div data-billing-upgrade-slot></div>${memberTiersHtml}${includedRatesStripHtml}<div data-unlimited-pointer-slot>${renderUnlimitedPointerCardHtml()}</div>${billingExtrasHtml}${urlPassId ? '' : passSlotHtml}`;
  }

  const el = (name) => root.querySelector(`[data-${name}]`);
  const amountInput = root.querySelector('#deposit-amount');
  const withdrawInput = root.querySelector('#withdraw-amount');

  const initialStoredPromo = resolveInitialPromoCode({ search: window.location.search });
  let referred = false; // the account joined through an affiliate link
  const unlPromo = {
    code: initialStoredPromo,
    open: Boolean(initialStoredPromo),
    checking: false,
    result: null,
    error: '',
    gen: 0,
  };
  // The affiliate links' code is for Unlimited only, so it never fills the top-up field.
  const topUpPromo = (code) => (code === SHARED_CODE ? '' : code);
  const paygPromo = {
    code: topUpPromo(initialStoredPromo),
    open: Boolean(topUpPromo(initialStoredPromo)),
    checking: false,
    result: null,
    error: '',
    gen: 0,
  };
  let activePromoClaims = [];
  let pendingStripeGrants = [];
  let activePromosGen = 0;
  let promoClaimBusy = false;
  const passPanelSlot = el('pass-panel-slot');
  const passPanelTopSlot = el('pass-panel-top-slot');
  const passState = {
    status: null,
    busy: false,
    error: '',
    errorCode: '',
    notice: '',
    inviteCode: '',
    waitlistTier: rawUrlPlanId === 'pass_plus' ? 'pass_plus' : 'pass',
    waitlistEmail: '',
    waitlistJoinedTier: '',
    waitlistError: '',
    emailError: '',
    waitlist: null,
    waitlistOpen: (() => {
      try {
        return new URLSearchParams(window.location.search).get('waitlist') === '1';
      } catch {
        return false;
      }
    })(),
  };

  function paintPassPanel() {
    if ((!passPanelSlot && !passPanelTopSlot) || isUnlimitedMode) return;
    const html = renderPassPanelHtml({
      catalog: lastPlanCatalog,
      ...passState,
      unlimitedUnavailable: lastPlan?.unlimited?.renewal_locked === true || lastPlan?.unlimited?.subscriptions_unavailable === true,
    });
    const placeAtTop = !urlPassId && passState.status?.active === true && Boolean(passPanelTopSlot);
    if (placeAtTop) {
      passPanelTopSlot.innerHTML = html;
      if (passPanelSlot) passPanelSlot.innerHTML = '';
      return;
    }
    if (passPanelTopSlot) passPanelTopSlot.innerHTML = '';
    if (passPanelSlot) {
      passPanelSlot.innerHTML = html;
      if (urlPassId && !passPanelSlot.innerHTML) {
        passPanelSlot.innerHTML = renderPassFallbackHtml(urlPassId, { catalog: lastPlanCatalog, ...passState });
      }
    }
  }

  /** Loads the account's place in the waitlist. Without it the panel shows the plain form. */
  async function refreshPassLine() {
    if (!normalizePassCatalog(lastPlanCatalog).waitlistLine || passState.status?.active === true) {
      passState.waitlist = null;
      return;
    }
    const key = loadKey();
    try {
      const line = await getPassWaitlist();
      if (closed || key !== loadKey()) return;
      passState.waitlist = line;
      paintPassPanel();
    } catch { /* keep what is shown */ }
  }

  /** GitHub sign-in replaces the key in this browser, so the buyer can save it first. */
  function confirmPassAccountSwitch(tier, { checkout = true } = {}) {
    openPassPopup(passSwitchAccountHtml()).addEventListener('click', async (e) => {
      const copy = e.target.closest?.('[data-pass-copy-key]');
      if (copy) {
        try {
          await navigator.clipboard.writeText(loadKey());
          copy.textContent = 'Copied. Keep it somewhere safe';
        } catch {
          copy.textContent = 'Could not copy. Find it in Account settings';
        }
      } else if (e.target.closest?.('[data-pass-github-switch]')) {
        // Keeps a referral code that is still in the address.
        const back = new URLSearchParams(window.location.search);
        back.set('plan', tier);
        // From the waitlist the buyer comes back to see the number, not to pay.
        back.set(checkout ? 'go' : 'waitlist', checkout ? 'checkout' : '1');
        if (!checkout) back.delete('go');
        startGitHubSignIn({ search: passReturnSearch(back) });
      }
    });
  }

  /** Opens the card page for a Pass. Returns true when the browser is on its way there. */
  async function startPassCheckout(tier, { auto = false } = {}) {
    // A checkout that was ready too late to open by itself: this click opens it. Stripe keeps it for 35 minutes.
    const intent = `${tier}:${passState.inviteCode}`;
    const ready = passState.readyCheckout;
    passState.readyCheckout = null;
    if (ready?.intent === intent && Date.now() - ready.at < 25 * 60_000) {
      window.location.assign(ready.url);
      return true;
    }
    passState.busy = true;
    passState.error = '';
    passState.errorCode = '';
    passState.notice = '';
    paintPassPanel();
    try {
      const back = (result) => unlimitedReturnUrl(sanitizeConsoleReturnPath(`/console/balance/?plan=${tier}&checkout=${result}`));
      const res = await createPassCheckout({
        tier,
        inviteCode: passState.inviteCode,
        successUrl: back('success'),
        cancelUrl: back('cancel'),
        // New for every attempt: each session gets its own expiry, so Stripe refuses a reused key.
        idempotencyKey: nextIdempotencyKey(),
      });
      if (closed) return false;
      if (!isSafeStripeCheckoutUrl(res?.checkout_url)) {
        passState.error = 'Checkout returned an unexpected link. Nothing was charged.';
      } else if (auto && !autoCheckoutOverlay?.isConnected) {
        // Too slow: the buyer is already using the page, so do not take them away from it.
        passState.readyCheckout = { intent, url: res.checkout_url, at: Date.now() };
        passState.notice = 'Your checkout is ready. Choose your Pass to continue.';
      } else {
        window.location.assign(res.checkout_url);
        return true;
      }
    } catch (err) {
      passState.errorCode = String(err?.code || '').trim().toLowerCase();
      passState.error = passErrorMessage(err, 'Could not start Malibu Pass checkout.');
      if (!closed && passState.errorCode === 'pass_reputation_required') {
        openPassPopup(passNotEligibleHtml()).addEventListener('click', (e) => {
          if (e.target.closest?.('[data-pass-github]')) confirmPassAccountSwitch(tier);
        });
      }
    } finally {
      passState.busy = false;
      if (!closed) paintPassPanel();
    }
    return false;
  }

  // ?plan=pass&go=checkout (from /passes/ and Pricing): open the card page once the account has
  // loaded. Tried once per visit; if anything is unclear, the buyer uses the button in the panel.
  async function maybeStartPassCheckout() {
    if (!passCheckoutAsked) return;
    passCheckoutAsked = false;
    // One attempt per link: Back from Stripe, a refresh or another tab must not open the card page again.
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('go');
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {}
    // The opening screen timed out: do not take the buyer away from the page they now use.
    if (!autoCheckoutOverlay?.isConnected) return;
    const decision = passCheckoutDecision(urlPassId, { catalog: lastPlanCatalog, ...passState });
    if (decision !== 'start' || !(await startPassCheckout(urlPassId, { auto: true }))) removeAutoCheckoutOverlay();
  }

  function wirePassSlot(slot) {
    if (!slot) return;
    slot.addEventListener('input', (e) => {
      if (e.target.matches('[data-pass-invite-input]')) passState.inviteCode = e.target.value;
      else if (e.target.matches('[data-pass-waitlist-email], [data-pass-line-email]')) passState.waitlistEmail = e.target.value;
    });
    slot.addEventListener('change', async (e) => {
      if (e.target.matches('[data-pass-waitlist-tier]')) {
        passState.waitlistTier = e.target.value;
        return;
      }
      if (!e.target.matches('[data-pass-payg-toggle]') || passState.busy) return;
      const nextEnabled = Boolean(e.target.checked);
      passState.busy = true;
      passState.error = '';
      passState.errorCode = '';
      passState.notice = '';
      paintPassPanel();
      try {
        passState.status = await setPassPaygFallback(nextEnabled);
        passState.notice = nextEnabled ? 'PAYG overflow enabled.' : 'PAYG overflow disabled.';
      } catch (err) {
        passState.errorCode = String(err?.code || '').trim().toLowerCase();
        passState.error = passErrorMessage(err, 'Could not update PAYG overflow setting.');
      } finally {
        passState.busy = false;
        paintPassPanel();
      }
    });
    slot.addEventListener('click', async (e) => {
      const waitPick = e.target.closest('[data-pass-waitlist-pick]');
      if (waitPick) {
        passState.waitlistTier = waitPick.dataset.passWaitlistPick || 'pass';
        passState.waitlistOpen = true;
        paintPassPanel();
        slot.querySelector('[data-pass-waitlist-email]')?.focus?.();
        return;
      }
      const checkoutBtn = e.target.closest('[data-pass-checkout]');
      if (checkoutBtn && !passState.busy) {
        await startPassCheckout(checkoutBtn.dataset.passCheckout);
        return;
      }
      const copyBtn = e.target.closest('[data-pass-copy-setup]');
      if (copyBtn) {
        try {
          await navigator.clipboard.writeText(PASS_SETUP_PROMPT);
          toast?.('Setup prompt copied. Paste it into your coding agent.');
        } catch {
          toast?.('Could not copy. Select the prompt and copy it by hand.', 'error');
        }
        return;
      }
      if (e.target.closest('[data-pass-copy-invite]')) {
        const link = slot.querySelector('[data-pass-invite-link]');
        try {
          await navigator.clipboard.writeText(link.value);
          toast?.('Invite link copied.');
        } catch {
          link.select();
          toast?.('Could not copy. The link is selected, so you can copy it by hand.', 'error');
        }
        return;
      }
      const connect = e.target.closest('[data-pass-connect-github]');
      if (connect) {
        confirmPassAccountSwitch(connect.dataset.passConnectGithub, { checkout: false });
        return;
      }
      const cancelBtn = e.target.closest('[data-pass-cancel]');
      if (cancelBtn && !passState.busy) {
        passState.busy = true;
        passState.error = '';
        passState.errorCode = '';
        passState.notice = '';
        paintPassPanel();
        try {
          passState.status = await cancelPassSubscription();
          passState.notice = 'Malibu Pass will end at the close of your current billing period.';
        } catch (err) {
          passState.errorCode = String(err?.code || '').trim().toLowerCase();
          passState.error = passErrorMessage(err, 'Could not cancel Malibu Pass.');
        } finally {
          passState.busy = false;
          paintPassPanel();
        }
      }
    });
    slot.addEventListener('submit', async (e) => {
      const emailForm = e.target.closest('[data-pass-line-email-form]');
      if (emailForm) {
        e.preventDefault();
        if (passState.busy) return;
        passState.busy = true;
        passState.emailError = '';
        paintPassPanel();
        try {
          // Joining again keeps the place and stores the email.
          await joinPassWaitlist({ tier: emailForm.dataset.passLineEmailForm, email: passState.waitlistEmail });
          await refreshPassLine();
          toast?.('Email saved.');
        } catch (err) {
          passState.emailError = passErrorMessage(err, 'Could not save the email.');
        } finally {
          passState.busy = false;
          paintPassPanel();
        }
        return;
      }
      const form = e.target.closest('[data-pass-waitlist-form]');
      if (!form || passState.busy) return;
      e.preventDefault();
      // The form leaves out tiers the account already waits for, so the select decides.
      passState.waitlistTier = form.querySelector('[data-pass-waitlist-tier]')?.value || passState.waitlistTier;
      passState.busy = true;
      passState.waitlistError = '';
      passState.waitlistJoinedTier = '';
      paintPassPanel();
      try {
        const res = await joinPassWaitlist({ tier: passState.waitlistTier, email: passState.waitlistEmail });
        passState.waitlistJoinedTier = res?.tier || passState.waitlistTier;
        await refreshPassLine();
      } catch (err) {
        passState.waitlistError = passErrorMessage(err, 'Could not join the waitlist.');
      } finally {
        passState.busy = false;
        paintPassPanel();
      }
    });
  }

  if (!isUnlimitedMode) {
    wirePassSlot(passPanelSlot);
    wirePassSlot(passPanelTopSlot);
  }

  let promoCountdownTimer = null;
  let stripeCheckoutKey = '';

  function clearPromoCountdownTimer() {
    if (promoCountdownTimer) {
      clearInterval(promoCountdownTimer);
      promoCountdownTimer = null;
    }
  }

  function sayPaygPromo(msg, kind = '') {
    const statusEl = el('payg-promo-status');
    if (!statusEl) return;
    statusEl.textContent = msg || '';
    statusEl.classList.toggle('err', kind === 'err');
    statusEl.classList.toggle('ok', kind === 'ok');
  }

  function syncPaygPromoUi() {
    const toggle = el('payg-promo-toggle');
    const controls = el('payg-promo-controls');
    const input = el('payg-promo-input');
    const applyBtn = el('payg-promo-apply');
    const clearBtn = el('payg-promo-clear');
    const isStripe = activeDepositRail === DEPOSIT_RAIL_STRIPE;
    const expanded = paygPromo.open || Boolean(paygPromo.code) || Boolean(paygPromo.error);
    if (toggle) toggle.hidden = expanded;
    if (controls) controls.hidden = !expanded;
    if (input && document.activeElement !== input && input.value !== (paygPromo.code || '')) {
      input.value = paygPromo.code || '';
    }
    if (applyBtn) {
      applyBtn.disabled = paygPromo.checking || promoClaimBusy || (isStripe && !stripeMeta?.enabled);
      applyBtn.textContent = paygPromo.checking ? 'Checking…' : (isStripe ? 'Apply' : 'Activate claim');
    }
    if (clearBtn) clearBtn.hidden = !(paygPromo.code || paygPromo.result || paygPromo.error);
    if (paygPromo.checking) sayPaygPromo('Checking code…');
    else if (paygPromo.error) sayPaygPromo(paygPromo.error, 'err');
    else if (paygPromo.result) sayPaygPromo(formatPaygPromoPreview(paygPromo.result, activeDepositRail), 'ok');
    else if (paygPromo.code && isStripe) sayPaygPromo(`Code ${paygPromo.code} saved (not applied yet). Click Apply to preview and include it in card checkout.`);
    else sayPaygPromo('');
  }

  function paintActivePromos() {
    const claimSlot = el('promo-claim-slot');
    if (claimSlot) {
      const nowMs = Date.now();
      const railClaim = activePromoClaims.find((c) => c.rail === activeDepositRail);
      const otherClaim = activePromoClaims.find((c) => c.rail !== activeDepositRail && (activeDepositRail === DEPOSIT_RAIL_BASE || activeDepositRail === DEPOSIT_RAIL_TRON));
      let html = railClaim ? renderCryptoClaimBannerHtml(railClaim, { nowMs, busy: promoClaimBusy }) : '';
      if (!railClaim && activeDepositRail === DEPOSIT_RAIL_STRIPE && activePromoClaims.length > 0) {
        const first = activePromoClaims[0];
        const railName = first.rail === 'tron_trc20' ? 'Tron USDT' : 'Base USDC';
        html += `<p class="hint promo-other-rail-hint">Active claim <strong>${esc(first.promo_code)}</strong> is on ${railName}. <button type="button" class="unl-link-btn" data-switch-rail="${esc(first.rail)}">Switch to ${railName}</button></p>`;
      } else if (otherClaim) {
        const railName = otherClaim.rail === 'tron_trc20' ? 'Tron USDT' : 'Base USDC';
        html += `<p class="hint promo-other-rail-hint">Also active on ${railName}: <strong>${esc(otherClaim.promo_code)}</strong>. <button type="button" class="unl-link-btn" data-switch-rail="${esc(otherClaim.rail)}">View</button></p>`;
      }
      claimSlot.innerHTML = html;
    }
    const grantsSlot = el('promo-pending-grants-slot');
    if (grantsSlot) {
      grantsSlot.innerHTML = renderPendingStripeGrantsHtml(pendingStripeGrants, { nowMs: Date.now() });
    }
    const hasTickingItems = activePromoClaims.length > 0
      || pendingStripeGrants.some((g) => g && g.status === 'pending' && g.unlock_after_utc);
    if (hasTickingItems && !promoCountdownTimer && !closed) {
      promoCountdownTimer = setInterval(() => {
        if (closed) {
          clearPromoCountdownTimer();
          return;
        }
        paintActivePromos();
      }, 30_000);
    } else if (!hasTickingItems) {
      clearPromoCountdownTimer();
    }
  }

  async function refreshActivePromos() {
    if (isUnlimitedMode || authMode() !== 'key') return;
    const myGen = ++activePromosGen;
    try {
      const data = await getActivePromos();
      if (closed || myGen !== activePromosGen) return;
      activePromoClaims = Array.isArray(data?.claims) ? data.claims : [];
      pendingStripeGrants = Array.isArray(data?.pending_grants) ? data.pending_grants : [];
      paintActivePromos();
    } catch {
      /* fail silent for keyless / unverified / pre-deploy accounts */
    }
  }

  function syncSharedPromoCode(code) {
    const clean = normalizePromoInput(code);
    const prevUnl = unlPromo.code;
    const prevPayg = paygPromo.code;
    if (clean) saveStoredPromoCode(clean);
    else clearStoredPromoCode();
    unlPromo.code = clean;
    paygPromo.code = topUpPromo(clean);
    if (!clean || clean !== prevUnl) {
      unlPromo.gen += 1;
      unlPromo.checking = false;
      unlPromo.result = null;
      unlPromo.error = '';
    }
    if (!clean || clean !== prevPayg) {
      paygPromo.gen += 1;
      paygPromo.checking = false;
      paygPromo.result = null;
      paygPromo.error = '';
      stripeCheckoutKey = '';
    }
  }

  async function validateUnlPromo({ code, mode, seats, silent = false } = {}) {
    const clean = normalizePromoInput(code);
    if (!clean) {
      unlPromo.error = 'Enter a valid promo code (2 to 32 letters, numbers, hyphens, or underscores).';
      unlPromo.result = null;
      if (!silent) repaintUnlimited();
      return null;
    }
    syncSharedPromoCode(clean);
    const myGen = ++unlPromo.gen;
    unlPromo.open = true;
    unlPromo.checking = true;
    unlPromo.error = '';
    unlPromo.result = null;
    if (!silent) repaintUnlimited();
    try {
      const res = await validatePromoCode({ code: clean, appliesTo: 'unlimited', mode, seats });
      if (closed || myGen !== unlPromo.gen) return null;
      unlPromo.result = res;
      unlPromo.error = '';
      unlPromo.checking = false;
      if (!silent) repaintUnlimited();
      return res;
    } catch (err) {
      if (closed || myGen !== unlPromo.gen) return null;
      unlPromo.result = null;
      unlPromo.error = formatPromoError(err, 'Could not apply promo code.');
      unlPromo.checking = false;
      if (!silent) repaintUnlimited();
      return null;
    }
  }

  async function applyPaygPromo(rawCode) {
    const clean = normalizePromoInput(rawCode);
    if (!clean) {
      paygPromo.error = 'Enter a valid promo code (2 to 32 letters, numbers, hyphens, or underscores).';
      paygPromo.result = null;
      syncPaygPromoUi();
      return;
    }
    syncSharedPromoCode(clean);
    const myGen = ++paygPromo.gen;
    paygPromo.open = true;
    paygPromo.checking = true;
    paygPromo.error = '';
    paygPromo.result = null;
    syncPaygPromoUi();
    try {
      if (activeDepositRail === DEPOSIT_RAIL_STRIPE) {
        const amt = String(root.querySelector('#stripe-amount')?.value || '').trim();
        const res = await validatePromoCode({
          code: clean,
          appliesTo: 'payg_topup',
          rail: DEPOSIT_RAIL_STRIPE,
          amountUsd: amt,
        });
        if (closed || myGen !== paygPromo.gen) return;
        paygPromo.result = res ? { ...res, rail: res.rail || DEPOSIT_RAIL_STRIPE } : null;
        paygPromo.checking = false;
        syncPaygPromoUi();
      } else {
        const claim = await claimCryptoPromo({ code: clean, rail: activeDepositRail });
        if (closed || myGen !== paygPromo.gen) return;
        paygPromo.checking = false;
        paygPromo.result = {
          valid: true,
          code: claim.promo_code || clean,
          kind: claim.kind,
          bonus_bps: claim.bonus_bps,
          promo_bonus_credits: claim.promo_bonus_credits,
          max_bonus_credits: claim.max_bonus_credits,
          min_deposit_credits: claim.min_deposit_credits,
        };
        activePromoClaims = [
          claim,
          ...activePromoClaims.filter((c) => c.claim_id !== claim.claim_id && c.rail !== claim.rail),
        ];
        paintActivePromos();
        syncPaygPromoUi();
        toast?.(`Promo ${claim.promo_code || clean} activated.`);
      }
    } catch (err) {
      if (closed || myGen !== paygPromo.gen) return;
      paygPromo.checking = false;
      paygPromo.result = null;
      paygPromo.error = formatPromoError(err, 'Could not apply promo code.');
      syncPaygPromoUi();
    }
  }

  let closed = false;
  let lastAvailableBalanceText = '';
  // Unlimited busy behavior (wait / fail fast / PAYG overflow). Shown only
  // while an Unlimited Plan is active; hidden if the API lacks the route.
  const busyMount = el('unlimited-busy');
  const busyShell = el('unlimited-shell');
  const busyPanel = busyMount
    ? createBusyBehaviorPanel(busyMount, {
      load: getUnlimitedBusyBehavior,
      save: updateUnlimitedBusyBehavior,
      onChange: () => {
        if (lastPlan) paintUnlimitedCard(lastPlan);
      },
      onVisibilityChange: (visible) => {
        busyShell?.classList.toggle('has-busy', Boolean(visible));
      },
      // The long-wait email links here with ?action=unlimited-overflow.
      onShown: () => {
        if (unlParams.action !== 'unlimited-overflow') return;
        busyMount.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        // Coming back to this view does not scroll again.
        try {
          const url = new URL(window.location.href);
          url.searchParams.delete('action');
          window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
        } catch { /* address bar update is best effort */ }
      },
    })
    : null;
  // Unlimited card subscriptions. Everything below that reads unl* is inert
  // while unlFeatures.cardSubscriptionEnabled is false (today's production).
  const unlFeatures = currentUnlimitedFeatures();
  const unlParams = isUnlimitedMode ? parseUnlimitedFunnelParams(window.location.search) : parseUnlimitedFunnelParams('');
  const unlState = {
    kind: '',
    autoCheckoutTried: false,
    seats: unlParams.seats,
    pendingSeats: null,
    // The server seat count the stepper was seeded from; a different count on
    // refresh (portal change, a pending seat that applied) re-seeds it.
    seatsSeed: null,
    busy: false,
    highlightCancel: unlParams.action === 'cancel-unlimited',
    scrolled: false,
    // The picked way to pay; a crypto link starts on USDC.
    method: unlParams.payment === 'crypto' ? DEPOSIT_RAIL_BASE : '',
    checkoutKey: '',
    walletKey: '',
    seatsKey: '',
    // Set when the buyer picks pay-from-balance, so the pending-plan flow
    // (deposit shortfall, then confirm) runs even with card checkout on.
    balanceIntent: false,
    // The deposit form picked in the payment list, so the confirm bar does not
    // ask for it again.
    depositRail: '',
    // Set while a Stripe payment for this purchase is on its way: the paid
    // balance before it (NaN when not known). null when nothing is on its way.
    paidBase: null,
  };
  let resumedDeposit = null;
  let unlReturnTimers = [];
  let lastBalance = null;
  let lastSummary = null;
  let lastSummaryError = null;
  let summaryRetryInFlight = false;
  // Stays true once shown: a later summary can miss a node without an error.
  let withdrawShown = false;
  let openWithdraw = takeOpenWithdraw();
  let lastPlan = null;
  let lastPlanCatalog = null;
  let rateCard = null;
  let tierValue = null;
  const memberCatalogFor = (planData) => resolveMemberCatalog(lastPlanCatalog, planData);
  let lastUsage = null;
  let activeAddressIntent = null;
  let baseIntentLoading = false;
  let baseIntentError = '';
  let baseIntentAutoAttempts = 0;
  let activeDepositRail = DEPOSIT_RAIL_BASE;
  let railPicked = false;
  // Add balance: 'choose' a way to pay, 'pay' with it, or 'done'.
  let payStage = 'choose';
  let wantedDepositUsd = 0;
  // Set once a deposit address was opened: from then on, look for the payment.
  let depositOpened = false;
  // Goes up when another account signs in, so late address answers are dropped.
  let depositEpoch = 0;
  let balanceKey = loadKey();
  // Balance answers can arrive out of order: an older one never replaces a newer one.
  let balanceAsked = 0;
  let balancePainted = 0;
  const depositStepsSent = new Set();
  let promoPrechecked = false;
  const onPhone = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent || '');
  let tronIntent = null;
  let tronIntentLoading = false;
  let tronIntentError = '';
  let stripeMeta = getStripeCardMeta(null);
  let stripeSoonText = '';
  let stripeCheckoutBusy = false;
  let currentKeyLocked = false;
  let arState = { ready: false, data: null };
  let arBusy = false;
  let arLoaded = false;
  let arLoading = false;
  let arUnavailable = false;
  let stripeReturnTimer = null;
  let stripeFollowupTimer = null;
  let stripeSuccessPending = false;
  let stripeSuccessTimedOut = false;
  function clearStripePollTimers() {
    if (stripeReturnTimer) {
      clearTimeout(stripeReturnTimer);
      stripeReturnTimer = null;
    }
    if (stripeFollowupTimer) {
      clearTimeout(stripeFollowupTimer);
      stripeFollowupTimer = null;
    }
  }
  let pendingWithdrawAmount = '';
  let planInFlight = false;
  let pendingConfirmTierId = '';
  let pendingIdempotencyKey = '';
  let prefilledPlanShortfallKey = '';
  let planRequestGen = 0;
  const nextIdempotencyKey = () => (globalThis.crypto?.randomUUID
    ? crypto.randomUUID()
    : `plan_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);
  let requestedPlanId = (() => {
    try {
      const fromStorage = takePendingPlan();
      const fromUrl = parsePlanParam(window.location.search);
      const safeFromUrl = !isUnlimitedMode && fromUrl === UNLIMITED_PLAN.id ? '' : fromUrl;
      const deposit = takeUnlimitedDeposit();
      const asksForCard = unlParams.mode || unlParams.go || unlParams.payment || unlParams.checkout || unlParams.billing === 'annual';
      if (deposit && fromStorage === UNLIMITED_PLAN.id && (!safeFromUrl || safeFromUrl === fromStorage) && !asksForCard) {
        resumedDeposit = deposit;
        unlState.balanceIntent = true;
        unlState.depositRail = [DEPOSIT_RAIL_STRIPE, DEPOSIT_RAIL_BASE, DEPOSIT_RAIL_TRON].includes(deposit.rail) ? deposit.rail : '';
        if (deposit.paid) {
          unlState.paidBase = Number.isFinite(deposit.base) ? deposit.base : NaN;
          stripeSuccessTimedOut = true;
        }
      }
      return safeFromUrl || fromStorage;
    } catch {
      return '';
    }
  })();

  function rememberUnlimitedDeposit(rail) {
    const paid = unlState.paidBase !== null;
    saveUnlimitedDeposit({
      rail,
      account: lastBalance?.account_id || '',
      base: paid ? unlState.paidBase : parsePlanSummary(lastPlan).uncommittedUsd,
      paid,
    });
  }

  // The Stripe payment is on its way until the paid balance rises, even if it
  // rises by less than the price: then the bar asks for the rest.
  function settleUnlimitedDeposit(uncommittedUsd) {
    if (unlState.paidBase === null) return;
    if (!Number.isFinite(unlState.paidBase)) unlState.paidBase = uncommittedUsd;
    if (uncommittedUsd <= unlState.paidBase + 0.005) return;
    unlState.paidBase = null;
    stripeSuccessPending = false;
    stripeSuccessTimedOut = false;
    clearStripePollTimers();
  }

  function clearRequestedPlan() {
    clearUnlimitedDeposit();
    planRequestGen += 1;
    requestedPlanId = '';
    clearPendingPlan();
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('plan')) {
        url.searchParams.delete('plan');
        window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
      }
    } catch {}
  }

  function clearStaleStripePromoPreview() {
    if (activeDepositRail !== DEPOSIT_RAIL_STRIPE || !paygPromo.result) return;
    paygPromo.gen += 1;
    paygPromo.checking = false;
    paygPromo.result = null;
    paygPromo.error = '';
    stripeCheckoutKey = '';
    syncPaygPromoUi();
  }

  function applyDepositPrefill(usdAmount) {
    const prefill = resolvePlanDepositPrefill({ shortfallUsd: usdAmount, stripeMeta });
    if (!prefill.depositAmount || !amountInput) return prefill;
    amountInput.value = prefill.depositAmount;
    wantedDepositUsd = Number(prefill.depositAmount) || 0;
    paintDepositPanels();
    const depNum = Number(prefill.depositAmount);
    root.querySelectorAll('[data-preset]').forEach((c) => {
      c.classList.toggle('active', Number(c.dataset.preset) === depNum);
    });
    const stripeEl = root.querySelector('#stripe-amount');
    if (stripeEl && prefill.stripeAmount) {
      const changed = stripeEl.value !== prefill.stripeAmount;
      stripeEl.value = prefill.stripeAmount;
      const stripeNum = Number(prefill.stripeAmount);
      root.querySelectorAll('[data-stripe-preset]').forEach((c) => {
        c.classList.toggle('active', Number(c.dataset.stripePreset) === stripeNum);
      });
      if (changed) clearStaleStripePromoPreview();
    }
    if (stripeMeta?.enabled && prefill.stripeClampedToMin) {
      sayStripe(`Minimum card top-up is ${formatUsd(stripeMeta.minTopupUsd)}.`);
    }
    return prefill;
  }

  // Prefills Add balance with an amount and brings it into view.
  function showTopup(usdAmount) {
    applyDepositPrefill(usdAmount);
    showAddBalance();
    focusDepositField();
  }

  function parsePlanSummary(planData) {
    return parseLegacyPlanSummary(planData);
  }

  function computeShortfallUsd(tierPriceUsd, uncommittedUsd) {
    const diff = Number(tierPriceUsd) - Number(uncommittedUsd || 0);
    if (!Number.isFinite(diff) || diff <= 0) return 0;
    return Math.max(0.01, Math.ceil(diff * 100) / 100);
  }

  const sayDeposit = (msg, isErr = false) => {
    const target = el('deposit-status');
    if (!target) return;
    target.textContent = msg || '';
    target.classList.toggle('err', isErr);
  };
  const sayPayLoad = (msg, isErr = false) => {
    const target = el('pay-load-status');
    if (!target) return;
    target.textContent = msg || '';
    target.classList.toggle('err', isErr);
  };
  const railPanel = (rail) => root.querySelector(`[data-rail-panel="${rail}"]`);
  const sayDepositHint = (rail, msg, isErr = false) => {
    const target = railPanel(rail)?.querySelector('[data-dep-hint]');
    if (!target) return;
    target.textContent = msg || '';
    target.hidden = !msg;
    target.classList.toggle('err', isErr);
  };
  const sayTron = (msg, isErr = false) => sayDepositHint(DEPOSIT_RAIL_TRON, msg, isErr);
  const sayWithdraw = (msg, isErr = false) => {
    const target = el('withdraw-status');
    if (!target) return;
    target.textContent = msg || '';
    target.classList.toggle('err', isErr);
  };
  // Messages about the Unlimited card belong next to it.
  const sayUnlimited = (msg, isErr = false) => {
    const target = el('unlimited-status');
    if (!target) return;
    target.textContent = msg || '';
    target.classList.toggle('err', isErr);
  };

  const sayPass = (msg, isErr = false) => {
    const target = el('pass-status');
    if (!target) return;
    target.textContent = msg || '';
    target.classList.toggle('err', isErr);
  };

  function resolveTierObj(tierId, planData = lastPlan) {
    if (tierId === 'unlimited') {
      const u = parseUnlimitedPlanSummary(planData, lastPlanCatalog);
      return {
        ...UNLIMITED_PLAN,
        priceUsd: u.priceUsd,
        agents: u.agents,
        durationDays: u.durationDays,
        model: u.model,
        maxConcurrentSlots: u.maxConcurrentSlots,
      };
    }
    return WHOLESALE_TIERS.find((t) => t.id === tierId) || null;
  }

  function paintConfirmBar() {
    const bar = el('pass-confirm');
    const copy = el('pass-confirm-copy');
    const payActionsEl = el('pass-confirm-pay-actions');
    const submitBtn = el('pass-confirm-submit');
    const cancelBtn = el('pass-confirm-cancel');
    if (!bar || !copy || !submitBtn || !cancelBtn) return;

    const tierObj = resolveTierObj(pendingConfirmTierId);
    if (tierObj && tierObj.id !== 'unlimited' && isMemberTiersEnabled(memberCatalogFor(lastPlan))) {
      pendingConfirmTierId = '';
      pendingIdempotencyKey = '';
      bar.hidden = true;
      return;
    }
    const { uncommittedUsd } = parsePlanSummary(lastPlan);
    const shortfall = tierObj ? computeShortfallUsd(tierObj.priceUsd, uncommittedUsd) : 0;
    const mode = resolveConfirmBarMode({
      hasTier: Boolean(tierObj),
      shortfallUsd: shortfall,
      planInFlight,
    });

    if (!mode.visible) {
      bar.hidden = true;
      submitBtn.hidden = false;
      submitBtn.disabled = false;
      if (payActionsEl) {
        payActionsEl.hidden = true;
        payActionsEl.innerHTML = '';
      }
      return;
    }

    const railsLabel = describeAcceptedDepositRails(lastBalance);

    if (mode.showPayActions) {
      const railActions = resolvePlanShortfallRailActions({
        shortfallUsd: shortfall,
        balance: lastBalance,
        stripeMeta,
      });
      const notes = railActions.map((a) => a.note).filter(Boolean).join(' ');
      const forUnlimited = tierObj.id === 'unlimited';
      const settling = forUnlimited && unlState.paidBase !== null;
      const picked = forUnlimited ? railActions.find((a) => a.rail === unlState.depositRail) : null;
      if (settling) {
        // Paid already: never offer to pay again.
        copy.textContent = stripeSuccessPending
          ? `Payment received. Confirm ${UNLIMITED_PLAN.name} here once it reaches your balance.`
          : `Your payment is still on its way (${formatUsd(uncommittedUsd)} of ${formatUsd(tierObj.priceUsd)} on your balance). Refresh in a moment, then confirm ${UNLIMITED_PLAN.name} here.`;
      } else if (picked) {
        copy.textContent = `Add ${formatUsd(picked.amountUsd)} below. When it arrives, confirm ${UNLIMITED_PLAN.name} here.${picked.note ? ` ${picked.note}` : ''}`;
      } else if (railActions.length === 0) {
        copy.textContent = lastBalance
          ? `You need ${formatUsd(shortfall)} more to activate ${tierObj.name}, and no online payment rail is currently available on this account (${formatUsd(uncommittedUsd)} available of ${formatUsd(tierObj.priceUsd)} required).`
          : `You need ${formatUsd(shortfall)} more to activate ${tierObj.name} (${formatUsd(uncommittedUsd)} available of ${formatUsd(tierObj.priceUsd)} required), and payment rails could not be loaded yet.`;
      } else if (tierObj.id === 'unlimited') {
        const u = parseUnlimitedPlanSummary(lastPlan, lastPlanCatalog);
        const verb = u.active ? 'renew' : 'activate';
        copy.textContent = `You need ${formatUsd(shortfall)} more paid balance (${railsLabel}) to ${verb} ${UNLIMITED_PLAN.name} (${formatUsd(uncommittedUsd)} available of ${formatUsd(tierObj.priceUsd)} required). Pick a payment method to deposit first.${notes ? ` ${notes}` : ''}`;
      } else {
        copy.textContent = `You need ${formatUsd(shortfall)} more qualifying deposit (${railsLabel}) to activate ${tierObj.name} (${formatUsd(uncommittedUsd)} available of ${formatUsd(tierObj.priceUsd)} required). Previously committed balance stays spendable forever. Pick a payment method to fund this deposit.${notes ? ` ${notes}` : ''}`;
      }
      if (payActionsEl) {
        if (railActions.length > 0 || settling) {
          const refreshBtn = (settling || picked || stripeSuccessPending || stripeSuccessTimedOut)
            ? '<button type="button" class="btn ghost sm" data-pass-retry-balance>Refresh status</button>'
            : '';
          payActionsEl.innerHTML = (settling || picked ? [] : railActions)
            .map((action, idx) => `<button type="button" class="btn ${idx === 0 ? '' : 'ghost '}sm" data-pass-pay-rail="${esc(action.rail)}">${esc(action.label)}</button>`)
            .join('') + refreshBtn;
        } else {
          payActionsEl.innerHTML = `<button type="button" class="btn ${lastBalance ? 'ghost ' : ''}sm" data-pass-retry-balance>${lastBalance ? 'Refresh status' : 'Refresh payment options'}</button><button type="button" class="btn sm" data-pass-scroll-add-funds>Go to Add balance</button>`;
        }
        payActionsEl.hidden = false;
      }
      submitBtn.hidden = !mode.showConfirm;
      submitBtn.disabled = mode.confirmDisabled;
    } else {
      if (payActionsEl) {
        payActionsEl.hidden = true;
        payActionsEl.innerHTML = '';
      }
      submitBtn.hidden = !mode.showConfirm;
      if (tierObj.id === 'unlimited') {
        const u = parseUnlimitedPlanSummary(lastPlan, lastPlanCatalog);
        copy.textContent = `${formatUsd(tierObj.priceUsd)} will be charged from your uncommitted paid balance for ${tierObj.durationDays} days of Unlimited ${UNLIMITED_PLAN.modelName} (${tierObj.maxConcurrentSlots} concurrent slots). This subscription fee is consumed (not kept as universal credits) and does not auto-renew.`;
        submitBtn.textContent = u.active ? `Confirm Renew (${formatPlanPrice(tierObj.priceUsd)})` : `Confirm Unlimited (${formatPlanPrice(tierObj.priceUsd)})`;
      } else {
        copy.textContent = `Confirm ${tierObj.name} ($${tierObj.priceUsd} for 30 days) by committing ${formatUsd(tierObj.priceUsd)} of your available deposit (${formatUsd(uncommittedUsd)} ready). 100% of that deposit remains spendable as non-expiring universal credits across all models.`;
        submitBtn.textContent = `Confirm ${tierObj.shortName} ($${tierObj.priceUsd})`;
      }
      submitBtn.disabled = mode.confirmDisabled;
    }
    cancelBtn.disabled = planInFlight;
    bar.hidden = false;
  }

  function setPlanBusy(busy) {
    planInFlight = Boolean(busy);
    if (planInFlight) {
      root.querySelectorAll('[data-pass-subscribe], [data-pass-cancel], [data-pass-confirm-submit], [data-pass-confirm-cancel], [data-unl-checkout], [data-unl-wallet]')
        .forEach((btn) => { btn.disabled = true; });
    } else if (lastPlan) {
      paintPlan(lastPlan);
    } else {
      paintConfirmBar();
    }
  }

  function currentUnlimitedContext() {
    if (!lastPlan) return unlimitedBillingContext();
    return unlimitedBillingContext({
      sub: parseUnlimitedSubscription(lastPlan),
      legacy: parseUnlimitedPlanSummary(lastPlan, lastPlanCatalog),
    });
  }

  function showBillingTab(tab) {
    root.querySelectorAll('[data-billing-tab]').forEach((btn) => {
      btn.setAttribute('aria-selected', btn.dataset.billingTab === tab ? 'true' : 'false');
      btn.tabIndex = btn.dataset.billingTab === tab ? 0 : -1;
    });
    const addPanel = root.querySelector('[data-billing-panel="add"]');
    const unlPanel = root.querySelector('[data-billing-panel="unlimited"]');
    if (addPanel && unlPanel) {
      root.querySelectorAll('[data-billing-panel]').forEach((panel) => {
        panel.hidden = panel.dataset.billingPanel !== tab;
      });
    }
  }

  function handoffUnlimitedToBalance(rail = '') {
    savePendingPlan(UNLIMITED_PLAN.id);
    rememberUnlimitedDeposit(rail || unlState.depositRail || activeDepositRail);
    try {
      const url = new URL(window.location.href);
      ['plan', 'mode', 'billing', 'payment', 'go'].forEach((k) => url.searchParams.delete(k));
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {}
    navigate?.('balance');
  }

  function showAddBalance() {
    if (isUnlimitedMode) {
      if (pendingConfirmTierId === UNLIMITED_PLAN.id) {
        handoffUnlimitedToBalance();
        return;
      }
      navigate?.('balance');
      return;
    }
    showBillingTab('add');
    root.querySelector('#add-funds-title')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  }

  function paintPlanStat(tier = {}) {
    const ctx = currentUnlimitedContext();
    const line = billingPlanLine({
      sub: parseUnlimitedSubscription(lastPlan),
      legacy: parseUnlimitedPlanSummary(lastPlan, lastPlanCatalog),
      ...tier,
    });
    const nameEl = el('plan-name');
    const noteEl = el('plan-note');
    if (nameEl) nameEl.textContent = line.name;
    if (noteEl) noteEl.textContent = line.note;
    const tabBtn = root.querySelector('[data-billing-tab="unlimited"]');
    if (tabBtn) tabBtn.textContent = ctx.pinTop ? 'Your Unlimited plan' : BILLING_TAB_OFFER;
  }

  const isTyping = () => Boolean(document.activeElement?.matches?.('input:not([type="radio"]):not([type="checkbox"]), textarea') && root.contains(document.activeElement));

  // Nothing left to confirm: sold out, paused, or already bought elsewhere.
  function dropUnlimitedConfirm() {
    if (pendingConfirmTierId === UNLIMITED_PLAN.id) {
      pendingConfirmTierId = '';
      pendingIdempotencyKey = '';
    }
    unlState.depositRail = '';
    unlState.paidBase = null;
    paintConfirmBar();
  }

  // Paying from the balance is confirmed above the tabs: bring the buyer to it.
  function showUnlimitedConfirmBar() {
    const bar = el('pass-confirm');
    if (!bar || bar.hidden) return;
    bar.tabIndex = -1;
    // Never pull the cursor out of a field being typed in.
    if (!isTyping()) bar.focus?.({ preventScroll: true });
    bar.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
  }

  function paintUsdcHint() {
    const hint = el('usdc-hint');
    if (!hint) return;
    const heldVal = Number(lastBalance?.held ?? 0);
    const unlHint = currentUnlimitedContext().balanceHint;
    if (heldVal > 0) {
      hint.textContent = `${formatUsd(heldVal)} held in-flight · ${unlHint || 'Spent after credits.'}`;
    } else {
      hint.textContent = unlHint || 'Spent in order: credit, then paid balance.';
    }
  }

  function paintLiveTierValue(memberStatus) {
    const previous = tierValue;
    const unlimitedModel = currentUnlimitedContext().running
      ? parseUnlimitedPlanSummary(lastPlan, lastPlanCatalog).model
      : '';
    tierValue = liveTierValue(memberStatus, rateCard, previous, unlimitedModel);
    paintTierCardValues(root, {
      value: tierValue, previous, tiers: memberStatus.tiers, windowDays: memberStatus.windowDays, modelCount: memberStatus.models.length,
    });
  }

  function paintPlan(planData, forKey = loadKey()) {
    const panel = el('pass-panel');
    const includedStrip = el('pass-included-strip');
    if (!panel && !isUnlimitedMode) return;
    if (!planData || planData.unavailable) {
      if (panel) panel.hidden = true;
      if (includedStrip) includedStrip.hidden = true;
      // A painted card stays: a failed refresh must not look like the plan is gone.
      if (!lastPlan) {
        el('unlimited-wrap')?.replaceChildren();
        const errWrap = el('unlimited-wrap');
        if (errWrap) errWrap.innerHTML = '<div class="pass-unlimited-card"><p class="hint" style="margin:0 0 10px;">Could not load your plan.</p><button type="button" class="btn ghost sm" data-pass-retry-balance>Try again</button></div>';
      }
      return;
    }
    // The sidebar names the plan or offers it, so it follows every new answer
    // for the key in use.
    if (planData !== lastPlan && forKey === loadKey()) onPlanLoaded?.(planData);
    lastPlan = planData;
    if (panel) panel.hidden = false;
    if (includedStrip) includedStrip.hidden = false;
    const unlContext = currentUnlimitedContext();
    if (forKey === loadKey()) {
      const { active, slowLane, maxConcurrentSlots } = parseUnlimitedPlanSummary(planData, lastPlanCatalog);
      const subStreams = parseUnlimitedSubscription(planData).streams;
      busyPanel?.update({
        active,
        slowLane,
        key: forKey,
        streams: subStreams || maxConcurrentSlots || 0,
        balanceText: lastAvailableBalanceText,
      });
    }
    paintUsdcHint();

    const planSummary = parsePlanSummary(planData);
    const {
      activeTierId,
      isActive,
      formattedDate,
      autoRenew,
      uncommittedUsd,
    } = planSummary;
    const activeTier = WHOLESALE_TIERS.find((t) => t.id === activeTierId) || null;
    const memberStatus = parseMemberTierStatus(planData, memberCatalogFor(planData));

    paintPlanStat(memberStatus.enabled
      ? (memberStatus.tierObj ? { tierLabel: memberStatus.tierLabel, discountLabel: memberStatus.discountLabel } : {})
      : (isActive ? { tierLabel: activeTier?.name || activeTierId } : {}));

    const pointerSlot = el('unlimited-pointer-slot');
    if (pointerSlot) {
      pointerSlot.innerHTML = renderUnlimitedPointerCardHtml({ active: unlContext.pinTop });
    }

    if (isUnlimitedMode) {
      paintUnlimitedCard(planData);
      paintConfirmBar();
      return;
    }

    const legacySlot = el('member-legacy-slot');
    const progressSlot = el('member-progress-slot');
    const badge = el('pass-badge');
    const expiryEl = el('pass-expiry');
    const bonusEl = el('pass-bonus');
    const cancelBtn = el('pass-cancel');
    const grid = el('pass-grid');
    const railsLabel = describeAcceptedDepositRails(lastBalance);

    if (memberStatus.enabled) {
      if (memberStatus.tierObj) {
        badge.textContent = `${memberStatus.tierLabel} · ${memberStatus.discountLabel} off`;
        badge.className = 'badge pro';
      } else {
        badge.textContent = unlContext.noTierBadge || 'No tier yet';
        badge.className = 'badge';
      }

      expiryEl.textContent = `${memberStatus.tierObj ? '' : unlContext.noTierNote}Automatic member discounts from paid deposits in the last ${memberStatus.windowDays} days (${railsLabel}). 100% stays spendable as non-expiring universal credits.`;
      bonusEl.textContent = `· 30-day deposits: ${formatUsd(memberStatus.deposits30dUsd)}`;

      if (legacySlot) {
        legacySlot.innerHTML = renderLegacyPlanNoticeHtml(planSummary, esc);
      }
      if (progressSlot) {
        progressSlot.innerHTML = renderMemberTiersProgressHtml(memberStatus, esc);
      }
      if (includedStrip) {
        includedStrip.innerHTML = renderMemberTiersIncludedHtml(memberStatus, esc);
      }

      // Preserve POST /v1/plans/cancel for legacy pre-cutover subscribers with auto_renew enabled.
      cancelBtn.hidden = !(isActive && autoRenew);
      cancelBtn.disabled = planInFlight;

      const currentRank = memberStatus.tierObj
        ? memberStatus.tiers.findIndex((t) => t.id === memberStatus.tierObj.id)
        : -1;
      grid.innerHTML = memberStatus.tiers.map((tier, idx) => {
        const isCurrent = Boolean(memberStatus.tierObj && tier.id === memberStatus.tierObj.id);
        const reached = currentRank >= 0 && idx <= currentRank;
        const requested = !isCurrent && requestedPlanId === tier.id;
        const rawDepositUsd = computeMemberTierDepositUsd(tier, memberStatus.deposits30dCredits, {
          minReachedTopupUsd: stripeMeta?.enabled ? stripeMeta.minTopupUsd : STRIPE_DEFAULT_MIN_TOPUP_USD,
        });
        const depositUsd = Number.isFinite(Number(rawDepositUsd)) && Number(rawDepositUsd) > 0
          ? Number(rawDepositUsd)
          : STRIPE_DEFAULT_MIN_TOPUP_USD;
        const needsMore = tier.minDepositCredits > memberStatus.deposits30dCredits;
        const badgeLabel = isCurrent
          ? 'Active'
          : reached
            ? 'Reached'
            : tier.badge;
        const highlightBadge = isCurrent || (!reached && tier.recommended);
        const ctaLabel = needsMore
          ? `Deposit ${formatUsd(depositUsd, { minDecimals: Number.isInteger(depositUsd) ? 0 : 2, maxDecimals: 2 })}`
          : 'Add funds (restarts 30d)';
        const subText = needsMore
          ? `${formatUsd(depositUsd, { minDecimals: Number.isInteger(depositUsd) ? 0 : 2, maxDecimals: 2 })} more in ${memberStatus.windowDays}d unlocks ${tier.discountLabel} off`
          : `Unlocked · keeping ${memberStatus.windowDays}d total at $${tier.priceUsd}+ restarts lock`;
        return `
          <div class="pass-tier-card ${isCurrent ? 'is-active' : ''} ${reached && !isCurrent ? 'is-included' : ''} ${requested ? 'is-requested' : ''}">
            <div class="pass-tier-head">
              <strong>${esc(tier.shortName)}</strong>
              <span class="badge ${highlightBadge ? 'pro' : ''}">${esc(badgeLabel)}</span>
            </div>
            ${renderTierCardValueHtml(tier, { windowDays: memberStatus.windowDays, modelCount: memberStatus.models.length })}
            <div class="pass-tier-rate">${esc(subText)}</div>
            <div class="pass-tier-desc">$${esc(tier.priceUsd)} kept forever as universal credits</div>
            <button type="button" class="btn ${reached ? 'ghost' : ''} sm" data-member-deposit-usd="${esc(depositUsd.toFixed(2))}" data-member-deposit-tier="${esc(tier.id)}">${esc(ctaLabel)}</button>
          </div>`;
      }).join('');
      paintLiveTierValue(memberStatus);

      paintUnlimitedCard(planData);
      paintConfirmBar();
      return;
    }

    if (legacySlot) legacySlot.innerHTML = '';
    if (progressSlot) progressSlot.innerHTML = '';
    tierValue = null;
    el('tier-value-slot').innerHTML = '';
    el('tier-value-note-slot').innerHTML = '';
    if (includedStrip) {
      includedStrip.innerHTML = `<div class="pass-included-head">
        <strong>Included in every Member Tier</strong>
        <span>100% kept as non-expiring credits · USD per 1M in/out (Claude, GPT, Gemini, and -tee use published PAYG rates)</span>
      </div>
      <div class="pass-included-grid">
        ${renderPlanIncludedRowsHtml()}
      </div>`;
    }

    if (isActive && activeTier) {
      badge.textContent = `${activeTier.name} · Active`;
      badge.className = 'badge pro';
    } else if (isActive) {
      badge.textContent = `${activeTierId} · Active`;
      badge.className = 'badge pro';
    } else {
      badge.textContent = unlContext.noTierBadge || 'No active plan';
      badge.className = 'badge';
    }

    if (isActive && formattedDate) {
      expiryEl.textContent = `Active 30-day plan through ${formattedDate} (manual renewal, no auto-charge). Each deposited ${railsLabel} dollar can be committed to one 30-day plan; previously committed balance stays spendable forever.`;
    } else if (isActive) {
      expiryEl.textContent = `Active 30-day plan (manual renewal, no auto-charge). Each deposited ${railsLabel} dollar can be committed to one 30-day plan; previously committed balance stays spendable forever.`;
    } else {
      expiryEl.textContent = `${unlContext.noTierNote}30-day plan (manual renewal, no auto-charge). Each deposited ${railsLabel} dollar can be committed to one 30-day plan ($9/$19/$49/$149) and 100% remains spendable forever as universal credits.`;
    }

    bonusEl.textContent = `· Available new deposit for a plan: ${formatUsd(uncommittedUsd)}`;

    cancelBtn.hidden = !(isActive && autoRenew);
    cancelBtn.disabled = planInFlight;

    const activePrice = activeTier?.priceUsd || 0;
    grid.innerHTML = WHOLESALE_TIERS.map((tier) => {
      const current = isActive && tier.id === activeTierId;
      const lowerTier = isActive && activeTier && tier.priceUsd < activePrice;
      const requested = !current && !lowerTier && requestedPlanId === tier.id;
      const disabled = planInFlight || current || lowerTier;
      const badgeLabel = current
        ? 'Active'
        : lowerTier
          ? 'Included'
          : (tier.badge || String(tier.rateTierLabel || '').replace('Wholesale ', ''));
      const highlightBadge = current || (!lowerTier && tier.badge === 'Most Popular');
      const ctaLabel = current
        ? 'Active'
        : lowerTier
          ? 'Included in active plan'
          : isActive && tier.priceUsd > activePrice
            ? `Upgrade ($${tier.priceUsd} / 30d)`
            : `Activate ($${tier.priceUsd} / 30d)`;
      const flashSummary = formatFlashTierSummary(tier.rateTier);
      return `
        <div class="pass-tier-card ${current ? 'is-active' : ''} ${lowerTier ? 'is-included' : ''} ${requested ? 'is-requested' : ''}">
          <div class="pass-tier-head">
            <strong>${esc(tier.shortName)}</strong>
            <span class="badge ${highlightBadge ? 'pro' : ''}">${esc(badgeLabel)}</span>
          </div>
          <div class="pass-tier-price">$${tier.priceUsd}<span style="font-size:11px;color:var(--color-ink-3);font-weight:400;"> / 30d</span></div>
          <div class="pass-tier-tokens">${esc(formatTierTokensLine(tier))}</div>
          <div class="pass-tier-rate">${esc(flashSummary)}</div>
          <div class="pass-tier-desc">$${tier.creditsUsd} non-expiring universal credits · ${esc(tier.rateTierLabel)}</div>
          <button type="button" class="btn ${current || lowerTier ? 'ghost' : ''} sm" data-pass-subscribe="${esc(tier.id)}" ${disabled ? 'disabled' : ''}>${esc(ctaLabel)}</button>
        </div>`;
    }).join('');

    paintUnlimitedCard(planData);
    paintConfirmBar();
  }

  function shownUnlimitedKind(sub = parseUnlimitedSubscription(lastPlan)) {
    const asked = resolveUnlimitedCheckoutIntent(unlParams, unlFeatures, sub).kind;
    return unlState.kind || (asked === 'crypto' || asked === 'legacy' ? 'monthly' : asked);
  }

  // What the payment list needs to know about this account.
  function payMethodState(planData) {
    const u = parseUnlimitedPlanSummary(planData, lastPlanCatalog);
    return {
      walletEnabled: u.walletEnabled,
      baseEnabled: isBaseRailEnabled(lastBalance),
      tronEnabled: isTronRailEnabled(lastBalance),
      stripeTopup: Boolean(stripeMeta.enabled) && !currentKeyLocked,
      balanceUsd: parsePlanSummary(planData).uncommittedUsd,
      cardsDisabled: Boolean(stripeMeta.accountDisabled),
      phone: onPhone,
    };
  }

  // Says at the top of the page why a $1 button did not open Stripe.
  function paintTrialUsedNotice(planData) {
    const slot = el('trial-used-slot');
    if (!slot) return false;
    const sub = parseUnlimitedSubscription(planData);
    const u = parseUnlimitedPlanSummary(planData, lastPlanCatalog);
    const html = unlimitedTrialUsedNoticeHtml({
      params: unlParams,
      features: unlFeatures,
      sub,
      mode: unlimitedCardMode({ features: unlFeatures, sub, legacyActive: u.active }),
      trialSold: u.trialSold,
      blocked: Boolean(unlimitedCheckoutUnavailableReason(u, { cardsDisabled: stripeMeta.accountDisabled })),
    });
    // Repaints are frequent; an unchanged status must not be announced again.
    if (slot.dataset.html !== html) {
      slot.dataset.html = html;
      slot.innerHTML = html;
    }
    return Boolean(html);
  }

  // Card-subscription view. Returns false to fall back to the 30d card: flag
  // off, or a 30d balance plan is active.
  function paintUnlimitedSubscriptionCard(planData, wrap) {
    if (!unlFeatures.cardSubscriptionEnabled) return false;
    const trialUsedShown = paintTrialUsedNotice(planData);
    const sub = parseUnlimitedSubscription(planData);
    const u = parseUnlimitedPlanSummary(planData, lastPlanCatalog);
    const mode = unlimitedCardMode({
      features: unlFeatures, sub, legacyActive: u.active,
    });
    if (mode === 'legacy') return false;
    if (mode === 'subscription') {
      if (unlState.pendingSeats === null || unlState.seatsSeed !== sub.seats) {
        unlState.pendingSeats = sub.seats;
        unlState.seatsSeed = sub.seats;
      }
      const laneDetailsOpen = Boolean(wrap.querySelector('.unl-lane-details')?.open);
      const savedBusy = busyPanel?.state?.status === 'ready' ? busyPanel.state.saved : null;
      wrap.innerHTML = renderUnlimitedSubscriptionHtml({
        sub,
        pendingSeats: unlState.pendingSeats,
        busy: unlState.busy,
        highlightCancel: unlState.highlightCancel,
        features: unlFeatures,
        busyBehavior: savedBusy,
      });
      if (laneDetailsOpen) {
        const d = wrap.querySelector('.unl-lane-details');
        if (d) d.open = true;
      }
      const savingsSlot = el('unlimited-savings');
      if (savingsSlot) savingsSlot.innerHTML = renderUnlimitedSavingsHtml(sub);
      // Never focus Cancel: a stray Enter or Space must not cancel renewal.
      if (unlState.highlightCancel) scrollUnlimitedIntoView('');
      return true;
    }
    const savingsSlot = el('unlimited-savings');
    if (savingsSlot) savingsSlot.innerHTML = '';
    const intent = resolveUnlimitedCheckoutIntent(unlParams, unlFeatures, sub);
    const kind = shownUnlimitedKind(sub);
    const unavailableReason = unlimitedCheckoutUnavailableReason(u, { cardsDisabled: stripeMeta.accountDisabled });
    const specsOpen = Boolean(wrap.querySelector('.unl-specs')?.open);
    wrap.innerHTML = renderUnlimitedOfferHtml({
      kind,
      method: unlState.method,
      ...payMethodState(planData),
      saleClosed: Boolean(unlimitedCheckoutUnavailableReason(u)),
      seats: unlState.seats,
      note: unlState.kind || trialUsedShown ? '' : intent.note,
      features: unlFeatures,
      trialEligible: sub.trialEligible,
      trialCardRefused: sub.trialCardRefused,
      busy: unlState.busy || planInFlight,
      highlighted: requestedPlanId === 'unlimited' || unlParams.plan === 'unlimited',
      unavailableReason,
      // A keyless or instant-signup key gets "Sign in to subscribe" instead
      // of checkout; the gateway refuses it as well.
      signInRequired: unlimitedOfferNeedsSignIn(lastBalance),
      inAppBrowser,
      promo: unlPromo,
      referred,
    });
    if (specsOpen) wrap.querySelector('.unl-specs').open = true;
    // The notice is at the top of the page, so do not scroll past it.
    if (!trialUsedShown && !unlState.balanceIntent && (requestedPlanId === 'unlimited' || unlParams.plan === 'unlimited')) scrollUnlimitedIntoView('.unl-offer-actions .btn');
    if (!promoPrechecked && unlPromo.code && unlParams.go !== 'checkout' && kind !== 'trial' && !unlimitedOfferNeedsSignIn(lastBalance)) {
      promoPrechecked = true;
      if (!unlPromo.result && !unlPromo.checking) {
        validateUnlPromo({ code: unlPromo.code, mode: kind === 'annual' ? 'annual' : 'monthly', seats: unlState.seats });
        return true;
      }
    }
    maybeAutoStartUnlimitedCheckout(wrap, {
      planData, sub, intentKind: intent.kind, catalogKnown: u.hasCatalog, blocked: Boolean(unavailableReason),
    });
    return true;
  }

  // ?go=checkout (from the /unlimited/ buttons): open Stripe Checkout for the
  // plan the buyer clicked, once, without another click. Only when the offer
  // is exactly what they asked for: a used trial or any blocker leaves the
  // offer card on screen so nothing unexpected is started.
  function maybeAutoStartUnlimitedCheckout(wrap, { planData, sub, intentKind, catalogKnown, blocked }) {
    if (unlState.autoCheckoutTried) return;
    const decision = unlimitedAutoCheckoutDecision({
      params: unlParams, planData, sub, intentKind, catalogKnown, blocked, chosenKind: unlState.kind,
    });
    if (decision === 'none' || decision === 'wait') return;
    unlState.autoCheckoutTried = true;
    // Drop go=checkout from the address bar so Back from Stripe lands on the
    // offer card instead of opening checkout again.
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('go');
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    } catch { /* address bar update is best effort */ }
    if (decision === 'skip') { removeAutoCheckoutOverlay(); return; }
    // When a promo code is present on go=checkout (URL or sessionStorage), never
    // charge a $1 trial or auto-redirect before the buyer reviews the server-verified price.
    const promoToCheck = unlParams.promo || unlPromo.code;
    if (promoToCheck) {
      const targetMode = decision === 'annual' ? 'annual' : 'monthly';
      unlState.kind = targetMode;
      unlPromo.open = true;
      removeAutoCheckoutOverlay();
      validateUnlPromo({ code: promoToCheck, mode: targetMode, seats: unlState.seats });
      return;
    }
    const btn = wrap.querySelector(`[data-unl-checkout="${decision}"]`);
    if (!btn || btn.disabled) { removeAutoCheckoutOverlay(); return; }
    btn.click();
  }


  function scrollUnlimitedIntoView(focusSelector) {
    if (unlState.scrolled || (autoCheckoutOverlay && autoCheckoutOverlay.isConnected)) return;
    unlState.scrolled = true;
    const wrap = el('unlimited-wrap');
    wrap?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    if (focusSelector) wrap?.querySelector(focusSelector)?.focus?.({ preventScroll: true });
  }

  function paintUnlimitedCard(planData) {
    const wrap = el('unlimited-wrap');
    if (!wrap) return;
    if (paintUnlimitedSubscriptionCard(planData, wrap)) return;
    const u = parseUnlimitedPlanSummary(planData, lastPlanCatalog);
    const requested = requestedPlanId === 'unlimited';
    const { badgeText, badgeClass, ctaLabel, ctaDisabled } = resolveUnlimitedCardView(u, { planInFlight });
    const stateBadge = `<span class="badge ${badgeClass}">${esc(badgeText)}</span>`;

    const dailyCapUnits = u.fairUseDailyLimitExplicit ? u.fairUseDailyLimit : (UNLIMITED_PLAN.fairUseUnitsPerDay || 0);
    const specsGridHtml = renderUnlimitedSpecsGridHtml({
      model: u.model,
      maxConcurrentSlots: u.maxConcurrentSlots,
      durationDays: u.durationDays,
      priceUsd: u.priceUsd / u.agents, // shown per seat
      fairUseLimit: u.fairUseLimit,
      dailyCapUnits,
    });
    const usageHtml = u.active ? `
      <div class="unlimited-status-grid">
        <div><span>Paid through</span><strong>${esc(u.paidThroughDate || u.periodEndDate || 'Active')}</strong></div>
        <div><span>Concurrent slots</span><strong>${esc(u.maxConcurrentSlots)} coding agents</strong></div>
        <div><span>Tokens &amp; requests</span><strong>${esc(formatTokenCount(u.totalTokens))}${u.cacheHitPct > 0 ? ` (${esc(u.cacheHitPct)}% cached)` : (u.cachedPromptTokens > 0 ? ' (<1% cached)' : '')} · ${esc(u.requests.toLocaleString())} req</strong></div>
        ${u.fairUseLimit > 0 ? `<div><span>${esc(u.durationDays)}d allowance</span><strong>${esc(u.fairUsePct)}% used (${esc(formatTokenCount(u.fairUseUnits))} / ${esc(formatTokenCount(u.fairUseLimit))} eq.)</strong></div>` : ''}
        ${u.fairUseDailyLimit > 0 ? `<div><span>Rolling 24h full speed</span><strong>${esc(u.fairUseDailyPct)}% used (${esc(formatTokenCount(u.fairUseUnits24h))} / ${esc(formatTokenCount(u.fairUseDailyLimit))} eq.)</strong></div>` : ''}
      </div>
      ${u.slowLane && !u.fairUseExceeded
        ? `<p class="hint" style="margin:8px 0 0;color:var(--color-warning);">Unlimited (paced speed): 24h full-speed allowance used. Requests keep running at $0 extra${u.slowLaneUnitsPerHour > 0 ? ` (${esc(formatTokenCount(u.slowLaneUnitsPerHour))} eq. units/hr)` : ''}; paced requests may wait or return HTTP 429 with Retry-After. Full speed returns as usage drops out of the rolling 24h window.</p>`
        : (u.fairUseExceeded || u.fairUseDailyExceeded)
        ? (u.fairUseDailyExceeded && (u.fairUseLimit === 0 || u.fairUseUnits < u.fairUseLimit)
            ? '<p class="hint" style="margin:8px 0 0;color:var(--color-warning);">24h full-speed allowance used. Requests continue at standard PAYG rates until usage drops out of the rolling 24h window.</p>'
            : '<p class="hint" style="margin:8px 0 0;color:var(--color-warning);">Fair-use allowance reached for this period. Covered requests continue at standard PAYG rates until your next period.</p>')
        : `<p class="hint" style="margin:8px 0 0;">Send <code>X-Wait-For-Slot: false</code> to fail fast with HTTP 429 when all slots are busy.${u.renewalLocked ? '' : ' Normal renewal opens 7 days before expiry.'}</p>`}
      ${u.renewalLocked ? '<p class="hint" style="margin:8px 0 0;">Malibu does not renew this plan. It works until the date above, and you will not be charged for it again. After that you can still use pay as you go.</p>' : ''}
      ${specsGridHtml}`
      : specsGridHtml;

    const signIn = unlimitedOfferNeedsSignIn(lastBalance);
    const payState = payMethodState(planData);
    const methods = ctaDisabled ? [] : unlimitedPayMethods({
      ...payState, walletEnabled: payState.walletEnabled && !signIn, withCard: false, cryptoEnabled: true, balanceSeats: u.agents,
    });
    const method = pickPayMethod(methods, unlState.method);
    const payHtml = methods.length ? `
        ${unlimitedPayListHtml(methods, method, { disabled: unlState.busy })}
        <div class="unl-offer-actions">
          ${unlimitedOncePayButtonHtml({ method, seats: u.agents, balanceSeats: u.agents, disabled: unlState.busy || planInFlight })}
          <span class="unl-offer-secure">${esc(UNLIMITED_ONCE_TERMS)}</span>
        </div>` : '';

    wrap.innerHTML = `
      <div class="pass-unlimited-card ${u.active ? 'is-active' : ''} ${requested && !u.active ? 'is-requested' : ''}" data-unlimited-card>
        <div class="pass-unlimited-top">
          <div>
            <div class="pass-unlimited-kicker">Flat-rate subscription fee · Consumed (not credits)</div>
            <div class="pass-unlimited-title-row">
              <strong>${esc(UNLIMITED_PLAN.name)}</strong>
              ${stateBadge}
            </div>
            <p class="pass-unlimited-sub"><strong>No monthly token cap</strong> on <strong>${esc(unlimitedModelName(u.model))}</strong> across <strong>${esc(u.maxConcurrentSlots)} concurrent slots</strong>: a slower lane on very heavy days, never an overage bill. <a href="/plans/#unlimited" class="pass-unlimited-link">Full specs ↗</a></p>
          </div>
          <div class="pass-unlimited-action">
            <div class="pass-unlimited-price">${esc(formatPlanPrice(u.priceUsd))}<span> / ${esc(u.durationDays)}d</span></div>
            ${ctaDisabled ? `<button type="button" class="btn ghost sm" data-pass-subscribe="${esc(UNLIMITED_PLAN.id)}" disabled>${esc(ctaLabel)}</button>` : ''}
          </div>
        </div>
        ${payHtml}
        ${usageHtml}
      </div>`;
    const savingsSlot = el('unlimited-savings');
    if (savingsSlot) {
      savingsSlot.innerHTML = u.active
        ? renderUnlimitedSavingsHtml({
          active: u.active,
          unpaid: false,
          trialActive: false,
          interval: 'month',
          seats: u.agents,
          priceUsd: u.priceUsd,
          requests: u.requests,
          promptTokens: u.promptTokens,
          cachedPromptTokens: u.cachedPromptTokens,
          completionTokens: u.completionTokens,
          periodStartIso: u.periodStartUtc,
        })
        : '';
    }
  }

  function paintBalance(b) {
    const addedUsd = depositAddedUsd(lastBalance, b);
    lastBalance = b;
    const creditVal = Number(b.credit_balance ?? 0);
    const usdcVal = Number(b.usdc_available ?? b.available ?? 0);
    lastAvailableBalanceText = formatUsd(usdcVal + creditVal);

    const creditEl = el('credit-val');
    const usdcEl = el('usdc-val');
    if (creditEl) creditEl.textContent = formatUsd(creditVal);
    if (usdcEl) usdcEl.textContent = formatUsd(usdcVal);
    if (creditVal > 0) {
      const allowanceHint = el('allowance-hint');
      if (allowanceHint) {
        allowanceHint.textContent = STUDIO_BONUS_CLARITY_NOTE;
      }
    }
    if (busyPanel && lastPlan) {
      const { active, slowLane, maxConcurrentSlots } = parseUnlimitedPlanSummary(lastPlan, lastPlanCatalog);
      const subStreams = parseUnlimitedSubscription(lastPlan).streams;
      busyPanel.update({
        active,
        slowLane,
        key: loadKey(),
        streams: subStreams || maxConcurrentSlots || 0,
        balanceText: lastAvailableBalanceText,
      });
    }
    const retryBtn = el('retry-balance');
    if (retryBtn) retryBtn.hidden = true;
    if (el('pay-load')) el('pay-load').hidden = true;

    paintUsdcHint();

    paintDepositPanels();
    if (!isUnlimitedMode && shouldAutoFetchBaseHDIntent({
      acked: payStage === 'pay' && activeDepositRail === DEPOSIT_RAIL_BASE,
      balance: b,
      intent: activeAddressIntent,
      loading: baseIntentLoading,
      autoAttempts: baseIntentAutoAttempts,
    })) {
      baseIntentAutoAttempts += 1;
      ensureBaseAddressIntent();
    }

    const tronEnabled = isTronRailEnabled(b);
    const cardsWereDisabled = stripeMeta.accountDisabled;
    stripeMeta = getStripeCardMeta(b);
    if (stripeMeta.accountDisabled !== cardsWereDisabled) {
      arLoaded = false; // reload: the badge and notice depend on the block
    }
    // The same answer carries the sign-in state and the deposit networks.
    repaintUnlimited();
    if (isUnlimitedMode) {
      paintConfirmBar();
      return;
    }
    if (!railPicked && unlState.depositRail) selectDepositRail(unlState.depositRail);
    // Cards are the default for promo codes and top-up amounts, except for a
    // ?topup= link (its amount may be outside the card limits) and for keys
    // that cannot use cards. The buyer still picks how to pay.
    else if (!railPicked && stripeMeta.enabled && !urlTopup && !currentKeyLocked) {
      selectDepositRail(DEPOSIT_RAIL_STRIPE, { open: false });
    }
    const tronTab = root.querySelector('[data-rail-tab="tron_trc20"]');
    if (tronTab) tronTab.hidden = !tronEnabled;
    const railNote = (rail, text) => {
      const note = root.querySelector(`[data-rail-note="${rail}"]`);
      if (note) note.textContent = text;
    };
    railNote(DEPOSIT_RAIL_STRIPE, stripeMeta.accountDisabled ? 'Not available for this account' : 'Stripe shows what works in your region');
    railNote(DEPOSIT_RAIL_BASE, depositRailNote(DEPOSIT_RAIL_BASE, depositMinUsd(DEPOSIT_RAIL_BASE)));
    railNote(DEPOSIT_RAIL_TRON, depositRailNote(DEPOSIT_RAIL_TRON, depositMinUsd(DEPOSIT_RAIL_TRON)));
    const switchTronBtn = el('switch-tron-btn');
    if (switchTronBtn) switchTronBtn.hidden = !tronEnabled;
    const stripeSoonPill = el('stripe-soon-pill');
    if (stripeSoonPill) stripeSoonPill.hidden = stripeMeta.enabled || stripeMeta.accountDisabled;

    if (!tronEnabled && activeDepositRail === DEPOSIT_RAIL_TRON) {
      payStage = 'choose';
      selectDepositRail(DEPOSIT_RAIL_BASE, { open: false });
    }
    if (addedUsd > 0) showDepositAdded(addedUsd, usdcVal);
    paintPayStage();
    paintStripeCardState();
    showAutoRechargePanel();
    if ((stripeMeta.enabled || stripeMeta.accountDisabled) && stripeMeta.autoRechargeSupported && !arUnavailable) {
      if (!arLoaded && !arLoading) {
        loadAutoRecharge();
      } else {
        syncAutoRechargeControls();
      }
    }
    paintConfirmBar();
  }

  function sayStripe(msg, isErr = false) {
    const target = el('stripe-status');
    if (!target) return;
    target.textContent = msg || '';
    target.classList.toggle('err', Boolean(isErr));
  }

  function paintStripeCardState() {
    if (isUnlimitedMode) return;
    const comingSoon = el('stripe-coming-soon');
    const liveWrap = el('stripe-live');
    if (!comingSoon || !liveWrap) return;
    comingSoon.hidden = stripeMeta.enabled;
    liveWrap.hidden = !stripeMeta.enabled;
    const soonCopy = el('stripe-soon-copy');
    if (!stripeSoonText) stripeSoonText = soonCopy.textContent;
    el('stripe-soon-badge').textContent = stripeMeta.accountDisabled ? 'Not available' : 'Coming soon';
    soonCopy.textContent = stripeMeta.accountDisabled ? cardPaymentsDisabledCopy(stripeMeta) : stripeSoonText;
    if (!stripeMeta.enabled) return;

    const stripeAmountInput = root.querySelector('#stripe-amount');
    if (stripeAmountInput) {
      stripeAmountInput.min = String(stripeMeta.minTopupUsd);
      stripeAmountInput.max = String(stripeMeta.maxTopupUsd);
      const cur = Number(stripeAmountInput.value);
      if (!Number.isFinite(cur) || cur < stripeMeta.minTopupUsd || cur > stripeMeta.maxTopupUsd) {
        const defaultAmt = Math.min(stripeMeta.maxTopupUsd, Math.max(stripeMeta.minTopupUsd, 25));
        stripeAmountInput.value = String(defaultAmt);
      }
    }

    const presetsEl = el('stripe-presets');
    if (presetsEl) {
      const activeAmt = Number(stripeAmountInput?.value || 0);
      const presets = getStripePresetAmounts(stripeMeta);
      presetsEl.innerHTML = presets
        .map((amt) => `<button type="button" class="preset-chip ${amt === activeAmt ? 'active' : ''}" data-stripe-preset="${amt}">$${amt}</button>`)
        .join('');
    }

    const boundsHint = el('stripe-bounds-hint');
    if (boundsHint) {
      boundsHint.textContent = `Min ${formatUsd(stripeMeta.minTopupUsd)} · Max ${formatUsd(stripeMeta.maxTopupUsd)} · 100% credit-net ($1.00 = 1,000,000 credits).`;
    }

    const frozen = stripeMeta.disputeFrozen || stripeMeta.clawbackOwedUsd > 0;
    const frozenBanner = el('stripe-frozen-banner');
    if (frozenBanner) {
      frozenBanner.hidden = !frozen;
      if (frozen) {
        const clawbackText = stripeMeta.clawbackOwedUsd > 0
          ? ` Outstanding clawback balance: ${formatUsd(stripeMeta.clawbackOwedUsd)}.`
          : '';
        el('stripe-frozen-copy').textContent = `Card top-ups are suspended while a payment dispute is open.${clawbackText}`;
      }
    }

    const lockedHint = el('stripe-locked-hint');
    if (lockedHint) lockedHint.hidden = !currentKeyLocked;

    const btn = el('stripe-checkout-btn');
    if (btn) {
      btn.disabled = stripeCheckoutBusy || frozen || currentKeyLocked;
    }
    const arRechargeInput = root.querySelector('#ar-recharge');
    if (arRechargeInput) {
      arRechargeInput.min = String(stripeMeta.minTopupUsd);
      arRechargeInput.max = String(stripeMeta.maxTopupUsd);
    }
    const arCapInput = root.querySelector('#ar-monthly-cap');
    if (arCapInput) {
      arCapInput.min = String(stripeMeta.minTopupUsd);
    }
  }

  const depositMinUsd = (rail) => (rail === DEPOSIT_RAIL_TRON
    ? getTronDepositMeta(lastBalance, tronIntent)
    : getBaseHDMeta(lastBalance, activeAddressIntent)).minDepositUsd;

  function depositStep(step, rail = activeDepositRail) {
    const key = `${step}:${rail}`;
    if (depositStepsSent.has(key)) return;
    depositStepsSent.add(key);
    trackDepositStep(step, rail);
  }

  function paintDepositPanel(rail, { address = '', label = '', loading = false, error = '', exactUsdc = '' }) {
    const panel = railPanel(rail);
    if (!panel) return;
    const part = (name) => panel.querySelector(`[data-dep-${name}]`);
    part('amount').textContent = depositAmountLine(rail, { minUsd: depositMinUsd(rail), wantedUsd: wantedDepositUsd, exactUsdc });
    part('amount').hidden = !address;
    const addrEl = part('address');
    if (!address || addrEl.dataset.shown !== address) {
      addrEl.dataset.shown = address;
      addrEl.textContent = address || (error ? 'Your address did not load' : 'Loading your address…');
      part('qr').innerHTML = address ? renderQRSvg(address, { size: 176, label: `${label} ${address}` }) : '';
    }
    const copyBtn = part('copy');
    if (!address) copyBtn.textContent = error ? 'Try again' : 'Copy address';
    else if (copyBtn.textContent !== 'Copied') copyBtn.textContent = 'Copy address';
    copyBtn.disabled = !address && (loading || !error);
    for (const name of ['qr-wrap', 'warning', 'status']) part(name).hidden = !address;
    if (!address && error) sayDepositHint(rail, error, true);
    else if (part('hint').classList.contains('err')) sayDepositHint(rail, '');
    const view = depositStatusView(rail, lastBalance);
    part('status').classList.toggle('found', view.found);
    // Unchanged text is left alone, so screen readers do not repeat it.
    for (const [name, text] of [['status-title', view.title], ['status-text', view.text]]) {
      if (part(name).textContent !== text) part(name).textContent = text;
    }
    if (payStage !== 'pay' || activeDepositRail !== rail) return;
    if (address) depositStep('address_shown', rail);
    else if (error) depositStep('address_failed', rail);
    if (view.found) depositStep('found', rail);
  }

  function paintDepositPanels() {
    if (isUnlimitedMode) return;
    paintBaseDepositAddressBox();
    paintDepositPanel(DEPOSIT_RAIL_TRON, {
      address: tronIntent?.deposit_address || tronIntent?.pay_to || '',
      label: 'Tron TRC-20 USDT deposit address',
      loading: tronIntentLoading,
      error: tronIntentError,
    });
  }

  function paintBaseDepositAddressBox(balance = lastBalance, intent = activeAddressIntent) {
    if (isUnlimitedMode) return;
    const view = resolveBaseDepositAddressDisplay(balance, intent);
    // A shared address is no use, and not shown, without its exact amount.
    const exactUsdc = view.dedicated ? '' : String(intent?.unique_usdc || '');
    paintDepositPanel(DEPOSIT_RAIL_BASE, {
      address: view.ready && (view.dedicated || exactUsdc) ? view.address : '',
      label: 'Base USDC deposit address',
      loading: baseIntentLoading,
      error: baseIntentError,
      exactUsdc,
    });
  }

  // Shows the step the buyer is on, and nothing else.
  function paintPayStage() {
    if (isUnlimitedMode) return;
    const paying = payStage === 'pay';
    const coin = DEPOSIT_COINS[activeDepositRail];
    el('rail-tabs').hidden = payStage !== 'choose' || !lastBalance;
    el('pay-head').hidden = !paying;
    el('pay-head-icon').innerHTML = coin ? PAY_ICONS[activeDepositRail] : PAY_ICONS.card;
    el('pay-head-title').textContent = coin ? `${coin.coin} on ${coin.net}` : 'Card, Alipay or WeChat Pay';
    el('pay-promos').hidden = !paying;
    el('dep-done').hidden = payStage !== 'done';
    root.querySelectorAll('[data-rail-panel]').forEach((panel) => {
      panel.hidden = !paying || panel.dataset.railPanel !== activeDepositRail;
    });
  }

  function showDepositAdded(addedUsd, balanceUsd) {
    if (isUnlimitedMode || !depositOpened) return;
    const title = `${formatUsd(addedUsd)} added`;
    // Elsewhere on the page, or with this payment still confirming, only say so.
    if (payStage === 'choose' || !DEPOSIT_COINS[activeDepositRail]
      || (payStage === 'pay' && depositStatusView(activeDepositRail, lastBalance).found)) {
      toast?.(title);
      return;
    }
    const hadFocus = [el('pay-head'), railPanel(activeDepositRail)].some((part) => part.contains(document.activeElement));
    depositStep('added');
    payStage = 'done';
    wantedDepositUsd = 0;
    clearDepositNotes();
    el('dep-done-title').textContent = title;
    const forPlan = Boolean(unlState.depositRail) && pendingConfirmTierId === UNLIMITED_PLAN.id;
    el('dep-done-text').textContent = `Your balance is now ${formatUsd(balanceUsd)}.${forPlan ? ' Your Unlimited order is at the top of this page.' : ''}`;
    el('dep-start').hidden = forPlan;
    paintPayStage();
    toast?.(title);
    if (hadFocus) el('dep-done-title').focus({ preventScroll: true });
  }

  // Closes the boxes under the address and clears what they said.
  function clearDepositNotes() {
    for (const rail of Object.keys(DEPOSIT_COINS)) {
      const panel = railPanel(rail);
      panel.querySelectorAll('[data-dep-help], [data-dep-wallet]').forEach((link) => link.setAttribute('aria-expanded', 'false'));
      panel.querySelectorAll('.dep-box').forEach((box) => { box.hidden = true; });
      panel.querySelector('[data-dep-tx]').value = '';
      panel.querySelectorAll('.dep-say').forEach((note) => { note.textContent = ''; });
      sayDepositHint(rail, '');
    }
  }

  // Another account signed in: the addresses on screen are not its own.
  function forgetDeposits() {
    if (isUnlimitedMode) return;
    depositEpoch += 1;
    activeAddressIntent = null;
    baseIntentLoading = false;
    baseIntentError = '';
    baseIntentAutoAttempts = 0;
    tronIntent = null;
    tronIntentLoading = false;
    tronIntentError = '';
    wantedDepositUsd = 0;
    payStage = 'choose';
    clearDepositNotes();
  }

  function choosePayment() {
    payStage = 'choose';
    clearDepositNotes();
    paintPayStage();
    root.querySelector(`[data-rail-tab="${activeDepositRail}"]`)?.focus({ preventScroll: true });
  }

  function focusDepositField() {
    if (isUnlimitedMode) return;
    let field = el('pay-head-title');
    if (payStage !== 'pay') field = root.querySelector('#add-funds-title');
    else if (activeDepositRail === DEPOSIT_RAIL_STRIPE) field = root.querySelector('#stripe-amount');
    field?.focus({ preventScroll: true });
  }

  async function ensureBaseAddressIntent() {
    if (isUnlimitedMode) return null;
    const preResolved = resolveBaseDepositAddressDisplay(lastBalance, activeAddressIntent);
    if (preResolved.dedicated && preResolved.ready) {
      baseIntentError = '';
      paintBaseDepositAddressBox(lastBalance, activeAddressIntent);
      return activeAddressIntent;
    }
    if (baseIntentLoading) return activeAddressIntent;
    baseIntentLoading = true;
    baseIntentError = '';
    const epoch = depositEpoch;
    const stale = () => closed || epoch !== depositEpoch;
    try {
      const useDedicated = isBaseHDRailEnabled(lastBalance);
      paintBaseDepositAddressBox(lastBalance, activeAddressIntent);
      const intent = await createDepositIntent(
        useDedicated
          ? { rail: DEPOSIT_RAIL_BASE, mode: 'address', omitAmount: true }
          : { mode: 'address', amount: amountInput.value || '25' },
      );
      if (stale()) return null;
      activeAddressIntent = intent;
      paintBaseDepositAddressBox(lastBalance, intent);
      return intent;
    } catch (err) {
      if (!stale()) {
        baseIntentError = err?.message || 'Could not load your Base address.';
        paintBaseDepositAddressBox(lastBalance, activeAddressIntent);
      }
      return null;
    } finally {
      if (!stale()) {
        baseIntentLoading = false;
        paintBaseDepositAddressBox();
      }
    }
  }

  async function ensureTronDepositAddress() {
    if (isUnlimitedMode) return;
    if (tronIntent?.deposit_address || tronIntentLoading) return;
    tronIntentLoading = true;
    tronIntentError = '';
    const epoch = depositEpoch;
    const stale = () => closed || epoch !== depositEpoch;
    paintDepositPanels();
    try {
      const intent = await createDepositIntent({ rail: DEPOSIT_RAIL_TRON });
      if (stale()) return;
      if (!(intent.deposit_address || intent.pay_to)) throw new Error('Tron deposit address is unavailable right now.');
      tronIntent = intent;
    } catch (err) {
      if (!stale()) tronIntentError = err?.message || 'Could not load your Tron address.';
    } finally {
      if (!stale()) {
        tronIntentLoading = false;
        paintDepositPanels();
      }
    }
  }

  // open: false only sets the default and leaves the buyer on the list.
  function selectDepositRail(rail, { open = true } = {}) {
    if (isUnlimitedMode) return;
    let next = DEPOSIT_RAIL_BASE;
    if (rail === DEPOSIT_RAIL_TRON && isTronRailEnabled(lastBalance)) {
      next = DEPOSIT_RAIL_TRON;
    } else if (rail === DEPOSIT_RAIL_STRIPE) {
      next = DEPOSIT_RAIL_STRIPE;
    }
    activeDepositRail = next;
    if (open) {
      railPicked = true;
      payStage = 'pay';
      if (DEPOSIT_COINS[next]) {
        depositOpened = true;
        depositStep('opened', next);
        railPanel(next).querySelector('[data-dep-warning]').textContent = DEPOSIT_COINS[next].warning;
      }
      if (next === DEPOSIT_RAIL_TRON) ensureTronDepositAddress();
      if (next === DEPOSIT_RAIL_BASE && lastBalance) ensureBaseAddressIntent();
    }
    paintPayStage();
    paintDepositPanels();
    syncPaygPromoUi();
    paintActivePromos();
  }

  // Each network has its own minimum, so the bar follows the network picked.
  function followDepositRail() {
    if (!unlState.depositRail || pendingConfirmTierId !== UNLIMITED_PLAN.id) return;
    unlState.depositRail = activeDepositRail;
    rememberUnlimitedDeposit(activeDepositRail);
    paintConfirmBar();
  }

  function syncWithdrawPanel() {
    if (el('withdraw-panel')) el('withdraw-panel').hidden = !withdrawShown;
    if (el('show-withdraw-row')) el('show-withdraw-row').hidden = withdrawShown || (!lastSummary && !lastSummaryError);
  }

  function paintSummary(sum) {
    if (isUnlimitedMode) return;
    lastSummary = sum;
    lastSummaryError = null;
    el('payout-load-error').textContent = '';
    const hasActivity = hasWithdrawActivity(sum);
    if (hasActivity || openWithdraw) withdrawShown = true;
    syncWithdrawPanel();
    if (openWithdraw) {
      openWithdraw = false;
      el('withdraw-panel').open = true;
      root.querySelector('#withdraw-title').focus();
    }
    const nodeReady = Number(sum.node_withdrawable_usdc || 0);
    const affReady = Number(sum.affiliate_available_usdc || 0);
    const totalReady = Number(sum.total_withdrawable_usdc || 0);
    const nodePending = Number(sum.node_pending_usdc || 0);
    const affPending = Number(sum.affiliate_pending_usdc || 0);

    el('node-ready').textContent = formatUsd(nodeReady);
    el('aff-ready').textContent = formatUsd(affReady);
    el('withdraw-max').textContent = formatUsd(totalReady);

    const pendingParts = [];
    if (nodePending > 0) pendingParts.push(`${formatUsd(nodePending)} node pending`);
    if (affPending > 0) pendingParts.push(`${formatUsd(affPending)} affiliate on hold`);
    const unverified = Number(sum.unverified_node_count || 0);
    if (unverified > 0) {
      const held = Number(sum.unverified_node_ready_usdc || 0) + Number(sum.unverified_node_pending_usdc || 0);
      pendingParts.push(`${formatUsd(held)} on ${unverified} node${unverified === 1 ? '' : 's'} awaiting a hardware check`);
    }
    if (pendingParts.length) {
      el('withdraw-pending').textContent = `Pending: ${pendingParts.join(' · ')}`;
      el('withdraw-pending').hidden = false;
    } else {
      el('withdraw-pending').hidden = true;
    }

    const badge = el('elig-badge');
    const desc = el('elig-desc');
    const hws = (sum.hardware_classes || []).map((c) => (c === 'nvidia' ? 'NVIDIA GPU' : 'Apple Silicon'));
    const eligible = canWithdrawSummary(sum);

    if (sum.node_provider_eligible && sum.affiliate_available_credits > 0) {
      badge.textContent = `${hws.join(' / ')} + Affiliate`;
      badge.className = 'badge pro';
    } else if (sum.node_provider_eligible) {
      badge.textContent = `${hws.join(' / ')} Node`;
      badge.className = 'badge pro';
    } else if (Number(sum.affiliate_available_credits || 0) > 0) {
      badge.textContent = 'Affiliate USDC';
      badge.className = 'badge pro';
    } else if (affPending > 0) {
      badge.textContent = 'Affiliate on hold';
      badge.className = 'badge';
    } else {
      badge.textContent = 'Node / Affiliate only';
      badge.className = 'badge soon';
    }

    const payoutsEnabled = sum.payouts_enabled !== false;
    root.querySelectorAll('[data-payouts-only]').forEach((node) => { node.hidden = !payoutsEnabled; });
    if (!hasActivity) {
      desc.textContent = 'There are no node or affiliate earnings on this account yet. You can already add the Base wallet that should get them. If you expected a payout, contact Support.';
    } else if (sum.affiliate_monthly_payouts && !sum.node_provider_eligible && !unverified) {
      desc.textContent = 'We send affiliate earnings in USDC on Base once a month, from $50. Bind the wallet that should get them.';
    } else if (!payoutsEnabled) {
      desc.textContent = 'You cannot withdraw USDC here yet. Your earnings stay in your account, and you can already add the Base wallet that should get them.';
    } else if (!eligible && affPending === 0) {
      desc.innerHTML = 'Deposited inference USDC is non-withdrawable. Run an <a href="/host/">Apple Silicon node</a> or <button type="button" class="linkish" data-open-affiliates>earn Affiliate USDC</button> to withdraw here.';
    } else {
      desc.textContent = `Minimum withdrawal: ${formatUsd(sum.min_withdrawal_usdc || 10)} · Zero gas fees.`;
    }

    const boundAddr = sum.bound_wallet?.wallet_address || '';
    const wSession = readWalletAuthSession();
    el('bound-wallet').textContent = boundAddr || 'No Base wallet bound yet';
    el('copy-bound').hidden = !boundAddr;
    if (!boundAddr && wSession?.chain === 'evm') {
      el('bind-wallet').textContent = `Bind ${formatShortAddress(wSession.address)} (1-click EIP-712)`;
      el('bind-wallet').classList.remove('ghost');
    } else {
      el('bind-wallet').textContent = boundAddr ? 'Update Base wallet (EIP-712)' : 'Connect & bind wallet (EIP-712)';
      el('bind-wallet').classList.add('ghost');
    }

    const maxUsdc = formatUsdAmount(totalReady);
    withdrawInput.placeholder = Number(sum.min_withdrawal_usdc || 10).toFixed(2);
    if (!withdrawInput.value && totalReady > 0) withdrawInput.value = maxUsdc;

    const reviewBtn = el('review-withdraw');
    reviewBtn.disabled = !payoutsEnabled || !eligible || totalReady <= 0;

    const recent = sum.recent_withdrawals || [];
    if (recent.length) {
      el('recent-withdrawals-wrap').hidden = false;
      el('recent-withdrawals').innerHTML = recent.slice(0, 5).map((w) => `
        <div class="key-box" style="margin-bottom:8px;padding:10px 12px;">
          <div style="display:flex;justify-content:space-between;gap:8px;font-size:13px;">
            <strong>${formatUsd((w.total_credits || 0) / 1_000_000)} USDC</strong>
            <span class="badge ${w.status === 'completed' ? 'pro' : ''}">${esc(w.status)}</span>
          </div>
          <div class="hint" style="font-size:11.5px;margin-top:4px;">To ${esc(w.destination_wallet)} · ${new Date(w.created_at_utc).toLocaleDateString()}</div>
        </div>`).join('');
    } else {
      el('recent-withdrawals-wrap').hidden = true;
    }
  }

  function paintBillingUpgradePrompt() {
    const slot = el('billing-upgrade-slot');
    if (!slot) return;
    const creditVal = Number(lastBalance?.credit_balance ?? 0);
    const usdcVal = Number(lastBalance?.usdc_available ?? lastBalance?.available);
    const totalAvail = Number.isFinite(usdcVal)
      ? (Number.isFinite(creditVal) ? creditVal + usdcVal : usdcVal)
      : null;
    const q = lastUsage?.quota || {};
    const limit = Number(q.daily_tokens_limit) || 0;
    const pct = limit > 0 ? quotaPct(lastUsage) : 0;
    const state = evaluateUpgradePromptState({
      availableUsd: totalAvail,
      quotaPercent: pct,
      dailyTokensLimit: limit,
      planData: lastPlan,
      passActive: passState.status?.active === true,
    });
    slot.innerHTML = renderUpgradePromptHtml(state, { surface: 'billing', esc });
  }

  // The tier cards add token values once live prices are in. Without them the
  // cards keep showing the discounts alone.
  getRateCard()
    .then((card) => {
      if (closed) return;
      rateCard = card;
      if (!lastPlan || lastPlan.unavailable) return;
      const memberStatus = parseMemberTierStatus(lastPlan, memberCatalogFor(lastPlan));
      if (memberStatus.enabled) paintLiveTierValue(memberStatus);
    })
    .catch(() => {});

  // Shown on Billing and after checkout, so a buyer sees the bonus that is still open.
  function refreshBuyerGifts() {
    const key = loadKey();
    getBuyerGifts().then((gifts) => {
      if (closed || key !== loadKey()) return;
      referred = Boolean(gifts?.gift || gifts?.offer);
      el('buyer-gifts').innerHTML = renderBuyerGiftsHtml(gifts);
    }).catch(() => {});
  }

  async function refreshAll() {
    refreshBuyerGifts();
    const reqGen = planRequestGen;
    const reqKey = loadKey();
    balanceAsked += 1;
    const balanceSeq = balanceAsked;
    const takeBalance = (balRes) => {
      if (closed) return;
      if (balRes.status === 'fulfilled') {
        const account = balRes.value?.account_id;
        if (resumedDeposit?.account && account && resumedDeposit.account !== account) {
          // Another account signed in on this tab: its purchase is not this one's.
          requestedPlanId = urlPlanId;
          unlState.balanceIntent = false;
          dropUnlimitedConfirm();
          clearPendingPlan();
          clearUnlimitedDeposit();
          showBillingTab('unlimited');
        }
        resumedDeposit = null;
        if (balanceSeq >= balancePainted) {
          balancePainted = balanceSeq;
          if (lastBalance?.account_id && lastBalance.account_id !== account) forgetDeposits();
          paintBalance(balRes.value);
        }
      } else {
        const retryBtn = el('retry-balance');
        if (retryBtn) retryBtn.hidden = false;
        if (el('pay-load')) el('pay-load').hidden = false;
        sayPayLoad(balRes.reason?.message || 'Could not load your balance.', true);
        paintConfirmBar();
      }
    };
    // Ways to pay show as soon as the balance is here. An order in progress
    // fills in the amount from the plan, so its balance is painted with it.
    const balanceFirst = !isUnlimitedMode && !requestedPlanId;
    const balance = getBalance();
    // Slow answers that nobody needs in order to pay.
    const extras = Promise.allSettled([
      isUnlimitedMode ? Promise.resolve(null) : getPayoutSummary(),
      getStake(),
      getUsage('today'),
    ]);
    const [balRes, planRes, catRes, passRes] = await Promise.allSettled([
      balanceFirst ? balance.then(
        (value) => takeBalance({ status: 'fulfilled', value }),
        (reason) => takeBalance({ status: 'rejected', reason }),
      ) : balance,
      getMyPlan(),
      getPlansCatalog(),
      isUnlimitedMode ? Promise.resolve(null) : getPassStatus(),
    ]);
    if (closed) return;
    if (catRes.status === 'fulfilled') {
      lastPlanCatalog = catRes.value;
    }
    if (!isUnlimitedMode) {
      if (passRes.status === 'fulfilled' && passRes.value) {
        passState.status = passRes.value;
      } else if (planRes.status === 'fulfilled' && planRes.value?.pass) {
        passState.status = planRes.value.pass;
      }
      const planLoaded = planRes.status === 'fulfilled' && planRes.value && !planRes.value.unavailable;
      passState.unlimitedActive = planLoaded ? parseUnlimitedPlanSummary(planRes.value, lastPlanCatalog).active : null;
      passState.unlimitedUnpaid = Boolean(planLoaded && !passState.unlimitedActive && parseUnlimitedSubscription(planRes.value).hasSubscription);
      if (passState.checkoutPending && passState.status?.active === true) {
        passState.checkoutPending = false;
        passState.notice = 'Checkout complete.';
      }
      paintPassPanel();
      paintBillingUpgradePrompt();
      refreshPassLine();
      maybeStartPassCheckout();
    }
    if (!balanceFirst) takeBalance(balRes);
    else if (balRes.status === 'rejected') throw balRes.reason;

    if (!isUnlimitedMode) refreshActivePromos();

    if (planRes.status === 'fulfilled') {
      if (pendingConfirmTierId === UNLIMITED_PLAN.id && !planRes.value?.unavailable) {
        // Bought elsewhere (another tab, a card): there is nothing left to confirm.
        const now = parseUnlimitedPlanSummary(planRes.value, lastPlanCatalog);
        if (parseUnlimitedSubscription(planRes.value).hasSubscription || (now.active && !now.isInRenewalWindow)
          || now.renewalLocked || now.subscriptionsUnavailable) {
          dropUnlimitedConfirm();
          clearPendingPlan();
        }
      }
      paintPlan(planRes.value, reqKey);
      // The Pass panel offers Unlimited, so it follows the plan answer too.
      paintPassPanel();
      if (reqGen === planRequestGen && requestedPlanId && !planRes.value?.unavailable) {
        const reqTier = requestedPlanId === 'unlimited'
          ? UNLIMITED_PLAN
          : WHOLESALE_TIERS.find((t) => t.id === requestedPlanId);
        const { activeTierId, isActive, uncommittedUsd } = parsePlanSummary(planRes.value);
        const activeTier = WHOLESALE_TIERS.find((t) => t.id === activeTierId) || null;
        let keepPending = false;
        const unlCardFlow = reqTier?.id === 'unlimited'
          && unlFeatures.cardSubscriptionEnabled
          && !unlState.balanceIntent
          && !parseUnlimitedPlanSummary(planRes.value, lastPlanCatalog).active;
        const reqMemberStatus = requestedPlanId !== 'unlimited'
          ? parseMemberTierStatus(planRes.value, memberCatalogFor(planRes.value))
          : null;
        // Back from a wallet payment, or from its reminder: never ask for a
        // deposit unless the buyer picks paying from the balance.
        const unlWalletFlow = reqTier?.id === 'unlimited' && unlParams.payment === 'wallet'
          && !unlState.balanceIntent && pendingConfirmTierId !== 'unlimited';
        // A card subscription renews through Stripe: never open the
        // balance-renewal bar for it (its card shows status and cancel).
        const unlHasCardSub = reqTier?.id === 'unlimited'
          && parseUnlimitedSubscription(planRes.value).hasSubscription;
        if (unlCardFlow || unlHasCardSub) {
          // paintUnlimitedSubscriptionCard shows the offer (terms + checkout,
          // nothing charged until clicked) or, for a card subscriber, the
          // manage card (status, portal, cancel; no checkout button).
          if (!unlWalletFlow) sayPass('');
        } else if (unlWalletFlow) {
          // Keep the message about the payment.
        } else if (reqTier?.id === 'unlimited') {
          const u = parseUnlimitedPlanSummary(planRes.value, lastPlanCatalog);
          if (u.renewalLocked || u.subscriptionsUnavailable) {
            // Never ask to confirm or fund a plan the account cannot have. The
            // card of a running plan already says that it does not renew.
            dropUnlimitedConfirm();
            sayPass(u.active ? '' : unlimitedCheckoutUnavailableReason(u), !u.active);
          } else if (u.active && !u.isInRenewalWindow) {
            sayPass(
              u.renewableFromDate
                ? `${UNLIMITED_PLAN.name} is already active (renewable from ${u.renewableFromDate}).`
                : `${UNLIMITED_PLAN.name} is already active on your account.`,
            );
          } else if (!u.hasCatalog) {
            keepPending = true;
            savePendingPlan('unlimited');
            sayPass('Unlimited Plan availability could not be verified right now. Refresh in a moment.', true);
          } else if (!u.salesEnabled) {
            dropUnlimitedConfirm();
            sayPass('Unlimited Plan sales are paused right now.', true);
          } else if (!u.active && u.soldOut) {
            dropUnlimitedConfirm();
            sayPass('Unlimited Plan capacity is temporarily full right now. Try again shortly.', true);
          } else {
            const shortfall = computeShortfallUsd(u.priceUsd, uncommittedUsd);
            if (pendingConfirmTierId !== 'unlimited' || !pendingIdempotencyKey) {
              pendingIdempotencyKey = nextIdempotencyKey();
            }
            pendingConfirmTierId = 'unlimited';
            if (shortfall > 0) {
              keepPending = true;
              settleUnlimitedDeposit(uncommittedUsd);
              savePendingPlan('unlimited');
              if (unlState.balanceIntent) rememberUnlimitedDeposit(unlState.depositRail);
              const pfKey = `unlimited:${shortfall}`;
              if (prefilledPlanShortfallKey !== pfKey) {
                prefilledPlanShortfallKey = pfKey;
                applyDepositPrefill(shortfall);
                const railsLabel = describeAcceptedDepositRails(lastBalance);
                sayPass(
                  // The bar above already says it.
                  stripeSuccessPending || stripeSuccessTimedOut || unlState.depositRail
                    ? ''
                    : `Deposit ${formatUsd(shortfall)} more (${railsLabel}) below to activate ${UNLIMITED_PLAN.name} (${formatPlanPrice(u.priceUsd)} consumed subscription fee; ${formatUsd(uncommittedUsd)} available).`,
                );
              }
              paintConfirmBar();
            } else {
              stripeSuccessPending = false;
              stripeSuccessTimedOut = false;
              clearStripePollTimers();
              prefilledPlanShortfallKey = '';
              paintConfirmBar();
              sayPass(`Review and confirm ${UNLIMITED_PLAN.name} (${formatPlanPrice(u.priceUsd)} / ${u.durationDays}d subscription fee) above.`);
              unlState.paidBase = null;
              if (unlState.balanceIntent) {
                unlState.depositRail = '';
                showUnlimitedConfirmBar();
              }
            }
          }
        } else if (reqMemberStatus?.enabled) {
          const memberStatus = reqMemberStatus;
          const mTier = memberStatus.tiers.find((t) => t.id === requestedPlanId);
          if (mTier) {
            const depositUsd = computeMemberTierDepositUsd(mTier, memberStatus.deposits30dCredits, {
              minReachedTopupUsd: stripeMeta?.enabled ? stripeMeta.minTopupUsd : STRIPE_DEFAULT_MIN_TOPUP_USD,
            });
            pendingConfirmTierId = '';
            pendingIdempotencyKey = '';
            const prefill = applyDepositPrefill(depositUsd);
            const needsMore = mTier.minDepositCredits > memberStatus.deposits30dCredits;
            const railsLabel = describeAcceptedDepositRails(lastBalance);
            const clampNote = stripeMeta?.enabled && prefill.stripeClampedToMin
              ? ` Card min is ${formatUsd(stripeMeta.minTopupUsd)}; Base USDC accepts ${formatUsd(depositUsd)}.`
              : '';
            sayPass(
              needsMore
                ? `Prefilled ${formatUsd(depositUsd)} (${railsLabel}) below to unlock ${mTier.name} (${mTier.discountLabel} off ${memberStatus.models.length} models). 100% stays spendable as non-expiring credits.${clampNote}`
                : `${mTier.name} is already unlocked. A deposit that keeps your ${memberStatus.windowDays}-day total at $${mTier.priceUsd}+ restarts the lock; prefilled ${formatUsd(depositUsd)} below.${clampNote}`,
            );
            paintConfirmBar();
            showAddBalance();
          }
        } else if (reqTier) {
          if (isActive && reqTier.id === activeTierId) {
            sayPass(`${reqTier.name} is already active on your account.`);
          } else if (isActive && activeTier && reqTier.priceUsd < activeTier.priceUsd) {
            sayPass(`${reqTier.name} is already included in your active ${activeTier.name}.`);
          } else {
            const shortfall = computeShortfallUsd(reqTier.priceUsd, uncommittedUsd);
            if (pendingConfirmTierId !== reqTier.id || !pendingIdempotencyKey) {
              pendingIdempotencyKey = nextIdempotencyKey();
            }
            pendingConfirmTierId = reqTier.id;
            if (shortfall > 0) {
              keepPending = true;
              if (!stripeSuccessTimedOut) {
                savePendingPlan(reqTier.id);
              }
              const pfKey = `${reqTier.id}:${shortfall}`;
              if (prefilledPlanShortfallKey !== pfKey) {
                prefilledPlanShortfallKey = pfKey;
                applyDepositPrefill(shortfall);
                const railsLabel = describeAcceptedDepositRails(lastBalance);
                sayPass(
                  stripeSuccessPending
                    ? `Card payment received for ${reqTier.name}. Waiting for balance confirmation (${formatUsd(uncommittedUsd)} available of ${formatUsd(reqTier.priceUsd)} required)…`
                    : stripeSuccessTimedOut
                      ? `Card payment is still settling for ${reqTier.name}. Click Refresh status above once it credits.`
                      : `Deposit ${formatUsd(shortfall)} more (${railsLabel}) below to activate ${reqTier.name} (${formatUsd(uncommittedUsd)} available of ${formatUsd(reqTier.priceUsd)} required).`,
                );
              }
              paintConfirmBar();
            } else {
              stripeSuccessPending = false;
              stripeSuccessTimedOut = false;
              clearStripePollTimers();
              prefilledPlanShortfallKey = '';
              paintConfirmBar();
              sayPass(`Review and confirm ${reqTier.name} ($${reqTier.priceUsd} / 30d) above.`);
            }
          }
        }
        if (!keepPending) {
          const toConfirm = unlState.balanceIntent && pendingConfirmTierId === UNLIMITED_PLAN.id;
          prefilledPlanShortfallKey = '';
          unlState.balanceIntent = false;
          clearRequestedPlan();
          if (toConfirm) {
            // The money is there but the plan is not bought yet: a reload
            // brings the confirm step back.
            savePendingPlan(UNLIMITED_PLAN.id);
            rememberUnlimitedDeposit('balance');
          }
        }
      }
    } else if (!lastPlan) {
      paintPlan({ unavailable: true });
    }

    const [sumRes, stakeRes, usageRes] = await extras;
    if (closed) return;
    if (usageRes.status === 'fulfilled') lastUsage = usageRes.value;

    if (!isUnlimitedMode) {
      if (sumRes.status === 'fulfilled' && sumRes.value) paintSummary(sumRes.value);
      else {
        lastSummaryError = sumRes.reason || new Error('Reload to try again.');
        syncWithdrawPanel();
        if (el('payout-load-error')) {
          el('payout-load-error').textContent = shouldShowPayoutLoadError({
            withdrawShown,
            hasSummaryActivity: Boolean(lastSummary && hasWithdrawActivity(lastSummary)),
          })
            ? formatPayoutSummaryError(lastSummaryError)
            : '';
        }
      }
    }

    if (stakeRes.status === 'fulfilled') {
      const stake = stakeRes.value;
      const val = stake?.daily_tokens_limit ?? stake?.allowance ?? stake?.staked_amount;
      if (val != null && el('allowance-hint')) {
        const creditVal = Number(lastBalance?.credit_balance ?? 0);
        el('allowance-hint').textContent = creditVal > 0
          ? `${formatTokenCount(val)} daily tokens. ${STUDIO_BONUS_CLARITY_NOTE}`
          : `${formatTokenCount(val)} daily allowance tokens + promo credits spent before USDC.`;
      }
    }
    paintBillingUpgradePrompt();
  }

  async function sendFromWallet() {
    const wSession = readWalletAuthSession();
    const wallet = await findEvmProviderForWallet(wSession);
    if (!wallet) {
      sayDeposit(
        wSession?.chain === 'evm'
          ? `Signed-in wallet (${wSession.walletName || wSession.walletId}) was not detected. Unlock that extension or send to your Base address above.`
          : 'No EVM browser wallet found. Open in MetaMask, Phantom EVM, Coinbase Wallet, or Rabby, or send to your Base address above.',
        true,
      );
      return;
    }
    const amt = amountInput.value.trim();
    const units = usdcToUnits(amt);
    sayDeposit('Connecting wallet on Base…');
    const from = await selectEvmAccount(wallet, wSession);
    await ensureBaseChain(wallet);

    const payTo = lastBalance?.deposit_address;
    const verifyingContract = lastBalance?.verifying_contract;
    const accountId = lastBalance?.account_id;
    if (!payTo || !verifyingContract || !accountId) {
      throw new Error('Base deposit verification metadata is unavailable right now. Refresh and try again.');
    }

    const tsUtc = Math.floor(Date.now() / 1000);
    const typedData = {
      types: {
        EIP712Domain: [
          { name: 'name', type: 'string' },
          { name: 'version', type: 'string' },
          { name: 'chainId', type: 'uint256' },
          { name: 'verifyingContract', type: 'address' },
        ],
        WalletDepositIntent: [
          { name: 'accountId', type: 'string' },
          { name: 'sender', type: 'address' },
          { name: 'payTo', type: 'address' },
          { name: 'amountUnits', type: 'uint256' },
          { name: 'tsUtc', type: 'uint64' },
        ],
      },
      primaryType: 'WalletDepositIntent',
      domain: {
        name: 'malibu-payout',
        version: '1',
        chainId: BASE_CHAIN_ID,
        verifyingContract,
      },
      message: {
        accountId,
        sender: from,
        payTo,
        amountUnits: units.toString(),
        tsUtc,
      },
    };

    sayDeposit('Sign wallet ownership proof in your wallet (zero gas)…');
    const senderSignature = await wallet.request({
      method: 'eth_signTypedData_v4',
      params: [from, JSON.stringify(typedData)],
    });

    sayDeposit('Creating verified deposit intent…');
    trackBeginCheckout({
      itemId: 'balance_topup',
      value: Number(amt),
      paymentType: 'base_usdc',
    });
    const intent = await createDepositIntent({
      mode: 'wallet',
      senderAddress: from,
      amount: amt,
      senderSignature,
      tsUtc,
    });
    const resolvedPayTo = intent.pay_to || payTo;
    if (!resolvedPayTo) throw new Error('Base deposit address is unavailable right now.');

    sayDeposit('Confirm Base USDC transfer in your wallet…');
    const txHash = await wallet.request({
      method: 'eth_sendTransaction',
      params: [{
        from,
        to: intent.usdc_contract || BASE_USDC_CONTRACT,
        data: encodeErc20TransferCalldata(resolvedPayTo, units),
      }],
    });

    sayDeposit('Transfer sent. Waiting for 2 Base confirmations (~5s)…');
    for (let attempt = 0; attempt < 15; attempt++) {
      if (closed) return;
      await new Promise((r) => setTimeout(r, attempt === 0 ? 2000 : 2500));
      const res = await submitDepositTx({ intentId: intent.id, txHash });
      if (!res.pending && res.status === 'credited') {
        trackDirectPurchase({
          transactionId: intent.id,
          value: Number(res.credited_usdc ?? amt),
          paymentType: 'base_usdc',
        });
        const bonusNote = Number(res.referral_bonus_usdc || 0) > 0
          ? ` (+${formatUsd(res.referral_bonus_usdc)} first-deposit referral bonus!)`
          : '';
        sayDeposit(`Credited ${formatUsd(res.credited_usdc)} Base USDC${bonusNote}`);
        await refreshAll();
        return;
      }
    }
    sayDeposit('Transfer submitted on Base. Balance will credit automatically after confirmation.');
  }

  async function bindBaseWallet() {
    const wSession = readWalletAuthSession();
    const wallet = await findEvmProviderForWallet(wSession);
    if (!wallet) {
      sayWithdraw(
        wSession?.chain === 'evm'
          ? `Unlock ${wSession.walletName || 'your signed-in EVM wallet'} (${formatShortAddress(wSession.address)}) to sign the EIP-712 binding message.`
          : 'Connect a browser wallet (MetaMask, Phantom EVM, Coinbase Wallet, Rabby) to sign the EIP-712 binding message.',
        true,
      );
      return;
    }
    sayWithdraw('Connecting wallet…');
    const addr = await selectEvmAccount(wallet, wSession, { requireSessionMatch: wSession?.chain === 'evm' });
    await ensureBaseChain(wallet);

    sayWithdraw('Requesting EIP-712 challenge…');
    const ch = await createPayoutWalletChallenge(addr);
    sayWithdraw('Sign wallet binding message in your wallet (zero gas)…');
    const signature = await wallet.request({
      method: 'eth_signTypedData_v4',
      params: [addr, JSON.stringify(ch.typed_data)],
    });

    await bindPayoutWallet({
      wallet: addr,
      chain: ch.challenge.chain,
      nonce: ch.challenge.nonce,
      tsUtc: ch.ts_utc,
      signature,
    });
    sayWithdraw(`Bound Base wallet ${addr}.`);
    toast?.('Base withdrawal wallet verified via EIP-712.');
    await refreshAll();
  }

  async function copyText(text, btn, idleLabel = 'Copy') {
    if (!text) return;
    await navigator.clipboard?.writeText(text).catch(() => {});
    if (btn) {
      btn.textContent = 'Copied!';
      setTimeout(() => { btn.textContent = idleLabel; }, 1400);
    }
  }

  // Event wiring
  function repaintUnlimited() {
    if (lastPlan) paintUnlimitedCard(lastPlan);
  }

  function setUnlimitedBusy(busy) {
    unlState.busy = Boolean(busy);
    repaintUnlimited();
  }

  function handleUnlimitedClick(e) {
    if (!unlFeatures.cardSubscriptionEnabled) return false;
    if (e.target.closest('[data-unl-signin]')) {
      // Keep the plan choice through sign-in, as the signed-out panel does.
      savePendingPlan('unlimited');
      (openSignIn || openAccount)?.();
      return true;
    }
    if (e.target.closest('[data-unl-promo-toggle]')) {
      unlPromo.open = !unlPromo.open;
      if (unlPromo.open && unlState.kind === 'trial') unlState.kind = 'monthly';
      repaintUnlimited();
      if (unlPromo.open) root.querySelector('[data-unl-promo-input]')?.focus?.();
      return true;
    }
    if (e.target.closest('[data-unl-promo-apply]')) {
      const input = root.querySelector('[data-unl-promo-input]');
      const mode = unlState.kind === 'annual' ? 'annual' : 'monthly';
      validateUnlPromo({ code: input?.value || unlPromo.code, mode, seats: unlState.seats });
      return true;
    }
    if (e.target.closest('[data-unl-promo-clear]')) {
      unlPromo.gen += 1;
      unlPromo.checking = false;
      syncSharedPromoCode('');
      repaintUnlimited();
      syncPaygPromoUi();
      return true;
    }
    const stepBtn = e.target.closest('[data-unl-seat-step]');
    if (stepBtn && !stepBtn.disabled) {
      const delta = Number(stepBtn.dataset.unlSeatStep) || 0;
      if (root.querySelector('[data-unl-sub]')) {
        const seatMax = Math.max(UNLIMITED_FUNNEL_CONFIG.pricing.maxSeats, unlState.seatsSeed || 1);
        unlState.pendingSeats = clampSeats((unlState.pendingSeats ?? 1) + delta, seatMax);
      } else {
        unlState.seats = clampSeats(unlState.seats + delta);
        if (unlPromo.code && unlPromo.result && unlState.kind !== 'trial') {
          validateUnlPromo({ code: unlPromo.code, mode: unlState.kind === 'annual' ? 'annual' : 'monthly', seats: unlState.seats });
          return true;
        }
      }
      repaintUnlimited();
      return true;
    }
    const kindBtn = e.target.closest('[data-unl-kind]');
    if (kindBtn && !unlState.busy) {
      unlState.kind = kindBtn.dataset.unlKind;
      if (kindBtn.hasAttribute('data-unl-from-balance')) unlState.method = 'balance';
      if (unlPromo.code && unlState.kind !== 'trial') {
        validateUnlPromo({ code: unlPromo.code, mode: unlState.kind === 'annual' ? 'annual' : 'monthly', seats: unlState.seats });
        return true;
      }
      repaintUnlimited();
      return true;
    }
    const checkoutBtn = e.target.closest('[data-unl-checkout]');
    if (checkoutBtn && !checkoutBtn.disabled && !unlState.busy && !planInFlight) {
      const mode = checkoutBtn.dataset.unlCheckout;
      const seats = mode === 'trial' ? 1 : clampSeats(unlState.seats);
      const liveUnlInput = root.querySelector('[data-unl-promo-input]');
      const promoCheck = resolveUnlimitedCheckoutPromo({
        mode,
        seats,
        promoState: unlPromo,
        rawInput: liveUnlInput ? liveUnlInput.value : null,
      });
      if (!promoCheck.ok) {
        sayUnlimited(promoCheck.error, true);
        return true;
      }
      const promoCode = promoCheck.promoCode;
      const successUrl = unlimitedReturnUrl(sanitizeConsoleReturnPath(UNLIMITED_RETURN_PATHS.checkoutSuccess));
      const cancelUrl = unlimitedReturnUrl(sanitizeConsoleReturnPath(UNLIMITED_RETURN_PATHS.checkoutCancel));
      const intentKey = `${mode}:${seats}:${promoCode}`;
      if (unlState.checkoutKey.split('|')[0] !== intentKey) {
        unlState.checkoutKey = `${intentKey}|${nextIdempotencyKey()}`;
      }
      setUnlimitedBusy(true);
      sayUnlimited('Opening secure checkout…');
      const unlItem = unlimitedItemForMode(mode, seats);
      const unlPromoCents = unlPromo?.result?.valid && (unlPromo.result.mode === mode || !unlPromo.result.mode)
        ? Number(unlPromo.result.net_cents)
        : NaN;
      const unlValue = Number.isFinite(unlPromoCents) && unlPromoCents >= 0
        ? Math.round(unlPromoCents) / 100
        : (unlItem.price * unlItem.quantity);
      trackBeginCheckout({
        items: [unlItem],
        value: unlValue,
        paymentType: 'card',
        coupon: promoCode || undefined,
      });
      createUnlimitedCheckout({
        mode,
        seats,
        src: unlParams.src,
        promoCode,
        successUrl,
        cancelUrl,
        idempotencyKey: unlState.checkoutKey.split('|')[1],
      })
        .then((res) => {
          if (closed) return;
          const url = res?.checkout_url || '';
          if (!isSafeStripeCheckoutUrl(url)) throw new Error('Checkout returned an unexpected link. Nothing was charged.');
          if (res?.session_id) {
            savePendingPurchase({
              transactionId: res.session_id,
              items: [unlItem],
              value: unlValue,
              paymentType: 'card',
              coupon: promoCode || undefined,
            });
          }
          clearPendingPlan();
          window.location.assign(url);
        })
        .catch((err) => {
          if (closed) return;
          // Same rule as seats: after a network error or 5xx the session may
          // exist, so a retry reuses the key and the server deduplicates it.
          if (err?.status && err.status < 500) unlState.checkoutKey = '';
          removeAutoCheckoutOverlay();
          sayUnlimited(formatUnlimitedSubscriptionError(err, 'Could not start checkout.'), true);
          setUnlimitedBusy(false);
        });
      return true;
    }
    const walletBtn = e.target.closest('[data-unl-wallet]');
    if (walletBtn && !walletBtn.disabled && !unlState.busy && !planInFlight) {
      const wallet = walletBtn.dataset.unlWallet;
      const seats = Number(walletBtn.dataset.unlWalletSeats) || 1;
      if (unlState.walletKey.split('|')[0] !== `${wallet}:${seats}`) {
        unlState.walletKey = `${wallet}:${seats}|${nextIdempotencyKey()}`;
      }
      setUnlimitedBusy(true);
      sayUnlimited('Opening secure checkout…');
      createUnlimitedWalletCheckout({ wallet, seats, idempotencyKey: unlState.walletKey.split('|')[1] })
        .then((res) => {
          if (closed) return;
          const url = res?.checkout_url || '';
          if (!isSafeStripeCheckoutUrl(url)) throw new Error('Checkout returned an unexpected link. Nothing was charged.');
          const item = unlimitedItemForMode('monthly', res?.seats || seats);
          const purchase = { items: [item], value: item.price * item.quantity, paymentType: wallet };
          trackBeginCheckout(purchase);
          if (res?.session_id) savePendingPurchase({ transactionId: res.session_id, ...purchase });
          clearPendingPlan();
          window.location.assign(url);
        })
        .catch((err) => {
          if (closed) return;
          // After a network error or 5xx the session may exist: keep the key.
          if (err?.status && err.status < 500) unlState.walletKey = '';
          const off = err?.body?.error?.code === 'mode_unavailable';
          sayUnlimited(off ? 'Alipay and WeChat Pay are not available right now. Pay by card or from your balance instead.' : formatUnlimitedSubscriptionError(err, 'Could not start checkout.'), true);
          setUnlimitedBusy(false);
        });
      return true;
    }
    const seatsSaveBtn = e.target.closest('[data-unl-seats-save]');
    if (seatsSaveBtn && !unlState.busy) {
      const seats = clampSeats(unlState.pendingSeats, Math.max(UNLIMITED_FUNNEL_CONFIG.pricing.maxSeats, unlState.seatsSeed || 1));
      if (unlState.seatsKey.split('|')[0] !== String(seats)) {
        unlState.seatsKey = `${seats}|${nextIdempotencyKey()}`;
      }
      setUnlimitedBusy(true);
      sayUnlimited(`Changing to ${seats} seat${seats === 1 ? '' : 's'}…`);
      updateUnlimitedSeats(seats, { idempotencyKey: unlState.seatsKey.split('|')[1] })
        .then(async (res) => {
          if (closed) return;
          unlState.seatsKey = '';
          unlState.pendingSeats = null;
          unlState.busy = false;
          const label = `${seats} seat${seats === 1 ? '' : 's'}`;
          const status = String(res?.seats_status || '');
          sayUnlimited({
            applied: `Seats updated to ${seats}.`,
            pending_payment: `Change to ${label} is waiting for the prorated payment. The seat is added once it is paid.`,
            scheduled: `Change to ${label} takes effect at your next renewal. This period keeps its current seats.`,
            unchanged: `You already have ${label}.`,
          }[status] || `Seat change to ${seats} submitted.`);
          if (status === 'applied') toast?.('Unlimited Plan seats updated.');
          // The change succeeded; a failed refresh must not read as a failed
          // change (or invite a duplicate one).
          try {
            if (res?.plans) paintPlan(res.plans);
            await refreshAll();
          } catch {
            if (!closed) toast?.('Seats updated. Reload to see the latest plan details.');
          }
        })
        .catch((err) => {
          if (closed) return;
          // Keep the key only when the server may have applied the change
          // (network error or 5xx), so a retry is deduplicated; a definite
          // answer gets a fresh key next time.
          if (err?.status && err.status < 500) unlState.seatsKey = '';
          sayUnlimited(formatUnlimitedSubscriptionError(err, 'Could not change seats.'), true);
          setUnlimitedBusy(false);
        });
      return true;
    }
    const refusedBtn = e.target.closest('[data-unl-refused-monthly]');
    if (refusedBtn && !refusedBtn.disabled && !unlState.busy) {
      setUnlimitedBusy(true);
      sayUnlimited('Getting the monthly plan ready…');
      closeRefusedTrial({ getPlan: getMyPlan, cancel: () => cancelUnlimitedSubscription() })
        .then(async (plan) => {
          if (closed) return;
          unlState.busy = false;
          const now = parseUnlimitedSubscription(plan);
          if (!now.hasSubscription) unlState.kind = 'monthly';
          // Paint the answer itself first: a failed refresh keeps the old card.
          paintPlan(plan);
          sayUnlimited(refusedTrialClosedMessage(now));
          await refreshAll().catch(() => {});
        })
        .catch((err) => {
          if (closed) return;
          sayUnlimited(formatUnlimitedSubscriptionError(err, 'Could not open the monthly plan. Try again.'), true);
          setUnlimitedBusy(false);
        });
      return true;
    }
    if (e.target.closest('[data-unl-backlog-overflow]')) {
      // The slow-lane backlog warning points at the PAYG overflow setting.
      const busy = el('unlimited-busy');
      busy?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      busy?.querySelector?.('[data-busy-use-credits], [data-busy-slow-lane]')?.focus?.({ preventScroll: true });
      return true;
    }
    const cancelBtn = e.target.closest('[data-unl-cancel]');
    if (cancelBtn && !cancelBtn.disabled && !unlState.busy) {
      setUnlimitedBusy(true);
      sayUnlimited('Cancelling renewal…');
      cancelUnlimitedSubscription()
        // Without the plan in the answer, ask for it: the page still holds the
        // plan from before the cancel.
        .then((res) => (res?.unlimited ? res : loadPlan(getMyPlan)))
        .then(async (res) => {
          if (closed) return;
          unlState.busy = false;
          unlState.highlightCancel = false;
          const after = parseUnlimitedSubscription(res);
          // Paint the answer itself first: a failed refresh keeps the old card.
          paintPlan(res);
          sayUnlimited(unlimitedCancelledMessage(after));
          // The offer is taller than the card it replaced and pushes the message down.
          if (!after.hasSubscription) el('unlimited-status')?.scrollIntoView?.({ block: 'nearest' });
          toast?.(after.hasSubscription ? 'Unlimited Plan renewal cancelled.' : 'Unlimited Plan cancelled.');
          try {
            await refreshAll();
          } catch {
            if (!closed) toast?.('Cancelled. Reload to see the latest plan details.');
          }
        })
        .catch((err) => {
          if (closed) return;
          sayUnlimited(formatUnlimitedSubscriptionError(err, 'Could not cancel. Try again or use the billing portal.'), true);
          setUnlimitedBusy(false);
        });
      return true;
    }
    const resumeBtn = e.target.closest('[data-unl-resume]');
    if (resumeBtn && !resumeBtn.disabled && !unlState.busy) {
      setUnlimitedBusy(true);
      sayUnlimited('Turning renewal back on…');
      resumeUnlimitedSubscription()
        .then(async (res) => {
          if (closed) return;
          unlState.busy = false;
          unlState.highlightCancel = false;
          // Paint the answer itself first: a failed refresh keeps the old card.
          paintPlan(res);
          const after = parseUnlimitedSubscription(res);
          if (!after.hasSubscription || after.cancelAtPeriodEnd) {
            sayUnlimited('Renewal is still off. Refresh the page to see the latest plan details.', true);
          } else {
            const renewLabel = formatUtc(after.renewalIso);
            sayUnlimited(renewLabel
              ? `Renewal is back on. Nothing was charged just now; the plan renews on ${renewLabel}.`
              : 'Renewal is back on. Nothing was charged just now.');
            toast?.('Unlimited Plan renewal is back on.');
          }
          try {
            await refreshAll();
          } catch {
            if (!closed) toast?.('Reload to see the latest plan details.');
          }
        })
        .catch(async (err) => {
          if (closed) return;
          // After a network error or 5xx the change may have been applied, and
          // it leads to a later charge: never say it failed.
          const unknown = !(err?.status && err.status < 500);
          sayUnlimited(unknown
            ? 'Could not confirm the change. Renewal may be on: check the status here again in a minute, or try again.'
            : formatUnlimitedSubscriptionError(err, 'Could not turn renewal back on. Try again or use the billing portal.'), true);
          setUnlimitedBusy(false);
          try {
            await refreshAll();
          } catch { /* the message above stands */ }
        });
      return true;
    }
    const portalBtn = e.target.closest('[data-unl-portal]');
    if (portalBtn && !portalBtn.disabled && !unlState.busy) {
      setUnlimitedBusy(true);
      sayUnlimited('Opening the billing portal…');
      createUnlimitedPortalSession({ returnUrl: unlimitedReturnUrl(sanitizeConsoleReturnPath(UNLIMITED_RETURN_PATHS.portal)) })
        .then((res) => {
          if (closed) return;
          const url = res?.portal_url || '';
          if (!isSafeStripePortalUrl(url)) throw new Error('The billing portal returned an unexpected link.');
          window.location.assign(url);
        })
        .catch((err) => {
          if (closed) return;
          sayUnlimited(formatUnlimitedSubscriptionError(err, 'Could not open the billing portal.'), true);
          setUnlimitedBusy(false);
        });
      return true;
    }
    return false;
  }

  const onRootClick = (e) => {
    if (handleUnlimitedClick(e)) return;
    if (e.target.closest('[data-open-unlimited]')) {
      navigate?.('unlimited');
      return;
    }
    if (e.target.closest('[data-open-billing]')) {
      navigate?.('balance');
      return;
    }
    const billingTab = e.target.closest('[data-billing-tab]');
    if (billingTab) {
      showBillingTab(billingTab.dataset.billingTab);
      return;
    }
    const retryBal = e.target.closest('[data-retry-balance], [data-pass-retry-balance]');
    if (retryBal) {
      if (retryBal.hasAttribute('data-retry-balance')) {
        retryBal.hidden = true;
        sayPayLoad('Refreshing balance…');
      } else {
        retryBal.disabled = true;
        prefilledPlanShortfallKey = '';
        sayPass('Refreshing balance…');
      }
      refreshAll().finally(() => {
        if (closed) return;
        retryBal.disabled = false;
        if (el('pass-status').textContent === 'Refreshing balance…') sayPass('');
        paintConfirmBar();
      });
      return;
    }
    const scrollAddFunds = e.target.closest('[data-pass-scroll-add-funds]');
    if (scrollAddFunds) {
      showAddBalance();
      focusDepositField();
      return;
    }
    const payRailBtn = e.target.closest('[data-pass-pay-rail]');
    if (payRailBtn) {
      stripeSuccessTimedOut = false;
      const targetRail = payRailBtn.dataset.passPayRail;
      if (targetRail === DEPOSIT_RAIL_STRIPE && !stripeMeta.enabled) {
        sayStripe('Card checkout is not enabled on this account right now.', true);
        return;
      }
      if (targetRail === DEPOSIT_RAIL_TRON && !isTronRailEnabled(lastBalance)) {
        sayTron('Tron USDT deposits are not enabled on this account right now.', true);
        return;
      }
      const tierObj = resolveTierObj(pendingConfirmTierId || requestedPlanId);
      if (!tierObj) {
        sayPass('Could not resolve the selected plan right now. Refresh status or pick a plan above.', true);
        return;
      }
      requestedPlanId = tierObj.id;
      savePendingPlan(tierObj.id);
      const { uncommittedUsd } = parsePlanSummary(lastPlan);
      const shortfall = computeShortfallUsd(tierObj.priceUsd, uncommittedUsd);
      const railActions = shortfall > 0
        ? resolvePlanShortfallRailActions({ shortfallUsd: shortfall, balance: lastBalance, stripeMeta })
        : [];
      const chosen = railActions.find((a) => a.rail === targetRail);
      if (shortfall > 0) applyDepositPrefill(shortfall);
      selectDepositRail(targetRail);
      if (tierObj.id === UNLIMITED_PLAN.id) {
        unlState.depositRail = targetRail;
        rememberUnlimitedDeposit(targetRail);
        paintConfirmBar();
      }
      if (isUnlimitedMode) {
        if (tierObj.id === UNLIMITED_PLAN.id) {
          handoffUnlimitedToBalance(targetRail);
          return;
        }
        navigate?.('balance');
        return;
      }
      showAddBalance();
      if (targetRail === DEPOSIT_RAIL_TRON && chosen) {
        sayTron(`Send at least ${formatUsd(chosen.amountUsd)} USDT to cover ${tierObj.name}${chosen.note ? ` (${chosen.note})` : ''}.`);
      }
      focusDepositField();
      return;
    }
    if (e.target.closest('[data-payg-promo-toggle]')) {
      paygPromo.open = true;
      syncPaygPromoUi();
      el('payg-promo-input')?.focus?.();
      return;
    }
    if (e.target.closest('[data-payg-promo-apply]')) {
      applyPaygPromo(el('payg-promo-input')?.value || paygPromo.code);
      return;
    }
    if (e.target.closest('[data-payg-promo-clear]')) {
      paygPromo.gen += 1;
      paygPromo.checking = false;
      stripeCheckoutKey = '';
      syncSharedPromoCode('');
      syncPaygPromoUi();
      repaintUnlimited();
      return;
    }
    const cancelClaimBtn = e.target.closest('[data-promo-cancel-claim]');
    if (cancelClaimBtn && !promoClaimBusy) {
      const claimId = cancelClaimBtn.dataset.promoCancelClaim;
      promoClaimBusy = true;
      paintActivePromos();
      syncPaygPromoUi();
      cancelCryptoPromoClaim(claimId)
        .then(() => {
          if (closed) return;
          activePromoClaims = activePromoClaims.filter((c) => c.claim_id !== claimId);
          paygPromo.result = null;
          paygPromo.error = '';
          toast?.('Pending promo claim cancelled.');
        })
        .catch((err) => {
          if (closed) return;
          sayPaygPromo(formatPromoError(err, 'Could not cancel promo claim.'), 'err');
        })
        .finally(() => {
          if (closed) return;
          promoClaimBusy = false;
          paintActivePromos();
          syncPaygPromoUi();
        });
      return;
    }
    const railTab = e.target.closest('[data-rail-tab]');
    if (railTab) {
      selectDepositRail(railTab.dataset.railTab);
      followDepositRail();
      el('pay-head-title').focus({ preventScroll: true });
      return;
    }
    const switchRail = e.target.closest('[data-switch-rail]');
    if (switchRail) {
      selectDepositRail(switchRail.dataset.switchRail);
      followDepositRail();
      el('pay-head-title').focus({ preventScroll: true });
      return;
    }
    const stripePreset = e.target.closest('[data-stripe-preset]');
    if (stripePreset) {
      const input = root.querySelector('#stripe-amount');
      const changed = input && input.value !== stripePreset.dataset.stripePreset;
      if (input) input.value = stripePreset.dataset.stripePreset;
      root.querySelectorAll('[data-stripe-preset]').forEach((c) => c.classList.toggle('active', c === stripePreset));
      if (changed) clearStaleStripePromoPreview();
      return;
    }
    const preset = e.target.closest('[data-preset]');
    if (preset) {
      amountInput.value = preset.dataset.preset;
      root.querySelectorAll('[data-preset]').forEach((c) => c.classList.toggle('active', c === preset));
      return;
    }
    if (e.target.closest('[data-prepaid]')) {
      handleCreatePrepaid();
      return;
    }
    const showWithdrawBtn = e.target.closest('[data-show-withdraw]');
    if (showWithdrawBtn) {
      if (!lastSummary && lastSummaryError) {
        if (summaryRetryInFlight) return;
        summaryRetryInFlight = true;
        showWithdrawBtn.disabled = true;
        getPayoutSummary()
          .then((sum) => {
            if (closed) return;
            paintSummary(sum);
            withdrawShown = true;
            syncWithdrawPanel();
            el('withdraw-panel').open = true;
            root.querySelector('#withdraw-title').focus();
          })
          .catch((err) => {
            if (closed || lastSummary) return;
            lastSummaryError = err || new Error('Reload to try again.');
            syncWithdrawPanel();
            el('payout-load-error').textContent = formatPayoutSummaryError(lastSummaryError);
          })
          .finally(() => {
            summaryRetryInFlight = false;
            if (!closed) showWithdrawBtn.disabled = false;
          });
        return;
      }
      withdrawShown = true;
      syncWithdrawPanel();
      el('withdraw-panel').open = true;
      root.querySelector('#withdraw-title').focus();
      return;
    }
    if (e.target.closest('[data-open-affiliates]')) {
      navigate?.('affiliates');
      return;
    }
    if (e.target.closest('[data-pay-change], [data-dep-more]')) {
      choosePayment();
      return;
    }
    if (e.target.closest('[data-dep-start]')) {
      navigate?.('chat');
      return;
    }
    if (e.target.closest('[data-dep-support]')) {
      depositStep('other_network');
      navigate?.('support');
      return;
    }
    const depCopy = e.target.closest('[data-dep-copy]');
    if (depCopy) {
      copyDepositAddress(depCopy);
      return;
    }
    const depToggle = e.target.closest('[data-dep-help], [data-dep-wallet]');
    if (depToggle) {
      toggleDepositBox(depToggle);
      return;
    }
    if (e.target.closest('[data-copy-bound]')) {
      copyText(el('bound-wallet').textContent.trim(), el('copy-bound'));
      return;
    }
    if (e.target.closest('[data-fill-max]') && lastSummary) {
      withdrawInput.value = formatUsdAmount(lastSummary.total_withdrawable_usdc || 0);
      return;
    }
    const pickedValue = pickTierValue(tierValue, e.target);
    if (pickedValue) {
      paintTierValue(root, pickedValue, tierValue);
      tierValue = pickedValue;
      return;
    }
    const memberDepBtn = e.target.closest('[data-member-deposit-usd]');
    if (memberDepBtn) {
      const usd = Number(memberDepBtn.dataset.memberDepositUsd);
      const tierId = String(memberDepBtn.dataset.memberDepositTier || '').trim().toLowerCase();
      if (Number.isFinite(usd) && usd > 0) {
        const memberStatus = parseMemberTierStatus(lastPlan, memberCatalogFor(lastPlan));
        const mTier = memberStatus.tiers.find((t) => t.id === tierId);
        const prefill = applyDepositPrefill(usd);
        const railsLabel = describeAcceptedDepositRails(lastBalance);
        const clampNote = stripeMeta?.enabled && prefill.stripeClampedToMin
          ? ` Card min is ${formatUsd(stripeMeta.minTopupUsd)}; Base USDC accepts ${formatUsd(usd)}.`
          : '';
        sayPass(
          mTier
            ? `Prefilled ${formatUsd(usd)} (${railsLabel}) below for ${mTier.name} (${mTier.discountLabel} off ${memberStatus.models.length} models). Tier unlocks automatically once the deposit credits.${clampNote}`
            : `Prefilled ${formatUsd(usd)} (${railsLabel}) below. Member tiers unlock automatically once the deposit credits.${clampNote}`,
        );
        showAddBalance();
        focusDepositField();
      }
      return;
    }
    if (e.target.closest('[data-upgrade-pick-topup]')) {
      showTopup(SUGGESTED_TOPUP_USD);
      return;
    }
    const subBtn = e.target.closest('[data-pass-subscribe]');
    if (subBtn && !subBtn.disabled && !planInFlight) {
      stripeSuccessTimedOut = false;
      const tierId = subBtn.dataset.passSubscribe;
      const tierObj = resolveTierObj(tierId);
      if (!tierObj) return;
      if (tierId === UNLIMITED_PLAN.id) unlState.balanceIntent = true;
      unlState.depositRail = '';
      unlState.paidBase = null;
      if (pendingConfirmTierId !== tierId || !pendingIdempotencyKey) {
        pendingIdempotencyKey = nextIdempotencyKey();
      }
      pendingConfirmTierId = tierId;
      const { uncommittedUsd } = parsePlanSummary(lastPlan);
      const shortfall = computeShortfallUsd(tierObj.priceUsd, uncommittedUsd);
      if (shortfall > 0) {
        requestedPlanId = tierId;
        savePendingPlan(tierId);
        applyDepositPrefill(shortfall);
        const passRail = subBtn.dataset.passRail;
        if (passRail) {
          // The bar says it all: keep the refresh from adding its deposit message.
          unlState.depositRail = passRail;
          rememberUnlimitedDeposit(passRail);
          // The link that led here must not start its own flow after a reload.
          try {
            const url = new URL(window.location.href);
            ['plan', 'mode', 'billing', 'payment', 'go'].forEach((k) => url.searchParams.delete(k));
            window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
          } catch {}
          prefilledPlanShortfallKey = `${tierId}:${shortfall}`;
          sayPass('');
          paintConfirmBar();
          if (isUnlimitedMode) {
            handoffUnlimitedToBalance(passRail);
            return;
          }
          selectDepositRail(passRail);
          showBillingTab('add');
          showUnlimitedConfirmBar();
          return;
        }
        const railsLabel = describeAcceptedDepositRails(lastBalance);
        sayPass(
          tierId === 'unlimited'
            ? `Deposit ${formatUsd(shortfall)} more (${railsLabel}) below to activate ${UNLIMITED_PLAN.name} (${formatUsd(uncommittedUsd)} available of ${formatUsd(tierObj.priceUsd)} required).`
            : `Deposit ${formatUsd(shortfall)} more (${railsLabel}) below to activate ${tierObj.name} (${formatUsd(uncommittedUsd)} available of ${formatUsd(tierObj.priceUsd)} required).`,
          true,
        );
      } else {
        sayPass('');
      }
      paintConfirmBar();
      if (tierId === UNLIMITED_PLAN.id) showUnlimitedConfirmBar();
      return;
    }
    const confirmCancelBtn = e.target.closest('[data-pass-confirm-cancel]');
    if (confirmCancelBtn && !planInFlight) {
      clearStripePollTimers();
      stripeSuccessPending = false;
      stripeSuccessTimedOut = false;
      prefilledPlanShortfallKey = '';
      pendingConfirmTierId = '';
      pendingIdempotencyKey = '';
      unlState.balanceIntent = false;
      unlState.depositRail = '';
      unlState.paidBase = null;
      clearRequestedPlan();
      paintConfirmBar();
      sayPass('');
      if (!isUnlimitedMode) {
        wantedDepositUsd = 0;
        sayTron('');
        paintDepositPanels();
      }
      return;
    }
    const confirmSubmitBtn = e.target.closest('[data-pass-confirm-submit]');
    if (confirmSubmitBtn && !confirmSubmitBtn.disabled && !planInFlight && pendingConfirmTierId) {
      const tierId = pendingConfirmTierId;
      const tierObj = resolveTierObj(tierId);
      if (!pendingIdempotencyKey) {
        pendingIdempotencyKey = nextIdempotencyKey();
      }
      const idempotencyKey = pendingIdempotencyKey;
      setPlanBusy(true);
      sayPass(`Activating ${tierObj?.name || tierId}…`);
      subscribePlan(tierId, { autoRenew: false, idempotencyKey, agents: tierId === 'unlimited' ? tierObj?.agents : 0 })
        .then(async (res) => {
          pendingConfirmTierId = '';
          pendingIdempotencyKey = '';
          clearRequestedPlan();
          planInFlight = false;
          paintPlan(res);
          const chargedUsd = tierId === 'unlimited'
            ? Number(tierObj?.priceUsd ?? UNLIMITED_PLAN.priceUsd ?? 0)
            : 0;
          trackPlanActivated({
            planId: tierId,
            paymentType: 'balance',
            planPrice: chargedUsd > 0 ? chargedUsd : undefined,
          });
          if (tierId === 'unlimited') {
            sayPass(`${UNLIMITED_PLAN.name} active on ${UNLIMITED_PLAN.modelName} (${tierObj.maxConcurrentSlots} concurrent slots).`);
            toast?.(`${UNLIMITED_PLAN.name} activated.`);
          } else {
            const serverTierId = String(res?.subscription?.tier || '').trim().toLowerCase();
            const activeTierLabel = serverTierId
              ? (WHOLESALE_TIERS.find((t) => t.id === serverTierId)?.name || serverTierId)
              : (tierObj?.name || 'Member Tier');
            sayPass(`${activeTierLabel} active. 100% of your committed deposit remains spendable as non-expiring universal credits.`);
            toast?.(`${activeTierLabel} activated.`);
          }
          await refreshAll();
        })
        .catch(async (err) => {
          if (closed) return;
          const { uncommittedUsd } = parsePlanSummary(lastPlan);
          const formatted = formatPlanSubscribeError(err, tierObj, lastBalance, uncommittedUsd);
          if (formatted.shortfallUsd > 0) {
            applyDepositPrefill(formatted.shortfallUsd);
          }
          if (formatted.clearPending) {
            pendingConfirmTierId = '';
            pendingIdempotencyKey = '';
          }
          sayPass(formatted.message, true);
          if (formatted.refreshCatalog) {
            clearRequestedPlan();
            try {
              await refreshAll();
            } finally {
              if (!closed) setPlanBusy(false);
            }
            if (closed) return;
            showAddBalance();
            return;
          }
          setPlanBusy(false);
        });
      return;
    }
    const cancelPassBtn = e.target.closest('[data-pass-cancel]');
    if (cancelPassBtn && !cancelPassBtn.disabled && !planInFlight) {
      setPlanBusy(true);
      sayPass('Saving auto-renew preference…');
      cancelPlanAutoRenew()
        .then(async (res) => {
          clearRequestedPlan();
          planInFlight = false;
          paintPlan(res);
          sayPass('Auto-renew preference turned off. Your legacy 30-day plan stays active until period end and all credits never expire.');
          toast?.('Plan auto-renew turned off.');
          await refreshAll();
        })
        .catch((err) => {
          sayPass(err?.message || 'Could not update auto-renew preference.', true);
          setPlanBusy(false);
        });
    }
  };
  root.addEventListener('click', onRootClick);

  const onRootChange = (e) => {
    if (!e.target.matches?.('[data-unl-method]')) return;
    unlState.method = e.target.value;
    // Only a card can pay yearly.
    if (unlState.kind === 'annual' && unlState.method !== 'card') unlState.kind = 'monthly';
    // From a yearly link nothing was picked yet, so name the kind as well.
    if (!unlState.kind) unlState.kind = unlState.method === 'card' ? shownUnlimitedKind() : 'monthly';
    sayUnlimited('');
    repaintUnlimited();
    if (unlState.method === 'card' && unlPromo.code && unlPromo.result?.mode && unlState.kind !== 'trial' && unlPromo.result.mode !== unlState.kind) {
      validateUnlPromo({ code: unlPromo.code, mode: unlState.kind, seats: unlState.seats });
    }
    root.querySelector('[data-unl-method]:checked')?.focus({ preventScroll: true });
  };
  root.addEventListener('change', onRootChange);

  el('deposit-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = el('wallet-send');
    btn.disabled = true;
    try {
      await sendFromWallet();
    } catch (err) {
      sayDeposit(normalizeWalletError(err), true);
    }
    btn.disabled = false;
  });

  // Opens one of the two boxes under the address and closes the other.
  function toggleDepositBox(link) {
    const panel = link.closest('[data-rail-panel]');
    const opening = link.getAttribute('aria-expanded') !== 'true';
    const isHelp = link.hasAttribute('data-dep-help');
    for (const [name, box] of [['help', '[data-dep-find]'], ['wallet', '[data-deposit-form]']]) {
      const on = opening && link.hasAttribute(`data-dep-${name}`);
      panel.querySelector(`[data-dep-${name}]`)?.setAttribute('aria-expanded', String(on));
      const boxEl = panel.querySelector(box);
      if (boxEl) boxEl.hidden = !on;
    }
    if (!opening) return;
    depositStep(isHelp ? 'help_opened' : 'wallet_opened');
    panel.querySelector(isHelp ? '[data-dep-tx]' : '#deposit-amount').focus({ preventScroll: true });
  }

  async function copyDepositAddress(btn) {
    const panel = btn.closest('[data-rail-panel]');
    const rail = panel.dataset.railPanel;
    const addrEl = panel.querySelector('[data-dep-address]');
    const address = addrEl.dataset.shown;
    if (!address) {
      if (rail === DEPOSIT_RAIL_TRON) ensureTronDepositAddress();
      else ensureBaseAddressIntent();
      return;
    }
    const warning = panel.querySelector('[data-dep-warning]');
    const { net } = DEPOSIT_COINS[rail];
    try {
      await navigator.clipboard.writeText(address);
    } catch {
      window.getSelection()?.selectAllChildren(addrEl);
      warning.textContent = `Your browser blocked copying. The address is selected: copy it, then choose ${net} as the network.`;
      return;
    }
    btn.textContent = 'Copied';
    setTimeout(() => { btn.textContent = 'Copy address'; }, 2000);
    warning.textContent = `Now choose ${net} as the network in your wallet or exchange.`;
    depositStep('copied', rail);
  }

  async function findDeposit(form) {
    const rail = form.closest('[data-rail-panel]').dataset.railPanel;
    const isTron = rail === DEPOSIT_RAIL_TRON;
    const statusEl = form.querySelector('[data-dep-find-status]');
    const say = (msg, isErr = false) => {
      statusEl.textContent = msg;
      statusEl.classList.toggle('err', isErr);
    };
    const input = form.querySelector('[data-dep-tx]');
    const txHash = parseDepositTxId(rail, input.value);
    if (!txHash) {
      depositStep('not_found', rail);
      say(DEPOSIT_COINS[rail].badTxId, true);
      return;
    }
    const btn = form.querySelector('[data-dep-find-btn]');
    btn.disabled = true;
    try {
      say('Looking for your payment…');
      const useDedicated = isBaseHDRailEnabled(lastBalance, activeAddressIntent);
      const res = isTron
        ? await submitDepositTx({ rail: DEPOSIT_RAIL_TRON, txHash })
        : await submitDepositTx({
          intentId: useDedicated ? '' : (activeAddressIntent?.id || ''),
          txHash,
        });
      if (closed) return;
      if (res.pending) {
        const conf = Number.isFinite(Number(res.confirmations)) && Number.isFinite(Number(res.min_confirmations))
          ? ` ${res.confirmations} of ${res.min_confirmations} confirmations.`
          : '';
        say(`It is not confirmed yet.${conf} We add it as soon as it is.`);
        return;
      }
      const credited = Number(res.credited_usdt || res.credited_usdc || 0);
      const bonusNote = Number(res.referral_bonus_usdc || 0) > 0
        ? ` (+${formatUsd(res.referral_bonus_usdc)} first-deposit referral bonus)`
        : '';
      say(`${formatUsd(credited)} added${bonusNote}.`);
      const intentId = isTron ? tronIntent?.id : (!useDedicated && activeAddressIntent?.id);
      const purchaseId = intentId || res.intent_id || '';
      if (purchaseId) {
        trackDirectPurchase({
          transactionId: purchaseId,
          value: credited,
          paymentType: isTron ? 'tron_usdt' : 'base_usdc',
        });
      }
      input.value = '';
      await refreshAll();
      if (bonusNote) toast?.(`${formatUsd(credited)} added${bonusNote}`);
    } catch (err) {
      depositStep('not_found', rail);
      say(err?.message || 'We could not find this payment.', true);
    } finally {
      btn.disabled = false;
    }
  }

  root.querySelectorAll('[data-dep-find]').forEach((form) => form.addEventListener('submit', (e) => {
    e.preventDefault();
    findDeposit(form);
  }));

  el('bind-wallet')?.addEventListener('click', async () => {
    const btn = el('bind-wallet');
    btn.disabled = true;
    try {
      await bindBaseWallet();
    } catch (err) {
      sayWithdraw(normalizeWalletError(err), true);
    }
    btn.disabled = false;
  });

  el('withdraw-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!lastSummary?.bound_wallet?.wallet_address) {
      sayWithdraw('Bind your Base withdrawal wallet via EIP-712 first.', true);
      return;
    }
    const amt = withdrawInput.value.trim();
    try {
      const units = usdcToUnits(amt);
      const minUnits = BigInt(lastSummary.min_withdrawal_credits || 1_000_000);
      const availUnits = BigInt(lastSummary.total_withdrawable_credits || 0);
      if (units < minUnits) {
        sayWithdraw(`Minimum withdrawal is ${formatUsd(Number(minUnits) / 1_000_000)} USDC.`, true);
        return;
      }
      if (units > availUnits) {
        sayWithdraw('Amount exceeds withdrawable Base USDC balance.', true);
        return;
      }
    } catch (err) {
      sayWithdraw(err.message, true);
      return;
    }
    pendingWithdrawAmount = amt;
    el('review-details').innerHTML = `
      <div class="wb-row"><span>Withdraw amount</span><strong>${formatUsd(amt)} USDC</strong></div>
      <div class="wb-row"><span>Network</span><strong>Base (Chain ID 8453)</strong></div>
      <div class="wb-row"><span>To wallet</span><code>${esc(lastSummary.bound_wallet.wallet_address)}</code></div>
      <div class="wb-row"><span>Network fee</span><strong style="color:var(--color-positive);">$0.00 (On us)</strong></div>
      <div class="wb-row total"><span>You receive</span><strong>${formatUsd(amt)} Base USDC</strong></div>
    `;
    el('withdraw-modal').hidden = false;
  });

  el('cancel-withdraw')?.addEventListener('click', () => {
    el('withdraw-modal').hidden = true;
  });

  el('confirm-withdraw')?.addEventListener('click', async () => {
    const btn = el('confirm-withdraw');
    btn.disabled = true;
    try {
      const res = await requestUSDCWithdrawal(pendingWithdrawAmount);
      el('withdraw-modal').hidden = true;
      sayWithdraw(`Submitted withdrawal ${res.withdrawal?.id || ''} (${formatUsd(res.total_usdc)} Base USDC).`);
      toast?.(`Submitted ${formatUsd(res.total_usdc)} Base USDC withdrawal.`);
      withdrawInput.value = '';
      await refreshAll();
    } catch (err) {
      sayWithdraw(err?.message || 'Withdrawal failed.', true);
      el('withdraw-modal').hidden = true;
    }
    btn.disabled = false;
  });

  // ---- Stripe Card Top-Up & Auto-Recharge (SPEC-052-R008) ----
  const stripeForm = el('stripe-form');
  const stripeAmountInput = root.querySelector('#stripe-amount');
  const stripeSavePmInput = el('stripe-save-pm');
  stripeAmountInput?.addEventListener('input', () => {
    const v = Number(stripeAmountInput.value);
    root.querySelectorAll('[data-stripe-preset]').forEach((c) => {
      c.classList.toggle('active', Number(c.dataset.stripePreset) === v);
    });
    clearStaleStripePromoPreview();
  });

  stripeForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (stripeCheckoutBusy || !stripeMeta.enabled) return;
    if (currentKeyLocked) {
      sayStripe(formatStripeError({ code: 'key_budget_locked' }), true);
      return;
    }
    if (stripeMeta.disputeFrozen || stripeMeta.clawbackOwedUsd > 0) {
      sayStripe(formatStripeError({ code: 'stripe_account_frozen' }), true);
      return;
    }
    let amountUsd;
    try {
      amountUsd = validateStripeTopupAmount(stripeAmountInput?.value, stripeMeta);
    } catch (err) {
      sayStripe(err.message, true);
      return;
    }
    const stripePromoCheck = resolveStripeCheckoutPromo({
      promoState: paygPromo,
      rawInput: el('payg-promo-input')?.value ?? null,
    });
    if (!stripePromoCheck.ok) {
      sayStripe(stripePromoCheck.error, true);
      return;
    }
    const appliedPromo = stripePromoCheck.promoCode;
    stripeCheckoutBusy = true;
    paintStripeCardState();
    sayStripe('Opening Stripe Checkout…');
    try {
      const intentKey = `${amountUsd}:${stripeSavePmInput?.checked ? 1 : 0}:${appliedPromo}`;
      if (stripeCheckoutKey.split('|')[0] !== intentKey) {
        stripeCheckoutKey = `${intentKey}|${nextIdempotencyKey()}`;
      }
      trackBeginCheckout({
        itemId: 'balance_topup',
        value: amountUsd,
        paymentType: 'card',
        coupon: appliedPromo || undefined,
      });
      const res = await createStripeCheckout({
        amountUsd,
        savePaymentMethod: Boolean(stripeSavePmInput?.checked),
        promoCode: appliedPromo,
        idempotencyKey: stripeCheckoutKey.split('|')[1],
      });
      if (closed) return;
      if (!isSafeStripeCheckoutUrl(res?.checkout_url)) {
        throw new Error('Stripe returned an invalid checkout link.');
      }
      if (res?.session_id) {
        savePendingPurchase({
          transactionId: res.session_id,
          itemId: 'balance_topup',
          value: amountUsd,
          paymentType: 'card',
          coupon: appliedPromo || undefined,
        });
      }
      const planToKeep = pendingConfirmTierId || requestedPlanId;
      if (planToKeep) savePendingPlan(planToKeep);
      window.location.assign(res.checkout_url);
    } catch (err) {
      if (closed) return;
      if (err?.status && err.status < 500) stripeCheckoutKey = '';
      stripeCheckoutBusy = false;
      paintStripeCardState();
      const errCode = String(err?.body?.error?.code || err?.code || '').toLowerCase();
      sayStripe(errCode.startsWith('promo_') ? formatPromoError(err, 'Could not start Stripe Checkout.') : formatStripeError(err, 'Could not start Stripe Checkout.'), true);
    }
  });

  const arForm = el('ar-form');
  const arEnabledInput = el('ar-enabled');
  const arTriggerInput = root.querySelector('#ar-trigger');
  const arRechargeInput = root.querySelector('#ar-recharge');
  const arCapInput = root.querySelector('#ar-monthly-cap');
  const sayAr = (msg, isErr = false) => {
    const target = el('ar-status');
    if (!target) return;
    target.textContent = msg || '';
    target.classList.toggle('err', Boolean(isErr));
  };

  function isAutoRechargeFrozen() {
    const d = arState.data;
    return Boolean(d?.disputeFrozen || d?.clawbackOwedUsd > 0 || stripeMeta.disputeFrozen || stripeMeta.clawbackOwedUsd > 0);
  }

  // Repainted when the key's lock state arrives, which can be after the settings.
  function paintCardsOffNotice() {
    const notice = autoRechargeCardsOffNotice(stripeMeta, { enabled: arState.data?.enabled, editable: !currentKeyLocked && !isAutoRechargeFrozen() });
    if (notice) sayAr(notice);
  }

  function showAutoRechargePanel() {
    if (isUnlimitedMode || !el('auto-recharge-panel')) return;
    el('auto-recharge-panel').hidden = !autoRechargePanelVisible(stripeMeta, { enabled: arState.data?.enabled, unavailable: arUnavailable });
  }

  function syncAutoRechargeControls() {
    const d = arState.data;
    const frozen = isAutoRechargeFrozen();
    const editable = arState.ready && !currentKeyLocked && !arBusy && !frozen;
    if (arForm) {
      for (const c of arForm.querySelectorAll('input, button')) {
        c.disabled = !editable || (stripeMeta.accountDisabled && c.type === 'number');
      }
    }
    if (arEnabledInput) {
      const canEnable = Boolean(d?.hasPaymentMethod) && !frozen;
      if (!canEnable && arEnabledInput.checked) arEnabledInput.checked = false;
      arEnabledInput.disabled = !editable || !canEnable;
    }
    const lockedHint = el('ar-locked-hint');
    if (lockedHint) lockedHint.hidden = !currentKeyLocked;
  }

  function paintAutoRecharge(payload) {
    const v = normalizeAutoRechargeView(payload, stripeMeta);
    arState = { ready: true, data: v };
    if (arEnabledInput) arEnabledInput.checked = v.enabled;
    if (arTriggerInput) arTriggerInput.value = v.triggerUsd;
    if (arRechargeInput) arRechargeInput.value = v.rechargeUsd;
    if (arCapInput) arCapInput.value = v.monthlyCapUsd;

    const badge = el('ar-badge');
    const frozen = v.disputeFrozen || v.clawbackOwedUsd > 0 || stripeMeta.disputeFrozen || stripeMeta.clawbackOwedUsd > 0;
    if (badge) {
      if (frozen) {
        badge.textContent = 'Paused (Dispute)';
        badge.className = 'badge err';
      } else if (stripeMeta.accountDisabled && v.enabled) {
        badge.textContent = 'Paused (Cards off)';
        badge.className = 'badge';
      } else if (v.circuitOpen) {
        badge.textContent = 'Paused (Declined)';
        badge.className = 'badge';
      } else if (v.enabled) {
        badge.textContent = 'On';
        badge.className = 'badge pro';
      } else {
        badge.textContent = 'Off';
        badge.className = 'badge';
      }
    }

    const disputeBanner = el('ar-dispute-banner');
    if (disputeBanner) {
      disputeBanner.hidden = !frozen;
      if (frozen) {
        const owed = Math.max(v.clawbackOwedUsd, stripeMeta.clawbackOwedUsd);
        const owedText = owed > 0 ? ` Outstanding clawback balance: ${formatUsd(owed)}.` : '';
        el('ar-dispute-copy').textContent = `Auto-recharge is unavailable while a payment dispute is open.${owedText}`;
      }
    }

    const circuitBanner = el('ar-circuit-banner');
    if (circuitBanner) {
      circuitBanner.hidden = !v.circuitOpen;
      if (v.circuitOpen) {
        const parts = ['Auto-recharge paused automatically after card charge failures.'];
        if (v.lastErrorCode) parts.push(`Last error: ${v.lastErrorCode}.`);
        if (v.consecutiveFailures > 0) parts.push(`Consecutive failures: ${v.consecutiveFailures}.`);
        if (v.cooldownUntil) parts.push(`Cooldown until ${new Date(v.cooldownUntil).toLocaleString()}.`);
        parts.push('Complete a card top-up with "Save card for auto-recharge" checked or re-enable once your card is ready.');
        el('ar-circuit-copy').textContent = parts.join(' ');
      }
    }

    const cardSummary = el('ar-card-summary');
    if (cardSummary) {
      if (v.hasPaymentMethod) {
        const brandLabel = v.cardBrand ? v.cardBrand.charAt(0).toUpperCase() + v.cardBrand.slice(1) : 'Card';
        const last4Label = v.cardLast4 ? ` ending in ${v.cardLast4}` : ' on file';
        cardSummary.textContent = `Saved payment method: ${brandLabel}${last4Label}`;
      } else {
        cardSummary.textContent = 'No saved card yet. Complete a card top-up with "Save card for auto-recharge" checked first.';
      }
    }

    const monthlySummary = el('ar-monthly-summary');
    if (monthlySummary) {
      const periodSuffix = v.monthlyPeriod ? ` (${v.monthlyPeriod} UTC)` : '';
      monthlySummary.textContent = `${formatUsd(v.monthlySpentUsd)} of ${formatUsd(v.monthlyCapUsd)} monthly cap used${periodSuffix}`;
    }

    if (v.lastRechargedAt) {
      sayAr(`Last auto-recharge: ${new Date(v.lastRechargedAt).toLocaleString()}.`);
    } else {
      sayAr('');
    }
    paintCardsOffNotice();
    syncAutoRechargeControls();
    // Also after a save: with cards off, the panel closes once it is off.
    showAutoRechargePanel();
  }

  async function loadAutoRecharge() {
    if (isUnlimitedMode || !(stripeMeta.enabled || stripeMeta.accountDisabled) || !stripeMeta.autoRechargeSupported || arLoading || arUnavailable) return;
    arLoading = true;
    try {
      const payload = await getAutoRecharge();
      if (closed) return;
      arLoaded = true;
      paintAutoRecharge(payload);
    } catch (err) {
      if (closed) return;
      if (featureUnavailable(err)) {
        arUnavailable = true;
        el('auto-recharge-panel').hidden = true;
        return;
      }
      arLoaded = false;
      arState = { ready: false, data: null };
      syncAutoRechargeControls();
      sayAr(formatStripeError(err, 'Could not load auto-recharge settings.'), true);
    } finally {
      arLoading = false;
    }
  }

  arForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (arBusy || !arState.ready || currentKeyLocked || isAutoRechargeFrozen()) return;
    let patch;
    try {
      patch = buildAutoRechargePatch({
        enabled: Boolean(arEnabledInput?.checked),
        triggerUsd: arTriggerInput?.value,
        rechargeUsd: arRechargeInput?.value,
        monthlyCapUsd: arCapInput?.value,
      }, stripeMeta);
    } catch (err) {
      sayAr(err.message, true);
      return;
    }
    arBusy = true;
    syncAutoRechargeControls();
    sayAr('Saving auto-recharge settings…');
    try {
      const res = await updateAutoRecharge(patch);
      if (closed) return;
      paintAutoRecharge(res);
      sayAr(res.enabled ? 'Auto-recharge enabled and saved.' : 'Auto-recharge settings saved.');
      toast?.('Auto-recharge settings saved.');
    } catch (err) {
      if (closed) return;
      sayAr(formatStripeError(err, 'Could not update auto-recharge settings.'), true);
    } finally {
      arBusy = false;
      if (!closed) syncAutoRechargeControls();
    }
  });

  // ---- Low-balance alert (SPEC-052-R007) ----
  // The panel stays hidden until GET /v1/balance/alerts answers, so a gateway
  // that does not serve it yet shows nothing. The form is editable only after
  // a load succeeded, so a failed load can never save an empty alert over a
  // real one, and only for a key that is not budget-locked.
  let alertState = { ready: false, locked: false, hasUrl: false };
  let alertBusy = false;
  const alertForm = el('alert-form');
  const alertThreshold = root.querySelector('#alert-threshold');
  const alertUrl = root.querySelector('#alert-url');
  const alertEnabled = el('alert-enabled');
  const sayAlert = (msg, isErr = false) => {
    const status = el('alert-status');
    status.textContent = msg || '';
    status.classList.toggle('err', Boolean(isErr));
  };

  function syncAlertControls() {
    const editable = alertState.ready && !alertState.locked && !alertBusy;
    for (const c of alertForm.querySelectorAll('input, button')) c.disabled = !editable;
    el('alert-test').disabled = !editable || !alertState.hasUrl;
    el('alert-rotate').disabled = !editable || !alertState.hasUrl;
  }

  function paintAlert(payload, keyLocked) {
    const v = alertView(payload);
    alertState = { ready: true, locked: v.masked || keyLocked, hasUrl: Boolean(v.webhookUrl) };
    alertThreshold.value = v.thresholdUsdc;
    alertUrl.value = v.masked ? '' : v.webhookUrl;
    alertUrl.placeholder = v.masked ? 'Webhook set (hidden for this key)' : 'https://example.com/hooks/malibu';
    alertEnabled.checked = v.enabled;
    el('alert-badge').textContent = v.enabled ? 'On' : 'Off';
    el('alert-badge').classList.toggle('pro', v.enabled);
    el('alert-locked').hidden = !alertState.locked;
    syncAlertControls();
    const last = describeAlertResult(v.lastResult);
    if (last) {
      const at = v.lastAttemptAt || v.lastSentAt;
      sayAlert(`Last delivery: ${last}${at ? ` (${new Date(at).toLocaleString()})` : ''}.`, !/^HTTP 2/.test(last));
    } else {
      sayAlert('');
    }
  }

  // The once-shown secret stays visible until a new one replaces it or the
  // webhook (and so its secret) is removed; a later save never hides it.
  function showSecret(res) {
    const box = el('alert-secret');
    const value = el('alert-secret-value');
    if (res?.signing_secret) {
      value.textContent = res.signing_secret;
      box.hidden = false;
    } else if (res?.secret_set === false) {
      value.textContent = '';
      box.hidden = true;
    }
  }

  function applyKeyLock() {
    if (!currentKeyLocked) return;
    if (!railPicked && activeDepositRail === DEPOSIT_RAIL_STRIPE) selectDepositRail(DEPOSIT_RAIL_BASE, { open: false });
    repaintUnlimited();
  }

  async function loadAlert() {
    if (isUnlimitedMode) return;
    try {
      const [payload, keys] = await Promise.all([getBalanceAlert(), listApiKeys().catch(() => null)]);
      if (closed) return;
      currentKeyLocked = keysView(keys).locked;
      applyKeyLock();
      paintStripeCardState();
      paintCardsOffNotice();
      syncAutoRechargeControls();
      paintAlert(payload, currentKeyLocked);
      el('alert-panel').hidden = false;
    } catch (err) {
      if (closed) return;
      const keys = await listApiKeys().catch(() => null);
      if (closed) return;
      currentKeyLocked = keysView(keys).locked;
      applyKeyLock();
      paintStripeCardState();
      paintCardsOffNotice();
      syncAutoRechargeControls();
      if (featureUnavailable(err)) return;
      alertState = { ready: false, locked: false, hasUrl: false };
      syncAlertControls();
      el('alert-panel').hidden = false;
      sayAlert(`${err?.message || 'Could not load the balance alert.'} Reload the page to try again.`, true);
    }
  }

  async function runAlertAction(action) {
    if (alertBusy || !alertState.ready || alertState.locked) return;
    alertBusy = true;
    syncAlertControls();
    try {
      await action();
    } finally {
      alertBusy = false;
      if (!closed) syncAlertControls();
    }
  }

  async function submitAlert(rotateSecret) {
    let body;
    try {
      body = alertBody({
        thresholdUsdc: alertThreshold.value,
        webhookUrl: alertUrl.value,
        enabled: alertEnabled.checked,
        rotateSecret,
      });
    } catch (err) {
      sayAlert(err.message, true);
      return;
    }
    await runAlertAction(async () => {
      try {
        const res = await saveBalanceAlert(body);
        if (closed) return;
        paintAlert(res, alertState.locked);
        showSecret(res);
        const off = res.enabled !== true && res.webhook_url ? ' The alert is off; tick "Send the alert" to turn it on.' : '';
        sayAlert(res.signing_secret ? `Saved. Copy the new signing secret below; it is shown once.${off}` : `Alert saved.${off}`);
        toast?.('Balance alert saved.');
      } catch (err) {
        sayAlert(err?.message || 'Could not save the balance alert.', true);
      }
    });
  }

  // Adding a first webhook turns the alert on, so it is not saved off by
  // accident; the box can still be unticked.
  let autoEnabled = false;
  alertEnabled?.addEventListener('change', () => { autoEnabled = true; });
  alertUrl?.addEventListener('input', () => {
    if (autoEnabled || alertState.hasUrl || !alertUrl.value.trim()) return;
    autoEnabled = true;
    alertEnabled.checked = true;
  });
  alertForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    submitAlert(false);
  });
  el('alert-rotate')?.addEventListener('click', () => {
    if (alertBusy) return;
    if (!confirm('Make a new signing secret? Alerts are signed with it at once, so update your receiver. Unsaved changes in the form are saved too.')) return;
    submitAlert(true);
  });
  el('alert-test')?.addEventListener('click', () => {
    runAlertAction(async () => {
      sayAlert('Sending a test alert…');
      try {
        const res = await testBalanceAlert();
        if (closed) return;
        const result = describeAlertResult(res.result);
        sayAlert(res.delivered ? `Test alert delivered (${result}).` : `Test alert not delivered: ${result || 'no answer'}.`, !res.delivered);
      } catch (err) {
        sayAlert(err?.message || 'Could not send a test alert.', true);
      }
    });
  });
  el('alert-secret-copy')?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(el('alert-secret-value').textContent);
      toast?.('Signing secret copied.');
    } catch {
      toast?.('Could not copy. Select the secret and copy it.', 'error');
    }
  });

  // ---- /console/balance/?topup=<amount> deep link ----
  // Prefills the deposit amount (1 to 1,000 USDC) and brings Add balance into
  // view. Nothing is charged until the buyer confirms in their wallet.
  (() => {
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('topup')) {
        url.searchParams.delete('topup');
        window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
      }
    } catch {}
    if (urlTopup) showTopup(Number(urlTopup));
  })();

  // ---- ?stripe=success / ?stripe=cancel return query params ----
  (() => {
    const stripeReturn = parseStripeReturnParam(window.location.search);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('stripe')) {
        url.searchParams.delete('stripe');
        window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
      }
    } catch {}
    requestedPlanId = applyStripeReturnPlanState({
      stripeReturn,
      requestedPlanId,
      savePendingPlan,
      clearRequestedPlan,
    });
    // A plan link opens the payment list, also while a deposit is awaited.
    showBillingTab(unlState.depositRail && requestedPlanId && !urlPlanId ? 'add' : initialBillingTab({ topup: urlTopup, planId: requestedPlanId, stripeReturn }));
    if (stripeReturn === 'success') {
      consumePendingPurchaseAndTrack();
      stripeSuccessPending = true;
      // The buyer topped up to pay for Unlimited from the balance: go on to the
      // confirm step instead of showing the offer again.
      if (requestedPlanId === UNLIMITED_PLAN.id) {
        unlState.balanceIntent = true;
        unlState.paidBase = Number.isFinite(resumedDeposit?.base) ? resumedDeposit.base : NaN;
      }
      toast?.('Card payment received. Refreshing your balance and plan status…');
      const pollDelaysMs = [3000, 5000, 7000, 10000];
      const runStripePoll = (stepIdx) => {
        stripeReturnTimer = setTimeout(async () => {
          stripeReturnTimer = null;
          if (closed || !stripeSuccessPending) return;
          await refreshAll();
          if (closed || !stripeSuccessPending) return;
          if (!isUnlimitedMode && stepIdx === 0 && stripeMeta.enabled && stripeMeta.autoRechargeSupported) loadAutoRecharge();
          if (stepIdx + 1 < pollDelaysMs.length) {
            runStripePoll(stepIdx + 1);
            return;
          }
          stripeFollowupTimer = setTimeout(async () => {
            stripeFollowupTimer = null;
            if (closed || !stripeSuccessPending) return;
            stripeSuccessPending = false;
            stripeSuccessTimedOut = true;
            prefilledPlanShortfallKey = '';
            if (unlState.paidBase === null) clearPendingPlan();
            await refreshAll();
          }, 0);
        }, pollDelaysMs[stepIdx]);
      };
      runStripePoll(0);
    } else if (stripeReturn === 'cancel') {
      clearPendingPurchase();
      clearStripePollTimers();
      stripeSuccessPending = false;
      stripeSuccessTimedOut = false;
      prefilledPlanShortfallKey = '';
      pendingConfirmTierId = '';
      pendingIdempotencyKey = '';
      unlState.balanceIntent = false;
      unlState.depositRail = '';
      unlState.paidBase = null;
      toast?.('Card top-up cancelled. No charge was made.');
    }
  })();

  // Stripe's notice of a refused trial card can land after the buyer is back,
  // so look again twice. A repaint would drop a promo code being typed.
  let refusedCardTimers = [];
  const stopRefusedCardChecks = () => refusedCardTimers.forEach((t) => clearTimeout(t));
  function checkForRefusedTrialCard() {
    stopRefusedCardChecks();
    refusedCardTimers = [3000, 8000].map((ms) => setTimeout(() => {
      const promoInput = el('unlimited-wrap')?.querySelector('[data-unl-promo-input]');
      const typing = promoInput && (promoInput === document.activeElement || promoInput.value !== (unlPromo.code || ''));
      if (!closed && !unlState.busy && !typing) refreshAll().catch(() => {});
    }, ms));
  }

  // ---- ?checkout=success / ?checkout=cancel from Pass or Unlimited Stripe Checkout ----
  // unlParams is empty on Billing, so a Pass return reads the URL itself.
  const passReturn = urlPassId ? parseUnlimitedFunnelParams(window.location.search).checkout : '';
  if (passReturn) {
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('checkout');
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {}
    if (passReturn === 'success') {
      passState.checkoutPending = true;
      passState.notice = 'Checkout complete. Refreshing your Malibu Pass status…';
      toast?.('Malibu Pass checkout complete.');
      unlReturnTimers = [3000, 8000, 15000].map((ms) => setTimeout(() => {
        if (closed) return;
        if (ms === 15000 && passState.checkoutPending) {
          passState.notice = 'Payment received. Your Pass can take a few minutes to show, so refresh this page and do not pay again. If the last seat sold while you paid, or the card was not accepted, we cancel the Pass and refund you automatically. Questions: team@malibu.tech.';
        }
        refreshAll().catch(() => {});
      }, ms));
    } else {
      passState.notice = 'Checkout cancelled. Nothing was charged.';
    }
  } else if (unlFeatures.cardSubscriptionEnabled && unlParams.checkout) {
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('checkout');
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {}
    if (unlParams.checkout === 'success') {
      consumePendingPurchaseAndTrack();
      sayPass(unlParams.payment === 'wallet' ? UNLIMITED_WALLET_SUCCESS_MESSAGE : UNLIMITED_CHECKOUT_SUCCESS_MESSAGE);
      toast?.('Unlimited Plan checkout complete.');
      unlReturnTimers = [3000, 8000, 15000].map((ms) => setTimeout(() => {
        if (!closed) refreshAll().catch(() => {});
      }, ms));
    } else {
      clearPendingPurchase();
      sayPass('Checkout cancelled. Nothing was charged.');
      checkForRefusedTrialCard();
    }
  }

  // Back from Stripe Checkout can restore this page from the back-forward
  // cache with the card still busy ("Opening secure checkout…"). Clear it.
  const onPageShow = (e) => {
    if (!e.persisted || closed) return;
    if (unlState.busy) setUnlimitedBusy(false);
    stripeCheckoutKey = '';
    removeAutoCheckoutOverlay();
    if (stripeCheckoutBusy) {
      stripeCheckoutBusy = false;
      paintStripeCardState();
    }
    refreshAll().catch(() => {});
    // Only a page restored after leaving it gets here (e.persisted above).
    checkForRefusedTrialCard();
  };
  window.addEventListener('pageshow', onPageShow);

  const onAutoCheckoutPromoClick = (e) => {
    if (!e.target.closest('[data-autocheckout-promo]')) return;
    unlState.autoCheckoutTried = true;
    unlPromo.gen += 1;
    unlPromo.checking = false;
    const isAnnual = unlState.kind === 'annual' || unlParams.mode === 'annual' || unlParams.billing === 'annual';
    unlState.kind = isAnnual ? 'annual' : 'monthly';
    unlPromo.code = unlPromo.code || resolveInitialPromoCode({ search: window.location.search });
    unlPromo.open = true;
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('go');
      window.history.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {}
    removeAutoCheckoutOverlay();
    repaintUnlimited();
    root.querySelector('[data-unl-promo-input]')?.focus?.();
  };
  autoCheckoutOverlay?.addEventListener('click', onAutoCheckoutPromoClick);

  const onRootKeyDown = (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    const tab = step && e.target.closest?.('[role="tab"]');
    if (tab) {
      const tabs = [...tab.closest('[role="tablist"]').querySelectorAll('[role="tab"]')].filter((t) => !t.hidden && !t.disabled);
      const next = tabs[(tabs.indexOf(tab) + step + tabs.length) % tabs.length];
      e.preventDefault();
      next?.click();
      next?.focus();
      return;
    }
    if (e.key !== 'Enter') return;
    if (e.target.matches?.('[data-unl-promo-input]')) {
      e.preventDefault();
      validateUnlPromo({ code: e.target.value, mode: unlState.kind === 'annual' ? 'annual' : 'monthly', seats: unlState.seats });
    } else if (e.target.matches?.('[data-payg-promo-input]')) {
      e.preventDefault();
      applyPaygPromo(e.target.value);
    }
  };
  root.addEventListener('keydown', onRootKeyDown);

  // A deposit sent from an exchange or another app shows up on its own.
  const checkForDeposit = async () => {
    if (closed || document.hidden || planInFlight || stripeSuccessPending) return;
    if (!(unlState.depositRail || unlState.paidBase !== null) || pendingConfirmTierId !== UNLIMITED_PLAN.id) return;
    try {
      const had = parsePlanSummary(lastPlan).uncommittedUsd;
      const plan = await getMyPlan();
      if (closed || planInFlight || plan?.unavailable) return;
      // Repaint only for news: a repaint drops focus and half-typed codes.
      if (parsePlanSummary(plan).uncommittedUsd !== had || parseUnlimitedPlanSummary(plan, lastPlanCatalog).active !== parseUnlimitedPlanSummary(lastPlan, lastPlanCatalog).active
        || parseUnlimitedSubscription(plan).hasSubscription !== parseUnlimitedSubscription(lastPlan).hasSubscription) await refreshAll();
    } catch { /* the next check tries again */ }
  };
  const depositTimer = setInterval(checkForDeposit, 20_000);
  document.addEventListener('visibilitychange', checkForDeposit);

  // After a deposit address was opened, look for the payment every 10 seconds.
  let depositWatchBusy = false;
  const watchOpenDeposit = async () => {
    if (isUnlimitedMode || closed || document.hidden || depositWatchBusy || planInFlight) return;
    if (!depositOpened || !lastBalance) return;
    depositWatchBusy = true;
    try {
      balanceAsked += 1;
      const seq = balanceAsked;
      const b = await getBalance();
      if (closed || !lastBalance || seq < balancePainted) return;
      const paidChanged = b.paid != null && Number(b.paid) !== Number(lastBalance.paid);
      if (b.account_id !== lastBalance.account_id || paidChanged || el('retry-balance')?.hidden === false) {
        await refreshAll();
      } else {
        // Only the status box changes: a full repaint drops half-typed input.
        lastBalance = { ...lastBalance, tron_trc20: b.tron_trc20 };
        paintDepositPanels();
      }
    } catch { /* the next check tries again */ } finally {
      depositWatchBusy = false;
    }
  };
  const depositWatchTimer = setInterval(watchOpenDeposit, 10_000);
  document.addEventListener('visibilitychange', watchOpenDeposit);

  // Another tab signed in, switched or signed out: never leave the old
  // account's deposit address on screen.
  const onKeyChange = () => {
    if (isUnlimitedMode || closed || loadKey() === balanceKey) return;
    balanceKey = loadKey();
    // Answers still on their way belong to the old key.
    balancePainted = balanceAsked + 1;
    forgetDeposits();
    lastBalance = null;
    paintPayStage();
    paintDepositPanels();
    refreshAll();
  };
  window.addEventListener('storage', onKeyChange);

  if (!isUnlimitedMode) syncPaygPromoUi();
  refreshAll();
  if (!isUnlimitedMode) loadAlert();

  return () => {
    closed = true;
    removeAutoCheckoutOverlay();
    window.removeEventListener('pageshow', onPageShow);
    clearInterval(depositTimer);
    document.removeEventListener('visibilitychange', checkForDeposit);
    clearInterval(depositWatchTimer);
    document.removeEventListener('visibilitychange', watchOpenDeposit);
    window.removeEventListener('storage', onKeyChange);
    busyPanel?.destroy();
    autoCheckoutOverlay?.removeEventListener('click', onAutoCheckoutPromoClick);
    root.removeEventListener('click', onRootClick);
    root.removeEventListener('change', onRootChange);
    root.removeEventListener('keydown', onRootKeyDown);
    clearStripePollTimers();
    clearPromoCountdownTimer();
    unlReturnTimers.forEach((t) => clearTimeout(t));
    stopRefusedCardChecks();
  };
}
