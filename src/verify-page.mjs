import { verifyAttestationBundle, hexToBytes } from './verify-tee.mjs';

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

function makeCheckRow(passed, name, detail, advisory = false) {
  const state = passed ? 'is-pass' : advisory ? 'is-warn' : 'is-fail';
  const row = makeEl('div', `verify-check-row ${state}`);
  row.appendChild(makeEl('span', 'verify-check-pill', passed ? 'PASS' : advisory ? 'ADVISORY' : 'FAIL'));
  row.appendChild(makeEl('span', 'verify-check-name', name));
  row.appendChild(makeEl('span', 'verify-check-detail', detail || ''));
  return row;
}

function renderChecks(container, verification) {
  if (!container) return;
  container.replaceChildren();
  if (!verification || !Array.isArray(verification.checks) || verification.checks.length === 0) {
    container.appendChild(makeEl('div', 'verify-empty', 'No cryptographic checks recorded yet.'));
    return;
  }
  for (const c of verification.checks) {
    container.appendChild(makeCheckRow(c.passed === true, c.name, c.detail, c.advisory === true));
  }
}

function renderKVFields(container, pairs) {
  if (!container) return;
  container.replaceChildren();
  for (const [k, v] of pairs) {
    const kv = makeEl('div', 'verify-kv');
    kv.appendChild(makeEl('div', 'verify-k', k));
    kv.appendChild(makeEl('div', 'verify-v', v));
    container.appendChild(kv);
  }
}

async function loadLiveAttestation() {
  const badgeEl = document.getElementById('live-status-badge');
  const summaryEl = document.getElementById('live-status-summary');
  const fieldsEl = document.getElementById('live-binding-fields');
  const checksEl = document.getElementById('live-checks-list');
  const checkedEl = document.getElementById('live-checked-at');

  if (badgeEl) {
    badgeEl.textContent = 'VERIFYING...';
    badgeEl.className = 'verify-badge is-pending';
  }

  try {
    const resp = await fetch('/api/tee-attestation', { headers: { Accept: 'application/json' } });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    const data = await resp.json();
    if (checkedEl && data.checked_at) {
      checkedEl.textContent = `Checked ${new Date(data.checked_at).toLocaleString()}`;
    }

    // An empty keys body is still a result (INVALID: ohttp_keys_present), not unavailable.
    if (data.status === 'UNAVAILABLE' || typeof data.bundle_base64 !== 'string' || typeof data.ohttp_keys_base64 !== 'string') {
      if (badgeEl) {
        badgeEl.textContent = 'UNAVAILABLE';
        badgeEl.className = 'verify-badge is-warn';
      }
      if (summaryEl) {
        summaryEl.textContent = data.detail || 'Live Intel TDX attestation endpoint on api.malibu.tech is currently unreachable.';
      }
      if (fieldsEl) {
        fieldsEl.replaceChildren(
          makeEl('div', 'verify-empty', 'Could not fetch live attestation from api.malibu.tech. You can still test offline verification below with any TDX attestation bundle.')
        );
      }
      renderChecks(checksEl, null);
      return;
    }

    // Re-verify independently inside the browser via Web Crypto
    const keysBytes = base64ToBytes(data.ohttp_keys_base64);
    // Verify the raw bundle bytes the relay received, not a re-serialized copy.
    const localResult = await verifyAttestationBundle(keysBytes, base64ToBytes(data.bundle_base64), {
      requireAttested: true,
      requireRAMOnlyKey: true,
    });

    if (badgeEl) {
      const [text, cls] = BADGES[localResult.status] || BADGES.INVALID;
      badgeEl.textContent = text;
      badgeEl.className = `verify-badge ${cls}`;
    }
    if (summaryEl) {
      summaryEl.textContent = localResult.valid
        ? [
            localResult.quote_signature_verified
              ? `Your browser verified the Intel DCAP quote (PCK chain to the pinned Intel SGX Root CA, Intel TD Quoting Enclave identity, TD policy (non-debug, non-migratable, no reserved TD-under-debug attribute bits, Intel-signed TDX module)) and the TDX v${localResult.quote_version} report_data binding to SHA256(ohttp-keys), using Web Crypto, for the key and bundle that malibu.tech relayed from ${data.origin}.`
              : `Every required check passed for ${data.origin}.`,
            ...(localResult.limitations || []).map((l) => LIMITATION_TEXT[l] || l),
          ].join(' ')
        : `Verification failed: ${(localResult.reasons || []).join('; ')}`;
    }
    renderKVFields(fieldsEl, [
      ['Origin', data.origin],
      ['Boundary', localResult.boundary || 'unknown'],
      ['EHBP Key ID', localResult.key_id || '—'],
      ['RAM-Only HPKE Key', localResult.ram_only_key ? 'true (ephemeral)' : 'false'],
      ['DCAP Signature Verified', localResult.quote_signature_verified ? 'true (PCK chain to pinned Intel SGX Root CA, Intel TD QE, TD policy)' : 'false'],
      ['TCB Status', localResult.tcb_status || '—'],
      ['SHA256(ohttp-keys)', localResult.ohttp_keys_sha256 || '—'],
      ['TDX report_data', localResult.report_data_hex || '—'],
      ['Confinement Profile Hash', localResult.confinement_hash || 'unset (zeroed)'],
      ...measurementRows(localResult.tdx_measurements),
    ]);
    renderChecks(checksEl, localResult);
  } catch {
    if (badgeEl) {
      badgeEl.textContent = 'UNAVAILABLE';
      badgeEl.className = 'verify-badge is-warn';
    }
    if (summaryEl) {
      summaryEl.textContent = 'Could not reach /api/tee-attestation.';
    }
  }
}

