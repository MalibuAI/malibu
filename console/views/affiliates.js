import {
  authMode,
  claimAffiliateVanityCode,
  convertAffiliateToCredit,
  getAffiliateDashboard,
  getAffiliateProgramMe,
} from '../api.js';
import { formatUsd, hasAffiliatePayoutBalance, requestOpenWithdraw } from './balance-helpers.mjs';
import { readWalletAuthSession, formatShortAddress } from '../../src/wallet-auth.mjs';
import { mountYearly } from './affiliates-yearly.js';
import { yearlyTermsStarted } from './affiliates-yearly-helpers.mjs';

export const title = 'Referrals & Affiliates';

function esc(s) {
  return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

export function mount(root, { openAccount, toast, navigate }) {
  if (authMode() !== 'key') {
    root.innerHTML = `
      <div class="panel" style="margin-top:0;">
        <h2>Earn on every referral</h2>
        <p class="hint">Sign in to get your link (<code>malibu.tech/?ref=…</code>) and see what you earned. There is no application.</p>
        <div class="row">
          <button class="btn" type="button" data-account>Sign in</button>
          <a class="btn ghost" href="/affiliate/">View full program</a>
        </div>
      </div>`;
    const onSignedOutClick = (e) => {
      if (e.target.closest('[data-account]')) openAccount?.();
    };
    root.addEventListener('click', onSignedOutClick);
    return () => {
      root.removeEventListener('click', onSignedOutClick);
    };
  }

  // The account's terms decide the view, so nothing is shown before they are known.
  let closed = false;
  let close = null;
  const load = async () => {
    root.innerHTML = '<p class="hint" role="status">Loading your affiliate account…</p>';
    const first = await Promise.allSettled([getAffiliateDashboard(), getAffiliateProgramMe()]);
    if (closed) return;
    const [dashRes, meRes] = first;
    if (dashRes.status === 'rejected' && !meRes.value) {
      root.innerHTML = '<div class="panel" style="margin-top:0;"><p role="alert">We could not load your affiliate account.</p><button class="btn" type="button">Try again</button></div>';
      root.querySelector('button').addEventListener('click', load);
      return;
    }
    // Accounts with a partner record keep their own terms.
    if (dashRes.status === 'fulfilled' && yearlyTermsStarted(dashRes.value) && !meRes.value) {
      const view = mountYearly(root, { toast, navigate }, dashRes.value);
      if (meRes.status === 'rejected') view.showPartnerLink();
      close = view.close;
    } else {
      close = mountLifetime(root, { toast, navigate }, first);
    }
  };
  void load();
  return () => {
    closed = true;
    close?.();
  };
}

function mountLifetime(root, { toast, navigate }, first) {
  root.innerHTML = `
    <p class="sub">Share your link. Referred developers get <strong>+10% bonus inference credit</strong> (up to $20) on their first Base USDC deposit; you earn a lifetime share of their paid API spend.</p>

    <div class="panel" style="margin-top:0;">
      <div class="billing-col-head">
        <h2>Your referral link</h2>
        <span class="badge" data-tier-badge>Loading tier…</span>
      </div>

      <div class="ref-link-row">
        <div class="key-box address-readout" style="flex:1;margin:0;">
          <code data-share-url>https://malibu.tech/?ref=…</code>
        </div>
        <button class="btn" type="button" data-copy-ref>Copy link</button>
      </div>

      <div class="partner-progress" data-partner-progress>
        <div class="pp-head">
          <span data-partner-label>Partner tier progress (0 / 5 active paying referrals)</span>
          <span class="hint" data-rate-summary>Starter: 10% Fleet / 5% Routed</span>
        </div>
        <div class="bar-track"><div class="bar-fill" data-partner-bar style="width:0%"></div></div>
      </div>

      <form class="vanity-row" data-vanity-form>
        <div class="field" style="margin:0;flex:1;">
          <label for="vanity-slug">Custom vanity link (unlocked at 5 paying referrals)</label>
          <div class="vanity-input-wrap">
            <span class="vanity-prefix">malibu.tech/?ref=</span>
            <input id="vanity-slug" type="text" placeholder="drj" minlength="3" maxlength="32" pattern="[a-zA-Z0-9][a-zA-Z0-9_-]{1,30}[a-zA-Z0-9]" />
          </div>
        </div>
        <button class="btn ghost" type="submit" data-claim-vanity disabled>Claim vanity slug</button>
      </form>
      <p class="hint" data-aff-status role="status" style="margin:8px 0 0;min-height:1.3em;"></p>
    </div>

    <div class="panel" data-partner-link hidden>
      <h2>Partner page</h2>
      <p class="hint" style="margin:0 0 12px;" data-partner-note></p>
      <button class="btn" type="button" data-open-partner>Open Partner page</button>
    </div>

    <div class="grid" style="margin-top:16px;">
      <div class="card"><div class="lbl">Link clicks</div><div class="val" data-clicks>—</div><div class="hint">Verified ?ref visits</div></div>
      <div class="card"><div class="lbl">Attributed signups</div><div class="val" data-signups>—</div><div class="hint">90-day first-touch</div></div>
      <div class="card"><div class="lbl">Pending (7d hold)</div><div class="val" data-pending>—</div><div class="hint">Clears after 7 days</div></div>
      <div class="card"><div class="lbl">Available USDC</div><div class="val" data-available>—</div><div class="hint">Convert to credit (+10%)</div></div>
    </div>

    <div class="panel">
      <div class="billing-col-head">
        <h2>Payouts &amp; Credit Conversion</h2>
        <span class="hint" data-lifetime-earned>Lifetime earned: $0.00</span>
      </div>
      <p class="hint" style="margin:0 0 12px;">
        Convert cleared commissions into Malibu inference credit for a <strong>+10% bonus</strong>. USDC withdrawals are paused; your balance stays in your account.
      </p>
      <div class="row">
        <button class="btn" type="button" data-convert-credit disabled>Convert to Credit (+10%)</button>
      </div>
      ${readWalletAuthSession()?.chain === 'evm'
        ? `<div class="wallet-prefill-note" data-evm-payout-banner hidden>
            <span>Signed in with EVM wallet <code>${esc(formatShortAddress(readWalletAuthSession().address))}</code> (ready for 1-click Base payout binding).</span>
            <button class="btn ghost sm" type="button" data-withdraw-usdc>Bind payout wallet →</button>
          </div>`
        : ''}
      <p class="hint" data-action-status role="status" style="margin:10px 0 0;min-height:1.3em;"></p>
    </div>

    <div class="panel">
      <h2>Commission ledger</h2>
      <p class="hint" style="margin:0 0 12px;">Free quota and promo credit spend generate $0 commission. Paid commissions are capped ≤ 50% of net operator margin.</p>
      <div data-ledger-wrap>
        <div class="empty">Loading ledger…</div>
      </div>
    </div>`;

  const el = (name) => root.querySelector(`[data-${name}]`);
  const say = (msg, isErr = false) => {
    const t = el('aff-status');
    t.textContent = msg || '';
    t.classList.toggle('err', isErr);
  };
  const sayAction = (msg, isErr = false) => {
    const t = el('action-status');
    t.textContent = msg || '';
    t.classList.toggle('err', isErr);
  };

  let closed = false;
  let lastDash = null;
  let refreshSeq = 0;

  function paintDashboard(d) {
    lastDash = d;
    el('share-url').textContent = d.share_url;
    const isPartner = d.tier === 'partner';
    const badge = el('tier-badge');
    badge.textContent = isPartner ? 'Partner · 20% Fleet / 10% Routed' : 'Starter · 10% Fleet / 5% Routed';
    badge.className = isPartner ? 'badge pro' : 'badge';

    const threshold = Number(d.partner_threshold || 5);
    const paying = Number(d.active_paying_referrals || 0);
    const pct = Math.min(100, Math.round((paying / threshold) * 100));
    el('partner-bar').style.width = `${pct}%`;
    el('partner-label').textContent = isPartner
      ? `Partner tier unlocked (${paying} active paying referrals)`
      : `Partner tier progress (${paying} / ${threshold} active paying referrals)`;
    el('rate-summary').textContent = `Current: ${Number(d.fleet_bps || 0) / 100}% Fleet / ${Number(d.routed_bps || 0) / 100}% Routed`;

    const claimBtn = el('claim-vanity');
    claimBtn.disabled = !d.can_claim_vanity;
    if (d.is_vanity) root.querySelector('#vanity-slug').value = d.code;

    el('clicks').textContent = Number(d.clicks || 0).toLocaleString();
    el('signups').textContent = Number(d.signups || 0).toLocaleString();
    el('pending').textContent = formatUsd(d.pending_usdc || 0);
    el('available').textContent = formatUsd(d.available_usdc || 0);
    el('lifetime-earned').textContent = `Lifetime earned: ${formatUsd(d.lifetime_earned_usdc || 0)}`;

    // The button opens the Billing withdraw row, which only shows with a balance.
    const payoutBanner = el('evm-payout-banner');
    if (payoutBanner) payoutBanner.hidden = !hasAffiliatePayoutBalance(d);

    const convertBtn = el('convert-credit');
    const availCredits = Number(d.available_credits || 0);
    convertBtn.disabled = availCredits <= 0;
    convertBtn.textContent = availCredits > 0
      ? `Convert ${formatUsd(d.available_usdc)} → ${formatUsd(d.convert_preview_usdc)} credit (+10%)`
      : 'Convert to Credit (+10%)';

    const rows = d.ledger || [];
    if (!rows.length) {
      el('ledger-wrap').innerHTML = '<div class="empty">No paid commissions yet. Share your link to start earning.</div>';
    } else {
      el('ledger-wrap').innerHTML = `
        <table class="table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Source</th>
              <th>Model</th>
              <th>Paid Spend</th>
              <th>Rate</th>
              <th>Commission</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((r) => `
              <tr>
                <td>${esc(new Date(r.accrued_at_utc).toLocaleDateString())}</td>
                <td>${esc(r.source_type)}</td>
                <td><code>${esc(r.model || '—')}</code></td>
                <td>${formatUsd((r.paid_spend_credits || 0) / 1_000_000)}</td>
                <td>${(Number(r.rate_bps || 0) / 100).toFixed(1)}%</td>
                <td><strong>${formatUsd((r.commission_credits || 0) / 1_000_000)}</strong></td>
                <td><span class="badge ${r.status === 'available' || r.status === 'withdrawn' ? 'pro' : ''}">${esc(r.status)}</span></td>
              </tr>`).join('')}
          </tbody>
        </table>`;
    }
  }

  async function refresh(loaded = null) {
    const seq = ++refreshSeq;
    const [dashRes, meRes] = loaded || await Promise.allSettled([
      getAffiliateDashboard(),
      getAffiliateProgramMe(),
    ]);
    if (closed || seq !== refreshSeq) return;

    if (dashRes.status === 'fulfilled') {
      paintDashboard(dashRes.value);
    } else {
      say(dashRes.reason?.message || 'Could not load affiliate analytics.', true);
    }

    // Partner links, statements and payouts live on the Partner page.
    const failed = meRes.status === 'rejected';
    el('partner-link').hidden = !failed && !meRes.value;
    el('partner-note').textContent = failed
      ? 'We could not check whether this account is a partner. If it is, open the Partner page to try again.'
      : 'Your partner links, customers, statements and payouts are on the Partner page.';
  }

  el('copy-ref').addEventListener('click', async () => {
    const url = lastDash?.share_url || el('share-url').textContent.trim();
    await navigator.clipboard?.writeText(url).catch(() => {});
    el('copy-ref').textContent = 'Copied!';
    toast?.('Referral link copied.');
    setTimeout(() => { el('copy-ref').textContent = 'Copy link'; }, 1400);
  });

  el('vanity-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const slug = root.querySelector('#vanity-slug').value.trim().toLowerCase();
    const btn = el('claim-vanity');
    btn.disabled = true;
    try {
      const res = await claimAffiliateVanityCode(slug);
      say(`Claimed custom referral link: ${res.share_url}`);
      toast?.('Custom vanity referral link updated!');
      await refresh();
    } catch (err) {
      say(err?.message || 'Could not claim vanity slug.', true);
    }
    btn.disabled = false;
  });

  el('open-partner').addEventListener('click', () => navigate?.('partner'));

  root.querySelectorAll('[data-withdraw-usdc]').forEach((withdrawBtn) => {
    withdrawBtn.addEventListener('click', () => {
      requestOpenWithdraw();
      navigate?.('balance');
    });
  });

  el('convert-credit').addEventListener('click', async () => {
    const btn = el('convert-credit');
    btn.disabled = true;
    try {
      const res = await convertAffiliateToCredit();
      sayAction(`Converted ${formatUsd(res.commission_usdc)} USDC into ${formatUsd(res.promo_credits_granted)} Malibu credit (+10% bonus)!`);
      toast?.(`Added ${formatUsd(res.promo_credits_granted)} Malibu inference credit.`);
      await refresh();
    } catch (err) {
      sayAction(err?.message || 'Could not convert balance.', true);
    }
    btn.disabled = false;
  });

  refresh(first);
  return () => { closed = true; };
}
