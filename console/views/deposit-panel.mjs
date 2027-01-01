// The crypto part of Add balance: pick a coin, send, see it arrive.
import {
  BASE_DEFAULT_MIN_DEPOSIT_USD,
  BASE_USDC_PRESET_AMOUNTS,
  DEPOSIT_RAIL_BASE,
  DEPOSIT_RAIL_TRON,
  TRON_DEFAULT_MIN_DEPOSIT_USD,
  formatUsd,
} from './balance-helpers.mjs';

const TRON_SECONDS_PER_BLOCK = 3;

export const DEPOSIT_COINS = Object.freeze({
  [DEPOSIT_RAIL_BASE]: Object.freeze({
    coin: 'USDC',
    net: 'Base',
    minUsd: BASE_DEFAULT_MIN_DEPOSIT_USD,
    speed: 'usually added in under a minute',
    warning: 'Send only on Base. USDC sent on Ethereum, Solana or any other network won’t reach your balance.',
    badTxId: 'That is not a Base transaction ID. It starts with 0x and has 66 characters.',
  }),
  [DEPOSIT_RAIL_TRON]: Object.freeze({
    coin: 'USDT',
    net: 'Tron',
    minUsd: TRON_DEFAULT_MIN_DEPOSIT_USD,
    speed: 'usually added in about 2 minutes',
    warning: 'Send only on Tron (TRC-20). USDT sent on any other network won’t reach your balance.',
    badTxId: 'That is not a Tron transaction ID. It has 64 letters and numbers.',
  }),
});

const wholeUsd = (usd) => formatUsd(usd, { minDecimals: Number.isInteger(Number(usd)) ? 0 : 2, maxDecimals: 2 });

export function depositRailNote(rail, minUsd) {
  const c = DEPOSIT_COINS[rail];
  return `From ${wholeUsd(minUsd || c.minUsd)}, ${c.speed}`;
}

export function depositAmountLine(rail, { minUsd, wantedUsd = 0, exactUsdc = '' } = {}) {
  // A shared address finds the account by the exact amount.
  if (exactUsdc) return `Send exactly ${exactUsdc} USDC, so we can match it to your account`;
  const min = Number(minUsd) || DEPOSIT_COINS[rail].minUsd;
  return Number(wantedUsd) >= min
    ? `Send ${formatUsd(wantedUsd)}, or any amount from ${wholeUsd(min)}, to your address`
    : `Send any amount from ${wholeUsd(min)} to your address`;
}

/** Finds the transaction ID in pasted text, such as an ID or an explorer address. */
export function parseDepositTxId(rail, raw) {
  const m = /(?:^|[^0-9a-z])(0x)?([0-9a-f]{64})(?![0-9a-z])/i.exec(String(raw ?? '').trim());
  if (!m) return '';
  if (rail === DEPOSIT_RAIL_TRON) return m[1] ? '' : m[2].toLowerCase();
  return m[1] ? `0x${m[2].toLowerCase()}` : '';
}

/** The status box: a payment that is confirming, or the wait for one. */
export function depositStatusView(rail, balance) {
  const pending = rail === DEPOSIT_RAIL_TRON ? balance?.tron_trc20?.pending_deposit : null;
  const amount = Number(pending?.amount_usdt);
  const confirmations = Number(pending?.confirmations);
  const needed = Number(balance?.tron_trc20?.min_confirmations);
  if (!(amount > 0) || !Number.isFinite(confirmations) || !(needed > 0)) {
    return {
      found: false,
      title: 'Waiting for your payment',
      text: 'This updates by itself. You can close this page and we’ll still add it.',
    };
  }
  const seconds = Math.ceil((Math.max(0, needed - confirmations) * TRON_SECONDS_PER_BLOCK) / 10) * 10;
  return {
    found: true,
    title: `Payment found: ${formatUsd(amount)}`,
    text: `${Math.min(confirmations, needed)} of ${needed} confirmations. ${seconds > 0 ? `About ${seconds} seconds left.` : 'Almost done.'}`,
  };
}

/** Dollars paid in between two balance answers of the same account. */
export function depositAddedUsd(prev, next) {
  if (!prev || !next || prev.account_id !== next.account_id) return 0;
  if (prev.paid == null || next.paid == null) return 0;
  const added = Math.round((Number(next.paid) - Number(prev.paid)) * 1e6) / 1e6;
  return added > 0 ? added : 0;
}

