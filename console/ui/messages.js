import { createActivityDots } from './activity.js';
import { icon } from './icons.js';

export function renderToolCards(container, toolCalls, { showDots = true, variant } = {}) {
  if (!container) return;
  const inMarker = variant === 'marker' || container.classList.contains('marker-body');
  container.replaceChildren();
  container.className = inMarker ? 'marker-body tool-cards' : 'msg-content tool-cards';
  for (const tc of toolCalls || []) {
    const name = tc.function?.name || 'tool';
    const args = tc.function?.arguments || '{}';
    const card = document.createElement('details');
    card.className = 'tool-card';
    card.open = true;
    const summary = document.createElement('summary');
    // The name comes from the model's tool call, so it is set as text, never as HTML.
    summary.innerHTML = `${icon('wrench')}<span class="tool-name"></span>${icon('chevronDown', 10)}`;
    summary.querySelector('.tool-name').textContent = String(name);
    const pre = document.createElement('pre');
    pre.className = 'tool-args';
    try {
      pre.textContent = JSON.stringify(JSON.parse(args), null, 2);
    } catch {
      pre.textContent = args;
    }
    card.append(summary, pre);
    container.appendChild(card);
  }
  if (showDots && !inMarker) {
    container.appendChild(createActivityDots('activity-dots sm'));
  }
}

export function attachMessageActions(footerEl, { content, onCopy, onRegenerate }) {
  if (!footerEl || footerEl.querySelector('.msg-actions')) return;
  const row = document.createElement('div');
  row.className = 'msg-actions';

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'msg-action';
  copyBtn.title = 'Copy';
  copyBtn.innerHTML = icon('copy', 12);
  copyBtn.addEventListener('click', () => onCopy?.(content));

  const regenBtn = document.createElement('button');
  regenBtn.type = 'button';
  regenBtn.className = 'msg-action';
  regenBtn.title = 'Regenerate';
  regenBtn.innerHTML = icon('regenerate', 12);
  regenBtn.addEventListener('click', () => onRegenerate?.());

  row.append(copyBtn, regenBtn);
  footerEl.appendChild(row);
}

export function updateChatCrumb({ crumbEl, titleEl, title, visible }) {
  if (titleEl) titleEl.textContent = title || 'New chat';
  if (crumbEl) crumbEl.hidden = !visible;
}
