#!/usr/bin/env node
/**
 * Unified post-build XML sitemap generator for Malibu (emits ONLY to dist/).
 *
 * Writes:
 *   dist/sitemap.xml        (<sitemapindex>)
 *   dist/sitemap-core.xml
 *   dist/sitemap-models.xml
 *   dist/sitemap-vs.xml
 *   dist/sitemap-blog.xml
 *   dist/sitemap-uncensored.xml
 *   dist/sitemap-docs.xml
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { MODEL_LANDING_PAGES, MODEL_LANDING_UPDATED } from '../src/model-landing-data.mjs';
import { CLUSTER_UPDATED as CODING_PLAN_UPDATED, CODING_PLAN_SLUG } from '../src/comparison-cluster-data.mjs';
import { PERSONA_PAGES, PERSONA_UPDATED } from '../src/persona-pages-data.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE = 'https://malibu.tech';

export const CORE_ROUTES = [
  '/',
  '/models/',
  '/plans/',
  '/unlimited/',
  '/zh/',
  '/zh/plans/',
  '/zh/unlimited/',
  '/zh/uncensored/',
  '/es/',
  '/es/plans/',
  '/es/unlimited/',
  '/es/uncensored/',
  '/pt/',
  '/pt/plans/',
  '/pt/unlimited/',
  '/pt/uncensored/',
  '/tr/',
  '/tr/plans/',
  '/tr/unlimited/',
  '/tr/uncensored/',
  '/vi/',
  '/vi/plans/',
  '/vi/unlimited/',
  '/vi/uncensored/',
  '/id/',
  '/id/plans/',
  '/id/unlimited/',
  '/id/uncensored/',
  '/verify/',
  '/api-reference/',
  '/affiliate/',
  '/ambassadors/',
  '/passes/',
  '/partners/',
  '/partners/terms/',
  '/network/',
  '/host/',
  '/blog/',
  '/vs/',
  '/trust/',
  '/privacy/',
  '/terms/',
];

const escXml = (s = '') =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

export function renderUrlset(entries) {
  const rows = entries.map((entry) => {
    const loc = typeof entry === 'string' ? entry : entry.loc;
    const lastmod = typeof entry === 'object' && entry.lastmod ? `\n    <lastmod>${escXml(entry.lastmod)}</lastmod>` : '';
    return `  <url>\n    <loc>${escXml(loc)}</loc>${lastmod}\n  </url>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join('\n')}\n</urlset>\n`;
}

export function renderSitemapIndex(sitemapUrls) {
  const rows = sitemapUrls.map((loc) => `  <sitemap>\n    <loc>${escXml(loc)}</loc>\n  </sitemap>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join('\n')}\n</sitemapindex>\n`;
}

function collectDirHtmlSlugs(dir, skip = new Set()) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !skip.has(entry.name))
    .filter((entry) => existsSync(join(dir, entry.name, 'index.html')))
    .map((entry) => entry.name)
    .sort();
}

function parseBlogFrontmatterDate(mdPath) {
  if (!existsSync(mdPath)) return null;
  const raw = readFileSync(mdPath, 'utf8');
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return null;
  const fm = m[1];
  if (/^draft:\s*true\s*$/m.test(fm)) return null;
  const updated = fm.match(/^updated:\s*(\d{4}-\d{2}-\d{2})/m)?.[1];
  const date = fm.match(/^date:\s*(\d{4}-\d{2}-\d{2})/m)?.[1];
  return updated || date || null;
}

function extractCanonicalHref(html) {
  const m = String(html || '').match(
    /<link\b[^>]*\brel=["']canonical["'][^>]*\bhref=["']([^"']+)["'][^>]*>|<link\b[^>]*\bhref=["']([^"']+)["'][^>]*\brel=["']canonical["'][^>]*>/i,
  );
  return (m?.[1] || m?.[2] || '').trim();
}

function normalizeDocPath(pathname) {
  return String(pathname || '').replace(/\.html$/i, '').replace(/\/+$/, '') || '/';
}

function collectDocsRoutes(docsDir) {
  if (!existsSync(docsDir)) return [];
  const routes = new Set();
  let htmlFilesSeen = 0;
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) {
        if (name === '_mintlify') continue;
        walk(full);
        continue;
      }
      if (name !== 'index.html') continue;
      const html = readFileSync(full, 'utf8');
      if (/http-equiv="refresh"|name="robots"\s+content="noindex/i.test(html)) continue;
      const rel = relative(docsDir, dirname(full)).replace(/\\/g, '/');
      if (!rel || rel === 'guides/index' || rel === '404' || rel.startsWith('_')) continue;
      htmlFilesSeen++;
      const candidateUrl = rel ? `${SITE}/docs/${rel}` : `${SITE}/docs`;
      const canonicalHref = extractCanonicalHref(html);
      if (canonicalHref) {
        try {
          const parsedCanonical = new URL(canonicalHref, candidateUrl);
          const parsedCandidate = new URL(candidateUrl);
          if (
            parsedCanonical.origin !== parsedCandidate.origin
            || normalizeDocPath(parsedCanonical.pathname) !== normalizeDocPath(parsedCandidate.pathname)
          ) {
            console.log(`build-sitemaps: skipped docs alias ${candidateUrl} (canonical: ${parsedCanonical.href})`);
            continue;
          }
          routes.add(candidateUrl);
          continue;
        } catch {
          console.warn(`build-sitemaps: invalid canonical ${canonicalHref} on ${candidateUrl}; keeping route URL`);
        }
      }
      routes.add(candidateUrl);
    }
  };
  walk(docsDir);
  if (htmlFilesSeen > 0 && routes.size === 0) {
    throw new Error(`build-sitemaps: ${htmlFilesSeen} docs HTML files found under ${docsDir}, but 0 canonical routes were emitted`);
  }
  return [...routes].sort();
}

const VERIFIED_MONTHS = {
  january: '01', february: '02', march: '03', april: '04',
  may: '05', june: '06', july: '07', august: '08',
  september: '09', october: '10', november: '11', december: '12',
};

export function parseHtmlDateModified(htmlPath, { fallbackVerified = false } = {}) {
  if (!existsSync(htmlPath)) return null;
  const raw = readFileSync(htmlPath, 'utf8');
  const jsonDate = raw.match(/"dateModified"\s*:\s*"(\d{4}-\d{2}-\d{2})"/)?.[1];
  if (jsonDate) return jsonDate;
  if (!fallbackVerified) return null;
  const verified = raw.match(/<div class="vs-hero-meta">\s*Verified\s+([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})/);
  if (!verified) return null;
  const month = VERIFIED_MONTHS[verified[1].toLowerCase()];
  const day = Number(verified[2]);
  if (!month || day < 1 || day > 31) return null;
  return `${verified[3]}-${month}-${String(day).padStart(2, '0')}`;
}

/**
 * Discovers all indexable URLs across dist/ and returns named sitemap entries.
 * Only attaches <lastmod> where a real source date exists (never synthetic build dates).
 */
