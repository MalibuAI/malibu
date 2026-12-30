/**
 * Shared pure ESM helpers for Daily FREE Models (`-free` routes exposed via
 * GET /v1/models with `free_access` metadata and HTTP 429 paid alternatives).
 * Dependency-free so browser views and Node tests can import cleanly.
 */

export const DAILY_FREE_RESET_TEXT = '00:00 UTC';

export const FREE_ACCESS_TIERS = Object.freeze([
  Object.freeze({
    id: 'test_drive',
    label: 'Test Drive',
    dailyLimit: 25,
    requires: 'verified_account',
    requirement: 'Verified GitHub or Google signup (no card)',
    openTo: 'Any verified account',
  }),
  Object.freeze({
    id: 'entry_paid',
    label: 'Entry Paid',
    dailyLimit: 100,
    requires: 'active_paid_subscription_or_deposit',
    requirement: '$5+ deposit, Starter Plan, or Builder Plan',
    openTo: '$5+ deposit or any paid plan',
  }),
  Object.freeze({
    id: 'pro_plus',
    label: 'Pro & Up',
    dailyLimit: 250,
    requires: 'pro_max_or_unlimited_subscription',
    requirement: 'Pro Plan, Max Plan, or Unlimited Plan',
    openTo: 'Pro, Max, or Unlimited Plan',
  }),
]);

export const FREE_ACCESS_TIER_MAP = Object.freeze(
  Object.fromEntries(FREE_ACCESS_TIERS.map((t) => [t.id, t])),
);

const TIER_BY_REQUIRES = Object.freeze(
  Object.fromEntries(FREE_ACCESS_TIERS.map((t) => [t.requires, t])),
);

function escapeHtmlText(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    '\'': '&#39;',
  }[ch]));
}

const SAFE_MODEL_SLUG_RE = /^[a-z0-9][a-z0-9._:-]*(?:\/[a-z0-9][a-z0-9._:-]*)?$/i;

export function sanitizeModelSlug(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 128 || trimmed.includes('..')) return '';
  return SAFE_MODEL_SLUG_RE.test(trimmed) ? trimmed : '';
}

export function getFreeAccessTier(minTier) {
  const key = String(minTier || '').trim().toLowerCase();
  return Object.hasOwn(FREE_ACCESS_TIER_MAP, key) ? FREE_ACCESS_TIER_MAP[key] : null;
}

/**
 * Daily allowance label for one free model. The model only sets the lowest
 * tier that can use it; the account's own tier sets its limit, so a model open
 * to several tiers reads "From N", never as the viewer's limit.
 */
export function freeModelLimitLabel(freeAccess, unit = 'reqs/day') {
  const limit = freeAccess?.dailyLimit;
  if (!limit) return 'Free';
  const isTopTier = freeAccess.minTier === FREE_ACCESS_TIERS[FREE_ACCESS_TIERS.length - 1].id;
  return `${isTopTier ? '' : 'From '}${limit} ${unit}`;
}

/** Everyone who can use a free model: its lowest tier and all tiers above. */
export function freeModelOpenTo(freeAccess) {
  return getFreeAccessTier(freeAccess?.minTier)?.openTo || '';
}

/** Limit plus who can use the model, as one line of text. */
export function freeModelBadgeLabel(freeAccess) {
  return [freeModelLimitLabel(freeAccess), freeModelOpenTo(freeAccess)].filter(Boolean).join(' · ');
}

/**
 * Parses `free_access` metadata from a GET /v1/models entry.
 * Returns null when `free_access` is absent, malformed, or uses an unknown tier.
 */
export function parseFreeAccess(entry) {
  const raw = entry?.free_access;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const minTier = String(raw.min_tier || '').trim().toLowerCase();
  const rawRequires = String(raw.requires || '').trim().toLowerCase();
  // Fail closed when min_tier is explicitly provided with an unrecognized value.
  const tier = minTier ? getFreeAccessTier(minTier) : (Object.hasOwn(TIER_BY_REQUIRES, rawRequires) ? TIER_BY_REQUIRES[rawRequires] : null);
  if (!tier) return null;
  const paidAlternative = sanitizeModelSlug(raw.paid_alternative);
  return {
    minTier: tier.id,
    tierLabel: tier.label,
    dailyLimit: tier.dailyLimit,
    requires: rawRequires || tier.requires,
    requirement: tier.requirement,
    paidAlternative,
  };
}

