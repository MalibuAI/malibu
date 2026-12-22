import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { findStaleClaimViolations } from '../scripts/lib/live-claim-rules.mjs';
import { validateRepoClaims } from '../scripts/validate-docs-claims.mjs';
import {
  verifyTeeReferenceParity,
  verifySnippetModelParity,
  runLiveTruthAudit,
  LIVE_JSON_ENDPOINTS,
  LIVE_TRUTH_PAGES,
} from '../scripts/verify-live-site-truth.mjs';

test('verifyTeeReferenceParity passes when healthz, attestation, and /api/tee-reference match and fails on drift', () => {
  const base = {
    healthz: { status: 'ok', version: 'f70ae3b4' },
    attestation: { confinement_hash: 'c01a', binary_zdr_proof_sha256: '1b9a' },
    teeReference: {
      status: 'OK',
      pin_state: 'pinned',
      gateway_inputs_id: 'f70ae3b4',
      confinement_hash: 'c01a',
      binary_zdr_proof_sha256: '1b9a',
    },
  };
  assert.equal(verifyTeeReferenceParity(base).ok, true);

  const drifted = verifyTeeReferenceParity({
    ...base,
    teeReference: { ...base.teeReference, gateway_inputs_id: 'old_digest' },
  });
  assert.equal(drifted.ok, false);
  assert.match(drifted.failures[0], /TEE reference drift/);

  const proofDrift = verifyTeeReferenceParity({
    ...base,
    teeReference: { ...base.teeReference, binary_zdr_proof_sha256: 'wrong' },
  });
  assert.equal(proofDrift.ok, false);
  assert.match(proofDrift.failures[0], /binary_zdr_proof_sha256 drift/);
});

test('verifySnippetModelParity verifies snippet IDs against /v1/models IDs and aliases', () => {
  const modelsResp = {
    data: [
      { id: 'glm-5.3-flash-uncensored' },
      { id: 'anthropic/claude-sonnet-5.5', aliases: ['claude-sonnet-5.5'] },
    ],
  };
  const pass = verifySnippetModelParity({
    modelsResp,
    snippetModels: { claudeCode: 'claude-sonnet-5.5', freeCurl: 'glm-5.3-flash-uncensored' },
  });
  assert.equal(pass.ok, true);

  const fail = verifySnippetModelParity({
    modelsResp,
    snippetModels: { missing: 'retired-model-id' },
  });
  assert.equal(fail.ok, false);
  assert.match(fail.failures[0], /retired-model-id/);
});

test('runLiveTruthAudit passes on aligned mock live responses and flags stale docs claim in live HTML', async () => {
  const mockRoutes = new Map([
    ['https://api.malibu.tech/healthz', { ok: true, status: 200, text: JSON.stringify({ status: 'ok', version: 'v123' }) }],
    ['https://api.malibu.tech/v1/models', { ok: true, status: 200, text: JSON.stringify({ data: [{ id: 'glm-5.3-flash-uncensored' }] }) }],
    ['https://api.malibu.tech/v1/ehbp/attestation', { ok: true, status: 200, text: JSON.stringify({ confinement_hash: 'ch1', binary_zdr_proof_sha256: 'bz1' }) }],
    ['https://www.malibu.tech/api/tee-reference', { ok: true, status: 200, text: JSON.stringify({ status: 'OK', pin_state: 'pinned', gateway_inputs_id: 'v123', confinement_hash: 'ch1', binary_zdr_proof_sha256: 'bz1' }) }],
  ]);
  for (const p of LIVE_JSON_ENDPOINTS) {
    if (!mockRoutes.has(`https://api.malibu.tech${p}`)) {
      mockRoutes.set(`https://api.malibu.tech${p}`, { ok: true, status: 200, text: '{}' });
    }
  }
  for (const p of LIVE_TRUTH_PAGES) {
    mockRoutes.set(`https://www.malibu.tech${p}`, {
      ok: true,
      status: 200,
      text: p === '/openapi.json' ? '{"openapi":"3.1.0","paths":{}}' : '<html><body>Eligible accounts get 1,000,000 free tokens/day.</body></html>',
    });
  }

  const fetchResource = async (url) => mockRoutes.get(url) || { ok: false, status: 404, text: 'not found' };
  const clean = await runLiveTruthAudit({ fetchResource, snippetModels: { freeCurl: 'glm-5.3-flash-uncensored' } });
  assert.equal(clean.ok, true);

  mockRoutes.set('https://www.malibu.tech/docs/getting-started/introduction', {
    ok: true,
    status: 200,
    text: '<p>Every account starts with <strong>1,000,000 free tokens/day</strong>.</p>',
  });
  const drifted = await runLiveTruthAudit({ fetchResource, snippetModels: { freeCurl: 'glm-5.3-flash-uncensored' } });
  assert.equal(drifted.ok, false);
  assert.match(drifted.failures[0], /unconditional-every-account-1m/);
});

