/**
 * Build-time compiler for the model landing pages (/uncensored-deepseek/,
 * /uncensored-glm/, /uncensored-kimi/, /uncensored-qwen/) and the token-mix
 * calculator they share with the /uncensored/ hub.
 *
 * Copy lives in src/model-landing-data.mjs; every price, context window and
 * capability comes from the live catalog passed in by scripts/build-seo.mjs.
 * Output goes to dist/<slug>/index.html only.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  escapeHtml,
  isConsoleRoutable,
  modelPageHref,
  modelPageSlug,
  paygPrice,
} from '../src/models-data.mjs';
import { formatContextWindow } from '../console/catalog-helpers.mjs';
import { FREE_DAILY_TOKENS, MEMBER_TIER_WINDOW_DAYS, MEMBER_TIERS, UNLIMITED_PLAN } from '../src/plans-data.mjs';
import { OFFICIAL_MODEL_BENCHMARKS, parseUsdPrice, resolvePriceComparison } from '../src/pricing-benchmarks.mjs';
import { candidateSlugs } from '../src/model-verify.mjs';
import { MODEL_LANDING_PAGES, MODEL_LANDING_UPDATED, modelLandingHref } from '../src/model-landing-data.mjs';
import { PERSONA_LINKS } from '../src/persona-pages-data.mjs';
import {
  TOKEN_MIX_DEFAULTS,
  TOKEN_MIX_RANGES,
  computeTokenMix,
  formatMixUsd,
  mixRowKey,
} from '../src/token-mix.mjs';

const SITE = 'https://malibu.tech';

const jsonForScript = (obj) =>
  JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

const attr = (value) => escapeHtml(String(value ?? ''));

/** Catalog entry for a model id (matched by page slug, so vendor prefixes and aliases resolve). */
export function findCatalogEntry(catalog, id) {
  const slug = modelPageSlug(id);
  return (Array.isArray(catalog) ? catalog : []).find((m) => m && modelPageSlug(m.id) === slug) || null;
}

/** Pay-as-you-go per-1M rates { in, cached, out } from a catalog entry, or null. */
export function entryPaygRates(entry) {
  const price = paygPrice(entry?.price);
  const rates = {
    in: parseUsdPrice(price?.prompt),
    cached: parseUsdPrice(price?.cached),
    out: parseUsdPrice(price?.completion),
  };
  if (!(rates.in > 0) || !(rates.out > 0)) return null;
  if (!(rates.cached >= 0)) rates.cached = null;
  return rates;
}

/** Live Member Tier list, falling back to the built-in tiers when the plans feed is down. */
export function resolveLandingTiers(memberTiers) {
  const list = Array.isArray(memberTiers) && memberTiers.length ? memberTiers : MEMBER_TIERS;
  return list
    .filter((t) => t && Number(t.discountBps) > 0)
    .map((t) => ({
      id: t.id,
      name: t.name,
      priceUsd: t.priceUsd,
      discountBps: t.discountBps,
      discountLabel: t.discountLabel,
    }));
}

function benchmarkRows(entry, rates, refs = []) {
  const rows = [];
  const cmp = resolvePriceComparison(entry.id, paygPrice(entry.price));
  const benchIn = parseUsdPrice(cmp.officialPrompt);
  const benchOut = parseUsdPrice(cmp.officialCompletion);
  if (benchIn > 0 && benchOut > 0 && cmp.benchmarkLabel) {
    rows.push({
      label: cmp.benchmarkLabel,
      in: benchIn,
      out: benchOut,
      cached: null,
      note: 'no published cache price, so cached input is priced at the input rate',
    });
  }
  for (const ref of refs) {
    const bench = OFFICIAL_MODEL_BENCHMARKS[ref.id];
    if (!bench || !(bench.in > 0) || !(bench.out > 0)) continue;
    rows.push({
      label: bench.basis || bench.label,
      in: bench.in,
      out: bench.out,
      cached: Number.isFinite(bench.cached) ? bench.cached : null,
      note: ref.note || '',
    });
  }
  return rows;
}

