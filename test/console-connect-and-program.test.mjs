import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

import {
  buildPostConnectCta,
  intentFromSearch,
  normalizeConnectIntent,
} from '../console/views/connect-helpers.mjs';
import {
  buildDeviceAuthSnippet,
  buildProviderSnippet,
  formatBpsPct,
  formatCentsUsd,
  formatCreditsUsd,
  formatPlanBuyersSummary,
  formatPlanTierLabel,
  normalizeTimeseriesRows,
  sanitizeMalibuProgramUrl,
  statementStatusClass,
} from '../console/views/affiliates-program-helpers.mjs';
import { UNLIMITED_PLAN } from '../src/plans-data.mjs';

const ROOT = resolve(import.meta.dirname, '..');

test('connect intent helpers parse allowlisted hints cleanly', () => {
  assert.equal(normalizeConnectIntent('UNLIMITED'), 'unlimited');
  assert.equal(normalizeConnectIntent('plans'), 'plans');
  assert.equal(normalizeConnectIntent('payg'), 'payg');
  assert.equal(normalizeConnectIntent('unknown'), '');
  assert.equal(intentFromSearch('?view=connect&code=BCDF-GHJK&intent=Unlimited'), 'unlimited');
  assert.equal(intentFromSearch('?intent=bogus'), '');
  assert.equal(intentFromSearch(''), '');
});

test('console/auth.js preserves allowlisted intent across sign-in and drops invalid values', async () => {
  const authSrc = readFileSync(resolve(ROOT, 'console/auth.js'), 'utf8');
  const { extractPreservedReturnQuery } = await import(
    `data:text/javascript,${encodeURIComponent(authSrc)}`
  );
  const ok = new URLSearchParams(extractPreservedReturnQuery('?view=connect&code=BCDF-GHJK&intent=unlimited&extra=1'));
  assert.equal(ok.get('view'), 'connect');
  assert.equal(ok.get('code'), 'BCDF-GHJK');
  assert.equal(ok.get('intent'), 'unlimited');
  assert.equal(ok.get('extra'), null);

  const bad = new URLSearchParams(extractPreservedReturnQuery('?view=connect&intent=bogus'));
  assert.equal(bad.get('intent'), null);
});

