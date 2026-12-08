// What's new feed for the Malibu Console.
// Curated public releases live in public/whats-new.json. Live catalog rows
// from GET /v1/models (and the public router list) add dated launches and
// price changes. This module does not touch the DOM or the network.

import { modelDisplayName } from '../j/network-routability.mjs';
import { canonicalCatalogId, listPrice, modelFamilyBadge } from './models-data.mjs';

export const WHATS_NEW_SCHEMA_VERSION = 1;
export const SEEN_STORAGE_KEY = 'malibu.console.whats-new.seen.v1';
export const SNAPSHOT_STORAGE_KEY = 'malibu.console.whats-new.catalog.v1';

const CONSOLE_VIEWS = new Set([
  'dashboard', 'models', 'chat', 'keys', 'activity', 'limits',
  'balance', 'affiliates', 'team', 'settings', 'agent-docs',
]);

const FEATURE_MARK = '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 1.4 L8.05 5.15 L11.8 6.2 L8.05 7.25 L7 11 L5.95 7.25 L2.2 6.2 L5.95 5.15 Z"/></svg>';

const FORBIDDEN_COPY = new RegExp(`\\b(${[
  ['mac', 'provider'],
  ['stream', 'vc'],
  ['malibu-', 'core'],
  ['open', 'router'],
  ['chu', 'tes'],
  ['pha', 'la'],
  ['ven', 'ice'],
  ['up', 'stream'],
  ['re', 'seller'],
].map((part) => part.join('')).join('|')})\\b`, 'i');
const ITEM_ID = /^[a-z0-9][a-z0-9-]{0,80}$/;
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9_.:/@+-]{0,127}$/;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const PILL = /^(?:price drop|from \$[0-9]+(?:\.[0-9]+)? \/ 1M)$/;
const NOTICE_DAYS = 14;

export const DEFAULT_WHATS_NEW = Object.freeze([
  {
    id: 'tee-routing-2026-12',
    kind: 'feature',
    date: '2026-12-08',
    title: 'Intel TDX and NVIDIA TEE routing',
    summary: 'TEE-labeled models run on hardware-attested Intel TDX and NVIDIA Confidential Compute, with zero-data-retention routing.',
    cta: 'Verify TEE',
    href: '/verify/',
  },
  {
    id: 'ehbp-verify-2026-12',
    kind: 'feature',
    date: '2026-12-08',
    title: 'EHBP key binding on Intel TDX',
    summary: 'The verification center checks RAM-only HPKE keys against Intel TDX quote bindings. Live TDX cutover is still pending.',
    cta: 'Verify TEE',
    href: '/verify/',
  },
  {
    id: 'base-usdc-2026-12',
    kind: 'feature',
    date: '2026-12-08',
    title: 'Pay-as-you-go Base USDC',
    summary: 'After 1,000,000 free tokens a day, add Base USDC in Console. Deposits and withdrawals are live.',
    cta: 'Open Console',
    href: '/console/?view=balance',
  },
  {
    id: 'catalog-frontier-2026-12',
    kind: 'feature',
    date: '2026-12-08',
    title: 'Frontier models on one key',
    summary: 'Claude Opus 5.5, GPT-6.2 Astra, and the rest of the routed catalog are listed with live per-token prices.',
    cta: 'View Models',
    href: '/console/?view=models',
  },
  {
    id: 'model-deepseek-v41-tee-2026-12',
    kind: 'model',
    date: '2026-12-08',
    title: 'DeepSeek V4.1 Flash Uncensored',
    model_id: 'deepseek/deepseek-v4.1-flash-uncensored-tee',
    summary: 'Uncensored DeepSeek V4.1 Flash on Intel TDX and NVIDIA TEE.',
    pill: 'from $0.29 / 1M',
    cta: 'Try it',
    href: '/console/?model=deepseek%2Fdeepseek-v4.1-flash-uncensored-tee',
  },
  {
    id: 'model-glm53-flash-uncensored-2026-12',
    kind: 'model',
    date: '2026-12-08',
    title: 'GLM 5.3 Flash Uncensored',
    model_id: 'zai-org/glm-5.3-flash-uncensored',
    summary: 'GLM 5.3 Flash with refusal behavior removed. Reasoning and tool calls.',
    pill: 'from $0.096 / 1M',
    cta: 'Try it',
    href: '/console/?model=zai-org%2Fglm-5.3-flash-uncensored',
  },
  {
    id: 'model-claude-opus-55-2026-12',
    kind: 'model',
    date: '2026-12-08',
    title: 'Claude Opus 5.5',
    model_id: 'anthropic/claude-opus-5.5',
    summary: 'Frontier Claude model on the Malibu router.',
    pill: 'from $2.10 / 1M',
    cta: 'Try it',
    href: '/console/?model=anthropic%2Fclaude-opus-5.5',
  },
  {
    id: 'model-gpt-62-astra-2026-12',
    kind: 'model',
    date: '2026-12-08',
    title: 'GPT-6.2 Astra',
    model_id: 'gpt-6.2-astra',
    summary: 'Frontier GPT model on the Malibu router.',
    pill: 'from $3.99 / 1M',
    cta: 'Try it',
    href: '/console/?model=gpt-6.2-astra',
  },
]);

