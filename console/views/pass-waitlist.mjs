// The Malibu Pass waitlist as a line: your number, your friends, and the seat you can buy in a sale.
import { normalizePassBoardPlace, passBoardPlaceText } from '../../src/pass-board.mjs';
import { formatSaleTime } from '../../src/pass-sale.mjs';
import { PASS_PLANS, getPassTierById } from '../../src/plans-data.mjs';
import { normalizeReferralSlug } from '../../src/referral-attribution.mjs';
import { escapePassHtml, formatPassPriceUsd } from './pass-panel.mjs';

const count = (v) => (Number.isInteger(v) && v > 0 ? v : 0);

/** The account's line, or null while the line is off or the account is not on the waitlist. */
export function normalizePassLine(raw) {
  if (raw?.line_enabled !== true || !Array.isArray(raw.tiers)) return null;
  const tiers = raw.tiers
    .filter((t) => PASS_PLANS.some((p) => p.id === t?.tier))
    .map((t) => ({
      id: t.tier,
      name: getPassTierById(t.tier).name,
      state: t.state,
      position: count(t.position),
      waiting: count(t.waiting),
      guaranteed: t.guaranteed === true,
      buyUntil: t.can_buy === true && !Number.isNaN(Date.parse(t.buy_until_utc)) ? t.buy_until_utc : '',
    }));
  if (!tiers.length) return null;
  return {
    placesPerFriend: count(raw.places_per_friend),
    maxFriends: count(raw.max_friends),
    friends: count(raw.friends),
    front: raw.front === true,
    eligible: typeof raw.eligible === 'boolean' ? raw.eligible : null,
    emailMissing: raw.email_missing === true,
    code: normalizeReferralSlug(raw.referral_code),
    board: normalizePassBoardPlace(raw.leaderboard),
    waiting: tiers.filter((t) => t.state === 'waiting' && t.position),
    // Seats that this account can buy now, although the Pass is not on open sale.
    offers: tiers.filter((t) => t.buyUntil),
    // On the waitlist, but without a number until the account can buy a Pass.
    unchecked: raw.eligible === true ? [] : tiers.filter((t) => t.state === 'waiting' && !t.position),
  };
}

/** A seat that this account can buy now, although the Pass is not on sale for everyone else. */
export function catalogWithPassSeat(catalog, line) {
  if (!line?.offers.length || !Array.isArray(catalog?.pass?.tiers)) return catalog;
  const mine = new Set(line.offers.map((t) => t.id));
  return {
    ...catalog,
    pass: {
      ...catalog.pass,
      tiers: catalog.pass.tiers.map((t) => (mine.has(t.tier) ? { ...t, sold_out: false, seats_left: 1 } : t)),
    },
  };
}

export function passInviteLink(code) {
  return `https://malibu.tech/passes/?ref=${encodeURIComponent(code)}`;
}

/** Friends still move this person up in the line. */
const canMoveUp = (line) => !line.front && line.friends < line.maxFriends;

/** The ready post. It says that the link helps the person who shares it, while it does. */
export function passInvitePost(line) {
  const tier = line.waiting[0];
  const plan = getPassTierById(tier.id);
  return `I'm number ${tier.position} in line for ${plan.name}: $${plan.peakValueUsd} of DeepSeek usage for ${formatPassPriceUsd(plan.priceUsd)} a month.\n\n${canMoveUp(line) ? 'Join with my link and I move up' : 'Join with my link'}:\n${passInviteLink(line.code)}`;
}

function renderOffer(tier, busy) {
  const plan = getPassTierById(tier.id);
  const name = escapePassHtml(tier.name);
  const until = `<strong>${escapePassHtml(formatSaleTime(tier.buyUntil))}</strong>`;
  const [title, text] = tier.guaranteed
    ? [`Your ${name} seat is ready`, `We keep it for you until ${until}. After that, everyone in line can buy it.`]
    : [`You can buy a ${name} now`, `Some waitlist seats are left. Until ${until}, only people in line can buy them. First come, first served.`];
  return `<div class="pass-seat" data-pass-seat="${tier.id}">
    <h3>${title}</h3>
    <p>${text}</p>
    <button type="button" class="btn" data-pass-checkout="${tier.id}" ${busy ? 'disabled' : ''}>Take your seat · ${escapePassHtml(formatPassPriceUsd(plan.priceUsd))} a month</button>
  </div>`;
}

/** What the next or current sale means for a number, or ''. `sale` comes from the plan catalog. */
export function passPlaceText(tier, line, sale) {
  if (!sale || tier.buyUntil) return '';
  if (sale.phase === 'guaranteed') return `From ${formatSaleTime(sale.lineStartsAt)} you can buy too, if waitlist seats are left.`;
  if (sale.phase !== 'planned') return '';
  const text = `The next sale starts ${formatSaleTime(sale.startsAt)} and has ${sale.waitlistSeats} waitlist ${sale.waitlistSeats === 1 ? 'seat' : 'seats'}.`;
  if (!sale.waitlistSeats) return text;
  if (tier.position <= sale.waitlistSeats) return `${text} Your number is now in the first ${sale.waitlistSeats}.`;
  const need = line.placesPerFriend ? Math.ceil((tier.position - sale.waitlistSeats) / line.placesPerFriend) : Infinity;
  if (!line.code || line.front || need > line.maxFriends - line.friends) return text;
  return `${text} Invite ${need} ${need === 1 ? 'friend' : 'friends'} to move into the first ${sale.waitlistSeats}.`;
}

