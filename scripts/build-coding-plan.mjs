/**
 * Build-time compiler for /deepseek-coding-plan/ and the 5 Phase 2 /vs/* pages
 * (/vs/routerplus-pass/, /vs/trustedrouter/, /vs/opencode-go/,
 * /vs/vercel-token-pass/, /vs/glm-coding-plan/).
 *
 * Shares the built uncensored shell (dist/uncensored/shell/index.html) and the
 * live catalog renderers from scripts/build-model-landing.mjs, so zero Malibu
 * token rates or duplicated nav/footer chrome live in source.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { escapeHtml, modelPageHref, paygPrice } from '../src/models-data.mjs';
import { FREE_DAILY_TOKENS, MEMBER_TIER_WINDOW_DAYS, UNLIMITED_PLAN } from '../src/plans-data.mjs';
import { DEEPSEEK_PEAK_HOURS_NOTE, OFFICIAL_MODEL_BENCHMARKS, formatBenchmarkUsd } from '../src/pricing-benchmarks.mjs';
import {
  CLUSTER_UPDATED,
  CLUSTER_VERIFIED_LABEL,
  CODING_PLAN_SLUG,
  COMPARISON_PAGES,
  HARNESS_LINKS,
  TIER_RANGE,
} from '../src/comparison-cluster-data.mjs';
import {
  buildTokenMixData,
  findCatalogEntry,
  landingEntries,
  renderLandingClusterNavHtml,
  renderTokenMixHtml,
  renderVariantTableHtml,
} from './build-model-landing.mjs';

const SITE = 'https://malibu.tech';
export { CODING_PLAN_SLUG };
export const CODING_PLAN_UPDATED = CLUSTER_UPDATED;

const jsonForScript = (obj) =>
  JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

const attr = (value) => escapeHtml(String(value ?? ''));

const CODING_PLAN_MODELS = Object.freeze([
  'deepseek-v4.1-flash-1214',
  'deepseek-v4.1-flash',
  'deepseek-v4.1-flash-1214-uncensored',
  'deepseek-v4.1-flash-1214-uncensored-tee',
  'deepseek-v4.1-flash-uncensored',
]);

const CODING_PLAN_VARIANT_NOTES = Object.freeze({
  'deepseek-v4.1-flash-1214': 'Covered by the Unlimited Plan and discounted by Member Tiers.',
  'deepseek-v4.1-flash': 'High-cache coding route on pay-as-you-go credits.',
  'deepseek-v4.1-flash-1214-uncensored': 'Abliterated 1214 checkpoint. Covered by Member Tiers.',
  'deepseek-v4.1-flash-1214-uncensored-tee': 'Intel TDX enclave route. Needs RFC 9458 EHBP via npx @malibu-ai/sdk proxy.',
  'deepseek-v4.1-flash-uncensored': 'Earlier V4.1 Flash uncensored checkpoint.',
});

const CODING_PLAN_FAQ = Object.freeze([
  Object.freeze({
    q: 'Does DeepSeek offer an official flat-rate coding plan?',
    a: `No. ${DEEPSEEK_PEAK_HOURS_NOTE} Off-peak rates are half the peak price. Flat-rate coding passes come from third-party routers and subscriptions such as Malibu Unlimited, OpenCode Go, Vercel Token Pass, Baudwell, and OpenScale.`,
  }),
  Object.freeze({
    q: 'How does Malibu Unlimited compare to 5-hour or weekly capped coding passes?',
    a: `Malibu Unlimited costs $${UNLIMITED_PLAN.priceUsd} per seat per month for ${UNLIMITED_PLAN.maxConcurrentSlots} concurrent streams on ${UNLIMITED_PLAN.modelName}, with no monthly token cap. Past the rolling 24-hour full-speed allowance, requests move to a slower lane instead of stopping with 429 or 403 lockouts.`,
  }),
  Object.freeze({
    q: 'Should I pick pay-as-you-go or the Unlimited Plan?',
    a: `Use the token-mix calculator on this page. If your monthly spend on ${UNLIMITED_PLAN.modelName} stays below $${UNLIMITED_PLAN.priceUsd}, non-expiring pay-as-you-go credits cost less, and deposits over the last ${MEMBER_TIER_WINDOW_DAYS} days automatically apply ${TIER_RANGE} discounts. Once sustained agent loops push past $${UNLIMITED_PLAN.priceUsd} per month, Unlimited caps your spend at a flat fee.`,
  }),
  Object.freeze({
    q: 'Are uncensored and TEE DeepSeek routes included in Unlimited?',
    a: 'No. Unlimited covers stock DeepSeek V4.1 Flash 1214. Uncensored and -tee routes run on the same API key and bill from your non-expiring pay-as-you-go credit balance. Every route publishes Ed25519 receipts and KBF weight checks at malibu.tech/verify/.',
  }),
]);

const COMPARISON_ROWS = Object.freeze([
  ['Malibu Unlimited Plan', '/unlimited/', `$${UNLIMITED_PLAN.priceUsd} / seat / mo`, UNLIMITED_PLAN.modelName, `${UNLIMITED_PLAN.maxConcurrentSlots} concurrent streams; no monthly cap (slower lane on heavy days)`, 'Subscription seat; PAYG balance on same key never expires', 'Ed25519 KBF verification + optional Intel TDX TEE/EHBP', true],
  ['Malibu PAYG + Member Tiers', '/plans/', 'Live rate card (below)', '50+ models (DeepSeek, GLM, Kimi, Qwen, Claude, GPT, uncensored)', `No rolling 5h or weekly cap; ${TIER_RANGE}`, `Deposited credits never expire; tiers last ${MEMBER_TIER_WINDOW_DAYS} days`, 'Ed25519 KBF verification + optional Intel TDX TEE/EHBP', true],
  ['DeepSeek Official API', 'https://api-docs.deepseek.com/quick_start/pricing', (() => {
    const b = OFFICIAL_MODEL_BENCHMARKS['deepseek-v4.1-flash'];
    return `${formatBenchmarkUsd(b.in)}/${formatBenchmarkUsd(b.out)} peak (${formatBenchmarkUsd(b.offPeak.in)}/${formatBenchmarkUsd(b.offPeak.out)} off-peak)`;
  })(), 'Stock DeepSeek V4.1 Flash', 'Metered per token (no flat-rate pass)', 'Prepaid API balance', 'Standard vendor cloud policy', false],
  ['OpenCode Go', '/vs/opencode-go/', '$10 / mo ($20 Teams, $40 Plus)', 'Rotating ~30 to 40 coding models (DeepSeek, GLM, Kimi, Qwen)', '20% per 5 hours; 50% per week rolling caps', 'Monthly allowance resets each cycle', 'Standard gateway routing', false],
  ['Vercel Token Pass', '/vs/vercel-token-pass/', '$5 / team / mo ($20 Plus)', 'Rotating open-weight roster on Vercel AI Gateway', '$100 list ($5, 20% 5h cap) or $200 list ($20, no 5h cap)', 'Unused monthly allowance expires', 'Policy-level ZDR (no hardware TEE)', false],
  ['GLM Coding Plan (Z.ai)', '/vs/glm-coding-plan/', '$18 Lite / $80 Pro / $168 Max', 'Stock GLM-5.4, GLM-5.3, GLM-5.3-Flash only', 'Dual 5h & weekly credit caps; separate key from PAYG API', 'Unused credits expire each cycle', 'Standard Z.ai cloud policy', false],
  ['Baudwell Standard', '/vs/baudwell/', '$25 / stream / mo ($125 for 5)', 'DeepSeek V4.1 Flash 1017 default', '1 concurrent stream per subscription', 'Monthly subscription', 'No-training policy (hardware TEE not documented in sources checked)', false],
  ['OpenScale Lite', '/vs/openscale/', '$29 / mo', 'DeepSeek V4.1 Flash 1214 (separate key for 19 PAYG IDs)', '2 concurrent agents', 'Monthly subscription', 'Default 30-day body retention unless ZDR toggled on', false],
  ['TrustedRouter', '/vs/trustedrouter/', 'Base provider + 5.5% (12% signed receipts)', 'Multi-provider routed catalog', 'Metered PAYG (flat-rate pass not documented in sources checked)', 'Prepaid credits', 'Confidential Space TEE + JWS receipts', false],
  ['RouterPlus', '/vs/routerplus-pass/', 'Prepaid marketplace credits (0% BYOK)', 'Multi-provider marketplace + BYOK', 'Metered marketplace or vendor key limits', 'Prepaid credits', 'Standard gateway routing', false],
]);

function applyShell(shellHtml, { canonicalUrl, pageTitle, description, image, jsonLd, mainInner }) {
  const metaTags = `<link rel="canonical" href="${attr(canonicalUrl)}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="Malibu" />
  <meta property="og:url" content="${attr(canonicalUrl)}" />
  <meta property="og:title" content="${attr(pageTitle)}" />
  <meta property="og:description" content="${attr(description)}" />
  <meta property="og:image" content="${attr(image)}" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:locale" content="en_US" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:site" content="@malibuonbase" />
  <meta name="twitter:title" content="${attr(pageTitle)}" />
  <meta name="twitter:description" content="${attr(description)}" />
  <meta name="twitter:image" content="${attr(image)}" />
  ${jsonLd.map((obj) => `<script type="application/ld+json">${jsonForScript(obj)}</script>`).join('\n  ')}`;

  const html = String(shellHtml || '')
    .replace(/\s*<meta\s+name="robots"\s+content="noindex[^"]*"\s*\/?>\s*/i, '\n  ')
    .replace(/\s*<link\s+rel="canonical"[^>]*>\s*/gi, '\n')
    .replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i, `<meta name="description" content="${attr(description)}" />`)
    .replace(/<title>[^<]*<\/title>/i, () => `<title>${escapeHtml(pageTitle)}</title>`)
    .replace('<!--seo:meta-->', () => metaTags)
    .replace('<!--seo:content-->', () => mainInner);

  if ((html.match(/<link\s+rel="canonical"/gi) || []).length !== 1) throw new Error(`expected 1 canonical on ${canonicalUrl}`);
  if ((html.match(/<h1[\s>]/gi) || []).length !== 1) throw new Error(`expected 1 <h1> on ${canonicalUrl}`);
  if (/<meta\s+name="robots"\s+content="[^"]*noindex/i.test(html)) throw new Error(`${canonicalUrl} still noindex`);
  if (/<!--\s*(seo:|live:)/i.test(html)) throw new Error(`placeholder left on ${canonicalUrl}`);
  return html;
}

