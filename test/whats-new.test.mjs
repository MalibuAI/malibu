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

const NOW = Date.parse('2026-12-09T12:00:00Z');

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
  assert.equal(published.length, 5);

  const blob = JSON.stringify(raw);
  assert.equal(hasForbiddenTerms(blob), false);
  assert.match(blob, /DeepSeek V4\.1 Flash at \$0\.014\/\$0\.105/);
  assert.match(blob, /Malibu Plans are live/);
  assert.match(blob, /GLM-5\.3-Flash Uncensored/);
  assert.match(blob, /Qwen4-35B Uncensored/);
  assert.match(blob, /Base USDC/);
  assert.ok(published.some((item) => item.cta === 'See Plans' && item.href === '/plans/'));
  assert.ok(published.some((item) => item.cta === 'Try in Console' && item.href === '/console/'));
  assert.ok(published.some((item) => item.cta === 'Browse Models' && item.href === '/models/'));
  assert.ok(published.some((item) => item.cta === 'Start Earning' && item.href === '/affiliate/'));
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

test('live /v1/models rows become dated model cards with a from-price pill', () => {
  const created = Math.floor(Date.parse('2026-12-07T00:00:00Z') / 1000);
  const { items } = buildWhatsNewFeed({
    changelog: [],
    models: {
      data: [
        {
          id: 'gpt-6.2-astra',
          name: 'GPT-6.2 Astra',
          created,
          pricing: { prompt: '0.00000399', completion: '0.00001999' },
        },
        {
          id: 'anthropic/claude-opus-5.5',
          name: 'Claude Opus 5.5',
          created_at: '2026-12-06',
          pricing: { prompt_per_mtok: 2.1, completion_per_mtok: 10.5 },
        },
      ],
    },
    now: NOW,
  });
  assert.deepEqual(items.map((item) => item.title), ['GPT-6.2 Astra', 'Claude Opus 5.5']);
  assert.equal(items[0].date, '2026-12-07');
  assert.equal(items[0].pill, 'from $3.99 / 1M');
  assert.equal(items[0].badge.letter, 'G');
  assert.equal(items[1].pill, 'from $2.10 / 1M');
  assert.equal(items[1].href, '/console/?model=anthropic%2Fclaude-opus-5.5');
  assert.equal(formatFromPrice(0.06), 'from $0.06 / 1M');
});

test('a shared generated created timestamp does not flood the feed', () => {
  const created = Math.floor(NOW / 1000);
  const { items } = buildWhatsNewFeed({
    changelog: [],
    models: {
      data: ['a', 'b', 'c', 'd'].map((id) => ({ id: `model-${id}`, name: id, created })),
    },
    now: NOW,
  });
  assert.equal(items.length, 0);
});

test('original pricing and a later snapshot surface price drops', () => {
  const model = {
    id: 'zai-org/glm-5.3-flash-uncensored',
    name: 'GLM 5.3 Flash Uncensored',
    pricing: { prompt_per_mtok: 0.096, original_prompt_per_mtok: 0.16 },
  };
  const first = buildWhatsNewFeed({ changelog: [], models: { data: [model] }, snapshot: null, now: NOW });
  assert.equal(first.items[0].pill, 'price drop');
  assert.equal(first.items[0].title, 'GLM 5.3 Flash Uncensored');

  const second = buildWhatsNewFeed({
    changelog: [],
    models: { data: [{ id: 'new-model', name: 'New Model', pricing: { prompt_per_mtok: 0.05 } }] },
    snapshot: { version: 1, models: { 'old-model': 0.2 } },
    now: NOW,
  });
  assert.equal(second.items.length, 1);
  assert.equal(second.items[0].date, '2026-12-09');
  assert.match(second.items[0].id, /^catalog-new-/);

  const dropped = buildWhatsNewFeed({
    changelog: [],
    models: { data: [{ id: 'old-model', name: 'Old Model', pricing: { prompt_per_mtok: 0.05 } }] },
    snapshot: { version: 1, models: { 'old-model': 0.2 } },
    now: NOW,
  });
  assert.equal(dropped.items[0].pill, 'price drop');
  assert.match(dropped.items[0].summary, /\$0\.05 \/ 1M/);
});

test('a shared created timestamp still is not a launch after a day', () => {
  const created = Math.floor(NOW / 1000) - (3 * 24 * 60 * 60);
  const { items } = buildWhatsNewFeed({
    changelog: [],
    models: {
      data: ['a', 'b', 'c', 'd'].map((id) => ({ id: `model-${id}`, name: id, created })),
    },
    now: NOW,
  });
  assert.equal(items.length, 0);
});

