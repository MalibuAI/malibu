import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { validateRepoClaims } from '../scripts/validate-docs-claims.mjs';
import {
  AGENT_TOKEN_MIX,
  buildEstimatorModels,
  buildPricingCatalog,
  computeAgentTokenCostCards,
  computeEstimatorCost,
  renderAgentTokenCostBar,
  renderPopularModelsBar,
} from '../src/models-data.mjs';

const ROOT = resolve(process.cwd());

const TOOL_INTEGRATION_PAGES = [
  'docs/integrations/claude-code.mdx',
  'docs/integrations/codex-cli.mdx',
  'docs/integrations/cursor.mdx',
  'docs/integrations/deepseek-harness.mdx',
  'docs/integrations/hermes.mdx',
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

test('setup guides hub links every tool guide, and the main guides explain setup errors', () => {
  const hub = readFileSync(resolve(ROOT, 'docs/integrations/index.mdx'), 'utf8');
  for (const rel of TOOL_INTEGRATION_PAGES) {
    const slug = rel.replace(/^docs/, '').replace(/\.mdx$/, '');
    assert.ok(hub.includes(`href="${slug}"`), `setup guides hub does not link ${slug}`);
  }
  for (const tool of ['claude-code', 'codex-cli', 'cursor', 'opencode', 'cline', 'roo-code', 'kilo-code', 'hermes']) {
    const guide = readFileSync(resolve(ROOT, `docs/integrations/${tool}.mdx`), 'utf8');
    assert.ok(guide.includes('## Troubleshooting'), `${tool} has no troubleshooting section`);
    assert.ok(guide.includes('](/guides/troubleshooting)'), `${tool} does not link the error guide`);
  }
});

test('Claude Code and Codex docs show the setup video, and its files ship with the site', () => {
  for (const rel of ['docs/integrations/claude-code.mdx', 'docs/integrations/codex-cli.mdx']) {
    const video = /<video[\s\S]*?\/>/.exec(readFileSync(resolve(ROOT, rel), 'utf8'))?.[0];
    assert.ok(video, `${rel} missing the setup video`);
    assert.ok(video.includes('preload="none"'), `${rel} must not load the video before play`);
    const files = [...video.matchAll(/(?:src|poster)="https:\/\/malibu\.tech(\/images\/[^"]+)"/g)];
    assert.equal(files.length, 2, `${rel} needs a video and a poster`);
    for (const [, path] of files) assert.ok(existsSync(resolve(ROOT, `public${path}`)), `${rel} links missing ${path}`);
  }
});

test('#316 dedicated integration docs cover every listed tool, docs.json nav, Cursor anthropic/ note, and hero SETUP.md button', () => {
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
    assert.ok(content.includes('deepseek-v4.1-flash-1214-uncensored-tee'), `${rel} missing TEE model ID`);
    const navSlug = rel.replace(/^docs\//, '').replace(/\.mdx$/, '');
    assert.equal(allNavPages.has(navSlug), true, `${navSlug} not wired into docs/docs.json`);
  }

  for (const docRel of [
    ...TOOL_INTEGRATION_PAGES,
    'docs/guides/coding-agents-uncensored.mdx',
    'docs/guides/openwebui-librechat.mdx',
  ]) {
    const mdxText = readFileSync(resolve(ROOT, docRel), 'utf8');
    for (const match of mdxText.matchAll(/\]\(\/((?:integrations|guides|api)\/[^)#\s]+)/g)) {
      const targetSlug = match[1].replace(/\/$/, '');
      assert.equal(
        existsSync(resolve(ROOT, 'docs', `${targetSlug}.mdx`)),
        true,
        `${docRel} links broken Mintlify route /${targetSlug}`,
      );
    }
  }
  assert.ok(
    readFileSync(resolve(ROOT, 'scripts/build-docs.mjs'), 'utf8').includes('--base-path /docs'),
    'Mintlify export must keep --base-path /docs so root-relative MDX links resolve under /docs/',
  );

  const cursorDoc = readFileSync(resolve(ROOT, 'docs/integrations/cursor.mdx'), 'utf8');
  assert.ok(cursorDoc.includes('anthropic/<claude-model-id>'), 'cursor.mdx missing anthropic/ prefix rule');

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
      'deepseek-v4.1-flash-1214-uncensored-tee',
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

  const spoofedCatalog = [
    {
      id: 'deepseek-v4.1-flash-uncensored',
      name: 'Spoofed TEE Over Non-TEE ID',
      tee: true,
      price: { prompt: '$0.01', completion: '$0.02', cached: '$0.001' },
    },
    {
      id: 'deepseek-v4.1-flash-1214-uncensored-tee',
      name: 'Spoofed Non-TEE Over TEE ID',
      tee: false,
      price: { prompt: '$0.01', completion: '$0.02', cached: '$0.001' },
    },
    ...catalog,
    {
      id: 'deepseek-v4.1-flash',
      name: 'Duplicate Standard Entry',
      tee: false,
      price: { prompt: '$9.99', completion: '$9.99', cached: '$9.99' },
    },
  ];
  const spoofedCards = computeAgentTokenCostCards(spoofedCatalog);
  const nonTeeUncensored = spoofedCards.find((c) => c.id === 'deepseek-v4.1-flash-uncensored');
  assert.ok(nonTeeUncensored && nonTeeUncensored.tee === false);
  assert.equal(nonTeeUncensored.paygMix, cards.find((c) => c.id === 'deepseek-v4.1-flash-uncensored').paygMix);
  const teeCard = spoofedCards.find((c) => c.id === 'deepseek-v4.1-flash-1214-uncensored-tee');
  assert.ok(teeCard && teeCard.tee === true);
  assert.equal(teeCard.paygMix, cards.find((c) => c.id === 'deepseek-v4.1-flash-1214-uncensored-tee').paygMix);
  assert.equal(
    spoofedCards.some((c) => c.id === 'deepseek-v4.1-flash'),
    false,
    'Duplicate (id, tee) entries must fail closed',
  );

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
  assert.ok(modelsHtml.includes('id="cost-estimator"'), 'models/index.html must define #cost-estimator anchor');
  assert.ok(modelsHtml.includes('data-live-popular-models'));
  assert.ok(modelsHtml.includes('data-est-cache="97"'));
  assert.doesNotMatch(modelsHtml, /live Intel TDX cutover[^\n]*pending/i);
  assert.doesNotMatch(modelsHtml, /unpinned prefix calls bill at standard input rates/i);
  assert.ok(modelsHtml.includes('/docs/guides/sticky-conversations'));
  assert.ok(modelsHtml.includes('/docs/network/router-and-tee'));

  const popularHtml = renderPopularModelsBar(catalog);
  for (const [slug, label, pct, logo] of [
    ['claude-opus-5.5', 'Claude Opus 5.5', '34% off', 'claude.svg'],
    ['gpt-6.2-astra', 'GPT 6.2 Astra', '50% off', 'openai.svg'],
    ['gemini-4-neon', 'Gemini 4 Neon', '38% off', 'gemini.svg'],
    ['deepseek-v4.1-flash', 'DeepSeek V4.1 Flash', '86% off', 'deepseek.svg'],
  ]) {
    assert.ok(popularHtml.includes(`href="/models/${slug}/"`), `popular strip missing ${slug} link`);
    assert.ok(popularHtml.includes(label), `popular strip missing ${label}`);
    assert.ok(popularHtml.includes(pct), `popular strip missing ${pct}`);
    assert.ok(popularHtml.includes(`/images/logos/models/${logo}`), `popular strip missing ${logo}`);
    assert.equal(existsSync(resolve(ROOT, 'public/images/logos/models', logo)), true, `missing logo SVG ${logo}`);
  }

  const stylesCss = readFileSync(resolve(ROOT, 'src/styles.css'), 'utf8');
  assert.ok(stylesCss.includes('.agent-cost-strip:empty { display: none; }'));

  const trustPath = resolve(ROOT, 'trust/index.html');
  assert.equal(existsSync(trustPath), true, 'Missing trust/index.html route');
  assert.ok(readFileSync(trustPath, 'utf8').includes('live Intel TDX attestation'));

  const stickyDocPath = resolve(ROOT, 'docs/guides/sticky-conversations.mdx');
  assert.equal(existsSync(stickyDocPath), true, 'Missing docs/guides/sticky-conversations.mdx');
  assert.ok(readFileSync(stickyDocPath, 'utf8').includes('X-MacProvider-Conversation'));

  const estModels = buildEstimatorModels(catalog);
  const dsUncensored = estModels.find((m) => m.id === 'deepseek-v4.1-flash-uncensored');
  const dsTee = estModels.find((m) => m.id === 'deepseek-v4.1-flash-1214-uncensored-tee');
  assert.ok(dsUncensored && dsUncensored.tee === false, 'Estimator must expose non-TEE deepseek-v4.1-flash-uncensored');
  assert.ok(dsTee && dsTee.tee === true, 'Estimator must expose TEE deepseek-v4.1-flash-1214-uncensored-tee');
  assert.equal(dsUncensored.cacheRate, cards.find((c) => c.id === 'deepseek-v4.1-flash-uncensored').cachedRate);
  assert.equal(dsTee.cacheRate, cards.find((c) => c.id === 'deepseek-v4.1-flash-1214-uncensored-tee').cachedRate);

  const est97 = computeEstimatorCost(dsUncensored, { inputM: 10, outputM: 1, cachePct: 97 });
  assert.ok(Math.abs(est97.cachedInM - 9.7) < 1e-9);
  assert.ok(Math.abs(est97.uncachedInM - 0.3) < 1e-9);
  const expectedTotal = 9.7 * dsUncensored.cacheRate + 0.3 * dsUncensored.inRate + 1 * dsUncensored.outRate;
  assert.ok(Math.abs(est97.totalCost - expectedTotal) < 1e-9);
  assert.ok(est97.savings > 0);

  const teeEst97 = computeEstimatorCost(dsTee, { inputM: 10, outputM: 1, cachePct: 97 });
  const expectedTeeTotal = 9.7 * dsTee.cacheRate + 0.3 * dsTee.inRate + 1 * dsTee.outRate;
  assert.ok(Math.abs(teeEst97.totalCost - expectedTeeTotal) < 1e-9);

  const modelsLiveJs = readFileSync(resolve(ROOT, 'src/models-live.mjs'), 'utf8');
  assert.ok(modelsLiveJs.includes('buildEstimatorModels'));
  assert.ok(modelsLiveJs.includes('computeEstimatorCost'));
  assert.ok(
    modelsLiveJs.includes('const costBarHtml = renderAgentTokenCostBar(pricingCatalog)')
      && modelsLiveJs.includes("if (costBarHtml) setHtml('[data-live-agent-cost-bar]', costBarHtml)"),
    'Agent cost-bar refresh must not blank prerendered HTML when empty',
  );

  const continueDoc = readFileSync(resolve(ROOT, 'docs/integrations/continue.mdx'), 'utf8');
  assert.doesNotMatch(continueDoc, /apiKey:\s*["']\$\{\{\s*secrets\./);
  const kiloDoc = readFileSync(resolve(ROOT, 'docs/integrations/kilo-code.mdx'), 'utf8');
  assert.doesNotMatch(kiloDoc, /"openAiApiKey":\s*"\$MALIBU_API_KEY"/);

  const codexDoc = readFileSync(resolve(ROOT, 'docs/integrations/codex-cli.mdx'), 'utf8');
  assert.doesNotMatch(codexDoc, /Covered by Starter Plan/i);
  const openCodeDoc = readFileSync(resolve(ROOT, 'docs/integrations/opencode.mdx'), 'utf8');
  assert.doesNotMatch(openCodeDoc, /no 5-hour or weekly caps/i);

  const snapStr = JSON.stringify(snap);
  assert.ok(snapStr.includes('gpt-6.2-astra'), 'snapshot must include gpt-6.2-astra');
  assert.ok(snapStr.includes('kimi-k3.1-pro-uncensored'), 'snapshot must include kimi-k3.1-pro-uncensored');
});
