// The small pop-ups around buying a Malibu Pass: sign in with GitHub, and "not eligible".
import { getPassTierById } from './plans-data.mjs';
import { API_KEY_STORAGE_KEY } from './wallet-auth.mjs';

const STYLE = `<style>
.pass-pop{box-sizing:border-box;width:min(420px,calc(100vw - 32px));margin:auto;padding:32px 28px 24px;border:1px solid #33505f;border-radius:20px;background:#10212c;color:#f4f7f8;font:400 16px/1.5 var(--font-sans,system-ui,sans-serif);text-align:center}
.pass-pop::backdrop{background:rgba(5,12,17,.72);backdrop-filter:blur(4px)}
.pass-pop h2{margin:0 0 8px;font-size:24px;line-height:1.2;font-weight:600;letter-spacing:-.02em;color:inherit}
.pass-pop p{margin:0 0 20px;color:#b9c8cf}
.pass-pop .pass-pop-main{box-sizing:border-box;display:flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:52px;padding:12px 18px;border:0;border-radius:12px;background:#f4f7f8;color:#10212c;font-family:inherit;font-size:17px;font-weight:600;line-height:1.2;text-decoration:none;cursor:pointer}
.pass-pop .pass-pop-main:hover{background:#fff}
.pass-pop :focus-visible{outline:3px solid #f76b57;outline-offset:2px}
.pass-pop .pass-pop-more{display:inline-block;margin:16px 0 0;padding:4px 8px;border:0;background:none;color:#b9c8cf;font:inherit;font-size:15px;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
.pass-pop small{display:block;margin-top:16px;color:#8fa3ad;font-size:13px}
.pass-pop small a{color:inherit}
.pass-pop .pass-pop-x{position:absolute;top:10px;right:10px;width:40px;height:40px;border:0;border-radius:10px;background:none;color:#b9c8cf;font-size:24px;line-height:1;cursor:pointer}
</style>`;
const CLOSE = '<button type="button" class="pass-pop-x" data-pass-pop-close aria-label="Close">×</button>';
const GITHUB_ICON = '<svg width="20" height="20" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8 8 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg>';

/** What a signed-out buyer sees. `other` is the markup of the "another way" control. */
export function passSignInHtml(passId, other = '') {
  const plan = getPassTierById(passId);
  return `<h2 id="pass-pop-title">Get ${plan.name}</h2>
  <p>$${plan.priceUsd} a month. Renews until you cancel.</p>
  <button type="button" class="pass-pop-main" data-pass-github>${GITHUB_ICON}Continue with GitHub</button>
  ${other}
  <small><a href="/privacy/" target="_blank" rel="noopener">Privacy</a> · <a href="/terms/" target="_blank" rel="noopener">Terms</a> · Community routes are operator-readable (non-TEE).</small>`;
}

/** What a signed-in buyer sees when the account cannot buy a Pass yet. */
export function passNotEligibleHtml() {
  return `<h2 id="pass-pop-title">This account can't buy a Pass yet</h2>
  <p>Passes are for GitHub accounts at least 180 days old with a verified email, or customers with $5 of past pay-as-you-go use and a first payment at least 14 days ago. Nothing was charged.</p>
  <a class="pass-pop-main" href="/unlimited/">See Malibu Unlimited</a>
  <button type="button" class="pass-pop-more" data-pass-github>Signed in another way? Continue with GitHub</button>`;
}

/** Before GitHub replaces the key in this browser: a key made without signing in cannot be recovered. */
export function passSwitchAccountHtml() {
  return `<h2 id="pass-pop-title">Save your current key first</h2>
  <p>Continuing signs this browser out of your current account. If you created its key without signing in, the key is the only way back to that account and its balance.</p>
  <button type="button" class="pass-pop-main" data-pass-copy-key>Copy current key</button>
  <button type="button" class="pass-pop-more" data-pass-github-switch>Continue with GitHub</button>`;
}

export function passSignInCardHtml(passId, other) {
  return `${STYLE}<div class="pass-pop" style="margin:24px auto;">${passSignInHtml(passId, other)}</div>`;
}

/** Shows one pop-up; Escape, the close button and a click outside close it. */
export function openPassPopup(html) {
  document.querySelector?.('dialog.pass-pop')?.close();
  const dialog = document.createElement('dialog');
  dialog.className = 'pass-pop';
  dialog.setAttribute('aria-labelledby', 'pass-pop-title');
  dialog.innerHTML = `${STYLE}${CLOSE}${html}`;
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog || e.target.closest?.('[data-pass-pop-close]')) dialog.close();
  });
  dialog.addEventListener('close', () => dialog.remove());
  document.body.appendChild(dialog);
  dialog.showModal?.();
  return dialog;
}

/** The query that brings a buyer back to Billing after sign-in, to go on with the same Pass link. */
export function passReturnSearch(search) {
  const params = new URLSearchParams(search);
  params.set('view', 'balance');
  return `?${params}`;
}

function signedIn() {
  try { return Boolean(localStorage.getItem(API_KEY_STORAGE_KEY)); } catch { return false; }
}

/** On a public page: a signed-out click on a Pass buy link opens the sign-in pop-up instead of the Console. */
export function wirePassSignIn() {
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = e.target.closest?.('a[href*="/console/balance/"]');
    if (!link || signedIn()) return;
    const url = new URL(link.href, window.location.href);
    const passId = url.searchParams.get('plan');
    if (!['pass', 'pass_plus'].includes(passId) || url.searchParams.get('go') !== 'checkout') return;
    e.preventDefault();
    // Existing customers can use Google, email or a wallet in the Console sign-in dialog.
    const otherUrl = new URL(url);
    otherUrl.searchParams.set('signin', '1');
    const dialog = openPassPopup(passSignInHtml(passId, '<a class="pass-pop-more" data-pass-other>Already a customer? Sign in another way</a>'));
    dialog.querySelector('[data-pass-other]').href = `${otherUrl.pathname}${otherUrl.search}`;
    dialog.querySelector('[data-pass-github]').addEventListener('click', () => {
      import('../console/auth.js')
        .then(({ startGitHubSignIn }) => startGitHubSignIn({ search: passReturnSearch(url.search) }))
        // Billing has the same sign-in button.
        .catch(() => window.location.assign(link.href));
    });
  });
}
