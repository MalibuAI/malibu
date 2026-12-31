// A sale of Malibu Pass seats: first the waitlist, then everyone. The API sends the times and seats.

const PHASES = ['planned', 'guaranteed', 'line', 'open'];
const isTime = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const isCount = (v) => Number.isInteger(v) && v >= 0;

/** A tier's sale from the plan catalog, or null when none is planned or running. */
export function normalizePassSale(raw) {
  if (!PHASES.includes(raw?.phase) || ![raw.starts_at_utc, raw.line_starts_at_utc, raw.open_starts_at_utc].every(isTime)) return null;
  if (![raw.seats, raw.waitlist_seats, raw.waitlist_seats_left].every(isCount)) return null;
  return {
    phase: raw.phase,
    // Only people on the waitlist can buy now.
    waitlistOnly: raw.phase === 'guaranteed' || raw.phase === 'line',
    startsAt: raw.starts_at_utc,
    lineStartsAt: raw.line_starts_at_utc,
    openStartsAt: raw.open_starts_at_utc,
    seats: raw.seats,
    waitlistSeats: raw.waitlist_seats,
    waitlistSeatsLeft: Math.min(raw.waitlist_seats_left, raw.waitlist_seats),
  };
}

/** For example "January 21, 15:00 UTC". */
export function formatSaleTime(iso) {
  const at = new Date(iso);
  const day = at.toLocaleString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
  return `${day}, ${at.toISOString().slice(11, 16)} UTC`;
}

/** One line about the sale for everyone who looks at a Pass, or ''. */
export function passSaleText(sale) {
  if (sale?.phase === 'planned') return `The next sale starts ${formatSaleTime(sale.startsAt)}. The waitlist goes first.`;
  if (sale?.waitlistOnly) return `Waitlist sale now. Open sale starts ${formatSaleTime(sale.openStartsAt)}, or earlier if the waitlist seats sell out.`;
  return sale ? 'Open sale now. Everyone who can buy a Pass can take a seat.' : '';
}

/** The same for all Passes. It names the Pass when they are not in the same step. */
export function passSalesText(tiers) {
  const texts = tiers.map((t) => ({ name: t.name, text: passSaleText(t.sale) }));
  if (texts.every((t) => t.text === texts[0].text)) return texts[0]?.text || '';
  return texts.filter((t) => t.text).map((t) => `${t.name}: ${t.text}`).join(' ');
}

/** The badge on a Pass card while the waitlist is a line. */
export function passSaleBadge(tier) {
  if (tier.sale?.waitlistOnly) return 'Waitlist sale now';
  if (!tier.soldOut) return 'On sale now';
  return tier.sale ? 'Next sale soon' : 'Sold out';
}
