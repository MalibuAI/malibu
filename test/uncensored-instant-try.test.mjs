import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  renderInstantTryHtml,
  renderSeoPageHtml,
  compileSeoPages,
} from '../scripts/build-seo.mjs';
import {
  classifyTryError,
  formatTryMetrics,
  initUncensoredTry,
  selectDemoPoolModels,
} from '../src/uncensored-try-helpers.mjs';
import { MODEL_CATALOG, buildPricingCatalog } from '../src/models-data.mjs';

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

  return { doc, root, modelEl, formEl, inputEl, sendBtn, stopBtn, logEl, statusEl, upgradeEl, chip1 };
}

test('selectDemoPoolModels whitelists real MODEL_CATALOG and buildPricingCatalog Apple Silicon pool entries and fails closed when empty', () => {
  const staticPool = selectDemoPoolModels(MODEL_CATALOG);
  assert.ok(staticPool.length > 0);
  for (const item of staticPool) {
    assert.doesNotMatch(item.id, /-tee$/i);
    assert.doesNotMatch(item.name, /\btee\b/i);
  }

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
        { id: 'deepseek-v4.1-flash-uncensored-tee', name: 'DeepSeek TEE', tee: true },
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

  // Unknown-source and router-source items are never included, and empty/all-off returns []
  const rejected = selectDemoPoolModels([
    { id: 'glm-5.3-uncensored', name: 'GLM 5.3 Uncensored', kind: 'uncensored', tee: false, source: 'router', status: 'live' },
    { id: 'unknown-slug', name: 'Unknown', kind: 'uncensored', tee: false, status: 'live' },
    { id: 'minimax-m3.1-flash-abliterated', name: 'MiniMax Off', kind: 'uncensored', tee: false, source: 'apple_silicon', status: 'off' },
  ]);
  assert.deepEqual(rejected, []);

  const offlineHtml = renderInstantTryHtml([]);
  assert.match(offlineHtml, /data-demo-unavailable="true"/);
  assert.match(offlineHtml, /id="seo-try-send"[^>]*disabled/);
});

test('classifyTryError maps demo quota exhaustion and routed-model blocks to upgrade CTA', () => {
  const quota = classifyTryError({ code: 'quota_exhausted', status: 402, message: 'limit reached' });
  assert.equal(quota.showUpgradeCta, true);
  assert.match(quota.message, /1,000,000 daily tokens/i);

  const routed = classifyTryError({ code: 'routed_model_demo_forbidden', status: 403 });
  assert.equal(routed.showUpgradeCta, true);

  const offline = classifyTryError({ code: 'model_offline', status: 503 });
  assert.equal(offline.showUpgradeCta, false);
});

test('formatTryMetrics formats TTFT, output tokens, and decode speed cleanly', () => {
  const formatted = formatTryMetrics({
    ttftMs: 420,
    usage: { completion_tokens: 60, prompt_tokens: 12 },
    timing: { decodeMs: 1000 },
  });
  assert.equal(formatted, 'First token 420ms | 60 output tokens | 60 tok/s');
});

test('uncensored/shell/index.html loads nav.js and uncensored-try.js, and build-seo expands live:instant-try in HTML and .md twins', () => {
  const shellHtml = readFileSync(join(ROOT, 'uncensored', 'shell', 'index.html'), 'utf8');
  assert.match(shellHtml, /<script type="module" src="\/src\/nav\.js"><\/script>/);
  assert.match(shellHtml, /<script type="module" src="\/src\/uncensored-try\.js"><\/script>/);

  const entrySource = readFileSync(join(ROOT, 'src', 'uncensored-try.js'), 'utf8');
  assert.match(entrySource, /import\s*\{\s*authMode\s*,\s*chatStream\s*,\s*loadKey\s*\}\s*from\s*'\.\.\/console\/api\.js'/);
  assert.match(entrySource, /import\s*\{\s*initUncensoredTry\s*\}\s*from\s*'\.\/uncensored-try-helpers\.mjs'/);

  const widgetHtml = renderInstantTryHtml([
    { id: 'glm-5.3-flash-uncensored', name: 'GLM 5.3 Flash Uncensored', kind: 'uncensored', source: 'apple_silicon', status: 'live' },
  ]);
  assert.match(widgetHtml, /id="instant-try"/);
  assert.match(widgetHtml, /data-instant-try/);
  assert.match(widgetHtml, /id="seo-try-model"/);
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

test('initUncensoredTry does not auto-mint on load, streams starter chips, supports abort, and surfaces upgrade CTA on quota error', async () => {
  let streamCalls = 0;
  const dom = makeFakeDom({ withOptions: false });

  const ctrl = initUncensoredTry({
    doc: dom.doc,
    getAuthMode: () => 'anonymous',
    loadApiKey: () => '',
    catalog: [
      { id: 'glm-5.3-flash-uncensored', name: 'GLM 5.3 Flash Uncensored', kind: 'uncensored', source: 'apple_silicon', status: 'live' },
    ],
    streamFn: async function* ({ model, messages }) {
      streamCalls += 1;
      assert.equal(model, 'glm-5.3-flash-uncensored');
      assert.equal(messages.length, 1);
      yield { type: 'delta', text: 'Nginx ' };
      yield { type: 'delta', text: '<script>safe</script>' };
      yield { type: 'done', content: 'Nginx <script>safe</script>', usage: { completion_tokens: 12 }, timing: { decodeMs: 250 } };
    },
  });

  assert.equal(streamCalls, 0);
  assert.equal(dom.modelEl.options.length, 1);

  dom.chip1.dispatchEvent({ type: 'click' });
  await new Promise((r) => setTimeout(r, 15));

  assert.equal(streamCalls, 1);
  assert.equal(dom.logEl.children.length, 2);
  assert.equal(dom.logEl.children[1].children[1].textContent, 'Nginx <script>safe</script>');
  assert.match(dom.statusEl.textContent, /12 output tokens/);
  assert.equal(ctrl.history.length, 2);

  // Stop button aborts active AbortController stream, resets UI, and preserves stopped turn in history
  const domAbort = makeFakeDom();
  const abortCtrl = initUncensoredTry({
    doc: domAbort.doc,
    getAuthMode: () => 'anonymous',
    loadApiKey: () => '',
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

  // Quota failure highlights /console/keys/ CTA
  const domQuota = makeFakeDom();
  initUncensoredTry({
    doc: domQuota.doc,
    getAuthMode: () => 'anonymous',
    loadApiKey: () => '',
    streamFn: async function* () {
      const err = new Error('Quota reached');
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
});
