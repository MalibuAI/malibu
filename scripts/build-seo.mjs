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
  modelPageHref,
  modelPageSlug,
} from '../src/models-data.mjs';
import { formatContextWindow } from '../console/catalog-helpers.mjs';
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
    return `| ${mdCell(m.name)} | \`${mdCell(m.id)}\` | ${privacy} | ${mdCell(m.price?.prompt)} | ${mdCell(m.price?.completion)} | ${mdCell(ctx ? formatContextWindow(ctx) : '-')} | ${mdCell(url)} |`;
  });
  return [...header, ...body].join('\n');
}

/**
 * Renders an accessible responsive HTML table for <!--live:uncensored-table-->.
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
      <td><a href="${attrEscape(m.href)}"><strong>${escapeHtml(m.name)}</strong></a></td>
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
</div>`;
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

/**
 * Renders the zero-signup instant uncensored chat widget for <!--live:instant-try-->.
 */
export function renderInstantTryHtml(catalog = []) {
  const poolModels = selectDemoPoolModels(catalog);
  const available = poolModels.length > 0;
  const optionsHtml = available
    ? poolModels
      .map((m, idx) => {
        const statusSuffix = m.status === 'live' ? ' (Live pool)' : (m.status === 'busy' ? ' (Slots busy)' : '');
        return `<option value="${attrEscape(m.id)}"${idx === 0 ? ' selected' : ''}>${escapeHtml(`${m.name}${statusSuffix}`)}</option>`;
      })
      .join('')
    : '<option value="" disabled selected>Apple Silicon demo slots offline right now</option>';

  const startersHtml = INSTANT_TRY_STARTERS
    .map((s) => `<button type="button" class="seo-try-chip" data-try-prompt="${attrEscape(s.prompt)}"${available ? '' : ' disabled'}>${escapeHtml(s.label)}</button>`)
    .join('');

  const placeholderText = available
    ? "Pick a starter prompt above or ask anything below. Free browser demo turns run directly against Malibu's Apple Silicon pool before requiring an API key."
    : 'Free Apple Silicon demo slots are offline right now. Mint a free API key in Console to run available weights or check back shortly.';

  const statusText = available
    ? 'Ready. Zero account needed to test.'
    : 'Apple Silicon demo slots offline right now. Open Console for full routing.';

  return `<section id="instant-try" class="seo-try-card" data-instant-try data-demo-unavailable="${available ? 'false' : 'true'}" aria-labelledby="seo-try-heading">
  <div class="seo-try-head">
    <div class="seo-try-title-group">
      <span class="seo-try-pill">${available ? 'Instant Demo · No signup required' : 'Instant Demo · Slots offline'}</span>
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
    <span>Signed in with a Console API key. Use my saved key here (usage counts toward key quota).</span>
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
  let sanitized = sanitizeHtml(marked.parse(source), SANITIZE_OPTIONS);
  for (const { marker, html } of replacements) {
    const wrappedRe = new RegExp(`<p>\\s*${marker}\\s*</p>|${marker}`, 'g');
    sanitized = sanitized.replace(wrappedRe, () => html);
  }
  return sanitized;
}

export function renderSeoPageHtml({ shellHtml, slug, meta, body, catalog }) {
  const isHub = slug === 'index';
  const canonicalUrl = isHub ? `${SITE}/uncensored/` : `${SITE}/uncensored/${encodeURIComponent(slug)}/`;
  const mdAltUrl = isHub ? `${SITE}/uncensored/index.md` : `${SITE}/uncensored/${encodeURIComponent(slug)}.md`;
  const pageTitle = `${meta.title} · Malibu`;

  const tableHtml = renderLiveUncensoredTableHtml(catalog);
  const tryHtml = renderInstantTryHtml(catalog);
  const bodyWithoutTitle = String(body || '').replace(/^\s*#\s+[^\n]+\r?\n+/, '');
  const finalArticleHtml = expandLiveDirectivesHtml(bodyWithoutTitle, {
    uncensoredTable: tableHtml,
    instantTry: tryHtml,
  });

  const readMins = Math.max(2, Math.round(countProseWords(bodyWithoutTitle) / 210));
  const breadcrumbHtml = isHub
    ? `<a href="/">Malibu</a><span aria-hidden="true">/</span><span>Uncensored AI</span>`
    : `<a href="/">Malibu</a><span aria-hidden="true">/</span><a href="/uncensored/">Uncensored AI</a><span aria-hidden="true">/</span><span>${escapeHtml(meta.breadcrumb || meta.title)}</span>`;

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
          <p>Start with 1,000,000 free daily tokens on available Apple Silicon models, verify hardware TEE quotes at malibu.tech/verify, or fund non-expiring universal credits with Base USDC and x402.</p>
        </div>
        <div class="seo-cta-actions">
          <a href="/console/keys/" class="seo-btn-primary">Mint API key &rarr;</a>
          <a href="/plans/" class="seo-btn-ghost">Compare Malibu Plans</a>
        </div>
      </section>
    </div>
  </section>`;

  const metaTags = `<link rel="canonical" href="${attrEscape(canonicalUrl)}" />
  <link rel="alternate" type="text/markdown" href="${attrEscape(mdAltUrl)}" />
  <meta property="og:type" content="article" />
  <meta property="og:site_name" content="Malibu" />
  <meta property="og:url" content="${attrEscape(canonicalUrl)}" />
  <meta property="og:title" content="${attrEscape(pageTitle)}" />
  <meta property="og:description" content="${attrEscape(meta.description)}" />
  <meta property="og:image" content="https://malibu.tech/images/brand/og-card.jpg?v=2" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:locale" content="en_US" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:site" content="@malibuonbase" />
  <meta name="twitter:creator" content="@malibuonbase" />
  <meta name="twitter:title" content="${attrEscape(pageTitle)}" />
  <meta name="twitter:description" content="${attrEscape(meta.description)}" />
  <meta name="twitter:image" content="https://malibu.tech/images/brand/og-card.jpg?v=2" />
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
  const catalog = buildPricingCatalog(data);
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
