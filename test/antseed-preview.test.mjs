import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const ROOT = process.cwd();
const read = (rel) => readFileSync(resolve(ROOT, rel), 'utf8');

test('antseed preview page is registered in vite.config.js and excluded from sitemaps and IndexNow', () => {
  const viteCfg = read('vite.config.js');
  assert.ok(
    viteCfg.includes("antseed: resolve(__dirname, 'antseed/index.html')"),
    'vite.config.js must register antseed/index.html',
  );

  for (const script of ['scripts/build-sitemaps.mjs', 'scripts/submit-indexnow.mjs']) {
    assert.equal(read(script).includes('/antseed'), false, `${script} must not include /antseed`);
  }
});

test('antseed preview page enforces noindex headers, robots.txt disallow, and GTM exclusion', async () => {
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

test('antseed preview banner, disabled controls, and zero-trap links are enforced', () => {
  const html = read('antseed/index.html');
  assert.ok(html.includes('PROPOSED PILOT · NOT YET LIVE — DO NOT STAKE YET.'));

  const disabledControls = html.match(/<button\b[^>]*disabled[^>]*aria-disabled="true"[^>]*>/g) || [];
  assert.equal(disabledControls.length, 3, 'expected 3 disabled preview step buttons');

  const hrefs = [...html.matchAll(/\bhref="([^"]+)"/g)].map((m) => m[1]);
  for (const href of hrefs) {
    assert.doesNotMatch(href, /staking|app\.antseed|ants\.antseed/i, `forbidden live staking link: ${href}`);
    assert.doesNotMatch(href, /^https?:\/\/(?!fonts\.)/i, `unexpected external link in preview: ${href}`);
  }
  assert.equal(html.includes('/api/waitlist'), false, 'must not include /api/waitlist');
  assert.equal(/<form\b/i.test(html), false, 'preview page must not contain a form');
  assert.equal(html.includes('unlimited-pilot'), false, 'must not reuse unlimited-pilot campaign');
});

test('antseed preview includes exact offer terms, brand assets, and zero prohibited claims', () => {
  const html = read('antseed/index.html');
  const css = read('src/antseed-preview.css');

  // Official brand assets & naming
  assert.ok(html.includes('/logo-mark-white.png'), 'must use official /logo-mark-white.png on dark surface');
  assert.ok(html.includes('brand-period'), 'must include coral .brand-period');
  assert.equal(html.includes('docs/logo-dark.svg'), false, 'must not use docs/logo-dark.svg');
  assert.equal(html.includes('Wholesale Pass'), false, 'must not use Wholesale Pass');
  assert.equal(/\sstyle="/i.test(html), false, 'must avoid inline style attributes for strict CSP');
  assert.ok(css.includes('brand.css'), 'CSS must reuse shared brand.css');

  // Exact required pilot terms
  for (const required of [
    '52,000',
    '527',
    '104-week',
    '5%–50%',
    '0x...dEaD',
    '90+',
    '12 epochs',
    '30 days',
    '/terms/#unlimited',
    '/unlimited/',
    'agent 95318',
    '0x8Bf4d39AA13F3CB03F87D9500767fBc4D0940652',
    'positionMaxLockPowerAtEpoch(positionId, currentEpoch + 1)',
    'DeepSeek V4.1 Flash 1214',
    'Malibu Unlimited Plan',
    'draft AIP-11',
  ]) {
    assert.ok(html.includes(required), `missing required pilot term: ${required}`);
  }

  // Strictly forbidden claims & cross-surface pitches
  for (const forbidden of [
    /affiliate/i,
    /22%/,
    /keeps 100%/i,
    /payback/i,
    /\bAPY\b/i,
    /\bAPR\b/i,
    /\bROI\b/i,
    /\bTDX\b/i,
    /\bTEE\b/i,
    /\/verify\//i,
    /Starter Plan|Builder Plan|Pro Plan|Max Plan/i,
    /streamvc|MacProvider|macprovider-internal/i,
  ]) {
    assert.equal(forbidden.test(html), false, `antseed/index.html contains forbidden pattern: ${forbidden}`);
  }
});
