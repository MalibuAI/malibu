import {
  getUsage, getMyPlan, loadKey, saveKey, authMode, createApiKey, revokeApiKey,
  isInvalidLocalCredential, testApiKey,
} from '../api.js';
import {
  AGENT_SNIPPETS,
  CANONICAL_SNIPPET_MODELS,
  formatKeyTestOutcome,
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
    <p class="sub">Create, rotate, and revoke keys via the Malibu gateway. Keys are shown once — save immediately.</p>
    <div data-content class="empty">Loading…</div>`;

  const el = root.querySelector('[data-content]');
  const disposeBanner = mountPlansBanner(root.querySelector('[data-plans-banner-slot]'), {
    isSignedIn: () => authMode() === 'key',
    fetchPlan: getMyPlan,
  });

  function maskKey(key) {
    if (!key || key.length < 12) return key || '—';
    return key.slice(0, 7) + '…' + key.slice(-4);
  }

  function assertNoFullKey(text, extraKey = '') {
    if (containsFullKeyMaterial(text, loadKey()) || (extraKey && containsFullKeyMaterial(text, extraKey))) {
      return 'Could not complete that action.';
    }
    return text;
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

  function keyField(k) {
    const id = k.key_id || k.KeyID || k.id || '—';
    const prefix = k.key_prefix || k.KeyHashPrefix || k.key_hash_prefix || 'mp_…';
    const status = k.status || k.Status || (k.revoked_at || k.RevokedAt ? 'revoked' : 'active');
    const created = k.created_at || k.CreatedAt || '';
    const date = created ? new Date(created).toLocaleDateString() : '';
    const local = loadKey();
    const isLocal = prefix && local.startsWith('mp_') && maskKey(local).includes(prefix.slice(-4));
    return `
      <div class="key-box" data-key-id="${esc(id)}">
        <div class="lbl" style="font-family:'JetBrains Mono',monospace;font-size:10px;letter-spacing:0.14em;text-transform:uppercase;color:rgba(255,251,242,0.45);margin-bottom:8px;">
          ${esc(prefix)} · ${esc(status)}${date ? ` · ${esc(date)}` : ''}${isLocal ? ' · this device' : ''}
        </div>
        <code>${esc(id)}</code>
        ${status === 'active' ? `<div class="row"><button class="btn danger" type="button" data-revoke="${esc(id)}">Revoke</button></div>` : ''}
      </div>`;
  }

  function renderSnippetsPanel(activeId) {
    const active = AGENT_SNIPPETS.find((s) => s.id === activeId) || AGENT_SNIPPETS[0];
    const tabsHtml = AGENT_SNIPPETS.map((s) => `
      <button type="button" class="keys-tab${s.id === active.id ? ' active' : ''}" data-snippet-tab="${esc(s.id)}" role="tab" aria-selected="${s.id === active.id ? 'true' : 'false'}">
        ${esc(s.label)}
      </button>`).join('');
    return `
      <div class="panel keys-quickstart" style="margin-top:20px;">
        <div class="keys-quickstart-head">
          <div>
            <h2 style="margin-bottom:4px;">Connect your coding agent</h2>
            <p class="hint" style="margin:0;">Export <code>MALIBU_API_KEY</code> once, then copy a config using canonical model IDs.</p>
          </div>
          <span class="keys-endpoint-pill" data-snippet-endpoint>${esc(active.endpoint)}</span>
        </div>
        <div class="keys-tabs" role="tablist" aria-label="Agent config snippets">${tabsHtml}</div>
        <p class="hint" data-snippet-note style="margin:10px 0 8px;">${esc(active.note)}</p>
        <pre class="code-pre" data-snippet-code></pre>
        <div class="row" style="margin-top:10px;">
          <button class="btn ghost" type="button" data-copy-snippet="${esc(active.id)}">Copy snippet</button>
        </div>
      </div>`;
  }

  let activeSnippetId = AGENT_SNIPPETS[0].id;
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
    const gen = ++renderGeneration;
    if (authMode() !== 'key') {
      renderNoKey(signedOutRecovery);
      return;
    }
    try {
      const usage = await getUsage();
      if (disposed || gen !== renderGeneration) return;
      const keys = Array.isArray(usage?.keys) ? usage.keys : [];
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
          <button class="btn" type="button" data-rotate>Rotate key</button>
          <button class="btn ghost" type="button" data-mint>Sign in to mint key</button>
        </div>
        <p class="hint" style="margin-top:8px;">Rotating issues a new key and revokes the one used for this request.</p>`;
      html += renderSnippetsPanel(activeSnippetId);
      if (keys.length) {
        html += '<div class="panel" style="margin-top:20px;"><h2>Account keys</h2>';
        for (const k of keys) html += keyField(k);
        html += '</div>';
      }
      html += `<div class="nav-links">
        <button type="button" class="linkish" data-workspace-link="dashboard">Dashboard</button>
        <button type="button" class="linkish" data-workspace-link="settings">Settings</button>
        <a href="/docs">API docs</a>
      </div>`;
      el.className = '';
      el.innerHTML = html;

      const syncSnippetView = (id) => {
        const snippet = AGENT_SNIPPETS.find((s) => s.id === id) || AGENT_SNIPPETS[0];
        activeSnippetId = snippet.id;
        const codeEl = el.querySelector('[data-snippet-code]');
        const noteEl = el.querySelector('[data-snippet-note]');
        const endpointEl = el.querySelector('[data-snippet-endpoint]');
        const copyBtn = el.querySelector('[data-copy-snippet]');
        if (codeEl) codeEl.textContent = snippet.code;
        if (noteEl) noteEl.textContent = snippet.note;
        if (endpointEl) endpointEl.textContent = snippet.endpoint;
        if (copyBtn) copyBtn.dataset.copySnippet = snippet.id;
        el.querySelectorAll('[data-snippet-tab]').forEach((tab) => {
          const on = tab.dataset.snippetTab === snippet.id;
          tab.classList.toggle('active', on);
          tab.setAttribute('aria-selected', on ? 'true' : 'false');
        });
      };
      syncSnippetView(activeSnippetId);

      el.querySelectorAll('[data-snippet-tab]').forEach((tab) => {
        tab.addEventListener('click', () => syncSnippetView(tab.dataset.snippetTab));
      });

      el.querySelector('[data-copy-snippet]')?.addEventListener('click', async (e) => {
        const snippet = AGENT_SNIPPETS.find((s) => s.id === e.currentTarget.dataset.copySnippet) || AGENT_SNIPPETS[0];
        try {
          if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
          await navigator.clipboard.writeText(snippet.code);
          toast(`${snippet.label} snippet copied.`);
        } catch {
          toast('Could not copy snippet.', 'error');
        }
      });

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
              const actions = document.createElement('span');
              actions.className = 'key-test-actions';
              const plansLink = document.createElement('a');
              plansLink.href = '/plans/';
              plansLink.className = 'key-test-upgrade';
              plansLink.textContent = 'Upgrade with Malibu Plans →';
              const balBtn = document.createElement('button');
              balBtn.type = 'button';
              balBtn.className = 'linkish';
              balBtn.dataset.workspaceLink = 'balance';
              balBtn.textContent = 'Add credits';
              actions.append(plansLink, balBtn);
              resultEl.appendChild(actions);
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
      if (isInvalidLocalCredential(e?.status, e?.body)) {
        const cleared = saveKey('');
        if (cleared) {
          onAuthChanged?.();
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
    root.removeEventListener('click', onClick);
  };
}
