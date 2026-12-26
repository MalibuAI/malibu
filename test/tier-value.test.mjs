import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { buildZhPage, ZH_TEXT } from '../scripts/build-zh.mjs';
import { transformLiveHtml } from '../scripts/prerender-live.mjs';
import { MEMBER_COVERED_MODELS, MEMBER_TIERS } from '../src/plans-data.mjs';
import { MEMBER_RATE_CARD_SNAPSHOT, buildTierValue } from '../src/plans-page.mjs';
import {
  OFFICIAL_VALUE_MODELS,
  VALUE_WORKLOADS,
  beatsOfficialPrice,
  defaultWorkload,
  renderTierValue,
  renderValueModelButtonsHtml,
  renderValueWorkloadButtonsHtml,
  valueModels,
} from '../src/tier-value.mjs';

const priced = MEMBER_COVERED_MODELS.map((m) => ({ ...m, payg: MEMBER_RATE_CARD_SNAPSHOT[m.apiId] }));
const model = (apiId) => priced.find((m) => m.apiId === apiId);
const view = (apiId, workloadId) => renderTierValue({ model: model(apiId), workloadId, coveredCount: 11 });
const html = readFileSync(new URL('../plans/index.html', import.meta.url), 'utf8');

test('a Builder deposit shows its tokens and the official peak price', () => {
  const { headline, noteHtml, cards } = view('deepseek/deepseek-v4.1-flash-1214', 'agent');
  // Ours: (0.95 * 0.002 + 0.02 * 0.099 + 0.03 * 0.395) less 8%. DeepSeek peak: 0.0477 per 1M.
  assert.equal(headline, '$19 here buys $63 of DeepSeek tokens*');
  assert.match(cards.builder, /<span>1\.31B<\/span>/);
  assert.match(cards.builder, /Would cost <strong>\$63<\/strong> at DeepSeek's peak price\*/);
  assert.match(cards.builder, /DeepSeek direct\*<\/span><span>398M</);
  assert.match(noteHtml, /At other times its price is half, so the tokens you get for \$19 would cost \$31 there\./);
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
  assert.equal(headline, '$19 here buys 516M tokens');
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

test('every model and workload has Chinese text', () => {
  const missing = new Set();
  for (const m of valueModels(priced)) {
    for (const w of VALUE_WORKLOADS) {
      const { headline, noteHtml, cards } = view(m.apiId, w.id);
      const body = `<h1>${headline}</h1><p>${noteHtml}</p>${Object.values(cards).join('')}`;
      buildZhPage(`<html><head></head><body>${body}<div class="site-footer-bottom"></div></body></html>`, '/plans/', ZH_TEXT, (key) => missing.add(key));
    }
  }
  assert.deepEqual([...missing], [], 'add these to src/zh/text.json');
});
