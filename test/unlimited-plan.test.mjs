import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { UNLIMITED_PLAN, WHOLESALE_TIERS } from '../src/plans-data.mjs';
import { hasActiveWholesalePass } from '../console/plans-banner.mjs';
import {
  formatPlanPrice,
  formatPlanSubscribeError,
  parsePlanParam,
  parseUnlimitedPlanSummary,
  renderUnlimitedSpecsGridHtml,
  resolvePlanDepositPrefill,
  resolveUnlimitedCardView,
} from '../console/views/balance-helpers.mjs';

const authModule = await import(
  `data:text/javascript,${encodeURIComponent(readFileSync(join(process.cwd(), 'console/auth.js'), 'utf8'))}`
);
const { extractPreservedReturnQuery, normalizePlanId } = authModule;

test('UNLIMITED_PLAN metadata matches backend V1 spec and stays distinct from Starter to Max Malibu Plans', () => {
  assert.equal(UNLIMITED_PLAN.id, 'unlimited');
  assert.equal(UNLIMITED_PLAN.billingMode, 'subscription_fee');
  assert.equal(UNLIMITED_PLAN.priceUsd, 29);
  assert.equal(UNLIMITED_PLAN.priceCredits, 29_000_000);
  assert.equal(UNLIMITED_PLAN.durationDays, 30);
  assert.equal(UNLIMITED_PLAN.maxConcurrentSlots, 5);
  assert.equal(UNLIMITED_PLAN.model, 'deepseek-v4.1-flash-1214');
  assert.equal(UNLIMITED_PLAN.fairUseUnitsPerPeriod, 0);
  assert.equal(UNLIMITED_PLAN.fairUseUnitsPerDay, 8_000_000);
  assert.equal(UNLIMITED_PLAN.autoRenew, false);
  assert.equal(WHOLESALE_TIERS.some((t) => t.id === 'unlimited'), false);
  assert.equal(parsePlanParam('?plan=UNLIMITED'), 'unlimited');
});

