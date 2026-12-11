import {
  getUsage, getMyPlan, loadKey, saveKey, authMode, createApiKey, revokeApiKey,
  isInvalidLocalCredential, testApiKey, listApiKeys, setKeyBudget,
} from '../api.js';
import {
  budgetUsage, creditsToUsdc, isThisDeviceKey, keysView, usdcToCredits,
} from '../budget-alerts.mjs';
import {
  CANONICAL_SNIPPET_MODELS,
  formatKeyTestOutcome,
  mountAgentSnippetsPanel,
  mountGatewayMigrationPanel,
  renderAgentSetupCardHtml,
  renderInsufficientBalanceCtaHtml,
  sanitizeKeyErrorText,
} from '../keys-snippets.mjs';
import {
  applyRevokeSuccess,
  applyRotateSuccess,
  shouldRefreshAccountAfterRevoke,
  signedOutRecovery,
  clearFailedRecovery,
  invalidLocalKeyRecovery,
  containsFullKeyMaterial,
} from '../credential-state.mjs';
import { mountPlansBanner } from '../plans-banner.mjs';

export const title = 'API keys';

export function mount(root, { navigate, esc, toast, onAuthChanged, openSignIn }) {
  root.innerHTML = `
    <div data-plans-banner-slot></div>
    <p class="sub">Create, rotate, test, and revoke keys via the Malibu gateway. Keys are shown once; save immediately.</p>
    <div data-content class="empty">Loading…</div>
    <div data-quickstart-slot></div>
    <div data-migration-slot></div>
    ${renderAgentSetupCardHtml()}`;

  const el = root.querySelector('[data-content]');
  const quickstartSlot = root.querySelector('[data-quickstart-slot]');
  const disposeBanner = mountPlansBanner(root.querySelector('[data-plans-banner-slot]'), {
    isSignedIn: () => authMode() === 'key',
    fetchPlan: getMyPlan,
  });
  const disposeQuickstart = mountAgentSnippetsPanel(quickstartSlot, {
    getApiKey: loadKey,
    esc,
    toast,
  });

  const disposeMigration = mountGatewayMigrationPanel(root.querySelector('[data-migration-slot]'), { esc, toast });

  function refreshQuickstart() {
    disposeQuickstart?.refresh?.();
  }

  function maskKey(key) {
    if (!key || key.length < 12) return key || '-';
    return key.slice(0, 7) + '…' + key.slice(-4);
  }

  function assertNoFullKey(text, extraKey = '') {
    const cleaned = sanitizeKeyErrorText(sanitizeKeyErrorText(text, loadKey()), extraKey);
    if (containsFullKeyMaterial(cleaned, loadKey()) || (extraKey && containsFullKeyMaterial(cleaned, extraKey))) {
      return 'Could not complete that action.';
    }
    return cleaned;
  }

  function bindNoKeyActions() {
    el.querySelector('[data-signin]')?.addEventListener('click', () => {
      openSignIn();
    });
    el.querySelector('[data-action="chat"]')?.addEventListener('click', () => navigate('chat'));
  }

  function renderNoKey(copy) {
    el.className = 'empty';
    el.innerHTML = `
      <p>${esc(copy.title)}</p>
      <p class="hint">${esc(copy.hint)}</p>
      <button class="btn" type="button" data-signin>Sign in (GitHub or Wallet)</button>
      <p style="margin-top:16px;"><button type="button" class="linkish" data-action="chat">Return to chat</button> or paste a key via the Signed in badge above.</p>`;
    bindNoKeyActions();
  }

  function renderClearFailed(copy) {
    el.className = 'empty';
    el.innerHTML = `
      <p class="err">${esc(copy.title)}</p>
      <p class="hint">${esc(copy.hint)}</p>
      <button class="btn" type="button" data-signin>Sign in (GitHub or Wallet)</button>
      <p style="margin-top:16px;"><button type="button" class="linkish" data-action="chat">Return to chat</button></p>`;
    bindNoKeyActions();
  }

  const LOCKED_REASON = 'Locked because this API key has a spending budget. Sign in with GitHub or a wallet to manage budgets or other keys.';

  // budgetBlock shows a key's spend against its budget and the controls to
  // change it. When the calling key is locked, budget controls are greyed out
  // with an explanation (SPEC-052-R006).
  function budgetBlock(id, listed, locked, revokeHtml) {
    const u = budgetUsage(listed);
    const usage = u.limited
      ? `
        <div class="bar-track" style="margin:10px 0 6px;"><div class="bar-fill ${u.warn ? 'warn' : ''}" style="width:${u.pct.toFixed(1)}%"></div></div>
        <p class="hint" style="margin:0;">$${esc(creditsToUsdc(u.spent))} of $${esc(creditsToUsdc(u.budget))} budget spent${u.exhausted ? ' · <strong>limit reached</strong>: requests with this key are refused' : ''}</p>`
      : `<p class="hint" style="margin:10px 0 0;">No budget · $${esc(creditsToUsdc(u.spent))} spent</p>`;
    const lockAttrs = locked ? ` disabled aria-disabled="true" title="${esc(LOCKED_REASON)}"` : '';
    return `${usage}
        <div class="row" data-budget-actions="${esc(id)}">
          <button class="btn ghost" type="button" data-budget-edit="${esc(id)}"${lockAttrs}>${u.limited ? 'Change budget' : 'Set budget'}</button>
          ${u.limited ? `<button class="btn ghost" type="button" data-budget-reset="${esc(id)}"${lockAttrs}>Reset spend</button>
          <button class="btn ghost" type="button" data-budget-remove="${esc(id)}"${lockAttrs}>Remove budget</button>` : ''}
          ${revokeHtml}
        </div>
        ${locked ? '' : `<form class="row" data-budget-form="${esc(id)}" data-spent="${esc(String(u.spent))}" hidden>
          <input type="text" inputmode="decimal" autocomplete="off" aria-label="Budget in USDC" placeholder="Budget in USDC, e.g. 20" value="${u.limited ? esc(creditsToUsdc(u.budget)) : ''}" style="max-width:220px;" />
          <button class="btn" type="submit">Save</button>
          <button class="btn ghost" type="button" data-budget-cancel="${esc(id)}">Cancel</button>
        </form>`}`;
  }

  function keyField(k, listed, budgets, locked) {
    const id = k.key_id || k.KeyID || k.id || '-';
    const prefix = k.key_prefix || k.prefix || k.KeyHashPrefix || k.key_hash_prefix || 'mp_…';
    const status = k.status || k.Status || (k.revoked_at || k.RevokedAt ? 'revoked' : 'active');
    const created = k.created_at || k.CreatedAt || '';
    const date = created ? new Date(created).toLocaleDateString() : '';
    const isLocal = isThisDeviceKey(listed || k, loadKey());
    const active = status === 'active';
    // A budget-locked key may revoke only itself; other keys show a disabled
    // button explaining why (SPEC-052-R006).
    const canRevoke = !locked || isLocal;
    const revoke = !active
      ? ''
      : canRevoke
        ? `<button class="btn danger" type="button" data-revoke="${esc(id)}">Revoke</button>`
        : `<button class="btn danger" type="button" data-revoke-locked="${esc(id)}" disabled aria-disabled="true" title="${esc(LOCKED_REASON)}">Revoke</button>`;
    return `
      <div class="key-box" data-key-id="${esc(id)}">
        <div class="lbl" style="font-family:'JetBrains Mono',monospace;font-size:10px;letter-spacing:0.14em;text-transform:uppercase;color:rgba(255,251,242,0.45);margin-bottom:8px;">
          ${esc(prefix)} · ${esc(status)}${date ? ` · ${esc(date)}` : ''}${isLocal ? ' · this device' : ''}
        </div>
        <code>${esc(id)}</code>
        ${active && budgets && listed ? budgetBlock(id, listed, locked, revoke) : active && revoke ? `<div class="row">${revoke}</div>` : ''}
      </div>`;
  }

  let disposed = false;
  let renderGeneration = 0;
  let testController = null;

  function cancelPendingTest() {
    if (testController) {
      testController.abort();
      testController = null;
    }
  }

  async function render() {
    cancelPendingTest();
    refreshQuickstart();
    disposeBanner?.refresh?.();
    const gen = ++renderGeneration;
    if (authMode() !== 'key') {
      renderNoKey(signedOutRecovery);
      return;
    }
    try {
      // Budgets are optional: a gateway without GET /v1/keys, or one that
      // cannot answer, hides them and leaves the rest of the page working.
      const [usage, listed] = await Promise.all([getUsage(), listApiKeys().catch(() => null)]);
      if (disposed || gen !== renderGeneration) return;
      const kv = keysView(listed);
      const keys = Array.isArray(usage?.keys) && usage.keys.length ? usage.keys : kv.keys;
      const byId = new Map(kv.keys.map((k) => [k.key_id, k]));
      let html = `
        <div class="key-box">
          <div class="lbl" style="font-family:'JetBrains Mono',monospace;font-size:10px;letter-spacing:0.14em;text-transform:uppercase;color:rgba(255,251,242,0.45);margin-bottom:8px;">Active on this device</div>
          <div class="row" style="margin-top:0;">
            <code>${esc(maskKey(loadKey()))}</code>
            <button class="btn ghost" type="button" data-copy-device-key>Copy</button>
            <button class="btn ghost" type="button" data-test-key>Test key</button>
          </div>
          <div class="key-test-result" data-key-test-result role="status" hidden></div>
        </div>
        <div class="row">
          <button class="btn" type="button" data-rotate${kv.locked ? ` disabled aria-disabled="true" title="${esc(LOCKED_REASON)}"` : ''}>Rotate key</button>
          <button class="btn ghost" type="button" data-mint>Sign in to mint key</button>
        </div>
        ${kv.locked
          ? '<p class="hint" data-key-locked-hint style="margin-top:8px;">This key has a spending budget, so rotating keys, changing budgets, and revoking other keys are disabled. Sign in with GitHub or a wallet to manage them.</p>'
          : '<p class="hint" style="margin-top:8px;">Rotating issues a new key and revokes the one used for this request.</p>'}`;
      if (keys.length) {
        html += '<div class="panel" style="margin-top:20px;"><h2>Account keys</h2>';
        if (kv.budgets) {
          html += kv.locked
            ? '<p class="hint">This key has a budget, so it cannot change budgets or revoke other keys. Sign in with GitHub or a wallet to manage them.</p>'
            : '<p class="hint">Give a key a USDC budget to cap what it can spend from your balance. Requests past the budget are refused with <code>key_budget_exceeded</code>. A key with a budget cannot be rotated.</p>';
        }
        for (const k of keys) {
          const id = k.key_id || k.KeyID || k.id;
          html += keyField(k, byId.get(id), kv.budgets, kv.locked);
        }
        html += '</div>';
      }
      html += `<div class="nav-links">
        <button type="button" class="linkish" data-workspace-link="dashboard">Dashboard</button>
        <button type="button" class="linkish" data-workspace-link="settings">Settings</button>
        <a href="/docs">API docs</a>
      </div>`;
      el.className = '';
      el.innerHTML = html;

      el.querySelector('[data-test-key]')?.addEventListener('click', async (e) => {
        if (testController) return;
        const btn = e.currentTarget;
        const resultEl = el.querySelector('[data-key-test-result]');
        const testedKey = loadKey();
        const controller = new AbortController();
        testController = controller;
        btn.disabled = true;
        btn.textContent = 'Testing…';
        if (resultEl) {
          resultEl.hidden = false;
          resultEl.className = 'key-test-result is-pending';
          resultEl.textContent = `Sending smoke request to ${CANONICAL_SNIPPET_MODELS.smokeTest}…`;
        }
        try {
          const res = await testApiKey({
            model: CANONICAL_SNIPPET_MODELS.smokeTest,
            signal: controller.signal,
          });
          if (disposed || gen !== renderGeneration || controller.signal.aborted) return;
          const outcome = formatKeyTestOutcome(res);
          const safeSummary = assertNoFullKey(outcome.summary, testedKey);
          if (resultEl) {
            resultEl.hidden = false;
            resultEl.className = `key-test-result is-${outcome.kind}`;
            resultEl.innerHTML = '';
            const msgSpan = document.createElement('span');
            msgSpan.textContent = safeSummary;
            resultEl.appendChild(msgSpan);
            if (outcome.showPlansLink) {
              const ctaWrap = document.createElement('div');
              ctaWrap.innerHTML = renderInsufficientBalanceCtaHtml({ model: res?.model || CANONICAL_SNIPPET_MODELS.smokeTest });
              resultEl.appendChild(ctaWrap);
            }
          }
          if (outcome.kind === 'ok') toast('API key verified.');
        } catch (err) {
          if (disposed || gen !== renderGeneration || controller.signal.aborted || err?.name === 'AbortError') return;
          const safeErr = assertNoFullKey(err?.message || 'Key test failed.', testedKey);
          if (resultEl) {
            resultEl.hidden = false;
            resultEl.className = 'key-test-result is-error';
            resultEl.textContent = safeErr;
          }
          toast(safeErr, 'error');
        } finally {
          if (testController === controller) testController = null;
          if (!disposed && gen === renderGeneration) {
            btn.disabled = false;
            btn.textContent = 'Test key';
          }
        }
      });

      el.querySelector('[data-mint]')?.addEventListener('click', () => {
        openSignIn();
      });
      el.querySelector('[data-copy-device-key]')?.addEventListener('click', async () => {
        const key = loadKey();
        if (!key) {
          toast('No API key on this device.', 'error');
          return;
        }
        try {
          if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
          await navigator.clipboard.writeText(key);
          toast('API key copied.');
        } catch {
          toast(assertNoFullKey('Could not copy the API key.'), 'error');
        }
      });
      el.querySelector('[data-rotate]')?.addEventListener('click', async () => {
        if (!confirm('Rotate your API key? The current key will stop working.')) return;
        try {
          const j = await createApiKey();
          const rotated = applyRotateSuccess(j, { saveKey });
          if (!rotated.ok) throw new Error('Could not save new key');
          onAuthChanged?.();
          toast('New key saved to this device.');
          render();
        } catch (e) {
          toast(assertNoFullKey(e?.message || 'Rotate failed'), 'error');
        }
      });
      const budgetForm = (id) => el.querySelector(`[data-budget-form="${CSS.escape(id)}"]`);
      const budgetActions = (id) => el.querySelector(`[data-budget-actions="${CSS.escape(id)}"]`);
      let budgetBusy = false;
      async function saveBudget(id, body, done) {
        if (budgetBusy) return;
        budgetBusy = true;
        const box = el.querySelector(`[data-key-id="${CSS.escape(id)}"]`);
        box?.querySelectorAll('button').forEach((b) => { b.disabled = true; });
        try {
          await setKeyBudget(id, body);
          if (disposed || gen !== renderGeneration) return;
          toast(done);
          render();
        } catch (e) {
          toast(assertNoFullKey(e?.message || 'Could not save the budget.'), 'error');
          box?.querySelectorAll('button').forEach((b) => { b.disabled = false; });
        } finally {
          budgetBusy = false;
        }
      }
      el.querySelectorAll('[data-budget-edit]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.budgetEdit;
          const form = budgetForm(id);
          if (!form) return;
          form.hidden = false;
          budgetActions(id).hidden = true;
          form.querySelector('input')?.focus();
        });
      });
      el.querySelectorAll('[data-budget-cancel]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.budgetCancel;
          budgetForm(id).hidden = true;
          budgetActions(id).hidden = false;
        });
      });
      el.querySelectorAll('[data-budget-form]').forEach((form) => {
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          let credits;
          try {
            credits = usdcToCredits(form.querySelector('input')?.value);
          } catch (err) {
            toast(err.message, 'error');
            return;
          }
          const spent = Number(form.dataset.spent) || 0;
          if (credits <= spent && !confirm(credits === 0
            ? 'A budget of $0 stops this key at once. Continue?'
            : 'This budget is at or below what the key has already spent, so it stops the key at once. Continue?')) return;
          saveBudget(form.dataset.budgetForm, { budget_credits: credits, reset_spent: false }, 'Budget saved.');
        });
      });
      el.querySelectorAll('[data-budget-reset]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (!confirm("Reset this key's spend to zero? Its budget stays.")) return;
          saveBudget(btn.dataset.budgetReset, { reset_spent: true }, 'Spend reset.');
        });
      });
      el.querySelectorAll('[data-budget-remove]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (!confirm("Remove this key's budget? It will be able to spend your whole balance.")) return;
          saveBudget(btn.dataset.budgetRemove, { budget_credits: null, reset_spent: false }, 'Budget removed.');
        });
      });
      el.querySelectorAll('[data-revoke]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.dataset.revoke;
          if (!confirm(`Revoke key ${id}?`)) return;
          try {
            const result = await revokeApiKey(id);
            const transition = applyRevokeSuccess(result, { clearLocalKey: () => saveKey('') });
            if (transition.action === 'signed_out') {
              onAuthChanged?.();
              toast('This device is signed out.');
              render();
              return;
            }
            if (transition.action === 'clear_failed') {
              toast(clearFailedRecovery.title, 'error');
              renderClearFailed(clearFailedRecovery);
              return;
            }
            if (!shouldRefreshAccountAfterRevoke(transition)) return;
            toast('Key revoked.');
            render();
          } catch (e) {
            toast(assertNoFullKey(e?.message || 'Revoke failed'), 'error');
          }
        });
      });
    } catch (e) {
      if (disposed || gen !== renderGeneration) return;
      if (isInvalidLocalCredential(e?.status, e?.body)) {
        const cleared = saveKey('');
        if (cleared) {
          onAuthChanged?.();
          refreshQuickstart();
          disposeBanner?.refresh?.();
          renderNoKey(invalidLocalKeyRecovery);
          return;
        }
        renderClearFailed(invalidLocalKeyRecovery);
        return;
      }
      el.className = 'empty';
      el.innerHTML = `
        <div class="key-box"><code>${esc(maskKey(loadKey()))}</code></div>
        <p class="err">${esc(assertNoFullKey(e?.message || 'Could not load keys.'))}</p>
        <button type="button" class="linkish" data-action="chat">Back to chat</button>`;
      el.querySelector('[data-action="chat"]')?.addEventListener('click', () => navigate('chat'));
    }
  }

  const onClick = (e) => {
    const link = e.target.closest('[data-workspace-link]');
    if (link) {
      e.preventDefault();
      navigate(link.dataset.workspaceLink);
    }
  };
  root.addEventListener('click', onClick);

  render();

  return () => {
    disposed = true;
    cancelPendingTest();
    disposeBanner();
    disposeQuickstart();
    disposeMigration();
    root.removeEventListener('click', onClick);
  };
}
