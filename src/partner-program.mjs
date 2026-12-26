// Partner program switch and facts, shared by the website and the Console.

/**
 * Version of the partner terms published at PARTNER_TERMS_PATH. Empty means the
 * program is not launched: the Console has no Partner tab and nobody can apply,
 * whatever the API says. It must equal the version the API asks applicants to
 * accept, so nobody accepts terms this site does not show.
 */
export const PARTNER_TERMS_VERSION = '';
export const PARTNER_TERMS_PATH = '/partners/terms/';

/** The volume discount: this much paid API use in a calendar month, this much off in total. */
export const PARTNER_VOLUME = Object.freeze({
  minMonthlyUsd: 500,
  discountPct: 20,
  model: 'DeepSeek V4.1 Flash 1214',
});