/**
 * Calculator data for a list of model ids. Models missing from the catalog or
 * without a full live price are left out.
 */
export function buildTokenMixData({ catalog, modelIds, referenceBenchmarks = [], memberTiers = null } = {}) {
  const models = [];
  for (const id of modelIds || []) {
    const entry = findCatalogEntry(catalog, id);
    const rates = entry ? entryPaygRates(entry) : null;
    if (!rates) continue;
    models.push({
      id: entry.id,
      name: entry.name || entry.id,
      payg: rates,
      covered: Boolean(entry.price?.memberDiscountBps),
      benchmarks: benchmarkRows(entry, rates, referenceBenchmarks),
    });
  }
  return {
    models,
    tiers: resolveLandingTiers(memberTiers),
    tierWindowDays: MEMBER_TIER_WINDOW_DAYS,
    unlimited: {
      priceUsd: UNLIMITED_PLAN.priceUsd,
      days: UNLIMITED_PLAN.durationDays,
      modelName: UNLIMITED_PLAN.modelName,
    },
  };
}

function renderTokenMixRowsHtml(result) {
  return result.rows.map((row) => {
    const pill = row.kind === 'bench' && row.savingPct > 0
      ? ` <span class="ml-mix-save">Malibu is ${row.savingPct}% less</span>`
      : '';
    return `<tr class="ml-mix-row ml-mix-row--${attr(row.kind)}" data-mix-key="${attr(mixRowKey(row))}">
          <th scope="row">${escapeHtml(row.label)}${row.note ? `<span class="ml-mix-note">${escapeHtml(row.note)}</span>` : ''}</th>
          <td class="ml-mix-cost">${escapeHtml(formatMixUsd(row.cost))}${pill}</td>
        </tr>`;
  }).join('\n        ');
}

function rangeField(key, label, value) {
  const r = TOKEN_MIX_RANGES[key];
  const id = `ml-mix-${key}`;
  return `<div class="ml-mix-field">
        <label for="${id}">${escapeHtml(label)}</label>
        <input id="${id}" type="range" min="${r.min}" max="${r.max}" step="${r.step}" value="${value}" data-mix-input="${key}" />
        <output for="${id}" data-mix-output="${key}">${value}M</output>
      </div>`;
}

/**
 * Token-mix calculator: three sliders (uncached input, cached input, output in
 * millions of tokens per 30 days) and a cost table. The table is rendered here
 * with the default mix so it reads the same with scripts off.
 */
export function renderTokenMixHtml(data, { heading = 'What a month costs', intro = '' } = {}) {
  if (!data?.models?.length) return '';
  const first = data.models[0];
  const result = computeTokenMix(data, first.id, TOKEN_MIX_DEFAULTS);
  const select = data.models.length > 1
    ? `<div class="ml-mix-field ml-mix-field--model">
        <label for="ml-mix-model">Model</label>
        <select id="ml-mix-model" data-mix-model>${data.models.map((m, i) => `<option value="${attr(m.id)}"${i === 0 ? ' selected' : ''}>${escapeHtml(m.name)}</option>`).join('')}</select>
      </div>`
    : `<p class="ml-mix-single">Model: <strong>${escapeHtml(first.name)}</strong></p>`;
  return `<section class="seo-section-block ml-mix" id="token-mix" data-token-mix aria-labelledby="ml-mix-heading">
  <h2 id="ml-mix-heading">${escapeHtml(heading)}</h2>
  <p class="ml-mix-intro">${escapeHtml(intro || 'Set your monthly token mix. Prices come from the live rate card at the last site build.')}</p>
  <div class="ml-mix-grid">
    <div class="ml-mix-controls">
      ${select}
      ${rangeField('input', 'Uncached input, M tokens', TOKEN_MIX_DEFAULTS.input)}
      ${rangeField('cached', 'Cached input, M tokens', TOKEN_MIX_DEFAULTS.cached)}
      ${rangeField('output', 'Output, M tokens', TOKEN_MIX_DEFAULTS.output)}
    </div>
    <div class="ml-mix-results">
      <table class="ml-mix-table" aria-live="polite">
        <caption class="seo-sr-only">Cost for 30 days at the selected token mix</caption>
        <tbody data-mix-rows>
        ${renderTokenMixRowsHtml(result)}
        </tbody>
      </table>
      <p class="ml-mix-foot">Member Tiers: your deposits in the last ${data.tierWindowDays} days set the tier; every deposited dollar stays spendable as credits that never expire. <a href="/plans/">Compare Pricing</a> &middot; <a href="/unlimited/">Unlimited Plan details</a></p>
    </div>
  </div>
  <script type="application/json" data-token-mix-data>${jsonForScript(data)}</script>
</section>`;
}

