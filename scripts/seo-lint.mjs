#!/usr/bin/env node
/**
 * Deterministic lint & No-AI-Slop quality gate for /uncensored/ (and future SEO content/).
 *
 * Exits non-zero if any Markdown page violates frontmatter schema, minimum depth,
 * Malibu brand naming rules, zero-internal-leak rules, or AI-slop rules.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT_DIR = join(ROOT, 'content');

const REQUIRED_KEYS = ['title', 'description', 'directAnswer', 'updated', 'verifiedAt', 'breadcrumb', 'faq'];
const ALLOWED_LINK_RE = /^(\/uncensored\/|\/models\/|\/plans\/|\/verify\/|\/console\/|\/docs|\/vs\/|\/blog\/|\/host\/|\/affiliate\/|\/network\/|\/privacy\/|\/terms\/)/;

const BANNED_SLOP_RE = /\b(delve|tapestry|testament|landscape|paradigm|synergy|unlock|elevate|unleash|beacon|cornerstone|revolutionize|game-changer|game-changing|cutting-edge|state-of-the-art|next-generation|bleeding-edge|seamless|seamlessly|robust|leverage|utilize|holistic|groundbreaking|transformative)\b/gi;
const NEGATIVE_PARALLELISM_RE = /\b(it['’]?s not just\b[^.\n]{1,60}\bit['’]?s\b|\bnot just\b[^.\n]{1,60}\bbut rather\b|\bmore than just\b[^.\n]{1,40}[;,]?\s+it['’]?s\b)/gi;
const INTERNAL_LEAK_RE = /\bstreamvc\b|docs-internal|\/Users\//i;
const WHOLESALE_PASS_RE = /\bWholesale Pass\b/i;
const STALE_TDX_RE = /live Intel TDX cutover[^\n]*pending|TDX cutover pending/i;
const UNCENSORED_SECTION_EXCLUDED_RE = /\b(upstream|reseller|venice|phala|chutes|openrouter)\b/gi;

function stripWrappingQuotes(value) {
  const s = value.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1).replace(/\\"/g, '"').replace(/\\'/g, "'");
  }
  return s;
}

/**
 * Parses YAML-like frontmatter (`key: value` + JSON arrays/objects on single lines).
 */
export function parseSeoMarkdown(raw) {
  const text = String(raw || '').replace(/^\uFEFF/, '');
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return { meta: {}, body: text, rawFrontmatter: '' };
  }
  const rawFrontmatter = match[1];
  const body = match[2];
  const meta = {};

  for (const line of rawFrontmatter.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const colonIdx = line.indexOf(':');
    if (colonIdx <= 0) continue;
    const key = line.slice(0, colonIdx).trim();
    const rawVal = line.slice(colonIdx + 1).trim();
    if (!rawVal) {
      meta[key] = '';
      continue;
    }
    if (rawVal.startsWith('[') || rawVal.startsWith('{')) {
      try {
        meta[key] = JSON.parse(rawVal);
        continue;
      } catch (err) {
        meta[key] = rawVal;
        meta[`__invalid_json_${key}`] = err.message;
        continue;
      }
    }
    meta[key] = stripWrappingQuotes(rawVal);
  }

  return { meta, body, rawFrontmatter };
}

