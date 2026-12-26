// Pure logic for the Partner view: which state each path is in, and what the
// application forms send (POST /v1/affiliate/program/application).

export const PATHS = Object.freeze({ resell: 'api_reseller', unlimited: 'unlimited' });

/** The path named in ?apply=, or ''. */
export function requestedPath(search = '') {
  const name = new URLSearchParams(search).get('apply');
  return Object.hasOwn(PATHS, name || '') ? PATHS[name] : '';
}

/** Applications can be sent only for the terms version this site publishes. */
export function canApply(program, publishedTermsVersion) {
  return Boolean(program?.open && publishedTermsVersion && program.terms_version === publishedTermsVersion);
}

export function applicationFor(program, path) {
  const list = Array.isArray(program?.applications) ? program.applications : [];
  return list.find((a) => a?.path === path) || null;
}

const text = (name, label, max, extra = {}) => ({ name, label, max, min: 1, ...extra });

/** Form fields per path, with the API's own length limits. */
export const FIELDS = Object.freeze({
  api_reseller: [
    text('company', 'Company or project name', 120),
    text('website', 'Website or app link', 200, { min: 0 }),
    text('contact', 'How can we reach you?', 200, { min: 3, hint: 'Email, Telegram or X.' }),
    text('description', 'What do you sell, and to whom?', 1000, { multiline: true }),
    text('expected_volume', 'Expected API spend per month', 120, { hint: 'A rough guess is fine, like $200.' }),
  ],
  unlimited: [
    text('company', 'Company or project name', 120),
    text('website', 'Website or app link', 200, { min: 0 }),
    text('contact', 'How can we reach you?', 200, { min: 3, hint: 'Email, Telegram or X. We talk before we approve.' }),
    text('description', 'Who is your audience?', 1000, { multiline: true }),
    text('expected_volume', 'How many customers do you expect?', 120, { hint: 'A rough guess is fine.' }),
    text('promotion', 'How will you promote Malibu Unlimited?', 1000, { multiline: true }),
    text('preferred_code', 'Partner code you would like', 32, { min: 0, hint: 'It appears in your link: malibu.tech/?ref=yourname' }),
  ],
});

const CODE_RE = /^[a-z0-9][a-z0-9_-]{1,30}[a-z0-9]$/;
const length = (s) => [...s].length;
const READABLE_RE = /[\p{L}\p{N}]/u;

/**
 * Checks raw form values. Returns { payload } or { error, field }, where field
 * is the input to fix.
 */
export function buildApplication(path, values, termsVersion) {
  const payload = { path, terms_version: termsVersion };
  for (const f of FIELDS[path]) {
    let value = String(values[f.name] ?? '').trim();
    if (f.name === 'preferred_code') value = value.toLowerCase();
    if (length(value) < f.min) {
      return { field: f.name, error: value ? `"${f.label}" is too short.` : `Please fill in "${f.label}".` };
    }
    if (length(value) > f.max) return { field: f.name, error: `"${f.label}" is too long: ${f.max} characters at most.` };
    if (f.min && !READABLE_RE.test(value)) return { field: f.name, error: `"${f.label}" needs letters or digits.` };
    if (f.name === 'preferred_code' && value && (!CODE_RE.test(value) || /--|__/.test(value))) {
      return { field: f.name, error: 'The code needs 3 to 32 letters or digits. Single - or _ inside are fine.' };
    }
    payload[f.name] = value;
  }
  if (path === PATHS.unlimited) payload.needs_integration = values.needs_integration === true;
  if (values.accept_terms !== true) return { field: 'accept_terms', error: 'Please accept the partner terms.' };
  return { payload };
}

/** What a refused application means for the person, by API error code. */
export function applicationErrorText(err, path) {
  switch (err?.code) {
    case 'terms_not_accepted':
      return 'The partner terms have changed. Reload this page to read the new ones.';
    case 'application_exists':
      return 'You already applied. Reload this page to see the status.';
    case 'already_partner':
      return 'This account is already a partner. Reload this page to see your stats.';
    case 'applications_closed':
      return 'Partner applications are closed right now. Write to team@malibu.tech.';
    case 'invalid_application':
      return path === PATHS.unlimited
        ? 'Something in the form was not accepted. Check the fields, or choose another partner code.'
        : 'Something in the form was not accepted. Please check the fields.';
    default:
      return err?.message || 'Could not send your application. Please try again.';
  }
}
