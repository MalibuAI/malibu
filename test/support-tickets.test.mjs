import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { looksLikeSecret, redactSupportSecrets, REDACTED_MARKER } from '../src/support-redact.mjs';
import {
  createSupportChatDrawer,
  initConsoleSupportChat,
  loadStoredVisitorThread,
  openConsoleSupportChat,
  saveStoredVisitorThread,
} from '../src/support-chat-drawer.mjs';
import {
  CATEGORIES,
  formatRoleLabel,
  formatStamp,
  renderSignedOutTicketsHtml,
  renderTicketMessageHtml,
  renderTicketRowHtml,
  statusBadgeClass,
} from '../console/views/tickets-helpers.mjs';
import { railTarget } from '../console/workspace-groups.mjs';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

test('client-side secret redaction catches keys, bearer tokens, visitor tokens, and truncated PEM', () => {
  const sample = [
    'api mp_secretkey1234567890',
    'wallet mps_walletsecret12345678',
    'openai sk-1234567890abcdefghij',
    'visitor sv_0123456789abcdef0123456789abcdef',
    'Authorization: Bearer abcdef1234567890',
    'x-api-key: someapikeyvalue123',
    '-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG',
  ].join('\n');

  assert.equal(looksLikeSecret(sample), true);
  const { text, redacted } = redactSupportSecrets(sample);
  assert.equal(redacted, true);
  assert.ok(text.includes(REDACTED_MARKER));
  for (const leak of [
    'mp_secretkey1234567890',
    'mps_walletsecret12345678',
    'sk-1234567890abcdefghij',
    'sv_0123456789abcdef0123456789abcdef',
    'abcdef1234567890',
    'someapikeyvalue123',
    'MIIEvQIBADANBgkqhkiG',
  ]) {
    assert.equal(text.includes(leak), false, `secret leaked: ${leak}`);
  }
  assert.equal(looksLikeSecret('How do I connect Claude Code?'), false);

  const prefixed = redactSupportSecrets('sent (bearer 1234567890abcdef123456)');
  assert.equal(prefixed.redacted, true);
  assert.equal(prefixed.text, `sent (${REDACTED_MARKER})`);
});

test('visitor thread storage helper persists and clears anonymous thread safely', () => {
  const map = new Map();
  const store = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
  };
  assert.equal(loadStoredVisitorThread(store), null);
  saveStoredVisitorThread({ ticketId: 'tkt_1', visitorToken: 'sv_abc', email: '' }, store);
  assert.deepEqual(loadStoredVisitorThread(store), { ticketId: 'tkt_1', visitorToken: 'sv_abc', email: '' });
  saveStoredVisitorThread(null, store);
  assert.equal(loadStoredVisitorThread(store), null);
});

