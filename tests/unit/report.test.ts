/** The link of a report: title, place names, file name and search word never get through. */
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { namesIn, planSecrets, redact } from '../../src/core/redact.ts';
import { parsePlan, PlanFileError } from '../../src/core/file.ts';
import { createPlan } from '../../src/core/plan.ts';
import { REPOSITORY_URL } from '../../src/geo/services.ts';
import { MAX_LINK, reportFields, reportLink, type ReportData } from '../../src/ui/report.ts';

const title = 'Rund um Lüdenscheid';
const places = ['Bad Münder am Deister', 'Groß Ölsen', 'Saint-Étienne', 'Au'];
const fileName = 'Ostfrieslandfahrt Jürgen.dampfross.json';
const searchWord = 'Zwölfhäuser Straße';
const secrets = [title, ...places, fileName, searchWord];

/** Pieces that must not show up anywhere, in any spelling. */
const FORBIDDEN = [
  'lüden', 'luden', 'lueden', 'münd', 'mund', 'muend', 'deister', 'ölsen', 'olsen', 'oelsen', 'étienne', 'etienne',
  'ostfries', 'jürgen', 'juergen', 'jurgen', 'zwölf', 'zwolf', 'häuser', 'hauser', 'straße', 'strasse', 'saint',
];

const MESSAGES: Record<string, string> = {
  plain: `Fehler in ${title}: ${places.join(', ')}; Datei ${fileName}; gesucht ${searchWord}`,
  quoted: `„${fileName}“ lässt sich nicht öffnen. Ort 3 („${places[1]}“) ist ungültig.`,
  parts: 'Münder Deister Lüdenscheid Ölsen Étienne Jürgen Zwölfhäuser Straße Au',
  otherCase: 'LÜDENSCHEID münder STRASSE etienne',
  withoutUmlauts: 'Luedenscheid Muender Oelsen Juergen Zwoelfhaeuser Ludenscheid Munder',
  decomposed: 'Lüdenscheid Münder'.normalize('NFD'),
  percent: `GET https://photon.komoot.io/api/?q=${encodeURIComponent(searchWord)} failed for ${encodeURIComponent(title)}`,
  plus: `q=${new URLSearchParams({ q: searchWord })}`,
  twice: encodeURIComponent(encodeURIComponent(places[0]!)),
  escapes: 'L\\u00fcdenscheid M\\xfcnder &#x4c;&#252;denscheid',
  garbled: 'LÃ¼denscheid MÃ¼nder',
  cutOff: 'Ort Lüdensch… und Mün... sowie Ostfrie',
  cutQuote: `Unexpected token in JSON: "{"title": "${title.slice(0, 12)}`,
  glued: 'LüdenscheidHauptbahnhof_BadMünderNord ostfrieslandfahrt-juergen',
  hyphen: 'Saint-Étienne, Saint, Étienne',
  path: `C:\\Users\\jemand\\${fileName} /home/jemand/${fileName} blob:http://localhost/abc`,
  code: btoa('Jürgen Lüdenscheid Bad Münder'.normalize('NFKD').replace(/\p{M}/gu, '')),
};

const data = (error: string): ReportData => ({
  kind: 'bug',
  version: 'development abc1234',
  browser: 'Mozilla/5.0',
  error,
  plan: { cols: 32, rows: 22, places: 27 },
});

/** Everything the link says, decoded. */
const decoded = (link: string): string => [...new URL(link).searchParams].map(([k, v]) => `${k}=${v}`).join('\n');

test.each(Object.entries(MESSAGES))('nothing secret in the link: %s', (_, message) => {
  const said = decoded(reportLink(data(message), secrets)).normalize('NFC').toLowerCase();
  for (const piece of FORBIDDEN) expect(said).not.toContain(piece);
  expect(said).not.toMatch(/(?<![\p{L}\p{N}])au(?![\p{L}\p{N}])/u);
  expect(said).not.toContain(MESSAGES['code']!.toLowerCase().slice(0, 16));
});

test('what is not secret stays readable', () => {
  expect(redact(`TypeError: Cannot read properties of undefined in ${title}`, secrets)).toBe(
    'TypeError: Cannot read properties of undefined in […] […] […]',
  );
});

test('coordinates and tiles in an error text do not tell the spot', () => {
  const text = redact('Tile 12/2148/1327 at 53.55110, 9.99370 and 48,13743 failed', []);
  expect(text).not.toMatch(/2148|1327|53\.5|9\.99|13743/);
});

