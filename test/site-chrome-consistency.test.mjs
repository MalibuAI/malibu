import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { CORE_ROUTES } from '../scripts/build-sitemaps.mjs';

const ROOT = resolve(process.cwd());

const PUBLIC_PAGES = [
  'index.html',
  'models/index.html',
  'models/detail/index.html',
  'plans/index.html',
  'verify/index.html',
  'affiliate/index.html',
  'network/index.html',
  'host/index.html',
  'host/troubleshoot/index.html',
  'blog/index.html',
  'blog/meet-the-first-providers/index.html',
  'blog/signed-inference-receipt/index.html',
  'blog/turning-on-the-worlds-biggest-ai-cloud/index.html',
  'vs/index.html',
  'vs/maple/index.html',
  'vs/boundless/index.html',
  'vs/cloud-apis/index.html',
  'vs/venice/index.html',
  'vs/unrestrictable/index.html',
  'vs/openrouter/index.html',
  'vs/featherless/index.html',
  'vs/nanogpt/index.html',
  'vs/near-ai/index.html',
  'vs/character-ai-api/index.html',
  'vs/openscale/index.html',
  'vs/baudwell/index.html',
  'privacy/index.html',
  'terms/index.html',
  'partners/terms/index.html',
  'trust/index.html',
];

// Pages with the standard nav and footer but their own hero: nav and footer checked, hero imagery not.
const OWN_HERO_PAGES = [
  'api-reference/index.html',
  'ambassadors/index.html',
  'passes/index.html',
  'partners/index.html',
  'uncensored/shell/index.html',
];

const DISCORD_URL = 'https://malibu.tech/discord';
const TELEGRAM_URL = 'https://t.me/+r3xhuwhFO-00Yjdk';
const TRUSTPILOT_URL = 'https://www.trustpilot.com/review/malibu.tech';

const EXPECTED_NAV_LINKS = [
  ['/models/', 'Models'],
  ['/plans/', 'Pricing'],
  ['/unlimited/', 'Unlimited'],
  ['/passes/', 'Passes'],
  ['/affiliate/', 'Affiliate'],
  ['/network/', 'Network'],
  ['/verify/', 'Verify'],
  ['https://malibu.tech/docs', 'Docs'],
];

const EXPECTED_FOOTER_HREFS = [
  '/models/',
  '/plans/',
  '/verify/',
  '/console/',
  '/console/keys/',
  '/host/',
  '/network/',
  '/affiliate/',
  '/partners/',
  '/ambassadors/',
  'https://malibu.tech/docs',
  'https://malibu.tech/docs/network/router-and-tee',
  'https://malibu.tech/docs/litepaper',
  '/blog/',
  '/vs/',
  'https://x.com/malibuonbase',
  DISCORD_URL,
  TELEGRAM_URL,
  TRUSTPILOT_URL,
  'https://github.com/MalibuAI/malibu',
  'https://www.instagram.com/askmalibu/',
  'https://www.threads.com/@askmalibu',
  'mailto:team@malibu.tech',
  '/trust/',
  '/privacy/',
  '/terms/',
];

// Pages with their own nav and hero that still use the shared footer: checked for footer drift only.
// /unlimited/ also lists itself under Product, right after Plans (only that page does; see #388).
const AFTER_PLANS = EXPECTED_FOOTER_HREFS.indexOf('/plans/') + 1;
const FOOTER_ONLY_PAGES = {
  'unlimited/index.html': [
    ...EXPECTED_FOOTER_HREFS.slice(0, AFTER_PLANS),
    '/unlimited/',
    ...EXPECTED_FOOTER_HREFS.slice(AFTER_PLANS),
  ],
};

function extractLinks(fragment) {
  return Array.from(fragment.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)).map(
    ([, href, inner]) => [href, inner.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()],
  );
}

test('all public HTML pages share canonical 8-link floating pill nav and Pacific Night footer', () => {
  for (const rel of [...PUBLIC_PAGES, ...OWN_HERO_PAGES]) {
    const html = readFileSync(resolve(ROOT, rel), 'utf8');

    const navMatch = html.match(/<nav data-nav-pill\b[\s\S]*?<\/nav>/);
    assert.ok(navMatch, `${rel} missing <nav data-nav-pill>`);
    const navHtml = navMatch[0];

    const navLinksWrap = navHtml.match(/<div class="nav-links">[\s\S]*?<\/div>/);
    assert.ok(navLinksWrap, `${rel} missing <div class="nav-links">`);
    assert.deepEqual(extractLinks(navLinksWrap[0]), EXPECTED_NAV_LINKS, `${rel} nav link drift`);

    const ctaMatch = navHtml.match(/<a href="([^"]+)" class="nav-cta">([\s\S]*?)<\/a>/);
    assert.ok(ctaMatch, `${rel} missing .nav-cta`);
    assert.equal(ctaMatch[1], '/console/keys/', `${rel} .nav-cta must point to /console/keys/`);
    assert.equal(ctaMatch[2].replace(/<[^>]+>/g, '').trim(), 'Get API key', `${rel} .nav-cta text drift`);

    assertCanonicalFooter(rel, html);
  }
});

