import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  addFerry,
  addNumber,
  addPlace,
  changeNumber,
  fillTerrain,
  movePlace,
  paintTerrain,
  removeFerries,
  removeNumber,
  removePlaces,
  renumberPlaces,
  replacePlan,
  setRivers,
  updatePlace,
} from '../../src/core/commands.ts';
import { DEFAULT_DICE, placeLabel } from '../../src/core/dice.ts';
import { fileName, parsePlan, PlanFileError, serializePlan } from '../../src/core/file.ts';
import { fieldEdge, fieldDistance, parseField } from '../../src/core/hex.ts';
import { History } from '../../src/core/history.ts';
import { numberPlaces, regionGroups } from '../../src/core/numbering.ts';
import {
  createPlan,
  fieldName,
  numberOwners,
  placeAt,
  terrainOf,
  type Place,
  type Plan,
} from '../../src/core/plan.ts';
import { TOWN_NUMBERS } from '../../src/core/rules.ts';

const fixture = readFileSync(new URL('../fixtures/beispiel.dampfross.json', import.meta.url), 'utf8');
/** Derselbe Beispielplan im alten Format 2 mit 36 Orten zu je einer Nummer. */
const oldFixture = readFileSync(
  new URL('../fixtures/beispiel-format2.dampfross.json', import.meta.url),
  'utf8',
);
const column = (col: number, rows: number) => Array.from({ length: rows }, (_, row) => ({ col, row }));

/** Zwei Landstreifen mit drei Spalten Meer dazwischen. */
function strait(): Plan {
  return paintTerrain([3, 4, 5].flatMap((c) => column(c, 6)), 'sea').apply(createPlan(9, 6));
}

describe('Verlauf', () => {
  test('ein Strich ist ein Schritt, rückgängig und wiederholen', () => {
    const history = new History(createPlan(6, 6));
    const empty = history.plan;
    history.beginStroke('Gelände malen');
    history.run(paintTerrain([{ col: 1, row: 1 }], 'sea'));
    history.run(paintTerrain([{ col: 1, row: 2 }], 'sea'));
    history.endStroke();
    const painted = history.plan;
    history.run(addPlace('4,4', 'town', 'Ulm'));
    expect(history.undo()).toBe(true);
    expect(history.plan).toBe(painted);
    expect(history.undo()).toBe(true);
    expect(history.plan).toBe(empty);
    expect(history.undo()).toBe(false);
    history.redo();
    history.redo();
    expect(placeAt(history.plan, '4,4')?.name).toBe('Ulm');
    expect(history.redo()).toBe(false);
  });

  test('wirkungslose Befehle erzeugen keinen Schritt, neue verwerfen das Wiederholen', () => {
    const history = new History(createPlan(6, 6));
    expect(history.run(paintTerrain([{ col: 0, row: 0 }], 'land'))).toBe(false);
    expect(history.undoLabel).toBeNull();
    history.run(paintTerrain([{ col: 0, row: 0 }], 'hill'));
    history.undo();
    history.run(paintTerrain([{ col: 2, row: 0 }], 'hill'));
    expect(history.redoLabel).toBeNull();
  });

  test('ein ganzer Plan lässt sich in einem Schritt ersetzen', () => {
    const history = new History(createPlan(6, 6));
    const before = history.plan;
    history.run(replacePlan(parsePlan(fixture), 'Plan erzeugen'));
    expect(history.plan.cols).toBe(32);
    expect(history.undoLabel).toBe('Plan erzeugen');
    history.undo();
    expect(history.plan).toBe(before);
  });
});

describe('Gelände und Flüsse', () => {
  test('Füllen erfasst nur die zusammenhängende Fläche', () => {
    const plan = fillTerrain({ col: 0, row: 0 }, 'hill').apply(strait());
    expect(terrainOf(plan, '2,5')).toBe('hill');
    expect(terrainOf(plan, '6,0')).toBe('land');
  });

  test('Flüsse liegen nur zwischen Landfeldern und weichen dem Wasser', () => {
    const plan = createPlan(6, 6);
    const edge = fieldEdge(2, 2, 1);
    const rim = fieldEdge(0, 0, 0);
    const next = setRivers([edge, rim], true).apply(plan);
    expect([...next.rivers]).toEqual([edge]);
    expect(paintTerrain([{ col: 2, row: 2 }], 'lake').apply(next).rivers.size).toBe(0);
    expect(setRivers([edge], false).apply(next).rivers.size).toBe(0);
  });
});

