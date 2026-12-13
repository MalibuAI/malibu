#!/usr/bin/env node
/**
 * Live Truth & Drift Audit across https://api.malibu.tech and https://www.malibu.tech.
 * Compares live gateway telemetry/attestation/models with /verify/ tee-reference,
 * Console quickstart model IDs, and key live web/docs pages.
 *
 * Run: node scripts/verify-live-site-truth.mjs [--json]
 */
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { CANONICAL_SNIPPET_MODELS } from '../console/keys-snippets.mjs';
import { findStaleClaimViolations } from './lib/live-claim-rules.mjs';

export const DEFAULT_API_BASE = 'https://api.malibu.tech';
export const DEFAULT_WEB_BASE = 'https://www.malibu.tech';
export const LIVE_JSON_ENDPOINTS = [
  '/healthz',
  '/v1/models', // Publicly readable (200 OK without Bearer auth) on api.malibu.tech
  '/v1/status',
  '/v1/stats/overview',
  '/v1/stats/models',
  '/v1/stats/routability',
  '/v1/rate-card',
  '/v1/ehbp/attestation',
];
export const LIVE_TRUTH_PAGES = [
  '/',
  '/models/',
  '/verify/',
  '/console/',
  '/docs/getting-started/api-key',
  '/docs/getting-started/introduction',
  '/docs/getting-started/agent-onboarding',
  '/docs/network/overview',
  '/docs/network/metering-and-billing',
  '/docs/guides/pi-provider',
  '/docs/litepaper',
  '/openapi.json',
];

async function defaultFetchResource(url, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { Accept: 'application/json,text/html;q=0.9,*/*;q=0.8' },
    });
    const text = await res.text();
    return { ok: res.ok, status: res.status, text };
  } finally {
    clearTimeout(timer);
  }
}

export async function verifyApiEndpoints({ fetchResource, apiBase = DEFAULT_API_BASE }) {
  const failures = [];
  const payloads = {};
  for (const path of LIVE_JSON_ENDPOINTS) {
    const url = `${apiBase}${path}`;
    try {
      const res = await fetchResource(url);
      if (!res.ok) {
        failures.push(`API ${url} returned HTTP ${res.status}`);
        continue;
      }
      const data = JSON.parse(res.text);
      payloads[path] = data;
      if (path === '/healthz') {
        if (String(data?.status || '').toLowerCase() !== 'ok' || !data?.version) {
          failures.push(`API ${url} unexpected payload: ${JSON.stringify(data)}`);
        }
      } else if (path === '/v1/models') {
        if (!Array.isArray(data?.data) || data.data.length === 0) {
          failures.push(`API ${url} returned 0 models`);
        }
      }
    } catch (err) {
      failures.push(`API ${url} error: ${err?.message || String(err)}`);
    }
  }
  return { ok: failures.length === 0, failures, payloads };
}

export function verifyTeeReferenceParity({ healthz, attestation, teeReference }) {
  const failures = [];
  if (!teeReference || teeReference.status !== 'OK') {
    failures.push(`/api/tee-reference status=${teeReference?.status || 'missing'} (expected OK)`);
  }
  if (teeReference?.pin_state !== 'pinned') {
    failures.push(`/api/tee-reference pin_state=${teeReference?.pin_state || 'missing'} (expected pinned)`);
  }
  // /healthz returns the deployed gateway image-inputs-id in `version`, matching /api/tee-reference.gateway_inputs_id.
  if (healthz?.version && teeReference?.gateway_inputs_id !== healthz.version) {
    failures.push(
      `TEE reference drift: /api/tee-reference gateway_inputs_id (${teeReference?.gateway_inputs_id}) != /healthz version (${healthz.version})`,
    );
  }
  if (attestation?.confinement_hash && teeReference?.confinement_hash !== attestation.confinement_hash) {
    failures.push(
      `TEE confinement_hash drift: /api/tee-reference (${teeReference?.confinement_hash}) != /v1/ehbp/attestation (${attestation.confinement_hash})`,
    );
  }
  if (attestation?.binary_zdr_proof_sha256 && teeReference?.binary_zdr_proof_sha256 !== attestation.binary_zdr_proof_sha256) {
    failures.push(
      `TEE binary_zdr_proof_sha256 drift: /api/tee-reference (${teeReference?.binary_zdr_proof_sha256}) != /v1/ehbp/attestation (${attestation.binary_zdr_proof_sha256})`,
    );
  }
  return { ok: failures.length === 0, failures };
}