function renderInvite(line) {
  const atFront = line.front ? '<p>A friend you invited pays for Malibu Unlimited, so you are at the front of the line.</p>' : '';
  if (!line.code || !line.placesPerFriend || !line.maxFriends) return atFront;
  const joined = Math.min(line.friends, line.maxFriends);
  const dots = Array.from({ length: line.maxFriends }, (_, i) => `<i${i < joined ? ' class="on"' : ''}></i>`).join('');
  const progress = atFront || `<p class="pass-line-friends"><span aria-hidden="true">${dots}</span>${joined} of ${line.maxFriends} friends joined</p>`;
  const more = canMoveUp(line);
  if (atFront && !line.board) return atFront;
  if (!more && !line.board) return `${progress}<p>You have moved up as far as invites can take you. If a friend you invited pays for Malibu Unlimited, you go to the front of the line.</p>`;
  const post = `https://x.com/intent/post?text=${encodeURIComponent(passInvitePost(line))}`;
  return `<h3>${more ? `Invite a friend and move up ${line.placesPerFriend} places` : 'Invite more friends and climb the leaderboard'}</h3>
    ${progress}
    ${more || atFront ? '' : '<p>You have moved up in line as far as invites can take you. More friends still count for the leaderboard.</p>'}
    <div class="pass-line-link">
      <input type="text" readonly value="${escapePassHtml(passInviteLink(line.code))}" aria-label="Your invite link" data-pass-invite-link />
      <button type="button" class="btn sm" data-pass-copy-invite>Copy link</button>
      <a class="btn ghost sm" href="${escapePassHtml(post)}" target="_blank" rel="noopener">Post on X</a>
    </div>
    <p class="hint">A friend counts when they are new to Malibu, join the waitlist with your link, and sign in with a GitHub account that is at least 180 days old and has a verified email. ${atFront ? '' : `Up to ${line.maxFriends} friends move you up. If a friend you invited pays for Malibu Unlimited, you go to the front of the line.`}</p>`;
}

function renderBoardPlace(line, boardShown) {
  if (!line.board) return '';
  const link = boardShown ? ' <a href="/passes/#leaderboard">See the leaderboard</a>' : '';
  // Friends count only while this person waits in line and others can join.
  const place = line.code && line.waiting.length ? line.board : { ...line.board, friendsToTop: 0 };
  return `<p data-pass-line-board>${escapePassHtml(passBoardPlaceText(place))}${link}</p>`;
}

function renderUnchecked(line, busy) {
  if (!line.unchecked.length) return '';
  const names = line.unchecked.map((t) => escapePassHtml(t.name)).join(' and ');
  return `<div class="pass-seat" data-pass-line-unchecked>
    <h3>Connect GitHub to get your number</h3>
    <p>You are on the waitlist for ${names}, but you need a number to buy. Your place counts from the day you joined.</p>
    <p>Your GitHub account must be at least 180 days old, and its primary email must be verified and the same as in this account. Otherwise it opens a separate Malibu account. You also get a number with $5 of past pay-as-you-go use and a first payment at least 14 days ago.</p>
    <button type="button" class="btn" data-pass-connect-github="${line.unchecked[0].id}" ${busy ? 'disabled' : ''}>Connect GitHub</button>
  </div>`;
}

/** Without an email we cannot say when a seat is ready. */
function renderEmailMissing(line, email, error, busy) {
  const tier = line.offers[0] || line.waiting[0] || line.unchecked[0];
  if (!line.emailMissing || !tier) return '';
  return `<form class="pass-seat" data-pass-line-email-form="${tier.id}">
    <h3>Add your email</h3>
    <p>We have no email for this account, so we cannot tell you when you can buy. A guaranteed seat is kept only for a limited time.</p>
    <div class="pass-line-link">
      <input type="email" required placeholder="you@example.com" aria-label="Your email" value="${escapePassHtml(email)}" data-pass-line-email />
      <button type="submit" class="btn sm" ${busy ? 'disabled' : ''}>Save email</button>
    </div>
    ${error ? `<p class="hint pass-error-msg" role="alert">${escapePassHtml(error)}</p>` : ''}
  </form>`;
}

/** The account's part of the waitlist, or '' when there is nothing to show. `sales` maps a tier to its sale; invites need a waitlist that friends can join. */
export function renderPassLineHtml(account, { busy = false, canJoin = true, email = '', emailError = '', sales = {}, boardShown = false } = {}) {
  if (!account) return '';
  const line = canJoin ? account : { ...account, code: '' };
  const offers = line.offers.map((t) => renderOffer(t, busy)).join('');
  const unchecked = renderUnchecked(line, busy);
  const places = line.waiting.map((t) => {
    const text = passPlaceText(t, line, sales[t.id]);
    return `<div><p class="pass-line-place"><strong>${t.position}</strong><span>Your number for ${escapePassHtml(t.name)}<br>${t.waiting} ${t.waiting === 1 ? 'person' : 'people'} in line</span></p>${text ? `<p data-pass-line-sale>${escapePassHtml(text)}</p>` : ''}</div>`;
  }).join('');
  if (!offers && !unchecked && !places) return '';
  const wait = places
    ? `<div class="pass-line-places">${places}</div>${renderInvite(line)}<p>${line.emailMissing ? '' : 'We email you when you can buy. '}Don't want to wait? <a href="/console/unlimited/">Malibu Unlimited is open now</a>.</p>`
    : '';
  return `<div class="pass-line" data-pass-line>${offers}${renderEmailMissing(line, email, emailError, busy)}${unchecked}${wait}${renderBoardPlace(line, boardShown)}</div>`;
}
