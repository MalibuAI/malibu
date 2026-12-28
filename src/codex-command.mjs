/**
 * The one Codex CLI command for Malibu. Codex can ignore OPENAI_BASE_URL and call
 * OpenAI, so the provider is set with -c and ~/.codex/config.toml stays untouched.
 */
const CODEX_MALIBU_ARGS = [
  '-c model_provider=malibu',
  '-c model_providers.malibu.name=Malibu',
  '-c model_providers.malibu.base_url=https://api.malibu.tech/v1',
  '-c model_providers.malibu.env_key=MALIBU_API_KEY',
  '-c model_providers.malibu.wire_api=responses',
];

/** On one line, for an alias. */
export const codexMalibuCommand = (model) => ['codex', ...CODEX_MALIBU_ARGS, `-m ${model}`].join(' ');

/** The same command split over several lines, for a snippet. */
export const codexMalibuSnippet = (model) => [`codex ${CODEX_MALIBU_ARGS[0]}`, ...CODEX_MALIBU_ARGS.slice(1), `-m "${model}"`].join(' \\\n  ');
