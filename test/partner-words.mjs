/**
 * Public text without the names of our own partner program, for the tests that
 * keep supplier and reseller terms out of it.
 */
export function withoutPartnerProgram(text) {
  return text
    .replaceAll(/(?:https:\/\/malibu\.tech)?\/partners\/(?:terms\/)?/g, '')
    .replaceAll('>Partners</a>', '></a>')
    .replaceAll('"Partners":', '"":')
    .replaceAll('Partner Terms', '')
    .replaceAll('Partner Directory', '')
    .replaceAll('flop-partner-heading', '')
    .replaceAll('Bottom Partner Callout', '')
    .replaceAll(/\bpartner (?:program|applications?|terms)\b/gi, '')
    .replaceAll(/\b(?:pay|paying) partners\b|\byou are a partner\b/g, '')
    .replaceAll('>partner page</a>', '></a>')
    .replaceAll('[Sign up as a reseller]', '');
}
