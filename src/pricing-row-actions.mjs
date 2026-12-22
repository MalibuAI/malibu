// Click handling for pricing table rows (renderPricingRow in models-data.mjs):
// the copy-model-ID button and row-wide navigation to the model page.

export function bindCopyButtons() {
  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-copy-id]');
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    const value = btn.getAttribute('data-copy-id');
    if (!value) return;
    const label = btn.querySelector('.copy-label');
    if (label && !btn.dataset.copyOrigLabel) {
      btn.dataset.copyOrigLabel = label.textContent || 'Copy model ID';
    }
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = value;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    btn.classList.add('is-copied');
    if (label) label.textContent = 'Copied';
    setTimeout(() => {
      btn.classList.remove('is-copied');
      if (label) label.textContent = btn.dataset.copyOrigLabel || 'Copy model ID';
    }, 1600);
  });
}

export function bindRowNavigation() {
  document.addEventListener('click', (e) => {
    const row = e.target.closest('tr[data-model-href]');
    if (!row) return;
    if (e.target.closest('a, button, [data-copy-id], input, select')) return;
    const selection = window.getSelection?.();
    if (selection && String(selection).trim().length > 0) return;
    const href = row.dataset.modelHref;
    if (!href) return;
    if (e.metaKey || e.ctrlKey) window.open(href, '_blank', 'noopener');
    else window.location.assign(href);
  });
}
