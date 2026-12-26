import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

import {
  TELEGRAM_URL,
  CHAT_PROVIDER,
  CHAT_ENABLED,
  EXCLUDED_PATH_PREFIXES,
} from '../src/community-config.mjs';
import {
  buildDockMarkup,
  createChatLoader,
  initCommunityDock,
  isExcludedPath,
} from '../src/community-dock.mjs';

const ROOT = resolve(process.cwd());

function createMockDom(pathname = '/') {
  const appendedScripts = [];
  const docListeners = new Map();

  function makeElement(tagName) {
    const attrs = new Map();
    const listeners = new Map();
    const classes = new Set();
    const children = [];
    const el = {
      tagName: tagName.toUpperCase(),
      className: '',
      hidden: false,
      _innerHTML: '',
      children,
      classList: {
        toggle(name, force) {
          if (force === undefined) {
            if (classes.has(name)) { classes.delete(name); return false; }
            classes.add(name); return true;
          }
          if (force) classes.add(name);
          else classes.delete(name);
          return force;
        },
        contains(name) { return classes.has(name); },
      },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      appendChild(child) {
        children.push(child);
        if (child.tagName === 'SCRIPT') appendedScripts.push(child);
        return child;
      },
      contains(target) { return target === el || children.includes(target); },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      dispatch(type, event = {}) {
        for (const fn of listeners.get(type) || []) fn(event);
      },
      focus() { el._focused = true; },
      querySelector(sel) {
        return el.querySelectorAll(sel)[0] || null;
      },
      querySelectorAll(sel) {
        const matches = [];
        if (sel === '[data-community-chat]' && el._innerHTML.includes('data-community-chat')) {
          if (!el._chatBtn) el._chatBtn = makeElement('button');
          matches.push(el._chatBtn);
        }
        if (
          (sel === '[data-community-telegram]' || sel === '.community-dock-pills [data-community-telegram]') &&
          el._innerHTML.includes('data-community-telegram')
        ) {
          if (!el._tgLink) el._tgLink = makeElement('a');
          matches.push(el._tgLink);
        }
        if (sel === '[data-community-fab]' && el._innerHTML.includes('data-community-fab')) {
          if (!el._fab) el._fab = makeElement('button');
          matches.push(el._fab);
        }
        if (sel === '[data-community-sheet]' && el._innerHTML.includes('data-community-sheet')) {
          if (!el._sheet) {
            el._sheet = makeElement('div');
            el._sheet.hidden = true;
            el._sheet._innerHTML = 'data-community-telegram';
          }
          matches.push(el._sheet);
        }
        return matches;
      },
      set innerHTML(val) { el._innerHTML = String(val); },
      get innerHTML() { return el._innerHTML; },
    };
    return el;
  }

  const head = makeElement('head');
  const body = makeElement('body');
  const doc = {
    head,
    body,
    documentElement: body,
    createElement: makeElement,
    querySelector(sel) {
      if (sel === '[data-community-dock]') {
        return body.children.find((c) => c.getAttribute('data-community-dock') !== null) || null;
      }
      return null;
    },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    dispatch(type, event = {}) {
      for (const fn of docListeners.get(type) || []) fn(event);
    },
  };

  const openedUrls = [];
  const win = {
    location: { pathname },
    matchMedia: () => ({ matches: false }),
    open(url, target, features) {
      const popup = { opener: win };
      openedUrls.push({ url, target, features, popup });
      return popup;
    },
  };

  return { win, doc, appendedScripts, openedUrls };
}

