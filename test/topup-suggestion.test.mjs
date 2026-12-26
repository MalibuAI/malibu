import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseTopupParam } from '../console/budget-alerts.mjs';
import {
  STRIPE_PRESET_AMOUNTS,
  parseMemberTierStatus,
  renderMemberTiersProgressHtml,
} from '../console/views/balance-helpers.mjs';
import { MEMBER_COVERED_MODELS, MEMBER_TIERS } from '../src/plans-data.mjs';
import {
  SUGGESTED_TOPUP_BENEFIT,
  SUGGESTED_TOPUP_HREF,
  SUGGESTED_TOPUP_TIER,
  SUGGESTED_TOPUP_USD,
} from '../console/topup-suggestion.mjs';
import { renderQuotaExhaustedCtaHtml } from '../console/keys-snippets.mjs';
import { setTopupContext, suggestedTopupValue } from '../console/topup-value.mjs';
import { MEMBER_RATE_CARD_SNAPSHOT, OFFICIAL_PRICES_CHECKED } from '../src/tier-value.mjs';

test('the suggested top-up is a card preset, opens prefilled and states the tier it reaches', () => {
  assert.ok(STRIPE_PRESET_AMOUNTS.includes(SUGGESTED_TOPUP_USD));
  assert.equal(parseTopupParam(new URL(SUGGESTED_TOPUP_HREF, 'https://malibu.tech').search), '25');
  assert.equal(SUGGESTED_TOPUP_TIER.id, 'builder');
  assert.equal(SUGGESTED_TOPUP_BENEFIT, '8% off member models for 30 days. Credits never expire.');
});

const liveRateCard = {
  usd_per_million_credits: 1,
  rows: Object.fromEntries(Object.entries(MEMBER_RATE_CARD_SNAPSHOT).map(([id, r]) => [id, {
    prompt_rate_per_mtok: r.in * 1e6, completion_rate_per_mtok: r.out * 1e6, prompt_cache_hit_rate_per_mtok: r.cached * 1e6,
  }])),
};
const unlimitedPlan = { unlimited: { active: true, subscription_status: 'active', model: 'deepseek/deepseek-v4.1-flash-1214' } };

test('the suggested top-up shows tokens once live prices and the plan are known', () => {
  const guest = { rateCard: liveRateCard, signedIn: false, plan: null };
  assert.deepEqual(suggestedTopupValue(guest), {
    text: "about 1.73B DeepSeek V4.1 Flash 1214 tokens, worth $82 at DeepSeek's peak price.* Credits never expire.",
    note: '* Estimate for 95% cached input, 2% new input, 3% output. Your own mix changes the total. '
      + 'Uses the 8% off member rate, which lasts 30 days. After that, credits bill at the standard rate. '
      + `DeepSeek's off-peak price is half. Official prices checked ${OFFICIAL_PRICES_CHECKED}.`,
  });
  const member = { rateCard: liveRateCard, signedIn: true, plan: {} };
  assert.match(suggestedTopupValue(member).text, /1214 tokens/);
  // The refused model is quoted; one without a comparison gets an example.
  assert.match(suggestedTopupValue(guest, { modelId: 'gpt-6.2-astra' }).text, /^about \S+ GPT-6\.2 Astra tokens, worth \$\d+ at OpenAI's price/);
  assert.match(suggestedTopupValue(guest, { modelId: 'claude-opus-5.5' }).text, /^credits for any paid model, for example about 1\.73B /);
  // No prices, or a signed-in account whose plan is not known yet.
  assert.equal(suggestedTopupValue({ ...guest, rateCard: null }), null);
  assert.equal(suggestedTopupValue({ ...member, plan: null }), null);
  // Unlimited already covers 1214, so its subscribers see another model.
  assert.match(suggestedTopupValue({ ...member, plan: unlimitedPlan }).text, /^about \S+ GLM 5\.3 tokens, worth \$\d+ at Z\.ai's price\.\*/);
});

test('prompts on screen follow live prices and the plan, and never sell 1214 as an "other model"', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const node = { dataset: { topupBenefit: '', topupExclude: '' }, innerHTML: '' };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { querySelectorAll: () => [node] } });
  try {
    setTopupContext({ signedIn: true, plan: {} });
    assert.equal(node.innerHTML, SUGGESTED_TOPUP_BENEFIT);
    setTopupContext({ rateCard: liveRateCard });
    assert.match(node.innerHTML, /1214 tokens[^<]*<small class="topup-note">\* Estimate/);
    const offer = renderQuotaExhaustedCtaHtml({ code: 'quota_exhausted', unlimited: 'offer' });
    assert.match(offer, /For other models, add \$25 to get <span[^>]*>about \S+ GLM 5\.3 tokens/);
    setTopupContext({ plan: unlimitedPlan });
    assert.match(node.innerHTML, /GLM 5\.3 tokens/);
    // Another account whose plan is not known yet.
    setTopupContext({ plan: null });
    assert.equal(node.innerHTML, SUGGESTED_TOPUP_BENEFIT);
  } finally {
    setTopupContext({ rateCard: null, signedIn: false, plan: null });
    if (previous) Object.defineProperty(globalThis, 'document', previous);
    else delete globalThis.document;
  }
});

