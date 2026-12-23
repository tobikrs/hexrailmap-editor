/** Nur Lateinisches: Die Druckschrift enthält zum Beispiel keine hebräischen Zeichen. */
const LATIN = /^[\p{Script=Latin}\p{M}\d\s.,'’ʻʼ`()/&\u2010-\u2014-]+$/u;

/** Reihenfolge der Namensfelder: deutsch, sonst in lateinischer Schrift. */
export const NAME_FIELDS = ['name:de', 'name_de', 'name:latin', 'name', 'name_en', 'name:en', 'name_int'];

/** Deutscher oder lateinischer Name eines Kartenobjekts, `null` ohne lesbaren Namen. */
export function placeName(properties: Record<string, unknown>): string | null {
  for (const field of NAME_FIELDS) {
    const value = properties[field];
    if (typeof value !== 'string' || !LATIN.test(value)) continue;
    const name = shorten(value.normalize('NFC'));
    if (/\p{L}/u.test(name)) return name;
  }
  return null;
}

/** „Leer (Ostfriesland)“ → „Leer“, „Bozen/Bolzano“ → „Bozen“, ohne Umschrift-Hochkommas am Rand. */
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

/** Seltene Zeichen ohne Glyphe in der Druckschrift: Grundbuchstabe statt Leerkästchen. */
function simplify(char: string): string {
  if (/[\u2010-\u2014]/.test(char)) return '-';
  if (char === 'ə') return 'e';
  return char.normalize('NFD').replace(/[^\u0020-\u017f]/g, '');
}