test('a new priced model and a price drop stay in the feed after the snapshot advances', () => {
  const first = buildWhatsNewFeed({
    changelog: [],
    models: { data: [{ id: 'new-model', name: 'New Model', pricing: { prompt_per_mtok: 0.05 } }] },
    snapshot: { version: 1, models: { 'old-model': 0.2 } },
    now: NOW,
  });
  const again = buildWhatsNewFeed({
    changelog: [],
    models: { data: [{ id: 'new-model', name: 'New Model', pricing: { prompt_per_mtok: 0.05 } }] },
    snapshot: first.nextSnapshot,
    now: NOW,
  });
  assert.equal(again.items.length, 1);
  assert.equal(again.items[0].id, first.items[0].id);

  const dropped = buildWhatsNewFeed({
    changelog: [],
    models: { data: [{ id: 'old-model', name: 'Old Model', pricing: { prompt_per_mtok: 0.05 } }] },
    snapshot: { version: 1, models: { 'old-model': 0.2 } },
    now: NOW,
  });
  const droppedAgain = buildWhatsNewFeed({
    changelog: [],
    models: { data: [{ id: 'old-model', name: 'Old Model', pricing: { prompt_per_mtok: 0.05 } }] },
    snapshot: dropped.nextSnapshot,
    now: NOW,
  });
  assert.equal(droppedAgain.items[0].id, dropped.items[0].id);
  assert.equal(droppedAgain.items[0].pill, 'price drop');
});

test('a partial catalog refresh keeps prices it did not see', () => {
  const first = buildWhatsNewFeed({
    changelog: [],
    routerModels: [{ id: 'gpt-6.2-astra', name: 'GPT-6.2 Astra' }],
    rateCard: {
      usd_per_million_credits: 1,
      rows: {
        'gpt-6.2-astra': { prompt_rate_per_mtok: 3990000, completion_rate_per_mtok: 15960000 },
      },
    },
    snapshot: { version: 1, models: { 'kept-model': 1.5 } },
    now: NOW,
  });
  const partial = buildWhatsNewFeed({
    changelog: [],
    routerModels: [{ id: 'mlx-community/Qwen3-8B-4bit', name: 'Qwen3 8B' }],
    snapshot: first.nextSnapshot,
    now: NOW,
  });
  assert.equal(partial.items.length, 1);
  assert.equal(partial.items[0].modelId, 'gpt-6.2-astra');
  assert.equal(partial.nextSnapshot.models['kept-model'], 1.5);
  assert.ok(partial.nextSnapshot.models['gpt-6.2-astra'] > 0);
  assert.equal(partial.nextSnapshot.models['mlx-community/qwen3-8b-4bit'], null);
});

