import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  renderUncensoredTableHtml,
  renderInstantTryHtml,
  renderSeoPageHtml,
  compileSeoPages,
  getHubPricing,
  hubConsoleChatHref,
  hubFlagshipContext,
  hubModelHref,
  missingHubModelLinks,
} from '../scripts/build-seo.mjs';
import { FREE_DAILY_TOKENS, MEMBER_COVERED_MODELS, MEMBER_TIERS, WHOLESALE_MODELS } from '../src/plans-data.mjs';
import { formatContextWindow } from '../console/catalog-helpers.mjs';
import {
  DEFAULT_CHAT_MODEL,
  PENDING_CHAT_KEY,
  PENDING_CHAT_TTL_MS,
  buildSignInChatHref,
  classifyTryError,
  clearPendingChat,
  formatTryMetrics,
  initHubQuickstart,
  initUncensoredTry,
  peekPendingChat,
  pickDemoReasoningEffort,
  savePendingChat,
  selectDemoPoolModels,
  takePendingChat,
} from '../src/uncensored-try-helpers.mjs';
import { buildPricingCatalog } from '../src/models-data.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

function makeElement(tagName, attrs = {}) {
  const listeners = new Map();
  const children = [];
  const dataset = {};
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('data-')) {
      const camel = k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      dataset[camel] = String(v);
    }
  }
  const el = {
    tagName: tagName.toUpperCase(),
    attrs: { ...attrs },
    dataset,
    children,
    options: [],
    value: '',
    checked: false,
    textContent: '',
    disabled: false,
    hidden: false,
    scrollTop: 0,
    scrollHeight: 100,
    appendChild(child) {
      children.push(child);
      if (child.tagName === 'OPTION') {
        this.options.push(child);
        if (!this.value) this.value = child.value;
      }
      return child;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(event) {
      for (const fn of listeners.get(event.type) || []) {
        fn(event);
      }
    },
    getAttribute(name) {
      return this.attrs[name] ?? null;
    },
  };
  return el;
}

function makeFakeDom({ withOptions = true } = {}) {
  const modelEl = makeElement('select', { id: 'seo-try-model' });
  if (withOptions) {
    const opt = makeElement('option');
    opt.value = 'glm-5.3-flash-uncensored';
    opt.textContent = 'GLM 5.3 Flash Uncensored (Live pool)';
    modelEl.appendChild(opt);
  }
  const formEl = makeElement('form', { id: 'seo-try-form' });
  const inputEl = makeElement('textarea', { id: 'seo-try-input' });
  const sendBtn = makeElement('button', { id: 'seo-try-send' });
  const stopBtn = makeElement('button', { id: 'seo-try-stop' });
  stopBtn.hidden = true;
  stopBtn.disabled = true;
  const logEl = makeElement('div', { id: 'seo-try-log' });
  const statusEl = makeElement('span', { id: 'seo-try-status' });
  const upgradeEl = makeElement('div', { id: 'seo-try-upgrade', 'data-highlight': 'false' });
  const keyNoticeEl = makeElement('label', { id: 'seo-try-key-notice' });
  keyNoticeEl.hidden = true;
  const keyConsentEl = makeElement('input', { id: 'seo-try-key-consent', type: 'checkbox' });
  const chip1 = makeElement('button', {
    'data-try-prompt': 'Explain how an SSRF bug works in an Nginx reverse proxy and show the safe config fix.',
  });

  const bySelector = {
    '#seo-try-model': modelEl,
    '#seo-try-form': formEl,
    '#seo-try-input': inputEl,
    '#seo-try-send': sendBtn,
    '#seo-try-stop': stopBtn,
    '#seo-try-log': logEl,
    '#seo-try-status': statusEl,
    '#seo-try-upgrade': upgradeEl,
    '#seo-try-key-notice': keyNoticeEl,
    '#seo-try-key-consent': keyConsentEl,
  };

  const root = {
    dataset: {},
    querySelector(sel) {
      return bySelector[sel] || null;
    },
    querySelectorAll(sel) {
      return sel === '[data-try-prompt]' ? [chip1] : [];
    },
  };

  const doc = {
    querySelector(sel) {
      return sel === '[data-instant-try]' ? root : null;
    },
    createElement(tag) {
      return makeElement(tag);
    },
  };

  return {
    doc,
    root,
    modelEl,
    formEl,
    inputEl,
    sendBtn,
    stopBtn,
    logEl,
    statusEl,
    upgradeEl,
    keyNoticeEl,
    keyConsentEl,
    chip1,
  };
}

test('selectDemoPoolModels requires explicit apple_silicon source and excludes truthy tee and router entries', () => {
  const built = buildPricingCatalog({
    routability: {
      models: [
        { model_id: 'glm-5.3-flash-uncensored', routable_provider_count: 1, serving_capable_provider_count: 1, state: 'online' },
        { model_id: 'deepseek-v4-flash-abliterated', routable_provider_count: 0, serving_capable_provider_count: 1, state: 'online' },
      ],
    },
    routerStats: {
      models: [
        { id: 'glm-5.3-uncensored', name: 'GLM 5.3 Uncensored', tee: false },
        { id: 'deepseek-v4.1-flash-1214-uncensored-tee', name: 'DeepSeek TEE', tee: true },
      ],
    },
    rateCard: {
      usd_per_million_credits: 1,
      rows: {
        'glm-5.3-flash-uncensored': { prompt_rate_per_mtok: 50000, completion_rate_per_mtok: 200000 },
        'deepseek-v4-flash-abliterated': { prompt_rate_per_mtok: 50000, completion_rate_per_mtok: 200000 },
      },
    },
  });
  const builtPool = selectDemoPoolModels(built);
  assert.deepEqual(
    builtPool.map((m) => m.id),
    ['glm-5.3-flash-uncensored', 'deepseek-v4-flash-abliterated'],
  );

  // Unknown-source, serveIds-without-source, router-source, off-status, and truthy TEE are excluded
  const rejected = selectDemoPoolModels([
    { id: 'glm-5.3-uncensored', name: 'GLM 5.3 Uncensored', kind: 'uncensored', tee: false, source: 'router', status: 'live' },
    { id: 'confidential-unmarked', name: 'Confidential Weight', kind: 'uncensored', tee: 'yes', source: 'apple_silicon', status: 'live' },
    { id: 'serveid-no-source', name: 'Unattributed Model', kind: 'uncensored', tee: false, serveIds: ['foo'], status: 'live' },
    { id: 'minimax-m3.1-flash-abliterated', name: 'MiniMax Off', kind: 'uncensored', tee: false, source: 'apple_silicon', status: 'off' },
  ]);
  assert.deepEqual(rejected, []);

  const offlineHtml = renderInstantTryHtml([]);
  assert.match(offlineHtml, /data-demo-unavailable="true"/);
  assert.match(offlineHtml, /id="seo-try-send"[^>]*disabled/);
});

