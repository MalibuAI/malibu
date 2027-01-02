import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const ROOT = process.cwd();
const read = (rel) => readFileSync(resolve(ROOT, rel), 'utf8');

function mainOf(html) {
  const m = html.match(/<main\b[\s\S]*?<\/main>/i);
  assert.ok(m, 'expected <main> block in antseed/index.html');
  return m[0];
}

test('antseed preview page is registered in vite.config.js and excluded from sitemaps, nav, footer, and IndexNow', () => {
  const viteCfg = read('vite.config.js');
  assert.ok(
    viteCfg.includes("antseed: resolve(__dirname, 'antseed/index.html')"),
    'vite.config.js must register antseed/index.html',
  );

  for (const script of ['scripts/build-sitemaps.mjs', 'scripts/submit-indexnow.mjs']) {
    assert.equal(read(script).includes('/antseed'), false, `${script} must not include /antseed`);
  }

  const passesHtml = read('passes/index.html');
  assert.equal(passesHtml.includes('/antseed'), false, 'site nav/footer must not link to /antseed');
});

test('antseed preview page enforces noindex headers, CSP for shared nav.js, robots.txt disallow, and GTM exclusion', async () => {
  const html = read('antseed/index.html');
  assert.match(html, /<meta\s+name="robots"\s+content="noindex,\s*nofollow,\s*noarchive"\s*\/>/i);

  const vercel = JSON.parse(read('vercel.json'));
  for (const source of ['/antseed', '/antseed/', '/antseed/:path*']) {
    const rule = vercel.headers.find((r) => r.source === source);
    assert.ok(rule, `vercel.json missing header rule for ${source}`);
    const robotsHeader = rule.headers.find((h) => h.key.toLowerCase() === 'x-robots-tag');
    assert.equal(robotsHeader?.value, 'noindex, nofollow, noarchive', `${source} X-Robots-Tag mismatch`);
    const referrerHeader = rule.headers.find((h) => h.key.toLowerCase() === 'referrer-policy');
    assert.equal(referrerHeader?.value, 'no-referrer', `${source} Referrer-Policy mismatch`);
    const cspHeader = rule.headers.find((h) => h.key.toLowerCase() === 'content-security-policy');
    assert.match(cspHeader?.value || '', /script-src 'self'/, `${source} CSP must allow self-hosted /src/nav.js`);
    assert.match(cspHeader?.value || '', /style-src 'self'/, `${source} CSP must allow bundled CSS`);
  }
  assert.ok(
    vercel.rewrites.some((r) => r.source === '/antseed' && r.destination === '/antseed/index.html'),
    'vercel.json missing /antseed rewrite',
  );
  assert.ok(
    vercel.rewrites.some((r) => r.source === '/antseed/' && r.destination === '/antseed/index.html'),
    'vercel.json missing /antseed/ rewrite',
  );

  const robots = read('public/robots.txt');
  const wildcardSection = robots.split(/User-agent:\s*\*/)[1] || '';
  assert.match(wildcardSection, /Disallow:\s*\/antseed\b/);
  assert.match(robots, /Disallow:\s*\/antseed\b/);

  const { shouldInjectGtm } = await import('../src/gtm-snippet.mjs');
  assert.equal(shouldInjectGtm('/antseed/index.html'), false, 'GTM must be excluded from /antseed/index.html');
});