export function buildSitemapSets({ distDir, postsDir, contentDir }) {
  const core = CORE_ROUTES.map((route) => ({ loc: `${SITE}${route}` }));

  // Persona landing pages (/coding-agents/, /students/, /founders/, /api-developers/).
  for (const page of PERSONA_PAGES) {
    const htmlPath = join(distDir, page.slug, 'index.html');
    if (!existsSync(htmlPath)) continue;
    if (/<meta\s+name="robots"\s+content="[^"]*noindex/i.test(readFileSync(htmlPath, 'utf8'))) continue;
    core.push({ loc: `${SITE}/${page.slug}/`, lastmod: PERSONA_UPDATED });
  }

  const modelsDir = join(distDir, 'models');
  const modelSlugs = collectDirHtmlSlugs(modelsDir, new Set(['detail']));
  const models = [];
  for (const slug of modelSlugs) {
    const html = readFileSync(join(modelsDir, slug, 'index.html'), 'utf8');
    if (/<meta\s+name="robots"\s+content="[^"]*noindex/i.test(html)) continue;
    models.push({ loc: `${SITE}/models/${encodeURIComponent(slug)}/` });
  }

  const vsSlugs = collectDirHtmlSlugs(join(distDir, 'vs'));
  const vs = vsSlugs.map((slug) => {
    const lastmod = parseHtmlDateModified(join(distDir, 'vs', slug, 'index.html'), { fallbackVerified: true });
    return {
      loc: `${SITE}/vs/${encodeURIComponent(slug)}/`,
      ...(lastmod ? { lastmod } : {}),
    };
  });
  const codingPlanPath = join(distDir, CODING_PLAN_SLUG, 'index.html');
  if (existsSync(codingPlanPath) && !/<meta\s+name="robots"\s+content="[^"]*noindex/i.test(readFileSync(codingPlanPath, 'utf8'))) {
    vs.push({ loc: `${SITE}/${CODING_PLAN_SLUG}/`, lastmod: CODING_PLAN_UPDATED });
  }

  const blogDir = join(distDir, 'blog');
  const blogSlugs = collectDirHtmlSlugs(blogDir, new Set(['posts']));
  const blog = [];
  for (const slug of blogSlugs) {
    const lastmod = postsDir ? parseBlogFrontmatterDate(join(postsDir, `${slug}.md`)) : null;
    blog.push({
      loc: `${SITE}/blog/${encodeURIComponent(slug)}/`,
      ...(lastmod ? { lastmod } : {}),
    });
  }

  const uncensoredDir = join(distDir, 'uncensored');
  const uncensoredContentDir = contentDir ? join(contentDir, 'uncensored') : null;
  const uncensored = [];
  const uncensoredHubHtmlPath = join(uncensoredDir, 'index.html');
  if (existsSync(uncensoredHubHtmlPath)) {
    const hubHtml = readFileSync(uncensoredHubHtmlPath, 'utf8');
    if (!/<meta\s+name="robots"\s+content="[^"]*noindex/i.test(hubHtml)) {
      const lastmod = uncensoredContentDir ? parseBlogFrontmatterDate(join(uncensoredContentDir, 'index.md')) : null;
      uncensored.push({
        loc: `${SITE}/uncensored/`,
        ...(lastmod ? { lastmod } : {}),
      });
    }
  }
  const uncensoredSlugs = collectDirHtmlSlugs(uncensoredDir, new Set(['shell']));
  for (const slug of uncensoredSlugs) {
    const html = readFileSync(join(uncensoredDir, slug, 'index.html'), 'utf8');
    if (/<meta\s+name="robots"\s+content="[^"]*noindex/i.test(html)) continue;
    const lastmod = uncensoredContentDir ? parseBlogFrontmatterDate(join(uncensoredContentDir, `${slug}.md`)) : null;
    uncensored.push({
      loc: `${SITE}/uncensored/${encodeURIComponent(slug)}/`,
      ...(lastmod ? { lastmod } : {}),
    });
  }

  // Model landing pages (/uncensored-deepseek/ ...) belong to the uncensored cluster.
  for (const page of MODEL_LANDING_PAGES) {
    const htmlPath = join(distDir, page.slug, 'index.html');
    if (!existsSync(htmlPath)) continue;
    if (/<meta\s+name="robots"\s+content="[^"]*noindex/i.test(readFileSync(htmlPath, 'utf8'))) continue;
    uncensored.push({ loc: `${SITE}/${page.slug}/`, lastmod: MODEL_LANDING_UPDATED });
  }

  const docs = collectDocsRoutes(join(distDir, 'docs')).map((loc) => ({ loc }));
  if (!docs.length) {
    console.warn('build-sitemaps: warning: 0 docs routes discovered under dist/docs; sitemap-docs.xml omitted.');
  }

  return {
    'sitemap-core.xml': core,
    'sitemap-models.xml': models,
    'sitemap-vs.xml': vs,
    'sitemap-blog.xml': blog,
    'sitemap-uncensored.xml': uncensored,
    'sitemap-docs.xml': docs,
  };
}

export function writeSitemaps({ distDir, postsDir, contentDir }) {
  const sets = buildSitemapSets({ distDir, postsDir, contentDir });
  const childUrls = [];
  for (const [filename, entries] of Object.entries(sets)) {
    if (!entries.length) continue;
    writeFileSync(join(distDir, filename), renderUrlset(entries));
    childUrls.push(`${SITE}/${filename}`);
  }
  writeFileSync(join(distDir, 'sitemap.xml'), renderSitemapIndex(childUrls));
  return { childUrls, sets };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const distDir = join(ROOT, 'dist');
  if (!existsSync(distDir)) {
    console.error(`build-sitemaps: missing ${distDir}. Run vite build first.`);
    process.exit(1);
  }
  const { sets } = writeSitemaps({
    distDir,
    postsDir: join(ROOT, 'blog', 'posts'),
    contentDir: join(ROOT, 'content'),
  });
  const counts = Object.entries(sets).map(([k, v]) => `${k}=${v.length}`).join(', ');
  console.log(`build-sitemaps: wrote dist/sitemap.xml (${counts})`);
}