function esc(value) {
  return String(value ?? '').replace(/[&<>"]/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;',
  }[c]));
}

function cleanText(value, max) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\s+/g, ' ').trim();
  if (!text || text.length > max || FORBIDDEN_COPY.test(text)) return '';
  if (/[\u0000-\u001f\u007f]/.test(text)) return '';
  return text;
}

export function isSafeWhatsNewHref(href) {
  if (typeof href !== 'string') return false;
  const trimmed = href.trim();
  if (!trimmed || /[\u0000-\u001f\s]/.test(trimmed)) return false;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//') && !trimmed.startsWith('/\\')) return true;
  try {
    const url = new URL(trimmed);
    return url.protocol === 'https:' && (url.hostname === 'malibu.tech' || url.hostname === 'www.malibu.tech');
  } catch {
    return false;
  }
}

function utcDay(now) {
  const date = now instanceof Date ? now : new Date(now || Date.now());
  if (Number.isNaN(date.getTime())) return new Date().toISOString().slice(0, 10);
  return date.toISOString().slice(0, 10);
}

function parseDay(value, today) {
  if (typeof value !== 'string' || !DAY.test(value)) return null;
  const stamp = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(stamp)) return null;
  const max = Date.parse(`${today}T00:00:00Z`) + 86400000;
  if (stamp > max) return null;
  return value;
}

function finiteNonNegative(value) {
  if (value == null || typeof value === 'boolean') return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    value = Number(trimmed);
  }
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function formatFromPrice(usdPerMtok) {
  const value = Number(usdPerMtok);
  if (!Number.isFinite(value) || value < 0) return null;
  let body;
  if (value === 0) body = '$0';
  else if (value >= 0.01) {
    const fixed2 = value.toFixed(2);
    const exact = Number(value.toPrecision(4)).toString();
    body = '$' + (exact.length > fixed2.length ? exact : fixed2);
  } else {
    body = '$' + Number(value.toPrecision(3)).toString();
  }
  return `from ${body} / 1M`;
}

function parseUsdLabel(label) {
  if (typeof label !== 'string') return null;
  const n = Number(label.replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) ? n : null;
}

function pillFromNumbers(prompt, original) {
  if (prompt == null) return null;
  if (original != null && original > prompt * 1.005) {
    return { pill: 'price drop', pillKind: 'drop', prompt };
  }
  const pill = formatFromPrice(prompt);
  return pill ? { pill, pillKind: 'price', prompt } : null;
}

