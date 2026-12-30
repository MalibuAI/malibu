// Unlimited Plan busy behavior in Console (Plans & Billing).
//
// What a covered request does when every Unlimited slot is busy:
//   wait          queue briefly for a free slot (default)
//   fail_fast     answer HTTP 429 at once
//   payg_overflow run it as an ordinary PAYG request on the credit balance
// plus slow_lane_overflow (payg_overflow only): also overflow when the slow
// lane paces a request. Backed by GET/PUT /v1/plans/unlimited/busy-behavior.
// An explicit X-Wait-For-Slot request header always overrides the setting.
//
// The panel never breaks the balance page: an API that does not know the route
// yet (404/405) hides it, any other load error shows a quiet "unavailable" line
// with Retry. Choices are saved with an explicit button; overflow needs an
// inline confirm because it bills the credit balance.

export const BUSY_BEHAVIORS = Object.freeze(['wait', 'fail_fast', 'payg_overflow']);
export const DEFAULT_BUSY_SETTING = Object.freeze({ busyBehavior: 'wait', slowLaneOverflow: false });

const OPTIONS = Object.freeze([
  {
    value: 'wait',
    title: 'Wait for a slot',
    badge: 'No extra cost',
    badgeClass: 'badge pro',
    desc: 'Queue briefly for a free stream, then return HTTP 429.',
  },
  {
    value: 'fail_fast',
    title: 'Return 429 immediately',
    badge: 'No extra cost',
    badgeClass: 'badge pro',
    desc: 'Return HTTP 429 right away so your agent can retry or switch.',
  },
  {
    value: 'payg_overflow',
    title: 'Overflow to PAYG credits',
    badge: 'Uses PAYG credits',
    badgeClass: 'badge',
    desc: 'Run at standard PAYG rates from your credit balance.',
  },
]);

/** Normalizes a GET/PUT body into { busyBehavior, slowLaneOverflow }. */
export function parseBusyBehavior(raw) {
  const value = String(raw?.busy_behavior || '').trim().toLowerCase();
  const busyBehavior = BUSY_BEHAVIORS.includes(value) ? value : 'wait';
  return {
    busyBehavior,
    slowLaneOverflow: busyBehavior === 'payg_overflow' && raw?.slow_lane_overflow === true,
  };
}

/** PUT body for a setting. slow_lane_overflow is only sent with payg_overflow. */
export function busyBehaviorRequestBody(setting) {
  const s = parseBusyBehavior({ busy_behavior: setting?.busyBehavior, slow_lane_overflow: setting?.slowLaneOverflow });
  return s.busyBehavior === 'payg_overflow'
    ? { busy_behavior: s.busyBehavior, slow_lane_overflow: s.slowLaneOverflow }
    : { busy_behavior: s.busyBehavior };
}

export function sameBusySetting(a, b) {
  return Boolean(a && b) && a.busyBehavior === b.busyBehavior && Boolean(a.slowLaneOverflow) === Boolean(b.slowLaneOverflow);
}

/** True when saving `draft` over `saved` starts billing that was not on before. */
export function busyChangeNeedsConfirm(saved, draft) {
  if (!draft || draft.busyBehavior !== 'payg_overflow') return false;
  if (!saved || saved.busyBehavior !== 'payg_overflow') return true;
  return Boolean(draft.slowLaneOverflow) && !saved.slowLaneOverflow;
}

function errorCode(err) {
  return String(err?.body?.error?.code || err?.code || '').trim().toLowerCase();
}

/** A route the API does not serve yet (an older API answers 405). */
export function isBusyBehaviorUnsupported(err) {
  const status = Number(err?.status);
  return status === 404 || status === 405 || status === 501;
}

