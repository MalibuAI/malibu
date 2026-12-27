// What a Member Tier deposit buys, next to the model maker's own API price.
// Used by the /plans/ page script, scripts/prerender-live.mjs and the Console
// billing view, so they all show the same text.
import {
  MEMBER_TIERS,
  MEMBER_TIER_WINDOW_DAYS,
  WORKLOAD_PRESETS,
  blendedRatePerMillion,
  computeMemberSavings,
  formatCompactTokens,
  getMemberTierById,
} from './plans-data.mjs';
import { OFFICIAL_MODEL_BENCHMARKS } from './pricing-benchmarks.mjs';
import { isFallbackRateCard } from './rate-card-source.mjs';

export const OFFICIAL_PRICES_CHECKED = 'December 26, 2026';
export const DEFAULT_VALUE_MODEL = 'deepseek/deepseek-v4.1-flash-1214';

const { in: dsIn, out: dsOut, cached: dsCached, offPeak: dsOffPeak } = OFFICIAL_MODEL_BENCHMARKS['deepseek-v4.1-flash'];
const DEEPSEEK = {
  maker: 'DeepSeek',
  source: 'https://api-docs.deepseek.com/quick_start/pricing',
  price: { in: dsIn, out: dsOut, cached: dsCached },
  offPeak: dsOffPeak,
};
const ZAI = {
  maker: 'Z.ai',
  source: 'https://docs.z.ai/guides/overview/pricing',
  price: { in: 1.4, out: 4.4, cached: 0.26 },
};
const { in: astraIn, out: astraOut } = OFFICIAL_MODEL_BENCHMARKS['gpt-6.2-astra'];
const openai = (price) => ({ maker: 'OpenAI', source: 'https://developers.openai.com/api/docs/pricing', price });

// Official USD prices per 1M tokens. Recheck them all, including the ones from
// pricing-benchmarks.mjs, before changing OFFICIAL_PRICES_CHECKED.
// `price` is the peak price where the maker has one. `regular` marks an
// uncensored model compared with the regular model, which is what the maker sells.
// Covered models that cost less from their maker are left out.
export const OFFICIAL_VALUE_MODELS = Object.freeze([
  { apiId: DEFAULT_VALUE_MODEL, ...DEEPSEEK },
  { apiId: 'deepseek/deepseek-v4.1-flash-1214-uncensored', ...DEEPSEEK, regular: 'DeepSeek V4.1 Flash 1214' },
  { apiId: 'z-ai/glm-5.3', ...ZAI },
  { apiId: 'zai-org/glm-5.3-uncensored', ...ZAI, regular: 'GLM 5.3' },
  { apiId: 'gpt-6.2-astra', ...openai({ in: astraIn, out: astraOut, cached: 0.4 }) },
  { apiId: 'gpt-6-astra', ...openai({ in: 10, out: 50, cached: 1 }) },
  { apiId: 'gpt-6.2-sol', ...openai({ in: 2, out: 10, cached: 0.1 }) },
  { apiId: 'gpt-6.1-sol', ...openai({ in: 2, out: 10, cached: 0.1 }) },
]);
const OFFICIAL_BY_ID = new Map(OFFICIAL_VALUE_MODELS.map((m) => [m.apiId, m]));

export const VALUE_WORKLOADS = Object.freeze([
  Object.freeze({ id: 'agent', label: 'Coding agent', mix: '98% cached input, 1% new input, 1% output' }),
  Object.freeze({ id: 'coding', label: 'Chat, no cache', mix: '90% input, 10% output, nothing cached' }),
]);

// Dec 2026 published PAYG rate snapshot (USD per 1M tokens). Last fallback for
// the /plans/ table and tier cards: the build and the page both read the live
// rate card first (withLivePayg). Billing always uses the live rate card.
export const MEMBER_RATE_CARD_SNAPSHOT = Object.freeze({
  'deepseek/deepseek-v4.1-flash-1214': Object.freeze({ in: 0.099, out: 0.395, cached: 0.002 }),
  'deepseek/deepseek-v4.1-flash-1214-uncensored': Object.freeze({ in: 0.140, out: 0.480, cached: 0.024 }),
  'z-ai/glm-5.3': Object.freeze({ in: 0.550, out: 2.150, cached: 0.090 }),
  'zai-org/glm-5.3-uncensored': Object.freeze({ in: 1.290, out: 2.690, cached: 0.200 }),
  'qwen-4-35b-a3b-uncensored': Object.freeze({ in: 0.120, out: 0.720, cached: 0.030 }),
  'deepseek/deepseek-v4-pro-0813': Object.freeze({ in: 1.200, out: 2.450, cached: 0.120 }),
  'gpt-6-astra': Object.freeze({ in: 4.190, out: 20.950, cached: 0.420 }),
  'gpt-6.2-astra': Object.freeze({ in: 3.890, out: 19.490, cached: 0.290 }),
  'gpt-6.1-sol': Object.freeze({ in: 1.090, out: 3.790, cached: 0.100 }),
  'gpt-6.2-sol': Object.freeze({ in: 1.150, out: 2.690, cached: 0.100 }),
  'x-ai/grok-4.7': Object.freeze({ in: 2.490, out: 7.490, cached: 0.650 }),
});

