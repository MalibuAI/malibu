import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { normalizePassLine, passInvitePost, renderPassLineHtml } from '../console/views/pass-waitlist.mjs';
import { normalizePassBoard, passBoardPlaceText, passBoardShown, passRecentText } from '../src/pass-board.mjs';

const status = (extra = {}) => ({
  line_enabled: true, places_per_friend: 10, max_friends: 5, friends: 1, front: false, eligible: true, referral_code: 'abc12',
  tiers: [{ tier: 'pass', state: 'waiting', position: 54, waiting: 93 }],
  leaderboard: { name: 'Swift Dolphin 42', friends: 1, rank: 14, friends_to_top: 2 },
  ...extra,
});
const html = (extra) => renderPassLineHtml(normalizePassLine(status(extra)));

test('the board shows only rows that the API really sends', () => {
  assert.equal(normalizePassBoard(null), null);
  assert.equal(normalizePassBoard({}), null);
  assert.equal(normalizePassBoard({ leaderboard: { top: [], recent: [] } }), null);
  assert.equal(normalizePassBoard({ leaderboard: { top: 'x', recent: ['x', 7, null] } }), null);
  const board = normalizePassBoard({
    leaderboard: {
      top: [{ name: 'Swift Dolphin 42', friends: 7 }, { name: '<b>x</b>', friends: 6 }, { name: 'Calm Seal 11', friends: 0 }],
      recent: ['2027-01-02T09:00:00Z'],
    },
  });
  assert.deepEqual(board.top, [{ name: 'Swift Dolphin 42', friends: 7 }]);
  assert.equal(board.recent.length, 1);
});

test('the text about a new friend is never too old, and names nobody', () => {
  const at = Date.parse('2027-01-02T09:00:00Z');
  const text = (hours) => passRecentText(at, at + hours * 3_600_000).replace('Someone brought in a friend less than ', '');
  assert.deepEqual([-1, 0.5, 1, 5, 23.5, 30, 50].map(text), ['an hour ago', 'an hour ago', '2 hours ago', '6 hours ago', '24 hours ago', '2 days ago', '3 days ago']);
});

test('a person reads the own row in the Console', () => {
  assert.match(html(), /Your name on the leaderboard is Swift Dolphin 42\. You are number 14 with 1 friend\. Bring in 2 more friends to reach the top 10\./);
  assert.equal(passBoardPlaceText({ name: 'Calm Seal 11', friends: 0, rank: 0, friendsToTop: 0 }), 'Your name on the leaderboard is Calm Seal 11.');
  // An older API sends no leaderboard.
  assert.doesNotMatch(html({ leaderboard: undefined }), /leaderboard/i);
  assert.doesNotMatch(html({ leaderboard: { name: '<img src=x>' } }), /<img|leaderboard/i);
});

test('after the last friend that moves a person up, the link stays for the leaderboard', () => {
  const full = html({ friends: 5 });
  assert.match(full, /climb the leaderboard/);
  assert.match(full, /data-pass-invite-link/);
  assert.doesNotMatch(full, /move up 10 places/);
  assert.doesNotMatch(html({ friends: 5, leaderboard: undefined }), /data-pass-invite-link/);
});

test('the Passes page hides the board until there is something to show', async () => {
  const [page, css] = await Promise.all(['passes/index.html', 'src/passes.css'].map((p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8')));
  assert.match(page, /<section id="leaderboard" class="wrap line-only" data-board data-empty>/);
  assert.match(css, /\.psp \[data-board\]\[data-empty\],/);
});

test('people at the front and with a kept seat see their name too', () => {
  const front = html({ front: true });
  assert.match(front, /at the front of the line/);
  assert.match(front, /Swift Dolphin 42/);
  assert.match(front, /data-pass-invite-link/);
  assert.doesNotMatch(front, /move up 10 places|friends move you up/);
  assert.doesNotMatch(html({ front: true, leaderboard: undefined }), /data-pass-invite-link/);
  const seat = html({ tiers: [{ tier: 'pass', state: 'offered', position: 0, waiting: 9, can_buy: true, guaranteed: true, buy_until_utc: '2027-01-03T09:00:00Z' }] });
  assert.match(seat, /Swift Dolphin 42/);
  assert.match(html(), /Bring in \d+ more friends/);
  assert.doesNotMatch(seat, /Bring in/); // friends do not count now
  const unchecked = html({ eligible: false, tiers: [{ tier: 'pass', state: 'waiting', position: 0, waiting: 9 }] });
  assert.match(unchecked, /Swift Dolphin 42/);
  assert.doesNotMatch(unchecked, /Bring in/);
});

test('the ready post promises a move only while there is one', () => {
  const post = (extra) => passInvitePost(normalizePassLine(status(extra)));
  assert.match(post(), /Join with my link and I move up:/);
  for (const extra of [{ friends: 5 }, { front: true }]) assert.doesNotMatch(post(extra), /move up/);
});

test('the Console links to the board only while the page shows it', () => {
  const tiers = [{ tier: 'pass', sales_enabled: true, waitlist_enabled: true, sold_out: true, seats_total: 20, seats_left: 0 }];
  const pass = { sales_enabled: true, waitlist_enabled: true, waitlist_line: true, tiers, leaderboard: { top: [], recent: ['2027-01-02T09:00:00Z'] } };
  assert.equal(passBoardShown({ pass }), true);
  assert.equal(passBoardShown({ pass: { ...pass, leaderboard: { top: [], recent: [] } } }), false);
  assert.equal(passBoardShown({ pass: { ...pass, waitlist_enabled: false } }), false);
  assert.equal(passBoardShown(null), false);
  const line = normalizePassLine(status());
  assert.match(renderPassLineHtml(line, { boardShown: true }), /href="\/passes\/#leaderboard"/);
  assert.doesNotMatch(renderPassLineHtml(line), /See the leaderboard/);
});
