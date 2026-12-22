#!/usr/bin/env node
/**
 * Build-time static prerenderer for Malibu model pages (/models/<slug>/),
 * Markdown twins (/models/<slug>.md), and /llms-full.txt inside dist/.
 *
 * All outputs go ONLY to dist/ so git diffs stay clean and compact.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  API_BASE_URL,
  buildPricingCatalog,
  canonicalCatalogId,
  consoleTryHref,
  escapeHtml,
  formatPlanPillHtml,
  macFitLabel,
  memberPriceMarkHtml,
  memberEligibilityText,
  memberPriceNoteText,
  paygPrice,
  relatedMemberNoteHtml,
  mediaPriceText,
  mediaSnippets,
  modelFamilyBadge,
  modelPageHref,
  modelPageSlug,
  renderPublicCapabilityBadgesHtml,
  snippets,
} from '../src/models-data.mjs';
import {
  calcBlendedSavingsPct,
  parseUsdPrice,
  resolvePriceComparison,
} from '../src/pricing-benchmarks.mjs';
import { MEMBER_COVERED_MODELS, MEMBER_TIERS, discountedRate } from '../src/plans-data.mjs';
import {
  formatContextWindow,
  formatMediaUsd,
  normalizeReasoningEfforts,
} from '../console/catalog-helpers.mjs';
import { loadLiveData } from './prerender-live.mjs';
import { applyTopTierDisplayPrices } from '../src/member-display-prices.mjs';
import { DOCS_EXCLUDED_TERM } from './sync-verified-catalog.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://malibu.tech';
const MIN_CATALOG_COUNT = 15;
const MAX_LLMS_FULL_BYTES = 100 * 1024;
// Malibu Plans are member tiers: paid deposits over the last 30 days take a
// percentage off the live pay-as-you-go rate on the covered models.
const PUBLIC_PLANS = MEMBER_TIERS;
const PLAN_PRICE_RANGE = PUBLIC_PLANS.length
  ? `$${Math.min(...PUBLIC_PLANS.map((t) => t.priceUsd))} to $${Math.max(...PUBLIC_PLANS.map((t) => t.priceUsd))}`
  : '$9 to $149';
const PLAN_DISCOUNT_RANGE = PUBLIC_PLANS.length
  ? `${Math.min(...PUBLIC_PLANS.map((t) => t.discountPct))}% to ${Math.max(...PUBLIC_PLANS.map((t) => t.discountPct))}%`
  : '5% to 12%';
const planTierLabel = (t) => `${t.name} ($${t.priceUsd} in 30 days, ${t.discountLabel} off)`;
// Align static SEO model pages and llms-full.txt with docs/operations/model-catalog.mdx.
export const SEO_EXCLUDED_MODEL_RE = DOCS_EXCLUDED_TERM;

const MEMBER_MODEL_KEYS = new Set();
for (const m of MEMBER_COVERED_MODELS) {
  MEMBER_MODEL_KEYS.add(m.slug.toLowerCase());
  MEMBER_MODEL_KEYS.add(m.apiId.toLowerCase());
}

const jsonForScript = (obj) =>
  JSON.stringify(obj, null, 2)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

function compactNum(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return '-';
  if (n >= 1e9) return `${(n / 1e9).toFixed(2).replace(/\.?0+$/, '')}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(2).replace(/\.?0+$/, '')}M`;
  if (n >= 1e4) return n.toLocaleString('en-US', { maximumFractionDigits: 0 });
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

function copyIconSvg() {
  return '<span class="copy-icon-stack" aria-hidden="true">'
    + '<svg class="icon-copy" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="5" width="9" height="9" rx="1.6"/><path d="M3 11H2.6A1.6 1.6 0 0 1 1 9.4V2.6A1.6 1.6 0 0 1 2.6 1h6.8A1.6 1.6 0 0 1 11 2.6V3"/></svg>'
    + '<svg class="icon-check" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5L6.5 12L13 4.5"/></svg>'
    + '</span>';
}

function renderPriceValue(current, original, extra = '') {
  if (!current) return '<span class="pricing-price-muted">-</span>';
  if (original) {
    return `<s class="pricing-price-orig">${escapeHtml(original)}</s> <span class="pricing-price-sale">${escapeHtml(current)}</span>`;
  }
  return `<span class="${escapeHtml(extra)}">${escapeHtml(current)}</span>`;
}

function poolLabelFor(item) {
  if (item.mediaStudio) return item.modality === 'video' ? 'Video API' : 'Image API';
  if (item.source === 'apple_silicon') return 'Apple Silicon MLX';
  return item.tee ? 'NVIDIA TEE' : 'Malibu Router';
}

function statusLabelFor(item) {
  if (item.status === 'live') return 'Live now';
  if (item.status === 'busy') return item.mediaStudio ? 'Busy' : 'Slots busy';
  return item.mediaStudio ? 'Not live right now' : 'Listed API rate';
}

function parseUsdRate(value) {
  const n = Number(String(value ?? '').replace(/^\$/, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * Member-tier pricing for a covered model, derived from its live
 * pay-as-you-go price. TEE SKUs never inherit coverage from their base model.
 */
function planMatchFor(item) {
  // With member tiers live the page already shows the top member tier price
  // (src/member-display-prices.mjs), so no separate member table is added.
  if (item?.price?.memberTiersLive) return null;
  const id = String(item?.id || '').toLowerCase();
  if (!id || /-tee$/.test(id) || item?.tee) return null;
  const keys = [id, modelPageSlug(id), String(item?.serveId || '').toLowerCase()];
  if (!keys.some((k) => k && MEMBER_MODEL_KEYS.has(k))) return null;
  // Derive from pay-as-you-go, never from a member display price, so the
  // discount is not applied twice when member tiers are live.
  const payg = paygPrice(item?.price);
  const payIn = parseUsdRate(payg?.prompt);
  const payOut = parseUsdRate(payg?.completion);
  if (!payIn || !payOut) return null;
  return {
    payg: { in: payIn, out: payOut },
    tiers: PUBLIC_PLANS.map((t) => ({
      label: planTierLabel(t),
      in: discountedRate(payIn, t.discountBps),
      out: discountedRate(payOut, t.discountBps),
    })),
  };
}

/**
 * Selects deduplicated, public-safe model records for static SEO generation.
 * Marks offline (`status === 'off'`) models as `noindex: true` to protect crawl budget.
 */
export function selectSeoModels(catalog) {
  const seenSlugs = new Set();
  const out = [];
  for (const item of Array.isArray(catalog) ? catalog : []) {
    if (!item || !item.id || item.id === 'default') continue;
    if (SEO_EXCLUDED_MODEL_RE.test(item.id) || SEO_EXCLUDED_MODEL_RE.test(item.name || '')) continue;
    const slug = modelPageSlug(item.id);
    if (!slug || slug === 'detail' || seenSlugs.has(slug)) continue;
    seenSlugs.add(slug);
    out.push({
      ...item,
      slug,
      canonicalUrl: `${SITE}/models/${encodeURIComponent(slug)}/`,
      markdownUrl: `${SITE}/models/${encodeURIComponent(slug)}.md`,
      noindex: item.status === 'off',
    });
  }
  return out;
}

function formatPlanTierSavingsCell(tierIn, tierOut, payg, cmp, showRef = false) {
  const offIn = parseUsdPrice(cmp?.officialPrompt);
  const offOut = parseUsdPrice(cmp?.officialCompletion);
  if (showRef && Number.isFinite(offIn) && Number.isFinite(offOut)) {
    const pct = calcBlendedSavingsPct(offIn, offOut, tierIn, tierOut);
    return pct > 0
      ? `<span class="pricing-discount-pill">-${pct}% vs ${escapeHtml(cmp.benchmarkLabel || 'Official')}</span>`
      : '<span class="pricing-price-muted">-</span>';
  }
  const pct = calcBlendedSavingsPct(payg.in, payg.out, tierIn, tierOut);
  return pct > 0
    ? `<span class="pricing-discount-pill">-${pct}% vs PAYG</span>`
    : '<span class="pricing-price-muted">-</span>';
}

