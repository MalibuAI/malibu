/** Adapter that lets src/i18n/translate.mjs work on htmlparser2's tree. */
import { Text } from 'domhandler';

export const dom = {
  tag: (el) => el.name || '',
  isText: (node) => node.type === 'text',
  isElement: (node) => node.type === 'tag' || node.type === 'script' || node.type === 'style',
  text: (node) => node.data,
  children: (el) => [...el.children],
  attr: (el, name) => el.attribs?.[name] ?? null,
  setAttr: (el, name, value) => { el.attribs[name] = value; },
  createText: (value) => new Text(value),
  setChildren(el, nodes) {
    el.children = nodes;
    nodes.forEach((node, i) => {
      node.parent = el;
      node.prev = nodes[i - 1] || null;
      node.next = nodes[i + 1] || null;
    });
  },
};
