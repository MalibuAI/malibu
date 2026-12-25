// "Model machine (Hop 2)" card on /verify: checks a Hop-2 evidence bundle in
// the browser (src/verify-hop2.mjs) from a deep link, a pasted digest, a
// pasted or uploaded evidence file, or a pasted app receipt summary.
import { verifyHop2Evidence, HOP2_STATUS, MAX_EVIDENCE_BYTES } from './verify-hop2.mjs';
import { parseEvidenceDigest, parseEvidenceParam, EVIDENCE_PATH_PREFIX } from './verify-hop2-link.mjs';
import { parseReceipt, compareReceipt, receiptUncheckedFields } from './verify-hop2-receipt.mjs';
import { badgeFor, receiptRowView } from './verify-hop2-view.mjs';

const API_ORIGIN = 'https://api.malibu.tech';
const RELAY = '/api/tee-collateral';
const MAX_RELAY_BYTES = 8 * 1024 * 1024;

const $ = (id) => document.getElementById(id);

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = String(text);
  return e;
}

function setBadge(text, cls) {
  const b = $('hop2-status-badge');
  if (!b) return;
  b.textContent = text;
  b.className = `verify-badge ${cls}`;
}

function setSummary(text) {
  const s = $('hop2-summary');
  if (s) s.textContent = text;
}

const HEX_RE = /^(?:sha256:)?[0-9a-f]{16,}$/i;
function kv(pairs) {
  const grid = el('div', 'verify-kv-grid');
  for (const [k, v] of pairs) {
    const row = el('div', 'verify-kv');
    row.appendChild(el('div', 'verify-k', k));
    const val = el('div', 'verify-v');
    if (HEX_RE.test(String(v))) val.appendChild(el('code', 'verify-hex', v));
    else val.textContent = String(v);
    row.appendChild(val);
    grid.appendChild(row);
  }
  return grid;
}

function checkRow(c) {
  const state = c.passed ? 'is-pass' : c.advisory ? 'is-warn' : 'is-fail';
  const row = el('div', `verify-check-row ${state}`);
  row.appendChild(el('span', 'verify-check-pill', c.pill || (c.passed ? 'PASS' : c.advisory ? 'NOT CHECKED' : 'FAIL')));
  row.appendChild(el('span', 'verify-check-name', c.name));
  row.appendChild(el('span', 'verify-check-detail', c.detail || ''));
  return row;
}