test('console/views/connect.js captures referral attribution and syncs on connect', () => {
  const view = readFileSync(resolve(ROOT, 'console/views/connect.js'), 'utf8');
  assert.match(view, /captureFirstTouchReferral\(\)/);
  assert.match(view, /syncStoredReferralIfNeeded\('connect'\)/);
  assert.match(view, /buildPostConnectCta\(/);
  assert.match(view, /savePendingPlan\(go\.dataset\.ctaPlan\)/);
});

test('buildPostConnectCta tailors guidance by intent and account readiness', () => {
  const readyUnlimited = buildPostConnectCta({
    clientName: 'codex-cli',
    intent: 'unlimited',
    planSummary: { unlimited: { active: true } },
  });
  assert.equal(readyUnlimited.ready, true);
  assert.equal(readyUnlimited.primaryAction, null);
  assert.match(readyUnlimited.body, /codex-cli/);

  const needsUnlimited = buildPostConnectCta({
    clientName: 'codex-cli',
    intent: 'unlimited',
    planSummary: { active: false, available_credits: 0, unlimited: { active: false } },
  });
  assert.equal(needsUnlimited.ready, false);
  assert.equal(needsUnlimited.primaryAction?.plan, 'unlimited');
  assert.ok(needsUnlimited.body.includes(UNLIMITED_PLAN.name));
  assert.ok(needsUnlimited.body.includes(`$${UNLIMITED_PLAN.priceUsd}/${UNLIMITED_PLAN.durationDays}d`));

  const needsPlans = buildPostConnectCta({
    clientName: 'studio',
    intent: 'plans',
    planSummary: { active: false, available_credits: 0 },
  });
  assert.equal(needsPlans.ready, false);
  assert.equal(needsPlans.primaryAction?.href, '/plans/');
  assert.match(needsPlans.body, /Starter Plan.*Builder Plan.*Pro Plan.*Max Plan/);

  const readyPlans = buildPostConnectCta({
    clientName: 'studio',
    intent: 'plans',
    planSummary: { active: true, subscription: { tier: 'builder' } },
  });
  assert.equal(readyPlans.ready, true);

  const needsPayg = buildPostConnectCta({
    clientName: 'agent',
    intent: 'payg',
    planSummary: null,
  });
  assert.equal(needsPayg.ready, false);
  assert.equal(needsPayg.primaryAction?.view, 'balance');

  const readyPayg = buildPostConnectCta({
    clientName: 'agent',
    intent: 'payg',
    planSummary: { available_credits: 5_000_000 },
  });
  assert.equal(readyPayg.ready, true);
});

test('affiliates-program-helpers format money, bps, tiers, snippets, and timeseries rows', () => {
  assert.equal(formatCentsUsd(0), '$0.00');
  assert.equal(formatCentsUsd(123456), '$1,234.56');
  assert.equal(formatCentsUsd(-1250), '-$12.50');

  assert.equal(formatCreditsUsd(2_500_000), '$2.50');
  assert.equal(formatCreditsUsd(-1_250_000), '-$1.25');

  assert.equal(formatBpsPct(2000), '20%');
  assert.equal(formatBpsPct(1250), '12.5%');
  assert.equal(formatBpsPct(500), '5%');

  assert.equal(formatPlanTierLabel('starter'), 'Starter Plan');
  assert.equal(formatPlanTierLabel('builder'), 'Builder Plan');
  assert.equal(formatPlanTierLabel('pro'), 'Pro Plan');
  assert.equal(formatPlanTierLabel('max'), 'Max Plan');
  assert.equal(formatPlanTierLabel('custom'), 'Custom');

  const planSummary = formatPlanBuyersSummary({ max: 1, starter: 3, custom: 2, builder: 4 });
  assert.equal(planSummary.totalCount, 10);
  assert.deepEqual(
    planSummary.rows.map((r) => r.label),
    ['Starter Plan', 'Builder Plan', 'Max Plan', 'Custom'],
  );

  const deviceSnippet = buildDeviceAuthSnippet('demo', 'plans');
  assert.match(deviceSnippet, /https:\/\/api\.malibu\.tech\/v1\/auth\/device\/start/);
  assert.match(deviceSnippet, /"ref":"demo"/);
  assert.match(deviceSnippet, /"intent":"plans"/);

  const injectedSnippet = buildDeviceAuthSnippet(`a'b"\\c`, 'unlimited');
  assert.match(injectedSnippet, /"ref":"a'\\''b\\"\\\\c"/);

  assert.equal(
    sanitizeMalibuProgramUrl('https://malibu.tech/plans/?ref=demo', 'https://malibu.tech/plans/'),
    'https://malibu.tech/plans/?ref=demo',
  );
  assert.equal(
    sanitizeMalibuProgramUrl('https://evil.example/?ref=demo', 'https://malibu.tech/plans/'),
    'https://malibu.tech/plans/',
  );
  assert.equal(
    sanitizeMalibuProgramUrl('javascript:alert(1)', 'https://malibu.tech/'),
    'https://malibu.tech/',
  );

  const providerSnippet = buildProviderSnippet();
  assert.match(providerSnippet, /https:\/\/api\.malibu\.tech\/v1/);

  const trend = normalizeTimeseriesRows([
    { period: '2026-12-01', clicks: 5, attributed: 1, unlimited_paid_invoices: 0, unlimited_share_cents: 0, payg_crypto_commission_credits: 0 },
    { period: '2026-12-03', clicks: 10, attributed: 2, unlimited_paid_invoices: 1, unlimited_share_cents: 500, payg_crypto_commission_credits: 0 },
  ]);
  assert.equal(trend[0].period, '2026-12-03');
  assert.equal(trend[0].barPct, 100);
  assert.equal(trend[1].period, '2026-12-01');
  assert.ok(trend[1].barPct >= 4 && trend[1].barPct < 100);

  assert.equal(statementStatusClass('paid'), 'pro');
  assert.equal(statementStatusClass('payable'), 'pro');
  assert.equal(statementStatusClass('pending'), '');
  assert.equal(statementStatusClass('open'), '');
});

test('app-integrations doc is registered and respects copy-guard and naming rules', () => {
  const docsJson = JSON.parse(readFileSync(resolve(ROOT, 'docs/docs.json'), 'utf8'));
  const routerGroup = docsJson.navigation.groups.find((g) => g.group === 'Router & API');
  assert.ok(routerGroup, 'Router & API group missing in docs/docs.json');
  assert.ok(routerGroup.pages.includes('guides/app-integrations'), 'guides/app-integrations not registered in docs.json');

  const doc = readFileSync(resolve(ROOT, 'docs/guides/app-integrations.mdx'), 'utf8');
  assert.equal(/\b(partner|partners|upstream|reseller|third-party|third parties|openrouter|chutes|phala|venice)\b/i.test(doc), false);
  assert.equal(/Wholesale Pass/i.test(doc), false);
  assert.match(doc, /\/v1\/auth\/device\/start/);
  assert.match(doc, /\/v1\/auth\/device\/poll/);
  assert.match(doc, /\/v1\/affiliate\/program\/me/);
  assert.match(doc, /\/v1\/affiliate\/program\/summary/);
  assert.match(doc, /\/v1\/affiliate\/program\/statements/);
  assert.match(doc, /\/v1\/affiliate\/program\/timeseries/);

  const apiJs = readFileSync(resolve(ROOT, 'console/api.js'), 'utf8');
  assert.equal(/\b(partner|partners|upstream|reseller|third-party|third parties|openrouter|chutes|phala|venice)\b/i.test(apiJs), false);
  assert.match(apiJs, /function throwGatewayError[\s\S]*?err\.status = r\.status;[\s\S]*?err\.code = gatewayErrorCode\(payload\);/);
  for (const fn of [
    'getMyPlan',
    'syncStoredReferralIfNeeded',
    'getAffiliateProgramMe',
    'getAffiliateProgramSummary',
    'getAffiliateProgramStatements',
    'getAffiliateProgramTimeseries',
  ]) {
    assert.match(apiJs, new RegExp(`export async function ${fn}\\(`), `console/api.js missing export ${fn}`);
  }
  const authJs = readFileSync(resolve(ROOT, 'console/auth.js'), 'utf8');
  assert.match(authJs, /export function savePendingPlan\(/, 'console/auth.js missing export savePendingPlan');

  const connectJs = readFileSync(resolve(ROOT, 'console/views/connect.js'), 'utf8');
  assert.match(connectJs, /data-connect-cta/);
  const affiliatesJs = readFileSync(resolve(ROOT, 'console/views/affiliates.js'), 'utf8');
  assert.match(affiliatesJs, /refreshSeq/);
  assert.match(affiliatesJs, /trendSeq/);
});
