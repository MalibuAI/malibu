import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import {
  MEMBER_COVERED_MODELS,
  MEMBER_TIERS,
  MEMBER_TIER_WINDOW_DAYS,
  computeMemberSavings,
  discountedRate,
  formatDiscountBpsPct,
  formatMemberUsdRate,
  normalizeMemberTiersCatalog,
  resolveMemberModelDisplay,
} from '../src/plans-data.mjs';
import {
  computeMemberTierDepositUsd,
  formatPlanSubscribeError,
  isMemberTiersEnabled,
  parseLegacyPlanSummary,
  parseMemberTierStatus,
  renderLegacyPlanNoticeHtml,
  renderMemberTiersIncludedHtml,
  renderMemberTiersProgressHtml,
  renderSignedOutHtml,
  resolvePlanDepositPrefill,
} from '../console/views/balance-helpers.mjs';

const ROOT = process.cwd();
const LIVE_CATALOG = {
  plans: [],
  unlimited: { tier: 'unlimited', sales_enabled: true, sold_out: false },
  member_tiers: {
    window_days: 30,
    tiers: [
      { tier: 'starter', min_deposit_credits: 9_000_000, discount_bps: 500 },
      { tier: 'builder', min_deposit_credits: 19_000_000, discount_bps: 800 },
      { tier: 'pro', min_deposit_credits: 49_000_000, discount_bps: 1000 },
      { tier: 'max', min_deposit_credits: 149_000_000, discount_bps: 1200 },
    ],
    models: [
      'deepseek/deepseek-v4.1-flash-1214',
      'deepseek/deepseek-v4.1-flash-1214-uncensored',
      'z-ai/glm-5.3',
      'zai-org/glm-5.3-uncensored',
      'qwen-4-35b-a3b-uncensored',
      'deepseek/deepseek-v4-pro-0813',
      'gpt-6-astra',
      'gpt-6.2-astra',
      'gpt-6.1-sol',
      'gpt-6.2-sol',
      'x-ai/grok-4.7',
    ],
  },
};

test('MEMBER_TIERS and MEMBER_COVERED_MODELS define the four tiers, 11 covered models, and exclude Claude/-tee', () => {
  assert.equal(MEMBER_TIER_WINDOW_DAYS, 30);
  assert.deepEqual(
    MEMBER_TIERS.map((t) => [t.id, t.minDepositCredits, t.discountBps]),
    [
      ['starter', 9_000_000, 500],
      ['builder', 19_000_000, 800],
      ['pro', 49_000_000, 1000],
      ['max', 149_000_000, 1200],
    ],
  );
  assert.equal(MEMBER_COVERED_MODELS.length, 11);
  assert.deepEqual(
    MEMBER_COVERED_MODELS.map((m) => m.apiId),
    LIVE_CATALOG.member_tiers.models,
  );
  for (const m of MEMBER_COVERED_MODELS) {
    assert.equal(/claude|anthropic/i.test(m.apiId), false, `Claude model must be excluded: ${m.apiId}`);
    assert.equal(/-tee$/i.test(m.apiId), false, `TEE SKU must be excluded: ${m.apiId}`);
    assert.equal('payg' in m, false, `Hardcoded PAYG rate must not live in MEMBER_COVERED_MODELS: ${m.apiId}`);
  }
  assert.equal(resolveMemberModelDisplay('deepseek/deepseek-v4.1-flash-1214-uncensored-tee').payg, null);
  assert.equal(formatDiscountBpsPct(500), '5%');
  assert.equal(formatDiscountBpsPct(1250), '12.5%');
  assert.equal(discountedRate(1.0, 1200), 0.88);
  assert.equal(formatMemberUsdRate(discountedRate(3.89, 1200)), '$3.423');
});

