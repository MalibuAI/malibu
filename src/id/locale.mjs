/** Indonesian: everything src/i18n and the build need besides text.json. */
export default {
  code: 'id',
  dir: 'id',
  ogLocale: 'id_ID',
  name: 'Bahasa Indonesia',
  short: 'ID',
  menuLabel: 'Bahasa',
  mascot: '/images/brand/sea-lion-hero-id.webp', // batik shirt
  suggest: 'Lihat halaman ini dalam bahasa Indonesia',
  suggestHome: 'Lihat Malibu dalam bahasa Indonesia',
  suggestClose: 'Tutup',
  notice: 'Halaman ini adalah terjemahan bahasa Indonesia dan hanya untuk informasi. Jika ada perbedaan, yang berlaku adalah <a href="PAGE" hreflang="en" data-lang-switch>versi bahasa Inggris</a> dan <a href="/terms/">Ketentuan Layanan</a> berbahasa Inggris. Console dan dokumentasi masih dalam bahasa Inggris.',
  // Wording that carries a model name, so new models need no new entry.
  patterns: [
    [/^Copy model ID (.+)$/, 'Salin ID model $1'],
    [/^View (.+) details$/, 'Lihat detail $1'],
    [/^Code (.+) will be checked at monthly or annual checkout \(not the (\$\{\d+\}) trial\)\.$/, 'Kode $1 akan diperiksa saat checkout bulanan atau tahunan (tidak untuk uji coba $2).'],
    // Demo chat result line: any of first-token time, token count and speed.
    [/^(No visible reply returned \()?((?:First token \{\d+\}m?s|\{\d+\} (?:output )?tokens|\{\d+\} tok\/s)(?: \| (?:\{\d+\} (?:output )?tokens|\{\d+\} tok\/s))*)(?:\)\.)?$/, (_, empty, stats) => {
      const id = stats.replace(/First token (\{\d+\}m?s)/, 'Token pertama $1').replace(/(\{\d+\}) output tokens/, '$1 token output').replace(/(\{\d+\}) tokens/, '$1 token');
      return empty ? `Tidak ada balasan yang terlihat (${id}).` : id;
    }],
    // In Indonesian "M" is a billion (miliar), so an English M would mislead.
    [/^([^A-Za-z]*\{\d+\})M$/, '$1 jt'],
    [/^([^A-Za-z]*\{\d+\})B$/, '$1 miliar'],
    [/^([^A-Za-z]*\{\d+\})T$/, '$1 triliun'],
  ],
};
