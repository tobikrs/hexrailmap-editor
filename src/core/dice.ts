/**
 * The dice of a plan and everything that follows from them: which town numbers exist, how they are
 * written and how they split into regions. Each die gives one digit, a number is what one reads.
 */
import type { Place, PlaceKind } from './plan.ts';

/**
 * The dice of a plan in reading order, as written into the plan file: the sides of two or three
 * dice out of 4, 6, 8 and 10, smallest first. With three dice the first one only counts half: 1 for
 * its lower half, 2 for its upper half. Otherwise the numbers would get too many for any format.
 */
export type Dice = readonly number[];

export const DIE_SIDES: readonly number[] = [4, 6, 8, 10];
export const DEFAULT_DICE: Dice = [6, 6];

/** Whether a value is a plan entry in reading order. */
export function isDice(value: unknown): value is Dice {
  if (!Array.isArray(value) || value.length < 2 || value.length > 3) return false;
  return value.every((sides: number, i) => DIE_SIDES.includes(sides) && (i === 0 || value[i - 1] <= sides));
}

/** The entry for the dice one rolls, in any order; `null` if they are not two or three allowed dice. */
export function diceFromSides(sides: readonly number[]): Dice | null {
  const sorted = [...sides].sort((a, b) => a - b);
  return isDice(sorted) ? sorted : null;
}

export const isDefaultDice = (dice: Dice): boolean => dice.join() === DEFAULT_DICE.join();

/** The digits one die can show. A ten sided die counts its 10 as 0. */
const digitsOf = (sides: number): number[] =>
  sides === 10 ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] : Array.from({ length: sides }, (_, i) => i + 1);

/** The digits of every die in reading order. */
const digitsPerDie = (dice: Dice): number[][] =>
  dice.map((sides, i) => (dice.length === 3 && i === 0 ? [1, 2] : digitsOf(sides)));

/**
 * All town numbers by region, ascending. A region shares every digit but the last one, so there are
 * as many regions as the leading die has sides, twice as many with a third die.
 */
export function regionNumbers(dice: Dice): number[][] {
  const digits = digitsPerDie(dice);
  const last = digits.pop()!;
  let prefixes = [0];
  for (const front of digits) prefixes = prefixes.flatMap((p) => front.map((d) => p * 10 + d));
  return prefixes.map((p) => last.map((d) => p * 10 + d));
}

/** All town numbers, ascending. With two ten sided dice 0 is one of them. */
export const townNumbers = (dice: Dice): number[] => regionNumbers(dice).flat();

/** A number as it is read off the dice: one digit per die, for example „05“. */
export const writeNumber = (dice: Dice, number: number): string => String(number).padStart(dice.length, '0');

/** Which numbers exist, for messages to the user. */
export function describeNumbers(dice: Dice): string {
  const numbers = townNumbers(dice);
  const range = `${writeNumber(dice, numbers[0]!)} bis ${writeNumber(dice, numbers.at(-1)!)}`;
  const digits = digitsPerDie(dice).map((all) => `${all[0]} ${all.length === 2 ? 'oder' : 'bis'} ${all.at(-1)}`);
  if (dice.length === 2 && dice[0] === dice[1]) return `${range} mit den Ziffern ${digits[0]}`;
  const places = ['erste Ziffer', 'zweite', 'dritte'];
  return `${range}, ${digits.map((text, i) => `${places[i]} ${text}`).join(', ')}`;
}

/** A number as it stands on the plan: 11, 05, 222 or S1. */
export const numberLabel = (dice: Dice, kind: PlaceKind, number: number): string =>
  kind === 'special' ? `S${number}` : writeNumber(dice, number);

/** All numbers of a place, for example „25/26“. Empty if it has none. */
export const placeLabel = (dice: Dice, place: Pick<Place, 'kind' | 'numbers'>): string =>
  place.numbers.map((n) => numberLabel(dice, place.kind, n)).join('/');
