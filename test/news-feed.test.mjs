import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

import { DEFAULT_ANNOUNCEMENTS, normalizeAnnouncements } from '../src/announcements-data.mjs';
import { canonicalCatalogId, isTeeModelId, listPrice } from '../src/models-data.mjs';
import { UNLIMITED_FUNNEL_CONFIG } from '../src/unlimited-config.mjs';
import { initNewsBanner } from '../src/news-banner.mjs';
import {
  NEWS_SCHEMA_VERSION,
  findForbiddenTerm,
  hasEmOrEnDash,
  hasForbiddenTerms,
  normalizeNewsFeed,
  renderNewsBannerHtml,
  selectConsoleItems,
  selectWebBannerItems,
  sha256Hex,
  syncBannerInHtml,
  validateNewsFeed,
} from '../src/news-feed.mjs';
import {
  LATEST_SEEN_STORAGE_KEY,
  SEEN_STORAGE_KEY,
  buildWhatsNewFeed,
  loadLatestSeenId,
  normalizeChangelog,
  renderWhatsNewList,
  saveLatestSeenId,
  unreadIds,
} from '../src/whats-new.mjs';
import { PUBLIC_HTML_PAGES, checkSyncDrift, runCli } from '../scripts/malibu-news.mjs';

const ROOT = resolve(process.cwd());

test('canonical public/news.json validates, includes Dec 19 updates, and stays synced across all surfaces', () => {
  const feed = JSON.parse(readFileSync(join(ROOT, 'public', 'news.json'), 'utf8'));
  const result = validateNewsFeed(feed);
  assert.equal(result.ok, true, result.errors.join('\n'));
  assert.equal(feed.schema_version, NEWS_SCHEMA_VERSION);
  assert.equal(feed.updated_at, '2027-01-01');
  assert.equal(feed.items.length, 19);
  assert.equal(feed.items[0].date, '2027-01-01');

  const pinned = feed.items.filter((i) => i.pinned_banner);
  assert.equal(pinned.length, 1);
  assert.equal(pinned[0].id, 'daily-free-models-gpt6-luna-2026-12-30');
  assert.equal(pinned[0].cta_url, '/console/?view=limits');
  assert.match(pinned[0].banner_text, /25 free reqs\/day on GPT-6 Luna/);
  // The retired legacy Builder-rate banner must not come back.
  assert.equal(feed.items.some((i) => i.id === 'deepseek-v41-flash-plans-2026-12-09'), false);
  assert.equal(/\$0\.014/.test(JSON.stringify(feed)), false);

  const blob = JSON.stringify(feed);
  assert.equal(hasEmOrEnDash(blob), false);
  assert.equal(hasForbiddenTerms(blob), false);
  assert.equal(/wholesale\s*pass/i.test(blob), false);
  assert.equal(/\$0\.29/.test(blob), false);

  const drifted = checkSyncDrift(ROOT, feed);
  assert.deepEqual(drifted, [], `Sync drift detected in: ${drifted.join(', ')}`);

  // Verify the new Dec 18-19 entries match repo routes, config flags, and catalog metadata.
  assert.equal(existsSync(join(ROOT, 'console', 'tickets', 'index.html')), true);
  assert.equal(existsSync(join(ROOT, 'console', 'connect', 'index.html')), true);
  const unlimitedHtml = readFileSync(join(ROOT, 'unlimited', 'index.html'), 'utf8');
  assert.match(unlimitedHtml, /Malibu Unlimited Plan/);
  assert.match(unlimitedHtml, /\$29 per 30 days/);
  assert.match(unlimitedHtml, /5 concurrent coding-agent streams/);

  assert.equal(UNLIMITED_FUNNEL_CONFIG.pricing.monthlyUsd, 29);
  assert.equal(UNLIMITED_FUNNEL_CONFIG.pricing.concurrentStreamsPerSeat, 5);
  assert.equal(UNLIMITED_FUNNEL_CONFIG.features.model1214Live, true);
  assert.equal(UNLIMITED_FUNNEL_CONFIG.features.imageInputEnabled, true);
  assert.equal(UNLIMITED_FUNNEL_CONFIG.models.standardId, 'deepseek-v4.1-flash-1214');
  assert.equal(UNLIMITED_FUNNEL_CONFIG.models.standardName, 'DeepSeek V4.1 Flash 1214');
  assert.equal(canonicalCatalogId('deepseek-v4.1-flash-1214'), 'deepseek-v4.1-flash-1214');

  const liveSnapshot = JSON.parse(readFileSync(join(ROOT, 'src', 'data', 'live-snapshot.json'), 'utf8'));
  const teeSlug = 'deepseek-v4.1-flash-1214-uncensored-tee';
  assert.equal(isTeeModelId(teeSlug), true);
  const teeRow = liveSnapshot.rateCard?.rows?.[teeSlug];
  assert.equal(teeRow?.prompt_rate_per_mtok, 580000);
  assert.equal(teeRow?.prompt_cache_hit_rate_per_mtok, 82000);
  assert.equal(teeRow?.completion_rate_per_mtok, 1790000);
  const teePrice = listPrice(liveSnapshot.rateCard, teeSlug);
  assert.equal(teePrice?.prompt, '$0.58');
  assert.equal(teePrice?.cached, '$0.082');
  assert.equal(teePrice?.completion, '$1.79');
});