function renderFaqSection(faq, headingId) {
  return `<section class="seo-section-block seo-faq" aria-labelledby="${headingId}">
        <h2 id="${headingId}">Frequently asked questions</h2>
        <div class="seo-faq-list">${faq.map((item) => `
          <article class="seo-faq-item">
            <h3 class="seo-faq-q">${escapeHtml(item.q)}</h3>
            <p class="seo-faq-a">${escapeHtml(item.a)}</p>
          </article>`).join('')}
        </div>
      </section>`;
}

function renderRelatedCards(heading, links) {
  return `<section class="seo-section-block seo-related" aria-label="${attr(heading)}">
        <h2>${escapeHtml(heading)}</h2>
        <div class="seo-related-grid">${links.map((item) => `
          <a class="seo-related-card" href="${attr(item.href)}"><span class="seo-related-title">${escapeHtml(item.title)}</span></a>`).join('')}
        </div>
      </section>`;
}

function renderHero({ breadcrumb, h1, pills, lede, primary, secondary, note }) {
  return `<section class="seo-hero">
    <div class="seo-hero-media" aria-hidden="true">
      <picture>
        <source srcset="/images/brand/hero-malibu-bay.avif" type="image/avif" />
        <source srcset="/images/brand/hero-malibu-bay.webp" type="image/webp" />
        <img src="/images/brand/hero-malibu-bay.png" alt="" />
      </picture>
    </div>
    <div class="seo-hero-scrim" aria-hidden="true"></div>
    <div class="section-grain" aria-hidden="true"></div>
    <div class="seo-container">
      <div class="seo-hero-inner">
        <div class="seo-breadcrumb">${breadcrumb}</div>
        <h1 class="seo-hero-h1">${escapeHtml(h1)}</h1>
        <div class="seo-meta-row">${pills.map((p) => `<span class="seo-meta-pill">${escapeHtml(p)}</span>`).join('')}</div>
        <p class="ml-lede">${escapeHtml(lede)}</p>
        <div class="seo-hero-actions">
          <a href="${attr(primary.href)}" class="seo-btn-primary">${escapeHtml(primary.label)} &rarr;</a>
          <a href="${attr(secondary.href)}" class="seo-btn-ghost">${escapeHtml(secondary.label)}</a>
        </div>
        ${note ? `<p class="ml-hero-note">${escapeHtml(note)}</p>` : ''}
      </div>
    </div>
  </section>`;
}

