// Canonical Malibu unified news feed schema, validation, selection, and SSR
// banner rendering. Shared across the CLI tool, Vite/blog builds, malibu.tech
// top bar, and Console What's New drawer. Pure ESM (no Node fs or DOM deps).

export const NEWS_SCHEMA_VERSION = 1;
export const VALID_SURFACES = Object.freeze(['web_banner', 'console', 'macos_app']);
export const VALID_BADGES = Object.freeze([
  'NEW',
  'PRICING',
  'MODEL',
  'UPGRADE',
  'LIVE',
  'SECURITY',
  'MAC APP',
]);

const ITEM_ID_RE = /^[a-z0-9][a-z0-9-]{0,80}$/;
const MODEL_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:/@+-]{0,127}$/;
const ISO_DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_STAMP_RE = /^(\d{4})-(\d{2})-(\d{2})(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$/;
const EM_EN_DASH_RE = /[—–]/;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;

const INTERNAL_LEAK_RE =
  /(?:\/Users\/[a-z0-9._-]+|\b(?:sk|ghp|gho|ghu|ghs|glpat)-[A-Za-z0-9_-]{12,}\b|\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3})\b)/i;

// Lowercase SHA-256 digests of forbidden marketing copy, internal codenames,
// host package names, and infrastructure/supplier terms.
const FORBIDDEN_TERM_HASHES = new Set([
  '7f3fa48ca885678134842fa7456f3ece53a97f843b610185d900ac4e467c7490',
  '06cb75f132725b4bb3365dbbe3bed8c53075c49f4fc4b63dc4b91acde5695d3d',
  '1581e27de87bffae0bd4d745cd7964e68528d7a83e2e4c259a782d275df6f558',
  '7b76de4c4c1b010360347fd7ade4fef30dd4f18383ad110827bdec46685525f6',
  'f5a46d562f4068b8db71485cc9d30a7f0fe39da0014d8e785e48a1aea0c2448d',
  '1fd6196b17d25af9de6f0f8d676ed4b27dcb7c9de9a9764a0dd66f5525a16370',
  'd3fa2adc37ff95ea54d9e816e0c4c4ad462b88aa18000c30bc9d2ca1e1b0006d',
  'c618a193ffe9c7cac516f0797f69553f5b5c130637f9de8266a1fe61ff9fe07c',
  '6a9f40e7401ed0c5e3d5bf5afa7cdf14d97ba3e8c87cec141b656da840c98c51',
  '227655881fc8052373149ace0b1846c3ecfccb1c103cb76c616b76be1cf2b870',
  '39812cbf05c235595f09aa8652c42613c70475880da8eb354c9ba0d529ea0b75',
  '75993f3e8f7343272ba994dadcfd769695cec0fb7a23436d7425ead227b90cff',
  '26e3b2a5dc54dd5812fe7e6917172e2c9a70c72a0f5d2e97a5b8eb90434b7ffa',
  'ae78457f4e32bad8c7f25a1cf42f84e5df2e688496fe0085eaf293dbd1e37083',
  '3651d796ae2e5fb52c557ba40596ba5be2d5b5aa4732b4314941dc883fb2bda2',
  'ba9f31ebb8c6be6f435a360ed119d8dda08a0f4ccdf632a64878a2ae95b11426',
  '7f871cbf905f6e0cd598b11609f33f609e60a61892ac6b37e80cf1de282ee367',
  '77c836f4cc6fbe348b300fc638d834d93285e4f6e6c35b3541c847e1eb7d253a',
  'c286c3d354ca13a52014aa6133d8ab004a7985c03a703ac9e0b5a96f8883db23',
  '3ca800b667fe40d7579f7420fa497ccd8106be4581b0c364deacb74ae053ea2c',
]);

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const textEncoder = new TextEncoder();

