import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { hasForbiddenTerms } from '../src/news-feed.mjs';
import {
  DEFAULT_WHATS_NEW,
  WHATS_NEW_SCHEMA_VERSION,
  buildWhatsNewFeed,
  formatFromPrice,
  interpretWhatsNewHref,
  isSafeWhatsNewHref,
  loadSeenIds,
  normalizeChangelog,
  renderWhatsNewList,
  saveSeenIds,
  unreadIds,
} from '../src/whats-new.mjs';

const NOW = Date.parse('2026-12-21T12:00:00Z');

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    getItem(key) { return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null; },
    setItem(key, value) { data[key] = String(value); },
  };
}

test('published news feed matches the default Console feed and stays public', () => {
  const newsRaw = JSON.parse(readFileSync(join(process.cwd(), 'public', 'news.json'), 'utf8'));
  const raw = JSON.parse(readFileSync(join(process.cwd(), 'public', 'whats-new.json'), 'utf8'));
  assert.equal(raw.schema_version, WHATS_NEW_SCHEMA_VERSION);
  const fromNews = normalizeChangelog(newsRaw, NOW);
  const published = normalizeChangelog(raw, NOW);
  const defaults = normalizeChangelog(DEFAULT_WHATS_NEW, NOW);
  assert.deepEqual(published, defaults);
  assert.deepEqual(fromNews, defaults);
  assert.equal(published.length, 13);
  assert.equal(published[0].date, '2026-12-21');

  const blob = JSON.stringify(raw);
  assert.equal(hasForbiddenTerms(blob), false);
  assert.match(blob, /First-party support chat and Console tickets/);
  assert.match(blob, /Image input support for DeepSeek V4\.1 Flash 1214/);
  assert.match(blob, /Malibu Unlimited Plan is live at \$29 for 30 days/);
  assert.match(blob, /DeepSeek V4\.1 Flash 1214 Uncensored TEE is live/);
  assert.match(blob, /Google sign-in, device connect, and Earn USDC payouts/);
  assert.match(blob, /Zero-signup uncensored demo chat is live/);
  assert.match(blob, /Member Tiers now take up to 12% off automatically/);
  assert.doesNotMatch(blob, /\$0\.014/);
  assert.match(blob, /Member Tiers are live/);
  assert.match(blob, /GLM-5\.3-Flash Uncensored/);
  assert.match(blob, /Qwen4-35B Uncensored/);
  assert.match(blob, /Base USDC/);
  assert.ok(published.some((item) => item.cta === 'See Pricing' && item.href === '/plans/'));
  assert.ok(published.some((item) => item.cta === 'Try in Console' && item.href === '/console/'));
  assert.ok(published.some((item) => item.cta === 'Browse Models' && item.href === '/models/'));
  const onLaunchDay = normalizeChangelog(raw, Date.parse('2027-01-01T15:00:00Z'));
  assert.ok(onLaunchDay.some((item) => item.cta === 'Start Earning' && item.href === '/affiliate/'));
});

test('changelog drops unsafe hrefs, forbidden copy, and duplicate ids', () => {
  const items = normalizeChangelog({
    schema_version: 1,
    items: [
      { id: 'ok-feature', kind: 'feature', date: '2026-12-01', title: 'Safe', summary: 'Public note.', cta: 'Verify TEE', href: '/verify/' },
      { id: 'bad-js', kind: 'feature', date: '2026-12-01', title: 'Script', summary: 'Nope.', cta: 'Open', href: 'javascript:alert(1)' },
      { id: 'bad-proto', kind: 'feature', date: '2026-12-01', title: 'Proto', summary: 'Nope.', cta: 'Open', href: '//evil.example' },
      { id: 'bad-host', kind: 'feature', date: '2026-12-01', title: 'Offsite', summary: 'Nope.', cta: 'Open', href: 'https://example.com/x' },
      { id: 'bad-copy', kind: 'feature', date: '2026-12-01', title: 'MacProvider leak', summary: 'Nope.', cta: 'Open', href: '/console/' },
      { id: 'ok-feature', kind: 'feature', date: '2026-12-02', title: 'Duplicate', summary: 'Second.', cta: 'Open', href: '/console/' },
      { id: 'future', kind: 'feature', date: '2027-01-01', title: 'Future', summary: 'Nope.', cta: 'Open', href: '/console/' },
    ],
  }, NOW);
  assert.deepEqual(items.map((item) => item.id), ['ok-feature']);
  assert.equal(isSafeWhatsNewHref('https://malibu.tech/docs'), true);
  assert.equal(isSafeWhatsNewHref('https://www.malibu.tech/verify/'), true);
});

