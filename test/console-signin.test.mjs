import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const store = new Map();
globalThis.sessionStorage = {
  getItem: (k) => store.get(k) ?? null,
  setItem: (k, v) => store.set(k, v),
  removeItem: (k) => store.delete(k),
};
let startedAt;
globalThis.location = {
  origin: 'https://malibu.tech',
  search: '?view=balance',
  assign: (url) => { startedAt = new URL(url); },
};
const { startGitHubSignIn, takeSignInState } = await import(
  `data:text/javascript,${encodeURIComponent(await readFile(new URL('../console/auth.js', import.meta.url), 'utf8'))}`
);

function start() {
  startGitHubSignIn();
  return new URL(startedAt.searchParams.get('return_to')).searchParams.get('signin');
}

test('only the sign-in this tab started is accepted, once', () => {
  assert.equal(takeSignInState(null), false);
  assert.equal(takeSignInState(''), false);
  const state = start();
  assert.equal(takeSignInState(state), true);
  assert.equal(takeSignInState(state), false);
  start();
  assert.equal(takeSignInState('another'), false);
});

test('the callback checks the sign-in before it creates a key', async () => {
  const page = await readFile(new URL('../console/auth/callback.html', import.meta.url), 'utf8');
  assert.ok(page.indexOf('!takeSignInState(') > 0);
  assert.ok(page.indexOf('!takeSignInState(') < page.indexOf('await exchangeHandoff('));
});

test('GitHub sign-in starts only from the dialog that shows the disclosure', async () => {
  const page = await readFile(new URL('../console/index.html', import.meta.url), 'utf8');
  const keys = await readFile(new URL('../console/views/keys.js', import.meta.url), 'utf8');
  assert.equal(page.match(/startGitHubSignIn\(\)/g).length, 1);
  assert.doesNotMatch(keys, /startGitHubSignIn/);
  assert.match(page, /data-signin-actions>\s*<p class="disclosure">/);
});
