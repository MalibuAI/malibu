/** English text that page scripts write after load, for test/zh-pages.test.mjs. */
import { readFileSync } from 'node:fs';

import { WORKLOAD_PRESETS } from '../src/plans-data.mjs';
import { classifyTryError, formatTryMetrics } from '../src/uncensored-try-helpers.mjs';
import { CTA_LABELS, flagCopy, standardSummary } from '../src/unlimited-copy.mjs';

const flags = [];
for (const cardSubscriptionEnabled of [true, false]) {
  for (const trialEnabled of [true, false]) {
    for (const annualEnabled of [true, false]) {
      if (cardSubscriptionEnabled || !(trialEnabled || annualEnabled)) flags.push({ cardSubscriptionEnabled, trialEnabled, annualEnabled });
    }
  }
}
// Bold parts are separate blocks on the page.
const blocks = (html) => {
  const inner = /<strong>(.*?)<\/strong>/.exec(html);
  return inner ? [inner[1]] : [html];
};

const tryErrors = [
  [{ code: 'quota_exhausted' }, { usedSavedKey: true }],
  [{ code: 'quota_exhausted' }, { hasSavedKey: true }],
  [{ code: 'quota_exhausted' }],
  [{ code: 'routed_model_demo_forbidden' }],
  [{ status: 429 }],
  [{ status: 503 }],
  [{}],
].map((args) => classifyTryError(...args).message);
const tryMetrics = [
  { ttftMs: 320 },
  { ttftMs: 1500, usage: { total_tokens: 40 } },
  { ttftMs: 320, usage: { completion_tokens: 90 } },
  { ttftMs: 1500, usage: { completion_tokens: 90 }, timing: { decodeMs: 900 } },
  { usage: { completion_tokens: 90 }, timing: { decodeMs: 900 } },
].map(formatTryMetrics);
// Fixed lines the /uncensored/ demo chat writes, read from its source.
const trySource = readFileSync(new URL('../src/uncensored-try-helpers.mjs', import.meta.url), 'utf8');
const tryStatus = [...trySource.matchAll(/'((?:[A-Z(][^'\n]*?(?:\.\.\.|\.\)?))|You|Model|Notice|Copied)'/g)].map((m) => m[1]);

export const RUNTIME_TEXT = [
  ...tryErrors,
  ...tryMetrics,
  ...tryMetrics.map((line) => `No visible reply returned (${line}).`),
  ...tryStatus,
  'Live PAYG',
  ...Object.values(WORKLOAD_PRESETS).flatMap((w) => ['Live', 'Published'].map((source) => `${w.mixText} on GLM 5.3 (z-ai/glm-5.3). ${source} PAYG rate $1 / $2 per 1M. 100% of deposit stays spendable forever.`)),
  ...Object.values(CTA_LABELS).flatMap((label) => [label.full, label.short]),
  ...flags.flatMap((f) => [
    ...['hero-micro', 'pricing-intro', 'closing', 'sticky', 'std-summary'].map((key) => flagCopy(key, f)),
    standardSummary('annual', f),
    standardSummary('monthly', f),
  ]).flatMap(blocks),
];
