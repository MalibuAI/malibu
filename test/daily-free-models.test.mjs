import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  DAILY_FREE_RESET_TEXT,
  FREE_ACCESS_TIERS,
  extractPaidAlternative,
  getFreeAccessTier,
  listActiveFreeAccessModels,
  parseFreeAccess,
  freeModelBadgeLabel,
  freeModelLimitLabel,
  renderDailyFreeModelsPanelHtml,
} from '../console/free-access-helpers.mjs';
import { renderQuotaExhaustedCtaHtml } from '../console/keys-snippets.mjs';
import { unifiedModelMatchesFilter } from '../src/models-data.mjs';

test('FREE_ACCESS_TIERS defines Test Drive, Entry Paid, and Pro & Up with official naming', () => {
  assert.equal(DAILY_FREE_RESET_TEXT, '00:00 UTC');
  assert.equal(FREE_ACCESS_TIERS.length, 3);
  assert.deepEqual(
    FREE_ACCESS_TIERS.map((t) => [t.id, t.label, t.dailyLimit]),
    [
      ['test_drive', 'Test Drive', 25],
      ['entry_paid', 'Entry Paid', 100],
      ['pro_plus', 'Pro & Up', 250],
    ],
  );
  assert.match(getFreeAccessTier('test_drive').requirement, /GitHub or Google/i);
  assert.match(getFreeAccessTier('entry_paid').requirement, /Starter Plan.*Builder Plan/);
  assert.match(getFreeAccessTier('pro_plus').requirement, /Pro Plan.*Max Plan.*Unlimited Plan/);
  assert.equal(getFreeAccessTier('unknown'), null);
});

test('parseFreeAccess parses valid free_access metadata and rejects invalid entries', () => {
  assert.equal(parseFreeAccess(null), null);
  assert.equal(parseFreeAccess({ id: 'gpt-6.2-astra' }), null);
  assert.equal(parseFreeAccess({ id: 'x-free', free_access: { min_tier: 'bogus' } }), null);
  assert.equal(
    parseFreeAccess({ id: 'x-free', free_access: { min_tier: 'bogus', requires: 'verified_account' } }),
    null,
  );

  const parsed = parseFreeAccess({
    id: 'glm-5.3-flash-free',
    free_access: {
      min_tier: 'test_drive',
      requires: 'verified_account',
      paid_alternative: 'glm-5.3-flash',
    },
  });
  assert.deepEqual(parsed, {
    minTier: 'test_drive',
    tierLabel: 'Test Drive',
    dailyLimit: 25,
    requires: 'verified_account',
    requirement: 'Verified GitHub or Google signup (no card)',
    paidAlternative: 'glm-5.3-flash',
  });

  // Fallback by `requires` when `min_tier` is absent
  const byRequires = parseFreeAccess({
    id: 'deepseek-free',
    free_access: {
      requires: 'pro_max_or_unlimited_subscription',
      paid_alternative: 'deepseek-v4.1-flash-1214',
    },
  });
  assert.equal(byRequires.minTier, 'pro_plus');
  assert.equal(byRequires.dailyLimit, 250);
  assert.equal(byRequires.tierLabel, 'Pro & Up');
});

test('listActiveFreeAccessModels filters inactive entries and sorts by tier', () => {
  assert.deepEqual(listActiveFreeAccessModels({ data: [] }), []);
  assert.deepEqual(listActiveFreeAccessModels(null), []);

  const models = listActiveFreeAccessModels({
    data: [
      {
        id: 'pro-model-free',
        available: true,
        free_access: { min_tier: 'pro_plus', paid_alternative: 'pro-model' },
      },
      {
        id: 'offline-free',
        available: false,
        free_access: { min_tier: 'test_drive', paid_alternative: 'offline' },
      },
      {
        id: 'paid-only',
        available: true,
      },
      {
        id: 'starter-free',
        available: true,
        free_access: { min_tier: 'test_drive', paid_alternative: 'starter' },
      },
      {
        id: 'entry-free',
        available: true,
        free_access: { min_tier: 'entry_paid', paid_alternative: 'entry' },
      },
    ],
  }, { displayName: (id) => `Display:${id}` });

  assert.deepEqual(models.map((m) => m.id), ['starter-free', 'entry-free', 'pro-model-free']);
  assert.equal(models[0].name, 'Display:starter-free');
  assert.equal(models[0].freeAccess.paidAlternative, 'starter');
});

