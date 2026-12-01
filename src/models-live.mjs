// Browser refresh for the prerendered model grid, model cards and developer
// snippets. The build already put real rows in the HTML; this swaps in the
// current routability feed so "live" matches the network right now.
import {
  renderHomeModelRows,
  renderModelCards,
  renderSnippetPanels,
  snippetModelId,
} from './models-data.mjs';

const ROUTABILITY_URL = '/v1/stats/routability';
const RATE_CARD_URL = '/v1/rate-card';
const POLL_MS = 60000;

async function getJson(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return res.json();
}

function setHtml(selector, html) {
  document.querySelectorAll(selector).forEach((el) => { el.innerHTML = html; });
}

function setText(selector, text) {
  document.querySelectorAll(selector).forEach((el) => { el.textContent = text; });
}

function currentDevTab() {
  return document.querySelector('[data-dev-tab][aria-selected="true"]')?.dataset.devTab || 'curl';
}

function showDevTab(name) {
  document.querySelectorAll('[data-dev-tab]').forEach((btn) => {
    btn.setAttribute('aria-selected', btn.dataset.devTab === name ? 'true' : 'false');
  });
  document.querySelectorAll('[data-dev-panel]').forEach((panel) => {
    panel.hidden = panel.dataset.devPanel !== name;
  });
}

let rateCardCache = null;

async function refresh() {
  let routability;
  try {
    routability = await getJson(ROUTABILITY_URL);
  } catch {
    return; // keep the prerendered rows
  }
  if (!rateCardCache) {
    try { rateCardCache = await getJson(RATE_CARD_URL); } catch { /* prices stay as rendered */ }
  }
  if (!rateCardCache) return;

  setHtml('[data-live-home-models]', renderHomeModelRows(routability, rateCardCache));
  setHtml('[data-live-model-cards]', renderModelCards(routability, rateCardCache));
  setText('[data-live-models-asof]', 'Live from the routability feed. Updates every minute.');

  if (document.querySelector('[data-live-dev-snippets]')) {
    const tab = currentDevTab();
    const modelId = snippetModelId(routability);
    setHtml('[data-live-dev-snippets]', renderSnippetPanels(modelId));
    setText('[data-live-dev-model-id]', modelId);
    showDevTab(tab);
  }
}

function bindDevBlock() {
  document.querySelectorAll('[data-dev-tab]').forEach((btn) => {
    btn.addEventListener('click', () => showDevTab(btn.dataset.devTab));
  });
  document.querySelectorAll('[data-dev-copy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const panel = document.querySelector('[data-dev-panel]:not([hidden])');
      if (!panel) return;
      try {
        await navigator.clipboard.writeText(panel.textContent);
        btn.textContent = 'Copied';
      } catch {
        btn.textContent = 'Select and copy';
      }
      setTimeout(() => { btn.textContent = 'Copy'; }, 1800);
    });
  });
}

bindDevBlock();
refresh();
setInterval(() => { if (!document.hidden) refresh(); }, POLL_MS);
