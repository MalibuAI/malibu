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

test('a refused demo session falls back to the public list and starts no new session', async () => {
  await withGateway((path, session) => (session ? refused() : reply(200, catalog)), async (calls) => {
    saveDemoToken('old');
    assert.deepEqual(await Promise.all([listModels(), listModels()]), [catalog, catalog]);
    assert.deepEqual(calls, ['/v1/models old', '/v1/models']);
    assert.equal(loadDemoToken(), 'old');
  });
});

test('a working demo session is used as it is', async () => {
  await withGateway(() => reply(200, catalog), async (calls) => {
    saveDemoToken('good');
    assert.deepEqual(await listModels(), catalog);
    assert.deepEqual(calls, ['/v1/models good']);
  });
});

test('a failing public list is reported after one retry', async () => {
  await withGateway(refused, async (calls) => {
    saveDemoToken('old-2');
    await assert.rejects(listModels(), (err) => err.status === 401);
    assert.equal(calls.length, 2);
  });
});

test('a refused API key is not retried without the key', async () => {
  await withGateway(refused, async (calls) => {
    saveKey('mp_test_only_key');
    await assert.rejects(listModels(), (err) => err.status === 401);
    assert.deepEqual(calls, ['/v1/models Bearer mp_test_only_key']);
  });
});
