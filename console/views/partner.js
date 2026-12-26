import {
  authMode,
  getAffiliateProgramMe,
  getMyPlan,
  getPartnerProgram,
  getPlansCatalog,
  loadKey,
  submitPartnerApplication,
} from '../api.js';
import { PARTNER_TERMS_PATH, PARTNER_TERMS_VERSION, PARTNER_VOLUME } from '../../src/partner-program.mjs';
import { parseMemberTierStatus } from './balance-helpers.mjs';
import {
  FIELDS,
  PATHS,
  applicationErrorText,
  applicationFor,
  buildApplication,
  canApply,
  requestedPath,
} from './partner-helpers.mjs';
import { mountPartnerPortal } from './partner-portal.js';

export const title = 'Partner';

const CONTACT = '<a href="mailto:team@malibu.tech">team@malibu.tech</a>';

function esc(s) {
  return String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

const fmtDay = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
};

function fieldHtml(path, f, value) {
  const id = `partner-${path}-${f.name}`;
  const attrs = `id="${id}" name="${f.name}" data-described="${f.hint ? `${id}-hint` : ''}"${f.min ? ' required' : ''}${f.hint ? ` aria-describedby="${id}-hint"` : ''}`;
  return `
    <div class="field">
      <label for="${id}">${esc(f.label)}${f.min ? '' : ' (optional)'}</label>
      ${f.multiline ? `<textarea ${attrs} rows="4">${esc(value)}</textarea>` : `<input type="text" ${attrs} value="${esc(value)}" />`}
      ${f.hint ? `<p class="hint" id="${id}-hint">${esc(f.hint)}</p>` : ''}
    </div>`;
}

function formHtml(path, app, draft) {
  const previous = draft || app;
  const unlimited = path === PATHS.unlimited;
  const submitLabel = unlimited ? 'Send application' : (app ? 'Save changes' : 'Start reselling');
  return `
    <form class="partner-form" data-partner-form="${path}" novalidate>
      ${FIELDS[path].map((f) => fieldHtml(path, f, previous?.[f.name])).join('')}
      ${unlimited ? `<label class="partner-check"><input type="checkbox" name="needs_integration"${previous?.needs_integration ? ' checked' : ''} /> <span>I need help connecting Malibu to my app</span></label>` : ''}
      <label class="partner-check"><input type="checkbox" name="accept_terms" required /> <span>I accept the <a href="${PARTNER_TERMS_PATH}" target="_blank" rel="noopener">partner terms</a></span></label>
      <p class="hint err" id="partner-form-error" data-form-error role="alert"></p>
      <div class="row">
        <button class="btn" type="submit">${submitLabel}</button>
        <button class="btn ghost" type="button" data-close-form>Cancel</button>
      </div>
    </form>`;
}

function resellerPanel(app, open, discountText) {
  if (!app) {
    return `
      <h2>Resell the API</h2>
      <p class="hint">Offer AI under your own brand. You set your prices, you bill your customers, and you pay us for what you use.${open ? ' There is no approval: fill in a short form and start.' : ''}</p>
      ${open ? `<button class="btn" type="button" data-open-form="${PATHS.resell}">Start reselling</button>` : `<p class="hint">The sign-up form is not open yet. Write to ${CONTACT}.</p>`}`;
  }
  return `
    <div class="billing-col-head"><h2>Resell the API</h2><span class="badge pro">Active</span></div>
    <p class="hint">Registered as <strong>${esc(app.company)}</strong>. Three steps to your first customer:</p>
    <ol class="partner-steps">
      <li><span>Create an API key and keep it on your server.</span> <button class="btn ghost sm" type="button" data-go="keys">API keys</button></li>
      <li><span>Add balance. All your usage is paid from it.</span> <button class="btn ghost sm" type="button" data-go="balance">Pricing &amp; Billing</button></li>
      <li><span>Make your first call.</span> <button class="btn ghost sm" type="button" data-go="agent-docs">See examples</button></li>
    </ol>
    <h3>Your discount</h3>
    <p class="hint" data-discount>${esc(discountText)}</p>
    <p class="hint">Use $${PARTNER_VOLUME.minMonthlyUsd} or more of paid API in a calendar month, and ${esc(PARTNER_VOLUME.model)} costs you ${PARTNER_VOLUME.discountPct}% less than the list price for that month. We check after the month ends and add the difference to your account as credit, which cannot be withdrawn.</p>
    ${open ? `<button class="btn ghost sm" type="button" data-open-form="${PATHS.resell}">Change my details</button>` : ''}`;
}

