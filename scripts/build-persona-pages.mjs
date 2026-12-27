/**
 * Build-time compiler for the 4 Phase 2 persona landing pages
 * (/coding-agents/, /students/, /founders/, /api-developers/).
 *
 * Shares the built uncensored shell (dist/uncensored/shell/index.html) and the
 * live catalog renderers from scripts/build-model-landing.mjs, so zero Malibu
 * token rates or duplicated nav/footer chrome live in source.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { escapeHtml } from '../src/models-data.mjs';
import { PERSONA_PAGES, PERSONA_UPDATED, personaPageHref } from '../src/persona-pages-data.mjs';
import {
  buildTokenMixData,
  findCatalogEntry,
  renderLandingClusterNavHtml,
  renderTokenMixHtml,
  renderVariantTableHtml,
} from './build-model-landing.mjs';

const SITE = 'https://malibu.tech';

const jsonForScript = (obj) =>
  JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

const attr = (value) => escapeHtml(String(value ?? ''));

/**
 * Resolves catalog entries for a persona page with strict -tee isolation:
 * never substitutes a non-TEE entry for a -tee ID (or vice versa).
 */
export function personaEntries(page, catalog, { warn = console.warn } = {}) {
  const seen = new Set();
  const entries = [];
  for (const id of page.modelIds || []) {
    const entry = findCatalogEntry(catalog, id);
    const wantsTee = /-tee$/i.test(id);
    if (!entry || Boolean(entry.tee) !== wantsTee) {
      warn?.(`build-persona-pages: "${id}" is missing or TEE flag mismatched in catalog; left off /${page.slug}/`);
      continue;
    }
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    entries.push(entry);
  }
  return entries;
}

function renderSnippetsHtml(tabs, label = 'Quickstart snippets') {
  const buttons = tabs.map((t, i) => `<button type="button" role="tab" class="uhub-tab-btn" id="uhub-tab-${attr(t.id)}" aria-controls="uhub-panel-${attr(t.id)}" aria-selected="${i === 0 ? 'true' : 'false'}" tabindex="${i === 0 ? '0' : '-1'}" data-uhub-tab="${attr(t.id)}">${escapeHtml(t.label)}</button>`).join('');
  const panels = tabs.map((t, i) => `<div role="tabpanel" class="uhub-tab-panel" id="uhub-panel-${attr(t.id)}" aria-labelledby="uhub-tab-${attr(t.id)}" data-uhub-panel="${attr(t.id)}"${i === 0 ? '' : ' hidden'}>
      <pre class="uhub-code"><code>${escapeHtml(t.code)}</code></pre>
    </div>`).join('\n    ');
  return `<div class="uhub-quickstart" data-uhub-tabs>
    <div class="uhub-quickstart-head">
      <div class="uhub-tablist" role="tablist" aria-label="${attr(label)}">${buttons}</div>
      <button type="button" class="uhub-copy-btn" data-uhub-copy>Copy</button>
    </div>
    ${panels}
  </div>`;
}

function renderFaqSection(faq, headingId) {
  if (!faq?.length) return '';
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
  if (!links?.length) return '';
  return `<section class="seo-section-block seo-related" aria-label="${attr(heading)}">
        <h2>${escapeHtml(heading)}</h2>
        <div class="seo-related-grid">${links.map((item) => {
          const ext = /^https:\/\//.test(item.href) && !/^https:\/\/malibu\.tech(\/|$)/.test(item.href) ? ' target="_blank" rel="noopener nofollow"' : '';
          return `
          <a class="seo-related-card" href="${attr(item.href)}"${ext}><span class="seo-related-title">${escapeHtml(item.title)}</span></a>`;
        }).join('')}
        </div>
      </section>`;
}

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

  if ((html.match(/<link\s+rel="canonical"/gi) || []).length !== 1) throw new Error(`build-persona-pages: expected 1 canonical on ${canonicalUrl}`);
  if ((html.match(/<h1[\s>]/gi) || []).length !== 1) throw new Error(`build-persona-pages: expected 1 <h1> on ${canonicalUrl}`);
  if (/<meta\s+name="robots"\s+content="[^"]*noindex/i.test(html)) throw new Error(`build-persona-pages: ${canonicalUrl} still noindex`);
  if (/<!--\s*(seo:|live:)/i.test(html)) throw new Error(`build-persona-pages: placeholder left on ${canonicalUrl}`);
  return html;
}

