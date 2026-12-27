import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { buildPage, LANGUAGES } from '../scripts/build-languages.mjs';
import { transformLiveHtml } from '../scripts/prerender-live.mjs';
import { MEMBER_COVERED_MODELS, MEMBER_TIERS } from '../src/plans-data.mjs';
import { builtModels } from '../src/plans-page.mjs';
import {
  MEMBER_RATE_CARD_SNAPSHOT,
  OFFICIAL_VALUE_MODELS,
  VALUE_WORKLOADS,
  beatsOfficialPrice,
  buildTierValue,
  defaultWorkload,
  pickTierValue,
  refreshTierValue,
  renderTierValue,
  renderValueModelButtonsHtml,
  renderValueWorkloadButtonsHtml,
  valueModels,
  withLivePayg,
} from '../src/tier-value.mjs';

const priced = MEMBER_COVERED_MODELS.map((m) => ({ ...m, payg: MEMBER_RATE_CARD_SNAPSHOT[m.apiId] }));
const model = (apiId) => priced.find((m) => m.apiId === apiId);
const view = (apiId, workloadId) => renderTierValue({ model: model(apiId), workloadId, coveredCount: 11 });
const html = readFileSync(new URL('../plans/index.html', import.meta.url), 'utf8');

test('a Builder deposit shows its tokens and the official peak price', () => {
  const { headline, noteHtml, cards } = view('deepseek/deepseek-v4.1-flash-1214', 'agent');
  // Ours: (0.98 * 0.002 + 0.01 * 0.099 + 0.01 * 0.395) less 8%. DeepSeek peak: 0.0209 per 1M.
  assert.equal(headline, '$19 here buys $62 of DeepSeek tokens*');
  assert.match(cards.builder, /<span>2\.99B<\/span>/);
  assert.match(cards.builder, /Would cost <strong>\$62<\/strong> at DeepSeek's peak price\*/);
  assert.match(cards.builder, /DeepSeek direct\*<\/span><span>910M</);
  assert.match(noteHtml, /At other times its price is half, so the tokens you get for \$19 would cost \$31 there\./);
  assert.match(noteHtml, /member rate, which lasts 30 days after you reach a tier\. After that, credits bill at the standard rate\./);
  assert.match(noteHtml, /https:\/\/api-docs\.deepseek\.com\/quick_start\/pricing/);
});

test('only models that beat the official price are offered', () => {
  assert.deepEqual(valueModels(priced).map((m) => m.apiId), OFFICIAL_VALUE_MODELS.map((m) => m.apiId));
  for (const id of ['x-ai/grok-4.7', 'qwen-4-35b-a3b-uncensored', 'deepseek/deepseek-v4-pro-0813']) {
    assert.ok(!valueModels(priced).some((m) => m.apiId === id), id);
  }
  // A price rise above the official price takes a model out by itself.
  const dearer = priced.map((m) => (m.apiId === 'z-ai/glm-5.3' ? { ...m, payg: { in: 2, out: 6, cached: 0.5 } } : m));
  assert.ok(!valueModels(dearer).some((m) => m.apiId === 'z-ai/glm-5.3'));
});

test('no comparison is shown where the off-peak price is lower than ours', () => {
  const id = 'deepseek/deepseek-v4.1-flash-1214-uncensored';
  assert.equal(beatsOfficialPrice(model(id), 'agent'), false);
  assert.equal(beatsOfficialPrice(model(id), 'coding'), true);
  assert.equal(defaultWorkload(model(id)), 'coding');
  const { headline, noteHtml, cards } = view(id, 'agent');
  assert.equal(headline, '$19 here buys 695M tokens');
  assert.doesNotMatch(noteHtml + cards.max, /\*|official|DeepSeek/i);
  assert.match(view(id, 'coding').noteHtml, /Compared with the regular DeepSeek V4\.1 Flash 1214/);
});

test('plans/index.html holds the text the page script renders on load', () => {
  const state = buildTierValue(MEMBER_COVERED_MODELS);
  const { headline, noteHtml, cards } = renderTierValue(state);
  const region = (name) => html.split(`<!--live:member-value-${name}-->`)[1].split('<!--/live:')[0];
  assert.equal(region('head'), headline);
  assert.equal(region('note'), noteHtml);
  assert.equal(region('models'), renderValueModelButtonsHtml(state.choices, state.model.apiId));
  assert.equal(region('workloads'), renderValueWorkloadButtonsHtml(state.workloadId));
  for (const tier of MEMBER_TIERS) assert.equal(region(tier.id), cards[tier.id]);
});

test('the build uses live tiers in the cards', () => {
  const out = transformLiveHtml(html, {
    routability: { models: [] },
    rateCard: null,
    plansCatalog: {
      member_tiers: {
        window_days: 30,
        tiers: MEMBER_TIERS.map((t) => ({ tier: t.id, min_deposit_credits: t.id === 'builder' ? 25e6 : t.minDepositCredits, discount_bps: t.discountBps })),
        models: MEMBER_COVERED_MODELS.map((m) => m.apiId),
      },
    },
  });
  assert.match(out, /<!--live:member-value-head-->\$25 here buys \$82 of DeepSeek tokens\*/);
  assert.match(out, /\$25 gets you/);
});

for (const lang of LANGUAGES) {
  test(`every model and workload has ${lang.dir} text`, () => {
    const missing = new Set();
    for (const m of valueModels(priced)) {
      for (const w of VALUE_WORKLOADS) {
        const { headline, noteHtml, cards } = view(m.apiId, w.id);
        const body = `<h1>${headline}</h1><p>${noteHtml}</p>${Object.values(cards).join('')}`;
        buildPage(`<html><head></head><body>${body}<div class="site-footer-bottom"></div></body></html>`, '/plans/', lang, (key) => missing.add(key));
      }
    }
    assert.deepEqual([...missing], [], `add these to src/${lang.dir}/text.json`);
  });
}

test('the page starts from the prices the build wrote, not the snapshot', () => {
  const built = builtModels([
    ['x-ai/grok-4.7', '3.5,9,0.65'],
    ['deepseek/deepseek-v4.1-flash-1214', ''],
    ['z-ai/glm-5.3', '0.55,2.15,0.09'],
  ]);
  // Rate card request failed: built prices stay, an unpriced model stays unpriced.
  const models = withLivePayg(built, null);
  assert.deepEqual(models[0].payg, { in: 3.5, out: 9, cached: 0.65 });
  assert.equal(models[1].payg, null);
  assert.deepEqual(buildTierValue(models).choices.map((m) => m.apiId), ['z-ai/glm-5.3']);
  assert.equal(builtModels([]).length, MEMBER_COVERED_MODELS.length);
});

test('live data keeps what the visitor picked and otherwise reopens on the default', () => {
  const start = buildTierValue(priced);
  const picked = { ...start, model: model('gpt-6-astra'), workloadId: 'coding', picked: true };
  assert.equal(refreshTierValue(picked, start).model.apiId, 'gpt-6-astra');
  assert.equal(refreshTierValue(picked, start).workloadId, 'coding');
  const without = buildTierValue(priced.filter((m) => m.apiId !== 'gpt-6-astra'));
  assert.equal(refreshTierValue(picked, without), without);
  assert.equal(refreshTierValue(start, without), without);
});

test('a model click keeps the workload the visitor sees', () => {
  const click = (key, value) => ({ closest: (selector) => (selector === `[data-value-${key}]`
    ? { dataset: { [key === 'model' ? 'valueModel' : 'valueWorkload']: value } } : null) });
  let state = buildTierValue(priced);
  for (const workloadId of ['agent', 'coding']) {
    state = pickTierValue(state, click('workload', workloadId));
    for (const { apiId } of state.choices) {
      state = pickTierValue(state, click('model', apiId));
      assert.equal(state.model.apiId, apiId);
      assert.equal(state.workloadId, workloadId, apiId);
    }
  }
});

test('with no model below the official price, the cards show plain token counts', () => {
  const dear = priced.map((m) => ({ ...m, payg: { in: 90, out: 90, cached: 90 } }));
  const state = buildTierValue(dear);
  const { compared, headline, noteHtml, cards } = renderTierValue(state);
  assert.equal(compared, false);
  assert.equal(state.choices.length, 1);
  assert.doesNotMatch(headline + noteHtml + cards.builder, /\*|DeepSeek/);
});

test('a free cached rate still gives a token count', () => {
  const free = { ...model('gpt-6.2-sol'), payg: { in: 1.15, out: 2.69, cached: 0 } };
  const { headline, cards } = renderTierValue({ model: free, workloadId: 'agent', coveredCount: 11 });
  assert.doesNotMatch(headline + cards.builder, /NaN|buys 0 /);
});
