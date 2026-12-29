import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as helpers from '../console/account-deletion.mjs';

const TICKET = `madt_${'a'.repeat(64)}`;
const file = await readFile(new URL('../console/views/account-deletion-panel.js', import.meta.url), 'utf8');
const source = file
  .replace(/^import \{[\s\S]*?\} from '[^']+';\n/gm, '')
  .replace('export function mountAccountDeletion', 'function mountAccountDeletion');

function storage() {
  const m = new Map();
  return {
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

function element() {
  const handlers = {};
  return {
    hidden: false, value: '', checked: false, disabled: false, textContent: '', innerHTML: '', children: [],
    addEventListener: (type, fn) => { handlers[type] = fn; },
    fire: (type) => handlers[type]({ preventDefault() {} }),
    append(...c) { this.children.push(...c); },
    replaceChildren(...c) { this.children = c; },
    focus() {},
    scrollIntoView() {},
  };
}

const refuse = (code, status = 403) => { throw Object.assign(new Error(code), { status, body: { error: { code } } }); };
const settle = () => new Promise((r) => { setTimeout(r, 5); });

// Mounts the panel with a proven sign-in. It only looks up its own
// [data-del-…] elements, so a small stand-in for the page is enough.
async function mount(t, { preview = {}, remove }) {
  const saved = ['localStorage', 'sessionStorage', 'document', 'location'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  t.after(() => {
    for (const [k, d] of saved) {
      if (d) Object.defineProperty(globalThis, k, d);
      else delete globalThis[k];
    }
  });
  const set = (k, value) => Object.defineProperty(globalThis, k, { configurable: true, writable: true, value });
  set('localStorage', storage());
  set('sessionStorage', storage());
  set('document', { createElement: element });
  const page = { left: '', sent: [], preview: { unspent_balance: '4.50', blockers: [], sign_in_methods: ['github'], ...preview } };
  set('location', { replace: (url) => { page.left = url; }, assign() {} });
  localStorage.setItem('malibu.mp.key', 'key-a');
  localStorage.setItem('malibu.threads', 'chats');
  helpers.saveDeleteTicket(TICKET);

  const els = new Map();
  let markup = '';
  page.$ = (name) => {
    assert.match(markup, new RegExp(`data-del-${name}[ >]`), `the panel has no ${name} element`);
    if (!els.has(name)) els.set(name, element());
    return els.get(name);
  };
  const panel = { ...element(), querySelector: (s) => page.$(s.match(/data-del-([a-z-]+)/)[1]) };
  const root = { children: [], insertAdjacentHTML: (_, html) => { markup = html; }, querySelector: () => panel };
  const deps = {
    ...helpers,
    OAUTH_ORIGIN: 'https://api.malibu.tech', authCallbackUrl: () => 'https://malibu.tech/cb',
    loadKey: () => localStorage.getItem('malibu.mp.key') || '',
    getAccountDeletion: async () => (page.onCheck?.(), page.preview) || refuse('account_deleted'),
    deleteAccount: async (...args) => { page.sent.push(args); return remove(page); },
    discoverWalletProviders: async () => ({ detected: [] }),
  };
  new Function(...Object.keys(deps), `${source}\nreturn mountAccountDeletion;`)(...Object.values(deps))(root);
  await settle();
  page.confirm = async () => {
    page.$('word').value = 'DELETE';
    page.$('word').fire('input');
    page.$('form').fire('submit');
    await settle();
  };
  return page;
}

const status = (page) => page.$('status').textContent;

test('a finished deletion clears this browser and reloads', async (t) => {
  const page = await mount(t, { remove: () => ({ status: 'deleted' }) });
  assert.equal(page.$('submit').disabled, true, 'nothing is typed yet');
  await page.confirm();
  assert.equal(page.sent[0][0], TICKET);
  assert.equal(page.left, helpers.DELETE_RETURN_URL);
  assert.equal(localStorage.length, 0);
  assert.equal(helpers.takeDeletedNotice(), 'deleted');
});

test('an account that signed in meanwhile keeps its key and chats', async (t) => {
  for (const [outcome, text] of [['deleted', /not changed\. Chats saved in this browser are still here/], ['needs_support', /support team has been told.*still here/]]) {
    const page = await mount(t, { remove: () => { localStorage.setItem('malibu.mp.key', 'key-b'); return { status: outcome }; } });
    await page.confirm();
    assert.equal(page.left, '');
    assert.equal(localStorage.getItem('malibu.mp.key'), 'key-b');
    assert.equal(localStorage.getItem('malibu.threads'), 'chats');
    assert.equal(helpers.loadDeleteTicket(), '');
    assert.match(status(page), text);
  }
});

test('a new key of the deleted account is cleared with it', async (t) => {
  const page = await mount(t, {
    remove: (p) => { localStorage.setItem('malibu.mp.key', 'key-a2'); p.preview = null; return { status: 'deleted' }; },
  });
  await page.confirm();
  assert.equal(page.left, helpers.DELETE_RETURN_URL);
  assert.equal(localStorage.length, 0);
});

test('a sign-in during that check keeps its key and chats', async (t) => {
  const page = await mount(t, {
    remove: (p) => { localStorage.setItem('malibu.mp.key', 'key-a2'); p.preview = null; p.onCheck = () => localStorage.setItem('malibu.mp.key', 'key-c'); return { status: 'deleted' }; },
  });
  await page.confirm();
  assert.equal(page.left, '');
  assert.equal(localStorage.getItem('malibu.mp.key'), 'key-c');
  assert.equal(localStorage.getItem('malibu.threads'), 'chats');
});

test('every name the panel imports exists', async () => {
  const imports = [...file.matchAll(/^import \{([\s\S]*?)\} from '([^']+)';/gm)];
  assert.equal(imports.length, 4);
  for (const [, names, path] of imports) {
    const module = await readFile(new URL(path, new URL('../console/views/', import.meta.url)), 'utf8');
    for (const name of names.split(',').map((n) => n.trim()).filter(Boolean)) {
      assert.match(module, new RegExp(`export (async function|function|const) ${name}\\b`), `${path} exports ${name}`);
    }
  }
});

test('an account switched before the click sends nothing', async (t) => {
  const page = await mount(t, { remove: () => ({ status: 'deleted' }) });
  localStorage.setItem('malibu.mp.key', 'key-b');
  await page.confirm();
  assert.equal(page.sent.length, 0);
  assert.equal(page.$('body').hidden, true);
  assert.match(status(page), /Nothing was deleted/);
});

test('changed losses are shown again and need a new confirmation', async (t) => {
  const page = await mount(t, {
    preview: { affiliate_unpaid: '3.20', blockers: ['affiliate_earnings_unpaid'] },
    remove: (p) => { p.preview = { ...p.preview, affiliate_unpaid: '950.00' }; refuse('account_deletion_changed', 409); },
  });
  page.$('waive').checked = true;
  await page.confirm();
  assert.equal(page.sent[0][2], '3.20');
  assert.match(page.$('waive-text').textContent, /\$950\.00/);
  assert.equal(page.$('waive').checked, false);
  assert.equal(page.$('word').value, '');
  assert.equal(page.$('submit').disabled, true);
  assert.match(status(page), /more to lose/);
});

test('only a real answer counts as deleted', async (t) => {
  for (const [fail, text] of [
    [() => refuse('api_key_revoked'), /Nothing was deleted/],
    [() => refuse('account_deletion_unknown', 503), /could not check/],
    [() => refuse('something_new', 500), /could not check/],
    [() => { throw new TypeError('network'); }, /no answer/],
  ]) {
    const page = await mount(t, { remove: fail });
    await page.confirm();
    assert.equal(page.left, '');
    assert.equal(localStorage.getItem('malibu.threads'), 'chats');
    assert.match(status(page), text);
  }
  const page = await mount(t, { remove: () => refuse('account_deleted') });
  await page.confirm();
  assert.equal(page.left, helpers.DELETE_RETURN_URL, 'an earlier answer was lost');
});
