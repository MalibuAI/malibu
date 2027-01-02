import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { buildLimitsCards } from '../console/views/limits-helpers.mjs';
import { parseUnlimitedSubscription } from '../console/views/unlimited-subscription.mjs';
import { UNLIMITED_PLAN } from '../src/plans-data.mjs';

test('unlimited-only $0 PAYG account (1 seat) shows Unlimited Plan and 5 streams', () => {
  const usage = { quota: { daily_tokens_limit: 1_000_000, concurrency_limit: 2 } };
  const myPlan = {
    unlimited: {
      active: true,
      agents: 1,
      max_concurrent_slots: 5,
      model: UNLIMITED_PLAN.model,
    },
  };

  const cards = buildLimitsCards(usage, myPlan);
  assert.equal(cards.unlimitedActive, true);
  assert.equal(cards.tierLabel, 'Unlimited Plan');
  assert.equal(cards.tierHint, `1 seat · ${UNLIMITED_PLAN.modelName}`);
  assert.equal(cards.concurrencyValue, '5');
  assert.equal(cards.concurrencyHint, 'Unlimited Plan (2 on free-tier models)');
});

test('multi-seat unlimited-only account (3 seats) derives 15 streams and plural seats', () => {
  const usage = { quota: { daily_tokens_limit: 1_000_000, concurrency_limit: 2 } };
  const myPlan = {
    unlimited: {
      active: true,
      agents: 3,
      model: 'deepseek/deepseek-v4.1-flash-1214',
    },
  };

  const cards = buildLimitsCards(usage, myPlan);
  assert.equal(cards.tierLabel, 'Unlimited Plan');
  assert.equal(cards.tierHint, `3 seats · ${UNLIMITED_PLAN.modelName}`);
  assert.equal(cards.concurrencyValue, '15');
  assert.equal(cards.concurrencyHint, 'Unlimited Plan (2 on free-tier models)');
});

test('unlimited account without usage concurrency_limit falls back to concurrent streams hint', () => {
  const usage = { quota: { daily_tokens_limit: 0 } };
  const myPlan = {
    unlimited: {
      active: true,
      agents: 2,
      max_concurrent_slots: 10,
      model: '',
    },
  };

  const cards = buildLimitsCards(usage, myPlan);
  assert.equal(cards.tierLabel, 'Unlimited Plan');
  assert.equal(cards.tierHint, `2 seats · ${UNLIMITED_PLAN.modelName}`);
  assert.equal(cards.concurrencyValue, '10');
  assert.equal(cards.concurrencyHint, 'Unlimited Plan concurrent streams');
});

test('unlimited account with concurrency_limit equal to slots avoids contradictory PAYG hint', () => {
  const usage = { quota: { daily_tokens_limit: 0, concurrency_limit: 5 } };
  const myPlan = {
    unlimited: {
      active: true,
      agents: 1,
      max_concurrent_slots: 5,
      model: UNLIMITED_PLAN.model,
    },
  };

  const cards = buildLimitsCards(usage, myPlan);
  assert.equal(cards.tierLabel, 'Unlimited Plan');
  assert.equal(cards.tierHint, `1 seat · ${UNLIMITED_PLAN.modelName}`);
  assert.equal(cards.concurrencyValue, '5');
  assert.equal(cards.concurrencyHint, 'Unlimited Plan concurrent streams');
});

test('funded PAYG + unlimited account shows combined tier and both limits', () => {
  const usage = { quota: { daily_tokens_limit: 1_000_000, concurrency_limit: 1000 } };
  const myPlan = {
    unlimited: {
      active: true,
      agents: 1,
      max_concurrent_slots: 5,
      model: UNLIMITED_PLAN.model,
    },
  };

  const cards = buildLimitsCards(usage, myPlan);
  assert.equal(cards.tierLabel, 'Unlimited + PAYG');
  assert.equal(cards.tierHint, `1 seat · ${UNLIMITED_PLAN.modelName} + PAYG balance`);
  assert.equal(cards.concurrencyValue, '1000');
  assert.equal(cards.concurrencyHint, '5 on Unlimited Plan · 1000 on Pay-As-You-Go');
});

test('non-unlimited accounts preserve legacy free and PAYG display', () => {
  const freeUsage = { quota: { daily_tokens_limit: 1_000_000, concurrency_limit: 2 } };
  const inactivePlan = { unlimited: { active: false, agents: 1, max_concurrent_slots: 5 } };
  const unavailablePlan = { unavailable: true, unlimited: { active: true, agents: 1 } };

  for (const plan of [null, inactivePlan, unavailablePlan]) {
    const cards = buildLimitsCards(freeUsage, plan);
    assert.equal(cards.unlimitedActive, false);
    assert.equal(cards.tierLabel, 'Free + PAYG');
    assert.equal(cards.tierHint, '1M free daily tokens + Pay-As-You-Go overflow');
    assert.equal(cards.concurrencyValue, '2');
    assert.equal(cards.concurrencyHint, 'Simultaneous active requests');
  }

  const paygCards = buildLimitsCards({ quota: { daily_tokens_limit: 0 } }, null);
  assert.equal(paygCards.tierLabel, 'Pay-As-You-Go');
  assert.equal(paygCards.tierHint, 'Pay-as-you-go balance');
  assert.equal(paygCards.concurrencyValue, '—');
  assert.equal(paygCards.concurrencyHint, 'Simultaneous active requests');
});

