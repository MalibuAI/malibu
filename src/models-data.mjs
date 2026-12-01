// Shared model data and renderers for the homepage model grid, the /models
// page and the developer snippets. Pure ESM: the Vite build imports it to
// prerender HTML from the live feeds, and the browser imports it to refresh
// the same markup from /v1/stats/routability.
//
// "Live" comes only from the routability feed. The rate card says what a
// model would cost; it never says a model is being served.

export const API_BASE_URL = 'https://api.malibu.tech/v1';
export const FREE_TIER_TOKENS_PER_DAY = 100000;

// Unified-memory sizes Apple has shipped on Apple Silicon Macs.
const MAC_RAM_TIERS_GB = [8, 16, 18, 24, 32, 36, 48, 64, 96, 128, 192, 256, 512];
// Autotune keeps this much memory free for macOS on top of a row's floor
// (j/host-compatibility.mjs uses the same margin).
const PLANNER_MARGIN_GB = 4;

// Catalog facts for the models the site describes. Serve IDs, RAM floors and
// revisions come from the signed autotune catalog
// published-2026-11-30-glm53-sampled-uncapped-v299. Provenance comes from the
// Hugging Face model cards of the listed repos.
export const MODEL_CATALOG = Object.freeze([
  {
    slug: 'zai-org/glm-5.3-flash-uncensored',
    name: 'GLM-5.3-Flash Uncensored',
    kind: 'uncensored',
    serveIds: ['Solstice-AI/GLM-5.3-Flash-UNCENSORED-mlx-oQ4e-DFlash2'],
    minRamGb: 243,
    capabilities: ['reasoning', 'tools'],
    summary: 'GLM-5.3-Flash with its refusal behaviour removed. Reasoning and tool calls.',
    provenance: {
      weights: 'dealignai/GLM-5.3-Flash-UNCENSORED-FP8',
      weightsNote: 'Uncensored (abliterated) weights published by dealignai',
      mlx: 'Solstice-AI/GLM-5.3-Flash-UNCENSORED-mlx-oQ4e-DFlash2',
      mlxNote: 'MLX oQ4e conversion by Solstice-AI',
      revision: 'bff40d24efb689d33e094083ce4a5d6835601730',
      base: 'zai-org/GLM-5.3-Flash',
      license: 'MIT',
    },
  },
  {
    slug: 'zai-org/glm-5.3-flash',
    name: 'GLM-5.3-Flash',
    kind: 'stock',
    serveIds: ['Jundot/GLM-5.3-Flash-oQ4e-mtp'],
    minRamGb: 234,
    capabilities: ['reasoning', 'tools'],
    summary: 'Z.ai GLM-5.3-Flash as released. Agentic coding, reasoning and tool calls.',
    provenance: {
      weights: 'zai-org/GLM-5.3-Flash',
      weightsNote: 'Original weights from Z.ai',
      mlx: 'Jundot/GLM-5.3-Flash-oQ4e-mtp',
      mlxNote: 'MLX oQ4e conversion with MTP heads by Jundot',
      revision: '36defc5042d92a992a7948e83d6f110b8df69329',
      base: 'zai-org/GLM-5.3-Flash',
      license: 'MIT',
    },
  },
  {
    slug: 'thinkingmachines/inkling-2-mini',
    name: 'Inkling 2 Mini',
    kind: 'stock',
    serveIds: ['mlx-community/Inkling-2-Mini-oQ4e-mtp'],
    minRamGb: 28,
    capabilities: ['reasoning', 'tools'],
    summary: 'Thinking Machines Inkling 2 Mini as released. 26.4B total, 3.4B active MoE; text only on Malibu.',
    provenance: {
      weights: 'thinkingmachines/Inkling-2-Mini',
      weightsNote: 'Original weights from Thinking Machines',
      mlx: 'mlx-community/Inkling-2-Mini-oQ4e-mtp',
      mlxNote: 'MLX oQ4e conversion by mlx-community',
      revision: '3eea042751cd296b7266628a8342c1749242e1fe',
      base: 'thinkingmachines/Inkling-2-Mini',
      license: 'Apache-2.0, plus the Thinking Machines Model Acceptable Use Policy',
    },
  },
  {
    slug: 'qwen3-8b',
    name: 'Qwen3 8B',
    kind: 'stock',
    serveIds: ['mlx-community/Qwen3-8B-4bit'],
    minRamGb: 12,
    capabilities: ['tools'],
    summary: 'Alibaba Qwen3 8B as released. Small and quick; tool calls.',
    provenance: {
      weights: 'Qwen/Qwen3-8B',
      weightsNote: 'Original weights from the Qwen team',
      mlx: 'mlx-community/Qwen3-8B-4bit',
      mlxNote: 'MLX 4-bit conversion by mlx-community',
      revision: '545dc4251c05440727734bcd94334791f6ab0192',
      base: 'Qwen/Qwen3-8B',
      license: 'Apache-2.0',
    },
  },
  {
    slug: 'meta-llama/llama-3.2-3b-instruct',
    name: 'Llama 3.2 3B Instruct',
    kind: 'stock',
    serveIds: ['mlx-community/Llama-3.2-3B-Instruct-4bit'],
    minRamGb: 4,
    capabilities: [],
    summary: 'Meta Llama 3.2 3B Instruct as released. Fits an 8 GB Mac.',
    provenance: {
      weights: 'meta-llama/Llama-3.2-3B-Instruct',
      weightsNote: 'Original weights from Meta',
      mlx: 'mlx-community/Llama-3.2-3B-Instruct-4bit',
      mlxNote: 'MLX 4-bit conversion by mlx-community',
      revision: '7f0dc925e0d0afb0322d96f9255cfddf2ba5636e',
      base: 'meta-llama/Llama-3.2-3B-Instruct',
      license: 'Llama 3.2 Community License',
    },
  },
]);

