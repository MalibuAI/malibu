import { buildSdkSnippet, DEFAULT_MODEL } from '../agent.js';
import { loadKey } from '../api.js';
import { mountAgentSnippetsPanel, mountFallbackSortPanel, mountGatewayMigrationPanel, renderAgentSetupCardHtml } from '../keys-snippets.mjs';

export const title = 'Agent SDK';

export function mount(root, { navigate, esc, toast }) {
  const base = 'https://api.malibu.tech/v1';
  const snippet = buildSdkSnippet({
    model: DEFAULT_MODEL,
    apiKey: loadKey() || 'mp_YOUR_KEY',
  });

  root.innerHTML = `
    <p class="sub">Malibu exposes OpenAI-compatible (/v1/chat/completions, /v1/responses) and Anthropic (/v1/messages) APIs with tool calling (SPEC-018).</p>
    ${typeof renderAgentSetupCardHtml === 'function' ? renderAgentSetupCardHtml() : ''}
    <div data-quickstart-slot></div>
    <div data-fallback-sort-slot></div>
    <div data-migration-slot></div>
    <div class="panel">
      <h2>Agent-readable onboarding</h2>
      <p class="hint">Point your coding agent at <a href="https://get.malibu.tech/skill.md"><code>https://get.malibu.tech/skill.md</code></a>. It can install the provider CLI, check status, recover a broken setup, update or uninstall, and connect this SDK.</p>
    </div>
    <div class="panel">
      <h2>OpenAI Python SDK</h2>
      <p class="hint">Point the official SDK at Malibu. Tool calling uses standard <code>tools=</code> and <code>tool_calls</code> deltas.</p>
      <pre class="code-pre" data-snippet></pre>
      <div class="row">
        <button class="btn ghost" type="button" data-copy>Copy snippet</button>
      </div>
    </div>
    <div class="panel">
      <h2>Model discovery and sticky KV cache</h2>
      <ul class="ws-list">
        <li><strong>Base URL:</strong> <code>${base}</code></li>
        <li><strong>API Key:</strong> your <code>mp_*</code> key from <button type="button" class="linkish" data-workspace-link="keys">API keys</button></li>
        <li><strong>Model ID:</strong> e.g. <code>${DEFAULT_MODEL}</code> (pick from the pool using <code>GET /v1/models</code> with your API key)</li>
        <li><strong>Sticky KV cache header (optional):</strong> <code>X-MacProvider-Conversation: &lt;thread-id&gt;</code></li>
      </ul>
    </div>
    <div class="panel">
      <h2>Built-in console tools</h2>
      <p class="hint">Agent mode in the chat UI runs these client-side after you approve each batch:</p>
      <ul class="ws-list">
        <li><code>calculator</code>: safe arithmetic</li>
        <li><code>json_validate</code>: parse and validate JSON text</li>
        <li><code>web_fetch</code>: fetch public URLs (browser CORS limits apply)</li>
      </ul>
      <p class="hint">MCP server URL can be configured in <button type="button" class="linkish" data-workspace-link="settings">Settings</button>.</p>
    </div>
    <div class="nav-links">
      <button type="button" class="linkish" data-action="chat">Chat</button>
      <button type="button" class="linkish" data-workspace-link="settings">Settings</button>
      <a href="/docs">API docs</a>
    </div>`;

  root.querySelector('[data-snippet]').textContent = snippet;
  const disposeQuickstart = typeof mountAgentSnippetsPanel === 'function'
    ? mountAgentSnippetsPanel(root.querySelector('[data-quickstart-slot]'), {
        getApiKey: loadKey,
        esc,
        toast,
      })
    : () => {};

  const disposeFallbackSort = typeof mountFallbackSortPanel === 'function'
    ? mountFallbackSortPanel(root.querySelector('[data-fallback-sort-slot]'), {
        getApiKey: loadKey,
        esc,
        toast,
      })
    : () => {};

  const disposeMigration = typeof mountGatewayMigrationPanel === 'function'
    ? mountGatewayMigrationPanel(root.querySelector('[data-migration-slot]'), { esc, toast })
    : () => {};

  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(snippet);
      const btn = root.querySelector('[data-copy]');
      btn.textContent = 'Copied';
      setTimeout(() => { btn.textContent = 'Copy snippet'; }, 2000);
    } catch {
      toast?.('Could not copy snippet. Select it manually.', 'error');
    }
  };

  const onClick = (e) => {
    const link = e.target.closest('[data-workspace-link]');
    if (link) {
      e.preventDefault();
      navigate(link.dataset.workspaceLink);
      return;
    }
    if (e.target.closest('[data-action="chat"]')) {
      e.preventDefault();
      navigate('chat');
    }
  };

  root.querySelector('[data-copy]').addEventListener('click', onCopy);
  root.addEventListener('click', onClick);

  return () => {
    disposeQuickstart();
    disposeFallbackSort();
    disposeMigration();
    root.removeEventListener('click', onClick);
  };
}
