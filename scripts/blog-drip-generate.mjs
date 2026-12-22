#!/usr/bin/env node
/**
 * Zero-dependency SEO & technical content generator for blog-drip.yml.
 * Calls https://api.malibu.tech/v1/chat/completions directly using MALIBU_API_KEY
 * with a deterministic multi-turn lint/validation repair loop.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { lintSeoDocument } from './seo-lint.mjs';
import { assertSingleGuideNavAddition } from './validate-docs-guide-diff.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const VALID_CONTENT_TYPES = new Set(['blog', 'uncensored', 'guide']);

export function validateModelId(model) {
  const s = String(model || '').trim();
  if (!s || !/^[A-Za-z0-9._:-]+$/.test(s)) {
    throw new Error(`Invalid model identifier: ${JSON.stringify(model)}`);
  }
  return s;
}

export function validateSlug(slug) {
  const s = String(slug || '').trim();
  if (!/^[a-z0-9][a-z0-9-]{2,80}$/.test(s) || s.includes('..') || s.includes('/') || s.includes('\\')) {
    throw new Error(`Invalid content slug: ${JSON.stringify(slug)}`);
  }
  return s;
}

export function sanitizeTypography(content, contentType = 'uncensored') {
  let out = String(content || '')
    .replace(/\r\n/g, '\n')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u00A0/g, ' ');
  if (contentType === 'uncensored' || contentType === 'guide') {
    out = out.replace(/[\u2014\u2013]/g, ' - ').replace(/ {2,}- {2,}/g, ' - ');
  }
  return out.endsWith('\n') ? out : `${out}\n`;
}

function parseJsonObjectCandidate(candidate) {
  const parsed = JSON.parse(candidate);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Parsed payload must be a JSON object.');
  }
  return parsed;
}

export function extractJsonObject(rawText) {
  const text = String(rawText || '')
    .trim()
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();

  try {
    return parseJsonObjectCandidate(text);
  } catch {
    /* fall back to outer fence stripping and outermost brace extraction */
  }

  const outerFenced = text.match(/^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```\s*$/i);
  if (outerFenced) {
    try {
      return parseJsonObjectCandidate(outerFenced[1].trim());
    } catch {
      /* fall through to outermost brace extraction */
    }
  }

  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end <= start) {
    throw new Error('Model response did not contain a JSON object.');
  }
  return parseJsonObjectCandidate(text.slice(start, end + 1));
}

export function registerGuideInDocsJson(docsJsonObj, slug) {
  const validSlug = validateSlug(slug);
  const next = structuredClone(docsJsonObj);
  const groups = next?.navigation?.groups;
  if (!Array.isArray(groups)) {
    throw new Error('docs/docs.json missing navigation.groups array.');
  }
  const targetGroup = groups.find((g) => g && g.group === 'Router & API' && Array.isArray(g.pages));
  if (!targetGroup) {
    throw new Error('docs/docs.json missing "Router & API" navigation group.');
  }
  const pageId = `guides/${validSlug}`;
  for (const g of groups) {
    if (Array.isArray(g.pages) && g.pages.includes(pageId)) {
      throw new Error(`Guide "${pageId}" is already registered in docs/docs.json.`);
    }
  }
  targetGroup.pages.push(pageId);
  return next;
}

export function parseInFlightSlugs(input) {
  if (input === null || input === undefined) return [];
  const rawItems = Array.isArray(input) || (typeof input === 'object' && typeof input[Symbol.iterator] === 'function')
    ? Array.from(input)
    : String(input).split(/[\s,]+/);
  const slugs = new Set();
  for (const item of rawItems) {
    const s = String(item || '').trim();
    if (/^[a-z0-9][a-z0-9-]{2,80}$/.test(s)) {
      slugs.add(s);
    }
  }
  return Array.from(slugs).sort();
}

export function collectInFlightSlugsFromPRs(prs, contentType = 'blog') {
  if (!Array.isArray(prs) || !VALID_CONTENT_TYPES.has(contentType)) return [];
  const branchRe = new RegExp(`^${contentType}-drip/([a-z0-9][a-z0-9-]{2,80})-[0-9]+$`);
  const pathRe = contentType === 'blog'
    ? /^blog\/posts\/([a-z0-9][a-z0-9-]{2,80})\.md$/
    : (contentType === 'uncensored'
      ? /^content\/uncensored\/([a-z0-9][a-z0-9-]{2,80})\.md$/
      : /^docs\/guides\/([a-z0-9][a-z0-9-]{2,80})\.mdx$/);
  const found = [];
  for (const pr of prs) {
    if (!pr || typeof pr !== 'object') continue;
    const branchMatch = String(pr.headRefName || '').match(branchRe);
    if (branchMatch) found.push(branchMatch[1]);
    if (Array.isArray(pr.files)) {
      for (const file of pr.files) {
        const pathMatch = String(file?.path || '').match(pathRe);
        if (pathMatch) found.push(pathMatch[1]);
      }
    }
  }
  return parseInFlightSlugs(found);
}

function listExistingSlugs(root, contentType) {
  const dir = contentType === 'blog'
    ? join(root, 'blog', 'posts')
    : (contentType === 'uncensored' ? join(root, 'content', 'uncensored') : join(root, 'docs', 'guides'));
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.md') || f.endsWith('.mdx'))
    .map((f) => f.replace(/\.(mdx?|md)$/i, ''))
    .sort();
}

export function readSnapshotContext(root) {
  const p = join(root, 'src', 'data', 'live-snapshot.json');
  if (!existsSync(p)) {
    console.warn(`blog-drip-generate: snapshot not found at ${p}; omitting rate context.`);
    return { modelsText: '', rateRows: {} };
  }
  try {
    const snap = JSON.parse(readFileSync(p, 'utf8'));
    const rows = snap?.rateCard?.rows || {};
    const ids = Object.keys(rows).filter((id) => id !== 'default').slice(0, 35);
    const rateSummary = ids.map((id) => {
      const r = rows[id];
      const inUsd = (Number(r.prompt_rate_per_mtok || 0) / 1e6).toFixed(4).replace(/\.?0+$/, '');
      const outUsd = (Number(r.completion_rate_per_mtok || 0) / 1e6).toFixed(4).replace(/\.?0+$/, '');
      return `${id}: $${inUsd}/$${outUsd} per 1M tokens`;
    }).join('; ');
    return { modelsText: rateSummary, rateRows: rows };
  } catch (err) {
    console.warn(`blog-drip-generate: failed reading ${p}: ${err instanceof Error ? err.message : String(err)}`);
    return { modelsText: '', rateRows: {} };
  }
}

function buildContextAndPrompts({ root, contentType, topicHint, todayIso, inFlightSlugs = [] }) {
  const openSlugs = parseInFlightSlugs(inFlightSlugs);
  const existingSlugs = Array.from(new Set([...listExistingSlugs(root, contentType), ...openSlugs])).sort();
  const { modelsText } = readSnapshotContext(root);

  let extraContext = '';
  let exemplar = '';
  if (contentType === 'uncensored') {
    const samplePath = join(root, 'content', 'uncensored', 'sillytavern-janitor-ai-uncensored-models.md');
    exemplar = existsSync(samplePath) ? readFileSync(samplePath, 'utf8').slice(0, 2600) : '';
  } else if (contentType === 'guide') {
    const samplePath = join(root, 'docs', 'guides', 'openai-sdk.mdx');
    exemplar = existsSync(samplePath) ? readFileSync(samplePath, 'utf8').slice(0, 2400) : '';
  } else {
    const ideasPath = join(root, 'blog', 'ideas.md');
    extraContext = existsSync(ideasPath) ? readFileSync(ideasPath, 'utf8').slice(0, 2600) : '';
    const postsDir = join(root, 'blog', 'posts');
    if (existsSync(postsDir)) {
      const firstPost = readdirSync(postsDir).find((f) => f.endsWith('.md'));
      if (firstPost) exemplar = readFileSync(join(postsDir, firstPost), 'utf8').slice(0, 1800);
    }
  }

  const systemPrompt = [
    'You are an expert technical writer generating ONE high-signal document for malibu.tech.',
    'Return ONLY a valid single JSON object matching this exact schema:',
    '{"action":"post","slug":"kebab-case-slug","title":"Concise Title","content":"<full markdown or mdx with frontmatter>","pr_summary":"One-paragraph reviewer summary.","topic_hint_used":true}',
    'Or if nothing clears the quality bar (or the requested topic duplicates existing pages):',
    '{"action":"skip","reason":"Concise explanation.","topic_hint_used":false}',
    'Strict house rules:',
    '- Straight ASCII quotes only (no smart/curly quotes).',
    '- No em dashes (U+2014) or en dashes (U+2013); use colons, commas, parentheses, or ASCII hyphens.',
    '- No AI slop words: delve, tapestry, testament, landscape, paradigm, synergy, unlock, elevate, unleash, beacon, cornerstone, revolutionize, game-changer, game-changing, cutting-edge, state-of-the-art, next-generation, bleeding-edge, seamless, seamlessly, robust, leverage, utilize, holistic, groundbreaking, transformative.',
    '- No negative-parallelism cadence ("it\'s not just X, it\'s Y" or "not just X, but rather Y").',
    '- Never mention streamvc, MacProvider (except HTTP header X-MacProvider-Conversation), docs-internal, local home paths, or "Wholesale Pass". Use "Pricing" for the umbrella, "Member Tiers" (Starter, Builder, Pro, Max) for deposit discounts, and "Unlimited Plan" for the flat-rate coding-agent plan.',
    '- Never cite competitor or supplier names from {upstream, reseller, venice, phala, chutes, openrouter} in prose.',
    '- Never fabricate network benchmarks, latency stats, or cluster sizes not present in the context below.',
  ].join('\n');

  let modeInstructions = '';
  if (contentType === 'uncensored') {
    modeInstructions = [
      `Target surface: /uncensored/<slug>/ (content/uncensored/<slug>.md). Today UTC: ${todayIso}.`,
      'Required YAML frontmatter keys (EXACT format; faq and related must be single-line compact JSON arrays):',
      '---',
      'title: <15 to 90 chars>',
      'description: <60 to 170 chars>',
      'directAnswer: <40 to 340 chars answering the search query directly>',
      `updated: ${todayIso}`,
      `verifiedAt: ${todayIso}`,
      'breadcrumb: <2 to 4 words>',
      'ctaLabel: Create free API key',
      'ctaHref: /console/keys/',
      'faq: [{"q":"...","a":"..."},{"q":"...","a":"..."}]',
      'related: [{"href":"/uncensored/","title":"Uncensored Hub","description":"..."},{"href":"/models/","title":"Models & Pricing","description":"..."}]',
      '---',
      'Include the placeholder line `<!--live:uncensored-table-->` in a Live Models & Pricing section.',
      'When documenting coding clients, distinguish Malibu\'s OpenAI-compatible base URL (https://api.malibu.tech/v1, used by Cursor, OpenCode, and OpenAI SDKs) from its Anthropic Messages API base URL (https://api.malibu.tech, used by Claude Code via ANTHROPIC_BASE_URL).',
      'Write at least 450 prose words (strict minimum is 350 words outside code blocks). Use only internal links starting with /uncensored/, /models/, /plans/, /verify/, /console/, /docs, /vs/, /blog/, /host/, /affiliate/, /network/, /privacy/, or /terms/.',
    ].join('\n');
  } else if (contentType === 'guide') {
    modeInstructions = [
      `Target surface: Mintlify integration guide at docs/guides/<slug>.mdx (auto-registered in docs/docs.json). Today UTC: ${todayIso}.`,
      'Required frontmatter keys: title, description, icon (e.g. code or terminal).',
      'Include concrete working examples pointing to https://api.malibu.tech/v1 (OpenAI compatible) or https://api.malibu.tech (Anthropic Messages compatible) using documented model IDs from context.',
      'Do not write banned phrases "live P2P", "No tampering", or "Nobody else has a reason to build this".',
    ].join('\n');
  } else {
    modeInstructions = [
      `Target surface: Blog article at blog/posts/<slug>.md. Today UTC: ${todayIso}.`,
      'Required YAML frontmatter keys: title, headline, category, date (' + todayIso + '), author (The Malibu team), description, lede, heroImage (/images/brand/blog-hero-pre-beta.svg), heroAlt, ogImage (/images/brand/blog-hero-macbook-sunset-mesh.jpg), keywords ([...]), draft: false.',
      'Do not invent live network request counts or hardware counts; cite only documented facts and mechanics.',
    ].join('\n');
  }

  const userPrompt = [
    modeInstructions,
    topicHint ? `Operator topic hint: "${topicHint}". Use it if strong and non-duplicate (set topic_hint_used: true).` : 'Pick the highest-value non-duplicate topic for today.',
    `Existing slugs to avoid duplicating (${existingSlugs.length}): ${existingSlugs.join(', ') || '(none)'}`,
    openSlugs.length > 0 ? `Slugs currently open in draft PRs (do NOT pick these): ${openSlugs.join(', ')}` : '',
    modelsText ? `Verified rate-card catalog entries:\n${modelsText}` : '',
    extraContext ? `Backlog context:\n${extraContext}` : '',
    exemplar ? `Reference exemplar (follow structure and frontmatter syntax closely):\n${exemplar}` : '',
  ].filter(Boolean).join('\n\n');

  return { systemPrompt, userPrompt };
}

export function estimateCostUsd(rateRows, model, promptTokens, completionTokens) {
  const row = rateRows?.[model];
  if (!row) return undefined;
  const p = Number(row.prompt_rate_per_mtok || 0) / 1e6;
  const c = Number(row.completion_rate_per_mtok || 0) / 1e6;
  return (promptTokens * p + completionTokens * c) / 1e6;
}

function validateGeneratedContent({ root, contentType, slug, content, origDocsJson }) {
  const errors = [];
  if (contentType === 'uncensored') {
    const issues = lintSeoDocument({
      filePath: join(root, 'content', 'uncensored', `${slug}.md`),
      content,
    });
    for (const issue of issues) {
      errors.push(`[${issue.rule}] ${issue.message}`);
    }
  } else if (contentType === 'blog') {
    try {
      execFileSync(process.execPath, [join(root, 'scripts', 'blog-lint.mjs'), '--file', join(root, 'blog', 'posts', `${slug}.md`)], {
        cwd: root,
        encoding: 'utf8',
        stdio: 'pipe',
      });
    } catch (err) {
      errors.push(String(err.stderr || err.stdout || err.message).trim());
    }
  } else {
    try {
      const updated = JSON.parse(readFileSync(join(root, 'docs', 'docs.json'), 'utf8'));
      assertSingleGuideNavAddition(origDocsJson, updated, slug);
      execFileSync(process.execPath, [join(root, 'scripts', 'validate-docs-claims.mjs')], {
        cwd: root,
        encoding: 'utf8',
        stdio: 'pipe',
      });
    } catch (err) {
      errors.push(String(err.stderr || err.stdout || err.message).trim());
    }
  }
  return errors;
}

function cleanupCandidate({ targetPath, wroteTarget, docsJsonPath, origDocsRaw }) {
  if (wroteTarget && targetPath && existsSync(targetPath)) {
    try { unlinkSync(targetPath); } catch { /* ignore */ }
  }
  if (docsJsonPath && origDocsRaw !== null) {
    try { writeFileSync(docsJsonPath, origDocsRaw); } catch { /* ignore */ }
  }
}

export async function runDripGeneration({
  root = ROOT,
  apiKey,
  model,
  contentType = 'blog',
  topicHint = '',
  baseUrl = 'https://api.malibu.tech',
  maxTurns = 3,
  todayIso = new Date().toISOString().slice(0, 10),
  fetchImpl = fetch,
  runValidators = true,
  inFlightSlugs = [],
}) {
  if (!apiKey || !String(apiKey).trim()) {
    throw new Error('MALIBU_API_KEY is required for direct blog-drip generation.');
  }
  const safeModel = validateModelId(model);
  if (!VALID_CONTENT_TYPES.has(contentType)) {
    throw new Error(`Unsupported content_type: ${contentType}`);
  }
  const turnsLimit = Math.max(1, Math.min(5, Number(maxTurns) || 3));
  const dripDir = join(root, '.drip');
  mkdirSync(dripDir, { recursive: true });

  const openSlugs = parseInFlightSlugs(inFlightSlugs);
  const inFlightSet = new Set(openSlugs);
  const { systemPrompt, userPrompt } = buildContextAndPrompts({
    root,
    contentType,
    topicHint,
    todayIso,
    inFlightSlugs: openSlugs,
  });
  const { rateRows } = readSnapshotContext(root);
  const messages = [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userPrompt },
  ];

  const startMs = Date.now();
  let promptTokens = 0;
  let completionTokens = 0;
  let turnsUsed = 0;
  let lastError = 'Unknown generation failure';

  for (let turn = 1; turn <= turnsLimit; turn += 1) {
    turnsUsed = turn;
    let targetPath = null;
    let wroteTarget = false;
    let docsJsonPath = null;
    let origDocsRaw = null;

    try {
      const response = await fetchImpl(`${baseUrl.replace(/\/$/, '')}/v1/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: safeModel,
          messages,
          temperature: 0.4,
          max_tokens: 8192,
        }),
        signal: AbortSignal.timeout(120_000),
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        throw new Error(`Malibu API HTTP ${response.status}: ${errBody.slice(0, 400)}`);
      }

      const payload = await response.json();
      promptTokens += Number(payload?.usage?.prompt_tokens || 0);
      completionTokens += Number(payload?.usage?.completion_tokens || 0);

      const rawContent = payload?.choices?.[0]?.message?.content;
      if (typeof rawContent !== 'string' || !rawContent.trim()) {
        throw new Error('Malibu API returned an empty completion.');
      }

      messages.push({ role: 'assistant', content: rawContent });
      const parsed = extractJsonObject(rawContent);

      if (parsed.action === 'skip') {
        const result = {
          action: 'skip',
          reason: String(parsed.reason || 'Skipped by generator.'),
          content_type: contentType,
          topic_hint_used: Boolean(parsed.topic_hint_used),
        };
        const usage = {
          num_turns: turnsUsed,
          duration_ms: Date.now() - startMs,
          prompt_tokens: promptTokens,
          completion_tokens: completionTokens,
        };
        const cost = estimateCostUsd(rateRows, safeModel, promptTokens, completionTokens);
        if (cost !== undefined) usage.total_cost_usd = Number(cost.toFixed(6));
        writeFileSync(join(dripDir, 'result.json'), JSON.stringify(result, null, 2));
        writeFileSync(join(dripDir, 'usage.json'), JSON.stringify(usage, null, 2));
        return { result, usage };
      }

      if (parsed.action !== 'post') {
        throw new Error(`Invalid action "${parsed.action}" (expected "post" or "skip").`);
      }

      const slug = validateSlug(parsed.slug);
      const title = String(parsed.title || '').replace(/[\r\n]+/g, ' ').trim();
      if (!title) throw new Error('Missing non-empty "title" field.');
      if (typeof parsed.content !== 'string' || !parsed.content.trim()) {
        throw new Error('Missing non-empty "content" markdown body.');
      }

      const relTarget = contentType === 'blog'
        ? join('blog', 'posts', `${slug}.md`)
        : (contentType === 'uncensored'
          ? join('content', 'uncensored', `${slug}.md`)
          : join('docs', 'guides', `${slug}.mdx`));
      targetPath = join(root, relTarget);
      if (inFlightSet.has(slug)) {
        throw new Error(`Slug "${slug}" already has an open draft PR; pick a unique slug or action="skip".`);
      }
      if (existsSync(targetPath)) {
        throw new Error(`Target file already exists (${relTarget}); pick a unique slug or action="skip".`);
      }

      const sanitized = sanitizeTypography(parsed.content, contentType);
      mkdirSync(dirname(targetPath), { recursive: true });
      writeFileSync(targetPath, sanitized);
      wroteTarget = true;

      let origDocsObj = null;
      if (contentType === 'guide') {
        docsJsonPath = join(root, 'docs', 'docs.json');
        origDocsRaw = readFileSync(docsJsonPath, 'utf8');
        origDocsObj = JSON.parse(origDocsRaw);
        const nextDocsObj = registerGuideInDocsJson(origDocsObj, slug);
        writeFileSync(docsJsonPath, `${JSON.stringify(nextDocsObj, null, 2)}\n`);
      }

      const errors = runValidators
        ? validateGeneratedContent({ root, contentType, slug, content: sanitized, origDocsJson: origDocsObj })
        : [];
      if (errors.length > 0) {
        cleanupCandidate({ targetPath, wroteTarget, docsJsonPath, origDocsRaw });
        lastError = errors.join('\n');
        messages.push({
          role: 'user',
          content: `Your draft failed deterministic validation:\n${lastError}\n\nFix every violation and return the corrected single JSON object now.`,
        });
        continue;
      }

      const result = {
        action: 'post',
        slug,
        title,
        content_type: contentType,
        ...(parsed.thesis ? { thesis: String(parsed.thesis).trim() } : {}),
        topic_hint_used: Boolean(parsed.topic_hint_used),
      };
      const prBody = `${String(parsed.pr_summary || `Automated ${contentType} draft: **${title}**`).trim()}\n`;
      const usage = {
        num_turns: turnsUsed,
        duration_ms: Date.now() - startMs,
        prompt_tokens: promptTokens,
        completion_tokens: completionTokens,
      };
      const cost = estimateCostUsd(rateRows, safeModel, promptTokens, completionTokens);
      if (cost !== undefined) usage.total_cost_usd = Number(cost.toFixed(6));

      writeFileSync(join(dripDir, 'result.json'), JSON.stringify(result, null, 2));
      writeFileSync(join(dripDir, 'pr-body.md'), prBody);
      writeFileSync(join(dripDir, 'usage.json'), JSON.stringify(usage, null, 2));
      return { result, usage, targetPath };
    } catch (err) {
      cleanupCandidate({ targetPath, wroteTarget, docsJsonPath, origDocsRaw });
      lastError = err instanceof Error ? err.message : String(err);
      messages.push({
        role: 'user',
        content: `Your output failed schema or API checks: ${lastError}\n\nFix the issue and return the valid JSON object now.`,
      });
    }
  }

  const usage = {
    num_turns: turnsUsed,
    duration_ms: Date.now() - startMs,
    prompt_tokens: promptTokens,
    completion_tokens: completionTokens,
  };
  writeFileSync(join(dripDir, 'usage.json'), JSON.stringify(usage, null, 2));
  writeFileSync(join(dripDir, 'last-error.txt'), `${lastError}\n`);
  throw new Error(`blog-drip-generate failed after ${turnsUsed} turn(s): ${lastError}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runDripGeneration({
    root: ROOT,
    apiKey: process.env.MALIBU_API_KEY,
    model: process.env.MALIBU_MODEL,
    contentType: process.env.CONTENT_TYPE || 'blog',
    topicHint: process.env.TOPIC_HINT || '',
    baseUrl: process.env.MALIBU_BASE_URL || 'https://api.malibu.tech',
    maxTurns: Number(process.env.MAX_TURNS || 3),
    inFlightSlugs: process.env.IN_FLIGHT_SLUGS || '',
  }).then(({ result }) => {
    console.log(`blog-drip-generate: ${result.action}${result.slug ? ` (${result.slug})` : ''}`);
  }).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
