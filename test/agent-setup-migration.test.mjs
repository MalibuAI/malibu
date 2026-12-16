import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

import {
  AGENT_SETUP_HREF,
  GATEWAY_MIGRATIONS,
  migrationNewLines,
  mountGatewayMigrationPanel,
  renderAgentSetupCardHtml,
} from '../console/keys-snippets.mjs';

const root = new URL('..', import.meta.url);
const read = (path) => readFile(new URL(path, root), 'utf8');

test('migration tabs cover the five gateways with a base_url and key swap', () => {
  assert.deepEqual(
    GATEWAY_MIGRATIONS.map((m) => m.label),
    ['LiteLLM', 'Vercel AI SDK', 'Portkey', 'Cloudflare AI Gateway', 'Helicone'],
  );
  for (const m of GATEWAY_MIGRATIONS) {
    const plus = m.code.split('\n').filter((l) => l.startsWith('+')).join('\n');
    const minus = m.code.split('\n').filter((l) => l.startsWith('-')).join('\n');
    assert.ok(minus.length > 0, `${m.id} shows the line being removed`);
    assert.match(plus, /https:\/\/api\.malibu\.tech\/v1/, `${m.id} adds the Malibu base URL`);
    assert.match(plus, /MALIBU_API_KEY/, `${m.id} reads the key from MALIBU_API_KEY`);
    assert.doesNotMatch(m.code, /mp_[A-Za-z0-9_-]{8,}/, `${m.id} carries no key material`);
    assert.doesNotMatch(minus, /api\.malibu\.tech/, `${m.id} removes only the old gateway`);
  }
});

function fakeContainer() {
  const listeners = {};
  const code = { textContent: '' };
  return {
    innerHTML: '',
    code,
    querySelector(sel) { return sel === '[data-migration-code]' ? code : null; },
    addEventListener(type, fn) { listeners[type] = fn; },
    removeEventListener(type) { delete listeners[type]; },
    click(target) { return listeners.click?.({ target, preventDefault() {} }); },
    listeners,
  };
}

function tabTarget(attr, value) {
  return { closest: (sel) => (sel === `[${attr}]` ? { dataset: { [attr === 'data-migration-tab' ? 'migrationTab' : 'copyMigration']: value } } : null) };
}

test('migration panel switches tabs, escapes labels, and copies the new config lines', async () => {
  const el = fakeContainer();
  const copied = [];
  globalThis.navigator ??= {};
  const prevClipboard = globalThis.navigator.clipboard;
  Object.defineProperty(globalThis.navigator, 'clipboard', { value: { writeText: async (t) => copied.push(t) }, configurable: true });
  const toasts = [];
  const dispose = mountGatewayMigrationPanel(el, { toast: (m) => toasts.push(m) });

  assert.match(el.innerHTML, /Switch from another gateway/);
  assert.equal(el.code.textContent, GATEWAY_MIGRATIONS[0].code);
  assert.doesNotMatch(el.innerHTML, /<script/i);

  el.click(tabTarget('data-migration-tab', 'helicone'));
  assert.equal(el.code.textContent, GATEWAY_MIGRATIONS.find((m) => m.id === 'helicone').code);
  assert.match(el.innerHTML, /aria-selected="true"[^>]*>\s*Helicone/);

  await el.click(tabTarget('data-copy-migration', 'portkey'));
  assert.deepEqual(copied, [migrationNewLines(GATEWAY_MIGRATIONS.find((m) => m.id === 'portkey').code)]);
  assert.deepEqual(toasts, ['Portkey config copied.']);

  dispose();
  assert.equal(el.listeners.click, undefined);
  Object.defineProperty(globalThis.navigator, 'clipboard', { value: prevClipboard, configurable: true });
});