function routeLabel(entry) {
  if (entry.tee) return 'TEE enclave';
  if (entry.source === 'apple_silicon') return 'Apple Silicon pool';
  if (/-fast$/i.test(entry.id)) return 'Fast route';
  return 'Standard route';
}

function capabilityList(entry) {
  const caps = entry.liveCaps || {};
  const out = [];
  if (caps.tools ?? entry.capabilities?.includes?.('tools')) out.push('Tool calls');
  if (caps.vision ?? entry.vision) out.push('Vision');
  if (caps.reasoning) {
    const efforts = Array.isArray(caps.supportedReasoningEfforts) ? caps.supportedReasoningEfforts.filter((e) => e !== 'none') : [];
    out.push(efforts.length ? `Reasoning (${efforts.join(', ')})` : 'Reasoning');
  }
  if (caps.responseFormat) out.push('JSON mode');
  return out;
}

function priceCell(value) {
  return value ? escapeHtml(value) : '<span class="ml-muted">—</span>';
}

/** Variant table: model id, route, context, capabilities, live per-1M prices and verification link. */
export function renderVariantTableHtml(page, entries) {
  if (!entries.length) {
    return '<p>These models were not in the live catalog at the last site build. See <a href="/models/">malibu.tech/models</a> for current status.</p>';
  }
  const rows = entries.map((entry) => {
    const price = paygPrice(entry.price) || {};
    const ctx = formatContextWindow(entry.liveCaps?.contextLength || entry.maxContextTokens);
    const caps = capabilityList(entry);
    const verifySlug = candidateSlugs(entry.id)[0] || modelPageSlug(entry.id);
    const badges = [
      entry.price?.memberDiscountBps ? '<span class="ml-badge ml-badge--member">Member Tiers</span>' : '',
      isConsoleRoutable(entry) ? `<span class="ml-badge ml-badge--free">Free ${FREE_DAILY_TOKENS / 1_000_000}M/day</span>` : '',
      entry.tee ? '<span class="ml-badge ml-badge--tee">EHBP required</span>' : '',
      entry.status !== 'live' ? '<span class="ml-badge ml-badge--off">Offline at last build</span>' : '',
    ].filter(Boolean).join(' ');
    const note = page.variantNotes?.[entry.id] || '';
    return `<tr>
          <td class="ml-variant-model">
            <a href="${attr(modelPageHref(entry.id))}" class="ml-variant-name">${escapeHtml(entry.name || entry.id)}</a>
            <code>${escapeHtml(entry.id)}</code>
            ${note ? `<span class="ml-variant-note">${escapeHtml(note)}</span>` : ''}
            ${badges ? `<span class="ml-badges">${badges}</span>` : ''}
          </td>
          <td>${escapeHtml(routeLabel(entry))}</td>
          <td class="ml-num">${escapeHtml(ctx && ctx !== '-' ? ctx : '—')}</td>
          <td>${caps.length ? escapeHtml(caps.join(' · ')) : '<span class="ml-muted">—</span>'}</td>
          <td class="ml-num">${priceCell(price.prompt)}</td>
          <td class="ml-num">${priceCell(price.cached)}</td>
          <td class="ml-num">${priceCell(price.completion)}</td>
          <td><a class="ml-verify" href="/verify/#${attr(encodeURIComponent(verifySlug))}" data-ml-verify="${attr(entry.id)}"><span data-ml-verify-label>Signed receipts</span> &rarr;</a></td>
        </tr>`;
  }).join('\n        ');
  return `<div class="seo-table-wrap ml-variant-wrap">
    <table class="ml-variant-table">
      <caption class="seo-sr-only">${escapeHtml(page.family)} uncensored model variants with pay-as-you-go prices per 1M tokens</caption>
      <thead>
        <tr>
          <th scope="col">Model ID</th>
          <th scope="col">Route</th>
          <th scope="col" class="ml-num">Context</th>
          <th scope="col">Capabilities</th>
          <th scope="col" class="ml-num">Input / 1M</th>
          <th scope="col" class="ml-num">Cached / 1M</th>
          <th scope="col" class="ml-num">Output / 1M</th>
          <th scope="col">Verification</th>
        </tr>
      </thead>
      <tbody>
        ${rows}
      </tbody>
    </table>
  </div>`;
}

