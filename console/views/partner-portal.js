// The enrolled partner's links, integration kit, customers, statements and
// payouts (read-only stats API, /v1/affiliate/program/*).
import {
  getAffiliateProgramStatements,
  getAffiliateProgramSummary,
  getAffiliateProgramTimeseries,
} from '../api.js';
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

function esc(s) {
  return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

/** Fills `programPortalEl` for the partner profile `me`; returns a cleanup. */
export function mountPartnerPortal(programPortalEl, me, { toast } = {}) {
  let closed = false;
  let programIntent = 'unlimited';
  let programGranularity = 'day';
  let programDays = 30;
  let refreshSeq = 0;
  let trendSeq = 0;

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

  function renderProgramPortal(summary, statements) {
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
        <div data-program-trend-wrap><div class="empty">Loading activity…</div></div>
        <p class="hint" style="margin:10px 0 0;">Timeseries reflects net non-voided activity; Monthly Statements are the authoritative payout ledger.</p>
      </div>`;
  }

  function renderNotice(message) {
    programPortalEl.innerHTML = `
      <div class="panel">
        <div class="billing-col-head">
          <h2>App Integration &amp; Revenue Share</h2>
          <button class="btn ghost sm" type="button" data-program-retry>Retry</button>
        </div>
        <p class="hint err" style="margin:0;">${esc(message)}</p>
      </div>`;
  }

  async function refreshProgramTrend(granularity, days) {
    const seq = ++trendSeq;
    const expectedRefresh = refreshSeq;
    programGranularity = granularity === 'week' ? 'week' : 'day';
    programDays = days;
    const wrap = programPortalEl.querySelector('[data-program-trend-wrap]');
    programPortalEl.querySelectorAll('[data-program-trend]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.programTrend === `${programGranularity}:${programDays}`);
    });
    if (wrap) wrap.innerHTML = '<div class="empty">Loading activity…</div>';
    try {
      const ts = await getAffiliateProgramTimeseries({ granularity: programGranularity, days: programDays });
      if (closed || seq !== trendSeq || expectedRefresh !== refreshSeq) return;
      const liveWrap = programPortalEl.querySelector('[data-program-trend-wrap]');
      if (liveWrap) liveWrap.innerHTML = renderProgramTrendBody(ts?.buckets);
    } catch (err) {
      if (closed || seq !== trendSeq || expectedRefresh !== refreshSeq) return;
      const liveWrap = programPortalEl.querySelector('[data-program-trend-wrap]');
      if (err?.status === 403 || err?.code === 'program_restricted_key') {
        if (liveWrap) liveWrap.innerHTML = '<div class="empty">This API key has restrictions and cannot load activity trends. Use an unrestricted key.</div>';
        return;
      }
      if (liveWrap) liveWrap.innerHTML = `<div class="empty err">${esc(err?.message || 'Could not load activity.')}</div>`;
    }
  }

  programPortalEl.addEventListener('click', (e) => {
    const linkBtn = e.target.closest('[data-copy-program-link]');
    if (linkBtn) {
      copyWithFeedback(linkBtn, linkBtn.dataset.copyProgramLink, 'Deep link copied.');
      return;
    }
    const intentBtn = e.target.closest('[data-program-intent]');
    if (intentBtn) {
      programIntent = intentBtn.dataset.programIntent;
      programPortalEl.querySelectorAll('[data-program-intent]').forEach((b) => {
        b.classList.toggle('active', b.dataset.programIntent === programIntent);
      });
      const pre = programPortalEl.querySelector('[data-device-snippet]');
      if (pre) pre.textContent = buildDeviceAuthSnippet(me.code, programIntent);
      return;
    }
    const snippetBtn = e.target.closest('[data-copy-snippet]');
    if (snippetBtn) {
      const kind = snippetBtn.dataset.copySnippet;
      const text = kind === 'device'
        ? buildDeviceAuthSnippet(me.code, programIntent)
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
    if (e.target.closest('[data-program-retry]')) refresh();
  });

  async function refresh() {
    const seq = ++refreshSeq;
    trendSeq += 1;
    programPortalEl.innerHTML = '<div class="panel"><div class="empty">Loading your partner stats…</div></div>';
    try {
      // One at a time: the API answers 429 beyond two open requests per account.
      const summary = await getAffiliateProgramSummary();
      if (closed || seq !== refreshSeq) return;
      const statements = await getAffiliateProgramStatements();
      if (closed || seq !== refreshSeq) return;
      renderProgramPortal(summary, statements);
      await refreshProgramTrend(programGranularity, programDays);
    } catch (err) {
      if (closed || seq !== refreshSeq) return;
      renderNotice(err?.message || 'Could not load program stats.');
    }
  }

  refresh();
  return () => { closed = true; };
}
