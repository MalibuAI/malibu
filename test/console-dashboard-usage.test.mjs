import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { rolldown } from 'rolldown';

import { buildChartSeries, formatAxisLabel, reqTimestamp, usageDayNote } from '../console/views/dashboard-helpers.mjs';

const RATE_CARD = {
  usd_per_million_credits: 1,
  rows: {
    'zai-org/glm-5.3-flash': {
      prompt_rate_per_mtok: 200_000,
      prompt_cache_hit_rate_per_mtok: 50_000,
      completion_rate_per_mtok: 800_000,
    },
  },
};

function estimateRowUsd(entry, rateCard) {
  const row = rateCard?.rows?.[entry?.model];
  if (!row) return 0;
  const p = Number(entry?.prompt_tokens) || 0;
  const c = Number(entry?.completion_tokens) || 0;
  return (p * row.prompt_rate_per_mtok + c * row.completion_rate_per_mtok) / 1e12;
}

test('buildChartSeries plots full-window timeseries across Spend, Req, and Tokens even when recent_requests are 20 zero-token errors', () => {
  const nowMs = Date.UTC(2026, 11, 10, 15, 30, 0, 0);
  // 20 newest requests are all 0-token 402 failures
  const recentRequests = Array.from({ length: 20 }, (_, i) => ({
    created_at: new Date(nowMs - (i + 1) * 60_000).toISOString(),
    model: 'zai-org/glm-5.3-flash',
    prompt_tokens: 0,
    completion_tokens: 0,
    result: 'failure',
    failure_reason: 'insufficient_balance',
  }));

  // Full-window timeseries retains an earlier paid bucket from 3 days ago + today's 25-req burst
  const timeseries = [
    {
      bucket_start: '2026-12-07T00:00:00Z',
      requests: 12,
      failed_requests: 0,
      prompt_tokens: 1_000_000,
      cached_prompt_tokens: 0,
      completion_tokens: 500_000,
      total_tokens: 1_500_000,
      models: [
        {
          model: 'zai-org/glm-5.3-flash',
          requests: 12,
          prompt_tokens: 1_000_000,
          cached_prompt_tokens: 0,
          completion_tokens: 500_000,
        },
      ],
    },
    {
      bucket_start: '2026-12-10T00:00:00Z',
      requests: 25,
      failed_requests: 25,
      prompt_tokens: 0,
      cached_prompt_tokens: 0,
      completion_tokens: 0,
      total_tokens: 0,
      models: [
        {
          model: 'zai-org/glm-5.3-flash',
          requests: 25,
          prompt_tokens: 0,
          cached_prompt_tokens: 0,
          completion_tokens: 0,
        },
      ],
    },
  ];

  const spend7d = buildChartSeries({ timeseries, recentRequests }, '7d', 'spend', RATE_CARD, { nowMs, estimateRowUsd });
  assert.equal(spend7d.usedTimeseries, true);
  assert.equal(spend7d.buckets.length, 7);
  const totalSpend = spend7d.buckets.reduce((acc, b) => acc + b.value, 0);
  // 1M * $0.20 + 0.5M * $0.80 = $0.60
  assert.ok(Math.abs(totalSpend - 0.6) < 1e-6, `expected $0.60 total spend, got ${totalSpend}`);

  const req7d = buildChartSeries({ timeseries, recentRequests }, '7d', 'requests', RATE_CARD, { nowMs, estimateRowUsd });
  assert.equal(req7d.buckets.reduce((acc, b) => acc + b.value, 0), 37);

  const tok30d = buildChartSeries({ timeseries, recentRequests }, '30d', 'tokens', RATE_CARD, { nowMs, estimateRowUsd });
  assert.equal(tok30d.buckets.length, 30);
  assert.equal(tok30d.buckets.reduce((acc, b) => acc + b.value, 0), 1_500_000);
});

