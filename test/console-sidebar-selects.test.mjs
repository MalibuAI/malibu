import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { GROUPS, groupOf, railTarget } from '../console/workspace-groups.mjs';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

// #295: Windows browsers paint native <select> popups white unless the page
// declares a dark color scheme and gives options a dark background.
const OPTION_RULE = /select option,\s*select optgroup\s*\{\s*background-color:\s*#0C3A45;\s*color:\s*#FAFBFF;\s*\}/;

test('console.css follows the active color scheme and uses technical tokens for native select options', async () => {
  const css = await read('console/console.css');
  assert.match(css, /:root\s*\{\s*color-scheme:\s*dark;\s*\}/);
  assert.match(css, /:root\[data-theme="light"\]\s*\{\s*color-scheme:\s*light;\s*\}/);
  assert.match(css, /(^|\n)select\s*\{\s*color-scheme:\s*inherit;\s*\}/);
  assert.match(css, /select option,\s*select optgroup\s*\{\s*background-color:\s*var\(--color-inset\);\s*color:\s*var\(--color-ink\);\s*\}/);
  assert.match(css, /select option:disabled\s*\{[^}]*background-color:\s*var\(--color-inset\);[^}]*color:\s*var\(--color-ink-3\);/);
});

test('marketing and SEO stylesheets keep select popups dark', async () => {
  const styles = await read('src/styles.css');
  assert.match(styles, /html\s*\{\s*color-scheme:\s*dark;/);
  assert.match(styles, /(^|\n)select\s*\{\s*color-scheme:\s*dark;\s*\}/);
  assert.match(styles, OPTION_RULE);

  const seo = await read('src/seo.css');
  assert.match(seo, /\.seo-main\s*\{\s*color-scheme:\s*dark;/);
  assert.match(seo, /\.seo-try-select option,\s*\.seo-try-select optgroup\s*\{\s*background-color:\s*#0C3A45;\s*color:\s*#FAFBFF;\s*\}/);
});

test('Earn inline styles inherit color scheme and use technical tokens for .earn-select popup', async () => {
  const earn = await read('console/views/earn.js');
  assert.match(earn, /\.earn-select\{color-scheme:inherit\}/);
  assert.match(earn, /\.earn-select option,\.earn-select optgroup\{background-color:var\(--color-inset\);color:var\(--color-ink\)\}/);
});

// #286: lean sidebar. Earn removed from primary navigation.
const railNav = (html) => html.match(/<nav class="rail-section rail-nav"[^>]*>([\s\S]*?)<\/nav>/)[1];

test('primary sidebar has the 9 agreed rows, in order, with Unlimited right below Chat, Support visible, and Earn removed', async () => {
  const html = await read('console/index.html');
  const rows = [...railNav(html).matchAll(/data-workspace="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(rows, ['dashboard', 'chat', 'unlimited', 'models', 'studio', 'keys', 'usage', 'balance', 'tickets']);
  for (const gone of ['Agent SDK', 'API Docs', 'Telegram', '$MALIBU', "What's new", 'Referrals', 'Team', 'Settings', 'Earn']) {
    assert.equal(railNav(html).includes(gone), false, `${gone} should not be a primary row`);
  }
  assert.match(railNav(html), /class="item rail-item-unlimited"[^>]*data-workspace="unlimited"/);
  assert.match(railNav(html), /data-rail-unl-meta/);
});

test("What's new is an icon button in the rail header with its unread dot", async () => {
  const html = await read('console/index.html');
  const head = html.match(/<div class="rail-head">([\s\S]*?)<\/div>\s*<button class="new-chat"/)[1];
  assert.match(head, /data-whats-new aria-label="What's new"/);
  assert.match(head, /aria-controls="whats-new-drawer"/);
  assert.match(head, /data-whats-new-dot hidden/);
});

test('balance pill sits right after New chat; footer holds Account hub and resource links', async () => {
  const html = await read('console/index.html');
  const between = html.match(/<button class="new-chat"[\s\S]*?<\/button>([\s\S]*?)<div class="scroll">/)[1];
  assert.match(between, /class="rail-balance-pill" data-workspace="balance" data-rail-nav-ignore/);
  const footer = html.match(/<div class="rail-footer">([\s\S]*?)<\/aside>/)[1];
  assert.match(footer, /class="rail-account-btn" data-open-settings/);
  assert.match(footer, /data-workspace="account"/);
  assert.doesNotMatch(footer, /class="rail-balance-pill"/);
  assert.match(footer, /href="\/docs"/);
  assert.match(footer, /href="https:\/\/t\.me\//);
  assert.match(footer, /\$MALIBU/);
});

test('consolidated views light up their group row and keep their own view id', () => {
  const expected = {
    images: 'studio',
    videos: 'studio',
    activity: 'usage',
    limits: 'usage',
    keys: 'keys',
    'agent-docs': 'keys',
    settings: 'account',
    team: 'account',
    affiliates: 'account',
    referrals: 'account',
    partner: 'account',
    flop: 'account',
  };
  for (const [view, group] of Object.entries(expected)) {
    assert.equal(groupOf(view), group, view);
    assert.equal(railTarget(view), group, view);
  }
  for (const view of ['dashboard', 'models', 'balance', 'earn']) {
    assert.equal(groupOf(view), null);
    assert.equal(railTarget(view), view);
  }
  assert.equal(railTarget(null), 'chat');
  assert.deepEqual(GROUPS.account.tabs.map(([id]) => id), ['settings', 'affiliates', 'partner', 'flop', 'team']);
});

test('every grouped tab is a registered view and every legacy deep link still forwards', async () => {
  const workspace = await read('console/workspace.js');
  const views = workspace.match(/const VIEWS = \{([\s\S]*?)\};/)[1];
  for (const group of Object.values(GROUPS)) {
    for (const [id] of group.tabs) {
      const key = id.includes('-') ? `'${id}'` : id;
      assert.ok(views.includes(`${key}`), `${id} missing from VIEWS`);
    }
  }
  assert.match(workspace, /if \(viewParam && \(VIEWS\[viewParam\] \|\| GROUPS\[viewParam\]\)\) open\(viewParam\);/);
  for (const route of ['unlimited', 'balance', 'images', 'videos', 'limits', 'agent-docs', 'team', 'settings', 'affiliates', 'partner', 'flop', 'earn', 'activity', 'keys', 'models']) {
    const stub = await read(`console/${route}/index.html`);
    assert.match(stub, new RegExp(`params\\.set\\('view', '${route}'\\)`), `/console/${route}/ forward`);
  }
});

test('recent chat threads clear active highlight and aria-current when another workspace view is open', async () => {
  const workspace = await read('console/workspace.js');
  const html = await read('console/index.html');
  const css = await read('console/console.css');

  assert.match(workspace, /if \(effective !== 'chat'\) \{\s*railEl\?\.querySelectorAll\('\[data-recent\] \.item'\)\.forEach/);
  assert.match(workspace, /item\.classList\.remove\('active'\)/);
  assert.match(workspace, /item\.removeAttribute\('aria-current'\)/);
  assert.match(workspace, /onViewChange\?\.\('chat'\)/);
  assert.match(workspace, /onViewChange\?\.\(viewId\)/);

  assert.match(html, /onViewChange: \(viewId\) => renderRecent\(viewId\)/);
  assert.match(html, /const chatActive = viewId \? viewId === 'chat' : !panelEl\?\.classList\.contains\('workspace-open'\);/);
  assert.match(html, /const isCurrentThread = chatActive && t\.id === threadId;/);
  assert.match(html, /if \(isCurrentThread\) item\.setAttribute\('aria-current', 'page'\);/);

  assert.match(css, /\.app:has\(\.panel\.workspace-open\) \.rail \[data-recent\] \.item\.active:not\(:hover\)/);
});
