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
    .replaceAll('>partner page</a>', '></a>')
    .replaceAll('[Sign up as a reseller]', '');
}
