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
const {
  startGitHubSignIn,
  startGoogleSignIn,
  takeSignInState,
  peekSignInProvider,
  takeSignInProvider,
} = await import(
  `data:text/javascript,${encodeURIComponent(await readFile(new URL('../console/auth.js', import.meta.url), 'utf8'))}`
);

function start(provider = 'github') {
  if (provider === 'google') startGoogleSignIn();
  else startGitHubSignIn();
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

test('GitHub and Google sign-in render in the clean Sign in modal without promo disclosure copy', async () => {
  const page = await readFile(new URL('../console/index.html', import.meta.url), 'utf8');
  const keys = await readFile(new URL('../console/views/keys.js', import.meta.url), 'utf8');
  assert.equal(page.match(/startGitHubSignIn\(\)/g).length, 1);
  assert.equal(page.match(/startGoogleSignIn\(\)/g).length, 1);
  assert.doesNotMatch(keys, /startGitHubSignIn|startGoogleSignIn/);
  assert.doesNotMatch(page, /Unlock full quota|class="disclosure"/);
  assert.match(page, /<h2 id="modal-title">Sign in<\/h2>/);
  assert.match(page, /data-signin-actions>[\s\S]*<p class="signin-footnote">[\s\S]*Community routes are operator-readable \(non-TEE\)\./);
  assert.match(page, /<button class="btn google" type="button" data-google-signin hidden>/);
  assert.match(page, /\.modal \.btn\[hidden\] \{ display: none; \}/);
  assert.match(page, /googleOAuthEnabled = Boolean\(s\?\.auth\?\.google\)/);
  assert.match(page, /googleSignInBtn\.hidden = !googleOAuthEnabled/);
});

test('Google sign-in tracks provider state and targets /auth/google/start', () => {
  const state = start('google');
  assert.equal(startedAt.pathname, '/auth/google/start');
  assert.equal(peekSignInProvider(), 'google');
  assert.equal(takeSignInProvider(), 'google');
  assert.equal(peekSignInProvider(), 'github');
  assert.equal(takeSignInState(state), true);

  start('github');
  assert.equal(startedAt.pathname, '/auth/github/start');
  assert.equal(takeSignInProvider(), 'github');
});

test('Google callback errors explain Google-specific failures cleanly', async () => {
  const { callbackError, callbackErrorCodes } = await import(
    `data:text/javascript,${encodeURIComponent(await readFile(new URL('../console/auth/callback-errors.mjs', import.meta.url), 'utf8'))}`
  );
  for (const code of ['no_key', 'oauth_exchange_failed', 'oauth_scope_forbidden']) {
    const { title, message } = callbackError(code, 'google');
    assert.match(title + ' ' + message, /Google/);
    assert.doesNotMatch(title + ' ' + message, /GitHub|—/);
  }
  for (const code of callbackErrorCodes) {
    const { title, message } = callbackError(code, 'google');
    assert.ok(title && message, code);
    assert.doesNotMatch(title + message, /—/, `google ${code} uses an em dash`);
  }
  const callbackPage = await readFile(new URL('../console/auth/callback.html', import.meta.url), 'utf8');
  assert.match(callbackPage, /peekSignInProvider/);
  assert.match(callbackPage, /callbackError\(error, signInProvider\)/);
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
