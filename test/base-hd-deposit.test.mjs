import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  BASE_DEFAULT_MIN_CONFIRMATIONS,
  BASE_DEFAULT_MIN_DEPOSIT_USD,
  BASE_USDC_CONTRACT,
  DEPOSIT_RAIL_BASE,
  buildBaseDepositIntentPayload,
  buildBaseDepositTxFields,
  formatBaseDepositHint,
  getBaseHDMeta,
  isBaseHDRailEnabled,
  resolveBaseDepositAddressDisplay,
  shouldAutoFetchBaseHDIntent,
} from '../console/views/balance-helpers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

test('external quotes stay in the collapsed Base help and carry no deposit data', () => {
  const source = fs.readFileSync(path.join(rootDir, 'console/views/balance.js'), 'utf8');
  const basePanel = source.split('data-rail-panel="base_usdc"')[1].split('data-rail-panel="tron_trc20"')[0];
  const help = basePanel.match(/<details class="need-usdc-details">([\s\S]*?)<\/details>/)[1];
  const links = [...help.matchAll(/<a href="([^"]+)" target="_blank" rel="noopener noreferrer">/g)];
  assert.deepEqual(links.map(([, href]) => href), [
    'https://www.bitpont.com/swap/base/eth/usdc/#swap-workspace',
    'https://www.bitpont.com/bridge/ethereum/usdc/base/usdc/#bridgeTicket',
    'https://www.bitpont.com/bridge/solana/usdc/base/usdc/#bridgeTicket',
  ]);
  assert.doesNotMatch(source.replace(help, ''), /www\.bitpont\.com/);
  assert.match(help, /your own Base wallet first/);
});

test('isBaseHDRailEnabled and getBaseHDMeta read backend metadata with safe defaults', () => {
  assert.equal(isBaseHDRailEnabled(null), false);
  assert.equal(isBaseHDRailEnabled({}), false);
  assert.equal(isBaseHDRailEnabled({ base_hd: { enabled: false } }), false);
  assert.equal(isBaseHDRailEnabled({ base_hd: { enabled: true } }), true);
  assert.equal(isBaseHDRailEnabled({}, { dedicated_address: true }), true);

  assert.deepEqual(getBaseHDMeta({}), {
    enabled: false,
    depositAddress: '',
    minConfirmations: BASE_DEFAULT_MIN_CONFIRMATIONS,
    minDepositUsd: BASE_DEFAULT_MIN_DEPOSIT_USD,
    contract: BASE_USDC_CONTRACT,
  });

  const dedicatedAddr = '0x1111111111111111111111111111111111111111';
  assert.deepEqual(
    getBaseHDMeta({
      deposit_address: '0x9999999999999999999999999999999999999999',
      base_hd: {
        enabled: true,
        min_confirmations: 3,
        min_deposit_usdc: '2.500000',
        usdc_contract: BASE_USDC_CONTRACT,
        deposit_address: dedicatedAddr,
      },
    }),
    {
      enabled: true,
      depositAddress: dedicatedAddr,
      minConfirmations: 3,
      minDepositUsd: 2.5,
      contract: BASE_USDC_CONTRACT,
    },
  );
});

test('resolveBaseDepositAddressDisplay separates dedicated HD addresses from legacy fallback', () => {
  const sharedPayTo = '0x9999999999999999999999999999999999999999';
  const hdAddr = '0x2222222222222222222222222222222222222222';

  // Legacy mode falls back to shared deposit_address / intent.pay_to.
  const legacyView = resolveBaseDepositAddressDisplay({ deposit_address: sharedPayTo });
  assert.equal(legacyView.dedicated, false);
  assert.equal(legacyView.ready, true);
  assert.equal(legacyView.address, sharedPayTo);

  // Dedicated mode enabled without assigned address must NOT reveal legacy PayTo.
  const unassignedView = resolveBaseDepositAddressDisplay({
    deposit_address: sharedPayTo,
    base_hd: { enabled: true, min_confirmations: 2, min_deposit_usdc: '1.000000' },
  });
  assert.equal(unassignedView.dedicated, true);
  assert.equal(unassignedView.ready, false);
  assert.equal(unassignedView.address, '');

  // Dedicated mode assigned via GET /v1/balance.base_hd.deposit_address.
  const balanceAssigned = resolveBaseDepositAddressDisplay({
    deposit_address: sharedPayTo,
    base_hd: { enabled: true, deposit_address: hdAddr },
  });
  assert.equal(balanceAssigned.dedicated, true);
  assert.equal(balanceAssigned.ready, true);
  assert.equal(balanceAssigned.address, hdAddr);

  // Dedicated mode unassigned intent with pay_to must still NOT leak shared PayTo.
  const unassignedIntentWithPayTo = resolveBaseDepositAddressDisplay(
    { deposit_address: sharedPayTo, base_hd: { enabled: true } },
    { dedicated_address: true, pay_to: sharedPayTo },
  );
  assert.equal(unassignedIntentWithPayTo.dedicated, true);
  assert.equal(unassignedIntentWithPayTo.ready, false);
  assert.equal(unassignedIntentWithPayTo.address, '');

  // Dedicated mode assigned via POST /v1/balance/deposit-intent without id/unique_usdc.
  const intentAssigned = resolveBaseDepositAddressDisplay(
    { deposit_address: sharedPayTo, base_hd: { enabled: true } },
    { dedicated_address: true, deposit_address: hdAddr, pay_to: hdAddr, min_confirmations: 2, min_deposit_usdc: '1.000000' },
  );
  assert.equal(intentAssigned.dedicated, true);
  assert.equal(intentAssigned.ready, true);
  assert.equal(intentAssigned.address, hdAddr);
});

