import * as dashboard from './views/dashboard.js';
import * as models from './views/models.js';
import * as balance from './views/balance.js';
import * as affiliates from './views/affiliates.js';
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

const VIEWS = {
  dashboard,
  models,
  images,
  videos,
  balance,
  affiliates,
  referrals: affiliates,
  keys,
  activity,
  limits,
  settings,
  'agent-docs': agentDocs,
  team,
  flop,
  earn,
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
  closeBtnEl,
  railEl,
  toast,
  onSettingsSaved,
  openAccount,
  openSignIn,
  onAuthChanged,
  onSelectModel,
}) {
  let activeView = null;
  let cleanup = null;

  function setRailActive(viewId) {
    const effective = viewId || 'chat';
    railEl?.querySelectorAll('[data-workspace]').forEach((item) => {
      item.classList.toggle('active', item.dataset.workspace === effective);
    });
  }

  function updateUrl(viewId) {
    const params = new URLSearchParams(location.search);
    const thread = params.get('thread');
    if (viewId === 'chat') {
      params.set('view', 'chat');
    } else if (viewId && viewId !== 'dashboard') {
      params.set('view', viewId);
    } else {
      params.delete('view');
    }
    const qs = params.toString();
    const path = location.pathname;
    history.replaceState({}, '', qs ? `${path}?${qs}` : path + (thread ? `?thread=${thread}` : ''));
  }

  function close() {
    if (cleanup) {
      cleanup();
      cleanup = null;
    }
    activeView = null;
    panelEl?.classList.remove('workspace-open');
    workspaceContentEl.innerHTML = '';
    setRailActive('chat');
    updateUrl('chat');
  }

  function open(viewId) {
    if (viewId === 'chat' || !viewId) {
      close();
      return;
    }
    const mod = VIEWS[viewId];
    if (!mod) return;

    if (cleanup) {
      cleanup();
      cleanup = null;
    }

    activeView = viewId;
    panelEl?.classList.add('workspace-open');
    workspaceTitleEl.textContent = mod.title || viewId;
    workspaceContentEl.innerHTML = '';
    setRailActive(viewId);
    updateUrl(viewId);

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
      selectModel: onSelectModel,
    });
  }

  closeBtnEl?.addEventListener('click', () => close());

  railEl?.querySelectorAll('[data-workspace]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const id = btn.dataset.workspace;
      if (id === 'chat') {
        close();
        return;
      }
      open(id);
    });
  });

  const params = new URLSearchParams(location.search);
  const viewParam = params.get('view');
  const wantsChat = viewParam === 'chat'
    || params.has('model')
    || params.has('q')
    || params.has('mode')
    || params.has('thread')
    || params.has('demo')
    || params.get('embed') === '1';

  if (viewParam && VIEWS[viewParam]) open(viewParam);
  else if (wantsChat) close();
  else if (params.has('plan')) open('balance');
  else open('dashboard');

  return { open, close, activeView: () => activeView };
}
