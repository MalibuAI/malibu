import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

import { AGENT_TOOLS, PROTOCOLS, UNLIMITED_FUNNEL_CONFIG } from '../src/unlimited-config.mjs';
import { UNLIMITED_SEAT_PRICE_USD } from '../src/plans-data.mjs';

const ROOT = process.cwd();
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

test('landing copy states the configured seat price', () => {
  // The static landing page states the seat price in copy; a price change
  // must update it too. Check the phrases that state Unlimited's own price.
  const html = read('unlimited/index.html');
  const phrases = [
    /then \$(\d+)\/mo/g,
    /start at \$(\d+)\/mo/gi,
    /Monthly \(\$(\d+)\/mo\)/g,
    /Standard · \$(\d+)\/mo/g,
    /\$(\d+) a month/g,
    /\$(\d+)\/mo \(\$\d+\/yr\)/g,
    /id="unl-std-price">\$(\d+)</g,
    /per \$(\d+) seat/g,
  ];
  let seen = 0;
  for (const re of phrases) {
    for (const m of html.matchAll(re)) {
      seen += 1;
      assert.equal(Number(m[1]), UNLIMITED_SEAT_PRICE_USD, `landing copy "${m[0]}" does not match the configured seat price`);
    }
  }
  // Every price phrase found must match the config; the count itself is not fixed.
  assert.ok(seen > 0, 'expected the seat price on the page');
});