test('letters without a base letter in Unicode do not hide a name either', () => {
  expect(redact('Lodz Łódź, Aeroe Ærø, Thorshofn', ['Łódź', 'Ærø', 'Þórshöfn'])).toBe('[…] […], […] […], […]');
});

test('rounded coordinates tell the spot, too', () => {
  expect(redact('[53.55,9.99] 48,13', [])).not.toMatch(/53|9\.99|48/);
});

test('a very long text is cut before it is searched, also in the middle of a name', () => {
  for (const piece of ['a', '1', '/a', 'a.', '„a', '%C3%BC']) {
    const begin = performance.now();
    redact(piece.repeat(200_000), secrets);
    // Uncut, it would take minutes.
    expect(performance.now() - begin).toBeLessThan(5000);
  }
  for (const letters of [1, 2, 3, 5]) {
    const said = redact(`${'. '.repeat(2000).slice(letters)}Zwölfhäuser`, secrets);
    expect(said).not.toMatch(/Z/);
    expect(said.endsWith('[…]…')).toBe(true);
  }
});

test('the names of an unreadable file are known before it is read', () => {
  const text = readFileSync(new URL('../fixtures/beispiel.dampfross.json', import.meta.url), 'utf8');
  const names = namesIn(text);
  expect(names).toEqual(expect.arrayContaining(planSecrets(parsePlan(text))));
  // Cut off in the middle of a name, and with escapes.
  expect(namesIn('{"title": "L\\u00fcde", "places": [{"name":"Halb')).toEqual(['Lüde', 'Halb']);
  const broken = text.replace('"format"', '"name": "Geheimstadt", "cols": "x", "format"').replace('"cols": ', '"cols": -');
  let message = '';
  try {
    parsePlan(broken);
  } catch (error) {
    message = error instanceof PlanFileError ? error.message : String(error);
  }
  expect(message).not.toBe('');
  expect(redact(message, namesIn(broken))).not.toContain('Geheimstadt');
});

test('planSecrets names title, places and harbours', () => {
  const plan = { ...createPlan(4, 3), title: 'Titel', harbours: [{ field: '0,0', name: 'Kai' }] };
  expect(planSecrets(plan)).toEqual(['Titel', 'Kai']);
});

test('the link opens the bug form of the repository with exactly what the window shows', () => {
  const report = data('Kaputt');
  const link = new URL(reportLink(report, secrets));
  expect(`${link.origin}${link.pathname}`).toBe(`${REPOSITORY_URL}/issues/new`);
  expect(Object.fromEntries(link.searchParams)).toEqual({
    template: 'bug_report.yml',
    version: 'development abc1234',
    browser: 'Mozilla/5.0',
    plan: '32 x 22 fields, 27 places',
    error: 'Kaputt',
  });
  expect(reportFields(report, secrets).map((f) => f.name)).toEqual(['version', 'browser', 'plan', 'error']);
});

test('the excerpt only goes along if it is handed over', () => {
  const excerpt = { lat: 53.5, lon: 7.3, metersPerField: 2000.4, cols: 32, rows: 22 };
  expect(decoded(reportLink(data('x'), []))).not.toContain('excerpt');
  expect(new URL(reportLink({ ...data('x'), excerpt }, [])).searchParams.get('excerpt')).toBe(
    'lat 53.50000, lon 7.30000, 2000 m per field, 32 x 22 fields',
  );
});

test('a wish opens its own form with the version only', () => {
  const link = new URL(reportLink({ ...data('x'), kind: 'wish' }, []));
  expect(Object.fromEntries(link.searchParams)).toEqual({ template: 'feature_request.yml', version: 'development abc1234' });
});

test('a long error text is cut so that the link stays short enough', () => {
  for (const long of ['ä€ '.repeat(20_000), 'wort '.repeat(20_000)]) {
    const link = reportLink(data(long), secrets);
    expect(link.length).toBeLessThanOrEqual(MAX_LINK);
    expect(new URL(link).searchParams.get('error')).toContain('[…]');
  }
});

test.each(['bug_report', 'feature_request'])('the form %s has a field for everything that is filled in', (name) => {
  const form = readFileSync(new URL(`../../.github/ISSUE_TEMPLATE/${name}.yml`, import.meta.url), 'utf8');
  const report: ReportData = { ...data('x'), kind: name === 'bug_report' ? 'bug' : 'wish' };
  const excerpt = { lat: 1, lon: 1, metersPerField: 1, cols: 4, rows: 3 };
  for (const field of reportFields({ ...report, excerpt }, [])) expect(form).toContain(`id: ${field.name}\n`);
  expect(form).toContain(name === 'bug_report' ? 'labels: [bug]' : 'labels: [enhancement]');
});
