import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  MEMBER_COVERED_MODELS,
  MEMBER_RATE_CARD_SNAPSHOT,
  MEMBER_TIERS,
  MEMBER_TIERS_OFF_TITLE,
  applyMemberTiersOff,
  hydrateLivePlans,
  memberPaygRatesFromRateCard,
  memberTiersCatalogState,
  normalizeMemberTiersCatalog,
  renderCalcTierButtonsHtml,
  renderMemberRateBodyHtml,
  renderMemberRateHeadHtml,
} from '../src/plans-page.mjs';
import { RATE_CARD_MERGED_PATH, RATE_CARD_PATH } from '../src/rate-card-source.mjs';

const plansHtml = readFileSync(join(process.cwd(), 'plans/index.html'), 'utf8');
const pageJs = readFileSync(join(process.cwd(), 'src/plans-page.mjs'), 'utf8');

const FLASH = 'deepseek/deepseek-v4.1-flash-1214';
const GLM = 'z-ai/glm-5.3';

function liveCatalog(overrides = {}) {
  return {
    member_tiers: {
      window_days: 30,
      tiers: [
        { tier: 'starter', min_deposit_credits: 9_000_000, discount_bps: 500 },
        { tier: 'builder', min_deposit_credits: 19_000_000, discount_bps: 800 },
        { tier: 'pro', min_deposit_credits: 49_000_000, discount_bps: 1000 },
        { tier: 'max', min_deposit_credits: 149_000_000, discount_bps: 1200 },
      ],
      models: MEMBER_COVERED_MODELS.map((m) => m.apiId),
    },
    plans: [{ tier: 'starter', billing_mode: 'credit_deposit' }],
    ...overrides,
  };
}

function rateCard(rows, extra = {}) {
  return { version: 1, usd_per_million_credits: 1, rows, ...extra };
}

// ---- memberPaygRatesFromRateCard ----

test('live rates come from the rate card in credits per 1M tokens / 1e6', () => {
  const rates = memberPaygRatesFromRateCard(rateCard({
    [FLASH]: { prompt_rate_per_mtok: 120_000, completion_rate_per_mtok: 410_000, prompt_cache_hit_rate_per_mtok: 3_000 },
    [GLM]: { prompt_rate_per_mtok: 600_000, completion_rate_per_mtok: 2_200_000, prompt_cache_hit_rate_per_mtok: 95_000 },
  }), [FLASH, GLM]);
  assert.deepEqual({ ...rates[FLASH] }, { in: 0.12, out: 0.41, cached: 0.003 });
  assert.deepEqual({ ...rates[GLM] }, { in: 0.6, out: 2.2, cached: 0.095 });
  // Different from the frozen snapshot: the page shows what the card says.
  assert.notEqual(rates[FLASH].in, MEMBER_RATE_CARD_SNAPSHOT[FLASH].in);
});

test('live rates honour usd_per_million_credits and reject a broken scale', () => {
  const rows = { [FLASH]: { prompt_rate_per_mtok: 100_000, completion_rate_per_mtok: 400_000 } };
  assert.deepEqual({ ...memberPaygRatesFromRateCard(rateCard(rows, { usd_per_million_credits: 2 }), [FLASH])[FLASH] }, { in: 0.2, out: 0.8, cached: 0.2 });
  assert.deepEqual(memberPaygRatesFromRateCard(rateCard(rows, { usd_per_million_credits: 0 }), [FLASH]), {});
  assert.deepEqual(memberPaygRatesFromRateCard(rateCard(rows, { usd_per_million_credits: 'x' }), [FLASH]), {});
});

test('models without a usable live row are left out instead of guessed', () => {
  const rates = memberPaygRatesFromRateCard(rateCard({
    [FLASH]: { prompt_rate_per_mtok: -1, completion_rate_per_mtok: 400_000 },
    [GLM]: { prompt_rate_per_mtok: 'abc', completion_rate_per_mtok: 400_000 },
    'gpt-6-astra': { prompt_rate_per_mtok: 4_190_000 },
    'gpt-6.1-sol': { prompt_rate_per_mtok: 0, completion_rate_per_mtok: 0 },
    'x-ai/grok-4.7': { prompt_rate_per_mtok: 5e12, completion_rate_per_mtok: 1 },
  }), [FLASH, GLM, 'gpt-6-astra', 'gpt-6.1-sol', 'x-ai/grok-4.7', 'missing/model']);
  assert.deepEqual(rates, {});
  assert.deepEqual(memberPaygRatesFromRateCard(null), {});
  assert.deepEqual(memberPaygRatesFromRateCard({ rows: null }), {});
  assert.deepEqual(memberPaygRatesFromRateCard('nope'), {});
});

