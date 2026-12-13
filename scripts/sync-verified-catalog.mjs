#!/usr/bin/env node
/**
 * Syncs the public capability, limits, and reasoning-effort table in
 * docs/operations/model-catalog.mdx from MalibuAI/malibu-core's generated
 * catalog/dist/verified-models.json (or live GET https://api.malibu.tech/v1/models).
 *
 * Usage:
 *   node scripts/sync-verified-catalog.mjs                      # fetch verified-models.json and update docs
 *   node scripts/sync-verified-catalog.mjs --live               # fetch https://api.malibu.tech/v1/models
 *   node scripts/sync-verified-catalog.mjs --input <file.json>  # read local JSON
 *   node scripts/sync-verified-catalog.mjs --check              # fail if docs are out of sync
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DOCS_EXCLUDED_TERM } from './catalog-constants.mjs';

export { DOCS_EXCLUDED_TERM };

export const DEFAULT_VERIFIED_URL =
  'https://raw.githubusercontent.com/MalibuAI/malibu-core/main/catalog/dist/verified-models.json';
export const DEFAULT_LIVE_URL = 'https://api.malibu.tech/v1/models';

export const BEGIN_MARKER = '{/* BEGIN VERIFIED_MODEL_CATALOG */}';
export const END_MARKER = '{/* END VERIFIED_MODEL_CATALOG */}';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_DOC_PATH = join(ROOT, 'docs', 'operations', 'model-catalog.mdx');

const TIER_LABELS = {
  tee: 'NVIDIA TEE',
  routed: 'Routed',
  apple_silicon: 'Apple Silicon',
};

export function formatTokens(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return '—';
  if (v >= 1_000_000) {
    const m = v / 1_000_000;
    return `${Number.isInteger(m) ? m : m.toFixed(2).replace(/\.?0+$/, '')}M`;
  }
  if (v >= 1_000) {
    const k = v / 1_000;
    return `${Number.isInteger(k) ? k : k.toFixed(1).replace(/\.0$/, '')}K`;
  }
  return String(v);
}