test('router ids join the curated catalog card instead of adding a second one', () => {
  const { items } = buildWhatsNewFeed({
    changelog: [{
      id: 'model-deepseek-v41-tee-2026-12',
      kind: 'model',
      date: '2026-12-08',
      title: 'DeepSeek V4.1 Flash Uncensored',
      model_id: 'deepseek/deepseek-v4.1-flash-uncensored-tee',
      pill: 'from $0.29 / 1M',
      href: '/console/?model=deepseek%2Fdeepseek-v4.1-flash-uncensored-tee',
      cta: 'Try it',
    }],
    routerModels: [{
      id: 'deepseek-v4.1-flash-uncensored-tee',
      name: 'DeepSeek V4.1 Flash Uncensored TEE',
      aliases: ['deepseek/deepseek-v4.1-flash-uncensored-tee'],
    }],
    rateCard: {
      usd_per_million_credits: 1,
      rows: {
        'deepseek/deepseek-v4.1-flash-uncensored-tee': {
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

test('stored notices drop unsafe links and expired rows', () => {
  const { items } = buildWhatsNewFeed({
    changelog: [],
    snapshot: {
      version: 1,
      models: { 'old-model': 0.2 },
      notices: [
        {
          id: 'price-drop-old-model-2026-12-08',
          modelId: 'old-model',
          title: 'Old Model',
          summary: 'Input price dropped.',
          date: '2026-12-08',
          pill: 'price drop',
          href: 'javascript:alert(1)',
          cta: 'Try it',
        },
        {
          id: 'catalog-new-model-stale',
          modelId: 'stale-model',
          title: 'Stale',
          summary: 'Old.',
          date: '2026-01-01',
          pill: 'from $1 / 1M',
          href: '/console/',
          cta: 'Try it',
        },
      ],
    },
    now: NOW,
  });
  const drop = items.find((item) => item.id === 'price-drop-old-model-2026-12-08');
  assert.equal(drop.href, '/console/?model=old-model');
  assert.equal(items.some((item) => item.id === 'catalog-new-model-stale'), false);
});

test('a null prompt does not become a zero price or a false drop', () => {
  const { items, nextSnapshot } = buildWhatsNewFeed({
    changelog: [],
    models: { data: [{ id: 'old-model', name: 'Old Model', pricing: { prompt: null } }] },
    snapshot: { version: 1, models: { 'old-model': 0.2 } },
    now: NOW,
  });
  assert.equal(items.length, 0);
  assert.equal(nextSnapshot.models['old-model'], 0.2);
});

test('one model listed twice does not consume two shared-stamp slots', () => {
  const created = Math.floor(Date.parse('2026-12-01T00:00:00Z') / 1000);
  const rows = ['a', 'b'].map((id) => ({ id: `model-${id}`, name: id, created }));
  const { items } = buildWhatsNewFeed({
    changelog: [],
    models: { data: rows },
    routerModels: rows,
    now: NOW,
  });
  assert.equal(items.length, 2);
});

test('distinct times on the same day stay separate launches', () => {
  const { items } = buildWhatsNewFeed({
    changelog: [],
    models: {
      data: [
        { id: 'model-a', name: 'A', created_at: '2026-12-07T01:00:00Z' },
        { id: 'model-b', name: 'B', created_at: '2026-12-07T06:00:00Z' },
        { id: 'model-c', name: 'C', created_at: '2026-12-07T12:00:00Z' },
      ],
    },
    now: NOW,
  });
  assert.equal(items.length, 3);
});

test('a full notice list keeps the newest price drop', () => {
  const notices = Array.from({ length: 24 }, (_, index) => ({
    id: `price-drop-old-${index}-2026-12-08`,
    modelId: `old-${index}`,
    title: `Old ${index}`,
    summary: 'Input price dropped.',
    date: '2026-12-08',
    pill: 'price drop',
    href: '/console/',
    cta: 'Try it',
  }));
  const models = { 'live-model': 0.2 };
  for (const notice of notices) models[notice.modelId] = 1;
  const first = buildWhatsNewFeed({
    changelog: [],
    models: { data: [{ id: 'live-model', name: 'Live Model', pricing: { prompt_per_mtok: 0.05 } }] },
    snapshot: { version: 1, models, notices },
    now: NOW,
  });
  assert.ok(first.nextSnapshot.notices.some((notice) => notice.modelId === 'live-model'));
  const again = buildWhatsNewFeed({
    changelog: [],
    models: { data: [{ id: 'live-model', name: 'Live Model', pricing: { prompt_per_mtok: 0.05 } }] },
    snapshot: first.nextSnapshot,
    now: NOW,
  });
  assert.ok(again.items.some((item) => item.modelId === 'live-model' && item.pill === 'price drop'));
});

test('an undated unpriced id is not announced as a new release', () => {
  const { items } = buildWhatsNewFeed({
    changelog: [],
    routerModels: [{ id: 'mlx-community/Qwen3-8B-4bit', name: 'Qwen3 8B' }],
    snapshot: { version: 1, models: { 'gpt-6.2-astra': 3.99 } },
    now: NOW,
  });
  assert.equal(items.length, 0);
});

test('the first catalog snapshot does not mark every live model as new', () => {
  const routerModels = [
    { id: 'zai-org/glm-5.3-flash-uncensored', name: 'GLM 5.3 Flash Uncensored' },
    { id: 'gpt-6.2-astra', name: 'GPT-6.2 Astra' },
  ];
  const first = buildWhatsNewFeed({ changelog: [], routerModels, snapshot: null, now: NOW });
  assert.equal(first.items.length, 0);
  assert.equal(first.nextSnapshot.version, 1);
  const second = buildWhatsNewFeed({
    changelog: [],
    routerModels,
    snapshot: first.nextSnapshot,
    now: NOW,
  });
  assert.equal(second.items.length, 0);
});

test('curated model cards keep their ids and take a live rate-card price', () => {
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
    changelog: [],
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
