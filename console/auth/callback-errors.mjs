// Messages for the ?error= codes the API sends back to
// /console/auth/callback.html when GitHub sign-in fails.

const TRY_AGAIN_SOON = 'Malibu could not create your account. No key was created. Try again in a minute.';

const MESSAGES = {
  no_key: {
    title: 'Sign-in failed',
    message: 'Your GitHub account is linked but no API key was issued. Try again from Malibu.',
  },
  signup_rate_limited: {
    title: 'Too many new accounts from your network',
    message: 'Too many Malibu accounts were created from your IP address today. This happens on VPNs, '
      + 'iCloud Private Relay and shared office networks. Turn off the VPN or Private Relay and try again, '
      + 'or wait a few hours. If you already have an API key, choose Try again, then Paste an API key instead.',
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
    message: 'GitHub granted Malibu more access than it asks for, so Malibu stopped the sign-in. '
      + 'Try again and keep the default permissions. Malibu only reads your public profile.',
  },
  account_create_failed: { title: 'Sign-in failed', message: TRY_AGAIN_SOON },
  account_lookup_failed: { title: 'Sign-in failed', message: TRY_AGAIN_SOON },
  identity_create_failed: { title: 'Sign-in failed', message: TRY_AGAIN_SOON },
  signup_event_failed: { title: 'Sign-in failed', message: TRY_AGAIN_SOON },
  signup_limit_check_failed: { title: 'Sign-in failed', message: TRY_AGAIN_SOON },
  capacity_tier_load_failed: { title: 'Sign-in failed', message: TRY_AGAIN_SOON },
  handoff_failed: { title: 'Sign-in failed', message: TRY_AGAIN_SOON },
};

const FALLBACK = { title: 'Sign-in failed', message: 'Sign-in did not finish. No key was created.' };

export function callbackError(code) {
  return Object.hasOwn(MESSAGES, code) ? MESSAGES[code] : FALLBACK;
}

export const callbackErrorCodes = Object.keys(MESSAGES);