function countProseWords(body) {
  const stripped = String(body || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/[#>*`|_\-\[\]()]/g, ' ');
  const tokens = stripped.trim().split(/\s+/).filter(Boolean);
  return tokens.length;
}

/**
 * Validates one Markdown SEO document and returns an array of issues.
 */
export function lintSeoDocument({ filePath, content, nowMs = Date.now(), checkFreshness = true }) {
  const issues = [];
  const normPath = String(filePath || '').replace(/\\/g, '/');
  const { meta, body, rawFrontmatter } = parseSeoMarkdown(content);

  if (!rawFrontmatter) {
    issues.push({ rule: 'frontmatter', message: 'Missing YAML frontmatter block delimited by ---.' });
    return issues;
  }

  for (const key of REQUIRED_KEYS) {
    if (meta[`__invalid_json_${key}`]) {
      issues.push({ rule: `frontmatter-${key}`, message: `Invalid JSON in frontmatter ${key}: ${meta[`__invalid_json_${key}`]}` });
    } else if (meta[key] == null || meta[key] === '') {
      issues.push({ rule: `frontmatter-${key}`, message: `Missing required frontmatter key "${key}".` });
    }
  }

  if (typeof meta.title === 'string' && (meta.title.length < 15 || meta.title.length > 90)) {
    issues.push({ rule: 'title-length', message: `title length ${meta.title.length} outside [15, 90].` });
  }
  if (typeof meta.description === 'string' && (meta.description.length < 60 || meta.description.length > 170)) {
    issues.push({ rule: 'description-length', message: `description length ${meta.description.length} outside [60, 170].` });
  }
  if (typeof meta.directAnswer === 'string' && (meta.directAnswer.length < 40 || meta.directAnswer.length > 340)) {
    issues.push({ rule: 'direct-answer-length', message: `directAnswer length ${meta.directAnswer.length} outside [40, 340].` });
  }
  if (meta.updated) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(meta.updated))) {
      issues.push({ rule: 'updated-format', message: `updated "${meta.updated}" must match YYYY-MM-DD.` });
    } else {
      const updatedAgeDays = (nowMs - Date.parse(`${meta.updated}T00:00:00Z`)) / 86400_000;
      if (updatedAgeDays < -1) {
        issues.push({ rule: 'updated-future', message: `updated "${meta.updated}" cannot be in the future.` });
      }
    }
  }

  if (meta.verifiedAt) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(meta.verifiedAt))) {
      issues.push({ rule: 'verifiedAt-format', message: `verifiedAt "${meta.verifiedAt}" must match YYYY-MM-DD.` });
    } else {
      const ageDays = (nowMs - Date.parse(`${meta.verifiedAt}T00:00:00Z`)) / 86400_000;
      if (ageDays < -1) {
        issues.push({ rule: 'verifiedAt-future', message: `verifiedAt "${meta.verifiedAt}" cannot be in the future.` });
      } else if (checkFreshness && ageDays > 45) {
        issues.push({ rule: 'verifiedAt-stale', message: `verifiedAt "${meta.verifiedAt}" is ${Math.floor(ageDays)} days old (max 45 days).` });
      }
    }
  }

  if (meta.faq !== undefined) {
    if (!Array.isArray(meta.faq) || meta.faq.length < 2) {
      issues.push({ rule: 'faq-array', message: 'faq must be a JSON array with at least 2 { q, a } entries.' });
    } else {
      for (const [idx, item] of meta.faq.entries()) {
        if (!item || typeof item.q !== 'string' || !item.q.trim() || typeof item.a !== 'string' || !item.a.trim()) {
          issues.push({ rule: 'faq-item', message: `faq[${idx}] must have non-empty string q and a.` });
        }
      }
    }
  }

  if (meta.related !== undefined) {
    if (!Array.isArray(meta.related)) {
      issues.push({ rule: 'related-array', message: 'related must be a JSON array of { href, title, description }.' });
    } else {
      for (const [idx, item] of meta.related.entries()) {
        if (!item || typeof item.href !== 'string' || !ALLOWED_LINK_RE.test(item.href)) {
          issues.push({ rule: 'related-href', message: `related[${idx}].href "${item?.href}" must be an internal site path.` });
        }
        if (!item || typeof item.title !== 'string' || !item.title.trim()) {
          issues.push({ rule: 'related-title', message: `related[${idx}].title must be a non-empty string.` });
        }
      }
    }
  }

  if (meta.ctaHref !== undefined && meta.ctaHref !== '') {
    if (typeof meta.ctaHref !== 'string' || !ALLOWED_LINK_RE.test(meta.ctaHref)) {
      issues.push({ rule: 'ctaHref', message: `ctaHref "${meta.ctaHref}" must be an internal site path.` });
    }
  }

  const proseWithoutCode = `${meta.title || ''}\n${meta.description || ''}\n${meta.directAnswer || ''}\n${JSON.stringify(meta.faq || '')}\n${body.replace(/```[\s\S]*?```/g, ' ')}`;

  if (/[\u2014\u2013]/.test(content)) {
    issues.push({ rule: 'no-em-en-dash', message: 'Em dash (—) and en dash (–) are banned; use colons, commas, parentheses, or ASCII hyphens.' });
  }
  if (/[\u2018\u2019\u201C\u201D]/.test(content)) {
    issues.push({ rule: 'ascii-quotes', message: 'Smart curly quotes are banned; use straight ASCII quotes.' });
  }
  if (WHOLESALE_PASS_RE.test(content)) {
    issues.push({ rule: 'brand-naming', message: 'Banned phrase "Wholesale Pass"; always use "Malibu Plans" (Starter, Builder, Pro, Max Plan).' });
  }
  if (INTERNAL_LEAK_RE.test(content)) {
    issues.push({ rule: 'internal-leak', message: 'Internal term detected (streamvc / docs-internal / local home path).' });
  }
  const macProviderStripped = content.replace(/X-MacProvider-Conversation/g, '');
  if (/\bMacProvider\b/i.test(macProviderStripped)) {
    issues.push({ rule: 'internal-name', message: 'Never write "MacProvider" in prose (only X-MacProvider-Conversation header where relevant).' });
  }
  if (STALE_TDX_RE.test(content)) {
    issues.push({ rule: 'stale-tdx', message: 'Stale TDX cutover copy detected; Intel TDX is live at api.malibu.tech (/verify/).' });
  }
  if (normPath.includes('/uncensored/')) {
    const excludedMatch = proseWithoutCode.match(UNCENSORED_SECTION_EXCLUDED_RE);
    if (excludedMatch) {
      issues.push({ rule: 'excluded-terms', message: `Excluded supplier/competitor term in prose: ${[...new Set(excludedMatch)].join(', ')}` });
    }
  }

  const slopMatches = proseWithoutCode.match(BANNED_SLOP_RE);
  if (slopMatches) {
    issues.push({ rule: 'no-ai-slop', message: `Banned AI-slop word(s): ${[...new Set(slopMatches.map((m) => m.toLowerCase()))].join(', ')}` });
  }
  const negMatches = proseWithoutCode.match(NEGATIVE_PARALLELISM_RE);
  if (negMatches) {
    issues.push({ rule: 'no-ai-slop-cadence', message: `Banned negative-parallelism cadence: "${negMatches[0]}"` });
  }

  const words = countProseWords(body);
  if (words < 350) {
    issues.push({ rule: 'depth-word-count', message: `Body word count is ${words}; minimum 350 words required to avoid thin pages.` });
  }

  return issues;
}

