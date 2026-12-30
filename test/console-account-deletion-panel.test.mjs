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
async function mount(t, { preview = {}, remove, survey = () => ({ deleted: false }) }) {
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
  const page = { left: '', sent: [], surveyKeys: [], preview: { unspent_balance: '4.50', blockers: [], sign_in_methods: ['github'], ...preview } };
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
    WALLET_AUTH_DOMAIN: 'malibu.tech',
    loadKey: () => localStorage.getItem('malibu.mp.key') || '',
    getAccountDeletion: async (...args) => (page.onCheck?.(...args), page.preview) || refuse('account_deleted'),
    deleteSurveyAnswers: async (key) => { page.surveyKeys.push(key); return survey(page); },
    deleteAccount: async (...args) => { page.sent.push(args); return remove(page); },
    createDeletionWalletChallenge: async (...args) => page.challenge?.(...args) || {},
    verifyDeletionWallet: async (...args) => page.verifyWallet?.(...args) || {},
    connectWalletAccount: async (...args) => page.connectWallet?.(...args) || { chain: 'evm', address: '0xabc' },
    signChallengeWithWallet: async (...args) => page.signWallet?.(...args) || '0xsig',
    discoverWalletProviders: async () => ({ detected: page.wallets || [] }),
  };
  page.dispose = new Function(...Object.keys(deps), `${source}\nreturn mountAccountDeletion;`)(...Object.values(deps))(root);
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

