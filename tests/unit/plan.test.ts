import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
  addFerry,
  addPlace,
  fillTerrain,
  movePlace,
  paintTerrain,
  removeFerries,
  removePlaces,
  renumberPlaces,
  replacePlan,
  setRivers,
  updatePlace,
} from '../../src/core/commands.ts';
import { fileName, parsePlan, PlanFileError, serializePlan } from '../../src/core/file.ts';
import { fieldEdge, fieldDistance, parseField } from '../../src/core/hex.ts';
import { History } from '../../src/core/history.ts';
import { balancedGroups } from '../../src/core/numbering.ts';
import { createPlan, fieldName, placeAt, terrainOf, type Plan } from '../../src/core/plan.ts';
import { TOWN_NUMBERS } from '../../src/core/rules.ts';

const fixture = readFileSync(new URL('../fixtures/beispiel.dampfross.json', import.meta.url), 'utf8');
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
    expect(plan.places.map((p) => p.number)).toEqual([11, 12, 1]);
    expect(addPlace('4,1', 'town').apply(plan)).toBe(plan);
    expect(addPlace('0,0', 'special').apply(plan)).toBe(plan);
    const freed = removePlaces([plan.places[0]!.id]).apply(plan);
    expect(addPlace('1,1', 'town').apply(freed).places.at(-1)?.number).toBe(11);
  });

  test('vergebene Nummer wird getauscht', () => {
    let plan = addPlace('0,0', 'town', 'A').apply(createPlan(6, 6));
    plan = addPlace('0,1', 'town', 'B').apply(plan);
    plan = updatePlace(plan.places[0]!.id, { number: 12 }).apply(plan);
    expect(plan.places.map((p) => p.number)).toEqual([12, 11]);
  });

  test('Artwechsel vergibt eine Nummer der neuen Art', () => {
    let plan = addPlace('0,0', 'special').apply(createPlan(6, 6));
    plan = addPlace('0,1', 'town').apply(plan);
    plan = updatePlace(plan.places[1]!.id, { kind: 'special' }).apply(plan);
    expect(plan.places[1]).toMatchObject({ kind: 'special', number: 2 });
  });

  test('36 Orte bekommen jede Nummer einmal, je sechs in räumlichen Gruppen', () => {
    const plan = renumberPlaces().apply(parsePlan(fixture));
    const towns = plan.places.filter((p) => p.kind === 'town');
    expect(towns.map((p) => p.number).sort()).toEqual([...TOWN_NUMBERS]);
    const spread = (numbers: number[]) => {
      const f = towns.filter((p) => numbers.includes(p.number!)).map((p) => parseField(p.field));
      return Math.max(...f.flatMap((a) => f.map((b) => fieldDistance(a, b))));
    };
    for (let tens = 1; tens <= 6; tens++) {
      expect(spread([1, 2, 3, 4, 5, 6].map((o) => tens * 10 + o))).toBeLessThan(20);
    }
    expect(terrainOf(plan, towns.find((p) => p.number === 11)!.field)).toBeDefined();
  });

  test('Gruppen sind gleich groß', () => {
    const points = Array.from({ length: 20 }, (_, i) => ({ x: (i * 37) % 100, y: (i * 53) % 90 }));
    const sizes = [0, 0, 0, 0, 0, 0];
    for (const g of balancedGroups(points, 6)) sizes[g]!++;
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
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
    [broken({ places: [{ kind: 'town', name: 'A', number: 17, field: '0,0' }] }), /Nummer 17/],
    [broken({ places: [{ kind: 'town', name: 'A', number: 11, field: '9,0' }] }), /außerhalb/],
    [
      broken({
        places: ['0,0', '1,1'].map((field) => ({ kind: 'town', name: '', number: 11, field })),
      }),
      /doppelt/,
    ],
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
