#!/usr/bin/env node
/**
 * Submits priority malibu.tech URLs to IndexNow (Bing, ChatGPT Search discovery,
 * DuckDuckGo, Yandex) using the public verification file in public/.
 */
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const INDEXNOW_KEY_FILE = 'malibu-indexnow-4c8f1a92b7e3.txt';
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
  '/models/deepseek-v4.1-flash-1214-uncensored-tee/',
  '/models/qwen-4-35b-uncensored/',
  '/affiliate/',
  '/docs/guides/sillytavern',
  '/docs/guides/janitor-ai',
];

export function readCheckedInIndexNowKey(rootDir = ROOT) {
  return readFileSync(join(rootDir, 'public', INDEXNOW_KEY_FILE), 'utf8').trim();
}

export function buildIndexNowPayload(
  paths = DEFAULT_PRIORITY_PATHS,
  { key = readCheckedInIndexNowKey(), keyFile = INDEXNOW_KEY_FILE } = {},
) {
  return {
    host: SITE_HOST,
    key,
    keyLocation: `https://${SITE_HOST}/${keyFile}`,
    urlList: paths.map((p) => (p.startsWith('https://') ? p : `https://${SITE_HOST}${p}`)),
  };
}

export function extractXmlLocs(xml = '') {
  return [...String(xml || '').matchAll(/<loc>\s*([^<\s][^<]*?)\s*<\/loc>/gi)]
    .map((m) => m[1].replace(/&amp;/g, '&').trim())
    .filter(Boolean);
}

function filterSameHostUrls(urls, host = SITE_HOST) {
  const out = new Set();
  for (const raw of urls) {
    try {
      const parsed = new URL(raw, `https://${host}`);
      if (parsed.protocol === 'https:' && parsed.hostname === host) {
        out.add(parsed.toString());
      }
    } catch {
      // Skip malformed URLs from external/unexpected feeds
    }
  }
  return [...out];
}

export async function fetchSitemapUrls(sitemapIndexUrl = `https://${SITE_HOST}/sitemap.xml`, fetchImpl = fetch) {
  const res = await fetchImpl(sitemapIndexUrl);
  if (!res.ok) throw new Error(`Failed to fetch ${sitemapIndexUrl}: HTTP ${res.status}`);
  const xml = await res.text();
  const locs = filterSameHostUrls(extractXmlLocs(xml));
  if (!/<sitemapindex\b/i.test(xml)) {
    return locs;
  }
  const all = new Set();
  for (const childUrl of locs) {
    const childRes = await fetchImpl(childUrl);
    if (!childRes.ok) throw new Error(`Failed to fetch ${childUrl}: HTTP ${childRes.status}`);
    const childXml = await childRes.text();
    for (const url of filterSameHostUrls(extractXmlLocs(childXml))) {
      all.add(url);
    }
  }
  return [...all];
}

export async function runSubmitIndexNow({
  fromSitemap = false,
  sitemapIndexUrl = `https://${SITE_HOST}/sitemap.xml`,
  fetchImpl = fetch,
  batchSize = 10000,
} = {}) {
  const urls = fromSitemap ? await fetchSitemapUrls(sitemapIndexUrl, fetchImpl) : DEFAULT_PRIORITY_PATHS;
  if (!urls.length) {
    throw new Error('No same-host URLs resolved for IndexNow submission.');
  }
  let failed = 0;
  for (let i = 0; i < urls.length; i += batchSize) {
    const batchIdx = Math.floor(i / batchSize) + 1;
    try {
      await submitBatch(urls.slice(i, i + batchSize), batchIdx, fetchImpl);
    } catch (err) {
      failed++;
      console.error(err.message);
    }
  }
  if (failed > 0) {
    throw new Error(`IndexNow submission had ${failed} failed batch(es).`);
  }
  return urls;
}

async function submitBatch(urls, batchIndex, fetchImpl = fetch) {
  const payload = buildIndexNowPayload(urls);
  const resp = await fetchImpl('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(payload),
  });
  const body = await resp.text().catch(() => '');
  console.log(`indexnow batch ${batchIndex}: HTTP ${resp.status} (${payload.urlList.length} URLs)${body ? ` - ${body}` : ''}`);
  if (!resp.ok) {
    throw new Error(`IndexNow batch ${batchIndex} failed with HTTP ${resp.status}`);
  }
}

async function main() {
  // Run post-deploy when using --from-sitemap so IndexNow receives the newly published sitemap URLs.
  const fromSitemap = process.argv.includes('--from-sitemap');
  await runSubmitIndexNow({ fromSitemap });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`submit-indexnow failed: ${err.message}`);
    process.exit(1);
  });
}