test('landing blocks use known flags and Wave 2 tiles are gated', () => {
  const html = read('unlimited/index.html');
  const flags = Object.keys(UNLIMITED_FUNNEL_CONFIG.features);
  const used = [...html.matchAll(/data-feature="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(used.length >= 10);
  for (const f of used) assert.ok(flags.includes(f), `unknown flag ${f} in unlimited/index.html`);
  for (const id of ['pro-tier', 'dev-extras', 'models']) {
    assert.match(html, new RegExp(`id="${id}" data-feature="`), `#${id} must be flag-gated`);
  }
});

test('speed strip is labelled as model-wide, not a subscriber experience', () => {
  const html = read('unlimited/index.html');
  assert.match(html, /Model speed<span data-feature="liveSpeedEnabled" hidden> \(24h, all traffic\)<\/span>/);
  assert.doesNotMatch(html, /Unlimited Plan speed|Live Speed ·/i);
  const js = read('src/unlimited.js');
  assert.match(js, /Excludes slot waits and slow-lane pacing/);
  assert.match(js, /Reference, not live: DeepSeek V4\.1 Flash 1214 measured on api\.malibu\.tech/);
  assert.doesNotMatch(js, /production telemetry/);
});

test('landing names DeepSeek V4.1 Flash 1214, the model Unlimited covers since launch', () => {
  const html = read('unlimited/index.html');
  assert.equal(UNLIMITED_FUNNEL_CONFIG.features.model1214Live, true);
  // The speed strip holds a 1214 measurement and shows with model1214Live.
  assert.match(html, /<section id="live-speed"[^>]* data-feature="model1214Live">/);
  for (const m of html.matchAll(/<span data-model-name>([^<]*)<\/span>/g)) {
    assert.equal(m[1], 'DeepSeek V4.1 Flash 1214', 'static HTML names the covered model');
  }
  assert.match(html, /<span data-model-live> live<\/span>/);
  assert.match(html, /class="unl-pill-dot" aria-hidden="true" data-model-live>/);
  assert.match(html, /href="\/models\/deepseek-v4\.1-flash-1214\/" data-model-href/);
  assert.match(html, /<code data-model-id>deepseek-v4\.1-flash-1214<\/code>/);

  const js = read('src/unlimited.js');
  assert.match(js, /\[data-model-live\]'\)\.forEach\(\(node\) => \{ node\.hidden = !features\.model1214Live; \}\)/);
});

test('static meta and JSON-LD describe only what production flags sell', () => {
  const html = read('unlimited/index.html');
  const head = html.slice(0, html.indexOf('</head>'));
  assert.doesNotMatch(head, /\$290|\$1 1-day|try a day for \$1|Account MCP|web search|Unlimited Pro/i);
  assert.match(head, /DeepSeek V4\.1 Flash 1214/);
  assert.match(head, /no monthly token cap/i);
  const ld = JSON.parse(head.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  const offers = ld['@graph'].find((n) => n['@type'] === 'SoftwareApplication').offers;
  assert.deepEqual(offers.map((o) => [o.name, o.price]), [['Unlimited Plan (30 days)', '29.00']]);
});

test('std-summary markup never goes through textContent', () => {
  // std-summary holds <strong> markup from constants; it is written with
  // innerHTML on #unl-std-summary, never via the [data-copy] textContent path.
  assert.doesNotMatch(read('unlimited/index.html'), /data-copy="std-summary"/);
  assert.match(read('src/unlimited.js'), /summaryEl\.innerHTML = standardSummary\(annual \? 'annual' : 'monthly', FEATURES\);/);
  assert.match(read('src/unlimited-copy.mjs'), /return flagCopy\('std-summary', features\);/);
});

test('unlimited/index.html meets brand, funnel, and no-slop gates', () => {
  const unlHtml = readFileSync(join(ROOT, 'unlimited/index.html'), 'utf8');

  for (const [label, html] of [['unlimited/index.html', unlHtml]]) {
    assert.match(html, /<span class="brand-mark-circle">\s*<img src="\/logo-mark\.png" width="28" height="28"/, `${label}: nav must use the square coral /logo-mark.png`);
    assert.ok(!html.includes('/logo-mark-white.png'), `${label}: wide white mark distorts in the nav circle`);
    assert.ok(html.includes('brand-period'), `${label}: missing coral .brand-period`);
    assert.equal(html.includes('docs/logo-dark.svg'), false, `${label}: forbidden docs/logo-dark.svg`);
    assert.equal(/[—–]/.test(html), false, `${label}: contains forbidden em/en dash`);
    assert.equal(/Deposit Plan|Wholesale Pass/i.test(html), false, `${label}: contains forbidden legacy plan name`);
    assert.equal(/streamvc|MacProvider/i.test(html), false, `${label}: contains internal hostname/name`);
  }

  // Required funnel sections and interactive elements on /unlimited/
  assert.ok(unlHtml.includes('The AI coding plan that runs all day.'));
  assert.ok(unlHtml.includes('$29 a month.'));
  assert.ok(unlHtml.includes('Try a day for $1'));
  assert.ok(unlHtml.includes('The AI coding subscription, line by line.'));
  assert.ok(unlHtml.includes('Other coding plans send you for coffee. This one keeps going.'));
  assert.ok(unlHtml.includes('Send the volume here. Save your best model for the hard parts.'));
  assert.ok(unlHtml.includes('Need a hardware enclave? Same key.'));
  assert.ok(unlHtml.includes('One prompt, then work as usual.'));
  assert.ok(unlHtml.includes('Guides and data for coding agents.'));
  assert.ok(unlHtml.includes('Let your agents run.'));
  // The Baudwell comparison is held back until its claims match production.
  assert.ok(!unlHtml.includes('/vs/baudwell/'));
  assert.ok(unlHtml.includes('/SETUP.md'));

  // One-prompt setup comes first; the per-tool picker sits in the manual block.
  assert.match(unlHtml, /id="unl-quick-text" translate="no">Set me up with Malibu by following https:\/\/malibu\.tech\/SETUP\.md\. Use the model <span data-model-id>deepseek-v4\.1-flash-1214<\/span>\.</);
  assert.ok(unlHtml.indexOf('id="unl-quick-text"') < unlHtml.indexOf('id="unl-manual"'));
  assert.ok(unlHtml.indexOf('id="unl-manual"') < unlHtml.indexOf('id="unl-snippet"'));
  assert.match(unlHtml, /<video id="unl-quick-player"[^>]*preload="none"/);
  for (const file of ['one-prompt-setup.mp4', 'one-prompt-setup.webp']) {
    assert.ok(unlHtml.includes(`/images/unlimited/${file}`));
    assert.ok(existsSync(join(ROOT, 'public/images/unlimited', file)), `missing ${file}`);
  }

  for (const tool of AGENT_TOOLS) {
    assert.ok(unlHtml.includes(`data-setup-tool="${tool.id}"`), `missing tool tab ${tool.id}`);
  }
  for (const proto of PROTOCOLS) {
    assert.ok(unlHtml.includes(`data-setup-proto="${proto.id}"`), `missing protocol button ${proto.id}`);
  }

  // Routing and build wiring
  const viteCfg = readFileSync(join(ROOT, 'vite.config.js'), 'utf8');
  const vercelCfg = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'));
  const sitemapScript = readFileSync(join(ROOT, 'scripts/build-sitemaps.mjs'), 'utf8');

  assert.ok(viteCfg.includes("unlimited: resolve(__dirname, 'unlimited/index.html')"));
  assert.equal(
    vercelCfg.redirects.some((r) => r.source === '/unlimited' || r.source === '/unlimited/'),
    false,
    'vercel.json must not redirect /unlimited away from unlimited/index.html',
  );
  assert.ok(
    vercelCfg.rewrites.some((r) => r.source === '/unlimited/' && r.destination === '/unlimited/index.html'),
    'vercel.json missing /unlimited/ rewrite',
  );
  assert.ok(sitemapScript.includes("'/unlimited/'"), 'build-sitemaps.mjs missing /unlimited/');
});

test('shipped balance copy names only the payment rails that are live, and relabelling keeps icons', () => {
  const js = read('src/unlimited.js');
  const copy = read('src/unlimited-copy.mjs');
  assert.doesNotMatch(copy, /paid from card/);
  assert.match(copy, /paid from your Base USDC or Tron USDT balance/);
  assert.match(js, /const label = link\.querySelector\('\[data-cta-label\]'\) \|\| link;/);
  const html = read('unlimited/index.html');
  assert.match(html, /class="nav-cta" data-checkout-mode="trial">\n\s+<span data-cta-label>Try a day for \$1<\/span>\n\s+<svg/);
  assert.doesNotMatch(html, /30% to 50%/);
});

test('Unlimited copy makes no TEE claim for the plan and no unsourced competitor claims', () => {
  const html = read('unlimited/index.html');
  const llms = read('public/llms.txt');
  // TEE privacy belongs to -tee routes, which Unlimited excludes.
  assert.doesNotMatch(html, /TEE privacy|strict ZDR|Strict Zero Data Retention|RAM-only/i);
  assert.doesNotMatch(llms.split('\n').find((l) => l.includes('/unlimited/')), /TEE privacy/);
  assert.match(html, /Unlimited runs <span data-model-name>DeepSeek V4\.1 Flash 1214<\/span> on standard API routes/);
  // Competitor claims: dropped, or linked to the page that states them.
  assert.doesNotMatch(html, /OpenCode Go|other providers|\$25\/stream|20% burst|weekly \(50%\)|30 days for automated abuse/i);
  assert.ok(html.includes('href="https://support.claude.com/en/articles/11647753-how-do-usage-and-length-limits-work"'));
  assert.match(html, /href="https:\/\/claude\.com\/pricing"[^>]*>\$20 to \$200\/mo</);
  assert.ok(html.includes('href="https://learn.microsoft.com/en-us/azure/foundry/openai/concepts/abuse-monitoring"'));
  assert.doesNotMatch(read('src/unlimited.js'), /unl-calc-units|fairUseUnitsPerDay/);
});

test('static copy and CTA labels equal the shipped-flags render; llms.txt states the live plan', async () => {
  const { UNLIMITED_FUNNEL_CONFIG: C, effectiveCheckoutMode } = await import('../src/unlimited-config.mjs');
  const { CTA_LABELS, flagCopy, standardSummary } = await import('../src/unlimited-copy.mjs');
  const { UNLIMITED_PLAN } = await import('../src/plans-data.mjs');
  const html = read('unlimited/index.html');
  const F = C.features;
  let copies = 0;
  for (const m of html.matchAll(/<(span|p) data-copy="([a-z-]+)">([\s\S]*?)<\/\1>/g)) {
    assert.equal(m[3], flagCopy(m[2], F), `data-copy ${m[2]}`);
    copies += 1;
  }
  assert.ok(copies >= 4, 'data-copy nodes found');
  const summary = html.match(/<p id="unl-std-summary" class="unl-price-summary">\s*([\s\S]*?)\s*<\/p>/);
  assert.equal(summary[1], standardSummary('monthly', F));
  for (const m of html.matchAll(/<a ([^>]*)data-checkout-mode="([a-z]+)"([^>]*)>([\s\S]*?)<\/a>/g)) {
    if (/unl-hero-micro|data-feature/.test(m[0])) continue;
    const mode = effectiveCheckoutMode(m[2], F);
    const label = (m[4].match(/<span data-cta-label>([^<]*)<\/span>/) || [null, m[4]])[1].trim();
    const short = /unl-btn--small/.test(m[1] + m[3]);
    if (label) assert.equal(label, CTA_LABELS[mode][short ? 'short' : 'full'], `CTA ${m[2]}`);
  }
  const llms = read('public/llms.txt');
  const line = llms.split('\n').find((l) => l.includes('https://malibu.tech/unlimited/'));
  assert.ok(line.includes(`$${UNLIMITED_PLAN.priceUsd}`), 'llms.txt Unlimited price');
  assert.ok(line.includes(UNLIMITED_PLAN.modelName), 'llms.txt Unlimited model');
  assert.doesNotMatch(line, /\$25\b|lockouts/);
});

test('static HTML matches the shipped flags before any script runs', () => {
  const html = read('unlimited/index.html');
  const body = html.slice(html.indexOf('<body'));
  const shipped = UNLIMITED_FUNNEL_CONFIG.features;
  // Every block gated on a flag that ships off is hidden in the markup.
  for (const m of body.matchAll(/<[a-z][^<>]*\sdata-feature="([^"]+)"[^<>]*>/g)) {
    const hidden = /\shidden[\s>]/.test(m[0]);
    assert.equal(hidden, !shipped[m[1]], `${m[1]}: ${m[0].slice(0, 80)}`);
  }
  // With those blocks removed, no visible text sells the trial, annual billing or Pro.
  let visible = body;
  for (let i = 0; i < 5; i += 1) {
    visible = visible.replace(/<([a-z]+)[^<>]*\shidden[^<>]*>(?:(?!<\1[\s>])[\s\S])*?<\/\1>/g, '');
  }
  if (!shipped.trialEnabled) assert.doesNotMatch(visible, /\$1 (today|for 24h|1-day)|Try (a day )?for \$1|mode=trial/);
  if (!shipped.annualEnabled) assert.doesNotMatch(visible, /\$290/);
  assert.doesNotMatch(visible, /\$99/);
});

test('flag copy and the pricing summary come from config for every flag combination', async () => {
  const { UNLIMITED_FUNNEL_CONFIG: C } = await import('../src/unlimited-config.mjs');
  // src/unlimited.js runs DOM code on import; read its pure helpers from source instead.
  const js = read('src/unlimited.js');
  assert.match(read('src/unlimited-copy.mjs'), /export function standardSummary\(cycle, features\)/);
  assert.doesNotMatch(js + read('src/unlimited-copy.mjs'), /\$290 billed|\$24\.17|'<strong>\$1 today/);
  assert.match(js, /node\.hidden = !features\[node\.dataset\.feature\];/);
  assert.equal(C.pricing.annualUsd, C.pricing.monthlyUsd * 10);
});

test('visible markup sells no search or Account MCP while those flags ship off', () => {
  const html = read('unlimited/index.html');
  let visible = html.slice(html.indexOf('<body'));
  for (let i = 0; i < 5; i += 1) {
    visible = visible.replace(/<([a-z]+)[^<>]*\shidden[^<>]*>(?:(?!<\1[\s>])[\s\S])*?<\/\1>/g, '');
  }
  assert.doesNotMatch(visible, /mcp\/account|Account MCP|web search/i);
  // Any Account MCP mention sits inside an accountMcpEnabled-gated element.
  let ungated = html.slice(html.indexOf('<body'));
  for (let i = 0; i < 5; i += 1) {
    ungated = ungated.replace(/<([a-z]+)[^<>]*\sdata-feature="accountMcpEnabled"[^<>]*>(?:(?!<\1[\s>])[\s\S])*?<\/\1>/g, '');
  }
  assert.doesNotMatch(ungated, /mcp\/account|Account MCP/);
});

test('calculator makes no official-API price comparison', () => {
  const html = read('unlimited/index.html');
  const js = read('src/unlimited.js');
  assert.doesNotMatch(html, /official API|unl-calc-api|unl-bar-api|~\$300/);
  assert.doesNotMatch(js, /apiEquivalentPerSeatUsd|unl-bar-api|unl-calc-api/);
  assert.doesNotMatch(html, /unl-seats|unl-calc-out|unl-calc-card|unl-cache-|0\.005x weight/);
  assert.doesNotMatch(js, /initCalculator/);
});

test('daily-allowance FAQ states the slow lane and no overage billing, without retired allowance wording', () => {
  const html = read('unlimited/index.html');
  assert.doesNotMatch(html, /data-overage-rate|fall back transparently to standard PAYG/);
  assert.match(html, /There is no monthly token cap and no overage bill\. On very heavy days requests keep running in a slower lane/);
  // The current unit allowance is published since #506 (test/unlimited-funnel-copy.test.mjs).
  assert.doesNotMatch(html, /output-equivalent|output-eq units/i);
  // Only the Daily FREE Models request count resets at 00:00 UTC, never the Unlimited allowance.
  const freeModels = /<strong>Daily FREE Models:<\/strong> 250 reqs\/day included \(resets at 00:00 UTC, never bills balance\)/;
  assert.match(html, freeModels);
  assert.doesNotMatch(html.replace(freeModels, ''), /100M output|15M rolling|0\.025x|00:00 UTC/);
});

// Strip elements hidden under these flags, then return the visible markup.
function visibleUnder(html, features) {
  let out = html.slice(html.indexOf('<body'));
  // Unhide blocks whose flag is on, hide blocks whose flag is off.
  out = out.replace(/<([a-z]+)([^<>]*)\sdata-feature="([^"]+)"([^<>]*)>/g, (m, tag, a, flag, b) => {
    const attrs = `${a} data-feature="${flag}"${b}`.replace(/\shidden(?=[\s>]|$)/g, '');
    return `<${tag}${attrs}${features[flag] ? '' : ' hidden'}>`;
  });
  for (let i = 0; i < 6; i += 1) {
    out = out.replace(/<([a-z]+)[^<>]*\shidden[^<>]*>(?:(?!<\1[\s>])[\s\S])*?<\/\1>/g, '');
  }
  return out;
}

test('each flag alone shows only copy for that flag', async () => {
  const { UNLIMITED_FUNNEL_CONFIG: C } = await import('../src/unlimited-config.mjs');
  const html = read('unlimited/index.html');
  const base = { ...C.features };
  const only = (flag) => visibleUnder(html, { ...base, [flag]: true });
  assert.doesNotMatch(only('hostedSearchEnabled'), /Account MCP|mcp\/account|self-service account/);
  assert.match(only('hostedSearchEnabled'), /50\/day Search/);
  assert.doesNotMatch(only('proTierEnabled'), /wildcard model aliasing/);
  assert.match(only('proTierEnabled'), /Standard · \$29\/mo/);
  assert.doesNotMatch(visibleUnder(html, base), /\(24h, all traffic\)|speed \(24h\)/);
  // No annual-billing wording while annualEnabled ships off.
  if (!base.annualEnabled) assert.doesNotMatch(visibleUnder(html, base), /annual|yearly|\/yr\b|per year/i);
  // The speed strip itself ships behind model1214Live.
  assert.doesNotMatch(visibleUnder(html, { ...base, liveSpeedEnabled: true, model1214Live: false }), /id="live-speed"/);
  assert.match(visibleUnder(html, base), /id="live-speed"/);
  assert.match(visibleUnder(html, { ...base, liveSpeedEnabled: true, model1214Live: true }), /\(24h, all traffic\)/);
});

test('speed telemetry uses the existing /api/mp proxy', async () => {
  const { UNLIMITED_FUNNEL_CONFIG: C } = await import('../src/unlimited-config.mjs');
  assert.equal(C.endpoints.speedTelemetry, '/api/mp/v1/speed');
  const proxy = JSON.parse(read('vercel.json')).rewrites.find((r) => r.source === '/api/mp/:path*');
  assert.equal(proxy.destination, 'https://api.malibu.tech/:path*');
});

test('footer sits outside <main>; guide cards state no competitor facts; prompt uses page flags', () => {
  const html = read('unlimited/index.html');
  assert.ok(html.indexOf('</main>') < html.indexOf('<footer'), 'footer after </main>');
  assert.doesNotMatch(html, /5\.5% card fees|human-only \$2[59]\/mo|0% Base USDC deposits/);
  const js = read('src/unlimited.js');
  const calls = js.match(/buildAgentSetupPrompt\([^)]*\)/g);
  assert.equal(calls.length, 2);
  for (const c of calls) assert.match(c, /, FEATURES\)$/);
});