test('SETUP.md gives one prompt that signs up through the instant endpoint without printing the key', async () => {
  const md = await read('public/SETUP.md');
  assert.match(md, /POST https:\/\/api\.malibu\.tech\/v1\/signup\/instant/);
  for (const agent of ['claude-code', 'cursor', 'codex', 'pi', 'opencode', 'hermes', 'other']) {
    assert.ok(md.includes(agent), `lists agent ${agent}`);
  }
  for (const name of ['Claude Code', 'Cursor', 'Codex', 'Pi', 'OpenCode', 'Hermes']) {
    assert.ok(md.includes(name), `names ${name}`);
  }
  assert.equal((md.match(/```text/g) || []).length, 1, 'exactly one copy-paste prompt');
  assert.match(md, /hermes plugins install malibu/);
  assert.match(md, /email_sign_in_required/);
  assert.match(md, /curl -sS -o reply\.json/, 'signup reply goes to a file, not the transcript');
  assert.match(md, /umask 077/);
  assert.match(md, /1,000,000 free tokens per day/);
  assert.doesNotMatch(md, /mp_[A-Za-z0-9_-]{8,}/);
  assert.doesNotMatch(md, /streamvc|macprovider/i);
});

test('agent setup card links SETUP.md on the landing page, console, and llms.txt', async () => {
  assert.equal(AGENT_SETUP_HREF, '/SETUP.md');
  assert.match(renderAgentSetupCardHtml(), /15-second Agent Setup \(No Browser\)/);
  assert.match(renderAgentSetupCardHtml(), /href="\/SETUP\.md"/);
  assert.match(await read('index.html'), /data-copy-setup-prompt[\s\S]*https:\/\/malibu\.tech\/SETUP\.md/);
  assert.match(await read('public/llms.txt'), /https:\/\/malibu\.tech\/SETUP\.md/);
  assert.match(await read('console/views/keys.js'), /renderAgentSetupCardHtml\(\)/);
  assert.match(await read('console/views/agent-docs.js'), /renderAgentSetupCardHtml\(\)/);
});

test('copy button text drops removed lines and diff markers', () => {
  for (const m of GATEWAY_MIGRATIONS) {
    const out = migrationNewLines(m.code);
    assert.doesNotMatch(out, /^[-+]/m, `${m.id} copy has no diff markers`);
    assert.match(out, /https:\/\/api\.malibu\.tech\/v1/);
  }
  assert.equal(migrationNewLines('- old\n+ new\n  keep'), 'new\nkeep');
});

test('SETUP.md keeps the key out of the transcript and the shell', async () => {
  const setup = await read('public/SETUP.md');
  // The email is only ever passed as a printf argument, never spliced into JSON.
  assert.match(setup, /printf '\{"email":"%s","agent":"%s"\}' 'MY_EMAIL' 'MY_AGENT' > body\.json/);
  assert.doesNotMatch(setup, /-d '\{"email"/);
  // umask is scoped to a subshell, and an existing key is never overwritten.
  assert.match(setup, /\( umask 077/);
  assert.match(setup, /if \[ -e api_key \] \|\| \[ -e reply\.json \]; then echo "api_key already exists"; exit 3; fi/);
  // The reply is printed only with the key redacted, and then deleted.
  assert.match(setup, /"\(api_key\|key_prefix\)".*"\(hidden\)"/);
  assert.match(setup, /rm -f body\.json reply\.json/);
  // Every keyed request reads the file inline instead of relying on a shell variable.
  for (const line of setup.split('\n').filter((l) => /Authorization: Bearer/.test(l))) {
    assert.match(line, /\$\(cat ~\/\.config\/malibu\/api_key\)/, line);
  }
  // Claude Code and Codex get scoped aliases, not global provider overrides.
  assert.match(setup, /alias claude-malibu='env -u ANTHROPIC_API_KEY /);
  assert.match(setup, /key not saved; the reply is kept/);
  assert.match(setup, /never read any file in ~\/\.config\/malibu\//);
  assert.match(setup, /alias codex-malibu=/);
  assert.doesNotMatch(setup, /^\s*export (ANTHROPIC|OPENAI)_/m);
  assert.match(setup, /only credential/);
  assert.match(setup, /Paste an API key/);
});