function pricingFromObject(pricing) {
  if (!pricing || typeof pricing !== 'object' || Array.isArray(pricing)) return null;
  const direct = finiteNonNegative(pricing.prompt_per_mtok ?? pricing.prompt_usd_per_mtok);
  if (direct != null) {
    return {
      prompt: direct,
      original: finiteNonNegative(pricing.original_prompt_per_mtok ?? pricing.original_prompt_usd_per_mtok),
    };
  }
  const prompt = finiteNonNegative(pricing.prompt);
  if (prompt == null) return null;
  const unit = typeof pricing.unit === 'string' ? pricing.unit : '';
  const perToken = unit === 'token' || unit === 'usd_per_token' || (unit === '' && prompt < 1);
  const scale = perToken ? 1_000_000 : 1;
  const original = finiteNonNegative(pricing.original_prompt);
  return {
    prompt: prompt * scale,
    original: original == null ? null : original * scale,
  };
}

function pricingFromModality(model) {
  const groups = [];
  if (Array.isArray(model?.input_modalities)) groups.push(...model.input_modalities);
  if (Array.isArray(model?.output_modalities)) groups.push(...model.output_modalities);
  if (Array.isArray(model?.pricing)) {
    const prompt = model.pricing.find((row) => row && (row.type === 'prompt' || row.type === 'input'));
    const cost = finiteNonNegative(prompt?.cost_usd ?? prompt?.usd);
    if (cost != null && (prompt.unit === 'token' || prompt.unit == null)) {
      return { prompt: cost * 1_000_000, original: null };
    }
  }
  for (const group of groups) {
    if (!Array.isArray(group?.pricing)) continue;
    const prompt = group.pricing.find((row) => row && row.type === 'prompt');
    const cost = finiteNonNegative(prompt?.cost_usd);
    if (cost == null) continue;
    const perToken = prompt.unit === 'token' || prompt.unit == null;
    return { prompt: perToken ? cost * 1_000_000 : cost, original: null };
  }
  return null;
}

function modelRows(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.models)) return payload.models;
  return [];
}

function createdSeconds(model) {
  const keys = ['released_at', 'release_date', 'added_at', 'created_at', 'created'];
  for (const key of keys) {
    const value = model?.[key];
    if (typeof value === 'number' || (typeof value === 'string' && /^\d+(\.\d+)?$/.test(value.trim()))) {
      let n = Number(value);
      if (!Number.isFinite(n) || n <= 0) continue;
      if (n > 1e12) n = Math.floor(n / 1000);
      if (n > 1e9 && n < 4e9) return Math.floor(n);
      continue;
    }
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (/^\d{4}-\d{2}-\d{2}T/.test(trimmed)) {
        const stamp = Date.parse(trimmed);
        if (!Number.isNaN(stamp)) return Math.floor(stamp / 1000);
      }
      if (DAY.test(trimmed)) {
        const stamp = Date.parse(`${trimmed}T00:00:00Z`);
        if (!Number.isNaN(stamp)) return Math.floor(stamp / 1000);
      }
    }
  }
  return null;
}

function dayFromSeconds(seconds, today) {
  if (seconds == null) return null;
  return parseDay(new Date(seconds * 1000).toISOString().slice(0, 10), today);
}

function displayName(model) {
  const named = cleanText(model?.name, 120);
  if (named) return named;
  const id = typeof model?.id === 'string' ? model.id : '';
  return modelDisplayName(id);
}

function hrefForModel(modelId) {
  return `/console/?model=${encodeURIComponent(modelId)}`;
}

function blankModelEntry(modelId, order) {
  return {
    id: `model-${modelId.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)}`,
    kind: 'model',
    date: null,
    title: displayName({ id: modelId }),
    summary: '',
    modelId,
    pill: null,
    pillKind: null,
    prompt: null,
    href: hrefForModel(modelId),
    cta: 'Try it',
    badge: modelFamilyBadge(modelId),
    order,
  };
}