// withLivePayg(models, rateCard) sets payg { in, out, cached } on each model
// and paygLive from the pay-as-you-go rate card (credits per 1M tokens). A
// model without a usable row gets payg: null and shows no price in the table.
// The plain fallback card has no routed rows, so there a missing model keeps
// its price. A card that prices none of the models returns them unchanged.
export function withLivePayg(models, rateCard) {
  const rows = rateCard?.rows;
  const scale = Number(rateCard?.usd_per_million_credits ?? 1);
  if (!rows || typeof rows !== 'object' || !Object.keys(rows).length || !(scale > 0)) return models;
  const usd = (credits) => (credits == null ? NaN : (Number(credits) * scale) / 1e6);
  const partial = isFallbackRateCard(rateCard);
  const priced = models.map((m) => {
    const row = Object.hasOwn(rows, m.apiId) ? rows[m.apiId] : null;
    const prompt = usd(row?.prompt_rate_per_mtok);
    const completion = usd(row?.completion_rate_per_mtok);
    if (!(prompt > 0 && prompt < Infinity) || !(completion > 0 && completion < Infinity)) return partial ? m : { ...m, payg: null };
    // The coordinator never bills a cache hit above the prompt rate.
    const hit = usd(row.prompt_cache_hit_rate_per_mtok);
    const cached = hit >= 0 ? Math.min(hit, prompt) : prompt;
    return { ...m, payg: { in: prompt, out: completion, cached }, paygLive: true };
  });
  return priced.some((m) => m.paygLive) ? priced : models;
}

// null means "the live card has no price"; undefined means "not looked up".
export function paygFor(m) {
  return m.payg === undefined ? (MEMBER_RATE_CARD_SNAPSHOT[m.apiId] || null) : m.payg;
}

const escapeText = (value) => String(value ?? '').replace(/[&<>"]/g, (ch) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;',
}[ch]));
const wholeUsd = (n) => `$${Math.round(n)}`;

/**
 * True when every tier pays less than the maker's own price for this workload,
 * off-peak included, so a comparison never depends on the hour or the tier.
 */
export function beatsOfficialPrice(model, workloadId, tiers = MEMBER_TIERS) {
  const official = OFFICIAL_BY_ID.get(model?.apiId);
  if (!official || !model.payg) return false;
  const lowest = Math.min(...[official.price, official.offPeak]
    .filter(Boolean)
    .map((price) => blendedRatePerMillion(price, WORKLOAD_PRESETS[workloadId])));
  return tiers.every((tier) => computeMemberSavings({
    tierId: tier.id, workloadId, tiers, paygRates: model.payg,
  }).memberBlendedPerM < lowest);
}

/** Covered models with a price that beats the official one on some workload. */
export function valueModels(models, tiers = MEMBER_TIERS) {
  const byId = new Map(models.map((m) => [m.apiId, m]));
  return OFFICIAL_VALUE_MODELS
    .map((m) => byId.get(m.apiId))
    .filter((m) => m && VALUE_WORKLOADS.some((w) => beatsOfficialPrice(m, w.id, tiers)));
}

function officialValue(model, workloadId, tierId, tiers, priceKey = 'price') {
  const res = computeMemberSavings({ tierId, workloadId, tiers, paygRates: model.payg });
  const rates = OFFICIAL_BY_ID.get(model.apiId)[priceKey];
  return (res.memberTokens / 1e6) * blendedRatePerMillion(rates, res.workload);
}

/** The workload shown first for a model, before any click: the larger saving, or coding agent when they are within $1. */
export function defaultWorkload(model, tiers = MEMBER_TIERS) {
  const [agent, chat] = VALUE_WORKLOADS.map((w) => (beatsOfficialPrice(model, w.id, tiers)
    ? officialValue(model, w.id, 'builder', tiers)
    : 0));
  return chat > agent + 1 ? 'coding' : 'agent';
}

function barHtml(label, tokens, share, ours = false) {
  return `<div class="plans-value-bar${ours ? ' plans-value-bar--ours' : ''}">
                <div><span>${escapeText(label)}</span><span>${tokens}</span></div>
                <div class="plans-value-track"><div style="width:${Math.max(2, Math.min(100, share * 100)).toFixed(1)}%"></div></div>
              </div>`;
}