const BY_SERVE_ID = new Map();
for (const entry of MODEL_CATALOG) {
  BY_SERVE_ID.set(entry.slug.toLowerCase(), entry);
  for (const id of entry.serveIds) BY_SERVE_ID.set(id.toLowerCase(), entry);
}

export function catalogEntryFor(modelId) {
  if (typeof modelId !== 'string') return null;
  return BY_SERVE_ID.get(modelId.trim().toLowerCase()) || null;
}

export function smallestMacForRam(minRamGb) {
  const need = Number(minRamGb) + PLANNER_MARGIN_GB;
  if (!Number.isFinite(need)) return null;
  return MAC_RAM_TIERS_GB.find((gb) => gb >= need) || null;
}

export function macFitLabel(minRamGb) {
  const gb = smallestMacForRam(minRamGb);
  return gb ? `Runs on Macs with ${gb} GB+ memory` : 'Needs more memory than any single Mac';
}

function usdPerMtok(credits, usdPerMillionCredits) {
  const n = Number(credits);
  const rate = Number(usdPerMillionCredits ?? 1);
  if (!Number.isFinite(n) || !Number.isFinite(rate)) return null;
  return (n * rate) / 1_000_000;
}

function fmtUsd(value) {
  if (value === null) return null;
  if (value >= 1) return '$' + value.toFixed(2);
  // Keep sub-cent list prices exact (e.g. $0.0135) without trailing zeros.
  return '$' + Number(value.toPrecision(3)).toString();
}

