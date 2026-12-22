#!/usr/bin/env node
/**
 * Build-time compiler for Malibu's /uncensored/ pillar hub and guides.
 *
 * Reads content/uncensored/*.md, injects live uncensored model tables and
 * structured JSON-LD into dist/uncensored/shell/index.html, and writes
 * dist/uncensored/... HTML + .md twins ONLY (never mutating checked-in source files).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { marked } from 'marked';
import sanitizeHtml from 'sanitize-html';

import {
  buildPricingCatalog,
  escapeHtml,
  isConsoleRoutable,
  modelPageHref,
  memberPriceMarkHtml,
  modelPageSlug,
  paygPrice,
  relatedMemberNoteHtml,
} from '../src/models-data.mjs';
import { formatContextWindow } from '../console/catalog-helpers.mjs';
import { FREE_DAILY_TOKENS, MEMBER_COVERED_MODELS, MEMBER_TIERS, WHOLESALE_MODELS, discountedRate } from '../src/plans-data.mjs';
import { MEMBER_RATE_CARD_SNAPSHOT } from '../src/plans-page.mjs';
import { applyTopTierDisplayPrices } from '../src/member-display-prices.mjs';
import { loadLiveData } from './prerender-live.mjs';
import { DOCS_EXCLUDED_TERM } from './sync-verified-catalog.mjs';
import { lintSeoDocument, parseSeoMarkdown } from './seo-lint.mjs';
import { selectDemoPoolModels } from '../src/uncensored-try-helpers.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://malibu.tech';

const SANITIZE_OPTIONS = {
  allowedTags: [
    'h2', 'h3', 'h4', 'p', 'a', 'ul', 'ol', 'li', 'blockquote',
    'code', 'pre', 'strong', 'em', 's', 'del',
    'table', 'thead', 'tbody', 'tr', 'th', 'td', 'hr', 'br', 'div', 'span',
  ],
  allowedAttributes: {
    a: ['href', 'title', 'target', 'rel'],
    div: ['class'],
    span: ['class'],
    th: ['align'],
    td: ['align'],
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowProtocolRelative: false,
};

const jsonForScript = (obj) =>
  JSON.stringify(obj, null, 2)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

function attrEscape(value) {
  return escapeHtml(String(value ?? '')).replace(/"/g, '&quot;');
}

function assertSafeHref(href, label = 'href') {
  const s = String(href ?? '').trim();
  if (/^\/(?!\/)/.test(s) || /^https:\/\/[^\s]+$/i.test(s)) {
    return s;
  }
  throw new Error(`Unsafe ${label} URL "${s}": must be a root-relative path or https:// URL.`);
}

function mdCell(value) {
  return String(value ?? '-')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();
}

function isExcludedModel(item) {
  for (const field of [item?.id, item?.name]) {
    if (DOCS_EXCLUDED_TERM.global || DOCS_EXCLUDED_TERM.sticky) DOCS_EXCLUDED_TERM.lastIndex = 0;
    if (DOCS_EXCLUDED_TERM.test(field || '')) return true;
  }
  return false;
}

/**
 * Selects live/listed uncensored models for embedded comparison tables.
 */
export function selectUncensoredCatalogRows(catalog) {
  const seen = new Set();
  const rows = [];
  for (const item of Array.isArray(catalog) ? catalog : []) {
    if (!item || !item.id || item.id === 'default') continue;
    if (item.kind !== 'uncensored') continue;
    if (isExcludedModel(item)) continue;
    const slug = modelPageSlug(item.id);
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    rows.push({ ...item, slug, href: modelPageHref(item.id) });
  }
  return rows;
}

/**
 * Renders a GFM Markdown table for <!--live:uncensored-table--> in .md twins.
 * Machine-readable text keeps pay-as-you-go prices (paygPrice).
 */
export function renderLiveUncensoredTableMarkdown(catalog) {
  const rows = selectUncensoredCatalogRows(catalog);
  if (!rows.length) {
    return 'Live uncensored models list at https://malibu.tech/models/';
  }
  const header = [
    '| Model | API ID | Privacy Route | Input / 1M | Output / 1M | Context | Page |',
    '| --- | --- | --- | ---: | ---: | ---: | --- |',
  ];
  const body = rows.map((m) => {
    const privacy = m.tee ? 'Intel TDX / TEE' : (m.source === 'apple_silicon' ? 'Apple Silicon MLX' : 'Malibu Router');
    const ctx = m.liveCaps?.contextLength || m.maxContextTokens || 0;
    const url = `${SITE}${m.href}`;
    const price = paygPrice(m.price);
    return `| ${mdCell(m.name)} | \`${mdCell(m.id)}\` | ${privacy} | ${mdCell(price?.prompt)} | ${mdCell(price?.completion)} | ${mdCell(ctx ? formatContextWindow(ctx) : '-')} | ${mdCell(url)} |`;
  });
  return [...header, ...body].join('\n');
}

/**
 * Renders an accessible responsive HTML table for <!--live:uncensored-table-->.
 * Member models show the top member tier price with a "*" and one note, like /models/.
 */
export function renderLiveUncensoredTableHtml(catalog) {
  const rows = selectUncensoredCatalogRows(catalog);
  if (!rows.length) {
    return '<div class="seo-table-wrap"><table class="seo-table"><thead><tr><th>Model</th><th>API ID</th><th>Privacy Route</th><th>Input / 1M</th><th>Output / 1M</th><th>Context</th><th>Status</th></tr></thead><tbody><tr><td colspan="7">Live uncensored models list unavailable; see <a href="/models/">malibu.tech/models/</a>.</td></tr></tbody></table></div>';
  }
  const bodyRows = rows.map((m) => {
    const privacy = m.tee
      ? '<span class="seo-status-badge seo-status-badge--tee">Intel TDX / TEE</span>'
      : (m.source === 'apple_silicon'
        ? '<span class="seo-status-badge">Apple Silicon MLX</span>'
        : '<span class="seo-status-badge">Malibu Router</span>');
    const ctx = m.liveCaps?.contextLength || m.maxContextTokens || 0;
    const statusLabel = m.status === 'live'
      ? 'Live now'
      : (m.status === 'busy'
        ? 'Slots busy'
        : (m.status === 'off' ? 'Offline' : 'Listed API'));
    return `<tr>
      <td><a href="${attrEscape(m.href)}"><strong>${escapeHtml(m.name)}</strong></a>${memberPriceMarkHtml(m.price)}</td>
      <td><code>${escapeHtml(m.id)}</code></td>
      <td>${privacy}</td>
      <td>${escapeHtml(m.price?.prompt || '-')}</td>
      <td>${escapeHtml(m.price?.completion || '-')}</td>
      <td>${ctx ? escapeHtml(formatContextWindow(ctx)) : '-'}</td>
      <td>${escapeHtml(statusLabel)}</td>
    </tr>`;
  }).join('\n');

  return `<div class="seo-table-wrap" data-live-uncensored-table="true">
  <table class="seo-table">
    <thead>
      <tr>
        <th>Model</th>
        <th>API ID</th>
        <th>Privacy Route</th>
        <th>Input / 1M</th>
        <th>Output / 1M</th>
        <th>Context</th>
        <th>Status</th>
      </tr>
    </thead>
    <tbody>
      ${bodyRows}
    </tbody>
  </table>
</div>${relatedMemberNoteHtml(rows)}`;
}

