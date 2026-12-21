export const CATEGORIES = [
  ['billing', 'Billing & Refunds'],
  ['plans', 'Pricing & Tiers'],
  ['api_error', 'API / Model Error'],
  ['account_keys', 'Account & Keys'],
  ['general', 'General'],
  ['other', 'Other'],
];

export const STATUS_LABELS = {
  open: 'Open',
  waiting_on_user: 'Waiting on you',
  escalated: 'With a human',
  resolved: 'Resolved',
  closed: 'Closed',
};

export const CATEGORY_LABEL = Object.fromEntries(CATEGORIES);

export function formatStamp(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatRoleLabel(msg) {
  if (msg?.sender_role === 'user') return 'You';
  if (msg?.sender_label) return msg.sender_label;
  return msg?.sender_role === 'operator' || msg?.sender_role === 'approver'
    ? 'Malibu Support'
    : 'Malibu Support Agent';
}

export function statusBadgeClass(status) {
  if (status === 'escalated') return 'ticket-status is-escalated';
  if (status === 'waiting_on_user') return 'ticket-status is-waiting';
  if (status === 'resolved' || status === 'closed') return 'ticket-status is-closed';
  return 'ticket-status is-open';
}

export function renderSignedOutTicketsHtml(esc) {
  return `
    <div class="panel">
      <h2>Support and Tickets</h2>
      <p class="hint">Sign in to open account-linked tickets, attach a recent request ID, and keep your full support history here. If you just have a quick question before signing in, open the live chat drawer in the bottom-right corner.</p>
      <div class="row">
        <button class="btn" type="button" data-signin>Sign in (GitHub or Wallet)</button>
        <button class="btn ghost" type="button" data-open-support-chat>Open live chat</button>
      </div>
    </div>`;
}

export function renderTicketRowHtml(t, esc) {
  const cat = CATEGORY_LABEL[t.category] || t.category || 'General';
  const statusLabel = STATUS_LABELS[t.status] || t.status || 'Open';
  const channelNote = t.channel === 'console_chat' || t.channel === 'web_chat' ? 'Chat' : 'Ticket';
  return `
    <button type="button" class="ticket-row" data-ticket-id="${esc(t.ticket_id)}">
      <div class="ticket-row-main">
        <div class="ticket-row-subject">${esc(t.subject || 'Support request')}</div>
        <div class="ticket-row-meta">${esc(cat)} · ${esc(channelNote)} · ${esc(String(t.message_count || 1))} msg · ${esc(formatStamp(t.updated_at))}</div>
      </div>
      <span class="${statusBadgeClass(t.status)}">${esc(statusLabel)}</span>
    </button>`;
}

export function renderTicketMessageHtml(m, esc) {
  const isUser = m.sender_role === 'user';
  const isOperator = m.sender_role === 'operator' || m.sender_role === 'approver';
  return `
    <article class="ticket-msg ${isUser ? 'is-user' : 'is-staff'}${isOperator ? ' is-operator' : ''}">
      <div class="ticket-msg-meta">
        <span>${esc(formatRoleLabel(m))}</span>
        <span>${esc(formatStamp(m.created_at))}</span>
      </div>
      <div class="ticket-msg-body">${esc(m.body || '')}</div>
    </article>`;
}
