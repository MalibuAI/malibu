import {
  authMode,
  claimAffiliateVanityCode,
  convertAffiliateToCredit,
  getAffiliateDashboard,
  getAffiliateProgramMe,
  getAffiliateProgramStatements,
  getAffiliateProgramSummary,
  getAffiliateProgramTimeseries,
} from '../api.js';
import { formatUsd } from './balance-helpers.mjs';
import {
  buildDeviceAuthSnippet,
  buildProviderSnippet,
  formatBpsPct,
  formatCentsUsd,
  formatCreditsUsd,
  formatPlanBuyersSummary,
  normalizeTimeseriesRows,
  sanitizeMalibuProgramUrl,
  statementStatusClass,
} from './affiliates-program-helpers.mjs';
import { readWalletAuthSession, formatShortAddress } from '../../src/wallet-auth.mjs';

export const title = 'Referrals & Affiliates';

function esc(s) {
  return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

export function mount(root, { openAccount, toast, navigate }) {
  if (authMode() !== 'key') {
    root.innerHTML = `
      <div class="panel" style="margin-top:0;">
        <h2>Earn on every referral</h2>
        <p class="hint">Sign in with Phantom, MetaMask, Rabby, Coinbase Wallet, or GitHub to generate your instant referral link (<code>malibu.tech/?ref=…</code>). Earn 10% Fleet / 5% Routed on Starter, or unlock 20% Fleet / 10% Routed + custom vanity links at 5 active paying referrals.</p>
        <div class="row">
          <button class="btn" type="button" data-account>Sign in with Wallet or GitHub</button>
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

    <div data-program-portal hidden></div>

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
  let programMe = null;
  let programIntent = 'unlimited';
  let programGranularity = 'day';
  let programDays = 30;
  let refreshSeq = 0;
  let trendSeq = 0;

  const programPortalEl = el('program-portal');

  function copyWithFeedback(btn, text, message) {
    if (!text) return;
    navigator.clipboard?.writeText(text).catch(() => {});
    const original = btn.textContent;
    btn.textContent = 'Copied!';
    toast?.(message);
    setTimeout(() => {
      if (!closed && btn) btn.textContent = original;
    }, 1400);
  }

  function renderProgramTrendBody(buckets) {
    const rows = normalizeTimeseriesRows(buckets);
    if (!rows.length) {
      return '<div class="empty">No activity recorded in this window yet.</div>';
    }
    return `
      <div class="table-wrap">
        <table class="table program-table">
          <thead>
            <tr>
              <th>Period</th>
              <th>Clicks</th>
              <th>Attributed</th>
              <th>Unlimited Inv.</th>
              <th>Unlimited Share</th>
              <th>PAYG Comm.</th>
            </tr>
          </thead>
          <tbody>
            ${rows.map((r) => `
              <tr>
                <td>
                  <div class="program-period-cell">
                    <code>${esc(r.period)}</code>
                    <div class="program-trend-bar"><span style="width:${r.barPct}%"></span></div>
                  </div>
                </td>
                <td>${r.clicks.toLocaleString()}</td>
                <td>${r.attributed.toLocaleString()}</td>
                <td>${r.unlimitedPaidInvoices.toLocaleString()}</td>
                <td>${formatCentsUsd(r.unlimitedShareCents)}</td>
                <td>${formatCreditsUsd(r.paygCryptoCommissionCredits)}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>`;
  }

  function renderProgramPortal(me, summary, statements, timeseries) {
    if (!programPortalEl || !me) return;
    programMe = me;
    const links = me.links || {};
    const paygTerms = me.payg || {};
    const funnel = summary?.funnel || {};
    const paygCrypto = summary?.payg_crypto || {};
    const planBuyers = formatPlanBuyersSummary(funnel.plan_buyers_by_tier);
    const planBreakdown = planBuyers.rows.length
      ? planBuyers.rows.map((r) => `${r.label}: ${r.count}`).join(' · ')
      : 'No plan buyers yet';

    const openCents = statements?.open_cents ?? summary?.open_cents ?? 0;
    const pendingCents = statements?.pending_cents ?? summary?.pending_cents ?? 0;
    const payableCents = statements?.payable_cents ?? summary?.payable_cents ?? 0;
    const paidCents = statements?.paid_cents ?? summary?.paid_cents ?? 0;
    const balanceDueCents = statements?.balance_due_cents ?? summary?.balance_due_cents ?? 0;
    const months = Array.isArray(statements?.months) ? statements.months : [];

    const safeCode = encodeURIComponent(String(me.code || '').trim());
    const linkItems = [
      ['Home', sanitizeMalibuProgramUrl(links.home, `https://malibu.tech/?ref=${safeCode}`)],
      ['Unlimited', sanitizeMalibuProgramUrl(links.unlimited, `https://malibu.tech/unlimited/?ref=${safeCode}`)],
      ['Plans', sanitizeMalibuProgramUrl(links.plans, `https://malibu.tech/plans/?ref=${safeCode}`)],
      ['Balance', sanitizeMalibuProgramUrl(links.balance, `https://malibu.tech/console/balance/?ref=${safeCode}`)],
    ];

    const deviceSnippet = buildDeviceAuthSnippet(me.code, programIntent);
    const providerSnippet = buildProviderSnippet();

    programPortalEl.innerHTML = `
      <div class="panel">
        <div class="billing-col-head">
          <h2>App Integration &amp; Revenue Share</h2>
          <span class="badge ${me.enabled ? 'pro' : ''}">${me.enabled ? 'Active' : 'Paused'}</span>
        </div>

        <div class="program-terms">
          <div class="program-term"><span class="lbl">Code</span><code>${esc(me.code)}</code></div>
          <div class="program-term"><span class="lbl">Unlimited share</span><strong>${formatBpsPct(me.unlimited_share_bps)}</strong></div>
          <div class="program-term"><span class="lbl">Attribution term</span><strong>${Number(me.attribution_term_days || 0)}d</strong></div>
          <div class="program-term"><span class="lbl">Payout hold</span><strong>${Number(me.payable_after_days || 0)}d</strong></div>
          <div class="program-term"><span class="lbl">PAYG crypto</span><strong>${paygTerms.enabled ? `${formatBpsPct(paygTerms.starter_fleet_bps)} / ${formatBpsPct(paygTerms.tier_fleet_bps)} Fleet` : 'Disabled'}</strong></div>
        </div>

        <div class="program-links-grid">
          ${linkItems.map(([label, url]) => `
            <div class="program-link-item">
              <div class="program-link-meta">
                <span class="lbl">${esc(label)}</span>
                <code>${esc(url)}</code>
              </div>
              <button class="btn ghost sm" type="button" data-copy-program-link="${esc(url)}">Copy</button>
            </div>`).join('')}
        </div>

        <div class="program-snippet-grid">
          <div class="program-snippet">
            <div class="program-snippet-head">
              <span class="lbl">Device Auth start</span>
              <div class="program-intent-tabs" role="group" aria-label="Onboarding intent">
                ${['unlimited', 'plans', 'payg'].map((intent) => `
                  <button class="tab ${programIntent === intent ? 'active' : ''}" type="button" data-program-intent="${intent}">${intent}</button>`).join('')}
                <button class="btn ghost sm" type="button" data-copy-snippet="device">Copy</button>
              </div>
            </div>
            <pre class="code-pre" data-device-snippet>${esc(deviceSnippet)}</pre>
          </div>
          <div class="program-snippet">
            <div class="program-snippet-head">
              <span class="lbl">OpenAI-compatible client</span>
              <button class="btn ghost sm" type="button" data-copy-snippet="provider">Copy</button>
            </div>
            <pre class="code-pre" data-provider-snippet>${esc(providerSnippet)}</pre>
          </div>
        </div>

        <p class="hint" style="margin:12px 0 0;">
          Full integration walkthrough and read-only stats API docs: <a href="/docs/guides/app-integrations">App integrations &amp; affiliates →</a>
        </p>
      </div>

      <div class="grid program-kpi-grid" style="margin-top:16px;">
        <div class="card">
          <div class="lbl">Clicks &amp; Signups</div>
          <div class="val">${Number(funnel.clicks || 0).toLocaleString()}</div>
          <div class="hint">${Number(funnel.attributed || 0).toLocaleString()} attributed · ${Number(funnel.blocked || 0).toLocaleString()} blocked</div>
        </div>
        <div class="card">
          <div class="lbl">PAYG Crypto</div>
          <div class="val">${formatCreditsUsd(paygCrypto.commission_credits)}</div>
          <div class="hint">${Number(paygCrypto.buyers || 0).toLocaleString()} buyers · ${formatCreditsUsd(paygCrypto.pending_credits)} pending</div>
        </div>
        <div class="card">
          <div class="lbl">Member Tiers</div>
          <div class="val">${planBuyers.totalCount.toLocaleString()}</div>
          <div class="hint">${esc(planBreakdown)}</div>
        </div>
        <div class="card">
          <div class="lbl">Unlimited Plan</div>
          <div class="val">${Number(funnel.unlimited_active || 0).toLocaleString()}</div>
          <div class="hint">${Number(funnel.unlimited_trials || 0).toLocaleString()} trials · ${Number(funnel.unlimited_paid || 0).toLocaleString()} paid active/total</div>
        </div>
      </div>

      <div class="panel">
        <div class="billing-col-head">
          <h2>Unlimited Revenue Share Balances</h2>
          <span class="hint">Hold window: ${Number(statements?.payable_after_days ?? me.payable_after_days ?? 0)} days</span>
        </div>
        <div class="program-balance-strip">
          <div class="program-bal-cell"><span class="lbl">Open</span><strong>${formatCentsUsd(openCents)}</strong></div>
          <div class="program-bal-cell"><span class="lbl">Pending</span><strong>${formatCentsUsd(pendingCents)}</strong></div>
          <div class="program-bal-cell"><span class="lbl">Payable</span><strong>${formatCentsUsd(payableCents)}</strong></div>
          <div class="program-bal-cell"><span class="lbl">Paid</span><strong>${formatCentsUsd(paidCents)}</strong></div>
          <div class="program-bal-cell"><span class="lbl">Balance Due</span><strong>${formatCentsUsd(balanceDueCents)}</strong></div>
        </div>
      </div>

      <div class="panel">
        <h2>Monthly Statements</h2>
        <p class="hint" style="margin:0 0 12px;">Authoritative payout ledger aggregated by month. Privacy-safe totals only; no individual buyer data is exposed.</p>
        ${months.length ? `
          <div class="table-wrap">
            <table class="table program-table">
              <thead>
                <tr>
                  <th>Month</th>
                  <th>Status</th>
                  <th>Paid Inv.</th>
                  <th>Gross</th>
                  <th>Share</th>
                  <th>Revoc.</th>
                  <th>Clawbacks</th>
                  <th>Net Share</th>
                  <th>Paid</th>
                  <th>Payable From</th>
                  <th>Payout Ref</th>
                </tr>
              </thead>
              <tbody>
                ${months.map((m) => `
                  <tr>
                    <td><code>${esc(m.month)}</code></td>
                    <td><span class="badge ${statementStatusClass(m.status)}">${esc(m.status)}</span></td>
                    <td>${Number(m.paid_invoices || 0).toLocaleString()}</td>
                    <td>${formatCentsUsd(m.gross_cents)}</td>
                    <td>${formatCentsUsd(m.share_cents)}</td>
                    <td>${Number(m.revocations || 0).toLocaleString()}</td>
                    <td>${formatCentsUsd(m.clawback_cents)}</td>
                    <td><strong>${formatCentsUsd(m.net_share_cents)}</strong></td>
                    <td>${formatCentsUsd(m.paid_cents)}</td>
                    <td>${esc(m.payable_from_utc ? String(m.payable_from_utc).slice(0, 10) : '—')}</td>
                    <td><code>${esc(m.payout_reference || '—')}</code></td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>` : '<div class="empty">No monthly statements yet. Paid Unlimited invoices appear here automatically.</div>'}
      </div>

      <div class="panel">
        <div class="billing-col-head">
          <h2>Activity Trend</h2>
          <div class="program-intent-tabs" role="group" aria-label="Trend granularity">
            <button class="tab ${programGranularity === 'day' ? 'active' : ''}" type="button" data-program-trend="day:30">Daily (30d)</button>
            <button class="tab ${programGranularity === 'week' ? 'active' : ''}" type="button" data-program-trend="week:90">Weekly (90d)</button>
          </div>
        </div>
        <div data-program-trend-wrap>${renderProgramTrendBody(timeseries?.buckets)}</div>
        <p class="hint" style="margin:10px 0 0;">Timeseries reflects net non-voided activity; Monthly Statements are the authoritative payout ledger.</p>
      </div>`;
    programPortalEl.hidden = false;
  }

  function renderProgramRestrictedNotice() {
    if (!programPortalEl) return;
    programPortalEl.innerHTML = `
      <div class="panel">
        <h2>App Integration &amp; Revenue Share</h2>
        <p class="hint" style="margin:0;">This API key has restrictions and cannot read program statements. Sign in with an unrestricted key to view your integration kit and monthly statements.</p>
      </div>`;
    programPortalEl.hidden = false;
  }

  async function refreshProgramTrend(granularity, days) {
    const seq = ++trendSeq;
    const expectedRefresh = refreshSeq;
    programGranularity = granularity === 'week' ? 'week' : 'day';
    programDays = days;
    const wrap = programPortalEl?.querySelector('[data-program-trend-wrap]');
    programPortalEl?.querySelectorAll('[data-program-trend]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.programTrend === `${programGranularity}:${programDays}`);
    });
    if (wrap) wrap.innerHTML = '<div class="empty">Loading activity…</div>';
    try {
      const ts = await getAffiliateProgramTimeseries({ granularity: programGranularity, days: programDays });
      if (closed || seq !== trendSeq || expectedRefresh !== refreshSeq) return;
      const liveWrap = programPortalEl?.querySelector('[data-program-trend-wrap]');
      if (liveWrap) liveWrap.innerHTML = renderProgramTrendBody(ts?.buckets);
    } catch (err) {
      if (closed || seq !== trendSeq || expectedRefresh !== refreshSeq) return;
      const liveWrap = programPortalEl?.querySelector('[data-program-trend-wrap]');
      if (err?.status === 403 || err?.code === 'program_restricted_key') {
        if (liveWrap) liveWrap.innerHTML = '<div class="empty">This API key has restrictions and cannot load activity trends. Use an unrestricted key.</div>';
        return;
      }
      if (liveWrap) liveWrap.innerHTML = `<div class="empty err">${esc(err?.message || 'Could not load activity.')}</div>`;
    }
  }

  programPortalEl?.addEventListener('click', (e) => {
    const linkBtn = e.target.closest('[data-copy-program-link]');
    if (linkBtn) {
      copyWithFeedback(linkBtn, linkBtn.dataset.copyProgramLink, 'Deep link copied.');
      return;
    }
    const intentBtn = e.target.closest('[data-program-intent]');
    if (intentBtn && programMe) {
      programIntent = intentBtn.dataset.programIntent;
      programPortalEl.querySelectorAll('[data-program-intent]').forEach((b) => {
        b.classList.toggle('active', b.dataset.programIntent === programIntent);
      });
      const pre = programPortalEl.querySelector('[data-device-snippet]');
      if (pre) pre.textContent = buildDeviceAuthSnippet(programMe.code, programIntent);
      return;
    }
    const snippetBtn = e.target.closest('[data-copy-snippet]');
    if (snippetBtn) {
      const kind = snippetBtn.dataset.copySnippet;
      const text = kind === 'device'
        ? buildDeviceAuthSnippet(programMe?.code, programIntent)
        : buildProviderSnippet();
      copyWithFeedback(snippetBtn, text, 'Snippet copied.');
      return;
    }
    const trendBtn = e.target.closest('[data-program-trend]');
    if (trendBtn) {
      const [g, dStr] = String(trendBtn.dataset.programTrend || 'day:30').split(':');
      refreshProgramTrend(g, Number(dStr) || 30);
      return;
    }
    if (e.target.closest('[data-program-retry]')) {
      refresh();
    }
  });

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

    // The button opens the Billing withdraw card, which only shows with a balance.
    const payoutBanner = el('evm-payout-banner');
    if (payoutBanner) payoutBanner.hidden = !(Number(d.available_usdc || 0) > 0 || Number(d.pending_usdc || 0) > 0);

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

  async function refresh() {
    const seq = ++refreshSeq;
    trendSeq += 1;
    const [dashRes, meRes] = await Promise.allSettled([
      getAffiliateDashboard(),
      getAffiliateProgramMe(),
    ]);
    if (closed || seq !== refreshSeq) return;

    if (dashRes.status === 'fulfilled') {
      paintDashboard(dashRes.value);
    } else {
      say(dashRes.reason?.message || 'Could not load affiliate analytics.', true);
    }

    if (meRes.status === 'rejected') {
      const err = meRes.reason;
      if (err?.status === 403 || err?.code === 'program_restricted_key') {
        renderProgramRestrictedNotice();
      } else if (programPortalEl) {
        programPortalEl.innerHTML = `
          <div class="panel">
            <div class="billing-col-head">
              <h2>App Integration &amp; Revenue Share</h2>
              <button class="btn ghost sm" type="button" data-program-retry>Retry</button>
            </div>
            <p class="hint err" style="margin:0;">${esc(err?.message || 'Could not load program status.')}</p>
          </div>`;
        programPortalEl.hidden = false;
      }
      return;
    }

    const me = meRes.value;
    if (!me) {
      if (programPortalEl) programPortalEl.hidden = true;
      return;
    }

    try {
      const [summary, statements, timeseries] = await Promise.all([
        getAffiliateProgramSummary(),
        getAffiliateProgramStatements(),
        getAffiliateProgramTimeseries({ granularity: programGranularity, days: programDays }),
      ]);
      if (closed || seq !== refreshSeq) return;
      renderProgramPortal(me, summary, statements, timeseries);
    } catch (err) {
      if (closed || seq !== refreshSeq) return;
      if (err?.status === 403 || err?.code === 'program_restricted_key') {
        renderProgramRestrictedNotice();
        return;
      }
      if (programPortalEl) {
        programPortalEl.innerHTML = `
          <div class="panel">
            <div class="billing-col-head">
              <h2>App Integration &amp; Revenue Share</h2>
              <button class="btn ghost sm" type="button" data-program-retry>Retry</button>
            </div>
            <p class="hint err" style="margin:0;">${esc(err?.message || 'Could not load program stats.')}</p>
          </div>`;
        programPortalEl.hidden = false;
      }
    }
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

  root.querySelectorAll('[data-withdraw-usdc]').forEach((withdrawBtn) => {
    withdrawBtn.addEventListener('click', () => {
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

  refresh();
  return () => { closed = true; };
}
