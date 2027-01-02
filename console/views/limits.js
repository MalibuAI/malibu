import {
  getUsage, getMyPlan, getPassStatus, listModels, listPublicModels, authMode, saveKey, isInvalidLocalCredential,
  formatTokenCount, quotaPct, loadSettings,
} from '../api.js';
import { invalidLocalKeyRecovery, clearFailedRecovery } from '../credential-state.mjs';
import { listActiveFreeAccessModels, parseFreeAccessAccountStatus, renderDailyFreeModelsPanelHtml } from '../free-access-helpers.mjs';
import { modelDisplayName } from '../../j/network-routability.mjs';
import { buildLimitsCards } from './limits-helpers.mjs';
import { renderPassLimitsPanelHtml } from './pass-panel.mjs';

export const title = 'Limits';

export function mount(root, { navigate, esc, toast, openSignIn, openAccount, onAuthChanged }) {
  root.innerHTML = `
    <div class="home-top-bar">
      <p class="sub">Account rate limits, daily free quota, soft spend alerts, and Pay-As-You-Go headroom.</p>
      <div class="home-top-actions">
        <button class="btn ghost" type="button" data-go="settings">Spend Alert Settings</button>
        <button class="btn" type="button" data-go="balance">+ Add credits</button>
      </div>
    </div>
    <div data-content class="empty">Loading…</div>`;

  const el = root.querySelector('[data-content]');

  async function render() {
    const settings = loadSettings();

    if (authMode() !== 'key') {
      const modelsResp = await listPublicModels().catch(() => listModels().catch(() => null));
      const freeModels = listActiveFreeAccessModels(modelsResp, { displayName: modelDisplayName });
      el.className = '';
      el.innerHTML = `
        <div class="grid">
          <div class="card"><div class="lbl">Anonymous guest</div><div class="val">Demo rate</div><div class="hint">Short session limit per IP</div></div>
          <div class="card"><div class="lbl">Eligible free tier</div><div class="val">1M/day</div><div class="hint">Google, GitHub, active wallets, or $1+ deposit on GLM 5.3 Flash Uncensored</div></div>
          <div class="card"><div class="lbl">Paid balance</div><div class="val">Pay-As-You-Go</div><div class="hint">No daily cap while funded by Card, Base USDC, or Tron USDT</div></div>
        </div>
        ${renderDailyFreeModelsPanelHtml({ models: freeModels, esc })}
        <div class="panel">
          <h2>Sign in to inspect your account rate limits</h2>
          <p class="hint">Authenticated accounts see exact concurrency, per-second request rate, and daily free quota reset time.</p>
          <div class="row">
            <button class="btn" type="button" data-signin>Sign in</button>
            <button class="btn ghost" type="button" data-go="balance">View Payment Methods</button>
          </div>
        </div>`;
      return;
    }

    try {
      const [usage, myPlan, passStatus, modelsResp] = await Promise.all([
        getUsage('today'),
        getMyPlan().catch(() => null),
        getPassStatus().catch(() => null),
        listModels().catch(() => null),
      ]);
      const freeModels = listActiveFreeAccessModels(modelsResp, { displayName: modelDisplayName });
      const freeAccessStatus = parseFreeAccessAccountStatus(myPlan);
      const q = usage?.quota || {};
      const limit = Number(q.daily_tokens_limit) || 0;
      const used = Number(q.daily_tokens_used) || 0;
      const reserved = Number(q.daily_tokens_reserved) || 0;
      const remaining = Math.max(0, limit - used - reserved);
      const pct = limit > 0 ? quotaPct(usage) : 0;
      const rps = q.request_rate_per_second ?? '—';
      const cards = buildLimitsCards(usage, myPlan, passStatus);
      const resetsAt = q.resets_at ? new Date(q.resets_at).toLocaleString() : '00:00 UTC';
      const passLimitsHtml = passStatus?.active === true ? renderPassLimitsPanelHtml(passStatus) : '';

      el.className = '';
      el.innerHTML = `
        <div class="grid">
          <div class="card"><div class="lbl">Account tier</div><div class="val" style="font-size:22px;">${esc(cards.tierLabel)}</div><div class="hint">${esc(cards.tierHint)}</div></div>
          <div class="card"><div class="lbl">Concurrency limit</div><div class="val">${esc(cards.concurrencyValue)}</div><div class="hint">${esc(cards.concurrencyHint)}</div></div>
          <div class="card"><div class="lbl">Request rate</div><div class="val">${esc(String(rps))}${rps !== '—' ? ' req/s' : ''}</div><div class="hint">Gateway burst rate</div></div>
          <div class="card"><div class="lbl">Soft spend alert</div><div class="val">${settings.softSpendLimitUsd ? `$${Number(settings.softSpendLimitUsd).toFixed(2)}` : 'Off'}</div><div class="hint"><button type="button" class="linkish" data-go="settings">Configure in Settings</button></div></div>
        </div>
        ${passLimitsHtml}
        <div class="panel">
          <h2>Daily Free Quota (1M/day · GLM 5.3 Flash Uncensored)</h2>
          ${limit > 0 ? `
            <p class="hint" style="margin:0;">Free daily tokens apply to GLM 5.3 Flash Uncensored (subject to live slots) alongside Daily FREE Models, and reset at <strong>${esc(resetsAt)}</strong>.</p>
            <div class="bar-track"><div class="bar-fill ${pct >= 80 ? 'warn' : ''}" style="width:${pct.toFixed(1)}%"></div></div>
            <div class="hint">${formatTokenCount(used + reserved)} used (${formatTokenCount(reserved)} reserved) · ${formatTokenCount(remaining)} of ${formatTokenCount(limit)} left (${pct.toFixed(0)}%)</div>
          ` : `
            <p class="hint" style="margin:0;">Your current API key is a pay-as-you-go ledger with <code>daily_tokens_limit = 0</code>. Sign in or add funds (Card, Base USDC, or Tron USDT) to route paid inference.</p>
          `}
        </div>
        ${renderDailyFreeModelsPanelHtml({ models: freeModels, freeAccessStatus, esc })}
        <div class="panel">
          <h2>Need higher limits?</h2>
          <p class="hint" style="margin:0;">Fund your balance by Card (Stripe), USDC on Base (x402), or USDT on Tron (TRC-20) for overflow beyond free pool tokens.</p>
          <div class="nav-links">
            <button type="button" class="linkish" data-go="balance">Pricing &amp; Billing</button>
            <button type="button" class="linkish" data-go="keys">API keys</button>
          </div>
        </div>`;
    } catch (e) {
      if (isInvalidLocalCredential(e?.status, e?.body)) {
        if (saveKey('')) {
          onAuthChanged?.();
          render();
          return;
        }
        el.className = 'empty err';
        el.textContent = invalidLocalKeyRecovery.title + ' ' + clearFailedRecovery.hint;
        return;
      }
      el.className = 'empty err';
      el.textContent = e?.message || 'Could not load limits.';
    }
  }

  const onClick = (e) => {
    if (e.target.closest('[data-signin]')) {
      (openSignIn || openAccount)?.();
      return;
    }
    const copyFreeBtn = e.target.closest('[data-copy-free-id]');
    if (copyFreeBtn) {
      e.preventDefault();
      const id = copyFreeBtn.dataset.copyFreeId;
      navigator.clipboard?.writeText(id).then(
        () => toast?.(`Copied ${id}`),
        () => toast?.('Could not copy model ID', 'error'),
      );
      return;
    }
    const go = e.target.closest('[data-go]');
    if (go) {
      e.preventDefault();
      navigate(go.dataset.go);
    }
  };
  root.addEventListener('click', onClick);
  render();
  return () => root.removeEventListener('click', onClick);
}
