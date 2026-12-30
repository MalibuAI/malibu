import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  DEFAULT_REPLY_TOKENS,
  DEMO_MAX_REPLY_TOKENS,
  MAX_REPLY_TOKENS,
  MIN_REPLY_TOKENS,
  REPLY_TOKEN_PRESETS,
  buildChatFinishNotice,
  buildReplyTokenOptions,
  resolveEffectiveReplyTokens,
  sanitizeStoredReasoningEffort,
  splitFinishNoticeSettingsLink,
} from '../console/chat-reply-helpers.mjs';

const agentSource = await readFile(new URL('../console/agent.js', import.meta.url), 'utf8');
const consoleSource = await readFile(new URL('../console/index.html', import.meta.url), 'utf8');
const cssSource = await readFile(new URL('../console/console.css', import.meta.url), 'utf8');
const settingsSource = await readFile(new URL('../console/views/settings.js', import.meta.url), 'utf8');
const workspaceSource = await readFile(new URL('../console/workspace.js', import.meta.url), 'utf8');

test('resolveEffectiveReplyTokens enforces demo vs signed-in limits', () => {
  assert.equal(MIN_REPLY_TOKENS, 64);
  assert.equal(DEMO_MAX_REPLY_TOKENS, 512);
  assert.equal(DEFAULT_REPLY_TOKENS, 4096);
  assert.equal(MAX_REPLY_TOKENS, 16384);

  assert.equal(resolveEffectiveReplyTokens({ requested: undefined, isDemo: true }), 512);
  assert.equal(resolveEffectiveReplyTokens({ requested: '', isDemo: true }), 512);
  assert.equal(resolveEffectiveReplyTokens({ requested: 0, isDemo: true }), 512);
  assert.equal(resolveEffectiveReplyTokens({ requested: 4096, isDemo: true }), 512);
  assert.equal(resolveEffectiveReplyTokens({ requested: 256, isDemo: true }), 256);
  assert.equal(resolveEffectiveReplyTokens({ requested: 16, isDemo: true }), 64);

  assert.equal(resolveEffectiveReplyTokens({ requested: undefined, isDemo: false }), 4096);
  assert.equal(resolveEffectiveReplyTokens({ requested: '', isDemo: false }), 4096);
  assert.equal(resolveEffectiveReplyTokens({ requested: -10, isDemo: false }), 4096);
  assert.equal(resolveEffectiveReplyTokens({ requested: 16, isDemo: false }), 64);
  assert.equal(resolveEffectiveReplyTokens({ requested: 8192, isDemo: false }), 8192);
  assert.equal(resolveEffectiveReplyTokens({ requested: 32768, isDemo: false }), 16384);
});

test('buildChatFinishNotice explains empty and truncated length finishes', () => {
  assert.equal(buildChatFinishNotice({ finishReason: 'stop', content: 'hi', maxTokens: 4096, isDemo: false }), '');
  assert.equal(buildChatFinishNotice({ finishReason: '', content: '', reasoning: 'thinking', maxTokens: 512, isDemo: true }), '');

  assert.equal(
    buildChatFinishNotice({ finishReason: 'length', content: '', reasoning: 'Step 1...', maxTokens: 512, isDemo: true }),
    'Stopped at the 512-token reply limit while reasoning before writing a final answer. Sign in for a higher limit, or set Reasoning effort to None.',
  );
  assert.equal(
    buildChatFinishNotice({ finishReason: 'length', content: '   ', reasoning: 'Step 1...', maxTokens: 4096, isDemo: false }),
    'Stopped at the 4096-token reply limit while reasoning before writing a final answer. Raise Max tokens in Settings or lower Reasoning effort.',
  );
  assert.equal(
    buildChatFinishNotice({ finishReason: 'length', content: '', reasoning: '', maxTokens: 4096, isDemo: false }),
    'Stopped at the 4096-token reply limit before writing a visible reply. Raise Max tokens in Settings or lower Reasoning effort.',
  );
  assert.equal(
    buildChatFinishNotice({ finishReason: 'length', content: '', reasoning: '', maxTokens: 512, isDemo: true }),
    'Stopped at the 512-token reply limit before writing a visible reply. Sign in for a higher limit, or set Reasoning effort to None.',
  );
  assert.equal(
    buildChatFinishNotice({ finishReason: 'length', content: 'Partial answer', reasoning: 'Step 1...', maxTokens: 4096, isDemo: false }),
    'Stopped at the 4096-token reply limit.',
  );
});

test('sanitizeStoredReasoningEffort returns normalized supported value or empty string', () => {
  const efforts = ['none', 'low', 'medium', 'high'];
  assert.equal(sanitizeStoredReasoningEffort('none', efforts), 'none');
  assert.equal(sanitizeStoredReasoningEffort('  HIGH ', efforts), 'high');
  assert.equal(sanitizeStoredReasoningEffort('ultra', efforts), '');
  assert.equal(sanitizeStoredReasoningEffort('', efforts), '');
  assert.equal(sanitizeStoredReasoningEffort('low', []), '');
  assert.equal(sanitizeStoredReasoningEffort('low', null), '');
});

test('console/agent.js forwards reasoning events and returns finishReason + reasoning', () => {
  assert.match(agentSource, /event\.type === 'reasoning'/);
  assert.match(agentSource, /onStreamReasoning/);
  assert.match(agentSource, /finishReason,/);
  assert.match(agentSource, /reasoning,/);
});