test('antseed preview uses /passes/ layout with no yellow warning banner, disabled Opens soon CTAs, and zero-trap links', () => {
  const html = read('antseed/index.html');
  const main = mainOf(html);

  // Reuses shared /passes/ design system and official nav/footer
  assert.match(html, /<body class="psp-body\b/);
  assert.ok(html.includes('/src/styles.css'), 'must reuse /src/styles.css');
  assert.ok(html.includes('/src/passes.css'), 'must reuse /src/passes.css');
  assert.ok(html.includes('/src/antseed-preview.css'), 'must include minimal /src/antseed-preview.css');
  assert.ok(html.includes('<script type="module" src="/src/nav.js"></script>'), 'must load shared /src/nav.js');
  assert.ok(html.includes('<nav data-nav-pill'), 'must reuse shared floating pill nav');
  assert.ok(html.includes('class="site-footer"'), 'must reuse shared Pacific Night footer');

  // Yellow warning banner is completely removed
  assert.equal(html.includes('as-banner'), false, 'must not render yellow warning banner');
  assert.equal(html.includes('role="alert"'), false, 'must not render alert warning banner');
  assert.equal(html.includes('DO NOT STAKE YET'), false, 'must remove legacy yellow warning bar headline');

  // 25 founding seats grid + disabled Opens soon CTAs
  const seats = main.match(/<span class="seat free\b/g) || [];
  assert.equal(seats.length, 25, 'expected 25 founding seats in the hero lot visual');
  const disabledCtas = main.match(/<span class="btn go" aria-disabled="true">Opens soon<\/span>/g) || [];
  assert.equal(disabledCtas.length, 3, 'expected 3 disabled Opens soon pills (hero, offer card, closing)');

  // Single hero lot and inner 5x5 seat grid stay centered; site-wide announcement/affiliate banner is hidden on /antseed/
  const previewCss = read('src/antseed-preview.css');
  assert.match(previewCss, /main\.as-main \.board\.as-board[\s\S]*justify-content:\s*center/);
  assert.match(previewCss, /main\.as-main \.lot \.seats\.as-seats \.row[\s\S]*repeat\(5,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(previewCss, /main\.as-main \.lot \.seats\.as-seats \.row[\s\S]*margin-inline:\s*auto/);
  assert.match(previewCss, /body\.as-body \.news-banner[\s\S]*display:\s*none\s*!important/);
  assert.match(previewCss, /body\.as-body\.has-news-banner nav\[data-nav-pill\]\s*\{[\s\S]*top:\s*22px\s*!important/);

  // Zero live staking deep-links or waitlist forms; only the exact read-only antseedstats provider page is allowed externally
  const ALLOWED_STATS_URL = 'https://antseedstats.com/providers/0x08016790e5887e572a7cb46e7e6c24fd5ad7f669';
  const mainHrefs = [...main.matchAll(/\bhref="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(mainHrefs.includes(ALLOWED_STATS_URL), 'expected read-only antseedstats provider link');
  for (const href of mainHrefs) {
    assert.doesNotMatch(href, /staking|app\.antseed|ants\.antseed/i, `forbidden live staking link: ${href}`);
    if (/^https?:\/\//i.test(href)) {
      assert.equal(href, ALLOWED_STATS_URL, `unexpected external link inside main: ${href}`);
    }
  }
  assert.equal(html.includes('/api/waitlist'), false, 'must not include /api/waitlist');
  assert.equal(/<form\b/i.test(html), false, 'preview page must not contain a form');
  assert.equal(html.includes('unlimited-pilot'), false, 'must not reuse unlimited-pilot campaign');
});

test('antseed preview matches brand rules, copy hygiene, and exact offer disclosures', () => {
  const html = read('antseed/index.html');
  const main = mainOf(html);

  // Official brand lockup and zero inline styles
  assert.match(html, /<span class="brand-mark-circle">\s*<img src="\/logo-mark\.png" width="28" height="28"/);
  assert.ok(html.includes('brand-period--square'), 'must include coral .brand-period--square');
  assert.equal(html.includes('docs/logo-dark.svg'), false, 'must not use docs/logo-dark.svg');
  assert.equal(html.includes('Wholesale Pass'), false, 'must not use Wholesale Pass');
  assert.equal(/\sstyle="/i.test(html), false, 'must avoid inline style attributes for strict CSP');

  // Zero em dashes, zero Solidity function names, zero AI slop words
  assert.equal(html.includes('—'), false, 'must contain zero em dashes');
  assert.equal(/positionMaxLockPowerAtEpoch|currentEpoch|52_000e18/i.test(html), false, 'must not include Solidity names in marketing copy');
  assert.equal(
    /\b(delve|foster|leverage|utilize|facilitate|empower|streamline|robust|cutting-edge|paradigm shift|game changer|tapestry|realm|beacon|multifaceted|meticulous|intricate|paramount|transformative|elevate|embark|supercharge|harness|ever-evolving)\b/i.test(main),
    false,
    'main copy contains banned AI-slop word',
  );

  // Exact required offer terms & disclosures
  for (const required of [
    'AntSeed × Malibu · 25 seats · Opens soon',
    'Stake $ANTS on AntSeed.',
    'Unlimited DeepSeek for $0/mo.',
    '500+ $ANTS',
    '#95318',
    '52,000',
    '527+',
    'AIP-10',
    'draft AIP-11',
    'DeepSeek V4.1 Flash 1214',
    '1M',
    '5 concurrent',
    '104-week countdown',
    '0x...dEaD',
    '90+ days',
    '30 days',
    '12 epochs',
    'lANTS',
    'merge',
    're-bind',
    'no grace period',
    'external inference providers',
    '/terms/#unlimited',
    '/unlimited/',
    'Malibu Unlimited Plan',
    'AntSeed Staker Seat',
  ]) {
    assert.ok(main.includes(required), `missing required copy/disclosure: ${required}`);
  }
  assert.match(main, /5%\s*(?:to|–)\s*50%/, 'must disclose 5% to 50% early-exit burn');

  // Prohibited claims inside <main>
  for (const forbidden of [
    /affiliate/i,
    /22%/,
    /keeps 100%/i,
    /payback/i,
    /\bAPY\b/i,
    /\bAPR\b/i,
    /\bROI\b/i,
    /\byield\b/i,
    /Starter Plan|Builder Plan|Pro Plan|Max Plan/i,
    /streamvc|MacProvider|macprovider-internal|\bpearl\b/i,
  ]) {
    assert.equal(forbidden.test(main), false, `antseed <main> contains forbidden pattern: ${forbidden}`);
  }
});