test('tickets view escapes XSS payloads and renders safe status/role labels', async () => {
  const row = renderTicketRowHtml({
    ticket_id: 'tkt_"><img src=x onerror=alert(1)>',
    category: 'api_error',
    channel: 'console_ticket',
    subject: '<script>alert(1)</script>',
    status: 'escalated',
    message_count: 2,
    updated_at: '2026-12-19T10:00:00Z',
  }, esc);
  assert.equal(row.includes('<script>'), false);
  assert.equal(row.includes('<img src=x'), false);
  assert.ok(row.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(row.includes('With a human'));
  assert.equal(statusBadgeClass('escalated'), 'ticket-status is-escalated');

  const msg = renderTicketMessageHtml({
    sender_role: 'operator',
    sender_label: '<b>Staff</b>',
    body: '<svg onload=alert(1)>hello</svg>',
    created_at: '2026-12-19T10:01:00Z',
  }, esc);
  assert.equal(msg.includes('<svg'), false);
  assert.equal(msg.includes('<b>Staff</b>'), false);
  assert.ok(msg.includes('&lt;svg onload=alert(1)&gt;hello&lt;/svg&gt;'));
  assert.equal(formatRoleLabel({ sender_role: 'user' }), 'You');
  assert.equal(formatRoleLabel({ sender_role: 'approver' }), 'Malibu Support');
  const approverMsg = renderTicketMessageHtml({
    sender_role: 'approver',
    body: 'Human follow-up.',
    created_at: '2026-12-19T10:02:00Z',
  }, esc);
  assert.ok(approverMsg.includes('is-operator'));
  assert.ok(approverMsg.includes('Malibu Support'));

  const drawerSrc = await readFile(new URL('../src/support-chat-drawer.mjs', import.meta.url), 'utf8');
  assert.match(drawerSrc, /sender_role === 'operator' \|\| msg\?\.sender_role === 'approver'/);
  assert.match(drawerSrc, /msg\.sender_role === 'operator' \|\| msg\.sender_role === 'approver'/);

  const signedOut = renderSignedOutTicketsHtml(esc);
  assert.ok(signedOut.includes('Open live chat'));
  assert.ok(signedOut.includes('data-signin'));
});

test('tickets and support routes are registered in workspace.js, vite.config.js, and redirect cleanly', async () => {
  const ws = await readFile(new URL('../console/workspace.js', import.meta.url), 'utf8');
  assert.match(ws, /import \* as tickets from '\.\/views\/tickets\.js'/);
  assert.match(ws, /^\s*tickets,/m);
  assert.match(ws, /^\s*support:\s*tickets,/m);

  const vite = await readFile(new URL('../vite.config.js', import.meta.url), 'utf8');
  assert.ok(vite.includes("'console/tickets/index.html'"));
  assert.ok(vite.includes("'console/support/index.html'"));

  for (const dir of ['tickets', 'support']) {
    const html = await readFile(new URL(`../console/${dir}/index.html`, import.meta.url), 'utf8');
    assert.match(html, /params\.set\('view', 'tickets'\)/);
  }

  assert.equal(railTarget('tickets'), 'tickets');
  assert.equal(railTarget('support'), 'tickets');

  const consoleCss = await readFile(new URL('../console/console.css', import.meta.url), 'utf8');
  assert.ok(consoleCss.includes('@import url("../src/brand.css");'));
  assert.equal(consoleCss.includes('support-chat.css";'), false, 'avoid duplicate support-chat.css import');
  const brandCss = await readFile(new URL('../src/brand.css', import.meta.url), 'utf8');
  assert.ok(brandCss.includes('@import url("./support-chat.css");'));

  assert.match(ws, /const viewParam = params\.get\('view'\);/);
  const apiJs = await readFile(new URL('../console/api.js', import.meta.url), 'utf8');
  assert.match(apiJs, /const KEY_STORAGE = 'malibu\.mp\.key';/);

  assert.equal(formatStamp('not-a-date'), '');
  assert.equal(formatStamp(''), '');
});

test('support client documents email-only capture and grouped resolved status contracts', async () => {
  const drawerSrc = await readFile(new URL('../src/support-chat-drawer.mjs', import.meta.url), 'utf8');
  assert.match(drawerSrc, /\/v1\/support\/chat\/\$\{encodeURIComponent\(visitorThread\.ticketId\)\}\/messages/);
  assert.match(drawerSrc, /body:\s*\{\s*email\s*\}/);
  assert.equal(drawerSrc.includes('malibu.mp.key'), false, 'public drawer must not read Console key from storage');
  assert.equal(CATEGORIES.some(([id]) => id === 'general'), true, 'CATEGORIES must include general');

  const ticketsSrc = await readFile(new URL('../console/views/tickets.js', import.meta.url), 'utf8');
  assert.match(ticketsSrc, /data-tab="active">Active</);
  assert.match(ticketsSrc, /data-tab="resolved">Resolved &amp; Closed</);
  assert.match(ticketsSrc, /listTickets\(\{\s*status:\s*activeTab\s*\}\)/);

  const vercel = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.equal(
    vercel.rewrites.some((r) => r.source === '/api/mp/:path*' && r.destination === 'https://api.malibu.tech/:path*'),
    true,
    'vercel.json must rewrite /api/mp/:path* to https://api.malibu.tech/:path*',
  );
});

function makeFakeDom() {
  const makeNode = (tag) => ({
    tag,
    className: '',
    textContent: '',
    innerHTML: '',
    value: '',
    type: '',
    hidden: false,
    disabled: false,
    children: [],
    style: {},
    classList: { add() {}, remove() {}, toggle() {} },
    setAttribute() {},
    addEventListener() {},
    appendChild(child) { this.children.push(child); return child; },
    focus() {},
    querySelector() { return null; },
    scrollHeight: 0,
    scrollTop: 0,
    clientHeight: 100,
  });
  const body = makeNode('body');
  const doc = {
    body,
    activeElement: body,
    createElement: (tag) => makeNode(tag),
    querySelector: () => null,
    addEventListener() {},
  };
  return doc;
}

test('public drawer stays anonymous even with Console key in localStorage; Console drawer claims stored thread', async () => {
  const map = new Map([
    ['malibu.mp.key', 'key_should_not_be_read_by_public_drawer'],
    ['malibu.support.visitor_thread', JSON.stringify({ ticketId: 'tkt_vis_9', visitorToken: 'tok_visitor_demo', email: '' })],
  ]);
  const storage = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
  };
  const win = { localStorage: storage, location: { pathname: '/pricing' }, setTimeout: () => 0, clearTimeout: () => {} };

  const publicCalls = [];
  const pubDrawer = createSupportChatDrawer({
    win,
    doc: makeFakeDom(),
    fetchImpl: async (url, init) => {
      publicCalls.push({ url, headers: init?.headers || {} });
      return { ok: true, json: async () => ({ ticket: { ticket_id: 'tkt_vis_9', status: 'open' }, messages: [] }) };
    },
  });
  await pubDrawer.open();
  assert.equal(publicCalls.length, 1);
  assert.equal(publicCalls[0].url, '/api/mp/v1/support/chat/tkt_vis_9');
  assert.equal(publicCalls[0].headers.Authorization, undefined);
  assert.equal(publicCalls[0].headers['X-Support-Visitor-Token'], 'tok_visitor_demo');
  pubDrawer.close();

  const consoleCalls = [];
  let activeKey = 'key_console_demo';
  const consoleDrawer = createSupportChatDrawer({
    win,
    doc: makeFakeDom(),
    isConsole: true,
    getApiKey: () => activeKey,
    fetchImpl: async (url, init) => {
      consoleCalls.push({ url, method: init?.method || 'GET', headers: init?.headers || {}, body: init?.body });
      if (url === '/api/mp/v1/tickets/claim') {
        return { ok: true, json: async () => ({ ticket: { ticket_id: 'tkt_vis_9', status: 'open' } }) };
      }
      return { ok: true, json: async () => ({ ticket: { ticket_id: 'tkt_vis_9', status: 'open' }, messages: [] }) };
    },
  });
  await consoleDrawer.open();
  assert.equal(consoleCalls[0].url, '/api/mp/v1/tickets/claim');
  assert.equal(consoleCalls[0].method, 'POST');
  assert.equal(consoleCalls[0].headers.Authorization, 'Bearer key_console_demo');
  assert.equal(consoleCalls[0].headers['X-Support-Visitor-Token'], 'tok_visitor_demo');
  assert.equal(loadStoredVisitorThread(storage), null);
  consoleDrawer.close();

  // Signing out clears account ticket state so the next anonymous session never fetches it.
  activeKey = '';
  const callsBeforeSignOutOpen = consoleCalls.length;
  await consoleDrawer.open();
  assert.equal(consoleCalls.length, callsBeforeSignOutOpen);
  consoleDrawer.close();

  // In-flight refresh resolving after sign-out is dropped by stateGen.
  let resolveInFlight;
  let raceKey = 'key_race_demo';
  const raceDoc = makeFakeDom();
  const raceDrawer = createSupportChatDrawer({
    win: { localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, location: { pathname: '/console/' }, setTimeout: () => 0, clearTimeout: () => {} },
    doc: raceDoc,
    isConsole: true,
    getApiKey: () => raceKey,
    fetchImpl: () => new Promise((resolve) => { resolveInFlight = resolve; }),
  });
  await raceDrawer.open();
  const refreshPromise = raceDrawer.refresh();
  raceKey = '';
  await raceDrawer.open();
  if (resolveInFlight) {
    resolveInFlight({ ok: true, json: async () => ({ ticket: { ticket_id: 'tkt_stale', status: 'open' }, messages: [{ sender_role: 'agent', body: 'stale' }] }) });
  }
  await refreshPromise;
  const collectText = (n) => [n.textContent || '', ...(n.children || []).flatMap(collectText)];
  assert.equal(collectText(raceDoc.body).some((s) => s.includes('stale')), false, 'stale response must be dropped after sign-out');
  raceDrawer.close();
});

