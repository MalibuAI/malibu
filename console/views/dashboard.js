import {
  getUsage, getBalance, getStake, getStatus, getRateCard, getMyPlan, createPrepaidAccount,
  listModels, authMode, saveKey, isInvalidLocalCredential,
  formatTokenCount, formatMicroUsd, estimateUsageRowUsd,
  aggregateLocalUsage, inferPlan, quotaPct, fetchNetworkOverview,
} from '../api.js';
import { invalidLocalKeyRecovery, clearFailedRecovery } from '../credential-state.mjs';
import { mountPlansBanner } from '../plans-banner.mjs';
import { evaluateUpgradePromptState, renderUpgradePromptHtml } from './upgrade-prompt.mjs';
import { modelDisplayName } from '../../j/network-routability.mjs';
import { buildChartSeries, reqTimestamp } from './dashboard-helpers.mjs';
import { isTronRailEnabled, getStripeCardMeta } from './balance-helpers.mjs';

export const title = 'Home';

function formatAxisLabel(ts, windowKey) {
  const d = new Date(ts);
  if (windowKey === 'today') return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function renderSvgChart({ buckets, start, now }, windowKey, metric) {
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
            <stop offset="0%" stop-color="#F76B57" stop-opacity="0.34"/>
            <stop offset="100%" stop-color="#F76B57" stop-opacity="0.02"/>
          </linearGradient>
        </defs>
        <line x1="${padX}" y1="${padY}" x2="${w - padX}" y2="${padY}" stroke="rgba(250,251,255,0.08)" stroke-dasharray="3 4"/>
        <line x1="${padX}" y1="${(padY + plotH / 2).toFixed(1)}" x2="${w - padX}" y2="${(padY + plotH / 2).toFixed(1)}" stroke="rgba(250,251,255,0.06)" stroke-dasharray="3 4"/>
        <line x1="${padX}" y1="${padY + plotH}" x2="${w - padX}" y2="${padY + plotH}" stroke="rgba(250,251,255,0.14)"/>
        ${maxVal > 0 ? `<polygon points="${areaPts}" fill="url(#malibuUsageFill)"/>` : ''}
        <polyline points="${linePts}" fill="none" stroke="${maxVal > 0 ? '#F76B57' : 'rgba(255,198,41,0.45)'}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
        <text x="${w - padX}" y="${padY - 2}" text-anchor="end" fill="rgba(250,251,255,0.45)" font-family="JetBrains Mono, monospace" font-size="9.5">${topTick}</text>
      </svg>
      <div class="chart-axis-labels">
        <span>${formatAxisLabel(start, windowKey)}</span>
        <span>${formatAxisLabel((start + now) / 2, windowKey)}</span>
        <span>${formatAxisLabel(now, windowKey)}</span>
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
    <div class="home-top-bar">
      <p class="sub">Discounted router balance, 1M/day free tier on eligible accounts, Malibu Plans, and recent gateway requests.</p>
      <div class="home-top-actions">
        <button class="btn ghost" type="button" data-go="keys">+ Create API key</button>
        <button class="btn" type="button" data-go="balance">Plans &amp; Credits</button>
      </div>
    </div>
    <div data-content class="empty">Loading…</div>`;

  const el = root.querySelector('[data-content]');
  const bannerSlot = root.querySelector('[data-plans-banner-slot]');
  const disposeBanner = mountPlansBanner(bannerSlot, {
    isSignedIn: () => authMode() === 'key',
    fetchPlan: getMyPlan,
  });

  async function handlePrepaidCreate(btn) {
    btn.disabled = true;
    try {
      const res = await createPrepaidAccount();
      const apiKey = res?.api_key || res?.key || '';
      if (!apiKey) {
        toast?.('Prepaid account created — inspect API keys or Billing.', 'error');
        btn.disabled = false;
        return;
      }
      if (!saveKey(apiKey)) {
        toast?.('Could not store API key in this browser.', 'error');
        btn.disabled = false;
        return;
      }
      onAuthChanged?.();
      toast?.('Keyless USDC account created and saved on this device. Back up your key in API keys.');
      await render();
    } catch (e) {
      toast?.(e?.message || 'Could not create keyless prepaid account.', 'error');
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
    const [status, network, modelsResp] = await Promise.all([
      getStatus().catch(() => null),
      fetchNetworkOverview().catch(() => null),
      listModels().catch(() => null),
    ]);
    const net = network?.network || {};
    const totalNodes = status?.pool?.total_providers ?? net.nodes_online ?? '—';
    const readyNodes = status?.pool?.ready ?? '—';
    const liveModelList = Array.isArray(modelsResp?.data) ? modelsResp.data : [];
    const liveModelsCount = liveModelList.length > 0
      ? liveModelList.length
      : (Array.isArray(status?.models) ? status.models.length : (net.models_live ?? '—'));
    const uncensoredCount = liveModelList.filter((m) => String(m?.id || '').toLowerCase().includes('uncensored')).length;

    if (authMode() !== 'key') {
      const local = aggregateLocalUsage(period === '7d' ? 7 : period === '30d' ? 30 : 1);
      el.className = '';
      el.innerHTML = `
        <div class="auth-banner">
          <div>
            <h2>Sign in or fund a Pay-As-You-Go account</h2>
            <p>Sign in with Google, GitHub, or an active Phantom / EVM wallet (or mint an instant email API key) to unlock <strong>1,000,000 free tokens/day</strong> on eligible free-tier models (no card, no KYC). Brand-new empty wallets start in prepaid mode and unlock the 1M/day tier after any $1+ deposit, or you can create a keyless USDC prepaid API account for pay-per-token routing.</p>
          </div>
          <div class="row" style="margin-top:0;">
            <button class="btn" type="button" data-action="signin">Sign in</button>
            <button class="btn ghost" type="button" data-action="prepaid">Create keyless USDC key</button>
            <button class="btn ghost" type="button" data-go="chat">Open Chat →</button>
          </div>
        </div>
        <div class="what-you-get-grid" aria-label="What you get on Malibu">
          <div class="what-you-get-card">
            <div class="lbl">Up to 95% cheaper tokens</div>
            <div class="val">All live models</div>
            <div class="hint">DeepSeek V4.1 Flash, Claude, GPT, and Gemini below official API rates.</div>
            <button type="button" class="linkish" data-go="models">Compare model discounts →</button>
          </div>
          <div class="what-you-get-card">
            <div class="lbl">Live model routes</div>
            <div class="val">${esc(String(liveModelsCount))} live</div>
            <div class="hint">${uncensoredCount > 0 ? `${uncensoredCount} uncensored open-weight models` : 'Uncensored open weights'}, plus frontier models and hardware-attested Intel TDX / NVIDIA TEE routes.</div>
            <button type="button" class="linkish" data-go="chat">Open Chat &amp; Agent →</button>
          </div>
          <div class="what-you-get-card">
            <div class="lbl">Malibu Plans ($9 to $149)</div>
            <div class="val">100% kept</div>
            <div class="hint">Deposits stay spendable forever as credits, or pick $25 flat-rate Unlimited Flash.</div>
            <button type="button" class="linkish" data-go="balance">See Plans &amp; rates →</button>
          </div>
          <div class="what-you-get-card">
            <div class="lbl">API Key Sellers Market</div>
            <div class="val">Earn USDC</div>
            <div class="hint">List spare lab keys or surplus cloud quota, set 50% to 95% rates, earn Base USDC.</div>
            <button type="button" class="linkish" data-go="earn">Open Seller Earn →</button>
          </div>
        </div>
        <div class="panel">
          <h2>Payment methods</h2>
          <p class="hint" style="margin:0 0 8px;">Eligible accounts use free daily quota first; your credit balance covers overflow, prepaid-only wallets, and direct router billing.</p>
          <div class="pay-rails-strip">
            <span class="pay-rail-pill live">● Card (Stripe) · Live</span>
            <span class="pay-rail-pill live">● USDC on Base (x402) · Live</span>
            <span class="pay-rail-pill live">● USDT on Tron (TRC-20) · Live</span>
            <span class="pay-rail-pill live">● Keyless Prepaid API · Live</span>
          </div>
        </div>
        ${local.requests > 0 ? `
        <div class="panel">
          <h2>Local browser activity (30d)</h2>
          <p class="hint" style="margin:0;">${local.requests} requests · ${formatTokenCount(local.tokens)} tokens in this browser. Sign in to sync account-wide API activity.</p>
        </div>` : ''}`;
      return;
    }

    try {
      const [usage, balance, stake, rateCard, planData] = await Promise.all([
        getUsage(period),
        getBalance().catch(() => null),
        getStake().catch(() => null),
        getRateCard().catch(() => null),
        getMyPlan().catch(() => null),
      ]);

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

      const avail = Number(balance?.available);
      const creditBal = Number(balance?.credit_balance);
      const totalAvailUsd = Number.isFinite(avail)
        ? (Number.isFinite(creditBal) ? avail + creditBal : avail)
        : (Number.isFinite(creditBal) ? creditBal : null);
      const held = Number(balance?.held);
      const spent = Number(balance?.spent);
      const tronLive = isTronRailEnabled(balance);
      const stripeLive = getStripeCardMeta(balance).enabled;
      const stakeAllowance = stake?.daily_tokens_limit ?? stake?.allowance ?? stake?.daily_allowance ?? null;
      const upgradeState = evaluateUpgradePromptState({
        availableUsd: totalAvailUsd,
        quotaPercent: pct,
        dailyTokensLimit: limit,
        planData,
      });
      if (upgradeState.show && bannerSlot) {
        bannerSlot.innerHTML = '';
      } else if (!upgradeState.show) {
        disposeBanner.refresh();
      }
      const upgradePromptHtml = renderUpgradePromptHtml(upgradeState, { surface: 'home', esc });

      el.className = '';
      el.innerHTML = `
        <div class="console-quick-strip" aria-label="Quick navigation across Malibu Console">
          <button type="button" class="quick-pill" data-go="models"><strong>Models</strong><span>Up to 95% off official</span></button>
          <button type="button" class="quick-pill" data-go="balance"><strong>Malibu Plans</strong><span>$9-$149 · 100% credits kept</span></button>
          <button type="button" class="quick-pill" data-go="keys"><strong>API Keys</strong><span>OpenAI &amp; Anthropic URL</span></button>
          <button type="button" class="quick-pill" data-go="earn"><strong>Sell API Keys</strong><span>Earn Base USDC</span></button>
        </div>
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
              : 'Timeline plots the latest gateway requests (up to 20 rows, 14d max retention); model totals aggregate your full selected window.'}</p>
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
                <span>Daily Free Quota (${esc(usage?.billing_class || q.billing_class || plan.label)})</span>
                <strong>${limit > 0 ? `${formatTokenCount(remaining)} left` : 'Prepaid ledger'}</strong>
              </div>
              ${limit > 0 ? `
              <div class="bar-track" style="margin:8px 0 6px;"><div class="bar-fill ${pct >= 80 ? 'warn' : ''}" style="width:${pct.toFixed(1)}%"></div></div>
              <div class="hint" style="font-size:11.5px;margin:0;">${formatTokenCount(used + reserved)} of ${formatTokenCount(limit)} daily tokens · applies to eligible free-tier pool models.</div>
              ` : `
              <div class="hint" style="font-size:11.5px;margin:6px 0 0;">Pay-as-you-go accounts bill strictly from your credit balance with zero daily free grant.</div>`}
              ${stakeAllowance != null ? `<div class="hint" style="font-size:11.5px;margin:6px 0 0;color:#FFC629;">$MALIBU stake allowance: +${formatTokenCount(Number(stakeAllowance) || 0)}/day</div>` : ''}
            </div>

            ${upgradePromptHtml}

            <div class="pay-rails-strip">
              <span class="pay-rail-pill live">● USDC (Base)</span>
              ${tronLive ? '<span class="pay-rail-pill live">● USDT (Tron)</span>' : ''}
              ${stripeLive ? '<span class="pay-rail-pill live">● Card (Stripe)</span>' : ''}
            </div>
          </div>
        </div>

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
    root.removeEventListener('click', onClick);
  };
}