export function isFreeAccessModel(item) {
  if (!item || typeof item !== 'object') return false;
  if (item.freeAccess && typeof item.freeAccess === 'object') return true;
  return parseFreeAccess(item) !== null;
}

/**
 * Returns active Daily FREE Models from a GET /v1/models payload (`{ data }`
 * or raw array). Unavailable entries and non-`free_access` rows are omitted.
 */
export function listActiveFreeAccessModels(modelsResp, { displayName = null } = {}) {
  const list = Array.isArray(modelsResp?.data)
    ? modelsResp.data
    : (Array.isArray(modelsResp) ? modelsResp : []);
  const out = [];
  const seen = new Set();
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    if (entry.available === false) continue;
    const id = String(entry.id || '').trim();
    if (!id) continue;
    const lower = id.toLowerCase();
    if (seen.has(lower)) continue;
    const freeAccess = parseFreeAccess(entry);
    if (!freeAccess) continue;
    seen.add(lower);
    const label = typeof displayName === 'function'
      ? String(displayName(id) || id)
      : String(entry.name || id);
    out.push({ id, name: label, freeAccess });
  }
  const tierOrder = { test_drive: 0, entry_paid: 1, pro_plus: 2 };
  out.sort((a, b) => (
    (tierOrder[a.freeAccess.minTier] ?? 9) - (tierOrder[b.freeAccess.minTier] ?? 9)
    || a.id.localeCompare(b.id)
  ));
  return out;
}

function readHeaderValue(headers, targetName) {
  if (!headers) return '';
  const target = targetName.toLowerCase();
  if (typeof headers.get === 'function') {
    const val = headers.get(targetName) ?? headers.get(target);
    return typeof val === 'string' ? val.trim() : '';
  }
  if (typeof headers === 'object') {
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() === target && typeof v === 'string') return v.trim();
    }
  }
  return '';
}

function readPaidAltFromBody(body) {
  if (!body) return '';
  if (typeof body === 'object') {
    if (typeof body.paid_alternative === 'string' && body.paid_alternative.trim()) {
      return body.paid_alternative.trim();
    }
    if (typeof body.error?.paid_alternative === 'string' && body.error.paid_alternative.trim()) {
      return body.error.paid_alternative.trim();
    }
    return '';
  }
  if (typeof body === 'string') {
    const trimmed = body.trim();
    if (!trimmed) return '';
    try {
      return readPaidAltFromBody(JSON.parse(trimmed));
    } catch {
      const idx = trimmed.indexOf('{');
      if (idx <= 0) return '';
      try {
        return readPaidAltFromBody(JSON.parse(trimmed.slice(idx)));
      } catch {
        return '';
      }
    }
  }
  return '';
}

/**
 * Extracts a paid model slug from a 429 error response or thrown Error object.
 * Checks `X-Malibu-Paid-Alternative` first, then `paid_alternative` in the
 * JSON body (`body.paid_alternative` or `body.error.paid_alternative`).
 */
export function extractPaidAlternative(errOrResponse, bodyText = '') {
  if (!errOrResponse && !bodyText) return '';
  if (errOrResponse && typeof errOrResponse === 'object') {
    const direct = sanitizeModelSlug(errOrResponse.paidAlternative);
    if (direct) return direct;
    const headerVal = sanitizeModelSlug(readHeaderValue(errOrResponse.headers, 'X-Malibu-Paid-Alternative'));
    if (headerVal) return headerVal;
    const fromBodyObj = sanitizeModelSlug(readPaidAltFromBody(errOrResponse.body));
    if (fromBodyObj) return fromBodyObj;
    const fromMsg = sanitizeModelSlug(readPaidAltFromBody(errOrResponse.message));
    if (fromMsg) return fromMsg;
  }
  return sanitizeModelSlug(readPaidAltFromBody(bodyText));
}