describe('Orte', () => {
  test('nächste freie Nummer, kein Ort im Wasser oder auf besetztem Feld', () => {
    let plan = addPlace('0,0', 'town').apply(strait());
    plan = addPlace('0,1', 'town').apply(plan);
    plan = addPlace('0,2', 'special').apply(plan);
    expect(plan.places.map((p) => p.numbers)).toEqual([[11], [12], [1]]);
    expect(addPlace('4,1', 'town').apply(plan)).toBe(plan);
    expect(addPlace('0,0', 'special').apply(plan)).toBe(plan);
    const freed = removePlaces([plan.places[0]!.id]).apply(plan);
    expect(addPlace('1,1', 'town').apply(freed).places.at(-1)?.numbers).toEqual([11]);
  });

  const numbersOf = (plan: Plan) => plan.places.map((p) => p.numbers);

  test('Nummern hinzufügen, ändern, entfernen: vergebene wechseln den Ort, keine ist doppelt', () => {
    let plan = addPlace('0,0', 'town', 'A').apply(createPlan(6, 6));
    plan = addPlace('0,1', 'town', 'B').apply(plan);
    plan = addPlace('0,2', 'special', 'S').apply(plan);
    const [a, b, s] = plan.places.map((p) => p.id) as [string, string, string];

    // Kein Tausch: Die alte Nummer wird frei, der bisherige Besitzer verliert seine.
    const changed = changeNumber(a, 11, 12).apply(plan);
    expect(numbersOf(changed)).toEqual([[12], [], [1]]);
    expect(numbersOf(addNumber(b, 11).apply(changed))).toEqual([[12], [11], [1]]);
    expect(numbersOf(changeNumber(a, 11, 66).apply(plan))).toEqual([[66], [12], [1]]);

    plan = addNumber(b, 25).apply(plan);
    plan = addNumber(b, 13).apply(plan);
    expect(numbersOf(plan)).toEqual([[11], [12, 13, 25], [1]]);
    expect(placeLabel(DEFAULT_DICE, plan.places[1]!)).toBe('12/13/25');
    // Mehr als drei, ungültig, schon eigene, Sonderziel mit zweien: keine Wirkung.
    expect(addNumber(b, 14).apply(plan)).toBe(plan);
    expect(addNumber(a, 17).apply(plan)).toBe(plan);
    expect(addNumber(a, 11).apply(plan)).toBe(plan);
    expect(changeNumber(b, 12, 13).apply(plan)).toBe(plan);
    expect(addNumber(s, 2).apply(plan)).toBe(plan);
    expect(removeNumber(a, 12).apply(plan)).toBe(plan);

    const taken = addNumber(a, 13).apply(plan);
    expect(numbersOf(taken)).toEqual([[11, 13], [12, 25], [1]]);
    expect([...numberOwners(taken, 'town')].map(([n, p]) => `${n}${p.name}`)).toEqual(['11A', '12B', '13A', '25B']);
    expect(numbersOf(removeNumber(a, 11).apply(plan))).toEqual([[], [12, 13, 25], [1]]);

    const history = new History(plan);
    history.run(addNumber(a, 13));
    history.run(removeNumber(a, 11));
    history.undo();
    history.undo();
    expect(history.plan).toBe(plan);
  });

  test('Stadtpunkt: ohne Nummer, an Land, nicht im Wasser', () => {
    let plan = addPlace('0,0', 'dot', 'Prag').apply(strait());
    expect(plan.places).toMatchObject([{ kind: 'dot', name: 'Prag', numbers: [] }]);
    expect(addPlace('3,0', 'dot').apply(plan)).toBe(plan);
    const { id } = plan.places[0]!;
    expect(addNumber(id, 11).apply(plan)).toBe(plan);
    expect(movePlace(id, '3,0').apply(plan)).toBe(plan);
    plan = addPlace('1,3', 'town').apply(movePlace(id, '1,1').apply(plan));
    expect(plan.places.map((p) => p.numbers)).toEqual([[], [11]]);
    expect(renumberPlaces().apply(plan).places.map((p) => p.numbers)).toEqual([[], [11]]);
    // Artwechsel in beide Richtungen.
    plan = updatePlace(id, { kind: 'town' }).apply(plan);
    expect(plan.places[0]!.numbers).toEqual([12]);
    expect(updatePlace(id, { kind: 'dot' }).apply(plan).places[0]!.numbers).toEqual([]);
    expect(parsePlan(serializePlan(plan))).toEqual(plan);
  });

  test('Artwechsel vergibt eine Nummer der neuen Art', () => {
    let plan = addPlace('0,0', 'special').apply(createPlan(6, 6));
    plan = addPlace('0,1', 'town').apply(plan);
    plan = updatePlace(plan.places[1]!.id, { kind: 'special' }).apply(plan);
    expect(plan.places[1]).toMatchObject({ kind: 'special', numbers: [2] });
    plan = addNumber(plan.places[0]!.id, 5).apply(plan);
    expect(plan.places[0]!.numbers).toEqual([1]);
  });

  /** Eine Zehnergruppe, lückenlos aufeinanderfolgend. */
  const isBlock = (numbers: readonly number[]) =>
    numbers.every((n, i) => n === numbers[0]! + i && Math.floor(n / 10) === Math.floor(numbers[0]! / 10));

  test.each([
    ['36 Orte', oldFixture, 36],
    ['33 Orte, zwei davon mit mehreren Nummern', fixture, 33],
  ])('%s bekommen jede Nummer einmal, je sechs in räumlichen Gruppen', (_, text, count) => {
    const before = parsePlan(text);
    const plan = renumberPlaces().apply(before);
    const towns = plan.places.filter((p) => p.kind === 'town');
    expect(towns).toHaveLength(count);
    expect(towns.flatMap((p) => p.numbers).sort()).toEqual([...TOWN_NUMBERS]);
    expect(numbersOf(plan).map((n) => n.length)).toEqual(numbersOf(before).map((n) => n.length));
    for (const p of towns) expect(isBlock(p.numbers)).toBe(true);
    const spread = (numbers: number[]) => {
      const f = towns
        .filter((p) => p.numbers.some((n) => numbers.includes(n)))
        .map((p) => parseField(p.field));
      return Math.max(...f.flatMap((a) => f.map((b) => fieldDistance(a, b))));
    };
    for (let tens = 1; tens <= 6; tens++) {
      expect(spread([1, 2, 3, 4, 5, 6].map((o) => tens * 10 + o))).toBeLessThan(20);
    }
    expect(terrainOf(plan, towns.find((p) => p.numbers.includes(11))!.field)).toBeDefined();
  });

  test('Gruppen sind gleich groß', () => {
    const points = Array.from({ length: 20 }, (_, i) => ({ x: (i * 37) % 100, y: (i * 53) % 90 }));
    const sizes = [0, 0, 0, 0, 0, 0];
    for (const g of regionGroups(points, points.map(() => 1))) sizes[g]!++;
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
  });

  test('jede Mischung aus ein, zwei und drei Nummern geht auf', () => {
    let mixes = 0;
    for (let threes = 0; threes <= 12; threes++) {
      for (let twos = 0; 3 * threes + 2 * twos <= 36; twos++) {
        const rest = 36 - 3 * threes - 2 * twos;
        for (const ones of new Set([0, 1, Math.floor(rest / 2), rest])) {
          if (ones > rest) continue;
          const sizes = [
            ...new Array<number>(threes).fill(3),
            ...new Array<number>(twos).fill(2),
            ...new Array<number>(ones).fill(1),
          ];
          // Verstreut, aber immer gleich; große und kleine Orte liegen durcheinander.
          const places = sizes.map((size, i): Place => ({
            id: `o${i}`,
            kind: 'town',
            name: '',
            numbers: TOWN_NUMBERS.slice(0, size),
            field: `${(i * 7 + threes) % 31},${(i * 11 + twos) % 23}`,
          }));
          const numbered = numberPlaces(places);
          expect(numbered.map((p) => p.numbers.length)).toEqual(sizes);
          expect(numbered.every((p) => isBlock(p.numbers))).toBe(true);
          expect(new Set(numbered.flatMap((p) => p.numbers)).size).toBe(36 - rest + ones);
          mixes++;
        }
      }
    }
    expect(mixes).toBeGreaterThan(300);
  });

  test('zu viele Orte: vorhandene Nummern gehen vor, der Rest bleibt ohne', () => {
    const town = (i: number, count: number): Place => ({
      id: `o${i}`,
      kind: 'town',
      name: '',
      numbers: TOWN_NUMBERS.slice(0, count),
      field: `${i % 8},${Math.floor(i / 8)}`,
    });
    const places = [town(0, 0), town(1, 0), ...Array.from({ length: 34 }, (_, i) => town(i + 2, 1)), town(36, 0)];
    places[5] = town(5, 2);
    expect(numberPlaces(places).map((p) => p.numbers.length)).toEqual(
      places.map((p, i) => (i === 0 ? 1 : p.numbers.length)),
    );
    expect(numberPlaces([])).toEqual([]);
  });
});

