#!/usr/bin/env node
// Prints the product survey results. Read-only.
//   node --env-file=.env scripts/survey-results.mjs            totals and comments
//   node --env-file=.env scripts/survey-results.mjs --json     every answer, with account ids and emails
// Needs KV_REST_API_URL and KV_REST_API_TOKEN (same values as in Vercel).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SURVEY } from '../src/product-survey.mjs';

const pct = (n, of) => `${of ? Math.round((100 * n) / of) : 0}%`.padStart(4);

export function summarize(rows) {
  const lines = [`${SURVEY.id}: ${rows.length} answers`];
  const tally = (options, picks) => options
    .map((o) => [o.label, picks.filter((p) => p.includes(o.id)).length])
    .sort((a, b) => b[1] - a[1])
    .forEach(([label, n]) => lines.push(`  ${pct(n, picks.length)}  ${label} (${n})`));
  for (const q of SURVEY.questions) {
    const got = rows.map((r) => r.answers?.[q.id]).filter((v) => v !== undefined);
    lines.push('', `${q.label}  [${got.length} answered]`);
    if (q.type === 'multi') tally(q.options, got);
    const typed = q.type === 'multi' ? rows.map((r) => r.answers?.[`${q.id}_other`]).filter(Boolean) : got;
    typed.forEach((t) => lines.push(`  - ${t.replace(/\s+/g, ' ')}`));
  }
  return lines.join('\n');
}

/** Runs one Redis command and returns its result. */
export async function redis(command) {
  const url = String(process.env.KV_REST_API_URL || '').trim().replace(/\/+$/, '');
  const token = String(process.env.KV_REST_API_TOKEN || '').trim();
  if (!url.startsWith('https://') || !token) throw new Error('Set KV_REST_API_URL and KV_REST_API_TOKEN.');
  const r = await fetch(`${url}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify([command]),
    signal: AbortSignal.timeout(15000),
  });
  const [out] = r.ok ? await r.json() : [];
  if (!out || out.error) throw new Error(`The answer store did not reply as expected (${r.status}).`);
  return out.result;
}

async function main() {
  const flat = (await redis(['HGETALL', `survey:${SURVEY.id}:answers`])) || [];
  const rows = [];
  for (let i = 0; i < flat.length; i += 2) rows.push({ account: flat[i], ...JSON.parse(flat[i + 1]) });
  console.log(process.argv.includes('--json') ? JSON.stringify(rows, null, 2) : summarize(rows));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