function collectMediaPriceRows(item) {
  const pricing = item.mediaPricing || {};
  const isVideo = item.modality === 'video';
  const table = isVideo
    ? (pricing.usd_by_resolution_seconds && typeof pricing.usd_by_resolution_seconds === 'object' ? pricing.usd_by_resolution_seconds : {})
    : (pricing.per_image_usd_by_size && typeof pricing.per_image_usd_by_size === 'object' ? pricing.per_image_usd_by_size : {});
  const rows = [];
  for (const [size, nested] of Object.entries(table)) {
    if (typeof nested === 'number' || typeof nested === 'string') {
      const n = Number(nested);
      if (Number.isFinite(n) && n > 0) {
        rows.push({ size, variant: 'standard', price: formatMediaUsd(n) });
      }
      continue;
    }
    for (const [variant, val] of Object.entries(nested || {})) {
      const n = Number(val);
      if (Number.isFinite(n) && n > 0) {
        rows.push({ size, variant: isVideo ? `${variant} s` : variant, price: formatMediaUsd(n) });
      }
    }
  }
  return rows;
}

function mediaPriceLabel(item) {
  return item?.mediaPrice ? mediaPriceText(item.mediaPrice) : 'published in Console when live';
}

function buildMediaFaqs(item) {
  const caps = item.mediaCaps || {};
  const isVideo = item.modality === 'video';
  const priceLabel = mediaPriceLabel(item);
  const sizes = Array.isArray(caps.sizes) && caps.sizes.length ? caps.sizes.join(', ') : (isVideo ? '1280x720' : '1024x1024');
  const rows = collectMediaPriceRows(item);
  const priceBreakdown = rows.length
    ? ` Exact prices: ${rows.map((r) => `${r.size} (${r.variant}) ${r.price}`).join(', ')}.`
    : '';

  const endpoint = isVideo
    ? `${API_BASE_URL}/videos`
    : (caps.edits === true ? `${API_BASE_URL}/images/edits` : `${API_BASE_URL}/images/generations`);
  const docsPath = `${SITE}/docs/api/${isVideo ? 'videos' : 'images'}`;

  const capsSummary = isVideo
    ? `Supported sizes: ${sizes}. Durations: ${(Array.isArray(caps.seconds) && caps.seconds.length ? caps.seconds.map((n) => `${n} s`).join(', ') : '5 s, 10 s')}. ${caps.input_reference === true ? 'Accepts a start frame image via input_reference.' : 'Supports text prompt input.'}`
    : `Supported sizes: ${sizes}. Qualities: ${(Array.isArray(caps.qualities) && caps.qualities.length ? caps.qualities.join(', ') : 'standard')}. Up to ${Number(caps.max_images) || 1} image${Number(caps.max_images) === 1 ? '' : 's'} per request${caps.edits === true ? ' with image editing support' : ''}.`;

  return [
    {
      q: `How much does ${item.name} cost on Malibu?`,
      a: `${item.name} bills ${priceLabel}.${priceBreakdown} Endpoint and pricing details are documented at ${docsPath}.`.trim(),
    },
    {
      q: `How do I call ${item.name} from the Malibu API?`,
      a: `Send a request to POST ${endpoint} with Authorization: Bearer mp_... and model set to "${item.id}". Full request schema and SDK examples are in ${docsPath}.`,
    },
    {
      q: `What sizes and options does ${item.name} support?`,
      a: capsSummary,
    },
    {
      q: `How do I pay for ${item.name} or test it in the browser?`,
      a: `Fund prepaid USD credits with Base USDC (zero gas via EIP-3009), Stripe, or x402 pay-per-request, or run prompts interactively at ${SITE}${consoleTryHref(item)}.`,
    },
  ];
}

export function buildModelFaqs(item) {
  if (item?.mediaStudio) return buildMediaFaqs(item);
  const ctxTokens = item.liveCaps?.contextLength || item.maxContextTokens || 0;
  const ctxLabel = ctxTokens ? formatContextWindow(ctxTokens) : 'standard model context';
  const listed = paygPrice(item.price);
  const inPrice = listed?.prompt || 'published rate-card pricing';
  const outPrice = listed?.completion || 'published rate-card pricing';
  const memberNote = item.price?.memberDiscountBps
    ? ` Top-tier members${memberEligibilityText(item.price)} pay ${item.price.prompt} in and ${item.price.completion} out.`
    : '';
  const plan = planMatchFor(item);
  const planNote = plan
    ? ` Under Member Tiers, ${item.name} is one of the ${MEMBER_COVERED_MODELS.length} covered models: paid deposits of ${PLAN_PRICE_RANGE} in the last 30 days take ${PLAN_DISCOUNT_RANGE} off its live pay-as-you-go rate.`
    : '';

  const privacyAnswer = item.tee
    ? `${item.name} runs on hardware-attested Confidential TEE routes (Intel TDX / NVIDIA Confidential Compute) with zero-data-retention routing and RFC 9458 EHBP encryption, inspectable at ${SITE}/verify/.`
    : item.source === 'apple_silicon'
      ? `${item.name} runs on the Apple Silicon community MLX pool with Ed25519 signed inference receipts. Prompts on community pool routes are processed in host memory (not a hardware TEE); for hardware-isolated confidential compute, use a -tee route or local chat in Malibu.app.`
      : `${item.name} runs on Malibu Router with published per-token rates. For hardware-attested zero-data-retention enclaves, select a -tee model verified at ${SITE}/verify/.`;

  const quotaAnswer = item.source === 'apple_silicon'
    ? `New accounts receive 1,000,000 free tokens per day (UTC reset, no card required) on available Apple Silicon pool models, plus prepaid Pay-As-You-Go balances funded with Base USDC or x402 pay-per-request.`
    : `Call ${item.name} immediately with prepaid USD credits funded via Base USDC (zero gas via EIP-3009) or pay-per-request over x402 at ${API_BASE_URL}.`;

  const uncensoredAnswer = item.kind === 'uncensored'
    ? `${item.name} is an uncensored open-weight build (${item.id}) listed for coding, security research, creative writing, and direct instruction-following without unnecessary corporate assistant refusals.`
    : `${item.name} (${item.id}) is served directly in its standard open or frontier release configuration via Malibu's OpenAI-compatible API.`;

  return [
    {
      q: `How much does ${item.name} cost on Malibu?`,
      a: `${item.name} bills ${inPrice} per 1M input tokens and ${outPrice} per 1M output tokens on pay-as-you-go.${memberNote}${planNote}`,
    },
    {
      q: `How do I call ${item.name} using the OpenAI SDK?`,
      a: `Set your base URL to ${API_BASE_URL}, pass your Malibu API key (mp_...) as the Bearer token, and set the model field to "${item.id}". Context window: ${ctxLabel}.`,
    },
    {
      q: `What is the privacy and execution tier for ${item.name}?`,
      a: privacyAnswer,
    },
    {
      q: `Can I try ${item.name} without a credit card?`,
      a: `${quotaAnswer} ${uncensoredAnswer}`,
    },
  ];
}

function buildDescription(item) {
  if (item?.mediaStudio) {
    const isVideo = item.modality === 'video';
    const priceLabel = mediaPriceLabel(item);
    const sizes = Array.isArray(item.mediaCaps?.sizes) && item.mediaCaps.sizes.length
      ? item.mediaCaps.sizes.join(', ')
      : '';
    const detail = isVideo
      ? (Array.isArray(item.mediaCaps?.seconds) && item.mediaCaps.seconds.length
        ? item.mediaCaps.seconds.map((n) => `${n}s`).join('/')
        : '')
      : (Array.isArray(item.mediaCaps?.qualities) && item.mediaCaps.qualities.length
        ? item.mediaCaps.qualities.join('/')
        : '');
    const specText = [sizes, detail].filter(Boolean).join(', ');
    const endpointTail = isVideo
      ? 'POST /v1/videos API on api.malibu.tech.'
      : 'OpenAI-compatible at api.malibu.tech/v1.';
    const full = `${item.name} (${item.id}): ${isVideo ? 'video' : 'image'} generation API on Malibu. ${priceLabel}${specText ? ` (${specText})` : ''}. ${endpointTail}`;
    if (full.length <= 165) return full;
    return `${item.name} (${item.id}): ${isVideo ? 'video' : 'image'} API on Malibu. ${priceLabel}. ${endpointTail}`;
  }
  const ctxTokens = item.liveCaps?.contextLength || item.maxContextTokens || 0;
  const ctxText = ctxTokens ? `${formatContextWindow(ctxTokens)} context, ` : '';
  const listed = paygPrice(item.price);
  const priceText = listed?.prompt && listed?.completion
    ? `${listed.prompt} in / ${listed.completion} out per 1M tokens`
    : 'published per-token pricing';
  const kindText = item.kind === 'uncensored' ? 'Uncensored AI model' : 'AI model';
  const teeText = item.tee ? ' inside a hardware-attested TEE enclave' : '';
  return `${item.name} (${item.id}): ${kindText}${teeText} on Malibu. ${priceText}, ${ctxText}OpenAI-compatible API at api.malibu.tech/v1.`;
}

