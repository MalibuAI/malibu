#!/usr/bin/env node
/**
 * Unified Malibu News & Announcement CLI + Sync Tool.
 *
 * Single source of truth: public/news.json
 * Syncs:
 *   - Prerendered top coral banner across every page in PUBLIC_HTML_PAGES
 *   - src/generated/news-fallback.mjs (offline/SSR runtime defaults)
 *   - public/announcements.json & public/whats-new.json (backwards-compat feeds)
 *
 * Commands:
 *   npm run news:validate [-- --feed-only]
 *   npm run news:sync
 *   npm run news:banner -- <id>
 *   npm run news:add -- --title "..." --summary "..." --cta-url "/plans/" [options]
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  NEWS_SCHEMA_VERSION,
  VALID_SURFACES,
  deriveLegacyAnnouncements,
  deriveLegacyWhatsNew,
  syncBannerInHtml,
  validateNewsFeed,
} from '../src/news-feed.mjs';

const DEFAULT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Every generated post page (npm run blog:build), so a new post needs no edit here.
const BLOG_POST_PAGES = readdirSync(join(DEFAULT_ROOT, 'blog'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => `blog/${entry.name}/index.html`)
  .filter((rel) => existsSync(join(DEFAULT_ROOT, rel)))
  .sort();

export const PUBLIC_HTML_PAGES = Object.freeze([
  'index.html',
  'models/index.html',
  'models/detail/index.html',
  'plans/index.html',
  'verify/index.html',
  'api-reference/index.html',
  'affiliate/index.html',
  'network/index.html',
  'host/index.html',
  'host/troubleshoot/index.html',
  'blog/index.html',
  ...BLOG_POST_PAGES,
  'vs/index.html',
  'vs/maple/index.html',
  'vs/boundless/index.html',
  'vs/cloud-apis/index.html',
  'vs/venice/index.html',
  'vs/openrouter/index.html',
  'vs/unrestrictable/index.html',
  'vs/near-ai/index.html',
  'vs/character-ai-api/index.html',
  'vs/featherless/index.html',
  'vs/nanogpt/index.html',
  'vs/openscale/index.html',
  'vs/baudwell/index.html',
  'uncensored/shell/index.html',
  'privacy/index.html',
  'terms/index.html',
  'partners/terms/index.html',
  'trust/index.html',
]);

export function slugifyId(title, date) {
  const stem = String(title || 'news')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56);
  const suffix = String(date || new Date().toISOString().slice(0, 10)).slice(0, 10);
  return `${stem || 'announcement'}-${suffix}`.slice(0, 80);
}

export function renderFallbackModule(feed) {
  return [
    '// Auto-generated from public/news.json by scripts/malibu-news.mjs sync.',
    '// Do not edit by hand; run `npm run news:sync` after modifying public/news.json.',
    `export const DEFAULT_NEWS_FEED = Object.freeze(${JSON.stringify(feed, null, 2)});`,
    '',
  ].join('\n');
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function writeIfChanged(path, content) {
  const existing = existsSync(path) ? readFileSync(path, 'utf8') : null;
  if (existing === content) return false;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, 'utf8');
  return true;
}

function parseFlags(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') continue;
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    const eqIdx = arg.indexOf('=');
    if (eqIdx !== -1) {
      flags[arg.slice(2, eqIdx)] = arg.slice(eqIdx + 1);
      continue;
    }
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags[key] = next;
      i += 1;
    } else {
      flags[key] = true;
    }
  }
  return { positional, flags };
}

function usageText() {
  return [
    'Malibu Unified News CLI',
    '',
    'Usage:',
    '  node scripts/malibu-news.mjs validate [--feed-only] [--root <dir>]',
    '  node scripts/malibu-news.mjs sync [--root <dir>]',
    '  node scripts/malibu-news.mjs banner <id> [--keep-order] [--root <dir>]',
    '  node scripts/malibu-news.mjs add --title "..." --summary "..." --cta-url "/plans/" [options]',
    '',
    'Add options:',
    '  --id <slug>          Unique kebab-case ID (auto-generated from title + date if omitted)',
    '  --date <YYYY-MM-DD>  ISO date (defaults to today UTC)',
    '  --badge <BADGE>      NEW | PRICING | MODEL | UPGRADE | LIVE | SECURITY | MAC APP (default: NEW)',
    '  --cta-label <label>  Button/link CTA label (default: Learn more)',
    '  --cta-url <url>      Safe relative path (/plans/) or https://malibu.tech/... URL',
    '  --banner-text <text> Optional short 1-liner for the malibu.tech coral top bar',
    '  --price-pill <text>  Optional pill badge (e.g. "$0.014 / 1M")',
    '  --surfaces <csv>     Comma-separated subset of web_banner,console,macos_app (default: all)',
    '  --pin                Promote this item as the active pinned_banner',
    '  --json <json|->      Read item JSON object from argument or stdin (-)',
    '  --dry-run            Validate without writing files',
  ].join('\n');
}

export function syncTargets(root, feed) {
  const changed = [];
  const fallbackPath = join(root, 'src', 'generated', 'news-fallback.mjs');
  if (writeIfChanged(fallbackPath, renderFallbackModule(feed))) {
    changed.push('src/generated/news-fallback.mjs');
  }

  const announcementsPath = join(root, 'public', 'announcements.json');
  if (writeIfChanged(announcementsPath, `${JSON.stringify(deriveLegacyAnnouncements(feed), null, 2)}\n`)) {
    changed.push('public/announcements.json');
  }

  const whatsNewPath = join(root, 'public', 'whats-new.json');
  if (writeIfChanged(whatsNewPath, `${JSON.stringify(deriveLegacyWhatsNew(feed), null, 2)}\n`)) {
    changed.push('public/whats-new.json');
  }

  for (const rel of PUBLIC_HTML_PAGES) {
    const abs = join(root, rel);
    if (!existsSync(abs)) continue;
    const before = readFileSync(abs, 'utf8');
    const after = syncBannerInHtml(before, feed);
    if (after !== before) {
      writeFileSync(abs, after, 'utf8');
      changed.push(rel);
    }
  }
  return changed;
}

export function checkSyncDrift(root, feed) {
  const drifted = [];
  const expectedFallback = renderFallbackModule(feed);
  const fallbackPath = join(root, 'src', 'generated', 'news-fallback.mjs');
  if (!existsSync(fallbackPath) || readFileSync(fallbackPath, 'utf8') !== expectedFallback) {
    drifted.push('src/generated/news-fallback.mjs');
  }

  const expectedAnnouncements = `${JSON.stringify(deriveLegacyAnnouncements(feed), null, 2)}\n`;
  const announcementsPath = join(root, 'public', 'announcements.json');
  if (!existsSync(announcementsPath) || readFileSync(announcementsPath, 'utf8') !== expectedAnnouncements) {
    drifted.push('public/announcements.json');
  }

  const expectedWhatsNew = `${JSON.stringify(deriveLegacyWhatsNew(feed), null, 2)}\n`;
  const whatsNewPath = join(root, 'public', 'whats-new.json');
  if (!existsSync(whatsNewPath) || readFileSync(whatsNewPath, 'utf8') !== expectedWhatsNew) {
    drifted.push('public/whats-new.json');
  }

  for (const rel of PUBLIC_HTML_PAGES) {
    const abs = join(root, rel);
    if (!existsSync(abs)) continue;
    const current = readFileSync(abs, 'utf8');
    if (syncBannerInHtml(current, feed) !== current) {
      drifted.push(rel);
    }
  }
  return drifted;
}

function buildAddedItem(flags, feed, today) {
  if (flags.json !== undefined) {
    const raw = flags.json === '-' ? readFileSync(0, 'utf8') : String(flags.json);
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('--json payload must be a JSON object.');
    }
    return parsed;
  }

  const title = typeof flags.title === 'string' ? flags.title.trim() : '';
  const summary = typeof flags.summary === 'string' ? flags.summary.trim() : '';
  const ctaUrl = typeof (flags['cta-url'] ?? flags.href) === 'string'
    ? String(flags['cta-url'] ?? flags.href).trim()
    : '';
  if (!title || !summary || !ctaUrl) {
    throw new Error('add requires --title, --summary, and --cta-url (or --json).');
  }

  const date = typeof flags.date === 'string' ? flags.date.trim() : today;
  const baseId = typeof flags.id === 'string' ? flags.id.trim() : slugifyId(title, date);
  let id = baseId;
  const existingIds = new Set((feed.items || []).map((item) => item.id));
  if (!flags.id && existingIds.has(id)) {
    let n = 2;
    while (existingIds.has(`${baseId.slice(0, 74)}-${n}`)) n += 1;
    id = `${baseId.slice(0, 74)}-${n}`;
  }

  const surfaces = typeof flags.surfaces === 'string'
    ? flags.surfaces.split(',').map((s) => s.trim()).filter(Boolean)
    : [...VALID_SURFACES];
  const pin = Boolean(flags.pin || flags.pinned);
  if (pin && !surfaces.includes('web_banner')) surfaces.unshift('web_banner');

  const item = {
    id,
    date,
    title,
    summary,
    badge: String(flags.badge || 'NEW').trim().toUpperCase(),
    cta_label: String(flags['cta-label'] || flags.cta || 'Learn more').trim(),
    cta_url: ctaUrl,
    ...(flags['banner-text'] ? { banner_text: String(flags['banner-text']).trim() } : {}),
    pinned_banner: pin,
    surfaces,
    ...(flags['price-pill'] || flags.pill ? { price_pill: String(flags['price-pill'] || flags.pill).trim() } : {}),
  };
  return item;
}

export function runCli(argv = process.argv.slice(2), { stdout = console.log, stderr = console.error } = {}) {
  const { positional, flags } = parseFlags(argv);
  const cmd = positional[0] || 'help';
  if (cmd === 'help' || flags.help) {
    stdout(usageText());
    return 0;
  }

  const root = resolve(typeof flags.root === 'string' ? flags.root : DEFAULT_ROOT);
  const feedPath = join(root, 'public', 'news.json');
  if (!existsSync(feedPath)) {
    stderr(`malibu-news: missing ${feedPath}`);
    return 1;
  }

  const feed = readJson(feedPath);
  const today = new Date().toISOString().slice(0, 10);

  if (cmd === 'validate') {
    const res = validateNewsFeed(feed);
    if (!res.ok) {
      stderr('malibu-news validate FAILED:');
      for (const err of res.errors) stderr(`  - ${err}`);
      return 1;
    }
    if (!flags['feed-only'] && !flags['skip-sync']) {
      const drifted = checkSyncDrift(root, feed);
      if (drifted.length) {
        stderr('malibu-news validate FAILED (sync drift — run `npm run news:sync`):');
        for (const rel of drifted) stderr(`  - ${rel}`);
        return 1;
      }
    }
    stdout(`malibu-news: public/news.json valid (${feed.items.length} items, all surfaces synced).`);
    return 0;
  }

  if (cmd === 'sync') {
    const res = validateNewsFeed(feed);
    if (!res.ok) {
      stderr('malibu-news sync FAILED validation:');
      for (const err of res.errors) stderr(`  - ${err}`);
      return 1;
    }
    const changed = syncTargets(root, feed);
    stdout(`malibu-news sync complete (${changed.length} file(s) updated).`);
    return 0;
  }

  if (cmd === 'banner') {
    const targetId = positional[1] || (typeof flags.id === 'string' ? flags.id.trim() : '');
    if (!targetId) {
      stderr('malibu-news banner requires an item id (`npm run news:banner -- <id>`).');
      return 1;
    }
    const idx = (feed.items || []).findIndex((item) => item.id === targetId);
    if (idx === -1) {
      stderr(`malibu-news banner: item "${targetId}" not found in public/news.json.`);
      return 1;
    }
    const updatedItems = feed.items.map((item, i) => {
      if (i !== idx) return { ...item, pinned_banner: false };
      const surfaces = Array.isArray(item.surfaces) ? [...item.surfaces] : ['web_banner'];
      if (!surfaces.includes('web_banner')) surfaces.unshift('web_banner');
      return { ...item, pinned_banner: true, surfaces };
    });
    if (!flags['keep-order'] && idx > 0) {
      const [promoted] = updatedItems.splice(idx, 1);
      updatedItems.unshift(promoted);
    }
    const nextFeed = {
      schema_version: NEWS_SCHEMA_VERSION,
      updated_at: today,
      items: updatedItems,
    };
    const res = validateNewsFeed(nextFeed);
    if (!res.ok) {
      stderr('malibu-news banner FAILED validation:');
      for (const err of res.errors) stderr(`  - ${err}`);
      return 1;
    }
    if (!flags['dry-run']) {
      writeFileSync(feedPath, `${JSON.stringify(nextFeed, null, 2)}\n`, 'utf8');
      const changed = syncTargets(root, nextFeed);
      stdout(`malibu-news: pinned "${targetId}" as active coral banner (${changed.length} synced file(s) updated).`);
    } else {
      stdout(`malibu-news [dry-run]: would pin "${targetId}".`);
    }
    return 0;
  }

  if (cmd === 'add') {
    let newItem;
    try {
      newItem = buildAddedItem(flags, feed, today);
    } catch (err) {
      stderr(`malibu-news add: ${err.message}`);
      return 1;
    }
    const pin = Boolean(newItem.pinned_banner);
    const prevItems = (feed.items || []).map((item) => (pin ? { ...item, pinned_banner: false } : item));
    const nextFeed = {
      schema_version: NEWS_SCHEMA_VERSION,
      updated_at: newItem.date ? String(newItem.date).slice(0, 10) : today,
      items: [newItem, ...prevItems],
    };
    const res = validateNewsFeed(nextFeed);
    if (!res.ok) {
      stderr('malibu-news add FAILED validation:');
      for (const err of res.errors) stderr(`  - ${err}`);
      return 1;
    }
    if (!flags['dry-run']) {
      writeFileSync(feedPath, `${JSON.stringify(nextFeed, null, 2)}\n`, 'utf8');
      const changed = syncTargets(root, nextFeed);
      stdout(`malibu-news: added "${newItem.id}" (${changed.length} synced file(s) updated).`);
    } else {
      stdout(`malibu-news [dry-run]: "${newItem.id}" passed validation.`);
    }
    return 0;
  }

  stderr(`malibu-news: unknown command "${cmd}".`);
  stderr(usageText());
  return 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  process.exitCode = runCli();
}