test('normalizeMemberTiersCatalog and isMemberTiersEnabled gate cleanly on catalog presence', () => {
  assert.equal(normalizeMemberTiersCatalog(null), null);
  assert.equal(normalizeMemberTiersCatalog({ unavailable: true }), null);
  assert.equal(normalizeMemberTiersCatalog({ plans: [], unlimited: {} }), null);
  assert.equal(normalizeMemberTiersCatalog({ member_tiers: { tiers: [], models: ['gpt-6-astra'] } }), null);
  assert.equal(isMemberTiersEnabled({ plans: [] }), false);

  assert.equal(isMemberTiersEnabled(LIVE_CATALOG), true);
  const norm = normalizeMemberTiersCatalog(LIVE_CATALOG);
  assert.equal(norm.windowDays, 30);
  assert.equal(norm.tiers.length, 4);
  assert.equal(norm.models.length, 11);
  assert.equal(norm.models[0].name, 'DeepSeek V4.1 Flash 1214');
});

test('parseMemberTierStatus handles none, active builder shortfall, and max tiers', () => {
  const disabled = parseMemberTierStatus({}, { plans: [] });
  assert.equal(disabled.enabled, false);

  const none = parseMemberTierStatus(
    {
      member: {
        deposits_30d_credits: 4_500_000,
        next_tier: 'starter',
        next_tier_shortfall_credits: 4_500_000,
        discount_bps: 0,
        models: LIVE_CATALOG.member_tiers.models,
      },
    },
    LIVE_CATALOG,
  );
  assert.equal(none.enabled, true);
  assert.equal(none.tier, '');
  assert.equal(none.deposits30dUsd, 4.5);
  assert.equal(none.nextTier, 'starter');
  assert.equal(none.nextTierShortfallUsd, 4.5);
  assert.equal(none.progressPct, 50);
  assert.equal(none.isMax, false);

  const builder = parseMemberTierStatus(
    {
      member: {
        tier: 'builder',
        active_until_utc: '2027-01-20T00:00:00Z',
        deposits_30d_credits: 25_000_000,
        next_tier: 'pro',
        next_tier_shortfall_credits: 24_000_000,
        discount_bps: 800,
        models: LIVE_CATALOG.member_tiers.models,
      },
    },
    LIVE_CATALOG,
  );
  assert.equal(builder.tierLabel, 'Builder');
  assert.equal(builder.discountLabel, '8%');
  assert.equal(builder.nextTierLabel, 'Pro');
  assert.equal(builder.nextTierShortfallUsd, 24);
  assert.equal(builder.isMax, false);

  // Null discount_bps and null shortfall must be treated as missing (not coerced to 0).
  const nullFields = parseMemberTierStatus(
    {
      member: {
        tier: 'builder',
        discount_bps: null,
        deposits_30d_credits: 20_000_000,
        next_tier: 'pro',
        next_tier_shortfall_credits: null,
      },
    },
    LIVE_CATALOG,
  );
  assert.equal(nullFields.discountBps, 800);
  assert.equal(nullFields.discountLabel, '8%');
  assert.equal(nullFields.nextTierShortfallCredits, 29_000_000);
  assert.equal(nullFields.nextTierShortfallUsd, 29);

  // Missing or unknown next_tier on a non-top tier must NOT mark the account as max.
  const proUnknownNext = parseMemberTierStatus(
    {
      member: {
        tier: 'pro',
        deposits_30d_credits: 50_000_000,
        next_tier: 'future_tier',
        discount_bps: 1000,
        models: LIVE_CATALOG.member_tiers.models,
      },
    },
    LIVE_CATALOG,
  );
  assert.equal(proUnknownNext.isMax, false);
  assert.equal(proUnknownNext.nextTier, '');

  const max = parseMemberTierStatus(
    {
      member: {
        tier: 'max',
        active_until_utc: '2027-01-20T00:00:00Z',
        deposits_30d_credits: 150_000_000,
        discount_bps: 1200,
        models: LIVE_CATALOG.member_tiers.models,
      },
    },
    LIVE_CATALOG,
  );
  assert.equal(max.isMax, true);
  assert.equal(max.progressPct, 100);
  assert.equal(max.discountLabel, '12%');

  const proTier = builder.tiers.find((t) => t.id === 'pro');
  assert.equal(computeMemberTierDepositUsd(proTier, 25_000_000), 24);
  // Already-reached tier suggests a normal qualifying top-up (clamped to minTopupUsd) instead of the full tier price.
  assert.equal(computeMemberTierDepositUsd(proTier, 49_000_000), 10);
  const starterTier = builder.tiers.find((t) => t.id === 'starter');
  assert.equal(computeMemberTierDepositUsd(starterTier, 9_000_000, { minReachedTopupUsd: 10 }), 9);
  // Sub-minimum shortfall clamps Stripe card prefill to minTopupUsd while keeping exact Base USDC shortfall.
  const subMin = resolvePlanDepositPrefill({ shortfallUsd: 0.5, stripeMeta: { minTopupUsd: 10, maxTopupUsd: 500 } });
  assert.equal(subMin.depositAmount, '0.50');
  assert.equal(subMin.stripeAmount, '10');
  assert.equal(subMin.stripeClampedToMin, true);
});