function renderMediaBodyHtml(item, allItems) {
  const badge = modelFamilyBadge(item);
  const caps = item.mediaCaps || {};
  const isVideo = item.modality === 'video';
  const live = item.status !== 'off';
  const snips = mediaSnippets(item);
  const priceRows = collectMediaPriceRows(item);
  const faqs = buildModelFaqs(item);
  const list = (arr) => (Array.isArray(arr) && arr.length ? arr.join(', ') : '-');
  const related = allItems.filter((it) => it.mediaStudio && it.id !== item.id && !it.noindex && it.modality === item.modality);
  const statusLabel = statusLabelFor(item);

  return `
    <section class="model-detail-hero">
      <div class="model-detail-hero-top">
        <div class="model-detail-title-wrap">
          <span class="pricing-monogram pricing-monogram--lg" data-family="${escapeHtml(badge.family)}" aria-hidden="true">${escapeHtml(badge.letter)}</span>
          <div style="min-width:0;">
            <div class="model-detail-badges">
              <span class="payg-pill ${item.status === 'live' ? 'payg-pill--live' : ''}">${item.status === 'live' ? '<span class="payg-dot"></span>' : ''}${escapeHtml(statusLabel)}</span>
              <span class="payg-pill">${isVideo ? 'Video' : 'Image'}</span>
            </div>
            <h1>${escapeHtml(item.name)}</h1>
            <button type="button" class="pricing-id-copy" data-copy-text="${escapeHtml(item.id)}" aria-label="Copy model ID ${escapeHtml(item.id)}" title="Click to copy model ID">
              <code class="pricing-id-code" style="color:#FFC629;font-size:13px;">${escapeHtml(item.id)}</code>${copyIconSvg()}<span class="pricing-copied-tag" data-copy-label>Copy model ID</span>
            </button>
            <div class="model-detail-caps-bar" aria-label="Model capabilities">${renderPublicCapabilityBadgesHtml(item, { detailed: true })}</div>
          </div>
        </div>
      </div>

      <p class="model-detail-summary">${escapeHtml(item.summary || '')}</p>

      <div class="model-detail-actions">
        ${live ? `<a class="home-btn home-btn-primary" href="${escapeHtml(consoleTryHref(item))}">Try in Console →</a>` : ''}
        <a class="home-btn ${live ? 'home-btn-ghost' : 'home-btn-primary'}" href="/console/keys/">Get API key →</a>
        <a class="home-btn home-btn-ghost" href="/docs/api/${isVideo ? 'videos' : 'images'}">API docs →</a>
      </div>
    </section>

    <section class="model-detail-stats" aria-label="Media pricing and specifications">
      <div class="model-detail-stat">
        <div class="model-detail-stat-lbl">${isVideo ? 'Price / second' : 'Price / image'}</div>
        <div class="model-detail-stat-val">${escapeHtml(item.mediaPrice ? mediaPriceText(item.mediaPrice) : '-')}</div>
        <div class="model-detail-stat-sub">${isVideo ? 'Charged only when the job completes' : 'Failed or timed-out jobs refund in full'}</div>
      </div>
      <div class="model-detail-stat">
        <div class="model-detail-stat-lbl">Sizes</div>
        <div class="model-detail-stat-val" style="font-size:16px;">${escapeHtml(list(caps.sizes))}</div>
        <div class="model-detail-stat-sub">First listed is the default</div>
      </div>
      <div class="model-detail-stat">
        <div class="model-detail-stat-lbl">${isVideo ? 'Durations' : 'Qualities'}</div>
        <div class="model-detail-stat-val" style="font-size:16px;">${escapeHtml(isVideo ? list((caps.seconds || []).map((n) => `${n} s`)) : list(caps.qualities))}</div>
        <div class="model-detail-stat-sub">${isVideo
          ? escapeHtml(caps.input_reference === true ? 'Accepts a start frame image' : 'Text prompt only')
          : escapeHtml(`Up to ${Number(caps.max_images) || 1} image${Number(caps.max_images) === 1 ? '' : 's'} per request${caps.edits === true ? ' · accepts edits' : ''}`)}</div>
      </div>
    </section>

    ${priceRows.length ? `
    <section class="model-detail-section" aria-label="Exact prices">
      <h2>Exact prices</h2>
      <div class="pricing-table-wrap">
        <table class="pricing-table">
          <thead><tr><th scope="col">Size</th><th scope="col">${isVideo ? 'Duration' : 'Quality'}</th><th scope="col" class="pricing-th-num">${isVideo ? 'Price per job' : 'Price per image'}</th></tr></thead>
          <tbody>${priceRows.map((r) => `<tr><td>${escapeHtml(r.size)}</td><td>${escapeHtml(r.variant)}</td><td class="pricing-cell-num">${escapeHtml(r.price)}</td></tr>`).join('')}</tbody>
        </table>
      </div>
    </section>` : ''}

    <section class="model-detail-section" aria-label="API call">
      <h2>Call it from the API</h2>
      <p class="hint" style="margin:0;">${isVideo ? 'Asynchronous video jobs endpoint at' : 'OpenAI-compatible endpoint at'} <code>${escapeHtml(API_BASE_URL)}</code>. Pass your Malibu key via <code>Authorization: Bearer ...</code>.</p>
      <div class="model-detail-code-tabs">
        <div class="est-cache-pills" role="group" aria-label="Snippet language">
          <button type="button" data-snip-tab="curl" aria-pressed="true">curl</button>
          <button type="button" data-snip-tab="python" aria-pressed="false">Python</button>
          <button type="button" data-snip-tab="typescript" aria-pressed="false">TypeScript</button>
        </div>
        <button type="button" class="copy-id-btn" data-copy-snippet><span data-copy-label>Copy snippet</span></button>
      </div>
      <pre class="dev-code" data-snip-panel="curl"><code>${escapeHtml(snips.curl)}</code></pre>
      <pre class="dev-code" data-snip-panel="python" hidden><code>${escapeHtml(snips.python)}</code></pre>
      <pre class="dev-code" data-snip-panel="typescript" hidden><code>${escapeHtml(snips.typescript)}</code></pre>
    </section>

    <section class="model-detail-section" aria-label="Frequently asked questions">
      <h2>Frequently asked questions</h2>
      <dl class="model-detail-prov-dl">
        ${faqs.map((f) => `<dt>${escapeHtml(f.q)}</dt><dd>${escapeHtml(f.a)}</dd>`).join('')}
      </dl>
    </section>

    ${related.length ? `
    <section class="model-detail-section" aria-label="Other ${isVideo ? 'video' : 'image'} models">
      <div class="models-results-row" style="margin-bottom:12px;">
        <h2 style="margin:0;">Other ${isVideo ? 'video' : 'image'} models</h2>
        <a href="/models/" style="color:#FFC629;font-size:13.5px;">Full pricing directory →</a>
      </div>
      <div class="pricing-table-wrap">
        <table class="pricing-table">
          <thead><tr><th scope="col">Model</th><th scope="col" class="pricing-th-num">Price</th><th scope="col" class="pricing-th-action"><span class="sr-only">Details</span></th></tr></thead>
          <tbody>
            ${related.map((r) => {
              const rHref = modelPageHref(r);
              return `<tr class="pricing-row" data-model-href="${escapeHtml(rHref)}">
                <td class="pricing-cell-model"><a class="pricing-row-link" href="${escapeHtml(rHref)}">${escapeHtml(r.name)}</a> <code class="pricing-id-code" style="font-size:11.5px;color:rgba(250,251,255,0.52);">${escapeHtml(r.id)}</code></td>
                <td class="pricing-cell-num">${escapeHtml(r.status === 'off' || !r.mediaPrice ? '-' : mediaPriceText(r.mediaPrice))}</td>
                <td class="pricing-cell-action"><a class="pricing-row-chevron" href="${escapeHtml(rHref)}" aria-label="View ${escapeHtml(r.name)}">›</a></td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>
      </div>
    </section>` : ''}
  `;
}

function renderModelBodyHtml(item, allItems) {
  if (item?.mediaStudio) return renderMediaBodyHtml(item, allItems);
  const badge = modelFamilyBadge(item);
  const isTextModel = (item.modality || 'text') === 'text';
  const consoleHref = consoleTryHref(item);
  const snips = snippets(item.id);
  const ctxTokens = item.liveCaps?.contextLength || item.maxContextTokens || 0;
  const maxOutTokens = item.liveCaps?.maxOutputTokens || item.maxOutputTokens || 0;
  const reasoningEfforts = normalizeReasoningEfforts(item.liveCaps?.supportedReasoningEfforts);
  const capsBadgesHtml = renderPublicCapabilityBadgesHtml(item, { detailed: true });
  const poolLabel = poolLabelFor(item);
  const statusLabel = statusLabelFor(item);
  const capacitySub = item.source === 'apple_silicon'
    ? (item.slotsTotal
      ? `${item.slotsFree ?? 0}/${item.slotsTotal} free slots${item.smallestMacGb ? ` · Macs ${item.smallestMacGb} GB+` : ''}`
      : (item.smallestMacGb ? macFitLabel(item.smallestMacGb) : 'Apple Silicon community pool'))
    : (item.tokens24h > 0
      ? `${compactNum(item.tokens24h)} tok · ${compactNum(item.requests24h)} req (24h)`
      : (item.tee ? 'Hardware-isolated TEE enclave' : 'OpenAI-compatible Malibu Router'));
  const quotaTitle = item.source === 'apple_silicon' ? '1M/day Mac Pool' : 'Pay-As-You-Go';
  const quotaSub = item.source === 'apple_silicon'
    ? 'Free daily tokens with GitHub or wallet sign-in (subject to live slots), then USDC Base x402'
    : 'Bills per million tokens via Base USDC, x402, or Member Tiers';
  const plan = planMatchFor(item);
  const cmp = resolvePriceComparison(item.id, item.price, canonicalCatalogId);
  const showRef = cmp.discountPct > 0;
  const prov = item.provenance;
  const faqs = buildModelFaqs(item);

  const related = allItems
    .filter((it) => it.id !== item.id && !it.noindex)
    .filter((it) => it.kind === item.kind || it.source === item.source)
    .slice(0, 4);

  return `
    <section class="model-detail-hero">
      <div class="model-detail-hero-top">
        <div class="model-detail-title-wrap">
          <span class="pricing-monogram pricing-monogram--lg" data-family="${escapeHtml(badge.family)}" aria-hidden="true">${escapeHtml(badge.letter)}</span>
          <div style="min-width:0;">
            <div class="model-detail-badges">
              <span class="payg-pill ${item.status === 'live' ? 'payg-pill--live' : ''}">${item.status === 'live' ? '<span class="payg-dot"></span>' : ''}${escapeHtml(statusLabel)}</span>
              <span class="payg-pill">${escapeHtml(poolLabel)}</span>
              ${item.kind === 'uncensored' ? '<span class="model-kind" data-kind="uncensored">Uncensored</span>' : '<span class="model-kind" data-kind="stock">Stock</span>'}
              ${item.tee ? '<span class="payg-pill">TEE Attested</span>' : ''}
              ${cmp.discountPct > 0 ? `<span class="pricing-discount-pill">-${cmp.discountPct}% vs ${escapeHtml(cmp.benchmarkLabel)}</span>` : ''}
              ${cmp.planBest && cmp.planDiscountPct > 0 ? formatPlanPillHtml(cmp) : ''}
            </div>
            <h1>${escapeHtml(item.name)}</h1>
            <button type="button" class="pricing-id-copy" data-copy-text="${escapeHtml(item.id)}" aria-label="Copy model ID ${escapeHtml(item.id)}" title="Click to copy model ID">
              <code class="pricing-id-code" style="color:#FFC629;font-size:13px;">${escapeHtml(item.id)}</code>${copyIconSvg()}<span class="pricing-copied-tag" data-copy-label>Copy model ID</span>
            </button>
            <div class="model-detail-caps-bar" aria-label="Model capabilities and token limits">${capsBadgesHtml}</div>
          </div>
        </div>
      </div>

      <p class="model-detail-summary">${escapeHtml(item.summary || 'Open-weight model available through the unified OpenAI-compatible Malibu API.')}</p>

      <div class="model-detail-actions">
        ${isTextModel ? `<a class="home-btn home-btn-primary" href="${escapeHtml(consoleHref)}">Try in Console →</a>` : ''}
        <a class="home-btn ${isTextModel ? 'home-btn-ghost' : 'home-btn-primary'}" href="/console/keys/">Get API key →</a>
        <a class="home-btn home-btn-ghost" href="/console/?view=balance">Add USDC credits →</a>
        ${item.source === 'apple_silicon' ? '<a class="home-btn home-btn-ghost" href="/host/">Run local on Mac →</a>' : ''}
      </div>
    </section>

    <section class="model-detail-stats" aria-label="Token pricing and specifications">
      <div class="model-detail-stat">
        <div class="model-detail-stat-lbl">Input / 1M</div>
        <div class="model-detail-stat-val">${renderPriceValue(item.price?.prompt, showRef ? cmp.officialPrompt : null)}${memberPriceMarkHtml(item.price)}</div>
        <div class="model-detail-stat-sub">${showRef && cmp.officialPrompt ? `vs ${escapeHtml(cmp.officialPrompt)} ${escapeHtml(cmp.benchmarkLabel)}` : 'Standard prompt tokens'}</div>
      </div>
      <div class="model-detail-stat">
        <div class="model-detail-stat-lbl">Output / 1M</div>
        <div class="model-detail-stat-val">${renderPriceValue(item.price?.completion, showRef ? cmp.officialCompletion : null, 'pricing-price-out')}${memberPriceMarkHtml(item.price)}</div>
        <div class="model-detail-stat-sub">${showRef && cmp.officialCompletion ? `vs ${escapeHtml(cmp.officialCompletion)} ${escapeHtml(cmp.benchmarkLabel)}` : 'Generated tokens'}</div>
      </div>
      <div class="model-detail-stat">
        <div class="model-detail-stat-lbl">Cached Input / 1M</div>
        <div class="model-detail-stat-val">${renderPriceValue(item.price?.cached, showRef ? item.price?.originalCached : null)}${item.price?.cached ? memberPriceMarkHtml(item.price) : ''}</div>
        <div class="model-detail-stat-sub">Sticky conversation cache</div>
      </div>
      <div class="model-detail-stat">
        <div class="model-detail-stat-lbl">Context &amp; Output</div>
        <div class="model-detail-stat-val">${escapeHtml(ctxTokens ? formatContextWindow(ctxTokens) : '-')}</div>
        <div class="model-detail-stat-sub">${escapeHtml(maxOutTokens ? `Max output: ${formatContextWindow(maxOutTokens)} tokens` : (item.capabilities?.join(' · ') || 'chat'))}${reasoningEfforts.length ? ` · Efforts: ${escapeHtml(reasoningEfforts.join(', '))}` : ''}</div>
      </div>
      <div class="model-detail-stat">
        <div class="model-detail-stat-lbl">Routing Pool</div>
        <div class="model-detail-stat-val" style="font-size:16px;">${escapeHtml(poolLabel)}</div>
        <div class="model-detail-stat-sub">${escapeHtml(capacitySub)}</div>
      </div>
      <div class="model-detail-stat">
        <div class="model-detail-stat-lbl">Payment &amp; Quota</div>
        <div class="model-detail-stat-val" style="font-size:16px;">${escapeHtml(quotaTitle)}</div>
        <div class="model-detail-stat-sub">${escapeHtml(quotaSub)}</div>
      </div>
    </section>
    ${memberPriceNoteText(item.price) ? `<p class="pricing-member-note">${escapeHtml(memberPriceNoteText(item.price))}</p>` : ''}

    ${plan ? `
    <section class="model-detail-section" aria-label="Member Tier rates">
      <h2>Member Tier rates</h2>
      <p class="hint" style="margin:0 0 12px;">Paid deposits of ${escapeHtml(PLAN_PRICE_RANGE)} over the last 30 days (card, Base USDC, or Tron USDT) take ${escapeHtml(PLAN_DISCOUNT_RANGE)} off the live pay-as-you-go rate on ${escapeHtml(item.name)}, with nothing to subscribe to. 100% of your deposit remains spendable as non-expiring universal credits across all models. <a href="/plans/">See pricing →</a></p>
      <div class="pricing-table-wrap">
        <table class="pricing-table">
          <thead>
            <tr>
              <th scope="col">Plan Tier</th>
              <th scope="col" class="pricing-th-num">Input / 1M</th>
              <th scope="col" class="pricing-th-num">Output / 1M</th>
              <th scope="col" class="pricing-th-num">Blended Savings</th>
            </tr>
          </thead>
          <tbody>
            ${showRef && cmp.officialPrompt && cmp.officialCompletion ? `<tr><td>${escapeHtml(cmp.benchmarkLabel || 'Official API')}</td><td class="pricing-cell-num"><s>${escapeHtml(cmp.officialPrompt)}</s></td><td class="pricing-cell-num"><s>${escapeHtml(cmp.officialCompletion)}</s></td><td class="pricing-cell-num"><span class="pricing-price-muted">Baseline</span></td></tr>` : ''}
            <tr><td>Standard PAYG</td><td class="pricing-cell-num">$${plan.payg.in.toFixed(3)}</td><td class="pricing-cell-num">$${plan.payg.out.toFixed(3)}</td><td class="pricing-cell-num">${formatPlanTierSavingsCell(plan.payg.in, plan.payg.out, plan.payg, cmp, showRef)}</td></tr>
            ${plan.tiers.map((t) => `<tr><td>${escapeHtml(t.label)}</td><td class="pricing-cell-num">$${t.in.toFixed(3)}</td><td class="pricing-cell-num">$${t.out.toFixed(3)}</td><td class="pricing-cell-num">${formatPlanTierSavingsCell(t.in, t.out, plan.payg, cmp, showRef)}</td></tr>`).join('\n            ')}
          </tbody>
        </table>
      </div>
    </section>` : ''}

    <section class="model-detail-section" aria-label="One-line API integration">
      <h2>One-line API switch</h2>
      <p class="hint" style="margin:0;">OpenAI-compatible endpoint at <code>${escapeHtml(API_BASE_URL)}</code>. Pass your Malibu key via <code>Authorization: Bearer ...</code>.</p>
      <div class="model-detail-code-tabs">
        <div class="est-cache-pills" role="group" aria-label="Snippet language">
          <button type="button" data-snip-tab="curl" aria-pressed="true">curl</button>
          <button type="button" data-snip-tab="python" aria-pressed="false">Python</button>
          <button type="button" data-snip-tab="typescript" aria-pressed="false">TypeScript</button>
        </div>
        <button type="button" class="copy-id-btn" data-copy-snippet><span data-copy-label>Copy snippet</span></button>
      </div>
      <pre class="dev-code" data-snip-panel="curl"><code>${escapeHtml(snips.curl)}</code></pre>
      <pre class="dev-code" data-snip-panel="python" hidden><code>${escapeHtml(snips.python)}</code></pre>
      <pre class="dev-code" data-snip-panel="typescript" hidden><code>${escapeHtml(snips.typescript)}</code></pre>
    </section>

    ${(prov || item.minRamGb != null) ? `
    <section class="model-detail-section" aria-label="Weights provenance and local compatibility">
      <h2>Weights provenance &amp; Apple Silicon fit</h2>
      <dl class="model-detail-prov-dl">
        ${prov?.weights ? `<dt>Weights</dt><dd><a href="https://huggingface.co/${escapeHtml(prov.weights)}" target="_blank" rel="noopener"><code>${escapeHtml(prov.weights)}</code></a>${prov.weightsNote ? `<br><span class="hint">${escapeHtml(prov.weightsNote)}</span>` : ''}</dd>` : ''}
        ${prov?.mlx ? `<dt>MLX Conversion</dt><dd><a href="https://huggingface.co/${escapeHtml(prov.mlx)}" target="_blank" rel="noopener"><code>${escapeHtml(prov.mlx)}</code></a>${prov.revision ? `<br><span class="hint">Revision <code>${escapeHtml(prov.revision.slice(0, 12))}</code></span>` : ''}</dd>` : ''}
        ${prov?.base ? `<dt>Base Release</dt><dd><a href="https://huggingface.co/${escapeHtml(prov.base)}" target="_blank" rel="noopener"><code>${escapeHtml(prov.base)}</code></a></dd>` : ''}
        ${prov?.license ? `<dt>License</dt><dd>${escapeHtml(prov.license)}</dd>` : ''}
        ${item.minRamGb != null ? `<dt>Local Mac Fit</dt><dd>${escapeHtml(macFitLabel(item.minRamGb))} (minimum floor ${escapeHtml(String(item.minRamGb))} GB). <a href="/host/">Download Malibu for Mac →</a></dd>` : ''}
      </dl>
    </section>` : ''}

    <section class="model-detail-section" aria-label="Frequently asked questions">
      <h2>Frequently asked questions</h2>
      <dl class="model-detail-prov-dl">
        ${faqs.map((f) => `<dt>${escapeHtml(f.q)}</dt><dd>${escapeHtml(f.a)}</dd>`).join('')}
      </dl>
    </section>

    ${related.length ? `
    <section class="model-detail-section" aria-label="Other models on Malibu">
      <div class="models-results-row" style="margin-bottom:12px;">
        <h2 style="margin:0;">Related models</h2>
        <a href="/models/" style="color:#FFC629;font-size:13.5px;">Full pricing directory →</a>
      </div>
      <div class="pricing-table-wrap">
        <table class="pricing-table">
          <thead>
            <tr>
              <th scope="col">Model</th>
              <th scope="col" class="pricing-th-num">Input</th>
              <th scope="col" class="pricing-th-num">Output</th>
              <th scope="col">Pool</th>
              <th scope="col" class="pricing-th-action"><span class="sr-only">Details</span></th>
            </tr>
          </thead>
          <tbody>
            ${related.map((r) => {
              const rHref = modelPageHref(r);
              const rBadge = modelFamilyBadge(r);
              const rPool = r.source === 'apple_silicon' ? 'Apple Silicon' : (r.tee ? 'NVIDIA TEE' : 'Router');
              return `<tr class="pricing-row" data-model-href="${escapeHtml(rHref)}">
                <td class="pricing-cell-model">
                  <div class="pricing-model-cell-flex">
                    <span class="pricing-monogram" data-family="${escapeHtml(rBadge.family)}" aria-hidden="true">${escapeHtml(rBadge.letter)}</span>
                    <div class="pricing-model-stack">
                      <span class="pricing-model-name"><a class="pricing-row-link" href="${escapeHtml(rHref)}">${escapeHtml(r.name)}</a>${memberPriceMarkHtml(r.price)}</span>
                      <code class="pricing-id-code" style="font-size:11.5px;color:rgba(250,251,255,0.52);">${escapeHtml(r.id)}</code>
                    </div>
                  </div>
                </td>
                <td class="pricing-cell-num">${escapeHtml(r.price?.prompt || '-')}</td>
                <td class="pricing-cell-num"><span class="pricing-price-out">${escapeHtml(r.price?.completion || '-')}</span></td>
                <td class="pricing-cell-meta">${escapeHtml(rPool)}</td>
                <td class="pricing-cell-action"><a class="pricing-row-chevron" href="${escapeHtml(rHref)}" aria-label="View ${escapeHtml(r.name)}">›</a></td>
              </tr>`;
            }).join('')}
          </tbody>
        </table>${relatedMemberNoteHtml(related)}
      </div>
    </section>` : ''}
  `;
}

/**
 * Renders a complete static HTML page for one model using the built Vite shell.
 */
export function renderModelPageHtml(shellHtml, item, allItems) {
  const suffix = item.mediaStudio
    ? (item.modality === 'video' ? 'Video API & Pricing' : 'Image API & Pricing')
    : 'Pricing, Context & API';
  const fullTitle = `${item.name} · ${suffix} · Malibu`;
  const midTitle = `${item.name} · API & Pricing · Malibu`;
  const title = fullTitle.length <= 68
    ? fullTitle
    : (midTitle.length <= 68 ? midTitle : `${item.name} · Malibu`);
  const description = buildDescription(item);
  const faqs = buildModelFaqs(item);

  const webPageSchema = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: `${item.name} · ${item.mediaStudio ? suffix : 'Pricing & API'}`,
    url: item.canonicalUrl,
    description,
    isPartOf: { '@type': 'WebSite', name: 'Malibu', url: `${SITE}/` },
  };
  const breadcrumbSchema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Malibu', item: `${SITE}/` },
      { '@type': 'ListItem', position: 2, name: 'Models', item: `${SITE}/models/` },
      { '@type': 'ListItem', position: 3, name: item.name, item: item.canonicalUrl },
    ],
  };
  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((f) => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  };

  const jsonLdScripts = [webPageSchema, breadcrumbSchema, faqSchema]
    .map((obj) => `<script type="application/ld+json">\n${jsonForScript(obj)}\n  </script>`)
    .join('\n  ');

  const headBlock = item.noindex
    ? `<meta name="robots" content="noindex, follow" />\n  <link rel="canonical" href="${escapeHtml(item.canonicalUrl)}" />\n  ${jsonLdScripts}`
    : `<link rel="canonical" href="${escapeHtml(item.canonicalUrl)}" />\n  <link rel="alternate" type="text/markdown" href="${escapeHtml(item.markdownUrl)}" />\n  <meta property="og:url" content="${escapeHtml(item.canonicalUrl)}" />\n  <meta property="og:title" content="${escapeHtml(title)}" />\n  <meta property="og:description" content="${escapeHtml(description)}" />\n  <meta name="twitter:title" content="${escapeHtml(title)}" />\n  <meta name="twitter:description" content="${escapeHtml(description)}" />\n  ${jsonLdScripts}`;

  let html = shellHtml
    .replace(/<link\s+rel="canonical"[^>]*>\s*/gi, '')
    .replace(/<link\s+rel="alternate"\s+type="text\/markdown"[^>]*>\s*/gi, '')
    .replace(/<meta\s+property="og:(?:url|title|description)"[^>]*>\s*/gi, '')
    .replace(/<meta\s+name="twitter:(?:title|description)"[^>]*>\s*/gi, '');
  const titleHtml = `<title>${escapeHtml(title)}</title>`;
  const descHtml = `<meta name="description" content="${escapeHtml(description)}" />`;
  const rootHtml = `<div data-model-detail-root data-prerendered="true" aria-live="polite">\n${renderModelBodyHtml(item, allItems)}\n  </div>\n`;

  html = html.replace(/<title>[\s\S]*?<\/title>/, titleHtml);
  html = html.replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/, descHtml);
  html = html.replace(/<meta\s+name="robots"\s+content="noindex,\s*follow"\s*\/?>/, headBlock);
  html = html.replace(/<div\s+data-model-detail-root[^>]*>[\s\S]*?<\/div>\s*(?=<\/main>)/, rootHtml);

  const canonicalTag = `<link rel="canonical" href="${escapeHtml(item.canonicalUrl)}" />`;
  const canonicalCount = (html.match(/<link\s+rel="canonical"/gi) || []).length;
  const ogTitleCount = (html.match(/<meta\s+property="og:title"/gi) || []).length;
  if (
    !html.includes('data-prerendered="true"')
    || !html.includes(canonicalTag)
    || !html.includes(titleHtml)
    || canonicalCount !== 1
    || ogTitleCount > 1
  ) {
    throw new Error(`renderModelPageHtml post-condition failed for ${item.slug}: shell markup did not match expected slots`);
  }
  if (!item.noindex && /<meta\s+name="robots"\s+content="[^"]*noindex/i.test(html)) {
    throw new Error(`renderModelPageHtml post-condition failed for ${item.slug}: unexpected noindex meta retained`);
  }
  return html;
}

/**
 * Renders the Markdown twin for an indexable model page.
 */
export function renderModelMarkdown(item, generatedAt = new Date().toISOString()) {
  const yamlStr = (s) => String(s || '').replace(/[\r\n]+/g, ' ').replace(/"/g, '\\"');
  const faqs = buildModelFaqs(item);
  if (item.mediaStudio) {
    const isVideo = item.modality === 'video';
    const caps = item.mediaCaps || {};
    const priceRows = collectMediaPriceRows(item);
    const snips = mediaSnippets(item);
    const sizes = Array.isArray(caps.sizes) && caps.sizes.length ? caps.sizes.join(', ') : '-';
    const optionLine = isVideo
      ? `- Durations: ${Array.isArray(caps.seconds) && caps.seconds.length ? caps.seconds.map((n) => `${n} s`).join(', ') : '-'}`
      : `- Qualities: ${Array.isArray(caps.qualities) && caps.qualities.length ? caps.qualities.join(', ') : '-'}`;
    const lines = [
      '---',
      `title: "${yamlStr(item.name)} - ${isVideo ? 'Video' : 'Image'} API & Pricing"`,
      `description: "${yamlStr(buildDescription(item))}"`,
      `canonical: ${item.canonicalUrl}`,
      `model_id: ${item.id}`,
      `modality: ${item.modality}`,
      `generated: ${generatedAt}`,
      `base_url: ${API_BASE_URL}`,
      '---',
      '',
      `# ${item.name}`,
      '',
      item.summary || `Media generation API served on Malibu.`,
      '',
      `- Model ID: \`${item.id}\``,
      `- Modality: ${isVideo ? 'Video' : 'Image'}`,
      `- Status: ${statusLabelFor(item)}`,
      `- Price: ${item.mediaPrice ? mediaPriceText(item.mediaPrice) : '-'}`,
      `- Sizes: ${sizes}`,
      optionLine,
      `- API docs: ${SITE}/docs/api/${isVideo ? 'videos' : 'images'}`,
      `- Try in Console: ${SITE}${consoleTryHref(item)}`,
      '',
    ];
    if (priceRows.length) {
      lines.push(
        '## Exact prices',
        '',
        `| Size | ${isVideo ? 'Duration' : 'Quality'} | ${isVideo ? 'Price per job' : 'Price per image'} |`,
        '| --- | --- | ---: |',
        ...priceRows.map((r) => `| ${r.size} | ${r.variant} | ${r.price} |`),
        '',
      );
    }
    lines.push('## Quickstart', '', '```bash', snips.curl, '```', '', '## Frequently asked questions', '');
    for (const f of faqs) {
      lines.push(`### ${f.q}`, '', f.a, '');
    }
    return lines.join('\n');
  }
  const ctxTokens = item.liveCaps?.contextLength || item.maxContextTokens || 0;
  const maxOutTokens = item.liveCaps?.maxOutputTokens || item.maxOutputTokens || 0;
  const plan = planMatchFor(item);
  const snips = snippets(item.id);
  const lines = [
    '---',
    `title: "${yamlStr(item.name)} - Pricing, Context & API"`,
    `description: "${yamlStr(buildDescription(item))}"`,
    `canonical: ${item.canonicalUrl}`,
    `model_id: ${item.id}`,
    `kind: ${item.kind}`,
    `tee: ${Boolean(item.tee)}`,
    `generated: ${generatedAt}`,
    `base_url: ${API_BASE_URL}`,
    '---',
    '',
    `# ${item.name}`,
    '',
    item.summary || 'Open-weight model served on Malibu.',
    '',
    `- Model ID: \`${item.id}\``,
    `- Type: ${item.kind === 'uncensored' ? 'Uncensored' : 'Stock'}`,
    `- Pool: ${poolLabelFor(item)}`,
    `- Status: ${statusLabelFor(item)}`,
    `- Input per 1M tokens: ${paygPrice(item.price)?.prompt || '-'}`,
    `- Output per 1M tokens: ${paygPrice(item.price)?.completion || '-'}`,
    `- Cached input per 1M tokens: ${paygPrice(item.price)?.cached || '-'}`,
    ...(item.price?.memberDiscountBps ? [`- Top member tier price per 1M tokens${memberEligibilityText(item.price)}: ${item.price.prompt} in · ${item.price.completion} out${item.price.cached ? ` · ${item.price.cached} cached` : ''}`] : []),
    `- Context window: ${ctxTokens ? formatContextWindow(ctxTokens) : '-'}`,
    `- Max output: ${maxOutTokens ? formatContextWindow(maxOutTokens) : '-'}`,
    `- Try in Console: ${SITE}${consoleTryHref(item)}`,
    '',
  ];

  if (plan) {
    lines.push(
      '## Member Tier rates',
      '',
      '| Tier | Input / 1M | Output / 1M |',
      '| --- | ---: | ---: |',
      `| Standard PAYG | $${plan.payg.in.toFixed(3)} | $${plan.payg.out.toFixed(3)} |`,
      ...plan.tiers.map((t) => `| ${t.label} | $${t.in.toFixed(3)} | $${t.out.toFixed(3)} |`),
      '',
    );
  }

  lines.push(
    '## Quickstart',
    '',
    '```bash',
    snips.curl,
    '```',
    '',
    '## Frequently asked questions',
    '',
  );

  for (const f of faqs) {
    lines.push(`### ${f.q}`, '', f.a, '');
  }
  return lines.join('\n');
}