export function verifySnippetModelParity({ modelsResp, snippetModels = CANONICAL_SNIPPET_MODELS }) {
  const failures = [];
  const rows = Array.isArray(modelsResp?.data) ? modelsResp.data : [];
  const liveIds = new Set();
  for (const row of rows) {
    if (typeof row?.id === 'string' && row.id.trim()) liveIds.add(row.id.trim());
    if (Array.isArray(row?.aliases)) {
      for (const alias of row.aliases) {
        if (typeof alias === 'string' && alias.trim()) liveIds.add(alias.trim());
      }
    }
  }
  if (liveIds.size === 0) {
    failures.push('Live GET /v1/models yielded 0 model IDs');
    return { ok: false, failures };
  }
  const checked = new Set();
  for (const [slot, modelId] of Object.entries(snippetModels)) {
    if (typeof modelId !== 'string' || !modelId.trim() || checked.has(modelId)) continue;
    checked.add(modelId);
    if (!liveIds.has(modelId)) {
      failures.push(`Quickstart snippet model "${modelId}" (${slot}) not found in live GET /v1/models`);
    }
  }
  return { ok: failures.length === 0, failures, checkedCount: checked.size };
}

export async function verifyLivePagesTruth({ fetchResource, webBase = DEFAULT_WEB_BASE }) {
  const failures = [];
  for (const path of LIVE_TRUTH_PAGES) {
    const url = `${webBase}${path}`;
    try {
      const res = await fetchResource(url);
      if (!res.ok) {
        failures.push(`Page ${url} returned HTTP ${res.status}`);
        continue;
      }
      if (!res.text || res.text.trim().length < 20) {
        failures.push(`Page ${url} returned empty body`);
        continue;
      }
      if (path === '/openapi.json') {
        try {
          const doc = JSON.parse(res.text);
          if (!doc?.openapi || !doc?.paths) {
            failures.push(`Page ${url} missing openapi/paths keys`);
          }
        } catch (err) {
          failures.push(`Page ${url} invalid JSON: ${err?.message || String(err)}`);
        }
        continue;
      }
      for (const v of findStaleClaimViolations(url, res.text)) {
        failures.push(`Stale live claim on ${v.target} [${v.ruleId}]: ${v.message}`);
      }
    } catch (err) {
      failures.push(`Page ${url} fetch error: ${err?.message || String(err)}`);
    }
  }
  return { ok: failures.length === 0, failures, pageCount: LIVE_TRUTH_PAGES.length };
}

export async function runLiveTruthAudit({
  fetchResource = defaultFetchResource,
  apiBase = DEFAULT_API_BASE,
  webBase = DEFAULT_WEB_BASE,
  snippetModels = CANONICAL_SNIPPET_MODELS,
} = {}) {
  const allFailures = [];
  const apiRes = await verifyApiEndpoints({ fetchResource, apiBase });
  allFailures.push(...apiRes.failures);

  let teeReference = null;
  try {
    const refRes = await fetchResource(`${webBase}/api/tee-reference`);
    if (!refRes.ok) {
      allFailures.push(`${webBase}/api/tee-reference returned HTTP ${refRes.status}`);
    } else {
      teeReference = JSON.parse(refRes.text);
    }
  } catch (err) {
    allFailures.push(`${webBase}/api/tee-reference error: ${err?.message || String(err)}`);
  }

  const teeRes = teeReference
    ? verifyTeeReferenceParity({
        healthz: apiRes.payloads['/healthz'],
        attestation: apiRes.payloads['/v1/ehbp/attestation'],
        teeReference,
      })
    : { ok: false, failures: ['TEE reference check skipped because /api/tee-reference failed'] };
  if (teeReference) allFailures.push(...teeRes.failures);

  const snippetRes = apiRes.payloads['/v1/models']
    ? verifySnippetModelParity({ modelsResp: apiRes.payloads['/v1/models'], snippetModels })
    : { ok: false, failures: ['Snippet model check skipped because /v1/models failed'] };
  if (apiRes.payloads['/v1/models']) allFailures.push(...snippetRes.failures);

  const pagesRes = await verifyLivePagesTruth({ fetchResource, webBase });
  allFailures.push(...pagesRes.failures);

  return {
    ok: allFailures.length === 0,
    checkedAt: new Date().toISOString(),
    failures: allFailures,
    summary: {
      apiEndpointsChecked: LIVE_JSON_ENDPOINTS.length,
      teeParityOk: teeRes.ok,
      snippetModelsChecked: snippetRes.checkedCount || 0,
      livePagesChecked: pagesRes.pageCount,
    },
  };
}

const isEntry = (() => {
  try {
    return process.argv[1] && pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url;
  } catch {
    return false;
  }
})();

if (isEntry) {
  const jsonMode = process.argv.includes('--json');
  const report = await runLiveTruthAudit();
  if (jsonMode) {
    console.log(JSON.stringify(report, null, 2));
  } else if (report.ok) {
    console.log(
      `verify-live-site-truth: OK (${report.summary.apiEndpointsChecked} API endpoints, TEE pins in sync, ${report.summary.snippetModelsChecked} snippet models live, ${report.summary.livePagesChecked} web/docs pages clean)`,
    );
  } else {
    console.error(`verify-live-site-truth: FAILED (${report.failures.length} drift item(s)):`);
    for (const f of report.failures) console.error(`- ${f}`);
  }
  if (!report.ok) process.exit(1);
}
