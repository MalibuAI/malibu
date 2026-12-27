import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { renderHomeModelRow, renderModelCards, renderPricingTable } from '../src/models-data.mjs';

const ROOT = resolve(process.cwd());

test('malibu-proxy CLI doc is wired into docs.json and covers verified flags and port', () => {
  const proxyDocPath = resolve(ROOT, 'docs/cli/malibu-proxy.mdx');
  assert.equal(existsSync(proxyDocPath), true);
  const proxyDoc = readFileSync(proxyDocPath, 'utf8');
  for (const token of [
    'npx @malibu-ai/sdk proxy',
    '127.0.0.1:8473',
    '--port',
    '--host',
    '--url',
    '--hardware-only',
    '--timeout-ms',
    '--quiet',
    'MALIBU_API_KEY',
    '~/.config/malibu/api_key',
    'ANTHROPIC_BASE_URL=http://127.0.0.1:8473',
    '400 ehbp_required',
  ]) {
    assert.ok(proxyDoc.includes(token), `malibu-proxy.mdx missing ${token}`);
  }

  const docsJson = JSON.parse(readFileSync(resolve(ROOT, 'docs/docs.json'), 'utf8'));
  const privacyGroup = docsJson.navigation.groups.find((g) => g.group === 'Privacy & security');
  assert.ok(privacyGroup, 'missing Privacy & security nav group');
  const verifyIdx = privacyGroup.pages.indexOf('cli/malibu-verify');
  assert.ok(verifyIdx >= 0, 'missing cli/malibu-verify in nav');
  assert.equal(privacyGroup.pages[verifyIdx + 1], 'cli/malibu-proxy');

  assert.ok(readFileSync(resolve(ROOT, 'docs/cli/malibu-verify.mdx'), 'utf8').includes('/cli/malibu-proxy'));
  assert.ok(readFileSync(resolve(ROOT, 'docs/network/confined-zdr.mdx'), 'utf8').includes('/cli/malibu-proxy'));
});

test('hermes.mdx recommends plain-HTTPS uncensored model and routes -tee through malibu-proxy', () => {
  const hermes = readFileSync(resolve(ROOT, 'docs/integrations/hermes.mdx'), 'utf8');
  assert.ok(hermes.includes('deepseek-v4.1-flash-1214-uncensored'));
  assert.ok(hermes.includes('400 ehbp_required'));
  assert.ok(hermes.includes('npx @malibu-ai/sdk proxy'));
  assert.ok(hermes.includes('MALIBU_BASE_URL=http://127.0.0.1:8473/v1'));
  assert.ok(hermes.includes('/cli/malibu-proxy'));

  const catalogSection = hermes.split('## Using `-tee` models with Hermes')[0];
  assert.equal(
    catalogSection.includes('deepseek-v4.1-flash-1214-uncensored-tee'),
    false,
    'plain-HTTPS Hermes quick-start list must not include -tee model',
  );
});

test('-tee models carry EHBP required labels, tooltips, and privacy guidance on /models', () => {
  const rateCard = {
    usd_per_million_credits: 1,
    rows: {
      'deepseek-v4.1-flash-1214-uncensored-tee': {
        prompt_rate_per_mtok: 580000,
        completion_rate_per_mtok: 1790000,
        prompt_cache_hit_rate_per_mtok: 82000,
      },
      'deepseek-v4.1-flash-uncensored': {
        prompt_rate_per_mtok: 150000,
        completion_rate_per_mtok: 550000,
        prompt_cache_hit_rate_per_mtok: 30000,
      },
    },
  };
  const routerStats = {
    models: [
      { id: 'deepseek-v4.1-flash-1214-uncensored-tee', tee: true, modality: 'text', requests_24h: 10, tokens_24h: 1000 },
      { id: 'deepseek-v4.1-flash-uncensored', tee: false, modality: 'text', requests_24h: 10, tokens_24h: 1000 },
    ],
  };

  const cardsHtml = renderModelCards({ models: [] }, rateCard, routerStats);
  assert.match(cardsHtml, /route-pill--ehbp[^>]*>EHBP required</);
  assert.match(cardsHtml, /href="\/docs\/cli\/malibu-proxy">npx @malibu-ai\/sdk proxy<\/a>/);
  assert.match(cardsHtml, /@malibu-ai\/sdk/);
  assert.match(cardsHtml, /Malibu iOS App/);
  assert.match(cardsHtml, /400 ehbp_required/);

  const tableHtml = renderPricingTable({ models: [] }, rateCard, routerStats);
  assert.match(tableHtml, /class="pricing-ehbp-pill"[^>]*>EHBP required</);
  assert.match(tableHtml, /class="pricing-tee-shield"[^>]*title="[^"]*400 ehbp_required[^"]*"[^>]*aria-label="NVIDIA TEE attested"/);

  const nonTeeRow = renderHomeModelRow({
    id: 'deepseek-v4.1-flash-uncensored',
    name: 'DeepSeek V4.1 Flash Uncensored',
    source: 'router',
    kind: 'uncensored',
    tee: false,
    modality: 'text',
    status: 'live',
    price: { prompt: '$0.15', completion: '$0.55' },
  });
  assert.equal(nonTeeRow.includes('EHBP required'), false);
});
