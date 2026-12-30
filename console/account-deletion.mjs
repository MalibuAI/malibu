// Permanent account deletion (SPEC-006 §5.16). Pure helpers shared by the
// Settings view and /console/auth/callback.html.
//
// Flow: Settings shows what will be lost, then asks for a fresh sign-in.
// GitHub and Google run in this tab (/auth/<provider>/start?action=delete_account)
// and come back to the callback page with a one-time ticket in the URL
// fragment; a wallet signs a deletion message, or the owner enters a mailed
// code, and gets the same ticket. The ticket stays in sessionStorage and is
// spent by POST /v1/account/deletion.

export const DELETE_STATE_KEY = 'malibu.account.delete_state';
export const DELETE_TICKET_KEY = 'malibu.account.delete_ticket';
export const DELETE_ERROR_KEY = 'malibu.account.delete_error';
const DELETED_NOTICE_KEY = 'malibu.account.deleted';
export const DELETE_CONFIRM_WORD = 'DELETE';
export const DELETE_RETURN_URL = '/console/?view=settings';
// The server expires a ticket after 10 minutes; stop using it a little sooner.
export const DELETE_TICKET_TTL_MS = 9.5 * 60 * 1000;

const TICKET_RE = /^madt_[0-9a-f]{64}$/;
const STATE_RE = /^[0-9a-f-]{16,64}$/i;
const CODE_RE = /^[a-z0-9_]{1,64}$/;

function store(s) {
  try { return s || globalThis.sessionStorage || null; } catch { return null; }
}

function take(key, storage) {
  const s = store(storage);
  try {
    const v = s?.getItem(key) || '';
    s?.removeItem(key);
    return v;
  } catch { return ''; }
}

export function isDeleteTicket(t) {
  return TICKET_RE.test(String(t || ''));
}

export function saveDeleteTicket(ticket, now = Date.now(), storage) {
  if (!isDeleteTicket(ticket)) return false;
  try {
    store(storage).setItem(DELETE_TICKET_KEY, JSON.stringify({ ticket, expiresAt: now + DELETE_TICKET_TTL_MS }));
    return true;
  } catch { return false; }
}

// The current ticket, or '' once it has expired (then it is removed).
export function loadDeleteTicket(now = Date.now(), storage) {
  let rec = null;
  try { rec = JSON.parse(store(storage)?.getItem(DELETE_TICKET_KEY) || 'null'); } catch { rec = null; }
  if (rec && isDeleteTicket(rec.ticket) && Number(rec.expiresAt) > now) return rec.ticket;
  clearDeleteTicket(storage);
  return '';
}

export function clearDeleteTicket(storage) {
  take(DELETE_TICKET_KEY, storage);
}

// Saves a one-time state for this tab and returns the sign-in URL, or '' when
// the browser blocks site data (the sign-in could not come back).
export function startDeleteSignIn(oauthOrigin, callbackUrl, provider, { state = crypto.randomUUID(), storage } = {}) {
  try {
    const s = store(storage);
    s.setItem(DELETE_STATE_KEY, state);
    if (s.getItem(DELETE_STATE_KEY) !== state) return '';
  } catch { return ''; }
  const params = new URLSearchParams({
    action: 'delete_account',
    return_to: `${callbackUrl}?deleteaccount=${encodeURIComponent(state)}`,
  });
  return `${oauthOrigin}/auth/${provider === 'google' ? 'google' : 'github'}/start?${params}`;
}

// Handles the callback URL of a deletion sign-in. The ticket or error is kept
// only when this tab started the sign-in. Returns false otherwise.
export function acceptDeleteCallback(search, hash, { now = Date.now(), storage } = {}) {
  const q = new URLSearchParams(String(search || '').replace(/^\?/, ''));
  const f = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  const state = q.get('deleteaccount') || '';
  const saved = take(DELETE_STATE_KEY, storage);
  if (!STATE_RE.test(state) || saved !== state) return false;
  if (saveDeleteTicket(f.get('delete_ticket'), now, storage)) return true;
  clearDeleteTicket(storage);
  const code = q.get('error') || '';
  try { store(storage).setItem(DELETE_ERROR_KEY, CODE_RE.test(code) ? code : 'handoff_failed'); } catch { return false; }
  return true;
}

export function takeDeleteError(storage) {
  const code = take(DELETE_ERROR_KEY, storage);
  return CODE_RE.test(code) ? code : '';
}

// Shown once by Settings after the console reloads without the account.
export function saveDeletedNotice(status, storage) {
  try { store(storage).setItem(DELETED_NOTICE_KEY, status); } catch { /* storage blocked */ }
}

export function takeDeletedNotice(storage) {
  return take(DELETED_NOTICE_KEY, storage);
}

