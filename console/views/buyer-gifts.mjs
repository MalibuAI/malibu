// The first top-up bonus of a buyer who joined through an affiliate link.
import { formatUsd } from './balance-helpers.mjs';

const usd = (credits) => formatUsd((Number(credits) || 0) / 1_000_000);
const pct = (bps) => `${(Number(bps) || 0) / 100}%`;

export function formatDay(iso) {
  const d = new Date(iso || '');
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

// What a buyer needs for the crypto bonus: a GitHub sign-in of 90 days or more.
const CRYPTO_LOCKED = {
  github_missing: (rate) => `To get ${rate} with crypto, open the same link again and sign in with a GitHub account that is at least 90 days old before you top up.`,
  github_age_unknown: (rate) => `To get ${rate} with crypto, sign in with GitHub again before you top up.`,
  github_too_new: (rate) => `The ${rate} bonus for crypto needs a GitHub account that is at least 90 days old.`,
};

/** HTML for the bonus notice, or '' when the next top-up brings none. */
export function renderBuyerGiftsHtml(summary) {
  const offer = summary?.offer;
  const rates = [
    offer?.crypto_bps > 0 ? `${pct(offer.crypto_bps)} with crypto` : '',
    offer?.card_bps > 0 ? `${pct(offer.card_bps)} by card` : '',
  ].filter(Boolean).join(' or ');
  const locked = offer?.crypto_locked_bps > 0
    ? CRYPTO_LOCKED[offer.crypto_locked]?.(pct(offer.crypto_locked_bps)) ?? ''
    : '';
  if (!(rates || locked) || !(offer.max_credits > 0)) return '';
  return `
    <section class="panel" style="margin:0 0 16px;" aria-label="Your bonus">
      <h2>You joined through a friend's link, so there is a bonus for you.</h2>
      <p style="margin:0;">Get up to ${usd(offer.max_credits)} in API credit on your first top-up${rates ? `: ${rates}` : ''}. ${locked ? `${locked} ` : ''}A top-up with a promo code gets no bonus.</p>
    </section>`;
}
