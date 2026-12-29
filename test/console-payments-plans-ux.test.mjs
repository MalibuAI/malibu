import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { UNLIMITED_PLAN, WHOLESALE_MODELS } from '../src/plans-data.mjs';
import {
  DEPOSIT_RAIL_BASE,
  DEPOSIT_RAIL_STRIPE,
  DEPOSIT_RAIL_TRON,
  applyStripeReturnPlanState,
  renderPlanIncludedRowsHtml,
  renderSignedOutHtml,
  renderUnlimitedSpecsGridHtml,
  resolveConfirmBarMode,
  resolvePlanShortfallRailActions,
} from '../console/views/balance-helpers.mjs';

const rootDir = process.cwd();
const read = (rel) => readFileSync(join(rootDir, rel), 'utf8');

test('resolvePlanShortfallRailActions exposes direct rail CTAs, gates disabled rails, and explains minimums', () => {
  const starterActions = resolvePlanShortfallRailActions({
    shortfallUsd: 9,
    balance: {
      deposit_rails: [DEPOSIT_RAIL_BASE, DEPOSIT_RAIL_TRON, DEPOSIT_RAIL_STRIPE],
      stripe_card: { enabled: true, min_topup_usd: 10, max_topup_usd: 500 },
      tron_trc20: { enabled: true, min_deposit_usd: 5 },
    },
  });
  assert.deepEqual(
    starterActions.map((a) => [a.rail, a.label]),
    [
      [DEPOSIT_RAIL_STRIPE, 'Pay $10.00 by Card'],
      [DEPOSIT_RAIL_BASE, 'Pay $9.00 Base USDC'],
      [DEPOSIT_RAIL_TRON, 'Pay $9.00 Tron USDT'],
    ],
  );
  assert.match(starterActions[0].note, /\$1\.00 stays as spendable credit/);
  assert.equal(starterActions[2].note, '');

  const smallGapActions = resolvePlanShortfallRailActions({
    shortfallUsd: 3,
    balance: {
      deposit_rails: [DEPOSIT_RAIL_BASE, DEPOSIT_RAIL_TRON],
      tron_trc20: { enabled: true, min_deposit_usd: 5 },
    },
    stripeMeta: { enabled: false, minTopupUsd: 10, maxTopupUsd: 500 },
  });
  assert.deepEqual(
    smallGapActions.map((a) => [a.rail, a.label]),
    [
      [DEPOSIT_RAIL_BASE, 'Pay $3.00 Base USDC'],
      [DEPOSIT_RAIL_TRON, 'Pay $5.00 Tron USDT'],
    ],
  );
  assert.match(smallGapActions[1].note, /Tron TRC-20 min is \$5\.00/);

  const cardOnlyActions = resolvePlanShortfallRailActions({
    shortfallUsd: 19,
    balance: {
      deposit_rails: [DEPOSIT_RAIL_STRIPE],
      stripe_card: { enabled: true, min_topup_usd: 10, max_topup_usd: 500 },
    },
  });
  assert.deepEqual(cardOnlyActions.map((a) => a.rail), [DEPOSIT_RAIL_STRIPE]);

  assert.deepEqual(
    resolvePlanShortfallRailActions({
      shortfallUsd: 19,
      balance: { deposit_rails: [DEPOSIT_RAIL_BASE] },
      stripeMeta: { enabled: true, minTopupUsd: 10, maxTopupUsd: 500 },
    }).map((a) => a.rail),
    [DEPOSIT_RAIL_BASE],
  );

  assert.deepEqual(
    resolvePlanShortfallRailActions({
      shortfallUsd: 149,
      balance: {
        deposit_rails: [DEPOSIT_RAIL_BASE, DEPOSIT_RAIL_STRIPE],
        stripe_card: { enabled: true, min_topup_usd: 10, max_topup_usd: 100 },
      },
    }),
    [
      {
        rail: DEPOSIT_RAIL_BASE,
        amountUsd: 149,
        label: 'Pay $149.00 Base USDC',
        note: 'Single card top-up max is $100.00.',
      },
    ],
  );

  assert.deepEqual(
    resolvePlanShortfallRailActions({
      shortfallUsd: 19,
      balance: { deposit_rails: [] },
    }),
    [],
  );
  assert.deepEqual(resolvePlanShortfallRailActions({ shortfallUsd: 0 }), []);

  // Confirm bar transitions from shortfall -> funded ready confirm -> in-flight
  assert.deepEqual(resolveConfirmBarMode({ hasTier: false, shortfallUsd: 19 }), {
    visible: false,
    showConfirm: false,
    confirmDisabled: false,
    showPayActions: false,
  });
  assert.deepEqual(resolveConfirmBarMode({ hasTier: true, shortfallUsd: 19 }), {
    visible: true,
    showConfirm: false,
    confirmDisabled: true,
    showPayActions: true,
  });
  assert.deepEqual(resolveConfirmBarMode({ hasTier: true, shortfallUsd: 0, planInFlight: false }), {
    visible: true,
    showConfirm: true,
    confirmDisabled: false,
    showPayActions: false,
  });
  assert.deepEqual(resolveConfirmBarMode({ hasTier: true, shortfallUsd: 0, planInFlight: true }), {
    visible: true,
    showConfirm: true,
    confirmDisabled: true,
    showPayActions: false,
  });
});

