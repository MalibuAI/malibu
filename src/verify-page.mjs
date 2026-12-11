import { verifyAttestationBundle, hexToBytes } from './verify-tee.mjs';
import {
  extractComposeHashFromMRConfigID,
  buildVerifyAppComposeCommand,
  MALIBU_CORE_REPO,
  MALIBU_COMPOSE_PATH,
} from './tee-reference.mjs';

const GITHUB_REPO_PREFIX = `https://github.com/${MALIBU_CORE_REPO}/`;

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
    const valEl = makeEl('div', 'verify-v');
    if (v instanceof Node) {
      valEl.appendChild(v);
    } else {
      valEl.textContent = String(v);
    }
    kv.appendChild(valEl);
    container.appendChild(kv);
  }
}

function updateLiveReleaseIdentity(measurements, fallbackText = 'Unavailable') {
  const rtmr3El = document.getElementById('live-release-rtmr3');
  const mrconfigEl = document.getElementById('live-release-mrconfigid');
  const composeHashEl = document.getElementById('live-release-compose-hash');
  const copyBtn = document.getElementById('copy-live-rtmr3-btn');

  if (!measurements) {
    if (rtmr3El) rtmr3El.textContent = fallbackText;
    if (mrconfigEl) mrconfigEl.textContent = fallbackText;
    if (composeHashEl) composeHashEl.textContent = fallbackText;
    if (copyBtn) copyBtn.disabled = true;
    return;
  }

  if (rtmr3El) rtmr3El.textContent = measurements.rtmr3 || fallbackText;
  if (copyBtn) copyBtn.disabled = !measurements.rtmr3;
  if (mrconfigEl) mrconfigEl.textContent = measurements.mrconfigid || fallbackText;
  if (composeHashEl) {
    const derived = extractComposeHashFromMRConfigID(measurements.mrconfigid);
    composeHashEl.textContent = derived || 'Not in dstack v3 MRCONFIGID layout';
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
      updateLiveReleaseIdentity(null, 'Live DCAP quote unavailable');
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
    updateLiveReleaseIdentity(
      localResult.quote_signature_verified ? localResult.tdx_measurements : null,
      'Requires DCAP-verified live quote',
    );
  } catch {
    if (badgeEl) {
      badgeEl.textContent = 'UNAVAILABLE';
      badgeEl.className = 'verify-badge is-warn';
    }
    if (summaryEl) {
      summaryEl.textContent = 'Could not reach /api/tee-attestation.';
    }
    updateLiveReleaseIdentity(null, 'Live DCAP quote unavailable');
  }
}