test('inherited object keys are never read as rate rows', () => {
  const rows = Object.create({ [FLASH]: { prompt_rate_per_mtok: 1, completion_rate_per_mtok: 1 } });
  assert.deepEqual(memberPaygRatesFromRateCard(rateCard(rows), [FLASH, '__proto__', 'constructor', 'toString']), {});
});

test('a missing or higher-than-prompt cache rate falls back to the prompt rate', () => {
  const rates = memberPaygRatesFromRateCard(rateCard({
    [FLASH]: { prompt_rate_per_mtok: 100_000, completion_rate_per_mtok: 400_000 },
    [GLM]: { prompt_rate_per_mtok: 100_000, completion_rate_per_mtok: 400_000, prompt_cache_hit_rate_per_mtok: 900_000 },
  }), [FLASH, GLM]);
  assert.equal(rates[FLASH].cached, 0.1);
  assert.equal(rates[GLM].cached, 0.1);
});

// ---- memberTiersCatalogState ----

test('catalog state mirrors Console Billing: off only when legacy plans are listed', () => {
  assert.equal(memberTiersCatalogState(liveCatalog()), 'on');
  const { member_tiers: _drop, ...rolledBack } = liveCatalog();
  assert.equal(memberTiersCatalogState(rolledBack), 'off');
  assert.equal(memberTiersCatalogState({ member_tiers: { tiers: [], models: [] }, plans: [] }), 'off');
  assert.equal(memberTiersCatalogState(null), 'unknown');
  assert.equal(memberTiersCatalogState({}), 'unknown');
  assert.equal(memberTiersCatalogState([]), 'unknown');
  assert.equal(memberTiersCatalogState({ unavailable: true, plans: [] }), 'unknown');
  assert.equal(memberTiersCatalogState({ plans: 'x' }), 'unknown');
});

// ---- table and pills from live tiers ----

test('rate table columns come from the live tiers, not hardcoded IDs', () => {
  const live = normalizeMemberTiersCatalog(liveCatalog({
    member_tiers: {
      window_days: 30,
      tiers: [
        { tier: 'elite', min_deposit_credits: 299_000_000, discount_bps: 1500 },
        { tier: 'starter', min_deposit_credits: 9_000_000, discount_bps: 500 },
        { tier: 'builder', min_deposit_credits: 19_000_000, discount_bps: 800 },
      ],
      models: [FLASH],
    },
  }));
  const head = renderMemberRateHeadHtml(live.tiers);
  const cols = [...head.matchAll(/<th scope="col"( class="plans-col-max")?>([^<]+)<\/th>/g)].map((m) => [m[2], Boolean(m[1])]);
  assert.deepEqual(cols, [
    ['Model', false],
    ['Malibu PAYG', false],
    ['Starter (5%)', false],
    ['Builder (8%)', false],
    ['Elite (15%)', true],
  ]);
  assert.doesNotMatch(head, /Pro|Max/);

  const body = renderMemberRateBodyHtml(live.models, live.tiers, { [FLASH]: { in: 0.2, out: 1 } });
  const firstRow = body.split('</tr>')[0];
  assert.equal((firstRow.match(/<td/g) || []).length, 2 + live.tiers.length);
  assert.match(firstRow, /\$0\.200 \/ \$1\.00/);
  assert.match(firstRow, /<td class="plans-col-max"><span class="plans-rate">\$0\.170 \/ \$0\.850<\/span><\/td>/);
  const excluded = body.split('</tr>')[1];
  assert.equal((excluded.match(/<td/g) || []).length, 2 + live.tiers.length);
});

