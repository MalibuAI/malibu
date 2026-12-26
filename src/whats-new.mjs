// What's new feed for the Malibu Console.
// Curated public announcements live in public/news.json. Live catalog rows
// from GET /v1/models (and the public router list) add dated launches and
// price changes. This module does not touch the DOM or the network.

import { mediaModelKind } from '../console/catalog-helpers.mjs';
import { modelDisplayName } from '../j/network-routability.mjs';
import { DEFAULT_NEWS_FEED } from './generated/news-fallback.mjs';
import { canonicalCatalogId, listPrice, modelFamilyBadge } from './models-data.mjs';
import { extractIsoDay, hasForbiddenTerms, selectConsoleItems } from './news-feed.mjs';

// Image and video generation models (GET /v1/models modality image/video)
// open in their studios, not chat, so they never become "new model" cards.
function isMediaRow(row) {
  return mediaModelKind(row) !== null;
}

export const WHATS_NEW_SCHEMA_VERSION = 1;
export const SEEN_STORAGE_KEY = 'malibu.console.whats-new.seen.v1';
export const LATEST_SEEN_STORAGE_KEY = 'malibu.console.whats-new.latest.v1';
export const SNAPSHOT_STORAGE_KEY = 'malibu.console.whats-new.catalog.v1';

const CONSOLE_VIEWS = new Set([
  'dashboard', 'models', 'chat', 'keys', 'activity', 'limits',
  'balance', 'affiliates', 'partner', 'team', 'settings', 'agent-docs',
]);

const FEATURE_MARK = '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 1.4 L8.05 5.15 L11.8 6.2 L8.05 7.25 L7 11 L5.95 7.25 L2.2 6.2 L5.95 5.15 Z"/></svg>';

const ITEM_ID = /^[a-z0-9][a-z0-9-]{0,80}$/;
const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9_.:/@+-]{0,127}$/;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

export const DEFAULT_WHATS_NEW = Object.freeze(
  selectConsoleItems(DEFAULT_NEWS_FEED).map((item) => ({
    id: item.id,
    kind: item.kind || (item.model_id ? 'model' : 'feature'),
    date: item.date,
    title: item.title,
    ...(item.model_id ? { model_id: item.model_id } : {}),
    summary: item.summary,
    badge: item.badge,
    ...(item.price_pill ? { price_pill: item.price_pill } : {}),
    cta_label: item.cta_label,
    cta_url: item.cta_url,
    surfaces: item.surfaces,
  })),
);

function esc(value) {
  return String(value ?? '').replace(/[&<>"]/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;',
  }[c]));
}

function cleanText(value, max) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\s+/g, ' ').trim();
  if (!text || text.length > max || hasForbiddenTerms(text)) return '';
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
  const day = extractIsoDay(value);
  if (!day) return null;
  const stamp = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(stamp)) return null;
  const max = Date.parse(`${today}T00:00:00Z`) + 86400000;
  if (stamp > max) return null;
  return day;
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

function displayName(model) {
  const named = cleanText(model?.name, 120);
  if (named) return named;
  const id = typeof model?.id === 'string' ? model.id : '';
  return modelDisplayName(id);
}