test('extractPaidAlternative extracts from X-Malibu-Paid-Alternative header or JSON body', () => {
  const fromHeaders = extractPaidAlternative({
    headers: new Headers({ 'X-Malibu-Paid-Alternative': 'deepseek-v4.1-flash-1214' }),
  });
  assert.equal(fromHeaders, 'deepseek-v4.1-flash-1214');

  const fromPlainObjHeaders = extractPaidAlternative({
    headers: { 'x-malibu-paid-alternative': 'glm-5.3-flash' },
  });
  assert.equal(fromPlainObjHeaders, 'glm-5.3-flash');

  const fromTopLevelBody = extractPaidAlternative({
    body: { error: { code: 'quota_exhausted' }, paid_alternative: 'gpt-6-luna' },
  });
  assert.equal(fromTopLevelBody, 'gpt-6-luna');

  const fromNestedErrorBody = extractPaidAlternative(
    null,
    JSON.stringify({ error: { code: 'quota_exhausted', paid_alternative: 'deepseek-v4.1-flash-1214-uncensored' } }),
  );
  assert.equal(fromNestedErrorBody, 'deepseek-v4.1-flash-1214-uncensored');

  const fromErrorMessage = extractPaidAlternative(
    new Error('chat 429: {"error":{"code":"quota_exhausted","paid_alternative":"glm-5.3-flash"}}'),
  );
  assert.equal(fromErrorMessage, 'glm-5.3-flash');

  const fromDirectProp = extractPaidAlternative({ paidAlternative: 'custom-paid' });
  assert.equal(fromDirectProp, 'custom-paid');

  assert.equal(extractPaidAlternative(new Error('chat 429: plain text')), '');
  assert.equal(extractPaidAlternative(null, ''), '');

  // Reject unsafe or malformed paid_alternative slugs
  for (const bad of ['../etc/passwd', 'javascript:alert(1)', 'https://evil.com/x', 'model?x=1', 'a/b/c', 'has space']) {
    assert.equal(extractPaidAlternative({ headers: { 'X-Malibu-Paid-Alternative': bad } }), '', `should reject header ${bad}`);
    assert.equal(parseFreeAccess({ id: 'x-free', free_access: { min_tier: 'test_drive', paid_alternative: bad } }).paidAlternative, '', `should reject free_access ${bad}`);
  }
  assert.equal(
    extractPaidAlternative({ headers: { 'X-Malibu-Paid-Alternative': 'deepseek/deepseek-v4.1-flash-1214' } }),
    'deepseek/deepseek-v4.1-flash-1214',
  );
});

test('renderDailyFreeModelsPanelHtml degrades cleanly when empty and lists models when present', () => {
  const emptyHtml = renderDailyFreeModelsPanelHtml({ models: [] });
  assert.ok(emptyHtml.includes('Daily FREE Models'));
  assert.ok(emptyHtml.includes('25 reqs/day'));
  assert.ok(emptyHtml.includes('100 reqs/day'));
  assert.ok(emptyHtml.includes('250 reqs/day'));
  assert.ok(emptyHtml.includes('00:00 UTC'));
  assert.ok(emptyHtml.includes('data-free-models-empty'));
  assert.ok(emptyHtml.includes('Upgrade / Add $5+'));
  assert.equal(emptyHtml.includes('data-copy-free-id'), false);

  const filledHtml = renderDailyFreeModelsPanelHtml({
    models: [
      {
        id: 'glm-5.3-flash-free',
        name: 'GLM 5.3 Flash',
        freeAccess: parseFreeAccess({
          id: 'glm-5.3-flash-free',
          free_access: { min_tier: 'test_drive', paid_alternative: 'glm-5.3-flash' },
        }),
      },
    ],
  });
  assert.ok(filledHtml.includes('data-copy-free-id="glm-5.3-flash-free"'));
  assert.ok(filledHtml.includes('glm-5.3-flash'));
  assert.ok(filledHtml.includes('badge-free'));
  assert.equal(filledHtml.includes('data-free-models-empty'), false);
});

test('a free model label never reads as the viewer\'s own limit', () => {
  const label = (min_tier) => freeModelLimitLabel(parseFreeAccess({ free_access: { min_tier } }));
  assert.equal(label('test_drive'), 'From 25 reqs/day');
  assert.equal(label('entry_paid'), 'From 100 reqs/day');
  assert.equal(label('pro_plus'), '250 reqs/day');
  assert.equal(freeModelLimitLabel(null), 'Free');
  const badge = (min_tier) => freeModelBadgeLabel(parseFreeAccess({ free_access: { min_tier } }));
  assert.equal(badge('test_drive'), 'From 25 reqs/day · Any verified account');
  assert.equal(badge('entry_paid'), 'From 100 reqs/day · $5+ deposit or any paid plan');
  assert.equal(badge('pro_plus'), '250 reqs/day · Pro, Max, or Unlimited Plan');
  // Model lists must say who can use the model, not only its limit.
  const source = (file) => readFileSync(join(process.cwd(), file), 'utf8');
  assert.match(source('console/views/models.js'), /freeModelLimitLabel\(freeAccess\).*freeModelOpenTo\(freeAccess\)/);
  assert.match(source('src/models-data.mjs'), /freeModelBadgeLabel\(item\.freeAccess\)/);
  const html = renderDailyFreeModelsPanelHtml({
    models: [{ id: 'glm-5.3-flash-free', name: 'GLM 5.3 Flash', freeAccess: parseFreeAccess({ free_access: { min_tier: 'test_drive' } }) }],
  });
  assert.ok(html.includes('From 25 reqs/day'));
  assert.equal(html.includes('Test Drive · 25'), false);
  assert.ok(html.includes('Your daily limit depends on your account tier, not the model'));
});

