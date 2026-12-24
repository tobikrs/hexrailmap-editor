/** Grenzen: Linien auf Feldkanten, über die nicht gebaut wird, und die Umwandlung alter Pläne. */
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { checkPlan } from '../../src/core/check.ts';
import { addFerry, addPlace, paintTerrain, setBorders, setRivers } from '../../src/core/commands.ts';
import { parsePlan, PlanFileError, serializePlan } from '../../src/core/file.ts';
import { fieldEdge, fieldKey, neighbor, type EdgeKey } from '../../src/core/hex.ts';
import { History } from '../../src/core/history.ts';
import { allFields, createPlan, type Plan } from '../../src/core/plan.ts';
import { surfaceAt } from '../../src/core/rim.ts';
import { buildCanvas } from '../../src/render/sheet.ts';

const fixture = (name: string) =>
  readFileSync(new URL(`../fixtures/${name}.dampfross.json`, import.meta.url), 'utf8');

/** Die Kanten zwischen den gewählten Feldern und den übrigen Feldern des Plans. */
function around(plan: Plan, inside: (col: number, row: number) => boolean): EdgeKey[] {
  return allFields(plan).flatMap(({ col, row }) =>
    [0, 1, 2, 3, 4, 5].flatMap((d) => {
      const n = neighbor(col, row, d);
      const onPlan = n.col >= 0 && n.row >= 0 && n.col < plan.cols && n.row < plan.rows;
      return inside(col, row) && onPlan && !inside(n.col, n.row) ? [fieldEdge(col, row, d)] : [];
    }),
  );
}

/** Drei Orte auf 9 × 6 Feldern, der dritte rechts der Spalte 4. */
function towns(): Plan {
  let plan = createPlan(9, 6);
  for (const field of ['0,0', '0,3', '8,0']) plan = addPlace(field, 'town', field).apply(plan);
  return plan;
}
const errors = (plan: Plan) =>
  checkPlan(plan)
    .filter((f) => /erreichbar/.test(f.text))
    .map((f) => f.text);

describe('Sperrwirkung', () => {
  const divide = (plan: Plan) => setBorders(around(plan, (col) => col > 4), true).apply(plan);

  test('eine Linie von Rand zu Rand trennt ab, offen trennt sie nichts', () => {
    const plan = divide(towns());
    expect(errors(plan)).toEqual(['8,0 (13) liegt hinter einer Grenze und ist nicht erreichbar.']);
    const [first] = plan.borders;
    expect(errors(setBorders([first!], false).apply(plan))).toEqual([]);
  });

  test('mit Wasser zusammen schließt sie ein Gebiet ab', () => {
    const sea = paintTerrain([0, 1, 2].map((row) => ({ col: 4, row })), 'sea').apply(towns());
    const lower = setBorders(around(sea, (col, row) => col > 4 && row > 2), true).apply(sea);
    expect(errors(lower)).toEqual([]);
    const closed = setBorders(around(sea, (col) => col > 4), true).apply(sea);
    // Zum Wasser hin gibt es keine Grenze.
    expect(closed.borders.size).toBeLessThan(around(sea, (col) => col > 4).length);
    expect(errors(closed)).toHaveLength(1);
  });

  test('eine Fähre führt an der Grenze vorbei', () => {
    let plan = paintTerrain([3, 4, 5].map((col) => ({ col, row: 0 })), 'sea').apply(towns());
    plan = setBorders(around(plan, (col) => col > 4), true).apply(plan);
    expect(errors(plan)).toHaveLength(1);
    const ferried = addFerry('2,0', '6,0').apply(plan);
    expect(ferried.ferries).toHaveLength(1);
    expect(errors(ferried)).toEqual([]);
  });

  test('wo schon das Wasser trennt, nennt die Meldung nicht die Grenze', () => {
    const strait = paintTerrain([4, 5].flatMap((col) => [0, 1, 2, 3, 4, 5].map((row) => ({ col, row }))), 'sea').apply(towns());
    const plan = setBorders(around(strait, (col) => col > 6), true).apply(strait);
    expect(errors(plan)).toEqual(['8,0 (13) ist weder über Land noch per Fähre erreichbar.']);
  });
});