const FREE_ACCESS_TIER_RANK = Object.freeze({
  test_drive: 1,
  entry_paid: 2,
  pro_plus: 3,
});

/**
 * Returns true when an account on `userTier` meets or exceeds `modelMinTier`.
 */
export function isFreeModelUnlocked(modelMinTier, userTier) {
  const minKey = String(modelMinTier || '').trim().toLowerCase();
  const userKey = String(userTier || '').trim().toLowerCase();
  const minRank = Object.hasOwn(FREE_ACCESS_TIER_RANK, minKey) ? FREE_ACCESS_TIER_RANK[minKey] : 0;
  const userRank = Object.hasOwn(FREE_ACCESS_TIER_RANK, userKey) ? FREE_ACCESS_TIER_RANK[userKey] : 0;
  return minRank > 0 && userRank >= minRank;
}

/**
 * Parses `free_access` status from GET /v1/plans/me.
 * Returns null when absent or malformed so older backends degrade gracefully.
 */
export function parseFreeAccessAccountStatus(planResp) {
  const raw = planResp?.free_access;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const enabled = raw.enabled === true;
  const resetsAtUtc = typeof raw.resets_at_utc === 'string' && raw.resets_at_utc.trim()
    ? raw.resets_at_utc.trim()
    : '';
  if (!enabled) {
    return {
      enabled: false,
      tier: 'none',
      tierLabel: '',
      entitled: false,
      dailyLimit: 0,
      usedToday: 0,
      remainingToday: 0,
      resetsAtUtc,
      pct: 0,
      isWarn: false,
      isExhausted: false,
    };
  }
  const tierRaw = String(raw.tier || '').trim().toLowerCase();
  const knownTier = getFreeAccessTier(tierRaw);
  const entitled = raw.entitled === true && Boolean(knownTier);
  const tier = entitled ? knownTier.id : 'none';
  const dailyLimit = entitled ? Math.max(0, Number(raw.daily_limit) || 0) : 0;
  const usedToday = Math.max(0, Number(raw.used_today) || 0);
  const remainingToday = entitled
    ? Math.max(0, raw.remaining_today != null ? (Number(raw.remaining_today) || 0) : (dailyLimit - usedToday))
    : 0;
  const pct = entitled && dailyLimit > 0 ? Math.min(100, Math.max(0, (usedToday / dailyLimit) * 100)) : 0;
  return {
    enabled: true,
    tier,
    tierLabel: entitled ? knownTier.label : '',
    entitled,
    dailyLimit,
    usedToday,
    remainingToday,
    resetsAtUtc,
    pct,
    isWarn: entitled && dailyLimit > 0 && pct >= 80 && remainingToday > 0,
    isExhausted: entitled && dailyLimit > 0 && remainingToday <= 0,
  };
}

/**
 * Renders the compact Daily FREE Models usage strip shown above the
 * `/console/models` table when the `Free` filter is active.
 * Returns an empty string when `freeAccessStatus` is absent or disabled.
 */