test('member tier renderers, signed-out preview, legacy notice, and 410 handler are accurate and leak-free', () => {
  const norm = normalizeMemberTiersCatalog(LIVE_CATALOG);
  const status = parseMemberTierStatus(
    {
      member: {
        tier: 'builder',
        active_until_utc: '2027-01-20T00:00:00Z',
        deposits_30d_credits: 20_000_000,
        next_tier: 'pro',
        next_tier_shortfall_credits: 29_000_000,
        discount_bps: 800,
        models: LIVE_CATALOG.member_tiers.models,
      },
    },
    LIVE_CATALOG,
  );

  const progressHtml = renderMemberTiersProgressHtml(status);
  assert.match(progressHtml, /\$20\.00 deposited in last 30 days/);
  assert.match(progressHtml, /data-member-deposit-usd="29\.00"/);
  assert.match(progressHtml, /Refunds and open or lost disputes/);
  assert.equal(/[—–]/.test(progressHtml), false);

  const includedHtml = renderMemberTiersIncludedHtml(status);
  assert.match(includedHtml, /11 covered models \(Your discount: -8%\)/);
  assert.match(includedHtml, /8% off live PAYG/);
  assert.match(includedHtml, /Claude models, <code>-tee<\/code> routes/);
  assert.match(includedHtml, /DeepSeek V4\.1 Flash 1214/);
  assert.match(includedHtml, /Grok 4\.7/);
  assert.equal(/\$0\.099|\$3\.890/.test(includedHtml), false, 'Console covered-model list must not display hardcoded PAYG dollar rates');
  assert.equal(/[—–]/.test(includedHtml), false);

  const legacySummary = parseLegacyPlanSummary({
    active: true,
    subscription: { tier: 'builder', billing_mode: 'credit_deposit', expires_at_utc: '2027-01-15T00:00:00Z', auto_renew: true },
  });
  const legacyHtml = renderLegacyPlanNoticeHtml(legacySummary);
  assert.match(legacyHtml, /Legacy Builder Plan active through /);
  assert.match(legacyHtml, /lower of your legacy fixed rate and your member rate per token class until expiry/);
  assert.equal(
    renderLegacyPlanNoticeHtml(parseLegacyPlanSummary({ active: true, subscription: { tier: 'unlimited', billing_mode: 'subscription_fee' } })),
    '',
  );
  assert.equal(
    renderLegacyPlanNoticeHtml(parseLegacyPlanSummary({ active: true, subscription: { tier: 'unknown' } })),
    '',
  );

  const signedOutLive = renderSignedOutHtml('builder', undefined, { memberTiers: norm });
  assert.match(signedOutLive, /Sign in to deposit for Builder \(8% off\)/);
  assert.match(signedOutLive, /11 covered models/);
  assert.match(signedOutLive, /Unlimited Plan/);
  assert.equal(/[—–]/.test(signedOutLive), false);
  assert.equal(/Wholesale Pass/i.test(signedOutLive), false);
  assert.equal(/\bundefined\b/.test(signedOutLive), false);

  // Even when a caller omits discountLabel on memberTiers entries, renderSignedOutHtml derives it from discountBps.
  const signedOutNoLabel = renderSignedOutHtml('starter', undefined, {
    memberTiers: {
      windowDays: 30,
      tiers: [{ id: 'starter', name: 'Starter', shortName: 'Starter', priceUsd: 9, discountBps: 500, badge: '5% off' }],
      models: norm.models,
    },
  });
  assert.match(signedOutNoLabel, /Starter \(5% off\)/);
  assert.equal(/\bundefined\b/.test(signedOutNoLabel), false);

  // Hostile markup and non-numeric values in caller-supplied tier metadata stay inert and escaped.
  const hostileOut = renderSignedOutHtml('starter', undefined, {
    memberTiers: {
      windowDays: 30,
      tiers: [{
        id: 'starter',
        name: '<img src=x onerror=alert(1)>',
        shortName: '<b>Starter</b>',
        priceUsd: 9,
        discountBps: '500',
        discountLabel: '<script>alert(1)</script>',
        badge: '<svg onload=alert(1)>',
      }],
      models: norm.models,
    },
  });
  assert.equal(hostileOut.includes('<img'), false);
  assert.equal(hostileOut.includes('<script>'), false);
  assert.equal(hostileOut.includes('<svg onload'), false);
  assert.ok(hostileOut.includes('Starter'));
  assert.ok(hostileOut.includes('5% off'));

  // Unsorted caller-supplied tiers and missing badge/shortName are normalized and sorted.
  const unsortedOut = renderSignedOutHtml('', undefined, {
    memberTiers: {
      windowDays: 30,
      tiers: [
        { id: 'max', minDepositCredits: 149_000_000, priceUsd: 149, discountBps: 1200 },
        { id: 'starter', minDepositCredits: 9_000_000, priceUsd: 9, discountBps: 500 },
      ],
      models: norm.models,
    },
  });
  assert.match(unsortedOut, /unlock 5% to 12% off 11 covered models/);
  assert.match(unsortedOut, /<span class="badge ">5% off<\/span>/);
  assert.match(unsortedOut, /<strong>Starter<\/strong>/);
  assert.equal(unsortedOut.includes('undefined'), false);

  // Empty tiers do not emit hardcoded 5% / 12% fallbacks, and hostile model names stay escaped.
  const emptyTierProgress = renderMemberTiersProgressHtml({
    ...status,
    tier: '',
    tierObj: null,
    nextTier: '',
    nextTierObj: null,
    isMax: false,
    tiers: [],
  });
  assert.equal(emptyTierProgress.includes('5%'), false);
  assert.equal(emptyTierProgress.includes('12%'), false);

  const hostileIncluded = renderMemberTiersIncludedHtml({
    discountBps: 0,
    tiers: [],
    models: [{ name: '<img src=x onerror=alert(1)>', apiId: 'bad/model' }],
  });
  assert.equal(hostileIncluded.includes('<img'), false);
  assert.ok(hostileIncluded.includes('&lt;img src=x onerror=alert(1)&gt;'));
  assert.equal(hostileIncluded.includes('12%'), false);

  // Out-of-bounds discountBps (>5000) and invalid tier IDs are rejected uniformly.
  const boundedOut = renderSignedOutHtml('', undefined, {
    memberTiers: {
      windowDays: 30,
      tiers: [
        { id: 'bad<id>', minDepositCredits: 9_000_000, discountBps: 500 },
        { id: 'custom', minDepositCredits: 10_000_000, discountBps: 9000 },
      ],
      models: norm.models,
    },
  });
  assert.equal(boundedOut.includes('bad<id>'), false);
  assert.equal(boundedOut.includes('90%'), false);

  // Non-numeric tier deposit inputs fall back safely to minReachedTopupUsd instead of NaN.
  assert.equal(computeMemberTierDepositUsd({ minDepositCredits: 'bad', priceUsd: NaN }, 'bad', { minReachedTopupUsd: 10 }), 10);

  // Invalid tier id markup is rejected by normalizeMemberTiersCatalog.
  const badTierCat = normalizeMemberTiersCatalog({
    member_tiers: {
      window_days: 30,
      tiers: [{ tier: '<img src=x>', min_deposit_credits: 9_000_000, discount_bps: 500 }],
      models: LIVE_CATALOG.member_tiers.models,
    },
  });
  assert.equal(badTierCat, null);

  // Single custom tier renders exact cent-rounded deposit without "X% to X%" range copy.
  const singleOut = renderSignedOutHtml('', undefined, {
    memberTiers: {
      windowDays: 30,
      tiers: [{ id: 'custom', minDepositCredits: 12_500_000, discountBps: 700 }],
      models: norm.models,
    },
  });
  assert.match(singleOut, /unlock 7% off 11 covered models/);
  assert.ok(singleOut.includes('$12.50'));

  const hostileProgress = renderMemberTiersProgressHtml({
    ...status,
    progressPct: '100%;background:url(x)',
    nextTierShortfallUsd: NaN,
  });
  assert.ok(hostileProgress.includes('aria-valuenow="0"'));
  assert.ok(hostileProgress.includes('style="width:0%;"'));
  assert.equal(hostileProgress.includes('background:url'), false);

  const err410 = formatPlanSubscribeError({
    status: 410,
    code: 'plans_replaced_by_member_tiers',
    message: 'Replaced',
  }, { id: 'starter', name: 'Starter Plan', priceUsd: 9 });
  assert.equal(err410.clearPending, true);
  assert.equal(err410.refreshCatalog, true);
  assert.match(err410.message, /Member Tiers unlock automatically/i);

  // Unrelated HTTP 410 errors must NOT trigger member-tiers copy or catalog refresh.
  const other410 = formatPlanSubscribeError({
    status: 410,
    code: 'endpoint_retired',
    message: 'Retired',
  }, { id: 'unlimited', name: 'Unlimited Plan', priceUsd: 29 });
  assert.equal(other410.refreshCatalog, undefined);
  assert.equal(other410.message, 'Retired');

  const calc = computeMemberSavings({
    tierId: 'max',
    modelId: 'gpt-6.2-astra',
    workloadId: 'coding',
    paygRates: { in: 3.89, out: 19.49, cached: 0.29 },
  });
  assert.equal(calc.discountLabel, '12%');
  assert.ok(calc.memberTokens > calc.paygTokens);
  assert.ok(calc.savedValueUsd > 0);
  assert.throws(() => computeMemberSavings({ tierId: 'starter', modelId: 'gpt-6.2-astra' }), TypeError);
});