test('buildChartSeries plots 24 hourly buckets for today and falls back to recent_requests when timeseries is absent', () => {
  const nowMs = Date.UTC(2026, 11, 10, 15, 30, 0, 0);
  const todayTs = [
    {
      bucket_start: '2026-12-10T09:00:00Z',
      requests: 4,
      prompt_tokens: 500_000,
      completion_tokens: 250_000,
      total_tokens: 750_000,
      models: [{ model: 'zai-org/glm-5.3-flash', prompt_tokens: 500_000, completion_tokens: 250_000 }],
    },
  ];
  const todaySeries = buildChartSeries({ timeseries: todayTs, recentRequests: [] }, 'today', 'tokens', RATE_CARD, { nowMs, estimateRowUsd });
  assert.equal(todaySeries.usedTimeseries, true);
  assert.equal(todaySeries.buckets.length, 24);
  assert.equal(todaySeries.buckets[9].value, 750_000);

  const fallback = buildChartSeries(
    {
      timeseries: null,
      recentRequests: [
        { created_at: new Date(nowMs - 3600_000).toISOString(), model: 'zai-org/glm-5.3-flash', prompt_tokens: 1000, completion_tokens: 500 },
      ],
    },
    '7d',
    'requests',
    RATE_CARD,
    { nowMs, estimateRowUsd },
  );
  assert.equal(fallback.usedTimeseries, false);
  assert.equal(fallback.buckets.reduce((acc, b) => acc + b.value, 0), 1);
});

test('reqTimestamp parses ISO strings, unix seconds, unix ms, and fallback timestamp keys', () => {
  const iso = '2026-12-10T15:30:00.000Z';
  const ms = Date.parse(iso);
  assert.equal(reqTimestamp({ created_at: iso }), ms);
  assert.equal(reqTimestamp({ timestamp: Math.floor(ms / 1000) }), Math.floor(ms / 1000) * 1000);
  assert.equal(reqTimestamp({ ts: ms }), ms);
  assert.equal(reqTimestamp({ time: iso }), ms);
  assert.equal(reqTimestamp({}), 0);
  assert.equal(reqTimestamp(null), 0);
});