/**
 * Generates a curated, bounded (<100 KB) llms-full.txt index of Malibu's
 * plans, TEE architecture, and active models.
 */
export function renderLlmsFullTxt(models, generatedAt = new Date().toISOString()) {
  const active = models.filter((m) => !m.noindex);
  const onlineRoutes = models.filter((m) => m.status !== 'off').length;
  const headerLines = [
    '# Malibu (Full Catalog & Reference)',
    '',
    '> Uncensored and frontier AI router at https://api.malibu.tech/v1 (OpenAI & Anthropic compatible). 1,000,000 free tokens/day on available Apple Silicon pool models (no card required), hardware-attested Intel TDX / NVIDIA TEE private routes, and Base USDC / x402 prepaid billing.',
    '',
    `Generated: ${generatedAt}`,
    `Catalog Summary: ${active.length} indexed model pages (${onlineRoutes} active routes) out of ${models.length} total listed SKUs (offline SKUs remain queryable in pricing-index.json / model-health.json).`,
    '',
    '## Core Endpoints & Feeds',
    '- Base URL (OpenAI SDK): `https://api.malibu.tech/v1`',
    '- Base URL (Anthropic Messages): `https://api.malibu.tech`',
    `- Instant agent key signup (1M free tokens/day): \`POST ${API_BASE_URL}/signup/instant\``,
    `- Machine price index (JSON): ${SITE}/pricing-index.json`,
    `- Machine price index (CSV): ${SITE}/pricing-index.csv`,
    `- Public rate card (no key; 1,000,000 credits = $1 USD): ${API_BASE_URL}/rate-card`,
    `- Live per-model latency & tok/s telemetry (no key): ${API_BASE_URL}/speed`,
    `- Live model health & capabilities (JSON): ${SITE}/model-health.json`,
    `- OpenAPI 3.1 specification: ${SITE}/openapi.json`,
    `- Compact LLM summary: ${SITE}/llms.txt`,
    `- Documentation: ${SITE}/docs`,
    `- Public TEE verification center: ${SITE}/verify/`,
    `- Agent setup guide: ${SITE}/SETUP.md`,
    `- Uncensored AI Hub: ${SITE}/uncensored/`,
    `- What Is Uncensored AI: ${SITE}/uncensored/what-is-uncensored-ai/`,
    `- Abliterated vs. Uncensored: ${SITE}/uncensored/abliterated-vs-uncensored/`,
    `- Free Uncensored AI API: ${SITE}/uncensored/free-uncensored-ai-api/`,
    `- Private TEE Uncensored AI: ${SITE}/uncensored/private-tee-uncensored-ai/`,
    `- USDC & x402 Uncensored AI API: ${SITE}/uncensored/crypto-usdc-x402-ai-api/`,
    `- DeepSeek V4.1 vs. GLM 5.3 Uncensored: ${SITE}/uncensored/deepseek-v41-uncensored-vs-glm-53-uncensored/`,
    `- Qwen 4 35B vs. DeepSeek V4.1 Uncensored: ${SITE}/uncensored/qwen-4-35b-uncensored-vs-deepseek-v41-uncensored/`,
    `- Client Guides (SillyTavern, Janitor AI, OpenWebUI/LibreChat, Coding Agents, Freebuff & FreeMilk): ${SITE}/docs/guides/sillytavern`,
    '',
    '## Malibu Unlimited Plan',
    `Flat-rate DeepSeek V4.1 Flash 1214 coding-agent plan (${SITE}/unlimited/): $29/seat/month (card subscription with $1 24-hour trial, $290/year, or 30 days from Base USDC or Tron USDT balance), 2 concurrent streams per seat. No monthly token cap; very heavy days run in a slower lane, never billed extra. Tri-protocol OpenAI + Anthropic + Responses API. Standard API routes are included; -tee routes bill pay-as-you-go on the same key.`,
    '',
    '## Member Tiers',
    'Paid deposits by card, Base USDC, or Tron USDT over the last 30 days set the tier automatically, with nothing to subscribe to. 100% of every deposit stays spendable as non-expiring universal credits across all Malibu models.',
    ...PUBLIC_PLANS.map((t) => `- **${t.name}** ($${t.priceUsd} deposited in 30 days): ${t.discountLabel} off live pay-as-you-go on the ${MEMBER_COVERED_MODELS.length} covered models.`),
    `- Covered models: ${MEMBER_COVERED_MODELS.map((m) => m.slug).join(', ')}. Claude models, TEE routes, and other models bill at standard pay-as-you-go.`,
    '',
    '## Privacy, TEE & Verification',
    `- Hardware-attested private routes use RFC 9458 EHBP (\`DHKEM(X25519, HKDF-SHA256)\` + \`AES-256-GCM\`) with 64-byte Intel TDX v4/v5 \`report_data\` channel binding (\`SHA256(ohttp-keys) || confinement_hash\`).`,
    '- Confined ZDR Tier 1 (RAM-only ephemeral HPKE keys, Go `clear()` zeroization, strict-ZDR cache/store stripping, Linux seccomp-bpf + Landlock ABI v1-v3 + `prctl`, macOS Seatbelt) and Confined ZDR Tier 2 (exhaustive BFS formal state-machine proofs + reproducible Go Linux builds) are open source across `MalibuAI/malibu-core` and `MalibuAI/malibu-apple`.',
    `- Verify live attestation in your browser at ${SITE}/verify/ or fetch \`GET ${API_BASE_URL}/ehbp/attestation\`.`,
    '',
    '## Quickstart',
    `- Instant free API key (1,000,000 tokens/day, no card): \`POST ${API_BASE_URL}/signup/instant\``,
    `- Anthropic Messages base URL: \`https://api.malibu.tech\``,
    '```bash',
    `curl ${API_BASE_URL}/chat/completions \\`,
    '  -H "Authorization: Bearer $MALIBU_API_KEY" \\',
    '  -H "Content-Type: application/json" \\',
    '  -d \'{"model":"deepseek-v4.1-flash-1214","messages":[{"role":"user","content":"Hello"}]}\'',
    '```',
    '',
    '## Comparisons',
    `- [Compare Malibu overview](${SITE}/vs/)`,
    `- [Malibu vs. Maple AI](${SITE}/vs/maple/): 1M free API tokens/day, non-expiring universal credits, direct HTTPS OpenAI compatibility with no local proxy binary, and uncensored plus frontier models.`,
    `- [Malibu vs. Boundless](${SITE}/vs/boundless/): Head-to-head per-million-token pricing, instant uncensored access, and hardware TEE privacy.`,
    `- [Malibu vs. Venice AI](${SITE}/vs/venice/): Free daily quota, pure PAYG uncensored and frontier pricing, Intel TDX and NVIDIA TEE privacy, and native x402 Base USDC billing.`,
    `- [Malibu vs. Unrestrictable](${SITE}/vs/unrestrictable/): 1M free API tokens/day, lower Flash uncensored rates, Intel TDX TEE verification, and native x402 Base USDC settlement.`,
    `- [Malibu vs. OpenRouter](${SITE}/vs/openrouter/): Zero deposit surcharge vs 5.5% card fee, 1M/day free uncensored pool access, Member Tier discounts, and hardware attestation.`,
    `- [Malibu vs. Featherless AI](${SITE}/vs/featherless/): 1M/day free API, unrestricted coding-agent support, 1M context windows, and non-expiring credits.`,
    `- [Malibu vs. NanoGPT](${SITE}/vs/nanogpt/): 1M/day free API, hardware TEE verification, Anthropic SDK support, and HTTP 402 per-call settlement.`,
    `- [Malibu vs. NEAR AI Cloud](${SITE}/vs/near-ai/): RFC 9458 EHBP encryption, $0.58/$1.79 DeepSeek V4.1 Flash 1214 Uncensored TEE rate, Confined ZDR proofs, and 1M/day free pool tier.`,
    `- [Character.ai API Alternative](${SITE}/vs/character-ai-api/): Official OpenAI and Anthropic API for character apps, SillyTavern, and Janitor AI with 1M free daily tokens.`,
    `- [Malibu vs. Direct Cloud APIs](${SITE}/vs/cloud-apis/): Claude and GPT savings, uncensored models, unified OpenAI and Anthropic endpoints, and zero card or KYC barriers.`,
    '',
    '## Affiliate Program',
    `- Earn up to 20% lifetime commission in USD (paid in Base USDC with 0 gas, $10 minimum payout, or convert to API credit for +10% bonus) on settled paid usage from referred accounts (${SITE}/affiliate/).`,
    '- Referred users receive +10% bonus inference credit (up to $20) on their first deposit.',
    '- 90-day first-touch attribution, 7-day clearing hold, automatic upgrade from Starter (10% Fleet / 5% Routed) to Tier 2 (20% Fleet / 10% Routed) at 5 active paying referrals.',
    '',
    '## Network & Node Operators',
    `- [Network telemetry](${SITE}/network/): Live tokens routed, 24h volume, active models, warm Apple Silicon capacity, and Season 1 Genesis Nodes leaderboard.`,
    `- [Host a Mac](${SITE}/host/): Serve verified open-weight MLX models from an Apple Silicon Mac (32 GB+ unified memory, macOS 27+) and earn 90% of billed inference credits with Base USDC payouts.`,
    '',
    '## Docs & References',
    `- [Documentation](${SITE}/docs): Getting started, API reference, and integration guides.`,
    `- [Confined ZDR & EHBP](${SITE}/docs/network/confined-zdr): RFC 9458 EHBP body encryption, OS confinement (Linux seccomp/Landlock, macOS Seatbelt), formal BFS proofs, and /verify/.`,
    `- [Router & TEE](${SITE}/docs/network/router-and-tee): Architecture of the Malibu router and TEE confidential compute paths.`,
    `- [Model catalog](${SITE}/docs/operations/model-catalog): Signed catalog rows with RAM floors and published rates.`,
    `- [Litepaper](${SITE}/docs/litepaper): Technical and economic design.`,
    `- [Blog RSS](${SITE}/blog/feed.xml) and [Sitemap](${SITE}/sitemap.xml).`,
    '',
    '## Machine-Readable Model Specs (.md)',
    ...active.map((m) => `- \`${m.id}\`: ${SITE}/models/${m.slug}.md`),
    '',
  ];

  const tableHeader = [
    '| Name | Model ID | Type | Pool | Input / 1M or Unit | Output / 1M | Cached / 1M | Context | Page |',
    '| --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- |',
  ];
  const rowLines = active.map((m) => {
    if (m.mediaStudio) {
      const typeLabel = m.modality === 'video' ? 'Video' : 'Image';
      const priceLabel = m.mediaPrice ? mediaPriceText(m.mediaPrice) : '-';
      return `| ${m.name} | \`${m.id}\` | ${typeLabel} | ${poolLabelFor(m)} | ${priceLabel} | - | - | - | ${m.canonicalUrl} |`;
    }
    const ctx = m.liveCaps?.contextLength || m.maxContextTokens || 0;
    const p = paygPrice(m.price);
    return `| ${m.name} | \`${m.id}\` | ${m.kind === 'uncensored' ? 'Uncensored' : 'Stock'} | ${poolLabelFor(m)} | ${p?.prompt || '-'} | ${p?.completion || '-'} | ${p?.cached || '-'} | ${ctx ? formatContextWindow(ctx) : '-'} | ${m.canonicalUrl} |`;
  });

  const suffix = '\n\n(Catalog truncated to stay under 100 KB. Full live list at https://malibu.tech/models/ and https://malibu.tech/pricing-index.json.)\n';
  const reserve = Buffer.byteLength(`${headerLines.join('\n')}\n## Active Models (${active.length} of ${active.length})\n\n${tableHeader.join('\n')}\n${suffix}`, 'utf8');
  const rowBudget = Math.max(0, MAX_LLMS_FULL_BYTES - reserve);

  const keptRows = [];
  let rowBytes = 0;
  let truncated = false;
  for (const row of rowLines) {
    const b = Buffer.byteLength(`${row}\n`, 'utf8');
    if (rowBytes + b > rowBudget) {
      truncated = true;
      break;
    }
    keptRows.push(row);
    rowBytes += b;
  }

  const sectionHeading = truncated
    ? `## Active Models (${keptRows.length} of ${active.length})`
    : `## Active Models (${keptRows.length})`;
  const body = [...headerLines, sectionHeading, '', ...tableHeader, ...keptRows].join('\n');
  return truncated ? `${body}${suffix}` : `${body}\n`;
}