test('Stripe Checkout pending plan persists across redirect and clears cleanly on cancel', async () => {
  const memStore = new Map();
  const prevStorage = globalThis.sessionStorage;
  const prevLocation = globalThis.location;
  globalThis.sessionStorage = {
    getItem: (k) => memStore.get(k) ?? null,
    setItem: (k, v) => memStore.set(k, v),
    removeItem: (k) => memStore.delete(k),
  };
  globalThis.location = { origin: 'https://malibu.tech', search: '' };
  try {
    const authSrc = read('console/auth.js');
    assert.equal(/^\s*import\s+/m.test(authSrc), false, 'console/auth.js must stay dependency-free for standalone ESM import');
    const { savePendingPlan, peekPendingPlan, takePendingPlan, clearPendingPlan } = await import(
      `data:text/javascript,${encodeURIComponent(authSrc)}`
    );
    // 1. Before redirect, pending plan is saved; first return mount reads takePendingPlan()
    savePendingPlan('builder');
    let requestedPlanId = takePendingPlan();
    assert.equal(requestedPlanId, 'builder');
    assert.equal(peekPendingPlan(), '');
    // 2. ?stripe=success preserves pending plan through remounts / 3s webhook delay until settled
    assert.equal(
      applyStripeReturnPlanState({
        stripeReturn: 'success',
        requestedPlanId,
        savePendingPlan,
        clearRequestedPlan: () => { requestedPlanId = ''; clearPendingPlan(); },
      }),
      'builder',
    );
    assert.equal(peekPendingPlan(), 'builder');
    assert.equal(takePendingPlan(), 'builder');
    // 3. ?stripe=cancel clears both requestedPlanId and storage synchronously before refreshAll()
    savePendingPlan('builder');
    requestedPlanId = takePendingPlan();
    requestedPlanId = applyStripeReturnPlanState({
      stripeReturn: 'cancel',
      requestedPlanId,
      savePendingPlan,
      clearRequestedPlan: () => { requestedPlanId = ''; clearPendingPlan(); },
    });
    assert.equal(requestedPlanId, '');
    assert.equal(peekPendingPlan(), '');
    // Verify UNLIMITED_PLAN shares single-source exclusions & range
    assert.deepEqual(UNLIMITED_PLAN.excludedVariants, ['-uncensored', '-tee', ':fast']);
    assert.equal('codingTokensPerDayRange' in UNLIMITED_PLAN, false);
  } finally {
    if (prevStorage === undefined) {
      delete globalThis.sessionStorage;
    } else {
      Object.defineProperty(globalThis, 'sessionStorage', {
        configurable: true,
        writable: true,
        value: prevStorage,
      });
    }
    globalThis.location = prevLocation;
  }
});

