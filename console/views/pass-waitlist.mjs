// The Malibu Pass waitlist as a line: your place, your friends, and a seat held for you.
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
      offerEnds: t.state === 'offered' && !Number.isNaN(Date.parse(t.offer_expires_at_utc)) ? t.offer_expires_at_utc : '',
    }));
  if (!tiers.length) return null;
  return {
    placesPerFriend: count(raw.places_per_friend),
    maxFriends: count(raw.max_friends),
    friends: count(raw.friends),
    front: raw.front === true,
    eligible: typeof raw.eligible === 'boolean' ? raw.eligible : null,
    code: normalizeReferralSlug(raw.referral_code),
    waiting: tiers.filter((t) => t.state === 'waiting' && t.position),
    offers: tiers.filter((t) => t.offerEnds),
    missed: tiers.filter((t) => t.state === 'missed'),
  };
}

/** A seat held for this account can be bought, although the Pass is sold out for everyone else. */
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

/** The ready post. It says that the link helps the person who shares it. */
export function passInvitePost(line) {
  const tier = line.waiting[0];
  const plan = getPassTierById(tier.id);
  return `I'm number ${tier.position} in line for ${plan.name}: $${plan.peakValueUsd} of DeepSeek usage for ${formatPassPriceUsd(plan.priceUsd)} a month.\n\nJoin with my link and I move up:\n${passInviteLink(line.code)}`;
}

function formatEnds(iso) {
  return new Date(iso).toLocaleString('en-US', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC' });
}

function renderOffer(tier, busy) {
  const plan = getPassTierById(tier.id);
  return `<div class="pass-seat" data-pass-seat="${tier.id}">
    <h3>Your ${escapePassHtml(tier.name)} seat is ready</h3>
    <p>We hold it for you until <strong>${escapePassHtml(formatEnds(tier.offerEnds))} UTC</strong>. After that it goes to the next person in line.</p>
    <button type="button" class="btn" data-pass-checkout="${tier.id}" ${busy ? 'disabled' : ''}>Take your seat · ${escapePassHtml(formatPassPriceUsd(plan.priceUsd))} a month</button>
  </div>`;
}

function renderInvite(line) {
  if (line.front) return '<p>A friend you invited pays for Malibu Unlimited, so you are at the front of the line.</p>';
  if (!line.code || !line.placesPerFriend || !line.maxFriends) return '';
  const joined = Math.min(line.friends, line.maxFriends);
  const dots = Array.from({ length: line.maxFriends }, (_, i) => `<i${i < joined ? ' class="on"' : ''}></i>`).join('');
  const progress = `<p class="pass-line-friends"><span aria-hidden="true">${dots}</span>${joined} of ${line.maxFriends} friends joined</p>`;
  if (joined >= line.maxFriends) return `${progress}<p>You have moved up as far as invites can take you. If a friend you invited pays for Malibu Unlimited, you go to the front of the line.</p>`;
  const post = `https://x.com/intent/post?text=${encodeURIComponent(passInvitePost(line))}`;
  return `<h3>Invite a friend and move up ${line.placesPerFriend} places</h3>
    ${progress}
    <div class="pass-line-link">
      <input type="text" readonly value="${escapePassHtml(passInviteLink(line.code))}" aria-label="Your invite link" data-pass-invite-link />
      <button type="button" class="btn sm" data-pass-copy-invite>Copy link</button>
      <a class="btn ghost sm" href="${escapePassHtml(post)}" target="_blank" rel="noopener">Post on X</a>
    </div>
    <p class="hint">A friend counts when they are new to Malibu, join the waitlist with your link, and sign in with a GitHub account that is at least 180 days old and has a verified email. If a friend you invited pays for Malibu Unlimited, you go to the front of the line.</p>`;
}

/** The place in the line, or '' when there is nothing to show. */
export function renderPassLineHtml(line, { busy = false } = {}) {
  if (!line) return '';
  const offers = line.offers.map((t) => renderOffer(t, busy)).join('');
  const missed = line.missed.map((t) => `<p>The time for your ${escapePassHtml(t.name)} seat is over, and it goes to the next person. You can join the waitlist again below, at the end. Friends who joined before do not count again.</p>`).join('');
  const places = line.waiting.map((t) => `<p class="pass-line-place"><strong>${t.position}</strong><span>Your place for ${escapePassHtml(t.name)}<br>${t.waiting} ${t.waiting === 1 ? 'person' : 'people'} waiting</span></p>`).join('');
  if (!offers && !missed && !places) return '';
  const eligible = line.eligible === false && (places || offers)
    ? '<p class="pass-eligibility-box" data-pass-line-not-eligible><strong>You cannot take a seat with this account yet.</strong> You need a GitHub account that is at least 180 days old and has a verified email, or $5 of past pay-as-you-go use with a first payment at least 14 days ago. You keep your place, but free seats go to others until then.</p>'
    : '';
  const wait = places
    ? `<div class="pass-line-places">${places}</div>${renderInvite(line)}<p>We email you when a seat is yours. Don't want to wait? <a href="/console/unlimited/">Malibu Unlimited is open now</a>.</p>`
    : '';
  return `<div class="pass-line" data-pass-line>${offers}${missed}${eligible}${wait}</div>`;
}
