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
  isFreeModelUnlocked,
  parseFreeAccessAccountStatus,
  renderDailyFreeModelsPanelHtml,
  renderFreeUsageStripHtml,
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

test('parseFreeAccessAccountStatus and isFreeModelUnlocked handle all tiers and fallbacks', () => {
  assert.equal(parseFreeAccessAccountStatus(null), null);
  assert.equal(parseFreeAccessAccountStatus({}), null);
  assert.equal(parseFreeAccessAccountStatus({ free_access: 'bad' }), null);

  const disabled = parseFreeAccessAccountStatus({ free_access: { enabled: false, tier: 'none', entitled: false } });
  assert.equal(disabled.enabled, false);
  assert.equal(disabled.entitled, false);

  const invalidTier = parseFreeAccessAccountStatus({
    free_access: { enabled: true, tier: 'bogus', entitled: true, daily_limit: 99, used_today: 2 },
  });
  assert.equal(invalidTier.enabled, true);
  assert.equal(invalidTier.entitled, false);
  assert.equal(invalidTier.tier, 'none');
  assert.equal(invalidTier.dailyLimit, 0);

  const warn = parseFreeAccessAccountStatus({
    free_access: {
      enabled: true,
      tier: 'entry_paid',
      entitled: true,
      daily_limit: 100,
      used_today: 85,
      remaining_today: 15,
      resets_at_utc: '2026-12-31T00:00:00Z',
    },
  });
  assert.equal(warn.tierLabel, 'Entry Paid');
  assert.equal(warn.pct, 85);
  assert.equal(warn.isWarn, true);
  assert.equal(warn.isExhausted, false);

  assert.equal(isFreeModelUnlocked('test_drive', 'none'), false);
  assert.equal(isFreeModelUnlocked('test_drive', 'test_drive'), true);
  assert.equal(isFreeModelUnlocked('entry_paid', 'test_drive'), false);
  assert.equal(isFreeModelUnlocked('entry_paid', 'entry_paid'), true);
  assert.equal(isFreeModelUnlocked('pro_plus', 'entry_paid'), false);
  assert.equal(isFreeModelUnlocked('pro_plus', 'pro_plus'), true);
  assert.equal(isFreeModelUnlocked('bogus', 'pro_plus'), false);
});

