/**
 * First-run activation config snippets and key-test result formatters for
 * Console Keys. All model IDs are canonical IDs from the Malibu model registry
 * (MalibuAI/malibu-core catalog/models). Snippets always use placeholders,
 * never raw device key material.
 */

export const CANONICAL_SNIPPET_MODELS = {
  claudeCode: 'anthropic/claude-sonnet-5.5',
  codex: 'openai/gpt-6.2-astra',
  openCodePrimary: 'deepseek/deepseek-v4.1-flash-uncensored',
  openCodeSecondary: 'z-ai/glm-5.3',
  cursor: 'deepseek/deepseek-v4.1-flash-uncensored',
  cline: 'deepseek/deepseek-v4.1-flash-uncensored',
  pi: 'deepseek/deepseek-v4.1-flash-uncensored',
  smokeTest: 'deepseek/deepseek-v4.1-flash-uncensored',
};

export const AGENT_SNIPPETS = [
  {
    id: 'claude-code',
    label: 'Claude Code',
    endpoint: '/v1/messages',
    note: 'Routes Anthropic Messages requests through Malibu.',
    code: [
      'export ANTHROPIC_BASE_URL="https://api.malibu.tech"',
      'export ANTHROPIC_AUTH_TOKEN="$MALIBU_API_KEY"',
      `export ANTHROPIC_MODEL="${CANONICAL_SNIPPET_MODELS.claudeCode}"`,
      'claude',
    ].join('\n'),
  },
  {
    id: 'codex-cli',
    label: 'Codex CLI',
    endpoint: '/v1/responses',
    note: 'Routes OpenAI Responses requests through Malibu.',
    code: [
      'export OPENAI_BASE_URL="https://api.malibu.tech/v1"',
      'export OPENAI_API_KEY="$MALIBU_API_KEY"',
      `codex -m "${CANONICAL_SNIPPET_MODELS.codex}"`,
    ].join('\n'),
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    endpoint: 'opencode.json',
    note: 'Save as opencode.json in your project or ~/.config/opencode/opencode.json.',
    code: JSON.stringify(
      {
        $schema: 'https://opencode.ai/config.json',
        provider: {
          malibu: {
            npm: '@ai-sdk/openai-compatible',
            name: 'Malibu',
            options: {
              baseURL: 'https://api.malibu.tech/v1',
              apiKey: '{env:MALIBU_API_KEY}',
            },
            models: {
              [CANONICAL_SNIPPET_MODELS.openCodePrimary]: {
                name: 'DeepSeek V4.1 Flash Uncensored',
              },
              [CANONICAL_SNIPPET_MODELS.openCodeSecondary]: {
                name: 'GLM 5.3',
              },
            },
          },
        },
        model: `malibu/${CANONICAL_SNIPPET_MODELS.openCodePrimary}`,
      },
      null,
      2,
    ),
  },
  {
    id: 'cursor',
    label: 'Cursor',
    endpoint: 'Settings > Models',
    note: 'Enable Override OpenAI Base URL and add a canonical Malibu model ID.',
    code: [
      'OpenAI Base URL: https://api.malibu.tech/v1',
      'OpenAI API Key:  $MALIBU_API_KEY',
      `Model ID:        ${CANONICAL_SNIPPET_MODELS.cursor}`,
    ].join('\n'),
  },
  {
    id: 'cline',
    label: 'Cline',
    endpoint: 'OpenAI Compatible',
    note: 'Select OpenAI Compatible in Cline provider settings.',
    code: [
      'API Provider: OpenAI Compatible',
      'Base URL:     https://api.malibu.tech/v1',
      'API Key:      $MALIBU_API_KEY',
      `Model ID:     ${CANONICAL_SNIPPET_MODELS.cline}`,
    ].join('\n'),
  },
  {
    id: 'pi',
    label: 'Pi',
    endpoint: '~/.pi/agent/models.json',
    note: 'Add Malibu as a custom OpenAI-compatible provider for Pi.',
    code: JSON.stringify(
      {
        providers: {
          malibu: {
            baseUrl: 'https://api.malibu.tech/v1',
            api: 'openai-completions',
            apiKey: 'MALIBU_API_KEY',
            models: [
              {
                id: CANONICAL_SNIPPET_MODELS.pi,
                name: 'DeepSeek V4.1 Flash Uncensored',
              },
            ],
          },
        },
      },
      null,
      2,
    ),
  },
];

export function formatKeyTestOutcome(result) {
  if (!result || typeof result !== 'object') {
    return { kind: 'error', summary: 'Key test failed.', showPlansLink: false };
  }
  const latency = Number.isFinite(result.latencyMs) ? `${result.latencyMs}ms` : '';
  if (result.ok) {
    const model = result.model || CANONICAL_SNIPPET_MODELS.smokeTest;
    return {
      kind: 'ok',
      summary: `HTTP ${result.status || 200} OK · ${model}${latency ? ` · ${latency}` : ''}`,
      showPlansLink: false,
    };
  }
  if (result.status === 402) {
    return {
      kind: 'payment',
      summary: result.message || 'HTTP 402: Balance or Malibu Plan limit reached.',
      showPlansLink: true,
    };
  }
  return {
    kind: 'error',
    summary: result.message || `HTTP ${result.status || 0}: Key test failed.`,
    showPlansLink: false,
  };
}