test('parseUnlimitedPlanSummary normalizes live catalog flags, usage, and 7-day renewal window', () => {
  const paused = parseUnlimitedPlanSummary(
    { active: false, unlimited: { active: false } },
    { unlimited: { sales_enabled: false, sold_out: false, price_credits: 25_000_000 } },
  );
  assert.equal(paused.active, false);
  assert.equal(paused.salesEnabled, false);
  assert.equal(paused.soldOut, false);
  assert.equal(paused.priceUsd, 25);

  const soldOut = parseUnlimitedPlanSummary(
    { active: false, unlimited: { active: false } },
    { unlimited: { sales_enabled: true, sold_out: true } },
  );
  assert.equal(soldOut.salesEnabled, true);
  assert.equal(soldOut.soldOut, true);

  const nowMs = Date.parse('2026-12-20T00:00:00Z');
  const activeEarly = parseUnlimitedPlanSummary(
    {
      active: false,
      unlimited: {
        active: true,
        model: 'deepseek/deepseek-v4.1-flash',
        max_concurrent_slots: 2,
        period_end_utc: '2027-01-10T00:00:00Z',
        paid_through_utc: '2027-01-10T00:00:00Z',
        renewable_from_utc: '2027-01-03T00:00:00Z',
        requests: 42,
        prompt_tokens: 120_000,
        completion_tokens: 18_000,
        fair_use_units: 20_000_000,
        fair_use_units_per_period: 100_000_000,
        fair_use_exceeded: false,
        fair_use_units_24h: 3_000_000,
        fair_use_units_per_day: 15_000_000,
        fair_use_daily_exceeded: false,
      },
    },
    { unlimited: { sales_enabled: true, sold_out: false } },
    nowMs,
  );
  assert.equal(activeEarly.active, true);
  assert.equal(activeEarly.model, 'deepseek-v4.1-flash');
  assert.equal(activeEarly.isInRenewalWindow, false);
  assert.equal(activeEarly.fairUsePct, 20);
  assert.equal(activeEarly.fairUseDailyPct, 20);
  assert.equal(activeEarly.fairUseDailyExceeded, false);
  assert.equal(activeEarly.requests, 42);

  const activeDailyCapped = parseUnlimitedPlanSummary(
    {
      unlimited: {
        active: true,
        fair_use_units: 20_000_000,
        fair_use_units_per_period: 100_000_000,
        fair_use_exceeded: false,
        fair_use_units_24h: 15_500_000,
        fair_use_units_per_day: 15_000_000,
        fair_use_daily_exceeded: true,
      },
    },
    { unlimited: { sales_enabled: true, sold_out: false } },
    nowMs,
  );
  assert.equal(activeDailyCapped.fairUsePct, 20);
  assert.equal(activeDailyCapped.fairUseDailyPct, 100);
  assert.equal(activeDailyCapped.fairUseExceeded, false);
  assert.equal(activeDailyCapped.fairUseDailyExceeded, true);
  assert.equal(resolveUnlimitedCardView(activeDailyCapped).badgeText, 'Active · Standard PAYG overflow');

  // Launched plan: no monthly cap (0), slow lane past the rolling 24h allowance.
  const slowLane = parseUnlimitedPlanSummary(
    {
      unlimited: {
        active: true,
        fair_use_units: 40_000_000,
        fair_use_units_per_period: 0,
        fair_use_exceeded: false,
        fair_use_units_24h: 9_000_000,
        fair_use_units_per_day: 8_000_000,
        fair_use_daily_exceeded: true,
        slow_lane: true,
        slow_lane_units_per_hour: 300_000,
      },
    },
    { unlimited: { sales_enabled: true, sold_out: false } },
    nowMs,
  );
  assert.equal(slowLane.fairUseLimit, 0);
  assert.equal(slowLane.fairUsePct, 0);
  assert.equal(slowLane.fairUseDailyPct, 100);
  assert.equal(slowLane.slowLane, true);
  assert.equal(slowLane.slowLaneUnitsPerHour, 300_000);
  assert.equal(resolveUnlimitedCardView(slowLane).badgeText, 'Active · Slow lane');

  const activeNoDailyField = parseUnlimitedPlanSummary(
    {
      unlimited: {
        active: true,
        fair_use_units: 10_000_000,
        fair_use_units_per_period: 100_000_000,
      },
    },
    { unlimited: { sales_enabled: true, sold_out: false } },
    nowMs,
  );
  assert.equal(activeNoDailyField.fairUseDailyLimit, 0);
  assert.equal(activeNoDailyField.fairUseDailyLimitExplicit, false);
  assert.equal(activeNoDailyField.fairUseDailyPct, 0);

  const activeRenewable = parseUnlimitedPlanSummary(
    {
      unlimited: {
        active: true,
        renewable_from_utc: '2026-12-19T00:00:00Z',
        fair_use_units: 105_000_000,
        fair_use_units_per_period: 100_000_000,
        fair_use_exceeded: true,
        fair_use_units_per_day: 0,
      },
    },
    { unlimited: { sales_enabled: true, sold_out: false } },
    nowMs,
  );
  assert.equal(activeRenewable.isInRenewalWindow, true);
  assert.equal(activeRenewable.fairUsePct, 100);
  assert.equal(activeRenewable.fairUseExceeded, true);
  assert.equal(activeRenewable.fairUseDailyLimit, 0);
  assert.equal(activeRenewable.fairUseDailyLimitExplicit, true);
  assert.equal(activeRenewable.fairUseDailyPct, 0);

  const unavailableCatalog = parseUnlimitedPlanSummary(
    { active: false, unlimited: { active: false } },
    { unavailable: true },
  );
  assert.equal(unavailableCatalog.hasCatalog, false);
  assert.equal(unavailableCatalog.salesEnabled, false);
  assert.equal(unavailableCatalog.soldOut, false);
  assert.equal(unavailableCatalog.priceUsd, 29);

  const nullCatalog = parseUnlimitedPlanSummary(
    { active: false, unlimited: { active: false } },
    null,
  );
  assert.equal(nullCatalog.hasCatalog, false);
  assert.equal(nullCatalog.salesEnabled, false);

  const customCatalog = parseUnlimitedPlanSummary(
    { active: false, unlimited: { active: false } },
    { unlimited: { sales_enabled: true, price_credits: 30_000_000, duration_days: 14 } },
  );
  assert.equal(customCatalog.hasCatalog, true);
  assert.equal(customCatalog.salesEnabled, true);
  assert.equal(customCatalog.priceUsd, 30);
  assert.equal(customCatalog.durationDays, 14);
  assert.equal(resolveUnlimitedCardView(customCatalog).ctaLabel, 'Activate ($30 / 14d)');

  assert.equal(hasActiveWholesalePass({ active: false }), false);
  assert.equal(hasActiveWholesalePass({ active: true, subscription: { tier: 'starter' } }), true);
  assert.equal(hasActiveWholesalePass({ active: false, unlimited: { active: true } }), true);

  const omittedSalesFlag = parseUnlimitedPlanSummary(
    { active: false, unlimited: { active: false } },
    { unlimited: { price_credits: 30_000_000 } },
  );
  assert.equal(omittedSalesFlag.salesEnabled, false);

  assert.equal(normalizePlanId('unlimited'), 'unlimited');
  assert.equal(extractPreservedReturnQuery('?plan=unlimited'), 'plan=unlimited');
  assert.deepEqual(
    resolvePlanDepositPrefill({ shortfallUsd: UNLIMITED_PLAN.priceUsd, stripeMeta: { minTopupUsd: 10, maxTopupUsd: 500 } }),
    { depositAmount: '29.00', stripeAmount: '29', stripeClampedToMin: false },
  );

  assert.deepEqual(resolveUnlimitedCardView(unavailableCatalog), {
    badgeText: 'Availability unavailable',
    badgeClass: '',
    ctaLabel: 'Unavailable',
    ctaDisabled: true,
  });
  assert.deepEqual(resolveUnlimitedCardView({ active: false, hasCatalog: true, salesEnabled: false, soldOut: false, priceUsd: 25 }), {
    badgeText: 'Sales paused',
    badgeClass: '',
    ctaLabel: 'Sales paused',
    ctaDisabled: true,
  });
  assert.deepEqual(resolveUnlimitedCardView({ active: false, hasCatalog: true, salesEnabled: true, soldOut: true, priceUsd: 25 }), {
    badgeText: 'Sold out',
    badgeClass: '',
    ctaLabel: 'Sold out',
    ctaDisabled: true,
  });
  assert.deepEqual(resolveUnlimitedCardView({ active: false, hasCatalog: true, salesEnabled: true, soldOut: false, priceUsd: 25 }), {
    badgeText: 'Open',
    badgeClass: 'pro',
    ctaLabel: 'Activate ($25 / 30d)',
    ctaDisabled: false,
  });
  assert.deepEqual(resolveUnlimitedCardView({ active: false, hasCatalog: true, salesEnabled: true, soldOut: false, priceUsd: 25 }, { planInFlight: true }), {
    badgeText: 'Open',
    badgeClass: 'pro',
    ctaLabel: 'Activate ($25 / 30d)',
    ctaDisabled: true,
  });
  assert.deepEqual(resolveUnlimitedCardView(activeEarly), {
    badgeText: 'Active',
    badgeClass: 'pro',
    ctaLabel: `Renewable from ${activeEarly.renewableFromDate}`,
    ctaDisabled: true,
  });
  assert.deepEqual(resolveUnlimitedCardView(activeRenewable), {
    badgeText: 'Active · Standard PAYG overflow',
    badgeClass: '',
    ctaLabel: 'Renew ($29 / 30d)',
    ctaDisabled: false,
  });
  assert.deepEqual(resolveUnlimitedCardView({ ...activeRenewable, hasCatalog: false }), {
    badgeText: 'Active · Standard PAYG overflow',
    badgeClass: '',
    ctaLabel: 'Availability unavailable',
    ctaDisabled: true,
  });
});

