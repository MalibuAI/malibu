// Content-Security-Policy for the HTML pages that had none: /, /plans/,
// /console/ and /console/balance/ (vercel.json). The inline-script hashes are
// recomputed from the source HTML here, so editing an inline script without
// updating its hash fails this test instead of breaking the live page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const vercel = JSON.parse(readFileSync(join(process.cwd(), 'vercel.json'), 'utf8'));

const PAGES = [
  { sources: ['/'], file: 'index.html', connect: ["'self'", 'https://api.malibu.tech'] },
  { sources: ['/plans', '/plans/'], file: 'plans/index.html', connect: ["'self'", 'https://api.malibu.tech'] },
  // Console agent mode's web_fetch tool fetches public https URLs from the
  // page (console/tools.js), so the Console allows https: connections.
  { sources: ['/console', '/console/'], file: 'console/index.html', connect: ["'self'", 'https:'] },
  { sources: ['/console/balance', '/console/balance/'], file: 'console/balance/index.html', connect: ["'self'", 'https://api.malibu.tech'] },
];

function cspFor(source) {
  const entry = vercel.headers.find((h) => h.source === source);
  assert.ok(entry, `vercel.json has a headers entry for ${source}`);
  const header = entry.headers.find((h) => h.key === 'Content-Security-Policy');
  assert.ok(header, `${source} sets Content-Security-Policy`);
  return header.value;
}

function parseCsp(value) {
  const out = new Map();
  for (const part of value.split(';')) {
    const [name, ...tokens] = part.trim().split(/\s+/);
    if (!name) continue;
    assert.ok(!out.has(name), `directive ${name} appears once`);
    out.set(name, tokens);
  }
  return out;
}

const sha256 = (text) => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;

// Inline scripts the browser executes: classic <script> without src. Module
// scripts are bundled by Vite, and JSON-LD data blocks are not executed.
function inlineScriptHashes(html) {
  const hashes = [];
  for (const m of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
    const attrs = m[1];
    if (/\ssrc=/.test(attrs) || /type="(application\/ld\+json|module)"/.test(attrs)) continue;
    hashes.push(sha256(m[2]));
  }
  return hashes;
}

function inlineHandlerHashes(html) {
  return [...new Set([...html.matchAll(/\son[a-z]+="([^"]*)"/g)].map((m) => sha256(m[1])))];
}

for (const page of PAGES) {
  test(`${page.file}: CSP on ${page.sources.join(' and ')}`, () => {
    const values = page.sources.map(cspFor);
    for (const v of values) assert.equal(v, values[0], 'slash and no-slash routes share one policy');
    const csp = parseCsp(values[0]);

    assert.deepEqual(csp.get('default-src'), ["'none'"]);
    assert.deepEqual(csp.get('object-src'), ["'none'"]);
    assert.deepEqual(csp.get('base-uri'), ["'none'"]);
    assert.deepEqual(csp.get('frame-ancestors'), ["'none'"]);
    assert.deepEqual(csp.get('frame-src'), ["'none'"]);
    assert.deepEqual(csp.get('form-action'), ["'self'"]);
    assert.deepEqual(csp.get('font-src'), ['https://fonts.gstatic.com']);
    assert.deepEqual(csp.get('style-src'), ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com']);
    assert.deepEqual(csp.get('img-src'), ["'self'", 'data:', 'blob:']);
    assert.deepEqual(csp.get('connect-src'), page.connect);

    const script = csp.get('script-src');
    assert.equal(script[0], "'self'");
    assert.ok(!script.includes("'unsafe-inline'"), 'no unsafe-inline scripts');
    assert.ok(!script.includes("'unsafe-eval'"), 'no unsafe-eval');
    assert.ok(!script.some((t) => /^https?:|^\*$/.test(t)), 'no third-party script hosts');

    const html = readFileSync(join(process.cwd(), page.file), 'utf8');
    const handlerHashes = inlineHandlerHashes(html);
    const expected = [...inlineScriptHashes(html), ...handlerHashes].sort();
    const listed = script.filter((t) => t.startsWith("'sha256-")).sort();
    assert.deepEqual(listed, expected, 'script-src hashes match the inline scripts exactly (none missing, none stale)');
    assert.equal(script.includes("'unsafe-hashes'"), handlerHashes.length > 0, "'unsafe-hashes' only where inline handlers exist");

    // Every third-party stylesheet or script origin the page links is allowed.
    for (const m of html.matchAll(/<link[^>]*rel="stylesheet"[^>]*href="(https:\/\/[^/"]+)/g)) {
      assert.ok(csp.get('style-src').includes(m[1]), `${m[1]} allowed in style-src`);
    }
    for (const m of html.matchAll(/<script[^>]*src="(https:\/\/[^/"]+)/g)) {
      assert.fail(`unexpected third-party script ${m[1]}`);
    }
  });
}

test('the nosniff catch-all still covers every path', () => {
  const all = vercel.headers.find((h) => h.source === '/(.*)');
  assert.ok(all.headers.some((h) => h.key === 'X-Content-Type-Options' && h.value === 'nosniff'));
});
