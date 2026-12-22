/**
 * Creates an API key without a sign-in and shows it once. That key is the only
 * way to its balance and cannot be recovered, so the dialog stays open until
 * the person says they saved it.
 */
export const CREATE_KEY_LABEL = 'Create API key without signing in';

/** Dialog HTML. `hasCurrentKey`: this browser already uses another account. */
export function renderNoLoginKeyHtml({ hasCurrentKey = false } = {}) {
  return `<div class="modal-head"><h2 id="key-once-title">Save your API key now</h2></div>
    <p><strong>This key is the only way to reach the money you add to it.</strong> We can't recover it if you lose it. Clearing your browser data removes it from this browser.</p>
    <div class="key-box"><code data-key-once translate="no"></code></div>
    <div class="actions"><button class="btn primary" type="button" data-key-copy>Copy key</button></div>
    <p class="key-once-status" role="status" data-key-status></p>
    ${hasCurrentKey ? `<p>This key belongs to a new, empty account. Using it here signs this browser out of your current account. If you also created your current key without signing in, save that one first.</p>` : ''}
    <label class="key-once-check"><input type="checkbox" data-key-saved /> <span>I saved this key somewhere safe</span></label>
    <div class="actions">
      <button class="btn ${hasCurrentKey ? 'ghost' : 'primary'}" type="button" data-key-use disabled>${hasCurrentKey ? 'Switch to this key' : 'Continue'}</button>
      ${hasCurrentKey ? '<button class="btn ghost" type="button" data-key-keep>Stay on my current account</button>' : ''}
    </div>
    <p class="key-once-foot">Want an account you can get back into? Sign in with Google, GitHub or a wallet instead.</p>`;
}

/** Shows the key. Resolves 'use' or, only with a current key, 'keep'. */
export function showNoLoginKey(apiKey, { hasCurrentKey = false, doc = document } = {}) {
  return new Promise((resolve) => {
    const dialog = doc.createElement('dialog');
    dialog.className = 'modal key-once';
    dialog.setAttribute('aria-labelledby', 'key-once-title');
    dialog.innerHTML = renderNoLoginKeyHtml({ hasCurrentKey });
    const $ = (name) => dialog.querySelector(`[data-key-${name}]`);
    $('once').textContent = apiKey;
    const finish = (choice) => {
      dialog.close();
      dialog.remove();
      resolve(choice);
    };
    $('copy').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(apiKey);
        $('status').textContent = 'Copied. Paste it into a password manager or another safe place.';
      } catch {
        $('status').textContent = 'Could not copy. Select the key above and copy it yourself.';
      }
    });
    $('saved').addEventListener('change', (e) => { $('use').disabled = !e.target.checked; });
    $('use').addEventListener('click', () => finish('use'));
    $('keep')?.addEventListener('click', () => finish('keep'));
    // Esc must not skip the warning.
    dialog.addEventListener('cancel', (e) => {
      e.preventDefault();
      if (hasCurrentKey) finish('keep');
    });
    dialog.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !hasCurrentKey) e.preventDefault(); });
    doc.body.append(dialog);
    dialog.showModal();
  });
}

/**
 * Creates the key, stores it and waits for the person to save it. With another
 * key already in this browser, it is replaced only if they choose to switch.
 * Resolves 'use' or 'keep'; throws if the key could not be created or stored.
 */
export async function createNoLoginKey({ create, save, hasCurrentKey, show = showNoLoginKey }) {
  const res = await create();
  const apiKey = res?.api_key || res?.key || '';
  if (!apiKey) throw new Error('Could not create an API key. Please try again.');
  // Stored first when there is nothing to replace, so a reload keeps the key.
  const stored = hasCurrentKey ? null : save(apiKey);
  const choice = await show(apiKey, { hasCurrentKey });
  if (choice === 'keep') return choice;
  if (!(stored ?? save(apiKey))) throw new Error('This browser could not store the key. Sign in with "Paste an API key" to use the one you saved.');
  return choice;
}
