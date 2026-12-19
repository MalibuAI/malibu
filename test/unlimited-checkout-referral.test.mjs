import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  REFERRAL_STORAGE_KEY,
  referralCodeForCheckout,
} from '../src/referral-attribution.mjs';

function memStorage(initial = {}) {
  const s = { ...initial };
  return {
    getItem: (k) => (k in s ? s[k] : null),
    setItem: (k, v) => { s[k] = String(v); },
    removeItem: (k) => { delete s[k]; },
  };
}

const NOW = Date.parse('2026-12-19T12:00:00Z');

test('fresh first-touch referral is sent on Unlimited checkout', () => {
  const storage = memStorage({
    [REFERRAL_STORAGE_KEY]: JSON.stringify({ code: 'bot-builder', firstClickAt: '2026-12-10T00:00:00Z', landingPath: '/unlimited/' }),
  });
  assert.equal(referralCodeForCheckout({ storage, cookieStr: '', nowMs: NOW }), 'bot-builder');
});

test('expired or missing referral sends nothing', () => {
  const old = memStorage({
    [REFERRAL_STORAGE_KEY]: JSON.stringify({ code: 'bot-builder', firstClickAt: '2026-08-01T00:00:00Z' }),
  });
  assert.equal(referralCodeForCheckout({ storage: old, cookieStr: '', nowMs: NOW }), '');
  assert.equal(referralCodeForCheckout({ storage: memStorage(), cookieStr: '', nowMs: NOW }), '');
});

test('referral from the cookie is used when storage is empty', () => {
  const cookieStr = `malibu_ref=${encodeURIComponent('bot-builder|2026-12-18T00:00:00Z')}`;
  assert.equal(referralCodeForCheckout({ storage: memStorage(), cookieStr, nowMs: NOW }), 'bot-builder');
});

test('invalid stored code is never sent', () => {
  const storage = memStorage({
    [REFERRAL_STORAGE_KEY]: JSON.stringify({ code: 'Bad Code!', firstClickAt: '2026-12-18T00:00:00Z' }),
  });
  assert.equal(referralCodeForCheckout({ storage, cookieStr: '', nowMs: NOW }), '');
});

test('Console Unlimited checkout passes referral_code from the first-touch referral', () => {
  const api = readFileSync(new URL('../console/api.js', import.meta.url), 'utf8');
  const fn = api.slice(api.indexOf('export function createUnlimitedCheckout'), api.indexOf('export function cancelUnlimitedSubscription'));
  assert.match(fn, /const referralCode = referralCodeForCheckout\(\);/);
  assert.match(fn, /\.\.\.\(referralCode \? \{ referral_code: referralCode \} : \{\}\)/);
});