test('Console support chat mounts no floating button and opens via openConsoleSupportChat', async () => {
  const doc = makeFakeDom();
  const win = {
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: { pathname: '/console/' },
    setTimeout: () => 0,
    clearTimeout: () => {},
  };
  const instance = initConsoleSupportChat({
    win,
    doc,
    getApiKey: () => '',
    fetchImpl: async () => ({ ok: true, json: async () => ({}) }),
  });
  assert.ok(instance && instance.drawer);
  assert.equal(instance.button, undefined);
  assert.equal(doc.body.children.some((n) => n.className === 'console-support-fab'), false);
  assert.equal(openConsoleSupportChat({ doc }), true);
  assert.equal(instance.drawer.isOpen(), true);
  instance.drawer.close();

  // Verify pre-initialized singleton honors updated getApiKey, onOpenTickets, and triggerEl.
  const openedUrls = [];
  let updatedOpenedId = null;
  let triggerFocused = false;
  const triggerBtn = { focus() { triggerFocused = true; } };
  const doc2 = makeFakeDom();
  const map2 = new Map([
    ['malibu.support.visitor_thread', JSON.stringify({ ticketId: 'tkt_new', visitorToken: 'tok_v2', email: '' })],
  ]);
  const win2 = {
    localStorage: { getItem: (k) => map2.get(k) ?? null, setItem: (k, v) => map2.set(k, v), removeItem: (k) => map2.delete(k) },
    location: { pathname: '/console/' },
    setTimeout: () => 0,
    clearTimeout: () => {},
  };
  const findAll = (n, pred, out = []) => {
    if (!n) return out;
    if (pred(n)) out.push(n);
    for (const c of n.children || []) findAll(c, pred, out);
    return out;
  };
  const origCreate = doc2.createElement.bind(doc2);
  doc2.createElement = (tag) => {
    const node = origCreate(tag);
    node.listeners = {};
    node.addEventListener = (type, fn) => {
      node.listeners[type] = node.listeners[type] || [];
      node.listeners[type].push(fn);
    };
    return node;
  };
  const first = initConsoleSupportChat({
    win: win2,
    doc: doc2,
    getApiKey: () => '',
    onOpenTickets: () => { throw new Error('stale callback should not run'); },
    fetchImpl: async (url, init) => {
      openedUrls.push({ url, auth: init?.headers?.Authorization });
      return { ok: true, json: async () => ({ ticket: { ticket_id: 'tkt_new', status: 'open' }, messages: [] }) };
    },
  });
  openConsoleSupportChat({
    doc: doc2,
    triggerEl: triggerBtn,
    getApiKey: () => 'key_updated_123',
    onOpenTickets: (id) => { updatedOpenedId = id; },
  });
  await new Promise((r) => setTimeout(r, 0));
  const bannerAction = findAll(doc2.body, (n) => n.textContent === 'All tickets')[0];
  assert.ok(bannerAction, 'updated onOpenTickets must render All tickets banner action');
  assert.ok(openedUrls.some((c) => c.auth === 'Bearer key_updated_123'), 'updated getApiKey must be used');
  for (const fn of bannerAction.listeners?.click || []) fn();
  assert.equal(updatedOpenedId, 'tkt_new');
  assert.equal(triggerFocused, true, 'close triggered by All tickets must restore focus to triggerEl');
  first.drawer.close();

  const ticketsSrc = await readFile(new URL('../console/views/tickets.js', import.meta.url), 'utf8');
  assert.match(ticketsSrc, /openConsoleSupportChat/);
  assert.equal(ticketsSrc.includes('data-console-support-fab'), false);
  assert.ok(ticketsSrc.includes('Open Chat in the sidebar'));

  const drawerSrc = await readFile(new URL('../src/support-chat-drawer.mjs', import.meta.url), 'utf8');
  assert.ok(drawerSrc.includes('not the AI chat playground'));
  assert.ok(drawerSrc.includes('Open AI Chat'));

  // Verify signed-out banner renders a working "Open AI Chat" action navigating to /console.
  const pubDoc = makeFakeDom();
  const origPubCreate = pubDoc.createElement.bind(pubDoc);
  pubDoc.createElement = (tag) => {
    const node = origPubCreate(tag);
    node.listeners = {};
    node.addEventListener = (type, fn) => {
      node.listeners[type] = node.listeners[type] || [];
      node.listeners[type].push(fn);
    };
    return node;
  };
  const pubWin = {
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: { pathname: '/', href: '/' },
    setTimeout: () => 0,
    clearTimeout: () => {},
  };
  const pubDrawer = createSupportChatDrawer({
    win: pubWin,
    doc: pubDoc,
    getApiKey: () => '',
    fetchImpl: async () => ({ ok: true, json: async () => ({}) }),
  });
  await pubDrawer.open();
  const openAiChatBtn = findAll(pubDoc.body, (n) => n.textContent === 'Open AI Chat')[0];
  assert.ok(openAiChatBtn, 'signed-out banner must render Open AI Chat button');
  assert.ok(
    findAll(pubDoc.body, (n) => String(n.textContent || '').includes('not the AI chat playground')).length > 0,
    'empty state must clarify drawer is not the AI chat playground',
  );
  for (const fn of openAiChatBtn.listeners?.click || []) fn();
  assert.equal(pubWin.location.href, '/console', 'Open AI Chat click must navigate to /console');
  pubDrawer.close();

  const supportCss = await readFile(new URL('../src/support-chat.css', import.meta.url), 'utf8');
  assert.equal(supportCss.includes('.console-support-fab'), false);

  const consoleHtml = await readFile(new URL('../console/index.html', import.meta.url), 'utf8');
  assert.equal(consoleHtml.includes('data-live-nodes'), false);
  assert.equal(consoleHtml.includes('data-pool-dot'), false);
  assert.equal(consoleHtml.includes('ws-head-status'), false);
  assert.equal(consoleHtml.includes('console-support-fab'), false);
  assert.match(consoleHtml, /glm-5\.3-flash-uncensored/);
  assert.match(consoleHtml, /Chatting with GLM 5\.3 Flash Uncensored/);
  assert.match(consoleHtml, /Chatting with \$\{activeModelName\}/);

  const limitsSrc = await readFile(new URL('../console/views/limits.js', import.meta.url), 'utf8');
  assert.equal(limitsSrc.includes('Billing class'), false);
  assert.equal(limitsSrc.includes('billing_class'), false);
  assert.equal(limitsSrc.includes('$MALIBU Stake'), false);
  assert.equal(limitsSrc.includes('Mac pool live'), false);
  assert.match(limitsSrc, /Account tier/);
  assert.match(limitsSrc, /GLM 5\.3 Flash Uncensored/);

  const dashSrc = await readFile(new URL('../console/views/dashboard.js', import.meta.url), 'utf8');
  assert.equal(dashSrc.includes('billing_class'), false);
  assert.equal(dashSrc.includes('$MALIBU stake allowance'), false);
  assert.equal(dashSrc.includes('getStake'), false);
});

test('support copy has zero em/en dashes and zero internal references or Wholesale Pass', async () => {
  for (const rel of ['src/support-chat-drawer.mjs', 'console/views/tickets.js']) {
    const src = await readFile(new URL(`../${rel}`, import.meta.url), 'utf8');
    assert.equal(/[\u2014\u2013]/.test(src), false, `${rel} must not contain em/en dashes`);
    assert.equal(/wholesale pass/i.test(src), false, `${rel} must not use Wholesale Pass`);
    assert.equal(/client\.crisp\.chat/i.test(src), false, `${rel} must not reference Crisp`);
  }
});