/** Copy-paste snippets for the page's primary model (uses the hub's tab markup and script). */
export function landingSnippetTabs(modelId, { tee = null } = {}) {
  const tabs = [
    {
      id: 'python',
      label: 'Python',
      code: `from openai import OpenAI

client = OpenAI(
    base_url="https://api.malibu.tech/v1",
    api_key="mp_your_key_here",
)

resp = client.chat.completions.create(
    model="${modelId}",
    messages=[{"role": "user", "content": "Review this auth middleware for edge cases."}],
)
print(resp.choices[0].message.content)`,
    },
    {
      id: 'node',
      label: 'Node.js',
      code: `import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "https://api.malibu.tech/v1",
  apiKey: process.env.MALIBU_API_KEY,
});

const resp = await client.chat.completions.create({
  model: "${modelId}",
  messages: [{ role: "user", content: "Review this auth middleware for edge cases." }],
});
console.log(resp.choices[0].message.content);`,
    },
    {
      id: 'curl',
      label: 'curl',
      code: `curl https://api.malibu.tech/v1/chat/completions \\
  -H "Authorization: Bearer $MALIBU_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "${modelId}",
    "messages": [{"role": "user", "content": "Review this auth middleware for edge cases."}]
  }'`,
    },
  ];
  if (tee) {
    tabs.push({
      id: 'tee',
      label: 'TEE via proxy',
      code: `# -tee models need client-sealed RFC 9458 EHBP; plain HTTPS returns 400 ehbp_required.
# The local proxy verifies the Intel TDX quote, then seals each request.
export MALIBU_API_KEY="mp_your_key_here"
npx @malibu-ai/sdk proxy

# In another terminal:
curl http://127.0.0.1:8473/v1/chat/completions \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "${tee}",
    "messages": [{"role": "user", "content": "Summarize this incident report."}]
  }'`,
    });
  }
  return tabs;
}

function renderSnippetsHtml(tabs) {
  const buttons = tabs.map((t, i) => `<button type="button" role="tab" class="uhub-tab-btn" id="uhub-tab-${attr(t.id)}" aria-controls="uhub-panel-${attr(t.id)}" aria-selected="${i === 0 ? 'true' : 'false'}" tabindex="${i === 0 ? '0' : '-1'}" data-uhub-tab="${attr(t.id)}">${escapeHtml(t.label)}</button>`).join('');
  const panels = tabs.map((t, i) => `<div role="tabpanel" class="uhub-tab-panel" id="uhub-panel-${attr(t.id)}" aria-labelledby="uhub-tab-${attr(t.id)}" data-uhub-panel="${attr(t.id)}"${i === 0 ? '' : ' hidden'}>
      <pre class="uhub-code"><code>${escapeHtml(t.code)}</code></pre>
    </div>`).join('\n    ');
  return `<div class="uhub-quickstart" data-uhub-tabs>
    <div class="uhub-quickstart-head">
      <div class="uhub-tablist" role="tablist" aria-label="API quickstart">${buttons}</div>
      <button type="button" class="uhub-copy-btn" data-uhub-copy>Copy</button>
    </div>
    ${panels}
  </div>`;
}

