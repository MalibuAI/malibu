import {
  getUsage, getBalance, getStatus, getRateCard, getMyPlan, getPassStatus, loadKey, createPrepaidAccount,
  listModels, listPublicModels, authMode, saveKey, isInvalidLocalCredential,
  formatTokenCount, formatMicroUsd, estimateUsageRowUsd,
  aggregateLocalUsage, inferPlan, quotaPct, fetchNetworkOverview,
} from '../api.js';
import { CREATE_KEY_LABEL, createNoLoginKey } from '../no-login-key.mjs';
import { invalidLocalKeyRecovery, clearFailedRecovery } from '../credential-state.mjs';
import { mountPlansBanner } from '../plans-banner.mjs';
import { mountSurveyBanner } from './survey.js';
import { evaluateUpgradePromptState, renderUpgradePromptHtml } from './upgrade-prompt.mjs';
import { renderPassHomeCardHtml } from './pass-panel.mjs';
import { modelDisplayName } from '../../j/network-routability.mjs';
import { listActiveFreeAccessModels, parseFreeAccessAccountStatus, renderDailyFreeModelsPanelHtml } from '../free-access-helpers.mjs';
import {
  buildChartSeries, buildPaymentRailPills, formatAxisLabel, reqTimestamp, summarizeLiveModels, usageDayNote,
} from './dashboard-helpers.mjs';
import { isTronRailEnabled, getStripeCardMeta } from './balance-helpers.mjs';

export const title = 'Home';


function renderSvgChart({ buckets, start, end, usedTimeseries }, windowKey, metric) {
  const w = 560;
  const h = 132;
  const padX = 8;
  const padY = 12;
  const plotW = w - padX * 2;
  const plotH = h - padY * 2;
  const maxVal = Math.max(0, ...buckets.map((b) => b.value));
  const yMax = maxVal > 0 ? maxVal * 1.15 : 1;

  const pts = buckets.map((b, i) => {
    const x = padX + (buckets.length > 1 ? (i / (buckets.length - 1)) * plotW : plotW / 2);
    const y = padY + plotH - (maxVal > 0 ? (b.value / yMax) * plotH : 0);
    return [Number(x.toFixed(1)), Number(y.toFixed(1))];
  });
  const linePts = pts.map(([x, y]) => `${x},${y}`).join(' ');
  const areaPts = `${padX},${padY + plotH} ${linePts} ${padX + plotW},${padY + plotH}`;

  const topTick = maxVal > 0
    ? (metric === 'spend' ? formatMicroUsd(yMax) : metric === 'tokens' ? formatTokenCount(yMax) : String(Math.ceil(yMax)))
    : (metric === 'spend' ? '$0.00' : '0');

  return `
    <div class="usage-chart-well">
      <svg class="usage-svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Usage over time">
        <defs>
          <linearGradient id="malibuUsageFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" style="stop-color:var(--color-accent)" stop-opacity="0.30"/>
            <stop offset="100%" style="stop-color:var(--color-accent)" stop-opacity="0.02"/>
          </linearGradient>
        </defs>
        <line x1="${padX}" y1="${padY}" x2="${w - padX}" y2="${padY}" style="stroke:var(--color-line)" stroke-dasharray="3 4"/>
        <line x1="${padX}" y1="${(padY + plotH / 2).toFixed(1)}" x2="${w - padX}" y2="${(padY + plotH / 2).toFixed(1)}" style="stroke:var(--color-line-soft)" stroke-dasharray="3 4"/>
        <line x1="${padX}" y1="${padY + plotH}" x2="${w - padX}" y2="${padY + plotH}" style="stroke:var(--color-line-strong)"/>
        ${maxVal > 0 ? `<polygon points="${areaPts}" fill="url(#malibuUsageFill)"/>` : ''}
        <polyline points="${linePts}" fill="none" style="stroke:${maxVal > 0 ? 'var(--color-accent)' : 'var(--color-line-strong)'}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
        <text x="${w - padX}" y="${padY - 2}" text-anchor="end" style="fill:var(--color-ink-3);font-family:var(--font-mono);" font-size="9.5">${topTick}</text>
      </svg>
      <div class="chart-axis-labels">
        <span>${formatAxisLabel(start, windowKey, { utcDays: usedTimeseries })}</span>
        <span>${formatAxisLabel((start + end) / 2, windowKey, { utcDays: usedTimeseries })}</span>
        <span>${formatAxisLabel(end, windowKey, { utcDays: usedTimeseries })}</span>
      </div>
    </div>`;
}