test('renderDailyFreeModelsPanelHtml renders live usage bar, Your tier highlight, lock states, and CTA rules', () => {
  const sampleModels = [
    {
      id: 'gpt-6-luna-free',
      name: 'GPT-6 Luna',
      freeAccess: parseFreeAccess({ id: 'gpt-6-luna-free', free_access: { min_tier: 'test_drive', paid_alternative: 'gpt-6-luna' } }),
    },
    {
      id: 'deepseek-v4.1-flash-1214-free',
      name: 'DeepSeek V4.1 Flash 1214',
      freeAccess: parseFreeAccess({ id: 'deepseek-v4.1-flash-1214-free', free_access: { min_tier: 'entry_paid', paid_alternative: 'deepseek-v4.1-flash-1214' } }),
    },
    {
      id: 'deepseek-v4.1-flash-1214-uncensored-free',
      name: 'DeepSeek V4.1 Flash 1214 Uncensored',
      freeAccess: parseFreeAccess({ id: 'deepseek-v4.1-flash-1214-uncensored-free', free_access: { min_tier: 'pro_plus', paid_alternative: 'deepseek-v4.1-flash-1214-uncensored' } }),
    },
  ];

  // Pre-deploy / signed-out fallback
  const fallbackHtml = renderDailyFreeModelsPanelHtml({ models: sampleModels, freeAccessStatus: null });
  assert.equal(fallbackHtml.includes('data-free-usage-bar'), false);
  assert.equal(fallbackHtml.includes('Your tier'), false);
  assert.equal((fallbackHtml.match(/data-copy-free-id=/g) || []).length, 3);

  // Unverified (`none`)
  const unverifiedStatus = parseFreeAccessAccountStatus({
    free_access: { enabled: true, tier: 'none', entitled: false, daily_limit: 0, used_today: 0, remaining_today: 0 },
  });
  const unverifiedHtml = renderDailyFreeModelsPanelHtml({ models: sampleModels, freeAccessStatus: unverifiedStatus });
  assert.ok(unverifiedHtml.includes('data-free-usage-unentitled'));
  assert.equal(unverifiedHtml.includes('data-copy-free-id='), false);
  assert.ok(unverifiedHtml.includes('Upgrade / Add $5+'));

  // Test Drive (25/day bar, 1 unlocked, 2 locked)
  const tdStatus = parseFreeAccessAccountStatus({
    free_access: { enabled: true, tier: 'test_drive', entitled: true, daily_limit: 25, used_today: 7, remaining_today: 18 },
  });
  const tdHtml = renderDailyFreeModelsPanelHtml({ models: sampleModels, freeAccessStatus: tdStatus });
  assert.ok(tdHtml.includes('data-free-usage-bar'));
  assert.ok(tdHtml.includes('7 / 25 reqs used today · 18 left · resets 00:00 UTC'));
  assert.ok(tdHtml.includes('Your tier'));
  assert.ok(tdHtml.includes('data-copy-free-id="gpt-6-luna-free"'));
  assert.equal(tdHtml.includes('data-copy-free-id="deepseek-v4.1-flash-1214-free"'), false);
  assert.equal(tdHtml.includes('data-copy-free-id="deepseek-v4.1-flash-1214-uncensored-free"'), false);
  assert.ok(tdHtml.includes('18 left today · 25 reqs/day'));
  assert.ok(tdHtml.includes('Requires $5+ deposit, Starter Plan, or Builder Plan'));
  assert.ok(tdHtml.includes('Requires Pro Plan, Max Plan, or Unlimited Plan'));

  // Entry Paid (100/day bar, warning >=80%, Pro locked, CTA adapts)
  const epStatus = parseFreeAccessAccountStatus({
    free_access: { enabled: true, tier: 'entry_paid', entitled: true, daily_limit: 100, used_today: 82, remaining_today: 18 },
  });
  const epHtml = renderDailyFreeModelsPanelHtml({ models: sampleModels, freeAccessStatus: epStatus });
  assert.ok(epHtml.includes('82 / 100 reqs used today · 18 left · resets 00:00 UTC'));
  assert.ok(epHtml.includes('free-usage-fill is-warn'));
  assert.equal((epHtml.match(/data-copy-free-id=/g) || []).length, 2);
  assert.ok(epHtml.includes('Upgrade to Pro &amp; Up'));

  // Pro & Up (250/day bar, all unlocked, CTA hidden)
  const ppStatus = parseFreeAccessAccountStatus({
    free_access: { enabled: true, tier: 'pro_plus', entitled: true, daily_limit: 250, used_today: 10, remaining_today: 240 },
  });
  const ppHtml = renderDailyFreeModelsPanelHtml({ models: sampleModels, freeAccessStatus: ppStatus });
  assert.ok(ppHtml.includes('10 / 250 reqs used today · 240 left · resets 00:00 UTC'));
  assert.equal((ppHtml.match(/data-copy-free-id=/g) || []).length, 3);
  assert.equal(ppHtml.includes('free-models-cta'), false);

  // Exhausted cap state
  const exhaustedStatus = parseFreeAccessAccountStatus({
    free_access: { enabled: true, tier: 'test_drive', entitled: true, daily_limit: 25, used_today: 25, remaining_today: 0 },
  });
  const exhaustedHtml = renderDailyFreeModelsPanelHtml({ models: sampleModels, freeAccessStatus: exhaustedStatus });
  assert.ok(exhaustedHtml.includes('25 / 25 reqs used today · Daily cap reached · resets 00:00 UTC'));
  assert.ok(exhaustedHtml.includes('free-usage-fill is-exhausted'));
});

