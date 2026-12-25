import { expect, test } from 'vitest';
import { firstSentences, plainText, secureUrl, sentencesOf, withoutAsides } from '../../src/geo/place-text.ts';

test('pronunciation and foreign names leave the brackets, everything else stays', () => {
  expect(
    withoutAsides('Die Stadt Bern [bɛrn]  (französisch  [bɛʁn], italienisch  [ˈbɛrna]) ist eine Gemeinde.'),
  ).toBe('Die Stadt Bern ist eine Gemeinde.');
  expect(withoutAsides('Aachen (Öcher Platt: Oche, lat. Aquae Granni) liegt im Westen.')).toBe('Aachen liegt im Westen.');
  expect(withoutAsides('Husum ( ), eine Stadt (nordfriesisch (Festlandsfriesisch) Hüsem).')).toBe('Husum, eine Stadt.');
  const kept = 'Die Stadt hat 86.234 Einwohner (Dezember 2024) und liegt am Fluss (Reuss).';
  expect(withoutAsides(kept)).toBe(kept);
});

test('a dialect between commas goes with its pronunciation, a dropped name comes back', () => {
  expect(withoutAsides('Aarau [ˈaːraʊ], im schweizerdeutschen Ortsdialekt [ˈɑːɾaʊ], ist eine Stadt.')).toBe(
    'Aarau ist eine Stadt.',
  );
  expect(firstSentences('(lombardisch Lügàn [lyˈgaŋ]) ist eine Stadt.', 'Lugano (Schweiz)')).toBe('Lugano ist eine Stadt.');
});

test('full stops of abbreviations, ordinals and initials do not end a sentence', () => {
  expect(sentencesOf('Kiel wurde im 13. Jahrhundert gegründet. Die St. Nikolai steht z. B. dort.')).toEqual([
    'Kiel wurde im 13. Jahrhundert gegründet.',
    'Die St. Nikolai steht z. B. dort.',
  ]);
  expect(sentencesOf('Sie zählt 1.200. Am 1. Januar kam J. S. Bach im Jahr 1703. Danach ging er.')).toEqual([
    'Sie zählt 1.200.',
    'Am 1. Januar kam J. S. Bach im Jahr 1703.',
    'Danach ging er.',
  ]);
});

test('two sentences, and no half sentence of a text the service cut off', () => {
  expect(firstSentences('Eins ist hier. Zwei ist dort. Drei auch.')).toBe('Eins ist hier. Zwei ist dort.');
  expect(firstSentences('Ganz. Halb und abge...')).toBe('Ganz.');
  expect(firstSentences('Nur ein halber Satz, abge…')).toBe('Nur ein halber Satz, abge …');
  expect(firstSentences('')).toBe('');
});

test('names of photographers become plain text', () => {
  expect(plainText('<a href="//commons.wikimedia.org/wiki/User:X" title="User:X">J.&nbsp;M&#252;ller</a>')).toBe(
    'J. Müller',
  );
  expect(plainText('Unbekannt<span style="display: none;">Unbekannt</span>')).toBe('Unbekannt');
  expect(plainText('<img src=x onerror=alert(1)>')).toBe('');
  expect(plainText('&lt;b&gt;')).toBe('<b>');
});

test('only https addresses are linked', () => {
  expect(secureUrl('https://example.org/a')).toBe('https://example.org/a');
  expect(secureUrl('http://example.org/a')).toBeNull();
  expect(secureUrl('http://example.org/a', true)).toBe('https://example.org/a');
  expect(secureUrl('//example.org/a', true)).toBe('https://example.org/a');
  expect(secureUrl('javascript:alert(1)', true)).toBeNull();
  expect(secureUrl('quatsch')).toBeNull();
  expect(secureUrl(undefined)).toBeNull();
});
