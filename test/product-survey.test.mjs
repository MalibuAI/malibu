import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import test from 'node:test';
import { SURVEY, SURVEY_IDS, cleanText, readSubmission, togglePick } from '../src/product-survey.mjs';
import { summarize } from '../scripts/survey-results.mjs';

const { createSurveyHandler } = createRequire(import.meta.url)('../api/survey.js');
const read = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8');

const KEY = 'mk_test_secret_key';
const ENV = { KV_REST_API_URL: 'https://kv.test', KV_REST_API_TOKEN: 'kv_token', VERCEL_ENV: 'production' };
const base = { uses: ['coding', 'chat'], blockers: ['price'], next: ['voice', 'batch'] };
const full = { ...base, next: ['voice'], comment: 'More docs' };

function world({ status = 200, balance = { account_id: 'acct_1' }, kvDown = false } = {}) {
  const store = new Map();
  const counts = new Map();
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    if (url === 'https://api.malibu.tech/v1/balance') return { ok: status === 200, status, json: async () => balance };
    assert.equal(url, 'https://kv.test/pipeline');
    if (kvDown) throw new Error('down');
    return {
      ok: true,
      json: async () => JSON.parse(init.body).map(([cmd, key, field, , ...rest]) => {
        if (cmd === 'SET') return { result: counts.has(key) ? null : 'OK' }; // NX: null when the key exists
        if (cmd === 'INCR') counts.set(key, (counts.get(key) || 0) + 1);
        if (cmd === 'INCR') return { result: counts.get(key) };
        if (cmd === 'HDEL') return { result: store.delete(field) ? 1 : 0 };
        if (cmd === 'HEXISTS') return { result: store.has(field) ? 1 : 0 };
        if (cmd === 'EVAL') {
          const [account, record] = rest;
          if (store.has(account)) return { result: 0 };
          store.set(account, JSON.parse(record));
        }
        return { result: 1 };
      }),
    };
  };
  const handler = createSurveyHandler({ fetch, env: ENV, now: () => Date.UTC(2027, 0, 2) });
  const call = async (method, body, headers = {}) => {
    const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(s) { this.body = JSON.parse(s); } };
    await handler({ method, headers: { authorization: `Bearer ${KEY}`, ...headers }, body }, res);
    return res;
  };
  const post = (answers, extra = {}, headers) => call('POST', { survey: SURVEY.id, answers, ...extra }, headers);
  return { store, calls, call, post };
}

test('four questions, with unique ids and a label on every option', () => {
  const unique = (items) => assert.equal(new Set(items.map((i) => i.id)).size, items.length);
  assert.deepEqual(SURVEY.questions.map((q) => q.id), ['uses', 'blockers', 'next', 'comment']);
  for (const { options } of SURVEY.questions.filter((q) => q.type === 'multi')) {
    unique(options);
    assert.ok(options.every((o) => o.label));
    assert.ok(options.some((o) => o.id === 'other'));
  }
});

test('a submission keeps known answers only and names the first missing one', () => {
  assert.deepEqual(readSubmission({ ...base, extra: 'x' }), { ok: true, answers: base });
  assert.deepEqual(readSubmission(full).answers, full);
  for (const [bad, question] of [
    [{ ...base, uses: ['nope'] }, 'uses'],
    [{ ...base, uses: 'coding' }, 'uses'],
    [{ ...base, uses: [] }, 'uses'],
    [{ ...base, blockers: ['price', 'speed', 'setup'] }, 'blockers'],
    [{ ...base, blockers: ['price', 'nothing'] }, 'blockers'],
    [{ ...base, blockers: ['price', 'price'] }, 'blockers'],
    [{ ...base, next: ['voice', 'music', 'batch'] }, 'next'],
    [{ ...base, next: ['voice', 'none'] }, 'next'],
    [JSON.parse('{"__proto__":{"uses":["coding"]}}'), 'uses'],
    [null, 'uses'],
  ]) assert.deepEqual(readSubmission(bad), { ok: false, question });
});

test('a typed answer is kept only with "Something else", cleaned and cut to 200', () => {
  const typed = { ...base, blockers: ['other'], blockers_other: ' No\u202E SSO ' };
  assert.deepEqual(readSubmission(typed).answers, { ...typed, blockers_other: 'No SSO' });
  assert.deepEqual(readSubmission({ ...base, blockers_other: 'No SSO' }).answers, base);
  assert.deepEqual(readSubmission({ ...typed, blockers_other: '  ' }).answers, { ...base, blockers: ['other'] });
  assert.deepEqual(readSubmission({ ...typed, blockers_other: 5 }).answers, { ...base, blockers: ['other'] });
  assert.equal(readSubmission({ ...typed, blockers_other: 'x'.repeat(999) }).answers.blockers_other.length, 200);
  assert.match(summarize([{ answers: readSubmission(typed).answers }]), / {2}- No SSO/);
});