export function renderCodingPlanHtml({ shellHtml, catalog, memberTiers = null, warn = null }) {
  const canonicalUrl = `${SITE}/${CODING_PLAN_SLUG}/`;
  const title = 'DeepSeek Coding Plan Comparison: Flat-Rate Passes vs. PAYG';
  const description = `Compare DeepSeek coding passes and pay-as-you-go APIs side by side: Malibu Unlimited ($${UNLIMITED_PLAN.priceUsd}/mo, ${UNLIMITED_PLAN.maxConcurrentSlots} streams), Member Tiers, OpenCode Go, Vercel Token Pass, GLM Coding Plan, TrustedRouter, and RouterPlus.`;
  const pageSpec = { slug: CODING_PLAN_SLUG, family: 'DeepSeek', models: CODING_PLAN_MODELS, variantNotes: CODING_PLAN_VARIANT_NOTES };
  const entries = landingEntries(pageSpec, catalog, { warn });
  const mixData = buildTokenMixData({
    catalog,
    modelIds: entries.map((e) => e.id),
    referenceBenchmarks: [{ id: 'deepseek-v4.1-flash', note: 'DeepSeek API peak uncached rate (off-peak is half price)' }],
    memberTiers,
  });

  const matrixRows = COMPARISON_ROWS.map(([provider, href, price, model, limits, exp, privacy, hl]) => {
    const ext = /^https:\/\//.test(href) ? ' target="_blank" rel="noopener"' : '';
    return `<tr${hl ? ' class="cp-row-malibu"' : ''}><th scope="row"><a href="${attr(href)}"${ext}>${escapeHtml(provider)}</a></th><td>${escapeHtml(price)}</td><td>${escapeHtml(model)}</td><td>${escapeHtml(limits)}</td><td>${escapeHtml(exp)}</td><td>${escapeHtml(privacy)}</td></tr>`;
  }).join('\n        ');

  const vsLinks = [
    ...COMPARISON_PAGES.map((p) => ({ href: `/vs/${p.slug}/`, title: `Malibu vs. ${p.competitor}` })),
    { href: '/vs/baudwell/', title: 'Malibu vs. Baudwell' },
    { href: '/vs/openscale/', title: 'Malibu vs. OpenScale' },
    { href: '/vs/', title: 'All provider comparisons' },
  ];

  const mainInner = `
  ${renderHero({
    breadcrumb: '<a href="/">Malibu</a><span aria-hidden="true">/</span><a href="/vs/">Compare</a><span aria-hidden="true">/</span><span>DeepSeek Coding Plan</span>',
    h1: title,
    pills: [CLUSTER_VERIFIED_LABEL, 'Live catalog rates', 'OpenAI + Anthropic API'],
    lede: `DeepSeek does not sell an official flat-rate coding subscription. This hub compares third-party coding passes, pay-as-you-go routers, Malibu Member Tiers, and the Malibu Unlimited Plan ($${UNLIMITED_PLAN.priceUsd}/mo, ${UNLIMITED_PLAN.maxConcurrentSlots} concurrent streams) so you can price your actual token mix before picking one.`,
    primary: { href: '/unlimited/', label: 'See Unlimited Plan' },
    secondary: { href: '#token-mix', label: 'Open token-mix calculator' },
    note: `Or start free: ${FREE_DAILY_TOKENS.toLocaleString('en-US')} daily tokens on GLM 5.3 Flash Uncensored, no card required. Deposited PAYG credits never expire.`,
  })}
  <section class="seo-body-section">
    <div class="seo-container">
      <section class="ml-section" aria-labelledby="cp-matrix-heading">
        <h2 id="cp-matrix-heading">Coding passes and PAYG routers side by side</h2>
        <p class="ml-section-intro">Competitor pricing and limits: ${escapeHtml(CLUSTER_VERIFIED_LABEL)} against public documentation. Malibu pay-as-you-go prices below come from the live rate card at the last site build.</p>
        <div class="seo-table-wrap ml-variant-wrap">
          <table class="ml-variant-table">
            <caption class="seo-sr-only">DeepSeek coding plans, passes, and pay-as-you-go routers compared (${escapeHtml(CLUSTER_UPDATED)})</caption>
            <thead><tr><th scope="col">Provider / Plan</th><th scope="col">Pricing (${escapeHtml(CLUSTER_UPDATED)})</th><th scope="col">Model Coverage</th><th scope="col">Caps &amp; Concurrency</th><th scope="col">Expiration</th><th scope="col">Privacy &amp; Verification</th></tr></thead>
            <tbody>${matrixRows}</tbody>
          </table>
        </div>
      </section>
      ${renderTokenMixHtml(mixData, {
        heading: 'Price your monthly DeepSeek token mix',
        intro: 'Move the sliders to match your coding-agent cache ratio and output volume. Malibu rates come from the live rate card at build time; the DeepSeek API row uses the published peak, uncached rate.',
      })}
      <section class="seo-section-block ml-section" aria-labelledby="cp-models-heading">
        <h2 id="cp-models-heading">Live DeepSeek model IDs on Malibu</h2>
        <p class="ml-section-intro">Call any route below with the same <code>mp_*</code> key over <code>https://api.malibu.tech/v1</code> (OpenAI-compatible) or <code>https://api.malibu.tech</code> (Anthropic Messages). Verification badges check Ed25519 receipts and KBF weight proofs in your browser.</p>
        ${renderVariantTableHtml(pageSpec, entries)}
      </section>
      ${renderFaqSection(CODING_PLAN_FAQ, 'cp-faq-heading')}
      ${renderRelatedCards('Head-to-head comparisons', vsLinks)}
      ${renderRelatedCards('Use Malibu in your coding tool', HARNESS_LINKS)}
      <section class="seo-cta-box" aria-label="Start on Malibu">
        <div class="seo-cta-copy">
          <h2>Run ${UNLIMITED_PLAN.maxConcurrentSlots} parallel DeepSeek streams for $${UNLIMITED_PLAN.priceUsd}/mo</h2>
          <p>One key for Unlimited, non-expiring PAYG credits, uncensored models, and Intel TDX TEE routes. Verified at <code>/verify/</code>.</p>
        </div>
        <div class="seo-cta-actions">
          <a href="/console/keys/" class="seo-btn-primary">Get API key &rarr;</a>
          <a href="/plans/" class="seo-btn-ghost">Compare Pricing</a>
        </div>
      </section>
      ${renderLandingClusterNavHtml(null, { heading: 'Uncensored model guides' })}
    </div>
  </section>`;

  return applyShell(shellHtml, {
    canonicalUrl,
    pageTitle: `${title} · Malibu`,
    description,
    image: `${SITE}/images/brand/og-unlimited.jpg?v=4`,
    mainInner,
    jsonLd: [
      { '@context': 'https://schema.org', '@type': 'WebPage', name: 'DeepSeek Coding Plan Comparison', description, url: canonicalUrl, dateModified: CLUSTER_UPDATED, isPartOf: { '@type': 'WebSite', name: 'Malibu', url: `${SITE}/` } },
      { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Malibu', item: `${SITE}/` }, { '@type': 'ListItem', position: 2, name: 'Compare', item: `${SITE}/vs/` }, { '@type': 'ListItem', position: 3, name: 'DeepSeek Coding Plan', item: canonicalUrl }] },
      { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: CODING_PLAN_FAQ.map((i) => ({ '@type': 'Question', name: i.q, acceptedAnswer: { '@type': 'Answer', text: i.a } })) },
    ],
  });
}

export function renderComparisonPageHtml({ shellHtml, page, catalog, memberTiers = null, warn = console.warn }) {
  const canonicalUrl = `${SITE}/vs/${page.slug}/`;
  const rateRows = page.modelIds.map((id) => {
    const entry = findCatalogEntry(catalog, id);
    const wantsTee = /-tee$/i.test(id);
    // Strict TEE isolation: never substitute a non-TEE entry for a -tee ID (or vice versa).
    if (!entry || Boolean(entry.tee) !== wantsTee) {
      warn?.(`build-coding-plan: "${id}" is missing or TEE flag mismatched in catalog; left off /vs/${page.slug}/`);
      return '';
    }
    const p = paygPrice(entry?.price);
    if (!p?.prompt || !p?.completion) {
      warn?.(`build-coding-plan: "${id}" lacks live prompt/completion rates; left off /vs/${page.slug}/`);
      return '';
    }
    return `<tr><th scope="row"><a href="${attr(modelPageHref(entry.id))}">${escapeHtml(entry.name || entry.id)}</a></th><td>${escapeHtml(p.prompt)}</td><td>${escapeHtml(p.cached || '—')}</td><td>${escapeHtml(p.completion)}</td><td>${entry.tee ? 'TEE (EHBP required)' : (entry.source === 'apple_silicon' ? 'Apple Silicon pool' : 'Standard route')}</td></tr>`;
  }).filter(Boolean).join('\n            ');
  const sourceHtml = Array.isArray(page.sourceLinks) && page.sourceLinks.length
    ? page.sourceLinks.map((s) => `<a href="${attr(s.href)}" target="_blank" rel="noopener">${escapeHtml(s.label)}</a>`).join(', ')
    : escapeHtml(page.sources);

  const sibLinks = [
    { href: '/deepseek-coding-plan/', title: 'DeepSeek coding plan hub' },
    ...COMPARISON_PAGES.filter((p) => p.slug !== page.slug).map((p) => ({ href: `/vs/${p.slug}/`, title: `Malibu vs. ${p.competitor}` })),
    { href: '/vs/', title: 'All comparisons' },
  ];

  const mainInner = `
  ${renderHero({
    breadcrumb: `<a href="/">Malibu</a><span aria-hidden="true">/</span><a href="/vs/">Compare</a><span aria-hidden="true">/</span><span>${escapeHtml(page.breadcrumb)}</span>`,
    h1: page.title,
    pills: [CLUSTER_VERIFIED_LABEL, 'Live catalog rates', 'Ed25519 verified'],
    lede: page.lede,
    primary: page.ctaPrimary,
    secondary: page.ctaSecondary,
  })}
  <section class="seo-body-section">
    <div class="seo-container">
      <section class="ml-section cp-proof-grid" aria-label="Key differences">
        ${page.proof.map((item) => `<article class="cp-card"><div class="cp-metric">${escapeHtml(item.metric)}</div><p>${escapeHtml(item.desc)}</p></article>`).join('\n        ')}
      </section>
      <section class="seo-section-block ml-section" aria-labelledby="cmp-table-heading">
        <h2 id="cmp-table-heading">Malibu vs. ${escapeHtml(page.competitor)}</h2>
        <p class="ml-section-intro">${escapeHtml(CLUSTER_VERIFIED_LABEL)}. Sources: ${sourceHtml}. Competitor pricing and limits may change without notice.</p>
        <div class="seo-table-wrap ml-variant-wrap">
          <table class="ml-variant-table">
            <caption class="seo-sr-only">Feature comparison of Malibu and ${escapeHtml(page.competitor)} (${CLUSTER_VERIFIED_LABEL})</caption>
            <thead><tr><th scope="col">Feature</th><th scope="col">Malibu (malibu.tech)</th><th scope="col">${escapeHtml(page.competitor)}</th></tr></thead>
            <tbody>${page.rows.map(([k, m, c]) => `<tr><th scope="row">${escapeHtml(k)}</th><td class="cp-col-malibu">${escapeHtml(m)}</td><td>${escapeHtml(c)}</td></tr>`).join('\n            ')}</tbody>
          </table>
        </div>
      </section>
      ${rateRows ? `<section class="seo-section-block ml-section" aria-labelledby="cmp-rates-heading">
        <h2 id="cmp-rates-heading">Live Malibu reference rates</h2>
        <p class="ml-section-intro">Pay-as-you-go USD per 1M tokens from the live rate card at build time. Deposited credits never expire; Member Tiers apply ${TIER_RANGE} for ${MEMBER_TIER_WINDOW_DAYS} days.</p>
        <div class="seo-table-wrap ml-variant-wrap">
          <table class="ml-variant-table">
            <thead><tr><th scope="col">Model</th><th scope="col">Input / 1M</th><th scope="col">Cached / 1M</th><th scope="col">Output / 1M</th><th scope="col">Route</th></tr></thead>
            <tbody>${rateRows}</tbody>
          </table>
        </div>
      </section>` : ''}
      <section class="seo-section-block ml-section" aria-labelledby="cmp-highlights-heading">
        <h2 id="cmp-highlights-heading">Where Malibu pulls ahead</h2>
        <div class="cp-grid-2">
          ${page.highlights.map(([tag, heading, body]) => `<article class="cp-card"><span class="cp-tag">${escapeHtml(tag)}</span><h3>${escapeHtml(heading)}</h3><p>${escapeHtml(body)}</p></article>`).join('\n          ')}
        </div>
      </section>
      <section class="seo-section-block cp-callout" aria-label="${attr(page.fitTitle)}">
        <h2>${escapeHtml(page.fitTitle)}</h2>
        <p>${escapeHtml(page.fitBody)}</p>
      </section>
      ${renderFaqSection(page.faq, 'cmp-faq-heading')}
      ${renderRelatedCards('Related comparisons', sibLinks)}
      ${renderRelatedCards('Use Malibu in your coding tool', HARNESS_LINKS)}
      ${renderLandingClusterNavHtml(null, { heading: 'Uncensored model guides' })}
    </div>
  </section>`;

  return applyShell(shellHtml, {
    canonicalUrl,
    pageTitle: `${page.title} · Malibu`,
    description: page.description,
    image: `${SITE}/images/brand/og-card.jpg?v=4`,
    mainInner,
    jsonLd: [
      { '@context': 'https://schema.org', '@type': 'WebPage', name: page.title, description: page.description, url: canonicalUrl, dateModified: CLUSTER_UPDATED, isPartOf: { '@type': 'WebSite', name: 'Malibu', url: `${SITE}/` } },
      { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Malibu', item: `${SITE}/` }, { '@type': 'ListItem', position: 2, name: 'Compare', item: `${SITE}/vs/` }, { '@type': 'ListItem', position: 3, name: page.title, item: canonicalUrl }] },
      { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: page.faq.map((i) => ({ '@type': 'Question', name: i.q, acceptedAnswer: { '@type': 'Answer', text: i.a } })) },
    ],
  });
}

export function compileCodingPlanPage({ distDir, catalog, shellHtml, memberTiers = null, warn = console.warn }) {
  const routes = [];
  const cpDir = join(distDir, CODING_PLAN_SLUG);
  mkdirSync(cpDir, { recursive: true });
  writeFileSync(join(cpDir, 'index.html'), renderCodingPlanHtml({ shellHtml, catalog, memberTiers, warn }));
  routes.push(`/${CODING_PLAN_SLUG}/`);
  for (const page of COMPARISON_PAGES) {
    const dir = join(distDir, 'vs', page.slug);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'index.html'), renderComparisonPageHtml({ shellHtml, page, catalog, memberTiers, warn }));
    routes.push(`/vs/${page.slug}/`);
  }
  return routes;
}
