import {
  verifyAttestationBundle,
  verifyEventLog,
  parseAttestationBundle,
  hexToBytes,
  bytesToHex,
} from './verify-tee.mjs';
import {
  buildVerifyAppComposeCommand,
  buildCliVerifyCommand,
  crossCheckRelease,
  MALIBU_CORE_REPO,
  MALIBU_COMPOSE_PATH,
  MALIBU_STANDBY_COMPOSE_PATH,
} from './tee-reference.mjs';
import { summarizeVerification, limitationLines, BADGE } from './verify-summary.mjs';

const BADGE_FAILED = BADGE.FAILED;

const GITHUB_REPO_PREFIX = `https://github.com/${MALIBU_CORE_REPO}/`;
const API_ORIGIN = 'https://api.malibu.tech';
const MAX_KEYS_BYTES = 64 * 1024;
const MAX_ATTESTATION_BYTES = 1024 * 1024;
const NOT_REPORTED = 'not reported';

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function makeEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = String(text);
  return el;
}

function makeGitHubLink(href, label) {
  if (typeof href !== 'string' || !href.startsWith(GITHUB_REPO_PREFIX)) {
    return makeEl('span', '', label);
  }
  const a = makeEl('a', 'verify-kv-link', label);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}

function makeCheckRow(passed, name, detail, advisory = false) {
  const state = passed ? 'is-pass' : advisory ? 'is-warn' : 'is-fail';
  const row = makeEl('div', `verify-check-row ${state}`);
  row.appendChild(makeEl('span', 'verify-check-pill', passed ? 'PASS' : advisory ? 'ADVISORY' : 'FAIL'));
  row.appendChild(makeEl('span', 'verify-check-name', name));
  row.appendChild(makeEl('span', 'verify-check-detail', detail || ''));
  return row;
}

function renderChecks(container, checks) {
  if (!container) return;
  container.replaceChildren();
  if (!Array.isArray(checks) || checks.length === 0) {
    container.appendChild(makeEl('div', 'verify-empty', 'No checks recorded yet.'));
    return;
  }
  for (const c of checks) {
    container.appendChild(makeCheckRow(c.passed === true, c.name, c.detail, c.advisory === true));
  }
}

// Hex and hashes get the monospace, break-anywhere style; prose does not.
const HEX_VALUE_RE = /^(?:sha256:)?[0-9a-f]{16,}$/i;

function renderKVFields(container, pairs) {
  if (!container) return;
  container.replaceChildren();
  for (const [k, v] of pairs) {
    const kv = makeEl('div', 'verify-kv');
    kv.appendChild(makeEl('div', 'verify-k', k));
    const valEl = makeEl('div', 'verify-v');
    if (v instanceof Node) {
      valEl.appendChild(v);
    } else if (HEX_VALUE_RE.test(String(v))) {
      valEl.appendChild(makeEl('code', 'verify-hex', v));
    } else {
      valEl.textContent = String(v);
    }
    kv.appendChild(valEl);
    container.appendChild(kv);
  }
}

/** Sets text; only hex values get the monospace break-anywhere style. */
function setValue(el, text) {
  if (!el) return;
  el.textContent = text;
  el.className = HEX_VALUE_RE.test(text) ? 'verify-hex' : '';
}

function setBadge(el, [text, cls]) {
  if (!el) return;
  el.textContent = text;
  el.className = `verify-badge ${cls}`;
}

/** The five static pins hardcoded in the page (RTMR3 is never one of them). */
function readStaticPins() {
  const read = (id) => (document.getElementById(id)?.textContent || '').trim().toLowerCase();
  return {
    mrtd: read('ref-mrtd'),
    rtmr0: read('ref-rtmr0'),
    rtmr1: read('ref-rtmr1'),
    rtmr2: read('ref-rtmr2'),
    confinement_hash: read('ref-confinement-hash'),
  };
}

function pinOptions(pins) {
  return {
    expectedMRTD: pins.mrtd,
    expectedRTMR: [pins.rtmr0, pins.rtmr1, pins.rtmr2],
    expectedConfinementHash: pins.confinement_hash,
    requireAttested: true,
    requireRAMOnlyKey: true,
  };
}

