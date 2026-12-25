import { looksLikeSecret, redactSupportSecrets } from './support-redact.mjs';

const API_BASE = '/api/mp';
const VISITOR_STORAGE_KEY = 'malibu.support.visitor_thread';
const FAST_POLL_MS = 2500;
const IDLE_POLL_MS = 12000;
const FAST_POLL_WINDOW_MS = 120000;

const QUICK_PROMPTS = [
  'How do I connect Claude Code?',
  'How do Member Tiers and Unlimited work?',
  'My API request failed',
];

function readJsonStorage(storage, key) {
  try {
    const raw = storage?.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeJsonStorage(storage, key, val) {
  try {
    if (!val) storage?.removeItem(key);
    else storage?.setItem(key, JSON.stringify(val));
  } catch {
    // storage blocked
  }
}

export function loadStoredVisitorThread(storage = globalThis.localStorage) {
  const data = readJsonStorage(storage, VISITOR_STORAGE_KEY);
  if (!data || !data.ticketId || !data.visitorToken) return null;
  return {
    ticketId: String(data.ticketId),
    visitorToken: String(data.visitorToken),
    email: data.email ? String(data.email) : '',
  };
}

export function saveStoredVisitorThread(thread, storage = globalThis.localStorage) {
  writeJsonStorage(storage, VISITOR_STORAGE_KEY, thread);
}

function formatTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function roleLabel(msg) {
  if (msg?.sender_role === 'user') return 'You';
  if (msg?.sender_label) return msg.sender_label;
  return msg?.sender_role === 'operator' || msg?.sender_role === 'approver'
    ? 'Malibu Support'
    : 'Malibu Support Agent';
}

function el(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

/**
 * Create a single reusable Malibu Support Chat drawer controller.
 * Public pages and Console both use this component with same-origin /api/mp/*.
 */
export function createSupportChatDrawer(options = {}) {
  const win = options.win ?? (typeof window !== 'undefined' ? window : null);
  const doc = options.doc ?? (typeof document !== 'undefined' ? document : null);
  const fetchImpl = options.fetchImpl ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  // Public pages stay anonymous and never read the Console API key from storage.
  // Console passes getApiKey explicitly via initConsoleSupportChat.
  let getApiKey = options.getApiKey ?? (() => '');
  let onOpenTickets = options.onOpenTickets ?? null;
  const isConsole = Boolean(options.isConsole);
  const onClose = options.onClose ?? null;

  if (!win || !doc || !doc.body || !fetchImpl) {
    return { open: () => false, close: () => {}, isOpen: () => false, setOptions: () => {} };
  }

  let root = null;
  let listEl = null;
  let statusEl = null;
  let bannerEl = null;
  let emailBoxEl = null;
  let emailInputEl = null;
  let inputEl = null;
  let sendBtnEl = null;
  let errEl = null;
  let lastTriggerEl = null;

  let ticket = null;
  let messages = [];
  let visitorThread = loadStoredVisitorThread(win.localStorage);
  let activeAccountTicketId = '';
  let pollTimer = null;
  let lastUserSendAt = 0;
  let sending = false;
  let claimAttemptedTicketId = '';
  let lastSignedIn = false;
  let stateGen = 0;

  function currentAuthKey() {
    return String(getApiKey() || '').trim();
  }

  function hasAccountAuth() {
    return Boolean(currentAuthKey());
  }

  function syncAuthState() {
    const signedIn = hasAccountAuth();
    if (signedIn !== lastSignedIn) {
      lastSignedIn = signedIn;
      stateGen += 1;
      stopPolling();
      ticket = null;
      messages = [];
      activeAccountTicketId = '';
      claimAttemptedTicketId = '';
      visitorThread = loadStoredVisitorThread(win.localStorage);
    }
    return signedIn;
  }
  lastSignedIn = hasAccountAuth();

  function sourcePage() {
    const p = String(win.location?.pathname || '/');
    return p.startsWith('/') ? p.slice(0, 180) : '/';
  }

  async function apiRequest(path, { method = 'GET', body = null, visitorToken = '', authKey = '' } = {}) {
    const headers = { Accept: 'application/json' };
    if (body !== null) headers['Content-Type'] = 'application/json';
    if (authKey) headers.Authorization = `Bearer ${authKey}`;
    if (visitorToken) headers['X-Support-Visitor-Token'] = visitorToken;
    const res = await fetchImpl(`${API_BASE}${path}`, {
      method,
      headers,
      body: body !== null ? JSON.stringify(body) : undefined,
    });
    let json = null;
    try {
      json = await res.json();
    } catch {
      json = null;
    }
    if (!res.ok) {
      const msg = json?.error?.message || `Support request failed (${res.status}).`;
      const err = new Error(msg);
      err.status = res.status;
      err.code = json?.error?.code || '';
      throw err;
    }
    return json;
  }

  function showError(msg) {
    if (!errEl) return;
    const clean = msg ? redactSupportSecrets(String(msg)).text.slice(0, 240) : '';
    errEl.textContent = clean;
    errEl.hidden = !clean;
  }

  function renderBanner({ warn = false, text = '', actionLabel = '', onAction = null } = {}) {
    if (!bannerEl) return;
    bannerEl.innerHTML = '';
    if (!text) {
      bannerEl.hidden = true;
      return;
    }
    bannerEl.hidden = false;
    bannerEl.classList.toggle('is-warn', warn);
    bannerEl.appendChild(el(doc, 'span', '', text));
    if (actionLabel && onAction) {
      const btn = el(doc, 'button', 'support-drawer-banner-link', actionLabel);
      btn.type = 'button';
      btn.addEventListener('click', onAction);
      bannerEl.appendChild(btn);
    }
  }

  function syncDefaultBanner() {
    if (looksLikeSecret(inputEl?.value || '')) {
      renderBanner({
        warn: true,
        text: 'We will scrub secret keys before sending. Please do not paste API keys.',
      });
      return;
    }
    if (hasAccountAuth()) {
      renderBanner({
        text: isConsole
          ? 'Linked to your account automatically. Never paste API keys.'
          : 'Signed in. Messages link to your account.',
        actionLabel: onOpenTickets ? 'All tickets' : (isConsole ? '' : 'Console'),
        onAction: onOpenTickets
          ? () => {
              close();
              onOpenTickets(ticket?.ticket_id || '');
            }
          : !isConsole
            ? () => {
                win.location.href = '/console/tickets/';
              }
            : null,
      });
    } else {
      renderBanner({
        text: 'Malibu Support (billing, API, account help). Looking for AI Chat?',
        actionLabel: 'Open AI Chat',
        onAction: () => {
          win.location.href = '/console';
        },
      });
    }
  }

  function renderStatus() {
    if (!statusEl) return;
    if (ticket?.human_assigned || ticket?.status === 'escalated') {
      statusEl.textContent = 'Forwarded to a human';
      statusEl.classList.add('is-human');
      return;
    }
    if (ticket?.status === 'closed') {
      statusEl.textContent = 'Closed';
      statusEl.classList.remove('is-human');
      return;
    }
    if (ticket?.status === 'resolved') {
      statusEl.textContent = 'Resolved';
      statusEl.classList.remove('is-human');
      return;
    }
    statusEl.textContent = 'Support agent online';
    statusEl.classList.remove('is-human');
  }

  function shouldShowEmailBox() {
    if (hasAccountAuth()) return false;
    if (!ticket || ticket.has_email || visitorThread?.email) return false;
    return messages.length >= 1 || ticket.status === 'escalated' || ticket.status === 'waiting_on_user';
  }

  function renderMessages() {
    if (!listEl) return;
    const atBottom = listEl.scrollHeight - listEl.scrollTop - listEl.clientHeight < 64;
    listEl.innerHTML = '';

    if (messages.length === 0) {
      const empty = el(doc, 'div', 'support-drawer-empty');
      empty.appendChild(
        el(
          doc,
          'p',
          '',
          'Need help with plans, billing, or an API error? This is Malibu Support, not the AI chat playground. Our support agent replies first and brings in a human when needed.',
        ),
      );
      const chips = el(doc, 'div', 'support-drawer-chips');
      for (const prompt of QUICK_PROMPTS) {
        const chip = el(doc, 'button', 'support-drawer-chip', prompt);
        chip.type = 'button';
        chip.addEventListener('click', () => {
          if (inputEl) {
            inputEl.value = prompt;
            inputEl.focus();
            syncDefaultBanner();
          }
        });
        chips.appendChild(chip);
      }
      empty.appendChild(chips);
      listEl.appendChild(empty);
    } else {
      for (const msg of messages) {
        const isUser = msg.sender_role === 'user';
        const isOperator = msg.sender_role === 'operator' || msg.sender_role === 'approver';
        const wrap = el(
          doc,
          'div',
          `support-msg ${isUser ? 'is-user' : 'is-staff'}${isOperator ? ' is-operator' : ''}`,
        );
        const metaText = [roleLabel(msg), formatTime(msg.created_at)].filter(Boolean).join(' · ');
        wrap.appendChild(el(doc, 'div', 'support-msg-meta', metaText));
        wrap.appendChild(el(doc, 'div', 'support-msg-bubble', msg.body || ''));
        listEl.appendChild(wrap);
      }
      if (ticket?.status === 'escalated' && !ticket.human_assigned) {
        listEl.appendChild(
          el(doc, 'div', 'support-drawer-status-note', 'A human team member has been notified and will follow up here.'),
        );
      }
      if (ticket?.status === 'closed') {
        listEl.appendChild(
          el(doc, 'div', 'support-drawer-status-note', 'This conversation is closed. Click New to start another.'),
        );
      }
    }

    if (emailBoxEl) emailBoxEl.hidden = !shouldShowEmailBox();
    renderStatus();
    if (atBottom) listEl.scrollTop = listEl.scrollHeight;
  }

  function stopPolling() {
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
  }

  function schedulePoll() {
    stopPolling();
    if (!root || root.hidden || doc.hidden) return;
    if (!ticket || ticket.status === 'closed') return;
    const isFast = Date.now() - lastUserSendAt < FAST_POLL_WINDOW_MS;
    pollTimer = setTimeout(async () => {
      await refreshThread({ silent: true });
      schedulePoll();
    }, isFast ? FAST_POLL_MS : IDLE_POLL_MS);
  }

  async function tryClaimVisitorThread() {
    const authKey = currentAuthKey();
    if (!authKey || !visitorThread) return;
    if (claimAttemptedTicketId === visitorThread.ticketId) return;
    claimAttemptedTicketId = visitorThread.ticketId;
    const gen = stateGen;
    try {
      const res = await apiRequest('/v1/tickets/claim', {
        method: 'POST',
        authKey,
        visitorToken: visitorThread.visitorToken,
        body: { ticket_id: visitorThread.ticketId },
      });
      if (gen !== stateGen) return;
      if (res?.ticket?.ticket_id) {
        activeAccountTicketId = res.ticket.ticket_id;
        ticket = res.ticket;
        saveStoredVisitorThread(null, win.localStorage);
        visitorThread = null;
      }
    } catch (err) {
      if (gen !== stateGen) return;
      // Clear stored visitor token on definitive 4xx (except 429); allow retry on transient failures.
      if (err?.status >= 400 && err?.status < 500 && err?.status !== 429) {
        saveStoredVisitorThread(null, win.localStorage);
        visitorThread = null;
      } else {
        claimAttemptedTicketId = '';
      }
    }
  }

  async function refreshThread({ silent = false } = {}) {
    const signedIn = syncAuthState();
    const authKey = currentAuthKey();
    const gen = stateGen;
    if (signedIn) {
      if (!activeAccountTicketId) return;
      try {
        const res = await apiRequest(`/v1/tickets/${encodeURIComponent(activeAccountTicketId)}`, { authKey });
        if (gen !== stateGen) return;
        ticket = res.ticket;
        messages = Array.isArray(res.messages) ? res.messages : [];
        renderMessages();
      } catch (err) {
        if (gen !== stateGen) return;
        if (err.status === 404) {
          activeAccountTicketId = '';
          ticket = null;
          messages = [];
          renderMessages();
        } else if (!silent) {
          showError(err.message);
        }
      }
      return;
    }

    if (visitorThread) {
      try {
        const res = await apiRequest(`/v1/support/chat/${encodeURIComponent(visitorThread.ticketId)}`, {
          visitorToken: visitorThread.visitorToken,
        });
        if (gen !== stateGen) return;
        ticket = res.ticket;
        messages = Array.isArray(res.messages) ? res.messages : [];
        renderMessages();
      } catch (err) {
        if (gen !== stateGen) return;
        if (err.status === 404) {
          saveStoredVisitorThread(null, win.localStorage);
          visitorThread = null;
          ticket = null;
          messages = [];
          renderMessages();
        } else if (!silent) {
          showError(err.message);
        }
      }
    }
  }

  async function sendMessage() {
    syncAuthState();
    if (sending || !inputEl) return;
    const raw = inputEl.value.trim();
    if (!raw) return;
    showError('');
    const { text, redacted } = redactSupportSecrets(raw);
    const gen = stateGen;
    sending = true;
    sendBtnEl.disabled = true;

    try {
      const authKey = currentAuthKey();
      if (authKey) {
        await tryClaimVisitorThread();
        if (gen !== stateGen) return;
        // Resolved tickets intentionally accept follow-up replies (gateway reopens resolved -> open);
        // closed tickets are terminal and start a new conversation.
        if (!activeAccountTicketId || ticket?.status === 'closed') {
          const res = await apiRequest('/v1/tickets', {
            method: 'POST',
            authKey,
            body: {
              channel: 'console_chat',
              category: 'general',
              subject: '',
              message: text,
              source_page: sourcePage(),
            },
          });
          if (gen !== stateGen) return;
          ticket = res.ticket;
          activeAccountTicketId = res.ticket.ticket_id;
          messages = Array.isArray(res.messages) ? res.messages : [];
        } else {
          const res = await apiRequest(`/v1/tickets/${encodeURIComponent(activeAccountTicketId)}/messages`, {
            method: 'POST',
            authKey,
            body: { message: text },
          });
          if (gen !== stateGen) return;
          ticket = res.ticket;
          if (res.message) messages = [...messages, res.message];
        }
      } else {
        if (!visitorThread || ticket?.status === 'closed') {
          const res = await apiRequest('/v1/support/chat', {
            method: 'POST',
            body: {
              category: 'general',
              message: text,
              source_page: sourcePage(),
            },
          });
          if (gen !== stateGen) return;
          ticket = res.ticket;
          messages = Array.isArray(res.messages) ? res.messages : [];
          if (res.visitor_token) {
            visitorThread = {
              ticketId: res.ticket.ticket_id,
              visitorToken: res.visitor_token,
              email: '',
            };
            saveStoredVisitorThread(visitorThread, win.localStorage);
          }
        } else {
          const res = await apiRequest(`/v1/support/chat/${encodeURIComponent(visitorThread.ticketId)}/messages`, {
            method: 'POST',
            visitorToken: visitorThread.visitorToken,
            body: { message: text },
          });
          if (gen !== stateGen) return;
          ticket = res.ticket;
          if (res.message) messages = [...messages, res.message];
        }
      }

      if (gen !== stateGen) return;
      inputEl.value = '';
      lastUserSendAt = Date.now();
      renderMessages();
      if (redacted) {
        renderBanner({ warn: true, text: 'We removed a secret-looking value before sending.' });
      } else {
        syncDefaultBanner();
      }
      if (listEl) listEl.scrollTop = listEl.scrollHeight;
      schedulePoll();
    } catch (err) {
      if (gen !== stateGen) return;
      showError(err.message || 'Could not send message.');
    } finally {
      sending = false;
      sendBtnEl.disabled = false;
      inputEl?.focus();
    }
  }

  // Gateway POST /v1/support/chat/{id}/messages accepts email-only payloads
  // (storing visitor_email and recording a default follow-up note message).
  async function submitVisitorEmail() {
    if (!visitorThread || !emailInputEl) return;
    const email = emailInputEl.value.trim();
    if (!email || looksLikeSecret(email) || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      showError('Enter a valid email address (no API keys).');
      return;
    }
    const gen = stateGen;
    showError('');
    try {
      const res = await apiRequest(`/v1/support/chat/${encodeURIComponent(visitorThread.ticketId)}/messages`, {
        method: 'POST',
        visitorToken: visitorThread.visitorToken,
        body: { email },
      });
      if (gen !== stateGen) return;
      visitorThread.email = email;
      saveStoredVisitorThread(visitorThread, win.localStorage);
      ticket = res.ticket;
      if (res.message) messages = [...messages, res.message];
      emailInputEl.value = '';
      renderMessages();
      schedulePoll();
    } catch (err) {
      if (gen !== stateGen) return;
      showError(err.message || 'Could not save email.');
    }
  }

  function startNewConversation() {
    stateGen += 1;
    stopPolling();
    showError('');
    ticket = null;
    messages = [];
    activeAccountTicketId = '';
    if (!hasAccountAuth()) {
      visitorThread = null;
      claimAttemptedTicketId = '';
      saveStoredVisitorThread(null, win.localStorage);
    } else if (visitorThread) {
      visitorThread = null;
      claimAttemptedTicketId = '';
      saveStoredVisitorThread(null, win.localStorage);
    }
    syncDefaultBanner();
    renderMessages();
    inputEl?.focus();
  }

  function ensureDom() {
    if (root) return;
    root = el(doc, 'section', 'support-drawer');
    root.hidden = true;
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', 'Malibu Support Chat');
    root.setAttribute('data-support-drawer', '');

    const head = el(doc, 'div', 'support-drawer-head');
    const brand = el(doc, 'div', 'support-drawer-brand');
    const logoDark = doc.createElement('img');
    logoDark.className = 'support-drawer-logo brand-mark-dark';
    logoDark.src = '/logo-mark-white.png';
    logoDark.alt = '';
    logoDark.width = 26;
    logoDark.height = 13;
    brand.appendChild(logoDark);
    const logoLight = doc.createElement('img');
    logoLight.className = 'support-drawer-logo brand-mark-light';
    logoLight.src = '/logo-mark.png';
    logoLight.alt = '';
    logoLight.width = 22;
    logoLight.height = 22;
    brand.appendChild(logoLight);

    const tg = el(doc, 'div', 'support-drawer-title-group');
    tg.appendChild(el(doc, 'h2', 'support-drawer-title', 'Malibu Support'));
    statusEl = el(doc, 'p', 'support-drawer-sub', 'Support agent online');
    tg.appendChild(statusEl);
    brand.appendChild(tg);
    head.appendChild(brand);

    const actions = el(doc, 'div', 'support-drawer-actions');
    const newBtn = el(doc, 'button', 'support-drawer-icon-btn', 'New');
    newBtn.type = 'button';
    newBtn.setAttribute('aria-label', 'Start a new chat');
    newBtn.addEventListener('click', startNewConversation);
    actions.appendChild(newBtn);

    const closeBtn = el(doc, 'button', 'support-drawer-icon-btn', '×');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Close support chat');
    closeBtn.addEventListener('click', close);
    actions.appendChild(closeBtn);
    head.appendChild(actions);
    root.appendChild(head);

    bannerEl = el(doc, 'div', 'support-drawer-banner');
    bannerEl.hidden = true;
    root.appendChild(bannerEl);

    listEl = el(doc, 'div', 'support-drawer-messages');
    listEl.setAttribute('role', 'log');
    listEl.setAttribute('aria-live', 'polite');
    root.appendChild(listEl);

    emailBoxEl = el(doc, 'div', 'support-drawer-email');
    emailBoxEl.hidden = true;
    emailBoxEl.appendChild(el(doc, 'label', 'support-drawer-email-label', 'Want an email reply if you close this tab?'));
    const emailRow = el(doc, 'div', 'support-drawer-email-row');
    emailInputEl = doc.createElement('input');
    emailInputEl.className = 'support-drawer-email-input';
    emailInputEl.type = 'email';
    emailInputEl.placeholder = 'you@company.com (optional)';
    emailInputEl.setAttribute('aria-label', 'Email for follow-up replies');
    const emailBtn = el(doc, 'button', 'support-drawer-email-btn', 'Save');
    emailBtn.type = 'button';
    emailBtn.addEventListener('click', submitVisitorEmail);
    emailInputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitVisitorEmail();
      }
    });
    emailRow.appendChild(emailInputEl);
    emailRow.appendChild(emailBtn);
    emailBoxEl.appendChild(emailRow);
    root.appendChild(emailBoxEl);

    const compose = el(doc, 'div', 'support-drawer-compose');
    errEl = el(doc, 'p', 'support-drawer-error');
    errEl.hidden = true;
    compose.appendChild(errEl);

    const row = el(doc, 'div', 'support-drawer-compose-row');
    inputEl = doc.createElement('textarea');
    inputEl.className = 'support-drawer-input';
    inputEl.rows = 1;
    inputEl.placeholder = 'Describe your billing, API, or account question...';
    inputEl.setAttribute('aria-label', 'Message Malibu Support');
    inputEl.addEventListener('input', () => {
      syncDefaultBanner();
      inputEl.style.height = 'auto';
      inputEl.style.height = `${Math.min(inputEl.scrollHeight, 112)}px`;
    });
    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
      }
    });

    sendBtnEl = el(doc, 'button', 'support-drawer-send', 'Send');
    sendBtnEl.type = 'button';
    sendBtnEl.addEventListener('click', sendMessage);
    row.appendChild(inputEl);
    row.appendChild(sendBtnEl);
    compose.appendChild(row);
    root.appendChild(compose);

    doc.body.appendChild(root);

    doc.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !root || root.hidden) return;
      const active = doc.activeElement;
      if (active && active !== doc.body && typeof root.contains === 'function' && !root.contains(active)) {
        return;
      }
      close();
    });

    doc.addEventListener('visibilitychange', () => {
      if (doc.hidden) stopPolling();
      else if (root && !root.hidden) schedulePoll();
    });
  }

  async function open(triggerEl = null) {
    ensureDom();
    syncAuthState();
    if (triggerEl) lastTriggerEl = triggerEl;
    else if (doc.activeElement && doc.activeElement !== doc.body) lastTriggerEl = doc.activeElement;
    root.hidden = false;
    syncDefaultBanner();
    renderMessages();
    inputEl?.focus();
    if (hasAccountAuth() && visitorThread) {
      await tryClaimVisitorThread();
    }
    if (activeAccountTicketId || visitorThread) {
      await refreshThread({ silent: true });
      schedulePoll();
    }
    return true;
  }

  function close() {
    stopPolling();
    if (!root) return;
    root.hidden = true;
    onClose?.();
    if (lastTriggerEl && typeof lastTriggerEl.focus === 'function') {
      lastTriggerEl.focus();
    }
  }

  function isOpen() {
    return Boolean(root && !root.hidden);
  }

  function setOptions(next = {}) {
    if (typeof next.getApiKey === 'function') getApiKey = next.getApiKey;
    if (next.onOpenTickets === null || typeof next.onOpenTickets === 'function') {
      onOpenTickets = next.onOpenTickets;
    }
  }

  return { open, close, isOpen, setOptions, refresh: () => refreshThread({ silent: true }) };
}

