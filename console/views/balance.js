import { authMode, getBalance, topUpBalance } from '../api.js';

export const title = 'Balance';

const BASE_CHAIN_ID = 8453;

// Signs the USDC transfer the payment terms ask for (x402 "exact", EIP-3009).
// The wallet only signs: the buyer pays no network fee.
async function signPayment(wallet, { accepts: [terms], resource }) {
  const [from] = await wallet.request({ method: 'eth_requestAccounts' });
  await wallet.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: `0x${BASE_CHAIN_ID.toString(16)}` }] });
  const random = crypto.getRandomValues(new Uint8Array(32));
  const authorization = {
    from,
    to: terms.payTo,
    value: terms.amount,
    validAfter: '0',
    validBefore: String(Math.floor(Date.now() / 1000) + terms.maxTimeoutSeconds),
    nonce: `0x${[...random].map((b) => b.toString(16).padStart(2, '0')).join('')}`,
  };
  const field = (name, type) => ({ name, type });
  const signature = await wallet.request({
    method: 'eth_signTypedData_v4',
    params: [from, JSON.stringify({
      types: {
        EIP712Domain: [field('name', 'string'), field('version', 'string'), field('chainId', 'uint256'), field('verifyingContract', 'address')],
        TransferWithAuthorization: [field('from', 'address'), field('to', 'address'), field('value', 'uint256'),
          field('validAfter', 'uint256'), field('validBefore', 'uint256'), field('nonce', 'bytes32')],
      },
      primaryType: 'TransferWithAuthorization',
      domain: { name: terms.extra.name, version: terms.extra.version, chainId: BASE_CHAIN_ID, verifyingContract: terms.asset },
      message: authorization,
    })],
  });
  return btoa(JSON.stringify({ x402Version: 2, resource, accepted: terms, payload: { signature, authorization } }));
}

export function mount(root, { openAccount }) {
  if (authMode() !== 'key') {
    root.innerHTML = `
      <div class="empty">
        <p>Sign in to add USDC and pay as you go.</p>
        <button class="btn" type="button" data-account>Sign in</button>
      </div>`;
    root.querySelector('[data-account]').addEventListener('click', () => openAccount?.());
    return () => {};
  }

  root.innerHTML = `
    <p class="sub">Your free daily tokens are used first. After that, each request is paid from this balance.</p>
    <div class="grid">
      <div class="card"><div class="lbl">Available</div><div class="val" data-available>—</div><div class="hint">USDC</div></div>
      <div class="card"><div class="lbl">On hold</div><div class="val" data-held>—</div><div class="hint">for requests not yet billed</div></div>
      <div class="card"><div class="lbl">Spent</div><div class="val" data-spent>—</div><div class="hint">USDC</div></div>
    </div>
    <form class="panel" data-topup>
      <h2>Add USDC</h2>
      <div class="field">
        <label for="topup-amount">Amount in USDC</label>
        <input id="topup-amount" type="number" inputmode="decimal" min="1" max="1000" step="0.01" value="5" required />
      </div>
      <button class="btn" type="submit" data-pay>Pay with wallet</button>
      <p class="hint" data-status role="status"></p>
      <p class="hint">Paid in USDC on Base, from 1 to 1,000 USDC. The balance can't be withdrawn.</p>
    </form>`;

  const el = (name) => root.querySelector(`[data-${name}]`);
  const say = (text) => { el('status').textContent = text; };
  const show = (balance) => {
    for (const name of ['available', 'held', 'spent']) {
      el(name).textContent = Number(balance[name]).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
    }
  };

  async function pay() {
    const wallet = window.ethereum;
    if (!wallet) return say('No wallet found. Open this page in a browser with a wallet such as MetaMask.');
    const amount = el('topup').elements['topup-amount'].value;
    say('Confirm the payment in your wallet.');
    const payment = await signPayment(wallet, await topUpBalance(amount));
    say('Payment sent. Waiting for it to settle…');
    const balance = await topUpBalance(amount, payment);
    show(balance);
    say(balance.payment === 'credited'
      ? `Added ${amount} USDC.`
      : 'The payment is settling. Your balance updates by itself.');
  }

  el('topup').addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = el('pay');
    button.disabled = true;
    try {
      await pay();
    } catch (err) {
      say(err?.code === 4001 ? 'Payment cancelled.' : err?.message || 'The payment failed.');
    }
    button.disabled = false;
  });

  let closed = false;
  const refresh = () => getBalance().then((balance) => {
    if (!closed) show(balance);
    return balance;
  });
  refresh().then((balance) => {
    if (!closed && !balance.payments_open) {
      el('pay').disabled = true;
      say('Top-ups are closed right now.');
    }
  }).catch((err) => { if (!closed) say(err?.message || 'Could not load the balance.'); });
  const timer = setInterval(() => refresh().catch(() => {}), 15_000);
  return () => {
    closed = true;
    clearInterval(timer);
  };
}