/**
 * Verifies keys + bundle bytes with the static pins, then replays the event
 * log against the DCAP-verified measurements. Shared by live and offline runs.
 */
async function verifyAll(keysBytes, bundleInput, opts) {
  const result = await verifyAttestationBundle(keysBytes, bundleInput, opts);
  let bundle = null;
  if (typeof bundleInput === 'string' || bundleInput instanceof Uint8Array) {
    bundle = parseAttestationBundle(bundleInput).bundle || null;
  }
  let eventLog = null;
  if (result.quote_signature_verified && typeof bundle?.event_log === 'string' && bundle.event_log) {
    eventLog = await verifyEventLog(bundle.event_log, result.tdx_measurements);
  }
  return { result, eventLog, bundle };
}

// ---------------------------------------------------------------------------
// Live attestation
// ---------------------------------------------------------------------------

async function fetchExact(url, accept, maxBytes) {
  const resp = await fetch(url, {
    headers: { Accept: accept },
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
  });
  if (resp.status !== 200) throw new Error(`${url} returned HTTP ${resp.status}`);
  const ct = String(resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (ct !== accept) throw new Error(`${url} returned Content-Type ${ct || 'none'}`);
  const bytes = new Uint8Array(await resp.arrayBuffer());
  if (bytes.byteLength > maxBytes) throw new Error(`${url} body exceeds ${maxBytes} bytes`);
  return bytes;
}

/**
 * Fetches the served key and bundle straight from api.malibu.tech (CORS allows
 * malibu.tech and www.malibu.tech). Preview hosts and strict networks fall
 * back to the same-origin relay, which forwards the bytes unchanged.
 */
async function fetchLiveBytes() {
  let directError = '';
  try {
    const [keys, bundle] = await Promise.all([
      fetchExact(`${API_ORIGIN}/.well-known/hpke-keys`, 'application/ohttp-keys', MAX_KEYS_BYTES),
      fetchExact(`${API_ORIGIN}/v1/ehbp/attestation`, 'application/json', MAX_ATTESTATION_BYTES),
    ]);
    return { keys, bundle, source: 'direct', origin: API_ORIGIN, checkedAt: new Date().toISOString() };
  } catch (err) {
    directError = err?.message || 'blocked by the browser';
  }
  const resp = await fetch('/api/tee-attestation', { headers: { Accept: 'application/json' }, cache: 'no-store' });
  if (!resp.ok) throw new Error(`relay returned HTTP ${resp.status}`);
  const data = await resp.json();
  if (data.status === 'UNAVAILABLE' || typeof data.bundle_base64 !== 'string' || typeof data.ohttp_keys_base64 !== 'string') {
    return { unavailable: true, detail: data.detail, checkedAt: data.checked_at, directError };
  }
  return {
    keys: base64ToBytes(data.ohttp_keys_base64),
    bundle: base64ToBytes(data.bundle_base64),
    source: 'relay',
    origin: data.origin || API_ORIGIN,
    checkedAt: data.checked_at,
    directError,
  };
}

let live = null;

function sourceText(fetched) {
  if (fetched.source === 'direct') return `fetched by your browser directly from ${fetched.origin}`;
  return `relayed unchanged by malibu.tech/api/tee-attestation from ${fetched.origin} (direct fetch failed: ${fetched.directError})`;
}

function updateLiveReleaseIdentity(state, fallbackText) {
  const rtmr3El = document.getElementById('live-release-rtmr3');
  const mrconfigEl = document.getElementById('live-release-mrconfigid');
  const composeHashEl = document.getElementById('live-release-compose-hash');
  const copyBtn = document.getElementById('copy-live-rtmr3-btn');
  const copyComposeBtn = document.getElementById('copy-live-compose-hash-btn');
  const m = state?.result?.quote_signature_verified ? state.result.tdx_measurements : null;

  setValue(rtmr3El, m?.rtmr3 || fallbackText);
  setValue(mrconfigEl, m?.mrconfigid || fallbackText);
  if (copyBtn) copyBtn.disabled = !m?.rtmr3;
  const composeHash = state?.eventLog?.valid ? state.eventLog.compose_hash : '';
  setValue(composeHashEl, composeHash
    || (m ? (state?.eventLog ? 'Event log did not verify; no compose_hash shown' : 'Bundle has no event log') : fallbackText));
  if (copyComposeBtn) copyComposeBtn.disabled = !composeHash;
}

async function loadLiveAttestation() {
  const badgeEl = document.getElementById('live-status-badge');
  const summaryEl = document.getElementById('live-status-summary');
  const fieldsEl = document.getElementById('live-binding-fields');
  const checksEl = document.getElementById('live-checks-list');
  const checkedEl = document.getElementById('live-checked-at');
  const loadBtn = document.getElementById('load-live-offline-btn');

  setBadge(badgeEl, ['VERIFYING', 'is-pending']);
  live = null;
  if (loadBtn) loadBtn.disabled = true;
  // Clear the previous run so stale values never sit next to a new badge.
  if (summaryEl) summaryEl.textContent = 'Fetching and verifying the live quote.';
  if (fieldsEl) fieldsEl.replaceChildren();
  if (checksEl) checksEl.replaceChildren();
  updateLiveReleaseIdentity(null, 'Waiting for the live quote');

  let fetched;
  try {
    fetched = await fetchLiveBytes();
  } catch {
    fetched = { unavailable: true };
  }
  if (fetched.unavailable) {
    setBadge(badgeEl, ['UNAVAILABLE', 'is-warn']);
    if (checkedEl) checkedEl.textContent = fetched.checkedAt ? `Checked ${new Date(fetched.checkedAt).toLocaleString()}` : 'Not checked';
    if (summaryEl) summaryEl.textContent = fetched.detail || 'Could not reach api.malibu.tech or the malibu.tech relay. The offline verifier below still works with a saved bundle.';
    if (fieldsEl) fieldsEl.replaceChildren();
    renderChecks(checksEl, null);
    updateLiveReleaseIdentity(null, 'Live quote unavailable');
    return;
  }

  const pins = readStaticPins();
  let verified;
  try {
    verified = await verifyAll(fetched.keys, fetched.bundle, pinOptions(pins));
  } catch (err) {
    // Keep the fetched bytes so they can still be loaded into the offline form.
    live = { ...fetched, bundleBytes: fetched.bundle, result: null, eventLog: null, bundle: null, pins };
    setBadge(badgeEl, BADGE_FAILED);
    if (summaryEl) summaryEl.textContent = `Verification failed: ${err?.message || err}`;
    if (loadBtn) loadBtn.disabled = false;
    return;
  }
  const { result, eventLog, bundle } = verified;
  live = { ...fetched, bundleBytes: fetched.bundle, result, eventLog, bundle, pins };

  const checkedAt = new Date(fetched.checkedAt || Date.now());
  if (checkedEl) checkedEl.textContent = `Checked ${(Number.isNaN(checkedAt.getTime()) ? new Date() : checkedAt).toLocaleString()} · bytes ${sourceText(fetched)}`;
  setBadge(badgeEl, summarizeVerification(result, eventLog));
  if (summaryEl) {
    const failures = [...(result.reasons || []), ...(eventLog?.reasons || [])];
    summaryEl.textContent = failures.length
      ? `Verification failed: ${failures.join('; ')}`
      : [
          result.quote_signature_verified
            ? 'Your browser checked the Intel DCAP quote, the key binding in report_data, the five pins below and the event log replay with Web Crypto.'
            : `Every required check passed for ${fetched.origin}.`,
          ...limitationLines(result, eventLog),
        ].join(' ');
  }
  renderKVFields(fieldsEl, [
    ['Boundary', result.boundary || 'unknown'],
    ['EHBP key ID', result.key_id || NOT_REPORTED],
    ['RAM-only HPKE key', result.ram_only_key ? 'yes (ephemeral)' : 'no'],
    ['TCB status', result.tcb_status || NOT_REPORTED],
    ['SHA256(ohttp-keys)', result.ohttp_keys_sha256 || NOT_REPORTED],
    ['report_data', result.report_data_hex || NOT_REPORTED],
    ['Confinement hash', result.confinement_hash || 'unset (zeroed)'],
    ['binary_zdr_proof_sha256', typeof bundle?.binary_zdr_proof_sha256 === 'string' && bundle.binary_zdr_proof_sha256 ? bundle.binary_zdr_proof_sha256 : NOT_REPORTED],
    ...measurementRows(result.tdx_measurements),
  ]);
  renderChecks(checksEl, [...result.checks, ...(eventLog?.checks || [])]);
  updateLiveReleaseIdentity(live, 'Requires a DCAP-verified live quote');
  if (loadBtn) loadBtn.disabled = false;
}

function measurementRows(m) {
  if (!m) return [];
  const rows = [
    ['MRTD', m.mrtd],
    ['RTMR0', m.rtmr0],
    ['RTMR1', m.rtmr1],
    ['RTMR2', m.rtmr2],
    ['RTMR3', m.rtmr3],
  ];
  if (m.mrconfigid) rows.push(['MRCONFIGID', m.mrconfigid]);
  rows.push(['TD attributes', m.td_attributes]);
  return rows;
}

// ---------------------------------------------------------------------------
// Release compose provenance
// ---------------------------------------------------------------------------

let reference = null;

async function loadReleaseProvenance() {
  const fieldsEl = document.getElementById('release-compose-fields');
  const metaEl = document.getElementById('release-provenance-meta');
  const cmdEl = document.getElementById('compose-cmd-text');
  const standbyCmdEl = document.getElementById('compose-standby-cmd-text');
  if (!fieldsEl) return;
  reference = null;

  const fallbackComposeUrl = `${GITHUB_REPO_PREFIX}blob/main/${MALIBU_COMPOSE_PATH}`;
  try {
    const resp = await fetch('/api/tee-reference', { headers: { Accept: 'application/json' } });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();

    if (data.status !== 'OK') {
      renderKVFields(fieldsEl, [
        ['Compose file', makeGitHubLink(fallbackComposeUrl, `${MALIBU_CORE_REPO}/${MALIBU_COMPOSE_PATH} (main)`)],
        ['Status', data.detail || 'Release compose provenance is temporarily unavailable.'],
      ]);
      return;
    }
    reference = data;

    if (metaEl) {
      const parts = [MALIBU_CORE_REPO, data.standby ? 'prod and standby compose' : MALIBU_COMPOSE_PATH];
      if (data.compose_commit_date) parts.push(`updated ${new Date(data.compose_commit_date).toLocaleDateString()}`);
      metaEl.textContent = parts.join(' · ');
    }
    if (cmdEl) cmdEl.textContent = buildVerifyAppComposeCommand();
    if (standbyCmdEl) standbyCmdEl.textContent = buildVerifyAppComposeCommand(null, 'standby');

    const rows = [
      [
        'Commit that last changed prod compose',
        data.compose_commit_sha && data.compose_commit_url
          ? makeGitHubLink(data.compose_commit_url, data.compose_commit_sha)
          : makeGitHubLink(data.compose_file_url || fallbackComposeUrl, `${MALIBU_COMPOSE_PATH} on main`),
      ],
      ['Prod compose file', makeGitHubLink(data.compose_file_url || fallbackComposeUrl, `${MALIBU_COMPOSE_PATH} (${data.pin_state || 'unpinned'})`)],
      ['docker-compose.prod.yaml SHA-256 (not compose_hash)', data.compose_file_sha256 || NOT_REPORTED],
      ['Gateway image', data.gateway_image_digest || NOT_REPORTED],
      ['tee-router image', data.tee_router_image_digest || NOT_REPORTED],
    ];
    if (typeof data.gateway_source_commit === 'string' && /^[0-9a-f]{40}$/i.test(data.gateway_source_commit)) {
      rows.push(['Image source commit', makeGitHubLink(`${GITHUB_REPO_PREFIX}commit/${data.gateway_source_commit}`, data.gateway_source_commit)]);
    }
    rows.push(['TEE_ROUTER_CONFINEMENT_HASH', data.confinement_hash || 'not declared']);
    rows.push(['TEE_ROUTER_BINARY_ZDR_PROOF_SHA256', data.binary_zdr_proof_sha256 || 'not declared']);
    if (data.standby) {
      const s = data.standby;
      const fallbackStandbyUrl = `${GITHUB_REPO_PREFIX}blob/main/${MALIBU_STANDBY_COMPOSE_PATH}`;
      rows.push([
        'Standby compose file',
        makeGitHubLink(s.compose_file_url || fallbackStandbyUrl, `${MALIBU_STANDBY_COMPOSE_PATH} (${s.pin_state || 'unpinned'})`),
      ]);
      rows.push([
        'docker-compose.standby.yaml SHA-256 (not compose_hash)',
        s.compose_file_sha256 || NOT_REPORTED,
      ]);
      rows.push(['Standby gateway image', s.gateway_image_digest || NOT_REPORTED]);
      rows.push([
        'Commit that last changed standby compose',
        s.compose_commit_sha && s.compose_commit_url
          ? makeGitHubLink(s.compose_commit_url, s.compose_commit_sha)
          : makeGitHubLink(s.compose_file_url || fallbackStandbyUrl, `${MALIBU_STANDBY_COMPOSE_PATH} on main`),
      ]);
    }
    renderKVFields(fieldsEl, rows);
  } catch {
    renderKVFields(fieldsEl, [
      ['Compose file', makeGitHubLink(fallbackComposeUrl, `${MALIBU_CORE_REPO}/${MALIBU_COMPOSE_PATH} (main)`)],
      ['Status', 'Could not reach /api/tee-reference. Read the compose file on GitHub.'],
    ]);
  }
}

function renderReleaseCrossChecks() {
  const el = document.getElementById('release-cross-checks');
  if (!el) return;
  if (!reference || !live?.result) {
    el.replaceChildren(makeEl('div', 'verify-empty', 'Needs both a verified live quote and the compose file on main.'));
    return;
  }
  renderChecks(el, crossCheckRelease(reference, {
    quoteVerified: live.result.quote_signature_verified,
    reportDataHex: live.result.report_data_hex,
    binaryZdrProofSha256: live.bundle?.binary_zdr_proof_sha256,
  }));
}

// One refresh at a time: repeated clicks join the run already in flight.
let inFlight = null;
function refreshAll() {
  if (inFlight) return inFlight;
  const btn = document.getElementById('refresh-live-btn');
  if (btn) btn.disabled = true;
  inFlight = Promise.allSettled([loadLiveAttestation(), loadReleaseProvenance()])
    .then(renderReleaseCrossChecks)
    .finally(() => {
      inFlight = null;
      if (btn) btn.disabled = false;
    });
  return inFlight;
}

// ---------------------------------------------------------------------------
// Offline verifier
// ---------------------------------------------------------------------------

const PIN_INPUTS = [
  ['manual-expected-conf', 'confinement_hash'],
  ['manual-expected-mrtd', 'mrtd'],
  ['manual-expected-rtmr0', 'rtmr0'],
  ['manual-expected-rtmr1', 'rtmr1'],
  ['manual-expected-rtmr2', 'rtmr2'],
];

/** Fills the five static pins and clears RTMR3 so it never self-pins a live value. */
function fillStaticPins() {
  const pins = readStaticPins();
  let filled = 0;
  for (const [inputId, key] of PIN_INPUTS) {
    const input = document.getElementById(inputId);
    if (input && pins[key]) {
      input.value = pins[key];
      filled += 1;
    }
  }
  const rtmr3Input = document.getElementById('manual-expected-rtmr3');
  if (rtmr3Input) rtmr3Input.value = '';
  return filled === PIN_INPUTS.length;
}

function flashLabel(btn, text) {
  const label = btn.dataset.label || btn.textContent.trim();
  btn.dataset.label = label;
  btn.textContent = text;
  setTimeout(() => { btn.textContent = label; }, 1800);
}

function wireManualVerifier() {
  const form = document.getElementById('manual-verify-form');
  const keysInput = document.getElementById('manual-ohttp-keys');
  const bundleInput = document.getElementById('manual-bundle-json');
  const outEl = document.getElementById('manual-verify-output');
  if (!form || !keysInput || !bundleInput || !outEl) return;

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const keysBytes = hexToBytes(keysInput.value);
    if (!keysBytes) {
      outEl.replaceChildren(makeCheckRow(false, 'ohttp_keys_hex', 'Paste the hex bytes of /.well-known/hpke-keys'));
      return;
    }
    const val = (id) => (document.getElementById(id)?.value || '').trim().toLowerCase();
    const pagePins = readStaticPins();
    const customPins = PIN_INPUTS.some(([id, key]) => val(id) && val(id) !== pagePins[key]) || Boolean(val('manual-expected-rtmr3'));
    // The pasted text is parsed strictly by verifyAttestationBundle (bundle_format).
    let verified;
    try {
      verified = await verifyAll(keysBytes, bundleInput.value, {
        expectedConfinementHash: val('manual-expected-conf'),
        expectedMRTD: val('manual-expected-mrtd'),
        expectedRTMR: [0, 1, 2, 3].map((i) => val(`manual-expected-rtmr${i}`)),
        requireAttested: true,
        requireRAMOnlyKey: true,
      });
    } catch (err) {
      outEl.replaceChildren(
        makeEl('div', `verify-badge ${BADGE_FAILED[1]}`, BADGE_FAILED[0]),
        makeCheckRow(false, 'verification_error', err?.message || String(err)),
      );
      return;
    }
    const { result, eventLog } = verified;
    renderChecks(outEl, [...result.checks, ...(eventLog?.checks || [])]);
    const [text, cls] = summarizeVerification(result, eventLog, { customPins });
    outEl.prepend(makeEl('div', `verify-badge ${cls}`, text));
    for (const line of limitationLines(result, eventLog)) outEl.appendChild(makeEl('p', 'verify-note', line));
  });

  document.getElementById('load-live-offline-btn')?.addEventListener('click', (ev) => {
    if (!live) return;
    keysInput.value = bytesToHex(live.keys);
    bundleInput.value = new TextDecoder().decode(live.bundleBytes);
    fillStaticPins();
    flashLabel(ev.currentTarget, 'Loaded');
  });
}