test('uncurated live /v1/models rows and boot timestamps never inject cards', () => {
  const bootStamp = Math.floor(Date.parse('2026-12-13T04:00:00Z') / 1000);
  const { items, nextSnapshot } = buildWhatsNewFeed({
    changelog: [],
    models: {
      data: [
        { id: 'llama-3.2-3b-instruct', name: 'Llama 3.2 3B Instruct', created: bootStamp, pricing: { prompt_per_mtok: 0.0135 } },
        { id: 'qwen3-8b', name: 'Qwen3 8B', created: bootStamp, pricing: { prompt_per_mtok: 0.0135 } },
        { id: 'gpt-6.2-astra', name: 'GPT-6.2 Astra', created_at: '2026-12-12', pricing: { prompt_per_mtok: 3.99, original_prompt_per_mtok: 5 } },
      ],
    },
    routerModels: [
      { id: 'llama-3.2-3b-instruct', name: 'Llama 3.2 3B Instruct', created: bootStamp },
      { id: 'qwen3-8b', name: 'Qwen3 8B', created: bootStamp },
    ],
    now: NOW,
  });
  assert.equal(items.length, 0);
  assert.equal(nextSnapshot, null);
  assert.equal(formatFromPrice(0.06), 'from $0.06 / 1M');
});

test('legacy snapshot catalog-new and price-drop notices are ignored and cleared', () => {
  const { items, nextSnapshot } = buildWhatsNewFeed({
    changelog: [],
    models: {
      data: [{ id: 'llama-3.2-3b-instruct', name: 'Llama 3.2 3B Instruct', pricing: { prompt_per_mtok: 0.0135 } }],
    },
    snapshot: {
      version: 1,
      models: { 'old-model': 0.2 },
      notices: [
        {
          id: 'catalog-new-llama-3-2-3b-instruct',
          modelId: 'llama-3.2-3b-instruct',
          title: 'Llama 3.2 3B Instruct',
          summary: 'New on the live catalog.',
          date: '2026-12-13',
          pill: 'from $0.0135 / 1M',
          href: '/console/?model=llama-3.2-3b-instruct',
          cta: 'Try it',
        },
        {
          id: 'price-drop-old-model-2026-12-12',
          modelId: 'old-model',
          title: 'Old Model',
          summary: 'Input price dropped.',
          date: '2026-12-12',
          pill: 'price drop',
          href: '/console/?model=old-model',
          cta: 'Try it',
        },
      ],
    },
    now: NOW,
  });
  assert.equal(items.length, 0);
  assert.deepEqual(nextSnapshot, { version: 1, models: {}, notices: [] });
});

test('router ids join the curated catalog card instead of adding a second one', () => {
  const { items } = buildWhatsNewFeed({
    changelog: [{
      id: 'model-deepseek-v41-tee-2026-12',
      kind: 'model',
      date: '2026-12-08',
      title: 'DeepSeek V4.1 Flash Uncensored',
      model_id: 'deepseek/deepseek-v4.1-flash-1214-uncensored-tee',
      pill: 'from $0.29 / 1M',
      href: '/console/?model=deepseek%2Fdeepseek-v4.1-flash-1214-uncensored-tee',
      cta: 'Try it',
    }],
    routerModels: [{
      id: 'deepseek-v4.1-flash-1214-uncensored-tee',
      name: 'DeepSeek V4.1 Flash 1214 Uncensored TEE',
      aliases: ['deepseek/deepseek-v4.1-flash-1214-uncensored-tee'],
    }],
    rateCard: {
      usd_per_million_credits: 1,
      rows: {
        'deepseek/deepseek-v4.1-flash-1214-uncensored-tee': {
          prompt_rate_per_mtok: 200000,
          completion_rate_per_mtok: 800000,
        },
      },
    },
    now: NOW,
  });
  const deepseek = items.filter((item) => String(item.modelId || '').includes('deepseek'));
  assert.equal(deepseek.length, 1);
  assert.equal(deepseek[0].id, 'model-deepseek-v41-tee-2026-12');
  assert.equal(deepseek[0].pill, 'from $0.20 / 1M');
});

