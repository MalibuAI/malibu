document.querySelectorAll('[data-copy-text]').forEach((btn) => {
  let timer = null;
  btn.addEventListener('click', async () => {
    const value = btn.getAttribute('data-copy-text') || '';
    if (!value) return;
    let copied = false;
    try {
      await navigator.clipboard.writeText(value);
      copied = true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = value;
      ta.setAttribute('readonly', '');
      document.body.appendChild(ta);
      try {
        ta.select();
        copied = Boolean(document.execCommand('copy'));
      } catch {
        copied = false;
      } finally {
        ta.remove();
      }
    }
    const orig = btn.dataset.origLabel || btn.textContent || 'Copy';
    btn.dataset.origLabel = orig;
    btn.classList.toggle('is-copied', copied);
    btn.textContent = copied ? 'Copied' : 'Copy failed';
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      btn.classList.remove('is-copied');
      btn.textContent = orig;
    }, 2000);
  });
});

document.querySelectorAll('[data-print-trust]').forEach((btn) => {
  btn.addEventListener('click', () => {
    window.print();
  });
});
