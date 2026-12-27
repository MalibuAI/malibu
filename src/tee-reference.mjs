/**
 * Parser and helpers for Malibu TEE release compose provenance
 * (`MalibuAI/malibu-core` `deploy/tee/docker-compose.prod.yaml`).
 *
 * Pure module with zero dependencies so it can run in Vercel serverless
 * functions, browsers, and Node tests.
 */

export const MALIBU_CORE_REPO = 'MalibuAI/malibu-core';
export const MALIBU_CORE_BRANCH = 'main';
export const MALIBU_COMPOSE_PATH = 'deploy/tee/docker-compose.prod.yaml';
export const MALIBU_STANDBY_COMPOSE_PATH = 'deploy/tee/docker-compose.standby.yaml';

const HEX40_RE = /^[0-9a-f]{40}$/i;
const HEX64_RE = /^[0-9a-f]{64}$/i;
const HEX96_RE = /^[0-9a-f]{96}$/i;

function matchHex(value, re) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return re.test(trimmed) ? trimmed.toLowerCase() : null;
}

/**
 * Extracts pinned image digests, source commits, and confinement metadata from
 * `deploy/tee/docker-compose.prod.yaml`.
 */
export function parseComposeProdMetadata(yamlText) {
  if (typeof yamlText !== 'string' || yamlText.length === 0) {
    return null;
  }

  let pinState = null;
  let section = null;
  let service = null;

  let gatewayImageDigest = null;
  let gatewaySourceCommit = null;
  let gatewayInputsId = null;

  let teeRouterImageDigest = null;
  let teeRouterSourceCommit = null;
  let teeRouterInputsId = null;

  let confinementHash = null;
  let binaryZdrProofSha256 = null;

  const lines = yamlText.split(/\r?\n/);
  for (const rawLine of lines) {
    const pinMatch = rawLine.match(/^x-malibu-pin-state:\s*([a-z0-9_-]+)\s*$/i);
    if (pinMatch) {
      pinState = pinMatch[1].toLowerCase();
      continue;
    }

    const topSection = rawLine.match(/^([a-zA-Z0-9_-]+):\s*$/);
    if (topSection) {
      section = topSection[1];
      service = null;
      continue;
    }

    if (section !== 'services') continue;

    const svcMatch = rawLine.match(/^  ([a-zA-Z0-9_-]+):\s*$/);
    if (svcMatch) {
      service = svcMatch[1];
      continue;
    }

    if (service === 'gateway') {
      const commitMatch = rawLine.match(/^\s+#\s*image-source-commit:\s*([0-9a-f]{40})\s*$/i);
      if (commitMatch && !gatewaySourceCommit) {
        gatewaySourceCommit = matchHex(commitMatch[1], HEX40_RE);
        continue;
      }
      const inputsMatch = rawLine.match(/^\s+#\s*image-inputs-id:\s*([0-9a-f]{64})\s*$/i);
      if (inputsMatch && !gatewayInputsId) {
        gatewayInputsId = matchHex(inputsMatch[1], HEX64_RE);
        continue;
      }
      const imgMatch = rawLine.match(/^\s+image:\s*(?:&[a-zA-Z0-9_-]+\s+)?ghcr\.io\/malibuai\/malibu-core-gateway@sha256:([0-9a-f]{64})\s*$/i);
      if (imgMatch && !gatewayImageDigest) {
        gatewayImageDigest = `sha256:${matchHex(imgMatch[1], HEX64_RE)}`;
        continue;
      }
    } else if (service === 'tee-router') {
      const commitMatch = rawLine.match(/^\s+#\s*(?:image-source-commit|attested-core-commit):\s*([0-9a-f]{40})\s*$/i);
      if (commitMatch && !teeRouterSourceCommit) {
        teeRouterSourceCommit = matchHex(commitMatch[1], HEX40_RE);
        continue;
      }
      const inputsMatch = rawLine.match(/^\s+#\s*image-inputs-id:\s*([0-9a-f]{64})\s*$/i);
      if (inputsMatch && !teeRouterInputsId) {
        teeRouterInputsId = matchHex(inputsMatch[1], HEX64_RE);
        continue;
      }
      const imgMatch = rawLine.match(/^\s+image:\s*(?:&[a-zA-Z0-9_-]+\s+)?ghcr\.io\/malibuai\/malibu-core-tee-router(?:-attested)?@sha256:([0-9a-f]{64})\s*$/i);
      if (imgMatch && !teeRouterImageDigest) {
        teeRouterImageDigest = `sha256:${matchHex(imgMatch[1], HEX64_RE)}`;
        continue;
      }
      const confMatch = rawLine.match(/^\s+TEE_ROUTER_CONFINEMENT_HASH:\s*["']?([0-9a-f]{64})["']?\s*$/i);
      if (confMatch && !confinementHash) {
        confinementHash = matchHex(confMatch[1], HEX64_RE);
        continue;
      }
      const proofMatch = rawLine.match(/^\s+TEE_ROUTER_BINARY_ZDR_PROOF_SHA256:\s*["']?([0-9a-f]{64})["']?\s*$/i);
      if (proofMatch && !binaryZdrProofSha256) {
        binaryZdrProofSha256 = matchHex(proofMatch[1], HEX64_RE);
        continue;
      }
    }
  }

  if (!gatewayImageDigest || !teeRouterImageDigest) {
    return null;
  }

  return {
    pin_state: pinState,
    gateway_image_digest: gatewayImageDigest,
    gateway_source_commit: gatewaySourceCommit,
    gateway_inputs_id: gatewayInputsId,
    tee_router_image_digest: teeRouterImageDigest,
    tee_router_source_commit: teeRouterSourceCommit,
    tee_router_inputs_id: teeRouterInputsId,
    confinement_hash: confinementHash,
    binary_zdr_proof_sha256: binaryZdrProofSha256,
  };
}

/**
 * Extracts pinned gateway image metadata and replication role from
 * `deploy/tee/docker-compose.standby.yaml`.
 */
export function parseComposeStandbyMetadata(yamlText) {
  if (typeof yamlText !== 'string' || yamlText.length === 0) {
    return null;
  }

  let pinState = null;
  let section = null;
  let service = null;
  let replicationRole = null;

  let gatewayImageDigest = null;
  let gatewaySourceCommit = null;
  let gatewayInputsId = null;

  const lines = yamlText.split(/\r?\n/);
  for (const rawLine of lines) {
    const pinMatch = rawLine.match(/^x-malibu-pin-state:\s*([a-z0-9_-]+)\s*$/i);
    if (pinMatch) {
      pinState = pinMatch[1].toLowerCase();
      continue;
    }

    const topSection = rawLine.match(/^([a-zA-Z0-9_-]+):\s*$/);
    if (topSection) {
      section = topSection[1];
      service = null;
      continue;
    }

    if (section !== 'services') continue;

    const svcMatch = rawLine.match(/^  ([a-zA-Z0-9_-]+):\s*$/);
    if (svcMatch) {
      service = svcMatch[1];
      continue;
    }

    if (service === 'gateway') {
      const commitMatch = rawLine.match(/^\s+#\s*image-source-commit:\s*([0-9a-f]{40})\s*$/i);
      if (commitMatch && !gatewaySourceCommit) {
        gatewaySourceCommit = matchHex(commitMatch[1], HEX40_RE);
        continue;
      }
      const inputsMatch = rawLine.match(/^\s+#\s*image-inputs-id:\s*([0-9a-f]{64})\s*$/i);
      if (inputsMatch && !gatewayInputsId) {
        gatewayInputsId = matchHex(inputsMatch[1], HEX64_RE);
        continue;
      }
      const imgMatch = rawLine.match(/^\s+image:\s*(?:&[a-zA-Z0-9_-]+\s+)?ghcr\.io\/malibuai\/malibu-core-gateway@sha256:([0-9a-f]{64})\s*$/i);
      if (imgMatch && !gatewayImageDigest) {
        gatewayImageDigest = `sha256:${matchHex(imgMatch[1], HEX64_RE)}`;
        continue;
      }
      const roleMatch = rawLine.match(/^\s+MACPROVIDER_GATEWAY_REPLICATION_ROLE:\s*["']?([a-z0-9_-]+)["']?\s*$/i);
      if (roleMatch && !replicationRole) {
        replicationRole = roleMatch[1].toLowerCase();
        continue;
      }
    }
  }

  if (!gatewayImageDigest) {
    return null;
  }

  return {
    pin_state: pinState,
    replication_role: replicationRole,
    gateway_image_digest: gatewayImageDigest,
    gateway_source_commit: gatewaySourceCommit,
    gateway_inputs_id: gatewayInputsId,
  };
}

/**
 * Builds the `verify_app_compose.py` command (run from a fresh clone of the
 * `MalibuAI/malibu-core` `main` tip, never from the deployed commit) that
 * checks a saved `app_compose.json` against reviewed, CI-green, pinned source
 * and prints its compose_hash. `target` selects `prod` (default) or `standby`;
 * `-I -B` keeps the interpreter isolated and writes no bytecode. Needs an
 * authenticated `gh` (it checks the commit's CI run) and PyYAML.
 */
export function buildVerifyAppComposeCommand(commitSha, target = 'prod') {
  const validSha = matchHex(commitSha, HEX40_RE);
  const safeTarget = target === 'standby' ? 'standby' : 'prod';
  const base = [
    `git clone https://github.com/${MALIBU_CORE_REPO}.git`,
    'cd malibu-core',
    'git checkout --detach origin/main',
    `python3 -I -B deploy/tee/verify_app_compose.py app_compose.json --target ${safeTarget}`,
  ].join(' && ');
  return validSha ? `${base} --commit ${validSha}` : base;
}

/** The CLI run that verifies the live quote and pins the static measurements. */
export function buildCliVerifyCommand(pins = {}) {
  const flags = [];
  const add = (flag, value, re) => {
    const v = matchHex(value, re);
    if (v) flags.push(`--${flag} ${v}`);
  };
  add('expected-mrtd', pins.mrtd, HEX96_RE);
  add('expected-rtmr0', pins.rtmr0, HEX96_RE);
  add('expected-rtmr1', pins.rtmr1, HEX96_RE);
  add('expected-rtmr2', pins.rtmr2, HEX96_RE);
  add('expected-confinement-hash', pins.confinement_hash, HEX64_RE);
  return [
    `git clone https://github.com/${MALIBU_CORE_REPO}.git && cd malibu-core/verify`,
    ['go run ./cmd/macprovider-verify tee --url https://api.malibu.tech', ...flags, '--json'].join(' \\\n  '),
  ].join('\n');
}

/**
 * Compares the release compose on `main` with the live, verified enclave:
 * the compose's TEE_ROUTER_CONFINEMENT_HASH against the quote's
 * report_data[32:64], and its TEE_ROUTER_BINARY_ZDR_PROOF_SHA256 against the
 * live bundle's binary_zdr_proof_sha256 (a bundle field that report_data does
 * not cover). `live` is { quoteVerified, reportDataHex, binaryZdrProofSha256 }.
 * Returns check rows in the same shape as verifyAttestationBundle's.
 */
export function crossCheckRelease(reference, live) {
  const checks = [];
  if (!reference || !live) return checks;
  const composeConf = matchHex(reference.confinement_hash, HEX64_RE);
  const rd = typeof live.reportDataHex === 'string' ? live.reportDataHex.toLowerCase() : '';
  if (!composeConf) {
    checks.push({ name: 'compose_confinement_hash_vs_quote', passed: false, advisory: true, detail: 'compose on main declares no TEE_ROUTER_CONFINEMENT_HASH; nothing to compare' });
  } else if (!live.quoteVerified || rd.length !== 128) {
    checks.push({ name: 'compose_confinement_hash_vs_quote', passed: false, detail: 'needs a DCAP-verified live quote' });
  } else if (rd.slice(64) === composeConf) {
    checks.push({ name: 'compose_confinement_hash_vs_quote', passed: true, detail: `quote report_data[32:64] == compose TEE_ROUTER_CONFINEMENT_HASH (${composeConf})` });
  } else {
    checks.push({ name: 'compose_confinement_hash_vs_quote', passed: false, detail: `quote report_data[32:64] (${rd.slice(64)}) differs from compose on main (${composeConf})` });
  }
  const composeProof = matchHex(reference.binary_zdr_proof_sha256, HEX64_RE);
  const liveProof = matchHex(live.binaryZdrProofSha256, HEX64_RE);
  if (!composeProof || !liveProof) {
    checks.push({ name: 'binary_zdr_proof_sha256', passed: false, advisory: true, detail: `missing ${!composeProof ? 'TEE_ROUTER_BINARY_ZDR_PROOF_SHA256 in compose on main' : 'binary_zdr_proof_sha256 in the live bundle'}` });
  } else if (composeProof === liveProof) {
    checks.push({ name: 'binary_zdr_proof_sha256', passed: true, detail: `live bundle == compose pin on main (${liveProof}); bundle field, not covered by report_data` });
  } else {
    checks.push({ name: 'binary_zdr_proof_sha256', passed: false, detail: `live bundle (${liveProof}) differs from compose pin on main (${composeProof}); main may be ahead of the deployed release` });
  }
  const standbyDigest = typeof reference.standby?.gateway_image_digest === 'string'
    ? reference.standby.gateway_image_digest.trim().toLowerCase()
    : '';
  const prodDigest = typeof reference.gateway_image_digest === 'string'
    ? reference.gateway_image_digest.trim().toLowerCase()
    : '';
  if (standbyDigest) {
    if (prodDigest && standbyDigest === prodDigest) {
      checks.push({ name: 'standby_gateway_pin_parity', passed: true, detail: `standby gateway image matches prod pin (${standbyDigest})` });
    } else {
      checks.push({ name: 'standby_gateway_pin_parity', passed: false, advisory: true, detail: `standby gateway image (${standbyDigest}) differs from prod pin (${prodDigest || 'missing'}); expected during a rolling deploy` });
    }
  }
  return checks;
}
