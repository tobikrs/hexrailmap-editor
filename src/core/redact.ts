/**
 * Takes out of an error text everything that could name the plan, a file, a search or a spot on Earth, before
 * it goes into a public report. In doubt it removes too much.
 */
import type { Plan } from './plan.ts';

const GONE = '[…]';

/** The rest of a longer text is dropped: a broken plan file can end up in its own error message in full. */
const MAX_TEXT = 4000;

/** Title and names of a plan. */
export const planSecrets = (plan: Plan): string[] =>
  [plan.title, ...plan.places.map((p) => p.name), ...plan.harbours.map((h) => h.name ?? '')].filter(Boolean);

/** Titles and names in the text of a plan file, also of one that cannot be read. */
export function namesIn(text: string): string[] {
  return [...text.matchAll(/"(?:title|name)"\s*:\s*"((?:[^"\\]|\\.)*)/g)].map(([, raw]) => {
    try {
      return JSON.parse(`"${raw}"`) as string;
    } catch {
      return raw!;
    }
  });
}

/** Undoes the encodings under which a name could hide: percent, `\uXXXX`, `\xXX` and HTML numbers. */
function decode(text: string): string {
  const percent = (run: string): string => {
    try {
      return decodeURIComponent(run);
    } catch {
      // A sequence cut off in the middle cannot be read; it goes.
      return GONE;
    }
  };
  const code = (value: string, radix: number): string => {
    const point = parseInt(value, radix);
    return point <= 0x10ffff ? String.fromCodePoint(point) : GONE;
  };
  return text
    .replace(/(?:%[0-9a-f]{2})+/gi, percent)
    .replace(/\\u([0-9a-f]{4})|\\x([0-9a-f]{2})/gi, (_, u: string, x: string) => code(u ?? x, 16))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => code(hex, 16))
    .replace(/&#(\d+);/g, (_, decimal: string) => code(decimal, 10))
    .normalize('NFC')
    .replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, '');
}

/** Opening marks and what closes them. */
const QUOTES: Record<string, string> = {
  '„': '“”"',
  '“': '”“',
  '«': '»',
  '»': '«',
  '‚': '‘’\'',
  '‘': '’',
  '"': '"',
  "'": "'",
  '`': '`',
};
const LETTER = /[\p{L}\p{N}]/u;

/** Replaces whatever stands in quotation marks; without a closing mark, the rest of the line. */
function withoutQuoted(line: string): string {
  let out = '';
  for (let i = 0; i < line.length; i++) {
    const mark = line[i]!;
    const closers = QUOTES[mark];
    // An apostrophe inside a word opens nothing.
    if (!closers || (mark === "'" && LETTER.test(line[i - 1] ?? ''))) {
      out += mark;
      continue;
    }
    let end = i + 1;
    while (end < line.length && !(closers.includes(line[end]!) && !(mark === "'" && LETTER.test(line[end + 1] ?? '')))) end++;
    out += GONE;
    i = end;
  }
  return out;
}

/** Letters that Unicode does not take apart into a base letter and an accent. */
const PLAIN: Record<string, string> = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i' };

/** Comparable form: without case and accents, and `ü`, `ue` and `u` alike. */
const fold = (word: string): string =>
  word
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[ßæœøłđðþı]/g, (letter) => PLAIN[letter]!)
    .replace(/([aou])e/g, '$1');

const WORD = /[\p{L}\p{M}\p{N}]+/gu;

function wordsOf(secrets: readonly string[]): string[] {
  const words = secrets.flatMap((secret) => {
    // The extension of a plan file tells nothing.
    const plain = decode(secret).replace(/(\.dampfross)?\.json$/i, '');
    // Also as UTF-8 that was read byte by byte (“Ã¼” for “ü”).
    const garbled = String.fromCharCode(...new TextEncoder().encode(plain));
    return [plain, garbled].flatMap((text) => text.match(WORD) ?? []);
  });
  return [...new Set(words.map(fold))].filter(Boolean);
}

/** Whether a word of the text is, contains or starts like a word of a secret. */
function gives(word: string, secret: string, cut: boolean): boolean {
  if (word === secret) return true;
  if (secret.length >= 3 && word.includes(secret)) return true;
  if (word.length >= 4 && secret.includes(word)) return true;
  return secret.startsWith(word) && (word.length >= 3 || cut);
}

const ADDRESS = /\b(?:[a-z][a-z0-9+.-]*:\/\/|(?:blob|data|file|mailto):)\S+/gi;

export function redact(text: string, secrets: readonly string[]): string {
  // The mark at the end shows that the last word is only the beginning of one.
  const start = text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text;
  // Addresses first: decoded, their parts would no longer hang together.
  const readable = decode(start.replace(ADDRESS, GONE)).replace(ADDRESS, GONE);
  const words = wordsOf(secrets);
  return (
    readable
      .split('\n')
      .map(withoutQuoted)
      .join('\n')
      // File names and paths.
      .replace(/\S*\.(?:json|pdf|png|svg|txt)\b/gi, GONE)
      .replace(/(?:[a-z]:)?(?:[\\/][^\s\\/]+){2,}/gi, GONE)
      // Coordinates and map tiles would tell the spot.
      .replace(/-?\d{1,3}[.,]\d{2,}/g, GONE)
      .replace(/\b\d{1,2}\/\d+\/\d+\b/g, GONE)
      // Long codes could carry anything.
      .replace(/(?=[a-z+=_-]*\d)[a-z0-9+=_-]{20,}|[a-z0-9+=_-]{28,}/gi, GONE)
      .replace(WORD, (word: string, at: number, all: string) => {
        const cut = /^(…|\.\.\.)/.test(all.slice(at + word.length));
        const folded = fold(word);
        return words.some((secret) => gives(folded, secret, cut)) ? GONE : word;
      })
  );
}
