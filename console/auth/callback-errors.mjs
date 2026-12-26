// Messages for the ?error= codes the API sends back to
// /console/auth/callback.html when OAuth sign-in fails.

const TRY_AGAIN_SOON = 'Malibu could not create your account. No key was created. Try again in a minute.';

const MESSAGES = {
  no_key: {
    title: 'Sign-in failed',
    message: 'Your GitHub account is linked but no API key was issued. Try again from Malibu.',
  },
  signup_rate_limited: {
    title: 'Too many new accounts today',
    message: 'Malibu has hit today\'s limit on new accounts from your network, or across Malibu. This happens '
      + 'most on VPNs, iCloud Private Relay and shared office networks. Turn off the VPN or Private Relay and '
      + 'try again, or try again later. If you already have an API key, choose Try again, then Paste an API key instead.',
  },
  capacity_signup_closed: {
    title: 'New sign-ups are paused',
    message: 'Malibu has paused new accounts for a short while so the network can catch up. '
      + 'Existing API keys still work. Try again in a few minutes.',
  },
  oauth_exchange_failed: {
    title: 'GitHub did not confirm the sign-in',
    message: 'Malibu could not finish the sign-in with GitHub. This is usually brief. No key was created. Try again.',
  },
  oauth_scope_forbidden: {
    title: 'Sign-in stopped',
    message: 'GitHub gave Malibu more access than it asks for, usually from an earlier grant, so Malibu stopped '
      + 'the sign-in. Revoke Malibu under GitHub Settings > Applications, then try again. Malibu only needs to '
      + 'read your GitHub profile.',
  },
  account_blocked: {
    title: 'This account is closed',
    message: 'This account is blocked or was deleted, so you cannot sign in to it. No key was created. '
      + 'If you think this is a mistake, write to team@malibu.tech.',
  },
  account_create_failed: { title: 'Sign-in failed', message: TRY_AGAIN_SOON },
  account_lookup_failed: { title: 'Sign-in failed', message: TRY_AGAIN_SOON },
  identity_create_failed: { title: 'Sign-in failed', message: TRY_AGAIN_SOON },
  signup_event_failed: { title: 'Sign-in failed', message: TRY_AGAIN_SOON },
  signup_limit_check_failed: { title: 'Sign-in failed', message: TRY_AGAIN_SOON },
  capacity_tier_load_failed: { title: 'Sign-in failed', message: TRY_AGAIN_SOON },
  handoff_failed: { title: 'Sign-in failed', message: TRY_AGAIN_SOON },
};

const GOOGLE_OVERRIDES = {
  no_key: {
    title: 'Sign-in failed',
    message: 'Your Google account is linked but no API key was issued. Try again from Malibu.',
  },
  oauth_exchange_failed: {
    title: 'Google did not confirm the sign-in',
    message: 'Malibu could not finish the sign-in with Google. This is usually brief. No key was created. Try again.',
  },
  oauth_scope_forbidden: {
    title: 'Sign-in stopped',
    message: 'Google gave Malibu more access than it asks for, usually from an earlier grant, so Malibu stopped '
      + 'the sign-in. Remove Malibu in Google Account > Security > Third-party apps & services, then try again. '
      + 'Malibu only needs your basic profile and email.',
  },
};

const FALLBACK = { title: 'Sign-in failed', message: 'Sign-in did not finish. No key was created.' };

for (const entry of Object.values(MESSAGES)) Object.freeze(entry);
for (const entry of Object.values(GOOGLE_OVERRIDES)) Object.freeze(entry);
Object.freeze(FALLBACK);

export function callbackError(code, provider = 'github') {
  if (provider === 'google' && Object.hasOwn(GOOGLE_OVERRIDES, code)) {
    return GOOGLE_OVERRIDES[code];
  }
  return Object.hasOwn(MESSAGES, code) ? MESSAGES[code] : FALLBACK;
}

export const callbackErrorCodes = Object.keys(MESSAGES);
