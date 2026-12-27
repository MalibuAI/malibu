/** Spanish, worded for Latin America and Spain: everything src/i18n and the build need besides text.json. */
export default {
  code: 'es',
  dir: 'es',
  ogLocale: 'es_LA',
  name: 'Español',
  short: 'ES',
  menuLabel: 'Idioma',
  mascot: '/images/brand/sea-lion-hero-es.webp', // football scarf
  suggest: 'Ver esta página en español',
  suggestHome: 'Ver Malibu en español',
  suggestClose: 'Cerrar',
  notice: 'Esta página es una traducción al español y es solo informativa. Si difiere de la versión en inglés, prevalecen la <a href="PAGE" hreflang="en" data-lang-switch>versión en inglés</a> y los <a href="/terms/">Términos del servicio</a> en inglés. Console y la documentación aún están en inglés.',
  // Wording that carries a model name, so new models need no new entry.
  patterns: [
    [/^Copy model ID (.+)$/, 'Copiar el ID del modelo $1'],
    [/^View (.+) details$/, 'Ver detalles de $1'],
    [/^Code (.+) will be checked at monthly or annual checkout \(not the (\$\{\d+\}) trial\)\.$/, 'El código $1 se comprobará en el pago mensual o anual (no en la prueba de $2).'],
    // Demo chat result line: any of first-token time, token count and speed.
    [/^(No visible reply returned \()?((?:First token \{\d+\}m?s|\{\d+\} (?:output )?tokens|\{\d+\} tok\/s)(?: \| (?:\{\d+\} (?:output )?tokens|\{\d+\} tok\/s))*)(?:\)\.)?$/, (_, empty, stats) => {
      const es = stats.replace(/First token (\{\d+\}m?s)/, 'Primer token $1').replace(/(\{\d+\}) output tokens/, '$1 tokens de salida');
      return empty ? `No se devolvió ninguna respuesta visible (${es}).` : es;
    }],
    // A Spanish "billón" is a million millions, so an English B or T would mislead.
    [/^([^A-Za-z]*\{\d+\})B$/, '$1 mil M'],
    [/^([^A-Za-z]*\{\d+\})T$/, '$1 billones'],
  ],
};