test('formatPlanSubscribeError maps Unlimited and Deposit error codes cleanly', () => {
  const rails = { deposit_rails: ['stripe_card', 'base_usdc', 'tron_trc20'] };

  const ins = formatPlanSubscribeError({ status: 402, code: 'insufficient_deposit' }, UNLIMITED_PLAN, rails, 10);
  assert.equal(ins.shortfallUsd, 19);
  assert.match(ins.message, /\$19\.00 more/);
  assert.match(ins.message, /Card, Base USDC, or Tron USDT/);
  assert.match(ins.message, /Unlimited Plan subscription fee/);

  const customIns = formatPlanSubscribeError({ status: 402, code: 'insufficient_deposit' }, { ...UNLIMITED_PLAN, priceUsd: 30 }, rails, 10);
  assert.equal(customIns.shortfallUsd, 20);
  assert.match(customIns.message, /\$20\.00 more/);

  assert.match(formatPlanSubscribeError({ code: 'plan_sales_closed' }, UNLIMITED_PLAN).message, /paused/);
  assert.match(formatPlanSubscribeError({ code: 'plan_sold_out' }, UNLIMITED_PLAN).message, /temporarily full/);
  assert.match(formatPlanSubscribeError({ code: 'plan_already_active' }, UNLIMITED_PLAN).message, /within 7 days/);
  assert.match(formatPlanSubscribeError({ code: 'auto_renew_unsupported' }, UNLIMITED_PLAN).message, /renews by hand.*subscribe by card/);
  assert.match(formatPlanSubscribeError({ code: 'plan_idempotency_conflict' }, UNLIMITED_PLAN).message, /conflicted/);
  assert.equal(formatPlanSubscribeError({ status: 409, message: 'Conflict' }, WHOLESALE_TIERS[0]).clearPending, true);
});

