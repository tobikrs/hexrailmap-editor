import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { diceFromSides, townNumbers } from '../../src/core/dice.ts';
import { parsePlan, serializePlan } from '../../src/core/file.ts';
import { createPlan, diceOf, type Plan } from '../../src/core/plan.ts';
import { combinations } from './dice-helper.ts';

const fixture = (name: string) => readFileSync(new URL(`../fixtures/${name}.dampfross.json`, import.meta.url), 'utf8');

/** A plan with a town on every number of its dice. */
const full = (sides: number[]): Plan => {
  const dice = diceFromSides(sides)!;
  const plain = createPlan(20, 12);
  const places = townNumbers(dice).map((number, i) => ({
    id: `o${i + 1}`,
    kind: 'town' as const,
    name: `Ort ${i}`,
    numbers: [number],
    field: `${i % 20},${Math.floor(i / 20)}`,
  }));
  return { ...plain, places, ...(dice.join() !== '6,6' && { dice }) };
};

const edited = (text: string, change: object) => JSON.stringify({ ...JSON.parse(text), ...change });

describe('Dice in the plan file', () => {
  test('saving and opening keeps every one of the 30 combinations', () => {
    for (const sides of combinations()) {
      const plan = full(sides);
      const text = serializePlan(plan);
      expect(parsePlan(text), sides.join('+')).toEqual(plan);
      expect(serializePlan(parsePlan(text))).toBe(text);
    }
  });

  test('only other dice than two six sided ones make a format 5 file with an entry', () => {
    const plain = serializePlan(full([6, 6]));
    expect(plain).toContain('"version": 4');
    expect(plain).not.toContain('"dice"');
    const other = serializePlan(full([8, 6]));
    expect(other).toContain('"version": 5');
    expect(other).toContain('"dice": [6,8]');
    expect(serializePlan(full([6, 6, 8]))).toContain('"dice": [6,6,8]');
  });

  test('an entry for the default is dropped when reading', () => {
    const plan = parsePlan(edited(serializePlan(createPlan(4, 3)), { version: 5, dice: [6, 6] }));
    expect(plan.dice).toBeUndefined();
    expect(serializePlan(plan)).toBe(serializePlan(createPlan(4, 3)));
  });

  test.each([[[6]], [[8, 6]], [[6, 12]], [[2, 6, 6]], [[6, 6, 6, 6]], ['W8'], [null]])('refuses the entry %j with a message', (dice) => {
    const text = edited(serializePlan(createPlan(4, 3)), { version: 5, dice });
    expect(() => parsePlan(text)).toThrow(/Würfel der Datei sind ungültig/);
  });

  test('numbers are checked against the dice of the file', () => {
    const text = serializePlan(full([8, 8]));
    expect(() => parsePlan(edited(text, { dice: [6, 6] }))).toThrow(/ungültige Nummer 17.*11 bis 66/);
    const zero = serializePlan(full([10, 10]));
    expect(parsePlan(zero).places[0]!.numbers).toEqual([0]);
    expect(() => parsePlan(edited(zero, { dice: [8, 8] }))).toThrow(/ungültige Nummer 0.*11 bis 88/);
  });

  test('the wish for numbers may reach the highest count of the dice', () => {
    const settings = { hillDensity: 1, riverDensity: 1, numbers: 64, dots: true, home: null, neighbours: 'cities' };
    const big = edited(serializePlan(full([8, 8])), { settings });
    expect(parsePlan(big).settings?.numbers).toBe(64);
    expect(() => parsePlan(edited(serializePlan(createPlan(4, 3)), { settings }))).toThrow(/Einstellungen/);
  });

  test.each([
    ['beispiel-format2', 2],
    ['beispiel-format3', 3],
    ['beispiel', 4],
  ])('%s, format %i, still opens with two six sided dice', (name, version) => {
    expect((JSON.parse(fixture(name)) as { version: number }).version).toBe(version);
    const plan = parsePlan(fixture(name));
    expect(plan.places.length).toBeGreaterThan(30);
    expect(diceOf(plan)).toEqual([6, 6]);
    expect(serializePlan(plan)).toContain('"version": 4');
  });
});
