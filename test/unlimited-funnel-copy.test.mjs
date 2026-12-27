import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  parseUnlimitedSubscription,
  renderUnlimitedSubscriptionHtml,
} from '../console/views/unlimited-subscription.mjs';
import { UNLIMITED_FUNNEL_CONFIG } from '../src/unlimited-config.mjs';

test('/unlimited/ concurrency spec matches /plans/ and UNLIMITED_FUNNEL_CONFIG pricing', async () => {
  const html = await readFile(new URL('../unlimited/index.html', import.meta.url), 'utf8');
  const plansHtml = await readFile(new URL('../plans/index.html', import.meta.url), 'utf8');
  const p = UNLIMITED_FUNNEL_CONFIG.pricing;
  assert.equal(p.fairUseUnitsPerDay, 8_000_000);
  assert.equal(p.slowLaneStartUnitsPerHour, 400_000);
  assert.equal(p.slowLaneFloorUnitsPerHour, 200_000);
  assert.equal(p.concurrentStreamsPerSeat, 5);

  const start = html.indexOf('02 · concurrency');
  assert.ok(start > 0, 'missing 02 · concurrency section');
  const snippet = html.slice(start, html.indexOf('</dd>', start));
  for (const phrase of [
    '8M weighted full-speed units',
    '1x output and reasoning',
    '0.25x uncached input',
    '0.005x cached input',
    '400k to 200k units/hr',
    'Retry-After',
  ]) {
    assert.ok(snippet.includes(phrase), `unlimited/index.html missing: ${phrase}`);
    assert.ok(plansHtml.includes(phrase), `plans/index.html missing: ${phrase}`);
  }
  // The whole phrase, so 18M or 48 hours fails.
  assert.ok(snippet.includes('<strong>8M weighted full-speed units</strong> per rolling 24 hours per $29 seat'));
  assert.ok(plansHtml.includes('<dd>8M weighted full-speed units per rolling 24 hours per seat (1x output and reasoning, 0.25x uncached input, 0.005x cached input)'));
  assert.ok(snippet.includes('up to 2 in-flight requests per seat'));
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
    html.includes('5 streams and 8M full-speed units/24h each), stackable on this account and API key.'),
    `unexpected rendered seat hint in: ${html.slice(0, 600)}`,
  );
  const lineMatch = src.match(/[^\n]*stackable on this account and API key[^\n]*/);
  assert.ok(lineMatch, 'expected seat hint line in source');
  assert.equal(/[\u2014\u2013]/.test(lineMatch[0]), false, 'seat hint line must not contain em/en dashes');
});