// The plans-value* classes are styled in src/plans.css and console/console.css.
/** Headline, note and card HTML for one model and workload. */
export function renderTierValue({ model, workloadId, tiers = MEMBER_TIERS, coveredCount, windowDays = MEMBER_TIER_WINDOW_DAYS }) {
  const official = OFFICIAL_BY_ID.get(model.apiId);
  const compared = beatsOfficialPrice(model, workloadId, tiers);
  const cards = {};
  for (const tier of tiers) {
    const res = computeMemberSavings({ tierId: tier.id, workloadId, tiers, paygRates: model.payg });
    const tokens = formatCompactTokens(res.memberTokens);
    const amount = /^(.*?)([A-Z]?)$/.exec(tokens);
    const officialPerM = compared ? blendedRatePerMillion(official.price, res.workload) : 0;
    const worth = compared
      ? `Would cost <strong>${wholeUsd((res.memberTokens / 1e6) * officialPerM)}</strong> at ${official.maker}'s ${official.offPeak ? 'peak ' : ''}price*`
      : `<strong>${formatCompactTokens(res.extraTokens)}</strong> more than without a tier`;
    const otherTokens = compared ? (res.budgetUsd / officialPerM) * 1e6 : res.paygTokens;
    cards[tier.id] = `<p class="plans-value-pay" data-min-deposit="${tier.minDepositCredits}" data-discount-bps="${tier.discountBps}">$${tier.priceUsd} gets you</p>
              <p class="plans-value-tokens"><span>${amount[1]}${amount[2]}</span> <span class="plans-value-unit">tokens</span></p>
              <p class="plans-value-worth">${worth}</p>
              ${barHtml(`Malibu ${tier.shortName}`, tokens, 1, true)}
              ${barHtml(compared ? `${official.maker} direct*` : 'Malibu, no tier', formatCompactTokens(otherTokens), otherTokens / res.memberTokens)}
              <p class="plans-value-rate"><span>${escapeText(tier.discountLabel)} off</span> member rate included · ${coveredCount} covered models</p>`;
  }

  const builder = getMemberTierById('builder', tiers);
  const lead = computeMemberSavings({ tierId: builder.id, workloadId, tiers, paygRates: model.payg });
  const budget = `$${builder.priceUsd}`;
  const headline = compared
    ? `${budget} here buys ${wholeUsd(officialValue(model, workloadId, builder.id, tiers))} of ${official.maker} tokens*`
    : `${budget} here buys ${formatCompactTokens(lead.memberTokens)} tokens`;

  const note = [];
  if (compared) {
    if (official.regular) note.push(`Compared with the regular ${official.regular} at ${official.maker}, not an uncensored version.`);
    if (official.offPeak) {
      note.push("DeepSeek's peak price applies 01:00 to 04:00 and 06:00 to 10:00 UTC, Monday to Friday, except Chinese public holidays.");
      note.push(`At other times its price is half, so the tokens you get for ${budget} would cost ${wholeUsd(officialValue(model, workloadId, builder.id, tiers, 'offPeak'))} there.`);
    }
    if (official.maker === 'OpenAI') note.push('OpenAI standard price for requests up to 272K input tokens.');
  }
  note.push(`Estimate for ${VALUE_WORKLOADS.find((w) => w.id === workloadId).mix}. Your own mix changes the total.`);
  note.push(`Totals use the member rate, which lasts ${windowDays} days after you reach a tier. After that, credits bill at the standard rate.`);
  const checked = compared
    ? ` <span>Official prices checked ${OFFICIAL_PRICES_CHECKED}.</span> <a href="${official.source}" target="_blank" rel="noopener noreferrer">${official.maker} price list</a>`
    : '';
  const noteHtml = `${compared ? '<span>*</span> ' : ''}${note.map((s) => `<span>${escapeText(s)}</span>`).join(' ')}${checked}`;

  return { compared, headline, noteHtml, cards };
}

export function renderValueModelButtonsHtml(models, selectedId) {
  return models.map((m) => `<button type="button" data-value-model="${escapeText(m.apiId)}" aria-pressed="${m.apiId === selectedId}">${escapeText(m.name)}</button>`)
    .join('\n            ');
}

export function renderValueWorkloadButtonsHtml(selectedId) {
  return VALUE_WORKLOADS.map((w) => `<button type="button" data-value-workload="${w.id}" aria-pressed="${w.id === selectedId}">${w.label}</button>`)
    .join('\n            ');
}

