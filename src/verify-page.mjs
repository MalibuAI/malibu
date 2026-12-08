import { verifyAttestationBundle, hexToBytes } from './verify-tee.mjs';

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function escapeHTML(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderChecks(container, verification) {
  if (!container) return;
  if (!verification || !Array.isArray(verification.checks) || verification.checks.length === 0) {
    container.innerHTML = '<div class="verify-empty">No cryptographic checks recorded yet.</div>';
    return;
  }
  container.innerHTML = verification.checks.map((c) => `
    <div class="verify-check-row ${c.passed ? 'is-pass' : 'is-fail'}">
      <span class="verify-check-pill">${c.passed ? 'PASS' : 'FAIL'}</span>
      <span class="verify-check-name">${escapeHTML(c.name)}</span>
      <span class="verify-check-detail">${escapeHTML(c.detail || '')}</span>
    </div>
  `).join('');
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
    const data = await resp.json();
    if (checkedEl && data.checked_at) {
      checkedEl.textContent = `Checked ${new Date(data.checked_at).toLocaleString()}`;
    }

    if (data.status === 'UNAVAILABLE' || !data.bundle || !data.ohttp_keys_base64) {
      if (badgeEl) {
        badgeEl.textContent = 'PENDING CUTOVER';
        badgeEl.className = 'verify-badge is-warn';
      }
      if (summaryEl) {
        summaryEl.textContent = data.detail || 'Live Intel TDX attestation endpoint is not yet active on api.malibu.tech.';
      }
      if (fieldsEl) {
        fieldsEl.innerHTML = '<div class="verify-empty">Awaiting live TDX enclave cutover on api.malibu.tech. You can test offline verification below with any TDX attestation bundle.</div>';
      }
      renderChecks(checksEl, null);
      return;
    }

    // Re-verify independently inside the browser via Web Crypto
    const keysBytes = base64ToBytes(data.ohttp_keys_base64);
    const localResult = await verifyAttestationBundle(keysBytes, data.bundle, {
      requireAttested: true,
      requireRAMOnlyKey: true,
    });

    if (badgeEl) {
      badgeEl.textContent = localResult.valid ? 'VERIFIED IN BROWSER' : 'VERIFICATION FAILED';
      badgeEl.className = `verify-badge ${localResult.valid ? 'is-pass' : 'is-fail'}`;
    }
    if (summaryEl) {
      summaryEl.textContent = localResult.valid
        ? `Browser Web Crypto verified SHA256(ohttp-keys) and Intel TDX v${localResult.quote_version || 4} report_data binding for ${data.origin}.`
        : `Verification failed: ${(localResult.reasons || []).join('; ')}`;
    }
    if (fieldsEl) {
      const b = data.bundle;
      fieldsEl.innerHTML = [
        ['Origin', data.origin],
        ['Boundary', b.boundary || 'unknown'],
        ['EHBP Key ID', b.key_id || '—'],
        ['RAM-Only HPKE Key', b.ram_only_key ? 'true (ephemeral)' : 'false'],
        ['SHA256(ohttp-keys)', localResult.ohttp_keys_sha256 || '—'],
        ['TDX report_data', b.report_data_hex || '—'],
        ['Confinement Profile Hash', b.confinement_hash || 'unset (zeroed)'],
      ].map(([k, v]) => `
        <div class="verify-kv">
          <div class="verify-k">${escapeHTML(k)}</div>
          <div class="verify-v">${escapeHTML(v)}</div>
        </div>
      `).join('');
    }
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
      outEl.innerHTML = '<div class="verify-check-row is-fail"><span class="verify-check-pill">FAIL</span><span class="verify-check-name">ohttp_keys_hex</span><span class="verify-check-detail">Paste valid hex bytes from /.well-known/hpke-keys</span></div>';
      return;
    }
    let bundle;
    try {
      bundle = JSON.parse(bundleInput.value);
    } catch {
      outEl.innerHTML = '<div class="verify-check-row is-fail"><span class="verify-check-pill">FAIL</span><span class="verify-check-name">attestation_json</span><span class="verify-check-detail">Invalid JSON payload</span></div>';
      return;
    }
    const res = await verifyAttestationBundle(keysBytes, bundle, {
      expectedConfinementHash: confInput?.value || '',
      requireAttested: true,
      requireRAMOnlyKey: true,
    });
    renderChecks(outEl, res);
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

document.getElementById('refresh-live-btn')?.addEventListener('click', loadLiveAttestation);
wireManualVerifier();
wireCopyCLI();
loadLiveAttestation();