test('balance.js declares el (data-attr helper), esc, lastPlanCatalog, closed, stripeMeta, and requestedPlanId in mount scope, avoids subscribePlan in member-tier mode, and keeps legacy cancel intact', () => {
  const balanceJs = readFileSync(join(ROOT, 'console/views/balance.js'), 'utf8');
  assert.match(balanceJs, /const el = \(name\) => root\.querySelector\(`\[data-\$\{name\}\]`\);/);
  assert.match(balanceJs, /\bfunction esc\(s\) \{\s*return String\(s \?\? ''\)\.replace\(\/\[&<>\"\]\/g/);
  assert.match(balanceJs, /\bfunction paintConfirmBar\(\)/);
  assert.match(balanceJs, /\bfunction paintUnlimitedCard\(planData\)/);
  assert.match(balanceJs, /\blet lastPlanCatalog = null;/);
  assert.match(balanceJs, /\blet closed = false;/);
  assert.match(balanceJs, /\blet stripeMeta = getStripeCardMeta\(null\);/);
  assert.match(balanceJs, /\blet requestedPlanId = /);
  assert.match(balanceJs, /if \(memberStatus\.enabled\)/);
  assert.match(balanceJs, /data-member-deposit-usd=/);
  assert.match(balanceJs, /Add funds \(restarts 30d\)/);
  assert.match(balanceJs, /cancelBtn\.hidden = !\(isActive && autoRenew\)/);
  assert.match(balanceJs, /if \(tierObj && tierObj\.id !== 'unlimited' && isMemberTiersEnabled\(memberCatalogFor\(lastPlan\)\)\)/);
  // A failed catalog fetch falls back to the built-in member catalog only while /v1/plans/me reports member status.
  assert.match(balanceJs, /const memberCatalogFor = \(planData\) => resolveMemberCatalog\(lastPlanCatalog, planData\);/);
  // Signed out, legacy plans come back only when the catalog lists them.
  assert.match(balanceJs, /if \(!live && !Array\.isArray\(catalog\.plans\)\) return;/);
  assert.doesNotMatch(balanceJs, /parseMemberTierStatus\([^,]+, lastPlanCatalog\)/);
  assert.match(balanceJs, /if \(formatted\.refreshCatalog\)/);
  const plansData = readFileSync(join(ROOT, 'src/plans-data.mjs'), 'utf8');
  assert.doesNotMatch(plansData, /coordinator\/internal\/|billing\.routed_rate_card|SPEC-005/);
});

test('DEFAULT_MEMBER_TIERS_CATALOG normalizes to the built-in tiers and 11 covered models', async () => {
  const { DEFAULT_MEMBER_TIERS_CATALOG, MEMBER_TIERS, MEMBER_COVERED_MODELS, normalizeMemberTiersCatalog } = await import('../src/plans-data.mjs');
  const normalized = normalizeMemberTiersCatalog(DEFAULT_MEMBER_TIERS_CATALOG);
  assert.ok(normalized);
  assert.deepEqual(normalized.tiers.map((t) => [t.id, t.priceUsd, t.discountBps]), MEMBER_TIERS.map((t) => [t.id, t.priceUsd, t.discountBps]));
  assert.deepEqual(normalized.models.map((m) => m.apiId), MEMBER_COVERED_MODELS.map((m) => m.apiId));
  assert.equal(normalized.models.length, 11);
});

test('signed-out Console billing paints built-in member tiers first, never the retired Tier 2 plans', async () => {
  const { readFileSync } = await import('node:fs');
  const balanceJs = readFileSync(new URL('../console/views/balance.js', import.meta.url), 'utf8');
  assert.match(balanceJs, /let memberTiers = normalizeMemberTiersCatalog\(DEFAULT_MEMBER_TIERS_CATALOG\);[\s\S]*?\n    paintSignedOut\(\);\n    if \(!isUnlimitedMode\) \{\n      getPlansCatalog\(\)/);
  assert.match(balanceJs, /root\.innerHTML = renderSignedOutHtml\(targetPlan, undefined, \{\s*\.\.\.signedOutOpts,\s*unlimitedCardHtml: renderUnlimitedPointerCardHtml\(\),\s*memberTiers,\s*tierValue,\s*\}\);/);
  const { renderSignedOutHtml } = await import('../console/views/balance-helpers.mjs');
  const { DEFAULT_MEMBER_TIERS_CATALOG, normalizeMemberTiersCatalog } = await import('../src/plans-data.mjs');
  const html = renderSignedOutHtml('builder', undefined, { memberTiers: normalizeMemberTiersCatalog(DEFAULT_MEMBER_TIERS_CATALOG) });
  assert.doesNotMatch(html, /\$0\.014|\$0\.105|Tier 2|on the 3 models/);
  assert.match(html, /Builder/);
});

test('member catalog fallback keeps member tiers on a 404, empty or malformed catalog while /me reports member status', async () => {
  const { DEFAULT_MEMBER_TIERS_CATALOG, normalizeMemberTiersCatalog, resolveMemberCatalog } = await import('../src/plans-data.mjs');
  const me = { member: { tier: '', discount_bps: 0 } };
  for (const broken of [null, { unavailable: true }, {}, { plans: 'oops' }, { member_tiers: [] }]) {
    assert.equal(resolveMemberCatalog(broken, me), DEFAULT_MEMBER_TIERS_CATALOG, `member tiers kept for ${JSON.stringify(broken)}`);
  }
  // A live catalog with member tiers is used as-is.
  assert.equal(resolveMemberCatalog(DEFAULT_MEMBER_TIERS_CATALOG, {}), DEFAULT_MEMBER_TIERS_CATALOG);
  // A catalog that lists legacy plans without member_tiers means member tiers
  // are off: legacy mode, even if /me still carries a member object.
  const legacy = { plans: [{ tier: 'builder' }] };
  assert.equal(resolveMemberCatalog(legacy, me), legacy);
  assert.equal(resolveMemberCatalog(legacy, {}), legacy);
  assert.equal(normalizeMemberTiersCatalog(resolveMemberCatalog(legacy, me)), null);
  // Broken catalog and no member status: nothing to fall back to.
  assert.equal(resolveMemberCatalog({ unavailable: true }, {}).unavailable, true);
});