test('guest/demo views load public catalog so demo tokens never hide -free models', () => {
  const read = (rel) => readFileSync(join(process.cwd(), rel), 'utf8');
  const dashboard = read('console/views/dashboard.js');
  const limits = read('console/views/limits.js');
  const models = read('console/views/models.js');

  assert.match(dashboard, /\blistPublicModels\b/);
  assert.match(dashboard, /if \(authMode\(\) !== 'key'\) \{\s*const modelsResp = await listPublicModels\(\)\.catch\(\(\) => listModels\(\)\.catch\(\(\) => null\)\);/);

  assert.match(limits, /\blistPublicModels\b/);
  assert.match(limits, /if \(authMode\(\) !== 'key'\) \{\s*const modelsResp = await listPublicModels\(\)\.catch\(\(\) => listModels\(\)\.catch\(\(\) => null\)\);/);

  assert.match(models, /\blistPublicModels\b/);
  assert.match(models, /const isKeyAuth = authMode\(\) === 'key';/);
  assert.match(models, /isKeyAuth\s*\?\s*listModels\(\)\s*:\s*listPublicModels\(\)\.catch\(\(\) => listModels\(\)\)/);
  assert.match(models, /isKeyAuth \? getMyPlan\(\)\.catch\(\(\) => null\) : Promise\.resolve\(null\)/);
});

test('renderFreeUsageStripHtml covers disabled, unentitled, normal, warn, exhausted, and escaping states', () => {
  assert.equal(renderFreeUsageStripHtml({ freeAccessStatus: null }), '');
  assert.equal(renderFreeUsageStripHtml({ freeAccessStatus: parseFreeAccessAccountStatus({ free_access: { enabled: false } }) }), '');

  const unentitled = renderFreeUsageStripHtml({
    freeAccessStatus: parseFreeAccessAccountStatus({ free_access: { enabled: true, tier: 'none', entitled: false } }),
    extraClass: 'free-usage-box--table',
  });
  assert.ok(unentitled.includes('data-free-usage-unentitled'));
  assert.ok(unentitled.includes('free-usage-box--table'));
  assert.ok(unentitled.includes('Starter Plan or Builder Plan'));

  const ok = renderFreeUsageStripHtml({
    freeAccessStatus: parseFreeAccessAccountStatus({
      free_access: { enabled: true, tier: 'test_drive', entitled: true, daily_limit: 25, used_today: 7, remaining_today: 18 },
    }),
    extraClass: 'free-usage-box--table',
  });
  assert.ok(ok.includes('data-free-usage-bar'));
  assert.ok(ok.includes('Today\'s free usage (Test Drive)'));
  assert.ok(ok.includes('7 / 25 reqs used · 18 left · resets 00:00 UTC'));
  assert.equal(ok.includes('is-warn'), false);
  assert.equal(ok.includes('is-exhausted'), false);

  const warn = renderFreeUsageStripHtml({
    freeAccessStatus: parseFreeAccessAccountStatus({
      free_access: { enabled: true, tier: 'entry_paid', entitled: true, daily_limit: 100, used_today: 85, remaining_today: 15 },
    }),
  });
  assert.ok(warn.includes('free-usage-fill is-warn'));
  assert.ok(warn.includes('85 / 100 reqs used · 15 left · resets 00:00 UTC'));

  const exhausted = renderFreeUsageStripHtml({
    freeAccessStatus: parseFreeAccessAccountStatus({
      free_access: { enabled: true, tier: 'test_drive', entitled: true, daily_limit: 25, used_today: 25, remaining_today: 0 },
    }),
  });
  assert.ok(exhausted.includes('free-usage-fill is-exhausted'));
  assert.ok(exhausted.includes('25 / 25 reqs used · Daily cap reached · resets 00:00 UTC'));

  const xss = renderFreeUsageStripHtml({
    freeAccessStatus: {
      enabled: true,
      entitled: true,
      tierLabel: '<script>alert(1)</script>',
      usedToday: 1,
      dailyLimit: 25,
      remainingToday: 24,
      pct: 4,
      isWarn: false,
      isExhausted: false,
    },
  });
  assert.equal(xss.includes('<script>'), false);
  assert.ok(xss.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
});

test('models view renders live remaining cap when unlocked, locked ID without copy button, and FREE filter usage strip', () => {
  const models = readFileSync(join(process.cwd(), 'console/views/models.js'), 'utf8');
  assert.match(models, /data-free-usage-slot/);
  assert.match(models, /activeFilter !== 'free' \|\| !freeAccessStatus\?\.enabled/);
  assert.match(models, /renderFreeUsageStripHtml\(\{/);
  assert.match(models, /\$\{freeAccessStatus\.remainingToday\} left today · \$\{freeAccessStatus\.dailyLimit\} reqs\/day/);
  assert.match(models, /Requires \$\{esc\(freeAccess\.requirement\)\}/);
  assert.match(models, /freeStatusActive && !freeUnlocked\s*\?\s*`<span class="pricing-id-locked"[\s\S]*?<code class="pricing-id-code">\$\{esc\(item\.id\)\}<\/code><span class="pricing-id-locked-hint">Locked<\/span><\/span>`/);
  assert.match(models, /data-free-model-state="\$\{freeUnlocked \? 'unlocked' : 'locked'\}"/);
  // Signed-out / absent status keeps fallback pills
  assert.match(models, /freeModelLimitLabel\(freeAccess\).*freeModelOpenTo\(freeAccess\)/);
});
