import {
  getUsage, getMyPlan, getStatus, loadKey, saveKey, authMode, createApiKey, revokeApiKey,
  isInvalidLocalCredential, testApiKey, listApiKeys, listModels, setKeyBudget, updateKeyPolicy,
} from '../api.js';
import {
  VALID_BUDGET_INTERVALS,
  MAX_KEY_ALLOWED_MODELS,
  budgetUsage,
  buildKeyAllowedModelsPatch,
  buildKeyBudgetPatch,
  buildKeySpendAlertPatch,
  creditsToUsdc,
  formatBudgetIntervalLabel,
  formatBudgetIntervalShort,
  formatBudgetPeriodStart,
  formatKeyPolicyError,
  isThisDeviceKey,
  keysView,
  normalizeKeyControls,
  parseSpendAlertThresholds,
  usdcToCredits,
} from '../budget-alerts.mjs';
import { modelDisplayName } from '../../j/network-routability.mjs';
import { canonicalCatalogId } from '../../src/models-data.mjs';
import { summarizeFreePoolStatus } from '../catalog-helpers.mjs';
import {
  CANONICAL_SNIPPET_MODELS,
  formatKeyTestOutcome,
  mountAgentSnippetsPanel,
  mountFallbackSortPanel,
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

const PRESET_THRESHOLDS = [50, 80, 100];

export function mount(root, { navigate, esc, toast, onAuthChanged, openSignIn }) {
  root.innerHTML = `
    <div data-plans-banner-slot></div>
    <p class="sub">Create, rotate, test, and revoke keys via the Malibu gateway. Keys are shown once; save immediately.</p>
    <div data-content class="empty">Loading…</div>
    <div data-quickstart-slot></div>
    <div data-fallback-sort-slot></div>
    <div data-migration-slot></div>
    ${renderAgentSetupCardHtml()}`;

  const el = root.querySelector('[data-content]');
  const quickstartSlot = root.querySelector('[data-quickstart-slot]');
  const disposeBanner = mountPlansBanner(root.querySelector('[data-plans-banner-slot]'), {
    isSignedIn: () => authMode() === 'key',
    fetchPlan: getMyPlan,
    getKey: loadKey,
  });
  const disposeQuickstart = mountAgentSnippetsPanel(quickstartSlot, {
    getApiKey: loadKey,
    esc,
    toast,
  });
  const disposeFallbackSort = mountFallbackSortPanel(root.querySelector('[data-fallback-sort-slot]'), {
    getApiKey: loadKey,
    esc,
    toast,
  });

  const disposeMigration = mountGatewayMigrationPanel(root.querySelector('[data-migration-slot]'), { esc, toast });

  // Once-shown webhook signing secrets keyed by key_id; kept strictly in
  // memory for this mount and never persisted to storage.
  const revealedSecrets = new Map();
  let disposed = false;
  let poolStatusLoaded = false;

  function refreshQuickstart() {
    disposeQuickstart?.refresh?.();
    disposeFallbackSort?.refresh?.();
  }

  function refreshPoolSlots() {
    if (poolStatusLoaded || disposed) return;
    poolStatusLoaded = true;
    getStatus()
      .then((status) => {
        if (disposed) return;
        disposeQuickstart?.setPoolStatus?.(
          summarizeFreePoolStatus(status, {
            canonicalize: canonicalCatalogId,
            displayName: modelDisplayName,
          }),
        );
      })
      .catch(() => { poolStatusLoaded = false; });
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
      <button class="btn" type="button" data-signin>Sign in</button>
      <p style="margin-top:16px;"><button type="button" class="linkish" data-action="chat">Return to chat</button> or paste a key via the account menu in the bottom-left.</p>`;
    bindNoKeyActions();
  }

  function renderClearFailed(copy) {
    el.className = 'empty';
    el.innerHTML = `
      <p class="err">${esc(copy.title)}</p>
      <p class="hint">${esc(copy.hint)}</p>
      <button class="btn" type="button" data-signin>Sign in</button>
      <p style="margin-top:16px;"><button type="button" class="linkish" data-action="chat">Return to chat</button></p>`;
    bindNoKeyActions();
  }

  const LOCKED_REASON = 'Locked because this API key has a spending budget, model allowlist, or spend-alert webhook. Sign in with Google, GitHub or a wallet to manage policies or other keys.';

  function normalizeCatalogOptions(modelsResp, currentAllowed) {
    const ids = new Set();
    const list = Array.isArray(modelsResp?.data) ? modelsResp.data : [];
    for (const item of list) {
      const id = String(item?.id || '').trim();
      if (id && !id.startsWith('pool/')) ids.add(id);
    }
    for (const m of currentAllowed) {
      if (m) ids.add(m);
    }
    return [...ids].sort((a, b) => modelDisplayName(a).localeCompare(modelDisplayName(b)) || a.localeCompare(b));
  }

  function budgetBlock(id, listed, controls, locked, revokeHtml) {
    const u = budgetUsage(listed);
    const intervalShort = formatBudgetIntervalShort(controls.interval);
    const periodLabel = formatBudgetPeriodStart(controls.periodStart, controls.interval);
    const usage = u.limited
      ? `
        <div class="bar-track" style="margin:10px 0 6px;"><div class="bar-fill ${u.warn ? 'warn' : ''}" style="width:${u.pct.toFixed(1)}%"></div></div>
        <p class="hint" style="margin:0;">
          $${esc(creditsToUsdc(u.spent))} of $${esc(creditsToUsdc(u.budget))} budget spent
          <span class="key-pill">${esc(intervalShort)}</span>
          ${periodLabel ? `<span class="key-meta-muted">${esc(periodLabel)}</span>` : ''}
          ${u.exhausted ? ' · <strong>limit reached</strong>: requests with this key are refused' : ''}
        </p>`
      : `<p class="hint" style="margin:10px 0 0;">No budget · $${esc(creditsToUsdc(u.spent))} spent${controls.interval !== 'none' ? ` <span class="key-pill">${esc(intervalShort)}</span>` : ''}</p>`;
    const lockAttrs = locked ? ` disabled aria-disabled="true" title="${esc(LOCKED_REASON)}"` : '';
    return `${usage}
        <div class="row" data-budget-actions="${esc(id)}">
          <button class="btn ghost" type="button" data-budget-edit="${esc(id)}"${lockAttrs}>${u.limited ? 'Change budget' : 'Set budget'}</button>
          ${u.limited ? `<button class="btn ghost" type="button" data-budget-reset="${esc(id)}"${lockAttrs}>Reset spend</button>
          <button class="btn ghost" type="button" data-budget-remove="${esc(id)}"${lockAttrs}>Remove budget</button>` : ''}
          ${revokeHtml}
        </div>
        ${locked ? '' : `<form class="key-inline-form" data-budget-form="${esc(id)}" data-spent="${esc(String(u.spent))}" hidden>
          <div class="key-form-grid">
            <label class="key-form-field">
              <span>Cap (USDC)</span>
              <input type="text" inputmode="decimal" autocomplete="off" aria-label="Budget in USDC" placeholder="e.g. 20 (blank removes)" value="${u.limited ? esc(creditsToUsdc(u.budget)) : ''}" />
            </label>
            <label class="key-form-field">
              <span>Reset window (UTC)</span>
              <select data-budget-interval aria-label="Budget reset window">
                ${VALID_BUDGET_INTERVALS.map((iv) => `<option value="${esc(iv)}" ${controls.interval === iv ? 'selected' : ''}>${esc(formatBudgetIntervalLabel(iv))}</option>`).join('')}
              </select>
            </label>
          </div>
          <div class="row">
            <button class="btn" type="submit">Save budget</button>
            <button class="btn ghost" type="button" data-budget-cancel="${esc(id)}">Cancel</button>
          </div>
        </form>`}`;
  }

  function modelsBlock(id, controls, locked, catalogIds) {
    const allowed = controls.allowedModels;
    const allOptions = normalizeCatalogOptions({ data: catalogIds.map((mid) => ({ id: mid })) }, allowed);
    const allowedSet = new Set(allowed);
    const lockAttrs = locked ? ` disabled aria-disabled="true" title="${esc(LOCKED_REASON)}"` : '';
    const chipsHtml = allowed.length
      ? `<div class="key-model-chips">${allowed.map((m) => `<span class="key-pill mono">${esc(m)}</span>`).join('')}</div>`
      : '<p class="hint" style="margin:4px 0 0;">All catalog models allowed.</p>';

    const checksHtml = allOptions.map((mid) => `
      <label class="key-model-check" data-model-option="${esc(mid.toLowerCase())} ${esc(modelDisplayName(mid).toLowerCase())}">
        <input type="checkbox" value="${esc(mid)}" ${allowedSet.has(mid) ? 'checked' : ''} />
        <span>${esc(modelDisplayName(mid))}</span>
        <code>${esc(mid)}</code>
      </label>`).join('');

    return `
      <div class="key-control-section" data-models-section="${esc(id)}">
        <div class="key-control-head">
          <span class="key-control-title">Model allowlist</span>
          <span class="key-meta-muted">${allowed.length ? `${allowed.length} / ${MAX_KEY_ALLOWED_MODELS} restricted` : 'Unrestricted'}</span>
        </div>
        ${chipsHtml}
        <div class="row" data-models-actions="${esc(id)}">
          <button class="btn ghost" type="button" data-models-edit="${esc(id)}"${lockAttrs}>${allowed.length ? 'Edit models' : 'Restrict models'}</button>
          ${allowed.length ? `<button class="btn ghost" type="button" data-models-clear="${esc(id)}"${lockAttrs}>Allow all</button>` : ''}
        </div>
        ${locked ? '' : `<form class="key-inline-form" data-models-form="${esc(id)}" hidden>
          <input type="search" data-models-filter="${esc(id)}" placeholder="Filter models by name or ID…" aria-label="Filter allowed models" />
          <div class="model-checks key-model-checks" data-models-checklist="${esc(id)}">
            ${checksHtml || '<p class="hint" style="margin:6px 0;">Catalog unavailable; enter canonical model IDs below.</p>'}
          </div>
          <label class="key-form-field" style="margin-top:8px;">
            <span>Additional model IDs (optional, comma-separated)</span>
            <input type="text" data-models-custom="${esc(id)}" autocomplete="off" spellcheck="false" placeholder="e.g. glm-5.3-flash-uncensored, deepseek-v4.1-flash" />
          </label>
          <p class="hint" style="margin:6px 0 0;">Select up to ${MAX_KEY_ALLOWED_MODELS} models. Saving an empty selection removes restrictions.</p>
          <div class="row">
            <button class="btn" type="submit">Save allowlist</button>
            <button class="btn ghost" type="button" data-models-cancel="${esc(id)}">Cancel</button>
          </div>
        </form>`}
      </div>`;
  }

  function webhookBlock(id, controls, locked) {
    const configured = Boolean(controls.webhookUrl);
    const lockAttrs = locked ? ` disabled aria-disabled="true" title="${esc(LOCKED_REASON)}"` : '';
    const secret = revealedSecrets.get(id) || '';
    const customThresholds = controls.thresholdsPct.filter((n) => !PRESET_THRESHOLDS.includes(n));
    const defaultCustom = !configured && controls.thresholdsPct.length === 0 ? '' : customThresholds.join(', ');
    const effectivePresets = configured ? new Set(controls.thresholdsPct) : new Set([80, 100]);

    const summaryHtml = configured
      ? `<p class="hint" style="margin:4px 0 0;">
          <code>${esc(controls.webhookUrl)}</code>
          ${controls.thresholdsPct.length ? ` · thresholds <strong>${esc(controls.thresholdsPct.map((n) => `${n}%`).join(', '))}</strong>` : ''}
          ${controls.secretSet ? ' <span class="key-pill">Secret set</span>' : ''}
        </p>`
      : '<p class="hint" style="margin:4px 0 0;">No spend-alert webhook configured.</p>';

    const secretHtml = secret
      ? `<div class="key-box key-secret-box" data-key-webhook-secret="${esc(id)}">
          <div class="lbl">Spend-alert signing secret · shown once</div>
          <div class="row" style="margin-top:6px;">
            <code data-key-webhook-secret-value="${esc(id)}">${esc(secret)}</code>
            <button class="btn ghost" type="button" data-key-secret-copy="${esc(id)}">Copy</button>
            <button class="btn ghost" type="button" data-key-secret-dismiss="${esc(id)}">Dismiss</button>
          </div>
          <p class="hint" style="margin:6px 0 0;">Store this HMAC signing secret now to verify webhook signatures from Malibu.</p>
        </div>`
      : '';

    return `
      <div class="key-control-section" data-webhook-section="${esc(id)}">
        <div class="key-control-head">
          <span class="key-control-title">Spend-alert webhook</span>
          <span class="key-meta-muted">${configured ? 'Enabled (once per period threshold)' : 'Off'}</span>
        </div>
        ${summaryHtml}
        ${secretHtml}
        <div class="row" data-webhook-actions="${esc(id)}">
          <button class="btn ghost" type="button" data-webhook-edit="${esc(id)}"${lockAttrs}>${configured ? 'Edit webhook' : 'Configure webhook'}</button>
          ${configured ? `<button class="btn ghost" type="button" data-webhook-rotate="${esc(id)}"${lockAttrs}>Rotate secret</button>
          <button class="btn ghost" type="button" data-webhook-remove="${esc(id)}"${lockAttrs}>Remove webhook</button>` : ''}
        </div>
        ${locked ? '' : `<form class="key-inline-form" data-webhook-form="${esc(id)}" data-webhook-was-masked="${controls.webhookMasked ? '1' : '0'}" hidden>
          <label class="key-form-field">
            <span>HTTPS Webhook URL</span>
            <input type="url" data-webhook-url="${esc(id)}" autocomplete="off" spellcheck="false" placeholder="https://example.com/hooks/malibu-key" value="${controls.webhookMasked ? '' : esc(controls.webhookUrl)}" />
          </label>
          <div class="key-thresholds-row">
            <span class="key-form-label">Alert thresholds (% of budget)</span>
            <div class="key-threshold-checks">
              ${PRESET_THRESHOLDS.map((pct) => `
                <label class="key-threshold-opt">
                  <input type="checkbox" data-webhook-preset="${pct}" ${effectivePresets.has(pct) ? 'checked' : ''} />
                  <span>${pct}%</span>
                </label>`).join('')}
            </div>
            <label class="key-form-field" style="margin-top:8px;">
              <span>Custom thresholds (optional, comma-separated 1-100)</span>
              <input type="text" data-webhook-thresholds-custom="${esc(id)}" autocomplete="off" placeholder="e.g. 25, 90" value="${esc(defaultCustom)}" />
            </label>
          </div>
          <p class="hint" style="margin:6px 0 0;">HTTPS on port 443 with a public host name. Leave URL empty and save to remove.</p>
          <div class="row">
            <button class="btn" type="submit">Save webhook</button>
            <button class="btn ghost" type="button" data-webhook-cancel="${esc(id)}">Cancel</button>
          </div>
        </form>`}
      </div>`;
  }

  function keyField(k, listed, budgets, locked, catalogIds) {
    const id = k.key_id || k.KeyID || k.id || '-';
    const prefix = k.key_prefix || k.prefix || k.KeyHashPrefix || k.key_hash_prefix || 'mp_…';
    const status = k.status || k.Status || (k.revoked_at || k.RevokedAt ? 'revoked' : 'active');
    const created = k.created_at || k.CreatedAt || '';
    const date = created ? new Date(created).toLocaleDateString() : '';
    const isLocal = isThisDeviceKey(listed || k, loadKey());
    const active = status === 'active';
    const controls = normalizeKeyControls(listed || k);
    // A restricted key may revoke only itself; other keys show a disabled
    // button explaining why (SPEC-052-R006).
    const canRevoke = !locked || isLocal;
    const revoke = !active
      ? ''
      : canRevoke
        ? `<button class="btn danger" type="button" data-revoke="${esc(id)}">Revoke</button>`
        : `<button class="btn danger" type="button" data-revoke-locked="${esc(id)}" disabled aria-disabled="true" title="${esc(LOCKED_REASON)}">Revoke</button>`;
    return `
      <div class="key-box" data-key-id="${esc(id)}">
        <div class="lbl" style="font-family:var(--font-mono);font-size:10px;letter-spacing:0.14em;text-transform:uppercase;color:var(--color-ink-3);margin-bottom:8px;">
          ${esc(prefix)} · ${esc(status)}${date ? ` · ${esc(date)}` : ''}${isLocal ? ' · this device' : ''}${controls.hasSafetyControl ? ' · restricted' : ''}
        </div>
        <code>${esc(id)}</code>
        ${active && budgets && listed
          ? `${budgetBlock(id, listed, controls, locked, revoke)}${modelsBlock(id, controls, locked, catalogIds)}${webhookBlock(id, controls, locked)}`
          : active && revoke
            ? `<div class="row">${revoke}</div>`
            : ''}
      </div>`;
  }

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
    refreshPoolSlots();
    disposeBanner?.refresh?.();
    const gen = ++renderGeneration;
    if (authMode() !== 'key') {
      revealedSecrets.clear();
      renderNoKey(signedOutRecovery);
      return;
    }
    try {
      const [usage, listed, modelsResp] = await Promise.all([
        getUsage(),
        listApiKeys().catch(() => null),
        listModels().catch(() => null),
      ]);
      if (disposed || gen !== renderGeneration) return;
      const kv = keysView(listed);
      const keys = Array.isArray(usage?.keys) && usage.keys.length ? usage.keys : kv.keys;
      const byId = new Map(kv.keys.map((k) => [k.key_id, k]));
      const catalogIds = Array.isArray(modelsResp?.data)
        ? modelsResp.data.map((m) => String(m?.id || '').trim()).filter((mid) => mid && !mid.startsWith('pool/'))
        : [];
      let html = `
        <div class="key-box">
          <div class="lbl" style="font-family:var(--font-mono);font-size:10px;letter-spacing:0.14em;text-transform:uppercase;color:var(--color-ink-3);margin-bottom:8px;">Active on this device</div>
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
          ? '<p class="hint" data-key-locked-hint style="margin-top:8px;">This key has safety controls (budget, model allowlist, or webhook), so rotating keys, changing policies, and revoking other keys are disabled. Sign in with Google, GitHub or a wallet to manage them.</p>'
          : '<p class="hint" style="margin-top:8px;">Rotating issues a new key and revokes the one used for this request.</p>'}`;
      if (keys.length) {
        html += '<div class="panel" style="margin-top:20px;"><h2>Account keys</h2>';
        if (kv.budgets) {
          html += kv.locked
            ? '<p class="hint">This key has active safety controls, so it cannot change policies or revoke other keys. Sign in with Google, GitHub or a wallet to manage them.</p>'
            : '<p class="hint">Configure USDC budgets with optional UTC daily/weekly/monthly resets, canonical model allowlists, and once-per-period spend-alert webhooks. Requests over budget fail with <code>key_budget_exceeded</code>; disallowed models fail with <code>model_not_allowed_for_key</code>. Keys with safety controls cannot be rotated.</p>';
        }
        for (const k of keys) {
          const id = k.key_id || k.KeyID || k.id;
          html += keyField(k, byId.get(id), kv.budgets, kv.locked, catalogIds);
        }
        html += '</div>';
      }
      html += `<div class="nav-links">
        <button type="button" class="linkish" data-workspace-link="dashboard">Dashboard</button>
        <button type="button" class="linkish" data-workspace-link="activity">Activity</button>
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
              const testedModel = res?.model || CANONICAL_SNIPPET_MODELS.smokeTest;
              ctaWrap.innerHTML = renderInsufficientBalanceCtaHtml({ model: testedModel, modelId: testedModel });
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

      let policyBusy = false;
      async function savePolicy(id, body, done, { via = 'policy', clearSecret = false } = {}) {
        if (policyBusy) return;
        policyBusy = true;
        const box = el.querySelector(`[data-key-id="${CSS.escape(id)}"]`);
        box?.querySelectorAll('button').forEach((b) => { b.disabled = true; });
        try {
          const fn = via === 'budget' ? setKeyBudget : updateKeyPolicy;
          const res = await fn(id, body);
          if (disposed || gen !== renderGeneration) return;
          if (clearSecret) {
            revealedSecrets.delete(id);
          } else if (res?.spend_alert_signing_secret) {
            revealedSecrets.set(id, String(res.spend_alert_signing_secret));
          }
          toast(done);
          render();
        } catch (e) {
          toast(assertNoFullKey(formatKeyPolicyError(e)), 'error');
          box?.querySelectorAll('button').forEach((b) => { b.disabled = false; });
        } finally {
          policyBusy = false;
        }
      }

      const bySelector = (attr, id) => el.querySelector(`[${attr}="${CSS.escape(id)}"]`);

      // ---- Budget & reset window ----
      el.querySelectorAll('[data-budget-edit]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.budgetEdit;
          const form = bySelector('data-budget-form', id);
          if (!form) return;
          form.hidden = false;
          bySelector('data-budget-actions', id).hidden = true;
          form.querySelector('input')?.focus();
        });
      });
      el.querySelectorAll('[data-budget-cancel]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.budgetCancel;
          bySelector('data-budget-form', id).hidden = true;
          bySelector('data-budget-actions', id).hidden = false;
        });
      });
      el.querySelectorAll('[data-budget-form]').forEach((form) => {
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const rawBudget = form.querySelector('input')?.value ?? '';
          const interval = form.querySelector('[data-budget-interval]')?.value || 'none';
          let patch;
          try {
            patch = buildKeyBudgetPatch({ budgetUsdc: rawBudget, interval });
          } catch (err) {
            toast(err.message, 'error');
            return;
          }
          const spent = Number(form.dataset.spent) || 0;
          if (patch.budget_credits != null && patch.budget_credits <= spent && !confirm(patch.budget_credits === 0
            ? 'A budget of $0 stops this key at once. Continue?'
            : 'This budget is at or below what the key has already spent, so it stops the key at once. Continue?')) return;
          savePolicy(form.dataset.budgetForm, patch, patch.budget_credits == null ? 'Budget removed.' : 'Budget saved.');
        });
      });
      el.querySelectorAll('[data-budget-reset]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (!confirm("Reset this key's spend to zero? Its budget stays.")) return;
          savePolicy(btn.dataset.budgetReset, { reset_spent: true }, 'Spend reset.', { via: 'budget' });
        });
      });
      el.querySelectorAll('[data-budget-remove]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (!confirm("Remove this key's budget? It will be able to spend your whole balance.")) return;
          savePolicy(btn.dataset.budgetRemove, { budget_credits: null, budget_interval: 'none', reset_spent: false }, 'Budget removed.');
        });
      });

      // ---- Model allowlist ----
      el.querySelectorAll('[data-models-edit]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.modelsEdit;
          const form = bySelector('data-models-form', id);
          if (!form) return;
          form.hidden = false;
          bySelector('data-models-actions', id).hidden = true;
          bySelector('data-models-filter', id)?.focus();
        });
      });
      el.querySelectorAll('[data-models-cancel]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.modelsCancel;
          bySelector('data-models-form', id).hidden = true;
          bySelector('data-models-actions', id).hidden = false;
        });
      });
      el.querySelectorAll('[data-models-filter]').forEach((input) => {
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') e.preventDefault();
        });
        input.addEventListener('input', () => {
          const id = input.dataset.modelsFilter;
          const q = input.value.trim().toLowerCase();
          const checklist = bySelector('data-models-checklist', id);
          checklist?.querySelectorAll('[data-model-option]').forEach((opt) => {
            opt.hidden = Boolean(q) && !opt.dataset.modelOption.includes(q);
          });
        });
      });
      el.querySelectorAll('[data-models-form]').forEach((form) => {
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const id = form.dataset.modelsForm;
          const checked = [...form.querySelectorAll('input[type="checkbox"]:checked')].map((b) => b.value);
          const customRaw = bySelector('data-models-custom', id)?.value || '';
          const custom = customRaw.split(',').map((s) => s.trim()).filter(Boolean);
          let patch;
          try {
            patch = buildKeyAllowedModelsPatch([...checked, ...custom]);
          } catch (err) {
            toast(err.message, 'error');
            return;
          }
          savePolicy(
            id,
            patch,
            patch.allowed_models.length ? 'Model allowlist saved.' : 'Model allowlist cleared.',
          );
        });
      });
      el.querySelectorAll('[data-models-clear]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (!confirm('Allow this key to call all catalog models?')) return;
          savePolicy(btn.dataset.modelsClear, { allowed_models: [] }, 'Model allowlist cleared.');
        });
      });

      // ---- Spend-alert webhook ----
      el.querySelectorAll('[data-webhook-edit]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.webhookEdit;
          const form = bySelector('data-webhook-form', id);
          if (!form) return;
          form.hidden = false;
          bySelector('data-webhook-actions', id).hidden = true;
          bySelector('data-webhook-url', id)?.focus();
        });
      });
      el.querySelectorAll('[data-webhook-cancel]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.webhookCancel;
          bySelector('data-webhook-form', id).hidden = true;
          bySelector('data-webhook-actions', id).hidden = false;
        });
      });
      el.querySelectorAll('[data-webhook-form]').forEach((form) => {
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          const id = form.dataset.webhookForm;
          const webhookUrl = bySelector('data-webhook-url', id)?.value || '';
          const wasMasked = form.dataset.webhookWasMasked === '1';
          if (wasMasked && !webhookUrl.trim()) {
            toast('Re-enter the full HTTPS webhook URL to update it, or click Remove webhook to clear it.', 'error');
            return;
          }
          const presetValues = [...form.querySelectorAll('[data-webhook-preset]:checked')].map((c) => c.dataset.webhookPreset);
          const customRaw = bySelector('data-webhook-thresholds-custom', id)?.value || '';
          let customParsed = [];
          try {
            customParsed = parseSpendAlertThresholds(customRaw);
          } catch (err) {
            toast(err.message, 'error');
            return;
          }
          let patch;
          try {
            patch = buildKeySpendAlertPatch({
              webhookUrl,
              thresholdsRaw: [...presetValues, ...customParsed],
            });
          } catch (err) {
            toast(err.message, 'error');
            return;
          }
          const clearing = patch.spend_alert_webhook_url === null;
          savePolicy(
            id,
            patch,
            clearing ? 'Spend-alert webhook removed.' : 'Spend-alert webhook saved.',
            { clearSecret: clearing },
          );
        });
      });
      el.querySelectorAll('[data-webhook-rotate]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (!confirm('Generate a new signing secret for this key webhook? The previous secret will stop matching.')) return;
          savePolicy(btn.dataset.webhookRotate, { rotate_spend_alert_secret: true }, 'New signing secret generated.');
        });
      });
      el.querySelectorAll('[data-webhook-remove]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (!confirm('Remove this key spend-alert webhook and its signing secret?')) return;
          savePolicy(
            btn.dataset.webhookRemove,
            { spend_alert_webhook_url: null, spend_alert_thresholds_pct: [] },
            'Spend-alert webhook removed.',
            { clearSecret: true },
          );
        });
      });
      el.querySelectorAll('[data-key-secret-copy]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.dataset.keySecretCopy;
          const val = bySelector('data-key-webhook-secret-value', id)?.textContent || '';
          if (!val) return;
          try {
            if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable');
            await navigator.clipboard.writeText(val);
            toast('Signing secret copied.');
          } catch {
            toast('Could not copy the signing secret.', 'error');
          }
        });
      });
      el.querySelectorAll('[data-key-secret-dismiss]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.keySecretDismiss;
          revealedSecrets.delete(id);
          const box = bySelector('data-key-webhook-secret', id);
          if (box) box.remove();
        });
      });

      // ---- Revoke ----
      el.querySelectorAll('[data-revoke]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const id = btn.dataset.revoke;
          if (!confirm(`Revoke key ${id}?`)) return;
          try {
            const result = await revokeApiKey(id);
            revealedSecrets.delete(id);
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
    revealedSecrets.clear();
    cancelPendingTest();
    disposeBanner();
    disposeQuickstart();
    disposeFallbackSort();
    disposeMigration();
    root.removeEventListener('click', onClick);
  };
}