export function renderPersonaPageHtml({ shellHtml, page, catalog, memberTiers = null, warn = console.warn }) {
  const canonicalUrl = `${SITE}${personaPageHref(page.slug)}`;
  const pageTitle = `${page.metaTitle || page.title} · Malibu`;
  const entries = personaEntries(page, catalog, { warn });
  if (!entries.length) {
    throw new Error(`build-persona-pages: no catalog entries matched for /${page.slug}/`);
  }
  const mixData = buildTokenMixData({
    catalog,
    modelIds: entries.map((e) => e.id),
    referenceBenchmarks: page.referenceBenchmarks || [],
    memberTiers,
  });
  const tableSpec = {
    slug: page.slug,
    family: page.breadcrumb,
    variantNotes: page.variantNotes || {},
  };

  const bottomCta = page.bottomCta;
  if (!bottomCta?.title || !bottomCta?.body || !bottomCta?.primary?.href || !bottomCta?.primary?.label || !bottomCta?.secondary?.href || !bottomCta?.secondary?.label) {
    throw new Error(`build-persona-pages: incomplete bottomCta on /${page.slug}/`);
  }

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
      <div class="seo-hero-inner" data-persona-page="${attr(page.slug)}">
        <div class="seo-breadcrumb"><a href="/">Malibu</a><span aria-hidden="true">/</span><span>${escapeHtml(page.breadcrumb)}</span></div>
        <h1 class="seo-hero-h1">${escapeHtml(page.title)}</h1>
        <div class="seo-meta-row">${page.pills.map((p) => `<span class="seo-meta-pill">${escapeHtml(p)}</span>`).join('')}</div>
        <p class="ml-lede">${escapeHtml(page.lede)}</p>
        <div class="seo-hero-actions">
          <a href="${attr(page.ctaPrimary.href)}" class="seo-btn-primary">${escapeHtml(page.ctaPrimary.label)} &rarr;</a>
          <a href="${attr(page.ctaSecondary.href)}" class="seo-btn-ghost">${escapeHtml(page.ctaSecondary.label)}</a>
        </div>
        ${page.heroNote ? `<p class="ml-hero-note">${escapeHtml(page.heroNote)}</p>` : ''}
      </div>
    </div>
  </section>

  <section class="seo-body-section">
    <div class="seo-container">
      <section class="ml-section cp-proof-grid" aria-label="Key benefits">
        ${page.proof.map((item) => `<article class="cp-card"><div class="cp-metric">${escapeHtml(item.metric)}</div><p>${escapeHtml(item.desc)}</p></article>`).join('\n        ')}
      </section>

      <section class="seo-section-block ml-section" aria-labelledby="persona-models-heading">
        <h2 id="persona-models-heading">${escapeHtml(page.tableHeading)}</h2>
        <p class="ml-section-intro">${escapeHtml(page.tableIntro)}</p>
        ${renderVariantTableHtml(tableSpec, entries)}
      </section>

      ${renderTokenMixHtml(mixData, { heading: page.mixHeading, intro: page.mixIntro })}

      <section class="seo-section-block ml-section" aria-labelledby="persona-highlights-heading">
        <h2 id="persona-highlights-heading">${escapeHtml(page.highlightsHeading)}</h2>
        <div class="cp-grid-2">
          ${page.highlights.map((item) => `<article class="cp-card"><span class="cp-tag">${escapeHtml(item.tag)}</span><h3>${escapeHtml(item.heading)}</h3><p>${escapeHtml(item.body)}</p></article>`).join('\n          ')}
        </div>
      </section>

      <section class="seo-section-block ml-snippets" aria-labelledby="persona-snippets-heading">
        <h2 id="persona-snippets-heading">${escapeHtml(page.snippetsHeading)}</h2>
        <p class="ml-section-intro">${escapeHtml(page.snippetsIntro)}</p>
        ${renderSnippetsHtml(page.snippets, page.snippetsHeading)}
      </section>

      ${renderFaqSection(page.faq, 'persona-faq-heading')}
      ${renderRelatedCards(page.relatedHeading, page.related)}

      <section class="seo-cta-box" aria-label="Get started on Malibu">
        <div class="seo-cta-copy">
          <h2>${escapeHtml(bottomCta.title)}</h2>
          <p>${escapeHtml(bottomCta.body)}</p>
        </div>
        <div class="seo-cta-actions">
          <a href="${attr(bottomCta.primary.href)}" class="seo-btn-primary">${escapeHtml(bottomCta.primary.label)} &rarr;</a>
          <a href="${attr(bottomCta.secondary.href)}" class="seo-btn-ghost">${escapeHtml(bottomCta.secondary.label)}</a>
        </div>
      </section>

      ${renderLandingClusterNavHtml(page.slug, { heading: 'Explore Malibu guides' })}
    </div>
  </section>`;

  return applyShell(shellHtml, {
    canonicalUrl,
    pageTitle,
    description: page.description,
    image: `${SITE}/images/brand/og-card.jpg?v=4`,
    mainInner,
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        name: page.title,
        description: page.description,
        url: canonicalUrl,
        dateModified: PERSONA_UPDATED,
        isPartOf: { '@type': 'WebSite', name: 'Malibu', url: `${SITE}/` },
      },
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Malibu', item: `${SITE}/` },
          { '@type': 'ListItem', position: 2, name: page.breadcrumb, item: canonicalUrl },
        ],
      },
      {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: page.faq.map((item) => ({
          '@type': 'Question',
          name: item.q,
          acceptedAnswer: { '@type': 'Answer', text: item.a },
        })),
      },
    ],
  });
}

/** Writes dist/<slug>/index.html for every persona page; returns the routes. */
export function compilePersonaPages({ distDir, catalog, shellHtml, memberTiers = null, pages = PERSONA_PAGES, warn = console.warn }) {
  const routes = [];
  for (const page of pages) {
    const html = renderPersonaPageHtml({ shellHtml, page, catalog, memberTiers, warn });
    const dir = join(distDir, page.slug);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'index.html'), html);
    routes.push(personaPageHref(page.slug));
  }
  return routes;
}
