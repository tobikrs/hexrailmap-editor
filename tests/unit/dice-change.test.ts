import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { changeDice, diceChange } from '../../src/core/commands.ts';
import { DEFAULT_DICE, diceFromSides, townNumbers } from '../../src/core/dice.ts';
import { parsePlan, serializePlan } from '../../src/core/file.ts';
import { History } from '../../src/core/history.ts';
import { diceOf, type Plan } from '../../src/core/plan.ts';

const plain = parsePlan(readFileSync(new URL('../fixtures/beispiel.dampfross.json', import.meta.url), 'utf8'));
const dice = (...sides: number[]) => diceFromSides(sides)!;
const towns = (plan: Plan) => plan.places.filter((p) => p.kind === 'town');
const numbers = (plan: Plan) => towns(plan).flatMap((p) => p.numbers);
const settings = { hillDensity: 1, riverDensity: 1, numbers: 36, dots: true, home: null, neighbours: 'cities' as const };

describe('Changing the dice of a plan', () => {
  test('all numbers still exist: keep is suggested and no number changes', () => {
    const change = diceChange(plain, dice(6, 8));
    expect(change).toMatchObject({ suggested: 'keep', canKeep: true, losing: [], unnumbered: [] });
    const history = new History(plain);
    expect(history.run(changeDice(dice(6, 8), change.suggested))).toBe(true);
    expect(diceOf(history.plan)).toEqual([6, 8]);
    expect(history.plan.places).toEqual(plain.places);
    history.undo();
    expect(history.plan).toBe(plain);
    expect(history.undoLabel).toBeNull();
  });

  test('some numbers go: dealing anew is suggested, keeping names who loses', () => {
    const big = changeDice(dice(8, 8), 'renumber').apply(plain);
    const change = diceChange(big, DEFAULT_DICE);
    expect(change.suggested).toBe('renumber');
    expect(change.canKeep).toBe(true);
    const lost = towns(big).filter((p) => p.numbers.some((n) => n % 10 > 6 || n > 66));
    expect(change.losing).toEqual(lost);
    expect(lost.length).toBeGreaterThan(0);

    const kept = changeDice(DEFAULT_DICE, 'keep').apply(big);
    expect(kept.dice).toBeUndefined();
    expect(numbers(kept)).toEqual(numbers(big).filter((n) => townNumbers(DEFAULT_DICE).includes(n)));
    expect(() => parsePlan(serializePlan(kept))).not.toThrow();

    const dealt = changeDice(DEFAULT_DICE, 'renumber').apply(big);
    expect(numbers(dealt).sort()).toEqual(townNumbers(DEFAULT_DICE));
    expect(towns(dealt).map((p) => [p.name, p.field])).toEqual(towns(big).map((p) => [p.name, p.field]));
    expect([dealt.terrain, dealt.rivers, dealt.ferries]).toEqual([big.terrain, big.rivers, big.ferries]);
  });

  test('three digits instead of two, and back, always deals anew', () => {
    const change = diceChange(plain, dice(6, 6, 6));
    expect(change).toMatchObject({ canKeep: false, suggested: 'renumber' });
    const three = changeDice(dice(6, 6, 6), 'keep').apply(plain);
    expect(numbers(three).every((n) => townNumbers(dice(6, 6, 6)).includes(n))).toBe(true);
    expect(numbers(three)).toHaveLength(numbers(plain).length);
    expect(diceChange(three, DEFAULT_DICE).canKeep).toBe(false);
  });

  test('says before how many towns go empty', () => {
    const change = diceChange(plain, dice(4, 4));
    expect(change.unnumbered).toHaveLength(towns(plain).length - 16);
    const small = changeDice(dice(4, 4), 'renumber').apply(plain);
    expect(towns(small).filter((p) => !p.numbers.length)).toHaveLength(change.unnumbered.length);
  });

  test('other dice with the same numbers are remembered without touching a number', () => {
    const three = changeDice(dice(6, 6, 6), 'renumber').apply(plain);
    const change = diceChange(three, dice(4, 6, 6));
    expect(change).toMatchObject({ suggested: 'keep', canKeep: true, losing: [] });
    const mixed = changeDice(dice(4, 6, 6), 'keep').apply(three);
    expect(mixed.dice).toEqual([4, 6, 6]);
    expect(mixed.places).toEqual(three.places);
  });

  test('the same dice change nothing', () => {
    expect(changeDice(DEFAULT_DICE, 'renumber').apply(plain)).toBe(plain);
  });

  test('the wish for numbers follows the highest count and never exceeds it', () => {
    const wish = (count: number, to: number[]) =>
      changeDice(dice(...to), 'keep').apply({ ...plain, settings: { ...settings, numbers: count } }).settings!.numbers;
    expect(wish(36, [8, 8])).toBe(64);
    expect(wish(30, [8, 8])).toBe(30);
    expect(wish(30, [4, 4])).toBe(16);
  });
});
