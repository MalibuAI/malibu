import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  parseUnlimitedSubscription,
  renderUnlimitedSubscriptionHtml,
} from '../console/views/unlimited-subscription.mjs';

test('/unlimited/ concurrency spec includes exact weighted unit math, slow lane, and seat stacking copy', async () => {
  const html = await readFile(new URL('../unlimited/index.html', import.meta.url), 'utf8');
  const start = html.indexOf('02 · concurrency');
  assert.ok(start > 0, 'missing 02 · concurrency section');
  const snippet = html.slice(start, start + 900);
  assert.ok(snippet.includes('8M weighted full-speed units'));
  assert.ok(snippet.includes('0.005x'));
  assert.ok(snippet.includes('400k to 200k'));
  assert.ok(snippet.includes('Retry-After'));
  assert.ok(snippet.includes('Stack multiple seats on one account'));
  assert.equal(/[\u2014\u2013]/.test(snippet), false, 'updated section must not contain em/en dashes');
});

test('Console seat hint clarifies seats stack on the same account and API key', async () => {
  const src = await readFile(new URL('../console/views/unlimited-subscription.mjs', import.meta.url), 'utf8');
  assert.ok(src.includes('stackable on this account and API key'));
  const sub = parseUnlimitedSubscription({
    active: true,
    subscription_status: 'active',
    subscription_mode: 'monthly',
    subscription_seats: 1,
    agents: 1,
    renewal_date_utc: '2027-01-20T00:00:00Z',
  });
  const html = renderUnlimitedSubscriptionHtml({ sub, pendingSeats: 1 });
  assert.ok(
    html.includes('2 streams and 8M full-speed units/24h each), stackable on this account and API key.'),
    `unexpected rendered seat hint in: ${html.slice(0, 600)}`,
  );
  const lineMatch = src.match(/[^\n]*stackable on this account and API key[^\n]*/);
  assert.ok(lineMatch, 'expected seat hint line in source');
  assert.equal(/[\u2014\u2013]/.test(lineMatch[0]), false, 'seat hint line must not contain em/en dashes');
});
