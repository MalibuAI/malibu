/** Closes the Resources menu (scripts/lib/resources-menu.mjs) on an outside click, a chosen link or Escape. */
export function initResourcesMenu(doc = document) {
  const menu = doc.querySelector('[data-resources-menu]');
  if (!menu) return;
  doc.addEventListener('click', (e) => {
    if (!menu.contains(e.target) || e.target.closest?.('a')) menu.open = false;
  });
  doc.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !menu.open) return;
    menu.open = false;
    menu.querySelector('summary').focus();
  });
}
