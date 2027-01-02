// Malibu Pass ($4.99) & Malibu Pass Plus ($9.99) Console panel helpers.
import { passSignInCardHtml } from '../../src/pass-signin.mjs';
import {
  PASS_BONUS_MODELS,
  PASS_DISCLOSURES,
  PASS_ERROR_MESSAGES,
  PASS_PLANS,
  getPassTierById,
  normalizePassCatalog,
} from '../../src/plans-data.mjs';
import { passSaleBadge, passSalesText } from '../../src/pass-sale.mjs';
import { passBoardShown } from '../../src/pass-board.mjs';
import { catalogWithPassSeat, normalizePassLine, renderPassLineHtml } from './pass-waitlist.mjs';

export function escapePassHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}

export function formatPassUnits(units) {
  const n = Number(units || 0);
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return String(Math.round(n));
}

export function formatPassPriceUsd(priceUsd) {
  const n = Number(priceUsd || 0);
  if (!Number.isFinite(n) || n <= 0) return '$0.00';
  return `$${n.toFixed(2)}`;
}

function clampPct(used, cap) {
  const u = Number(used || 0);
  const c = Number(cap || 0);
  if (!Number.isFinite(u) || !Number.isFinite(c) || c <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((u / c) * 1000) / 10));
}

function formatPct(pct) {
  const n = Math.max(0, Math.min(100, Number(pct) || 0));
  if (n === 0 || n === 100) return String(n);
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

function formatPeakValue(usd, { approximate = true } = {}) {
  const n = Number(usd || 0);
  if (!Number.isFinite(n) || n <= 0) return '$0';
  const prefix = approximate ? '~' : '';
  if (n < 1) return `${prefix}$${n.toFixed(2)}`;
  return `${prefix}$${Math.round(n).toLocaleString('en-US')}`;
}

/**
 * Extracts a structured Pass error message from a gateway Error object or code string.
 */
export function passErrorMessage(errOrCode, fallback = 'Could not complete Malibu Pass request.') {
  const code = typeof errOrCode === 'string'
    ? errOrCode.trim().toLowerCase()
    : String(errOrCode?.code || errOrCode?.error?.code || '').trim().toLowerCase();
  if (code && Object.hasOwn(PASS_ERROR_MESSAGES, code)) {
    return PASS_ERROR_MESSAGES[code];
  }
  const msg = typeof errOrCode === 'object' ? String(errOrCode?.message || '').trim() : '';
  return msg || fallback;
}

/**
 * Computes the monthly and daily (any 24 hours) progress metrics plus the
 * contextual Malibu Unlimited ($29/mo) nudge trigger. A tighter first-day cap,
 * if the backend sets one, replaces the daily one while it is active.
 */
export function passProgressMetrics(status) {
  const s = status && typeof status === 'object' ? status : {};
  const spec = getPassTierById(s.tier);
  const periodUsed = Math.max(0, Number(s.period_units) || 0);
  const periodCap = Number(s.units_per_period) > 0 ? Number(s.units_per_period) : (spec.unitsPerPeriod || 0);
  const periodPct = clampPct(periodUsed, periodCap);
  const periodRemaining = Math.max(0, periodCap - periodUsed);
  const periodPctLeft = periodCap > 0 ? Math.max(0, Math.min(100, Math.round((100 - periodPct) * 10) / 10)) : 0;

  const day1Cap = Number(s.day1_units_cap) || 0;
  const r24hCap = Number(s.rolling_24h_units_cap) || 0;
  const useDay1 = s.day1_active === true && day1Cap > 0 && (r24hCap <= 0 || day1Cap < r24hCap);
  const dailyUnits = Math.max(0, Number(useDay1 ? s.day1_units : s.rolling_24h_units) || 0);
  const dailyCap = useDay1 ? day1Cap : r24hCap;
  const dailyPct = clampPct(dailyUnits, dailyCap);
  const dailyRemaining = Math.max(0, dailyCap - dailyUnits);
  const dailyPctLeft = dailyCap > 0 ? Math.max(0, Math.min(100, Math.round((100 - dailyPct) * 10) / 10)) : 0;

  const peakTotalUsd = Number(spec.peakValueUsd) || 0;
  const peakUsedUsd = periodCap > 0 ? Math.min(peakTotalUsd, peakTotalUsd * (periodUsed / periodCap)) : 0;
  const peakRemainingUsd = Math.max(0, peakTotalUsd - peakUsedUsd);

  const hasRequests = s.requests !== undefined && s.requests !== null && Number.isFinite(Number(s.requests));
  const requests = hasRequests ? Math.max(0, Math.floor(Number(s.requests))) : null;

  const nudgeForMonthly = periodPct >= 70;
  const nudgeForDaily = dailyPct >= 80;
  return {
    periodUsed,
    periodCap,
    periodRemaining,
    periodPct,
    periodPctLeft,
    dailyUnits,
    dailyCap,
    dailyRemaining,
    dailyPct,
    dailyPctLeft,
    dailyShare: Math.round(clampPct(dailyCap, periodCap)),
    peakTotalUsd,
    peakUsedUsd,
    peakRemainingUsd,
    requests,
    r1hPct: clampPct(s.rolling_1h_units, s.rolling_1h_units_cap),
    r7dPct: clampPct(s.rolling_7d_units, s.rolling_7d_units_cap),
    showUnlimitedNudge: nudgeForMonthly || nudgeForDaily,
    nudgeReason: nudgeForMonthly ? 'monthly' : (nudgeForDaily ? 'daily' : ''),
  };
}

function formatDateUtc(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

function renderMeterHtml(label, used, cap, pct, note = '') {
  const numCap = Number(cap) || 0;
  const numUsed = Math.max(0, Number(used) || 0);
  const hasCap = numCap > 0;
  const remaining = Math.max(0, numCap - numUsed);
  const pctLeft = hasCap ? Math.max(0, Math.min(100, Math.round((100 - pct) * 10) / 10)) : 0;
  const fillClass = pct >= 90 ? 'is-danger' : (pct >= 70 ? 'is-warn' : '');
  const metaText = hasCap
    ? `${formatPassUnits(numUsed)} / ${formatPassUnits(numCap)} units${note ? ` · ${note}` : ''}`
    : `${formatPassUnits(numUsed)} units${note ? ` · ${note}` : ''}`;
  const rightHtml = hasCap
    ? `<span class="unl-lane-right"><strong>${formatPct(pctLeft)}% left</strong> <span class="unl-lane-muted">· ${escapePassHtml(formatPassUnits(remaining))} units left</span></span>`
    : `<span class="unl-lane-right">${escapePassHtml(formatPassUnits(numUsed))} units</span>`;
  return `<div class="unl-lane pass-lane${fillClass ? ` ${fillClass}` : ''}">
    <div class="unl-lane-head">
      <span class="unl-lane-left"><strong>${escapePassHtml(label)}</strong> <span class="unl-lane-muted">· ${escapePassHtml(metaText)}</span></span>
      ${rightHtml}
    </div>
    ${hasCap ? `<div class="unl-lane-track" role="progressbar" aria-label="${escapePassHtml(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(pct)}"><div class="unl-lane-fill ${fillClass}" style="width:${pct}%"></div></div>` : ''}
  </div>`;
}

function renderPassUsageDetailsHtml() {
  return `<details class="unl-lane-details" data-pass-usage-details>
    <summary>How usage is counted</summary>
    <p>Output tokens count 1:1, fresh input is 4x cheaper (0.25x), and cached input is 200x cheaper (0.005x). Each hour of your rolling 24-hour allowance frees up 24 hours later. Check Home or Activity for exact per-request input, cached, and output token counts.</p>
  </details>`;
}

/**
 * Compact active-Pass summary card for Console Home.
 * Returns '' when the account has no active Pass.
 */
export function renderPassHomeCardHtml(status) {
  if (!status || status.active !== true) return '';
  const spec = getPassTierById(status.tier);
  const metrics = passProgressMetrics(status);
  const periodEnd = formatDateUtc(status.period_end_utc);
  const cancelling = status.cancel_at_period_end === true;
  const approxLeft = metrics.periodUsed > 0 && metrics.periodRemaining > 0;
  const peakLeftText = `${formatPeakValue(metrics.peakRemainingUsd, { approximate: approxLeft })} of $${metrics.peakTotalUsd} Peak value`;

  const kpis = [
    [
      'Monthly remaining',
      `${formatPct(metrics.periodPctLeft)}% left`,
      `${formatPassUnits(metrics.periodRemaining)} units · ${peakLeftText}`,
    ],
    ...(metrics.dailyCap > 0
      ? [[
        'Last 24 hours left',
        `${formatPct(metrics.dailyPctLeft)}% left`,
        `${formatPassUnits(metrics.dailyRemaining)} of ${formatPassUnits(metrics.dailyCap)} units`,
      ]]
      : []),
    ...(metrics.requests !== null
      ? [[
        'Requests this period',
        metrics.requests.toLocaleString('en-US'),
        'Covered at $0 extra',
      ]]
      : []),
    [
      cancelling ? 'Ends' : 'Resets',
      periodEnd ? `${periodEnd} UTC` : '30-day cycle',
      `${Number(status.max_concurrent_slots) || spec.maxConcurrentSlots} streams · ${Number(status.rpm_limit) || spec.rpmLimit} RPM`,
    ],
  ];

  return `<section class="panel pass-home-card" data-pass-home-card aria-labelledby="pass-home-title">
    <div class="billing-col-head">
      <div>
        <div class="pass-unlimited-kicker">Active Pass · Hard monthly cap</div>
        <h2 id="pass-home-title" style="margin:2px 0 0;">${escapePassHtml(spec.name)} (${escapePassHtml(formatPassPriceUsd(spec.priceUsd))}/mo)</h2>
      </div>
      <div class="row" style="margin-top:0;gap:8px;align-items:center;">
        <span class="badge pro">${escapePassHtml(cancelling ? 'Cancelling' : (status.status || 'active'))}</span>
        <a href="/console/balance/?plan=${escapePassHtml(spec.id)}" class="btn ghost sm" data-pass-manage-link>Manage Pass →</a>
      </div>
    </div>
    <dl class="unl-sub-rows pass-kpi-grid pass-home-kpis">
      ${kpis.map(([k, v, sub]) => `<div><dt>${escapePassHtml(k)}</dt><dd>${escapePassHtml(v)}</dd><dd class="pass-kpi-sub">${escapePassHtml(sub)}</dd></div>`).join('')}
    </dl>
    ${renderMeterHtml('Monthly allowance', metrics.periodUsed, metrics.periodCap, metrics.periodPct, 'hard stop, no rollover')}
    ${metrics.dailyCap > 0 ? renderMeterHtml('Last 24 hours', metrics.dailyUnits, metrics.dailyCap, metrics.dailyPct, metrics.dailyShare ? `up to ${metrics.dailyShare}% of your month` : '') : ''}
  </section>`;
}

/**
 * Concise active-Pass allowance summary for Console Limits.
 * Returns '' when the account has no active Pass.
 */
export function renderPassLimitsPanelHtml(status) {
  if (!status || status.active !== true) return '';
  const spec = getPassTierById(status.tier);
  const metrics = passProgressMetrics(status);
  const periodEnd = formatDateUtc(status.period_end_utc);
  const approxLeft = metrics.periodUsed > 0 && metrics.periodRemaining > 0;

  return `<section class="panel pass-limits-panel" data-pass-limits-panel aria-labelledby="pass-limits-title">
    <div class="billing-col-head">
      <div>
        <div class="pass-unlimited-kicker">Pass Allowance</div>
        <h2 id="pass-limits-title" style="margin:2px 0 0;">${escapePassHtml(spec.name)} (${escapePassHtml(formatPassPriceUsd(spec.priceUsd))}/mo)</h2>
      </div>
      <a href="/console/balance/?plan=${escapePassHtml(spec.id)}" class="btn ghost sm">Manage Pass →</a>
    </div>
    <p class="hint" style="margin:6px 0 0;">${escapePassHtml(`${formatPeakValue(metrics.peakRemainingUsd, { approximate: approxLeft })} of $${metrics.peakTotalUsd} Peak value remaining${periodEnd ? ` · resets ${periodEnd} UTC` : ''}.`)}</p>
    ${renderMeterHtml('Monthly allowance', metrics.periodUsed, metrics.periodCap, metrics.periodPct, 'hard stop, no rollover')}
    ${metrics.dailyCap > 0 ? renderMeterHtml('Last 24 hours', metrics.dailyUnits, metrics.dailyCap, metrics.dailyPct, metrics.dailyShare ? `up to ${metrics.dailyShare}% of your month` : '') : ''}
    ${renderPassUsageDetailsHtml()}
  </section>`;
}

/** The same setup prompt as on /passes/. */
export const PASS_SETUP_PROMPT = 'Set me up with Malibu by following https://malibu.tech/SETUP.md. Use the model deepseek-v4.1-flash-1214.';

/** What to do after buying. Shown until the Pass has been used in the current period. */
function renderPassSetupHtml() {
  return `<div class="pass-setup" data-pass-setup>
    <h3>Your Pass is active. Set up your coding agent.</h3>
    <p class="hint">Paste this into Claude Code, Codex, Cursor or another coding agent. It shows you a link and a code. Approve it while signed in to this account, and the agent sets itself up.</p>
    <code>${escapePassHtml(PASS_SETUP_PROMPT)}</code>
    <div class="row">
      <button type="button" class="btn sm" data-pass-copy-setup>Copy prompt</button>
      <a href="/console/keys/" class="btn ghost sm">Create an API key instead</a>
    </div>
    <p class="hint">Already set up? Keep your key and choose the model <span class="mono">deepseek-v4.1-flash-1214</span>.</p>
  </div>`;
}

/**
 * Renders the Malibu Pass Console panel.
 * Returns '' when the account has no active Pass and catalog sales/waitlist are both off.
 */
export function renderPassPanelHtml({
  catalog = null,
  status = null,
  busy = false,
  error = '',
  errorCode = '',
  notice = '',
  inviteCode = '',
  waitlistTier = 'pass',
  waitlistEmail = '',
  waitlistJoinedTier = '',
  waitlistError = '',
  emailError = '',
  waitlistOpen = false,
  unlimitedActive = null,
  unlimitedUnpaid = false,
  unlimitedUnavailable = false,
  waitlist = null,
} = {}) {
  const line = normalizePassLine(waitlist);
  const passCatalog = normalizePassCatalog(catalogWithPassSeat(catalog, line));
  const active = Boolean(status && status.active === true);
  // No offer to an account that cannot have the Pass.
  if (!active && ((!passCatalog.visible && !line) || passBlocked(status))) return '';

  const bonusText = PASS_BONUS_MODELS.map((m) => `${m.name} (${m.note})`).join(' · ');

  if (active) {
    const spec = getPassTierById(status.tier);
    const metrics = passProgressMetrics(status);
    const periodEnd = formatDateUtc(status.period_end_utc);
    const cancelling = status.cancel_at_period_end === true;
    const paygOn = status.payg_fallback === true;
    const slots = Number(status.max_concurrent_slots) || spec.maxConcurrentSlots;
    const rpm = Number(status.rpm_limit) || spec.rpmLimit;

    const nudgeHtml = metrics.showUnlimitedNudge && !unlimitedUnavailable && status.subscriptions_unavailable !== true
      ? `<div class="pass-nudge" data-pass-unlimited-nudge>
          <div>
            <strong>${metrics.nudgeReason === 'monthly' ? `You have used ${Math.round(metrics.periodPct)}% of your monthly Pass cap.` : `You have used ${Math.round(metrics.dailyPct)}% of your daily Pass limit.`}</strong>
            <span>Malibu Unlimited ($29/mo) has no monthly token cap and includes DeepSeek V4.1 Flash 1214 Uncensored Free.</span>
          </div>
          <a href="/console/balance/?plan=unlimited" class="btn sm">Upgrade to Unlimited</a>
        </div>`
      : '';

    const cancelControl = cancelling
      ? `<span class="badge">Ends ${escapePassHtml(periodEnd || 'at period end')}</span>`
      : `<button type="button" class="btn ghost sm" data-pass-cancel ${busy ? 'disabled' : ''}>Cancel at period end</button>`;

    const approx = metrics.periodUsed > 0 && metrics.periodRemaining > 0;
    const peakLeftLabel = `${formatPeakValue(metrics.peakRemainingUsd, { approximate: approx })} of $${metrics.peakTotalUsd} Peak value left`;
    const peakUsedLabel = `${formatPeakValue(metrics.peakUsedUsd, { approximate: approx })} Peak value used`;
    const usedSub = metrics.requests !== null
      ? `${metrics.requests.toLocaleString('en-US')} req · ${peakUsedLabel}`
      : peakUsedLabel;
    const kpiRows = [
      [
        'Monthly remaining',
        `${formatPassUnits(metrics.periodRemaining)} units (${formatPct(metrics.periodPctLeft)}%)`,
        peakLeftLabel,
      ],
      [
        'Used this period',
        `${formatPassUnits(metrics.periodUsed)} / ${formatPassUnits(metrics.periodCap)}`,
        usedSub,
      ],
      metrics.dailyCap > 0
        ? [
          'Last 24 hours left',
          `${formatPassUnits(metrics.dailyRemaining)} units (${formatPct(metrics.dailyPctLeft)}%)`,
          `${formatPassUnits(metrics.dailyUsed)} / ${formatPassUnits(metrics.dailyCap)} used`,
        ]
        : [
          'Last 24 hours left',
          'No 24h cap',
          'Tracked against monthly cap',
        ],
      [
        'Cycle & limits',
        periodEnd ? `${periodEnd} UTC` : '30-day cycle',
        `${slots} streams · ${rpm} RPM`,
      ],
    ];

    return `<section class="panel pass-console-panel" id="pass-section" data-pass-panel="active" aria-labelledby="pass-panel-title">
      <div class="billing-col-head">
        <div>
          <div class="pass-unlimited-kicker">Active subscription · Hard monthly cap</div>
          <h2 id="pass-panel-title" style="margin:2px 0 0;">${escapePassHtml(spec.name)} (${escapePassHtml(formatPassPriceUsd(spec.priceUsd))}/mo)</h2>
        </div>
        <span class="badge pro">${escapePassHtml(cancelling ? 'Cancelling' : (status.status || 'active'))}</span>
      </div>
      <p class="hint" style="margin:6px 0 12px;">
        ${escapePassHtml(periodEnd ? `Current period ends ${periodEnd} UTC` : '30-day billing cycle')}.
        Included free model: ${escapePassHtml(bonusText)}.
      </p>
      ${Number(status.period_units) > 0 || unlimitedActive === true ? '' : renderPassSetupHtml()}
      <dl class="unl-sub-rows pass-kpi-grid" data-pass-kpi-grid>
        ${kpiRows.map(([k, v, sub]) => `<div><dt>${escapePassHtml(k)}</dt><dd>${escapePassHtml(v)}</dd><dd class="pass-kpi-sub">${escapePassHtml(sub)}</dd></div>`).join('')}
      </dl>
      ${renderMeterHtml('Monthly weighted units', metrics.periodUsed, metrics.periodCap, metrics.periodPct, 'hard stop, no rollover')}
      ${metrics.dailyCap > 0 ? renderMeterHtml('Last 24 hours', metrics.dailyUnits, metrics.dailyCap, metrics.dailyPct, metrics.dailyShare ? `up to ${metrics.dailyShare}% of your month` : '') : ''}
      ${Number(status.rolling_1h_units_cap) > 0 ? renderMeterHtml('Last hour', status.rolling_1h_units, status.rolling_1h_units_cap, metrics.r1hPct) : ''}
      ${Number(status.rolling_7d_units_cap) > 0 ? renderMeterHtml('Last 7 days', status.rolling_7d_units, status.rolling_7d_units_cap, metrics.r7dPct) : ''}
      ${renderPassUsageDetailsHtml()}
      ${nudgeHtml}
      <div class="pass-toggle-row">
        <label class="pass-toggle-label">
          <input type="checkbox" data-pass-payg-toggle ${paygOn ? 'checked' : ''} ${busy ? 'disabled' : ''} />
          <span><strong>Opt-in PAYG overflow</strong> (off by default). When enabled, requests past your daily limit${metrics.dailyShare ? ` (${metrics.dailyShare}% of your month in any 24 hours)` : ''}, past your monthly cap or during pacing bill your credit balance at standard PAYG rates.</span>
        </label>
        ${cancelControl}
      </div>
      ${cancelling && status.renewal_locked === true ? `<p class="hint" data-pass-not-renewed>Malibu does not renew this plan. It works until ${escapePassHtml(periodEnd || 'the end of this period')}, and you will not be charged for it again. After that you can still use pay as you go.</p>` : ''}
      ${error ? `<p class="hint pass-error-msg" role="alert">${escapePassHtml(error)}</p>` : ''}
      ${notice ? `<p class="hint" role="status">${escapePassHtml(notice)}</p>` : ''}
    </section>`;
  }

  const tiers = passCatalog.tiers.length ? passCatalog.tiers : PASS_PLANS.map((p) => ({ ...p, ctaMode: 'hidden' }));
  const visibleTiers = tiers.filter((t) => t.ctaMode !== 'hidden');
  if (!visibleTiers.length && !line) return '';

  // Tiers that the account already waits for, or has a seat in, need no form.
  const inLine = new Set([...(line?.waiting || []), ...(line?.offers || []), ...(line?.unchecked || [])].map((t) => t.id));
  const isLine = passCatalog.waitlistLine;
  const saleText = passSalesText(tiers);
  const formPlans = PASS_PLANS.filter((p) => !inLine.has(p.id));
  const showWaitlistForm = passCatalog.waitlistEnabled && formPlans.length > 0 && (waitlistOpen || visibleTiers.some((t) => t.ctaMode === 'waitlist' && !inLine.has(t.id)));
  const cardsHtml = visibleTiers.map((t) => {
    const actionHtml = t.ctaMode === 'buy'
      ? `<button type="button" class="btn sm" data-pass-checkout="${escapePassHtml(t.id)}" ${busy ? 'disabled' : ''}>Get ${escapePassHtml(t.name)} · ${escapePassHtml(formatPassPriceUsd(t.priceUsd))}/mo</button>`
      : inLine.has(t.id) ? '<span class="badge">You are on the waitlist</span>'
      : t.ctaMode === 'sale' ? '<span class="badge">Only for the waitlist now</span>'
      : `<button type="button" class="btn ghost sm" data-pass-waitlist-pick="${escapePassHtml(t.id)}" ${busy ? 'disabled' : ''}>${isLine ? 'Join the waitlist' : 'Join Round 2 waitlist'}</button>`;
    const badgeHtml = isLine
      ? `<span class="badge${t.ctaMode === 'buy' ? ' pro' : ''}">${escapePassHtml(line?.offers.some((o) => o.id === t.id) ? 'You can buy now' : passSaleBadge(t))}</span>`
      : t.soldOut
      ? '<span class="badge">Round 1 sold out</span>'
      : `<span class="badge pro">Round 1 · ${t.batchSeats} seats</span>`;
    return `<article class="pass-offer-card" data-pass-tier="${escapePassHtml(t.id)}">
      <div class="pass-offer-head">
        <strong>${escapePassHtml(t.name)}</strong>
        ${badgeHtml}
      </div>
      <div class="pass-offer-price">${escapePassHtml(formatPassPriceUsd(t.priceUsd))}<span> / month</span></div>
      <p class="hint" style="margin:6px 0 8px;">Up to $${t.peakValueUsd} DeepSeek Peak value (${escapePassHtml(t.unitsLabel)} weighted units, hard cap) · ${t.maxConcurrentSlots} concurrent streams · ${t.rpmLimit} RPM · <a href="/passes/#limits">Up to 20% of your month in any 24 hours</a>.</p>
      <div class="pass-offer-action">${actionHtml}</div>
    </article>`;
  }).join('');

  const repNote = errorCode === 'pass_reputation_required'
    ? `<div class="pass-eligibility-box" role="alert"><strong>Not eligible yet:</strong> ${escapePassHtml(PASS_ERROR_MESSAGES.pass_reputation_required)}</div>`
    : '';

  const waitlistHtml = showWaitlistForm
    ? `<form class="pass-waitlist-form" data-pass-waitlist-form>
        <div class="lbl">${isLine ? 'Waitlist' : 'Round 2 waitlist'}</div>
        <div class="row" style="gap:8px;flex-wrap:wrap;align-items:center;">
          <select name="tier" aria-label="Pass tier for waitlist" data-pass-waitlist-tier>
            ${formPlans.map((p) => `<option value="${escapePassHtml(p.id)}" ${waitlistTier === p.id ? 'selected' : ''}>${escapePassHtml(p.name)} (${escapePassHtml(formatPassPriceUsd(p.priceUsd))}/mo)</option>`).join('')}
          </select>
          <input type="email" name="email" placeholder="you@example.com (optional)" value="${escapePassHtml(waitlistEmail)}" data-pass-waitlist-email />
          <button type="submit" class="btn ghost sm" ${busy ? 'disabled' : ''}>Join waitlist</button>
        </div>
        ${waitlistJoinedTier && !line ? `<p class="hint" role="status">Joined Round 2 waitlist for ${escapePassHtml(getPassTierById(waitlistJoinedTier).name)}.</p>` : ''}
        ${waitlistError ? `<p class="hint pass-error-msg" role="alert">${escapePassHtml(waitlistError)}</p>` : ''}
      </form>`
    : '';

  return `<section class="panel pass-console-panel" id="pass-section" data-pass-panel="offer" aria-labelledby="pass-panel-title">
    <div class="billing-col-head">
      <div>
        <div class="pass-unlimited-kicker">Hard-capped monthly plans${isLine ? '' : ' · Round 1'}</div>
        <h2 id="pass-panel-title" style="margin:2px 0 0;">Malibu Pass &amp; Pass Plus</h2>
      </div>
      <a href="/plans/#pass" class="btn ghost sm">Compare plans ↗</a>
    </div>
    ${saleText ? `<p class="hint" style="margin:6px 0 12px;" data-pass-sale><strong>${escapePassHtml(saleText)}</strong></p>` : ''}
    ${renderPassLineHtml(line, { busy, canJoin: passCatalog.waitlistEnabled, email: waitlistEmail, emailError, sales: Object.fromEntries(tiers.map((t) => [t.id, t.sale])), boardShown: passBoardShown(catalog) })}
    <p class="hint" style="margin:6px 0 12px;">
      Daily free model included: ${escapePassHtml(bonusText)}.
      DeepSeek V4.1 Flash 1214 Uncensored Free is included with Malibu Unlimited ($29), Pro, and Max Member Tiers.
    </p>
    ${unlimitedActive === true ? '<p class="pass-eligibility-box" data-pass-has-unlimited><strong>You already have Unlimited.</strong> It covers the same model without a monthly cap, so a Pass would not be used while Unlimited is active.</p>' : ''}
    ${unlimitedUnpaid ? '<p class="pass-eligibility-box" data-pass-unlimited-unpaid><strong>You have an Unlimited subscription without a completed payment.</strong> If that payment goes through later, you would pay for both plans. Check Unlimited before you buy a Pass.</p>' : ''}
    <div class="pass-offer-grid">${cardsHtml}</div>
    ${!line?.offers.length && visibleTiers.some((t) => t.ctaMode === 'buy') ? `<div class="pass-invite-row">
      <label class="lbl" for="pass-invite-code">Invite code (optional)</label>
      <input id="pass-invite-code" type="text" autocomplete="off" placeholder="Enter invite code" value="${escapePassHtml(inviteCode)}" data-pass-invite-input />
      <span class="hint">Sent in the <code>X-Malibu-Invite-Code</code> header if you do not yet meet the GitHub or PAYG eligibility rule.</span>
    </div>` : ''}
    ${repNote}
    ${error && errorCode !== 'pass_reputation_required' ? `<p class="hint pass-error-msg" role="alert">${escapePassHtml(error)}</p>` : ''}
    ${notice ? `<p class="hint" role="status">${escapePassHtml(notice)}</p>` : ''}
    <ul class="pass-disclosures">${PASS_DISCLOSURES.map((line) => `<li>${escapePassHtml(line)}</li>`).join('')}</ul>
    ${waitlistHtml}
  </section>`;
}

/** The Pass a link asks for (?plan=pass or ?plan=pass_plus), else ''. */
export function requestedPassId(planId) {
  return PASS_PLANS.some((p) => p.id === planId) ? planId : '';
}

/**
 * Signed-out Billing view for a Pass link: GitHub sign-in, or why the Pass cannot be bought now.
 * `catalog` is null while seats are still being checked; `failed` is set when that check failed.
 */
export function renderPassSignedOutHtml(passId, { catalog = null, failed = false, seat = false } = {}) {
  const spec = getPassTierById(passId);
  const { tiers, waitlistLine } = normalizePassCatalog(catalog);
  const tier = tiers.find((t) => t.id === spec.id);
  const other = tiers.find((t) => t.id !== spec.id && t.ctaMode === 'buy');
  let mode = 'checking';
  if (catalog && !catalog.unavailable) mode = tier?.ctaMode || 'hidden';
  else if (failed || catalog) mode = 'failed';
  if (mode === 'buy') {
    return `<section data-pass-signed-out="buy">${passSignInCardHtml(spec.id, '<button type="button" class="pass-pop-more" data-account>Already a customer? Sign in another way</button>')}</section>`;
  }
  const name = escapePassHtml(spec.name);
  const view = {
    waitlist: seat || mode === 'sale'
      ? { title: `Get your ${name}`, lines: ['Sign in with the same account you used for the waitlist.'] }
      : {
        title: `Join the ${name} waitlist`,
        lines: [
          'Sign in to join the waitlist. Joining is free.',
          ...(waitlistLine ? ['With a GitHub account at least 180 days old you get your number at once. Inviting friends moves you up the line.'] : []),
        ],
      },
    hidden: {
      title: `${name} is not on sale right now`,
      lines: [
        other
          ? `<a href="/console/balance/?plan=${escapePassHtml(other.id)}">${escapePassHtml(other.name)}</a> is on sale for ${escapePassHtml(formatPassPriceUsd(other.priceUsd))} a month.`
          : 'Unlimited is open below.',
        'If you already have a Pass, sign in to manage it.',
      ],
    },
    checking: { title: name, lines: ['Checking seats…'] },
    failed: { title: name, lines: ['We could not check the seats. Refresh the page to try again.'] },
  }[mode === 'sale' ? 'waitlist' : mode];
  const signIn = mode === 'waitlist' && waitlistLine && !seat
    ? '<button type="button" class="btn" data-pass-github>Continue with GitHub</button><button type="button" class="btn ghost" data-account>Sign in another way</button>'
    : `<button type="button" class="btn${mode === 'waitlist' || mode === 'sale' ? '' : ' ghost'}" data-account>Sign in</button>`;
  return `<section class="panel" data-pass-signed-out="${mode}" style="margin-top:0;">
    <h2>${view.title}</h2>
    ${view.lines.map((line) => `<p class="hint">${line}</p>`).join('')}
    <div class="row">${signIn}</div>
    <p class="hint" style="margin:14px 0 0;"><a href="/passes/">About Malibu Pass</a> · <a href="/console/balance/" data-pass-add-credits>Add credits instead</a></p>
  </section>`;
}

/** An account that cannot have a Pass. */
function passBlocked(status) {
  return status?.renewal_locked === true || status?.subscriptions_unavailable === true;
}

/** True for a buy link that should open the card page as soon as the buyer is signed in. */
export function wantsPassCheckout(passId, search = '') {
  const params = new URLSearchParams(search);
  return Boolean(passId) && params.get('go') === 'checkout' && !params.get('checkout');
}

/**
 * What a buy link does once the account has loaded: 'start' the checkout, 'skip' it (already has a
 * Pass or Unlimited, sold out, closed), or 'unknown' when the seats or the plans could not be loaded.
 */
export function passCheckoutDecision(passId, { catalog = null, status = null, unlimitedActive = null, unlimitedUnpaid = false } = {}) {
  if (status?.active === true || unlimitedActive === true || unlimitedUnpaid || passBlocked(status)) return 'skip';
  if (unlimitedActive === null) return 'unknown';
  if (!catalog || catalog.unavailable || !status || status.unavailable || status.active !== false) return 'unknown';
  const tier = normalizePassCatalog(catalog).tiers.find((t) => t.id === passId);
  return tier?.ctaMode === 'buy' ? 'start' : 'skip';
}

/**
 * Signed-in view for a Pass link when there is no Pass panel to show. It says "not on sale" only
 * when the account surely has no Pass; after a checkout it keeps that message instead.
 */
export function renderPassFallbackHtml(passId, { catalog = null, status = null, notice = '' } = {}) {
  const known = Boolean(catalog && !catalog.unavailable && status && !status.unavailable && status.active === false);
  const name = escapePassHtml(getPassTierById(passId).name);
  let title = `We could not load your ${name}`;
  let line = 'Refresh the page to try again.';
  if (notice) {
    title = 'Malibu Pass checkout';
    line = escapePassHtml(notice);
  } else if (passBlocked(status)) {
    title = `${name} is not available for this account`;
    line = 'Questions: team@malibu.tech.';
  } else if (known) {
    title = `${name} is not on sale right now`;
    line = 'Adding credits does not buy a Pass.';
  } else if (status && !status.unavailable && status.active === false) {
    title = `We could not check the seats for ${name}`;
    line = 'Refresh the page to try again. Adding credits does not buy a Pass.';
  }
  return `<section class="panel pass-console-panel" id="pass-section" data-pass-panel="fallback">
    <h2 style="margin:0;">${title}</h2>
    <p class="hint" role="status">${line} <a href="/passes/">About Malibu Pass</a></p>
  </section>`;
}
