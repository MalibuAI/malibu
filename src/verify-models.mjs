// /verify/ "Live model verification" section: fetches /api/model-verify,
// checks every Ed25519 receipt in the browser and supports #<model> deep links.
import {
  normalizeSlug,
  verifyUrlFor,
  checkBundle,
  supportsEd25519,
  receiptChips,
  serviceSummary,
  formatUtc,
} from './model-verify.mjs';

const TONE_CLASS = { pass: 'is-pass', fail: 'is-fail', warn: 'is-warn', muted: 'is-info' };
const REASON_TEXT = {
  signer_key_mismatch: 'signed by a key other than the published signer',
  payload_sha256_mismatch: 'payload hash does not match',
  receipt_id_mismatch: 'receipt id does not match the payload hash',
  signature_invalid: 'signature does not verify',
  ed25519_unsupported: 'this browser cannot check Ed25519 signatures',
  webcrypto_unavailable: 'Web Crypto is unavailable here',
  issued_at_mismatch: 'issued_at does not match the payload',
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}

function flash(btn, text) {
  const label = btn.dataset.label || btn.textContent.trim();
  btn.dataset.label = label;
  btn.textContent = text;
  setTimeout(() => { btn.textContent = label; }, 1800);
}

async function copyText(btn, text) {
  try {
    await navigator.clipboard.writeText(text);
    flash(btn, 'Copied');
  } catch {
    flash(btn, 'Copy blocked');
  }
}

function setBadge(node, text, cls) {
  if (!node) return;
  node.textContent = text;
  node.className = `verify-badge ${cls}`;
}

function kv(label, value, mono = false) {
  const row = el('div', 'verify-kv');
  row.appendChild(el('div', 'verify-k', label));
  const v = el('div', 'verify-v');
  v.appendChild(mono ? el('code', 'verify-hex', value) : document.createTextNode(String(value)));
  row.appendChild(v);
  return row;
}

function checkGrid(payload) {
  const grid = el('div', 'kbf-checks');
  for (const chip of receiptChips(payload)) {
    const state = chip.ok === null ? 'is-info' : chip.ok ? 'is-pass' : 'is-fail';
    const cell = el('div', `kbf-check ${state}`);
    cell.appendChild(el('span', 'kbf-check-label', chip.label));
    cell.appendChild(el('span', 'kbf-check-value', chip.value));
    grid.appendChild(cell);
  }
  return grid;
}

function receiptBlock(receipt, sig, pinned, slug) {
  const wrap = el('div', 'kbf-receipt');
  const p = receipt.payload || {};
  const head = el('div', 'kbf-receipt-head');
  let sigText;
  let sigCls;
  if (sig?.valid && pinned) {
    sigText = 'Cryptographically Verified (Ed25519)';
    sigCls = 'is-pass';
  } else if (sig?.valid) {
    sigText = 'Valid signature, signer not pinned';
    sigCls = 'is-warn';
  } else {
    sigText = `Signature not verified: ${REASON_TEXT[sig?.reason] || sig?.reason || 'pending'}`;
    sigCls = sig?.reason === 'ed25519_unsupported' ? 'is-warn' : 'is-fail';
  }
  head.appendChild(el('span', `verify-badge ${sigCls}`, sigText));
  head.appendChild(el('span', `verify-badge ${p.verdict === 'PASS' ? 'is-pass' : 'is-fail'}`, `Verdict ${p.verdict || 'UNKNOWN'}`));
  wrap.appendChild(head);
  wrap.appendChild(checkGrid(p));

  const grid = el('div', 'verify-kv-grid');
  grid.appendChild(kv('Checked', formatUtc(p.issued_at)));
  grid.appendChild(kv('Expires', `${formatUtc(p.expires_at)}${sig?.expired ? ' (expired)' : ''}`));
  grid.appendChild(kv('Route', `${p.route_type || 'unknown'} · ${p.modality || 'text'}${p.tee_verified ? ' · TEE verified' : ''}`));
  if (p.violation_code) grid.appendChild(kv('Violation', p.violation_code));
  grid.appendChild(kv('Route fingerprint', p.route_fingerprint || 'none', true));
  grid.appendChild(kv('Receipt', receipt.receipt_id, true));
  grid.appendChild(kv('payload_sha256', receipt.payload_sha256, true));
  wrap.appendChild(grid);

  const actions = el('div', 'kbf-actions');
  const linkBtn = el('button', 'verify-btn verify-btn-sm', 'Copy direct link');
  linkBtn.type = 'button';
  linkBtn.addEventListener('click', () => copyText(linkBtn, verifyUrlFor(slug)));
  const jsonBtn = el('button', 'verify-btn verify-btn-sm', 'Copy signed receipt JSON');
  jsonBtn.type = 'button';
  jsonBtn.addEventListener('click', () => copyText(jsonBtn, JSON.stringify(receipt, null, 2)));
  actions.append(linkBtn, jsonBtn);
  wrap.appendChild(actions);
  return wrap;
}

