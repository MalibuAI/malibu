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

export function startGitHubSignIn() {
  try {
    sessionStorage.setItem(RETURN_VIEW, new URLSearchParams(location.search).get('view') || '');
  } catch { /* sign-in still works, and returns to the chat */ }
  const params = new URLSearchParams({
    return_to: authCallbackUrl(),
    action: 'mint',
  });
  location.assign(`${OAUTH_ORIGIN}/auth/github/start?${params}`);
}