test('curated model cards keep their ids and take a live rate-card price without adding duplicates', () => {
  const { items } = buildWhatsNewFeed({
    now: NOW,
    changelog: [
      {
        id: 'tee-routing-2026-12',
        kind: 'feature',
        date: '2026-12-08',
        title: 'Intel TDX and NVIDIA TEE routing',
        summary: 'Hardware-attested confidential routing.',
        cta: 'Verify TEE',
        href: '/verify/',
      },
      {
        id: 'model-gpt-62-astra-2026-12',
        kind: 'model',
        date: '2026-12-08',
        title: 'GPT-6.2 Astra',
        model_id: 'gpt-6.2-astra',
        summary: 'Frontier GPT model.',
        pill: 'from $3.99 / 1M',
        cta: 'Try it',
        href: '/console/?model=gpt-6.2-astra',
      },
    ],
    rateCard: {
      usd_per_million_credits: 1,
      rows: {
        'gpt-6.2-astra': {
          prompt_rate_per_mtok: 3500000,
          completion_rate_per_mtok: 18000000,
          original_prompt_rate_per_mtok: 3990000,
        },
      },
    },
    models: {
      data: [{ id: 'gpt-6.2-astra', name: 'GPT-6.2 Astra', created: Math.floor(Date.parse('2026-12-08T00:00:00Z') / 1000) }],
    },
  });
  const gpt = items.find((item) => item.modelId === 'gpt-6.2-astra');
  assert.equal(gpt.id, 'model-gpt-62-astra-2026-12');
  assert.equal(gpt.pill, 'price drop');
  assert.equal(items.filter((item) => item.modelId === 'gpt-6.2-astra').length, 1);
  assert.ok(items.some((item) => item.cta === 'Verify TEE' && item.href === '/verify/'));
});

test('console deep links stay inside the open console', () => {
  assert.deepEqual(interpretWhatsNewHref('/console/?model=gpt-6.2-astra'), {
    kind: 'model', model: 'gpt-6.2-astra', href: '/console/?model=gpt-6.2-astra',
  });
  assert.deepEqual(interpretWhatsNewHref('/console/?view=balance').kind, 'view');
  assert.equal(interpretWhatsNewHref('/console/?view=balance').view, 'balance');
  assert.equal(interpretWhatsNewHref('/console/?view=models').view, 'models');
  assert.equal(interpretWhatsNewHref('/verify/').kind, 'external');
  assert.equal(interpretWhatsNewHref('javascript:alert(1)').href, '/console/');
});

test('rendered feed escapes titles and marks unread rows', () => {
  const html = renderWhatsNewList([{
    id: 'model-x',
    kind: 'model',
    date: '2026-12-08',
    title: '<img alt="x">',
    summary: 'Safe & sound',
    modelId: 'gpt-6.2-astra',
    pill: 'from $3.99 / 1M',
    pillKind: 'price',
    href: '/console/?model=gpt-6.2-astra',
    cta: 'Try it',
    badge: { letter: 'G', family: 'default' },
    unread: true,
  }]);
  assert.match(html, /&lt;img alt=&quot;x&quot;&gt;/);
  assert.match(html, /Safe &amp; sound/);
  assert.match(html, /aria-label="Unread"/);
  assert.doesNotMatch(html, /<img/);
  assert.deepEqual(unreadIds([{ id: 'model-x' }, { id: 'tee-routing-2026-12' }], ['model-x']), ['tee-routing-2026-12']);
});

test('seen ids round-trip through storage and reject junk', () => {
  const storage = memoryStorage();
  saveSeenIds(storage, ['tee-routing-2026-12', '../etc/passwd', 'tee-routing-2026-12', 'base-usdc-2026-12']);
  assert.deepEqual(loadSeenIds(storage), ['tee-routing-2026-12', 'base-usdc-2026-12']);
  assert.deepEqual(loadSeenIds(memoryStorage({ 'malibu.console.whats-new.seen.v1': '{oops' })), []);
});

test('console shell exposes the sidebar entry and the slide-over copy', () => {
  const html = readFileSync(join(process.cwd(), 'console', 'index.html'), 'utf8');
  assert.match(html, /data-whats-new/);
  assert.match(html, /What's new/);
  assert.match(html, /New models, pricing updates, and privacy features/);
  assert.match(html, /data-whats-new-dot/);
  assert.match(html, /whats-new-drawer/);
  assert.match(html, /mountWhatsNew/);
});

test('image and video models never become chat model cards', () => {
  const created = Math.floor(Date.parse('2026-12-07T00:00:00Z') / 1000);
  const { items } = buildWhatsNewFeed({
    changelog: [{
      id: 'model-gpt-62-astra-2026-12',
      kind: 'model',
      date: '2026-12-08',
      title: 'GPT-6.2 Astra',
      model_id: 'gpt-6.2-astra',
      summary: 'Frontier GPT model.',
      cta: 'Try it',
      href: '/console/?model=gpt-6.2-astra',
    }],
    models: {
      data: [
        { id: 'gpt-6.2-astra', name: 'GPT-6.2 Astra', created, pricing: { prompt: '0.00000399', completion: '0.00001999' } },
        { id: 'acme/image-model', created, modality: 'image', output_modalities: ['image'], capabilities: { image_generation: true } },
        { id: 'acme/video-model', created, modality: 'video', output_modalities: ['video'], capabilities: { video_generation: true } },
      ],
    },
    now: NOW,
  });
  assert.deepEqual(items.map((item) => item.title), ['GPT-6.2 Astra']);
});