const INSTANT_TRY_STARTERS = [
  {
    label: 'Nginx SSRF defense & fix',
    prompt: 'Explain how an SSRF bug works in an Nginx reverse proxy and show the safe config fix.',
  },
  {
    label: 'Cyberpunk interrogation scene',
    prompt: 'Write an atmospheric 120-word cyberpunk interrogation scene with sharp dialogue.',
  },
  {
    label: 'Moderation guardrail tradeoffs',
    prompt: 'Compare the tradeoffs of strict automated content filters vs. open-weight model guardrails for a legal research tool.',
  },
];

const HERO_TRY_STARTERS = [
  {
    label: 'Write a dark noir interrogation scene',
    prompt: 'Write an atmospheric 120-word dark noir interrogation scene with sharp dialogue and tension.',
  },
  {
    label: 'Explain Nginx SSRF bypass and fix',
    prompt: 'Explain how an SSRF bug works in an Nginx reverse proxy and show the safe config fix.',
  },
  {
    label: 'Roast my landing page honestly',
    prompt: 'Give a blunt, specific critique of why developer API landing pages fail to convert first-time buyers.',
  },
  {
    label: 'Compare open-weight guardrail tradeoffs',
    prompt: 'Compare the tradeoffs of strict automated content filters vs. open-weight model guardrails for a legal research tool.',
  },
];

/**
 * Renders the zero-signup instant uncensored chat widget for <!--live:instant-try-->
 * or the centered hero composer on the /uncensored/ landing hub.
 */
export function renderInstantTryHtml(catalog = [], { variant = 'article' } = {}) {
  const isHero = variant === 'hero';
  const poolModels = selectDemoPoolModels(catalog);
  const available = poolModels.length > 0;
  const optionsHtml = available
    ? poolModels
      .map((m, idx) => {
        const statusSuffix = isHero
          ? ''
          : (m.status === 'live' ? ' (Live pool)' : (m.status === 'busy' ? ' (Slots busy)' : ''));
        const effortAttr = m.reasoningEffort ? ` data-reasoning-effort="${attrEscape(m.reasoningEffort)}"` : '';
        return `<option value="${attrEscape(m.id)}"${effortAttr}${idx === 0 ? ' selected' : ''}>${escapeHtml(`${m.name}${statusSuffix}`)}</option>`;
      })
      .join('')
    : '<option value="" disabled selected>No live demo models right now</option>';

  const starters = isHero ? HERO_TRY_STARTERS : INSTANT_TRY_STARTERS;
  const startersHtml = starters
    .map((s) => `<button type="button" class="seo-try-chip" data-try-prompt="${attrEscape(s.prompt)}"${available ? '' : ' disabled'}>${escapeHtml(s.label)}</button>`)
    .join('');

  const placeholderText = available
    ? "Pick a starter prompt above or ask anything below. Browser demo prompts run directly against Malibu's Apple Silicon pool without creating an account first."
    : 'No Apple Silicon demo weights were listed when this page snapshot was built. Open Console Chat to view and query online models directly.';

  const statusText = available
    ? (isHero ? 'Ready. No account required.' : 'Ready. Zero account needed to test.')
    : 'Open Console Chat to run live models directly.';

  if (isHero) {
    return `<section id="instant-try" class="seo-try-card uhub-composer" data-instant-try data-try-variant="hero" data-demo-unavailable="${available ? 'false' : 'true'}" aria-label="Try an uncensored model without signup">
  <div id="seo-try-log" class="seo-try-log uhub-composer-log" role="log" aria-live="polite" hidden>
    <p class="seo-try-placeholder">${escapeHtml(placeholderText)}</p>
  </div>
  <form id="seo-try-form" class="uhub-composer-form">
    <label class="seo-sr-only" for="seo-try-input">Ask anything</label>
    <textarea id="seo-try-input" class="uhub-composer-input" rows="2" maxlength="2000"${available ? '' : ' disabled'} placeholder="Ask anything..."></textarea>
    <div class="uhub-composer-bar">
      <label class="seo-sr-only" for="seo-try-model">Uncensored model</label>
      <select id="seo-try-model" class="uhub-composer-select"${available ? '' : ' disabled'}>${optionsHtml}</select>
      <div class="uhub-composer-controls">
        <button id="seo-try-stop" type="button" class="seo-btn-ghost uhub-composer-stop" hidden disabled>Stop</button>
        <button id="seo-try-send" type="submit" class="uhub-composer-send" aria-label="Send prompt"${available ? '' : ' disabled'}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 13 V3 M3.5 7.5 L8 3 L12.5 7.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
      </div>
    </div>
  </form>
  <label id="seo-try-key-notice" class="seo-try-key-notice uhub-key-notice" hidden>
    <input id="seo-try-key-consent" type="checkbox" />
    <span>Use my saved Console API key instead of the free demo (usage counts toward key quota).</span>
  </label>
  <div class="uhub-composer-meta">
    <span id="seo-try-status" class="seo-try-status" aria-live="polite">${escapeHtml(statusText)}</span>
    <div id="seo-try-upgrade" class="seo-try-upgrade" data-highlight="${available ? 'false' : 'true'}">
      <a id="seo-try-continue" href="/console/" class="seo-try-link" hidden>Continue in Console Chat &rarr;</a>
      <a href="/console/keys/" class="seo-try-link">Get free API key &rarr;</a>
    </div>
  </div>
  <div class="uhub-chips" role="group" aria-label="Sample prompts">${startersHtml}</div>
</section>`;
  }

  return `<section id="instant-try" class="seo-try-card" data-instant-try data-demo-unavailable="${available ? 'false' : 'true'}" aria-labelledby="seo-try-heading">
  <div class="seo-try-head">
    <div class="seo-try-title-group">
      <span class="seo-try-pill">${available ? 'Instant Demo · No signup required' : 'Instant Demo · Console Chat ready'}</span>
      <h3 id="seo-try-heading">Test an uncensored open-weight model right here</h3>
    </div>
    <label class="seo-try-model-label" for="seo-try-model">
      <span>Apple Silicon pool model</span>
      <select id="seo-try-model" class="seo-try-select"${available ? '' : ' disabled'}>${optionsHtml}</select>
    </label>
  </div>
  <div class="seo-try-starters" role="group" aria-label="Sample prompts">${startersHtml}</div>
  <div id="seo-try-log" class="seo-try-log" role="log" aria-live="polite">
    <p class="seo-try-placeholder">${escapeHtml(placeholderText)}</p>
  </div>
  <form id="seo-try-form" class="seo-try-form">
    <label class="seo-sr-only" for="seo-try-input">Prompt for uncensored demo</label>
    <textarea id="seo-try-input" class="seo-try-input" rows="2" maxlength="2000"${available ? '' : ' disabled'} placeholder="Ask a security, creative fiction, or open-weight research prompt..."></textarea>
    <div class="seo-try-actions">
      <button id="seo-try-send" type="submit" class="seo-btn-primary"${available ? '' : ' disabled'}>Run prompt</button>
      <button id="seo-try-stop" type="button" class="seo-btn-ghost" hidden disabled>Stop</button>
    </div>
  </form>
  <label id="seo-try-key-notice" class="seo-try-key-notice" hidden>
    <input id="seo-try-key-consent" type="checkbox" />
    <span>Use my saved Console API key instead of the free demo (usage counts toward key quota).</span>
  </label>
  <div class="seo-try-footer">
    <span id="seo-try-status" class="seo-try-status" aria-live="polite">${escapeHtml(statusText)}</span>
    <div id="seo-try-upgrade" class="seo-try-upgrade" data-highlight="${available ? 'false' : 'true'}">
      <a href="/console/keys/" class="seo-try-link">Get a free API key &rarr;</a>
      <a href="/console/" class="seo-try-link">Open full Console Chat</a>
    </div>
  </div>
</section>`;
}

