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

test('/console/balance/?topup=<amount> is read by the balance view', async () => {
  const balance = await read('console/views/balance.js');
  assert.match(balance, /parseTopupParam\(window\.location\.search\)/);
  const html = await read('console/balance/index.html');
  assert.match(html, /new URLSearchParams\(/, 'the balance redirect keeps the query');
});
