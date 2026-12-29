import { OAUTH_ORIGIN, authCallbackUrl } from '../auth.js';
import {
  createDeletionWalletChallenge, deleteAccount, getAccountDeletion, loadKey, sendDeletionCode,
  verifyDeletionCode, verifyDeletionWallet,
} from '../api.js';
import {
  DELETE_CONFIRM_WORD, DELETE_RETURN_URL, blockerMessages, clearDeleteTicket, clearLocalAccountData, deleteErrorMessage,
  deletionLosses, deletionOutcome, hasWithdrawableCrypto, loadDeleteTicket, saveDeleteTicket,
  saveDeletedNotice, shownLosses, startDeleteSignIn, takeDeleteError, takeDeletedNotice, usd, waivableReferrals,
} from '../account-deletion.mjs';
import { connectWalletAccount, discoverWalletProviders, signChallengeWithWallet } from '../../src/wallet-auth.mjs';

const SUPPORT = '<a href="mailto:team@malibu.tech?subject=Delete%20my%20account">team@malibu.tech</a>';

const MARKUP = `
  <div class="panel account-delete" data-account-delete>
    <h2>Delete account</h2>
    <p class="hint" style="margin-top:0;">Permanently deletes your Malibu account. It cannot be undone.</p>
    <div class="row" data-del-start>
      <button class="btn danger" type="button" data-del-open>Delete account…</button>
    </div>
    <div data-del-body hidden>
      <p class="hint" data-del-account></p>
      <p>You will lose:</p>
      <ul data-del-losses></ul>
      <p data-del-seller hidden>Your wallet also has a separate seller account. This does not delete it. Write to ${SUPPORT} if you want it deleted too.</p>
      <p class="hint">If you want a refund, <a href="/terms/#refunds" target="_blank" rel="noopener">ask for it</a> at ${SUPPORT} before you delete. <span data-del-crypto hidden>Part of your balance came from crypto, and some earlier USDC deposits can still be withdrawn.</span></p>
      <p class="hint">Do not send crypto to your deposit address after this: it will not reach any account. We keep payment and usage records without your profile. If you open a new account with the same sign-in or email within 30 days, it gets no free quota, promo codes or referral credit until the 30 days are over. See the <a href="/privacy/#after-deletion" target="_blank" rel="noopener">Privacy Policy</a>.</p>
      <div data-del-blocked hidden>
        <p><strong>You cannot delete this account here yet.</strong></p>
        <ul data-del-blockers></ul>
        <p class="hint">Write to ${SUPPORT} and we will help.</p>
      </div>
      <div data-del-signin hidden>
        <p>First, sign in again to confirm that this account is yours.</p>
        <div class="row" data-del-providers></div>
        <form data-del-code-form hidden>
          <div class="field">
            <label for="delete-code">6-digit code from your email</label>
            <input id="delete-code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" data-del-code />
          </div>
          <button class="btn ghost" type="submit">Confirm code</button>
        </form>
      </div>
      <form data-del-form hidden>
        <label data-del-waive-row hidden><input type="checkbox" data-del-waive /> <span data-del-waive-text></span></label>
        <div class="field">
          <label for="delete-confirm">Type ${DELETE_CONFIRM_WORD} to confirm</label>
          <input id="delete-confirm" type="text" autocomplete="off" autocapitalize="characters" spellcheck="false" data-del-word />
        </div>
        <button class="btn danger" type="submit" data-del-submit disabled>Delete my account for good</button>
      </form>
      <div class="row"><button class="btn ghost" type="button" data-del-cancel>Cancel</button></div>
    </div>
    <p class="hint" data-del-status role="status" aria-live="polite" hidden></p>
  </div>`;

function errorCode(err) {
  return String(err?.body?.error?.code || '');
}

const DELETED_TEXT = {
  deleted: 'Your account is closed, your keys no longer work, and your personal data has been removed from our active systems.',
  in_progress: 'Your account is closed and your keys no longer work. We are still removing your data; you do not need to do anything.',
  needs_support: `Your account is closed and your keys no longer work, but we could not close its billing. Our support team has been told. Write to ${SUPPORT} if you had a subscription or have questions.`,
};

// Shown when this browser has signed in to another account meanwhile.
const OTHER_ACCOUNT_DELETED = {
  deleted: 'The account you deleted is closed. This browser is now signed in to another account, which was not changed. Chats saved in this browser are still here; clear them in your browser if they are not yours.',
  needs_support: 'The account you deleted is closed, but we could not close its billing. Our support team has been told. This browser is now signed in to another account, which was not changed. Chats saved in this browser are still here; clear them in your browser if they are not yours.',
};