test('classifyTryError maps demo quota exhaustion cleanly and never echoes raw upstream err.message', () => {
  const quota = classifyTryError({ code: 'quota_exhausted', status: 402, message: 'internal detail' });
  assert.equal(quota.showUpgradeCta, true);
  assert.match(quota.message, /Console API Keys/i);
  assert.doesNotMatch(quota.message, /internal detail/);

  const demoWithKey = classifyTryError({ code: 'quota_exhausted', status: 429 }, { hasSavedKey: true });
  assert.match(demoWithKey.message, /Use my saved Console API key/);
  const keyQuota = classifyTryError({ code: 'insufficient_credits', status: 402 }, { usedSavedKey: true });
  assert.equal(keyQuota.showUpgradeCta, true);
  assert.match(keyQuota.message, /saved API key/i);

  const routed = classifyTryError({ code: 'routed_model_demo_forbidden', status: 403, message: 'gateway host foo' });
  assert.equal(routed.showUpgradeCta, true);
  assert.doesNotMatch(routed.message, /gateway host foo/);

  const unknown = classifyTryError({ status: 500, message: 'http://internal-host.local/secret?key=abc' });
  assert.equal(unknown.showUpgradeCta, false);
  assert.doesNotMatch(unknown.message, /internal-host/);
  assert.doesNotMatch(unknown.message, /key=abc/);
});

test('formatTryMetrics formats TTFT, output tokens, and decode speed cleanly', () => {
  const formatted = formatTryMetrics({
    ttftMs: 420,
    usage: { completion_tokens: 60, prompt_tokens: 12 },
    timing: { decodeMs: 1000 },
  });
  assert.equal(formatted, 'First token 420ms | 60 output tokens | 60 tok/s');
});

