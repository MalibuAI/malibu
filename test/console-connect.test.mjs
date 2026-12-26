import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import {
  normalizeUserCode, formatCodeInput, codeFromSearch, formatCountdown,
  formatRequestedAgo, deviceErrorView,
} from '../console/views/connect-helpers.mjs';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('normalizeUserCode matches the gateway alphabet and shape', () => {
  assert.equal(normalizeUserCode('bcdf-ghjk'), 'BCDF-GHJK');
  assert.equal(normalizeUserCode(' BCDF GHJK '), 'BCDF-GHJK');
  assert.equal(normalizeUserCode('BCDFGHJK'), 'BCDF-GHJK');
  assert.equal(normalizeUserCode('BCDF-GHJA'), '', 'vowels are not in the alphabet');
  assert.equal(normalizeUserCode('BCDF-GHJ0'), '');
  assert.equal(normalizeUserCode('BCDF-GHJ'), '');
  assert.equal(normalizeUserCode('BCDF-GHJKL'), '');
  assert.equal(normalizeUserCode(null), '');
});

test('formatCodeInput tidies typing and pasting', () => {
  assert.equal(formatCodeInput('bcd'), 'BCD');
  assert.equal(formatCodeInput('bcdfg'), 'BCDF-G');
  assert.equal(formatCodeInput('BCDF-GHJK-extra'), 'BCDF-GHJK');
  assert.equal(formatCodeInput('b c d f g h j k'), 'BCDF-GHJK');
});

test('codeFromSearch reads the verification_uri_complete link', () => {
  assert.equal(codeFromSearch('?view=connect&code=BCDF-GHJK'), 'BCDF-GHJK');
  assert.equal(codeFromSearch('?code=bcdf%2Dghjk'), 'BCDF-GHJK');
  assert.equal(codeFromSearch('?code=<script>'), 'SCRP-T', 'only alphabet letters survive');
  assert.equal(codeFromSearch(''), '');
});

test('countdown and age text', () => {
  assert.equal(formatCountdown(600), '10:00');
  assert.equal(formatCountdown(65), '1:05');
  assert.equal(formatCountdown(-3), '0:00');
  const now = Date.parse('2026-12-18T12:00:00Z');
  assert.equal(formatRequestedAgo('2026-12-18T11:59:50Z', now), 'just now');
  assert.equal(formatRequestedAgo('2026-12-18T11:58:00Z', now), '2 minutes ago');
  assert.equal(formatRequestedAgo('2026-12-18T11:59:00Z', now), '1 minute ago');
  assert.equal(formatRequestedAgo('nope', now), '');
});

test('gateway errors map to what the buyer should do', () => {
  assert.equal(deviceErrorView({ status: 404, code: 'device_code_not_found' }).kind, 'code');
  const locked = deviceErrorView({ status: 429, code: 'device_code_attempts_exceeded', retryAfter: 1800 });
  assert.equal(locked.kind, 'wait');
  assert.match(locked.body, /30 minutes/);
  // Cross-origin scripts cannot read Retry-After; never invent a short wait.
  assert.match(deviceErrorView({ status: 429, code: 'device_code_attempts_exceeded' }).body, /up to an hour/);
  assert.equal(deviceErrorView({ status: 403, code: 'seller_key_not_for_inference' }).kind, 'keys');
  assert.equal(deviceErrorView({ status: 403, code: 'device_approve_restricted_key' }).kind, 'keys');
  assert.equal(deviceErrorView({ status: 409, code: 'too_many_api_keys' }).kind, 'keys');
  assert.equal(deviceErrorView({ status: 503, code: 'key_budgets_unavailable' }).kind, 'retry');
  assert.equal(deviceErrorView({ status: 401 }).kind, 'signin');
  assert.equal(deviceErrorView({ status: 404, code: 'not_found' }).kind, 'unavailable', 'feature off');
  assert.equal(deviceErrorView({ status: 500 }).kind, 'retry');
});

test('sign-in keeps a device code from the link, and only that', async () => {
  // auth.js is loaded the way console-deep-links.test.mjs loads it.
  const { extractPreservedReturnQuery } = await import(
    `data:text/javascript,${encodeURIComponent(await read('console/auth.js'))}`
  );
  const q = new URLSearchParams(extractPreservedReturnQuery('?view=connect&code=bcdf-ghjk&other=1'));
  assert.equal(q.get('view'), 'connect');
  assert.equal(q.get('code'), 'BCDF-GHJK');
  assert.equal(q.get('other'), null);
  // An OAuth authorization code is never carried, on any view.
  assert.equal(new URLSearchParams(extractPreservedReturnQuery('?view=connect&code=4f1c9a0b2d3e')).get('code'), null);
  assert.equal(new URLSearchParams(extractPreservedReturnQuery('?view=keys&code=BCDF-GHJK')).get('code'), null);
});

// /console/connect is a contract too: the gateway's device_auth.verification_uri
// (default https://malibu.tech/console/connect) links buyers here.
test('/console/connect is built, routed, and calls the gateway directly', async () => {
  const html = await read('console/connect/index.html');
  assert.match(html, /url=\/console\/\?view=connect"/);
  assert.match(html, /params\.set\('view', 'connect'\)/);
  const workspace = await read('console/workspace.js');
  assert.match(workspace.match(/const VIEWS = \{([\s\S]*?)\};/)[1], /^\s*connect,/m);
  assert.ok((await read('vite.config.js')).includes(`'console/connect/index.html'`));
  // Never through the /api/mp proxy: the gateway counts wrong codes per
  // client address, and the proxy would make every buyer share one.
  const api = await read('console/api.js');
  assert.match(api, /DEVICE_AUTH_ORIGIN = 'https:\/\/api\.malibu\.tech'/);
  assert.match(api, /\$\{DEVICE_AUTH_ORIGIN\}\/v1\/auth\/device\/\$\{path\}/);
  // The view never looks a code up on load; the buyer presses Continue.
  const view = await read('console/views/connect.js');
  assert.doesNotMatch(view.match(/render\(\);\n  return \(\) =>/)?.[0] ?? '', /lookup\(/);
  assert.match(view, /addEventListener\('submit', onSubmit\)/);
  assert.match(view, /decision === 'approve' && state\.request\?\.client_name === 'malibu-iphone' && isIOS && alive[\s\S]*?malibu-signin:\/\/done/);
  assert.match(view, /if \(returnTimer\) clearTimeout\(returnTimer\)/);
});
