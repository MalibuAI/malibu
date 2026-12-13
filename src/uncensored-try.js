import { authMode, chatStream, loadKey } from '../console/api.js';
import { initUncensoredTry } from './uncensored-try-helpers.mjs';

const boot = () => initUncensoredTry({
  streamFn: chatStream,
  getAuthMode: authMode,
  loadApiKey: loadKey,
});

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
}