export function formatBusyBehaviorError(err) {
  const code = errorCode(err);
  const status = Number(err?.status);
  if (code === 'key_budget_locked' || status === 403) {
    return 'This API key has safety controls, so it cannot change this setting. Sign in with Google, GitHub or a wallet to manage it.';
  }
  if (status === 429) return 'Too many changes in a short time. Wait a minute and try again.';
  if (status === 401) return 'Sign in again to change this setting.';
  if (status === 400 || status === 422) return 'That setting was not accepted. Reload the page and try again.';
  return 'Could not save the busy behavior. Try again in a moment.';
}

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/**
 * Panel markup. state: { status: 'ready' | 'error', saved, draft, saving,
 * message, messageKind: '' | 'ok' | 'err', slowLane }. While the account is in
 * the slow lane without slow-lane overflow, a tip offers to select it; the
 * inline confirm still has to be accepted before anything bills.
 */
export function renderBusyBehaviorHtml(state) {
  if (!state || state.status === 'hidden' || state.status === 'loading') return '';
  const streamCount = Number(state.streams);
  const heading = Number.isFinite(streamCount) && streamCount > 0
    ? `When all ${Math.floor(streamCount)} streams are busy`
    : 'When all streams are busy';
  const head = `
    <div class="unl-busy-head">
      <strong id="unl-busy-title">${esc(heading)}</strong>
    </div>`;
  if (state.status === 'error') {
    return `${head}
    <p class="hint unl-busy-unavailable" role="status">Busy behavior settings are unavailable right now. <button type="button" class="unl-link-btn" data-busy-retry>Retry</button></p>`;
  }
  const saved = state.saved || DEFAULT_BUSY_SETTING;
  const draft = state.draft || saved;
  const saving = Boolean(state.saving);
  const dirty = !sameBusySetting(saved, draft);
  const confirm = dirty && busyChangeNeedsConfirm(saved, draft);
  const disabled = saving ? ' disabled' : '';
  const isOverflow = draft.busyBehavior === 'payg_overflow';

  const offer = !(draft.busyBehavior === 'payg_overflow' && draft.slowLaneOverflow);
  const tip = state.slowLane && !saved.slowLaneOverflow ? `
    <p class="unl-busy-tip" data-busy-tip><strong>Unlimited (paced speed).</strong> Skip slow-lane waits by running paced requests on PAYG credits at standard rates.${offer ? ` <button type="button" class="unl-link-btn" data-busy-use-credits${disabled}>Use credits in the slow lane</button>` : ''}</p>` : '';

  const options = OPTIONS.map((o) => {
    const checked = draft.busyBehavior === o.value;
    const desc = o.value === 'payg_overflow' && state.balanceText
      ? `Run at standard PAYG rates from your credit balance (${state.balanceText} available).`
      : o.desc;
    return `
      <label class="unl-busy-opt${checked ? ' is-selected' : ''}">
        <input type="radio" name="unl-busy-behavior" value="${o.value}" data-busy-choice${checked ? ' checked' : ''}${disabled} aria-describedby="unl-busy-desc-${o.value}" />
        <span class="unl-busy-opt-body">
          <span class="unl-busy-opt-title">${esc(o.title)}${saved.busyBehavior === o.value ? '<span class="unl-busy-current">Current</span>' : ''}<span class="${o.badgeClass}">${esc(o.badge)}</span></span>
          <span class="unl-busy-opt-desc" id="unl-busy-desc-${o.value}">${esc(desc)}</span>
        </span>
      </label>`;
  }).join('');

  const slowLane = isOverflow ? `
    <label class="unl-busy-sub">
      <input type="checkbox" data-busy-slow-lane${draft.slowLaneOverflow ? ' checked' : ''}${disabled} aria-describedby="unl-busy-slow-desc" />
      <span>
        <span class="unl-busy-opt-title">Also overflow when slow-lane paced</span>
        <span class="unl-busy-opt-desc" id="unl-busy-slow-desc">After your rolling 24h full-speed allowance is used, paced requests run on PAYG credits instead of waiting. Off by default.</span>
      </span>
    </label>` : '';

  let actions = '';
  if (confirm) {
    const what = draft.busyBehavior === 'payg_overflow' && saved.busyBehavior === 'payg_overflow'
      ? 'Paced requests will also bill your existing credit balance at standard PAYG rates.'
      : `Overflow bills your existing credit balance at standard PAYG rates whenever all slots are busy${draft.slowLaneOverflow ? ' or the slow lane paces a request' : ''}.`;
    actions = `
    <div class="unl-busy-confirm" role="group" aria-labelledby="unl-busy-confirm-copy">
      <p id="unl-busy-confirm-copy"><strong>${esc(what)}</strong> If the balance or this key's budget is too low, the request gets HTTP 429 right away instead of waiting.</p>
      <div class="unl-busy-actions">
        <button type="button" class="btn sm" data-busy-save${disabled}>${saving ? 'Saving…' : 'Turn on overflow'}</button>
        <button type="button" class="btn ghost sm" data-busy-cancel${disabled}>Cancel</button>
      </div>
    </div>`;
  } else if (dirty) {
    actions = `
    <div class="unl-busy-actions">
      <button type="button" class="btn sm" data-busy-save${disabled}>${saving ? 'Saving…' : 'Save'}</button>
      <button type="button" class="btn ghost sm" data-busy-cancel${disabled}>Cancel</button>
    </div>`;
  }

  const overflowNote = saved.busyBehavior === 'payg_overflow'
    ? ' Overflow responses carry <code>X-Malibu-Billing-Mode: payg_overflow</code> and show as PAYG overflow in Activity.'
    : '';
  const msgClass = state.messageKind === 'err' ? ' err' : (state.messageKind === 'ok' ? ' ok' : '');
  return `${head}${tip}
    <div class="unl-busy-options" role="radiogroup" aria-labelledby="unl-busy-title"${saving ? ' aria-busy="true"' : ''}>${options}
    </div>${slowLane}${actions}
    <p class="hint unl-busy-note">An explicit <code>X-Wait-For-Slot</code> request header overrides this setting.${overflowNote}</p>
    <p class="hint unl-busy-status${msgClass}" data-busy-status role="status" aria-live="polite">${esc(state.message || '')}</p>`;
}