test('plans/index.html, docs, and console expose Unlimited Plan accurately without em dashes or forbidden terms', () => {
  const apiSrc = readFileSync(join(process.cwd(), 'console/api.js'), 'utf8');
  const fmtMatch = apiSrc.match(/export function formatTokenCount\(n\)\s*\{[\s\S]*?\n\}/);
  assert.ok(fmtMatch, 'formatTokenCount must exist in console/api.js');
  const formatTokenCount = new Function(`${fmtMatch[0].replace(/^export /, '')}\nreturn formatTokenCount;`)();
  assert.equal(formatTokenCount(1_818_000_000), '1.82B');
  assert.equal(formatTokenCount(2_000_000_000), '2B');
  assert.equal(formatTokenCount(100_000_000), '100M');

  const highVolume = parseUnlimitedPlanSummary(
    {
      unlimited: {
        active: true,
        prompt_tokens: 1_800_000_000,
        cached_prompt_tokens: 1_746_000_000,
        completion_tokens: 18_000_000,
        fair_use_units: 70_000_000,
        fair_use_units_per_period: 100_000_000,
      },
    },
    { unlimited: { sales_enabled: true, sold_out: false } },
  );
  assert.equal(highVolume.totalTokens, 1_818_000_000);
  assert.equal(highVolume.cacheHitPct, 97);

  const clampedCache = parseUnlimitedPlanSummary({
    unlimited: {
      active: true,
      prompt_tokens: 100,
      cached_prompt_tokens: 500,
      completion_tokens: 25,
    },
  });
  assert.equal(clampedCache.cachedPromptTokens, 100);
  assert.equal(clampedCache.cacheHitPct, 100);
  assert.equal(clampedCache.totalTokens, 125);

  const html = readFileSync(join(process.cwd(), 'plans/index.html'), 'utf8');
  const guide = readFileSync(join(process.cwd(), 'docs/guides/freebuff-freemilk.mdx'), 'utf8');
  const billingDoc = readFileSync(join(process.cwd(), 'docs/network/metering-and-billing.mdx'), 'utf8');
  const balanceJs = readFileSync(join(process.cwd(), 'console/views/balance.js'), 'utf8');
  const balanceHelpersJs = readFileSync(join(process.cwd(), 'console/views/balance-helpers.mjs'), 'utf8');
  const plansDataJs = readFileSync(join(process.cwd(), 'src/plans-data.mjs'), 'utf8');

  // /plans #unlimited sells the launched $29 plan through /unlimited/.
  assert.ok(html.includes('id="unlimited"'));
  assert.equal(html.includes('?plan=unlimited'), false);
  assert.ok(html.includes('href="/unlimited/"'));
  assert.equal(/\/pilot\/|No longer offered|planned|00:00 UTC/i.test(html), false);
  assert.ok(html.includes('no monthly token cap'));
  assert.equal(/subscribers get the upgrade details by email/i.test(html), false);
  assert.equal(/zero 5-hour or weekly lockouts/i.test(html), false);
  assert.ok(balanceJs.includes('renderUnlimitedSpecsGridHtml('));
  assert.ok(balanceHelpersJs.includes('unlimited-specs-grid'));
  assert.ok(renderUnlimitedSpecsGridHtml().includes('deepseek-v4.1-flash-1214'));
  assert.ok(guide.includes('https://malibu.tech/unlimited/'));
  assert.equal(/\/pilot\/|no longer offered/i.test(guide + billingDoc), false);
  // Pages keep the copy-safety checks.
  for (const [label, text] of [
    ['plans/index.html', html],
    ['docs/guides/freebuff-freemilk.mdx', guide],
  ]) {
    for (const old of ['4.5B to 6.8B+', '0.125x', '250M', '250,000,000', '10B cached', '2B uncached']) {
      assert.equal(text.includes(old), false, `${label} must not retain old figure ${old}`);
    }
    assert.equal(/deposit plan/i.test(text), false, `${label} must not use forbidden term Deposit Plan`);
    assert.equal(/zero 5-hour or weekly (lockouts|caps)/i.test(text), false, `${label} must not claim zero Unlimited caps`);
  }
  for (const [label, text] of [
    ['docs/network/metering-and-billing.mdx', billingDoc],
    ['console/views/balance-helpers.mjs', balanceHelpersJs],
    ['console/views/balance.js + balance-helpers.mjs', `${balanceJs}\n${balanceHelpersJs}`],
  ]) {
    // The per-24h unit allowance and its weights are not published (business decision 2026-12-18).
    assert.equal(/\b8M\b|8,000,000|output-equivalent|200M to 400M|codingTokensPerDayRange/.test(text), false, `${label} must not publish the daily unit allowance`);
    assert.equal(text.includes('0.025x'), false, `${label} must not retain old 0.025x cached weight`);
    assert.ok(/slower lane|slow lane/.test(text), `${label} must state the slow lane`);
    assert.equal(text.includes('1.7B to 2.5B+'), false, `${label} must not retain the old monthly token range`);
    assert.equal(text.includes('4.5B to 6.8B+'), false, `${label} must not retain old 4.5B to 6.8B+ range`);
    assert.equal(text.includes('0.125x'), false, `${label} must not retain old 0.125x uncached input weight`);
    assert.equal(text.includes('250M'), false, `${label} must not retain old 250M period allowance`);
    assert.equal(text.includes('250,000,000'), false, `${label} must not retain old 250,000,000 period allowance`);
    assert.equal(text.includes('10B cached'), false, `${label} must not retain old 10B cached ceiling`);
    assert.equal(text.includes('2B uncached'), false, `${label} must not retain old 2B uncached ceiling`);
    assert.equal(/deposit plan/i.test(text), false, `${label} must not use forbidden term Deposit Plan`);
  }
  assert.equal(/deposit plan/i.test(plansDataJs), false, 'src/plans-data.mjs must not use forbidden term Deposit Plan');
  assert.ok(UNLIMITED_PLAN.summary.includes('8M weighted full-speed units'));
  assert.ok(UNLIMITED_PLAN.summary.includes('400k to 200k units/hr'));
  assert.ok(UNLIMITED_PLAN.summary.includes('X-Should-Retry: true'));
  assert.equal(/200M to 400M|output-equivalent/.test(UNLIMITED_PLAN.summary), false);
  assert.ok(UNLIMITED_PLAN.summary.includes('no monthly token cap'));
  assert.ok(UNLIMITED_PLAN.summary.includes('slower lane'));
  assert.equal(UNLIMITED_PLAN.summary.includes('4.5B to 6.8B+'), false);
  assert.equal(UNLIMITED_PLAN.summary.includes('0.125x'), false);
  assert.equal(UNLIMITED_PLAN.summary.includes('250M'), false);
  assert.equal(UNLIMITED_PLAN.summary.includes('10B cached'), false);
  assert.ok(balanceJs.includes('u.fairUseDailyLimit'));
  assert.ok(balanceJs.includes('u.fairUseDailyExceeded'));
  assert.ok(balanceJs.includes('u.fairUseExceeded || u.fairUseDailyExceeded'));
  assert.ok(balanceJs.includes('u.slowLane'));

  const unlimitedIdx = html.indexOf('id="unlimited"');
  const rateCardIdx = html.indexOf('id="rate-card"');
  assert.ok(unlimitedIdx !== -1 && rateCardIdx > unlimitedIdx, 'plans/index.html must contain #unlimited followed by #rate-card');
  const unlimitedSection = html.slice(unlimitedIdx, rateCardIdx);
  assert.equal(/[—–]/.test(unlimitedSection), false, 'Unlimited section must not contain em/en dashes');
  for (const snippet of [
    '8M weighted full-speed units',
    '1x output and reasoning, 0.25x uncached input, 0.005x cached input',
    '5 seats ($145/mo)',
    '400k to 200k units/hr per seat',
    'Retry-After',
    'X-Should-Retry: true',
    'DeepSeek V4.1 Flash 1214',
  ]) {
    assert.ok(unlimitedSection.includes(snippet), `plans/index.html #unlimited must include ${snippet}`);
  }
  assert.equal(/up to 2 seats|\$58\/mo/i.test(unlimitedSection), false, 'plans/index.html #unlimited must not retain stale 2-seat cap copy');
  assert.ok(balanceJs.includes('u.totalTokens'));
  assert.ok(balanceJs.includes('u.cacheHitPct'));

  const vercel = JSON.parse(readFileSync(join(process.cwd(), 'vercel.json'), 'utf8'));
  assert.ok(
    vercel.rewrites.some(
      (r) => r.source === '/unlimited' && r.destination === '/unlimited/index.html',
    ),
  );
  assert.ok(
    vercel.rewrites.some(
      (r) => r.source === '/unlimited/' && r.destination === '/unlimited/index.html',
    ),
  );

  assert.equal(guide.includes('Card checkout shows as coming soon'), false);
  assert.ok(billingDoc.includes('/v1/plans/catalog'));
  assert.ok(billingDoc.includes('billing_mode: subscription_fee'));
  assert.ok(balanceJs.includes('data-pass-subscribe="${esc(UNLIMITED_PLAN.id)}"'));
  assert.ok(balanceJs.includes('resolveTierObj(tierId)'));
  assert.equal(formatPlanPrice(25), '$25');
  assert.equal(formatPlanPrice(24.999999), '$25');
  assert.equal(formatPlanPrice(24.5), '$24.50');
});