test('/ambassadors/ is open to search engines and listed in the sitemap', () => {
  const html = readFileSync(resolve(ROOT, 'ambassadors/index.html'), 'utf8');
  assert.doesNotMatch(html, /<meta name="robots"[^>]*noindex/);
  assert.match(html, /<link rel="canonical" href="https:\/\/malibu\.tech\/ambassadors\/" \/>/);
  assert.ok(CORE_ROUTES.includes('/ambassadors/'));
});

test('pages with their own nav still share the canonical Pacific Night footer', () => {
  for (const [rel, expectedHrefs] of Object.entries(FOOTER_ONLY_PAGES)) {
    assertCanonicalFooter(rel, readFileSync(resolve(ROOT, rel), 'utf8'), expectedHrefs);
  }
});

function assertCanonicalFooter(rel, html, expectedHrefs = EXPECTED_FOOTER_HREFS) {
  const footerMatch = html.match(/<footer\b[^>]*class="site-footer"[\s\S]*?<\/footer>/);
  assert.ok(footerMatch, `${rel} missing canonical .site-footer`);
  const footerHtml = footerMatch[0];
  assert.ok(footerHtml.includes('/images/brand/footer-pacific-night.png'), `${rel} footer missing Pacific Night photo`);
  assert.ok(footerHtml.includes('© 2026 Malibu. All rights reserved.'), `${rel} footer missing © 2026 copyright`);
  assert.equal(
    (footerHtml.match(/<div\b/g) || []).length,
    (footerHtml.match(/<\/div>/g) || []).length,
    `${rel} footer has unbalanced <div> tags`,
  );
  assert.equal(
    (footerHtml.match(/<div class="site-footer-links">/g) || []).length,
    4,
    `${rel} footer must have exactly 4 .site-footer-links columns (no duplicate nested div)`,
  );

  const footerHrefs = extractLinks(footerHtml).map(([href]) => href);
  assert.deepEqual(footerHrefs, expectedHrefs, `${rel} footer links mismatch or duplicate`);

  // Outbound footer links open in a new tab without an opener or a referrer (the X link keeps
  // rel="me" for profile verification and only needs noopener).
  for (const [tag] of footerHtml.matchAll(/<a\b[^>]*target="_blank"[^>]*>/g)) {
    const relAttr = (tag.match(/\brel="([^"]*)"/) || [, ''])[1].split(/\s+/);
    assert.ok(relAttr.includes('noopener'), `${rel} footer link missing rel=noopener: ${tag}`);
    if (!relAttr.includes('me')) {
      assert.ok(relAttr.includes('noreferrer'), `${rel} footer link missing rel=noreferrer: ${tag}`);
    }
  }
}