async function loadReleaseProvenance() {
  const fieldsEl = document.getElementById('release-compose-fields');
  const metaEl = document.getElementById('release-provenance-meta');
  const cmdEl = document.getElementById('compose-cmd-text');
  if (!fieldsEl) return;

  const fallbackComposeUrl = `${GITHUB_REPO_PREFIX}blob/main/${MALIBU_COMPOSE_PATH}`;

  try {
    const resp = await fetch('/api/tee-reference', { headers: { Accept: 'application/json' } });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();

    if (data.status !== 'OK') {
      renderKVFields(fieldsEl, [
        ['Compose File', makeGitHubLink(fallbackComposeUrl, `${MALIBU_CORE_REPO}/${MALIBU_COMPOSE_PATH} (main)`)],
        ['Status', data.detail || 'Release compose provenance is temporarily unavailable.'],
      ]);
      return;
    }

    if (metaEl) {
      const parts = [MALIBU_CORE_REPO, MALIBU_COMPOSE_PATH];
      if (data.compose_commit_date) {
        parts.push(`updated ${new Date(data.compose_commit_date).toLocaleDateString()}`);
      }
      metaEl.textContent = parts.join(' · ');
    }

    if (cmdEl) {
      cmdEl.textContent = buildVerifyAppComposeCommand(data.compose_commit_sha);
    }

    const staticConfHash = (document.getElementById('ref-confinement-hash')?.textContent || '').trim().toLowerCase();
    const confMatchText = data.confinement_hash
      ? (staticConfHash && data.confinement_hash.toLowerCase() === staticConfHash
          ? `Matches static pin (${data.confinement_hash})`
          : `Differs from static pin (${data.confinement_hash})`)
      : 'Not declared in compose';

    const rows = [
      [
        'Compose Commit (main)',
        data.compose_commit_sha && data.compose_commit_url
          ? makeGitHubLink(data.compose_commit_url, data.compose_commit_sha)
          : makeGitHubLink(data.compose_file_url || fallbackComposeUrl, `${MALIBU_COMPOSE_PATH} on main`),
      ],
      [
        'Compose File',
        makeGitHubLink(data.compose_file_url || fallbackComposeUrl, `${MALIBU_COMPOSE_PATH} (${data.pin_state || 'unpinned'})`),
      ],
      ['Compose File SHA-256', data.compose_file_sha256 || '—'],
      ['Gateway Image Digest', data.gateway_image_digest || '—'],
      ['TEE Router Image Digest', data.tee_router_image_digest || '—'],
    ];

    if (typeof data.gateway_source_commit === 'string' && /^[0-9a-f]{40}$/i.test(data.gateway_source_commit)) {
      rows.push([
        'Image Source Commit',
        makeGitHubLink(`${GITHUB_REPO_PREFIX}commit/${data.gateway_source_commit}`, data.gateway_source_commit),
      ]);
    }
    rows.push(['Confinement Hash in Compose', confMatchText]);

    renderKVFields(fieldsEl, rows);
  } catch {
    renderKVFields(fieldsEl, [
      ['Compose File', makeGitHubLink(fallbackComposeUrl, `${MALIBU_CORE_REPO}/${MALIBU_COMPOSE_PATH} (main)`)],
      ['Status', 'Could not reach /api/tee-reference. Inspect the compose file directly on GitHub.'],
    ]);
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
  const rows = [
    ['MRTD', m.mrtd],
    ['RTMR0', m.rtmr0],
    ['RTMR1', m.rtmr1],
    ['RTMR2', m.rtmr2],
    ['RTMR3', m.rtmr3],
  ];
  if (m.mrconfigid) rows.push(['MRCONFIGID', m.mrconfigid]);
  rows.push(['TD Attributes', m.td_attributes]);
  return rows;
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

function wireCopyButton(btnId, sourceId) {
  const btn = document.getElementById(btnId);
  const src = document.getElementById(sourceId);
  if (!btn || !src) return;
  const defaultLabel = btn.textContent.trim();
  btn.addEventListener('click', async () => {
    const text = src.textContent.trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = 'Copied';
      setTimeout(() => { btn.textContent = defaultLabel; }, 1800);
    } catch {
      btn.textContent = 'Select & Copy';
    }
  });
}

function wirePinReference() {
  const btn = document.getElementById('pin-reference-btn');
  if (!btn) return;
  btn.addEventListener('click', () => {
    // Only pin the 5 immutable hardware/OS measurements hardcoded on this page.
    // RTMR3 is release-specific and cleared so it never goes stale or silently
    // self-pins an unverified live value.
    const pairs = [
      ['manual-expected-conf', 'ref-confinement-hash'],
      ['manual-expected-mrtd', 'ref-mrtd'],
      ['manual-expected-rtmr0', 'ref-rtmr0'],
      ['manual-expected-rtmr1', 'ref-rtmr1'],
      ['manual-expected-rtmr2', 'ref-rtmr2'],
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
    const rtmr3Input = document.getElementById('manual-expected-rtmr3');
    if (rtmr3Input) {
      rtmr3Input.value = '';
    }
    if (pinned !== pairs.length) {
      btn.textContent = 'Offline form unavailable';
      btn.disabled = true;
      return;
    }
    btn.textContent = 'Pinned (5 static)';
    setTimeout(() => { btn.textContent = 'Pin in Offline Verifier'; }, 1800);
    document.getElementById('manual-verify-form')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });
}

document.getElementById('refresh-live-btn')?.addEventListener('click', () => {
  loadLiveAttestation();
  loadReleaseProvenance();
});
wireManualVerifier();
wirePinReference();
wireCopyButton('copy-cli-btn', 'cli-cmd-text');
wireCopyButton('copy-compose-cmd-btn', 'compose-cmd-text');
wireCopyButton('copy-live-rtmr3-btn', 'live-release-rtmr3');
loadLiveAttestation();
loadReleaseProvenance();