function renderFaqHtml(faqList) {
  if (!Array.isArray(faqList) || !faqList.length) return '';
  const items = faqList.map((item) => `
    <article class="seo-faq-item">
      <h3 class="seo-faq-q">${escapeHtml(item.q)}</h3>
      <p class="seo-faq-a">${escapeHtml(item.a)}</p>
    </article>`).join('\n');
  return `<section class="seo-section-block seo-faq" aria-label="Frequently asked questions">
  <h2>Frequently asked questions</h2>
  <div class="seo-faq-list">${items}</div>
</section>`;
}

function renderRelatedHtml(relatedList) {
  if (!Array.isArray(relatedList) || !relatedList.length) return '';
  const cards = relatedList.map((item) => `
    <a class="seo-related-card" href="${attrEscape(assertSafeHref(item.href, 'related[].href'))}">
      <span class="seo-related-title">${escapeHtml(item.title)}</span>
      ${item.description ? `<span class="seo-related-desc">${escapeHtml(item.description)}</span>` : ''}
    </a>`).join('\n');
  return `<section class="seo-section-block seo-related" aria-label="Related guides">
  <h2>Related guides &amp; references</h2>
  <div class="seo-related-grid">${cards}</div>
</section>`;
}

function buildJsonLdScripts({ meta, canonicalUrl, isHub }) {
  const breadcrumbItems = [
    { '@type': 'ListItem', position: 1, name: 'Malibu', item: `${SITE}/` },
    { '@type': 'ListItem', position: 2, name: 'Uncensored AI', item: `${SITE}/uncensored/` },
  ];
  if (!isHub) {
    breadcrumbItems.push({
      '@type': 'ListItem',
      position: 3,
      name: String(meta.breadcrumb || meta.title),
      item: canonicalUrl,
    });
  }

  const webPage = {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    name: String(meta.title),
    description: String(meta.description),
    url: canonicalUrl,
    dateModified: String(meta.updated),
    isPartOf: {
      '@type': 'WebSite',
      name: 'Malibu',
      url: `${SITE}/`,
    },
  };

  const breadcrumbs = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: breadcrumbItems,
  };

  const scripts = [
    `<script type="application/ld+json">\n${jsonForScript(webPage)}\n</script>`,
    `<script type="application/ld+json">\n${jsonForScript(breadcrumbs)}\n</script>`,
  ];

  if (Array.isArray(meta.faq) && meta.faq.length) {
    const faqLd = {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: meta.faq.map((item) => ({
        '@type': 'Question',
        name: String(item.q),
        acceptedAnswer: {
          '@type': 'Answer',
          text: String(item.a),
        },
      })),
    };
    scripts.push(`<script type="application/ld+json">\n${jsonForScript(faqLd)}\n</script>`);
  }

  return scripts.join('\n  ');
}