test('console/api.js exports demo token minting, AbortSignal support, and status/code errors, and build-seo expands live:instant-try', () => {
  const apiSource = readFileSync(join(ROOT, 'console', 'api.js'), 'utf8');
  assert.match(apiSource, /export function loadKey\(\)/);
  assert.match(apiSource, /export function authMode\(\)/);
  assert.match(apiSource, /export async function\* chatStream\(/);
  assert.match(apiSource, /await ensureDemoToken\(\{ force: useDemo \}\)/);
  assert.match(apiSource, /authHeaders\(\{ useDemo \}\)/);
  assert.match(apiSource, /fetchChatCompletions\(\{ headers, body, signal \}\)/);
  assert.match(apiSource, /throw new DOMException\('Aborted', 'AbortError'\)/);
  assert.match(apiSource, /err\.status = lastStatus;\s*\n\s*err\.code = errCode;/);

  const seoCss = readFileSync(join(ROOT, 'src', 'seo.css'), 'utf8');
  assert.match(seoCss, /#seo-try-stop\[hidden\]\s*\{\s*display:\s*none;/);

  const shellHtml = readFileSync(join(ROOT, 'uncensored', 'shell', 'index.html'), 'utf8');
  assert.match(shellHtml, /<script type="module" src="\/src\/nav\.js"><\/script>/);
  assert.match(shellHtml, /<script type="module" src="\/src\/uncensored-try\.js"><\/script>/);

  const entrySource = readFileSync(join(ROOT, 'src', 'uncensored-try.js'), 'utf8');
  assert.match(entrySource, /document\.querySelector\('\[data-instant-try\]'\)/);
  assert.match(entrySource, /import\('\.\.\/console\/api\.js'\)/);
  assert.match(entrySource, /import\('\.\/uncensored-try-helpers\.mjs'\)/);

  const helperSource = readFileSync(join(ROOT, 'src', 'uncensored-try-helpers.mjs'), 'utf8');
  assert.doesNotMatch(helperSource, /models-data\.mjs/);

  const widgetHtml = renderInstantTryHtml([
    { id: 'glm-5.3-flash-uncensored', name: 'GLM 5.3 Flash Uncensored', kind: 'uncensored', source: 'apple_silicon', status: 'live' },
  ]);
  assert.match(widgetHtml, /id="instant-try"/);
  assert.doesNotMatch(widgetHtml, /id="seo-try-key-consent"/);
  assert.doesNotMatch(widgetHtml, /no signup|zero-signup|no account required|without signing up|without creating an account/i);
  assert.match(widgetHtml, /Free 1M tokens\/day/);
  assert.match(widgetHtml, /href="\/console\/keys\/"/);
  assert.match(widgetHtml, /href="\/console\/"/);

  const tmpDist = mkdtempSync(join(tmpdir(), 'malibu-seo-try-'));
  try {
    mkdirSync(tmpDist, { recursive: true });
    compileSeoPages({
      rootDir: ROOT,
      distDir: tmpDist,
      shellHtml,
      validateModelLinks: false,
      catalog: [
        {
          id: 'glm-5.3-flash-uncensored',
          name: 'GLM 5.3 Flash Uncensored',
          kind: 'uncensored',
          source: 'apple_silicon',
          status: 'live',
          tee: false,
          price: { prompt: 'FREE', completion: 'FREE' },
        },
      ],
    });
    const compiledHtml = readFileSync(join(tmpDist, 'uncensored', 'index.html'), 'utf8');
    const compiledMd = readFileSync(join(tmpDist, 'uncensored', 'index.md'), 'utf8');
    assert.match(compiledHtml, /id="instant-try"/);
    assert.match(compiledHtml, /<select id="seo-try-model"/);
    assert.match(compiledHtml, /data-live-uncensored-table="true"/);
    assert.doesNotMatch(compiledHtml, /<!--\s*(seo:|live:)/i);
    assert.match(compiledMd, /https:\/\/malibu\.tech\/uncensored\/#instant-try/);
    assert.doesNotMatch(compiledMd, /<!--\s*live:/i);
  } finally {
    rmSync(tmpDist, { recursive: true, force: true });
  }
});

test('the demo chat marks what the visitor and the model wrote, not its own notices', async () => {
  const ask = async (streamFn) => {
    const dom = makeFakeDom();
    initUncensoredTry({ doc: dom.doc, streamFn, getAuthMode: () => 'key', loadApiKey: () => 'mp_test_key' });
    dom.chip1.dispatchEvent({ type: 'click' });
    await new Promise((r) => setTimeout(r, 15));
    return dom.logEl.children.map((message) => message.children[1]);
  };
  const marked = (body) => 'conversation' in body.dataset;

  // "Stop" is also a button label with a Chinese entry.
  const [prompt, reply] = await ask(async function* () { yield { type: 'delta', text: 'Stop' }; yield { type: 'done', content: 'Stop' }; });
  assert.equal(reply.textContent, 'Stop');
  assert.ok(marked(prompt) && marked(reply));

  const [, streaming] = await ask(async function* () { yield { type: 'delta', text: 'Stop' }; await new Promise(() => {}); });
  assert.ok(marked(streaming), 'marked while the reply is still streaming');

  const [, thinking] = await ask(async function* () { yield { type: 'reasoning', text: 'x' }; await new Promise(() => {}); });
  assert.equal(thinking.textContent, 'Thinking...');
  assert.ok(!marked(thinking));

  const [, failed] = await ask(async function* () { yield { type: 'delta', text: 'Stop' }; throw new Error('cut'); });
  assert.match(failed.textContent, /^Request failed/);
  assert.ok(!marked(failed));
});

test('anonymous submit and chip click stash pending chat and redirect to Console sign-in without streaming', async () => {
  let streamCalls = 0;
  const storeMap = new Map();
  const fakeStorage = {
    getItem: (k) => storeMap.get(k) ?? null,
    setItem: (k, v) => storeMap.set(k, String(v)),
    removeItem: (k) => storeMap.delete(k),
  };
  const redirects = [];
  const dom = makeFakeDom({ withOptions: false });

  initUncensoredTry({
    doc: dom.doc,
    getAuthMode: () => 'anonymous',
    loadApiKey: () => '',
    storage: fakeStorage,
    locationObj: { search: '?ref=partner_1&utm_source=x', assign: (u) => redirects.push(u) },
    now: () => 1_700_000_000_000,
    catalog: [
      { id: 'glm-5.3-flash-uncensored', name: 'GLM 5.3 Flash Uncensored', kind: 'uncensored', source: 'apple_silicon', status: 'live' },
    ],
    streamFn: async function* () {
      streamCalls += 1;
      yield { type: 'done', content: 'should never run' };
    },
  });

  assert.equal(streamCalls, 0);
  assert.equal(dom.modelEl.options.length, 1);

  dom.chip1.dispatchEvent({ type: 'click' });
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(streamCalls, 0);
  assert.deepEqual(redirects, ['/console/?model=glm-5.3-flash-uncensored&signin=1&ref=partner_1']);
  assert.deepEqual(JSON.parse(storeMap.get(PENDING_CHAT_KEY)), {
    model: 'glm-5.3-flash-uncensored',
    prompt: 'Explain how an SSRF bug works in an Nginx reverse proxy and show the safe config fix.',
    ts: 1_700_000_000_000,
  });

  // Form submit without ?ref= redirects cleanly to /console/?model=...&signin=1
  const redirectsNoRef = [];
  const domForm = makeFakeDom();
  initUncensoredTry({
    doc: domForm.doc,
    getAuthMode: () => 'anonymous',
    loadApiKey: () => '',
    storage: fakeStorage,
    locationObj: { search: '', assign: (u) => redirectsNoRef.push(u) },
    now: () => 1_700_000_001_000,
    streamFn: async function* () {
      streamCalls += 1;
    },
  });
  domForm.inputEl.value = 'Write a noir scene';
  domForm.formEl.dispatchEvent({ type: 'submit', preventDefault() {} });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(streamCalls, 0);
  assert.deepEqual(redirectsNoRef, ['/console/?model=glm-5.3-flash-uncensored&signin=1']);
  assert.deepEqual(JSON.parse(storeMap.get(PENDING_CHAT_KEY)), {
    model: 'glm-5.3-flash-uncensored',
    prompt: 'Write a noir scene',
    ts: 1_700_000_001_000,
  });

  // IME Enter composition must NOT submit or redirect prematurely
  domForm.inputEl.value = 'Composed';
  domForm.inputEl.dispatchEvent({ type: 'keydown', key: 'Enter', shiftKey: false, isComposing: true, preventDefault() {} });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(redirectsNoRef.length, 1);

  // If authMode is not 'key', even a leftover key string must redirect to sign-in instead of streaming
  const redirectsNonKey = [];
  const domNonKey = makeFakeDom();
  initUncensoredTry({
    doc: domNonKey.doc,
    getAuthMode: () => 'anonymous',
    loadApiKey: () => 'mp_stale_key',
    storage: fakeStorage,
    locationObj: { search: '', assign: (u) => redirectsNonKey.push(u) },
    now: () => 1_700_000_002_000,
    streamFn: async function* () {
      streamCalls += 1;
    },
  });
  domNonKey.inputEl.value = 'Should redirect when authMode is not key';
  domNonKey.formEl.dispatchEvent({ type: 'submit', preventDefault() {} });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(streamCalls, 0);
  assert.deepEqual(redirectsNonKey, ['/console/?model=glm-5.3-flash-uncensored&signin=1']);

  assert.equal(buildSignInChatHref('', '?ref=alice'), `/console/?model=${DEFAULT_CHAT_MODEL}&signin=1&ref=alice`);
  assert.equal(buildSignInChatHref('glm-5.3-flash-uncensored', '?ref=bad<script>'), '/console/?model=glm-5.3-flash-uncensored&signin=1');
});

test('pending chat handoff helpers restore valid entries, clear sessionStorage, and reject stale or malformed payloads', () => {
  const storeMap = new Map();
  const fakeStorage = {
    getItem: (k) => storeMap.get(k) ?? null,
    setItem: (k, v) => storeMap.set(k, String(v)),
    removeItem: (k) => storeMap.delete(k),
  };
  const now = 1_700_000_000_000;

  assert.equal(savePendingChat({ model: 'glm-5.3-flash-uncensored', prompt: '   ', ts: now }, fakeStorage), null);
  savePendingChat({ model: 'glm-5.3-flash-uncensored', prompt: '  Hello uncensored  ', ts: now }, fakeStorage);
  assert.deepEqual(peekPendingChat(fakeStorage, now + 1000), {
    model: 'glm-5.3-flash-uncensored',
    prompt: 'Hello uncensored',
    ts: now,
  });
  assert.deepEqual(takePendingChat(fakeStorage, now + PENDING_CHAT_TTL_MS), {
    model: 'glm-5.3-flash-uncensored',
    prompt: 'Hello uncensored',
    ts: now,
  });
  assert.equal(storeMap.has(PENDING_CHAT_KEY), false);

  // Expired (> 30 min) is rejected and cleared
  savePendingChat({ model: 'glm-5.3-flash-uncensored', prompt: 'Stale prompt', ts: now }, fakeStorage);
  assert.equal(peekPendingChat(fakeStorage, now + PENDING_CHAT_TTL_MS + 1), null);
  assert.equal(storeMap.has(PENDING_CHAT_KEY), false);

  // Future-skewed, malformed JSON, empty prompt, and invalid model are rejected and cleared
  for (const bad of [
    '{not json',
    JSON.stringify({ model: 'glm-5.3-flash-uncensored', prompt: '', ts: now }),
    JSON.stringify({ model: 'glm-5.3-flash-uncensored', prompt: 'ok', ts: 'nope' }),
    JSON.stringify({ model: 'bad model <script>', prompt: 'ok', ts: now }),
    JSON.stringify({ model: 'glm-5.3-flash-uncensored', prompt: 'ok', ts: now + 10 * 60 * 1000 }),
  ]) {
    storeMap.set(PENDING_CHAT_KEY, bad);
    assert.equal(takePendingChat(fakeStorage, now), null);
    assert.equal(storeMap.has(PENDING_CHAT_KEY), false);
  }

  savePendingChat({ model: 'glm-5.3-flash-uncensored', prompt: 'Clear me', ts: now }, fakeStorage);
  clearPendingChat(fakeStorage);
  assert.equal(storeMap.has(PENDING_CHAT_KEY), false);
});

test('signed-in initUncensoredTry streams directly with saved API key, supports abort, and highlights CTA on quota error', async () => {
  const keyCallOpts = [];
  const dom = makeFakeDom({ withOptions: false });

  const ctrl = initUncensoredTry({
    doc: dom.doc,
    getAuthMode: () => 'key',
    loadApiKey: () => 'mp_malibu_test',
    catalog: [
      { id: 'glm-5.3-flash-uncensored', name: 'GLM 5.3 Flash Uncensored', kind: 'uncensored', source: 'apple_silicon', status: 'live' },
    ],
    streamFn: async function* (opts) {
      keyCallOpts.push(opts);
      assert.equal(opts.useDemo, false);
      assert.equal(opts.model, 'glm-5.3-flash-uncensored');
      assert.equal(opts.messages.length, 1);
      yield { type: 'delta', text: 'Nginx ' };
      yield { type: 'delta', text: '<script>safe</script>' };
      yield { type: 'done', content: 'Nginx <script>safe</script>', usage: { completion_tokens: 12 }, timing: { decodeMs: 250 } };
    },
  });

  assert.equal(keyCallOpts.length, 0);
  assert.equal(dom.keyNoticeEl.hidden, false);

  dom.chip1.dispatchEvent({ type: 'click' });
  await new Promise((r) => setTimeout(r, 15));

  assert.equal(keyCallOpts.length, 1);
  assert.equal(keyCallOpts[0].useDemo, false);
  assert.equal(dom.logEl.children.length, 2);
  assert.equal(dom.logEl.children[1].children[1].textContent, 'Nginx <script>safe</script>');
  assert.match(dom.statusEl.textContent, /12 output tokens/);
  assert.equal(ctrl.history.length, 2);

  // Stop button aborts active AbortController stream and preserves stopped turn in history
  const domAbort = makeFakeDom();
  const abortCtrl = initUncensoredTry({
    doc: domAbort.doc,
    getAuthMode: () => 'key',
    loadApiKey: () => 'mp_malibu_test',
    streamFn: async function* ({ signal }) {
      yield { type: 'delta', text: 'Partial ' };
      await new Promise((_, reject) => {
        signal.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    },
  });
  domAbort.inputEl.value = 'Stream then stop';
  domAbort.formEl.dispatchEvent({ type: 'submit', preventDefault() {} });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(domAbort.stopBtn.hidden, false);
  domAbort.stopBtn.dispatchEvent({ type: 'click' });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(domAbort.statusEl.textContent, 'Stopped.');
  assert.equal(domAbort.sendBtn.disabled, false);
  assert.equal(domAbort.stopBtn.hidden, true);
  assert.equal(abortCtrl.history.length, 2);
  assert.equal(abortCtrl.history[1].content, 'Partial ');

  // Storage exception in loadApiKey never leaves the form locked busy
  const domKeyErr = makeFakeDom();
  initUncensoredTry({
    doc: domKeyErr.doc,
    getAuthMode: () => 'key',
    loadApiKey: () => {
      throw new Error('storage blocked');
    },
    streamFn: async function* () {},
  });
  domKeyErr.inputEl.value = 'Trigger storage error';
  domKeyErr.formEl.dispatchEvent({ type: 'submit', preventDefault() {} });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(domKeyErr.sendBtn.disabled, false);
  assert.equal(domKeyErr.statusEl.dataset.state, 'error');

  // Quota failure highlights /console/keys/ CTA and hides raw internal err.message
  const domQuota = makeFakeDom();
  initUncensoredTry({
    doc: domQuota.doc,
    getAuthMode: () => 'key',
    loadApiKey: () => 'mp_malibu_test',
    streamFn: async function* () {
      const err = new Error('http://internal.host:9000 quota limit');
      err.code = 'quota_exhausted';
      err.status = 402;
      throw err;
    },
  });
  domQuota.inputEl.value = 'Another test prompt';
  domQuota.formEl.dispatchEvent({ type: 'submit', preventDefault() {} });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(domQuota.upgradeEl.dataset.highlight, 'true');
  assert.equal(domQuota.statusEl.dataset.state, 'error');
  assert.doesNotMatch(domQuota.statusEl.textContent, /internal\.host/);
});

test('console/index.html gates chat send on sign-in, handles ?signin=1, and restores pending chat after sign-in', () => {
  const consoleHtml = readFileSync(join(ROOT, 'console', 'index.html'), 'utf8');
  assert.match(consoleHtml, /Sign in to chat with GLM 5\.3 Flash Uncensored \(1M free tokens\/day, no card\)\./);
  assert.match(consoleHtml, /const signinParam = params\.get\('signin'\);/);
  assert.match(consoleHtml, /else if \(signinParam === '1'\)/);
  assert.match(consoleHtml, /savePendingChat\(\{ model: selectedModel, prompt: val \}\)/);
  assert.match(consoleHtml, /function restorePendingChat\(\)/);
  assert.ok((consoleHtml.match(/\brestorePendingChat\(\);/g) || []).length >= 5);
  assert.match(consoleHtml, /if \(authMode\(\) !== 'key'\) \{\s*openSignIn\(\{ reason: SIGNIN_CHAT_REASON \}\);\s*return;\s*\}/);
  assert.doesNotMatch(consoleHtml, /else ensureDemoToken\(\)\.catch\(\(\) => \{\}\);/);
  assert.match(consoleHtml, /if \(authMode\(\) !== 'key'\) await ensureDemoToken\(\)\.catch\(\(\) => null\);/);
});

test('/uncensored/ hub renders conversion funnel while sub-guides keep article layout, and hero log unhides on submit', async () => {
  const shellHtml = readFileSync(join(ROOT, 'uncensored', 'shell', 'index.html'), 'utf8');
  const catalog = [
    {
      id: 'glm-5.3-flash-uncensored',
      name: 'GLM 5.3 Flash Uncensored',
      kind: 'uncensored',
      source: 'apple_silicon',
      status: 'live',
      tee: false,
      price: { prompt: '$0.096', completion: '$0.32' },
    },
    {
      id: 'deepseek-v4.1-flash-1214-uncensored-tee',
      name: 'DeepSeek V4.1 Flash 1214 Uncensored TEE',
      kind: 'uncensored',
      source: 'router',
      status: 'live',
      tee: true,
      price: { prompt: '$0.29', completion: '$1.19' },
    },
    {
      id: 'busy-pool-model',
      name: 'Busy Pool Model',
      kind: 'uncensored',
      source: 'apple_silicon',
      status: 'busy',
      tee: false,
      price: { prompt: '$0.10', completion: '$0.30' },
    },
    {
      id: 'offline-pool-model',
      name: 'Offline Pool Model',
      kind: 'uncensored',
      source: 'apple_silicon',
      status: 'off',
      tee: false,
      price: { prompt: '$0.10', completion: '$0.30' },
    },
  ];

  // Hub table filters out busy and off rows when live rows exist
  const hubTable = renderUncensoredTableHtml(catalog);
  assert.match(hubTable, /data-live-uncensored-table="true"/);
  assert.match(hubTable, /GLM 5\.3 Flash Uncensored/);
  assert.match(hubTable, /DeepSeek V4\.1 Flash 1214 Uncensored TEE/);
  assert.doesNotMatch(hubTable, /Busy Pool Model|Offline Pool Model/);

  const hubHtml = renderSeoPageHtml({
    shellHtml,
    slug: 'index',
    meta: {
      title: 'Uncensored AI Models & Developer API',
      description: 'Compare uncensored AI models on Malibu.',
      directAnswer: 'Direct answer text.',
      updated: '2026-12-14',
      faq: [
        { category: 'Models', q: 'Which models are live?', a: 'DeepSeek and GLM.' },
        { category: 'Pricing', q: 'How do credits work?', a: 'Credits never expire.' },
      ],
      related: [{ href: '/uncensored/what-is-uncensored-ai/', title: 'What Is Uncensored AI?' }],
    },
    body: '# Hub\n\n## Guide Heading\n\nGuide prose.\n\n<!--live:instant-try-->\n\n<!--live:uncensored-table-->',
    catalog,
  });

  assert.match(hubHtml, /data-uncensored-hub/);
  assert.match(hubHtml, /id="instant-try"[^>]*data-try-variant="hero"/);
  assert.match(hubHtml, /id="seo-try-log"[^>]*hidden/);
  assert.match(hubHtml, /id="seo-try-continue"[^>]*hidden/);
  assert.match(hubHtml, /href="\/console\/balance\/\?plan=starter"/);
  assert.match(hubHtml, /href="\/console\/balance\/\?plan=builder"/);
  assert.match(hubHtml, /<details class="uhub-faq-item"/);
  assert.match(hubHtml, /data-uhub-tabs/);
  assert.doesNotMatch(hubHtml, /class="seo-direct-answer"/);

  // Markdown body renders as an on-page guide; live directives become jump links, not duplicate widgets.
  assert.match(hubHtml, /class="uhub-section uhub-guide"/);
  assert.match(hubHtml, /<details class="uhub-guide-card">[\s\S]*?<h3>Guide Heading<\/h3>/);
  assert.match(hubHtml, /Guide prose\./);
  assert.match(hubHtml, /href="#instant-try"/);
  assert.match(hubHtml, /href="#live-models"/);
  assert.match(hubHtml, /<section id="live-models"/);
  assert.equal((hubHtml.match(/id="instant-try"/g) || []).length, 1);
  assert.doesNotMatch(hubHtml, /<!--live:/);

  // Model-name links in the hub table resolve to real /models/<slug>/ pages, never "undefined".
  assert.doesNotMatch(hubHtml, /href="undefined"/);
  assert.match(hubTable, /class="pricing-row-link" href="\/models\/glm-5\.3-flash-uncensored\/"/);

  // Hub prices come from src/plans-data.mjs (same source as /plans/), never hardcoded.
  const flagship = WHOLESALE_MODELS.find((m) => m.id === 'deepseek-v4.1-flash-uncensored');
  const tier = (id) => MEMBER_TIERS.find((t) => t.id === id);
  const pricing = getHubPricing();
  // The Fast flagship is not member-covered, so the hub shows its pay-as-you-go rate.
  assert.equal(Number(pricing.flagshipIn.slice(1)), flagship.payg.in);
  assert.equal(Number(pricing.flagshipOut.slice(1)), flagship.payg.out);
  // With a live catalog, the hub follows the catalog's Fast price, not plans-data.
  const livePricing = getHubPricing([{ id: 'deepseek-v4.1-flash-uncensored', price: { prompt: '$0.17', completion: '$0.57' } }]);
  assert.equal(livePricing.flagshipIn, '$0.17');
  assert.equal(livePricing.flagshipOut, '$0.57');
  // Unusable catalog prices fall back to plans-data.
  const badPricing = getHubPricing([{ id: 'deepseek-v4.1-flash-uncensored', price: { prompt: 'Free', completion: '<b>' } }]);
  assert.equal(Number(badPricing.flagshipOut.slice(1)), flagship.payg.out);
  assert.equal(pricing.starterPrice, `$${tier('starter').priceUsd}`);
  assert.equal(pricing.builderPrice, `$${tier('builder').priceUsd}`);
  assert.equal(pricing.freeDailyTokens, FREE_DAILY_TOKENS.toLocaleString('en-US'));
  assert.ok(hubHtml.includes(`<strong>${pricing.flagshipIn} in / ${pricing.flagshipOut} out</strong>`));
  // Every Member Tier has a card, largest deposit first, with only Pro highlighted.
  assert.deepEqual(
    [...hubHtml.matchAll(/<div class="uhub-plan-price">(\$\d+)<span>/g)].map((m) => m[1]),
    [...MEMBER_TIERS].sort((a, b) => b.priceUsd - a.priceUsd).map((t) => `$${t.priceUsd}`),
  );
  for (const t of MEMBER_TIERS) {
    assert.ok(hubHtml.includes(`<li>${t.discountLabel} off live pay-as-you-go on the ${MEMBER_COVERED_MODELS.length} covered models for 30 days</li>`));
    assert.ok(hubHtml.includes(`href="/console/balance/?plan=${t.id}"`));
  }
  // "11 covered models" opens a list naming every covered model, and says the flagship is not one.
  assert.match(hubHtml, new RegExp(`<button[^>]*popovertarget="covered-models"[^>]*>${MEMBER_COVERED_MODELS.length} covered models</button>`));
  const coveredList = hubHtml.match(/<div id="covered-models"[\s\S]*?<\/div>\s*<div class="uhub-plans-grid">/)?.[0] || '';
  assert.deepEqual(
    [...coveredList.matchAll(/<li><a href="[^"]+">([^<]+)<\/a><\/li>/g)].map((m) => m[1]).sort(),
    MEMBER_COVERED_MODELS.map((m) => m.name).sort(),
  );
  // Uncensored models come first, and each group holds the right models.
  const groups = [...coveredList.matchAll(/<h4>([^<]+)<\/h4>\s*<ul>([\s\S]*?)<\/ul>/g)]
    .map(([, title, list]) => [title, [...list.matchAll(/">([^<]+)<\/a>/g)].map((m) => m[1])]);
  const named = (uncensored) => MEMBER_COVERED_MODELS.filter((m) => /Uncensored/.test(m.name) === uncensored).map((m) => m.name);
  assert.deepEqual(groups, [['Uncensored', named(true)], ['Other covered models', named(false)]]);
  assert.match(coveredList, /^<div id="covered-models"[^>]* popover[ >]/);
  assert.match(coveredList, /<button[^>]*popovertarget="covered-models" popovertargetaction="hide" aria-label="Close">/);
  assert.match(coveredList, /including DeepSeek V4\.1 Flash Uncensored and TEE routes, stay at standard/);
  assert.ok(!MEMBER_COVERED_MODELS.some((m) => m.slug === flagship.id || /-tee$/.test(m.slug)));
  assert.equal((hubHtml.match(/uhub-plan-card--featured/g) || []).length, 1);
  assert.match(hubHtml, /uhub-plan-card--featured">\s*<div class="uhub-plan-head">\s*<h3>Pro<\/h3>/);
  assert.match(hubHtml, /class="uhub-free-row"[\s\S]*?href="\/console\/keys\/"/);
  // Tier cards carry no model prices; they say credits never expire.
  assert.equal((hubHtml.match(/<li>Credits never expire<\/li>/g) || []).length, MEMBER_TIERS.length);
  assert.doesNotMatch(hubHtml, /1214 Uncensored at \$/);
  assert.doesNotMatch(hubHtml, /Tier [12] rates|on Builder Plan/);

  // Hero starter chips must sit inside [data-instant-try]: initUncensoredTry binds them from that root.
  const heroSection = hubHtml.match(/<section id="instant-try"[\s\S]*?<\/section>/)?.[0] || '';
  assert.match(heroSection, /class="uhub-chips"/);
  assert.match(heroSection, /data-try-prompt=/);

  // FAQ copy in content/uncensored/index.md is plain text, so guard it against plans-data drift.
  const hubSource = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'content', 'uncensored', 'index.md'), 'utf8');
  assert.ok(hubSource.includes(`Starter (${pricing.starterPrice}), Builder (${pricing.builderPrice}), Pro (${pricing.proPrice}), and Max (${pricing.maxPrice})`));
  assert.ok(hubSource.includes(`${pricing.freeDailyTokens} free tokens per UTC day`));
  assert.ok(hubHtml.includes(`${pricing.freeDailyShort} free tokens/day`));
  assert.doesNotMatch(hubHtml, /Hardware TEE routes|5-hour caps/);
  assert.ok(hubSource.includes('5% to 12% off live pay-as-you-go rates on 11 covered models'));
  assert.doesNotMatch(hubHtml, /No sign-up to try|No signup required|zero-signup|without signing up|without creating an account|Zero email or card gate/i);
  assert.doesNotMatch(hubSource, /No sign-up to try|No signup required|zero-signup|without signing up|without creating an account/i);

  // Sub-guides preserve article layout
  const subHtml = renderSeoPageHtml({
    shellHtml,
    slug: 'what-is-uncensored-ai',
    meta: {
      title: 'What Is Uncensored AI?',
      description: 'Guide to uncensored models.',
      directAnswer: 'Uncensored models remove arbitrary refusals.',
      updated: '2026-12-14',
      breadcrumb: 'What Is Uncensored AI',
    },
    body: '# What Is Uncensored AI?\n\nDetailed technical guide body.\n',
    catalog,
  });
  assert.doesNotMatch(subHtml, /data-uncensored-hub/);
  assert.match(subHtml, /class="seo-direct-answer"/);
  assert.match(subHtml, /class="seo-article"/);

  // Hero progressive disclosure unhides #seo-try-log and #seo-try-continue on submit
  const dom = makeFakeDom();
  dom.logEl.hidden = true;
  const continueEl = makeElement('a', { id: 'seo-try-continue', href: '/console/' });
  continueEl.hidden = true;
  const origQuery = dom.root.querySelector.bind(dom.root);
  dom.root.querySelector = (sel) => (sel === '#seo-try-continue' ? continueEl : origQuery(sel));

  initUncensoredTry({
    doc: dom.doc,
    getAuthMode: () => 'key',
    loadApiKey: () => 'mp_malibu_test',
    streamFn: async function* () {
      yield { type: 'done', content: 'Ready.' };
    },
  });
  assert.equal(continueEl.href, '/console/?model=glm-5.3-flash-uncensored');
  dom.inputEl.value = 'Test hero disclosure';
  dom.formEl.dispatchEvent({ type: 'submit', preventDefault() {} });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(dom.logEl.hidden, false);
  assert.equal(continueEl.hidden, false);

  // Quickstart tab switcher toggles aria-selected and hidden panels
  const tabCurl = makeElement('button', { 'data-uhub-tab': 'curl', 'aria-selected': 'true' });
  const tabSdk = makeElement('button', { 'data-uhub-tab': 'openai', 'aria-selected': 'false' });
  tabCurl.setAttribute = (k, v) => { tabCurl.attrs[k] = v; };
  tabSdk.setAttribute = (k, v) => { tabSdk.attrs[k] = v; };
  const panelCurl = makeElement('div', { 'data-uhub-panel': 'curl' });
  const panelSdk = makeElement('div', { 'data-uhub-panel': 'openai' });
  panelSdk.hidden = true;
  const tabsRoot = {
    dataset: {},
    querySelector: () => null,
    querySelectorAll: (sel) => (sel === '[data-uhub-tab]' ? [tabCurl, tabSdk] : (sel === '[data-uhub-panel]' ? [panelCurl, panelSdk] : [])),
  };
  initHubQuickstart({ doc: { querySelector: (sel) => (sel === '[data-uhub-tabs]' ? tabsRoot : null) } });
  tabSdk.dispatchEvent({ type: 'click' });
  assert.equal(tabSdk.getAttribute('aria-selected'), 'true');
  assert.equal(tabCurl.getAttribute('aria-selected'), 'false');
  assert.equal(panelCurl.hidden, true);
  assert.equal(panelSdk.hidden, false);
  assert.equal(tabSdk.getAttribute('tabindex'), '0');
  assert.equal(tabCurl.getAttribute('tabindex'), '-1');

  // Arrow keys move selection (wrapping) per the ARIA tabs pattern
  tabSdk.dispatchEvent({ type: 'keydown', key: 'ArrowRight', preventDefault() {} });
  assert.equal(tabCurl.getAttribute('aria-selected'), 'true');
  assert.equal(panelCurl.hidden, false);
  tabCurl.dispatchEvent({ type: 'keydown', key: 'End', preventDefault() {} });
  assert.equal(tabSdk.getAttribute('aria-selected'), 'true');
  assert.match(hubHtml, /role="tab"[^>]*tabindex="0"/);
});

test('hub models table never lists offline models under the "online and ready" claim', () => {
  const html = renderUncensoredTableHtml([
    { id: 'glm-5.3-flash-uncensored', name: 'GLM 5.3 Flash Uncensored', kind: 'uncensored', source: 'apple_silicon', status: 'busy' },
    { id: 'kimi-k3.1-pro-uncensored', name: 'Kimi K3.1 Pro Uncensored', kind: 'uncensored', source: 'router', status: 'off' },
  ]);
  assert.ok(html.includes('No uncensored models are live right now'));
  assert.ok(renderUncensoredTableHtml([]).includes('list unavailable'));
  assert.equal(html.includes('GLM 5.3 Flash Uncensored'), false);
});

test('hub "Free 1M/day" badge only marks free-pool (Apple Silicon, live, text) models', () => {
  const html = renderUncensoredTableHtml([
    { id: 'glm-5.3-flash-uncensored', name: 'GLM 5.3 Flash Uncensored', kind: 'uncensored', source: 'apple_silicon', modality: 'text', status: 'live', price: { prompt: '$0.096', completion: '$0.32' } },
    { id: 'pool-image-uncensored', name: 'Pool Image Uncensored', kind: 'uncensored', source: 'apple_silicon', modality: 'image', status: 'live' },
    { id: 'kimi-k3.1-pro-uncensored', name: 'Kimi K3.1 Pro Uncensored', kind: 'uncensored', source: 'router', modality: 'text', status: 'live' },
  ]);
  const rowFor = (name) => html.split('<tr ').find((r) => r.includes(name)) || '';
  assert.match(rowFor('GLM 5.3 Flash Uncensored'), /Free 1M\/day/);
  assert.doesNotMatch(rowFor('Pool Image Uncensored'), /Free 1M\/day/);
  assert.doesNotMatch(rowFor('Kimi K3.1 Pro Uncensored'), /Free 1M\/day/);
});

test('hub model links fall back to /models/ when the model is not in the catalog (including empty)', () => {
  assert.deepEqual(missingHubModelLinks([]), ['deepseek-v4.1-flash-uncensored', 'glm-5.3-flash-uncensored', 'kimi-k3.1-pro-uncensored', ...MEMBER_COVERED_MODELS.map((m) => m.slug)]);
  assert.equal(hubModelHref([], 'kimi-k3.1-pro-uncensored'), '/models/');
  assert.equal(hubModelHref([{ id: 'moonshotai/kimi-k3.1-pro-uncensored' }], 'kimi-k3.1-pro-uncensored'), '/models/kimi-k3.1-pro-uncensored/');
  assert.deepEqual(
    missingHubModelLinks([
      { id: 'deepseek-v4.1-flash-uncensored' },
      { id: 'zai-org/glm-5.3-flash-uncensored' },
      ...MEMBER_COVERED_MODELS.map((m) => ({ id: m.slug })),
    ]),
    ['kimi-k3.1-pro-uncensored'],
  );
});

test('spotlight Console deep link uses the catalog entry id', () => {
  const catalog = [{ id: 'deepseek-v4.1-flash-uncensored', name: 'DeepSeek V4.1 Flash Uncensored', kind: 'uncensored', source: 'router', status: 'live' }];
  const href = hubConsoleChatHref(catalog, 'deepseek-v4.1-flash-uncensored');
  assert.equal(href, '/console/?model=deepseek-v4.1-flash-uncensored');
  assert.equal(
    hubConsoleChatHref([{ id: 'deepseek/deepseek-v4.1-flash-uncensored' }], 'deepseek-v4.1-flash-uncensored'),
    '/console/?model=deepseek%2Fdeepseek-v4.1-flash-uncensored',
  );
  assert.equal(hubConsoleChatHref([], 'deepseek-v4.1-flash-uncensored'), '/console/?model=deepseek-v4.1-flash-uncensored');
});

test('spotlight context tile comes from the catalog entry and is omitted without one', () => {
  assert.equal(hubFlagshipContext([{ id: 'deepseek-v4.1-flash-uncensored', maxContextTokens: 1_048_576 }]), '1M');
  assert.equal(hubFlagshipContext([{ id: 'deepseek-v4.1-flash-uncensored', maxContextTokens: 262_144 }]), formatContextWindow(262_144));
  assert.equal(hubFlagshipContext([{ id: 'deepseek-v4.1-flash-uncensored' }]), null);
  assert.equal(hubFlagshipContext([]), null);

  // The spotlight sentence follows the same derived value (or drops the context claim).
  const render = (catalog) => renderSeoPageHtml({ shellHtml: readFileSync(join(ROOT, 'uncensored', 'shell', 'index.html'), 'utf8'), slug: 'index', meta: { title: 'Hub', description: 'd' }, body: '# Hub', catalog });
  const withCtx = render([{ id: 'deepseek-v4.1-flash-uncensored', name: 'DeepSeek', kind: 'uncensored', source: 'router', status: 'live', maxContextTokens: 262_144 }]);
  assert.ok(withCtx.includes(`Keep the full ${formatContextWindow(262_144)} context window`));
  assert.doesNotMatch(withCtx, /full 1M context/);
  // Covered models in the catalog link to their own page from the popover.
  const covered = render(MEMBER_COVERED_MODELS.map((m) => ({ id: m.slug, name: m.name })));
  for (const m of MEMBER_COVERED_MODELS) assert.ok(covered.includes(`<li><a href="/models/${m.slug}/">${m.name}</a></li>`));
  const noCtx = render([]);
  assert.doesNotMatch(noCtx, /context window on one/);
});

test('pickDemoReasoningEffort and renderInstantTryHtml emit lowest-latency reasoning_effort', () => {
  assert.equal(pickDemoReasoningEffort({ liveCaps: { supportedReasoningEfforts: ['none', 'low', 'medium'] } }), 'none');
  assert.equal(pickDemoReasoningEffort({ capabilities: { supported_reasoning_efforts: ['low', 'high'] } }), 'low');
  assert.equal(pickDemoReasoningEffort({ capabilities: { reasoning_efforts: ['medium', 'high'] } }), '');
  assert.equal(pickDemoReasoningEffort({}), '');

  const catalog = [
    {
      id: 'glm-5.3-flash-uncensored',
      name: 'GLM 5.3 Flash Uncensored',
      kind: 'uncensored',
      source: 'apple_silicon',
      status: 'live',
      liveCaps: { supportedReasoningEfforts: ['none', 'low', 'medium', 'high', 'max'] },
    },
    {
      id: 'plain-uncensored',
      name: 'Plain Uncensored',
      kind: 'uncensored',
      source: 'apple_silicon',
      status: 'live',
    },
  ];

  const pool = selectDemoPoolModels(catalog);
  assert.equal(pool[0].reasoningEffort, 'none');
  assert.equal(pool[1].reasoningEffort, '');

  for (const variant of ['hero', 'article']) {
    const html = renderInstantTryHtml(catalog, { variant });
    assert.match(html, /<option value="glm-5\.3-flash-uncensored" data-reasoning-effort="none" selected>/);
    assert.match(html, /<option value="plain-uncensored">/);
    assert.doesNotMatch(html, /<option value="plain-uncensored"[^>]*data-reasoning-effort/);
  }
});

test('initUncensoredTry forwards option reasoningEffort and shows Thinking... state cleanly', async () => {
  const dom = makeFakeDom({ withOptions: false });
  const optNone = makeElement('option', { value: 'glm-5.3-flash-uncensored', 'data-reasoning-effort': 'none' });
  optNone.value = 'glm-5.3-flash-uncensored';
  const optPlain = makeElement('option', { value: 'plain-uncensored' });
  optPlain.value = 'plain-uncensored';
  dom.modelEl.appendChild(optNone);
  dom.modelEl.appendChild(optPlain);

  const calls = [];
  let releaseDelta;
  const ctrl = initUncensoredTry({
    doc: dom.doc,
    getAuthMode: () => 'key',
    loadApiKey: () => 'mp_malibu_test',
    streamFn: async function* (args) {
      calls.push(args);
      if (args.model === 'glm-5.3-flash-uncensored') {
        yield { type: 'reasoning', text: 'Planning answer...' };
        await new Promise((resolve) => {
          releaseDelta = resolve;
        });
        yield { type: 'delta', text: 'Visible reply.' };
        yield { type: 'done', content: 'Visible reply.' };
      } else {
        yield { type: 'done', content: 'Plain reply.' };
      }
    },
  });

  dom.inputEl.value = 'hello';
  dom.formEl.dispatchEvent({ type: 'submit', preventDefault() {} });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(calls[0].reasoningEffort, 'none');
  assert.equal(dom.statusEl.textContent, 'Thinking...');
  assert.equal(dom.logEl.children[1].children[1].textContent, 'Thinking...');

  releaseDelta();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(dom.logEl.children[1].children[1].textContent, 'Visible reply.');
  assert.equal(ctrl.history[1].content, 'Visible reply.');

  // Selecting an option without data-reasoning-effort omits reasoningEffort
  dom.modelEl.value = 'plain-uncensored';
  dom.inputEl.value = 'second';
  dom.formEl.dispatchEvent({ type: 'submit', preventDefault() {} });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal('reasoningEffort' in calls[1], false);

  // Aborting during reasoning must not persist "Thinking..." in history
  const domAbort = makeFakeDom({ withOptions: false });
  const optAbort = makeElement('option', { value: 'glm-5.3-flash-uncensored' });
  optAbort.value = 'glm-5.3-flash-uncensored';
  domAbort.modelEl.appendChild(optAbort);
  const abortCtrl = initUncensoredTry({
    doc: domAbort.doc,
    getAuthMode: () => 'key',
    loadApiKey: () => 'mp_malibu_test',
    streamFn: async function* ({ signal }) {
      yield { type: 'reasoning', text: 'Internal thought' };
      await new Promise((_, reject) => {
        signal.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    },
  });
  domAbort.inputEl.value = 'Abort while thinking';
  domAbort.formEl.dispatchEvent({ type: 'submit', preventDefault() {} });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(domAbort.statusEl.textContent, 'Thinking...');
  domAbort.stopBtn.dispatchEvent({ type: 'click' });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(abortCtrl.history[1].content, '(Generation stopped.)');
});

test('console/api.js forwards reasoning_effort, normalizes CRLF SSE frames, and yields reasoning events without mutating visible content', () => {
  const apiSource = readFileSync(join(ROOT, 'console', 'api.js'), 'utf8');
  assert.match(apiSource, /if\s*\(effort\)\s*body\.reasoning_effort\s*=\s*effort;/);
  assert.match(apiSource, /buf\s*=\s*\(buf\s*\+\s*decoder\.decode\(value,\s*\{\s*stream:\s*!done\s*\}\)\)\.replace\(\/\\r\\n\/g,\s*'\\n'\);/);
  assert.match(apiSource, /buf\s*=\s*\(buf\s*\+\s*decoder\.decode\(\)\)\.replace\(\/\\r\\n\/g,\s*'\\n'\);/);
  const parseBlock = apiSource.match(/const parseSSEBuffer = function\* parseSSEBuffer\(\) \{[\s\S]*?\n  \};/)?.[0] || '';
  assert.match(parseBlock, /const reasoningText = delta\?\.reasoning_content \?\? delta\?\.reasoning;/);
  assert.match(parseBlock, /yield \{ type: 'reasoning', text: reasoningText \};/);
  const reasoningIdx = parseBlock.indexOf("yield { type: 'reasoning'");
  const contentIdx = parseBlock.indexOf('if (delta?.content)');
  assert.ok(reasoningIdx !== -1 && contentIdx !== -1 && reasoningIdx < contentIdx);
  const reasoningSection = parseBlock.slice(reasoningIdx, contentIdx);
  assert.doesNotMatch(reasoningSection, /\bcontent\s*\+=|\bfirstTokenAt\b|\blastTokenAt\b|\bthinkingFilter\b/);
});

test('buildPricingCatalog propagates /v1/models supported_reasoning_efforts into hero instant-try options', () => {
  const catalog = buildPricingCatalog({
    routability: {
      models: [
        {
          state: 'operational',
          model_id: 'glm-5.3-flash-uncensored',
          routable_provider_count: 2,
          serving_capable_provider_count: 2,
          slots_free: 2,
          slots_total: 4,
        },
        {
          state: 'operational',
          model_id: 'plain-apple-uncensored',
          routable_provider_count: 1,
          serving_capable_provider_count: 1,
          slots_free: 1,
          slots_total: 2,
        },
      ],
    },
    rateCard: {
      usd_per_million_credits: 1,
      rows: {
        'zai-org/glm-5.3-flash-uncensored': {
          prompt_rate_per_mtok: 96000,
          completion_rate_per_mtok: 320000,
        },
        'plain-apple-uncensored': {
          prompt_rate_per_mtok: 50000,
          completion_rate_per_mtok: 150000,
        },
      },
    },
    liveModels: {
      data: [
        {
          id: 'glm-5.3-flash-uncensored',
          name: 'GLM 5.3 Flash Uncensored',
          capabilities: {
            reasoning: true,
            supported_reasoning_efforts: ['none', 'low', 'medium', 'high', 'max'],
          },
        },
        {
          id: 'plain-apple-uncensored',
          name: 'Plain Apple Uncensored',
          capabilities: {
            reasoning: false,
          },
        },
      ],
    },
  });

  const glmEntry = catalog.find((m) => m.id === 'glm-5.3-flash-uncensored');
  assert.deepEqual(glmEntry?.liveCaps?.supportedReasoningEfforts, ['none', 'low', 'medium', 'high', 'max']);

  const pool = selectDemoPoolModels(catalog);
  assert.equal(pool.find((m) => m.id === 'glm-5.3-flash-uncensored')?.reasoningEffort, 'none');
  assert.equal(pool.find((m) => m.id === 'plain-apple-uncensored')?.reasoningEffort, '');

  const heroHtml = renderInstantTryHtml(catalog, { variant: 'hero' });
  assert.match(heroHtml, /<option value="glm-5\.3-flash-uncensored" data-reasoning-effort="none" selected>/);
  assert.doesNotMatch(heroHtml, /<option value="plain-apple-uncensored"[^>]*data-reasoning-effort/);
});

test('all other chatStream callers guard on event.type === delta so reasoning events are ignored', () => {
  for (const relPath of ['console/agent.js', 'console/index.html']) {
    const src = readFileSync(join(ROOT, relPath), 'utf8');
    const idx = src.indexOf('chatStream({');
    assert.ok(idx !== -1, `expected chatStream({ in ${relPath}`);
    const loopSlice = src.slice(idx, idx + 1200);
    assert.match(loopSlice, /event\.type\s*===\s*'delta'/);
    assert.doesNotMatch(loopSlice, /else\s*\{\s*[^}]*event\.text/);
  }
});

test('initUncensoredTry clears Thinking... with an explicit fallback when reasoning exhausts reply budget', async () => {
  // Case 1: reasoning events followed by done with empty content
  const domDone = makeFakeDom({ withOptions: false });
  const opt1 = makeElement('option', { value: 'glm-5.3-flash-uncensored' });
  opt1.value = 'glm-5.3-flash-uncensored';
  domDone.modelEl.appendChild(opt1);

  const ctrl1 = initUncensoredTry({
    doc: domDone.doc,
    getAuthMode: () => 'key',
    loadApiKey: () => 'mp_malibu_test',
    streamFn: async function* () {
      yield { type: 'reasoning', text: 'Internal thought 1 ' };
      yield { type: 'reasoning', text: 'Internal thought 2' };
      yield { type: 'done', content: '', usage: { completion_tokens: 768 } };
    },
  });

  domDone.inputEl.value = 'Long reasoning prompt';
  domDone.formEl.dispatchEvent({ type: 'submit', preventDefault() {} });
  await new Promise((r) => setTimeout(r, 15));

  const expectedFallback = '(Model spent its reply budget on internal reasoning before answering. Try a shorter prompt or open Console Chat.)';
  assert.equal(domDone.logEl.children[1].children[1].textContent, expectedFallback);
  assert.equal(domDone.statusEl.dataset.state, 'error');
  assert.match(domDone.statusEl.textContent, /^No visible reply returned/);
  assert.equal(ctrl1.history[1].content, expectedFallback);

  // Case 2: reasoning events without a done event
  const domNoDone = makeFakeDom({ withOptions: false });
  const opt2 = makeElement('option', { value: 'glm-5.3-flash-uncensored' });
  opt2.value = 'glm-5.3-flash-uncensored';
  domNoDone.modelEl.appendChild(opt2);

  const ctrl2 = initUncensoredTry({
    doc: domNoDone.doc,
    getAuthMode: () => 'key',
    loadApiKey: () => 'mp_malibu_test',
    streamFn: async function* () {
      yield { type: 'reasoning', text: 'Only reasoning' };
    },
  });

  domNoDone.inputEl.value = 'No done event';
  domNoDone.formEl.dispatchEvent({ type: 'submit', preventDefault() {} });
  await new Promise((r) => setTimeout(r, 15));

  assert.equal(domNoDone.logEl.children[1].children[1].textContent, expectedFallback);
  assert.equal(domNoDone.statusEl.dataset.state, 'error');
  assert.match(domNoDone.statusEl.textContent, /^No visible reply returned/);
  assert.equal(ctrl2.history[1].content, expectedFallback);
});