export function collectMarkdownFiles(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...collectMarkdownFiles(full));
    } else if (entry.endsWith('.md')) {
      out.push(full);
    }
  }
  return out.sort();
}

export function lintAllSeoDocs({ rootDir = ROOT, contentDir, nowMs = Date.now() } = {}) {
  const targetDir = contentDir || join(rootDir, 'content');
  const files = collectMarkdownFiles(targetDir);
  const results = [];
  let totalIssues = 0;
  for (const file of files) {
    const content = readFileSync(file, 'utf8');
    const rel = relative(rootDir, file).replace(/\\/g, '/');
    const issues = lintSeoDocument({ filePath: rel, content, nowMs });
    totalIssues += issues.length;
    results.push({ file: rel, issues });
  }
  return { files, results, totalIssues };
}

function main() {
  const { files, results, totalIssues } = lintAllSeoDocs();
  if (!files.length) {
    console.error(`seo:lint failed: no Markdown files found under ${CONTENT_DIR}`);
    process.exit(1);
  }
  for (const { file, issues } of results) {
    if (!issues.length) {
      console.log(`seo:lint ok: ${file}`);
      continue;
    }
    for (const issue of issues) {
      console.error(`seo:lint FAIL [${file}] (${issue.rule}): ${issue.message}`);
    }
  }
  if (totalIssues > 0) {
    console.error(`seo:lint failed with ${totalIssues} error(s) across ${files.length} file(s).`);
    process.exit(1);
  }
  console.log(`seo:lint passed: ${files.length} file(s), 0 errors.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