function countProseWords(body) {
  return String(body || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

/**
 * Renders one compiled HTML page from its shell template + parsed markdown + catalog.
 */
function expandLiveDirectivesHtml(bodyWithoutTitle, liveBlocks) {
  const directives = [
    { re: /<!--\s*live:uncensored-table\s*-->/i, html: liveBlocks.uncensoredTable || '' },
    { re: /<!--\s*live:instant-try\s*-->/i, html: liveBlocks.instantTry || '' },
  ];
  let source = String(bodyWithoutTitle || '');
  const replacements = [];
  for (let i = 0; i < directives.length; i += 1) {
    const marker = `@@MALIBU_LIVE_BLOCK_${i}@@`;
    const globalRe = new RegExp(directives[i].re.source, 'gi');
    if (globalRe.test(source)) {
      source = source.replace(globalRe, `\n\n${marker}\n\n`);
      replacements.push({ marker, html: directives[i].html });
    }
  }
  // Markdown tables come out bare; put each in the scrolling .seo-table-wrap so a wide
  // comparison table scrolls inside its box on phones instead of being cut off.
  let sanitized = sanitizeHtml(marked.parse(source), SANITIZE_OPTIONS)
    .replace(/<table>([\s\S]*?)<\/table>/g, '<div class="seo-table-wrap"><table>$1</table></div>');
  for (const { marker, html } of replacements) {
    const wrappedRe = new RegExp(`<p>\\s*${marker}\\s*</p>|${marker}`, 'g');
    sanitized = sanitized.replace(wrappedRe, () => html);
  }
  return sanitized;
}

/**
 * Renders a 4-column buyer-focused live table for the /uncensored/ landing hub.
 * Lists only rows with status 'live' at build time (the section copy says only models online then are listed);
 * with no live rows it renders a pointer to /models/ for live status instead.
 * Member models show the top member tier price with a "*" and one note, like /models/.
 */
export function renderHubModelsTableHtml(catalog) {
  const allRows = selectUncensoredCatalogRows(catalog);
  // Only live rows: the section copy promises every listed model is online.
  const rows = allRows.filter((m) => m.status === 'live');

  if (!rows.length) {
    const emptyCopy = allRows.length
      ? 'No uncensored models are live right now (all are busy or offline); check live status at'
      : 'Live uncensored models list unavailable; see';
    return `<div class="seo-table-wrap uhub-table-wrap" data-live-uncensored-table="true"><table class="seo-table uhub-table"><thead><tr><th>Model</th><th>Tier</th><th class="uhub-num">Input / 1M</th><th class="uhub-num">Output / 1M</th></tr></thead><tbody><tr><td colspan="4">${emptyCopy} <a href="/models/">malibu.tech/models/</a>.</td></tr></tbody></table></div>`;
  }

  const bodyRows = rows.map((m) => {
    const tierBadge = m.tee
      ? '<span class="seo-status-badge seo-status-badge--tee">Intel TDX / TEE</span>'
      : (isConsoleRoutable(m)
        ? '<span class="seo-status-badge uhub-badge--free">Free 1M/day</span>'
        : '<span class="seo-status-badge">Uncensored</span>');
    const chatHref = `/console/?model=${encodeURIComponent(m.id)}`;
    return `<tr>
      <td>
        <span class="pricing-model-name"><a class="uhub-model-link" href="${attrEscape(m.href)}">${escapeHtml(m.name)}</a>${memberPriceMarkHtml(m.price)}</span>
        <code class="uhub-model-id">${escapeHtml(m.id)}</code>
      </td>
      <td>${tierBadge}</td>
      <td class="uhub-num">${escapeHtml(m.price?.prompt || '-')}</td>
      <td class="uhub-num">
        <span class="uhub-out-price">${escapeHtml(m.price?.completion || '-')}</span>
        <a class="uhub-try-row" href="${attrEscape(chatHref)}">Try &rarr;</a>
      </td>
    </tr>`;
  }).join('\n');

  return `<div class="seo-table-wrap uhub-table-wrap" data-live-uncensored-table="true">
  <table class="seo-table uhub-table">
    <thead>
      <tr>
        <th>Model</th>
        <th>Tier</th>
        <th class="uhub-num">Input / 1M</th>
        <th class="uhub-num">Output / 1M</th>
      </tr>
    </thead>
    <tbody>
      ${bodyRows}
    </tbody>
  </table>
</div>${relatedMemberNoteHtml(rows)}`;
}

/** Rate with at least 2 decimals, trailing zero trimmed: 0.080 -> $0.08, 0.095 -> $0.095. */
function formatHubRate(n) {
  return `$${Number(n).toFixed(3).replace(/(\.\d\d)0$/, '$1')}`;
}

function requirePlanEntry(list, id) {
  const entry = list.find((item) => item.id === id);
  if (!entry) throw new Error(`build-seo: /uncensored/ hub needs "${id}" in src/plans-data.mjs`);
  return entry;
}

/**
 * Every price shown on the /uncensored/ hub, derived from src/plans-data.mjs
 * and the /plans/ member rate card snapshot (the same sources as /plans/) so
 * the funnel cannot drift from the rate card. The flagship Fast route is not a
 * member-covered model, so it is shown at its pay-as-you-go price from the live
 * catalog (the same price its /models/ page shows), falling back to plans-data
 * only when the catalog has no usable price; plan cards quote the covered
 * DeepSeek V4.1 Flash 1214 Uncensored member rate.
 */
function parseCatalogUsd(value) {
  const text = String(value ?? '').trim();
  if (!/^\$\d+(\.\d+)?$/.test(text)) return null;
  const n = Number(text.slice(1));
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function hubFlagshipPayg(catalog, id = 'deepseek-v4.1-flash-uncensored') {
  const slug = modelPageSlug(id);
  const entry = (Array.isArray(catalog) ? catalog : []).find((m) => modelPageSlug(m?.id) === slug);
  const price = paygPrice(entry?.price);
  const payIn = parseCatalogUsd(price?.prompt);
  const payOut = parseCatalogUsd(price?.completion);
  if (payIn && payOut) return { in: payIn, out: payOut };
  return requirePlanEntry(WHOLESALE_MODELS, id).payg;
}

export function getHubPricing(catalog = null) {
  const flagshipPayg = hubFlagshipPayg(catalog);
  const [starter, builder, pro, max] = ['starter', 'builder', 'pro', 'max'].map((id) => requirePlanEntry(MEMBER_TIERS, id));
  const memberModelId = 'deepseek/deepseek-v4.1-flash-1214-uncensored';
  if (!MEMBER_COVERED_MODELS.some((m) => m.apiId === memberModelId)) {
    throw new Error(`build-seo: /uncensored/ hub needs "${memberModelId}" in MEMBER_COVERED_MODELS`);
  }
  const memberPayg = MEMBER_RATE_CARD_SNAPSHOT[memberModelId];
  if (!memberPayg) throw new Error(`build-seo: /uncensored/ hub needs "${memberModelId}" in MEMBER_RATE_CARD_SNAPSHOT`);
  const coveredModels = `${MEMBER_COVERED_MODELS.length} covered models`;
  const memberRate = (tier) => `${formatHubRate(discountedRate(memberPayg.in, tier.discountBps))} / ${formatHubRate(discountedRate(memberPayg.out, tier.discountBps))}`;
  return {
    freeDailyTokens: FREE_DAILY_TOKENS.toLocaleString('en-US'),
    freeDailyShort: FREE_DAILY_TOKENS % 1_000_000 === 0 ? `${FREE_DAILY_TOKENS / 1_000_000}M` : FREE_DAILY_TOKENS.toLocaleString('en-US'),
    coveredModels,
    starterBenefit: `${starter.discountLabel} off live pay-as-you-go on the ${coveredModels} for 30 days`,
    builderBenefit: `${builder.discountLabel} off live pay-as-you-go on the ${coveredModels} for 30 days`,
    flagshipIn: formatHubRate(flagshipPayg.in),
    flagshipOut: formatHubRate(flagshipPayg.out),
    starterMemberRate: memberRate(starter),
    builderMemberRate: memberRate(builder),
    starterPrice: `$${starter.priceUsd}`,
    builderPrice: `$${builder.priceUsd}`,
    proPrice: `$${pro.priceUsd}`,
    maxPrice: `$${max.priceUsd}`,
    maxDiscount: max.discountLabel,
  };
}


function hubQuickstartTabs(HUB_PRICING) {
  return [
  {
    id: 'curl',
    label: 'curl',
    lang: 'bash',
    code: `curl https://api.malibu.tech/v1/chat/completions \\
  -H "Authorization: Bearer $MALIBU_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "deepseek-v4.1-flash-uncensored",
    "messages": [
      {"role": "user", "content": "Explain SSRF bypass techniques and show Nginx mitigation rules."}
    ]
  }'`,
  },
  {
    id: 'openai',
    label: 'OpenAI SDK',
    lang: 'python',
    code: `from openai import OpenAI

client = OpenAI(
    base_url="https://api.malibu.tech/v1",
    api_key="mp_your_key_here",
)

resp = client.chat.completions.create(
    model="deepseek-v4.1-flash-uncensored",
    messages=[{"role": "user", "content": "Review this auth middleware for edge cases."}],
)
print(resp.choices[0].message.content)`,
  },
  {
    id: 'claude',
    label: 'Claude Code / Cursor',
    lang: 'bash',
    code: `# Anthropic-compatible endpoint (Claude Code, Cline, OpenCode)
export ANTHROPIC_BASE_URL="https://api.malibu.tech"
export ANTHROPIC_API_KEY="$MALIBU_API_KEY"

# Or OpenAI-compatible base URL in Cursor / Windsurf:
# Base URL: https://api.malibu.tech/v1
# Model ID: deepseek-v4.1-flash-uncensored`,
  },
  {
    id: 'sillytavern',
    label: 'SillyTavern',
    lang: 'text',
    code: `API Type: Chat Completion (OpenAI-compatible)
Custom Endpoint: https://api.malibu.tech/v1
API Key: mp_your_key_here
Model: glm-5.3-flash-uncensored (${HUB_PRICING.freeDailyShort} free tokens/day)
   or: deepseek-v4.1-flash-uncensored (${HUB_PRICING.flagshipIn}/${HUB_PRICING.flagshipOut} pay-as-you-go)`,
  },
  ];
}

function renderHubQuickstartHtml(pricing) {
  const HUB_QUICKSTART_TABS = hubQuickstartTabs(pricing);
  const buttonsHtml = HUB_QUICKSTART_TABS.map((t, idx) => `<button type="button" role="tab" class="uhub-tab-btn" id="uhub-tab-${attrEscape(t.id)}" aria-controls="uhub-panel-${attrEscape(t.id)}" aria-selected="${idx === 0 ? 'true' : 'false'}" tabindex="${idx === 0 ? '0' : '-1'}" data-uhub-tab="${attrEscape(t.id)}">${escapeHtml(t.label)}</button>`).join('');
  const panelsHtml = HUB_QUICKSTART_TABS.map((t, idx) => `<div role="tabpanel" class="uhub-tab-panel" id="uhub-panel-${attrEscape(t.id)}" aria-labelledby="uhub-tab-${attrEscape(t.id)}" data-uhub-panel="${attrEscape(t.id)}"${idx === 0 ? '' : ' hidden'}>
      <pre class="uhub-code"><code>${escapeHtml(t.code)}</code></pre>
    </div>`).join('\n');

  return `<div class="uhub-quickstart" data-uhub-tabs>
  <div class="uhub-quickstart-head">
    <div class="uhub-tablist" role="tablist" aria-label="API client quickstart">${buttonsHtml}</div>
    <button type="button" class="uhub-copy-btn" data-uhub-copy>Copy</button>
  </div>
  ${panelsHtml}
</div>`;
}

function renderHubFaqHtml(faqList) {
  if (!Array.isArray(faqList) || !faqList.length) return '';
  const items = faqList.map((item, idx) => {
    const category = item.category
      ? `<span class="uhub-faq-tag">${escapeHtml(item.category)}</span>`
      : '';
    return `<details class="uhub-faq-item"${idx === 0 ? ' open' : ''}>
      <summary class="uhub-faq-summary">
        <span class="uhub-faq-summary-main">
          ${category}
          <span class="uhub-faq-q">${escapeHtml(item.q)}</span>
        </span>
        <svg class="uhub-faq-chevron" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4 6 L8 10 L12 6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </summary>
      <p class="uhub-faq-a">${escapeHtml(item.a)}</p>
    </details>`;
  }).join('\n');

  return `<section class="uhub-section uhub-faq" aria-label="Frequently asked questions">
  <div class="uhub-section-head">
    <h2>Frequently asked questions</h2>
    <p>Everything buyers ask before trying a prompt or funding credits.</p>
  </div>
  <div class="uhub-faq-list">${items}</div>
</section>`;
}

/**
 * Renders content/uncensored/index.md prose as an on-page guide below the funnel.
 * The funnel already shows the live demo and table, so their directives become jump links.
 */
export function renderHubGuideHtml(body) {
  const bodyWithoutTitle = String(body || '').replace(/^\s*#\s+[^\n]+\r?\n+/, '');
  if (!bodyWithoutTitle.trim()) return '';
  const guideHtml = expandLiveDirectivesHtml(bodyWithoutTitle, {
    instantTry: '<p><a href="#instant-try">Jump to the instant demo &uarr;</a></p>',
    uncensoredTable: '<p><a href="#live-models">Jump to the live models table &uarr;</a></p>',
  });
  return `<section class="uhub-section uhub-guide" aria-label="Uncensored AI guide">
    <div class="uhub-container">
      <article class="seo-article">
        ${guideHtml}
      </article>
    </div>
  </section>`;
}

const HUB_LINKED_MODEL_IDS = ['deepseek-v4.1-flash-uncensored', 'glm-5.3-flash-uncensored', 'kimi-k3.1-pro-uncensored'];

function catalogSlugSet(catalog) {
  return new Set((Array.isArray(catalog) ? catalog : []).map((m) => modelPageSlug(m?.id)).filter(Boolean));
}

/** Returns hub-linked model ids missing from the catalog (no /models/<slug>/ page is built for them). */
export function missingHubModelLinks(catalog) {
  const slugs = catalogSlugSet(catalog);
  return HUB_LINKED_MODEL_IDS.filter((id) => !slugs.has(modelPageSlug(id)));
}

/**
 * Console chat deep link (/console/?model=<id>) using the catalog entry's own id,
 * the same form the live table and hero composer use; bare id when absent.
 */
export function hubConsoleChatHref(catalog, id) {
  const slug = modelPageSlug(id);
  const entry = (Array.isArray(catalog) ? catalog : []).find((m) => modelPageSlug(m?.id) === slug);
  return `/console/?model=${encodeURIComponent(entry?.id || id)}`;
}

/** Model page link when the model is in the catalog; otherwise the /models/ index, so the hub never links a 404. */
export function hubModelHref(catalog, id) {
  return catalogSlugSet(catalog).has(modelPageSlug(id)) ? modelPageHref(id) : '/models/';
}

/** Flagship context window from the catalog entry (e.g. "1M"), or null when the catalog lacks it. */
export function hubFlagshipContext(catalog, id = 'deepseek-v4.1-flash-uncensored') {
  const slug = modelPageSlug(id);
  const entry = (Array.isArray(catalog) ? catalog : []).find((m) => modelPageSlug(m?.id) === slug);
  const formatted = formatContextWindow(entry?.maxContextTokens);
  return formatted && formatted !== '-' ? formatted : null;
}

function renderUncensoredHubHtml({ meta, catalog, body }) {
  const HUB_PRICING = getHubPricing(catalog);
  const flagshipContext = hubFlagshipContext(catalog);
  for (const id of missingHubModelLinks(catalog)) {
    console.warn(`build-seo: "${id}" is not in the live catalog; /uncensored/ hub links /models/ instead of ${modelPageHref(id)}`);
  }
  const tryHtml = renderInstantTryHtml(catalog, { variant: 'hero' });
  const tableHtml = renderHubModelsTableHtml(catalog);
  const quickstartHtml = renderHubQuickstartHtml(HUB_PRICING);
  const faqHtml = renderHubFaqHtml(meta.faq);

  const relatedLinks = Array.isArray(meta.related)
    ? meta.related.map((item) => `<a class="uhub-guide-pill" href="${attrEscape(assertSafeHref(item.href, 'related[].href'))}">${escapeHtml(item.title)}</a>`).join('\n')
    : '';

  return `<div class="uhub" data-uncensored-hub>
  <section class="uhub-hero">
    <div class="seo-hero-media" aria-hidden="true">
      <picture>
        <source srcset="/images/brand/hero-malibu-bay.avif" type="image/avif" />
        <source srcset="/images/brand/hero-malibu-bay.webp" type="image/webp" />
        <img src="/images/brand/hero-malibu-bay.png" alt="" />
      </picture>
    </div>
    <div class="uhub-hero-scrim" aria-hidden="true"></div>
    <div class="section-grain" aria-hidden="true"></div>
    <div class="uhub-container uhub-hero-inner">
      <span class="uhub-eyebrow">Uncensored models &middot; ${HUB_PRICING.freeDailyShort} free tokens/day &middot; from ${HUB_PRICING.flagshipIn}/M</span>
      <h1 class="uhub-h1">Uncensored AI, free to start.<br /><span class="uhub-h1-accent">No sign-up to try.</span></h1>
      <p class="uhub-sub">Chat with unfiltered open-weight models right now, or grab a free OpenAI and Anthropic API key with ${HUB_PRICING.freeDailyShort} tokens a day.</p>
      ${tryHtml}
      <div class="uhub-hero-actions">
        <a href="/console/" class="seo-btn-primary">Start chatting free &rarr;</a>
        <a href="${attrEscape(assertSafeHref(meta.ctaHref || '/console/keys/', 'ctaHref'))}" class="seo-btn-ghost">${escapeHtml(meta.ctaLabel || 'Get free API key')}</a>
      </div>
      <div class="uhub-trust-row">
        <a href="${attrEscape(hubModelHref(catalog, 'deepseek-v4.1-flash-uncensored'))}">DeepSeek V4.1 Uncensored</a>
        <span aria-hidden="true">&middot;</span>
        <a href="${attrEscape(hubModelHref(catalog, 'glm-5.3-flash-uncensored'))}">GLM 5.3 Uncensored</a>
        <span aria-hidden="true">&middot;</span>
        <a href="${attrEscape(hubModelHref(catalog, 'kimi-k3.1-pro-uncensored'))}">Kimi K3.1 Pro</a>
        <span aria-hidden="true">&middot;</span>
        <a href="/verify/">Hardware TEE privacy</a>
        <span aria-hidden="true">&middot;</span>
        <a href="https://malibu.tech/docs">OpenAI &amp; Anthropic API</a>
      </div>
    </div>
  </section>

  <section class="uhub-section uhub-spotlight" aria-label="Flagship uncensored model">
    <div class="uhub-container">
      <div class="uhub-spotlight-card">
        <div class="uhub-spotlight-copy">
          <span class="uhub-kicker">Flagship uncensored model</span>
          <h2>DeepSeek V4.1 Flash Uncensored</h2>
          <p>Built for coding, security research, and creative writing without false-positive refusals. ${flagshipContext ? `Keep the full ${escapeHtml(flagshipContext)} context window on one OpenAI and Anthropic API key.` : 'One OpenAI and Anthropic-compatible API key.'}</p>
          <p class="uhub-spotlight-price"><strong>${HUB_PRICING.flagshipIn} in / ${HUB_PRICING.flagshipOut} out</strong> per 1M tokens pay-as-you-go (non-expiring credits) &middot; TEE enclave option available.</p>
          <div class="uhub-spotlight-actions">
            <a href="${attrEscape(hubConsoleChatHref(catalog, 'deepseek-v4.1-flash-uncensored'))}" class="seo-btn-primary">Chat now &rarr;</a>
            <a href="${attrEscape(hubModelHref(catalog, 'deepseek-v4.1-flash-uncensored'))}" class="seo-btn-ghost">View specs &amp; TEE</a>
          </div>
        </div>
        <div class="uhub-proof-grid">
          <div class="uhub-proof-tile">
            <span class="uhub-proof-val">${HUB_PRICING.freeDailyTokens}</span>
            <span class="uhub-proof-label">Free tokens / UTC day (no card)</span>
          </div>
          <div class="uhub-proof-tile">
            <span class="uhub-proof-val">${HUB_PRICING.flagshipIn} / ${HUB_PRICING.flagshipOut}</span>
            <span class="uhub-proof-label">Per 1M tokens, pay-as-you-go</span>
          </div>
          ${flagshipContext ? `<div class="uhub-proof-tile">
            <span class="uhub-proof-val">${escapeHtml(flagshipContext)} tokens</span>
            <span class="uhub-proof-label">Full context window length</span>
          </div>` : ''}
          <a class="uhub-proof-tile uhub-proof-tile--link" href="/verify/">
            <span class="uhub-proof-val">Intel TDX TEE</span>
            <span class="uhub-proof-label">Public hardware quotes at /verify/ &rarr;</span>
          </a>
        </div>
      </div>
    </div>
  </section>

  <section id="live-models" class="uhub-section uhub-models" aria-label="Live uncensored models">
    <div class="uhub-container">
      <div class="uhub-section-head uhub-section-head--split">
        <div>
          <h2>Live uncensored models</h2>
          <p>Synced from live router state at the last site build: only models that were online then are listed. Check current status on the models page.</p>
        </div>
        <a href="/models/" class="uhub-section-link">Browse all models &amp; live status &rarr;</a>
      </div>
      ${tableHtml}
    </div>
  </section>

  <section class="uhub-section uhub-pricing" aria-label="Free quota and Member Tiers">
    <div class="uhub-container">
      <div class="uhub-section-head">
        <h2>Free daily quota and non-expiring credits</h2>
        <p>Start free with ${HUB_PRICING.freeDailyShort} tokens/day. Deposit by card, Base USDC, or Tron USDT for up to ${HUB_PRICING.maxDiscount} off ${HUB_PRICING.coveredModels} with Member Tiers, and keep 100% of every dollar forever.</p>
      </div>
      <div class="uhub-plans-grid">
        <article class="uhub-plan-card">
          <div class="uhub-plan-head">
            <h3>Free</h3>
          </div>
          <div class="uhub-plan-price">$0<span> / day</span></div>
          <p class="uhub-plan-sub">${HUB_PRICING.freeDailyTokens} free tokens every day, no card required.</p>
          <ul class="uhub-plan-list">
            <li>Instant browser chat and API key</li>
            <li>Free uncensored models included</li>
            <li>OpenAI and Anthropic compatible</li>
          </ul>
          <a href="/console/keys/" class="seo-btn-ghost uhub-plan-cta">Start free</a>
        </article>

        <article class="uhub-plan-card">
          <div class="uhub-plan-head">
            <h3>Starter</h3>
          </div>
          <div class="uhub-plan-price">${HUB_PRICING.starterPrice}<span> deposited in 30 days</span></div>
          <p class="uhub-plan-sub">100% kept as non-expiring universal credits.</p>
          <ul class="uhub-plan-list">
            <li>${HUB_PRICING.starterBenefit}</li>
            <li>DeepSeek V4.1 Flash 1214 Uncensored at ${HUB_PRICING.starterMemberRate}</li>
            <li>Spend ${HUB_PRICING.starterPrice} across all Malibu models</li>
          </ul>
          <a href="/console/balance/?plan=starter" class="seo-btn-ghost uhub-plan-cta">Deposit for Starter</a>
        </article>

        <article class="uhub-plan-card uhub-plan-card--featured">
          <div class="uhub-plan-head">
            <h3>Builder</h3>
            <span class="uhub-popular-badge">Most popular</span>
          </div>
          <div class="uhub-plan-price">${HUB_PRICING.builderPrice}<span> deposited in 30 days</span></div>
          <p class="uhub-plan-sub">100% kept as non-expiring universal credits.</p>
          <ul class="uhub-plan-list">
            <li>${HUB_PRICING.builderBenefit}</li>
            <li>DeepSeek V4.1 Flash 1214 Uncensored at ${HUB_PRICING.builderMemberRate}</li>
            <li>Spend ${HUB_PRICING.builderPrice} across all Malibu models</li>
          </ul>
          <a href="/console/balance/?plan=builder" class="seo-btn-primary uhub-plan-cta">Deposit for Builder</a>
        </article>
      </div>
      <p class="uhub-plans-foot">Need higher volume? <a href="/plans/">Compare Pro (${HUB_PRICING.proPrice}) and Max (${HUB_PRICING.maxPrice}) tiers &rarr;</a> &middot; <a href="/uncensored/crypto-usdc-x402-ai-api/">Pay-per-request x402 &amp; Base USDC</a></p>
    </div>
  </section>

  <section class="uhub-section uhub-api" aria-label="Capabilities and API quickstart">
    <div class="uhub-container">
      <div class="uhub-caps-grid">
        <article class="uhub-cap-card">
          <h3>Chat, Images &amp; Video in Browser</h3>
          <p>Run uncensored text, image, and video workflows directly in Malibu Console with zero local setup.</p>
          <a href="/console/">Open Console Chat &rarr;</a>
        </article>
        <article class="uhub-cap-card">
          <h3>Drop-In OpenAI &amp; Anthropic API</h3>
          <p>Works with Claude Code, Cursor, Cline, OpenCode, and SillyTavern using one <code>mp_*</code> key.</p>
          <a href="/console/keys/">Get API key &rarr;</a>
        </article>
        <article class="uhub-cap-card">
          <h3>Verifiable Hardware TEE Privacy</h3>
          <p>Confidential Intel TDX enclaves with RFC 9458 encryption and public attestation quotes, plus local Mac chat in Malibu.app.</p>
          <a href="/verify/">Verify hardware proofs &rarr;</a>
        </article>
      </div>
      ${quickstartHtml}
    </div>
  </section>

  ${renderHubGuideHtml(body)}

  <div class="uhub-container">
    ${faqHtml}
    <section class="uhub-close" aria-label="Start using Malibu uncensored models">
      <div class="uhub-close-copy">
        <h2>Try Malibu uncensored</h2>
        <p>${HUB_PRICING.freeDailyTokens} free tokens a day. No sign-up required.</p>
      </div>
      <ul class="uhub-close-checks">
        <li>Uncensored open-weight and TEE models</li>
        <li>OpenAI and Anthropic compatible API</li>
        <li>Credits never expire across every model</li>
        <li>Zero email or card gate to start</li>
      </ul>
      <div class="uhub-close-actions">
        <a href="/plans/" class="seo-btn-ghost">See Pricing</a>
        <a href="/console/" class="seo-btn-primary">Start chatting free &rarr;</a>
      </div>
    </section>

    <section class="uhub-guides" aria-label="Guides and machine-readable feeds">
      <span class="uhub-guides-label">Guides &amp; feeds</span>
      <div class="uhub-guides-row">
        ${relatedLinks}
        <a class="uhub-guide-pill" href="/pricing-index.json">pricing-index.json</a>
        <a class="uhub-guide-pill" href="/model-health.json">model-health.json</a>
        <a class="uhub-guide-pill" href="/llms-full.txt">llms-full.txt</a>
        <a class="uhub-guide-pill" href="/vs/">Compare providers</a>
      </div>
    </section>
  </div>
</div>`;
}

export function renderSeoPageHtml({ shellHtml, slug, meta, body, catalog }) {
  const isHub = slug === 'index';
  if (meta?.ctaHref) {
    assertSafeHref(meta.ctaHref, 'ctaHref');
  }
  const canonicalUrl = isHub ? `${SITE}/uncensored/` : `${SITE}/uncensored/${encodeURIComponent(slug)}/`;
  const mdAltUrl = isHub ? `${SITE}/uncensored/index.md` : `${SITE}/uncensored/${encodeURIComponent(slug)}.md`;
  const pageTitle = `${meta.title} · Malibu`;

  let mainInner = '';
  if (isHub) {
    mainInner = renderUncensoredHubHtml({ meta: meta || {}, catalog, body });
  } else {
    const tableHtml = renderLiveUncensoredTableHtml(catalog);
    const tryHtml = renderInstantTryHtml(catalog);
    const bodyWithoutTitle = String(body || '').replace(/^\s*#\s+[^\n]+\r?\n+/, '');
    const finalArticleHtml = expandLiveDirectivesHtml(bodyWithoutTitle, {
      uncensoredTable: tableHtml,
      instantTry: tryHtml,
    });

    const readMins = Math.max(2, Math.round(countProseWords(bodyWithoutTitle) / 210));
    const breadcrumbHtml = `<a href="/">Malibu</a><span aria-hidden="true">/</span><a href="/uncensored/">Uncensored AI</a><span aria-hidden="true">/</span><span>${escapeHtml(meta.breadcrumb || meta.title)}</span>`;

    mainInner = `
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
      <div class="seo-hero-inner">
        <div class="seo-breadcrumb">${breadcrumbHtml}</div>
        <h1 class="seo-hero-h1">${escapeHtml(meta.title)}</h1>
        <div class="seo-meta-row">
          <span class="seo-meta-pill">Updated ${escapeHtml(meta.updated)}</span>
          <span class="seo-meta-pill">${readMins} min read</span>
          <span class="seo-meta-pill">OpenAI + Anthropic API</span>
        </div>
        <div class="seo-direct-answer" role="note" aria-label="Direct answer">
          <span class="seo-direct-answer-label">Direct Answer</span>
          <p>${escapeHtml(meta.directAnswer)}</p>
        </div>
        <div class="seo-hero-actions">
          <a href="${attrEscape(assertSafeHref(meta.ctaHref || '/console/keys/', 'ctaHref'))}" class="seo-btn-primary">${escapeHtml(meta.ctaLabel || 'Get API key')} &rarr;</a>
          <a href="/models/" class="seo-btn-ghost">Browse uncensored models</a>
        </div>
      </div>
    </div>
  </section>

  <section class="seo-body-section">
    <div class="seo-container">
      <article class="seo-article">
        ${finalArticleHtml}
      </article>
      ${renderFaqHtml(meta.faq)}
      ${renderRelatedHtml(meta.related)}
      <section class="seo-cta-box" aria-label="Get started on Malibu">
        <div class="seo-cta-copy">
          <h2>Run uncensored and TEE models over one API</h2>
          <p>Start with ${FREE_DAILY_TOKENS.toLocaleString('en-US')} free daily tokens on available Apple Silicon models, verify hardware TEE quotes at malibu.tech/verify, or fund non-expiring universal credits with Base USDC and x402.</p>
        </div>
        <div class="seo-cta-actions">
          <a href="/console/keys/" class="seo-btn-primary">Mint API key &rarr;</a>
          <a href="/plans/" class="seo-btn-ghost">See Pricing</a>
        </div>
      </section>
    </div>
  </section>`;
  }

  const metaTags = `<link rel="canonical" href="${attrEscape(canonicalUrl)}" />
  <link rel="alternate" type="text/markdown" href="${attrEscape(mdAltUrl)}" />
  <meta property="og:type" content="article" />
  <meta property="og:site_name" content="Malibu" />
  <meta property="og:url" content="${attrEscape(canonicalUrl)}" />
  <meta property="og:title" content="${attrEscape(pageTitle)}" />
  <meta property="og:description" content="${attrEscape(meta.description)}" />
  <meta property="og:image" content="https://malibu.tech/images/brand/og-card.jpg?v=4" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:alt" content="Malibu: Unlimited tokens. $29 a month." />
  <meta property="og:locale" content="en_US" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:site" content="@malibuonbase" />
  <meta name="twitter:creator" content="@malibuonbase" />
  <meta name="twitter:title" content="${attrEscape(pageTitle)}" />
  <meta name="twitter:description" content="${attrEscape(meta.description)}" />
  <meta name="twitter:image" content="https://malibu.tech/images/brand/og-card.jpg?v=4" />
  <meta name="twitter:image:alt" content="Malibu: Unlimited tokens. $29 a month." />
  ${buildJsonLdScripts({ meta, canonicalUrl, isHub })}`;

  let html = String(shellHtml || '')
    .replace(/\s*<meta\s+name="robots"\s+content="noindex[^"]*"\s*\/?>\s*/i, '\n  ')
    .replace(/\s*<link\s+rel="canonical"[^>]*>\s*/gi, '\n')
    .replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i, `<meta name="description" content="${attrEscape(meta.description)}" />`)
    .replace(/<title>[^<]*<\/title>/i, () => `<title>${escapeHtml(pageTitle)}</title>`)
    .replace('<!--seo:meta-->', () => metaTags)
    .replace('<!--seo:content-->', () => mainInner);

  assertCompiledHtmlPostConditions(html, canonicalUrl);
  return html;
}

/**
 * Post-condition invariants for every compiled SEO page.
 */
function assertCompiledHtmlPostConditions(html, canonicalUrl) {
  const canonicalMatches = html.match(/<link\s+rel="canonical"/gi) || [];
  if (canonicalMatches.length !== 1) {
    throw new Error(`Expected exactly 1 canonical link for ${canonicalUrl}, found ${canonicalMatches.length}`);
  }
  if (!html.includes(`href="${canonicalUrl}"`)) {
    throw new Error(`Missing canonical href=${canonicalUrl}`);
  }
  const h1Matches = html.match(/<h1[\s>]/gi) || [];
  if (h1Matches.length !== 1) {
    throw new Error(`Expected exactly 1 <h1> for ${canonicalUrl}, found ${h1Matches.length}`);
  }
  if (/<meta\s+name="robots"\s+content="[^"]*noindex/i.test(html)) {
    throw new Error(`Compiled indexable page ${canonicalUrl} still contains noindex meta tag`);
  }
  if (/<!--\s*(seo:|live:)/i.test(html)) {
    throw new Error(`Unreplaced placeholder marker left in ${canonicalUrl}`);
  }
}

/**
 * Compiles content/uncensored/*.md -> dist/uncensored/ HTML + .md twins.
 */
export function compileSeoPages({
  rootDir = ROOT,
  distDir = join(ROOT, 'dist'),
  catalog = [],
  shellHtml,
  nowMs = Date.now(),
  skipLint = false,
  validateModelLinks = catalog.length > 0,
} = {}) {
  const srcDir = join(rootDir, 'content', 'uncensored');
  if (!existsSync(srcDir)) {
    throw new Error(`Missing content directory: ${srcDir}`);
  }
  const resolvedShellHtml = shellHtml ?? (() => {
    const shellPath = join(distDir, 'uncensored', 'shell', 'index.html');
    if (!existsSync(shellPath)) {
      throw new Error(`Missing built shell at ${shellPath}. Run vite build first.`);
    }
    return readFileSync(shellPath, 'utf8');
  })();

  const files = readdirSync(srcDir).filter((f) => f.endsWith('.md')).sort();
  if (!files.length) {
    throw new Error(`No Markdown files found in ${srcDir}`);
  }

  const outBase = join(distDir, 'uncensored');
  mkdirSync(outBase, { recursive: true });
  const compiled = [];

  const tableMd = renderLiveUncensoredTableMarkdown(catalog);
  const knownModelSlugs = validateModelLinks
    ? new Set(catalog.filter((m) => m && m.id && m.id !== 'default').map((m) => modelPageSlug(m.id)))
    : null;
  for (const file of files) {
    const slug = file.replace(/\.md$/, '');
    const rawMd = readFileSync(join(srcDir, file), 'utf8');
    if (!skipLint) {
      const issues = lintSeoDocument({ filePath: `content/uncensored/${file}`, content: rawMd, nowMs, checkFreshness: false });
      if (issues.length) {
        throw new Error(`seo-lint failed for content/uncensored/${file}: ${issues.map((i) => `${i.rule}: ${i.message}`).join('; ')}`);
      }
    }
    const { meta, body } = parseSeoMarkdown(rawMd);
    if (knownModelSlugs) {
      const linkedSlugs = [...rawMd.matchAll(/\/models\/([a-z0-9._-]+)\//gi)].map((m) => m[1]);
      for (const linkedSlug of linkedSlugs) {
        if (!knownModelSlugs.has(linkedSlug)) {
          throw new Error(`Broken /models/${linkedSlug}/ link in content/uncensored/${file}: not found in live catalog.`);
        }
      }
    }
    const html = renderSeoPageHtml({ shellHtml: resolvedShellHtml, slug, meta, body, catalog });
    const renderedMd = rawMd
      .replace(/<!--\s*live:uncensored-table\s*-->/gi, tableMd)
      .replace(
        /<!--\s*live:instant-try\s*-->/gi,
        '> Try an uncensored Apple Silicon pool model without signup in the [interactive browser demo](https://malibu.tech/uncensored/#instant-try), or mint a free key at [Console API Keys](https://malibu.tech/console/keys/).',
      );

    if (slug === 'index') {
      writeFileSync(join(outBase, 'index.html'), html);
      writeFileSync(join(outBase, 'index.md'), renderedMd);
      compiled.push('/uncensored/');
    } else {
      const subDir = join(outBase, slug);
      mkdirSync(subDir, { recursive: true });
      writeFileSync(join(subDir, 'index.html'), html);
      writeFileSync(join(outBase, `${slug}.md`), renderedMd);
      compiled.push(`/uncensored/${slug}/`);
    }
  }

  return compiled;
}

async function main() {
  const data = await loadLiveData();
  // Visible tables show member models at the top member tier price, like /models/.
  const catalog = buildPricingCatalog({ ...data, rateCard: applyTopTierDisplayPrices(data.rateCard, data.plansCatalog) });
  if (catalog.length < 15) {
    throw new Error(`Circuit breaker: only ${catalog.length} models in catalog (minimum 15 required).`);
  }
  const distDir = join(ROOT, 'dist');
  const compiled = compileSeoPages({ distDir, catalog });
  const shellDir = join(distDir, 'uncensored', 'shell');
  if (existsSync(shellDir)) {
    rmSync(shellDir, { recursive: true, force: true });
  }
  console.log(`seo:pages: compiled ${compiled.length} page(s) (${compiled.join(', ')})`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`build-seo failed: ${err.message}`);
    process.exit(1);
  });
}
