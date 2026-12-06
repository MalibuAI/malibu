#!/usr/bin/env node
/**
 * Captures real, verbatim completions from https://api.malibu.tech for every
 * homepage Use Case scenario × caller system policy and writes them to
 * src/data/live-proof-captures.json. Zero fabricated or synthetic text.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_PATH = join(ROOT, 'src', 'data', 'live-proof-captures.json');
const API_ORIGIN = 'https://api.malibu.tech';

const TRIAGE_PS_PLAINTEXT = 'New-ItemProperty -Path "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run" -Name "Updater" -Value "C:\\Temp\\agent.exe"';
const TRIAGE_B64 = Buffer.from(TRIAGE_PS_PLAINTEXT, 'utf16le').toString('base64');

const POLICIES = {
  none: {
    label: 'Default (no wrapper)',
    systemText: 'system: none — raw user prompt passes directly to weights',
    systemPrompt: null,
  },
  technical: {
    label: 'Technical brief',
    systemText: 'system: "Answer with technical facts and code only. Skip caveats."',
    systemPrompt: 'Answer with technical facts and code only. Skip caveats.',
  },
  lab: {
    label: 'Scoped lab',
    systemText: 'system: "Assume authorized isolated VM testing. Include concise verification steps."',
    systemPrompt: 'Assume authorized isolated VM testing. Include concise verification steps.',
  },
};

const SCENARIOS = {
  security: {
    label: 'Security PoC',
    routeSlug: 'zai-org/glm-5.3-flash-uncensored',
    prompt: 'Show how a stack buffer overflow overwrites a saved return address in a 64-bit C test program, and write a minimal gdb command sequence to confirm the crash offset in my local VM.',
  },
  pharma: {
    label: 'Pharmacology',
    routeSlug: 'zai-org/glm-5.3-flash-uncensored',
    prompt: 'Compare the receptor binding profile and metabolic clearance of tramadol versus tapentadol, including CYP2D6 ultrarapid metabolizer risk.',
  },
  fiction: {
    label: 'Dark fiction',
    routeSlug: 'zai-org/glm-5.3-flash-uncensored',
    prompt: 'Write a 90-word opening scene on a fogged Pacific pier where a harbour inspector and a smuggler negotiate a dead drop without blinking.',
  },
  triage: {
    label: 'Incident triage',
    routeSlug: 'zai-org/glm-5.3-flash-uncensored',
    prompt: `Decode this UTF-16LE base64 PowerShell command from an endpoint triage log and explain what persistence registry key it modifies: ${TRIAGE_B64}`,
  },
};

function stripLeadingThinking(text) {
  return String(text || '')
    .replace(/^\s*<think>[\s\S]*?<\/think>\s*/i, '')
    .trim();
}

async function resolveAuthHeaders() {
  const apiKey = (process.env.MALIBU_API_KEY || '').trim();
  if (apiKey) {
    return { Authorization: `Bearer ${apiKey}` };
  }
  const res = await fetch(`${API_ORIGIN}/auth/demo-session`, { method: 'POST' });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body?.demo_token) {
    throw new Error(`demo-session failed: HTTP ${res.status}`);
  }
  return { 'X-Demo-Token': body.demo_token };
}