// Price of one model from the public rate card, in USD per 1M tokens. Uses the
// model's own row only; a model with no row shows no price instead of the
// card's `default` row.
export function listPrice(rateCard, slug) {
  const rows = rateCard?.rows;
  if (!rows || !slug) return null;
  const row = rows[slug] || rows[slug.replace(/^[^/]+\//, '')];
  if (!row) return null;
  const prompt = fmtUsd(usdPerMtok(row.prompt_rate_per_mtok, rateCard.usd_per_million_credits));
  const completion = fmtUsd(usdPerMtok(row.completion_rate_per_mtok, rateCard.usd_per_million_credits));
  if (!prompt || !completion) return null;
  return { prompt, completion };
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

// Models the routability feed confirms right now. A model is listed only when
// at least one provider is serving-capable or routable; it is "live" when a
// provider can take a request now and "busy" when every serving slot is taken.
export function liveModelsFromRoutability(routability) {
  const models = Array.isArray(routability?.models) ? routability.models : [];
  const out = [];
  for (const m of models) {
    const state = String(m?.state || '').toLowerCase();
    if (state === 'offline') continue;
    const routable = num(m?.routable_provider_count);
    const capable = num(m?.serving_capable_provider_count);
    if (routable <= 0 && capable <= 0) continue;
    const modelId = typeof m?.model_id === 'string' ? m.model_id : '';
    if (!modelId) continue;
    out.push({
      modelId,
      entry: catalogEntryFor(modelId),
      status: routable > 0 ? 'live' : 'busy',
      routableProviders: routable,
      servingProviders: Math.max(capable, routable),
    });
  }
  const kindRank = (row) => (row.entry?.kind === 'uncensored' ? 0 : row.entry ? 1 : 2);
  out.sort((a, b) => kindRank(a) - kindRank(b)
    || (a.status === b.status ? 0 : a.status === 'live' ? -1 : 1)
    || (b.entry?.minRamGb ?? 0) - (a.entry?.minRamGb ?? 0));
  return out;
}

export function liveStatusFor(routability, entry) {
  const ids = new Set([entry.slug, ...entry.serveIds].map((s) => s.toLowerCase()));
  return liveModelsFromRoutability(routability)
    .find((row) => ids.has(row.modelId.toLowerCase())) || null;
}

// The model ID the developer snippets use: the uncensored GLM when the feed
// shows it live, otherwise the first live model, otherwise the uncensored GLM.
export function snippetModelId(routability) {
  const live = liveModelsFromRoutability(routability).filter((row) => row.status === 'live');
  const pick = live.find((row) => row.entry?.kind === 'uncensored') || live[0];
  if (pick) return pick.entry?.slug || pick.modelId;
  return MODEL_CATALOG[0].slug;
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fallbackName(modelId) {
  const slug = modelId.split('/').pop() || modelId;
  return slug.replace(/-(?:[234568]bit|mlx)$/i, '').replace(/-/g, ' ');
}

function statusPill(status, providers) {
  if (status === 'live') {
    const who = providers === 1 ? '1 Mac' : `${providers} Macs`;
    return `<span class="model-status" data-status="live">Live now · ${escapeHtml(who)}</span>`;
  }
  return '<span class="model-status" data-status="busy">Serving · all slots busy</span>';
}

function kindBadge(kind) {
  if (kind === 'uncensored') return '<span class="model-kind" data-kind="uncensored">Uncensored</span>';
  if (kind === 'stock') return '<span class="model-kind" data-kind="stock">Stock</span>';
  return '';
}

function listPriceText(price) {
  if (!price) return 'Not on the rate card';
  return `${price.prompt} in · ${price.completion} out per 1M tokens`;
}

function factRows(entry, price) {
  let html = '';
  if (entry) {
    const gb = smallestMacForRam(entry.minRamGb);
    html += `<dt>Fits</dt><dd>${escapeHtml(gb ? `Macs with ${gb} GB+ memory` : 'No single Mac')}</dd>`;
  }
  html += `<dt>List</dt><dd>${escapeHtml(listPriceText(price))}</dd>`;
  html += '<dt>Now</dt><dd class="model-free">Free in pre-beta</dd>';
  return html;
}

export function renderHomeModelRows(routability, rateCard) {
  const rows = liveModelsFromRoutability(routability);
  if (!rows.length) {
    return '<p class="home-models-empty">No model is taking network requests at this moment. Macs join and leave through the day; <a href="/network/">see the live network</a>.</p>';
  }
  return rows.map((row) => {
    const entry = row.entry;
    const name = entry ? entry.name : fallbackName(row.modelId);
    const requestId = entry ? entry.slug : row.modelId;
    const price = entry ? listPrice(rateCard, entry.slug) : null;
    return `<div class="home-model-chip" data-model-id="${escapeHtml(row.modelId)}">`
      + `<div class="model-head"><div class="name">${escapeHtml(name)}</div>${kindBadge(entry?.kind)}</div>`
      + `<div class="meta">${statusPill(row.status, row.servingProviders)}</div>`
      + `<dl class="model-facts">${factRows(entry, price)}</dl>`
      + `<code class="model-id">${escapeHtml(requestId)}</code>`
      + '</div>';
  }).join('');
}

function hfLink(repo) {
  return `<a href="https://huggingface.co/${escapeHtml(repo)}" rel="noopener" target="_blank"><code>${escapeHtml(repo)}</code></a>`;
}

export function renderModelCards(routability, rateCard) {
  return MODEL_CATALOG.map((entry) => {
    const live = liveStatusFor(routability, entry);
    const status = live
      ? statusPill(live.status, live.servingProviders)
      : '<span class="model-status" data-status="off">No Mac serving it right now</span>';
    const p = entry.provenance;
    const caps = entry.capabilities.length ? entry.capabilities.join(', ') : 'chat';
    return `<article class="model-card" id="${escapeHtml(entry.slug.replace(/[^a-z0-9]+/gi, '-'))}" data-model-slug="${escapeHtml(entry.slug)}">`
      + `<header><h2>${escapeHtml(entry.name)}</h2>${kindBadge(entry.kind)}</header>`
      + `<p class="model-summary">${escapeHtml(entry.summary)}</p>`
      + `<div class="model-live" data-model-live>${status}</div>`
      + '<dl>'
      + `<dt>Request ID</dt><dd><code>${escapeHtml(entry.slug)}</code></dd>`
      + `<dt>Mac fit</dt><dd>${escapeHtml(macFitLabel(entry.minRamGb))} (catalog floor ${escapeHtml(entry.minRamGb)} GB)</dd>`
      + `<dt>List price</dt><dd>${escapeHtml(listPriceText(listPrice(rateCard, entry.slug)))}</dd>`
      + '<dt>Price now</dt><dd class="model-free">Free in pre-beta</dd>'
      + `<dt>Can do</dt><dd>${escapeHtml(caps)}</dd>`
      + `<dt>Weights</dt><dd>${hfLink(p.weights)}<br><span class="note">${escapeHtml(p.weightsNote)}</span></dd>`
      + `<dt>MLX build</dt><dd>${hfLink(p.mlx)}<br><span class="note">${escapeHtml(p.mlxNote)} · revision <code>${escapeHtml(p.revision.slice(0, 12))}</code></span></dd>`
      + `<dt>Base model</dt><dd>${hfLink(p.base)}</dd>`
      + `<dt>License</dt><dd>${escapeHtml(p.license)}</dd>`
      + '</dl>'
      + '</article>';
  }).join('');
}

export function snippets(modelId) {
  const id = modelId;
  return {
    curl: `curl ${API_BASE_URL}/chat/completions \\
  -H "Authorization: Bearer $MALIBU_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "${id}",
    "messages": [{"role": "user", "content": "Explain how a buffer overflow works."}]
  }'`,
    python: `import os
from openai import OpenAI

client = OpenAI(
    base_url="${API_BASE_URL}",
    api_key=os.environ["MALIBU_API_KEY"],
)

reply = client.chat.completions.create(
    model="${id}",
    messages=[{"role": "user", "content": "Explain how a buffer overflow works."}],
)
print(reply.choices[0].message.content)`,
    typescript: `import OpenAI from "openai";

const client = new OpenAI({
  baseURL: "${API_BASE_URL}",
  apiKey: process.env.MALIBU_API_KEY,
});

const reply = await client.chat.completions.create({
  model: "${id}",
  messages: [{ role: "user", content: "Explain how a buffer overflow works." }],
});
console.log(reply.choices[0].message.content);`,
  };
}

export function renderSnippetPanels(modelId) {
  const s = snippets(modelId);
  const panel = (key, label, code, hidden) => `<pre class="dev-code" data-dev-panel="${key}" aria-label="${label} example"${hidden ? ' hidden' : ''}><code>${escapeHtml(code)}</code></pre>`;
  return panel('curl', 'curl', s.curl, false)
    + panel('python', 'Python', s.python, true)
    + panel('typescript', 'TypeScript', s.typescript, true);
}
