import * as dashboard from './views/dashboard.js';
import * as models from './views/models.js';
import * as balance from './views/balance.js';
import * as unlimited from './views/unlimited.js';
import { isUnlimitedDeepLink } from './views/unlimited-subscription.mjs';
import * as affiliates from './views/affiliates.js';
import * as partner from './views/partner.js';
import * as keys from './views/keys.js';
import * as activity from './views/activity.js';
import * as limits from './views/limits.js';
import * as settings from './views/settings.js';
import * as agentDocs from './views/agent-docs.js';
import * as team from './views/team.js';
import * as flop from './views/flop.js';
import * as earn from './views/earn.js';
import * as images from './views/images.js';
import * as videos from './views/videos.js';
import * as connect from './views/connect.js';
import * as tickets from './views/tickets.js';
import * as survey from './views/survey.js';
import { GROUPS, groupOf, railTarget, visibleTabs } from './workspace-groups.mjs';

const VIEWS = {
  dashboard,
  models,
  images,
  videos,
  unlimited,
  balance,
  affiliates,
  referrals: affiliates,
  partner,
  keys,
  activity,
  limits,
  settings,
  'agent-docs': agentDocs,
  team,
  flop,
  earn,
  connect,
  tickets,
  support: tickets,
  survey,
};

export function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

