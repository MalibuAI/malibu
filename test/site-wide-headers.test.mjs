import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const vercel = JSON.parse(readFileSync(resolve(process.cwd(), 'vercel.json'), 'utf8'));

test('every path gets X-Content-Type-Options: nosniff', () => {
  const catchAll = vercel.headers.find((rule) => rule.source === '/:path*');
  assert.ok(catchAll, 'expected a site-wide /:path* header rule');
  assert.deepEqual(catchAll.headers, [{ key: 'X-Content-Type-Options', value: 'nosniff' }]);
});

test('the site-wide rule sets only headers whose value never differs per path', () => {
  // Vercel does not document which matching rule wins for a duplicate key, so the catch-all
  // must not set a header that a stricter route rule sets to a different value.
  const catchAll = vercel.headers.find((rule) => rule.source === '/:path*');
  for (const { key, value } of catchAll.headers) {
    for (const rule of vercel.headers) {
      const other = rule.headers.find((h) => h.key.toLowerCase() === key.toLowerCase());
      if (other) assert.equal(other.value, value, `${rule.source} sets ${key} to a different value`);
    }
  }
});

test('/j, /verify and /trust keep Referrer-Policy: no-referrer', () => {
  for (const source of ['/j', '/j/', '/j/:path*', '/verify', '/verify/', '/trust', '/trust/']) {
    const rule = vercel.headers.find((r) => r.source === source);
    assert.ok(rule, `missing header rule for ${source}`);
    assert.equal(rule.headers.find((h) => h.key === 'Referrer-Policy')?.value, 'no-referrer', `${source} Referrer-Policy`);
  }
});