let sharedDrawer = null;
const consoleChatDrawers = new WeakMap();

// Public marketing-page singleton (anonymous only; Console uses initConsoleSupportChat).
export function openSupportChatDrawer(options = {}) {
  if (!sharedDrawer) {
    sharedDrawer = createSupportChatDrawer({ win: options.win, doc: options.doc, fetchImpl: options.fetchImpl });
  }
  return sharedDrawer.open(options.triggerEl ?? null);
}

/**
 * Initialize the Console support chat drawer singleton without mounting a
 * duplicate floating button (Console already has Support in the left rail).
 */
export function initConsoleSupportChat(options = {}) {
  const doc = options.doc ?? (typeof document !== 'undefined' ? document : null);
  if (!doc || !doc.body) return null;
  const existing = consoleChatDrawers.get(doc);
  if (existing) {
    existing.setOptions?.(options);
    return { drawer: existing };
  }
  const drawer = createSupportChatDrawer({ ...options, doc, isConsole: true });
  consoleChatDrawers.set(doc, drawer);
  return { drawer };
}

/**
 * Open the initialized Console support chat drawer. Lazily initializes it if
 * not yet mounted and getApiKey is supplied, and applies updated callbacks.
 */
export function openConsoleSupportChat(options = {}) {
  const doc = options.doc ?? (typeof document !== 'undefined' ? document : null);
  if (!doc) return false;
  let drawer = consoleChatDrawers.get(doc);
  if (!drawer && options.getApiKey) {
    const initialized = initConsoleSupportChat({ ...options, doc });
    drawer = initialized?.drawer ?? null;
  } else if (drawer) {
    drawer.setOptions?.(options);
  }
  if (!drawer) return false;
  drawer.open(options.triggerEl ?? null);
  return true;
}
