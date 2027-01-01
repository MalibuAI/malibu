import { normalizePassCatalog } from './plans-data.mjs';

// The leaderboard of the Malibu Pass waitlist: who brought in the most friends since the last sale began.
// The API sends made-up names, for example "Swift Dolphin 42".

const isName = (v) => typeof v === 'string' && /^[A-Za-z]+ [A-Za-z]+ \d{1,3}$/.test(v);
const count = (v) => (Number.isInteger(v) && v > 0 ? v : 0);
const friendsText = (n) => `${n} ${n === 1 ? 'friend' : 'friends'}`;

/** The public board from the plan catalog, or null when there is nothing to show. */
export function normalizePassBoard(rawPass) {
  const raw = rawPass?.leaderboard;
  const top = (Array.isArray(raw?.top) ? raw.top : [])
    .filter((r) => isName(r?.name) && count(r.friends))
    .slice(0, 10)
    .map((r) => ({ name: r.name, friends: r.friends }));
  const recent = (Array.isArray(raw?.recent) ? raw.recent : [])
    .map((v) => (typeof v === 'string' ? Date.parse(v) : NaN))
    .filter((at) => !Number.isNaN(at))
    .slice(0, 3);
  return top.length || recent.length ? { top, recent } : null;
}

/** The invite rules and the leaderboard show only while inviting friends works. */
export function passInvitesOpen(catalog) {
  return catalog.waitlistLine && catalog.tiers.some((t) => t.ctaMode === 'waitlist');
}

/** Whether /passes/ shows the leaderboard for this plan catalog. */
export function passBoardShown(rawCatalog) {
  return Boolean(normalizePassBoard(rawCatalog?.pass)) && passInvitesOpen(normalizePassCatalog(rawCatalog));
}

/** For example "Someone brought in a friend less than 4 hours ago". The API cuts the time to the full hour. */
export function passRecentText(at, now = Date.now()) {
  const hours = Math.max(Math.floor((now - at) / 3_600_000), 0) + 1;
  const when = hours > 24 ? `${Math.ceil(hours / 24)} days` : `${hours === 1 ? 'an hour' : `${hours} hours`}`;
  return `Someone brought in a friend less than ${when} ago`;
}

/** An account's own row, or null. */
export function normalizePassBoardPlace(raw) {
  if (!isName(raw?.name)) return null;
  return { name: raw.name, friends: count(raw.friends), rank: count(raw.rank), friendsToTop: count(raw.friends_to_top) };
}

export function passBoardPlaceText(place) {
  if (!place) return '';
  const you = `Your name on the leaderboard is ${place.name}.`;
  const rank = place.rank ? ` You are number ${place.rank} with ${friendsText(place.friends)}.` : '';
  const next = place.friendsToTop ? ` Bring in ${place.friendsToTop} more ${place.friendsToTop === 1 ? 'friend' : 'friends'} to reach the top 10.` : '';
  return you + rank + next;
}

/** Fills the board on /passes/ and hides it when there is nothing to show. */
export function renderPassBoard(section, board, doc = document) {
  section.toggleAttribute('data-empty', !board);
  if (!board) return;
  section.toggleAttribute('data-early', !board.top.length);
  section.querySelector('[data-board-top]').replaceChildren(...board.top.map((r, i) => {
    const row = doc.createElement('li');
    for (const text of [String(i + 1), r.name, friendsText(r.friends)]) {
      const cell = doc.createElement('span');
      cell.textContent = text;
      row.append(cell);
    }
    return row;
  }));
  section.querySelector('[data-board-recent]').replaceChildren(...board.recent.map((r) => {
    const row = doc.createElement('li');
    row.textContent = passRecentText(r);
    return row;
  }));
}
