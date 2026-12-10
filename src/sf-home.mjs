// Storefront homepage: quickstart code tabs (Python / Agent signup).
function initQuickstartTabs() {
  const root = document.querySelector('[data-sf-tabs]');
  if (!root) return;
  const tabs = [...root.querySelectorAll('[data-sf-tab]')];
  const panels = [...root.querySelectorAll('[data-sf-panel]')];
  const copy = root.querySelector('.sf-copy');

  const select = (tab, focus = false) => {
    const id = tab.dataset.sfTab;
    tabs.forEach((t) => {
      const on = t === tab;
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      t.tabIndex = on ? 0 : -1;
    });
    panels.forEach((p) => { p.hidden = p.dataset.sfPanel !== id; });
    const value = copy?.getAttribute(`data-copy-${id}`);
    if (copy && value) copy.setAttribute('data-copy-id', value);
    if (focus) tab.focus();
  };

  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(tab));
    tab.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
      select(next, true);
    });
  });
}

initQuickstartTabs();