function downloadCsv(rows, rateCard) {
  const header = ['timestamp', 'model', 'request_id', 'prompt_tokens', 'completion_tokens', 'cached_prompt_tokens', 'est_cost_usd', 'status'];
  const lines = [header.join(',')];
  for (const r of rows) {
    const ts = reqTimestamp(r);
    const est = estimateUsageRowUsd(r, rateCard);
    const cells = [
      ts ? new Date(ts).toISOString() : '',
      r.model || '',
      r.request_id || r.id || '',
      Number(r.prompt_tokens) || 0,
      Number(r.completion_tokens) || 0,
      Number(r.cached_prompt_tokens) || 0,
      est != null ? est.toFixed(6) : '',
      r.status || 'completed',
    ].map((v) => `"${String(v).replace(/"/g, '""')}"`);
    lines.push(cells.join(','));
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `malibu-usage-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function mount(root, { navigate, esc, toast, openAccount, openSignIn, onAuthChanged }) {
  let period = 'today';
  let metric = 'spend';
  let timer = null;
  let lastRequests = [];
  let lastRateCard = null;

  root.innerHTML = `
    <div data-plans-banner-slot></div>
    <div data-survey-slot></div>
    <div class="home-top-bar">
      <p class="sub">Unlimited Plan, router balance, Member Tiers, and recent gateway requests.</p>
      <div class="home-top-actions">
        <button class="btn ghost" type="button" data-go="keys">+ Create API key</button>
        <button class="btn" type="button" data-go="balance">Pricing &amp; Credits</button>
      </div>
    </div>
    <div data-content class="empty">Loading…</div>`;

  const el = root.querySelector('[data-content]');
  const bannerSlot = root.querySelector('[data-plans-banner-slot]');
  const disposeBanner = mountPlansBanner(bannerSlot, {
    isSignedIn: () => authMode() === 'key',
    fetchPlan: getMyPlan,
    getKey: loadKey,
  });
  const disposeSurvey = mountSurveyBanner(root.querySelector('[data-survey-slot]'), { navigate });

  async function handlePrepaidCreate(btn) {
    btn.disabled = true;
    try {
      const choice = await createNoLoginKey({
        create: createPrepaidAccount, save: saveKey, hasCurrentKey: authMode() === 'key',
      });
      if (choice === 'keep') {
        btn.disabled = false;
        return;
      }
      onAuthChanged?.();
      await render();
    } catch (e) {
      toast?.(e?.message || 'Could not create an API key.', 'error');
      btn.disabled = false;
    }
  }

  function formatTimeShort(ts) {
    if (!ts) return '—';
    return new Date(ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function renderRecentRows(requests, rateCard) {
    if (!requests.length) {
      return `<p class="hint" style="margin:8px 0 0;">No gateway requests recorded in this window yet. Send a message in <button type="button" class="linkish" data-go="chat">Chat</button> or via the OpenAI SDK.</p>`;
    }
    const rows = requests.slice(0, 8).map((r) => {
      const ts = reqTimestamp(r);
      const modelName = modelDisplayName(r.model || 'Unknown model');
      const reqId = r.request_id || r.id || '';
      const pTok = Number(r.prompt_tokens) || 0;
      const cTok = Number(r.completion_tokens) || 0;
      const cached = Number(r.cached_prompt_tokens) || 0;
      const cost = estimateUsageRowUsd(r, rateCard);
      const status = String(r.status || 'completed');
      const ok = !/err|fail|cancel/i.test(status);
      return `<tr>
        <td>
          <strong>${esc(modelName)}</strong>
          ${reqId ? `<span class="req-id">${esc(reqId)}</span>` : ''}
        </td>
        <td class="mono-cell">${esc(formatTimeShort(ts))}</td>
        <td class="mono-cell">${formatTokenCount(pTok)} in · ${formatTokenCount(cTok)} out${cached ? ` · ${formatTokenCount(cached)} cached` : ''}</td>
        <td class="mono-cell">${cost != null ? esc(formatMicroUsd(cost)) : '—'}</td>
        <td><span class="badge ${ok ? 'pro' : ''}">${esc(status)}</span></td>
      </tr>`;
    }).join('');
    return `<div class="table-scroll"><table class="table recent-table">
      <thead><tr><th>Model / Request ID</th><th>Time</th><th>Tokens</th><th>Est. Cost</th><th>Status</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>`;
  }

  function renderModelSummary(models, rateCard) {
    if (!models.length) return '';
    const sorted = [...models].sort((a, b) => (Number(b.requests) || 0) - (Number(a.requests) || 0)).slice(0, 5);
    return `<div class="table-scroll" style="margin-top:12px;"><table class="table">
      <thead><tr><th>Top models (${esc(period)})</th><th>Requests</th><th>Tokens</th><th>Est. spend</th></tr></thead>
      <tbody>${sorted.map((m) => {
        const tot = Number(m.total_tokens) || ((Number(m.prompt_tokens) || 0) + (Number(m.completion_tokens) || 0));
        const cost = estimateUsageRowUsd(m, rateCard);
        return `<tr>
          <td>${esc(modelDisplayName(m.model || '—'))}</td>
          <td class="mono-cell">${Number(m.requests) || 0}</td>
          <td class="mono-cell">${formatTokenCount(tot)}</td>
          <td class="mono-cell">${cost != null ? esc(formatMicroUsd(cost)) : '—'}</td>
        </tr>`;
      }).join('')}</tbody>
    </table></div>`;
  }

  async function render() {
    const [status, network] = await Promise.all([
      getStatus().catch(() => null),
      fetchNetworkOverview().catch(() => null),
    ]);
    const net = network?.network || {};
    const totalNodes = status?.pool?.total_providers ?? net.nodes_online ?? '—';
    const readyNodes = status?.pool?.ready ?? '—';
    const renderRailPillsHtml = (pills) => pills
      .map((p) => `<span class="pay-rail-pill${p.cls ? ` ${esc(p.cls)}` : ''}">${esc(p.label)}</span>`)
      .join('');

    if (authMode() !== 'key') {
      const modelsResp = await listPublicModels().catch(() => listModels().catch(() => null));
      const modelSummary = summarizeLiveModels(modelsResp, status, network);
      const freeModels = listActiveFreeAccessModels(modelsResp, { displayName: modelDisplayName });
      const local = aggregateLocalUsage(period === '7d' ? 7 : period === '30d' ? 30 : 1);
      const signedOutPills = buildPaymentRailPills({ signedOut: true });
      const oauthProviders = status?.auth?.google ? 'Google, GitHub' : 'GitHub';
      el.className = '';
      el.innerHTML = `
        <div class="auth-banner">
          <div>
            <h2>Sign in or fund a Pay-As-You-Go account</h2>
            <p>Sign in with ${oauthProviders}, or a Phantom / EVM wallet, then start the <a href="/unlimited/">Unlimited Plan</a> for flat-rate DeepSeek V4.1 Flash 1214 or add a balance for every live model. You can also create an API key without signing in and pay as you go. That key can't be recovered if you lose it.</p>
          </div>
          <div class="row" style="margin-top:0;">
            <button class="btn" type="button" data-action="signin">Sign in</button>
            <button class="btn ghost" type="button" data-action="prepaid">${CREATE_KEY_LABEL}</button>
            <button class="btn ghost" type="button" data-go="chat">Open Chat →</button>
          </div>
        </div>
        <div class="what-you-get-grid" aria-label="What you get on Malibu">
          <div class="what-you-get-card">
            <div class="lbl">Up to 86% cheaper tokens</div>
            <div class="val">DeepSeek V4.1 Flash</div>
            <div class="hint">Compared with DeepSeek's peak API price. Claude, GPT, and Gemini are also below official API rates.</div>
            <button type="button" class="linkish" data-go="models">Compare model discounts →</button>
          </div>
          <div class="what-you-get-card">
            <div class="lbl">Live model routes</div>
            <div class="val">${esc(String(modelSummary.total))} live</div>
            <div class="hint">${modelSummary.uncensored > 0 ? `${modelSummary.uncensored} uncensored open-weight models` : 'Uncensored open weights'}, plus frontier models and hardware-attested Intel TDX / NVIDIA TEE routes.</div>
            <button type="button" class="linkish" data-go="chat">Open Chat &amp; Agent →</button>
          </div>
          <div class="what-you-get-card">
            <div class="lbl">Member Tiers ($9 to $149)</div>
            <div class="val">100% kept</div>
            <div class="hint">Deposits stay spendable forever as credits. Or pick the flat-rate <a href="/unlimited/">Unlimited Plan</a>.</div>
            <button type="button" class="linkish" data-go="balance">See Pricing &amp; rates →</button>
          </div>
        </div>
        ${renderDailyFreeModelsPanelHtml({ models: freeModels, esc })}
        <div class="panel">
          <h2>Payment methods</h2>
          <p class="hint" style="margin:0 0 8px;">Eligible accounts use free daily quota first; your credit balance covers overflow, prepaid-only wallets, and direct router billing.</p>
          <div class="pay-rails-strip">${renderRailPillsHtml(signedOutPills)}</div>
        </div>
        ${local.requests > 0 ? `
        <div class="panel">
          <h2>Local browser activity (30d)</h2>
          <p class="hint" style="margin:0;">${local.requests} requests · ${formatTokenCount(local.tokens)} tokens in this browser. Sign in to sync account-wide API activity.</p>
        </div>` : ''}`;
      return;
    }

    try {
      const [usage, balance, rateCard, planData, passStatus, modelsResp] = await Promise.all([
        getUsage(period),
        getBalance().catch(() => null),
        getRateCard().catch(() => null),
        getMyPlan().catch(() => null),
        getPassStatus().catch(() => null),
        listModels().catch(() => null),
      ]);
      const freeModels = listActiveFreeAccessModels(modelsResp, { displayName: modelDisplayName });
      const freeAccessStatus = parseFreeAccessAccountStatus(planData);
      const passActive = passStatus?.active === true;

      const models = Array.isArray(usage?.models) ? usage.models : [];
      const recent = Array.isArray(usage?.recent_requests) ? usage.recent_requests : [];
      const timeseries = Array.isArray(usage?.timeseries) ? usage.timeseries : null;
      lastRequests = recent;
      lastRateCard = rateCard;

      const q = usage?.quota || {};
      const used = Number(q.daily_tokens_used) || 0;
      const reserved = Number(q.daily_tokens_reserved) || 0;
      const limit = Number(q.daily_tokens_limit) || 0;
      const remaining = Math.max(0, limit - used - reserved);
      const pct = limit > 0 ? quotaPct(usage) : 0;
      const plan = inferPlan(usage);

      let totalRequests = 0;
      let totalTokens = 0;
      let estSpendUsd = 0;
      const sourceList = models.length ? models : recent;
      for (const item of sourceList) {
        totalRequests += models.length ? (Number(item.requests) || 0) : 1;
        totalTokens += Number(item.total_tokens) || ((Number(item.prompt_tokens) || 0) + (Number(item.completion_tokens) || 0));
        const c = estimateUsageRowUsd(item, rateCard);
        if (c != null && Number.isFinite(c)) estSpendUsd += c;
      }

      const heroVal = metric === 'spend'
        ? formatMicroUsd(estSpendUsd)
        : metric === 'requests'
          ? totalRequests.toLocaleString()
          : formatTokenCount(totalTokens);
      const heroLabel = period === 'today' ? 'Today' : (period === '7d' ? 'Last 7 days' : 'Last 30 days');
      const series = buildChartSeries(
        { timeseries, recentRequests: recent },
        period,
        metric,
        rateCard,
        { estimateRowUsd: estimateUsageRowUsd },
      );

      const dayNote = usageDayNote(series, period);

      const avail = Number(balance?.available);
      const creditBal = Number(balance?.credit_balance);
      const totalAvailUsd = Number.isFinite(avail)
        ? (Number.isFinite(creditBal) ? avail + creditBal : avail)
        : (Number.isFinite(creditBal) ? creditBal : null);
      const held = Number(balance?.held);
      const spent = Number(balance?.spent);
      const signedInPills = buildPaymentRailPills({
        balance,
        signedOut: false,
        isTronEnabled: isTronRailEnabled,
        getStripeMeta: getStripeCardMeta,
      });
      const upgradeState = evaluateUpgradePromptState({
        availableUsd: totalAvailUsd,
        quotaPercent: pct,
        dailyTokensLimit: limit,
        planData,
        passActive,
      });
      if (passActive || upgradeState.show) disposeBanner.suppress();
      else disposeBanner.refresh();
      const upgradePromptHtml = renderUpgradePromptHtml(upgradeState, { surface: 'home', esc });
      const passHomeCardHtml = passActive ? renderPassHomeCardHtml(passStatus) : '';

      el.className = '';
      el.innerHTML = `
        <div class="console-quick-strip" aria-label="Quick navigation across Malibu Console">
          <button type="button" class="quick-pill" data-go="models"><strong>Models</strong><span>V4.1 Flash up to 86% off peak</span></button>
          <button type="button" class="quick-pill" data-go="balance"><strong>Member Tiers</strong><span>$9-$149 · 100% credits kept</span></button>
          <button type="button" class="quick-pill" data-go="keys"><strong>API Keys</strong><span>OpenAI &amp; Anthropic URL</span></button>
        </div>
        ${passHomeCardHtml}
        <div class="home-hero-grid">
          <div class="console-card">
            <div class="console-card-head">
              <div>
                <div class="lbl">Usage over time</div>
                <div class="big-metric">${esc(heroVal)}<span class="big-sub">${esc(heroLabel)} · ${totalRequests} req</span></div>
              </div>
              <div class="row" style="margin-top:0;gap:8px;">
                <div class="seg-group" role="group" aria-label="Time window">
                  <button class="seg-btn ${period === 'today' ? 'active' : ''}" type="button" data-period="today">Today</button>
                  <button class="seg-btn ${period === '7d' ? 'active' : ''}" type="button" data-period="7d">7d</button>
                  <button class="seg-btn ${period === '30d' ? 'active' : ''}" type="button" data-period="30d">30d</button>
                </div>
                <div class="seg-group" role="group" aria-label="Metric">
                  <button class="seg-btn ${metric === 'spend' ? 'active' : ''}" type="button" data-metric="spend">Spend</button>
                  <button class="seg-btn ${metric === 'requests' ? 'active' : ''}" type="button" data-metric="requests">Req</button>
                  <button class="seg-btn ${metric === 'tokens' ? 'active' : ''}" type="button" data-metric="tokens">Tokens</button>
                </div>
              </div>
            </div>
            ${renderSvgChart(series, period, metric)}
            <p class="hint" style="margin:8px 0 0;font-size:11.5px;">${series.usedTimeseries
              ? 'Aggregates all gateway requests in your selected window (14d max retention).'
              : 'Timeline plots the latest gateway requests (up to 20 rows, 14d max retention); model totals aggregate your full selected window.'}${dayNote ? ` ${esc(dayNote)}` : ''}${passActive ? ' Pass requests are covered at $0 extra by your Pass allowance. Switch to Tokens or Req to see exact input, cached, and output token counts.' : ''}</p>
            ${renderModelSummary(models, rateCard)}
          </div>

          <div class="console-card">
            <div class="console-card-head" style="margin-bottom:8px;">
              <div>
                <div class="lbl">Available balance</div>
                <div class="big-metric">${Number.isFinite(avail) ? esc(`$${avail.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`) : '—'}<span class="big-sub">USDC</span></div>
              </div>
              <button type="button" class="linkish" data-go="balance">Billing →</button>
            </div>
            <div class="balance-kv">
              <div>
                <div class="balance-kv-lbl">On hold</div>
                <div class="balance-kv-val">${Number.isFinite(held) ? esc(`$${held.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`) : '—'}</div>
              </div>
              <div>
                <div class="balance-kv-lbl">Spent total</div>
                <div class="balance-kv-val">${Number.isFinite(spent) ? esc(`$${spent.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`) : '—'}</div>
              </div>
            </div>
            <button class="btn" type="button" data-go="balance" style="width:100%;justify-content:center;">+ Add credits</button>

            <div class="quota-well">
              <div class="quota-well-head">
                <span>Daily Free Quota (1M/day pool)</span>
                <strong>${limit > 0 ? `${formatTokenCount(remaining)} left` : 'Prepaid ledger'}</strong>
              </div>
              ${limit > 0 ? `
              <div class="bar-track" style="margin:8px 0 6px;"><div class="bar-fill ${pct >= 80 ? 'warn' : ''}" style="width:${pct.toFixed(1)}%"></div></div>
              <div class="hint" style="font-size:11.5px;margin:0;">${formatTokenCount(used + reserved)} of ${formatTokenCount(limit)} daily tokens · applies to GLM 5.3 Flash Uncensored alongside Daily FREE Models.</div>
              ` : `
              <div class="hint" style="font-size:11.5px;margin:6px 0 0;">Pay-as-you-go accounts bill strictly from your credit balance for the 1M/day pool. See Daily FREE Models below for daily <code>-free</code> routes.</div>`}
            </div>

            ${upgradePromptHtml}

            <div class="pay-rails-strip">${renderRailPillsHtml(signedInPills)}</div>
          </div>
        </div>

        ${renderDailyFreeModelsPanelHtml({ models: freeModels, freeAccessStatus, esc })}

        <div class="panel">
          <div class="console-card-head" style="margin-bottom:8px;">
            <div>
              <h2 style="margin:0;">Recent requests</h2>
              <span class="hint" style="font-size:12px;">${recent.length} gateway request${recent.length === 1 ? '' : 's'} shown across Chat, Agent, and API · ${esc(String(totalNodes))} nodes online (${esc(String(readyNodes))} ready)</span>
            </div>
            <div class="row" style="margin-top:0;">
              <button class="btn ghost" type="button" data-export-csv ${recent.length ? '' : 'disabled'}>Export CSV</button>
              <button class="btn ghost" type="button" data-go="activity">View all →</button>
            </div>
          </div>
          ${renderRecentRows(recent, rateCard)}
        </div>`;
    } catch (e) {
      if (isInvalidLocalCredential(e?.status, e?.body)) {
        const cleared = saveKey('');
        if (cleared) {
          onAuthChanged?.();
          render();
          return;
        }
        el.className = 'empty err';
        el.textContent = invalidLocalKeyRecovery.title + ' ' + clearFailedRecovery.hint;
        return;
      }
      el.className = 'empty err';
      el.textContent = e?.message || 'Could not load Home dashboard.';
    }
  }

  const onClick = (e) => {
    const periodBtn = e.target.closest('[data-period]');
    if (periodBtn) {
      period = periodBtn.dataset.period;
      render();
      return;
    }
    const metricBtn = e.target.closest('[data-metric]');
    if (metricBtn) {
      metric = metricBtn.dataset.metric;
      render();
      return;
    }
    if (e.target.closest('[data-action="signin"]')) {
      e.preventDefault();
      (openSignIn || openAccount)?.();
      return;
    }
    const prepaidBtn = e.target.closest('[data-action="prepaid"]');
    if (prepaidBtn) {
      e.preventDefault();
      handlePrepaidCreate(prepaidBtn);
      return;
    }
    if (e.target.closest('[data-export-csv]')) {
      e.preventDefault();
      if (lastRequests.length) downloadCsv(lastRequests, lastRateCard);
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
  timer = setInterval(() => {
    render();
  }, 60_000);
  return () => {
    clearInterval(timer);
    disposeBanner();
    disposeSurvey();
    root.removeEventListener('click', onClick);
  };
}