const BADGES = {
  VALID: ['VERIFIED', 'is-pass'],
  PARTIAL: ['PARTIAL — SEE LIMITATIONS', 'is-warn'],
  INVALID: ['VERIFICATION FAILED', 'is-fail'],
};

const LIMITATION_TEXT = {
  quote_not_dcap_verified: 'Limitation: no Intel DCAP-verified TDX quote, so hardware attestation is not established.',
  code_identity_not_pinned:
    'Limitation: code identity is not pinned. The MRTD and RTMR values below are displayed, not matched against a published reference, so any genuine Intel TDX enclave holding this key would pass; pin them in the offline verifier.',
  tcb_not_evaluated: 'Limitation: TCB level and PCK revocation are not evaluated against Intel PCS collateral.',
};

function measurementRows(m) {
  if (!m) return [];
  return [
    ['MRTD', m.mrtd],
    ['RTMR0', m.rtmr0],
    ['RTMR1', m.rtmr1],
    ['RTMR2', m.rtmr2],
    ['RTMR3', m.rtmr3],
    ['TD Attributes', m.td_attributes],
  ];
}

function wireManualVerifier() {
  const form = document.getElementById('manual-verify-form');
  const keysInput = document.getElementById('manual-ohttp-keys');
  const bundleInput = document.getElementById('manual-bundle-json');
  const confInput = document.getElementById('manual-expected-conf');
  const outEl = document.getElementById('manual-verify-output');
  if (!form || !keysInput || !bundleInput || !outEl) return;

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const keysBytes = hexToBytes(keysInput.value);
    if (!keysBytes) {
      outEl.replaceChildren(makeCheckRow(false, 'ohttp_keys_hex', 'Paste valid hex bytes from /.well-known/hpke-keys'));
      return;
    }
    // The pasted text is parsed strictly by verifyAttestationBundle (bundle_format).
    const res = await verifyAttestationBundle(keysBytes, bundleInput.value, {
      expectedConfinementHash: confInput?.value || '',
      expectedMRTD: document.getElementById('manual-expected-mrtd')?.value || '',
      expectedRTMR: [0, 1, 2, 3].map((i) => document.getElementById(`manual-expected-rtmr${i}`)?.value || ''),
      requireAttested: true,
      requireRAMOnlyKey: true,
    });
    const [text, cls] = BADGES[res.status] || BADGES.INVALID;
    renderChecks(outEl, res);
    const head = makeEl('div', `verify-badge ${cls}`, text);
    outEl.prepend(head);
    for (const l of res.limitations || []) outEl.appendChild(makeEl('div', 'verify-empty', LIMITATION_TEXT[l] || l));
  });
}

function wireCopyCLI() {
  const btn = document.getElementById('copy-cli-btn');
  const cmd = document.getElementById('cli-cmd-text');
  if (!btn || !cmd) return;
  btn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(cmd.textContent.trim());
      btn.textContent = 'Copied';
      setTimeout(() => { btn.textContent = 'Copy'; }, 1800);
    } catch {
      btn.textContent = 'Select & Copy';
    }
  });
}

function wirePinReference() {
  const btn = document.getElementById('pin-reference-btn');
  if (!btn) return;
  btn.addEventListener('click', () => {
    const pairs = [
      ['manual-expected-conf', 'ref-confinement-hash'],
      ['manual-expected-mrtd', 'ref-mrtd'],
      ['manual-expected-rtmr0', 'ref-rtmr0'],
      ['manual-expected-rtmr1', 'ref-rtmr1'],
      ['manual-expected-rtmr2', 'ref-rtmr2'],
      ['manual-expected-rtmr3', 'ref-rtmr3'],
    ];
    let pinned = 0;
    for (const [inputId, refId] of pairs) {
      const input = document.getElementById(inputId);
      const ref = document.getElementById(refId);
      if (input && ref) {
        input.value = ref.textContent.trim();
        pinned += 1;
      }
    }
    if (pinned !== pairs.length) {
      btn.textContent = 'Offline form unavailable';
      btn.disabled = true;
      return;
    }
    btn.textContent = 'Pinned';
    setTimeout(() => { btn.textContent = 'Pin in Offline Verifier'; }, 1800);
    document.getElementById('manual-verify-form')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
}

document.getElementById('refresh-live-btn')?.addEventListener('click', loadLiveAttestation);
wireManualVerifier();
wirePinReference();
wireCopyCLI();
loadLiveAttestation();
