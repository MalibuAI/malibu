import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  DELETE_TICKET_TTL_MS, acceptDeleteCallback, blockerMessages, clearLocalAccountData, deleteErrorMessage, deletionLosses,
  deletionOutcome, hasWithdrawableCrypto, loadDeleteTicket, saveDeleteTicket, shownLosses, startDeleteSignIn, takeDeleteError, waivableReferrals,
} from '../console/account-deletion.mjs';

const TICKET = `madt_${'a'.repeat(64)}`;
const STATE = '11111111-2222-4333-8444-555555555555';

function memoryStorage(seed = {}) {
  const m = new Map(Object.entries(seed));
  return {
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

test('the deletion sign-in asks for a ticket, never a key', () => {
  const storage = memoryStorage();
  const url = new URL(startDeleteSignIn('https://api.malibu.tech', 'https://malibu.tech/console/auth/callback.html', 'google', { state: STATE, storage }));
  assert.equal(url.pathname, '/auth/google/start');
  assert.equal(url.searchParams.get('action'), 'delete_account');
  assert.equal(url.searchParams.get('return_to'), `https://malibu.tech/console/auth/callback.html?deleteaccount=${STATE}`);
});

test('a callback counts only in the tab that started it, once', () => {
  const storage = memoryStorage();
  assert.equal(acceptDeleteCallback(`?deleteaccount=${STATE}`, `#delete_ticket=${TICKET}`, { storage }), false);
  assert.equal(loadDeleteTicket(Date.now(), storage), '');
  startDeleteSignIn('https://api.malibu.tech', 'https://malibu.tech/cb', 'github', { state: STATE, storage });
  assert.equal(acceptDeleteCallback(`?deleteaccount=${STATE}`, `#delete_ticket=${TICKET}`, { storage }), true);
  assert.equal(loadDeleteTicket(Date.now(), storage), TICKET);
  assert.equal(acceptDeleteCallback(`?deleteaccount=${STATE}`, `#delete_ticket=${TICKET}`, { storage }), false);
});

test('a failed sign-in is reported once and leaves no ticket', () => {
  const storage = memoryStorage();
  startDeleteSignIn('https://api.malibu.tech', 'https://malibu.tech/cb', 'github', { state: STATE, storage });
  assert.equal(acceptDeleteCallback(`?deleteaccount=${STATE}&error=deletion_account_not_found`, '', { storage }), true);
  assert.equal(takeDeleteError(storage), 'deletion_account_not_found');
  assert.equal(takeDeleteError(storage), '');
  assert.equal(loadDeleteTicket(Date.now(), storage), '');
});

test('a ticket expires locally before the server drops it', () => {
  const storage = memoryStorage();
  assert.equal(saveDeleteTicket(TICKET, 1000, storage), true);
  assert.equal(loadDeleteTicket(1000 + DELETE_TICKET_TTL_MS, storage), '');
  assert.ok(DELETE_TICKET_TTL_MS < 10 * 60 * 1000);
});

test('the losses name the balance and the subscription', () => {
  const lines = deletionLosses({ unspent_balance: '4.5', promo_credit: '0', subscription_active: true }).join('\n');
  assert.match(lines, /\$4\.50/);
  assert.match(lines, /subscription\. It ends now/);
  assert.match(deletionLosses({ subscription_active: true, subscription_ends_utc: '2027-01-20T23:30:00Z' }).join('\n'), /paid until January 20, 2027\. It ends now/);
  assert.doesNotMatch(lines, /promotional/);
  assert.equal(hasWithdrawableCrypto({ unspent_crypto: '0' }), false);
  assert.equal(blockerMessages(['something_new']).length, 1);
});

test('only referral earnings, and only on their own, can be given up here', () => {
  assert.equal(waivableReferrals({ affiliate_unpaid: '3.20', blockers: ['affiliate_earnings_unpaid'] }), '3.20');
  assert.equal(waivableReferrals({ affiliate_unpaid: '3.20', blockers: ['affiliate_earnings_unpaid', 'amount_owed'] }), '');
  assert.equal(waivableReferrals({ seller_unpaid: '3.20', blockers: ['seller_earnings_unpaid'] }), '');
});

test('only the gateway can say that an account is deleted', () => {
  assert.equal(deletionOutcome({ status: 'deleted' }), 'deleted');
  assert.equal(deletionOutcome({ status: 'in_progress' }), 'in_progress');
  assert.equal(deletionOutcome({ status: 'needs_support' }), 'needs_support');
  for (const status of ['failed', 'error', 'cancelled', 'unknown']) {
    assert.equal(deletionOutcome({ status }), '', status);
  }
  assert.equal(deletionOutcome({ code: 'account_deleted' }), 'in_progress');
  assert.equal(deletionOutcome({ code: 'account_deletion_needs_support' }), 'needs_support');
  for (const code of ['api_key_revoked', 'account_blocked', 'invalid_api_key', 'account_deletion_unavailable', '']) {
    assert.equal(deletionOutcome({ code }), '', code);
  }
  for (const code of ['api_key_revoked', 'account_blocked', 'account_deletion_changed']) assert.match(deleteErrorMessage(code), /Nothing was deleted/);
  for (const [code, status] of [['account_deletion_unknown', 503], ['api_key_lookup_failed', 500], ['', 502]]) {
    assert.doesNotMatch(deleteErrorMessage(code, status), /Nothing was deleted/, `${code}:${status}`);
  }
  assert.match(deleteErrorMessage('', 429), /Too many attempts/);
  assert.deepEqual(blockerMessages(null), []);
  assert.equal(waivableReferrals({ affiliate_unpaid: 'Infinity', blockers: ['affiliate_earnings_unpaid'] }), '');
});

test('the request repeats what the owner was shown', () => {
  assert.deepEqual(shownLosses({ unspent_balance: '4.50', promo_credit: '0', subscription_active: true, subscription_ends_utc: '2027-01-20T00:00:00Z', affiliate_unpaid: '1' }),
    { unspent_balance: '4.50', promo_credit: '0', subscription_active: true, subscription_ends_utc: '2027-01-20T00:00:00Z' });
  assert.deepEqual(shownLosses(), { unspent_balance: '', promo_credit: '', subscription_active: false, subscription_ends_utc: '' });
});

test('deletion clears the account from this browser and nothing else', () => {
  const local = memoryStorage({ 'malibu.mp.key': 'k', 'malibu.threads': '[]', 'malibu.settings': '{}', other: '1' });
  const session = memoryStorage({ 'malibu.demo.token': 't' });
  clearLocalAccountData({ local, session });
  assert.equal(local.length, 1);
  assert.equal(local.getItem('other'), '1');
  assert.equal(session.length, 0);
});

test('Settings, the callback page and the legal pages agree', async () => {
  const read = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8');
  const [settings, callback, api, terms, privacy] = await Promise.all([
    'console/views/settings.js', 'console/auth/callback.html', 'console/api.js', 'terms/index.html', 'privacy/index.html',
  ].map(read));
  assert.match(settings, /mountAccountDeletion\(root/);
  const branch = callback.slice(callback.indexOf("if (params.has('deleteaccount'))"), callback.indexOf('} else if (error || !handoff)'));
  const strip = callback.indexOf('history.replaceState(null');
  assert.ok(strip > 0 && strip < callback.indexOf('new URLSearchParams(search)'), 'one-time values leave the URL first');
  assert.doesNotMatch(branch, /exchangeHandoff|saveKey/);
  assert.match(api, /removeItem\('malibu\.account\.delete_ticket'\)/);
  assert.match(api, /removeItem\('malibu\.account\.delete_state'\)/);
  assert.match(api, /removeItem\('malibu\.account\.delete_error'\)/);
  assert.match(api, /removeItem\('malibu\.account\.deleted'\)/);
  assert.match(terms, /Deletion is permanent\./);
  assert.match(terms, /delete your account in Console Settings/);
  assert.equal(privacy.match(/delete your account yourself in Console Settings/g)?.length, 2, 'Global and EU notices');
  assert.equal(privacy.match(/keep a one-way keyed hash of the sign-ins and verified email address/g)?.length, 2, 'both notices disclose the sign-in hold');
  for (const text of [/and to enforce subscription bans, never the full card number/g, /<strong>Subscription bans\.<\/strong>/g,
    /give our card payment processor the card identifiers of banned accounts/g, /While a subscription ban is in place, we keep/g]) {
    assert.equal(privacy.match(text)?.length, 2, `both notices: ${text}`);
  }
  assert.match(terms, /<strong>Refusing new subscriptions\.<\/strong>/);
});