test('formatBaseDepositHint omits unique decimal tag in dedicated HD mode and preserves legacy tip', () => {
  const dedicatedHint = formatBaseDepositHint(
    { base_hd: { enabled: true, min_confirmations: 2, min_deposit_usdc: '1.000000' } },
    { dedicated_address: true, deposit_address: '0x2222222222222222222222222222222222222222', unique_usdc: '25.001234' },
  );
  assert.equal(dedicatedHint.isHtml, false);
  assert.match(dedicatedHint.content, /Dedicated to your account\./);
  assert.match(dedicatedHint.content, /Send any USDC amount from \$1 up/);
  assert.match(dedicatedHint.content, /2 confirmations/);
  assert.equal(dedicatedHint.content.includes('\u2014'), false);
  assert.doesNotMatch(dedicatedHint.content, /exact|25\.001234/);

  const legacyUniqueHint = formatBaseDepositHint(
    { deposit_address: '0x9999999999999999999999999999999999999999' },
    { id: 'intent_1', pay_to: '0x9999999999999999999999999999999999999999', unique_usdc: '25.001234' },
  );
  assert.equal(legacyUniqueHint.isHtml, true);
  assert.match(legacyUniqueHint.content, /Tip: sending exact <code>25\.001234 USDC<\/code>/);

  const legacyDefaultHint = formatBaseDepositHint({ deposit_address: '0x9999999999999999999999999999999999999999' });
  assert.equal(legacyDefaultHint.isHtml, false);
  assert.equal(legacyDefaultHint.content, 'Credits automatically after 2 Base confirmations (~5s).');
});

test('console/api.js and console/views/balance.js wire dedicated Base HD address mode without breaking legacy', () => {
  const dedicatedPayload = buildBaseDepositIntentPayload({ rail: DEPOSIT_RAIL_BASE, mode: 'address', omitAmount: true });
  assert.deepEqual(dedicatedPayload, { mode: 'address' });
  assert.equal('amount' in dedicatedPayload, false);

  const legacyPayload = buildBaseDepositIntentPayload({ mode: 'address' });
  assert.deepEqual(legacyPayload, { mode: 'address', amount: '10' });

  const sampleHash = '0x' + 'a'.repeat(64);
  const hashOnlyTxPayload = buildBaseDepositTxFields({ intentId: '', txHash: sampleHash });
  assert.deepEqual(hashOnlyTxPayload, { tx_hash: sampleHash });
  assert.equal('intent_id' in hashOnlyTxPayload, false);

  const legacyTxPayload = buildBaseDepositTxFields({ intentId: 'intent_1', txHash: sampleHash });
  assert.deepEqual(legacyTxPayload, { intent_id: 'intent_1', tx_hash: sampleHash });

  const apiSrc = fs.readFileSync(path.join(rootDir, 'console/api.js'), 'utf8');
  assert.match(apiSrc, /buildBaseDepositIntentPayload/);
  assert.match(apiSrc, /buildBaseDepositTxFields/);

  const balSrc = fs.readFileSync(path.join(rootDir, 'console/views/balance.js'), 'utf8');
  assert.match(balSrc, /isBaseHDRailEnabled\(lastBalance\)/);
  assert.match(balSrc, /rail: DEPOSIT_RAIL_BASE, mode: 'address', omitAmount: true/);
  assert.match(balSrc, /intentId: useDedicated \? '' : \(activeAddressIntent\?\.id \|\| ''\)/);
  assert.match(balSrc, /shouldAutoFetchBaseHDIntent/);
  assert.match(balSrc, /baseIntentAutoAttempts/);
  assert.match(balSrc, /baseIntentError/);
  assert.match(balSrc, /paintBaseDepositAddressBox/);

  // Direct unit tests for shouldAutoFetchBaseHDIntent across all combinations.
  const enabledNoAddr = { base_hd: { enabled: true } };
  const enabledWithAddr = { base_hd: { enabled: true, deposit_address: '0x2222222222222222222222222222222222222222' } };
  assert.equal(shouldAutoFetchBaseHDIntent({ acked: false, balance: enabledNoAddr }), false);
  assert.equal(shouldAutoFetchBaseHDIntent({ acked: true, balance: { deposit_address: '0x9999999999999999999999999999999999999999' } }), false);
  assert.equal(shouldAutoFetchBaseHDIntent({ acked: true, balance: enabledNoAddr, loading: true }), false);
  assert.equal(shouldAutoFetchBaseHDIntent({ acked: true, balance: enabledWithAddr }), false);
  assert.equal(shouldAutoFetchBaseHDIntent({ acked: true, balance: enabledNoAddr, autoAttempts: 0 }), true);
  assert.equal(shouldAutoFetchBaseHDIntent({ acked: true, balance: enabledNoAddr, autoAttempts: 1 }), false);

  const apiKeyDoc = fs.readFileSync(path.join(rootDir, 'docs/getting-started/api-key.mdx'), 'utf8');
  assert.match(apiKeyDoc, /dedicated Base USDC deposit address/);
  const paymentsDoc = fs.readFileSync(path.join(rootDir, 'docs/guides/payments.mdx'), 'utf8');
  assert.match(paymentsDoc, /dedicated Base deposit address/);
  const billingDoc = fs.readFileSync(path.join(rootDir, 'docs/network/metering-and-billing.mdx'), 'utf8');
  assert.match(billingDoc, /dedicated per-account Base deposit address/);
});