test('dashboard.js mounts and renders signed-in Home view with populated recent_requests, timeseries, and CSV export', async () => {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const bundle = await rolldown({
    input: path.join(repoRoot, 'console/views/dashboard.js'),
  });
  const { output } = await bundle.generate({ format: 'esm' });
  const code = output[0].code;
  const mod = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

  const savedGlobals = {
    window: globalThis.window,
    document: globalThis.document,
    localStorage: globalThis.localStorage,
    fetch: globalThis.fetch,
    URL: globalThis.URL,
    Blob: globalThis.Blob,
  };

  const store = new Map([['malibu.mp.key', 'mp_test_regression_key']]);
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  };

  let csvBlobText = '';
  let csvClicked = false;
  const makeNode = (tag = 'div') => {
    const listeners = new Map();
    return {
      tagName: tag.toUpperCase(),
      className: '',
      innerHTML: '',
      textContent: '',
      dataset: {},
      disabled: false,
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        if (!listeners.has(type)) return;
        listeners.set(type, listeners.get(type).filter((f) => f !== fn));
      },
      dispatch(type, evt = {}) {
        for (const fn of listeners.get(type) || []) fn(evt);
      },
      querySelector(sel) {
        if (sel === '[data-content]') return this._content;
        if (sel === '[data-plans-banner-slot]') return this._banner;
        if (sel === '[data-export-csv]') return this._exportBtn;
        return null;
      },
      querySelectorAll() {
        return [];
      },
      click() {
        csvClicked = true;
      },
    };
  };

  const root = makeNode('div');
  root._content = makeNode('div');
  root._banner = makeNode('div');
  root._exportBtn = makeNode('button');
  root._content._exportBtn = root._exportBtn;

  globalThis.localStorage = storage;
  globalThis.window = { localStorage: storage, location: { origin: 'https://malibu.tech', href: 'https://malibu.tech/console/' } };
  globalThis.document = {
    createElement: (tag) => makeNode(tag),
  };
  globalThis.URL = {
    ...savedGlobals.URL,
    createObjectURL: (blob) => {
      blob.text().then((t) => { csvBlobText = t; });
      return 'blob:test-csv';
    },
    revokeObjectURL: () => {},
  };

  const nowIso = '2026-12-11T11:30:00.000Z';
  let mockBalance = {
    balance_usd: 12.5,
    currency: 'USDC',
    deposit_rails: ['base_usdc', 'tron_trc20', 'stripe_card'],
    stripe_card: { enabled: true },
  };
  globalThis.fetch = async (url) => {
    const u = String(url);
    const json = (body) => ({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => body,
      text: async () => JSON.stringify(body),
    });
    if (u.includes('/v1/usage')) {
      return json({
        window: 'today',
        totals: { requests: 2, prompt_tokens: 1200, completion_tokens: 400, cached_prompt_tokens: 200, total_tokens: 1600 },
        by_model: [{ model: 'glm-5.3-flash', requests: 2, prompt_tokens: 1200, completion_tokens: 400, total_tokens: 1600 }],
        timeseries: [
          {
            bucket_start: '2026-12-11T11:00:00Z',
            requests: 2,
            prompt_tokens: 1200,
            completion_tokens: 400,
            total_tokens: 1600,
            models: [{ model: 'glm-5.3-flash', requests: 2, prompt_tokens: 1200, completion_tokens: 400 }],
          },
        ],
        recent_requests: [
          {
            request_id: 'req_test_1',
            created_at: nowIso,
            model: 'glm-5.3-flash',
            prompt_tokens: 1000,
            completion_tokens: 300,
            cached_prompt_tokens: 200,
            status: 'completed',
          },
        ],
      });
    }
    if (u.includes('/v1/balance')) return json(mockBalance);
    if (u.includes('/v1/stake')) return json({ staked: false });
    if (u.includes('/v1/status')) return json({ pool: { total_providers: 4, ready: 4 }, models: ['glm-5.3-flash'] });
    if (u.includes('/v1/rate-card')) return json(RATE_CARD);
    if (u.includes('/v1/plans/me')) return json({ plan: null });
    return json({});
  };

  let dispose;
  try {
    dispose = mod.mount(root, {
      navigate: () => {},
      esc: (s) => String(s ?? ''),
      toast: () => {},
      openAccount: () => {},
      openSignIn: () => {},
      onAuthChanged: () => {},
    });

    // Wait for async render() inside mount() to settle
    for (let i = 0; i < 40; i++) {
      if (root._content.innerHTML.includes('req_test_1')) break;
      await new Promise((r) => setTimeout(r, 15));
    }

    assert.ok(root._content.innerHTML.includes('req_test_1'), 'expected rendered recent_requests table to include req_test_1');
    assert.ok(root._content.innerHTML.includes('<svg class="usage-svg"'), 'expected rendered Usage over time SVG chart');
    assert.ok(root._content.innerHTML.includes('+ Add credits'), 'expected generic Add credits CTA');
    assert.ok(root._content.innerHTML.includes('<span class="pay-rail-pill live">● USDC (Base)</span>'), 'expected USDC (Base) pill');
    assert.ok(root._content.innerHTML.includes('<span class="pay-rail-pill live">● USDT (Tron)</span>'), 'expected live USDT (Tron) pill');
    assert.ok(root._content.innerHTML.includes('<span class="pay-rail-pill live">● Card (Stripe)</span>'), 'expected live Card (Stripe) pill');
    assert.equal(root._content.innerHTML.includes('Card · Planned'), false, 'must not render Card · Planned');

    // Verify fallback when deposit_rails omits tron_trc20 and stripe_card.
    mockBalance = { balance_usd: 12.5, currency: 'USDC', deposit_rails: ['base_usdc'] };
    root._content.innerHTML = '';
    root.dispatch('click', {
      target: { closest: (sel) => (sel === '[data-period]' ? { dataset: { period: '7d' } } : null) },
      preventDefault: () => {},
    });
    for (let i = 0; i < 40; i++) {
      if (root._content.innerHTML.includes('USDC (Base)')) break;
      await new Promise((r) => setTimeout(r, 15));
    }
    assert.ok(root._content.innerHTML.includes('<span class="pay-rail-pill live">● USDC (Base)</span>'), 'expected USDC (Base) pill on fallback');
    assert.equal(root._content.innerHTML.includes('USDT (Tron)'), false, 'must omit USDT (Tron) pill when disabled');
    // With only base_usdc enabled the whole view renders exactly one rail pill (USDC), and no card pill
    // or placeholder under any label, inside or outside the rail strip.
    const html = root._content.innerHTML;
    assert.equal((html.match(/class="pay-rail-pill\b/g) || []).length, 1, 'Stripe-disabled view must render exactly one rail pill');
    assert.doesNotMatch(html, /Card \(Stripe\)|Card · Soon|Card · Planned/, 'must not render a Card pill or placeholder when Stripe is disabled');
    const railStrip = html.match(/<div class="pay-rails-strip"[^>]*>((?:(?!<\/?div\b)[\s\S])*)<\/div>/);
    assert.ok(railStrip, 'expected the payment rail strip (with no nested divs) on fallback');
    assert.equal(railStrip[1].trim(), '<span class="pay-rail-pill live">● USDC (Base)</span>', 'Stripe-disabled strip must hold only the USDC pill');
    assert.doesNotMatch(railStrip[1], /card/i, 'rail strip must not mention a card when Stripe is disabled');

    // Exercise downloadCsv() delegated click handler (which also calls reqTimestamp)
    root.dispatch('click', {
      target: { closest: (sel) => (sel === '[data-export-csv]' ? root._exportBtn : null) },
      preventDefault: () => {},
    });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(csvClicked, true, 'expected CSV export anchor click');
    assert.ok(csvBlobText.includes(nowIso), `expected CSV export to contain ISO timestamp ${nowIso}, got: ${csvBlobText}`);
  } finally {
    dispose?.();
    Object.assign(globalThis, savedGlobals);
  }
});

test('chart labels line up with the plotted points in every time zone (#345)', () => {
  const labels = (now, windowKey, timeZone, call) => {
    const s = buildChartSeries({ timeseries: [{ bucket_start: call, requests: 1 }] }, windowKey, 'requests', null, { nowMs: Date.parse(now) });
    const x = s.buckets.findIndex((b) => b.value > 0) / (s.buckets.length - 1);
    // The time the axis implies at the point is the time of the call itself.
    assert.equal(s.start + x * (s.end - s.start), Date.parse(call));
    return [s.start, (s.start + s.end) / 2, s.end]
      .map((t) => formatAxisLabel(t, windowKey, { utcDays: s.usedTimeseries, timeZone, locale: 'en-GB' }));
  };
  const now = '2026-12-15T14:41:00Z';
  const call = '2026-12-15T14:00:00Z';
  assert.deepEqual(labels(now, 'today', 'Europe/London', call), ['00:00', '11:30', '23:00']);
  assert.deepEqual(labels(now, 'today', 'America/New_York', call), ['19:00', '06:30', '18:00']);
  assert.deepEqual(labels(now, 'today', 'Asia/Kolkata', call), ['05:30', '17:00', '04:30']);
  // Daily buckets keep their UTC date everywhere.
  for (const tz of ['Europe/London', 'America/New_York', 'Asia/Tokyo']) {
    assert.deepEqual(labels(now, '7d', tz, '2026-12-15T00:00:00Z'), ['9 Dec', '12 Dec', '15 Dec']);
    assert.deepEqual(labels(now, '30d', tz, '2026-12-15T00:00:00Z').filter((_, i) => i !== 1), ['16 Nov', '15 Dec']);
  }
});

test('the usage note explains UTC days only where they differ from local days', () => {
  const today = { start: Date.parse('2026-12-15T00:00:00Z'), usedTimeseries: true };
  const note = (windowKey, timeZone, s = today) => usageDayNote(s, windowKey, { timeZone, locale: 'en-GB' });
  assert.equal(note('today', 'Europe/London'), '');
  assert.equal(note('today', 'America/New_York'), 'Days run on UTC, so Today starts at 19:00 your time.');
  assert.equal(note('today', 'Asia/Tokyo'), 'Days run on UTC, so Today starts at 09:00 your time.');
  assert.equal(note('7d', 'America/New_York'), 'Days run on UTC.');
  assert.equal(note('today', 'Europe/London', { ...today, start: Date.parse('2026-07-15T00:00:00Z') }), 'Days run on UTC, so Today starts at 01:00 your time.');
  assert.equal(note('today', 'America/New_York', { ...today, usedTimeseries: false }), '');
});

test('dashboard renders Pass Home card, chart note, and suppresses low-balance upgrade prompt when Pass is active', async () => {
  const { evaluateUpgradePromptState } = await import('../console/views/upgrade-prompt.mjs');
  assert.equal(
    evaluateUpgradePromptState({ availableUsd: 0.25, quotaPercent: 95, dailyTokensLimit: 1_000_000, planData: { active: false }, passActive: true }).show,
    false,
    'active Pass suppresses low-balance and high-quota upgrade prompts',
  );
  assert.equal(
    evaluateUpgradePromptState({ availableUsd: 0.25, quotaPercent: 95, dailyTokensLimit: 1_000_000, planData: { active: false }, passActive: false }).show,
    true,
    'non-Pass account still sees low-balance prompt',
  );

  const dashboardSrc = await (await import('node:fs/promises')).readFile(new URL('../console/views/dashboard.js', import.meta.url), 'utf8');
  assert.match(dashboardSrc, /getPassStatus\(\)\.catch\(\(\) => null\)/);
  assert.match(dashboardSrc, /if \(passActive \|\| upgradeState\.show\) disposeBanner\.suppress\(\)/);
  assert.match(dashboardSrc, /Pass requests are covered at \$0 extra by your Pass allowance\. Switch to Tokens or Req to see exact input, cached, and output token counts\./);
});
