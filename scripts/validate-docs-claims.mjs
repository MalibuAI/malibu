#!/usr/bin/env node
/**
 * Validates docs evidence links, router IA guardrails, and blocks stale live-API claims.
 * Run: node scripts/validate-docs-claims.mjs
 */
import { readFileSync, existsSync, readdirSync, statSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { findStaleClaimViolations } from './lib/live-claim-rules.mjs';

const defaultRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

const REQUIRED_EVIDENCE_PAGES = [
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
];

const LITEPAPER_REQUIRED_LINKS = [
  '/network/benchmarks-and-methodology',
  '/guides/pricing-comparison',
  '/guides/provider-economics',
  '/guides/economics',
  '/network/threat-model',
  '/network/toploc',
  '/agentic/buyer-side-validation',
  '/status',
];

const BANNED_UNQUALIFIED = [
  { pattern: /\blive P2P\b/i, message: 'Use "coordinated inference network" — not "live P2P"' },
  { pattern: /\bNo tampering\b/i, message: '"No tampering" requires TOPLOC live — use threat-model language' },
  { pattern: /Nobody else has a reason to build this/i, message: 'Competitive absolute — credit overlapping networks' },
];

function walkFiles(dir, extensions, acc = []) {
  if (!existsSync(dir)) return acc;
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walkFiles(path, extensions, acc);
    else if (extensions.some((ext) => name.endsWith(ext))) acc.push(path);
  }
  return acc;
}

export function validateRepoClaims(root = defaultRoot) {
  const docsDir = join(root, 'docs');
  const docsJsonPath = join(docsDir, 'docs.json');
  const litepaperPath = join(docsDir, 'litepaper.mdx');
  const messagesPath = join(docsDir, 'api', 'messages.mdx');
  const statusPath = join(docsDir, 'status.mdx');
  const errors = [];

  if (!existsSync(litepaperPath)) {
    errors.push('docs/litepaper.mdx not found');
    return errors;
  }

  const litepaper = readFileSync(litepaperPath, 'utf8');
  const messagesDoc = existsSync(messagesPath) ? readFileSync(messagesPath, 'utf8') : '';
  const status = existsSync(statusPath) ? readFileSync(statusPath, 'utf8') : '';

  if (existsSync(docsJsonPath)) {
    const docsJson = JSON.parse(readFileSync(docsJsonPath, 'utf8'));
    const rootRedirect = (docsJson.redirects || []).find((r) => r.source === '/');
    if (!rootRedirect || rootRedirect.destination !== '/getting-started/introduction') {
      errors.push('docs/docs.json: root "/" redirect must point to /getting-started/introduction');
    }
  }

  for (const rel of REQUIRED_EVIDENCE_PAGES) {
    if (!existsSync(join(root, rel))) {
      errors.push(`missing evidence page: ${rel}`);
    }
  }

  for (const link of LITEPAPER_REQUIRED_LINKS) {
    if (!litepaper.includes(link)) {
      errors.push(`litepaper missing required evidence link: ${link}`);
    }
  }

  for (const { pattern, message } of BANNED_UNQUALIFIED) {
    if (pattern.test(litepaper)) {
      errors.push(`litepaper banned claim: ${message}`);
    }
  }

  if (!litepaper.includes('90%') || !/70[%¢]|70\/12\/18/.test(litepaper)) {
    errors.push('litepaper must distinguish today (90%) vs launch (70%) economics');
  }

  if (/\bnot Claude\b/i.test(messagesDoc)) {
    errors.push('docs/api/messages.mdx: must not claim Malibu does not serve Claude — live Claude models are routed on /v1/messages');
  }

  if (!status.includes('api.malibu.tech/v1/stats/overview')) {
    errors.push('status.mdx must document https://api.malibu.tech/v1/stats/overview');
  }

  if (!status.includes('api.malibu.tech/v1/rate-card')) {
    errors.push('status.mdx must document https://api.malibu.tech/v1/rate-card');
  }

  const marketingPages = [
    ['index.html', join(root, 'index.html')],
    ['host/index.html', join(root, 'host/index.html')],
  ];
  for (const [rel, path] of marketingPages) {
    if (!existsSync(path)) continue;
    const text = readFileSync(path, 'utf8');
    if (/earn USDC \+ \$MALIBU/i.test(text) || /USDC and \$MALIBU in real time/i.test(text)) {
      errors.push(`${rel}: live earn copy must not sell $MALIBU in present tense — USDC today, token at launch`);
    }
    for (const v of findStaleClaimViolations(rel, text)) {
      errors.push(`${v.target}: ${v.message} [${v.ruleId}]`);
    }
  }

  const staleDefault = 'mlx-community/Qwen2.5-7B-Instruct-4bit';
  for (const file of walkFiles(docsDir, ['.mdx', '.md'])) {
    const text = readFileSync(file, 'utf8');
    const rel = file.slice(root.length + 1);

    if (text.includes(staleDefault)) {
      errors.push(`${rel}: stale default model ${staleDefault} — use a warm ID`);
    }

    if (
      text.includes('Augustas11/macprovider') &&
      !/^docs\/(cli|operations)\//.test(rel)
    ) {
      errors.push(`${rel}: stale repo reference Augustas11/macprovider — use MalibuAI/malibu-apple`);
    }

    for (const v of findStaleClaimViolations(rel, text)) {
      errors.push(`${v.target}: ${v.message} [${v.ruleId}]`);
    }
  }

  const consoleDir = join(root, 'console');
  for (const file of walkFiles(consoleDir, ['.html', '.js', '.mjs'])) {
    const text = readFileSync(file, 'utf8');
    const rel = file.slice(root.length + 1);
    for (const v of findStaleClaimViolations(rel, text)) {
      errors.push(`${v.target}: ${v.message} [${v.ruleId}]`);
    }
  }

  return errors;
}

const isEntry = (() => {
  try {
    return process.argv[1] && pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url;
  } catch {
    return false;
  }
})();

if (isEntry) {
  const errors = validateRepoClaims(defaultRoot);
  if (errors.length === 0) {
    console.log('validate-docs-claims: OK — evidence pages, router IA, and live API guardrails verified');
  } else {
    for (const msg of errors) console.error(msg);
    console.error(`validate-docs-claims: ${errors.length} check(s) failed`);
    process.exit(1);
  }
}