test('console/index.html wires reasoning display, finish notices, persistence, and safe API replay', () => {
  assert.match(consoleSource, /from '\.\/chat-reply-helpers\.mjs';/);
  assert.match(consoleSource, /malibu\.console\.reasoning_effort/);
  assert.match(consoleSource, /sanitizeStoredReasoningEffort\(preferred, efforts\)/);
  assert.match(consoleSource, /if \(event\.type === 'reasoning'\)/);
  assert.match(consoleSource, /onStreamReasoning:/);
  assert.match(consoleSource, /buildChatFinishNotice\(\{/);
  assert.match(consoleSource, /effectiveMaxTokens = event\.maxTokens \?\? effectiveMaxTokens/);
  assert.match(consoleSource, /msg-reasoning/);
  assert.match(consoleSource, /msg-truncation-notice/);
  assert.match(consoleSource, /return \{ role: m\?\.role, content: m\?\.content \?\? '' \};/);
  assert.match(consoleSource, /return \{ role: m\.role, content: parts \};/);
  assert.match(cssSource, /\.msg-reasoning\b/);
  assert.match(cssSource, /\.msg-truncation-notice\b/);
});

test('buildReplyTokenOptions returns presets, preserves custom values, and caps demo sessions', () => {
  assert.deepEqual(REPLY_TOKEN_PRESETS, [1024, 2048, 4096, 8192, 16384]);

  assert.deepEqual(buildReplyTokenOptions({ current: 8192, isDemo: true }), [
    { value: '512', label: '512 (demo)', custom: false },
  ]);

  const presetOpts = buildReplyTokenOptions({ current: 4096, isDemo: false });
  assert.deepEqual(presetOpts.map((o) => o.value), ['1024', '2048', '4096', '8192', '16384']);
  assert.equal(presetOpts.every((o) => o.custom === false), true);
  assert.equal(presetOpts[2].label, 'Max: 4096');

  const customOpts = buildReplyTokenOptions({ current: 3000, isDemo: false });
  assert.deepEqual(customOpts.map((o) => o.value), ['1024', '2048', '3000', '4096', '8192', '16384']);
  assert.deepEqual(customOpts[2], { value: '3000', label: 'Max: 3000 (custom)', custom: true });

  const clampedOpts = buildReplyTokenOptions({ current: 32, isDemo: false });
  assert.deepEqual(clampedOpts[0], { value: '64', label: 'Max: 64 (custom)', custom: true });
});

test('splitFinishNoticeSettingsLink makes Settings clickable only when signed in', () => {
  const signedInNotice = buildChatFinishNotice({
    finishReason: 'length',
    content: '',
    reasoning: 'thinking...',
    maxTokens: 4096,
    isDemo: false,
  });
  assert.deepEqual(splitFinishNoticeSettingsLink(signedInNotice, { signedIn: true }), [
    { type: 'text', text: 'Stopped at the 4096-token reply limit while reasoning before writing a final answer. Raise Max tokens in ' },
    { type: 'settings-link', text: 'Settings' },
    { type: 'text', text: ' or lower Reasoning effort.' },
  ]);
  assert.deepEqual(splitFinishNoticeSettingsLink(signedInNotice, { signedIn: false }), [
    { type: 'text', text: signedInNotice },
  ]);

  const demoNotice = buildChatFinishNotice({
    finishReason: 'length',
    content: '',
    reasoning: 'thinking...',
    maxTokens: 512,
    isDemo: true,
  });
  assert.deepEqual(splitFinishNoticeSettingsLink(demoNotice, { signedIn: true }), [
    { type: 'text', text: demoNotice },
  ]);
  assert.deepEqual(splitFinishNoticeSettingsLink('', { signedIn: true }), []);
});

test('console wires inline Max tokens picker, Settings sync, clickable notice link, and wrapping CSS', () => {
  assert.match(consoleSource, /data-max-tokens-wrap/);
  assert.match(consoleSource, /data-max-tokens\b/);
  assert.match(consoleSource, /function syncMaxTokensUi\(\)/);
  assert.match(consoleSource, /buildReplyTokenOptions\(\{ current, isDemo \}\)/);
  assert.match(consoleSource, /maxTokensEl\.disabled = isDemo/);
  assert.match(consoleSource, /Sign in to raise the reply token limit beyond 512/);
  assert.match(consoleSource, /saveSettings\(\{ maxTokens: next \}\)/);
  assert.match(consoleSource, /syncMaxTokensUi\(\);/);
  assert.match(consoleSource, /splitFinishNoticeSettingsLink\(notice, \{ signedIn: authMode\(\) === 'key' \}\)/);
  assert.match(consoleSource, /btn\.addEventListener\('click', \(\) => workspace\.open\('settings'\)\)/);
  assert.match(consoleSource, /\.app \{ display: grid; grid-template-columns: 280px minmax\(0, 1fr\);/);
  assert.match(consoleSource, /\.stream \{[^}]*overflow-x: hidden;/);
  assert.match(consoleSource, /\.stream-inner \{[^}]*width: 100%;[^}]*min-width: 0;/);
  assert.match(consoleSource, /\.msg \{[^}]*min-width: 0;[^}]*max-width: 100%;/);

  assert.match(workspaceSource, /onSettingsSaved,/);
  assert.match(settingsSource, /onSettingsSaved\?\.\(\);/);

  const noticeBlock = cssSource.match(/\.msg-truncation-notice\s*\{([^}]*)\}/)?.[1] || '';
  assert.match(noticeBlock, /max-width:\s*100%/);
  assert.match(noticeBlock, /min-width:\s*0/);
  assert.match(noticeBlock, /box-sizing:\s*border-box/);
  assert.match(noticeBlock, /white-space:\s*normal/);
  assert.match(noticeBlock, /overflow-wrap:\s*anywhere/);
  assert.match(noticeBlock, /word-break:\s*break-word/);
  assert.match(cssSource, /\.msg-truncation-link\s*\{/);
  assert.match(cssSource, /\.model-pick\.max-tokens-pick\.is-disabled/);
});
