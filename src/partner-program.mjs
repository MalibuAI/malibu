// Partner program switch and facts, shared by the website and the Console.

/**
 * Version of the partner terms published at PARTNER_TERMS_PATH. Empty means the
 * program is not launched: /partners/ is not built, the Console has no Partner
 * tab, and nobody can apply, whatever the API says.
 *
 * To launch, set it to the version in the API setting
 * partners.application_terms_version, so nobody accepts terms this site does
 * not show. test/partner-program.test.mjs then lists what else must change:
 * the terms page, search engines, the sitemap, links, and the older pages that
 * ask resellers to write to us first.
 */
export const PARTNER_TERMS_VERSION = '2026-12-26';
export const PARTNER_TERMS_PATH = '/partners/terms/';

/** The volume discount: this much paid API use in a calendar month, this much off in total. */
export const PARTNER_VOLUME = Object.freeze({
  minMonthlyUsd: 500,
  discountPct: 20,
  model: 'DeepSeek V4.1 Flash 1214',
});