function renderFaqHtml(faq) {
  if (!faq?.length) return '';
  return `<section class="seo-section-block seo-faq" aria-labelledby="ml-faq-heading">
  <h2 id="ml-faq-heading">Frequently asked questions</h2>
  <div class="seo-faq-list">${faq.map((item) => `
    <article class="seo-faq-item">
      <h3 class="seo-faq-q">${escapeHtml(item.q)}</h3>
      <p class="seo-faq-a">${escapeHtml(item.a)}</p>
    </article>`).join('')}
  </div>
</section>`;
}

/** Links to every landing page except `currentSlug`, plus persona pages (optional) and cluster hubs. */
export function renderLandingClusterNavHtml(currentSlug = null, { heading = 'Uncensored model guides', showPersonas = true } = {}) {
  const links = MODEL_LANDING_PAGES
    .filter((p) => p.slug !== currentSlug)
    .map((p) => `<a class="uhub-guide-pill" href="${attr(modelLandingHref(p.slug))}">${escapeHtml(p.breadcrumb)}</a>`);
  const personaLinks = showPersonas
    ? PERSONA_LINKS
      .filter((p) => p.slug !== currentSlug)
      .map((p) => `<a class="uhub-guide-pill" href="${attr(p.href)}">${escapeHtml(p.title)}</a>`)
    : [];
  const personaRow = personaLinks.length
    ? `\n    <span class="uhub-guides-label">Guides by use case</span>\n    <div class="uhub-guides-row">\n      ${personaLinks.join('\n      ')}\n    </div>`
    : '';
  return `<nav class="ml-cluster" aria-label="${attr(heading)}">
    <span class="uhub-guides-label">${escapeHtml(heading)}</span>
    <div class="uhub-guides-row">
      ${links.join('\n      ')}
      <a class="uhub-guide-pill" href="/uncensored/">All uncensored models</a>
      <a class="uhub-guide-pill" href="/models/">Model catalog</a>
      <a class="uhub-guide-pill" href="/plans/">Pricing</a>
      <a class="uhub-guide-pill" href="/verify/">Verify</a>
    </div>${personaRow}
  </nav>`;
}

function buildJsonLd({ page, entries, canonicalUrl }) {
  const breadcrumbs = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Malibu', item: `${SITE}/` },
      { '@type': 'ListItem', position: 2, name: 'Uncensored AI', item: `${SITE}/uncensored/` },
      { '@type': 'ListItem', position: 3, name: page.breadcrumb, item: canonicalUrl },
    ],
  };
  const app = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: page.title,
    description: page.description,
    url: canonicalUrl,
    applicationCategory: 'DeveloperApplication',
    operatingSystem: 'Any',
    dateModified: MODEL_LANDING_UPDATED,
    publisher: { '@type': 'Organization', name: 'Malibu', url: `${SITE}/` },
  };
  const offers = entries
    .map((entry) => ({ entry, rates: entryPaygRates(entry) }))
    .filter((x) => x.rates)
    .map(({ entry, rates }) => ({
      '@type': 'Offer',
      name: `${entry.name || entry.id} input tokens`,
      price: String(rates.in),
      priceCurrency: 'USD',
      description: `Pay-as-you-go price per 1M input tokens for ${entry.id}`,
      url: `${SITE}${modelPageHref(entry.id)}`,
    }));
  if (offers.length) app.offers = offers;
  const faq = page.faq?.length ? {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: page.faq.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: { '@type': 'Answer', text: item.a },
    })),
  } : null;
  return [app, breadcrumbs, faq]
    .filter(Boolean)
    .map((obj) => `<script type="application/ld+json">${jsonForScript(obj)}</script>`)
    .join('\n  ');
}

