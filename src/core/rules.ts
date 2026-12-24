/**
 * Spielwerte nach den englischen Railway-Rivals-Regeln.
 * Einzige Stelle im Code mit Baukosten: Weicht das eigene Regelheft ab, hier ändern.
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
/** Was Mitspieler je Nutzung einer fremden Fähre zahlen. */
export const FERRY_USE = 5;

/** Würfelnummern 11–66 der Vorgabe mit zwei W6, andere Würfel siehe `dice.ts`. */
export const TOWN_NUMBERS: readonly number[] = townNumbers(DEFAULT_DICE);
/** Große Städte haben mehrere Nummern und werden dadurch öfter ausgelost. */
export const MAX_TOWN_NUMBERS = 3;
/** Sonderziele, auf dem Plan als S1–S6. */
export const SPECIAL_NUMBERS: readonly number[] = [1, 2, 3, 4, 5, 6];