test('no remaining betaCap references or retired 50-seat Unlimited cap copy across active surfaces', () => {
  assert.equal('betaCap' in UNLIMITED_PLAN, false);
  const skipDirs = new Set(['node_modules', '.git', 'dist']);
  const textExt = /\.(?:js|mjs|ts|html|mdx|md|json)$/;
  const copyRe = /\b50 max\b|50-subscriber|limited to 50 seats|\b50 seats\b|The Unlimited Plan beta is|up to 2 seats|\b2-seat\b|\$58\/mo|stackable to 2\b/i;
  const walk = (dir) => {
    const out = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (skipDirs.has(entry.name)) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full));
      else if (textExt.test(entry.name)) out.push(full);
    }
    return out;
  };
  const copyDirs = new Set(['console', 'src', 'plans', 'unlimited', 'docs', 'vs', 'content', 'public']);
  for (const root of ['console', 'src', 'plans', 'unlimited', 'docs', 'vs', 'content', 'public', 'scripts']) {
    for (const file of walk(join(process.cwd(), root))) {
      const content = readFileSync(file, 'utf8');
      assert.equal(content.includes('betaCap'), false, `${file} must not reference betaCap`);
      if (copyDirs.has(root)) {
        assert.equal(copyRe.test(content), false, `${file} must not advertise a retired 50-seat beta cap or 2-seat Unlimited cap`);
      }
    }
  }
});