test('verify/index.html and trust/index.html contain zero inline style attributes for strict CSP compatibility', () => {
  for (const rel of ['verify/index.html', 'trust/index.html']) {
    const html = readFileSync(resolve(ROOT, rel), 'utf8');
    assert.equal(html.match(/\sstyle="/), null, `${rel} must not contain inline style= attributes`);
  }
});

test('affiliate link form and grids stay within narrow viewports', () => {
  const affCss = readFileSync(resolve(ROOT, 'src/affiliate.css'), 'utf8');
  assert.match(affCss, /\.aff-claim label \{[^}]*min-width:\s*0;/);
  assert.match(affCss, /@media \(max-width: 820px\) \{\s*\.aff-post-grid,[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\);/);
});

test('docs/docs.json aligns dark default, nav links w/ Plans+Network, Get API key, and X social', () => {
  const docsJson = JSON.parse(readFileSync(resolve(ROOT, 'docs/docs.json'), 'utf8'));
  assert.equal(docsJson.appearance?.default, 'dark');
  assert.equal(docsJson.navbar?.primary?.label, 'Get API key');
  const labels = (docsJson.navbar?.links || []).map((l) => l.label);
  assert.deepEqual(labels, ['Models', 'Pricing', 'Unlimited', 'Passes', 'Affiliate', 'Network', 'Verify', 'Setup guides']);
  assert.equal(docsJson.footer?.socials?.x, 'https://x.com/malibuonbase');
  assert.equal(docsJson.footer?.socials?.instagram, 'https://www.instagram.com/askmalibu/');
  assert.equal(docsJson.footer?.socials?.threads, 'https://www.threads.com/@askmalibu');
  assert.equal(docsJson.footer?.socials?.telegram, TELEGRAM_URL);
  assert.equal(docsJson.footer?.socials?.discord, DISCORD_URL);
});

test('/discord temporarily redirects to the Discord invite, with and without a trailing slash', () => {
  const { redirects } = JSON.parse(readFileSync(resolve(ROOT, 'vercel.json'), 'utf8'));
  const rules = redirects.filter((r) => r.source === '/discord' || r.source === '/discord/');
  assert.deepEqual(rules.map((r) => r.source), ['/discord', '/discord/']);
  for (const rule of rules) {
    assert.match(rule.destination, /^https:\/\/discord\.gg\/[A-Za-z0-9]+$/);
    assert.equal(rule.permanent, false);
  }
});

test('all 20 public HTML pages share standardized fonts, favicons, theme-color, skip-link, and coastal hero imagery', () => {
  for (const rel of PUBLIC_PAGES) {
    const html = readFileSync(resolve(ROOT, rel), 'utf8');
    assert.ok(html.includes('name="theme-color" content="#143A45"'), `${rel} missing theme-color`);
    assert.ok(
      html.includes('family=Hanken+Grotesk:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600'),
      `${rel} Google Fonts URL mismatch`,
    );
    assert.ok(html.includes('href="/favicon.ico"'), `${rel} missing /favicon.ico`);
    assert.ok(html.includes('href="/favicon.png"'), `${rel} missing /favicon.png`);
    assert.ok(html.includes('href="/favicon-32.png"'), `${rel} missing /favicon-32.png`);
    assert.ok(html.includes('rel="apple-touch-icon"'), `${rel} missing apple-touch-icon`);
    assert.ok(html.includes('class="skip-link"'), `${rel} missing skip-link`);
    assert.ok(html.includes('/images/brand/hero-malibu-bay.'), `${rel} missing coastal hero imagery`);
  }
});

test('affiliate copy has zero stale Wholesale Pass references and all console stubs preserve query params', () => {
  const affHtml = readFileSync(resolve(ROOT, 'affiliate/index.html'), 'utf8');
  assert.equal(affHtml.match(/Wholesale Pass/i), null, 'affiliate/index.html still mentions Wholesale Pass');

  const views = [
    'activity', 'affiliates', 'agent-docs', 'balance', 'chat',
    'dashboard', 'keys', 'limits', 'models', 'partner', 'settings', 'team',
  ];
  for (const view of views) {
    const stub = readFileSync(resolve(ROOT, 'console', view, 'index.html'), 'utf8');
    assert.ok(stub.includes('new URLSearchParams(location.search)'), `console/${view}/index.html drops query params`);
    assert.ok(stub.includes(`params.set('view', '${view}')`), `console/${view}/index.html missing view param`);
  }
});

test('network Verify tab stays synced with verify/index.html cards & pins, has unique IDs, and boots on lazy import', () => {
  const verifyHtml = readFileSync(resolve(ROOT, 'verify/index.html'), 'utf8');
  const networkHtml = readFileSync(resolve(ROOT, 'network/index.html'), 'utf8');

  const extractCards = (html) =>
    (html.match(/<section class="verify-card"[\s\S]*?<\/section>/g) || [])
      .map((s) => s.replace(/\s+/g, ' ').trim());
  // The Hop-2 card's marked API-key block may differ between the pages
  // (checked in test/verify-hop2-page.test.mjs).
  const KEY_BLOCK = /<!-- hop2-key:start -->[\s\S]*?<!-- hop2-key:end -->/g;
  const vCards = extractCards(verifyHtml.replace(KEY_BLOCK, ''));
  const nCards = extractCards(networkHtml.replace(KEY_BLOCK, ''));
  assert.equal(vCards.length, 9, 'Expected 9 verify-card sections in verify/index.html');
  assert.deepEqual(nCards, vCards, 'Verify cards in network/index.html drifted from verify/index.html');

  const netIds = [...networkHtml.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(netIds).size, netIds.length, 'Duplicate id attributes found in network/index.html');

  for (const mod of ['src/verify-page.mjs', 'src/verify-models.mjs', 'src/verify-hop2-page.mjs']) {
    const src = readFileSync(resolve(ROOT, mod), 'utf8');
    assert.equal(src.includes('DOMContentLoaded'), false, `${mod} must not wait on DOMContentLoaded`);
    assert.equal(src.includes('verify-body'), false, `${mod} must not require verify-body class`);
  }
});