function serviceCard(svc, check, now) {
  const summary = serviceSummary(svc, { now, genuine: check.genuine });
  const card = el('details', 'kbf-card');
  // No element id: a model slug must never shadow a page id. #<slug> links
  // resolve through data-slug in focusFromHash.
  card.dataset.slug = svc.service_slug;

  const head = el('summary', 'kbf-card-head');
  head.appendChild(el('span', 'kbf-card-name', svc.service_slug));
  const right = el('span', 'kbf-card-right');
  if (summary.checkedAt) right.appendChild(el('span', 'verify-meta', `Checked ${formatUtc(summary.checkedAt)}`));
  if (svc.receipts.length && svc.receipts.every(check.genuine)) right.appendChild(el('span', 'verify-badge is-pass', 'Ed25519 OK'));
  right.appendChild(el('span', `verify-badge ${TONE_CLASS[summary.tone]}`, summary.label));
  head.appendChild(right);
  card.appendChild(head);

  const body = el('div', 'kbf-card-body');
  body.appendChild(el('p', 'verify-note',
    `${svc.verified_routes} verified, ${svc.failing_routes} failing, ${svc.unverified_routes} not yet checked route${svc.unverified_routes === 1 ? '' : 's'}.`));
  if (!svc.receipts.length) {
    body.appendChild(el('div', 'verify-empty', 'No live signed receipt for this model yet.'));
  }
  for (const r of [...svc.receipts].sort((a, b) => b.issued_at - a.issued_at)) {
    body.appendChild(receiptBlock(r, check.result(r), check.pinned, svc.service_slug));
  }
  card.appendChild(body);
  return card;
}

const STATUS_ORDER = { VERIFIED: 0, DEGRADED: 1, QUARANTINED: 2, UNVERIFIED: 3 };

function focusFromHash({ smooth = true } = {}) {
  let slug = '';
  try {
    slug = normalizeSlug(decodeURIComponent(location.hash.slice(1)));
  } catch {
    return;
  }
  if (!slug) return;
  const card = document.querySelector(`.kbf-card[data-slug="${CSS.escape(slug)}"]`);
  if (!card) return;
  const filter = document.getElementById('kbf-filter');
  if (filter && filter.value) {
    filter.value = '';
    applyFilter('');
  }
  document.querySelectorAll('.kbf-card.is-target').forEach((c) => c.classList.remove('is-target'));
  card.open = true;
  card.classList.add('is-target');
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  card.scrollIntoView({ behavior: smooth && !reduce ? 'smooth' : 'auto', block: 'start' });
  card.querySelector('summary')?.focus({ preventScroll: true });
  holdAnchor(card);
}

// The TEE cards above load asynchronously and grow. Keep a deep-linked card
// in view while they settle, until the user scrolls or 5 seconds pass.
let releaseAnchor = null;
function holdAnchor(card) {
  releaseAnchor?.();
  if (typeof ResizeObserver === 'undefined') return;
  const target = document.getElementById('main-content') || document.body;
  let lastHeight = target.offsetHeight;
  const ro = new ResizeObserver(() => {
    if (target.offsetHeight === lastHeight) return;
    lastHeight = target.offsetHeight;
    card.scrollIntoView({ behavior: 'auto', block: 'start' });
  });
  const stop = () => {
    ro.disconnect();
    clearTimeout(timer);
    for (const ev of ['wheel', 'touchstart', 'keydown', 'pointerdown']) window.removeEventListener(ev, stop, true);
    releaseAnchor = null;
  };
  const timer = setTimeout(stop, 5000);
  for (const ev of ['wheel', 'touchstart', 'keydown', 'pointerdown']) window.addEventListener(ev, stop, { capture: true, passive: true });
  ro.observe(target);
  releaseAnchor = stop;
}

