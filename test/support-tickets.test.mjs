import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { looksLikeSecret, redactSupportSecrets, REDACTED_MARKER } from '../src/support-redact.mjs';
import { loadStoredVisitorThread, saveStoredVisitorThread } from '../src/support-chat-drawer.mjs';
import {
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

test('tickets view escapes XSS payloads and renders safe status/role labels', () => {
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

  const ticketsSrc = await readFile(new URL('../console/views/tickets.js', import.meta.url), 'utf8');
  assert.match(ticketsSrc, /data-tab="resolved">Resolved &amp; Closed</);
  assert.match(ticketsSrc, /listTickets\(\{\s*status:\s*activeTab\s*\}\)/);
});

test('support copy has zero em/en dashes and zero internal references or Wholesale Pass', async () => {
  for (const rel of ['src/support-chat-drawer.mjs', 'console/views/tickets.js']) {
    const src = await readFile(new URL(`../${rel}`, import.meta.url), 'utf8');
    assert.equal(/[\u2014\u2013]/.test(src), false, `${rel} must not contain em/en dashes`);
    assert.equal(/wholesale pass/i.test(src), false, `${rel} must not use Wholesale Pass`);
    assert.equal(/client\.crisp\.chat/i.test(src), false, `${rel} must not reference Crisp`);
  }
});
