import { bindCopyButtons, bindRowNavigation } from './pricing-row-actions.mjs';

const boot = async () => {
  if (typeof document === 'undefined') return null;
  const hasTry = Boolean(document.querySelector('[data-instant-try]'));
  const hasTabs = Boolean(document.querySelector('[data-uhub-tabs]'));
  if (document.querySelector('[data-live-uncensored-table]')) {
    bindCopyButtons();
    bindRowNavigation();
  }
  if (document.querySelector('[data-token-mix], [data-ml-verify]')) {
    import('./model-landing.mjs').then((m) => m.initModelLanding(document)).catch(() => {});
  }
  if (!hasTry && !hasTabs) {
    return null;
  }
  const [{ authMode, chatStream, loadKey }, { initHubQuickstart, initUncensoredTry }] = await Promise.all([
    import('../console/api.js'),
    import('./uncensored-try-helpers.mjs'),
  ]);
  if (hasTabs) {
    initHubQuickstart();
  }
  if (!hasTry) return null;
  return initUncensoredTry({
    streamFn: chatStream,
    getAuthMode: authMode,
    loadApiKey: loadKey,
  });
};

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { boot().catch(() => {}); });
  } else {
    boot().catch(() => {});
  }
}