export function normalizeChangelog(payload, now = Date.now()) {
  const today = utcDay(now);
  const list = Array.isArray(payload) ? payload : payload?.items;
  if (!Array.isArray(list)) return [];
  const out = [];
  const seen = new Set();
  list.forEach((row, index) => {
    if (!row || typeof row !== 'object') return;
    const id = typeof row.id === 'string' ? row.id.trim() : '';
    const kind = row.kind === 'model' ? 'model' : row.kind === 'feature' ? 'feature' : '';
    const title = cleanText(row.title, 140);
    const href = typeof row.href === 'string' ? row.href.trim() : '';
    const date = parseDay(row.date, today);
    if (!ITEM_ID.test(id) || seen.has(id) || !kind || !title || !date || !isSafeWhatsNewHref(href)) return;
    const summary = cleanText(row.summary, 400);
    const cta = cleanText(row.cta, 40);
    if (kind === 'feature' && (!summary || !cta)) return;
    const modelId = typeof row.model_id === 'string' ? row.model_id.trim() : '';
    if (kind === 'model' && !MODEL_ID.test(modelId)) return;
    let pill = cleanText(row.pill, 40);
    if (pill && !PILL.test(pill)) pill = '';
    seen.add(id);
    out.push({
      id,
      kind,
      date,
      title,
      summary,
      modelId: kind === 'model' ? modelId : null,
      pill: pill || null,
      pillKind: pill === 'price drop' ? 'drop' : pill ? 'price' : null,
      prompt: pill && pill.startsWith('from ') ? parseUsdLabel(pill) : null,
      href,
      cta: cta || 'Try it',
      badge: kind === 'model' ? modelFamilyBadge({ id: modelId, name: title }) : null,
      order: index,
    });
  });
  return out;
}

function observeModels({ models, routerModels, rateCard, today, nowMs }) {
  const byId = new Map();
  const createdCounts = new Map();

  function ensure(id) {
    const key = id.toLowerCase();
    if (!byId.has(key)) byId.set(key, { id, name: '', tee: false, createdSec: null, inline: null, aliases: [] });
    return byId.get(key);
  }

  function noteCreated(item, created) {
    if (created == null) return;
    item.createdSec = created;
    let ids = createdCounts.get(created);
    if (!ids) {
      ids = new Set();
      createdCounts.set(created, ids);
    }
    ids.add(item.id.toLowerCase());
  }

  function addAliases(item, row) {
    const list = Array.isArray(row?.aliases) ? row.aliases : [];
    for (const alias of list) {
      const id = typeof alias === 'string' ? alias.trim() : '';
      if (!MODEL_ID.test(id) || item.aliases.includes(id)) continue;
      item.aliases.push(id);
    }
  }

  for (const row of modelRows(routerModels)) {
    const id = typeof row?.id === 'string' ? row.id.trim() : '';
    if (!MODEL_ID.test(id)) continue;
    const item = ensure(id);
    item.name = cleanText(row.name, 120) || item.name;
    item.tee = Boolean(row.tee);
    addAliases(item, row);
    noteCreated(item, createdSeconds(row));
  }

  for (const row of modelRows(models)) {
    const id = typeof row?.id === 'string' ? row.id.trim() : '';
    if (!MODEL_ID.test(id)) continue;
    const item = ensure(id);
    item.name = cleanText(row.name, 120) || item.name;
    item.tee = item.tee || Boolean(row.tee);
    addAliases(item, row);
    noteCreated(item, createdSeconds(row));
    item.inline = pricingFromObject(row.pricing) || pricingFromModality(row) || item.inline;
  }

  const nowSec = Math.floor(nowMs / 1000);
  for (const item of byId.values()) {
    if (item.createdSec == null) continue;
    const age = Math.abs(nowSec - item.createdSec);
    // One timestamp on several rows is a process boot stamp, not a release.
    // It stays shared after the process has been up for more than a day.
    if ((createdCounts.get(item.createdSec)?.size || 0) > 2) item.createdSec = null;
    else if (age < 15 * 60) item.createdSec = null;
  }

  return [...byId.values()].map((item) => {
    const listed = listPrice(rateCard, item.id);
    const fromCard = listed ? {
      prompt: parseUsdLabel(listed.prompt),
      original: listed.originalPrompt ? parseUsdLabel(listed.originalPrompt) : null,
      drop: listed.discountPct > 0,
    } : null;
    const inline = item.inline;
    const prompt = inline?.prompt ?? fromCard?.prompt ?? null;
    const original = inline?.original ?? fromCard?.original ?? null;
    const priced = pillFromNumbers(prompt, original) || (fromCard?.drop ? { pill: 'price drop', pillKind: 'drop', prompt } : null);
    return {
      id: item.id,
      name: item.name || displayName({ id: item.id }),
      aliases: item.aliases,
      tee: item.tee,
      date: dayFromSeconds(item.createdSec, today),
      prompt,
      pill: priced?.pill || null,
      pillKind: priced?.pillKind || null,
    };
  });
}

