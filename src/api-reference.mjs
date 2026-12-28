// Copy buttons on /api-reference/.
for (const button of document.querySelectorAll('[data-copy]')) {
  button.addEventListener('click', async () => {
    const source = document.getElementById(button.dataset.copy);
    try {
      await navigator.clipboard.writeText(source.textContent.trim());
      button.textContent = 'Copied';
    } catch {
      getSelection().selectAllChildren(source);
      button.textContent = document.execCommand('copy') ? 'Copied' : 'Selected';
    }
    document.getElementById('copy-status').textContent = button.textContent === 'Copied' ? 'Copied' : 'Text selected, not copied';
    setTimeout(() => { button.textContent = 'Copy'; }, 1600);
  });
}
