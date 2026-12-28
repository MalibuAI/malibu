import {
  authMode,
  closeTicket,
  createTicket,
  getActivity,
  getTicket,
  isInvalidLocalCredential,
  listTickets,
  loadKey,
  postTicketMessage,
  saveKey,
} from '../api.js';
import { openConsoleSupportChat } from '../../src/support-chat-drawer.mjs';
import { looksLikeSecret, redactSupportSecrets } from '../../src/support-redact.mjs';
import {
  CATEGORIES,
  CATEGORY_LABEL,
  STATUS_LABELS,
  formatStamp,
  renderSignedOutTicketsHtml,
  renderTicketMessageHtml,
  renderTicketRowHtml,
  statusBadgeClass,
} from './tickets-helpers.mjs';

export const title = 'Support';

export function mount(root, { esc, toast, openSignIn, onAuthChanged }) {
  let activeTab = 'active'; // active | resolved
  let mode = 'list'; // list | new | detail
  let activeTicketId = '';
  let recentRequests = [];
  let attachedRequestId = '';
  let disposed = false;
  let renderSeq = 0;

  const TICKET_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
  function takePendingTicket() {
    let stored = '';
    try {
      stored = sessionStorage.getItem('malibu.console.pending_ticket') || '';
      sessionStorage.removeItem('malibu.console.pending_ticket');
    } catch {
      // ignore
    }
    if (stored && TICKET_ID_RE.test(stored)) return stored;
    try {
      const rawHash = window.location.hash ? window.location.hash.slice(1) : '';
      if (rawHash && rawHash.includes('=')) {
        const hp = new URLSearchParams(rawHash);
        const hashTicket = hp.get('ticket') || '';
        if (hp.has('ticket')) {
          hp.delete('ticket');
          const nextHash = hp.toString();
          history.replaceState(
            history.state,
            '',
            `${window.location.pathname}${window.location.search}${nextHash ? `#${nextHash}` : ''}`,
          );
        }
        if (hashTicket && TICKET_ID_RE.test(hashTicket)) return hashTicket;
      }
    } catch {
      // ignore
    }
    return '';
  }

  const pendingTicket = takePendingTicket();
  if (pendingTicket) {
    mode = 'detail';
    activeTicketId = pendingTicket;
  }

  root.innerHTML = `
    <div class="home-top-bar">
      <p class="sub">Support for billing, API errors, and account help. Looking to chat with AI models? Open Chat in the sidebar.</p>
      <div class="home-top-actions">
        <button class="btn ghost" type="button" data-open-support-chat>Quick chat</button>
        <button class="btn" type="button" data-new-ticket>New ticket</button>
      </div>
    </div>
    <div class="ticket-safety-banner">
      Your Console session links your account automatically. Never paste API keys into messages; we scrub secret-looking tokens before saving.
    </div>
    <div data-tickets-body class="empty">Loading...</div>`;

  const bodyEl = root.querySelector('[data-tickets-body]');
  const newBtn = root.querySelector('[data-new-ticket]');

  function openChatDrawer(triggerEl = null) {
    const opened = openConsoleSupportChat({
      triggerEl,
      getApiKey: loadKey,
      onOpenTickets: (ticketId) => {
        if (!disposed && ticketId) renderDetail(ticketId);
      },
    });
    if (!opened) toast?.('Support chat is unavailable right now.');
  }

  function setTicketQuery() {
    try {
      const params = new URLSearchParams(window.location.search);
      params.set('view', 'tickets');
      params.delete('ticket');
      history.replaceState({}, '', `${window.location.pathname}?${params.toString()}`);
    } catch {
      // ignore
    }
  }

  function handleAuthError(err) {
    if (isInvalidLocalCredential(err?.status, err?.body)) {
      if (saveKey('')) {
        onAuthChanged?.();
        render();
        return true;
      }
    }
    return false;
  }

  async function renderList() {
    const seq = ++renderSeq;
    mode = 'list';
    activeTicketId = '';
    setTicketQuery('');
    bodyEl.className = '';
    bodyEl.innerHTML = `
      <div class="tabs" role="tablist" aria-label="Ticket status">
        <button class="tab${activeTab === 'active' ? ' active' : ''}" type="button" role="tab" aria-selected="${activeTab === 'active'}" data-tab="active">Active</button>
        <button class="tab${activeTab === 'resolved' ? ' active' : ''}" type="button" role="tab" aria-selected="${activeTab === 'resolved'}" data-tab="resolved">Resolved &amp; Closed</button>
      </div>
      <div class="panel" data-ticket-list><div class="empty">Loading tickets...</div></div>`;

    try {
      // Gateway accepts status=active (open|waiting_on_user|escalated) and status=resolved (resolved|closed).
      const res = await listTickets({ status: activeTab });
      if (disposed || seq !== renderSeq) return;
      const items = Array.isArray(res?.data) ? res.data : [];
      const listEl = bodyEl.querySelector('[data-ticket-list]');
      if (!listEl) return;
      if (items.length === 0) {
        listEl.innerHTML = `<div class="empty">${activeTab === 'active' ? 'No open tickets yet. Click New ticket if you need help.' : 'No resolved tickets yet.'}</div>`;
        return;
      }
      listEl.innerHTML = `<div class="ticket-list">${items.map((t) => renderTicketRowHtml(t, esc)).join('')}</div>`;
    } catch (err) {
      if (handleAuthError(err) || disposed || seq !== renderSeq) return;
      const listEl = bodyEl.querySelector('[data-ticket-list]');
      if (listEl) listEl.innerHTML = `<div class="empty err">${esc(err?.message || 'Could not load tickets.')}</div>`;
    }
  }

  async function loadRecentRequests() {
    try {
      const res = await getActivity({ window: '24h', limit: 10 });
      recentRequests = Array.isArray(res?.data) ? res.data : [];
    } catch {
      recentRequests = [];
    }
  }

  async function renderNewForm() {
    const seq = ++renderSeq;
    mode = 'new';
    activeTicketId = '';
    setTicketQuery('');
    attachedRequestId = '';
    bodyEl.className = '';
    bodyEl.innerHTML = `
      <div class="panel">
        <div class="ticket-detail-head">
          <h2>Open a new ticket</h2>
          <button type="button" class="btn ghost" data-back-list>Back to tickets</button>
        </div>
        <form data-ticket-form class="ticket-form">
          <div class="field">
            <label for="ticket-category">Category</label>
            <select id="ticket-category" name="category">
              ${CATEGORIES.map(([v, label]) => `<option value="${esc(v)}">${esc(label)}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label for="ticket-subject">Subject</label>
            <input id="ticket-subject" name="subject" type="text" maxlength="160" required placeholder="Short summary of the issue" />
          </div>
          <div class="field">
            <label for="ticket-message">Message</label>
            <textarea id="ticket-message" name="message" rows="6" maxlength="8192" required placeholder="Share what happened, the model ID, and any error code you saw."></textarea>
            <div class="ticket-secret-warn" data-secret-warn hidden>Secret-looking text detected. We will scrub it before sending.</div>
          </div>
          <div class="field">
            <label for="ticket-request-id">Attach recent request ID (optional)</label>
            <input id="ticket-request-id" name="request_id" type="text" maxlength="128" placeholder="req_... or click a recent request below" />
            <div class="ticket-recent-reqs" data-recent-reqs><span class="hint">Loading recent activity...</span></div>
          </div>
          <div class="row">
            <button type="submit" class="btn" data-submit-ticket>Submit ticket</button>
            <button type="button" class="btn ghost" data-back-list>Cancel</button>
            <span class="hint err" data-form-err hidden></span>
          </div>
        </form>
      </div>`;

    const msgEl = bodyEl.querySelector('#ticket-message');
    const subEl = bodyEl.querySelector('#ticket-subject');
    const warnEl = bodyEl.querySelector('[data-secret-warn]');
    const updateWarn = () => {
      if (warnEl) warnEl.hidden = !looksLikeSecret(`${subEl?.value || ''}\n${msgEl?.value || ''}`);
    };
    msgEl?.addEventListener('input', updateWarn);
    subEl?.addEventListener('input', updateWarn);

    await loadRecentRequests();
    if (disposed || seq !== renderSeq) return;
    const reqWrap = bodyEl.querySelector('[data-recent-reqs]');
    if (!reqWrap) return;
    if (recentRequests.length === 0) {
      reqWrap.innerHTML = '<span class="hint">No requests in the last 24 hours.</span>';
      return;
    }
    reqWrap.innerHTML = recentRequests
      .filter((r) => r?.request_id)
      .slice(0, 6)
      .map((r) => {
        const tag = r.status === 'error' ? (r.failure_reason || 'error') : 'ok';
        return `<button type="button" class="ticket-req-chip" data-pick-req="${esc(r.request_id)}">${esc(r.request_id.slice(0, 14))} · ${esc(tag)}</button>`;
      })
      .join('');
  }

  async function renderDetail(ticketId) {
    const seq = ++renderSeq;
    mode = 'detail';
    activeTicketId = ticketId;
    setTicketQuery(ticketId);
    bodyEl.className = '';
    bodyEl.innerHTML = `<div class="panel"><div class="empty">Loading thread...</div></div>`;

    try {
      const res = await getTicket(ticketId);
      if (disposed || seq !== renderSeq) return;
      const t = res?.ticket;
      const msgs = Array.isArray(res?.messages) ? res.messages : [];
      if (!t) {
        bodyEl.innerHTML = `<div class="panel"><div class="empty err">Ticket not found.</div><div class="row"><button type="button" class="btn ghost" data-back-list>Back to tickets</button></div></div>`;
        return;
      }
      const isClosed = t.status === 'closed';
      const cat = CATEGORY_LABEL[t.category] || t.category || 'General';
      const statusLabel = STATUS_LABELS[t.status] || t.status || 'Open';
      bodyEl.innerHTML = `
        <div class="panel">
          <div class="ticket-detail-head">
            <div class="ticket-detail-title-wrap">
              <button type="button" class="linkish" data-back-list>← All tickets</button>
              <h2>${esc(t.subject || 'Support request')}</h2>
              <div class="ticket-row-meta">
                ${esc(cat)} · ID <code>${esc(t.ticket_id)}</code>${t.attached_request_id ? ` · Request <code>${esc(t.attached_request_id)}</code>` : ''} · Updated ${esc(formatStamp(t.updated_at))}
              </div>
            </div>
            <div class="ticket-detail-actions">
              <span class="${statusBadgeClass(t.status)}">${esc(statusLabel)}</span>
              ${isClosed ? '' : '<button type="button" class="btn ghost" data-close-ticket>Mark closed</button>'}
            </div>
          </div>
          <div class="ticket-thread">
            ${msgs.map((m) => renderTicketMessageHtml(m, esc)).join('')}
          </div>
          ${isClosed ? `
            <p class="hint" style="margin:14px 0 0;">This ticket is closed. Open a new ticket if you need further help.</p>
          ` : `
            <form data-reply-form class="ticket-reply-form">
              <label for="ticket-reply" class="hint">Reply to this ticket</label>
              <textarea id="ticket-reply" name="message" rows="3" maxlength="8192" required placeholder="Add more detail or answer our question..."></textarea>
              <div class="ticket-secret-warn" data-reply-warn hidden>Secret-looking text detected. We will scrub it before sending.</div>
              <div class="row">
                <button type="submit" class="btn" data-send-reply>Send reply</button>
                <span class="hint err" data-reply-err hidden></span>
              </div>
            </form>
          `}
        </div>`;

      const replyInput = bodyEl.querySelector('#ticket-reply');
      const replyWarn = bodyEl.querySelector('[data-reply-warn]');
      replyInput?.addEventListener('input', () => {
        if (replyWarn) replyWarn.hidden = !looksLikeSecret(replyInput.value);
      });
    } catch (err) {
      if (handleAuthError(err) || disposed || seq !== renderSeq) return;
      bodyEl.innerHTML = `<div class="panel"><div class="empty err">${esc(err?.message || 'Could not load ticket.')}</div><div class="row"><button type="button" class="btn ghost" data-back-list>Back to tickets</button></div></div>`;
    }
  }

  function render() {
    const signedIn = authMode() === 'key';
    if (newBtn) newBtn.hidden = !signedIn;
    if (!signedIn) {
      mode = 'list';
      activeTicketId = '';
      bodyEl.className = '';
      bodyEl.innerHTML = renderSignedOutTicketsHtml(esc);
      return;
    }
    if (mode === 'new') renderNewForm();
    else if (mode === 'detail' && activeTicketId) renderDetail(activeTicketId);
    else renderList();
  }

  const onClick = async (e) => {
    if (e.target.closest('[data-signin]')) {
      openSignIn?.();
      return;
    }
    const chatTrigger = e.target.closest('[data-open-support-chat]');
    if (chatTrigger) {
      openChatDrawer(chatTrigger);
      return;
    }
    if (e.target.closest('[data-new-ticket]')) {
      renderNewForm();
      return;
    }
    if (e.target.closest('[data-back-list]')) {
      renderList();
      return;
    }
    const tabBtn = e.target.closest('[data-tab]');
    if (tabBtn) {
      activeTab = tabBtn.dataset.tab === 'resolved' ? 'resolved' : 'active';
      renderList();
      return;
    }
    const rowBtn = e.target.closest('[data-ticket-id]');
    if (rowBtn) {
      renderDetail(rowBtn.dataset.ticketId);
      return;
    }
    const reqChip = e.target.closest('[data-pick-req]');
    if (reqChip) {
      attachedRequestId = reqChip.dataset.pickReq || '';
      const input = bodyEl.querySelector('#ticket-request-id');
      if (input) input.value = attachedRequestId;
      return;
    }
    if (e.target.closest('[data-close-ticket]') && activeTicketId) {
      const btn = e.target.closest('[data-close-ticket]');
      const closingId = activeTicketId;
      const seqAtClick = renderSeq;
      btn.disabled = true;
      try {
        await closeTicket(closingId);
        if (disposed || seqAtClick !== renderSeq) return;
        toast?.('Ticket closed.');
        renderDetail(closingId);
      } catch (err) {
        btn.disabled = false;
        if (!handleAuthError(err)) toast?.(err?.message || 'Could not close ticket.');
      }
    }
  };

  const onSubmit = async (e) => {
    const createForm = e.target.closest('[data-ticket-form]');
    if (createForm) {
      e.preventDefault();
      const submitBtn = createForm.querySelector('[data-submit-ticket]');
      const errEl = createForm.querySelector('[data-form-err]');
      const category = createForm.querySelector('#ticket-category')?.value || 'general';
      const rawSub = createForm.querySelector('#ticket-subject')?.value || '';
      const rawMsg = createForm.querySelector('#ticket-message')?.value || '';
      const requestId = (createForm.querySelector('#ticket-request-id')?.value || '').trim();
      if (requestId && (looksLikeSecret(requestId) || !/^[A-Za-z0-9._:-]{1,128}$/.test(requestId))) {
        if (errEl) {
          errEl.textContent = 'Enter a valid request ID (no API keys).';
          errEl.hidden = false;
        }
        return;
      }
      const { text: subject, redacted: subRed } = redactSupportSecrets(rawSub.trim());
      const { text: message, redacted: msgRed } = redactSupportSecrets(rawMsg.trim());
      if (errEl) errEl.hidden = true;
      if (submitBtn) submitBtn.disabled = true;
      try {
        const res = await createTicket({
          channel: 'console_ticket',
          category,
          subject,
          message,
          request_id: requestId,
          source_page: '/console/tickets/',
        });
        if (subRed || msgRed || res?.redacted) {
          toast?.('Secret-looking text was removed before saving.');
        } else {
          toast?.('Ticket opened. Our support agent will reply shortly.');
        }
        renderDetail(res.ticket.ticket_id);
      } catch (err) {
        if (submitBtn) submitBtn.disabled = false;
        if (!handleAuthError(err) && errEl) {
          errEl.textContent = err?.message || 'Could not create ticket.';
          errEl.hidden = false;
        }
      }
      return;
    }

    const replyForm = e.target.closest('[data-reply-form]');
    if (replyForm && activeTicketId) {
      e.preventDefault();
      const submitBtn = replyForm.querySelector('[data-send-reply]');
      const errEl = replyForm.querySelector('[data-reply-err]');
      const rawMsg = replyForm.querySelector('#ticket-reply')?.value || '';
      const { text: message, redacted } = redactSupportSecrets(rawMsg.trim());
      const replyTicketId = activeTicketId;
      const seqAtSubmit = renderSeq;
      if (errEl) errEl.hidden = true;
      if (submitBtn) submitBtn.disabled = true;
      try {
        const res = await postTicketMessage(replyTicketId, message);
        if (disposed || seqAtSubmit !== renderSeq) return;
        if (redacted || res?.redacted) toast?.('Secret-looking text was removed before sending.');
        renderDetail(replyTicketId);
      } catch (err) {
        if (submitBtn) submitBtn.disabled = false;
        if (!handleAuthError(err) && errEl) {
          errEl.textContent = err?.message || 'Could not send reply.';
          errEl.hidden = false;
        }
      }
    }
  };

  root.addEventListener('click', onClick);
  root.addEventListener('submit', onSubmit);
  render();

  return () => {
    disposed = true;
    root.removeEventListener('click', onClick);
    root.removeEventListener('submit', onSubmit);
  };
}