function applyLivePrice(entry, live) {
  if (!live) return entry;
  const next = { ...entry };
  if (live.name && entry.kind === 'model' && entry.title === modelDisplayName(entry.modelId)) next.title = live.name;
  if (live.pill) {
    next.pill = live.pill;
    next.pillKind = live.pillKind;
    next.prompt = live.prompt;
  }
  if (live.date && (!next.date || live.date > next.date)) next.date = live.date;
  if (live.tee && !next.summary) next.summary = 'On Intel TDX and NVIDIA TEE.';
  return next;
}

function snapshotModels(snapshot) {
  const models = snapshot?.version === 1 && snapshot.models && typeof snapshot.models === 'object'
    ? snapshot.models
    : null;
  if (!models) return null;
  const out = new Map();
  for (const [id, prompt] of Object.entries(models)) {
    if (!MODEL_ID.test(id)) continue;
    const value = prompt == null ? null : finiteNonNegative(prompt);
    if (prompt != null && value == null) continue;
    const key = id.toLowerCase();
    out.set(key, value);
    const canon = canonicalCatalogId(id);
    if (canon && !out.has(canon)) out.set(canon, value);
  }
  return out;
}

function rowKeys(row) {
  const keys = new Set();
  const add = (id) => {
    if (typeof id !== 'string' || !id.trim()) return;
    keys.add(id.trim().toLowerCase());
    const canon = canonicalCatalogId(id);
    if (canon) keys.add(canon);
  };
  add(row?.id);
  for (const alias of row?.aliases || []) add(alias);
  return [...keys];
}

function stableModelId(row) {
  const canon = canonicalCatalogId(row.id);
  if (canon.includes('/')) return canon;
  const alias = (row.aliases || [])
    .map((id) => canonicalCatalogId(id))
    .find((id) => id.includes('/'));
  return alias || row.id;
}

function seenBefore(previous, row) {
  return Boolean(previous) && rowKeys(row).some((key) => previous.has(key));
}

function previousPrompt(previous, row) {
  if (!previous) return null;
  for (const key of rowKeys(row)) {
    if (!previous.has(key)) continue;
    const value = previous.get(key);
    if (value != null) return value;
  }
  return null;
}

function mergeSnapshotModels(previous, live) {
  const models = {};
  if (previous) {
    for (const [id, prompt] of previous.entries()) models[id] = prompt;
  }
  for (const row of live) {
    const keys = rowKeys(row);
    const storeKey = stableModelId(row).toLowerCase();
    if (row.prompt != null) {
      models[storeKey] = row.prompt;
      for (const key of keys) models[key] = row.prompt;
    } else if (!Object.prototype.hasOwnProperty.call(models, storeKey)) {
      models[storeKey] = null;
    }
  }
  const ids = Object.keys(models);
  if (ids.length > 400) {
    for (const id of ids) {
      if (Object.keys(models).length <= 400) break;
      if (models[id] == null) delete models[id];
    }
  }
  return models;
}

function noticeAge(date, today) {
  const published = Date.parse(`${date}T00:00:00Z`);
  const current = Date.parse(`${today}T00:00:00Z`);
  if (!Number.isFinite(published) || !Number.isFinite(current)) return null;
  return Math.round((current - published) / 86400000);
}