function showDeleted(root, outcome) {
  for (const el of root.children) el.hidden = true;
  root.insertAdjacentHTML('beforeend', `
    <div class="panel" data-account-deleted>
      <h2>Account deleted</h2>
      <p role="status"></p>
      <div class="row"><a class="btn" href="/">Go to malibu.tech</a></div>
    </div>`);
  root.querySelector('[data-account-deleted] p').innerHTML = DELETED_TEXT[outcome] || DELETED_TEXT.in_progress;
}

/** Adds the Delete account panel to the Settings view. */
export function mountAccountDeletion(root) {
  const deleted = takeDeletedNotice();
  if (deleted) {
    showDeleted(root, deleted);
    return;
  }
  if (!loadKey()) return;
  root.insertAdjacentHTML('beforeend', MARKUP);
  const panel = root.querySelector('[data-account-delete]');
  const $ = (name) => panel.querySelector(`[data-del-${name}]`);
  let busy = false;
  let waivable = '';
  let challengeId = '';
  let shown = shownLosses();
  // Another tab can sign in as someone else while this panel is open.
  let accountKey = '';

  function status(text) {
    $('status').textContent = text;
    $('status').hidden = !text;
  }

  function ready() {
    const ok = $('word').value.trim() === DELETE_CONFIRM_WORD && (!waivable || $('waive').checked);
    $('submit').disabled = !ok;
    return ok;
  }

  function close() {
    accountKey = '';
    clearDeleteTicket();
    $('word').value = '';
    $('waive').checked = false;
    challengeId = '';
    $('code-form').hidden = true;
    ready();
    $('body').hidden = true;
    $('start').hidden = false;
    status('');
  }

  // Whether the key now in this browser belongs to a deleted account too: a new
  // key of the same one. No clear answer counts as another account.
  async function keyIsDeleted(key) {
    try {
      await getAccountDeletion();
      return false;
    } catch (err) {
      // Yet another sign-in may have replaced the key while this was checked.
      return loadKey() === key && Boolean(deletionOutcome({ code: errorCode(err) }));
    }
  }

  // The chat and other views still hold the account in memory, so reload the
  // console before saying it is done.
  async function finished(outcome) {
    const current = loadKey();
    if (current && accountKey && current !== accountKey && !(await keyIsDeleted(current))) {
      // Another tab signed in as someone else meanwhile: that account's key
      // and chats are not ours to remove.
      close();
      status(OTHER_ACCOUNT_DELETED[outcome] || OTHER_ACCOUNT_DELETED.deleted);
      return;
    }
    clearLocalAccountData();
    saveDeletedNotice(outcome);
    location.replace(DELETE_RETURN_URL);
  }

  async function handleError(err) {
    const code = errorCode(err);
    const outcome = deletionOutcome({ code });
    if (outcome) {
      // An earlier answer was lost, but that deletion went through.
      await finished(outcome);
    } else if (err?.status === 404) {
      status('');
      $('status').innerHTML = `Account deletion is not available here yet. Write to ${SUPPORT}.`;
      $('status').hidden = false;
    } else {
      status(code ? deleteErrorMessage(code, err?.status) : 'We got no answer from Malibu. Try again, or write to team@malibu.tech.');
    }
  }

  function fill(list, lines) {
    list.replaceChildren(...lines.map((line) => {
      const li = document.createElement('li');
      li.textContent = line;
      return li;
    }));
  }

  async function run(fn) {
    if (busy) return;
    busy = true;
    if (accountKey && accountKey !== loadKey()) {
      close();
      status('The sign-in in this browser changed. Nothing was deleted. Start again.');
      busy = false;
      return;
    }
    try { await fn(); } catch (err) { await handleError(err); } finally { busy = false; }
  }

  function addButton(label, onClick) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn ghost';
    b.textContent = label;
    b.addEventListener('click', onClick);
    $('providers').append(b);
  }

  async function confirmWithWallet(wallet) {
    try {
      status(`Connecting ${wallet.name}…`);
      const { chain, address } = await connectWalletAccount(wallet);
      const challenge = await createDeletionWalletChallenge({ chain, address });
      status(`Approve the message in ${wallet.name}…`);
      const signature = await signChallengeWithWallet(wallet, challenge.message, challenge.address, { chainId: challenge.chain_id });
      const { ticket } = await verifyDeletionWallet({ chain, address: challenge.address, nonce: challenge.nonce, signature });
      if (!saveDeleteTicket(ticket)) throw new Error('Your browser blocks site data. Nothing was deleted.');
      await open(); // the balance may have changed since the page asked
    } catch (err) {
      if (err?.status) throw err;
      status(err?.code === 4001 ? 'You declined the request in your wallet. Nothing was deleted.' : String(err?.message || 'The wallet did not sign. Nothing was deleted.'));
    }
  }

  async function mailCode() {
    status('Sending the code…');
    const res = await sendDeletionCode();
    challengeId = String(res.challenge_id || '');
    $('code-form').hidden = false;
    $('code').value = '';
    $('code').focus();
    status(`We sent a code to ${res.email_hint}. It expires in 10 minutes.`);
  }

  async function confirmCode() {
    const { ticket } = await verifyDeletionCode({ challengeId, code: $('code').value.replace(/\D+/g, '') });
    if (!saveDeleteTicket(ticket)) {
      status('Your browser blocks site data. Nothing was deleted.');
      return;
    }
    $('code-form').hidden = true;
    await open(); // the balance may have changed since the page asked
  }

  async function renderProviders(providers, emailHint) {
    $('providers').replaceChildren();
    for (const [id, name] of [['github', 'GitHub'], ['google', 'Google']]) {
      if (!providers.includes(id)) continue;
      addButton(`Continue with ${name}`, () => {
        const url = startDeleteSignIn(OAUTH_ORIGIN, authCallbackUrl(), id);
        if (url) location.assign(url);
        else status('Your browser blocks site data, so the sign-in cannot come back here. Nothing was deleted.');
      });
    }
    if (providers.includes('email')) addButton(`Email a code to ${emailHint}`, () => run(mailCode));
    const chains = providers.filter((p) => p === 'evm' || p === 'solana');
    if (!chains.length) return;
    const { detected } = await discoverWalletProviders();
    const wallets = detected.filter((w) => chains.includes(w.chain));
    for (const w of wallets) addButton(`Sign with ${w.name}`, () => run(() => confirmWithWallet(w)));
    if (!wallets.length && !$('providers').children.length) status('No wallet was found in this browser. Open this page where your wallet is installed.');
  }

  function showStep() {
    const proven = Boolean(loadDeleteTicket());
    $('signin').hidden = proven;
    $('form').hidden = !proven;
    if (proven) $('word').focus();
  }

  async function open() {
    status('Checking your account…');
    accountKey = loadKey();
    const preview = await getAccountDeletion();
    status('');
    shown = shownLosses(preview);
    $('word').value = '';
    $('waive').checked = false;
    $('account').textContent = preview.account_id ? `Account ${preview.account_id}` : '';
    $('seller').hidden = !preview.separate_seller_account;
    fill($('losses'), deletionLosses(preview));
    $('crypto').hidden = !hasWithdrawableCrypto(preview);
    waivable = waivableReferrals(preview);
    $('waive-row').hidden = !waivable;
    $('waive-text').textContent = waivable ? `I give up my unpaid referral earnings (${usd(waivable)}). To keep them, turn them into credit first.` : '';
    ready();
    const blockers = waivable ? [] : blockerMessages(preview.blockers);
    fill($('blockers'), blockers);
    $('blocked').hidden = !blockers.length;
    $('start').hidden = true;
    $('body').hidden = false;
    if (blockers.length) {
      $('signin').hidden = true;
      $('form').hidden = true;
      return;
    }
    await renderProviders(preview.sign_in_methods || [], preview.email_hint || 'your address');
    showStep();
  }

  $('open').addEventListener('click', () => run(open));
  $('cancel').addEventListener('click', () => { if (!busy) close(); });
  $('word').addEventListener('input', ready);
  $('waive').addEventListener('change', ready);
  $('code-form').addEventListener('submit', (e) => { e.preventDefault(); run(confirmCode); });
  $('form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!ready()) return;
    run(async () => {
      const ticket = loadDeleteTicket();
      if (!ticket) {
        showStep();
        status(deleteErrorMessage('deletion_sign_in_required'));
        return;
      }
      $('submit').disabled = true;
      status('Deleting your account…');
      try {
        const res = await deleteAccount(ticket, shown, waivable);
        await finished(deletionOutcome({ status: res.status || 'in_progress' }));
      } catch (err) {
        ready();
        if (errorCode(err) === 'deletion_sign_in_required') {
          clearDeleteTicket();
          showStep();
        } else if (['account_deletion_blocked', 'account_deletion_changed'].includes(errorCode(err))) {
          // Something changed since the page asked: show it before asking again.
          await open();
          status(deleteErrorMessage($('blocked').hidden ? 'account_deletion_changed' : 'account_deletion_blocked'));
          return;
        }
        throw err;
      }
    });
  });

  // Back from the GitHub or Google sign-in.
  const failed = takeDeleteError();
  if (failed || loadDeleteTicket()) {
    run(async () => {
      await open();
      if (failed) status(deleteErrorMessage(failed));
      panel.scrollIntoView({ block: 'center' });
    });
  }
}
