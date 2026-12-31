import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import { normalizePassLine, renderPassLineHtml } from '../console/views/pass-waitlist.mjs';
import { normalizePassBoard, passBoardPlaceText, passRecentText } from '../src/pass-board.mjs';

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
  assert.equal(normalizePassBoard({ leaderboard: { top: 'x', recent: [{ name: 'Swift Dolphin 42', at_utc: 'x' }] } }), null);
  const board = normalizePassBoard({
    leaderboard: {
      top: [{ name: 'Swift Dolphin 42', friends: 7 }, { name: '<b>x</b>', friends: 6 }, { name: 'Calm Seal 11', friends: 0 }],
      recent: [{ name: 'Calm Seal 11', at_utc: '2027-01-02T09:00:00Z' }],
    },
  });
  assert.deepEqual(board.top, [{ name: 'Swift Dolphin 42', friends: 7 }]);
  assert.equal(board.recent.length, 1);
});

test('a new friend is told in hours, then in days', () => {
  const at = Date.parse('2027-01-02T09:00:00Z');
  const text = (hours) => passRecentText({ name: 'Calm Seal 11', at }, at + hours * 3_600_000).replace('Calm Seal 11 brought in a friend ', '');
  assert.deepEqual([-1, 0.5, 1, 5, 30, 50].map(text), ['in the last hour', 'in the last hour', '1 hour ago', '5 hours ago', 'yesterday', '2 days ago']);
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
