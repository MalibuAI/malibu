import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

// 2-Surface Product Boundary: Malibu.app deep-links into these Console routes
// instead of rebuilding buyer screens. Keep this list in step with the app's
// MalibuConsoleLink.
const APP_TABS = ['balance', 'keys', 'activity', 'models'];

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

for (const tab of APP_TABS) {
  test(`/console/${tab} forwards to the ${tab} view and keeps the query`, async () => {
    const html = await read(`console/${tab}/index.html`);
    assert.match(html, new RegExp(`url=/console/\\?view=${tab}"`));
    assert.match(html, new RegExp(`params\\.set\\('view', '${tab}'\\)`));
    assert.match(html, /location\.replace\('\/console\/\?' \+ params\.toString\(\)\)/);
  });
}

test('every app deep-link tab is a registered Console view', async () => {
  const workspace = await read('console/workspace.js');
  const views = workspace.match(/const VIEWS = \{([\s\S]*?)\};/)[1];
  for (const tab of APP_TABS) {
    assert.match(views, new RegExp(`^\\s*${tab},`, 'm'), `${tab} missing from VIEWS`);
  }
});

test('every app deep-link tab is a Vite build input', async () => {
  const config = await read('vite.config.js');
  for (const tab of APP_TABS) {
    assert.ok(config.includes(`'console/${tab}/index.html'`), `console/${tab} not built`);
  }
});

test('/console/?model=<id> opens chat with that model', async () => {
  const workspace = await read('console/workspace.js');
  assert.match(workspace, /\|\| params\.has\('model'\)/);
});

test('/console/balance/?topup=<amount> and ?plan=<tier> are read and preserved across auth', async () => {
  const balance = await read('console/views/balance.js');
  assert.match(balance, /parseTopupParam\(window\.location\.search\)/);
  // The link's amount is in USDC: never move it to cards, which have limits.
  assert.match(balance, /stripeMeta\.enabled && !urlTopup && !currentKeyLocked\) \{\s*selectDepositRail\(DEPOSIT_RAIL_STRIPE, \{ open: false \}\);/);
  assert.match(balance, /parsePlanParam\(window\.location\.search\)/);
  assert.match(balance, /resolvePlanDepositPrefill/);
  assert.match(balance, /const fromStorage = takePendingPlan\(\);/);
  const workspace = await read('console/workspace.js');
  assert.match(workspace, /else if \(params\.has\('plan'\)\) open\('balance'\)/);
  const html = await read('console/balance/index.html');
  assert.match(html, /new URLSearchParams\(/, 'the balance redirect keeps the query');

  const consoleHtml = await read('console/index.html');
  assert.match(consoleHtml, /takeReturnParams/);
  assert.match(consoleHtml, /savePendingPlan/);
  assert.match(consoleHtml, /function escapeHtml\(/);
  assert.match(consoleHtml, /Number\(summary\.flagship\.totalSlots\) > 0/);
  assert.match(consoleHtml, /Number\(summary\.selected\.totalSlots\) > 0/);

  const { renderSignedOutHtml } = await import('../console/views/balance-helpers.mjs');
  const starterSignedOut = renderSignedOutHtml('starter');
  assert.match(starterSignedOut, /Sign in to activate Starter Plan \(\$9\)/);
  assert.match(starterSignedOut, /fund \$9 and activate Starter Plan/);
  const unlimitedSignedOut = renderSignedOutHtml('unlimited');
  assert.match(unlimitedSignedOut, /Sign in to activate Unlimited Plan \(\$29 \/ 30d\)/);
  assert.doesNotMatch(unlimitedSignedOut, /\/pilot\/|no longer offered/);
  const xssSignedOut = renderSignedOutHtml('custom', [{ id: 'custom', name: '<script>x</script>', priceUsd: 9 }]);
  assert.equal(xssSignedOut.includes('<script>x</script>'), false);
  assert.ok(xssSignedOut.includes('&lt;script&gt;x&lt;/script&gt;'));
  const defaultSignedOut = renderSignedOutHtml('');
  assert.match(defaultSignedOut, /Sign in to add funds \(Card, Base USDC, Tron USDT\) or manage plans/);

  const memStore = new Map();
  const prevStorage = globalThis.sessionStorage;
  const prevLocation = globalThis.location;
  globalThis.sessionStorage = {
    getItem: (k) => memStore.get(k) ?? null,
    setItem: (k, v) => memStore.set(k, v),
    removeItem: (k) => memStore.delete(k),
  };
  let redirectTarget = null;
  globalThis.location = {
    origin: 'https://malibu.tech',
    search: '?view=balance&plan=starter&topup=19',
    assign: (url) => { redirectTarget = new URL(url); },
  };
  try {
    const authMod = await import(
      `data:text/javascript,${encodeURIComponent(await read('console/auth.js'))}`
    );
    const {
      clearPendingPlan,
      extractPreservedReturnQuery,
      peekPendingPlan,
      savePendingPlan,
      startGitHubSignIn,
      takePendingPlan,
      takeReturnParams,
    } = authMod;
    assert.equal(extractPreservedReturnQuery('?plan=STARTER&topup=9&auth=retry&code=abc'), 'plan=starter&topup=9');
    startGitHubSignIn();
    assert.ok(redirectTarget);
    assert.deepEqual(takeReturnParams(), {
      view: 'balance',
      query: 'view=balance&plan=starter&topup=19',
      plan: 'starter',
    });
    assert.equal(takePendingPlan(), 'starter');
    startGitHubSignIn({ search: '?plan=pass&go=checkout&view=balance&next=evil' });
    assert.deepEqual(takeReturnParams(), { view: 'balance', query: 'view=balance&plan=pass&go=checkout', plan: 'pass' });
    assert.equal(takePendingPlan(), 'pass');
    assert.equal(takePendingPlan(), '');

    // Blocked storage (throws on property read) must never crash save/take/peek/clear
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      get() { throw new Error('storage blocked'); },
    });
    assert.equal(savePendingPlan('starter'), 'starter');
    assert.equal(peekPendingPlan(), '');
    assert.equal(takePendingPlan(), '');
    assert.doesNotThrow(() => clearPendingPlan());
  } finally {
    Object.defineProperty(globalThis, 'sessionStorage', {
      configurable: true,
      writable: true,
      value: prevStorage,
    });
    globalThis.location = prevLocation;
  }
});