test('no retired 2-stream Unlimited concurrency copy on active surfaces', () => {
  assert.equal(UNLIMITED_PLAN.maxConcurrentSlots, 5);
  // OpenScale Lite really is "2 concurrent agents", so that phrase is allowed.
  // Dated news items keep the wording they shipped with; the feed files are
  // generated from public/news.json, so all of them are skipped.
  const historical = /(?:^|\/)(?:news|whats-new|announcements)\.json$|news-fallback\.mjs$/;
  const staleRe = /\b2 concurrent (?!agents\b)|\b2 (?:parallel|coding-agent) streams|\b2 streams?\b|\b2 Concurrent Streams\b|\$14\.50|3rd (?:in-flight|concurrent) request|third concurrent Unlimited request/;
  // Every page and doc in the repo, including /terms/ and root pages; tests,
  // scripts, internal docs and build output are not public copy, and dated
  // blog posts, like dated news items, keep the wording they shipped with.
  const skip = new Set(['node_modules', 'dist', '.git', 'test', 'scripts', 'docs-internal', 'blog']);
  const walk = (dir) => {
    const out = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (skip.has(entry.name)) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full));
      else if (/\.(?:js|mjs|html|mdx|md|json|txt)$/.test(entry.name)) out.push(full);
    }
    return out;
  };
  const files = walk(process.cwd());
  assert.ok(files.some((f) => f.endsWith(join('terms', 'index.html'))), 'guard must cover /terms/');
  for (const file of files) {
    if (historical.test(file.replaceAll('\\', '/'))) continue;
    const content = readFileSync(file, 'utf8');
    const hit = content.match(staleRe);
    assert.equal(hit, null, `${file} still advertises 2-stream Unlimited concurrency: ${hit?.[0]}`);
  }
});