test('default config ships Telegram URL, first-party Malibu chat enabled, and /console exclusion', () => {
  assert.match(TELEGRAM_URL, /^https:\/\/t\.me\//);
  assert.equal(CHAT_PROVIDER, 'malibu');
  assert.equal(CHAT_ENABLED, true);
  assert.deepEqual(EXCLUDED_PATH_PREFIXES, ['/console']);
});

test('malibu chat provider opens first-party drawer without loading third-party scripts', async () => {
  const { win, doc, appendedScripts } = createMockDom('/');
  let opened = 0;
  const dock = initCommunityDock({
    win,
    doc,
    pathname: '/',
    config: { TELEGRAM_URL, CHAT_PROVIDER: 'malibu', CHAT_ENABLED: true },
    openMalibuChat: async () => { opened += 1; },
  });
  dock.querySelector('[data-community-chat]').dispatch('click');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(opened, 1);
  assert.equal(appendedScripts.length, 0);
});

test('malibu chat provider falls back to Telegram when loader rejects', async () => {
  const { win, doc } = createMockDom('/');
  let fallbackUrl = '';
  const dock = initCommunityDock({
    win,
    doc,
    pathname: '/',
    config: { TELEGRAM_URL, CHAT_PROVIDER: 'malibu', CHAT_ENABLED: true },
    openMalibuChat: async () => { throw new Error('chunk load failed'); },
    openFallback: (url) => { fallbackUrl = url; return false; },
  });
  dock.querySelector('[data-community-chat]').dispatch('click');
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(fallbackUrl, TELEGRAM_URL);
});

test('dock renders both buttons with expected hrefs and aria-labels when CHAT_ENABLED is true', () => {
  const html = buildDockMarkup({
    TELEGRAM_URL,
    CHAT_ENABLED: true,
    CHAT_SITE_ID: 'test-site-id',
  });

  assert.ok(html.includes('aria-label="Open live chat"'), 'missing live chat aria-label');
  assert.ok(html.includes('>Chat with us<'), 'missing Chat with us label');
  assert.ok(
    html.includes('aria-label="Join the Malibu Telegram community"'),
    'missing Telegram aria-label',
  );
  assert.ok(html.includes('>Join Telegram<'), 'missing Join Telegram label');
  assert.ok(html.includes(`href="${TELEGRAM_URL}"`), 'missing Telegram href');
  assert.ok(html.includes('target="_blank" rel="noopener noreferrer"'), 'missing external link rel');
  assert.ok(
    html.includes('Questions about models, pricing or your API key? We usually reply within a few hours.'),
    'missing mobile sheet subtitle',
  );
});

test('with CHAT_ENABLED=false only the Telegram button renders', () => {
  const html = buildDockMarkup({
    TELEGRAM_URL,
    CHAT_ENABLED: false,
  });

  assert.ok(html.includes('aria-label="Join the Malibu Telegram community"'));
  assert.ok(html.includes(`href="${TELEGRAM_URL}"`));
  assert.equal(html.includes('data-community-chat'), false, 'chat button must not render when CHAT_ENABLED=false');
  assert.equal(html.includes('Open live chat'), false, 'chat aria-label must not render when CHAT_ENABLED=false');
});

test('dock does not render and chat script is never requested on /console paths', () => {
  for (const path of ['/console', '/console/', '/console/keys/', '/console/balance/', '/console/team/']) {
    assert.equal(isExcludedPath(path), true, `${path} should be excluded`);
    const { win, doc, appendedScripts } = createMockDom(path);
    const mounted = initCommunityDock({
      win,
      doc,
      pathname: path,
      config: { TELEGRAM_URL, CHAT_ENABLED: true, CHAT_SITE_ID: 'test-site-id' },
    });
    assert.equal(mounted, null, `dock must not mount on ${path}`);
    assert.equal(doc.body.children.length, 0, `no DOM nodes added on ${path}`);
    assert.equal(appendedScripts.length, 0, `no chat script requested on ${path}`);
  }
});

test('chat script loads lazily on first click and falls back to Telegram if blocked', () => {
  const { win, doc, appendedScripts, openedUrls } = createMockDom('/models/');
  const dock = initCommunityDock({
    win,
    doc,
    pathname: '/models/',
    timeoutMs: 0,
    config: { TELEGRAM_URL, CHAT_PROVIDER: 'crisp', CHAT_ENABLED: true, CHAT_SITE_ID: 'crisp-public-id' },
  });

  assert.ok(dock, 'dock should mount on /models/');
  assert.equal(appendedScripts.length, 0, 'chat script must not load on initial page mount');

  const chatBtn = dock.querySelector('[data-community-chat]');
  chatBtn.dispatch('click');

  assert.equal(appendedScripts.length, 1, 'chat script should load on first click');
  assert.equal(appendedScripts[0].src, 'https://client.crisp.chat/l.js');
  assert.equal(win.CRISP_WEBSITE_ID, 'crisp-public-id');
  assert.deepEqual(win.$crisp, [['do', 'chat:open']]);
  assert.equal(openedUrls.length, 0);

  // Simulate ad-blocker / script error -> falls back cleanly to Telegram and severs opener
  appendedScripts[0].onerror();
  assert.equal(openedUrls.length, 1);
  assert.equal(openedUrls[0].url, TELEGRAM_URL);
  assert.equal(openedUrls[0].popup.opener, null);
  assert.equal(dock.querySelector('[data-community-sheet]').hidden, true);

  // Subsequent click after failure also falls back without injecting another script
  chatBtn.dispatch('click');
  assert.equal(appendedScripts.length, 1);
  assert.equal(openedUrls.length, 2);
});

test('chat loader falls back to Telegram when CHAT_SITE_ID is empty', () => {
  const { win, doc, appendedScripts, openedUrls } = createMockDom('/');
  const openChat = createChatLoader({
    win,
    doc,
    timeoutMs: 0,
    config: { TELEGRAM_URL, CHAT_PROVIDER: 'crisp', CHAT_ENABLED: true, CHAT_SITE_ID: '' },
  });

  const started = openChat();
  assert.equal(started, false);
  assert.equal(appendedScripts.length, 0);
  assert.equal(openedUrls.length, 1);
  assert.equal(openedUrls[0].url, TELEGRAM_URL);
  assert.equal(openedUrls[0].popup.opener, null);
});

test('chat loader surfaces in-dock Telegram fallback when window.open is popup-blocked', () => {
  // Mobile viewport: opens sheet and focuses sheet Telegram link
  const mobile = createMockDom('/plans/');
  mobile.win.open = () => null;
  mobile.win.matchMedia = () => ({ matches: true });
  const mobileDock = initCommunityDock({
    win: mobile.win,
    doc: mobile.doc,
    pathname: '/plans/',
    timeoutMs: 0,
    config: { TELEGRAM_URL, CHAT_PROVIDER: 'crisp', CHAT_ENABLED: true, CHAT_SITE_ID: 'crisp-public-id' },
  });

  mobileDock.querySelector('[data-community-chat]').dispatch('click');
  assert.equal(mobile.appendedScripts.length, 1);
  mobile.appendedScripts[0].onerror();

  const sheet = mobileDock.querySelector('[data-community-sheet]');
  assert.equal(sheet.hidden, false, 'sheet should open on mobile when popup is blocked');
  assert.equal(
    sheet.querySelector('[data-community-telegram]')._focused,
    true,
    'sheet Telegram link should receive focus on mobile when popup is blocked',
  );

  // Desktop viewport: keeps mobile sheet hidden and focuses visible desktop Telegram pill
  const desktop = createMockDom('/plans/');
  desktop.win.open = () => null;
  desktop.win.matchMedia = () => ({ matches: false });
  const desktopDock = initCommunityDock({
    win: desktop.win,
    doc: desktop.doc,
    pathname: '/plans/',
    timeoutMs: 0,
    config: { TELEGRAM_URL, CHAT_PROVIDER: 'crisp', CHAT_ENABLED: true, CHAT_SITE_ID: 'crisp-public-id' },
  });

  desktopDock.querySelector('[data-community-chat]').dispatch('click');
  desktop.appendedScripts[0].onerror();

  assert.equal(
    desktopDock.querySelector('[data-community-sheet]').hidden,
    true,
    'mobile sheet should remain hidden on desktop when popup is blocked',
  );
  assert.equal(
    desktopDock.querySelector('.community-dock-pills [data-community-telegram]')._focused,
    true,
    'desktop Telegram pill should receive focus when popup is blocked',
  );
});

test('mobile FAB moves focus into sheet on open and Escape restores focus to FAB', () => {
  const { win, doc } = createMockDom('/');
  const dock = initCommunityDock({
    win,
    doc,
    pathname: '/',
    config: { TELEGRAM_URL, CHAT_ENABLED: false },
  });

  const fab = dock.querySelector('[data-community-fab]');
  const sheet = dock.querySelector('[data-community-sheet]');
  const sheetTg = sheet.querySelector('[data-community-telegram]');

  assert.equal(sheet.hidden, true);
  fab.dispatch('click');
  assert.equal(sheet.hidden, false);
  assert.equal(fab.getAttribute('aria-expanded'), 'true');
  assert.equal(sheetTg._focused, true, 'opening sheet via FAB should focus first sheet action');

  doc.dispatch('keydown', { key: 'Escape' });
  assert.equal(sheet.hidden, true);
  assert.equal(fab.getAttribute('aria-expanded'), 'false');
  assert.equal(fab._focused, true, 'Escape should close sheet and restore focus to FAB');
});

test('every public HTML entry in vite.config.js includes nav.js (community dock) and no /console page does', () => {
  const navSource = readFileSync(resolve(ROOT, 'src/nav.js'), 'utf8');
  assert.match(navSource, /import\s+\{\s*initCommunityDock\s*\}\s+from\s+['"]\.\/community-dock\.mjs['"]/);
  assert.match(navSource, /initCommunityDock\s*\(/);

  const viteSource = readFileSync(resolve(ROOT, 'vite.config.js'), 'utf8');
  const staticEntries = Array.from(viteSource.matchAll(/resolve\(__dirname,\s*'([^']+\.html)'\)/g)).map(
    ([, rel]) => rel,
  );

  // Discover dynamic blog and vs entries the same way vite.config.js does
  for (const dir of ['blog', 'vs']) {
    const abs = resolve(ROOT, dir);
    if (!existsSync(abs)) continue;
    if (existsSync(resolve(abs, 'index.html'))) staticEntries.push(`${dir}/index.html`);
    for (const entry of readdirSync(abs, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (existsSync(resolve(abs, entry.name, 'index.html'))) {
        staticEntries.push(`${dir}/${entry.name}/index.html`);
      }
    }
  }

  // Pages intentionally without site chrome: meta-refresh redirect & noindex private invite page
  const nonChromePages = new Set(['network/flop/index.html', 'j/index.html']);

  const uniqueEntries = [...new Set(staticEntries)];
  assert.ok(uniqueEntries.length >= 20, 'expected multi-page entries from vite.config.js');

  for (const rel of uniqueEntries) {
    // Written for the partner program's launch, and required by the build then.
    if (rel === 'partners/terms/index.html' && !existsSync(resolve(ROOT, rel))) continue;
    const html = readFileSync(resolve(ROOT, rel), 'utf8');
    if (rel.startsWith('console/')) {
      assert.equal(html.includes('community-dock'), false, `${rel} must not include community-dock`);
      assert.equal(html.includes('/src/nav.js'), false, `${rel} must not include marketing nav.js`);
      assert.equal(html.includes('client.crisp.chat'), false, `${rel} must not include Crisp script`);
    } else if (!nonChromePages.has(rel)) {
      assert.ok(
        html.includes('<script type="module" src="/src/nav.js"></script>'),
        `${rel} must include /src/nav.js so the community dock loads`,
      );
      assert.ok(
        html.includes(TELEGRAM_URL),
        `${rel} must include static Telegram link for no-JS fallback`,
      );
    }
  }

  // Console gets plain Telegram link with no third-party JS
  const consoleHtml = readFileSync(resolve(ROOT, 'console/index.html'), 'utf8');
  assert.ok(consoleHtml.includes(TELEGRAM_URL), 'console/index.html should include plain Telegram link');
});