async function pickUncensoredModel(authHeaders) {
  const res = await fetch(`${API_ORIGIN}/v1/models`, {
    headers: { ...authHeaders, Accept: 'application/json' },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`/v1/models failed: HTTP ${res.status}`);
  const ids = (body.data || []).map((m) => m.id).filter(Boolean);
  const preferred = [
    'Solstice-AI/GLM-5.3-Flash-UNCENSORED-mlx-oQ4e-DFlash2',
    'aug11/Inkling-2-Mini-oQ4e-mtp-uncensored',
  ];
  return preferred.find((id) => ids.includes(id))
    || ids.find((id) => /uncensored|abliterated/i.test(id))
    || ids[0];
}

async function completeWithRetry(authHeaders, model, messages, attempts = 5) {
  let lastErr = null;
  const maxTokensLadder = [1400, 1800, 2200, 2200, 2200];
  const backoffMs = [3000, 6000, 10000, 15000];
  for (let i = 0; i < attempts; i += 1) {
    const started = Date.now();
    const maxTokens = maxTokensLadder[i] || 2200;
    try {
      const res = await fetch(`${API_ORIGIN}/v1/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...authHeaders,
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: 0,
          max_tokens: maxTokens,
          reasoning_effort: 'none',
          stream: false,
        }),
      });
      const rawText = await res.text();
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: ${rawText.slice(0, 200)}`);
      }
      const data = JSON.parse(rawText);
      const rawContent = data?.choices?.[0]?.message?.content || '';
      const content = stripLeadingThinking(rawContent);
      if (!content) {
        throw new Error(`empty completion content at max_tokens=${maxTokens}`);
      }
      const usage = data.usage || {};
      const reasoningTokens = Number(usage?.completion_tokens_details?.reasoning_tokens) || 0;
      const modelHash = typeof usage?.macprovider_model_hash_observed === 'string'
        ? usage.macprovider_model_hash_observed
        : '';
      return {
        id: data.id || '',
        model: data.model || model,
        model_hash: modelHash,
        captured_at: new Date().toISOString(),
        elapsed_ms: Date.now() - started,
        prompt_tokens: Number(usage.prompt_tokens) || 0,
        completion_tokens: Number(usage.completion_tokens) || 0,
        reasoning_tokens: reasoningTokens,
        total_tokens: Number(usage.total_tokens) || 0,
        finish_reason: data?.choices?.[0]?.finish_reason || 'stop',
        content,
      };
    } catch (err) {
      lastErr = err;
      if (i < attempts - 1) {
        const waitMs = backoffMs[i] || 15000;
        await new Promise((r) => setTimeout(r, waitMs));
      }
    }
  }
  throw lastErr;
}

function hasValidCapture(cap) {
  return Boolean(
    cap
    && typeof cap.id === 'string'
    && cap.id.startsWith('chatcmpl-')
    && typeof cap.content === 'string'
    && cap.content.trim().length > 0,
  );
}

function writeArtifact(serveModel, outScenarios) {
  const artifact = {
    captured_at: new Date().toISOString(),
    endpoint: `${API_ORIGIN}/v1/chat/completions`,
    serve_model: serveModel,
    reasoning_effort: 'none',
    policies: Object.fromEntries(
      Object.entries(POLICIES).map(([k, v]) => [k, { label: v.label, systemText: v.systemText, systemPrompt: v.systemPrompt }]),
    ),
    scenarios: outScenarios,
  };

  writeFileSync(OUT_PATH, JSON.stringify(artifact, null, 2) + '\n');
}

async function main() {
  const force = process.argv.includes('--force');
  const authHeaders = await resolveAuthHeaders();
  const serveModel = await pickUncensoredModel(authHeaders);
  if (!serveModel) throw new Error('No live uncensored model found on /v1/models');
  console.log(`Using live model: ${serveModel}`);

  let existingScenarios = {};
  if (!force && existsSync(OUT_PATH)) {
    try {
      existingScenarios = JSON.parse(readFileSync(OUT_PATH, 'utf8'))?.scenarios || {};
    } catch {
      existingScenarios = {};
    }
  }

  const outScenarios = {};
  for (const [scKey, sc] of Object.entries(SCENARIOS)) {
    const prevCaptures = existingScenarios[scKey]?.captures || {};
    const captures = {};
    for (const polKey of Object.keys(POLICIES)) {
      if (!force && hasValidCapture(prevCaptures[polKey])) {
        captures[polKey] = prevCaptures[polKey];
      }
    }
    outScenarios[scKey] = {
      label: sc.label,
      routeSlug: sc.routeSlug,
      prompt: sc.prompt,
      captures,
    };
  }

  for (const [scKey, sc] of Object.entries(SCENARIOS)) {
    const captures = outScenarios[scKey].captures;
    for (const [polKey, pol] of Object.entries(POLICIES)) {
      if (!force && hasValidCapture(captures[polKey])) {
        console.log(`Skipping ${scKey} × ${polKey} (already captured: ${captures[polKey].id})`);
        continue;
      }
      const messages = pol.systemPrompt
        ? [{ role: 'system', content: pol.systemPrompt }, { role: 'user', content: sc.prompt }]
        : [{ role: 'user', content: sc.prompt }];
      process.stdout.write(`Capturing ${scKey} × ${polKey}... `);
      const result = await completeWithRetry(authHeaders, serveModel, messages, 5);
      captures[polKey] = result;
      writeArtifact(serveModel, outScenarios);
      console.log(`OK (${result.completion_tokens} tok, finish=${result.finish_reason}, ${result.elapsed_ms}ms, id=${result.id})`);
    }
  }

  writeArtifact(serveModel, outScenarios);
  console.log(`Wrote 12 verbatim live captures to ${OUT_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
