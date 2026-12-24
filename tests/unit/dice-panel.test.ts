/** What the dice panel says: names, the example roll, the estimate, and its first rendering. */
import { render } from 'svelte/server';
import { describe, expect, test } from 'vitest';
import {
  DIE_SIDES,
  diceFit,
  diceFromSides,
  diceName,
  exampleRoll,
  numberRange,
  townNumbers,
  wishFor,
  writeNumber,
  type Dice,
} from '../../src/core/dice.ts';
import DiceDialog from '../../src/ui/DiceDialog.svelte';

const dice = (...sides: number[]): Dice => diceFromSides(sides)!;

/** Every set of two or three dice. */
const all = DIE_SIDES.flatMap((a) =>
  DIE_SIDES.filter((b) => b >= a).flatMap((b) => [
    dice(a, b),
    ...DIE_SIDES.filter((c) => c >= b).map((c) => dice(a, b, c)),
  ]),
);

test('names dice and number ranges', () => {
  expect(diceName(dice(6, 6))).toBe('2 × W6');
  expect(diceName(dice(8, 6))).toBe('W6 + W8');
  expect(diceName(dice(6, 8, 6))).toBe('2 × W6 + W8');
  expect(diceName(dice(10, 10, 10))).toBe('3 × W10');
  expect(numberRange(dice(10, 10))).toBe('00 bis 99');
});

describe('example roll', () => {
  test('is a number of the dice for every combination', () => {
    expect(all).toHaveLength(30);
    for (const set of all) {
      const { faces, number } = exampleRoll(set);
      expect(townNumbers(set), diceName(set)).toContain(number);
      faces.forEach((face, i) => {
        expect(face).toBeGreaterThanOrEqual(1);
        expect(face).toBeLessThanOrEqual(set[i]!);
      });
    }
  });

  test('reads a ten as zero and halves the first of three', () => {
    expect(exampleRoll(dice(6, 8))).toEqual({ faces: [3, 7], number: 37 });
    expect(exampleRoll(dice(8, 10))).toEqual({ faces: [3, 10], number: 30 });
    expect(exampleRoll(dice(6, 6, 6))).toEqual({ faces: [5, 3, 5], number: 235 });
    expect(writeNumber(dice(10, 10, 10), exampleRoll(dice(10, 10, 10)).number)).toBe('230');
  });
});

test('rates fields per number', () => {
  expect(diceFit(540, dice(6, 6))).toBe('good');
  expect(diceFit(539, dice(6, 6))).toBe('tight');
  expect(diceFit(360, dice(6, 6))).toBe('tight');
  expect(diceFit(359, dice(6, 6))).toBe('crowded');
});

test('keeps a wish for all numbers', () => {
  expect(wishFor(36, dice(6, 6), dice(8, 8))).toBe(64);
  expect(wishFor(30, dice(6, 6), dice(8, 8))).toBe(30);
  expect(wishFor(30, dice(6, 6), dice(4, 4))).toBe(16);
});

test('renders the panel with result and reading aid', () => {
  const { body } = render(DiceDialog, {
    props: { dice: dice(6, 8), cols: 32, rows: 24, onapply: () => {}, onclose: () => {} },
  });
  const text = body.replace(/<!--.*?-->|<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  expect(text).toContain('Bis zu 48 Ortsnummern 11 bis 68');
  expect(text).toContain('Der W6 zählt vorn. 3 und 7 ist der Ort 37');
  expect(text).toContain('Passt gut zu A3 quer.');
  expect(text).toContain('Zurück auf 2 × W6');
  expect(text).not.toContain('Nummern im Plan');
});
