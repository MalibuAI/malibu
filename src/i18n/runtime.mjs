/**
 * Keeps translated pages translated after load. Page scripts write English
 * (prices, tier cards, announcements), so every change is translated before
 * the browser paints it. src/nav.js starts this on translated pages only.
 */
import { translateTree } from './translate.mjs';

const dom = {
  tag: (el) => el.localName || '',
  isText: (node) => node.nodeType === 3,
  isElement: (node) => node.nodeType === 1,
  text: (node) => node.data,
  children: (el) => [...el.childNodes],
  attr: (el, name) => el.getAttribute(name),
  setAttr: (el, name, value) => el.setAttribute(name, value),
  createText: (value) => document.createTextNode(value),
  setChildren: (el, nodes) => el.replaceChildren(...nodes),
};

// Support messages are a conversation, not page text.
const SKIP = '[data-support-chat], .support-chat, .support-chat-drawer, script, style, svg, code, pre, textarea, [translate="no"], [data-conversation]';

export function startRuntime(lang, root = document.body) {
  const translate = (el) => {
    if (el?.isConnected && !el.closest(SKIP)) translateTree(el, lang, dom);
  };
  translate(root);
  const observer = new MutationObserver((changes) => {
    const targets = new Set(changes.map((c) => (c.target.nodeType === 1 ? c.target : c.target.parentElement)));
    targets.forEach(translate);
    observer.takeRecords(); // our own writes, or this never settles
  });
  observer.observe(root, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['aria-label', 'title', 'data-label', 'href'],
  });
}
