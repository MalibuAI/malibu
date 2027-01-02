import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  depositAddedUsd,
  depositAmountLine,
  depositRailNote,
  depositStatusView,
  parseDepositTxId,
  renderDepositPanelHtml,
} from '../console/views/deposit-panel.mjs';
import { trackDepositStep } from '../src/datalayer.mjs';

const HEX = 'ab'.repeat(32);

test('amounts and minimums follow the payment service', () => {
  assert.equal(depositRailNote('base_usdc'), 'From $1, usually added in under a minute');
  assert.equal(depositRailNote('tron_trc20', 7.5), 'From $7.50, usually added in about 2 minutes');
  assert.equal(depositAmountLine('base_usdc'), 'Send any amount from $1 to your address');
  assert.equal(depositAmountLine('tron_trc20', { minUsd: 5, wantedUsd: 29 }), 'Send $29.00, or any amount from $5, to your address');
  assert.equal(depositAmountLine('base_usdc', { wantedUsd: 29, exactUsdc: '25.000123' }), 'Send exactly 25.000123 USDC, so we can match it to your account');
  assert.equal(depositAmountLine('tron_trc20', { minUsd: 5, wantedUsd: 3 }), 'Send any amount from $5 to your address');
});

test('a pasted transaction ID or explorer address is read for its own network only', () => {
  assert.equal(parseDepositTxId('base_usdc', ` 0x${HEX.toUpperCase()} `), `0x${HEX}`);
  assert.equal(parseDepositTxId('base_usdc', `https://basescan.org/tx/0x${HEX}`), `0x${HEX}`);
  assert.equal(parseDepositTxId('tron_trc20', `https://tronscan.org/#/transaction/${HEX}`), HEX);
  assert.equal(parseDepositTxId('base_usdc', HEX), '');
  assert.equal(parseDepositTxId('tron_trc20', `0x${HEX}`), '');
  for (const bad of ['', null, '0x1234', `0x${HEX}ff`, 'z'.repeat(64)]) {
    assert.equal(parseDepositTxId('base_usdc', bad), '');
    assert.equal(parseDepositTxId('tron_trc20', bad), '');
  }
});

test('the status box shows a confirming Tron payment and otherwise waits', () => {
  const tron = { min_confirmations: 19, pending_deposit: { amount_usdt: '25.000000', confirmations: 8 } };
  const found = depositStatusView('tron_trc20', { tron_trc20: tron });
  assert.equal(found.title, 'Payment found: $25.00');
  assert.equal(found.text, '8 of 19 confirmations. About 40 seconds left.');
  assert.equal(depositStatusView('tron_trc20', { tron_trc20: { ...tron, pending_deposit: { amount_usdt: '25', confirmations: 25 } } }).text, '19 of 19 confirmations. Almost done.');
  assert.equal(depositStatusView('base_usdc', { tron_trc20: tron }).found, false);
  for (const b of [null, {}, { tron_trc20: { min_confirmations: 19 } }]) assert.equal(depositStatusView('tron_trc20', b).found, false);
});

test('only new money on the same account counts as added', () => {
  const at = (paid, account_id = 'a') => ({ account_id, paid });
  assert.equal(depositAddedUsd(at('6.400000'), at('31.400000')), 25);
  assert.equal(depositAddedUsd(at('0'), at('1.000001')), 1.000001);
  assert.equal(depositAddedUsd(at('5'), at('5')), 0);
  assert.equal(depositAddedUsd(at('5'), at('2')), 0);
  assert.equal(depositAddedUsd(at('5'), at('50', 'b')), 0);
  assert.equal(depositAddedUsd(null, at('50')), 0);
  assert.equal(depositAddedUsd({ account_id: 'a' }, at('50')), 0);
  assert.equal(depositAddedUsd(at('x'), at('50')), 0);
});

test('each panel warns about its own network, and only Base offers a browser wallet', () => {
  const base = renderDepositPanelHtml('base_usdc');
  const tron = renderDepositPanelHtml('tron_trc20');
  assert.match(base, /Send only on Base\./);
  assert.match(tron, /Send only on Tron \(TRC-20\)\./);
  assert.match(base, /data-dep-wallet/);
  assert.doesNotMatch(tron, /data-dep-wallet/);
  assert.doesNotMatch(base + tron, /type="checkbox"/);
});

test('external quotes stay in the collapsed Base help and carry no deposit data', () => {
  const base = renderDepositPanelHtml('base_usdc');
  const tron = renderDepositPanelHtml('tron_trc20');
  const help = base.match(/<details class="need-usdc-details">([\s\S]*?)<\/details>/)?.[1];
  assert.ok(help);
  const links = [...help.matchAll(/<a href="([^"]+)" target="_blank" rel="noopener noreferrer">/g)];
  assert.deepEqual(links.map(([, href]) => href), [
    'https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace',
    'https://www.bitpont.com/bridge/ethereum/usdc/base/usdc/#bridgeTicket',
    'https://www.bitpont.com/bridge/solana/usdc/base/usdc/#bridgeTicket',
  ]);
  assert.doesNotMatch(base.replace(help, '') + tron, /www\.bitpont\.com/);
  assert.match(help, /your own Base wallet first/);
  assert.match(help, /may charge fees/);
});

test('deposit steps carry only the step and the coin', () => {
  const win = { dataLayer: [] };
  assert.equal(trackDepositStep('copied', 'tron_trc20', { win }), true);
  assert.deepEqual(win.dataLayer, [{ event: 'deposit_step', deposit_step: 'copied', payment_type: 'tron_usdt' }]);
  assert.equal(trackDepositStep('0xabc', 'base_usdc', { win }), false);
  assert.equal(trackDepositStep('copied', 'stripe_card', { win }), false);
  assert.equal(win.dataLayer.length, 1);
});

test('an address never outlives the account or the exact amount it belongs to', () => {
  const src = readFileSync(new URL('../console/views/balance.js', import.meta.url), 'utf8');
  assert.match(src, /lastBalance\.account_id !== account\) forgetDeposits\(\);\s+paintBalance\(/);
  assert.match(src, /window\.addEventListener\('storage', onKeyChange\)/);
  assert.match(src, /window\.removeEventListener\('storage', onKeyChange\)/);
  assert.match(src, /balancePainted = balanceAsked \+ 1;\s+forgetDeposits\(\);/);
  // The 10-second check paints no balance, so it must not outrank a refresh.
  assert.equal(src.match(/balancePainted = /g).length, 3);
  assert.equal(src.match(/const stale = \(\) => closed \|\| epoch !== depositEpoch;/g).length, 2);
  assert.match(src, /address: view\.ready && \(view\.dedicated \|\| exactUsdc\) \? view\.address : ''/);
});