/**
 * Wires the panel into `mount`. api: { load(): Promise<body>, save(body):
 * Promise<body>, onShown?() }; onShown runs once, when the settings first show.
 * Call update({ active, key, slowLane }) after each plan answer and destroy()
 * when the view closes.
 */
export function createBusyBehaviorPanel(mount, api) {
  const state = {
    status: 'hidden',
    saved: { ...DEFAULT_BUSY_SETTING },
    draft: { ...DEFAULT_BUSY_SETTING },
    saving: false,
    message: '',
    messageKind: '',
    slowLane: false,
    streams: 0,
    balanceText: '',
  };
  let active = false;
  let shown = false;
  let loadedKey = null;
  let gen = 0;
  let destroyed = false;

  function focusId(node) {
    if (!node || !mount.contains(node)) return '';
    if (node.matches?.('[data-busy-choice]')) return `[data-busy-choice][value="${node.value}"]`;
    for (const attr of ['data-busy-use-credits', 'data-busy-slow-lane', 'data-busy-save', 'data-busy-cancel', 'data-busy-retry']) {
      if (node.hasAttribute?.(attr)) return `[${attr}]`;
    }
    return '';
  }

  function render(focusSelector = '') {
    if (destroyed) return;
    const visible = active && (state.status === 'ready' || state.status === 'error');
    const doc = mount.ownerDocument;
    const keep = focusSelector || focusId(doc?.activeElement);
    mount.hidden = !visible;
    mount.innerHTML = visible ? renderBusyBehaviorHtml(state) : '';
    api.onVisibilityChange?.(visible);
    if (visible && keep) {
      const target = mount.querySelector(keep)
        || (keep.startsWith('[data-busy-choice]') ? null : mount.querySelector('[data-busy-choice]:checked'));
      target?.focus?.({ preventScroll: true });
    }
    if (visible && !shown) {
      shown = true;
      api.onShown?.();
    }
  }

  function say(message, kind = '') {
    state.message = message;
    state.messageKind = kind;
  }

  async function load() {
    const myGen = ++gen;
    state.status = state.status === 'ready' ? 'ready' : 'loading';
    render();
    try {
      const body = await api.load();
      if (destroyed || myGen !== gen) return;
      state.saved = parseBusyBehavior(body);
      state.draft = { ...state.saved };
      state.status = 'ready';
      say('');
      api.onChange?.(state.saved);
    } catch (err) {
      if (destroyed || myGen !== gen) return;
      // Not deployed yet: hide. Anything else: a quiet line with Retry.
      state.status = isBusyBehaviorUnsupported(err) ? 'hidden' : 'error';
    }
    render();
  }

  async function save() {
    if (state.saving || sameBusySetting(state.saved, state.draft)) return;
    const myGen = gen;
    const wanted = { ...state.draft };
    state.saving = true;
    say('Saving…');
    render();
    try {
      const body = await api.save(busyBehaviorRequestBody(wanted));
      if (destroyed || myGen !== gen) return;
      state.saved = body && typeof body === 'object' && body.busy_behavior ? parseBusyBehavior(body) : wanted;
      state.draft = { ...state.saved };
      say('Saved.', 'ok');
      api.onChange?.(state.saved);
    } catch (err) {
      if (destroyed || myGen !== gen) return;
      if (isBusyBehaviorUnsupported(err)) {
        state.status = 'hidden';
      } else {
        say(formatBusyBehaviorError(err), 'err');
      }
    } finally {
      if (myGen === gen) state.saving = false;
    }
    render(`[data-busy-choice][value="${state.draft.busyBehavior}"]`);
  }

  function cancel() {
    state.draft = { ...state.saved };
    say('');
    render(`[data-busy-choice][value="${state.saved.busyBehavior}"]`);
  }

  function onChange(e) {
    if (state.saving) return;
    const radio = e.target.closest?.('[data-busy-choice]');
    if (radio) {
      const value = BUSY_BEHAVIORS.includes(radio.value) ? radio.value : 'wait';
      state.draft = {
        busyBehavior: value,
        // Returning to overflow restores the saved sub-toggle; it is off otherwise.
        slowLaneOverflow: value === 'payg_overflow' && state.saved.busyBehavior === 'payg_overflow' && state.saved.slowLaneOverflow,
      };
      say('');
      render();
      return;
    }
    const slow = e.target.closest?.('[data-busy-slow-lane]');
    if (slow && state.draft.busyBehavior === 'payg_overflow') {
      state.draft = { ...state.draft, slowLaneOverflow: Boolean(slow.checked) };
      say('');
      render();
    }
  }

  function useCredits() {
    if (state.saving) return;
    state.draft = { busyBehavior: 'payg_overflow', slowLaneOverflow: true };
    say('');
    render('[data-busy-choice][value="payg_overflow"]');
  }

  function onClick(e) {
    if (e.target.closest?.('[data-busy-use-credits]')) { useCredits(); return; }
    if (e.target.closest?.('[data-busy-save]')) { save(); return; }
    if (e.target.closest?.('[data-busy-cancel]')) { cancel(); return; }
    if (e.target.closest?.('[data-busy-retry]')) { load(); }
  }

  function onKeyDown(e) {
    if (e.key === 'Escape' && !state.saving && !sameBusySetting(state.saved, state.draft)) {
      e.preventDefault();
      cancel();
    }
  }

  mount.addEventListener('change', onChange);
  mount.addEventListener('click', onClick);
  mount.addEventListener('keydown', onKeyDown);

  return {
    update({ active: isActive, key = '', slowLane = false, streams, balanceText } = {}) {
      if (destroyed) return;
      active = Boolean(isActive);
      state.slowLane = Boolean(slowLane);
      if (streams !== undefined) state.streams = Number(streams) || 0;
      if (balanceText !== undefined) state.balanceText = String(balanceText || '');
      if (!active) { render(); return; }
      if (loadedKey !== key) {
        loadedKey = key;
        gen += 1;
        state.status = 'loading';
        state.saving = false;
        state.saved = { ...DEFAULT_BUSY_SETTING };
        state.draft = { ...DEFAULT_BUSY_SETTING };
        say('');
        load();
        return;
      }
      render();
    },
    state,
    destroy() {
      destroyed = true;
      gen += 1;
      mount.removeEventListener('change', onChange);
      mount.removeEventListener('click', onClick);
      mount.removeEventListener('keydown', onKeyDown);
    },
  };
}