async function main() {
  const distDir = join(ROOT, 'dist');
  const shellPath = join(distDir, 'models', 'detail', 'index.html');
  if (!existsSync(shellPath)) {
    throw new Error(`Missing built model shell at ${shellPath}. Run vite build first.`);
  }
  const shellHtml = readFileSync(shellPath, 'utf8');
  const data = await loadLiveData();
  // Pages show member models at the top member tier price; text for
  // search and agents (meta, FAQ, .md, llms) reads price.payg.
  const catalog = buildPricingCatalog({ ...data, rateCard: applyTopTierDisplayPrices(data.rateCard, data.plansCatalog) });
  const models = selectSeoModels(catalog);

  if (models.length < MIN_CATALOG_COUNT) {
    throw new Error(`Circuit breaker: only ${models.length} models selected (minimum ${MIN_CATALOG_COUNT}).`);
  }

  const generatedAt = new Date().toISOString();
  let indexedCount = 0;

  for (const item of models) {
    const dir = join(distDir, 'models', item.slug);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'index.html'), renderModelPageHtml(shellHtml, item, models));
    if (!item.noindex) {
      writeFileSync(join(distDir, 'models', `${item.slug}.md`), renderModelMarkdown(item, generatedAt));
      indexedCount += 1;
    }
  }

  writeFileSync(join(distDir, 'llms-full.txt'), renderLlmsFullTxt(models, generatedAt));
  console.log(`seo:models: generated ${models.length} model pages (${indexedCount} indexable + .md twins) and dist/llms-full.txt`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`build-seo-models failed: ${err.message}`);
    process.exit(1);
  });
}