test('validateRepoClaims blocks stale free-tier claims across docs and console', () => {
  const realErrors = validateRepoClaims();
  assert.deepEqual(realErrors, []);

  assert.equal(findStaleClaimViolations('doc.mdx', 'Every account gets **1,000,000 free tokens per day**.')[0].ruleId, 'unconditional-every-account-1m');
  assert.equal(findStaleClaimViolations('console.js', "const msg = a < b && c > d ? 'Every account starts with 1M free tokens' : '';")[0].ruleId, 'unconditional-every-account-1m');
  assert.equal(findStaleClaimViolations('console/index.html', '<script>const x = a < b && c > d; const m = "Every account starts with 1M free tokens";</script>')[0].ruleId, 'unconditional-every-account-1m');
  assert.equal(findStaleClaimViolations('console.js', "hint: 'Affiliate & paid Base USDC access (1M free tokens/day)'")[0].ruleId, 'prepaid-hint-claims-1m');

  const tmp = mkdtempSync(join(tmpdir(), 'malibu-truth-'));
  try {
    mkdirSync(join(tmp, 'docs/network'), { recursive: true });
    mkdirSync(join(tmp, 'docs/guides'), { recursive: true });
    mkdirSync(join(tmp, 'docs/api'), { recursive: true });
    mkdirSync(join(tmp, 'console'), { recursive: true });
    for (const f of [
      'docs/network/benchmarks-and-methodology.mdx',
      'docs/network/threat-model.mdx',
      'docs/network/toploc.mdx',
      'docs/network/glossary.mdx',
      'docs/guides/pricing-comparison.mdx',
      'docs/guides/provider-economics.mdx',
      'docs/guides/economics.mdx',
      'docs/status.mdx',
      'docs/roadmap.mdx',
      'docs/changelog.mdx',
    ]) {
      writeFileSync(join(tmp, f), 'ok\n');
    }
    writeFileSync(
      join(tmp, 'docs/litepaper.mdx'),
      '/network/benchmarks-and-methodology /guides/pricing-comparison /guides/provider-economics /guides/economics /network/threat-model /network/toploc /agentic/buyer-side-validation /status 90% 70% Every account starts with 1M free tokens/day\n',
    );
    writeFileSync(join(tmp, 'docs/status.mdx'), 'api.malibu.tech/v1/stats/overview api.malibu.tech/v1/rate-card\n');
    writeFileSync(join(tmp, 'console/api.js'), "return { hint: 'Affiliate & paid Base USDC access (1M free tokens/day)' };\n");
    const errs = validateRepoClaims(tmp);
    assert.ok(errs.some((e) => e.includes('unconditional-every-account-1m')));
    assert.ok(errs.some((e) => e.includes('prepaid-hint-claims-1m')));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('the withdrawal rule flags promises, not the statement that balances cannot be withdrawn', () => {
  for (const claim of ['Base USDC deposits and withdrawals', 'deposits &amp; withdrawals', 'Withdraw unused Base USDC anytime', 'credits funded (and withdrawable) over Base USDC']) {
    assert.equal(findStaleClaimViolations('docs/x.mdx', claim)[0]?.ruleId, 'buyer-withdrawals', claim);
  }
  assert.deepEqual(findStaleClaimViolations('docs/x.mdx', 'Unused balances do not expire but cannot be withdrawn.'), []);
});
