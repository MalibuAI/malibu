import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(new URL('../console/ui/messages.js', import.meta.url), 'utf8');

// Minimal stand-in for the DOM pieces renderToolCards touches.
function fakeElement(tag) {
  const el = {
    tag,
    children: [],
    className: '',
    textContent: '',
    _html: '',
    _named: {},
    classList: { contains: () => false },
    set innerHTML(value) {
      el._html = String(value);
      el._named = {};
    },
    get innerHTML() {
      return el._html;
    },
    querySelector(selector) {
      if (!el._html.includes(`class="${selector.slice(1)}"`)) return null;
      el._named[selector] ||= fakeElement('span');
      return el._named[selector];
    },
    append(...nodes) {
      el.children.push(...nodes);
    },
    appendChild(node) {
      el.children.push(node);
      return node;
    },
    replaceChildren() {
      el.children = [];
    },
  };
  return el;
}

function loadRenderToolCards() {
  const body = source
    .split('\n')
    .filter((line) => !line.startsWith('import '))
    .join('\n')
    .replaceAll('export ', '');
  const document = { createElement: fakeElement };
  return Function(
    'document',
    'icon',
    'createActivityDots',
    `${body}\nreturn renderToolCards;`,
  )(document, () => '<svg></svg>', () => fakeElement('span'));
}

test('tool card shows the tool name as text, not markup', () => {
  const renderToolCards = loadRenderToolCards();
  const container = fakeElement('div');
  const name = '<img src=x onerror=alert(1)>';

  renderToolCards(container, [{ function: { name, arguments: '{}' } }], { showDots: false });

  const card = container.children[0];
  const summary = card.children[0];
  assert.ok(!summary.innerHTML.includes(name), 'the name must not be part of the HTML string');
  assert.ok(!summary.innerHTML.includes('onerror'));
  assert.equal(summary.querySelector('.tool-name').textContent, name);
});

test('tool card falls back to a generic label when the name is missing', () => {
  const renderToolCards = loadRenderToolCards();
  const container = fakeElement('div');

  renderToolCards(container, [{ function: {} }], { showDots: false });

  const summary = container.children[0].children[0];
  assert.equal(summary.querySelector('.tool-name').textContent, 'tool');
});
