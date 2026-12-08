import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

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
  'vs/boundless/index.html',
  'vs/cloud-apis/index.html',
  'vs/venice/index.html',
  'privacy/index.html',
  'terms/index.html',
];

const EXPECTED_NAV_LINKS = [
  ['/models/', 'Models'],
  ['/plans/', 'Plans'],
  ['/verify/', 'Verify'],
  ['/console/', 'Console'],
  ['/affiliate/', 'Affiliate'],
  ['/network/', 'Network'],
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
  'https://malibu.tech/docs',
  'https://malibu.tech/docs/network/router-and-tee',
  'https://malibu.tech/docs/litepaper',
  '/blog/',
  '/vs/',
  'https://x.com/malibuonbase',
  'https://github.com/MalibuAI/malibu',
  'mailto:team@malibu.tech',
  '/privacy/',
  '/terms/',
];

function extractLinks(fragment) {
  return Array.from(fragment.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g)).map(
    ([, href, inner]) => [href, inner.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()],
  );
}

test('all 19 public HTML pages share canonical 7-link floating pill nav and Pacific Night footer', () => {
  for (const rel of PUBLIC_PAGES) {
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

    const footerMatch = html.match(/<footer\b[^>]*class="site-footer"[\s\S]*?<\/footer>/);
    assert.ok(footerMatch, `${rel} missing canonical .site-footer`);
    const footerHtml = footerMatch[0];
    assert.ok(footerHtml.includes('/images/brand/footer-pacific-night.png'), `${rel} footer missing Pacific Night photo`);
    assert.ok(footerHtml.includes('© 2026 Malibu. All rights reserved.'), `${rel} footer missing © 2026 copyright`);

    const footerHrefs = extractLinks(footerHtml).map(([href]) => href);
    assert.deepEqual(footerHrefs, EXPECTED_FOOTER_HREFS, `${rel} footer links mismatch or duplicate`);
  }
});

test('verify/index.html contains zero inline style attributes for strict CSP compatibility', () => {
  const verifyHtml = readFileSync(resolve(ROOT, 'verify/index.html'), 'utf8');
  assert.equal(verifyHtml.match(/\sstyle="/), null, 'verify/index.html must not contain inline style= attributes');
});

test('affiliate hero grid constrains column width on narrow viewports', () => {
  const affCss = readFileSync(resolve(ROOT, 'src/affiliate.css'), 'utf8');
  assert.match(affCss, /\.aff-hero-grid\s*\{\s*grid-template-columns:\s*minmax\(0,\s*1fr\);/);
  assert.match(affCss, /\.aff-hero-grid\s*>\s*\*\s*\{[^}]*min-width:\s*0;/);
});

test('docs/docs.json aligns dark default, nav links w/ Plans+Network, Get API key, and X social', () => {
  const docsJson = JSON.parse(readFileSync(resolve(ROOT, 'docs/docs.json'), 'utf8'));
  assert.equal(docsJson.appearance?.default, 'dark');
  assert.equal(docsJson.navbar?.primary?.label, 'Get API key');
  const labels = (docsJson.navbar?.links || []).map((l) => l.label);
  assert.deepEqual(labels, ['Models', 'Plans', 'Verify', 'Console', 'Affiliate', 'Network', 'Host']);
  assert.equal(docsJson.footer?.socials?.x, 'https://x.com/malibuonbase');
});
