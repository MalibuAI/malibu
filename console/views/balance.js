import {
  authMode, getBalance, topUpBalance, getStake, createPrepaidAccount, saveKey, formatTokenCount,
} from '../api.js';

export const title = 'Billing';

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

function renderPaymentMethodsHtml(signedIn) {
  return `
    <div class="panel">
      <h2>Payment methods</h2>
      <p class="hint" style="margin:0 0 10px;">Your free Apple Silicon daily quota (when signed in with GitHub) is used first. Pay-As-You-Go credits take over automatically for overflow and API routing.</p>
      <div class="method-grid">
        <div class="method-card">
          <h3>USDC on Base (x402) <span class="badge pro">Live</span></h3>
          <p>Zero-gas EIP-3009 wallet signature right in this browser ($1 to $1,000 USDC per top-up).</p>
          ${signedIn ? '<span class="hint" style="color:#60AB9A;">Ready above</span>' : '<button class="btn" type="button" data-account>Sign in to top up</button>'}
        </div>
        <div class="method-card">
          <h3>Keyless Prepaid Account <span class="badge pro">Live</span></h3>
          <p>Mint an isolated prepaid <code>prepaid_*</code> API key via <code>POST /v1/balance/account</code> without GitHub OAuth.</p>
          <button class="btn ghost" type="button" data-prepaid>${signedIn ? 'Create separate prepaid key' : 'Create keyless USDC key'}</button>
        </div>
        <div class="method-card">
          <h3>Enterprise Postpaid USD <span class="badge pro">Live</span></h3>
          <p>Monthly USD invoicing, dedicated throughput SLAs, and higher concurrency for teams.</p>
          <a class="btn ghost" href="mailto:team@malibu.tech?subject=Malibu%20Enterprise%20Billing">Contact team@malibu.tech</a>
        </div>
        <div class="method-card">
          <h3>Credit / Debit Card <span class="badge soon">Planned</span></h3>
          <p>Stripe card checkout is planned. Today, top up instantly with USDC on Base or request an Enterprise invoice.</p>
          <button class="btn ghost" type="button" disabled>Stripe coming soon</button>
        </div>
      </div>
    </div>`;
}

export function mount(root, { openAccount, onAuthChanged, toast, navigate }) {
  const signedIn = authMode() === 'key';

  async function handlePrepaid(btn) {
    btn.disabled = true;
    try {
      const res = await createPrepaidAccount();
      const apiKey = res?.api_key || res?.key || '';
      if (!apiKey) {
        toast?.('Prepaid endpoint returned no key.', 'error');
        btn.disabled = false;
        return;
      }
      if (!saveKey(apiKey)) {
        toast?.('Could not store API key in this browser.', 'error');
        btn.disabled = false;
        return;
      }
      onAuthChanged?.();
      toast?.('Keyless prepaid API key created and saved. Copy and store it safely in API keys.');
      navigate?.('keys');
    } catch (err) {
      toast?.(err?.message || 'Could not create prepaid account.', 'error');
      btn.disabled = false;
    }
  }

  if (!signedIn) {
    root.innerHTML = `
      <div class="panel" style="margin-top:0;">
        <h2>Sign in or start Pay-As-You-Go</h2>
        <p class="hint">Sign in with GitHub for 100K/day free Mac tokens + USDC top-ups, or create a keyless prepaid USDC account.</p>
        <div class="row">
          <button class="btn" type="button" data-account>Sign in with GitHub</button>
          <button class="btn ghost" type="button" data-prepaid>Create keyless USDC key</button>
        </div>
      </div>
      ${renderPaymentMethodsHtml(false)}`;
    root.addEventListener('click', (e) => {
      if (e.target.closest('[data-account]')) openAccount?.();
      const pre = e.target.closest('[data-prepaid]');
      if (pre) handlePrepaid(pre);
    });
    return () => {};
  }

  root.innerHTML = `
    <p class="sub">Your free Apple Silicon daily tokens are used first. After that, each request bills strictly per token from your USDC balance.</p>
    <div class="grid">
      <div class="card"><div class="lbl">Available</div><div class="val" data-available>—</div><div class="hint">USDC</div></div>
      <div class="card"><div class="lbl">On hold</div><div class="val" data-held>—</div><div class="hint">for requests not yet billed</div></div>
      <div class="card"><div class="lbl">Spent</div><div class="val" data-spent>—</div><div class="hint">USDC total</div></div>
      <div class="card"><div class="lbl">$MALIBU Stake</div><div class="val" data-stake-val style="font-size:20px;">—</div><div class="hint" data-stake-hint>Daily stake allowance</div></div>
    </div>
    <form class="panel" data-topup>
      <h2>Add USDC credits</h2>
      <div class="preset-chips" role="group" aria-label="Quick amounts">
        ${[5, 10, 25, 50, 100].map((amt) => `<button type="button" class="preset-chip ${amt === 5 ? 'active' : ''}" data-preset="${amt}">$${amt}</button>`).join('')}
      </div>
      <div class="field">
        <label for="topup-amount">Amount in USDC</label>
        <input id="topup-amount" type="number" inputmode="decimal" min="1" max="1000" step="0.01" value="5" required />
      </div>
      <button class="btn" type="submit" data-pay>Pay with wallet (Base USDC)</button>
      <p class="hint" data-status role="status"></p>
      <p class="hint">Settled in USDC on Base (x402 EIP-3009), from 1 to 1,000 USDC. Zero network gas fee to sign; balance is non-withdrawable.</p>
    </form>
    ${renderPaymentMethodsHtml(true)}`;

  const el = (name) => root.querySelector(`[data-${name}]`);
  const say = (text) => { el('status').textContent = text; };
  const amountInput = root.querySelector('#topup-amount');
  const show = (balance) => {
    for (const name of ['available', 'held', 'spent']) {
      el(name).textContent = Number(balance[name]).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
    }
  };

  async function pay() {
    const wallet = window.ethereum;
    if (!wallet) return say('No wallet found. Open this page in a browser with a wallet such as MetaMask.');
    const amount = amountInput.value;
    say('Confirm the payment in your wallet.');
    const payment = await signPayment(wallet, await topUpBalance(amount));
    say('Payment sent. Waiting for it to settle…');
    const balance = await topUpBalance(amount, payment);
    show(balance);
    say(balance.payment === 'credited'
      ? `Added ${amount} USDC.`
      : 'The payment is settling. Your balance updates by itself.');
  }

  root.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-preset]');
    if (chip) {
      amountInput.value = chip.dataset.preset;
      root.querySelectorAll('[data-preset]').forEach((c) => c.classList.toggle('active', c === chip));
      return;
    }
    const pre = e.target.closest('[data-prepaid]');
    if (pre) handlePrepaid(pre);
  });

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

  getStake().then((stake) => {
    if (closed) return;
    const val = stake?.daily_tokens_limit ?? stake?.allowance ?? stake?.staked_amount;
    if (val != null) {
      el('stake-val').textContent = `+${formatTokenCount(Number(val) || 0)}/d`;
      el('stake-hint').textContent = 'Active gateway stake bonus';
    } else {
      el('stake-val').textContent = 'Active';
      el('stake-hint').textContent = 'Connected via /v1/stake';
    }
  }).catch(() => {
    if (closed) return;
    el('stake-val').textContent = 'None';
    el('stake-hint').innerHTML = '<a href="https://malibu.tech/docs/litepaper#the-token-flywheel">Learn about $MALIBU →</a>';
  });

  const timer = setInterval(() => refresh().catch(() => {}), 15_000);
  return () => {
    closed = true;
    clearInterval(timer);
  };
}