test('unlimited/index.html FAQ and JSON-LD state slow-lane in-flight concurrency accurately', () => {
  const html = readFileSync(join(process.cwd(), 'unlimited/index.html'), 'utf8');
  assert.equal(html.includes('Your 5 concurrent streams per seat are yours at any hour, all month'), false);
  assert.match(html, /<p>Yes\. There are no 5-hour windows, no weekly lockouts, no monthly token cap, and you are never billed extra\. Each seat runs up to 5 requests in parallel at full speed\. On very heavy days, requests stay live in a paced slower lane \(up to 5 in-flight requests per seat\) instead of cutting you off\.<\/p>/);
  assert.match(html, /<p>There is no monthly token cap and no overage bill\. On very heavy days requests keep running in a slower lane \(up to 5 in-flight requests per seat\) instead of stopping; a paced request may wait or get HTTP 429 with <code>Retry-After<\/code>\.<\/p>/);
  assert.match(html, /\(400k to 200k units\/hr and up to 5 in-flight requests per seat, with retryable HTTP 429/);

  const ldBlocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  assert.ok(ldBlocks.length > 0, 'unlimited/index.html must contain JSON-LD');
  const faqItems = [];
  for (const [, raw] of ldBlocks) {
    const parsed = JSON.parse(raw);
    const graph = Array.isArray(parsed['@graph']) ? parsed['@graph'] : [parsed];
    for (const node of graph) {
      if (node['@type'] === 'FAQPage' && Array.isArray(node.mainEntity)) {
        faqItems.push(...node.mainEntity);
      }
    }
  }
  const byName = new Map(faqItems.map((q) => [q.name, q.acceptedAnswer?.text || '']));
  assert.match(byName.get('Is the Unlimited Plan really an unlimited LLM API?') || '', /up to 5 in-flight requests per seat/);
  assert.match(byName.get('How many concurrent streams are included per $29?') || '', /up to 5 in-flight requests per seat/);
  assert.match(byName.get('What happens on very heavy days?') || '', /up to 5 in-flight requests per seat/);
});
