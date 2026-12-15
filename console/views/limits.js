import {
  getUsage, getStatus, getStake, authMode, saveKey, isInvalidLocalCredential,
  formatTokenCount, inferPlan, quotaPct, loadSettings,
} from '../api.js';
import { invalidLocalKeyRecovery, clearFailedRecovery } from '../credential-state.mjs';

export const title = 'Limits';

export function mount(root, { navigate, esc, openSignIn, openAccount, onAuthChanged }) {
  root.innerHTML = `
    <div class="home-top-bar">
      <p class="sub">Account rate limits, daily Apple Silicon free quota, soft spend alerts, and Pay-As-You-Go headroom.</p>
      <div class="home-top-actions">
        <button class="btn ghost" type="button" data-go="settings">Spend Alert Settings</button>
        <button class="btn" type="button" data-go="balance">+ Add credits</button>
      </div>
    </div>
    <div data-content class="empty">Loading…</div>`;

  const el = root.querySelector('[data-content]');

  async function render() {
    const settings = loadSettings();
    const status = await getStatus().catch(() => null);
    const readyNodes = status?.pool?.ready ?? '—';
    const totalNodes = status?.pool?.total_providers ?? '—';

    if (authMode() !== 'key') {
      el.className = '';
      el.innerHTML = `
        <div class="grid">
          <div class="card"><div class="lbl">Anonymous guest</div><div class="val">Demo rate</div><div class="hint">Short session limit per IP</div></div>
          <div class="card"><div class="lbl">Eligible free tier</div><div class="val">1M/day</div><div class="hint">GitHub, instant email keys, active wallets, or $1+ deposit on available Apple Silicon models</div></div>
          <div class="card"><div class="lbl">Paid balance</div><div class="val">Pay-As-You-Go</div><div class="hint">No daily cap while funded by Card, Base USDC, or Tron USDT</div></div>
          <div class="card"><div class="lbl">Mac pool live</div><div class="val">${esc(String(readyNodes))}/${esc(String(totalNodes))}</div><div class="hint">Ready / total nodes online</div></div>
        </div>
        <div class="panel">
          <h2>Sign in to inspect your account rate limits</h2>
          <p class="hint">Authenticated accounts see exact concurrency, per-second RPS, daily Mac quota reset time, and USDC billing class.</p>
          <div class="row">
            <button class="btn" type="button" data-signin>Sign in (GitHub or Wallet)</button>
            <button class="btn ghost" type="button" data-go="balance">View Payment Methods</button>
          </div>
        </div>`;
      return;
    }

    try {
      const [usage, stake] = await Promise.all([
        getUsage('today'),
        getStake().catch(() => null),
      ]);
      const q = usage?.quota || {};
      const plan = inferPlan(usage);
      const limit = Number(q.daily_tokens_limit) || 0;
      const used = Number(q.daily_tokens_used) || 0;
      const reserved = Number(q.daily_tokens_reserved) || 0;
      const remaining = Math.max(0, limit - used - reserved);
      const pct = limit > 0 ? quotaPct(usage) : 0;
      const concurrency = q.concurrency_limit ?? '—';
      const rps = q.request_rate_per_second ?? '—';
      const billingClass = usage?.billing_class || q.billing_class || plan.label || 'Standard';
      const resetsAt = q.resets_at ? new Date(q.resets_at).toLocaleString() : '00:00 UTC';

      el.className = '';
      el.innerHTML = `
        <div class="grid">
          <div class="card"><div class="lbl">Billing class</div><div class="val" style="font-size:22px;">${esc(String(billingClass))}</div><div class="hint">${limit > 0 ? 'Free daily quota + Pay-As-You-Go' : 'Pay-as-you-go USDC ledger'}</div></div>
          <div class="card"><div class="lbl">Concurrency limit</div><div class="val">${esc(String(concurrency))}</div><div class="hint">Simultaneous active requests</div></div>
          <div class="card"><div class="lbl">Request rate</div><div class="val">${esc(String(rps))}${rps !== '—' ? ' req/s' : ''}</div><div class="hint">Gateway burst rate</div></div>
          <div class="card"><div class="lbl">Soft spend alert</div><div class="val">${settings.softSpendLimitUsd ? `$${Number(settings.softSpendLimitUsd).toFixed(2)}` : 'Off'}</div><div class="hint"><button type="button" class="linkish" data-go="settings">Configure in Settings</button></div></div>
        </div>
        <div class="panel">
          <h2>Apple Silicon Mac Pool Daily Quota</h2>
          ${limit > 0 ? `
            <p class="hint" style="margin:0;">Free daily tokens apply only to available Apple Silicon Mac pool models (subject to live slots) and reset at <strong>${esc(resetsAt)}</strong>.</p>
            <div class="bar-track"><div class="bar-fill ${pct >= 80 ? 'warn' : ''}" style="width:${pct.toFixed(1)}%"></div></div>
            <div class="hint">${formatTokenCount(used + reserved)} used (${formatTokenCount(reserved)} reserved) · ${formatTokenCount(remaining)} of ${formatTokenCount(limit)} left (${pct.toFixed(0)}%)</div>
          ` : `
            <p class="hint" style="margin:0;">Your current API key is a pay-as-you-go ledger with <code>daily_tokens_limit = 0</code>. Sign in with GitHub or add funds (Card, Base USDC, or Tron USDT) to route paid inference.</p>
          `}
        </div>
        ${stake ? `
        <div class="panel">
          <h2>$MALIBU Stake Daily Allowance</h2>
          <p class="hint" style="margin:0;">Gateway stake status active${stake.daily_tokens_limit ? `: +${formatTokenCount(Number(stake.daily_tokens_limit))} extra daily tokens` : ''}.</p>
        </div>` : ''}
        <div class="panel">
          <h2>Need higher concurrency or postpaid enterprise limits?</h2>
          <p class="hint" style="margin:0;">Fund your balance by Card (Stripe), USDC on Base (x402), or USDT on Tron (TRC-20) for instant overflow beyond free Mac pool tokens, or contact <a href="mailto:team@malibu.tech">team@malibu.tech</a> for monthly invoiced USD enterprise limits.</p>
          <div class="nav-links">
            <button type="button" class="linkish" data-go="balance">Plans &amp; Billing</button>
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