test('the API client does not load pricing or view code through the prompts', async () => {
  const source = await readFile(new URL('../console/topup-suggestion.mjs', import.meta.url), 'utf8');
  assert.deepEqual([...source.matchAll(/from '([^']+)'/g)].map((m) => m[1]), ['../src/plans-data.mjs']);
});

test('the member tier card offers the exact amounts for the next two tiers', () => {
  const catalog = {
    member_tiers: {
      window_days: 30,
      tiers: MEMBER_TIERS.map((t) => ({ tier: t.id, min_deposit_credits: t.minDepositCredits, discount_bps: t.discountBps })),
      models: MEMBER_COVERED_MODELS.map((m) => m.apiId),
    },
  };
  const card = (tier, usd) => {
    const next = MEMBER_TIERS.find((t) => t.priceUsd > usd);
    return renderMemberTiersProgressHtml(parseMemberTierStatus({
      member: {
        tier,
        deposits_30d_credits: usd * 1_000_000,
        next_tier: next.id,
        next_tier_shortfall_credits: (next.priceUsd - usd) * 1_000_000,
      },
    }, catalog));
  };
  const empty = card('', 0);
  assert.match(empty, /<span>Deposit \$9 to get 5% off, or \$19 to get 8% off 11 models for 30 days\.<\/span>/);
  assert.match(empty, /class="btn ghost sm" data-member-deposit-usd="9\.00" data-member-deposit-tier="starter">Starter: add \$9</);
  assert.match(empty, /class="btn sm" data-member-deposit-usd="19\.00" data-member-deposit-tier="builder">Builder: add \$19</);
  // Earlier deposits count toward both amounts.
  assert.match(card('', 5), /Deposit \$4 more to get 5% off, or \$14 more to get 8% off/);
  assert.match(card('starter', 9), /Deposit \$10 more to get 8% off, or \$40 more to get 10% off/);
  // Only Max is left after Pro.
  const pro = card('pro', 49);
  assert.match(pro, /Deposit \$100 more to get 12% off 11 models/);
  assert.equal(pro.match(/data-member-deposit-usd=/g).length, 1);
});

test('API key page and chat open the suggested top-up, not a $9 deposit', async () => {
  const snippets = await readFile(new URL('../console/keys-snippets.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(snippets, /plan=starter|Deposit \$9 for Starter/);
  assert.match(snippets, /<a class="linkish" href="\$\{SUGGESTED_TOPUP_HREF\}">/);
  const chat = await readFile(new URL('../console/index.html', import.meta.url), 'utf8');
  assert.match(chat, /data-quota-topup-link[\s\S]{0,120}openBalanceWorkspace\('', SUGGESTED_TOPUP_USD\)/);
  assert.match(chat, /data-welcome-billing\]'\)\?\.addEventListener\('click', \(\) => openBalanceWorkspace\('', SUGGESTED_TOPUP_USD\)\)/);
  assert.doesNotMatch(chat, /Starter \(\$9\)|Bypass queue/);
  // Opening Billing always rebuilds the view, so ?topup= is read on every open.
  const workspace = await readFile(new URL('../console/workspace.js', import.meta.url), 'utf8');
  const open = workspace.slice(workspace.indexOf('  function open(viewId) {'), workspace.indexOf('cleanup = mod.mount(workspaceContentEl'));
  assert.match(open, /workspaceContentEl\.innerHTML = ''/);
  assert.doesNotMatch(open, /activeView === viewId|viewId === activeView/);
  const balance = await readFile(new URL('../console/views/balance.js', import.meta.url), 'utf8');
  assert.match(balance, /\[data-upgrade-pick-topup\]'\)\) \{\s*showTopup\(SUGGESTED_TOPUP_USD\)/);
});

test('a top-up link replaces a plan chosen earlier', async () => {
  const store = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
  });
  try {
    // auth.js is loaded the way console-deep-links.test.mjs loads it.
    const { savePendingPlan, takeReturnParams, peekPendingPlan } = await import(
      `data:text/javascript,${encodeURIComponent(await readFile(new URL('../console/auth.js', import.meta.url), 'utf8'))}`
    );
    for (const plan of ['starter', 'unlimited']) {
      savePendingPlan(plan);
      store.set('malibu.signin.query', 'view=balance&topup=25');
      const back = takeReturnParams();
      assert.equal(back.plan, '');
      assert.equal(back.query, 'view=balance&topup=25');
      assert.equal(peekPendingPlan(), '');
      // Without a top-up the earlier plan still comes back.
      savePendingPlan(plan);
      store.set('malibu.signin.query', 'view=balance');
      assert.equal(takeReturnParams().plan, plan);
    }
  } finally {
    if (previous) Object.defineProperty(globalThis, 'sessionStorage', previous);
    else delete globalThis.sessionStorage;
  }
  const chat = await readFile(new URL('../console/index.html', import.meta.url), 'utf8');
  assert.match(chat, /if \(topupUsd\) \{[\s\S]{0,420}clearPendingPlan\(\);/);
  const balance = await readFile(new URL('../console/views/balance.js', import.meta.url), 'utf8');
  assert.match(balance, /if \(urlTopup && !urlPlanId\) clearPendingPlan\(\);/);
  assert.match(balance, /keepBalanceView = !signedIn && Boolean\(urlTopup \|\| /);
});