test('a covered model without a live rate shows Live PAYG, not a snapshot price', () => {
  const body = renderMemberRateBodyHtml([{ apiId: GLM, slug: 'glm-5.3', name: 'GLM 5.3' }], MEMBER_TIERS, {});
  assert.match(body, /Live PAYG/);
  assert.doesNotMatch(body, /\$0\.550/);
});

test('rendered rate table escapes catalog-supplied model text', () => {
  const body = renderMemberRateBodyHtml([{ apiId: '<img src=x onerror=1>', slug: '"><x', name: '<b>x</b>' }], MEMBER_TIERS, {});
  assert.doesNotMatch(body, /<img|<b>|"><x/);
});

test('calculator tier pills are built from live tiers with the selection kept', () => {
  const html = renderCalcTierButtonsHtml(MEMBER_TIERS, 'pro');
  assert.equal((html.match(/data-calc-tier=/g) || []).length, MEMBER_TIERS.length);
  assert.match(html, /data-calc-tier="pro" aria-pressed="true">\$49 · Pro \(10%\)/);
  assert.match(html, /data-calc-tier="builder" aria-pressed="false">/);
});

// ---- whole-page hydration against a fake document ----

function fakeDoc(defs) {
  const els = defs.map(({ attrs = {}, hidden = false, text = '' }) => ({
    attrs: { ...attrs },
    hidden,
    textContent: text,
    innerHTML: '',
    getAttribute(n) { return Object.prototype.hasOwnProperty.call(this.attrs, n) ? this.attrs[n] : null; },
    setAttribute(n, v) { this.attrs[n] = String(v); },
  }));
  const match = (el, sel) => {
    const m = /^\[([a-z-]+)(?:="([^"]*)")?\]$/.exec(sel);
    if (!m) throw new Error(`unsupported selector ${sel}`);
    const v = el.getAttribute(m[1]);
    return v !== null && (m[2] === undefined || v === m[2]);
  };
  const root = { attrs: {}, setAttribute(n, v) { this.attrs[n] = String(v); } };
  return {
    els,
    title: 'Malibu Plans · 5% to 12% off automatically, credits never expire',
    documentElement: root,
    getElementById: (id) => els.find((e) => e.attrs.id === id) || null,
    querySelector: (sel) => els.find((e) => match(e, sel)) || null,
    querySelectorAll: (sel) => els.filter((e) => match(e, sel)),
  };
}

function plansFakeDoc() {
  return fakeDoc([
    { attrs: { id: 'hero-h1', 'data-member-tiers-off-text': 'Pay-as-you-go credits that never expire.' }, text: 'Up to 12% off automatically.' },
    { attrs: { id: 'tiers', 'data-member-tiers-only': '' } },
    { attrs: { id: 'calculator', 'data-member-tiers-only': '' } },
    { attrs: { id: 'off', 'data-member-tiers-off': '' }, hidden: true },
    { attrs: { 'data-tier-card': 'starter' } },
    { attrs: { 'data-tier-card': 'max' } },
    { attrs: { 'data-tier-discount': 'starter' }, text: '5% off' },
    { attrs: { id: 'member-rate-thead' } },
    { attrs: { id: 'member-rate-tbody' } },
    { attrs: { id: 'member-rate-source' }, text: 'snapshot' },
    { attrs: { id: 'member-model-count' }, text: '11' },
  ]);
}

function fetchFrom(routes) {
  const seen = [];
  const fn = async (url) => {
    seen.push(url);
    if (!Object.prototype.hasOwnProperty.call(routes, url)) throw new Error(`404 ${url}`);
    const v = routes[url];
    if (v instanceof Error) throw v;
    return v;
  };
  fn.seen = seen;
  return fn;
}

const byId = (doc, id) => doc.getElementById(id);

test('member tiers switched off: /plans/ shows the neutral state', async () => {
  const doc = plansFakeDoc();
  const { member_tiers: _drop, ...rolledBack } = liveCatalog();
  const state = await hydrateLivePlans({
    doc,
    fetchJson: fetchFrom({ '/api/mp/v1/plans/catalog': rolledBack, [RATE_CARD_MERGED_PATH]: rateCard({}) }),
  });
  assert.equal(state, 'off');
  assert.equal(doc.documentElement.attrs['data-member-tiers'], 'off');
  assert.equal(byId(doc, 'tiers').hidden, true);
  assert.equal(byId(doc, 'calculator').hidden, true);
  assert.equal(byId(doc, 'off').hidden, false);
  assert.equal(byId(doc, 'hero-h1').textContent, 'Pay-as-you-go credits that never expire.');
  assert.equal(doc.title, MEMBER_TIERS_OFF_TITLE);
  assert.doesNotMatch(doc.title, /%/);
});

test('catalog outage keeps the member-tier page but still loads live prices', async () => {
  const doc = plansFakeDoc();
  const calcCalls = [];
  const calc = { updateTiers: (t) => calcCalls.push(['tiers', t]), updateRates: (r) => calcCalls.push(['rates', r]) };
  const state = await hydrateLivePlans({
    doc,
    calc,
    fetchJson: fetchFrom({
      '/api/mp/v1/plans/catalog': new Error('502'),
      [RATE_CARD_MERGED_PATH]: rateCard({ [FLASH]: { prompt_rate_per_mtok: 200_000, completion_rate_per_mtok: 500_000 } }),
    }),
  });
  assert.equal(state, 'unknown');
  assert.equal(doc.documentElement.attrs['data-member-tiers'], undefined);
  assert.equal(byId(doc, 'tiers').hidden, false);
  assert.equal(byId(doc, 'off').hidden, true);
  assert.deepEqual(calcCalls.map((c) => c[0]), ['rates']);
  assert.match(byId(doc, 'member-rate-tbody').innerHTML, /\$0\.200 \/ \$0\.500/);
  assert.match(byId(doc, 'member-rate-source').textContent, /live Malibu rate card/);
});

test('live catalog plus live card: prices, columns and cards follow the live data', async () => {
  const doc = plansFakeDoc();
  const calcCalls = [];
  const calc = { updateTiers: (t) => calcCalls.push(['tiers', t]), updateRates: (r) => calcCalls.push(['rates', r]) };
  const catalog = liveCatalog();
  catalog.member_tiers.tiers = catalog.member_tiers.tiers.filter((t) => t.tier !== 'max');
  catalog.member_tiers.models = [FLASH];
  const fetchJson = fetchFrom({
    '/api/mp/v1/plans/catalog': catalog,
    [RATE_CARD_MERGED_PATH]: rateCard({ [FLASH]: { prompt_rate_per_mtok: 110_000, completion_rate_per_mtok: 420_000, prompt_cache_hit_rate_per_mtok: 2_000 } }),
  });
  assert.equal(await hydrateLivePlans({ doc, calc, fetchJson }), 'on');
  assert.ok(fetchJson.seen.includes(RATE_CARD_MERGED_PATH), 'reads the merged ?include_routed=1 view');
  assert.equal(doc.querySelector('[data-tier-card="max"]').hidden, true);
  assert.equal(doc.querySelector('[data-tier-card="starter"]').hidden, false);
  assert.equal(byId(doc, 'member-model-count').textContent, '1');
  assert.doesNotMatch(byId(doc, 'member-rate-thead').innerHTML, /Max/);
  assert.match(byId(doc, 'member-rate-tbody').innerHTML, /\$0\.110 \/ \$0\.420/);
  assert.deepEqual(calcCalls.map((c) => c[0]), ['tiers', 'rates']);
  assert.deepEqual({ ...calcCalls[1][1][FLASH] }, { in: 0.11, out: 0.42, cached: 0.002 });
});

test('merged rate card failure falls back to the plain card', async () => {
  const doc = plansFakeDoc();
  const fetchJson = fetchFrom({
    '/api/mp/v1/plans/catalog': liveCatalog(),
    [RATE_CARD_MERGED_PATH]: new Error('500'),
    [RATE_CARD_PATH]: rateCard({ [FLASH]: { prompt_rate_per_mtok: 130_000, completion_rate_per_mtok: 430_000 } }),
  });
  await hydrateLivePlans({ doc, fetchJson });
  assert.match(byId(doc, 'member-rate-tbody').innerHTML, /\$0\.130 \/ \$0\.430/);
});

test('no live card: the table keeps snapshot prices and says they are a snapshot', async () => {
  const doc = plansFakeDoc();
  await hydrateLivePlans({ doc, fetchJson: fetchFrom({ '/api/mp/v1/plans/catalog': liveCatalog() }) });
  assert.match(byId(doc, 'member-rate-tbody').innerHTML, /\$0\.099 \/ \$0\.395/);
  assert.match(byId(doc, 'member-rate-source').textContent, /December 2026 rate card/);
});

test('applyMemberTiersOff tolerates a missing document', () => {
  assert.doesNotThrow(() => applyMemberTiersOff(null));
});

// ---- server-rendered page ----

test('SSR /plans/ never labels the snapshot as live', () => {
  assert.doesNotMatch(plansHtml, /Live PAYG rate \$/);
  assert.match(plansHtml, /Dec 2026 published PAYG rate \$0\.099/);
  assert.match(plansHtml, /id="member-rate-source"[^>]*>Prices from the published December 2026 rate card/);
  assert.match(pageJs, /loadRateCard\(fetchJson\)/);
});

test('every deposit button and discount block on /plans/ sits inside a member-tiers-only block', () => {
  // Walk the markup, tracking open elements that carry data-member-tiers-only.
  const tagRe = /<(\/?)([a-zA-Z0-9]+)([^>]*?)(\/?)>/g;
  const voids = new Set(['img', 'source', 'br', 'meta', 'link', 'input', 'hr', 'path', 'circle', 'rect', 'line', 'polyline']);
  const stack = [];
  const body = plansHtml.slice(plansHtml.indexOf('<main'), plansHtml.indexOf('</main>'));
  let m;
  const uncovered = [];
  while ((m = tagRe.exec(body))) {
    const [, close, name, attrs, selfClose] = m;
    const tag = name.toLowerCase();
    if (close) {
      const idx = stack.map((s) => s.tag).lastIndexOf(tag);
      if (idx >= 0) stack.length = idx;
      continue;
    }
    const covered = stack.some((s) => s.only) || /\sdata-member-tiers-only\b/.test(attrs);
    if (tag === 'a' && /href="\/console\/balance\/\?plan=/.test(attrs) && !covered) uncovered.push(attrs.trim());
    if (!voids.has(tag) && !selfClose) stack.push({ tag, only: /\sdata-member-tiers-only\b/.test(attrs) });
  }
  assert.deepEqual(uncovered, []);
  assert.ok((plansHtml.match(/data-member-tiers-only/g) || []).length >= 8);
});

test('the neutral off block is hidden by default and makes no discount claim', () => {
  const off = /<div class="[^"]*" data-member-tiers-off hidden>([\s\S]*?)<\/div>/.exec(plansHtml);
  assert.ok(off, 'off block present and hidden');
  assert.doesNotMatch(off[1], /%|\?plan=|Deposit \$/);
  assert.match(off[1], /href="\/console\/balance\/"/);
  const h1 = /<h1[^>]*data-member-tiers-off-text="([^"]+)"/.exec(plansHtml);
  assert.ok(h1);
  assert.doesNotMatch(h1[1], /%/);
  for (const id of ['starter', 'builder', 'pro', 'max']) {
    assert.match(plansHtml, new RegExp(`data-tier-card="${id}"`));
  }
  assert.match(plansHtml, /<thead id="member-rate-thead">/);
  assert.match(plansHtml, /id="calc-tier-group"/);
});

test('calculator model labels swap the snapshot price for the live one', async () => {
  const { withPriceLabel } = await import('../src/plans-page.mjs');
  assert.equal(withPriceLabel('GLM 5.3 ($0.550 / $2.150)', { in: 0.6, out: 2.2 }), 'GLM 5.3 ($0.600 / $2.200)');
  assert.equal(withPriceLabel('GLM 5.3', { in: 0.6, out: 2.2 }), 'GLM 5.3 ($0.600 / $2.200)');
  // Every server-rendered option carries a price suffix the swap recognises.
  const select = /<select id="calc-model-select"[\s\S]*?<\/select>/.exec(plansHtml)[0];
  const labels = [...select.matchAll(/<option value="[^"]+">([^<]+)<\/option>/g)].map((m) => m[1]);
  assert.equal(labels.length, MEMBER_COVERED_MODELS.length);
  for (const label of labels) assert.match(label, /^.+ \(\$[0-9.]+ \/ \$[0-9.]+\)$/);
});
