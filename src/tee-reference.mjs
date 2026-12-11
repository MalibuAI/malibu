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
      const commitMatch = rawLine.match(/^\s+#\s*image-source-commit:\s*([0-9a-f]{40})\s*$/i);
      if (commitMatch && !teeRouterSourceCommit) {
        teeRouterSourceCommit = matchHex(commitMatch[1], HEX40_RE);
        continue;
      }
      const inputsMatch = rawLine.match(/^\s+#\s*image-inputs-id:\s*([0-9a-f]{64})\s*$/i);
      if (inputsMatch && !teeRouterInputsId) {
        teeRouterInputsId = matchHex(inputsMatch[1], HEX64_RE);
        continue;
      }
      const imgMatch = rawLine.match(/^\s+image:\s*(?:&[a-zA-Z0-9_-]+\s+)?ghcr\.io\/malibuai\/malibu-core-tee-router@sha256:([0-9a-f]{64})\s*$/i);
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
 * Extracts the 32-byte dstack compose_hash from a 48-byte TDX MRCONFIGID
 * (`0x03 || compose_hash[32] || 0x00[15]`). Returns null if MRCONFIGID does
 * not match the dstack v3 layout.
 */
export function extractComposeHashFromMRConfigID(mrconfigidHex) {
  const clean = matchHex(mrconfigidHex, HEX96_RE);
  if (!clean) return null;
  if (!clean.startsWith('03') || !clean.endsWith('0'.repeat(30))) {
    return null;
  }
  return clean.slice(2, 66);
}

/**
 * Builds the `verify_app_compose.py` command for independent local verification
 * of a deployed dstack `app_compose.json` against `MalibuAI/malibu-core` `main`.
 */
export function buildVerifyAppComposeCommand(commitSha) {
  const validSha = matchHex(commitSha, HEX40_RE);
  const base = 'git fetch origin && git checkout --detach origin/main && python3 deploy/tee/verify_app_compose.py app_compose.json';
  return validSha ? `${base} --commit ${validSha}` : base;
}
