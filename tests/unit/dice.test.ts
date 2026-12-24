import { describe, expect, test } from 'vitest';
import {
  DEFAULT_DICE,
  describeNumbers,
  diceFromSides,
  DIE_SIDES,
  isDice,
  regionNumbers,
  townNumbers,
  writeNumber,
} from '../../src/core/dice.ts';
import { combinations } from './dice-helper.ts';

/** The table of the plan: dice, highest count, first and last number, regions and their size. */
const TABLE: [number[], number, string, string, number, number][] = [
  [[4, 4], 16, '11', '44', 4, 4],
  [[4, 6], 24, '11', '46', 4, 6],
  [[4, 8], 32, '11', '48', 4, 8],
  [[6, 6], 36, '11', '66', 6, 6],
  [[4, 10], 40, '10', '49', 4, 10],
  [[6, 8], 48, '11', '68', 6, 8],
  [[6, 10], 60, '10', '69', 6, 10],
  [[8, 8], 64, '11', '88', 8, 8],
  [[8, 10], 80, '10', '89', 8, 10],
  [[10, 10], 100, '00', '99', 10, 10],
  [[6, 6, 6], 72, '111', '266', 12, 6],
  [[6, 6, 8], 96, '111', '268', 12, 8],
  [[6, 6, 10], 120, '110', '269', 12, 10],
];

describe('Dice', () => {
  test.each(TABLE)('%s give %i numbers from %s to %s', (sides, count, first, last, regions, size) => {
    const dice = diceFromSides(sides)!;
    const all = townNumbers(dice);
    expect(all).toHaveLength(count);
    expect([writeNumber(dice, all[0]!), writeNumber(dice, all.at(-1)!)]).toEqual([first, last]);
    expect(regionNumbers(dice)).toHaveLength(regions);
    for (const region of regionNumbers(dice)) expect(region).toHaveLength(size);
  });

  test('all 30 combinations have every number once, ascending, and each die gives one digit', () => {
    expect(combinations()).toHaveLength(30);
    for (const sides of combinations()) {
      const dice = diceFromSides(sides)!;
      expect(isDice(dice)).toBe(true);
      const all = townNumbers(dice);
      expect(new Set(all).size).toBe(all.length);
      expect(all).toEqual([...all].sort((a, b) => a - b));
      // The smallest of three dice only doubles.
      const [second, third] = dice.slice(-2);
      expect(all).toHaveLength(second! * third! * (sides.length - 1));
      for (const n of all) expect(writeNumber(dice, n)).toMatch(new RegExp(`^\\d{${sides.length}}$`));
    }
  });

  test('two dice keep the order smaller first, a third one only doubles', () => {
    expect(diceFromSides([8, 6])).toEqual([6, 8]);
    expect(diceFromSides([10, 6, 8])).toEqual([6, 8, 10]);
    expect(townNumbers(diceFromSides([10, 10, 10])!)).toHaveLength(200);
    expect(townNumbers(DEFAULT_DICE)[0]).toBe(11);
  });

  test('refuses what is not two or three of W4, W6, W8, W10', () => {
    for (const sides of [[], [6], [6, 6, 6, 6], [6, 12], [6, 20], [2, 6]]) expect(diceFromSides(sides)).toBeNull();
    for (const entry of [null, 'W6', [6], [8, 6], [6, 8, 6], [2, 6, 8], [2, 6], [6, '6'], [6, 6, 6, 6]]) {
      expect(isDice(entry), JSON.stringify(entry)).toBe(false);
    }
    expect(DIE_SIDES).toEqual([4, 6, 8, 10]);
  });

  test('the entry names the dice one rolls, even where the numbers are the same', () => {
    const [mixed, equal] = [diceFromSides([6, 4, 6])!, diceFromSides([6, 6, 6])!];
    expect([mixed, equal]).toEqual([[4, 6, 6], [6, 6, 6]]);
    expect(townNumbers(mixed)).toEqual(townNumbers(equal));
  });

  test('the number 0 exists and is written with two digits', () => {
    const dice = diceFromSides([10, 10])!;
    expect(townNumbers(dice)[0]).toBe(0);
    expect(writeNumber(dice, 0)).toBe('00');
    expect(writeNumber(dice, 7)).toBe('07');
  });

  test('describes the numbers for messages', () => {
    expect(describeNumbers(DEFAULT_DICE)).toBe('11 bis 66 mit den Ziffern 1 bis 6');
    expect(describeNumbers([10, 10])).toBe('00 bis 99 mit den Ziffern 0 bis 9');
    expect(describeNumbers([6, 8])).toBe('11 bis 68, erste Ziffer 1 bis 6, zweite 1 bis 8');
    expect(describeNumbers([6, 6, 10])).toBe('110 bis 269, erste Ziffer 1 oder 2, zweite 1 bis 6, dritte 0 bis 9');
  });
});
