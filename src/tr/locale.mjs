/** Turkish: everything src/i18n and the build need besides text.json. */
export default {
  code: 'tr',
  dir: 'tr',
  ogLocale: 'tr_TR',
  name: 'Türkçe',
  short: 'TR',
  menuLabel: 'Dil',
  mascot: '/images/brand/sea-lion-hero-tr.webp', // Anatolian embroidered vest
  suggest: 'Bu sayfayı Türkçe görüntüle',
  suggestHome: "Malibu'yu Türkçe görüntüle",
  suggestClose: 'Kapat',
  notice: 'Bu sayfa Türkçe çeviridir ve yalnızca bilgilendirme amaçlıdır. Farklılık olması durumunda <a href="PAGE" hreflang="en" data-lang-switch>İngilizce sürüm</a> ve İngilizce <a href="/terms/">Hizmet Şartları</a> geçerlidir. Console ve dokümantasyon şimdilik İngilizcedir.',
  // Wording that carries a model name, so new models need no new entry.
  patterns: [
    [/^Copy model ID (.+)$/, "$1 model ID'sini kopyala"],
    [/^View (.+) details$/, '$1 detaylarını görüntüle'],
    [/^Code (.+) will be checked at monthly or annual checkout \(not the (\$\{\d+\}) trial\)\.$/, '$1 kodu aylık veya yıllık ödemede kontrol edilir ($2 deneme için geçerli değildir).'],
    // Demo chat result line: any of first-token time, token count and speed.
    [/^(No visible reply returned \()?((?:First token \{\d+\}m?s|\{\d+\} (?:output )?tokens|\{\d+\} tok\/s)(?: \| (?:\{\d+\} (?:output )?tokens|\{\d+\} tok\/s))*)(?:\)\.)?$/, (_, empty, stats) => {
      const tr = stats.replace(/First token (\{\d+\}m?s)/, 'İlk token $1').replace(/(\{\d+\}) output tokens/, '$1 çıkış tokenı').replace(/(\{\d+\}) tokens/, '$1 token');
      return empty ? `Görünür bir yanıt döndürülmedi (${tr}).` : tr;
    }],
    [/^([^A-Za-z]*\{\d+\})B$/, '$1 mr'],
    [/^([^A-Za-z]*\{\d+\})T$/, '$1 tr'],
  ],
};
