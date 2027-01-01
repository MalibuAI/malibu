// Affiliate view for the 12-month terms. affiliates.js shows it once they started.
import {
  claimAffiliateVanityCode,
  convertAffiliateToCredit,
  getAffiliateDashboard,
  getPayoutSummary,
} from '../api.js';
import { normalizeReferralSlug } from '../../src/referral-attribution.mjs';
import { FIRST_MONTH_USD, readWantedName, rememberWantedName, SHARED_CODE, shareUrl } from '../../src/affiliate-share.mjs';
import { UNLIMITED_PLAN } from '../../src/plans-data.mjs';
import { formatUsd, requestOpenWithdraw } from './balance-helpers.mjs';
import { formatDay } from './buyer-gifts.mjs';
import { earningRows, payoutNote } from './affiliates-yearly-helpers.mjs';

function esc(s) {
  return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
const usd = (credits) => formatUsd((Number(credits) || 0) / 1_000_000);
const pct = (bps) => `${(Number(bps) || 0) / 100}%`;

function txLink(hash) {
  return /^0x[0-9a-fA-F]{64}$/.test(hash || '')
    ? `<a href="https://basescan.org/tx/${hash}" target="_blank" rel="noopener noreferrer">View on BaseScan</a>`
    : '';
}

export function mountYearly(root, { toast, navigate }, first) {
  root.innerHTML = `
    <p class="sub" data-terms></p>

    <div class="panel" style="margin-top:0;">
      <h2>Your link</h2>
      <div class="ref-link-row">
        <div class="key-box address-readout" style="flex:1;margin:0;"><code data-share-url></code></div>
        <button class="btn" type="button" data-copy-ref>Copy link</button>
        <a class="btn ghost" href="/affiliate/#kit">Get posts and images</a>
      </div>
      <p class="hint" style="margin:8px 0 0;">Your link fills in the code ${SHARED_CODE}. People pay $${FIRST_MONTH_USD} for their first month of Unlimited by card, then $${UNLIMITED_PLAN.priceUsd} a month, and get a bonus on their first top-up. Sales count through your link, not through the code.</p>
      <form class="vanity-row" data-name-form hidden>
        <div class="field" style="margin:0;flex:1 1 260px;">
          <label for="aff-link-name">Choose your own link name</label>
          <div class="vanity-input-wrap">
            <span class="vanity-prefix">malibu.tech/?ref=</span>
            <input id="aff-link-name" type="text" placeholder="yourname" maxlength="32" autocomplete="off" autocapitalize="none" spellcheck="false" />
          </div>
        </div>
        <button class="btn ghost" type="submit" data-save-name>Use this name</button>
      </form>
      <p class="hint" data-names-left style="margin:8px 0 0;"></p>
      <p class="hint" data-name-status role="status" style="margin:8px 0 0;min-height:1.3em;"></p>
    </div>

    <div class="panel" data-partner-link hidden>
      <h2>Partner page</h2>
      <p class="hint" style="margin:0 0 12px;">We could not check whether this account is a partner. If it is, open the Partner page to see your partner earnings.</p>
      <button class="btn" type="button" data-open-partner>Open Partner page</button>
    </div>

    <div class="grid" style="margin-top:16px;">
      <div class="card"><div class="lbl">Clicks</div><div class="val" data-clicks></div></div>
      <div class="card"><div class="lbl">Sign-ups</div><div class="val" data-signups></div></div>
      <div class="card"><div class="lbl">On hold</div><div class="val" data-pending></div><div class="hint" data-hold></div></div>
      <div class="card"><div class="lbl">Ready</div><div class="val" data-available></div><div class="hint" data-lifetime></div></div>
    </div>

    <div class="panel">
      <h2>Get paid</h2>
      <p style="margin:0 0 12px;" data-payout-note></p>
      <p class="hint" style="margin:0 0 12px;" data-wallet-line>Checking your wallet…</p>
      <div class="row">
        <button class="btn" type="button" data-add-wallet hidden>Add Base wallet</button>
        <button class="btn ghost" type="button" data-convert disabled></button>
      </div>
      <p class="hint" data-pay-status role="status" style="margin:10px 0 0;min-height:1.3em;"></p>
      <div data-payouts></div>
    </div>

    <div class="panel">
      <h2>What you earned</h2>
      <div data-earnings></div>
    </div>`;

  const el = (name) => root.querySelector(`[data-${name}]`);
  const nameInput = root.querySelector('#aff-link-name');
  const say = (name, msg, isErr = false) => {
    el(name).textContent = msg || '';
    el(name).classList.toggle('err', isErr);
  };
  let closed = false;
  let dash = first;
  let wallet; // undefined until known
  // This view opens only once the new terms started, so its link carries the code.
  const link = () => shareUrl(dash.code, true);

  function paint() {
    const d = dash;
    const months = Number(d.new_terms_months || 12);
    el('terms').textContent = `You earn ${pct(d.unlimited_bps)} of each Unlimited payment for ${months} months per customer, and ${pct(d.payg_crypto_bps)} on pay-as-you-go paid by crypto or ${pct(d.payg_card_bps)} by card. Pay-as-you-go commission stops at $50 per customer. Customers you brought before these terms keep the terms they joined with.`;
    el('share-url').textContent = link();
    // Servers that let every affiliate choose a name say how many are left.
    const names = d.custom_names_left !== undefined;
    el('name-form').hidden = !names;
    el('names-left').hidden = !names;
    const left = Number(d.custom_names_left || 0);
    el('names-left').textContent = left > 0
      ? `You can choose ${left} more ${left === 1 ? 'name' : 'names'}. Your old links keep working.`
      : 'You have used all your names. You can switch back to one you had before, and all your links keep working.';

    el('clicks').textContent = Number(d.clicks || 0).toLocaleString();
    el('signups').textContent = Number(d.signups || 0).toLocaleString();
    el('pending').textContent = formatUsd(d.pending_usdc || 0);
    el('hold').textContent = `${Number(d.settlement_hold_days || 7)} days for crypto, ${Number(d.card_hold_days || 30)} for card and Unlimited`;
    el('available').textContent = formatUsd(d.available_usdc || 0);
    el('lifetime').textContent = `${formatUsd(d.lifetime_earned_usdc || 0)} earned in total`;

    el('payout-note').textContent = payoutNote(d, wallet !== '');
    if (wallet !== undefined) {
      el('wallet-line').textContent = wallet ? `USDC goes to ${wallet} on Base.` : 'No payout wallet yet.';
      el('add-wallet').hidden = Boolean(wallet);
    }
    const ready = Number(d.available_credits || 0) > 0;
    el('convert').disabled = !ready;
    el('convert').textContent = ready
      ? `Take ${formatUsd(d.convert_preview_usdc)} in API credit instead`
      : 'Take API credit worth 10% more';

    const payouts = d.payouts || [];
    el('payouts').innerHTML = payouts.length ? `
      <div class="table-wrap"><table class="table">
        <thead><tr><th>Month</th><th>Amount</th><th>Status</th><th>Transfer</th></tr></thead>
        <tbody>${payouts.map((p) => `<tr>
          <td>${esc(p.month)}</td><td><strong>${formatUsd(p.amount_usdc)}</strong></td>
          <td><span class="badge ${p.status === 'paid' ? 'pro' : ''}">${p.status === 'paid' ? 'Paid' : 'Being sent'}</span></td>
          <td>${txLink(p.tx_hash)}</td></tr>`).join('')}</tbody>
      </table></div>` : '';

    const rows = earningRows(d);
    el('earnings').innerHTML = rows.length ? `
      <div class="table-wrap"><table class="table">
        <thead><tr><th>Date</th><th>From</th><th>Customer paid</th><th>Rate</th><th>You earned</th><th>Status</th></tr></thead>
        <tbody>${rows.map((r) => `<tr>
          <td>${esc(formatDay(r.at))}</td><td>${esc(r.what)}</td><td>${usd(r.spend)}</td><td>${pct(r.rate)}</td>
          <td><strong>${usd(r.earned)}</strong></td><td><span class="badge ${r.good ? 'pro' : ''}">${esc(r.status)}</span></td></tr>`).join('')}</tbody>
      </table></div>` : '<div class="empty">Nothing yet. Share your link, and earnings show up here.</div>';
  }

  async function refresh() {
    const next = await getAffiliateDashboard();
    if (closed) return;
    dash = next;
    paint();
  }

  el('copy-ref').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(link());
      toast?.('Link copied.');
    } catch {
      say('name-status', 'Copy was blocked. Select the link to copy it.', true);
    }
  });

  el('name-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = normalizeReferralSlug(nameInput.value);
    if (!name) {
      say('name-status', 'That name is not available. Use 3 to 32 letters, numbers, - or _.', true);
      return;
    }
    el('save-name').disabled = true;
    try {
      await claimAffiliateVanityCode(name);
      rememberWantedName('');
      if (closed) return;
      say('name-status', 'Your new link is on.');
      await refresh();
    } catch (err) {
      if (!closed) say('name-status', err?.message || 'We could not save that name.', true);
    }
    if (!closed) el('save-name').disabled = false;
  });

  el('add-wallet').addEventListener('click', () => {
    requestOpenWithdraw();
    navigate?.('balance');
  });
  el('open-partner').addEventListener('click', () => navigate?.('partner'));

  el('convert').addEventListener('click', async () => {
    el('convert').disabled = true;
    try {
      const res = await convertAffiliateToCredit();
      if (closed) return;
      say('pay-status', `${formatUsd(res.promo_credits_granted)} in API credit was added to your account.`);
      await refresh();
    } catch (err) {
      if (closed) return;
      say('pay-status', err?.message || 'We could not add the credit.', true);
      el('convert').disabled = false;
    }
  });

  paint();
  const wanted = readWantedName();
  if (wanted && wanted !== dash.code && dash.custom_names_left !== undefined) {
    nameInput.value = wanted;
    say('name-status', 'Choose "Use this name" to turn on the name you picked.');
  }
  getPayoutSummary().then((sum) => {
    if (closed) return;
    wallet = sum?.bound_wallet?.wallet_address || '';
    paint();
  }).catch(() => {
    if (!closed) el('wallet-line').textContent = 'We could not check your payout wallet. Reload to try again.';
  });

  return {
    showPartnerLink() { el('partner-link').hidden = false; },
    close() { closed = true; },
  };
}