test('renderQuotaExhaustedCtaHtml renders 1-click paid switch when paidAlternative is set', () => {
  const html = renderQuotaExhaustedCtaHtml({
    code: 'quota_exhausted',
    paidAlternative: 'glm-5.3-flash',
    paidAlternativeLabel: 'GLM 5.3 Flash',
  });
  assert.ok(html.includes('Daily free limit reached'));
  assert.ok(html.includes('balance was not charged'));
  assert.ok(html.includes('00:00 UTC'));
  assert.ok(html.includes('data-quota-switch-paid'));
  assert.ok(html.includes('data-paid-model="glm-5.3-flash"'));
  assert.ok(html.includes('Switch to GLM 5.3 Flash'));
});

test('unifiedModelMatchesFilter supports free filter strictly for freeAccess rows', () => {
  const freeAccessItem = {
    id: 'glm-5.3-flash-free',
    name: 'GLM 5.3 Flash',
    source: 'router',
    kind: 'stock',
    modality: 'text',
    status: 'live',
    freeAccess: { minTier: 'test_drive', tierLabel: 'Test Drive', dailyLimit: 25, paidAlternative: 'glm-5.3-flash' },
  };
  const legacyQuotaItem = {
    id: 'glm-5.3-flash-uncensored',
    name: 'GLM 5.3 Flash Uncensored',
    source: 'apple_silicon',
    kind: 'uncensored',
    modality: 'text',
    status: 'live',
  };
  const paidAppleItem = {
    id: 'inkling-2-mini',
    name: 'Inkling 2 Mini',
    source: 'apple_silicon',
    kind: 'stock',
    modality: 'text',
    status: 'live',
  };
  const paidRouterItem = {
    id: 'claude-sonnet-5.5',
    name: 'Claude Sonnet 5.5',
    source: 'router',
    kind: 'stock',
    modality: 'text',
    status: 'live',
  };

  assert.equal(unifiedModelMatchesFilter(freeAccessItem, 'free'), true);
  assert.equal(unifiedModelMatchesFilter(legacyQuotaItem, 'free'), false);
  assert.equal(unifiedModelMatchesFilter(paidAppleItem, 'free'), false);
  assert.equal(unifiedModelMatchesFilter(paidRouterItem, 'free'), false);
});

test('static website and docs tier limits stay in sync with FREE_ACCESS_TIERS', () => {
  const [testDrive, entryPaid, proPlus] = FREE_ACCESS_TIERS;
  const modelsHtml = readFileSync(join(process.cwd(), 'models/index.html'), 'utf8');
  const plansHtml = readFileSync(join(process.cwd(), 'plans/index.html'), 'utf8');
  const unlimitedHtml = readFileSync(join(process.cwd(), 'unlimited/index.html'), 'utf8');
  const docsMdx = readFileSync(join(process.cwd(), 'docs/getting-started/daily-free-models.mdx'), 'utf8');

  for (const tier of [testDrive, entryPaid, proPlus]) {
    assert.ok(modelsHtml.includes(`${tier.dailyLimit} reqs/day`), `models/index.html missing ${tier.dailyLimit} reqs/day`);
    assert.ok(docsMdx.includes(`${tier.dailyLimit} reqs/day`), `docs missing ${tier.dailyLimit} reqs/day`);
  }
  assert.ok(plansHtml.includes(`${entryPaid.dailyLimit} reqs/day`));
  assert.ok(plansHtml.includes(`${proPlus.dailyLimit} reqs/day`));
  assert.ok(unlimitedHtml.includes(`${proPlus.dailyLimit} reqs/day`));
});

test('new docs and helper contain no forbidden terms or em dashes', () => {
  const files = [
    'console/free-access-helpers.mjs',
    'docs/getting-started/daily-free-models.mdx',
  ];
  const forbidden = /\b(streamvc|macprovider|experiential|experientiallabs|architect|venice|marin|refuseless|fortytwo|pearl|wholesale pass)\b/i;
  for (const rel of files) {
    const content = readFileSync(join(process.cwd(), rel), 'utf8');
    assert.equal(forbidden.test(content), false, `${rel} contains forbidden term`);
    assert.equal(/[—–]/.test(content), false, `${rel} contains em/en dash`);
  }
});