describe('Fähren', () => {
  test('Weg läuft lückenlos über Wasser, Häfen entstehen und verschwinden', () => {
    const plan = addFerry('2,2', '6,2').apply(addPlace('2,2', 'town').apply(strait()));
    const [ferry] = plan.ferries;
    expect(ferry!.path).toHaveLength(3);
    expect(ferry!.path.every((f) => terrainOf(plan, f) === 'sea')).toBe(true);
    expect(plan.harbours).toEqual([{ field: '6,2' }]);
    expect(removeFerries([ferry!.id]).apply(plan).harbours).toEqual([]);
  });

  test('ohne Wasserverbindung, im Binnenland oder doppelt entsteht keine Fähre', () => {
    const plan = strait();
    expect(addFerry('0,0', '6,2').apply(plan)).toBe(plan);
    const blocked = paintTerrain(column(4, 6), 'land').apply(plan);
    expect(addFerry('2,2', '6,2').apply(blocked)).toBe(blocked);
    const once = addFerry('2,2', '6,2').apply(plan);
    expect(addFerry('6,2', '2,2').apply(once)).toBe(once);
  });

  test('zugeschütteter Weg wird umgangen, sonst gilt die Fähre als fehlerhaft und heilt wieder', () => {
    const plan = addFerry('2,2', '6,2').apply(strait());
    const middle = parseField(plan.ferries[0]!.path[1]!);
    const detour = paintTerrain([middle], 'land').apply(plan);
    expect(detour.ferries[0]!.path).not.toContain(`${middle.col},${middle.row}`);
    expect(detour.ferries[0]!.path.length).toBeGreaterThanOrEqual(3);
    const broken = paintTerrain(column(4, 6), 'land').apply(detour);
    expect(broken.ferries[0]!.path).toEqual([]);
    expect(paintTerrain(column(4, 6), 'sea').apply(broken).ferries[0]!.path).toHaveLength(3);
    const flooded = paintTerrain([{ col: 6, row: 2 }], 'sea').apply(plan);
    expect(flooded.ferries[0]!.path).toEqual([]);
  });

  test('Fähre folgt dem verschobenen Ort', () => {
    const plan = addFerry('2,2', '6,2').apply(addPlace('2,2', 'town').apply(strait()));
    const moved = movePlace(plan.places[0]!.id, '2,4').apply(plan);
    expect(moved.ferries[0]).toMatchObject({ from: '2,4' });
    expect(moved.ferries[0]!.path.length).toBeGreaterThan(0);
  });
});