/** What the value section shows on load. */
export function buildTierValue(models, tiers = MEMBER_TIERS, windowDays = MEMBER_TIER_WINDOW_DAYS) {
  const priced = models.map((m) => ({ ...m, payg: paygFor(m) })).filter((m) => m.payg);
  if (!priced.length) return null;
  const winners = valueModels(priced, tiers);
  // With no model below the official price, show plain token counts for one model.
  const choices = winners.length ? winners : [priced.find((m) => m.apiId === DEFAULT_VALUE_MODEL) || priced[0]];
  // Without the default model, open on the one with the largest official value.
  const worth = (m) => (winners.length ? officialValue(m, defaultWorkload(m, tiers), getMemberTierById('builder', tiers).id, tiers) : 0);
  const model = choices.find((m) => m.apiId === DEFAULT_VALUE_MODEL)
    || choices.reduce((best, m) => (worth(m) > worth(best) ? m : best));
  return { choices, model, workloadId: defaultWorkload(model, tiers), tiers, windowDays, coveredCount: models.length };
}

/** New live data: keep what the visitor picked while that model is still offered. */
export function refreshTierValue(state, next) {
  const kept = state.picked && next.choices.find((m) => m.apiId === state.model.apiId);
  return kept ? { ...next, model: kept, workloadId: state.workloadId, picked: true } : next;
}

/**
 * What a top-up buys at the tier it reaches, and the conditions behind it.
 * Null when the maker's own price is not higher.
 */
export function topupValue({ model, workloadId, tiers, windowDays }, amountUsd, tierId) {
  if (!beatsOfficialPrice(model, workloadId, tiers)) return null;
  const official = OFFICIAL_BY_ID.get(model.apiId);
  const res = computeMemberSavings({ tierId, workloadId, tiers, paygRates: model.payg });
  const scale = amountUsd / res.budgetUsd;
  const worth = wholeUsd(officialValue(model, workloadId, tierId, tiers) * scale);
  const note = [
    `* Estimate for ${VALUE_WORKLOADS.find((w) => w.id === workloadId).mix}. Your own mix changes the total.`,
    `Uses the ${res.discountLabel} off member rate, which lasts ${windowDays} days. After that, credits bill at the standard rate.`,
    official.offPeak ? `${official.maker}'s off-peak price is half.` : '',
    official.maker === 'OpenAI' ? 'OpenAI standard price for requests up to 272K input tokens.' : '',
    official.regular ? `Compared with the regular ${official.regular}.` : '',
    `Official prices checked ${OFFICIAL_PRICES_CHECKED}.`,
  ].filter(Boolean).join(' ');
  return {
    text: `about ${formatCompactTokens(res.memberTokens * scale)} ${model.name} tokens, worth ${worth} at ${official.maker}'s ${official.offPeak ? 'peak ' : ''}price.* Credits never expire.`,
    note,
  };
}

/** The state after a click on a model or workload button, or null for any other click. A model click keeps the workload. */
export function pickTierValue(state, target) {
  if (!state) return null;
  const modelId = target.closest('[data-value-model]')?.dataset.valueModel;
  const model = state.choices.find((m) => m.apiId === modelId);
  if (model) return { ...state, model, picked: true };
  const workloadId = target.closest('[data-value-workload]')?.dataset.valueWorkload;
  return workloadId ? { ...state, workloadId, picked: true } : null;
}

/** Updates the picker, headline, note and cards under root from previous to state. */
export function paintTierValue(root, state, previous) {
  const modelGroup = root.querySelector('#value-models');
  if (!modelGroup) return;
  const buttons = [...modelGroup.querySelectorAll('[data-value-model]')];
  if (buttons.map((btn) => btn.dataset.valueModel).join() !== state.choices.map((m) => m.apiId).join()) {
    const focused = buttons.some((btn) => btn === document.activeElement);
    modelGroup.innerHTML = renderValueModelButtonsHtml(state.choices, state.model.apiId);
    if (focused) modelGroup.querySelector('[aria-pressed="true"]')?.focus();
  }
  for (const btn of modelGroup.querySelectorAll('[data-value-model]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.valueModel === state.model.apiId));
  }
  for (const btn of root.querySelectorAll('#value-workloads [data-value-workload]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.valueWorkload === state.workloadId));
  }
  const view = renderTierValue(state);
  // The headline is a live region: write it only when it changes.
  if (view.headline !== renderTierValue(previous).headline) root.querySelector('#value-head').textContent = view.headline;
  root.querySelector('#value-note').innerHTML = view.noteHtml;
  for (const [id, html] of Object.entries(view.cards)) {
    const region = root.querySelector(`[data-tier-value="${id}"]`);
    if (region) region.innerHTML = html;
  }
}
