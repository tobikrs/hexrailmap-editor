/** Turns what Wikipedia and Commons deliver into plain text for the place info. */

/** Signs of pronunciation or foreign names inside brackets. */
const PRONUNCIATION = /[[\]ˈˌːʁɛɔʃʊɪəŋɐ]|\b(?:IPA|Aussprache|anhören|amtlich|mundartlich|latinisiert)\b/u;
/** A part between commas that only gives another pronunciation: “, seltener [ˈb̥iˑəɫ]”. */
const SPOKEN = /,(?=[^,.()[\]]*(?:[Dd]ialekt|seltener|Aussprache|auch))[^,.()[\]]*\[[^\]\n]*\]/g;
const LANGUAGES =
  /\b\p{L}*(?:deutsch|friesisch|dänisch|französisch|italienisch|romanisch|niederländisch|polnisch|tschechisch|slowakisch|slowenisch|ungarisch|sorbisch|lateinisch|englisch|spanisch|kroatisch|luxemburgisch|bairisch|alemannisch|fränkisch|sächsisch|ripuarisch|jiddisch|russisch|litauisch|schwäbisch|nürnbergisch|badisch|pfälzisch|hessisch|westfälisch|lombardisch|[Pp]latt|[Kk]ölsch)(?:e[nrs]?)?\b|\b(?:frz|franz|ital|lat|dän|niederl|nl|poln|tschech|engl|nds|ndt|niederdt|plattdt|fries|sorb|rätorom|berndt|schweizerdt)\./iu;

/** Removes bracketed groups that only tell how a name is said or what it is called elsewhere. */
export function withoutAsides(text: string): string {
  const open: number[] = [];
  const cuts: [number, number][] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') open.push(i);
    else if (text[i] === ')') {
      const start = open.pop();
      if (start === undefined) continue;
      const inside = text.slice(start + 1, i);
      if (!/[\p{L}\p{N}]/u.test(inside) || PRONUNCIATION.test(inside) || LANGUAGES.test(inside)) cuts.push([start, i + 1]);
    }
  }
  let result = '';
  let at = 0;
  for (const [start, end] of cuts.sort((a, b) => a[0] - b[0])) {
    if (start < at) continue;
    result += text.slice(at, start);
    at = end;
  }
  result += text.slice(at);
  // “Aarau, [other pronunciation], ist” would keep a comma between subject and verb.
  const spoken = result.replace(SPOKEN, '');
  if (spoken !== result) result = spoken.replace(/^([^,.()[\]]+?)(?: \[[^\]]*\])?, (ist|war) /, '$1 $2 ');
  return result
    .replace(/\[[^\]\n]*\]/g, '')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ([,.;:!?])/g, '$1')
    .trim();
}

/** Words whose full stop does not end a sentence. */
const ABBREVIATIONS = new Set(
  'bzw ca Dr Prof St Skt Mt z B u a d h o ä v n Chr Jh Jhd Mio Mrd Nr sog vgl evtl ggf inkl rd gem geb gest ehem lat franz frz ital engl dän niederl poln bzgl einschl zzgl Hl hl Bad-St Kt Reg Bez'.split(' '),
);

/** Whether the full stop after `before` ends a sentence. */
function ends(before: string): boolean {
  const word = /[\p{L}\p{N}-]*$/u.exec(before)![0];
  // Ordinals like “12. Jahrhundert”; years and counts have more digits or separators.
  if (/^\d{1,2}$/.test(word)) return /\d[.,']\d+$/.test(before);
  return !(word.length === 1 && /\p{L}/u.test(word)) && !ABBREVIATIONS.has(word);
}

export function sentencesOf(text: string): string[] {
  const sentences: string[] = [];
  for (const paragraph of text.split('\n')) {
    let start = 0;
    for (const match of paragraph.matchAll(/[.!?]["“”«»']?(?=\s+["„“»«']?[\p{Lu}\p{N}])/gu)) {
      if (match[0].startsWith('.') && !ends(paragraph.slice(0, match.index))) continue;
      const end = match.index + match[0].length;
      sentences.push(paragraph.slice(start, end).trim());
      start = end;
    }
    const rest = paragraph.slice(start).trim();
    if (rest) sentences.push(rest);
  }
  return sentences;
}

/**
 * The first two sentences of an introduction. `…` at the end marks a text that was cut off by the service. The
 * service can drop the name at the start together with its pronunciation; `title` then stands in.
 */
export function firstSentences(extract: string, title = '', count = 2): string {
  if (title && /^\s*(?:\(|,|ist |war )/.test(extract)) extract = `${title.replace(/ \([^)]*\)$/, '')} ${extract.trim()}`;
  const cut = /(\.\.\.|…)\s*$/.test(extract);
  const all = sentencesOf(withoutAsides(cut ? extract.replace(/(\.\.\.|…)\s*$/, '') : extract));
  // Without a whole sentence, the half one is all there is.
  const half = cut && all.length === 1;
  if (cut && !half) all.pop();
  const text = all.slice(0, count).join(' ');
  return half && text ? `${text} …` : text;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Text of a piece of HTML, as Commons names a photographer. Hidden parts are dropped. */
export function plainText(html: string): string {
  return html
    .replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<(\w+)\b[^>]*display:\s*none[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(?:br|\/p|\/div|\/li|\/tr|\/td)\b[^>]*>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, code: string) => {
      if (code[0] !== '#') return ENTITIES[code.toLowerCase()] ?? whole;
      const point = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return point <= 0x10ffff ? String.fromCodePoint(point) : whole;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

/** The address if it is a safe one to link, otherwise `null`. Old license links with `http:` are raised. */
export function secureUrl(address: unknown, upgrade = false): string | null {
  if (typeof address !== 'string') return null;
  try {
    // Commons also names license pages without a scheme.
    const url = new URL(upgrade && address.startsWith('//') ? `https:${address}` : address);
    if (upgrade && url.protocol === 'http:') url.protocol = 'https:';
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}