test('renderSignedOutHtml and renderPlanIncludedRowsHtml present clean tabular rates, all rails, Unlimited Plan, and exclusions', () => {
  const included = renderPlanIncludedRowsHtml();
  assert.match(included, /class="pass-included-row is-head"/);
  assert.match(included, />Starter<\/span><span>Builder\+<\/span><span>PAYG<\/span><span>Savings<\/span>/);
  assert.match(included, /<s class="c-orig-price"[^>]*>/);
  assert.equal(/per 1M in\/out/.test(included), false);
  assert.equal(/Official\s+Official/i.test(included), false);
  for (const m of WHOLESALE_MODELS) {
    assert.equal(String(m.id || '').includes('-tee'), false, `${m.id} must not be a -tee SKU`);
    assert.ok(m.payg?.in != null && m.payg?.out != null, `${m.id} must define PAYG input/output rates`);
    assert.ok(included.includes(`$${m.payg.in.toFixed(3)} / $${m.payg.out.toFixed(3)}`));
  }

  const defaultHtml = renderSignedOutHtml('');
  assert.match(defaultHtml, /Card \(Stripe\), Base USDC, or Tron USDT/);
  assert.match(defaultHtml, /Create API key without signing in/);
  assert.match(defaultHtml, /Most Popular/);
  assert.match(defaultHtml, /Flash tokens/);
  // The signed-out preview sells the launched $29 plan with its real limits.
  assert.match(defaultHtml, /Unlimited Plan/);
  assert.match(defaultHtml, /\$29<span> \/ 30d<\/span>/);
  assert.match(defaultHtml, /No monthly token cap/);
  assert.match(defaultHtml, /unlimited-specs-grid/);
  assert.doesNotMatch(defaultHtml, /\/pilot\/|zero 5-hour or weekly lockouts/);
  assert.equal(/deposit plan/i.test(defaultHtml), false);
  assert.equal(/[—–]/.test(defaultHtml), false);
  assert.equal(/\bWholesale\b/i.test(defaultHtml), false);

  const unlimitedHtml = renderSignedOutHtml('unlimited');
  assert.match(unlimitedHtml, /DeepSeek V4\.1 Flash 1214/);
  assert.doesNotMatch(unlimitedHtml, /00:00 UTC|no longer offered/);
  const specs = renderUnlimitedSpecsGridHtml();
  assert.match(specs, /No monthly token cap/);
  assert.doesNotMatch(specs, /8M|full-speed eq\. units|rolling 24h/);
  assert.match(specs, /slower lane/);
  assert.match(specs, /never billed extra/);
  assert.doesNotMatch(specs, /0\.005x|200M to 400M/);
  assert.match(specs, /X-Wait-For-Slot: false/);
  assert.doesNotMatch(specs, /Excludes[^<]*<code>-1214|Excess bills at PAYG/);
  // Without the slow lane (an older config), the specs grid states PAYG overflow instead.
  assert.match(renderUnlimitedSpecsGridHtml({ slowLane: false }), /Excess bills at PAYG/);
  assert.equal(/deposit plan/i.test(unlimitedHtml), false);
  assert.equal(/[—–]/.test(unlimitedHtml), false);
  assert.equal(/\bWholesale\b/i.test(unlimitedHtml), false);
});

test('Console Plans & Billing, Affiliates, Limits, Keys, and /plans/ uphold UX/leak/copy invariants', () => {
  const bal = read('console/views/balance.js');
  assert.match(bal, /export const title = 'Pricing & Billing';/);
  assert.match(bal, /removeEventListener\('click', onSignedOutClick\)/);
  assert.match(bal, /removeEventListener\('click', onRootClick\)/);
  assert.match(bal, /data-pass-confirm-pay-actions/);
  assert.match(bal, /data-pass-pay-rail/);
  assert.match(bal, /data-pass-scroll-add-funds/);
  assert.match(bal, /data-retry-balance/);
  assert.match(bal, /stripeSuccessPending \|\| stripeSuccessTimedOut/);
  assert.match(bal, /refreshAll\(\)\.finally/);
  assert.match(bal, /clearStripePollTimers\(/);
  assert.match(bal, /data-stripe-soon-pill hidden/);
  assert.match(bal, /data-rail-tab="tron_trc20">[\s\S]{0,160}<strong>USDT \(Tron\)</);
  assert.match(bal, /resolveConfirmBarMode\(/);
  assert.match(bal, /published PAYG rates/);
  assert.equal(bal.includes('Uncommitted qualifying deposit'), false);

  const aff = read('console/views/affiliates.js');
  assert.match(aff, /removeEventListener\('click', onSignedOutClick\)/);
  assert.match(aff, /querySelectorAll\('\[data-withdraw-usdc\]'\)/);

  const limits = read('console/views/limits.js');
  assert.match(limits, /Card, Base USDC, or Tron USDT/);
  assert.match(limits, /Pricing &amp; Billing/);

  const keys = read('console/views/keys.js');
  assert.equal(keys.includes('Signed in badge above'), false);

  const plans = read('plans/index.html');
  assert.equal(plans.includes('80+'), false);

  const css = read('console/console.css');
  assert.match(css, /\.deposit-rail-tab[\s\S]*white-space:\s*nowrap;/);

  for (const [label, src] of [
    ['console/views/balance.js', bal],
    ['console/views/balance-helpers.mjs', read('console/views/balance-helpers.mjs')],
    ['console/views/affiliates.js', aff],
    ['console/views/limits.js', limits],
    ['console/views/keys.js', keys],
  ]) {
    const cleaned = src.replace(/>—</g, '><').replace(/'—'/g, "''");
    assert.equal(/[—–]/.test(cleaned), false, `${label} must not contain prose em/en dashes`);
    assert.equal(/Wholesale Pass/i.test(src), false, `${label} must not contain Wholesale Pass`);
  }
});