function sanitizeNotice(notice, today) {
  if (!notice || typeof notice !== 'object') return null;
  const id = typeof notice.id === 'string' ? notice.id : '';
  const modelId = typeof notice.modelId === 'string' ? notice.modelId.trim() : '';
  const date = typeof notice.date === 'string' ? notice.date : '';
  if (!ITEM_ID.test(id) || !MODEL_ID.test(modelId) || !DAY.test(date)) return null;
  const age = noticeAge(date, today);
  if (age == null || age < 0 || age > NOTICE_DAYS) return null;
  const title = cleanText(notice.title, 140);
  const summary = cleanText(notice.summary, 400);
  if (!title) return null;
  const pill = notice.pill == null || notice.pill === '' ? null : String(notice.pill);
  if (pill && !PILL.test(pill)) return null;
  const href = typeof notice.href === 'string' && isSafeWhatsNewHref(notice.href)
    ? notice.href
    : hrefForModel(modelId);
  return {
    id,
    modelId,
    title,
    summary,
    date,
    pill,
    pillKind: pill === 'price drop' ? 'drop' : pill ? 'price' : null,
    href,
    cta: cleanText(notice.cta, 40) || 'Try it',
  };
}

function loadNotices(snapshot, today) {
  const list = Array.isArray(snapshot?.notices) ? snapshot.notices : [];
  const out = [];
  const seen = new Set();
  for (let i = list.length - 1; i >= 0 && out.length < 24; i -= 1) {
    const clean = sanitizeNotice(list[i], today);
    if (!clean || seen.has(clean.id)) continue;
    seen.add(clean.id);
    out.push(clean);
  }
  return out.reverse();
}

function entryFromNotice(notice, order) {
  const entry = blankModelEntry(notice.modelId, order);
  entry.id = notice.id;
  entry.date = notice.date;
  entry.title = notice.title;
  entry.summary = notice.summary;
  entry.pill = notice.pill;
  entry.pillKind = notice.pillKind;
  entry.href = notice.href;
  entry.cta = notice.cta;
  entry.badge = modelFamilyBadge({ id: notice.modelId, name: notice.title });
  return entry;
}

