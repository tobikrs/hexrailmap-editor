import { describe, expect, test } from 'vitest';
import { diceFromSides, townNumbers, writeNumber } from '../../src/core/dice.ts';
import { createPlan, type Plan } from '../../src/core/plan.ts';
import { buildSupplements } from '../../src/render/sheet.ts';
import type { Shape, Sheet, TextShape } from '../../src/render/shapes.ts';
import { combinations } from './dice-helper.ts';

const plan = (sides: number[]): Plan => ({ ...createPlan(20, 12), dice: diceFromSides(sides)! });
/** The texts of the page itself, without legend and sources, which sit in groups. */
const texts = (sheet: Sheet): TextShape[] => sheet.shapes.filter((s: Shape): s is TextShape => s.type === 'text');
const all = (sheets: Sheet[]) => sheets.flatMap(texts).map((t) => t.text);

describe('Supplement with other dice', () => {
  test('lists every number once and everything stays on the pages, for all 30 combinations', () => {
    for (const sides of combinations()) {
      const dice = diceFromSides(sides)!;
      const pages = buildSupplements(plan(sides));
      const listed = all(pages).filter((t) => new RegExp(`^\\d{${sides.length}}$`).test(t));
      expect(listed, sides.join('+')).toEqual(townNumbers(dice).map((n) => writeNumber(dice, n)));
      const count = townNumbers(dice).length;
      expect(pages).toHaveLength(count <= 36 ? 1 : count <= 120 ? 2 : 3);
      for (const page of pages) {
        for (const { x, y } of texts(page)) {
          expect(y).toBeLessThan(page.height - 10);
          expect(x).toBeLessThanOrEqual(page.width - 14);
        }
      }
    }
  });

  test('above 36 numbers the towns have three columns and the rest follows on the last page', () => {
    const [list, last] = buildSupplements(plan([8, 8]));
    const columns = new Set(texts(list!).filter((t) => /^\d\d$/.test(t.text)).map((t) => t.x));
    expect(columns.size).toBe(3);
    expect(all([list!])).not.toContain('Baukosten');
    expect(all([last!])).toEqual(expect.arrayContaining(['Sonderziele', 'Baukosten', 'Legende', 'S6']));
    expect(all([last!])).not.toContain('Orte nach Würfelnummern');
  });

  test.each([
    [[6, 8], 'Würfel: W6 und W8. Der W6 zählt vorn.'],
    [[10, 10], 'Die 10 zählt als 0.'],
    [[4, 4], 'Würfel: 2 × W4.'],
    [[6, 6, 8], 'Würfel: W6, dann W6, dann W8. Der erste W6 zählt nur halb: 1 bis 3 heißt 1, 4 bis 6 heißt 2. Gleiche Würfel vor dem Wurf'],
    [[4, 6, 8], 'Der W4 zählt nur halb: 1 bis 2 heißt 1, 3 bis 4 heißt 2.'],
    [[4, 8, 10], 'heißt 2. Die 10 zählt als 0.'],
    [[10, 10, 10], '1 bis 5 heißt 1, 6 bis 10 heißt 2. Gleiche Würfel vor dem Wurf unterscheiden, etwa nach der Farbe. Bei den anderen zählt die 10 als 0.'],
  ])('says at the top which die counts first: %j', (sides, note) => {
    for (const page of buildSupplements(plan(sides))) expect(all([page]).join(' ')).toContain(note);
  });

  test('says nothing about two six sided dice', () => {
    expect(all(buildSupplements(createPlan(20, 12))).join(' ')).not.toContain('Würfel:');
  });
});
