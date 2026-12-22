import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const vercel = JSON.parse(readFileSync(resolve(process.cwd(), 'vercel.json'), 'utf8'));

// '/(.*)' matches every path on Vercel, including '/' and directory URLs such as '/plans/'.
// '/:path*' does not: in production it missed '/plans/', '/blog/' and '/console/' (see #412).
const CATCH_ALL_SOURCE = '/(.*)';
const catchAll = vercel.headers.find((rule) => rule.source === CATCH_ALL_SOURCE);

test('every path gets nosniff and cannot be framed by other sites', () => {
  assert.ok(catchAll, `expected a site-wide ${CATCH_ALL_SOURCE} header rule`);
  assert.deepEqual(Object.keys(catchAll).sort(), ['headers', 'source'], 'the site-wide rule must not be narrowed by has/missing');
  assert.deepEqual(catchAll.headers, [
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    { key: 'X-Frame-Options', value: 'DENY' },
  ]);
  assert.equal(vercel.headers.some((rule) => rule.source === '/:path*'), false, "use '/(.*)', not '/:path*', for site-wide headers");
});

test('the site-wide rule sets only headers whose value never differs per path', () => {
  // Vercel does not document which matching rule wins for a duplicate key, so the catch-all
  // must not set a header that a stricter route rule sets to a different value.
  assert.ok(catchAll, `expected a site-wide ${CATCH_ALL_SOURCE} header rule`);
  for (const { key, value } of catchAll.headers) {
    for (const rule of vercel.headers) {
      for (const other of rule.headers.filter((h) => h.key.toLowerCase() === key.toLowerCase())) {
        assert.equal(other.value, value, `${rule.source} sets ${key} to a different value`);
      }
    }
  }
});

test('/j, /verify and /trust keep Referrer-Policy: no-referrer', () => {
  for (const source of ['/j', '/j/', '/j/:path*', '/verify', '/verify/', '/trust', '/trust/']) {
    const rule = vercel.headers.find((r) => r.source === source);
    assert.ok(rule, `missing header rule for ${source}`);
    const policy = rule.headers.find((h) => h.key.toLowerCase() === 'referrer-policy');
    assert.equal(policy?.value, 'no-referrer', `${source} Referrer-Policy`);
  }
});
