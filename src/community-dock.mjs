import {
  TELEGRAM_URL,
  CHAT_PROVIDER,
  CHAT_SITE_ID,
  CHAT_ENABLED,
  EXCLUDED_PATH_PREFIXES,
} from './community-config.mjs';

const CRISP_SCRIPT_URL = 'https://client.crisp.chat/l.js';
const CHAT_LOAD_TIMEOUT_MS = 4000;

const CHAT_ICON_SVG =
  '<svg class="community-dock-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/></svg>';

const TELEGRAM_ICON_SVG =
  '<svg class="community-dock-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2 11 13"/><path d="M22 2 15 22 11 13 2 9 22 2z"/></svg>';

const CLOSE_ICON_SVG =
  '<svg class="community-dock-icon community-dock-icon--close" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';

function escapeAttr(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function isExcludedPath(pathname, excludedPrefixes = EXCLUDED_PATH_PREFIXES) {
  const path = String(pathname || '/');
  return excludedPrefixes.some((prefix) => {
    const normalized = prefix.endsWith('/') ? prefix.slice(0, -1) : prefix;
    return path === normalized || path.startsWith(`${normalized}/`);
  });
}

export function buildDockMarkup(config = {}) {
  const telegramUrl = escapeAttr(config.TELEGRAM_URL ?? TELEGRAM_URL);
  const chatEnabled = Boolean(config.CHAT_ENABLED ?? CHAT_ENABLED);

  const chatDesktopBtn = chatEnabled
    ? `<button type="button" class="community-dock-btn community-dock-btn--chat" data-community-chat aria-label="Open live chat">${CHAT_ICON_SVG}<span>Chat with us</span></button>`
    : '';

  const telegramDesktopBtn = `<a class="community-dock-btn community-dock-btn--telegram" data-community-telegram href="${telegramUrl}" target="_blank" rel="noopener noreferrer" aria-label="Join the Malibu Telegram community">${TELEGRAM_ICON_SVG}<span>Join Telegram</span></a>`;

  const chatSheetBtn = chatEnabled
    ? `<button type="button" class="community-dock-btn community-dock-btn--chat community-dock-btn--block" data-community-chat aria-label="Open live chat">${CHAT_ICON_SVG}<span>Chat with us</span></button>`
    : '';

  const telegramSheetBtn = `<a class="community-dock-btn community-dock-btn--telegram community-dock-btn--block" data-community-telegram href="${telegramUrl}" target="_blank" rel="noopener noreferrer" aria-label="Join the Malibu Telegram community">${TELEGRAM_ICON_SVG}<span>Join Telegram</span></a>`;

  const fabIcon = chatEnabled ? CHAT_ICON_SVG : TELEGRAM_ICON_SVG;

  return `<div class="community-dock-pills">${chatDesktopBtn}${telegramDesktopBtn}</div>
<div class="community-dock-sheet" id="community-dock-sheet" data-community-sheet role="region" aria-label="Community and support" hidden>
  <div class="community-dock-sheet-head">
    <span class="brand-wordmark">Malibu<span class="brand-period brand-period--square" aria-hidden="true"></span></span>
  </div>
  <p class="community-dock-sheet-sub">Questions about models, pricing or your API key? We usually reply within a few hours.</p>
  <div class="community-dock-sheet-actions">${chatSheetBtn}${telegramSheetBtn}</div>
</div>
<button type="button" class="community-dock-fab" data-community-fab aria-expanded="false" aria-controls="community-dock-sheet" aria-label="Open community and support">
  <span class="community-dock-fab-open">${fabIcon}</span>
  <span class="community-dock-fab-close">${CLOSE_ICON_SVG}</span>
</button>`;
}

export function createChatLoader(options = {}) {
  const win = options.win ?? (typeof window !== 'undefined' ? window : null);
  const doc = options.doc ?? (typeof document !== 'undefined' ? document : null);
  const config = {
    TELEGRAM_URL,
    CHAT_PROVIDER,
    CHAT_SITE_ID,
    CHAT_ENABLED,
    ...options.config,
  };
  const timeoutMs = options.timeoutMs ?? CHAT_LOAD_TIMEOUT_MS;
  const onPopupBlocked = options.onPopupBlocked ?? (() => {});
  const openFallback =
    options.openFallback ??
    ((url) => {
      if (win && typeof win.open === 'function') {
        const opened = win.open(url, '_blank');
        if (opened) {
          try {
            opened.opener = null;
          } catch {
            // Cross-origin window proxy may disallow writing opener
          }
          return true;
        }
        onPopupBlocked(url);
        return false;
      }
      onPopupBlocked(url);
      return false;
    });

  let state = 'idle'; // idle | loading | ready | failed

  return function openChat(triggerEl = null) {
    if (!config.CHAT_ENABLED || !win || !doc) {
      openFallback(config.TELEGRAM_URL);
      return false;
    }

    if (config.CHAT_PROVIDER === 'malibu') {
      const loader = options.openMalibuChat ?? (() =>
        import('./support-chat-drawer.mjs').then((mod) => mod.openSupportChatDrawer({ win, doc, triggerEl })));
      Promise.resolve()
        .then(() => loader(triggerEl))
        .then((opened) => {
          if (opened === false) openFallback(config.TELEGRAM_URL);
        })
        .catch(() => openFallback(config.TELEGRAM_URL));
      return true;
    }

    if (!config.CHAT_SITE_ID || config.CHAT_PROVIDER !== 'crisp') {
      openFallback(config.TELEGRAM_URL);
      return false;
    }

    if (state === 'failed') {
      openFallback(config.TELEGRAM_URL);
      return false;
    }

    if (state === 'ready') {
      win.$crisp = win.$crisp || [];
      win.$crisp.push(['do', 'chat:open']);
      return true;
    }

    if (state === 'loading') {
      win.$crisp = win.$crisp || [];
      win.$crisp.push(['do', 'chat:open']);
      return true;
    }

    state = 'loading';
    win.$crisp = win.$crisp || [];
    win.CRISP_WEBSITE_ID = config.CHAT_SITE_ID;
    win.$crisp.push(['do', 'chat:open']);

    const script = doc.createElement('script');
    script.src = CRISP_SCRIPT_URL;
    script.async = true;

    let settled = false;
    let timer = null;

    const fail = () => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      state = 'failed';
      openFallback(config.TELEGRAM_URL);
    };

    const succeed = () => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      state = 'ready';
    };

    script.onload = succeed;
    script.onerror = fail;

    if (timeoutMs > 0) {
      timer = setTimeout(() => {
        if (state !== 'ready' && typeof win.$crisp?.is !== 'function') {
          fail();
        }
      }, timeoutMs);
    }

    (doc.head || doc.body || doc.documentElement).appendChild(script);
    return true;
  };
}

