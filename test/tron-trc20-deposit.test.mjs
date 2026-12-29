import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DEPOSIT_RAIL_BASE,
  DEPOSIT_RAIL_TRON,
  TRON_USDT_CONTRACT,
  getTronDepositMeta,
  isTronRailEnabled,
  normalizeTronTxId,
} from '../console/views/balance-helpers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

test('isTronRailEnabled gates TRC-20 UI strictly on backend advertisement', () => {
  assert.equal(isTronRailEnabled(null), false);
  assert.equal(isTronRailEnabled({}), false);
  assert.equal(isTronRailEnabled({ deposit_rails: [DEPOSIT_RAIL_BASE] }), false);
  assert.equal(isTronRailEnabled({ deposit_rails: [DEPOSIT_RAIL_BASE, DEPOSIT_RAIL_TRON] }), true);
  assert.equal(isTronRailEnabled({ deposit_rails: [DEPOSIT_RAIL_TRON] }), true);
  assert.equal(isTronRailEnabled({ tron_trc20: { enabled: true } }), true);
  assert.equal(isTronRailEnabled({ tron_trc20: { enabled: false } }), false);
});

test('normalizeTronTxId validates and normalizes 64-char hex Tron TxIDs', () => {
  const upper = 'A'.repeat(64);
  assert.equal(normalizeTronTxId(`  ${upper}  `), 'a'.repeat(64));
  assert.equal(normalizeTronTxId('0x' + 'a'.repeat(64)), '');
  assert.equal(normalizeTronTxId('a'.repeat(63)), '');
  assert.equal(normalizeTronTxId('g'.repeat(64)), '');
  assert.equal(normalizeTronTxId(''), '');
});

test('getTronDepositMeta uses backend metadata with safe defaults', () => {
  assert.deepEqual(getTronDepositMeta({}), {
    minConfirmations: 19,
    minDepositUsd: 5,
    contract: TRON_USDT_CONTRACT,
  });
  assert.deepEqual(
    getTronDepositMeta({
      tron_trc20: {
        enabled: true,
        min_confirmations: 25,
        min_deposit_usdt: '10.000000',
        usdt_contract: TRON_USDT_CONTRACT,
      },
    }),
    {
      minConfirmations: 25,
      minDepositUsd: 10,
      contract: TRON_USDT_CONTRACT,
    },
  );
});

test('console/api.js and console/views/balance.js wire tron_trc20 rail cleanly', () => {
  const apiSrc = fs.readFileSync(path.join(rootDir, 'console/api.js'), 'utf8');
  assert.match(apiSrc, /normalizedRail === 'tron_trc20'\s*\?\s*\{\s*rail:\s*'tron_trc20'\s*\}/);
  assert.match(apiSrc, /\.\.\.\(normalizedRail \? \{ rail: normalizedRail \} : \{\}\)/);

  const balSrc = fs.readFileSync(path.join(rootDir, 'console/views/balance.js'), 'utf8');
  assert.match(balSrc, /data-rail-tabs[^>]*hidden/);
  assert.match(balSrc, /data-rail-tab="base_usdc">[\s\S]{0,160}<strong>USDC \(Base\)</);
  assert.match(balSrc, /data-rail-tab="tron_trc20">[\s\S]{0,160}<strong>USDT \(Tron\)</);
  assert.match(balSrc, /createDepositIntent\(\{\s*rail:\s*DEPOSIT_RAIL_TRON\s*\}\)/);
  assert.match(balSrc, /renderQRSvg\(addr,\s*\{\s*size:\s*164,\s*label:\s*`Tron TRC-20 USDT deposit address \$\{addr\}`/);
  assert.match(balSrc, /submitDepositTx\(\{\s*rail:\s*DEPOSIT_RAIL_TRON,\s*txHash:\s*txid\s*\}\)/);
  assert.match(balSrc, /Send USDT on Tron \(TRC-20\) only\./);
});
