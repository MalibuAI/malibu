import { getRateCard, listModels } from './api.js';
import {
  DEFAULT_WHATS_NEW,
  LATEST_SEEN_STORAGE_KEY,
  SEEN_STORAGE_KEY,
  SNAPSHOT_STORAGE_KEY,
  buildWhatsNewFeed,
  interpretWhatsNewHref,
  loadLatestSeenId,
  loadSeenIds,
  loadSnapshot,
  renderWhatsNewList,
  saveLatestSeenId,
  saveSeenIds,
  saveSnapshot,
  unreadIds,
} from '../src/whats-new.mjs';

function publishedChangelog(payload) {
  const items = Array.isArray(payload) ? payload : payload?.items;
  if (!Array.isArray(items) || items.length === 0) return DEFAULT_WHATS_NEW;
  return payload;
}

async function loadJson(url) {
  const response = await fetch(url, { headers: { Accept: 'application/json' }, cache: 'no-cache' });
  if (!response.ok) return null;
  return response.json();
}

async function loadSources() {
  const [feed, models, rateCard, router] = await Promise.all([
    loadJson('/news.json').catch(() => null),
    listModels().catch(() => null),
    getRateCard().catch(() => null),
    loadJson('/v1/stats/router.json').catch(() => null),
  ]);
  const changelog = feed || (await loadJson('/whats-new.json').catch(() => null));
  return {
    changelog: publishedChangelog(changelog),
    models,
    rateCard,
    routerModels: Array.isArray(router?.models) ? router.models : null,
  };
}

export function mountWhatsNew({
  button,
  dot,
  root,
  list,
  closeBtn,
  backdrop,
  app,
  onOpenView,
  onSelectModel,
}) {
  if (!button || !root || !list) return () => {};
  let items = [];
  let open = false;
  let lastFocus = null;
  let refreshGen = 0;

  function markAllSeen(previouslySeen) {
    const seen = new Set(previouslySeen);
    for (const item of items) seen.add(item.id);
    saveSeenIds(localStorage, [...seen]);
    if (items[0]?.id) saveLatestSeenId(localStorage, items[0].id);
  }

  function paint(seenIds) {
    const seen = seenIds || loadSeenIds(localStorage);
    const unreadSet = new Set(unreadIds(items, seen));
    const latestId = items[0]?.id || null;
    const latestSeen = loadLatestSeenId(localStorage);
    if (latestId && latestSeen !== latestId && !seen.includes(latestId)) {
      unreadSet.add(latestId);
    }
    const unreadCount = unreadSet.size;
    list.innerHTML = renderWhatsNewList(items.map((item) => ({ ...item, unread: unreadSet.has(item.id) })));
    if (dot) dot.hidden = open || unreadCount === 0;
    button.setAttribute('aria-expanded', open ? 'true' : 'false');
    const count = open ? 0 : unreadCount;
    button.setAttribute('aria-label', count ? `What's new, ${count} unread` : "What's new");
  }

  async function refresh() {
    const gen = ++refreshGen;
    const sources = await loadSources();
    if (gen !== refreshGen) return;
    const built = buildWhatsNewFeed({
      changelog: sources.changelog,
      models: sources.models,
      routerModels: sources.routerModels,
      rateCard: sources.rateCard,
      snapshot: loadSnapshot(localStorage),
      now: new Date(),
    });
    items = built.items;
    if (built.nextSnapshot) saveSnapshot(localStorage, built.nextSnapshot);
    if (open) {
      const previouslySeen = loadSeenIds(localStorage);
      paint(previouslySeen);
      markAllSeen(previouslySeen);
      if (dot) dot.hidden = true;
      return;
    }
    paint();
  }

  function setOpen(next) {
    open = next;
    root.hidden = !open;
    root.classList.toggle('is-open', open);
    if (app) app.inert = open;
    document.body.dataset.whatsNewOpen = open ? 'true' : 'false';
    if (open) {
      const previouslySeen = loadSeenIds(localStorage);
      paint(previouslySeen);
      markAllSeen(previouslySeen);
      if (dot) dot.hidden = true;
      button.setAttribute('aria-label', "What's new");
      lastFocus = document.activeElement;
      closeBtn?.focus();
    } else {
      paint();
      if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus();
    }
  }

  function onButtonClick(event) {
    event.preventDefault();
    if (!open) refresh();
    setOpen(!open);
  }

  function onListClick(event) {
    const link = event.target.closest('a[data-feed-id]');
    if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    const action = interpretWhatsNewHref(link.getAttribute('href') || '');
    if (action.kind === 'external') return;
    event.preventDefault();
    setOpen(false);
    if (action.kind === 'model') onSelectModel?.(action.model, link.querySelector('.whats-new-title')?.textContent || action.model);
    else onOpenView?.(action.view);
  }

  function onKeydown(event) {
    if (!open) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = [...root.querySelectorAll('button, a[href]')];
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  button.addEventListener('click', onButtonClick);
  closeBtn?.addEventListener('click', () => setOpen(false));
  backdrop?.addEventListener('click', () => setOpen(false));
  list.addEventListener('click', onListClick);
  document.addEventListener('keydown', onKeydown, true);
  refresh();
  const timer = setInterval(refresh, 60_000);

  return () => {
    clearInterval(timer);
    button.removeEventListener('click', onButtonClick);
    list.removeEventListener('click', onListClick);
    document.removeEventListener('keydown', onKeydown, true);
    if (app) app.inert = false;
    delete document.body.dataset.whatsNewOpen;
  };
}

export { LATEST_SEEN_STORAGE_KEY, SEEN_STORAGE_KEY, SNAPSHOT_STORAGE_KEY };