export function createWorkspace({
  panelEl,
  chatHeadEl,
  workspaceHeadEl,
  chatShellEl,
  workspacePaneEl,
  workspaceContentEl,
  workspaceTitleEl,
  workspaceTabsEl,
  closeBtnEl,
  railEl,
  toast,
  onSettingsSaved,
  openAccount,
  openSignIn,
  onAuthChanged,
  onPlanLoaded,
  onSelectModel,
  onViewChange,
}) {
  let activeView = null;
  let cleanup = null;
  const lastTab = {};

  function setRailActive(viewId) {
    const effective = railTarget(viewId);
    railEl?.querySelectorAll('[data-workspace]').forEach((item) => {
      if (item.hasAttribute('data-rail-nav-ignore')) return;
      const on = item.dataset.workspace === effective;
      item.classList.toggle('active', on);
      if (on) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    });
    if (effective !== 'chat') {
      railEl?.querySelectorAll('[data-recent] .item').forEach((item) => {
        item.classList.remove('active');
        item.removeAttribute('aria-current');
      });
    }
  }

  function renderTabs(viewId) {
    if (!workspaceTabsEl) return;
    const groupId = groupOf(viewId);
    if (!groupId) {
      workspaceTabsEl.hidden = true;
      workspaceTabsEl.innerHTML = '';
      return;
    }
    const current = viewId === 'referrals' ? 'affiliates' : viewId;
    workspaceTabsEl.setAttribute('aria-label', GROUPS[groupId].title);
    workspaceTabsEl.innerHTML = visibleTabs(groupId, current).map(([id, label]) => {
      const on = id === current;
      return `<button type="button" class="ws-tab${on ? ' active' : ''}" data-ws-tab="${esc(id)}"${on ? ' aria-current="page"' : ''}>${esc(label)}</button>`;
    }).join('');
    workspaceTabsEl.hidden = false;
  }

  function updateUrl(viewId) {
    const params = new URLSearchParams(location.search);
    if (viewId === 'chat') {
      params.set('view', 'chat');
    } else if (viewId && viewId !== 'dashboard') {
      params.set('view', viewId);
    } else {
      params.delete('view');
    }
    const qs = params.toString();
    const path = location.pathname;
    history.replaceState({}, '', qs ? `${path}?${qs}` : path);
  }

  function close() {
    if (cleanup) {
      cleanup();
      cleanup = null;
    }
    activeView = null;
    panelEl?.classList.remove('workspace-open');
    if (panelEl) delete panelEl.dataset.workspaceView;
    workspaceContentEl.innerHTML = '';
    renderTabs(null);
    setRailActive('chat');
    updateUrl('chat');
    onViewChange?.('chat');
  }

  function open(viewId) {
    if (viewId === 'chat' || !viewId) {
      close();
      return;
    }
    if (!VIEWS[viewId] && GROUPS[viewId]) {
      open(lastTab[viewId] || GROUPS[viewId].tabs[0][0]);
      return;
    }
    const mod = VIEWS[viewId];
    if (!mod) return;
    const groupId = groupOf(viewId);
    if (groupId) lastTab[groupId] = viewId;

    if (cleanup) {
      cleanup();
      cleanup = null;
    }

    activeView = viewId;
    panelEl?.classList.add('workspace-open');
    // CSS hides the Mac pool chip on views where it is off-topic (Earn).
    if (panelEl) panelEl.dataset.workspaceView = viewId;
    workspaceTitleEl.textContent = groupId ? GROUPS[groupId].title : (mod.title || viewId);
    workspaceContentEl.innerHTML = '';
    renderTabs(viewId);
    setRailActive(viewId);
    updateUrl(viewId);
    onViewChange?.(viewId);

    cleanup = mod.mount(workspaceContentEl, {
      navigate: (id, opts) => {
        if (id === 'chat') {
          if (opts?.model && onSelectModel) onSelectModel(opts.model);
          close();
        } else {
          open(id);
        }
        if (id === 'settings' && onSettingsSaved) onSettingsSaved();
      },
      esc,
      toast,
      openAccount,
      openSignIn,
      onAuthChanged,
      onPlanLoaded,
      selectModel: onSelectModel,
      onSettingsSaved,
    });
  }

  closeBtnEl?.addEventListener('click', () => close());

  workspaceTabsEl?.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-ws-tab]');
    if (tab && tab.dataset.wsTab !== activeView) open(tab.dataset.wsTab);
  });

  railEl?.querySelectorAll('[data-workspace]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const id = btn.dataset.workspace;
      if (id === 'chat') {
        close();
        return;
      }
      if (btn.hasAttribute('data-rail-unlimited') && btn.href) {
        try {
          const u = new URL(btn.href, location.origin);
          if (u.search) {
            const merged = new URLSearchParams(location.search);
            for (const k of ['mode', 'billing', 'payment', 'go', 'checkout']) merged.delete(k);
            u.searchParams.forEach((v, k) => merged.set(k, v));
            history.replaceState({}, '', `${location.pathname}?${merged.toString()}`);
          }
        } catch {}
      } else if (id !== 'unlimited') {
        try {
          const cleaned = new URLSearchParams(location.search);
          let changed = false;
          if (cleaned.get('plan')?.toLowerCase() === 'unlimited') { cleaned.delete('plan'); changed = true; }
          if (cleaned.get('mode')?.toLowerCase() === 'trial') { cleaned.delete('mode'); changed = true; }
          for (const k of ['billing', 'payment', 'go', 'checkout']) {
            if (cleaned.has(k)) { cleaned.delete(k); changed = true; }
          }
          if (cleaned.has('src') && (activeView === 'unlimited' || cleaned.get('src') === 'console-sidebar')) {
            cleaned.delete('src');
            changed = true;
          }
          if (changed) {
            const qs = cleaned.toString();
            history.replaceState({}, '', qs ? `${location.pathname}?${qs}` : location.pathname);
          }
        } catch {}
      }
      open(id);
    });
  });

  const params = new URLSearchParams(location.search);
  const viewParam = params.get('view');
  const wantsChat = viewParam === 'chat'
    || params.has('model')
    // `mode=trial` belongs to the Unlimited checkout, not chat.
    || (params.has('mode') && params.get('mode') !== 'trial')
    || params.has('demo')
    || params.get('embed') === '1';

  const initialUnlimitedDeepLink = isUnlimitedDeepLink(location.search);
  if (viewParam === 'balance' && initialUnlimitedDeepLink) open('unlimited');
  else if (viewParam && (VIEWS[viewParam] || GROUPS[viewParam])) open(viewParam);
  else if (wantsChat) close();
  else if (initialUnlimitedDeepLink) open('unlimited');
  else if (params.has('plan')) open('balance');
  else open('dashboard');

  return { open, close, activeView: () => activeView };
}
