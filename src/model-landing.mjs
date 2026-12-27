// Browser side of the model landing pages and the /uncensored/ hub calculator:
// the token-mix sliders and the live signed-receipt labels.
import { computeTokenMix, formatMixUsd, mixRowKey, normalizeMix } from './token-mix.mjs';
import { candidateSlugs, checkBundle, serviceSummary } from './model-verify.mjs';

// `labels` maps a row key to the label cell the build rendered (or the page's
// translation replaced), so a repaint keeps it instead of writing English.
function rowNode(doc, row, labels, pillTemplate = '') {
  const tr = doc.createElement('tr');
  tr.className = `ml-mix-row ml-mix-row--${row.kind}`;
  tr.dataset.mixKey = mixRowKey(row);
  let th = labels.get(tr.dataset.mixKey);
  if (!th) {
    th = doc.createElement('th');
    th.scope = 'row';
    th.textContent = row.label;
    if (row.note) {
      const note = doc.createElement('span');
      note.className = 'ml-mix-note';
      note.textContent = row.note;
      th.append(note);
    }
    labels.set(tr.dataset.mixKey, th);
  }
  const td = doc.createElement('td');
  td.className = 'ml-mix-cost';
  td.textContent = formatMixUsd(row.cost);
  if (row.kind === 'bench' && row.savingPct > 0) {
    const pill = doc.createElement('span');
    pill.className = 'ml-mix-save';
    pill.textContent = /\d+%/.test(pillTemplate)
      ? pillTemplate.replace(/\d+%/, `${row.savingPct}%`)
      : `Malibu is ${row.savingPct}% less`;
    td.append(' ', pill);
  }
  tr.append(th, td);
  return tr;
}

/** Binds one calculator section. Returns its repaint function, or null. */
export function initTokenMix(root, { doc = root?.ownerDocument } = {}) {
  if (!root || root.dataset.bound === 'true') return null;
  const dataEl = root.querySelector('[data-token-mix-data]');
  let data;
  try {
    data = JSON.parse(dataEl?.textContent || 'null');
  } catch {
    return null;
  }
  if (!data?.models?.length) return null;
  root.dataset.bound = 'true';
  const select = root.querySelector('[data-mix-model]');
  const inputs = [...root.querySelectorAll('[data-mix-input]')];
  const tbody = root.querySelector('[data-mix-rows]');
  const labels = new Map();
  for (const tr of tbody?.querySelectorAll?.('tr[data-mix-key]') || []) {
    const th = tr.querySelector('th');
    if (th) labels.set(tr.dataset.mixKey, th);
  }
  // A translated pill keeps its wording; only the number changes.
  const pillTemplate = tbody?.querySelector?.('.ml-mix-save')?.textContent || '';

  const paint = () => {
    const mix = normalizeMix(Object.fromEntries(inputs.map((el) => [el.dataset.mixInput, el.value])));
    for (const el of inputs) {
      const out = root.querySelector(`[data-mix-output="${el.dataset.mixInput}"]`);
      if (out) out.textContent = `${mix[el.dataset.mixInput].toLocaleString('en-US')}M`;
    }
    const result = computeTokenMix(data, select?.value || data.models[0].id, mix);
    if (tbody) tbody.replaceChildren(...result.rows.map((row) => rowNode(doc, row, labels, pillTemplate)));
  };
  for (const el of inputs) el.addEventListener('input', paint);
  select?.addEventListener('change', paint);
  paint();
  return paint;
}

const TONE_CLASS = { pass: 'is-pass', fail: 'is-fail', warn: 'is-warn', muted: 'is-muted' };

/**
 * Fills each [data-ml-verify] link with the route's receipt status, checking
 * the Ed25519 signature in the browser like /verify/ does. The link keeps its
 * static text when the feed is down or has no receipt.
 */
export async function initVerifyBadges(doc, { fetchFn = globalThis.fetch } = {}) {
  const links = [...doc.querySelectorAll('[data-ml-verify]')];
  if (!links.length || typeof fetchFn !== 'function') return;
  const cache = new Map();
  const load = (slug) => {
    if (!cache.has(slug)) {
      cache.set(slug, fetchFn(`/api/model-verify?model=${encodeURIComponent(slug)}`, {
        headers: { Accept: 'application/json' },
        credentials: 'omit',
      }).then((r) => (r.ok ? r.json() : null)).catch(() => null));
    }
    return cache.get(slug);
  };
  await Promise.all(links.map(async (link) => {
    for (const slug of candidateSlugs(link.dataset.mlVerify)) {
      const data = await load(slug);
      const svc = data?.services?.find?.((s) => s.service_slug === slug);
      if (!svc) continue;
      const check = await checkBundle(data);
      const sum = serviceSummary(svc, { genuine: check.genuine });
      const label = link.querySelector('[data-ml-verify-label]');
      if (label) label.textContent = sum.label;
      link.classList.add(TONE_CLASS[sum.tone] || 'is-muted');
      link.href = `/verify/#${encodeURIComponent(slug)}`;
      return;
    }
  }));
}

export function initModelLanding(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc) return;
  for (const root of doc.querySelectorAll('[data-token-mix]')) initTokenMix(root, { doc });
  initVerifyBadges(doc).catch(() => {});
}
