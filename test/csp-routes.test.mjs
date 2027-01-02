import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const { headers } = JSON.parse(readFileSync(resolve(process.cwd(), 'vercel.json'), 'utf8'));
const CALLBACK = '/console/auth/callback.html';

const cspOf = (rule) => rule.headers.filter((h) => h.key.toLowerCase() === 'content-security-policy').map((h) => h.value);

// A CSP source must be one exact path or a whole subtree ('/x/:path*' or '/x/(.*)').
// Any other pattern fails, because this test could not tell what it overlaps.
function scope(source) {
  const subtree = source.match(/^([^:(){}*+?\\]*)\/(?::\w+\*|\(\.\*\))$/);
  if (subtree) return { path: subtree[1], subtree: true };
  assert.doesNotMatch(source, /[:(){}*+?\\]/, `${source}: a CSP rule must be an exact path or end in /:path* or /(.*)`);
  return { path: source, subtree: false };
}

function covers(a, b) {
  return a.path === b.path || (a.subtree && b.path.startsWith(`${a.path}/`));
}

// Vercel does not document which rule wins when two rules set the same header.
function assertNoCspConflict(rules) {
  const csp = rules.flatMap((rule) => cspOf(rule).map((value) => ({ source: rule.source, value, ...scope(rule.source) })));
  for (const [i, a] of csp.entries()) {
    for (const b of csp.slice(i + 1)) {
      if (covers(a, b) || covers(b, a)) {
        assert.equal(a.value, b.value, `${a.source} and ${b.source} can match one path with different CSPs`);
      }
    }
  }
}

test('no path can match two rules with different CSP values', () => {
  assertNoCspConflict(headers);
  for (const source of ['/console/auth/callback\\.html', '/console/auth{/callback.html}?', '/console/aut{h}?/(.*)']) {
    assert.throws(() => scope(source), /must be an exact path/);
  }
  for (const source of ['/(.*)', '/:path*', '/console/(.*)', '/console/:path*', CALLBACK]) {
    const added = { source, headers: [{ key: 'content-security-policy', value: "default-src 'self'" }] };
    assert.throws(() => assertNoCspConflict([...headers, added]), /with different CSPs/, `${source} must be reported`);
  }
});

test('the sign-in callback has a strict CSP and its markup loads nothing inline or external', () => {
  const rules = headers.filter((rule) => rule.source === CALLBACK);
  assert.equal(rules.length, 1);
  assert.deepEqual(cspOf(rules[0]), [
    "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; img-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  ]);

  // Vite moves inline module scripts into /assets/. Every other inline script or style would be blocked.
  const page = readFileSync(resolve(process.cwd(), 'console/auth/callback.html'), 'utf8');
  for (const [tag] of page.matchAll(/<script\b[^>]*>/gi)) {
    assert.match(tag, /type="module"|src="\/(?!\/)/, `${tag} would be blocked`);
  }
  assert.doesNotMatch(page, /<style\b|\sstyle=|\son[a-z]+=/i);
  assert.doesNotMatch(page, /<(?:script|link|img|iframe)\b[^>]*\s(?:src|href)=["'](?:https?:)?\/\//i);
});

test('the callback exchanges its handoff on the same origin, as connect-src requires', () => {
  const api = readFileSync(resolve(process.cwd(), 'console/api.js'), 'utf8');
  assert.match(api, /^const BASE = '\/(?!\/)[^']*';/m);
  assert.match(api, /function exchangeHandoff\(handoff\) \{[^}]*?fetch\(`\$\{BASE\}\/auth\/handoff\/exchange`/);
});
