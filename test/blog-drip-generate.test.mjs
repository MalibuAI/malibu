import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import {
  collectInFlightSlugsFromPRs,
  estimateCostUsd,
  extractJsonObject,
  parseInFlightSlugs,
  readSnapshotContext,
  registerGuideInDocsJson,
  runDripGeneration,
  sanitizeTypography,
  validateSlug,
} from '../scripts/blog-drip-generate.mjs';
import { lintSeoDocument } from '../scripts/seo-lint.mjs';
import { assertSingleGuideNavAddition } from '../scripts/validate-docs-guide-diff.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// The linter rejects a verifiedAt older than 45 days.
const TODAY = new Date().toISOString().slice(0, 10);

function makeValidUncensoredMarkdown(today = TODAY) {
  const words = Array.from({ length: 400 }, (_, i) => `token${i}`).join(' ');
  return `---
title: Uncensored Coding Agents Setup Guide
description: Connect coding agents to uncensored open-weight models on api.malibu.tech with pay-as-you-go Base USDC billing.
directAnswer: Point your OpenAI-compatible client to https://api.malibu.tech/v1 with your Malibu API key and select deepseek-v4.1-flash-uncensored or glm-5.3-flash-uncensored for coding workflows.
updated: ${today}
verifiedAt: ${today}
breadcrumb: Uncensored Coding
ctaLabel: Create free API key
ctaHref: /console/keys/
faq: [{"q":"Which endpoint URL do coding agents use?","a":"Set base URL to https://api.malibu.tech/v1 for OpenAI-compatible tools or https://api.malibu.tech for Anthropic SDK clients."},{"q":"Which uncensored weights fit coding tasks?","a":"DeepSeek V4.1 Flash Uncensored and GLM 5.3 Flash Uncensored cover tool calls and long context windows listed at /models/."}]
related: [{"href":"/uncensored/","title":"Uncensored Hub","description":"Compare open weights."},{"href":"/models/","title":"Models & Pricing","description":"Live rates."}]
---

# Uncensored Coding Agents Setup Guide

${words}

<!--live:uncensored-table-->
`;
}

function makeTempRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'malibu-drip-gen-'));
  mkdirSync(join(dir, 'blog', 'posts'), { recursive: true });
  mkdirSync(join(dir, 'content', 'uncensored'), { recursive: true });
  mkdirSync(join(dir, 'docs', 'guides'), { recursive: true });
  mkdirSync(join(dir, 'src', 'data'), { recursive: true });
  writeFileSync(join(dir, 'src', 'data', 'live-snapshot.json'), JSON.stringify({
    rateCard: {
      rows: {
        'deepseek-v4.1-flash': { prompt_rate_per_mtok: 42000, completion_rate_per_mtok: 175000 },
      },
    },
  }));
  writeFileSync(join(dir, 'docs', 'docs.json'), JSON.stringify({
    navigation: {
      groups: [
        { group: 'Router & API', pages: ['guides/openai-sdk'] },
      ],
    },
  }, null, 2));
  return dir;
}

test('pure helpers sanitize typography, parse fenced JSON, and validate slugs cleanly', () => {
  assert.equal(sanitizeTypography('“Hello”—world', 'uncensored'), '"Hello" - world\n');
  assert.deepEqual(extractJsonObject('<think>plan</think>\n```json\n{"action":"skip","reason":"none"}\n```'), {
    action: 'skip',
    reason: 'none',
  });
  assert.equal(validateSlug('coding-agents-uncensored'), 'coding-agents-uncensored');
  assert.throws(() => validateSlug('../bad'));
  assert.throws(() => validateSlug('x'));
});

test('extractJsonObject preserves outer JSON when content contains markdown code fences and ${VAR}', () => {
  const payload = {
    action: 'post',
    slug: 'coding-agents-fenced-regression',
    title: 'Uncensored Coding Setup',
    content: [
      '---',
      'title: Uncensored Coding Setup',
      '---',
      '',
      '```bash',
      'export OPENAI_API_KEY="${MALIBU_API_KEY}"',
      'export OPENAI_BASE_URL="https://api.malibu.tech/v1"',
      '```',
      '',
      '```json',
      '{"provider": "malibu"}',
      '```',
    ].join('\n'),
  };
  const serialized = JSON.stringify(payload);

  assert.deepEqual(extractJsonObject(serialized), payload);
  assert.deepEqual(extractJsonObject(`\`\`\`json\n${serialized}\n\`\`\``), payload);
  assert.deepEqual(extractJsonObject(`Here is your payload:\n\`\`\`json\n${serialized}\n\`\`\`\nDone.`), payload);
});

