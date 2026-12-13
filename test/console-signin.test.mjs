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

test('the callback explains each sign-in error the API can send back', async () => {
  const { callbackError, callbackErrorCodes } = await import(
    `data:text/javascript,${encodeURIComponent(await readFile(new URL('../console/auth/callback-errors.mjs', import.meta.url), 'utf8'))}`
  );
  for (const code of ['signup_rate_limited', 'capacity_signup_closed', 'oauth_exchange_failed', 'oauth_scope_forbidden', 'account_create_failed', 'no_key']) {
    assert.ok(callbackErrorCodes.includes(code), code);
  }
  assert.match(callbackError('signup_rate_limited').message, /VPN/);
  assert.match(callbackError('signup_rate_limited').message, /Private Relay/);
  assert.match(callbackError('signup_rate_limited').message, /Paste an API key/);
  assert.match(callbackError('capacity_signup_closed').message, /Existing API keys still work/);
  for (const code of callbackErrorCodes) {
    const { title, message } = callbackError(code);
    assert.ok(title && message, code);
    assert.doesNotMatch(title + message, /—/, `${code} uses an em dash`);
  }
  // Unknown or hostile codes never reach the page as text.
  assert.equal(callbackError('<img src=x>').message, 'Sign-in did not finish. No key was created.');
  assert.equal(callbackError('__proto__').title, 'Sign-in failed');
  const page = await readFile(new URL('../console/auth/callback.html', import.meta.url), 'utf8');
  assert.match(page, /import \{ callbackError \} from '\.\/callback-errors\.mjs'/);
  assert.doesNotMatch(page, /innerHTML[^;]*\$\{(message|title)/);
});