export function sha256Hex(input) {
  const src = textEncoder.encode(String(input ?? ''));
  const bitLen = src.length * 8;
  const padLen = ((src.length + 9 + 63) >> 6) << 6;
  const buf = new Uint8Array(padLen);
  buf.set(src);
  buf[src.length] = 0x80;
  const view = new DataView(buf.buffer);
  view.setUint32(padLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(padLen - 4, bitLen >>> 0, false);

  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);
  const rotr = (v, n) => (v >>> n) | (v << (32 - n));

  for (let off = 0; off < padLen; off += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }

  let out = '';
  for (let i = 0; i < 8; i += 1) out += h[i].toString(16).padStart(8, '0');
  return out;
}

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"]/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
  }[ch]));
}

export function hasEmOrEnDash(text) {
  return typeof text === 'string' && EM_EN_DASH_RE.test(text);
}

/**
 * Checks copy for forbidden marketing terms, internal codenames, supplier
 * names, private paths, tokens, and RFC1918/CGNAT IP addresses.
 */
export function findForbiddenTerm(text) {
  if (typeof text !== 'string' || !text) return null;
  const leak = text.match(INTERNAL_LEAK_RE);
  if (leak) return 'internal_leak';

  const tokens = text.toLowerCase().match(/[a-z0-9]+(?:[-_][a-z0-9]+)*/g) || [];
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (FORBIDDEN_TERM_HASHES.has(sha256Hex(tok))) return 'forbidden_term';
    if (tok.includes('-') || tok.includes('_')) {
      for (const part of tok.split(/[-_]/)) {
        if (part && FORBIDDEN_TERM_HASHES.has(sha256Hex(part))) return 'forbidden_term';
      }
    }
    if (i + 1 < tokens.length) {
      const bigram = `${tok} ${tokens[i + 1]}`;
      if (FORBIDDEN_TERM_HASHES.has(sha256Hex(bigram))) return 'forbidden_term';
    }
  }
  return null;
}

export function hasForbiddenTerms(text) {
  return findForbiddenTerm(text) !== null;
}

export function isSafeNewsHref(href, { allowAnyHttps = false } = {}) {
  if (typeof href !== 'string') return false;
  const trimmed = href.trim();
  if (!trimmed || /[\u0000-\u001f\s]/.test(trimmed)) return false;
  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//') && !trimmed.startsWith('/\\');
  }
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'https:' || url.username || url.password || !url.hostname) return false;
    if (allowAnyHttps) return true;
    return url.hostname === 'malibu.tech' || url.hostname === 'www.malibu.tech' || url.hostname.endsWith('.malibu.tech');
  } catch {
    return false;
  }
}

export function extractIsoDay(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const match = ISO_STAMP_RE.exec(trimmed);
  if (!match) return null;
  const day = `${match[1]}-${match[2]}-${match[3]}`;
  const parsed = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(parsed)) return null;
  const check = new Date(parsed).toISOString().slice(0, 10);
  if (check !== day) return null;
  if (trimmed.length > 10 && Number.isNaN(Date.parse(trimmed))) return null;
  return day;
}

function cleanPlainString(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim();
}

/**
 * Validates the canonical public news feed structure and editorial guardrails.
 */
