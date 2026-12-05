/** GitHub OAuth entrypoint for Malibu console (gateway handoff flow). */

// OAuth must start on the gateway host: GitHub callbacks land on
// api.malibu.tech, and mp_oauth_session is scoped to that origin.
// Starting via malibu.tech/auth/* sets the cookie on the wrong domain.
const OAUTH_ORIGIN = 'https://api.malibu.tech';

export function authCallbackUrl() {
  return `${location.origin}/console/auth/callback.html`;
}

const RETURN_VIEW = 'malibu.signin.view';

// The console view the buyer signed in from, read once.
export function takeReturnView() {
  try {
    const view = sessionStorage.getItem(RETURN_VIEW);
    sessionStorage.removeItem(RETURN_VIEW);
    return view;
  } catch { return null; }
}

const SIGNIN_STATE = 'malibu.signin.state';

// True only for the sign-in this tab started, once. Without it, someone else's
// callback link could sign the buyer in to that person's account.
export function takeSignInState(state) {
  try {
    const started = sessionStorage.getItem(SIGNIN_STATE);
    sessionStorage.removeItem(SIGNIN_STATE);
    return Boolean(started) && started === state;
  } catch { return false; }
}

export function startGitHubSignIn() {
  const state = crypto.randomUUID();
  try {
    sessionStorage.setItem(SIGNIN_STATE, state);
    sessionStorage.setItem(RETURN_VIEW, new URLSearchParams(location.search).get('view') || '');
  } catch { /* the callback page explains that storage is blocked */ }
  const params = new URLSearchParams({
    return_to: `${authCallbackUrl()}?signin=${state}`,
    action: 'mint',
  });
  location.assign(`${OAUTH_ORIGIN}/auth/github/start?${params}`);
}