function unlimitedPanel(app, open) {
  if (app?.status === 'in_review') {
    return `
      <div class="billing-col-head"><h2>Unlimited partner</h2><span class="badge">In review</span></div>
      <p class="hint">We got your application on ${esc(fmtDay(app.created_at_utc))}. We will write to <strong>${esc(app.contact)}</strong> to talk about it and agree the terms.</p>
      <p class="hint"><strong>Please wait before you send customers.</strong> Someone who pays for Unlimited before we approve you does not count as your customer.</p>`;
  }
  if (app?.status === 'approved') {
    return `
      <div class="billing-col-head"><h2>Unlimited partner</h2><span class="badge pro">Approved</span></div>
      <p class="hint">Your partner stats are not available right now. Reload this page, or write to ${CONTACT}.</p>`;
  }
  const rejected = app?.status === 'rejected';
  return `
    <h2>Unlimited partner</h2>
    ${rejected ? `<p class="hint">We could not accept your application from ${esc(fmtDay(app.created_at_utc))}. You can apply again if something has changed, and you can still resell the API or share your referral link.</p>` : ''}
    <p class="hint">Bring customers to Malibu Unlimited and earn a share of what they pay us by card. We review each application and agree the terms with you.</p>
    ${open
      ? `<button class="btn" type="button" data-open-form="${PATHS.unlimited}">${rejected ? 'Apply again' : 'Apply'}</button>`
      : `<p class="hint">Applications are not open yet. Write to ${CONTACT}.</p>`}`;
}