export function validateNewsFeed(payload) {
  const errors = [];
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, errors: ['Feed must be a JSON object.'], items: [] };
  }
  if (payload.schema_version !== NEWS_SCHEMA_VERSION) {
    errors.push(`schema_version must equal ${NEWS_SCHEMA_VERSION}.`);
  }
  if (!extractIsoDay(payload.updated_at)) {
    errors.push('updated_at must be a valid ISO date (YYYY-MM-DD).');
  }
  if (!Array.isArray(payload.items) || payload.items.length === 0) {
    errors.push('items must be a non-empty array.');
    return { ok: false, errors, items: [] };
  }

  const seenIds = new Set();
  const normalized = [];
  let pinnedCount = 0;
  let webBannerCount = 0;

  payload.items.forEach((raw, idx) => {
    const label = `items[${idx}]`;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      errors.push(`${label} must be an object.`);
      return;
    }

    const id = typeof raw.id === 'string' ? raw.id.trim() : '';
    if (!ITEM_ID_RE.test(id)) errors.push(`${label}.id must match ${ITEM_ID_RE}.`);
    else if (seenIds.has(id)) errors.push(`${label}.id "${id}" is duplicated.`);
    else seenIds.add(id);

    const date = extractIsoDay(raw.date);
    if (!date) errors.push(`${label}.date must be a valid ISO date.`);

    const title = cleanPlainString(raw.title);
    if (!title || title.length > 140) errors.push(`${label}.title must be 1..140 characters.`);

    const summary = cleanPlainString(raw.summary);
    if (!summary || summary.length > 400) errors.push(`${label}.summary must be 1..400 characters.`);

    const badge = cleanPlainString(raw.badge).toUpperCase();
    if (!badge || badge.length > 16 || !VALID_BADGES.includes(badge)) {
      errors.push(`${label}.badge must be one of: ${VALID_BADGES.join(', ')}.`);
    }

    const ctaLabel = cleanPlainString(raw.cta_label);
    if (!ctaLabel || ctaLabel.length > 40) errors.push(`${label}.cta_label must be 1..40 characters.`);

    const ctaUrl = typeof raw.cta_url === 'string' ? raw.cta_url.trim() : '';
    if (!isSafeNewsHref(ctaUrl)) errors.push(`${label}.cta_url must be a safe relative or malibu.tech HTTPS URL.`);

    if (typeof raw.pinned_banner !== 'boolean') {
      errors.push(`${label}.pinned_banner must be a boolean.`);
    }

    const surfaces = Array.isArray(raw.surfaces) ? raw.surfaces : null;
    if (!surfaces || surfaces.length === 0 || surfaces.some((s) => !VALID_SURFACES.includes(s))) {
      errors.push(`${label}.surfaces must be a non-empty subset of ${VALID_SURFACES.join(', ')}.`);
    } else if (new Set(surfaces).size !== surfaces.length) {
      errors.push(`${label}.surfaces must not contain duplicates.`);
    }

    const bannerText = raw.banner_text == null ? '' : cleanPlainString(raw.banner_text);
    if (raw.banner_text != null && (!bannerText || bannerText.length > 200)) {
      errors.push(`${label}.banner_text must be 1..200 characters when provided.`);
    }

    const pricePill = raw.price_pill == null ? '' : cleanPlainString(raw.price_pill);
    if (raw.price_pill != null && (!pricePill || pricePill.length > 40)) {
      errors.push(`${label}.price_pill must be 1..40 characters when provided.`);
    }

    const modelId = raw.model_id == null ? '' : String(raw.model_id).trim();
    if (raw.model_id != null && !MODEL_ID_RE.test(modelId)) {
      errors.push(`${label}.model_id is malformed.`);
    }

    if (surfaces?.includes('web_banner')) {
      webBannerCount += 1;
      if (raw.pinned_banner === true) pinnedCount += 1;
    } else if (raw.pinned_banner === true) {
      errors.push(`${label}.pinned_banner is true, so surfaces must include "web_banner".`);
    }

    const fieldsToCheck = [
      ['id', id],
      ['title', title],
      ['summary', summary],
      ['badge', badge],
      ['cta_label', ctaLabel],
      ['cta_url', ctaUrl],
      ['banner_text', bannerText],
      ['price_pill', pricePill],
    ];
    for (const [fieldName, fieldValue] of fieldsToCheck) {
      if (!fieldValue) continue;
      if (CONTROL_CHAR_RE.test(fieldValue)) {
        errors.push(`${label}.${fieldName} contains control characters.`);
      }
      if (hasEmOrEnDash(fieldValue)) {
        errors.push(`${label}.${fieldName} contains an em or en dash.`);
      }
      const bad = findForbiddenTerm(fieldValue);
      if (bad) {
        errors.push(`${label}.${fieldName} contains forbidden term (${bad}).`);
      }
    }

    normalized.push({
      id,
      date: date || '',
      rawDate: typeof raw.date === 'string' ? raw.date.trim() : '',
      title,
      summary,
      badge,
      cta_label: ctaLabel,
      cta_url: ctaUrl,
      banner_text: bannerText || null,
      pinned_banner: Boolean(raw.pinned_banner),
      surfaces: surfaces ? [...surfaces] : [],
      price_pill: pricePill || null,
      ...(modelId ? { model_id: modelId } : {}),
    });
  });

  if (webBannerCount > 0 && pinnedCount !== 1) {
    errors.push(`Exactly one web_banner item must have pinned_banner: true (found ${pinnedCount}).`);
  }

  return { ok: errors.length === 0, errors, items: normalized };
}