export function renderFreeUsageStripHtml({
  freeAccessStatus = null,
  esc = escapeHtmlText,
  extraClass = '',
} = {}) {
  if (!freeAccessStatus?.enabled) return '';
  const cls = extraClass ? ` ${esc(extraClass)}` : '';
  if (freeAccessStatus.entitled) {
    const stateClass = freeAccessStatus.isExhausted ? ' is-exhausted' : (freeAccessStatus.isWarn ? ' is-warn' : '');
    const remainingLabel = freeAccessStatus.isExhausted
      ? 'Daily cap reached'
      : `${freeAccessStatus.remainingToday} left`;
    return `<div class="free-usage-box${cls}${stateClass}" data-free-usage-bar>
        <div class="free-usage-head">
          <span class="free-usage-title">Today's free usage (${esc(freeAccessStatus.tierLabel)})</span>
          <span class="free-usage-counts">${freeAccessStatus.usedToday} / ${freeAccessStatus.dailyLimit} reqs used · ${esc(remainingLabel)} · resets ${DAILY_FREE_RESET_TEXT}</span>
        </div>
        <div class="free-usage-track" role="progressbar" aria-label="Daily free requests used" aria-valuenow="${freeAccessStatus.usedToday}" aria-valuemin="0" aria-valuemax="${freeAccessStatus.dailyLimit}">
          <div class="free-usage-fill${stateClass}" style="width:${freeAccessStatus.pct.toFixed(1)}%"></div>
        </div>
      </div>`;
  }
  return `<div class="free-usage-box${cls} free-usage-unentitled" data-free-usage-unentitled>
        <div class="free-usage-head">
          <span class="free-usage-title">Unlock Daily FREE Models</span>
          <span class="free-usage-counts">Sign in with GitHub or Google for Test Drive (25 reqs/day, no card). Add a $5+ deposit or activate a Starter Plan or Builder Plan for Entry Paid (100 reqs/day).</span>
        </div>
      </div>`;
}

/**
 * Renders the Console Daily FREE Models panel shared between Dashboard and
 * Limits views. Degrades cleanly when /v1/models returns 0 `free_access` rows
 * or when /v1/plans/me omits `free_access`.
 */
