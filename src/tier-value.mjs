// What a Member Tier deposit buys, next to the model maker's own API price.
// Used by the /plans/ page script and by scripts/prerender-live.mjs, so the
// built page and the live page show the same text.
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

export const OFFICIAL_PRICES_CHECKED = 'December 26, 2026';
export const DEFAULT_VALUE_MODEL = 'deepseek/deepseek-v4.1-flash-1214';

const { in: dsIn, out: dsOut, cached: dsCached, peak: dsPeak } = OFFICIAL_MODEL_BENCHMARKS['deepseek-v4.1-flash'];
const DEEPSEEK = {
  maker: 'DeepSeek',
  source: 'https://api-docs.deepseek.com/quick_start/pricing',
  price: dsPeak,
  offPeak: { in: dsIn, out: dsOut, cached: dsCached },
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
  Object.freeze({ id: 'agent', label: 'Coding agent', mix: '95% cached input, 2% new input, 3% output' }),
  Object.freeze({ id: 'coding', label: 'Chat, no cache', mix: '90% input, 10% output, nothing cached' }),
]);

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

/** The workload a model opens on: the larger saving, or coding agent when they are within $1. */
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