function wireCopyButton(btnId, sourceId) {
  const btn = document.getElementById(btnId);
  const src = document.getElementById(sourceId);
  if (!btn || !src) return;
  btn.addEventListener('click', async () => {
    const text = src.textContent.trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      flashLabel(btn, 'Copied');
    } catch {
      flashLabel(btn, 'Select and copy');
    }
  });
}

function wirePinReference() {
  const btn = document.getElementById('pin-reference-btn');
  if (!btn) return;
  btn.addEventListener('click', () => {
    if (!fillStaticPins()) {
      btn.textContent = 'Offline form unavailable';
      btn.disabled = true;
      return;
    }
    flashLabel(btn, 'Pins filled');
    document.getElementById('manual-verify-form')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
}

const cliEl = document.getElementById('cli-cmd-text');
if (cliEl) cliEl.textContent = buildCliVerifyCommand(readStaticPins());

document.getElementById('refresh-live-btn')?.addEventListener('click', refreshAll);
wireManualVerifier();
wirePinReference();
wireCopyButton('copy-cli-btn', 'cli-cmd-text');
wireCopyButton('copy-sdk-btn', 'sdk-cmd-text');
wireCopyButton('copy-agent-prompt-btn', 'agent-prompt-text');
wireCopyButton('copy-compose-cmd-btn', 'compose-cmd-text');
wireCopyButton('copy-compose-standby-cmd-btn', 'compose-standby-cmd-text');
wireCopyButton('copy-live-rtmr3-btn', 'live-release-rtmr3');
wireCopyButton('copy-live-compose-hash-btn', 'live-release-compose-hash');
refreshAll();