test('runDripGeneration writes uncensored draft and metadata on first pass and handles retry repair loop', async () => {
  const repo = makeTempRepo();
  try {
    let calls = 0;
    const mockFetch = async () => {
      calls += 1;
      const content = calls === 1
        ? '---\ntitle: Too Short\n---\nNot enough words.\n'
        : makeValidUncensoredMarkdown(TODAY);
      return {
        ok: true,
        async json() {
          return {
            usage: { prompt_tokens: 1000, completion_tokens: 800 },
            choices: [{
              message: {
                content: JSON.stringify({
                  action: 'post',
                  slug: 'coding-agents-uncensored-test',
                  title: 'Uncensored Coding Agents Setup Guide',
                  content,
                  pr_summary: 'Adds coding agents guide.',
                  topic_hint_used: true,
                }),
              },
            }],
          };
        },
      };
    };

    const { result, usage, targetPath } = await runDripGeneration({
      root: repo,
      apiKey: 'mp_test_key',
      model: 'deepseek-v4.1-flash',
      contentType: 'uncensored',
      topicHint: 'Uncensored coding models',
      todayIso: TODAY,
      fetchImpl: mockFetch,
    });

    assert.equal(calls, 2);
    assert.equal(result.action, 'post');
    assert.equal(result.slug, 'coding-agents-uncensored-test');
    assert.equal(usage.num_turns, 2);
    assert.ok(existsSync(targetPath));
    assert.deepEqual(lintSeoDocument({ filePath: targetPath, content: readFileSync(targetPath, 'utf8') }), []);
    const diskResult = JSON.parse(readFileSync(join(repo, '.drip', 'result.json'), 'utf8'));
    assert.equal(diskResult.topic_hint_used, true);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('runDripGeneration never deletes an existing file on slug collision', async () => {
  const repo = makeTempRepo();
  const existingPath = join(repo, 'content', 'uncensored', 'existing-guide.md');
  writeFileSync(existingPath, 'existing content\n');
  try {
    let calls = 0;
    const { result } = await runDripGeneration({
      root: repo,
      apiKey: 'mp_test_key',
      model: 'deepseek-v4.1-flash',
      contentType: 'uncensored',
      todayIso: TODAY,
      fetchImpl: async () => {
        calls += 1;
        return {
          ok: true,
          async json() {
            return {
              usage: { prompt_tokens: 100, completion_tokens: 50 },
              choices: [{
                message: {
                  content: JSON.stringify({
                    action: 'post',
                    slug: calls === 1 ? 'existing-guide' : 'fresh-guide',
                    title: 'Uncensored Fresh Guide Title',
                    content: makeValidUncensoredMarkdown(TODAY),
                  }),
                },
              }],
            };
          },
        };
      },
    });
    assert.equal(result.slug, 'fresh-guide');
    assert.equal(readFileSync(existingPath, 'utf8'), 'existing content\n');
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('runDripGeneration supports skip outcome and guide docs.json registration', async () => {
  const repo = makeTempRepo();
  try {
    const skipRes = await runDripGeneration({
      root: repo,
      apiKey: 'mp_test_key',
      model: 'deepseek-v4.1-flash',
      contentType: 'blog',
      todayIso: TODAY,
      fetchImpl: async () => ({
        ok: true,
        async json() {
          return {
            usage: { prompt_tokens: 100, completion_tokens: 20 },
            choices: [{ message: { content: '{"action":"skip","reason":"Topic already covered."}' } }],
          };
        },
      }),
    });
    assert.equal(skipRes.result.action, 'skip');

    const origDocs = JSON.parse(readFileSync(join(repo, 'docs', 'docs.json'), 'utf8'));
    const nextDocs = registerGuideInDocsJson(origDocs, 'cline-uncensored');
    assertSingleGuideNavAddition(origDocs, nextDocs, 'cline-uncensored');

    const guideRes = await runDripGeneration({
      root: repo,
      apiKey: 'mp_test_key',
      model: 'deepseek-v4.1-flash',
      contentType: 'guide',
      todayIso: TODAY,
      runValidators: false,
      fetchImpl: async () => ({
        ok: true,
        async json() {
          return {
            usage: { prompt_tokens: 500, completion_tokens: 300 },
            choices: [{
              message: {
                content: JSON.stringify({
                  action: 'post',
                  slug: 'cline-uncensored',
                  title: 'Using Cline with Malibu',
                  content: '---\ntitle: Using Cline with Malibu\ndescription: Connect Cline to api.malibu.tech/v1.\nicon: terminal\n---\n\n# Using Cline with Malibu\n',
                }),
              },
            }],
          };
        },
      }),
    });
    assert.equal(guideRes.result.action, 'post');
    assertSingleGuideNavAddition(origDocs, JSON.parse(readFileSync(join(repo, 'docs', 'docs.json'), 'utf8')), 'cline-uncensored');

    const usageOut = execFileSync(process.execPath, [join(ROOT, 'scripts', 'blog-drip-usage.mjs'), join(repo, '.drip', 'usage.json')], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    assert.match(usageOut, /^cost=\$\d+\.\d{2}$/m);
    assert.match(usageOut, /^turns=1$/m);
    assert.match(usageOut, /^duration=(?:n\/a|\d+s)$/m);

    const sampleBlog = join(repo, 'blog', 'posts', 'clean-sample.md');
    writeFileSync(sampleBlog, '---\ntitle: Clean Blog\n---\n\nStraight quotes and clean copy.\n');
    const blogLintOut = execFileSync(process.execPath, [join(ROOT, 'scripts', 'blog-lint.mjs'), '--file', sampleBlog], {
      cwd: repo,
      encoding: 'utf8',
    });
    assert.match(blogLintOut, /clean/i);

    const snapCtx = readSnapshotContext(repo);
    assert.equal(snapCtx.modelsText, 'deepseek-v4.1-flash: $0.042/$0.175 per 1M tokens');
    assert.ok(Math.abs(estimateCostUsd(snapCtx.rateRows, 'deepseek-v4.1-flash', 1_000_000, 1_000_000) - 0.217) < 1e-9);

    const missingUsageOut = execFileSync(process.execPath, [join(ROOT, 'scripts', 'blog-drip-usage.mjs'), join(repo, '.drip', 'missing.json')], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    assert.match(missingUsageOut, /^cost=n\/a$/m);
    assert.match(missingUsageOut, /^turns=n\/a$/m);

    await assert.rejects(
      () => runDripGeneration({
        root: repo,
        apiKey: 'mp_test_key',
        model: 'deepseek-v4.1-flash',
        contentType: 'uncensored',
        maxTurns: 2,
        fetchImpl: async () => ({
          ok: false,
          status: 502,
          async text() { return 'bad gateway'; },
        }),
      }),
      /Malibu API HTTP 502/,
    );
    assert.match(readFileSync(join(repo, '.drip', 'last-error.txt'), 'utf8'), /HTTP 502/);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test('parseInFlightSlugs and collectInFlightSlugsFromPRs filter and normalize slugs safely', () => {
  assert.deepEqual(
    parseInFlightSlugs(' zebra-post, alpha-post\nalpha-post ../evil x bad/slug valid-123 '),
    ['alpha-post', 'valid-123', 'zebra-post'],
  );
  assert.deepEqual(parseInFlightSlugs(['beta-post', 'alpha-post', 'beta-post']), ['alpha-post', 'beta-post']);
  assert.deepEqual(parseInFlightSlugs(''), []);
  assert.deepEqual(parseInFlightSlugs(null), []);

  const prs = [
    {
      headRefName: 'blog-drip/can-a-mac-run-llms-123456',
      files: [{ path: 'blog/index.html' }, { path: 'blog/posts/second-blog-slug.md' }],
    },
    {
      headRefName: 'uncensored-drip/uncensored-slug-999',
      files: [{ path: 'content/uncensored/extra-uncensored.md' }],
    },
    {
      headRefName: 'guide-drip/cline-setup-777',
      files: [{ path: 'docs/guides/cursor-setup.mdx' }],
    },
    {
      headRefName: 'feat/unrelated-change',
      files: [{ path: 'src/app.js' }, { path: 'blog/posts/../escape.md' }],
    },
  ];

  assert.deepEqual(collectInFlightSlugsFromPRs(prs, 'blog'), ['can-a-mac-run-llms', 'second-blog-slug']);
  assert.deepEqual(collectInFlightSlugsFromPRs(prs, 'uncensored'), ['extra-uncensored', 'uncensored-slug']);
  assert.deepEqual(collectInFlightSlugsFromPRs(prs, 'guide'), ['cline-setup', 'cursor-setup']);
  assert.deepEqual(collectInFlightSlugsFromPRs(prs, 'unknown'), []);
  assert.deepEqual(collectInFlightSlugsFromPRs(null, 'blog'), []);
});

test('runDripGeneration advertises and rejects in-flight open draft PR slugs', async () => {
  const repo = makeTempRepo();
  try {
    let calls = 0;
    let capturedPrompt = '';
    const { result, targetPath } = await runDripGeneration({
      root: repo,
      apiKey: 'mp_test_key',
      model: 'deepseek-v4.1-flash',
      contentType: 'uncensored',
      todayIso: TODAY,
      inFlightSlugs: ['already-open-draft'],
      fetchImpl: async (_url, opts) => {
        calls += 1;
        const body = JSON.parse(opts.body);
        if (calls === 1) {
          capturedPrompt = body.messages.find((m) => m.role === 'user')?.content || '';
        }
        return {
          ok: true,
          async json() {
            return {
              usage: { prompt_tokens: 100, completion_tokens: 50 },
              choices: [{
                message: {
                  content: JSON.stringify({
                    action: 'post',
                    slug: calls === 1 ? 'already-open-draft' : 'fresh-non-duplicate',
                    title: 'Uncensored Fresh Guide Title',
                    content: makeValidUncensoredMarkdown(TODAY),
                  }),
                },
              }],
            };
          },
        };
      },
    });

    assert.match(capturedPrompt, /already-open-draft/);
    assert.match(capturedPrompt, /Slugs currently open in draft PRs/);
    assert.equal(calls, 2);
    assert.equal(result.slug, 'fresh-non-duplicate');
    assert.ok(!existsSync(join(repo, 'content', 'uncensored', 'already-open-draft.md')));
    assert.ok(existsSync(targetPath));
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
