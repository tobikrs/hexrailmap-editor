import { DIE_SIDES } from '../../src/core/dice.ts';

/** Every combination of two or three dice out of W4, W6, W8 and W10, 30 in all. */
export function combinations(): number[][] {
  const grow = (lists: number[][]) =>
    lists.flatMap((list) => DIE_SIDES.filter((s) => s >= (list.at(-1) ?? 0)).map((s) => [...list, s]));
  const two = grow(grow([[]]));
  return [...two, ...grow(two)];
}