export function renderDailyFreeModelsPanelHtml({
  models = [],
  freeAccessStatus = null,
  esc = escapeHtmlText,
  showCta = true,
  ctaHref = '',
  ctaGo = 'balance',
} = {}) {
  const activeModels = Array.isArray(models) ? models : [];
  const status = freeAccessStatus?.enabled ? freeAccessStatus : null;

  const tiersHtml = FREE_ACCESS_TIERS.map((tier) => {
    const isCurrent = Boolean(status?.entitled && status.tier === tier.id);
    return `
    <div class="free-tier-card${isCurrent ? ' is-current' : ''}" data-free-tier-card="${esc(tier.id)}"${isCurrent ? ' aria-current="true"' : ''}>
      <div class="free-tier-card-top">
        <span class="free-tier-label-wrap">
          <span class="free-tier-label">${esc(tier.label)}</span>
          ${isCurrent ? '<span class="free-tier-current-pill">Your tier</span>' : ''}
        </span>
        <span class="free-tier-limit">${tier.dailyLimit} reqs/day</span>
      </div>
      <div class="free-tier-req">${esc(tier.requirement)}</div>
    </div>`;
  }).join('');

  let usageHtml = '';
  if (status) {
    if (status.entitled) {
      const stateClass = status.isExhausted ? ' is-exhausted' : (status.isWarn ? ' is-warn' : '');
      const statusLabel = status.isExhausted
        ? 'Daily cap reached'
        : `${status.remainingToday} left`;
      usageHtml = `<div class="free-usage-box${stateClass}" data-free-usage-bar>
        <div class="free-usage-head">
          <span class="free-usage-title">Today's free usage (${esc(status.tierLabel)})</span>
          <span class="free-usage-counts">${status.usedToday} / ${status.dailyLimit} reqs used today · ${esc(statusLabel)} · resets ${DAILY_FREE_RESET_TEXT}</span>
        </div>
        <div class="free-usage-track" role="progressbar" aria-label="Daily free requests used" aria-valuenow="${status.usedToday}" aria-valuemin="0" aria-valuemax="${status.dailyLimit}">
          <div class="free-usage-fill${stateClass}" style="width:${status.pct.toFixed(1)}%"></div>
        </div>
      </div>`;
    } else {
      usageHtml = `<div class="free-usage-box free-usage-unentitled" data-free-usage-unentitled>
        <div class="free-usage-title">Unlock Daily FREE Models</div>
        <p class="hint" style="margin:2px 0 0;">Sign in with GitHub or Google for Test Drive (25 reqs/day, no card). Add a $5+ deposit or activate a Starter Plan or Builder Plan for Entry Paid (100 reqs/day).</p>
      </div>`;
    }
  }

  const listHtml = activeModels.length
    ? `<div class="free-models-list" role="list" aria-label="Active Daily FREE Models">
        ${activeModels.map((item) => {
          const fa = item.freeAccess;
          const unlocked = status ? (status.entitled && isFreeModelUnlocked(fa?.minTier, status.tier)) : null;
          const rowStateClass = status ? (unlocked ? ' is-unlocked' : ' is-locked') : '';
          const altHtml = fa?.paidAlternative
            ? `<span class="free-model-alt">Paid option: <code>${esc(fa.paidAlternative)}</code></span>`
            : '';
          const statePillHtml = status
            ? (unlocked
              ? `<span class="free-state-pill is-unlocked">Unlocked</span>`
              : `<span class="free-state-pill is-locked">Locked</span>`)
            : '';
          const limitPillHtml = status && unlocked
            ? `<span class="free-tier-pill">${status.remainingToday} left today · ${status.dailyLimit} reqs/day</span>`
            : (status && !unlocked
              ? `<span class="free-req-pill">Requires ${esc(fa?.requirement || 'a higher tier')}</span>`
              : `<span class="free-tier-pill">${esc(freeModelLimitLabel(fa))}</span>`);
          const openToHtml = (!status && freeModelOpenTo(fa))
            ? `<span>Open to: ${esc(freeModelOpenTo(fa))}</span>`
            : '';
          const actionHtml = status && !unlocked
            ? `<span class="free-model-locked-action" aria-disabled="true">Locked</span>`
            : `<button type="button" class="btn ghost free-copy-btn" data-copy-free-id="${esc(item.id)}" aria-label="Copy model ID ${esc(item.id)}">Copy ID</button>`;
          return `<div class="free-model-row${rowStateClass}" role="listitem" data-free-model-state="${status ? (unlocked ? 'unlocked' : 'locked') : 'unknown'}">
            <div class="free-model-main">
              <div class="free-model-top">
                <span class="badge-free">FREE</span>
                ${statePillHtml}
                ${limitPillHtml}
                <strong>${esc(item.name || item.id)}</strong>
              </div>
              <div class="free-model-meta">
                <code>${esc(item.id)}</code>
                ${openToHtml}
                ${altHtml}
              </div>
            </div>
            ${actionHtml}
          </div>`;
        }).join('')}
      </div>`
    : `<p class="hint free-models-empty" data-free-models-empty>Active <code>-free</code> model IDs appear here automatically once enabled in <code>GET /v1/models</code>. Check your tier allowances above in the meantime.</p>`;

  const hasProPlusModels = activeModels.some((m) => m.freeAccess?.minTier === 'pro_plus');
  const hideCta = Boolean(status?.entitled && status.tier === 'pro_plus');
  const ctaLabel = (status?.entitled && status.tier === 'entry_paid' && hasProPlusModels)
    ? 'Upgrade to Pro & Up'
    : 'Upgrade / Add $5+';
  const ctaHtml = (showCta && !hideCta)
    ? (ctaHref
      ? `<a class="btn ghost free-models-cta" href="${esc(ctaHref)}">${esc(ctaLabel)}</a>`
      : `<button class="btn ghost free-models-cta" type="button" data-go="${esc(ctaGo)}">${esc(ctaLabel)}</button>`)
    : '';

  return `<section class="panel free-models-panel" data-daily-free-panel aria-label="Daily FREE Models">
    <div class="free-models-head">
      <div>
        <h2>Daily FREE Models</h2>
        <p class="hint" style="margin:2px 0 0;">Free models with daily request limits. The lineup may rotate over time, so check the live list before you hardcode a model name. Caps reset at <strong>${DAILY_FREE_RESET_TEXT}</strong>. Reaching a cap returns HTTP <code>429</code> and never bills your credit balance.</p>
      </div>
      ${ctaHtml}
    </div>
    <div class="free-tier-grid">${tiersHtml}</div>
    ${usageHtml}
    <p class="hint" style="margin:0 0 10px;">Your daily limit depends on your account tier, not the model, and is shared across all Daily FREE Models.</p>
    ${listHtml}
  </section>`;
}