describe('Zeichnen', () => {
  const plan = createPlan(9, 6);
  const inner = fieldEdge(2, 2, 1);

  test('auch am Kartenrand, neben einem Fluss, nicht am Wasser und nicht hinter dem Rahmen', () => {
    const outline = fieldEdge(0, 1, 4);
    const behind = fieldEdge(0, 0, 4);
    const next = setRivers([inner], true).apply(setBorders([inner, outline, behind], true).apply(plan));
    expect([...next.borders].sort()).toEqual([inner, outline].sort());
    expect(next.rivers).toEqual(new Set([inner]));
    const flooded = paintTerrain([{ col: 2, row: 2 }], 'lake').apply(next);
    expect(flooded.borders).toEqual(new Set([outline]));
    expect(setBorders([inner], true).apply(flooded)).toBe(flooded);
    // Wird der Rand zu Wasser, verschwindet auch dort die Grenze.
    expect(paintTerrain([{ col: -1, row: 1 }], 'sea').apply(next).borders).toEqual(new Set([inner]));
  });

  test('Rückgängig und Speichern', () => {
    const history = new History(plan);
    history.run(setBorders([inner], true));
    expect(history.undoLabel).toBe('Grenze zeichnen');
    expect(parsePlan(serializePlan(history.plan))).toEqual(history.plan);
    history.undo();
    expect(history.plan.borders.size).toBe(0);
  });

  test('die Legende nennt die Grenze nur, wenn es eine gibt', () => {
    const texts = (p: Plan) => JSON.stringify(buildCanvas(p));
    expect(texts(plan)).not.toContain('Grenze');
    expect(texts(setBorders([inner], true).apply(plan))).toContain('nicht überbaubar');
  });
});

describe('Pläne mit Ausland als Gelände (bis Format 3)', () => {
  test('der Beispielplan wird zu genau dem neuen', () => {
    expect(serializePlan(parsePlan(fixture('beispiel-format3')))).toBe(fixture('beispiel'));
  });

  /** Spalte 0 Land, Spalte 1 Ausland, darunter Meer; ein Fluss läuft an der Grenze. */
  const old = (change: Record<string, unknown> = {}) =>
    JSON.stringify({
      format: 'dampfross-plan',
      version: 3,
      cols: 4,
      rows: 3,
      terrain: ['FAHF', 'FAFF', 'MMFF'],
      rivers: [fieldEdge(0, 0, 1)],
      places: [{ kind: 'dot', name: 'Prag', numbers: [], field: '1,0' }],
      ...change,
    });

  test('Auslandsfelder werden Land, die roten Kanten Grenzen', () => {
    const plan = parsePlan(old());
    expect(plan.terrain.slice(0, 4)).toEqual(['land', 'land', 'hill', 'land']);
    expect(plan.rivers).toEqual(new Set([fieldEdge(0, 0, 1)]));
    expect(plan.places).toMatchObject([{ name: 'Prag', field: '1,0' }]);
    expect(plan.borders).toContain(fieldEdge(0, 0, 1));
    expect(plan.borders).toContain(fieldEdge(1, 0, 1));
    // Am Kartenrand lief die Linie bis zum Rahmen weiter, zum Meer hin gab es keine.
    expect(plan.borders).toContain(fieldEdge(1, 0, 0));
    expect(plan.borders).not.toContain(fieldEdge(1, 1, 3));
    expect(plan.borders).toContain(fieldEdge(1, 1, 2));
    expect(serializePlan(plan)).toContain('"version": 4');
    expect(parsePlan(serializePlan(plan))).toEqual(plan);
  });

  test('auch gemalter Kartenrand und Format 2 gehen nicht verloren', () => {
    const rim = parsePlan(old({ terrain: ['FFFF', 'FFFF', 'FFFF'], rivers: [], rim: [['-1,1', 'A']] }));
    expect(rim.borders.size).toBeGreaterThan(0);
    expect(rim.rim.size).toBe(0);
    const places = [{ kind: 'town', name: 'A', number: 11, field: '0,0' }];
    expect(parsePlan(old({ version: 2, places })).borders).toEqual(parsePlan(old()).borders);
  });

  test('ein Randfeld zeigt weiter, was es vorher zeigte', () => {
    // Drei Nachbarn von (-1,1): Hügel (zählt mehr), Land, Ausland. Ohne Ausland gewänne das Land.
    const plan = parsePlan(old({ terrain: ['FFFF', 'HFFF', 'AFFF'], rivers: [], places: [] }));
    expect(surfaceAt(plan, -1, 1)).toBe('hill');
    expect(plan.rim.get(fieldKey(-1, 1))).toBe('hill');
  });

  test('neue Dateien kennen kein Ausland mehr', () => {
    expect(() => parsePlan(old({ version: 4 }))).toThrow(PlanFileError);
    expect(() => parsePlan(old({ version: 4 }))).toThrow(/unbekannte Zeichen „A“/);
    const wet = JSON.parse(serializePlan(createPlan(4, 3, { terrain: 'sea' }))) as Record<string, unknown>;
    expect(() => parsePlan(JSON.stringify({ ...wet, borders: [inner()] }))).toThrow(/Grenze.*Wasser/);
    expect(() => parsePlan(JSON.stringify({ ...wet, borders: ['1,1|9,9'] }))).toThrow(/Grenzkante/);
  });
  const inner = () => fieldEdge(1, 1, 1);
});
