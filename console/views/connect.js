// Connect an app: approve or deny a device sign-in code (RFC 8628,
// SPEC-006 §6.6a). The app shows a code and a link to this page; the buyer
// checks the request and approves it, and the app receives its own API key.
import {
  authMode,
  lookupDeviceAuthorization,
  decideDeviceAuthorization,
  getMyPlan,
  syncStoredReferralIfNeeded,
} from '../api.js';
import { savePendingPlan } from '../auth.js';
import { captureFirstTouchReferral } from '../../src/referral-attribution.mjs';
import {
  normalizeUserCode, formatCodeInput, codeFromSearch, intentFromSearch,
  buildPostConnectCta, formatCountdown, formatRequestedAgo, deviceErrorView,
} from './connect-helpers.mjs';

export const title = 'Connect an app';

function clearCodeParam() {
  const params = new URLSearchParams(location.search);
  if (!params.has('code')) return;
  params.delete('code');
  history.replaceState({}, '', `${location.pathname}?${params.toString()}`);
}

export function mount(root, { navigate, esc, openSignIn, openAccount }) {
  captureFirstTouchReferral();
  if (authMode() === 'key') {
    syncStoredReferralIfNeeded('connect').catch(() => {});
  }
  const intent = intentFromSearch(location.search);
  let timer = null;
  let returnTimer = null;
  let busy = false;
  let alive = true;
  const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent || '');
  let state = { step: 'enter', code: codeFromSearch(location.search) };

  root.innerHTML = '<div class="connect-view" data-connect></div>';
  const el = root.querySelector('[data-connect]');

  function stopTimer() {
    if (timer) clearInterval(timer);
    timer = null;
    if (returnTimer) clearTimeout(returnTimer);
    returnTimer = null;
  }

  function errorBlock(err) {
    if (!err) return '';
    const v = deviceErrorView(err);
    let action = '';
    if (v.kind === 'keys') action = '<button class="btn ghost" type="button" data-go="keys">Open API keys</button>';
    if (v.kind === 'signin') action = '<button class="btn" type="button" data-signin>Sign in</button>';
    return `
      <div class="connect-error" role="alert">
        <strong>${esc(v.title)}</strong>
        <p>${esc(v.body)}</p>
        ${action ? `<div class="row">${action}</div>` : ''}
      </div>`;
  }

  function renderEnter() {
    const signedIn = authMode() === 'key';
    el.innerHTML = `
      <section class="panel connect-panel">
        <h2>Connect an app to your Malibu account</h2>
        <p class="connect-lede">Enter the code your app or agent shows. You will see what is asking before anything is approved.</p>
        <form class="connect-code-form" data-code-form novalidate>
          <label class="connect-code-label" for="connect-code">Code</label>
          <input id="connect-code" class="connect-code-input" data-code name="code" type="text"
            inputmode="text" autocomplete="one-time-code" autocapitalize="characters" spellcheck="false"
            maxlength="9" placeholder="XXXX-XXXX" value="${esc(state.code || '')}" aria-describedby="connect-code-help" />
          <p id="connect-code-help" class="connect-help" data-help>${signedIn ? 'Eight letters, shown in your terminal or app.' : 'Sign in first. The code stays filled in.'}</p>
          <div class="row">
            ${signedIn
              ? '<button class="btn" type="submit" data-continue>Continue</button>'
              : '<button class="btn" type="button" data-signin>Sign in to continue</button>'}
          </div>
        </form>
        ${errorBlock(state.error)}
      </section>`;
    const input = el.querySelector('[data-code]');
    if (signedIn && !state.code) input?.focus();
  }

  function renderReview() {
    const d = state.request;
    const network = d.requested_from_network || 'Unknown network';
    el.innerHTML = `
      <section class="panel connect-panel">
        <h2>Is this you?</h2>
        <p class="connect-code-show" aria-label="Code">${esc(d.user_code)}</p>
        <dl class="connect-facts">
          <div><dt>App</dt><dd>${esc(d.client_name || 'Unnamed app')}</dd></div>
          <div><dt>Asked</dt><dd>${esc(formatRequestedAgo(d.requested_at))}</dd></div>
          <div><dt>From network</dt><dd><code>${esc(network)}</code></dd></div>
          <div><dt>Code expires in</dt><dd data-countdown>${esc(formatCountdown(state.secondsLeft))}</dd></div>
        </dl>
        <div class="connect-warning">
          <p><strong>Approve only if you started this sign-in yourself, just now, and the code matches the one on your screen.</strong></p>
          <p>Approving gives this app its own API key, which can spend your balance. The app named itself, so check the code, not the name. Malibu never asks you to approve a code by email or chat.</p>
        </div>
        ${errorBlock(state.error)}
        <div class="row">
          <button class="btn" type="button" data-decide="approve">Approve</button>
          <button class="btn danger" type="button" data-decide="deny">Deny</button>
          <button class="linkish connect-other" type="button" data-other>Use a different code</button>
        </div>
      </section>`;
  }

  function renderActionButton(action, className) {
    if (!action) return '';
    if (action.href) {
      return `<a class="${className}" href="${esc(action.href)}">${esc(action.label)}</a>`;
    }
    if (action.plan) {
      return `<button class="${className}" type="button" data-cta-plan="${esc(action.plan)}" data-go="${esc(action.view || 'balance')}">${esc(action.label)}</button>`;
    }
    return `<button class="${className}" type="button" data-go="${esc(action.view || 'balance')}">${esc(action.label)}</button>`;
  }

  function renderCtaBox(cta) {
    if (!cta || cta.ready) return '';
    return `
      <div class="connect-cta-box" style="margin-top:14px;">
        <p class="hint" style="margin:0;">${esc(cta.body)}</p>
        <div class="row" style="margin-top:12px;">
          ${renderActionButton(cta.primaryAction, 'btn')}
          ${renderActionButton(cta.secondaryAction, 'btn ghost')}
        </div>
      </div>`;
  }

  function renderDone() {
    const name = esc(state.request?.client_name || 'The app');
    if (state.decision === 'approve') {
      const returnIos = state.request?.client_name === 'malibu-iphone' && isIOS
        ? '<a class="btn" href="malibu-signin://done">Return to Malibu app</a>'
        : '';
      el.innerHTML = `
        <section class="panel connect-panel">
          <h2>Connected</h2>
          <p class="connect-lede">${name} will finish signing in within a few seconds. You can close this tab.</p>
          <p class="connect-lede">Its key is listed in API keys under the name “${name}”. Revoke it there to disconnect the app.</p>
          <div data-connect-cta>${renderCtaBox(state.cta)}</div>
          <div class="row" style="margin-top:14px;">
            ${returnIos}
            <button class="btn ghost" type="button" data-go="keys">Open API keys</button>
          </div>
        </section>`;
    } else {
      el.innerHTML = `
        <section class="panel connect-panel">
          <h2>Denied</h2>
          <p class="connect-lede">${name} was not given access. If you did not start this sign-in, nothing else is needed.</p>
          <div class="row">
            <button class="btn ghost" type="button" data-other>Enter another code</button>
          </div>
        </section>`;
    }
  }

  function render() {
    stopTimer();
    if (state.step === 'review') {
      renderReview();
      timer = setInterval(() => {
        state.secondsLeft -= 1;
        const cd = el.querySelector('[data-countdown]');
        if (state.secondsLeft <= 0) {
          state = { step: 'enter', code: '', error: { code: 'device_code_not_found' } };
          render();
          return;
        }
        if (cd) cd.textContent = formatCountdown(state.secondsLeft);
      }, 1000);
    } else if (state.step === 'done') {
      renderDone();
    } else {
      renderEnter();
    }
  }

  async function lookup() {
    const input = el.querySelector('[data-code]');
    const code = normalizeUserCode(input?.value);
    if (!code) {
      // Caught here, so a typo never counts against the account's
      // wrong-code allowance at the gateway.
      const help = el.querySelector('[data-help]');
      if (help) {
        help.textContent = 'Codes are eight letters, like BCDF-GHJK.';
        help.classList.add('err');
      }
      input?.focus();
      return;
    }
    busy = true;
    const btn = el.querySelector('[data-continue]');
    if (btn) { btn.disabled = true; btn.textContent = 'Checking…'; }
    try {
      const request = await lookupDeviceAuthorization(code);
      state = { step: 'review', code, request, secondsLeft: Number(request.expires_in) || 0 };
    } catch (err) {
      state = { step: 'enter', code, error: err };
    } finally {
      busy = false;
      // The link's code has been used either way; keep it out of the address
      // bar so it does not follow the buyer to other views.
      clearCodeParam();
    }
    if (alive) render();
  }

  async function decide(decision) {
    // The decision is in flight: the gateway answers for an expired code.
    stopTimer();
    busy = true;
    el.querySelectorAll('[data-decide]').forEach((b) => { b.disabled = true; });
    const pressed = el.querySelector(`[data-decide="${decision}"]`);
    if (pressed) pressed.textContent = decision === 'approve' ? 'Approving…' : 'Denying…';
    try {
      await decideDeviceAuthorization(state.request.user_code, decision);
      state = { step: 'done', decision, request: state.request, cta: null };
      if (decision === 'approve' && state.request?.client_name === 'malibu-iphone' && isIOS && alive) {
        returnTimer = setTimeout(() => {
          returnTimer = null;
          if (alive) location.href = 'malibu-signin://done';
        }, 250);
      }
      if (decision === 'approve' && alive) {
        const reqRef = state.request;
        getMyPlan()
          .catch(() => null)
          .then((planSummary) => {
            if (!alive || state.step !== 'done' || state.decision !== 'approve' || state.request !== reqRef) return;
            const cta = buildPostConnectCta({
              clientName: reqRef?.client_name,
              intent,
              planSummary,
            });
            state = { ...state, cta };
            const ctaSlot = el.querySelector('[data-connect-cta]');
            if (ctaSlot) ctaSlot.innerHTML = renderCtaBox(cta);
          });
      }
    } catch (err) {
      if (err?.code === 'device_code_not_found') {
        state = { step: 'enter', code: '', error: err };
      } else {
        state = { ...state, error: err };
      }
    } finally {
      busy = false;
    }
    if (alive) render();
  }

  const onClick = (e) => {
    if (e.target.closest('[data-signin]')) {
      e.preventDefault();
      (openSignIn || openAccount)?.();
      return;
    }
    const go = e.target.closest('[data-go]');
    if (go) {
      e.preventDefault();
      stopTimer();
      if (go.dataset.ctaPlan) savePendingPlan(go.dataset.ctaPlan);
      navigate(go.dataset.go);
      return;
    }
    if (busy) return;
    const dec = e.target.closest('[data-decide]');
    if (dec) {
      decide(dec.dataset.decide);
      return;
    }
    if (e.target.closest('[data-other]')) {
      state = { step: 'enter', code: '' };
      render();
    }
  };
  const onSubmit = (e) => {
    if (!e.target.closest('[data-code-form]')) return;
    e.preventDefault();
    if (!busy && authMode() === 'key') lookup();
  };
  const onInput = (e) => {
    const input = e.target.closest('[data-code]');
    if (!input) return;
    const tidy = formatCodeInput(input.value);
    if (tidy !== input.value) input.value = tidy;
    state.code = tidy;
    const help = el.querySelector('[data-help]');
    if (help?.classList.contains('err')) {
      help.classList.remove('err');
      help.textContent = 'Eight letters, shown in your terminal or app.';
    }
  };

  root.addEventListener('click', onClick);
  root.addEventListener('submit', onSubmit);
  root.addEventListener('input', onInput);
  render();
  return () => {
    alive = false;
    stopTimer();
    root.removeEventListener('click', onClick);
    root.removeEventListener('submit', onSubmit);
    root.removeEventListener('input', onInput);
  };
}