test('survey answers go first, and the account stays when they cannot be removed', async (t) => {
  const order = [];
  const page = await mount(t, { survey: () => order.push('survey'), remove: () => { order.push('account'); return { status: 'deleted' }; } });
  await page.confirm();
  assert.deepEqual(order, ['survey', 'account']);
  assert.deepEqual(page.surveyKeys, ['key-a']);

  const down = await mount(t, { survey: () => { throw Object.assign(new Error('down'), { code: 'survey_unavailable' }); }, remove: () => ({ status: 'deleted' }) });
  await down.confirm();
  assert.equal(down.sent.length, 0);
  assert.equal(down.left, '');
  assert.equal(localStorage.getItem('malibu.mp.key'), 'key-a');
  assert.equal(down.$('submit').disabled, false, 'the owner can try again');
  assert.match(status(down), /your account was not deleted/);

  // Refused after the answers are gone: do not claim that nothing was deleted.
  const refused = await mount(t, { survey: () => ({ deleted: true }), remove: () => refuse('deletion_sign_in_required') });
  await refused.confirm();
  assert.match(status(refused), /Your account was not deleted, but your survey answers were\./);
  assert.doesNotMatch(status(refused), /Nothing was deleted/);

  // The key of an account that is already deleted is refused.
  const gone = await mount(t, { survey: () => { throw Object.assign(new Error('refused'), { code: 'sign_in_required' }); }, remove: () => refuse('account_deleted') });
  await gone.confirm();
  assert.equal(gone.left, helpers.DELETE_RETURN_URL);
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

test('unexpected 200 responses do not clear this browser or report deletion', async (t) => {
  for (const body of [{}, { status: '' }, { status: 'failed' }, { status: 'error' }, null]) {
    const page = await mount(t, { remove: () => body });
    await page.confirm();
    assert.equal(page.left, '');
    assert.equal(localStorage.getItem('malibu.mp.key'), 'key-a');
    assert.equal(localStorage.getItem('malibu.threads'), 'chats');
    assert.match(status(page), /could not check/);
  }
});

test('codeless 5xx and 429 and coded 404 are reported accurately', async (t) => {
  for (const [errStatus, code, re] of [
    [502, '', /could not check/],
    [429, '', /Too many attempts/],
    [404, 'deletion_account_not_found', /does not belong to a Malibu account/],
  ]) {
    const page = await mount(t, { remove: () => refuse(code, errStatus) });
    await page.confirm();
    assert.match(status(page), re);
  }
  const page404 = await mount(t, { remove: () => refuse('', 404) });
  await page404.confirm();
  assert.match(page404.$('status').innerHTML, /not available here yet/);
});

test('failed refresh after 409 leaves submit disabled', async (t) => {
  const page = await mount(t, {
    remove: (p) => {
      p.onCheck = () => { throw Object.assign(new Error('down'), { status: 503, body: {} }); };
      refuse('account_deletion_changed', 409);
    },
  });
  await page.confirm();
  assert.equal(page.$('submit').disabled, true);
  assert.match(status(page), /could not check/);
});

test('malformed wallet challenge or ticket fails closed with accurate copy', async (t) => {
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
  set('location', { replace() {}, assign() {} });
  localStorage.setItem('malibu.mp.key', 'key-a');
  const els = new Map();
  let markup = '';
  const $ = (name) => {
    if (!els.has(name)) els.set(name, element());
    return els.get(name);
  };
  const panel = { ...element(), querySelector: (s) => $(s.match(/data-del-([a-z-]+)/)[1]) };
  const root = { children: [], insertAdjacentHTML: (_, html) => { markup = html; }, querySelector: () => panel };
  let signed = 0;
  let challengeResp = { nonce: 'n1', message: 'msg', domain: 'evil.example', chain: 'evm', address: '0xabc' };
  let verifyResp = { ticket: 'not-a-ticket' };
  let switchOnConnect = false;
  let challengeCalls = 0;
  const deps = {
    ...helpers,
    OAUTH_ORIGIN: 'https://api.malibu.tech', authCallbackUrl: () => 'https://malibu.tech/cb',
    WALLET_AUTH_DOMAIN: 'malibu.tech',
    loadKey: () => localStorage.getItem('malibu.mp.key') || '',
    getAccountDeletion: async () => ({ unspent_balance: '0', blockers: [], sign_in_methods: ['evm'] }),
    deleteSurveyAnswers: async () => ({ deleted: false }),
    deleteAccount: async () => ({ status: 'deleted' }),
    createDeletionWalletChallenge: async () => { challengeCalls += 1; return challengeResp; },
    verifyDeletionWallet: async () => verifyResp,
    connectWalletAccount: async () => {
      if (switchOnConnect) localStorage.setItem('malibu.mp.key', 'key-b');
      return { chain: 'evm', address: '0xabc' };
    },
    signChallengeWithWallet: async () => { signed += 1; return '0xsig'; },
    discoverWalletProviders: async () => ({ detected: [{ name: 'MetaMask', chain: 'evm' }] }),
  };
  const dispose = new Function(...Object.keys(deps), `${source}\nreturn mountAccountDeletion;`)(...Object.values(deps))(root);
  assert.match(markup, /data-del-providers/);
  $('open').fire('click');
  await settle();
  const walletBtn = $('providers').children[0];
  walletBtn.fire('click');
  await settle();
  assert.equal(signed, 0);
  assert.match($('status').textContent, /unexpected response/);

  challengeResp = { nonce: 'n1', message: 'msg', domain: 'malibu.tech', chain: 'evm', address: '0xabc' };
  walletBtn.fire('click');
  await settle();
  assert.equal(signed, 1);
  assert.match($('status').textContent, /valid ticket/);
  assert.doesNotMatch($('status').textContent, /blocks site data/);

  const before = challengeCalls;
  switchOnConnect = true;
  walletBtn.fire('click');
  await settle();
  assert.equal(challengeCalls, before, 'account switched during wallet connect must not request challenge');
  assert.match($('status').textContent, /sign-in in this browser changed/);
  dispose();
});

test('oauth button ignores clicks after account switch', async (t) => {
  const page = await mount(t, { preview: { sign_in_methods: ['github'] }, remove: () => ({ status: 'deleted' }) });
  let assigned = '';
  globalThis.location.assign = (u) => { assigned = u; };
  helpers.clearDeleteTicket();
  page.$('open').fire('click');
  await settle();
  const ghBtn = page.$('providers').children[0];
  localStorage.setItem('malibu.mp.key', 'key-b');
  ghBtn.fire('click');
  await settle();
  assert.equal(assigned, '');
  assert.match(status(page), /sign-in in this browser changed/);
});
