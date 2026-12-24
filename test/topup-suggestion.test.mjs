import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseTopupParam } from '../console/budget-alerts.mjs';
import { STRIPE_PRESET_AMOUNTS } from '../console/views/balance-helpers.mjs';
import {
  SUGGESTED_TOPUP_BENEFIT,
  SUGGESTED_TOPUP_HREF,
  SUGGESTED_TOPUP_TIER,
  SUGGESTED_TOPUP_USD,
} from '../console/topup-suggestion.mjs';

test('the suggested top-up is a card preset, opens prefilled and states the tier it reaches', () => {
  assert.ok(STRIPE_PRESET_AMOUNTS.includes(SUGGESTED_TOPUP_USD));
  assert.equal(parseTopupParam(new URL(SUGGESTED_TOPUP_HREF, 'https://malibu.tech').search), '25');
  assert.equal(SUGGESTED_TOPUP_TIER.id, 'builder');
  assert.equal(SUGGESTED_TOPUP_BENEFIT, '8% off member models for 30 days. Credits never expire.');
});

test('API key page and chat open the suggested top-up, not a $9 deposit', async () => {
  const snippets = await readFile(new URL('../console/keys-snippets.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(snippets, /plan=starter|Deposit \$9 for Starter/);
  assert.match(snippets, /<a class="linkish" href="\$\{SUGGESTED_TOPUP_HREF\}">/);
  const chat = await readFile(new URL('../console/index.html', import.meta.url), 'utf8');
  assert.match(chat, /data-quota-topup-link[\s\S]{0,120}openBalanceWorkspace\('', SUGGESTED_TOPUP_USD\)/);
  assert.match(chat, /data-welcome-billing\]'\)\?\.addEventListener\('click', \(\) => openBalanceWorkspace\('', SUGGESTED_TOPUP_USD\)\)/);
  assert.doesNotMatch(chat, /Starter \(\$9\)|Bypass queue/);
  // Opening Billing always rebuilds the view, so ?topup= is read on every open.
  const workspace = await readFile(new URL('../console/workspace.js', import.meta.url), 'utf8');
  const open = workspace.slice(workspace.indexOf('  function open(viewId) {'), workspace.indexOf('cleanup = mod.mount(workspaceContentEl'));
  assert.match(open, /workspaceContentEl\.innerHTML = ''/);
  assert.doesNotMatch(open, /activeView === viewId|viewId === activeView/);
  const balance = await readFile(new URL('../console/views/balance.js', import.meta.url), 'utf8');
  assert.match(balance, /\[data-upgrade-pick-topup\]'\)\) \{\s*showTopup\(SUGGESTED_TOPUP_USD\)/);
});
