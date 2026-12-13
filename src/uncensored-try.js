const boot = async () => {
  if (typeof document === 'undefined' || !document.querySelector('[data-instant-try]')) {
    return null;
  }
  const [{ authMode, chatStream, loadKey }, { initUncensoredTry }] = await Promise.all([
    import('../console/api.js'),
    import('./uncensored-try-helpers.mjs'),
  ]);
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
