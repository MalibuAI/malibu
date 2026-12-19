#!/usr/bin/env node
/**
 * Export Mintlify docs to dist/docs for Vercel static hosting at /docs.
 * Uses Mintlify's native --base-path /docs export so client routing, nav state,
 * and assets match the /docs URL prefix without post-export path rewriting.
 */
import { execSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SITE_ORIGIN = 'https://malibu.tech';

function run(cmd, cwd = root) {
  execSync(cmd, { cwd, stdio: 'inherit' });
}

const LOCAL_ORIGIN_URL_PATTERN = 'https?:\\/\\/local\\.(?::\\d+)?(?=[/"\'<\\\\\\s\\)\\]?#]|$)';
const LOCAL_ORIGIN_ESCAPED_PATTERN = 'https?:\\\\\\/\\\\\\/local\\.(?::\\d+)?(?=[\\\\/"\'\\)\\]?#]|$)';

/**
 * Rewrites Mintlify's static exporter placeholder host (`https://local.`)
 * in exported HTML canonicals, OG URLs, and inline metadata to the real
 * production origin (`https://malibu.tech`).
 */
export function rewriteDocsLocalOrigin(html, siteOrigin = SITE_ORIGIN) {
  const origin = String(siteOrigin || SITE_ORIGIN).replace(/\/+$/, '');
  const escapedOrigin = origin.replace(/\//g, '\\/');
  return String(html || '')
    .replace(new RegExp(LOCAL_ORIGIN_URL_PATTERN, 'gi'), origin)
    .replace(new RegExp(LOCAL_ORIGIN_ESCAPED_PATTERN, 'gi'), escapedOrigin);
}

export function patchExportedDocsSeo(html, siteOrigin = SITE_ORIGIN) {
  const origin = String(siteOrigin || SITE_ORIGIN).replace(/\/+$/, '');
  let out = String(html || '');
  out = out.replace(/<link\b[^>]*>/gi, (tag) => {
    const isAlt = /\brel=["']alternate["']/i.test(tag);
    if (!isAlt) return tag;
    if (/\btype=["']text\/markdown["']/i.test(tag)) {
      return '';
    }
    if (/\btype=["']application\/xml["']/i.test(tag) && /\bhref=["']\/docs\/sitemap\.xml["']/i.test(tag)) {
      return tag.replace(/(\bhref=["'])\/docs\/sitemap\.xml(["'])/i, `$1${origin}/sitemap-docs.xml$2`);
    }
    return tag;
  });
  if (/<\/head>/i.test(out)) {
    const tags = [];
    if (!/property=["']og:image["']/i.test(out)) {
      tags.push(
        `<meta data-mint-head property="og:image" content="${origin}/images/brand/og-card.jpg?v=4">`,
        `<meta data-mint-head property="og:image:width" content="1200">`,
        `<meta data-mint-head property="og:image:height" content="630">`,
        `<meta data-mint-head property="og:image:alt" content="Malibu: Unlimited tokens. $29 a month.">`,
      );
    }
    if (!/name=["']twitter:image["']/i.test(out)) {
      tags.push(
        `<meta data-mint-head name="twitter:image" content="${origin}/images/brand/og-card.jpg?v=4">`,
        `<meta data-mint-head name="twitter:image:alt" content="Malibu: Unlimited tokens. $29 a month.">`,
      );
    }
    if (!/name=["']twitter:site["']/i.test(out)) {
      tags.push(`<meta data-mint-head name="twitter:site" content="@malibuonbase">`);
    }
    if (tags.length) {
      out = out.replace(/<\/head>/i, () => `${tags.join('')}</head>`);
    }
  }
  return out;
}

function rewriteExportedHtmlOrigins(dir, siteOrigin = SITE_ORIGIN) {
  for (const name of readdirSync(dir)) {
    const fullPath = join(dir, name);
    if (statSync(fullPath).isDirectory()) {
      rewriteExportedHtmlOrigins(fullPath, siteOrigin);
      continue;
    }
    if (!name.endsWith('.html')) continue;
    const raw = readFileSync(fullPath, 'utf8');
    const updated = patchExportedDocsSeo(rewriteDocsLocalOrigin(raw, siteOrigin), siteOrigin);
    if (updated !== raw) {
      writeFileSync(fullPath, updated);
    }
  }
}

export function assertBasePathExport(dir) {
  const requiredPages = [
    join(dir, 'getting-started', 'introduction', 'index.html'),
    join(dir, 'network', 'metering-and-billing', 'index.html'),
  ];
  for (const pagePath of requiredPages) {
    if (!existsSync(pagePath)) {
      console.error(`Expected exported docs page missing: ${pagePath}`);
      process.exit(1);
    }
    const html = readFileSync(pagePath, 'utf8');
    if (!html.includes('var b="/docs";') || !html.includes('"basePath":"/docs"')) {
      console.error(`Missing /docs basePath metadata in ${pagePath}`);
      process.exit(1);
    }
    if (!html.includes('/docs/_mintlify/') || !html.includes('href="/docs/getting-started/api-key"')) {
      console.error(`Missing /docs asset or nav links in ${pagePath}`);
      process.exit(1);
    }
    if (!/property=["']og:image["']/i.test(html)) {
      console.error(`Missing og:image meta tag in ${pagePath}`);
      process.exit(1);
    }
  }

  const badPatterns = [
    /\/docs\/docs\//,
    /\/docs\/v1\/(?:chat\/completions|responses|messages)/,
    /href=["']\/docs\/sitemap\.xml["']/i,
    /<link\b[^>]*\btype=["']text\/markdown["'][^>]*>/i,
    new RegExp(LOCAL_ORIGIN_URL_PATTERN, 'i'),
    new RegExp(LOCAL_ORIGIN_ESCAPED_PATTERN, 'i'),
  ];
  function scanHtml(currentDir) {
    for (const name of readdirSync(currentDir)) {
      const fullPath = join(currentDir, name);
      if (statSync(fullPath).isDirectory()) {
        scanHtml(fullPath);
        continue;
      }
      if (!name.endsWith('.html')) continue;
      const html = readFileSync(fullPath, 'utf8');
      for (const pattern of badPatterns) {
        if (pattern.test(html)) {
          console.error(`Unexpected docs path pattern ${pattern} in ${fullPath}`);
          process.exit(1);
        }
      }
    }
  }
  scanHtml(dir);
}

function main() {
  const docsDir = join(root, 'docs');
  const distDocs = join(root, 'dist', 'docs');
  const zipPath = join(root, '.tmp-docs-export.zip');

  if (!existsSync(docsDir)) {
    console.error('docs/ directory not found');
    process.exit(1);
  }

  console.log('Exporting Mintlify docs with --base-path /docs...');
  run(`npx --yes mintlify@4.3.161 export --base-path /docs --output ${JSON.stringify(zipPath)}`, docsDir);

  rmSync(distDocs, { recursive: true, force: true });
  mkdirSync(distDocs, { recursive: true });
  run(`unzip -q ${JSON.stringify(zipPath)} -d ${JSON.stringify(distDocs)}`);
  rmSync(zipPath, { force: true });

  rewriteExportedHtmlOrigins(distDocs, SITE_ORIGIN);
  assertBasePathExport(distDocs);

  const llmsPath = join(distDocs, 'llms.txt');
  const llmsEntries = [
    '# Malibu Docs',
    '',
    '## Narrative',
    '- [Litepaper](/docs/litepaper): Why Malibu exists — vision with live/planned labels',
    '',
    '## Ledger',
    '- [Network status](/docs/status): Shipped vs planned ledger',
    '- [Roadmap](/docs/roadmap): Protocol milestones',
    '- [Changelog](/docs/changelog): API and docs changes',
    '',
    '## Evidence (claim validation)',
    '- [Benchmarks & methodology](/docs/network/benchmarks-and-methodology): PoMW evidence scope',
    '- [Pricing comparison](/docs/guides/pricing-comparison): Buyer savings methodology',
    '- [Economics](/docs/guides/economics): 90/10 live vs 70/12/18 planned',
    '- [Provider economics](/docs/guides/provider-economics): Earnings assumptions',
    '- [Threat model](/docs/network/threat-model): Adversary catalog',
    '- [TOPLOC integration](/docs/network/toploc): Planned v1 verification',
    '- [Glossary](/docs/network/glossary): Term definitions',
    '',
    '## Reference',
    '- [Getting started](/docs/getting-started/introduction)',
    '- [Agent-readable onboarding](/docs/getting-started/agent-onboarding): skill at https://get.malibu.tech/skill.md',
    '- [Security & trust model](/docs/network/security)',
    '- [API reference](/docs/api/chat-completions)',
  ].join('\n');

  if (existsSync(llmsPath)) {
    const llms = readFileSync(llmsPath, 'utf8');
    if (!llms.includes('Benchmarks & methodology')) {
      writeFileSync(llmsPath, llms.trimEnd() + '\n\n' + llmsEntries.split('\n').slice(2).join('\n') + '\n');
      console.log('Patched llms.txt with ledger and evidence pages');
    }
  } else {
    writeFileSync(llmsPath, llmsEntries + '\n');
    console.log('Generated llms.txt with ledger and evidence pages');
  }

  console.log(`Docs built at ${distDocs}`);
}

if (
  process.argv[1]
  && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url))
) {
  main();
}
