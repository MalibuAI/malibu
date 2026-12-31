/** Loaded by src/nav.js on Portuguese pages only. */
import { startRuntime } from '../i18n/runtime.mjs';
import locale from './locale.mjs';
import dict from './text.json';

export const start = () => startRuntime({ ...locale, dict });