test('copy helpers return the right text for every flag combination', async () => {
  const { CTA_LABELS, flagCopy, standardSummary } = await import('../src/unlimited-copy.mjs');
  const { UNLIMITED_FUNNEL_CONFIG: C, effectiveCheckoutMode } = await import('../src/unlimited-config.mjs');
  // Same rule as resolveUnlimitedFeatures: trial and annual need card checkout.
  const resolve = (f) => ({ ...f, trialEnabled: f.trialEnabled && f.cardSubscriptionEnabled, annualEnabled: f.annualEnabled && f.cardSubscriptionEnabled });
  const P = C.pricing;
  const keys = ['hero-micro', 'pricing-intro', 'closing', 'sticky', 'std-summary'];
  for (const card of [false, true]) {
    for (const trial of [false, true]) {
      for (const annual of [false, true]) {
        const f = resolve({ ...C.features, cardSubscriptionEnabled: card, trialEnabled: trial, annualEnabled: annual });
        const label = JSON.stringify({ card, trial, annual });
        for (const k of keys) assert.equal(typeof flagCopy(k, f), 'string', `${k} ${label}`);
        const all = keys.map((k) => flagCopy(k, f)).join(' ') + standardSummary('monthly', f) + standardSummary('annual', f);
        // Trial and annual are only offered when their flag resolves on.
        assert.equal(/\$1 |1-day trial|24h trial/.test(all), f.trialEnabled, `trial copy ${label}`);
        assert.equal(/\/yr|billed yearly|annual billing/.test(all), f.annualEnabled, `annual copy ${label}`);
        // Without card subscriptions the copy sells the 30-day balance activation.
        if (!f.cardSubscriptionEnabled) {
          assert.match(standardSummary('monthly', f), new RegExp(`\\$${P.monthlyUsd} for 30 days</strong>, paid from your Base USDC or Tron USDT balance`));
          assert.equal(standardSummary('annual', f), standardSummary('monthly', f));
        }
        // Every mode a checkout link can resolve to has a label.
        for (const asked of ['trial', 'monthly', 'annual', 'crypto', 'balance']) {
          assert.ok(CTA_LABELS[effectiveCheckoutMode(asked, f)], `${asked} ${label}`);
        }
      }
    }
  }
  const on = resolve({ ...C.features, cardSubscriptionEnabled: true, annualEnabled: true });
  assert.equal(standardSummary('annual', on).startsWith(`<strong>$${P.annualUsd} billed yearly</strong> (equals $${(P.annualUsd / 12).toFixed(2)}/mo`), true);
  assert.equal(flagCopy('no-such-key', on), null);
});

test('no unverified model count on the page', () => {
  assert.doesNotMatch(read('unlimited/index.html'), /100\+/);
});

test('reference speed figures match the measured config fallback', async () => {
  const html = read('unlimited/index.html');
  const { UNLIMITED_FUNNEL_CONFIG: C } = await import('../src/unlimited-config.mjs');
  const f = C.telemetryFallback;
  assert.equal(f.live, false);
  assert.ok(html.includes(`>${f.medianTokPerSec} tok/s<`));
  assert.ok(html.includes(`>${f.p50TtftMs} ms<`));
  assert.ok(html.includes(`>${f.p95TtftMs} ms<`));
  assert.match(html, /measured on api\.malibu\.tech, 40 streamed requests, 17 Dec 2026/);
});
