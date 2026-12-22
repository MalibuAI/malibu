/** English text that page scripts write after load, for test/zh-pages.test.mjs. */
import { WORKLOAD_PRESETS } from '../src/plans-data.mjs';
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

export const RUNTIME_TEXT = [
  'Live PAYG',
  ...Object.values(WORKLOAD_PRESETS).flatMap((w) => ['Live', 'Published'].map((source) => `${w.mixText} on GLM 5.3 (z-ai/glm-5.3). ${source} PAYG rate $1 / $2 per 1M. 100% of deposit stays spendable forever.`)),
  ...Object.values(CTA_LABELS).flatMap((label) => [label.full, label.short]),
  ...flags.flatMap((f) => [
    ...['hero-micro', 'pricing-intro', 'closing', 'sticky', 'std-summary'].map((key) => flagCopy(key, f)),
    standardSummary('annual', f),
    standardSummary('monthly', f),
  ]).flatMap(blocks),
];