describe('Plandatei', () => {
  test('Speichern und Laden ohne Verlust', () => {
    const plan: Plan = {
      ...parsePlan(fixture),
      geo: { lat: 53.55, lon: 9.99, metersPerField: 5000 },
      sources: ['© OpenStreetMap-Mitwirkende'],
    };
    expect(parsePlan(serializePlan(plan))).toEqual(plan);
    expect(serializePlan(parsePlan(fixture))).toBe(fixture);
  });

  const settings = { hillDensity: 0.5, riverDensity: 2, numbers: 20, dots: false, home: ['756'], neighbours: 'countries' as const };

  test('Die Einstellungen stehen mit in der Datei', () => {
    const plan: Plan = { ...parsePlan(fixture), settings };
    expect(parsePlan(serializePlan(plan))).toEqual(plan);
    expect(parsePlan(serializePlan({ ...plan, settings: { ...settings, home: null } })).settings?.home).toBeNull();
    // Ohne den Eintrag, wie in älteren Dateien, bleibt es dabei.
    expect(parsePlan(fixture)).not.toHaveProperty('settings');
    expect(serializePlan(parsePlan(fixture))).not.toContain('"settings"');
  });

  test.each([
    { ...settings, hillDensity: 3 },
    { ...settings, riverDensity: '1' },
    { ...settings, numbers: 37 },
    { ...settings, numbers: 1.5 },
    { ...settings, dots: 'ja' },
    { ...settings, home: [756] },
    { ...settings, neighbours: 'beide' },
    { hillDensity: 1 },
    'alle',
    null,
  ])('Unsinnige Einstellungen werden abgelehnt (%#)', (broken) => {
    const text = JSON.stringify({ ...JSON.parse(serializePlan(createPlan(4, 3))), settings: broken });
    expect(() => parsePlan(text)).toThrow(/Einstellungen/);
  });

  test('Format 2 wird verlustfrei umgewandelt', () => {
    const raw = JSON.parse(oldFixture) as Record<string, unknown> & { places: Record<string, unknown>[] };
    expect(raw['version']).toBe(2);
    const plan = parsePlan(oldFixture);
    const { places, version, terrain, borders, ...rest } = JSON.parse(serializePlan(plan)) as typeof raw;
    expect(version).toBe(4);
    const { places: oldPlaces, version: _, terrain: oldTerrain, ...oldRest } = raw;
    expect(rest).toEqual(oldRest);
    // Das Ausland von damals ist heute Land hinter einer Grenze, siehe `border.test.ts`.
    expect(terrain).toEqual((oldTerrain as string[]).map((row) => row.replaceAll('A', 'F')));
    expect(borders).toEqual((JSON.parse(fixture) as { borders: string[] }).borders);
    expect(places).toEqual(oldPlaces.map(({ number, ...place }) => ({ ...place, numbers: [number] })));
    expect(parsePlan(serializePlan(plan))).toEqual(plan);
    // Ohne Nummer hieß `null`.
    raw.places[0]!['number'] = null;
    expect(parsePlan(JSON.stringify(raw)).places[0]!.numbers).toEqual([]);
  });

  test('Nummern in der Datei dürfen in beliebiger Folge stehen', () => {
    const text = broken({ places: [{ kind: 'town', name: 'A', numbers: [26, 25], field: '0,0' }] });
    expect(parsePlan(text).places[0]!.numbers).toEqual([25, 26]);
  });

  const broken = (change: Record<string, unknown>) =>
    JSON.stringify({ ...JSON.parse(serializePlan(createPlan(4, 3))), ...change });

  test.each([
    ['{"format"', /kein gültiges JSON/],
    ['{}', /keine Dampfross-Plandatei/],
    [broken({ version: 1 }), /anders ausgerichteten Feldern/],
    [broken({ version: 99 }), /neueren Programmversion/],
    [broken({ cols: 'x' }), /Spalten/],
    [broken({ terrain: ['FFFF', 'FFXF', 'FFFF'] }), /Geländezeile 2.*„X“/],
    [broken({ terrain: ['FFFF'] }), /3 Zeilen/],
    [broken({ rivers: ['1,1|9,9'] }), /Flusskante/],
    [broken({ places: [{ kind: 'town', name: 'A', numbers: [11, 17], field: '0,0' }] }), /„A“.*Nummer 17/],
    [broken({ places: [{ kind: 'town', name: 'A', numbers: ['11'], field: '0,0' }] }), /Nummer "11"/],
    [broken({ places: [{ kind: 'town', name: 'A', number: 11, field: '0,0' }] }), /Liste/],
    [broken({ places: [{ kind: 'town', name: 'A', numbers: [11], field: '9,0' }] }), /außerhalb/],
    [broken({ places: [{ kind: 'town', name: 'A', numbers: [11, 11], field: '0,0' }] }), /11 doppelt/],
    [broken({ places: [{ kind: 'town', name: 'A', numbers: [11, 12, 13, 14], field: '0,0' }] }), /4 Nummern/],
    [broken({ places: [{ kind: 'special', name: 'A', numbers: [1, 2], field: '0,0' }] }), /2 Nummern/],
    [
      broken({
        places: ['0,0', '1,1'].map((field) => ({ kind: 'town', name: field, numbers: [11], field })),
      }),
      /11 ist doppelt vergeben: Ort 1 \(„0,0“\) und Ort 2/,
    ],
    [
      broken({ version: 2, places: [{ kind: 'town', name: 'A', number: 17, field: '0,0' }] }),
      /Nummer 17/,
    ],
    [
      broken({
        version: 2,
        places: ['0,0', '1,1'].map((field) => ({ kind: 'special', name: '', number: 3, field })),
      }),
      /S3 ist doppelt/,
    ],
    [broken({ places: [{ kind: 'dot', name: 'A', numbers: [11], field: '0,0' }] }), /Stadtpunkt.*keine Nummer/],
    [broken({ geo: { lat: 200 } }), /Geo-Bezug/],
  ])('verständliche Meldung bei Fehlern (%#)', (text, message) => {
    expect(() => parsePlan(text)).toThrow(PlanFileError);
    expect(() => parsePlan(text)).toThrow(message);
  });

  test('Feldkoordinaten: Zeile als Buchstabe, Spalte als Zahl', () => {
    expect(['0,0', '4,2', '37,20', '0,26'].map(fieldName)).toEqual(['A1', 'C5', 'U38', 'AA1']);
  });

  test('Dateiname ohne verbotene Zeichen', () => {
    const plan = createPlan(4, 3, { title: 'Elbe/Weser: "Süd" ' });
    expect(fileName(plan, '.pdf')).toBe('Elbe Weser Süd.pdf');
    expect(fileName(createPlan(4, 3), '.pdf')).toBe('Spielplan.pdf');
  });
});
