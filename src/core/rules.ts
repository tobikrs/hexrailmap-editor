/**
 * Game values according to the English Railway Rivals rules.
 * The only place in the code with building costs: if your own rule booklet differs, change them here.
 */
import { DEFAULT_DICE, townNumbers } from './dice.ts';

export const BUILD_COSTS = {
  land: 1,
  place: 1,
  hill: 3,
  hillToHill: 5,
  river: 3,
  hillWithRiver: 5,
} as const;

export const FERRY_PURCHASE = 6;
/** What other players pay for each use of someone else's ferry. */
export const FERRY_USE = 5;

/** Dice numbers 11–66 of the default with two W6, for other dice see `dice.ts`. */
export const TOWN_NUMBERS: readonly number[] = townNumbers(DEFAULT_DICE);
/** Large cities have several numbers and are therefore drawn more often. */
export const MAX_TOWN_NUMBERS = 3;
/** Special destinations, S1–S6 on the plan. */
export const SPECIAL_NUMBERS: readonly number[] = [1, 2, 3, 4, 5, 6];
