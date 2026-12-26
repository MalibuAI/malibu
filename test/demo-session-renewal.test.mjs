import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// api.js is an ES module that Node would read as CommonJS, so load its source
// with the relative imports made absolute.
const apiUrl = new URL('../console/api.js', import.meta.url);
const apiSource = (await readFile(apiUrl, 'utf8')).replace(/from '(\.[^']+)'/g, (_, path) => `from '${new URL(path, apiUrl)}'`);
const { listModels, loadDemoToken, saveDemoToken, saveKey } = await import(`data:text/javascript,${encodeURIComponent(apiSource)}`);

const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const refused = () => reply(401, { error: { code: 'invalid_demo_token', message: 'Invalid demo token' } });
const catalog = { data: [{ id: 'm' }] };

function memoryStorage() {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k) };
}

async function withGateway(handler, run) {
  const names = ['localStorage', 'sessionStorage', 'fetch'];
  const saved = names.map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)]);
  const calls = [];
  const stub = {
    localStorage: memoryStorage(),
    sessionStorage: memoryStorage(),
    fetch: async (url, { headers = {} } = {}) => {
      const path = String(url).replace(/^.*?(?=\/(?:v1|auth)\/)/, '');
      const session = headers.Authorization || headers['X-Demo-Token'] || '';
      calls.push(`${path} ${session}`.trim());
      return handler(path, session);
    },
  };
  for (const n of names) Object.defineProperty(globalThis, n, { configurable: true, writable: true, value: stub[n] });
  try {
    await run(calls);
  } finally {
    for (const [n, d] of saved) {
      if (d) Object.defineProperty(globalThis, n, d);
      else delete globalThis[n];
    }
  }
}

test('an expired demo session is replaced once and the model list loads', async () => {
  await withGateway((path, session) => {
    if (path === '/auth/demo-session') return reply(200, { demo_token: 'new-1' });
    return session === 'new-1' ? reply(200, catalog) : refused();
  }, async (calls) => {
    saveDemoToken('old-1');
    const lists = await Promise.all([listModels(), listModels()]);
    assert.deepEqual(lists, [catalog, catalog]);
    assert.equal(loadDemoToken(), 'new-1');
    assert.deepEqual(calls, ['/v1/models old-1', '/auth/demo-session', '/v1/models new-1']);
  });
});

test('the public list loads when no new demo session can be created', async () => {
  await withGateway((path, session) => {
    if (path === '/auth/demo-session') return reply(429, { error: { message: 'slow down' } });
    return session ? refused() : reply(200, catalog);
  }, async (calls) => {
    saveDemoToken('old-2');
    assert.deepEqual(await listModels(), catalog);
    assert.deepEqual(calls, ['/v1/models old-2', '/auth/demo-session', '/v1/models']);
  });
});

test('a refused new session is not retried again', async () => {
  await withGateway((path) => (path === '/auth/demo-session' ? reply(200, { demo_token: 'new-3' }) : refused()), async (calls) => {
    saveDemoToken('old-3');
    await assert.rejects(listModels(), (err) => err.status === 401);
    assert.equal(calls.length, 3);
  });
});

test('a refused API key is left alone', async () => {
  await withGateway(refused, async (calls) => {
    saveKey('mp_test_only_key');
    await assert.rejects(listModels(), (err) => err.status === 401);
    assert.deepEqual(calls, ['/v1/models Bearer mp_test_only_key']);
  });
});
