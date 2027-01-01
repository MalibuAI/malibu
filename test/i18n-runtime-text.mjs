/** English text that page scripts write after load, for test/language-pages.test.mjs. */
import { readFileSync } from 'node:fs';

import { classifyTryError, formatTryMetrics } from '../src/uncensored-try-helpers.mjs';
import { CREATOR_HINT } from '../src/affiliate-share.mjs';
import { CTA_LABELS, FIRST_MONTH_LABEL, flagCopy, standardSummary } from '../src/unlimited-copy.mjs';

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
  ...['M', 'B', 'T'].flatMap((unit) => [`~4.5${unit}/mo pace · 900,000 req`, `~4.5${unit}/mo pace · 1.5M req`]),
  ...Object.values(CTA_LABELS).flatMap((label) => [label.full, label.short]),
  ...Object.values(FIRST_MONTH_LABEL),
  CREATOR_HINT,
  ...flags.flatMap((f) => [
    ...['hero-micro', 'pay-ways', 'pricing-intro', 'closing', 'sticky', 'std-summary'].map((key) => flagCopy(key, f)),
    standardSummary('annual', f),
    standardSummary('monthly', f),
  ]).flatMap(blocks),
];