const walletHtml = () => `
          <form class="dep-box" data-deposit-form hidden>
            <div class="preset-chips" role="group" aria-label="Quick deposit amounts">
              ${BASE_USDC_PRESET_AMOUNTS.map((amt) => `<button type="button" class="preset-chip ${amt === 25 ? 'active' : ''}" data-preset="${amt}">$${amt}</button>`).join('')}
            </div>
            <div class="field">
              <label for="deposit-amount">Amount in USDC</label>
              <input id="deposit-amount" type="number" inputmode="decimal" min="1" max="10000" step="0.01" value="25" required />
            </div>
            <div><button class="btn" type="submit" data-wallet-send>Send from your wallet</button></div>
            <p class="hint dep-say" data-deposit-status role="status"></p>
          </form>
          <details class="need-usdc-details">
            <summary class="dep-link">Need USDC on Base?</summary>
            <p class="hint">If your wallet or exchange supports withdrawals on Base, choose that network. You can also review a swap or bridge on Bitpont, a third party that may charge fees.</p>
            <p>
              <a href="https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace" target="_blank" rel="noopener noreferrer">Swap ETH on Base</a> ·
              <a href="https://www.bitpont.com/bridge/ethereum/usdc/base/usdc/#bridgeTicket" target="_blank" rel="noopener noreferrer">Bridge USDC from Ethereum</a> ·
              <a href="https://www.bitpont.com/bridge/solana/usdc/base/usdc/#bridgeTicket" target="_blank" rel="noopener noreferrer">Bridge USDC from Solana</a>
            </p>
            <p class="hint">Receive USDC in your own Base wallet first. Then return here and choose <em>Pay from a browser wallet</em> or follow the deposit instructions above.</p>
          </details>`;

export function renderDepositPanelHtml(rail) {
  const c = DEPOSIT_COINS[rail];
  const isBase = rail === DEPOSIT_RAIL_BASE;
  return `
        <div class="dep-panel" data-rail-panel="${rail}" hidden>
          <div class="dep-send">
            <div class="dep-qr" data-dep-qr-wrap hidden>
              <div class="qr-frame" data-dep-qr></div>
              <strong>${c.coin} · ${c.net} network</strong>
            </div>
            <div class="dep-addr">
              <p class="dep-line" data-dep-amount>${depositAmountLine(rail)}</p>
              <code class="dep-code" data-dep-address>Loading your address…</code>
              <button class="btn" type="button" data-dep-copy disabled>Copy address</button>
              <p class="dep-warn" data-dep-warning aria-live="polite">${c.warning}</p>
              <p class="hint dep-say" data-dep-hint role="status" hidden></p>
            </div>
          </div>
          <div class="dep-status" data-dep-status hidden>
            <svg class="dep-spin" aria-hidden="true" width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="9" stroke-opacity="0.35"/><path d="M11 2a9 9 0 0 1 9 9"/></svg>
            <div aria-live="polite"><strong data-dep-status-title></strong><span data-dep-status-text></span></div>
          </div>
          <div class="dep-links">
            <button type="button" class="dep-link" data-dep-help aria-expanded="false">Sent it but don’t see it?</button>
            ${isBase ? '<button type="button" class="dep-link" data-dep-wallet aria-expanded="false">Pay from a browser wallet</button>' : ''}
          </div>
          <form class="dep-box" data-dep-find hidden>
            <label for="dep-tx-${rail}">Paste the transaction ID from your wallet or exchange</label>
            <div class="dep-find-row">
              <input id="dep-tx-${rail}" type="text" autocomplete="off" spellcheck="false" data-dep-tx required />
              <button class="btn ghost" type="submit" data-dep-find-btn>Find my payment</button>
            </div>
            <p class="hint dep-say" data-dep-find-status role="status"></p>
            <p class="hint">Used a different network? <button type="button" class="dep-link inline" data-dep-support>Contact support</button> with the transaction ID. We’ll check whether we can help, but recovery isn’t guaranteed.</p>
          </form>${isBase ? walletHtml() : ''}
        </div>`;
}

export function renderDepositAddedHtml() {
  return `
        <div class="dep-done" data-dep-done hidden>
          <div class="dep-done-top">
            <svg aria-hidden="true" width="44" height="44" viewBox="0 0 44 44" fill="none"><circle cx="22" cy="22" r="21" fill="var(--color-positive-tint)" stroke="var(--color-positive)" stroke-width="1.5"/><path d="M14 22.5l5.5 5.5L30.5 17" stroke="var(--color-positive)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>
            <div><strong data-dep-done-title tabindex="-1"></strong><span data-dep-done-text></span></div>
          </div>
          <div class="dep-done-actions">
            <button type="button" class="btn" data-dep-start>Start using it</button>
            <button type="button" class="btn ghost" data-dep-more>Add more</button>
          </div>
        </div>`;
}
