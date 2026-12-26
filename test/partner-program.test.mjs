import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  FIELDS,
  PATHS,
  applicationErrorText,
  applicationFor,
  buildApplication,
  canApply,
  requestedPath,
} from '../console/views/partner-helpers.mjs';
import { visibleTabs } from '../console/workspace-groups.mjs';
import { MEMBER_TIERS } from '../src/plans-data.mjs';
import { PARTNER_TERMS_VERSION, PARTNER_VOLUME } from '../src/partner-program.mjs';
import { CORE_ROUTES } from '../scripts/build-sitemaps.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const read = (rel) => readFileSync(resolve(ROOT, rel), 'utf8');

const reseller = {
  company: ' Bot Co ',
  website: '',
  contact: 'ana@example.com',
  description: 'A coding bot.\nFor teams.',
  expected_volume: '$200',
  accept_terms: true,
};
const unlimited = { ...reseller, promotion: 'Newsletter', preferred_code: ' BotCo ', needs_integration: true };

test('forms send exactly the fields the API accepts', () => {
  assert.deepEqual(buildApplication(PATHS.resell, reseller, 'v1').payload, {
    path: 'api_reseller',
    terms_version: 'v1',
    company: 'Bot Co',
    website: '',
    contact: 'ana@example.com',
    description: 'A coding bot.\nFor teams.',
    expected_volume: '$200',
  });
  assert.deepEqual(buildApplication(PATHS.unlimited, unlimited, 'v1').payload, {
    path: 'unlimited',
    terms_version: 'v1',
    company: 'Bot Co',
    website: '',
    contact: 'ana@example.com',
    description: 'A coding bot.\nFor teams.',
    expected_volume: '$200',
    promotion: 'Newsletter',
    preferred_code: 'botco',
    needs_integration: true,
  });
});

test('forms point at the first field to fix and need the terms', () => {
  for (const [values, field] of [
    [{ company: '  ' }, 'company'],
    [{ contact: 'ab' }, 'contact'],
    [{ promotion: '' }, 'promotion'],
    [{ description: '😀'.repeat(1001) }, 'description'],
    [{ preferred_code: 'a b' }, 'preferred_code'],
    [{ preferred_code: 'ab' }, 'preferred_code'],
    [{ accept_terms: false }, 'accept_terms'],
    [{ accept_terms: 'on' }, 'accept_terms'],
  ]) {
    const built = buildApplication(PATHS.unlimited, { ...unlimited, ...values }, 'v1');
    assert.equal(built.field, field);
    assert.ok(built.error);
    assert.equal(built.payload, undefined);
  }
  assert.ok(buildApplication(PATHS.unlimited, { ...unlimited, preferred_code: '', description: '😀'.repeat(1000) }, 'v1').payload);
  for (const path of Object.values(PATHS)) assert.equal(new Set(FIELDS[path].map((f) => f.name)).size, FIELDS[path].length);
});

test('applying needs an open program and the terms version this site publishes', () => {
  assert.equal(canApply({ open: true, terms_version: 'v1' }, 'v1'), true);
  assert.equal(canApply({ open: true, terms_version: 'v2' }, 'v1'), false);
  assert.equal(canApply({ open: true, terms_version: '' }, ''), false);
  assert.equal(canApply({ open: false, terms_version: 'v1' }, 'v1'), false);
  assert.equal(canApply(null, 'v1'), false);
  assert.equal(applicationFor({ applications: null }, PATHS.resell), null);
  assert.equal(applicationFor({ applications: [{ path: 'unlimited', status: 'in_review' }] }, PATHS.unlimited).status, 'in_review');
});

test('?apply= opens only a known form', () => {
  assert.equal(requestedPath('?view=partner&apply=resell'), 'api_reseller');
  assert.equal(requestedPath('?apply=unlimited'), 'unlimited');
  for (const q of ['', '?apply=', '?apply=toString', '?apply=__proto__', '?apply=api_reseller']) assert.equal(requestedPath(q), '');
});

test('refusals tell the person what to do', () => {
  assert.match(applicationErrorText({ code: 'terms_not_accepted' }), /Reload/);
  assert.equal(applicationErrorText({ code: 'x', message: 'as sent' }), 'as sent');
  assert.match(applicationErrorText(null), /try again/);
});

test('the Partner tab shows once launched, or when opened by a direct link', () => {
  const ids = (...args) => visibleTabs('account', ...args).map(([id]) => id);
  assert.deepEqual(ids('settings', false), ['settings', 'affiliates', 'flop', 'team']);
  assert.ok(ids('partner', false).includes('partner'));
  assert.ok(ids('settings', true).includes('partner'));
  assert.deepEqual(visibleTabs('usage', 'activity', false).map(([id]) => id), ['activity', 'limits']);
});

test('the program launches as a whole: terms page, search engines and version together', () => {
  const launched = Boolean(PARTNER_TERMS_VERSION);
  assert.equal(existsSync(resolve(ROOT, 'partners/terms/index.html')), launched, 'partner terms page');
  assert.equal(!/<meta name="robots" content="noindex/.test(read('partners/index.html')), launched, 'indexed');
  assert.equal(CORE_ROUTES.includes('/partners/'), launched, 'sitemap');
  if (launched) assert.ok(read('partners/terms/index.html').includes(PARTNER_TERMS_VERSION), 'terms page shows its version');
});

test('the partner page shows the live member discounts and the volume rule', () => {
  const html = read('partners/index.html');
  const rows = [...html.matchAll(/<tr><td>\$(\d+)<\/td><td>(\d+)% off<\/td><\/tr>/g)].map((m) => [Number(m[1]), Number(m[2])]);
  assert.deepEqual(rows, MEMBER_TIERS.map((t) => [t.priceUsd, t.discountPct]));
  assert.ok(html.includes(`${PARTNER_VOLUME.discountPct}% off ${PARTNER_VOLUME.model} at $${PARTNER_VOLUME.minMonthlyUsd} a month*`));
  assert.ok(html.includes('/console/partner/?apply=resell') && html.includes('/console/partner/?apply=unlimited'));
});

test('partner stats live in the Partner view only', () => {
  const portal = read('console/views/partner-portal.js');
  assert.match(portal, /refreshSeq/);
  assert.match(portal, /trendSeq/);
  assert.match(portal, /getAffiliateProgramStatements/);
  const referrals = read('console/views/affiliates.js');
  assert.doesNotMatch(referrals, /getAffiliateProgramStatements|Monthly Statements/);
  assert.match(referrals, /navigate\?\.\('partner'\)/);
});

test('the requested form survives sign-in, other values do not', async () => {
  const { extractPreservedReturnQuery } = await import(`data:text/javascript,${encodeURIComponent(read('console/auth.js'))}`);
  assert.equal(extractPreservedReturnQuery('?view=partner&apply=unlimited'), 'view=partner&apply=unlimited');
  assert.equal(extractPreservedReturnQuery('?view=partner&apply=javascript:x'), 'view=partner');
});
