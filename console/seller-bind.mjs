// Fresh GitHub sign-in for a seller's first payout-wallet bind (SPEC-056).
// Pure helpers shared by the Earn view and /console/auth/callback.html.
//
// Flow: the Earn tab opens GET /auth/github/start?action=seller_bind in a
// pop-up so its in-memory state (including the provider key) survives. The
// callback page reads the one-time ticket from the URL fragment, strips the
// URL, and hands the result to the Earn tab over a same-origin
// BroadcastChannel. The Earn tab accepts it only for the state it generated,
// keeps the ticket in sessionStorage, and sends it once as
// X-Malibu-Seller-Bind-Ticket with the wallet-signed bind.
//
// When a pop-up cannot open (blocked, or a wallet's in-app browser), the same
// sign-in runs in this tab instead (&sametab=1). The callback then checks the
// state against this tab's sessionStorage, keeps the ticket, and returns to
// Earn; the provider key has to be added again.

export const SELLER_BIND_CHANNEL = 'malibu-seller-bind';
export const SELLER_BIND_HEADER = 'X-Malibu-Seller-Bind-Ticket';
export const SELLER_BIND_TICKET_KEY = 'malibu.earn.seller_bind';
export const SELLER_BIND_STATE_KEY = 'malibu.earn.seller_bind_state';
export const SELLER_BIND_ERROR_KEY = 'malibu.earn.seller_bind_error';
// The pop-up sign-in gives up after 3 minutes with no answer.
export const SELLER_BIND_SIGNIN_TIMEOUT_MS = 3 * 60 * 1000;
// The server expires a ticket after 10 minutes; expire it locally a little
// sooner so a bind never races the server clock.
export const SELLER_BIND_TTL_MS = 10 * 60 * 1000;
const CLOCK_MARGIN_MS = 30 * 1000;

const TICKET_RE = /^msbt_[0-9a-f]{64}$/;
const STATE_RE = /^[0-9a-f-]{16,64}$/i;

export function isBindTicket(t) {
  return TICKET_RE.test(String(t || ''));
}

export function isBindState(s) {
  return STATE_RE.test(String(s || ''));
}

export function sellerBindStartUrl(oauthOrigin, callbackUrl, state, { sameTab = false, provider = 'github' } = {}) {
  const prov = provider === 'google' ? 'google' : 'github';
  const params = new URLSearchParams({
    action: 'seller_bind',
    return_to: `${callbackUrl}?sellerbind=${encodeURIComponent(state)}${sameTab ? '&sametab=1' : ''}`,
  });
  return `${oauthOrigin}/auth/${prov}/start?${params}`;
}