/** Catalog entries for a page, in page order; logs the ids the catalog lacks. */
export function landingEntries(page, catalog, { warn = console.warn } = {}) {
  const seen = new Set();
  const entries = [];
  for (const id of page.models) {
    const entry = findCatalogEntry(catalog, id);
    if (!entry) {
      warn?.(`build-model-landing: "${id}" is not in the live catalog; left off /${page.slug}/`);
      continue;
    }
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    entries.push(entry);
  }
  return entries;
}

export function renderModelLandingHtml({ shellHtml, page, catalog, memberTiers = null, warn }) {
  const canonicalUrl = `${SITE}${modelLandingHref(page.slug)}`;
  const pageTitle = `${page.title} · Malibu`;
  const entries = landingEntries(page, catalog, { warn });
  const primary = entries.find((e) => e.id === page.primaryModel) || entries.find((e) => !e.tee) || entries[0] || null;
  const teeEntry = page.showTeeSnippet ? entries.find((e) => e.tee) : null;
  const mixData = buildTokenMixData({
    catalog,
    modelIds: entries.map((e) => e.id),
    referenceBenchmarks: page.referenceBenchmarks,
    memberTiers,
  });
  const primaryId = primary?.id || page.primaryModel;
  const freeEntry = entries.find((e) => isConsoleRoutable(e));

  const breadcrumbHtml = `<a href="/">Malibu</a><span aria-hidden="true">/</span><a href="/uncensored/">Uncensored AI</a><span aria-hidden="true">/</span><span>${escapeHtml(page.breadcrumb)}</span>`;
  const mainInner = `
  <section class="seo-hero">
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
      <div class="seo-hero-inner" data-model-landing="${attr(page.slug)}">
        <div class="seo-breadcrumb">${breadcrumbHtml}</div>
        <h1 class="seo-hero-h1">${escapeHtml(page.title)}</h1>
        <div class="seo-meta-row">
          <span class="seo-meta-pill">Prices from the live rate card</span>
          <span class="seo-meta-pill">OpenAI + Anthropic API</span>
          <span class="seo-meta-pill">Updated ${escapeHtml(MODEL_LANDING_UPDATED)}</span>
        </div>
        <p class="ml-lede">${escapeHtml(page.lede)}</p>
        <div class="seo-hero-actions">
          <a href="/console/keys/" class="seo-btn-primary">Get an API key &rarr;</a>
          <a href="/console/?model=${attr(encodeURIComponent(primaryId))}" class="seo-btn-ghost">Try ${escapeHtml(primary?.name || page.family)} in Console</a>
        </div>
        <p class="ml-hero-note">${freeEntry
          ? `${escapeHtml(freeEntry.name)} draws on ${FREE_DAILY_TOKENS.toLocaleString('en-US')} free tokens per UTC day. Sign in with Google, GitHub or email, no card.`
          : 'Sign in with Google, GitHub or email. Pay by card, Base USDC or Tron USDT; credits never expire.'}</p>
      </div>
    </div>
  </section>

  <section class="seo-body-section">
    <div class="seo-container">
      <section class="ml-section" aria-labelledby="ml-variants-heading">
        <h2 id="ml-variants-heading">${escapeHtml(page.family)} uncensored model IDs</h2>
        <p class="ml-section-intro">Prices are pay-as-you-go USD per 1M tokens from the live rate card at the last site build. The verification link opens each route's signed receipts; the label checks the signature in your browser.</p>
        ${renderVariantTableHtml(page, entries)}
      </section>

      ${renderTokenMixHtml(mixData)}

      <section class="seo-section-block ml-snippets" aria-labelledby="ml-snippets-heading">
        <h2 id="ml-snippets-heading">Call it from your code</h2>
        <p class="ml-section-intro">OpenAI-compatible at <code>https://api.malibu.tech/v1</code>. Anthropic clients such as Claude Code use <code>ANTHROPIC_BASE_URL=https://api.malibu.tech</code> with the same <code>mp_</code> key.</p>
        ${renderSnippetsHtml(landingSnippetTabs(primaryId, { tee: teeEntry?.id || null }))}
      </section>

      ${renderFaqHtml(page.faq)}

      <section class="seo-section-block seo-related" aria-label="Related guides">
        <h2>Related guides</h2>
        <div class="seo-related-grid">${page.related.map((r) => `
          <a class="seo-related-card" href="${attr(r.href)}"><span class="seo-related-title">${escapeHtml(r.title)}</span></a>`).join('')}
        </div>
      </section>

      <section class="seo-cta-box" aria-label="Get started on Malibu">
        <div class="seo-cta-copy">
          <h2>Start with ${escapeHtml(primary?.name || page.family)}</h2>
          <p>One key for every Malibu model, OpenAI and Anthropic compatible. Credits never expire.</p>
        </div>
        <div class="seo-cta-actions">
          <a href="/console/keys/" class="seo-btn-primary">Get an API key &rarr;</a>
          <a href="/plans/" class="seo-btn-ghost">See Pricing</a>
        </div>
      </section>

      ${renderLandingClusterNavHtml(page.slug)}
    </div>
  </section>`;

  const metaTags = `<link rel="canonical" href="${attr(canonicalUrl)}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="Malibu" />
  <meta property="og:url" content="${attr(canonicalUrl)}" />
  <meta property="og:title" content="${attr(pageTitle)}" />
  <meta property="og:description" content="${attr(page.description)}" />
  <meta property="og:image" content="https://malibu.tech/images/brand/og-card.jpg?v=4" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:locale" content="en_US" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:site" content="@malibuonbase" />
  <meta name="twitter:title" content="${attr(pageTitle)}" />
  <meta name="twitter:description" content="${attr(page.description)}" />
  <meta name="twitter:image" content="https://malibu.tech/images/brand/og-card.jpg?v=4" />
  ${buildJsonLd({ page, entries, canonicalUrl })}`;

  const html = String(shellHtml || '')
    .replace(/\s*<meta\s+name="robots"\s+content="noindex[^"]*"\s*\/?>\s*/i, '\n  ')
    .replace(/\s*<link\s+rel="canonical"[^>]*>\s*/gi, '\n')
    .replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i, `<meta name="description" content="${attr(page.description)}" />`)
    .replace(/<title>[^<]*<\/title>/i, () => `<title>${escapeHtml(pageTitle)}</title>`)
    .replace('<!--seo:meta-->', () => metaTags)
    .replace('<!--seo:content-->', () => mainInner);

  if ((html.match(/<link\s+rel="canonical"/gi) || []).length !== 1) throw new Error(`build-model-landing: expected 1 canonical on /${page.slug}/`);
  if ((html.match(/<h1[\s>]/gi) || []).length !== 1) throw new Error(`build-model-landing: expected 1 <h1> on /${page.slug}/`);
  if (/<meta\s+name="robots"\s+content="[^"]*noindex/i.test(html)) throw new Error(`build-model-landing: /${page.slug}/ still noindex`);
  if (/<!--\s*(seo:|live:)/i.test(html)) throw new Error(`build-model-landing: placeholder left on /${page.slug}/`);
  return html;
}

/** Writes dist/<slug>/index.html for every landing page; returns the routes. */
export function compileModelLandingPages({ distDir, catalog, shellHtml, memberTiers = null, pages = MODEL_LANDING_PAGES, warn }) {
  const routes = [];
  for (const page of pages) {
    const html = renderModelLandingHtml({ shellHtml, page, catalog, memberTiers, warn });
    const dir = join(distDir, page.slug);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'index.html'), html);
    routes.push(modelLandingHref(page.slug));
  }
  return routes;
}
