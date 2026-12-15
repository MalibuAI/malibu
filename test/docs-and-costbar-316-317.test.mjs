import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { validateRepoClaims } from '../scripts/validate-docs-claims.mjs';
import {
  AGENT_TOKEN_MIX,
  buildPricingCatalog,
  computeAgentTokenCostCards,
  renderAgentTokenCostBar,
} from '../src/models-data.mjs';

const ROOT = resolve(process.cwd());

const TOOL_INTEGRATION_PAGES = [
  'docs/integrations/claude-code.mdx',
  'docs/integrations/codex-cli.mdx',
  'docs/integrations/cursor.mdx',
  'docs/integrations/cline.mdx',
  'docs/integrations/kilo-code.mdx',
  'docs/integrations/opencode.mdx',
  'docs/integrations/aider.mdx',
  'docs/integrations/zed.mdx',
  'docs/integrations/roo-code.mdx',
  'docs/integrations/continue.mdx',
  'docs/integrations/open-webui.mdx',
  'docs/integrations/librechat.mdx',
  'docs/integrations/lobechat.mdx',
  'docs/guides/sillytavern.mdx',
  'docs/integrations/chatbox.mdx',
];

test('#316 dedicated integration docs cover all 15 tools, docs.json nav, Cursor anthropic/ note, and hero SETUP.md button', () => {
  const docsJson = JSON.parse(readFileSync(resolve(ROOT, 'docs/docs.json'), 'utf8'));
  const allNavPages = new Set(
    (docsJson.navigation?.groups || []).flatMap((g) => g.pages || []),
  );

  for (const rel of TOOL_INTEGRATION_PAGES) {
    const abs = resolve(ROOT, rel);
    assert.equal(existsSync(abs), true, `Missing integration doc ${rel}`);
    const content = readFileSync(abs, 'utf8');
    assert.ok(content.includes('https://api.malibu.tech'), `${rel} missing api.malibu.tech endpoint`);
    assert.ok(content.includes('glm-5.3-flash-uncensored'), `${rel} missing canonical free default model ID`);
    assert.ok(content.includes('deepseek-v4.1-flash-uncensored-tee'), `${rel} missing TEE model ID`);
    const navSlug = rel.replace(/^docs\//, '').replace(/\.mdx$/, '');
    assert.equal(allNavPages.has(navSlug), true, `${navSlug} not wired into docs/docs.json`);
  }

  const cursorDoc = readFileSync(resolve(ROOT, 'docs/integrations/cursor.mdx'), 'utf8');
  assert.ok(cursorDoc.includes('anthropic/claude-sonnet-5.5'), 'cursor.mdx missing anthropic/ prefix rule');

  const homeHtml = readFileSync(resolve(ROOT, 'index.html'), 'utf8');
  assert.ok(homeHtml.includes('data-copy-setup-prompt'), 'index.html missing hero SETUP.md copy button');
  assert.ok(homeHtml.includes('https://malibu.tech/SETUP.md'), 'index.html missing SETUP.md prompt payload');
  assert.ok(homeHtml.includes('aria-live="polite"'), 'index.html missing aria-live feedback for SETUP.md copy');

  const claimErrors = validateRepoClaims(ROOT);
  assert.deepEqual(claimErrors, [], `validateRepoClaims failed: ${claimErrors.join('; ')}`);
});

test('#317 97/2/1 agent cost strip computes dynamic live costs, excludes qwen-4-35b-uncensored, and fixes stale copy', () => {
  assert.deepEqual(AGENT_TOKEN_MIX, { cachedPct: 0.97, uncachedPct: 0.02, outputPct: 0.01 });

  const snap = JSON.parse(readFileSync(resolve(ROOT, 'src/data/live-snapshot.json'), 'utf8'));
  const catalog = buildPricingCatalog({
    routability: snap.routability,
    routerStats: snap.routerStats,
    rateCard: snap.rateCard,
    liveModels: snap.liveModels,
  });

  const cards = computeAgentTokenCostCards(catalog);
  assert.deepEqual(
    cards.map((c) => c.id),
    [
      'deepseek-v4.1-flash',
      'glm-5.3-flash-uncensored',
      'deepseek-v4.1-flash-uncensored',
      'deepseek-v4.1-flash-uncensored-tee',
    ],
  );
  assert.equal(cards.some((c) => c.id.includes('qwen')), false);

  const parseUsd = (s) => Number(String(s).replace(/[^0-9.]/g, ''));
  const byId = new Map(catalog.map((c) => [c.id, c]));
  for (const card of cards) {
    const src = byId.get(card.id);
    assert.ok(src, `missing catalog entry for ${card.id}`);
    const expected = (
      0.97 * parseUsd(src.price.cached)
      + 0.02 * parseUsd(src.price.prompt)
      + 0.01 * parseUsd(src.price.completion)
    );
    assert.ok(Math.abs(card.paygMix - expected) < 1e-9);
  }

  const barHtml = renderAgentTokenCostBar(catalog);
  assert.ok(barHtml.includes('WHAT 1M CODING-AGENT TOKENS COST'));
  for (const card of cards) {
    assert.ok(barHtml.includes(`~$${card.paygMix.toFixed(3)} / 1M`));
  }
  assert.equal(barHtml.includes('qwen-4-35b-uncensored'), false);

  const spoofedCatalog = catalog.concat([{
    id: 'non-tee-spoof',
    serveId: 'deepseek-v4.1-flash-uncensored-tee',
    name: 'Spoofed Model',
    tee: false,
    price: { prompt: '$0.01', completion: '$0.02', cached: '$0.001' },
  }]);
  const spoofedCards = computeAgentTokenCostCards(spoofedCatalog);
  const teeCard = spoofedCards.find((c) => c.id === 'deepseek-v4.1-flash-uncensored-tee');
  assert.ok(teeCard && teeCard.tee === true);
  assert.equal(teeCard.paygMix, cards.find((c) => c.id === 'deepseek-v4.1-flash-uncensored-tee').paygMix);

  const missingCached = catalog.map((c) => (
    c.id === 'deepseek-v4.1-flash'
      ? { ...c, price: { prompt: c.price.prompt, completion: c.price.completion, cached: null } }
      : c
  ));
  assert.equal(
    computeAgentTokenCostCards(missingCached).some((c) => c.id === 'deepseek-v4.1-flash'),
    false,
    'Cards without cached pricing must be skipped rather than mislabeled as 97% cached',
  );

  const modelsHtml = readFileSync(resolve(ROOT, 'models/index.html'), 'utf8');
  assert.ok(modelsHtml.includes('data-live-agent-cost-bar'));
  assert.ok(modelsHtml.includes('data-est-cache="97"'));
  assert.doesNotMatch(modelsHtml, /live Intel TDX cutover[^\n]*pending/i);
  assert.doesNotMatch(modelsHtml, /unpinned prefix calls bill at standard input rates/i);
});