const ERRORS = {
  deletion_account_not_found: 'That sign-in does not belong to a Malibu account. Nothing was deleted. Use the sign-in you use for this account.',
  deletion_sign_in_required: 'That sign-in does not match this account, or it has expired. Nothing was deleted. Sign in again.',
  email_code_invalid: 'That code is not right. Check your email and try again.',
  email_code_expired: 'That code expired. Request a new one.',
  email_code_locked: 'Too many wrong codes. Request a new one.',
  email_auth_rate_limited: 'Too many codes requested. Try again in an hour. After 5 codes in one day, wait until the next day.',
  wallet_challenge_rate_limited: 'Too many attempts. Wait a few minutes, then try again.',
  email_send_failed: 'We could not send the email. Nothing was deleted. Try again.',
  deletion_wallet_mismatch: 'That wallet does not sign in to this account. Connect the one that does.',
  account_deletion_unavailable: 'Account deletion is unavailable right now. Nothing was deleted. Try again in a minute.',
  account_deletion_unknown: 'We could not check the state of your account. Try again in a minute, or write to team@malibu.tech.',
  account_deletion_blocked: 'This account cannot be deleted here yet. Nothing was deleted.',
  account_deletion_changed: 'Your account has more to lose than this page showed. Nothing was deleted. Check the list again.',
  account_blocked: 'This account is suspended. Nothing was deleted. Write to team@malibu.tech.',
  api_key_revoked: 'The key in this browser no longer works. Nothing was deleted. Sign in again, then come back here.',
  invalid_api_key: 'The key in this browser no longer works. Nothing was deleted. Sign in again, then come back here.',
  rate_limited: 'Too many attempts. Wait a minute, then try again.',
};

// A server error we do not know says nothing about what was deleted.
export function deleteErrorMessage(code, status = 0) {
  if (Object.hasOwn(ERRORS, code)) return ERRORS[code];
  if (status === 429) return ERRORS.rate_limited;
  if (status >= 500) return ERRORS.account_deletion_unknown;
  return 'The sign-in did not finish. Nothing was deleted. Try again.';
}

// What a started deletion is reported as: 'deleted', 'in_progress' or
// 'needs_support', from the answer's status or an error code. '' means that the
// account is not deleted: a revoked key or a suspension is no proof of it.
export function deletionOutcome({ status = '', code = '' } = {}) {
  if (status === 'deleted' || status === 'in_progress' || status === 'needs_support') return status;
  if (status) return '';
  if (code === 'account_deleted') return 'in_progress';
  return code === 'account_deletion_needs_support' ? 'needs_support' : '';
}

// The part of the preview the gateway compares before it deletes.
export function shownLosses(p = {}) {
  return {
    unspent_balance: String(p.unspent_balance ?? ''),
    promo_credit: String(p.promo_credit ?? ''),
    subscription_active: p.subscription_active === true,
    subscription_ends_utc: String(p.subscription_ends_utc ?? ''),
  };
}

const BLOCKERS = {
  affiliate_earnings_unpaid: 'You have unpaid referral earnings. Turn them into credit first, or write to us.',
  amount_owed: 'This account has an amount to settle with us first.',
  seller_earnings_unpaid: 'You have unpaid seller earnings. Write to us and we will settle them.',
  account_under_review: 'This account is under review.',
  partner_account: 'This is a partner account.',
  no_sign_in: 'This account has no sign-in we can check here, so we have to check that it is yours.',
};

// Unpaid referral earnings the owner may give up here, when nothing else
// blocks the deletion: '' or the exact amount to send back.
export function waivableReferrals(p = {}) {
  const only = Array.isArray(p.blockers) && p.blockers.length === 1 && p.blockers[0] === 'affiliate_earnings_unpaid';
  const n = Number(p.affiliate_unpaid);
  return only && Number.isFinite(n) && n > 0 ? String(p.affiliate_unpaid) : '';
}

export function blockerMessages(blockers = []) {
  const list = Array.isArray(blockers) ? blockers : [];
  return list.map((b) => (Object.hasOwn(BLOCKERS, b) ? BLOCKERS[b] : 'This account needs a manual check.'));
}

export function usd(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return '';
  return n < 0.01 ? 'less than $0.01' : `$${n.toFixed(2)}`;
}

// What the owner loses, from GET /v1/account/deletion.
export function deletionLosses(p = {}) {
  const out = [];
  const balance = usd(p.unspent_balance);
  const promo = usd(p.promo_credit);
  if (balance) out.push(`Your unspent balance: ${balance}.`);
  if (promo) out.push(`Your promotional credit: ${promo}.`);
  if (p.subscription_active) {
    const ends = new Date(p.subscription_ends_utc || NaN);
    const until = Number.isNaN(ends.getTime()) ? '' : `, paid until ${ends.toLocaleDateString('en-US', { dateStyle: 'long', timeZone: 'UTC' })}`;
    out.push(`Your subscription${until}. It ends now, not at the end of the paid period.`);
  }
  out.push('All API keys. Apps that use them stop working at once.');
  out.push('Your sign-in, key names, support messages, survey answers and saved card.');
  return out;
}

export function hasWithdrawableCrypto(p = {}) {
  return Number(p.unspent_crypto) > 0;
}

// Removes what this browser keeps for the account: keys, chats, settings and
// sign-in state.
export function clearLocalAccountData({ local, session } = {}) {
  for (const pick of [() => local || globalThis.localStorage, () => session || globalThis.sessionStorage]) {
    try {
      const s = pick();
      const keys = [];
      for (let i = 0; i < s.length; i += 1) keys.push(s.key(i));
      for (const k of keys) if (/^malibu[._]/.test(k)) s.removeItem(k);
    } catch { /* storage blocked */ }
  }
  // The image and video studios' hand-off frame (console/start-frame.mjs).
  try { globalThis.indexedDB?.deleteDatabase('malibu-studio'); } catch { /* storage blocked */ }
}
