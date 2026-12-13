#!/usr/bin/env node
/**
 * Submits priority malibu.tech URLs to IndexNow (Bing, ChatGPT Search discovery,
 * DuckDuckGo, Yandex) using the public verification file in public/.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const INDEXNOW_KEY_FILE = 'malibu-indexnow-public-key-2026.txt';
export const SITE_HOST = 'malibu.tech';

export const DEFAULT_PRIORITY_PATHS = [
  '/',
  '/uncensored/',
  '/uncensored/sillytavern-janitor-ai-uncensored-models/',
  '/vs/unrestrictable/',
  '/vs/openrouter/',
  '/vs/featherless/',
  '/vs/nanogpt/',
  '/vs/near-ai/',
  '/vs/character-ai-api/',
  '/models/glm-5.3-flash-uncensored/',
  '/models/deepseek-v4.1-flash-uncensored/',
  '/models/deepseek-v4.1-flash-uncensored-tee/',
  '/models/qwen-4-35b-uncensored/',
  '/affiliate/',
  '/docs/guides/sillytavern',
  '/docs/guides/janitor-ai',
];

export function readCheckedInIndexNowKey(rootDir = ROOT) {
  return readFileSync(join(rootDir, 'public', INDEXNOW_KEY_FILE), 'utf8').trim();
}

export function buildIndexNowPayload(paths = DEFAULT_PRIORITY_PATHS, key = readCheckedInIndexNowKey()) {
  return {
    host: SITE_HOST,
    key,
    keyLocation: `https://${SITE_HOST}/${key}.txt`,
    urlList: paths.map((p) => (p.startsWith('https://') ? p : `https://${SITE_HOST}${p}`)),
  };
}

async function main() {
  const key = readCheckedInIndexNowKey();
  const payload = buildIndexNowPayload(DEFAULT_PRIORITY_PATHS, key);
  const resp = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(payload),
  });
  const body = await resp.text().catch(() => '');
  console.log(`indexnow: HTTP ${resp.status} (${payload.urlList.length} URLs)${body ? ` - ${body}` : ''}`);
  if (!resp.ok) {
    process.exit(1);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`submit-indexnow failed: ${err.message}`);
    process.exit(1);
  });
}
