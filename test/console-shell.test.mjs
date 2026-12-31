import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';

import { createSharedFetch, sessionCacheKey } from '../console/shared-fetch.mjs';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('shared fetch makes one request for overlapping callers and gives each a copy', async () => {
  let t = 0;
  const shared = createSharedFetch({ ttlMs: 1000, now: () => t });
  let calls = 0;
  const load = async () => { calls += 1; return { rows: { a: 1 } }; };
  const [a, b] = await Promise.all([shared('rate-card', load), shared('rate-card', load)]);
  assert.equal(calls, 1);
  assert.deepEqual(a, b);
  a.rows.a = 99;
  assert.equal((await shared('rate-card', load)).rows.a, 1);
  assert.equal(calls, 1);
  t = 1001;
  await shared('rate-card', load);
  assert.equal(calls, 2);
  // Different keys (another session) never share.
  await shared('models demo', load);
  assert.equal(calls, 3);
});

test('shared fetch never keeps a failed load', async () => {
  const shared = createSharedFetch();
  let calls = 0;
  const load = async () => { calls += 1; if (calls === 1) throw new Error('boom'); return 'ok'; };
  await assert.rejects(shared('k', load), /boom/);
  assert.equal(await shared('k', load), 'ok');
  assert.equal(calls, 2);
});

test('the console API uses the shared rate card and model list', async () => {
  const api = await read('console/api.js');
  assert.match(api, /sharedFetch\('rate-card'/);
  assert.match(api, /sharedFetch\(`models \$\{sessionCacheKey\(/);
});

test('the model list cache key never holds the session credential', () => {
  const key = 'Bearer ml_live_0123456789abcdef';
  const cacheKey = sessionCacheKey(key);
  assert.ok(!cacheKey.includes('0123456789abcdef'));
  assert.equal(cacheKey, sessionCacheKey(key));
  assert.notEqual(cacheKey, sessionCacheKey('Bearer ml_live_0123456789abcdeg'));
  assert.equal(sessionCacheKey(''), 'anonymous');
});

test('a new demo session repaints the header and sidebar label', async () => {
  const api = await read('console/api.js');
  assert.match(api, /export const SESSION_CHANGED_EVENT = 'malibu:session-changed'/);
  assert.match(api, /announceSessionChange\(\);\n\s+return ok;/);
  const shell = await read('console/index.html');
  assert.match(shell, /window\.addEventListener\(SESSION_CHANGED_EVENT, \(\) => refreshAuthBadge\(\)\)/);
});

test('closing the sign-in dialog returns focus to the control that opened it', async () => {
  const shell = await read('console/index.html');
  assert.match(shell, /modalReturnFocusEl = active && active !== document\.body \? active : null;/);
  assert.match(shell, /function closeSettings\(\) \{\n\s+if \(!modalEl\.classList\.contains\('open'\)\) return;/);
  assert.match(shell, /if \(target\?\.isConnected && typeof target\.focus === 'function'\) target\.focus\(\);/);
});

test('the legacy Mac pool node chip is removed from Console headers', async () => {
  const html = await read('console/index.html');
  assert.equal(html.includes('ws-head-status'), false);
  assert.equal(html.includes('data-live-nodes'), false);
  assert.equal(html.includes('data-pool-dot'), false);
  const css = await read('console/console.css');
  assert.equal(css.includes('.ws-head-status'), false);
  const ws = await read('console/workspace.js');
  assert.match(ws, /panelEl\.dataset\.workspaceView = viewId;/);
  assert.match(ws, /delete panelEl\.dataset\.workspaceView;/);
});

test('Earn is gone from the Console and its old address redirects', async () => {
  for (const path of ['console/earn/index.html', 'console/views/earn.js', 'console/views/earn-helpers.mjs', 'console/seller-bind.mjs', 'console/seller-session.mjs']) {
    await assert.rejects(access(new URL(`../${path}`, import.meta.url)), undefined, path);
  }
  for (const path of ['console/workspace.js', 'console/api.js', 'console/auth/callback.html', 'console/views/balance.js', 'vite.config.js']) {
    assert.doesNotMatch(await read(path), /views\/earn|console\/earn|seller-bind|seller-session|v1\/seller|VITE_SELLER/, path);
  }
  const { redirects } = JSON.parse(await read('vercel.json'));
  for (const source of ['/console/earn', '/console/earn/', '/console/earn/index.html']) {
    const rule = redirects.find((r) => r.source === source);
    assert.equal(rule?.destination, '/console/', source);
    assert.equal(rule.permanent, false, source);
  }
  assert.doesNotMatch(await read('terms/index.html'), /Malibu Earn|legacy Earn|console\/earn|selling-api-keys/);
  for (const path of ['unlimited/index.html', 'console/views/unlimited-subscription.mjs', 'src/es/text.json', 'src/id/text.json', 'src/pt/text.json', 'src/tr/text.json', 'src/vi/text.json', 'src/zh/text.json']) {
    assert.doesNotMatch(await read(path), /Malibu Earn/, path);
  }
});

test('signing out clears leftover seller and survey data only', async () => {
  const makeStore = (init) => Object.assign(Object.create({
    getItem(k) { return Object.hasOwn(this, k) ? this[k] : null; },
    setItem(k, v) { this[k] = String(v); },
    removeItem(k) { delete this[k]; },
  }), init);
  const session = makeStore({
    'malibu.earn.seller_session': 'x', 'malibu.earn.seller_bind': 'x', 'malibu.survey.a': 'x', 'malibu.demo.token': 'keep',
  });
  // api.js cannot be imported in Node, so run its real saveKey source.
  const api = await read('console/api.js');
  const start = api.indexOf('export function saveKey(key) {');
  const source = api.slice(start, api.indexOf('\n}\n', start) + 2).replace('export ', '');
  const saveKey = new Function('sessionStorage', 'localStorage', 'KEY_STORAGE', `${source}; return saveKey;`)(
    session, makeStore({ 'malibu.mp.key': 'k' }), 'malibu.mp.key',
  );
  assert.equal(saveKey(''), true);
  assert.deepEqual(Object.keys(session), ['malibu.demo.token']);
});