/**
 * Runtime-safe normalizer for /news.json payloads. Drops malformed, unsafe,
 * or forbidden items rather than throwing.
 */
export function normalizeNewsFeed(payload) {
  const list = Array.isArray(payload) ? payload : payload?.items;
  if (!Array.isArray(list)) return [];
  const out = [];
  const seen = new Set();

  for (const raw of list) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const id = typeof raw.id === 'string' ? raw.id.trim() : '';
    const date = extractIsoDay(raw.date ?? raw.published_at);
    const title = cleanPlainString(raw.title);
    const summary = cleanPlainString(raw.summary);
    const badge = cleanPlainString(raw.badge).toUpperCase() || 'NEW';
    const ctaLabel = cleanPlainString(raw.cta_label ?? raw.cta) || 'Open';
    const ctaUrl = typeof (raw.cta_url ?? raw.href ?? raw.url) === 'string'
      ? (raw.cta_url ?? raw.href ?? raw.url).trim()
      : '';
    const bannerText = raw.banner_text == null ? '' : cleanPlainString(raw.banner_text);
    const pricePill = raw.price_pill == null && raw.pill == null
      ? ''
      : cleanPlainString(raw.price_pill ?? raw.pill);
    const surfaces = Array.isArray(raw.surfaces)
      ? raw.surfaces.filter((s) => VALID_SURFACES.includes(s))
      : [...VALID_SURFACES];

    if (!ITEM_ID_RE.test(id) || seen.has(id) || !date || !title || title.length > 140) continue;
    if (!summary || summary.length > 400 || !isSafeNewsHref(ctaUrl)) continue;
    if (!surfaces.length) continue;

    const textBlob = [id, title, summary, badge, ctaLabel, ctaUrl, bannerText, pricePill].join(' ');
    if (CONTROL_CHAR_RE.test(textBlob) || hasForbiddenTerms(textBlob)) continue;

    seen.add(id);
    out.push({
      id,
      date,
      title,
      summary,
      badge,
      cta_label: ctaLabel,
      cta_url: ctaUrl,
      banner_text: bannerText || null,
      pinned_banner: Boolean(raw.pinned_banner),
      surfaces,
      price_pill: pricePill || null,
      ...(typeof raw.model_id === 'string' && MODEL_ID_RE.test(raw.model_id.trim())
        ? { model_id: raw.model_id.trim() }
        : {}),
      ...(raw.kind === 'model' || raw.kind === 'feature' ? { kind: raw.kind } : {}),
    });
  }

  return out;
}

/**
 * Selects web_banner announcements with the active pinned_banner item first.
 */
export function selectWebBannerItems(feed) {
  const items = normalizeNewsFeed(feed).filter((item) => item.surfaces.includes('web_banner'));
  if (!items.length) return [];
  const pinned = items.find((item) => item.pinned_banner) || items[0];
  const ordered = [pinned, ...items.filter((item) => item.id !== pinned.id)];
  return ordered.map((item) => ({
    id: item.id,
    badge: item.badge,
    text: item.banner_text || item.title,
    href: item.cta_url,
  }));
}

export function selectConsoleItems(feed) {
  return normalizeNewsFeed(feed).filter((item) => item.surfaces.includes('console'));
}

export function deriveLegacyAnnouncements(feed) {
  const updatedAt = extractIsoDay(feed?.updated_at) || new Date().toISOString().slice(0, 10);
  const items = selectWebBannerItems(feed).map(({ id, badge, text, href }) => ({
    id,
    badge,
    text,
    href,
  }));
  return { updated_at: updatedAt, items };
}