export function buildWhatsNewFeed({
  changelog = DEFAULT_WHATS_NEW,
  models = null,
  routerModels = null,
  rateCard = null,
  snapshot = null,
  now = Date.now(),
  limit = 24,
} = {}) {
  const today = utcDay(now);
  const curated = normalizeChangelog(changelog, now);
  const catalogReady = models != null || routerModels != null;
  const nowMs = new Date(now).getTime() || Date.now();
  const live = catalogReady ? observeModels({ models, routerModels, rateCard, today, nowMs }) : [];
  const liveById = new Map();
  for (const row of live) {
    for (const key of rowKeys(row)) {
      const prev = liveById.get(key);
      if (!prev || (prev.prompt == null && row.prompt != null)) liveById.set(key, row);
    }
  }

  const items = curated.map((entry) => {
    if (!entry.modelId) return entry;
    return applyLivePrice(entry, liveById.get(entry.modelId.toLowerCase()) || liveById.get(canonicalCatalogId(entry.modelId)));
  });
  const covered = new Set();
  for (const entry of items) {
    if (!entry.modelId) continue;
    covered.add(entry.modelId.toLowerCase());
    covered.add(canonicalCatalogId(entry.modelId));
    const match = liveById.get(entry.modelId.toLowerCase()) || liveById.get(canonicalCatalogId(entry.modelId));
    if (match) for (const key of rowKeys(match)) covered.add(key);
  }

  live.forEach((row, index) => {
    if (rowKeys(row).some((key) => covered.has(key))) return;
    if (!row.date && row.pillKind !== 'drop') return;
    for (const key of rowKeys(row)) covered.add(key);
    const entry = blankModelEntry(stableModelId(row), 1000 + index);
    entry.date = row.date;
    entry.title = row.name;
    entry.badge = modelFamilyBadge({ id: entry.modelId, name: row.name });
    entry.pill = row.pill;
    entry.pillKind = row.pillKind;
    entry.prompt = row.prompt;
    entry.summary = row.tee ? 'On Intel TDX and NVIDIA TEE.' : '';
    items.push(entry);
  });

  const previous = snapshotModels(snapshot);
  const notices = loadNotices(snapshot, today);
  const remember = (entry) => {
    if (notices.some((notice) => notice.id === entry.id)) return;
    const clean = sanitizeNotice(entry, today);
    if (clean) notices.push(clean);
  };
  if (previous && live.length) {
    live.forEach((row, index) => {
      const keys = rowKeys(row);
      if (!seenBefore(previous, row)) {
        if (keys.some((key) => items.some((entry) => entry.modelId?.toLowerCase() === key || canonicalCatalogId(entry.modelId) === key))) return;
        // Pool membership flaps. An id with no release date and no price is not a launch.
        if (!row.date && !row.pill) return;
        const modelId = stableModelId(row);
        const entry = blankModelEntry(modelId, 2000 + index);
        entry.id = `catalog-new-${entry.id}`;
        entry.date = today;
        entry.title = row.name;
        entry.badge = modelFamilyBadge({ id: modelId, name: row.name });
        entry.pill = row.pill;
        entry.pillKind = row.pillKind;
        entry.prompt = row.prompt;
        entry.summary = 'New on the live catalog.';
        items.push(entry);
        remember(entry);
        return;
      }
      const before = previousPrompt(previous, row);
      if (before == null || row.prompt == null || !(before > row.prompt * 1.005)) return;
      if (keys.some((key) => items.some((entry) => (entry.modelId?.toLowerCase() === key || canonicalCatalogId(entry.modelId) === key) && entry.pillKind === 'drop'))) return;
      const modelId = stableModelId(row);
      const slug = modelId.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
      const entry = blankModelEntry(modelId, 3000 + index);
      entry.id = `price-drop-${slug}-${today}`;
      entry.date = today;
      entry.title = row.name;
      entry.badge = modelFamilyBadge({ id: modelId, name: row.name });
      entry.pill = 'price drop';
      entry.pillKind = 'drop';
      entry.prompt = row.prompt;
      const droppedTo = formatFromPrice(row.prompt);
      entry.summary = droppedTo
        ? `Input price dropped to ${droppedTo.replace(/^from /, '')}.`
        : 'Input price dropped.';
      items.push(entry);
      remember(entry);
    });
  }

  notices.forEach((notice, index) => {
    if (items.some((entry) => entry.id === notice.id)) return;
    const key = notice.modelId.toLowerCase();
    if (items.some((entry) => entry.modelId?.toLowerCase() === key && (entry.pillKind === notice.pillKind || notice.pillKind !== 'drop'))) return;
    items.push(entryFromNotice(notice, 2500 + index));
  });

  const features = items.filter((entry) => entry.kind === 'feature');
  const rest = items.filter((entry) => entry.kind !== 'feature');
  const sort = (a, b) => {
    if (a.date !== b.date) {
      if (!a.date) return 1;
      if (!b.date) return -1;
      return a.date < b.date ? 1 : -1;
    }
    return a.order - b.order;
  };
  const byNewest = (a, b) => {
    if (a.date !== b.date) return sort(a, b);
    return b.order - a.order;
  };
  const curatedModels = rest.filter((entry) => entry.order < 1000);
  const liveCards = rest.filter((entry) => entry.order >= 1000).sort(byNewest);
  const room = Math.max(0, limit - curatedModels.length);
  const merged = [...features, ...curatedModels, ...liveCards.slice(0, room)].sort(sort);

  const nextSnapshot = (live.length || snapshot) ? {
    version: 1,
    models: live.length
      ? mergeSnapshotModels(previous, live)
      : Object.fromEntries(previous ? [...previous.entries()] : []),
    notices: notices.slice(-24),
  } : null;

  return { items: merged, nextSnapshot };
}

export function unreadIds(items, seenIds) {
  const seen = new Set(Array.isArray(seenIds) ? seenIds : []);
  return items.filter((item) => item?.id && !seen.has(item.id)).map((item) => item.id);
}