test('picks respect the maximum and options that stand alone', () => {
  const { options } = SURVEY.questions.find((q) => q.id === 'blockers');
  assert.deepEqual(togglePick(options, 2, ['price', 'speed'], 'setup'), ['price', 'speed']);
  assert.deepEqual(togglePick(options, 2, ['price', 'speed'], 'nothing'), ['nothing']);
  assert.deepEqual(togglePick(options, 2, ['nothing'], 'price'), ['price']);
  assert.deepEqual(togglePick(options, 2, ['price'], 'price'), []);
  assert.equal(cleanText(' a\u202Eb\u0000\u009B ', 10), 'ab');
});

test('answers are stored once per account, without the API key', async () => {
  const w = world();
  assert.deepEqual((await w.call('GET')).body, { answered: false });
  assert.equal((await w.post(full, { email: 'a@example.com' })).statusCode, 201);
  assert.deepEqual(w.store.get('acct_1'), { answers: full, email: 'a@example.com', ts: '2027-01-02T00:00:00.000Z' });
  assert.deepEqual((await w.call('GET')).body, { answered: true });
  const again = await w.post(base);
  assert.equal(again.body.error.code, 'already_answered');
  assert.deepEqual(w.store.get('acct_1').answers, full);
  const kvCalls = w.calls.filter((c) => c.url.startsWith('https://kv.test'));
  assert.ok(kvCalls.length && kvCalls.every((c) => !JSON.stringify(c.init).includes(KEY)));
});

test('an account can delete its own answers, and only its own', async () => {
  const w = world();
  w.store.set('acct_2', { answers: base });
  await w.post(full, { email: 'a@example.com' });
  assert.deepEqual((await w.call('DELETE')).body, { deleted: true });
  assert.deepEqual([...w.store.keys()], ['acct_2']);
  assert.deepEqual((await w.call('DELETE')).body, { deleted: false });
  assert.equal((await w.call('DELETE', undefined, { origin: 'https://evil.test' })).statusCode, 403);
  assert.equal((await world({ status: 401 }).call('DELETE')).body.error.code, 'sign_in_required');
  assert.equal((await world({ kvDown: true }).call('DELETE')).statusCode, 503);
  assert.ok(SURVEY_IDS.includes('next-2027-01') && SURVEY_IDS.includes(SURVEY.id));
});

test('bad requests are refused and store nothing', async () => {
  const w = world();
  assert.equal((await w.call('PUT')).statusCode, 405);
  assert.equal((await w.call('GET', undefined, { authorization: '' })).statusCode, 401);
  assert.equal((await w.post(base, {}, { origin: 'https://evil.test' })).statusCode, 403);
  assert.equal((await w.post({})).statusCode, 400);
  assert.equal((await w.post(base, { email: 'nope' })).statusCode, 400);
  assert.equal((await w.post(base, { email: 'a\u009B@example.com' })).statusCode, 400);
  assert.equal((await w.call('POST', '{')).statusCode, 400);
  assert.equal((await w.call('POST', 'null')).statusCode, 409);
  assert.equal((await w.post(base, { survey: 'old' })).body.error.code, 'survey_changed');
  assert.equal((await w.post({ ...base, comment: 'x'.repeat(20000) })).statusCode, 413);
  assert.equal(w.store.size, 0);
});

test('a refused key, an unreachable API and a failed store are told apart', async () => {
  assert.equal((await world({ status: 401 }).post(base)).statusCode, 401);
  assert.equal((await world({ status: 502 }).post(base)).statusCode, 503);
  assert.equal((await world({ balance: {} }).post(base)).statusCode, 503);
  assert.equal((await world({ kvDown: true }).post(base)).statusCode, 503);
});

test('one network gets 10 tries an hour', async () => {
  const w = world();
  for (let i = 0; i < 10; i += 1) await w.post(base);
  assert.equal((await w.post(base)).statusCode, 429);
});

test('results add up', () => {
  const text = summarize([{ answers: base }, { answers: full }]);
  assert.match(text, /2 answers/);
  assert.match(text, /100% {2}Speech to text and text to speech \(2\)/);
  assert.match(text, / 50% {2}Cheaper batch jobs that can wait hours \(1\)/);
  assert.match(text, / {2}- More docs/);
  assert.match(summarize([]), /0 answers/);
});

test('the survey view is registered, built and linked from Home', async () => {
  assert.match(await read('console/workspace.js'), /^\s*survey,/m);
  assert.ok((await read('vite.config.js')).includes("'console/survey/index.html'"));
  assert.match(await read('console/survey/index.html'), /params\.set\('view', 'survey'\)/);
  assert.match(await read('console/views/dashboard.js'), /mountSurveyBanner/);
});