export function deriveLegacyWhatsNew(feed) {
  const items = selectConsoleItems(feed).map((item) => {
    const kind = item.kind || (item.model_id ? 'model' : 'feature');
    return {
      id: item.id,
      kind,
      date: item.date,
      title: item.title,
      ...(item.model_id ? { model_id: item.model_id } : {}),
      summary: item.summary,
      badge: item.badge,
      ...(item.price_pill ? { pill: item.price_pill } : {}),
      cta: item.cta_label,
      href: item.cta_url,
    };
  });
  return { schema_version: 1, items };
}

export const NEWS_BANNER_START = '<!--news-banner-->';
export const NEWS_BANNER_END = '<!--/news-banner-->';

/**
 * Renders the prerendered top coral announcement bar HTML for the active
 * pinned banner item (zero inline style attributes for strict CSP pages).
 */
export function renderNewsBannerHtml(feed) {
  const items = selectWebBannerItems(feed);
  if (!items.length) return `${NEWS_BANNER_START}${NEWS_BANNER_END}`;
  const active = items[0];
  const nextHidden = items.length <= 1 ? ' hidden' : '';
  return [
    NEWS_BANNER_START,
    `<div class="news-banner" role="region" aria-label="Site announcements" data-news-banner data-news-id="${escapeHtml(active.id)}">`,
    `  <a class="news-banner-link" data-news-link href="${escapeHtml(active.href)}">`,
    `    <span class="news-banner-badge" data-news-badge>${escapeHtml(active.badge)}</span>`,
    `    <span class="news-banner-text" data-news-text>${escapeHtml(active.text)}</span>`,
    '    <svg class="news-banner-chevron" width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M4.25 2.5 L7.75 6 L4.25 9.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    '  </a>',
    '  <div class="news-banner-controls">',
    `    <button type="button" class="news-banner-next" data-news-next aria-label="Next announcement"${nextHidden}>›</button>`,
    '    <button type="button" class="news-banner-close" data-news-close aria-label="Dismiss announcement">×</button>',
    '  </div>',
    '</div>',
    NEWS_BANNER_END,
  ].join('\n');
}

function updateBodyHasNewsBanner(html, hasBanner) {
  return html.replace(/<body\b([^>]*)>/i, (_, attrs) => {
    const classMatch = attrs.match(/\sclass="([^"]*)"/i);
    if (classMatch) {
      const classes = classMatch[1].split(/\s+/).filter(Boolean).filter((c) => c !== 'has-news-banner');
      if (hasBanner) classes.push('has-news-banner');
      const nextAttrs = classes.length
        ? attrs.replace(/\sclass="[^"]*"/i, ` class="${classes.join(' ')}"`)
        : attrs.replace(/\sclass="[^"]*"/i, '');
      return `<body${nextAttrs}>`;
    }
    return hasBanner ? `<body${attrs} class="has-news-banner">` : `<body${attrs}>`;
  });
}

/**
 * Idempotently syncs the prerendered top coral announcement bar and
 * `has-news-banner` body class into a marketing HTML document.
 */
export function syncBannerInHtml(html, feed) {
  if (typeof html !== 'string' || !html.includes('data-nav-pill')) return html;
  const bannerItems = selectWebBannerItems(feed);
  const block = renderNewsBannerHtml(feed);
  let out = updateBodyHasNewsBanner(html, bannerItems.length > 0);

  const markerRe = /<!--news-banner-->[\s\S]*?<!--\/news-banner-->/;
  if (markerRe.test(out)) {
    return out.replace(markerRe, () => block);
  }
  const skipLinkRe = /(<a\b[^>]*class="skip-link"[^>]*>[\s\S]*?<\/a>)/i;
  if (skipLinkRe.test(out)) {
    return out.replace(skipLinkRe, (_, link) => `${link}\n\n${block}`);
  }
  return out.replace(/(<nav\b[^>]*data-nav-pill)/i, (_, nav) => `${block}\n\n${nav}`);
}