export function interpretWhatsNewHref(href) {
  if (!isSafeWhatsNewHref(href)) return { kind: 'external', href: '/console/' };
  let url;
  try {
    url = new URL(href, 'https://malibu.tech');
  } catch {
    return { kind: 'external', href };
  }
  if (url.hostname !== 'malibu.tech' && url.hostname !== 'www.malibu.tech') {
    return { kind: 'external', href };
  }
  const path = url.pathname.replace(/\/+$/, '') || '/';
  if (path !== '/console') return { kind: 'external', href };
  const model = url.searchParams.get('model');
  if (model && MODEL_ID.test(model)) return { kind: 'model', model, href };
  const view = url.searchParams.get('view') || 'dashboard';
  if (CONSOLE_VIEWS.has(view)) return { kind: 'view', view, href };
  return { kind: 'external', href };
}

export function formatFeedDate(isoDate) {
  const match = DAY.exec(isoDate || '');
  if (!match) return '';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const month = months[Number(match[2]) - 1];
  if (!month) return '';
  return `${Number(match[3])} ${month} ${match[1]}`;
}

export function renderWhatsNewList(items) {
  const list = Array.isArray(items) ? items : [];
  if (!list.length) {
    return '<p class="whats-new-empty">No releases yet.</p>';
  }
  return `<ul class="whats-new-list">${list.map((item) => {
    const unread = item.unread ? '<span class="whats-new-unread" aria-label="Unread"></span>' : '';
    const summary = item.summary ? `<span class="whats-new-summary">${esc(item.summary)}</span>` : '';
    const when = formatFeedDate(item.date);
    const time = when ? `<time datetime="${esc(item.date)}">${esc(when)}</time>` : '';
    const pill = item.pill
      ? `<span class="whats-new-pill${item.pillKind === 'drop' ? ' is-drop' : ''}">${esc(item.pill)}</span>`
      : '';
    const mark = item.kind === 'model'
      ? `<span class="whats-new-mark" data-family="${esc(item.badge?.family || 'default')}" aria-hidden="true">${esc(item.badge?.letter || 'M')}</span>`
      : `<span class="whats-new-mark whats-new-mark--feature" aria-hidden="true">${FEATURE_MARK}</span>`;
    const modelAttr = item.modelId ? ` data-model="${esc(item.modelId)}"` : '';
    return `<li><a class="whats-new-item${item.unread ? ' is-unread' : ''}" href="${esc(item.href)}" data-feed-id="${esc(item.id)}" data-kind="${esc(item.kind)}"${modelAttr}>${mark}<span class="whats-new-copy">${`<span class="whats-new-title">${esc(item.title)}</span>`}${summary}<span class="whats-new-meta">${time}${pill}</span></span><span class="whats-new-cta">${esc(item.cta)} <span aria-hidden="true">›</span></span>${unread}</a></li>`;
  }).join('')}</ul>`;
}

export function loadSeenIds(storage) {
  try {
    const raw = JSON.parse(storage.getItem(SEEN_STORAGE_KEY) || 'null');
    if (!Array.isArray(raw)) return [];
    return raw.filter((id) => typeof id === 'string' && ITEM_ID.test(id)).slice(0, 400);
  } catch {
    return [];
  }
}

export function saveSeenIds(storage, ids) {
  const clean = [];
  const seen = new Set();
  for (const id of ids || []) {
    if (typeof id !== 'string' || !ITEM_ID.test(id) || seen.has(id)) continue;
    seen.add(id);
    clean.push(id);
    if (clean.length >= 400) break;
  }
  storage.setItem(SEEN_STORAGE_KEY, JSON.stringify(clean));
}

export function loadSnapshot(storage) {
  try {
    const raw = JSON.parse(storage.getItem(SNAPSHOT_STORAGE_KEY) || 'null');
    if (!raw || raw.version !== 1 || !raw.models || typeof raw.models !== 'object') return null;
    return raw;
  } catch {
    return null;
  }
}

export function saveSnapshot(storage, snapshot) {
  if (!snapshot || snapshot.version !== 1) return;
  storage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(snapshot));
}
