import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { checkPlan, type Severity } from '../../src/core/check.ts';
import { addFerry, addPlace, paintTerrain } from '../../src/core/commands.ts';
import { parsePlan } from '../../src/core/file.ts';
import { createPlan, placeAt, type Place, type Plan } from '../../src/core/plan.ts';

const column = (col: number, rows: number) => Array.from({ length: rows }, (_, row) => ({ col, row }));

/** Two strips of land with three columns of sea between them. */
const strait = (): Plan =>
  paintTerrain([3, 4, 5].flatMap((c) => column(c, 6)), 'sea').apply(createPlan(9, 6));

const place = (field: string, numbers: number[], extra: Partial<Place> = {}): Place => ({
  id: field,
  kind: 'town',
  name: `Ort ${field}`,
  numbers,
  field,
  ...extra,
});

const texts = (plan: Plan, severity: Severity) =>
  checkPlan(plan)
    .filter((f) => f.severity === severity)
    .map((f) => f.text);

describe('playability check', () => {
  test('the complete example plan has no errors', () => {
    const fixture = new URL('../fixtures/beispiel.dampfross.json', import.meta.url);
    expect(texts(parsePlan(readFileSync(fixture, 'utf8')), 'error')).toEqual([]);
  });

  test('names missing and duplicate numbers and special destinations', () => {
    const plan = { ...createPlan(9, 6), places: [place('0,0', [11]), place('4,0', [11]), place('0,4', [])] };
    const errors = texts(plan, 'error');
    expect(errors.join('\n')).toMatch(/Nummer 11 ist doppelt.*Ort 0,0.*Ort 4,0/);
    expect(texts(plan, 'warning')).toEqual(
      expect.arrayContaining([
        '35 von 36 Nummern sind frei. Wer eine davon würfelt, nimmt die nächste vergebene.',
        'Ort 0,4 hat keine Nummer.',
        'Sonderziele fehlen: S1, S2, S3, S4, S5, S6.',
      ]),
    );
    const special = (field: string) => place(field, [1], { kind: 'special' });
    expect(texts({ ...plan, places: [special('0,0'), special('4,0')] }, 'error').join()).toMatch(
      /Nummer S1 ist doppelt/,
    );
  });

  test('free numbers are a hint, an error only if none is given out', () => {
    const towns = (count: number) =>
      Array.from({ length: count }, (_, i) => place(`${i % 9},${Math.floor(i / 9)}`, [11 + i]));
    const one = { ...createPlan(9, 6), places: towns(1), dice: [6, 8] };
    expect(texts(one, 'error')).toEqual([]);
    expect(texts(one, 'warning')).toContain(
      '47 von 48 Nummern sind frei. Wer eine davon würfelt, nimmt die nächste vergebene.',
    );
    expect(texts({ ...one, places: [] }, 'error')).toEqual(['Keine der 48 Nummern ist vergeben.']);
    const last = { ...one, dice: [4, 4], places: [11, 12, 13, 14, 21, 22, 23, 24, 31, 32, 33, 34, 41, 42, 43].map((n, i) => place(`${i % 9},${Math.floor(i / 9)}`, [n])) };
    expect(texts(last, 'warning')).toContain('1 von 16 Nummern ist frei. Wer sie würfelt, nimmt die nächste vergebene.');
  });

  test('town dots do not take part and yield no finding', () => {
    const plan = { ...createPlan(9, 6), places: [place('0,0', [11]), place('4,0', [12])] };
    const dots = [place('1,0', [], { kind: 'dot', name: '' }), place('0,1', [], { kind: 'dot' })];
    expect(checkPlan({ ...plan, places: [...plan.places, ...dots] })).toEqual(checkPlan(plan));
  });

  test('finds unreachable places; a ferry connects them', () => {
    let plan = strait();
    for (const field of ['0,0', '0,3', '8,0']) plan = addPlace(field, 'town', field).apply(plan);
    const unreachable = () => checkPlan(plan).filter((f) => /erreichbar/.test(f.text));
    expect(unreachable().map((f) => f.target?.field)).toEqual(['8,0']);
    plan = addFerry('2,2', '6,2').apply(plan);
    expect(plan.ferries).toHaveLength(1);
    expect(unreachable()).toEqual([]);
  });

  test('places in water, without a name and too crowded', () => {
    const plan = {
      ...strait(),
      places: [place('4,1', [11]), place('0,0', [12], { name: '' }), place('1,0', [13])],
    };
    const findings = checkPlan(plan);
    expect(findings.find((f) => /liegt im Wasser/.test(f.text))?.target).toEqual({
      type: 'place',
      id: '4,1',
      field: '4,1',
    });
    expect(texts(plan, 'warning').join('\n')).toMatch(/Ort auf Feld A1 hat keinen Namen/);
    expect(texts(plan, 'warning').join('\n')).toMatch(/liegen direkt nebeneinander/);
  });

  test('broken and duplicate ferries', () => {
    let plan = addFerry('2,2', '6,2').apply(strait());
    plan = paintTerrain(column(4, 6), 'land').apply(plan);
    expect(placeAt(plan, '2,2')).toBeUndefined();
    const broken = checkPlan(plan).find((f) => /Verbindung über Wasser/.test(f.text));
    expect(broken).toMatchObject({ severity: 'error', target: { type: 'ferry', field: '2,2' } });
    const double = { ...plan, ferries: [...plan.ferries, { ...plan.ferries[0]!, id: 'f9' }] };
    expect(texts(double, 'warning').join()).toMatch(/gibt es doppelt/);
  });
});
