/**
 * The dice of a plan and everything that follows from them: which town numbers exist, how they are
 * written and how they split into regions. Each die gives one digit, a number is what one reads.
 */
import type { Place, PlaceKind } from './plan.ts';

/**
 * The dice of a plan in reading order, as written into the plan file: two sides of 4, 6, 8 or 10,
 * the smaller die first. With three dice the first one only says whether it came up low or high
 * and is therefore written as 2, for example [2, 6, 8].
 */
export type Dice = readonly number[];

export const DIE_SIDES: readonly number[] = [4, 6, 8, 10];
export const DEFAULT_DICE: Dice = [6, 6];
/** The first of three dice counts 1 for its lower half and 2 for its upper half. */
const HALVES = 2;

/** The entry for the dice one rolls, in any order; `null` if they are not two or three allowed dice. */
export function diceFromSides(sides: readonly number[]): Dice | null {
  if (sides.length < 2 || sides.length > 3 || !sides.every((s) => DIE_SIDES.includes(s))) return null;
  const sorted = [...sides].sort((a, b) => a - b);
  return sorted.length === 3 ? [HALVES, sorted[1]!, sorted[2]!] : sorted;
}

/** Whether a value is a plan entry in reading order. */
export function isDice(value: unknown): value is Dice {
  if (!Array.isArray(value) || value.length < 2 || value.length > 3) return false;
  if (value.length === 3 && value[0] !== HALVES) return false;
  const [first, second] = value.slice(-2) as unknown[];
  return DIE_SIDES.includes(first as number) && DIE_SIDES.includes(second as number) && (first as number) <= (second as number);
}

export const isDefaultDice = (dice: Dice): boolean => dice.join() === DEFAULT_DICE.join();

/** The digits one die can show. A ten sided die counts its 10 as 0. */
const digitsOf = (sides: number): number[] =>
  sides === 10 ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] : Array.from({ length: sides }, (_, i) => i + 1);

/**
 * All town numbers by region, ascending. A region shares every digit but the last one, so there are
 * as many regions as the leading die has sides, twice as many with a third die.
 */
export function regionNumbers(dice: Dice): number[][] {
  let prefixes = [0];
  for (const sides of dice.slice(0, -1)) {
    prefixes = prefixes.flatMap((p) => digitsOf(sides).map((d) => p * 10 + d));
  }
  const last = digitsOf(dice.at(-1)!);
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
  const digits = (sides: number) => {
    const all = digitsOf(sides);
    return sides === HALVES ? '1 oder 2' : `${all[0]} bis ${all.at(-1)}`;
  };
  if (dice.length === 2 && dice[0] === dice[1]) return `${range} mit den Ziffern ${digits(dice[0]!)}`;
  const places = ['erste Ziffer', 'zweite', 'dritte'];
  return `${range}, ${dice.map((sides, i) => `${places[i]} ${digits(sides)}`).join(', ')}`;
}

/** A number as it stands on the plan: 11, 05, 222 or S1. */
export const numberLabel = (dice: Dice, kind: PlaceKind, number: number): string =>
  kind === 'special' ? `S${number}` : writeNumber(dice, number);

/** All numbers of a place, for example „25/26“. Empty if it has none. */
export const placeLabel = (dice: Dice, place: Pick<Place, 'kind' | 'numbers'>): string =>
  place.numbers.map((n) => numberLabel(dice, place.kind, n)).join('/');
