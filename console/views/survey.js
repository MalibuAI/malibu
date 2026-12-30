import { getSurveyStatus, loadKey, submitSurvey } from '../api.js';
import {
  OTHER_MAX, SURVEY, isAnswered, readSubmission, togglePick,
} from '../../src/product-survey.mjs';

export const title = 'Survey';

const DRAFT_KEY = `malibu.survey.${SURVEY.id}`;
const DISMISSED_KEY = `malibu_survey_dismissed:${SURVEY.id}`;

const attempt = (fn, fallback = null) => {
  try { return fn(); } catch { return fallback; }
};
const loadDraft = () => attempt(() => JSON.parse(sessionStorage.getItem(DRAFT_KEY))) || {};

/** The Home banner, for signed-in people who have not answered or closed it. */
export function mountSurveyBanner(slot, { navigate }) {
  let disposed = false;
  if (!slot || !loadKey() || attempt(() => localStorage.getItem(DISMISSED_KEY)) === '1') return () => {};
  getSurveyStatus().then(({ answered }) => {
    if (disposed || answered) return;
    slot.innerHTML = `<div class="plans-banner" role="region" aria-label="Survey">
      <span class="plans-banner-copy">${SURVEY.title}. Four questions, under a minute.</span>
      <span class="plans-banner-actions">
        <button class="btn ghost sm" type="button" data-survey-open>Take the survey</button>
        <button class="plans-banner-dismiss" type="button" data-survey-dismiss aria-label="Dismiss the survey" title="Dismiss">&times;</button>
      </span>
    </div>`;
  }).catch(() => { /* No survey right now, so no banner. */ });
  const onClick = (e) => {
    if (e.target.closest('[data-survey-open]')) navigate('survey');
    if (e.target.closest('[data-survey-dismiss]')) {
      attempt(() => localStorage.setItem(DISMISSED_KEY, '1'));
      slot.innerHTML = '';
    }
  };
  slot.addEventListener('click', onClick);
  return () => {
    disposed = true;
    slot.removeEventListener('click', onClick);
  };
}

export function renderQuestion(q, answers, esc) {
  const value = answers[q.id];
  if (q.type === 'multi') {
    return q.options.map((o) => `<label class="survey-option"><input type="checkbox" name="${q.id}" value="${o.id}"${value?.includes(o.id) ? ' checked' : ''} /><span>${esc(o.label)}</span></label>`).join('')
      + `<input class="survey-other" type="text" name="${q.id}_other" maxlength="${OTHER_MAX}" placeholder="Tell us in your own words" aria-label="Something else, in your own words" value="${esc(answers[`${q.id}_other`] || '')}"${value?.includes('other') ? '' : ' hidden'} />`;
  }
  return `<textarea name="${q.id}" rows="5" maxlength="${q.max}" aria-labelledby="survey-title">${esc(value || '')}</textarea>`;
}

