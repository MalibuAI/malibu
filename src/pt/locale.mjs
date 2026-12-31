/** Brazilian Portuguese: everything src/i18n and the build need besides text.json. */
export default {
  code: 'pt-BR',
  dir: 'pt',
  ogLocale: 'pt_BR',
  name: 'Português',
  short: 'PT',
  menuLabel: 'Idioma',
  mascot: '/images/brand/sea-lion-hero-pt.webp', // Brazil football jersey
  suggest: 'Ver esta página em português',
  suggestHome: 'Ver Malibu em português',
  suggestClose: 'Fechar',
  notice: 'Esta página é uma tradução para o português e tem caráter apenas informativo. Em caso de divergência, prevalecem a <a href="PAGE" hreflang="en" data-lang-switch>versão em inglês</a> e os <a href="/terms/">Termos de Serviço</a> em inglês. O Console e a documentação ainda estão em inglês.',
  // Wording that carries a model name, so new models need no new entry.
  patterns: [
    [/^Copy model ID (.+)$/, 'Copiar ID do modelo $1'],
    [/^View (.+) details$/, 'Ver detalhes de $1'],
    [/^Code (.+) will be checked at monthly or annual checkout \(not the (\$\{\d+\}) trial\)\.$/, 'O código $1 será verificado no pagamento mensal ou anual (não no teste de $2).'],
    // Demo chat result line: any of first-token time, token count and speed.
    [/^(No visible reply returned \()?((?:First token \{\d+\}m?s|\{\d+\} (?:output )?tokens|\{\d+\} tok\/s)(?: \| (?:\{\d+\} (?:output )?tokens|\{\d+\} tok\/s))*)(?:\)\.)?$/, (_, empty, stats) => {
      const pt = stats.replace(/First token (\{\d+\}m?s)/, 'Primeiro token $1').replace(/(\{\d+\}) output tokens/, '$1 tokens de saída');
      return empty ? `Nenhuma resposta visível foi retornada (${pt}).` : pt;
    }],
    [/^([^A-Za-z]*\{\d+\})B$/, '$1 bi'],
    [/^([^A-Za-z]*\{\d+\})T$/, '$1 tri'],
  ],
};