export function initCommunityDock(options = {}) {
  const win = options.win ?? (typeof window !== 'undefined' ? window : null);
  const doc = options.doc ?? (typeof document !== 'undefined' ? document : null);
  if (!win || !doc || !doc.body) return null;

  const config = {
    TELEGRAM_URL,
    CHAT_PROVIDER,
    CHAT_SITE_ID,
    CHAT_ENABLED,
    EXCLUDED_PATH_PREFIXES,
    ...options.config,
  };

  const pathname = options.pathname ?? win.location?.pathname ?? '/';
  if (isExcludedPath(pathname, config.EXCLUDED_PATH_PREFIXES)) {
    return null;
  }

  if (doc.querySelector('[data-community-dock]')) {
    return doc.querySelector('[data-community-dock]');
  }

  const root = doc.createElement('aside');
  root.className = 'community-dock';
  root.setAttribute('data-community-dock', '');
  root.setAttribute('aria-label', 'Community and support');
  root.innerHTML = buildDockMarkup(config);
  doc.body.appendChild(root);

  const fab = root.querySelector('[data-community-fab]');
  const sheet = root.querySelector('[data-community-sheet]');

  const setSheetOpen = (open, { focusSheet = false } = {}) => {
    if (!fab || !sheet) return;
    sheet.hidden = !open;
    root.classList.toggle('is-open', open);
    fab.setAttribute('aria-expanded', open ? 'true' : 'false');
    fab.setAttribute(
      'aria-label',
      open ? 'Close community and support' : 'Open community and support',
    );
    if (open && focusSheet) {
      const firstAction =
        sheet.querySelector('[data-community-chat]') ||
        sheet.querySelector('[data-community-telegram]');
      if (firstAction && typeof firstAction.focus === 'function') {
        firstAction.focus();
      }
    }
  };

  const openChat = createChatLoader({
    win,
    doc,
    config,
    timeoutMs: options.timeoutMs,
    openFallback: options.openFallback,
    openMalibuChat: options.openMalibuChat,
    onPopupBlocked: () => {
      const isMobile = Boolean(win.matchMedia?.('(max-width: 639px)')?.matches);
      if (isMobile) {
        setSheetOpen(true);
        const sheetTg = sheet?.querySelector('[data-community-telegram]');
        if (sheetTg && typeof sheetTg.focus === 'function') sheetTg.focus();
        return;
      }
      const desktopTg = root.querySelector('.community-dock-pills [data-community-telegram]') ||
        root.querySelector('[data-community-telegram]');
      if (desktopTg && typeof desktopTg.focus === 'function') desktopTg.focus();
    },
  });

  if (fab && sheet) {
    fab.addEventListener('click', () => {
      const willOpen = sheet.hidden;
      setSheetOpen(willOpen, { focusSheet: willOpen });
    });

    doc.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !sheet.hidden) {
        setSheetOpen(false);
        fab.focus();
      }
    });

    doc.addEventListener('click', (e) => {
      if (!sheet.hidden && !root.contains(e.target)) {
        setSheetOpen(false);
      }
    });
  }

  root.querySelectorAll('[data-community-chat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setSheetOpen(false);
      openChat(btn);
    });
  });

  root.querySelectorAll('[data-community-telegram]').forEach((link) => {
    link.addEventListener('click', () => {
      setSheetOpen(false);
    });
  });

  return root;
}