// What the callback URL says, without side effects. The ticket is only ever
// read from the fragment, which browsers never send to a server.
export function parseSellerBindCallback(search, hash) {
  const q = new URLSearchParams(String(search || '').replace(/^\?/, ''));
  const f = new URLSearchParams(String(hash || '').replace(/^#/, ''));
  return {
    state: q.get('sellerbind') || '',
    sameTab: q.get('sametab') === '1',
    ticket: f.get('seller_bind') || '',
    handoff: q.get('handoff') || '',
    bindError: q.get('seller_bind_error') || '',
    error: q.get('error') || '',
  };
}

// The message the callback sends to the Earn tab. Four callback cases:
//   1. existing account, success:  #seller_bind=<ticket>          -> ticket
//   2. new account, success:       ?handoff=…#seller_bind=<ticket> -> other_account
//   3. new account, no ticket:     ?handoff=…&seller_bind_error=c  -> other_account
//   4. existing account, failure:  ?error=<code>                   -> error
// A handoff means GitHub signed in as an account that is not the one this
// Console is using, so its ticket could never bind here. The handoff is never
// exchanged from this flow.
export function sellerBindResult(parsed) {
  const state = isBindState(parsed?.state) ? parsed.state : '';
  if (parsed?.handoff) return { type: 'seller_bind', state, result: 'other_account', code: 'seller_bind_other_account' };
  if (parsed?.error) return { type: 'seller_bind', state, result: 'error', code: String(parsed.error).slice(0, 64) };
  if (isBindTicket(parsed?.ticket)) return { type: 'seller_bind', state, result: 'ticket', ticket: parsed.ticket };
  return { type: 'seller_bind', state, result: 'error', code: parsed?.bindError ? String(parsed.bindError).slice(0, 64) : 'seller_bind_ticket_failed' };
}

function store(s) {
  try { return s || globalThis.sessionStorage || null; } catch { return null; }
}

export function saveBindTicket(ticket, now = Date.now(), storage) {
  if (!isBindTicket(ticket)) return null;
  const rec = { ticket, expiresAt: now + SELLER_BIND_TTL_MS - CLOCK_MARGIN_MS };
  try { store(storage)?.setItem(SELLER_BIND_TICKET_KEY, JSON.stringify(rec)); } catch { /* storage blocked */ }
  return rec;
}

// The current ticket, or null once it has expired (then it is removed).
export function loadBindTicket(now = Date.now(), storage) {
  const s = store(storage);
  let rec = null;
  try { rec = JSON.parse(s?.getItem(SELLER_BIND_TICKET_KEY) || 'null'); } catch { rec = null; }
  if (!rec || !isBindTicket(rec.ticket) || !(Number(rec.expiresAt) > now)) {
    try { s?.removeItem(SELLER_BIND_TICKET_KEY); } catch { /* noop */ }
    return null;
  }
  return { ticket: rec.ticket, expiresAt: Number(rec.expiresAt) };
}

export function clearBindTicket(storage) {
  try { store(storage)?.removeItem(SELLER_BIND_TICKET_KEY); } catch { /* noop */ }
}

// Whole minutes left, rounded up, for "valid for N min".
export function ticketMinutesLeft(rec, now = Date.now()) {
  if (!rec) return 0;
  return Math.max(0, Math.ceil((Number(rec.expiresAt) - now) / 60000));
}

// What the Earn view does with a bind or sign-in failure.
//   signin:  ask for a fresh GitHub sign-in (the ticket is gone)
//   resign:  keep the ticket, ask the wallet to sign again
//   locked:  a wallet is already bound; reload it
//   retry:   transient; try again
export function bindFailureAction(code) {
  switch (String(code || '')) {
    case 'seller_fresh_signin_required':
    case 'seller_bind_ticket_failed':
    case 'seller_bind_other_account':
      return 'signin';
    case 'siwe_verification_failed':
    case 'payout_wallet_signature_required':
    case 'wallet_signature_rejected':
    case 'wallet_sign_failed':
    case 'challenge_mismatch':
      return 'resign';
    case 'payout_wallet_locked':
      return 'locked';
    default:
      return 'retry';
  }
}

// A full-page Console GitHub sign-in (action=mint) may also come back with
// #seller_bind=<ticket> next to ?handoff=, so a new seller does not need a
// second GitHub prompt at the payout step. Strip the fragment from the
// address bar and history at once; return the ticket only if it is valid.
// The caller stores it only after the handoff exchange succeeds.
export function captureSignInTicket(loc, hist) {
  const hash = String(loc?.hash || '');
  if (!hash) return '';
  const f = new URLSearchParams(hash.replace(/^#/, ''));
  if (!f.has('seller_bind')) return '';
  try { hist?.replaceState(null, '', `${loc.pathname || ''}${loc.search || ''}`); } catch { /* noop */ }
  const t = f.get('seller_bind');
  return isBindTicket(t) ? t : '';
}

// Same-tab sign-in: the state must be the one this tab saved before leaving.
// Spends the saved state either way.
export function takeSameTabState(state, storage) {
  const s = store(storage);
  let saved = '';
  try { saved = s?.getItem(SELLER_BIND_STATE_KEY) || ''; s?.removeItem(SELLER_BIND_STATE_KEY); } catch { saved = ''; }
  return Boolean(saved) && isBindState(state) && saved === state;
}

// A bind or sign-in error to show once when Earn mounts after a same-tab
// sign-in.
export function saveBindError(code, storage) {
  try { store(storage)?.setItem(SELLER_BIND_ERROR_KEY, String(code || '').slice(0, 64)); } catch { /* noop */ }
}

export function takeBindError(storage) {
  const s = store(storage);
  try {
    const code = s?.getItem(SELLER_BIND_ERROR_KEY) || '';
    s?.removeItem(SELLER_BIND_ERROR_KEY);
    return /^[a-z0-9_]{1,64}$/.test(code) ? code : '';
  } catch { return ''; }
}

// The wallet signs only Malibu's seller sign-in message: malibu.tech, the
// seller auth URI, this address, Base, and the nonce that will be sent back.
export const SELLER_SIWE_DOMAIN = 'malibu.tech';
export const SELLER_SIWE_URI = 'https://malibu.tech/seller/auth';

export function challengeMatches(message, address, nonce, chainId = 8453) {
  const m = String(message || '');
  const lines = m.split('\n');
  if (lines[0] !== `${SELLER_SIWE_DOMAIN} wants you to sign in with your Ethereum account:`) return false;
  if (!lines.includes(`URI: ${SELLER_SIWE_URI}`) || !lines.includes('Version: 1')) return false;
  if (String(lines[1] || '').toLowerCase() !== String(address || '').toLowerCase()) return false;
  if (!lines.includes(`Chain ID: ${chainId}`)) return false;
  return Boolean(nonce) && lines.includes(`Nonce: ${nonce}`);
}
