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
    .filter((r) => isName(r?.name) && !Number.isNaN(Date.parse(r.at_utc)))
    .slice(0, 3)
    .map((r) => ({ name: r.name, at: Date.parse(r.at_utc) }));
  return top.length || recent.length ? { top, recent } : null;
}

/** For example "Swift Dolphin 42 brought in a friend 3 hours ago". The API sends full hours. */
export function passRecentText({ name, at }, now = Date.now()) {
  const hours = Math.floor((now - at) / 3_600_000);
  let when = 'in the last hour';
  if (hours >= 48) when = `${Math.floor(hours / 24)} days ago`;
  else if (hours >= 24) when = 'yesterday';
  else if (hours >= 1) when = `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  return `${name} brought in a friend ${when}`;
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