function applyFilter(q) {
  const needle = q.trim().toLowerCase();
  let shown = 0;
  document.querySelectorAll('.kbf-card').forEach((card) => {
    const hit = !needle || card.dataset.slug.includes(needle);
    card.hidden = !hit;
    if (hit) shown += 1;
  });
  const empty = document.getElementById('kbf-filter-empty');
  if (empty) empty.hidden = shown > 0;
}

let inFlight = null;

async function load() {
  const badge = document.getElementById('kbf-status-badge');
  const meta = document.getElementById('kbf-meta');
  const list = document.getElementById('kbf-list');
  const signerEl = document.getElementById('kbf-signer');
  if (!list) return;
  setBadge(badge, 'VERIFYING', 'is-pending');

  let bundle;
  try {
    const resp = await fetch('/api/model-verify', { headers: { Accept: 'application/json' }, cache: 'no-store', credentials: 'omit' });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    bundle = await resp.json();
  } catch (err) {
    setBadge(badge, 'UNAVAILABLE', 'is-warn');
    if (meta) meta.textContent = 'Receipts could not be loaded';
    list.replaceChildren(el('div', 'verify-empty', `Could not load /api/model-verify (${err?.message || 'network error'}). Try Re-check.`));
    return;
  }

  const now = Date.now();
  const signerKey = bundle?.signer?.public_key || '';
  const check = await checkBundle(bundle, { now });
  const valid = check.validCount;
  const canEd = await supportsEd25519();
  if (!canEd) setBadge(badge, 'BROWSER CANNOT CHECK', 'is-warn');
  else if (!check.count) setBadge(badge, 'NO RECEIPTS', 'is-warn');
  else if (valid !== check.count) setBadge(badge, `${check.count - valid} FAILED`, 'is-fail');
  else if (!check.pinned) setBadge(badge, 'SIGNER NOT PINNED', 'is-warn');
  else if (check.allExpired) setBadge(badge, 'RECEIPTS EXPIRED', 'is-warn');
  else setBadge(badge, 'ED25519 VERIFIED', 'is-pass');

  const agg = bundle.aggregate || {};
  if (meta) {
    const gen = Date.parse(bundle.generated_at);
    meta.textContent = [
      Number.isFinite(gen) ? `Generated ${formatUtc(gen)}` : null,
      `${(bundle.services || []).length} models`,
      `${valid}/${check.count} signatures checked in your browser`,
      `${agg.admitted_routes ?? 0} routes verified`,
    ].filter(Boolean).join(' · ');
  }

  if (signerEl) {
    signerEl.replaceChildren(
      kv('Signer key id', bundle.signer?.key_id || 'unknown', true),
      kv('Ed25519 public key', signerKey || 'missing', true),
      kv('Pinned in this page', check.pinned ? 'yes, matches verify-signers.mjs' : 'no, so receipts are not shown as verified'),
    );
  }

  const services = [...(bundle.services || [])].sort((a, b) =>
    (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9) || a.service_slug.localeCompare(b.service_slug));
  const frag = document.createDocumentFragment();
  for (const svc of services) frag.appendChild(serviceCard(svc, check, now));
  const empty = el('div', 'verify-empty', 'No model matches that search.');
  empty.id = 'kbf-filter-empty';
  empty.hidden = true;
  frag.appendChild(empty);
  list.replaceChildren(frag);
  applyFilter(document.getElementById('kbf-filter')?.value || '');
  focusFromHash();
}

function refresh() {
  if (inFlight) return inFlight;
  const btn = document.getElementById('kbf-refresh-btn');
  if (btn) btn.disabled = true;
  inFlight = load().finally(() => {
    inFlight = null;
    if (btn) btn.disabled = false;
  });
  return inFlight;
}

document.getElementById('kbf-refresh-btn')?.addEventListener('click', refresh);
document.getElementById('kbf-filter')?.addEventListener('input', (ev) => applyFilter(ev.target.value));
window.addEventListener('hashchange', () => focusFromHash());
refresh();