export function mount(root, { navigate, esc, openSignIn }) {
  const { questions } = SURVEY;
  let answers = loadDraft();
  let step = 0;
  let email = '';
  let busy = false;
  let disposed = false;

  const panel = (html) => {
    root.innerHTML = `<div class="panel survey">${html}</div>`;
  };
  const message = (heading, text, action = '') => {
    panel(`<h2 id="survey-title" tabindex="-1">${heading}</h2><p class="sub">${text}</p><div class="row">${action}</div>`);
  };
  const homeButton = '<button class="btn" type="button" data-home>Back to Home</button>';
  const signIn = () => message('Sign in to answer', 'We take one set of answers per account.', '<button class="btn" type="button" data-signin>Sign in</button>');

  function change(next) {
    answers = next;
    attempt(() => sessionStorage.setItem(DRAFT_KEY, JSON.stringify(answers)));
    const nextButton = root.querySelector('[data-next]');
    if (nextButton) nextButton.disabled = busy || !isAnswered(questions[step], answers);
  }

  function renderStep(error = '') {
    const q = questions[step];
    const last = step === questions.length - 1;
    panel(`<form data-form novalidate>
      <p class="survey-progress">Question ${step + 1} of ${questions.length}</p>
      <progress max="${questions.length}" value="${step + 1}" aria-hidden="true"></progress>
      <h2 id="survey-title" tabindex="-1">${esc(q.label)}</h2>
      ${q.hint ? `<p class="hint">${esc(q.hint)}</p>` : ''}
      <div class="survey-body" role="group" aria-labelledby="survey-title">${renderQuestion(q, answers, esc)}</div>
      ${last ? `<label class="survey-email">Email me if something I asked for launches (optional)
        <input type="email" name="email" autocomplete="email" maxlength="254" placeholder="you@example.com" value="${esc(email)}" /></label>
        <p class="hint">Your answers are saved with your account and read by the Malibu team.</p>` : ''}
      <p class="err" role="alert" data-error>${esc(error)}</p>
      <div class="survey-nav">
        ${step ? '<button class="btn ghost" type="button" data-back>Back</button>' : ''}
        <button class="btn" type="submit" data-next${isAnswered(q, answers) ? '' : ' disabled'}>${last ? 'Send answers' : 'Next'}</button>
      </div></form>`);
    root.querySelector('#survey-title').focus({ preventScroll: true });
    root.querySelector('.survey').scrollIntoView?.({ block: 'nearest' });
  }

  async function send(form) {
    const checked = readSubmission(answers);
    if (!checked.ok) {
      step = questions.findIndex((q) => q.id === checked.question);
      renderStep('Please answer this question.');
      return;
    }
    const button = form.querySelector('[data-next]');
    const errorEl = form.querySelector('[data-error]');
    busy = true;
    button.disabled = true;
    button.textContent = 'Sending…';
    errorEl.textContent = '';
    try {
      await submitSurvey({ survey: SURVEY.id, answers: checked.answers, email: email.trim() });
      attempt(() => sessionStorage.removeItem(DRAFT_KEY));
      if (!disposed) message('Thank you', 'Your answers are saved. They help us choose what to build next.', homeButton);
    } catch (err) {
      if (disposed) return;
      if (err.code === 'already_answered') message('You have already answered', 'We have your answers. Thank you.', homeButton);
      else {
        errorEl.textContent = err.message;
        button.disabled = false;
        button.textContent = 'Send answers';
      }
    } finally {
      busy = false;
    }
  }

  const onInput = (e) => {
    const el = e.target;
    const q = questions[step];
    if (el.name === 'email') email = el.value;
    if (!q || el.name === 'email' || !el.closest('.survey-body')) return;
    if (el.name === `${q.id}_other`) return change({ ...answers, [el.name]: el.value });
    if (q.type === 'text') return el.name === q.id && change({ ...answers, [q.id]: el.value });
    // Removing a focused text box fires a late change for the question just left.
    if (e.type !== 'change' || el.name !== q.id) return;
    const picked = togglePick(q.options, q.max, answers[q.id], el.value);
    change({ ...answers, [q.id]: picked });
    // A full list ignores the click, and "alone" options clear the others.
    root.querySelectorAll(`input[name="${el.name}"]`).forEach((box) => { box.checked = picked.includes(box.value); });
    const typed = root.querySelector('.survey-other');
    typed.hidden = !picked.includes('other');
    if (el.value === 'other' && !typed.hidden) typed.focus();
  };
  const onSubmit = (e) => {
    e.preventDefault();
    if (busy || !isAnswered(questions[step], answers)) return;
    if (step === questions.length - 1) send(e.target);
    else {
      step += 1;
      renderStep();
    }
  };
  const onClick = (e) => {
    if (e.target.closest('[data-back]') && !busy) {
      step -= 1;
      renderStep();
    }
    if (e.target.closest('[data-start]')) renderStep();
    if (e.target.closest('[data-home]')) navigate('dashboard');
    if (e.target.closest('[data-signin]')) openSignIn();
    if (e.target.closest('[data-retry]')) start();
  };

  async function start() {
    if (!loadKey()) return signIn();
    message('Loading…', '');
    try {
      const { answered } = await getSurveyStatus();
      if (disposed) return;
      if (answered) message('You have already answered', 'We have your answers. Thank you.', homeButton);
      else message(esc(SURVEY.title), esc(SURVEY.intro), '<button class="btn" type="button" data-start>Start</button>');
    } catch (err) {
      if (disposed) return;
      if (err.code === 'sign_in_required') signIn();
      else message('The survey is not available', 'Please try again in a few minutes.', '<button class="btn ghost" type="button" data-retry>Try again</button>');
    }
  }

  root.addEventListener('input', onInput);
  root.addEventListener('change', onInput);
  root.addEventListener('submit', onSubmit);
  root.addEventListener('click', onClick);
  start();
  return () => {
    disposed = true;
    root.removeEventListener('input', onInput);
    root.removeEventListener('change', onInput);
    root.removeEventListener('submit', onSubmit);
    root.removeEventListener('click', onClick);
  };
}
