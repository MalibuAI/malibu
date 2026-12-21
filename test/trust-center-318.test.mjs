import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const ROOT = resolve(process.cwd());

test('#318 /trust/ security center is truthful, CSP-clean, wired into build/vercel/sitemap, and matches DPA/SECURITY.md', () => {
  const trustHtml = readFileSync(resolve(ROOT, 'trust/index.html'), 'utf8');
  assert.equal(trustHtml.match(/\sstyle="/), null, 'trust/index.html must not contain inline style=');
  assert.equal(
    trustHtml.match(/<script(?![^>]*\bsrc=)(?![^>]*\btype=["']application\/ld\+json["'])[^>]*>/i),
    null,
    'trust/index.html must not contain inline executable script',
  );

  assert.ok(trustHtml.includes('/verify/#live-heading'));
  assert.ok(trustHtml.includes('/verify/#models'));
  const verifyHtml = readFileSync(resolve(ROOT, 'verify/index.html'), 'utf8');
  assert.match(verifyHtml, /id="live-heading"/);
  assert.match(verifyHtml, /id="models"/);
  assert.ok(verifyHtml.includes('npx @malibu-ai/sdk verify'));

  const privacyHtml = readFileSync(resolve(ROOT, 'privacy/index.html'), 'utf8');
  assert.ok(privacyHtml.includes('operator_constrained_beta_v1'));
  assert.ok(privacyHtml.includes('12 hours'));

  const modelsHtml = readFileSync(resolve(ROOT, 'models/index.html'), 'utf8');
  const balanceHelpers = readFileSync(resolve(ROOT, 'console/views/balance-helpers.mjs'), 'utf8');
  assert.ok(balanceHelpers.includes("DEPOSIT_RAIL_STRIPE = 'stripe_card'"));
  assert.ok(balanceHelpers.includes("DEPOSIT_RAIL_TRON = 'tron_trc20'"));
  assert.ok(modelsHtml.includes('href="/trust/"'));
  assert.ok(modelsHtml.includes('href="/privacy/"'));

  assert.equal(existsSync(resolve(ROOT, 'docs/network/confined-zdr.mdx')), true);
  const docsJson = JSON.parse(readFileSync(resolve(ROOT, 'docs/docs.json'), 'utf8'));
  const navPages = new Set((docsJson.navigation?.groups || []).flatMap((g) => g.pages || []));
  assert.equal(navPages.has('network/confined-zdr'), true, 'docs/docs.json missing network/confined-zdr');
  const trustHtmlWithoutJsonLd = trustHtml.replace(/<script\s+type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi, '');
  assert.equal(/\[[^\]]+\]/.test(trustHtmlWithoutJsonLd), false, 'trust/index.html must not contain bracketed placeholder tokens');
  assert.ok(trustHtml.includes('npx @malibu-ai/sdk verify'));
  assert.ok(trustHtml.includes('/trust/malibu-dpa-template.md'));
  assert.ok(trustHtml.includes('MalibuAI/malibu-core/blob/main/SECURITY.md'));
  assert.ok(trustHtml.includes('Self-Attested by Malibu, Not a Third-Party Audit'));
  assert.ok(trustHtml.includes('No SOC 2 Type I or Type II attestation report is completed today.'));
  assert.ok(trustHtml.includes('No third-party penetration test attestation or report is published today.'));
  assert.ok(trustHtml.includes('No HIPAA Business Associate Agreement (BAA)'));
  assert.ok(trustHtml.includes('No SAML or OIDC Enterprise SSO'));

  assert.equal(existsSync(resolve(ROOT, 'public/trust/malibu-dpa-template.md')), true);

  const viteCfg = readFileSync(resolve(ROOT, 'vite.config.js'), 'utf8');
  assert.ok(viteCfg.includes("trust: resolve(__dirname, 'trust/index.html')"));

  const vercelCfg = JSON.parse(readFileSync(resolve(ROOT, 'vercel.json'), 'utf8'));
  const trustHeaderRule = vercelCfg.headers.find((h) => h.source === '/trust/');
  assert.ok(trustHeaderRule);
  const cspHeader = trustHeaderRule.headers.find((h) => h.key === 'Content-Security-Policy')?.value || '';
  for (const directive of [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' https://fonts.googleapis.com",
    "font-src https://fonts.gstatic.com",
    "connect-src 'self'",
    "img-src 'self'",
    "media-src 'none'",
    "manifest-src 'none'",
    "worker-src 'none'",
  ]) {
    assert.ok(cspHeader.includes(directive), `/trust/ CSP missing ${directive}`);
  }
  const conflictingGlobalCsp = vercelCfg.headers.filter((h) => {
    if (h.source === '/trust' || h.source === '/trust/') return false;
    const hasCsp = h.headers?.some((x) => x.key === 'Content-Security-Policy');
    // A literal path (no params, groups or wildcards) can only match itself,
    // so it conflicts with /trust/ only if it is /trust/ (handled above).
    const literalPath = /^\/[A-Za-z0-9/_.-]*$/.test(h.source);
    return hasCsp && !literalPath && !h.source.startsWith('/j') && !h.source.startsWith('/verify');
  });
  assert.deepEqual(conflictingGlobalCsp, [], 'Global CSP rule must not conflict with /trust/');
  assert.equal(trustHtml.match(/<(form|video|audio)\b/i), null);
  assert.equal(trustHtml.match(/<link[^>]+rel=["']manifest["']/i), null);

  const sitemapSrc = readFileSync(resolve(ROOT, 'scripts/build-sitemaps.mjs'), 'utf8');
  assert.ok(sitemapSrc.includes("'/trust/'"));
});