test('limits view fetches exported getMyPlan and getPassStatus and matches /v1/plans/me shape', async () => {
  const apiSrc = await readFile(new URL('../console/api.js', import.meta.url), 'utf8');
  assert.match(apiSrc, /export async function getMyPlan\(\)\s*\{[\s\S]*?\/v1\/plans\/me/);

  const limitsSrc = await readFile(new URL('../console/views/limits.js', import.meta.url), 'utf8');
  assert.match(limitsSrc, /import\s*\{[\s\S]*\bgetMyPlan\b[\s\S]*\bgetPassStatus\b[\s\S]*\}\s*from\s*'\.\.\/api\.js'/);
  assert.match(limitsSrc, /getMyPlan\(\)\.catch\(\(\) => null\)/);
  assert.match(limitsSrc, /getPassStatus\(\)\.catch\(\(\) => null\)/);
  assert.match(limitsSrc, /buildLimitsCards\(usage, myPlan, passStatus\)/);
  assert.match(limitsSrc, /renderPassLimitsPanelHtml\(passStatus\)/);

  const samplePlan = {
    unlimited: {
      active: true,
      agents: 2,
      subscription_seats: 2,
      max_concurrent_slots: 10,
      model: UNLIMITED_PLAN.model,
    },
  };
  const parsed = parseUnlimitedSubscription(samplePlan);
  const cards = buildLimitsCards({ quota: { daily_tokens_limit: 1_000_000, concurrency_limit: 2 } }, samplePlan);
  assert.equal(cards.unlimitedActive, parsed.active);
  assert.equal(cards.seats, parsed.entitledSeats);
  assert.equal(cards.unlimitedSlots, parsed.streams);

  const helpersSrc = await readFile(new URL('../console/views/limits-helpers.mjs', import.meta.url), 'utf8');
  const cleaned = helpersSrc.replace(/'—'/g, "''");
  assert.equal(/[—–]/.test(cleaned), false, 'limits-helpers.mjs must not contain prose em/en dashes');
});

test('Pass and Pass Plus accounts show tier, streams, RPM, and yield to Unlimited precedence', () => {
  const usageFree = { quota: { daily_tokens_limit: 1_000_000, concurrency_limit: 2 } };
  const passOnly = buildLimitsCards(usageFree, { unlimited: { active: false } }, {
    active: true,
    tier: 'pass',
    max_concurrent_slots: 3,
    rpm_limit: 30,
  });
  assert.equal(passOnly.unlimitedActive, false);
  assert.equal(passOnly.passActive, true);
  assert.equal(passOnly.tierLabel, 'Malibu Pass');
  assert.equal(passOnly.tierHint, 'Hard monthly cap · 30 RPM limit');
  assert.equal(passOnly.concurrencyValue, '3');
  assert.equal(passOnly.concurrencyHint, 'Malibu Pass concurrent streams (30 RPM)');

  const passPlusFunded = buildLimitsCards({ quota: { daily_tokens_limit: 0, concurrency_limit: 100 } }, null, {
    active: true,
    tier: 'pass_plus',
    max_concurrent_slots: 4,
    rpm_limit: 60,
  });
  assert.equal(passPlusFunded.passActive, true);
  assert.equal(passPlusFunded.tierLabel, 'Malibu Pass Plus + PAYG');
  assert.equal(passPlusFunded.tierHint, '4 streams · 60 RPM + PAYG balance');
  assert.equal(passPlusFunded.concurrencyValue, '100');
  assert.equal(passPlusFunded.concurrencyHint, '4 on Malibu Pass Plus · 100 on Pay-As-You-Go');

  const unlWins = buildLimitsCards(
    usageFree,
    { unlimited: { active: true, agents: 1, max_concurrent_slots: 5, model: UNLIMITED_PLAN.model } },
    { active: true, tier: 'pass_plus', max_concurrent_slots: 4, rpm_limit: 60 },
  );
  assert.equal(unlWins.unlimitedActive, true);
  assert.equal(unlWins.tierLabel, 'Unlimited Plan');
  assert.equal(unlWins.concurrencyValue, '5');

  const unavailablePass = buildLimitsCards(usageFree, null, { unavailable: true, active: true, tier: 'pass' });
  assert.equal(unavailablePass.passActive, false);
  assert.equal(unavailablePass.tierLabel, 'Free + PAYG');
  assert.equal(unavailablePass.concurrencyValue, '2');
});