async function readBounded(resp, maxBytes) {
  const len = Number(resp.headers.get('content-length'));
  if (Number.isFinite(len) && len > maxBytes) throw new Error(`response exceeds ${maxBytes} bytes`);
  const reader = resp.body?.getReader?.();
  if (!reader) {
    const buf = new Uint8Array(await resp.arrayBuffer());
    if (buf.byteLength > maxBytes) throw new Error(`response exceeds ${maxBytes} bytes`);
    return buf;
  }
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      reader.cancel().catch(() => {});
      throw new Error(`response exceeds ${maxBytes} bytes`);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

/** Fetches the evidence from api.malibu.tech. The key goes only there, in a header. */
async function fetchEvidence(digest, apiKey) {
  let resp;
  try {
    resp = await fetch(`${API_ORIGIN}${EVIDENCE_PATH_PREFIX}sha256:${digest}`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${apiKey}` },
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
    });
  } catch {
    throw new Error('could not reach api.malibu.tech from this page (the browser or network blocked the request); download the evidence with the command below and choose the file');
  }
  if (resp.status === 401 || resp.status === 403) throw new Error('api.malibu.tech refused the API key');
  if (resp.status === 404) throw new Error('api.malibu.tech has no evidence with this digest (bundles are kept for a limited time)');
  if (resp.status !== 200) throw new Error(`api.malibu.tech returned HTTP ${resp.status}`);
  return readBounded(resp, MAX_EVIDENCE_BYTES);
}

const b64 = (s) => {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};

async function relay(query) {
  try {
    const resp = await fetch(`${RELAY}?${query}`, { headers: { Accept: 'application/json' }, credentials: 'omit' });
    if (resp.status !== 200) return null;
    const data = JSON.parse(new TextDecoder().decode(await readBounded(resp, MAX_RELAY_BYTES)));
    return data?.status === 'OK' ? data : null;
  } catch {
    return null;
  }
}

/** NVIDIA's JWKS and root CRL, through the same-origin relay (checked here, not trusted). */
async function nvidiaSources(fresh = false) {
  const d = await relay(fresh ? 'source=nvidia&fresh=1' : 'source=nvidia');
  try {
    return d ? { jwks: b64(d.jwks_base64), nrasRootCRL: b64(d.root_crl_base64) } : { jwks: null, nrasRootCRL: null };
  } catch {
    return { jwks: null, nrasRootCRL: null };
  }
}

/** Intel collateral for one platform, through the relay (signature-checked here). */
async function intelCollateral(fmspc, ca) {
  const d = await relay(`source=intel&fmspc=${encodeURIComponent(fmspc)}&ca=${encodeURIComponent(ca)}`);
  if (!d) return null;
  try {
    return {
      tcbInfo: b64(d.tcb_info_base64),
      tcbInfoIssuerChain: decodeURIComponent(d.tcb_info_issuer_chain),
      qeIdentity: b64(d.qe_identity_base64),
      qeIdentityIssuerChain: decodeURIComponent(d.qe_identity_issuer_chain),
      pckCRL: b64(d.pck_crl_base64),
      rootCRL: b64(d.root_crl_base64),
    };
  } catch {
    return null;
  }
}

let receipt = null;

function renderResult(r, source) {
  const out = $('hop2-output');
  if (!out) return;
  out.replaceChildren();
  const [text, cls] = badgeFor(r);
  setBadge(text, cls);
  const from = source ? ` Evidence from ${source}.` : '';
  setSummary(r.status === HOP2_STATUS.INVALID ? `Verification failed: ${r.reasons.join('; ')}.${from}` : `Checked in your browser with Web Crypto.${from} What this proves, and no more:`);

  const claims = el('ul', 'verify-steps');
  for (const line of r.claims || []) claims.appendChild(el('li', '', line));
  out.appendChild(claims);

  if (r.expired && !r.as_of_evidence_time) {
    out.appendChild(el('p', 'verify-note', 'This evidence has expired. Tick "Check as of when the evidence was issued" to check that it was genuine when it was made.'));
  }

  const rows = [['Evidence', `sha256:${r.evidence_sha256}`]];
  if (r.layout) rows.push(['Layout', r.layout === 'workload' ? 'workload (container image digest bound)' : 'legacy (hardware and end-to-end key bound; no image digest)']);
  if (r.policy_sha256) rows.push(['Policy hash', r.policy_sha256]);
  if (r.instance_id) rows.push(['Instance', r.instance_id]);
  if (r.verified_at) rows.push(['Evidence window', `${r.verified_at} to ${r.expires_at}`]);
  if (r.gpu_host) {
    rows.push(['GPU host MRTD', r.gpu_host.mrtd]);
    r.gpu_host.rtmr.forEach((v, i) => rows.push([`GPU host RTMR${i}`, v]));
    rows.push(['Measurements pinned', r.measurements_pinned ? 'yes' : 'no (no published reference values yet)']);
  }
  if (r.spki_sha256) rows.push(['Bound key (spki_sha256)', r.spki_sha256]);
  if (r.layout === 'workload') {
    rows.push(['Image digest', `sha256:${r.image_digest_reported}`]);
    rows.push(['Image digest status', r.image_digest_pinned ? 'bound and pinned' : 'reported by the GPU host, not independently measured']);
  }
  if (r.tcb) {
    rows.push(['GPU host Intel TCB', r.tcb.state === 'appraised' ? `${r.tcb.status} (computed in this browser)` : r.tcb.state === 'rejected' ? `refused: ${r.tcb.status}` : 'not checked']);
    if (r.tcb.advisoryIDs?.length) rows.push(['Intel advisories', r.tcb.advisoryIDs.join(', ')]);
  }
  if (r.gpu_host) rows.push(['GPUs bound to host', r.gpus_bound_to_host ? 'yes' : 'not yet (they share the nonce only)']);
  out.appendChild(kv(rows));

  if (Array.isArray(r.gpus) && r.gpus.length) {
    out.appendChild(el('div', 'verify-subhead', `Attested GPUs (${r.gpus.length})`));
    out.appendChild(kv(r.gpus.map((g) => [g.name, `${g.hwModel} · driver ${g.driver || 'n/a'} · measurements ${g.measres} · debug ${g.dbgstat} · secure boot on`])));
  }

  out.appendChild(el('div', 'verify-subhead', 'Checks'));
  for (const c of r.checks) out.appendChild(checkRow(c));

  if (receipt?.digest && receipt.digest === r.evidence_sha256) {
    const cmp = compareReceipt(receipt.receipt, r);
    if (cmp.length) {
      out.appendChild(el('div', 'verify-subhead', r.status === HOP2_STATUS.VERIFIED ? 'Receipt claims against this evidence' : 'Receipt claims against this evidence (not fully verified)'));
      for (const row of cmp) out.appendChild(checkRow({ name: row.field, ...receiptRowView(row, r.status) }));
    }
    out.appendChild(el('div', 'verify-subhead', 'Receipt fields not verified here'));
    const ul = el('ul', 'verify-steps');
    for (const f of receiptUncheckedFields(receipt.receipt)) ul.appendChild(el('li', '', f));
    out.appendChild(ul);
  }
}

let running = false;
async function onSubmit(ev) {
  ev.preventDefault();
  if (running) return;
  const out = $('hop2-output');
  const digest = parseEvidenceDigest(($('hop2-digest')?.value || '').trim());
  if (!digest) {
    setBadge('NEEDS A DIGEST', 'is-warn');
    setSummary('Enter the evidence digest as sha256: followed by 64 lowercase hex characters.');
    out?.replaceChildren();
    return;
  }
  const file = $('hop2-evidence-file')?.files?.[0];
  const pasted = $('hop2-evidence-text')?.value || '';
  const apiKey = ($('hop2-api-key')?.value || '').trim();
  const asOf = Boolean($('hop2-as-of')?.checked);
  running = true;
  const btn = $('hop2-verify-btn');
  if (btn) btn.disabled = true;
  setBadge('VERIFYING', 'is-pending');
  setSummary('Reading the evidence and checking it in your browser.');
  out?.replaceChildren();
  try {
    let raw;
    let source;
    try {
      if (file) {
        if (file.size > MAX_EVIDENCE_BYTES) throw new Error('the file is larger than 1 MiB');
        raw = new Uint8Array(await file.arrayBuffer());
        source = `the chosen file (${file.name})`;
      } else if (pasted) {
        raw = new TextEncoder().encode(pasted);
        source = 'the pasted JSON';
      } else if (apiKey) {
        raw = await fetchEvidence(digest, apiKey);
        source = 'api.malibu.tech';
      } else {
        setBadge('NEEDS THE EVIDENCE', 'is-warn');
        setSummary($('hop2-api-key')
          ? 'The evidence endpoint needs a Malibu API key. Enter your key, or download the evidence with the command below and choose the file.'
          : 'Choose the downloaded evidence file or paste it, or open malibu.tech/verify to fetch it with a Malibu API key.');
        return;
      }
    } catch (err) {
      setBadge('NOT VERIFIED · SOURCE UNAVAILABLE', 'is-warn');
      setSummary(`Could not read the evidence: ${err?.message || err}.`);
      return;
    }
    let result = await verifyHop2Evidence(raw, digest, { ...(await nvidiaSources()), collateral: intelCollateral }, { nowMs: Date.now(), asOfEvidenceTime: asOf });
    if (result.nvidia_stale) {
      // An unknown kid or an out-of-window root CRL may be a stale cached copy: check once more with fresh ones.
      result = await verifyHop2Evidence(raw, digest, { ...(await nvidiaSources(true)), collateral: intelCollateral }, { nowMs: Date.now(), asOfEvidenceTime: asOf });
    }
    if (pasted && !file && result.checks[0]?.name === 'evidence_digest' && !result.checks[0].passed) {
      result.reasons.push('pasted text must be the exact bytes served; choosing the downloaded file avoids copy changes');
    }
    renderResult(result, source);
  } finally {
    running = false;
    if (btn) btn.disabled = false;
  }
}

function onReceipt() {
  const out = $('hop2-receipt-output');
  const text = $('hop2-receipt')?.value || '';
  const p = parseReceipt(text);
  out?.replaceChildren();
  if (p.error) {
    receipt = null;
    out?.appendChild(checkRow({ name: 'receipt', passed: false, detail: p.error }));
    return;
  }
  receipt = p;
  if (!p.digest) {
    out?.appendChild(el('p', 'verify-note', 'This receipt names no Hop-2 evidence: by its own account, the model machine was not verified for that reply. There is nothing for this card to check.'));
  } else {
    const input = $('hop2-digest');
    if (input) input.value = `sha256:${p.digest}`;
    out?.appendChild(el('p', 'verify-note', 'Evidence digest taken from the receipt. Only the evidence it names is verified; the receipt’s other fields are claims by the device that wrote it and are compared after verification.'));
  }
  for (const problem of p.problems) out?.appendChild(checkRow({ name: 'receipt', passed: false, advisory: true, detail: problem }));
}

function updateCurl() {
  const code = $('hop2-curl-text');
  if (!code) return;
  const digest = parseEvidenceDigest(($('hop2-digest')?.value || '').trim()) || '<64 hex>';
  code.textContent = `curl -sf -H "Authorization: Bearer $MALIBU_API_KEY" ${API_ORIGIN}${EVIDENCE_PATH_PREFIX}sha256:${digest} -o malibu-evidence.json`;
}

function init() {
  const form = $('hop2-form');
  if (!form) return;
  const link = parseEvidenceParam(window.location.search);
  if (link.digest) {
    $('hop2-digest').value = `sha256:${link.digest}`;
    setBadge('EVIDENCE LINKED', 'is-pending');
    setSummary($('hop2-api-key')
      ? 'This link names one evidence bundle. Enter your Malibu API key, or download it with the command below and choose the file, then verify.'
      : 'This link names one evidence bundle. Download it with the command below and choose the file, or open malibu.tech/verify to fetch it with a Malibu API key.');
  } else if (link.error) {
    setBadge('BAD LINK', 'is-fail');
    setSummary(link.error);
  }
  updateCurl();
  form.addEventListener('submit', onSubmit);
  // One evidence source at a time: choosing a file clears pasted JSON and vice versa.
  const fileInput = $('hop2-evidence-file');
  const textInput = $('hop2-evidence-text');
  fileInput?.addEventListener('change', () => {
    if (fileInput.files?.length && textInput) textInput.value = '';
  });
  textInput?.addEventListener('input', () => {
    if (textInput.value && fileInput) fileInput.value = '';
  });
  $('hop2-digest')?.addEventListener('input', updateCurl);
  $('hop2-receipt-btn')?.addEventListener('click', () => {
    onReceipt();
    updateCurl();
  });
  const copyBtn = $('hop2-copy-curl-btn');
  copyBtn?.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('hop2-curl-text').textContent);
      copyBtn.textContent = 'Copied';
    } catch {
      copyBtn.textContent = 'Select and copy';
    }
    setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1800);
  });
}

init();