export function mount(root, { toast, navigate, openSignIn }) {
  if (authMode() !== 'key') {
    root.innerHTML = `
      <div class="panel" style="margin-top:0;">
        <h2>Malibu partners</h2>
        <p class="hint">Resell the API under your own brand, or earn a share of the Unlimited subscriptions you bring. Sign in or create a free account to continue.</p>
        <div class="row">
          <button class="btn" type="button" data-sign-in>Sign in</button>
          ${PARTNER_TERMS_VERSION ? '<a class="btn ghost" href="/partners/">How it works</a>' : ''}
        </div>
      </div>`;
    root.querySelector('[data-sign-in]').addEventListener('click', () => openSignIn?.());
    return () => {};
  }

  const accountKey = loadKey();
  let closed = false;
  let closePortal = null;
  let program = null;
  let programError = '';
  let discountText = '';
  let sending = false;
  // What was typed in a form the person left for the other one.
  const drafts = {};
  let formPath = requestedPath(location.search);
  // Opening the form is a one-time request: drop it, so a later visit shows the status.
  if (formPath) {
    const url = new URL(location.href);
    url.searchParams.delete('apply');
    history.replaceState({}, '', url);
  }

  async function loadDiscount() {
    const [plan, catalog] = await Promise.all([getMyPlan(), getPlansCatalog()]);
    const status = parseMemberTierStatus(plan, catalog);
    if (!status.enabled) return '';
    if (status.tierObj) return `Now: ${status.discountLabel} off ${status.models.length} models (${status.tierLabel}).`;
    return `Now: list prices. Deposits in the last ${status.windowDays} days unlock ${status.tiers[0].discountLabel} to ${status.tiers.at(-1).discountLabel} off ${status.models.length} models.`;
  }

  function panelHtml(path, open) {
    const app = applicationFor(program, path);
    const editable = path === PATHS.resell || !app || app.status === 'rejected';
    const heading = path === PATHS.resell ? 'Resell the API' : 'Unlimited partner';
    if (programError) {
      return `<h2>${heading}</h2><p class="hint err">${esc(programError)}</p><button class="btn ghost" type="button" data-reload>Try again</button>`;
    }
    if (formPath === path && open && editable) return `<h2>${heading}</h2>${formHtml(path, app, drafts[path])}`;
    return path === PATHS.resell ? resellerPanel(app, open, discountText) : unlimitedPanel(app, open);
  }

  function paint(path) {
    const el = root.querySelector(`[data-partner-path="${path}"]`);
    if (el) el.innerHTML = panelHtml(path, canApply(program, PARTNER_TERMS_VERSION));
  }

  function showError(message) {
    root.innerHTML = `
      <div class="panel" style="margin-top:0;">
        <h2>Malibu partners</h2>
        <p class="hint err">${esc(message)}</p>
        <button class="btn ghost" type="button" data-reload>Try again</button>
      </div>`;
  }

  async function load() {
    closePortal?.();
    closePortal = null;
    root.innerHTML = '<div class="panel" style="margin-top:0;"><div class="empty">Loading…</div></div>';
    let me;
    try {
      me = await getAffiliateProgramMe();
    } catch (err) {
      if (closed) return;
      showError(err?.code === 'program_restricted_key'
        ? 'This API key has limits, so it cannot open the partner page. Sign in with a key that has no limits.'
        : err?.message || 'Could not load the partner page.');
      return;
    }
    if (closed) return;
    // Partner stats do not depend on applications: a failure here stays in its panel.
    programError = '';
    try {
      program = await getPartnerProgram();
    } catch (err) {
      program = null;
      programError = err?.message || 'Could not load your application status.';
    }
    if (closed) return;
    const reseller = `<div class="panel" data-partner-path="${PATHS.resell}"></div>`;
    const unlimited = me ? '<div data-partner-portal></div>' : `<div class="panel" data-partner-path="${PATHS.unlimited}"></div>`;
    // A requested form comes first, so stats loading above cannot push it away.
    root.innerHTML = formPath === PATHS.resell ? reseller + unlimited : unlimited + reseller;
    paint(PATHS.unlimited);
    paint(PATHS.resell);
    if (me) closePortal = mountPartnerPortal(root.querySelector('[data-partner-portal]'), me, { toast });
    root.querySelector('[data-partner-form] input')?.focus();

    if (applicationFor(program, PATHS.resell)) {
      void loadDiscount().then((text) => {
        discountText = text;
        const el = closed ? null : root.querySelector('[data-discount]');
        if (el) el.textContent = text;
      }).catch(() => {});
    }
  }

  function readForm(form) {
    const values = {};
    for (const input of form.elements) {
      if (input.name) values[input.name] = input.type === 'checkbox' ? input.checked : input.value;
    }
    return values;
  }

  function markInvalid(form, field) {
    for (const input of form.elements) {
      if (!input.name) continue;
      const described = [input.dataset.described, input.name === field ? 'partner-form-error' : ''].filter(Boolean).join(' ');
      if (described) input.setAttribute('aria-describedby', described);
      else input.removeAttribute('aria-describedby');
      if (input.name === field) input.setAttribute('aria-invalid', 'true');
      else input.removeAttribute('aria-invalid');
    }
  }

  // While an application is on its way nothing else can be pressed, so it is
  // sent once and its answer is always seen.
  function setSending(on) {
    sending = on;
    for (const button of root.querySelectorAll('[data-partner-path] button')) button.disabled = on;
  }

  async function submit(form) {
    if (sending) return;
    // Another tab may have signed in to another account: never apply for that one.
    if (loadKey() !== accountKey) {
      form.querySelector('[data-form-error]').textContent = 'Your sign-in changed in another tab. Copy your text, then reload this page.';
      return;
    }
    const path = form.dataset.partnerForm;
    const errorEl = form.querySelector('[data-form-error]');
    const built = buildApplication(path, readForm(form), PARTNER_TERMS_VERSION);
    errorEl.textContent = built.error || '';
    markInvalid(form, built.field);
    if (built.error) {
      form.elements[built.field].focus();
      return;
    }
    setSending(true);
    try {
      await submitPartnerApplication(built.payload);
    } catch (err) {
      if (closed) {
        toast?.('We could not confirm your partner application. Open the Partner page to see its status.');
        return;
      }
      setSending(false);
      errorEl.textContent = applicationErrorText(err, path);
      form.querySelector('[type="submit"]').focus();
      return;
    }
    if (closed) return;
    toast?.(path === PATHS.unlimited ? 'Application sent.' : 'Saved. You can start reselling.');
    sending = false;
    formPath = '';
    delete drafts[path];
    await load();
    const heading = closed ? null : root.querySelector(`[data-partner-path="${path}"] h2`);
    if (heading) {
      heading.tabIndex = -1;
      heading.focus();
    }
  }

  const onClick = (e) => {
    const openBtn = e.target.closest('[data-open-form]');
    const goBtn = e.target.closest('[data-go]');
    if (openBtn) {
      const other = root.querySelector('[data-partner-form]');
      if (other) drafts[other.dataset.partnerForm] = readForm(other);
      formPath = openBtn.dataset.openForm;
      if (other) paint(other.dataset.partnerForm);
      paint(formPath);
      root.querySelector('[data-partner-form] input')?.focus();
    } else if (e.target.closest('[data-close-form]')) {
      const path = formPath;
      formPath = '';
      delete drafts[path];
      paint(path);
      root.querySelector(`[data-open-form="${path}"]`)?.focus();
    } else if (goBtn) {
      navigate?.(goBtn.dataset.go);
    } else if (e.target.closest('[data-reload]')) {
      void load();
    }
  };
  const onSubmit = (e) => {
    const form = e.target.closest('[data-partner-form]');
    if (!form) return;
    e.preventDefault();
    void submit(form);
  };
  root.addEventListener('click', onClick);
  root.addEventListener('submit', onSubmit);
  void load();

  return () => {
    closed = true;
    closePortal?.();
    root.removeEventListener('click', onClick);
    root.removeEventListener('submit', onSubmit);
  };
}