export function normalizeChangelog(payload, now = Date.now()) {
  const today = utcDay(now);
  const list = Array.isArray(payload) ? payload : payload?.items;
  if (!Array.isArray(list)) return [];
  const out = [];
  const seen = new Set();
  list.forEach((row, index) => {
    if (!row || typeof row !== 'object') return;
    if (Array.isArray(row.surfaces) && !row.surfaces.includes('console')) return;
    const id = typeof row.id === 'string' ? row.id.trim() : '';
    const modelId = typeof row.model_id === 'string' ? row.model_id.trim() : '';
    const kind = row.kind === 'model'
      ? 'model'
      : row.kind === 'feature'
        ? 'feature'
        : modelId
          ? 'model'
          : 'feature';
    const title = cleanText(row.title, 140);
    const rawHref = row.cta_url ?? row.href;
    const href = typeof rawHref === 'string' ? rawHref.trim() : '';
    const date = parseDay(row.date ?? row.published_at, today);
    if (!ITEM_ID.test(id) || seen.has(id) || !kind || !title || !date || !isSafeWhatsNewHref(href)) return;
    const summary = cleanText(row.summary, 400);
    const cta = cleanText(row.cta_label ?? row.cta, 40);
    if (kind === 'feature' && (!summary || !cta)) return;
    if (kind === 'model' && !MODEL_ID.test(modelId)) return;
    const rawPill = row.price_pill ?? row.pill;
    let pill = cleanText(rawPill, 40);
    if (pill && hasForbiddenTerms(pill)) pill = '';
    const feedBadge = cleanText(row.badge, 16).toUpperCase() || null;
    seen.add(id);
    out.push({
      id,
      kind,
      date,
      title,
      summary,
      modelId: kind === 'model' ? modelId : null,
      feedBadge,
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

function observeModels({ models, routerModels, rateCard }) {
  const byId = new Map();

  function ensure(id) {
    const key = id.toLowerCase();
    if (!byId.has(key)) byId.set(key, { id, name: '', tee: false, inline: null, aliases: [] });
    return byId.get(key);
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
    if (!MODEL_ID.test(id) || isMediaRow(row)) continue;
    const item = ensure(id);
    item.name = cleanText(row.name, 120) || item.name;
    item.tee = Boolean(row.tee);
    addAliases(item, row);
  }

  for (const row of modelRows(models)) {
    const id = typeof row?.id === 'string' ? row.id.trim() : '';
    if (!MODEL_ID.test(id) || isMediaRow(row)) continue;
    const item = ensure(id);
    item.name = cleanText(row.name, 120) || item.name;
    item.tee = item.tee || Boolean(row.tee);
    addAliases(item, row);
    item.inline = pricingFromObject(row.pricing) || pricingFromModality(row) || item.inline;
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
  if (live.tee && !next.summary) next.summary = 'On Intel TDX and NVIDIA TEE.';
  return next;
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

export function buildWhatsNewFeed({
  changelog = DEFAULT_WHATS_NEW,
  models = null,
  routerModels = null,
  rateCard = null,
  snapshot = null,
  now = Date.now(),
  limit = 24,
} = {}) {
  const curated = normalizeChangelog(changelog, now);
  const catalogReady = models != null || routerModels != null;
  const live = catalogReady ? observeModels({ models, routerModels, rateCard }) : [];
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

  const sorted = [...items].sort((a, b) => {
    if (a.date !== b.date) {
      if (!a.date) return 1;
      if (!b.date) return -1;
      return a.date < b.date ? 1 : -1;
    }
    return a.order - b.order;
  }).slice(0, limit);

  // Overwrite any legacy cached catalog-flap notices from older clients.
  const nextSnapshot = snapshot ? { version: 1, models: {}, notices: [] } : null;

  return { items: sorted, nextSnapshot };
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
    const feedBadge = item.feedBadge ? `<span class="whats-new-badge">${esc(item.feedBadge)}</span>` : '';
    const when = formatFeedDate(item.date);
    const time = when ? `<time datetime="${esc(item.date)}">${esc(when)}</time>` : '';
    const pill = item.pill
      ? `<span class="whats-new-pill${item.pillKind === 'drop' ? ' is-drop' : ''}">${esc(item.pill)}</span>`
      : '';
    const mark = item.kind === 'model'
      ? `<span class="whats-new-mark" data-family="${esc(item.badge?.family || 'default')}" aria-hidden="true">${esc(item.badge?.letter || 'M')}</span>`
      : `<span class="whats-new-mark whats-new-mark--feature" aria-hidden="true">${FEATURE_MARK}</span>`;
    const modelAttr = item.modelId ? ` data-model="${esc(item.modelId)}"` : '';
    return `<li><a class="whats-new-item${item.unread ? ' is-unread' : ''}" href="${esc(item.href)}" data-feed-id="${esc(item.id)}" data-kind="${esc(item.kind)}"${modelAttr}>${mark}<span class="whats-new-copy">${`<span class="whats-new-title">${esc(item.title)}</span>`}${summary}<span class="whats-new-meta">${feedBadge}${time}${pill}</span></span><span class="whats-new-cta">${esc(item.cta)} <span aria-hidden="true">›</span></span>${unread}</a></li>`;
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
  try {
    storage.setItem(SEEN_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage access restrictions
  }
}

export function loadLatestSeenId(storage) {
  try {
    const raw = storage.getItem(LATEST_SEEN_STORAGE_KEY);
    return typeof raw === 'string' && ITEM_ID.test(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function saveLatestSeenId(storage, id) {
  if (typeof id !== 'string' || !ITEM_ID.test(id)) return;
  try {
    storage.setItem(LATEST_SEEN_STORAGE_KEY, id);
  } catch {
    // Ignore storage access restrictions
  }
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
  try {
    storage.setItem(SNAPSHOT_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage access restrictions
  }
}