test('every committed HTML page with a prerendered news banner is in PUBLIC_HTML_PAGES', () => {
  const tracked = execFileSync('git', ['ls-files', '*.html'], { cwd: ROOT, encoding: 'utf8' })
    .split('\n')
    .filter((rel) => rel && !rel.startsWith('dist/'));
  const listed = new Set(PUBLIC_HTML_PAGES);
  const missing = tracked.filter((rel) => readFileSync(join(ROOT, rel), 'utf8').includes('data-news-banner') && !listed.has(rel));
  assert.deepEqual(missing, [], 'pages carrying the banner must be listed so news:sync and drift checks cover them');
});

test('all public HTML pages carry prerendered pinned coral banner with zero inline styles', () => {
  const feed = JSON.parse(readFileSync(join(ROOT, 'public', 'news.json'), 'utf8'));
  const pinned = selectWebBannerItems(feed)[0];
  assert.ok(pinned);

  for (const rel of PUBLIC_HTML_PAGES) {
    const html = readFileSync(join(ROOT, rel), 'utf8');
    assert.match(html, /<body\b[^>]*\bhas-news-banner\b/, `${rel} missing body.has-news-banner`);
    assert.match(html, /data-news-banner\b/, `${rel} missing prerendered data-news-banner`);
    assert.ok(html.includes(pinned.text), `${rel} missing pinned banner text`);
    assert.ok(html.includes(`href="${pinned.href}"`), `${rel} missing pinned banner href`);
    assert.equal(html.includes('$0.29 in / $1.19 out'), false, `${rel} still has stale $0.29 banner`);
  }

  const verifyHtml = readFileSync(join(ROOT, 'verify', 'index.html'), 'utf8');
  assert.equal(verifyHtml.match(/\sstyle="/), null);
});

test('pure-JS sha256Hex matches Node crypto and validation catches forbidden copy and em/en dashes', () => {
  for (const sample of ['', 'malibu', 'test', 'hello-world']) {
    const expected = createHash('sha256').update(sample).digest('hex');
    assert.equal(sha256Hex(sample), expected);
  }

  const baseFeed = JSON.parse(readFileSync(join(ROOT, 'public', 'news.json'), 'utf8'));
  const badEmDash = structuredClone(baseFeed);
  badEmDash.items[0].title = 'Launch — today';
  assert.equal(validateNewsFeed(badEmDash).ok, false);

  const badEnDash = structuredClone(baseFeed);
  badEnDash.items[0].summary = 'Save 10–20% on plans.';
  assert.equal(validateNewsFeed(badEnDash).ok, false);

  const badLegacyPlanTerm = structuredClone(baseFeed);
  badLegacyPlanTerm.items[0].summary = `Get a ${['Whole', 'sale Pass'].join('')} today.`;
  assert.equal(validateNewsFeed(badLegacyPlanTerm).ok, false);

  const genericTerms = [
    ['part', 'ner'],
    ['up', 'stream'],
    ['re', 'seller'],
    ['third-', 'party'],
  ].map((p) => p.join(''));
  for (const term of genericTerms) {
    assert.ok(findForbiddenTerm(`Includes ${term} routing`), `Expected ${term} to be rejected`);
  }
  assert.ok(findForbiddenTerm(`See ${['', 'Users', 'dev', 'secret'].join('/')}`));
  assert.ok(findForbiddenTerm(`Connect to ${['10', '0', '1', '50'].join('.')}`));

  const pinnedIdx = baseFeed.items.findIndex((item) => item.pinned_banner);
  const unpinnedIdx = baseFeed.items.findIndex((item) => !item.pinned_banner);

  const badDoublePin = structuredClone(baseFeed);
  badDoublePin.items[unpinnedIdx].pinned_banner = true;
  assert.equal(validateNewsFeed(badDoublePin).ok, false);

  const badSurfacePin = structuredClone(baseFeed);
  badSurfacePin.items[pinnedIdx].surfaces = ['console'];
  assert.equal(validateNewsFeed(badSurfacePin).ok, false);

  const badUrl = structuredClone(baseFeed);
  badUrl.items[0].cta_url = 'https://evil.example/phish';
  assert.equal(validateNewsFeed(badUrl).ok, false);
});

test('surface selectors and runtime normalizers respect surfaces and pinned_banner order', () => {
  const feed = {
    schema_version: 1,
    updated_at: '2026-12-09',
    items: [
      {
        id: 'console-only-item',
        date: '2026-12-09',
        title: 'Console Only Feature',
        summary: 'Only in Console.',
        badge: 'NEW',
        cta_label: 'Open',
        cta_url: '/console/',
        pinned_banner: false,
        surfaces: ['console'],
      },
      {
        id: 'secondary-banner-item',
        date: '2026-12-09',
        title: 'Secondary Banner',
        summary: 'Listed before pinned item in array.',
        badge: 'MODEL',
        cta_label: 'Models',
        cta_url: '/models/',
        pinned_banner: false,
        surfaces: ['web_banner', 'macos_app'],
      },
      {
        id: 'pinned-banner-item',
        date: '2026-12-09',
        title: 'Pinned Banner Title',
        summary: 'Active pinned offer.',
        badge: 'PRICING',
        cta_label: 'See Plans',
        cta_url: '/plans/',
        banner_text: 'Pinned Coral Short Text',
        pinned_banner: true,
        surfaces: ['web_banner', 'console'],
        price_pill: '$0.014 / 1M',
      },
    ],
  };

  const webItems = selectWebBannerItems(feed);
  assert.deepEqual(webItems.map((i) => i.id), ['pinned-banner-item', 'secondary-banner-item']);
  assert.equal(webItems[0].text, 'Pinned Coral Short Text');

  const consoleItems = selectConsoleItems(feed);
  assert.deepEqual(consoleItems.map((i) => i.id), ['console-only-item', 'pinned-banner-item']);

  assert.deepEqual(normalizeAnnouncements(feed), webItems);
  assert.ok(DEFAULT_ANNOUNCEMENTS.length >= 1);

  const normalizedNews = normalizeNewsFeed(feed);
  assert.equal(normalizedNews.length, 3);
});

test('Console drawer normalizer and unread tracking react to new /news.json items', () => {
  const feed = JSON.parse(readFileSync(join(ROOT, 'public', 'news.json'), 'utf8'));
  const normalized = normalizeChangelog(feed, Date.parse('2026-12-21T12:00:00Z'));
  assert.equal(normalized.length, 13);
  assert.equal(normalized[0].feedBadge, 'PRICING');
  assert.equal(normalized[0].pill, 'Up to 12% off');

  const html = renderWhatsNewList(normalized.map((item, i) => ({ ...item, unread: i === 0 })));
  assert.match(html, /whats-new-badge">PRICING</);
  assert.match(html, /whats-new-pill">Up to 12% off</);

  const { items } = buildWhatsNewFeed({ changelog: feed, now: Date.parse('2026-12-21T12:00:00Z') });
  const prevSeen = items.slice(1).map((i) => i.id);
  assert.deepEqual(unreadIds(items, prevSeen), [items[0].id]);

  const storageData = {};
  const storage = {
    getItem: (k) => (k in storageData ? storageData[k] : null),
    setItem: (k, v) => { storageData[k] = String(v); },
  };
  saveLatestSeenId(storage, items[0].id);
  assert.equal(loadLatestSeenId(storage), items[0].id);
  assert.equal(LATEST_SEEN_STORAGE_KEY, 'malibu.console.whats-new.latest.v1');
  assert.equal(SEEN_STORAGE_KEY, 'malibu.console.whats-new.seen.v1');

  const consoleNewsSrc = readFileSync(join(ROOT, 'console', 'whats-new.js'), 'utf8');
  assert.match(consoleNewsSrc, /loadJson\('\/news\.json'\)/);
});

test('initNewsBanner hydrates SSR banner without duplicate nodes and syncs live /news.json', async () => {
  function makeEl(tag) {
    const attrs = new Map();
    const listeners = new Map();
    const classes = new Set();
    const el = {
      tagName: tag.toUpperCase(),
      dataset: {},
      textContent: '',
      hidden: false,
      children: [],
      removed: false,
      classList: {
        add: (...c) => c.forEach((x) => classes.add(x)),
        remove: (...c) => c.forEach((x) => classes.delete(x)),
        contains: (c) => classes.has(c),
      },
      set className(v) {
        classes.clear();
        String(v).split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
      },
      get className() { return [...classes].join(' '); },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      dispatch(type) {
        for (const fn of listeners.get(type) || []) fn({ preventDefault() {} });
      },
      append(...nodes) { this.children.push(...nodes); },
      appendChild(n) { this.children.push(n); return n; },
      prepend(n) { this.children.unshift(n); },
      remove() { this.removed = true; },
      querySelector(sel) {
        if (sel === '[data-news-link]') return link;
        if (sel === '[data-news-badge]') return badge;
        if (sel === '[data-news-text]') return text;
        if (sel === '[data-news-next]') return nextBtn;
        if (sel === '[data-news-close]') return closeBtn;
        return null;
      },
    };
    return el;
  }

  const body = makeEl('body');
  const banner = makeEl('div');
  const link = makeEl('a');
  const badge = makeEl('span');
  const text = makeEl('span');
  const nextBtn = makeEl('button');
  const closeBtn = makeEl('button');
  const storageMap = new Map();

  const doc = {
    body,
    querySelector(sel) {
      if (sel === '[data-nav-pill]') return {};
      if (sel === '[data-news-banner]') return banner;
      return null;
    },
    createElement: makeEl,
    createElementNS: (_ns, tag) => makeEl(tag),
  };
  const win = {
    sessionStorage: {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => storageMap.set(k, String(v)),
    },
    matchMedia: () => ({ matches: true }),
  };

  const liveFeed = {
    schema_version: 1,
    updated_at: '2026-12-09',
    items: [
      {
        id: 'runtime-promo-2026-12-09',
        date: '2026-12-09',
        title: 'Runtime Updated Offer',
        summary: 'Synced from /news.json.',
        badge: 'NEW',
        cta_label: 'Open',
        cta_url: '/plans/',
        banner_text: 'Runtime Synced Banner Text',
        pinned_banner: true,
        surfaces: ['web_banner'],
      },
    ],
  };

  const handle = initNewsBanner({
    doc,
    win,
    fetchFn: async (url) => {
      assert.equal(url, '/news.json');
      return { ok: true, json: async () => liveFeed };
    },
  });
  await handle.syncPromise;
  handle.stopCycle();

  assert.equal(body.children.length, 0, 'Hydrated SSR banner should not prepend a duplicate element');
  assert.equal(body.classList.contains('has-news-banner'), true);
  assert.equal(banner.getAttribute('data-news-id'), 'runtime-promo-2026-12-09');
  assert.equal(badge.textContent, 'NEW');
  assert.equal(text.textContent, 'Runtime Synced Banner Text');
  assert.equal(link.getAttribute('href'), '/plans/');
  assert.equal(nextBtn.hidden, true);

  closeBtn.dispatch('click');
  assert.equal(banner.removed, true);
  assert.equal(body.classList.contains('has-news-banner'), false);
  assert.equal(storageMap.get('malibu_dismissed_news'), 'runtime-promo-2026-12-09');
});

test('malibu-news CLI adds, promotes banner, validates, syncs HTML, and rejects bad copy', () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'malibu-news-cli-'));
  try {
    cpSync(join(ROOT, 'public', 'news.json'), join(tempRoot, 'public', 'news.json'));
    cpSync(join(ROOT, 'index.html'), join(tempRoot, 'index.html'));
    cpSync(join(ROOT, 'plans', 'index.html'), join(tempRoot, 'plans', 'index.html'));

    const logs = [];
    const errs = [];
    const io = {
      stdout: (m) => logs.push(m),
      stderr: (m) => errs.push(m),
    };

    assert.equal(runCli(['sync', '--root', tempRoot], io), 0);
    assert.equal(runCli(['validate', '--root', tempRoot], io), 0);

    // Reject em dash without mutating files.
    const beforeFeed = readFileSync(join(tempRoot, 'public', 'news.json'), 'utf8');
    assert.equal(
      runCli([
        'add',
        '--root', tempRoot,
        '--title', 'Bad — Em Dash',
        '--summary', 'Should fail.',
        '--cta-url', '/models/',
      ], io),
      1,
    );
    assert.equal(readFileSync(join(tempRoot, 'public', 'news.json'), 'utf8'), beforeFeed);

    // Add and pin a new announcement.
    assert.equal(
      runCli([
        'add',
        '--root', tempRoot,
        '--id', 'qwen4-launch-2026-12-10',
        '--date', '2026-12-10',
        '--badge', 'MODEL',
        '--title', 'Qwen4-35B Uncensored Live on Plans',
        '--summary', 'Now live at $0.082/$0.280 per 1M on Builder Plan.',
        '--cta-label', 'Try Model',
        '--cta-url', '/models/',
        '--banner-text', 'Qwen4-35B Uncensored now $0.082/$0.280 per 1M on Builder Plan',
        '--price-pill', '$0.082 / 1M',
        '--pin',
      ], io),
      0,
    );

    const updatedFeed = JSON.parse(readFileSync(join(tempRoot, 'public', 'news.json'), 'utf8'));
    assert.equal(updatedFeed.items[0].id, 'qwen4-launch-2026-12-10');
    assert.equal(updatedFeed.items[0].pinned_banner, true);
    assert.equal(updatedFeed.items.filter((i) => i.pinned_banner).length, 1);

    const updatedIndex = readFileSync(join(tempRoot, 'index.html'), 'utf8');
    assert.ok(updatedIndex.includes('Qwen4-35B Uncensored now $0.082/$0.280 per 1M on Builder Plan'));
    assert.equal(renderNewsBannerHtml(updatedFeed).includes('Qwen4-35B'), true);

    // Demote back to the Member Tiers pinned banner via `banner`.
    assert.equal(runCli(['banner', 'plans-up-to-12-off-2026-12-21', '--root', tempRoot], io), 0);
    const restoredIndex = readFileSync(join(tempRoot, 'index.html'), 'utf8');
    assert.ok(restoredIndex.includes('Member Tiers: deposit $9+ in 30 days for up to 12% off 11 popular models'));

    // Sync helper idempotency check.
    const syncedOnce = syncBannerInHtml(restoredIndex, JSON.parse(readFileSync(join(tempRoot, 'public', 'news.json'), 'utf8')));
    assert.equal(syncedOnce, restoredIndex);
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});
