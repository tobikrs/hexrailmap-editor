/** Latin only: the print font contains no Hebrew characters, for instance. */
const LATIN = /^[\p{Script=Latin}\p{M}\d\s.,'’ʻʼ`()/&\u2010-\u2014-]+$/u;

/** Order of the name fields: German, otherwise in Latin script. */
export const NAME_FIELDS = ['name:de', 'name_de', 'name:latin', 'name', 'name_en', 'name:en', 'name_int'];

/** German or Latin name of a map object, `null` without a readable name. */
export function placeName(properties: Record<string, unknown>): string | null {
  for (const field of NAME_FIELDS) {
    const value = properties[field];
    if (typeof value !== 'string' || !LATIN.test(value)) continue;
    const name = shorten(value.normalize('NFC'));
    if (/\p{L}/u.test(name)) return name;
  }
  return null;
}

/**
 * “Leer (Ostfriesland)” → “Leer”, “Bozen/Bolzano” → “Bozen”, without transliteration apostrophes at the
 * edges.
 */
function shorten(name: string): string {
  return name
    .replace(/\s*\([^)]*\)/g, '')
    .split(/\s*[/,]\s*|\s+[-–]\s+/)[0]!
    .replace(/[ʻʼ`’]/g, "'")
    .replace(/(^|\s)'+|'+$/g, '$1')
    .replace(/[^\u0020-\u017f\u0218-\u021b]/g, simplify)
    .replace(/\s+/g, ' ')
    .trim();
}

/** Rare characters without a glyph in the print font: base letter instead of an empty box. */
function simplify(char: string): string {
  if (/[\u2010-\u2014]/.test(char)) return '-';
  if (char === 'ə') return 'e';
  return char.normalize('NFD').replace(/[^\u0020-\u017f]/g, '');
}