function escapeCell(s) {
  return String(s ?? '')
    .replace(/\|/g, '\\|')
    .replace(/[`<>{}]/g, '')
    .replace(/\r?\n/g, ' ');
}

/**
 * Normalizes either malibu.verified-models.v1 ({ models: [...] }) or live
 * GET /v1/models ({ data: [...] }) into a deterministic sorted array.
 */
export function normalizeCatalogPayload(payload) {
  const rawList = Array.isArray(payload?.models)
    ? payload.models
    : (Array.isArray(payload?.data) ? payload.data : null);
  if (!rawList) {
    throw new Error('Catalog payload must contain a models[] or data[] array.');
  }

  const out = [];
  for (const m of rawList) {
    if (!m || typeof m.id !== 'string' || !m.id.trim()) continue;
    if (m.status === 'deprecated') continue;
    const caps = m.capabilities && typeof m.capabilities === 'object' ? m.capabilities : {};
    const trustTier = m.trust_tier
      || (m.id.endsWith('-tee') ? 'tee' : (m.routed ? 'routed' : 'apple_silicon'));
    const efforts = Array.isArray(caps.supported_reasoning_efforts)
      ? caps.supported_reasoning_efforts.filter((e) => typeof e === 'string' && e.trim())
      : [];
    const contextWindow = Number(m.context_window ?? m.context_length ?? m.max_context_tokens ?? caps.context_length ?? 0) || 0;
    const maxOutputTokens = Number(m.max_output_tokens ?? caps.max_output_tokens ?? 0) || 0;
    const verified = m.verification?.status === 'verified';

    out.push({
      id: m.id.trim(),
      displayName: String(m.display_name || m.id).trim(),
      trustTier,
      uncensored: Boolean(m.uncensored),
      contextWindow,
      maxOutputTokens,
      vision: Boolean(caps.vision),
      tools: Boolean(caps.tools),
      customTools: Boolean(caps.custom_tools),
      reasoning: Boolean(caps.reasoning),
      supportedReasoningEfforts: efforts,
      responseFormat: Boolean(caps.response_format),
      verified,
    });
  }

  out.sort((a, b) => (a.id < b.id ? -1 : (a.id > b.id ? 1 : 0)));
  return out;
}

export function renderVerifiedCatalogSection(models) {
  const visible = models.filter((m) => !DOCS_EXCLUDED_TERM.test(m.id));
  const omittedCount = models.length - visible.length;
  const verifiedCount = visible.filter((m) => m.verified).length;
  const omittedNote = omittedCount > 0
    ? ` (${omittedCount} additional build${omittedCount === 1 ? '' : 's'} listed directly in \`GET /v1/models\`.)`
    : '';
  const lines = [
    BEGIN_MARKER,
    `Generated from \`MalibuAI/malibu-core\` (\`catalog/dist/verified-models.json\`). Lists **${visible.length} active models** (**${verifiedCount} probe-verified** via live capability checks).${omittedNote} Run \`npm run catalog:sync\` to refresh.`,
    '',
    '| Canonical ID | Tier | Context | Max output | Capabilities | Reasoning efforts | Status |',
    '| --- | --- | ---: | ---: | --- | --- | --- |',
  ];

  for (const m of visible) {
    const caps = [];
    if (m.vision) caps.push('Vision');
    if (m.tools) caps.push('Tools');
    if (m.customTools) caps.push('Custom tools');
    if (m.responseFormat) caps.push('JSON');
    const capsText = caps.length ? caps.join(', ') : '—';
    const effortsText = m.reasoning && m.supportedReasoningEfforts.length
      ? m.supportedReasoningEfforts.map((e) => `\`${escapeCell(e)}\``).join(', ')
      : '—';
    const tierText = TIER_LABELS[m.trustTier] || escapeCell(m.trustTier);
    const statusText = m.verified ? 'Probe-verified' : 'Declared';
    lines.push(
      `| \`${escapeCell(m.id)}\` | ${tierText} | ${formatTokens(m.contextWindow)} | ${formatTokens(m.maxOutputTokens)} | ${capsText} | ${effortsText} | ${statusText} |`,
    );
  }

  lines.push(END_MARKER);
  return lines.join('\n');
}

export function spliceCatalogSection(docContent, renderedSection) {
  const start = docContent.indexOf(BEGIN_MARKER);
  const end = docContent.indexOf(END_MARKER);
  if (start === -1 || end === -1 || end < start) {
    throw new Error(`Document is missing ${BEGIN_MARKER} ... ${END_MARKER} markers.`);
  }
  return docContent.slice(0, start) + renderedSection + docContent.slice(end + END_MARKER.length);
}

async function fetchJson(url) {
  const parsed = new URL(url);
  const isLocalHttp = parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost');
  if (parsed.protocol !== 'https:' && !isLocalHttp) {
    throw new Error(`Refusing non-HTTPS catalog URL: ${url}`);
  }
  const resp = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'malibu-catalog-sync/1' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!resp.ok) {
    throw new Error(`Failed to fetch ${url}: HTTP ${resp.status}`);
  }
  return resp.json();
}

function parseArgs(argv) {
  const opts = { input: '', url: DEFAULT_VERIFIED_URL, live: false, check: false, doc: DEFAULT_DOC_PATH };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--check') opts.check = true;
    else if (a === '--live') { opts.live = true; opts.url = DEFAULT_LIVE_URL; }
    else if (a === '--input' && argv[i + 1]) opts.input = argv[++i];
    else if (a === '--url' && argv[i + 1]) opts.url = argv[++i];
    else if (a === '--doc' && argv[i + 1]) opts.doc = resolve(argv[++i]);
    else throw new Error(`Unknown argument: ${a}`);
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const payload = opts.input
    ? JSON.parse(readFileSync(resolve(opts.input), 'utf8'))
    : await fetchJson(opts.url);
  const models = normalizeCatalogPayload(payload);
  const section = renderVerifiedCatalogSection(models);
  const current = readFileSync(opts.doc, 'utf8');
  const next = spliceCatalogSection(current, section);

  if (opts.check) {
    if (current !== next) {
      console.error(`${opts.doc} is out of sync with the verified model catalog. Run: npm run catalog:sync`);
      process.exit(1);
    }
    console.log(`OK: ${opts.doc} matches ${models.length} models.`);
    return;
  }

  writeFileSync(opts.doc, next, 'utf8');
  console.log(`Updated ${opts.doc} with ${models.length} models.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`sync-verified-catalog: ${err.message}`);
    process.exit(1);
  });
}
