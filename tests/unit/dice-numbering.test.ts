import { describe, expect, test } from 'vitest';
import { addNumber, addPlace, changeNumber, renumberPlaces } from '../../src/core/commands.ts';
import { diceFromSides, regionNumbers, townNumbers } from '../../src/core/dice.ts';
import { numberPlaces } from '../../src/core/numbering.ts';
import { createPlan, type Place, type Plan } from '../../src/core/plan.ts';
import { shareNumbers } from '../../src/geo/generate/places.ts';
import { combinations } from './dice-helper.ts';

/** Towns on a regular grid, one for every number of the dice. */
const grid = (count: number, numbers: (i: number) => number = () => 0): Place[] => {
  const across = Math.ceil(Math.sqrt(count));
  return Array.from({ length: count }, (_, i) => ({
    id: `o${i + 1}`,
    kind: 'town' as const,
    name: '',
    numbers: Array.from({ length: numbers(i) }, (_, k) => k),
    field: `${2 * (i % across)},${2 * Math.floor(i / across)}`,
  }));
};

/** Whether all towns hang together, stepping to neighbours at most `reach` fields away. */
function connected(places: readonly Place[], reach: number): boolean {
  const at = places.map((p) => p.field.split(',').map(Number) as [number, number]);
  const seen = new Set([0]);
  for (const i of seen) {
    at.forEach(([x, y], j) => {
      if (Math.hypot(x - at[i]![0], y - at[i]![1]) <= reach) seen.add(j);
    });
  }
  return seen.size === places.length;
}

describe('Numbering with other dice', () => {
  test('all 30 combinations: every number once, regions hang together', () => {
    for (const sides of combinations()) {
      const dice = diceFromSides(sides)!;
      const count = townNumbers(dice).length;
      const places = numberPlaces(grid(count), () => 1, dice);
      expect(places.flatMap((p) => p.numbers).sort((a, b) => a - b), sides.join('+')).toEqual(townNumbers(dice));
      for (const region of regionNumbers(dice)) {
        const members = places.filter((p) => region.includes(p.numbers[0]!));
        expect(members).toHaveLength(region.length);
        // Neighbours on the grid are 2 apart, diagonal ones 2.8; a region may skip one place.
        expect(connected(members, 4.5), `${sides.join('+')}: ${members.map((p) => p.field).join(' ')}`).toBe(true);
      }
    }
  });

  test('cities keep their numbers side by side in every combination', () => {
    for (const sides of combinations()) {
      const dice = diceFromSides(sides)!;
      const count = townNumbers(dice).length;
      const places = numberPlaces(grid(count), (p) => (Number(p.id.slice(1)) % 4 === 0 ? 3 : 1), dice);
      const all = places.flatMap((p) => p.numbers);
      expect(new Set(all).size).toBe(all.length);
      for (const { numbers } of places) {
        if (numbers.length === 0) continue;
        const region = regionNumbers(dice).find((r) => r.includes(numbers[0]!))!;
        const from = region.indexOf(numbers[0]!);
        expect(numbers).toEqual(region.slice(from, from + numbers.length));
      }
    }
  });

  test('a mix that does not fit into small regions loses a number instead of failing', () => {
    const dice = diceFromSides([4, 4])!;
    const places = numberPlaces(grid(5), () => 3, dice);
    expect(places.map((p) => p.numbers.length).every((n) => n > 0)).toBe(true);
    expect(places.flatMap((p) => p.numbers).length).toBeLessThanOrEqual(16);
  });

  test('with fewer numbers, cities give up extra ones before a town goes without', () => {
    const places = numberPlaces(grid(30), (p) => (Number(p.id.slice(1)) <= 8 ? 3 : 1), diceFromSides([6, 6])!);
    expect(places.every((p) => p.numbers.length >= 1)).toBe(true);
    expect(places.flatMap((p) => p.numbers)).toHaveLength(36);
  });

  const w10 = (): Plan => ({ ...createPlan(9, 9), dice: [10, 10] });

  test('the number 0 is assigned, moved and renumbered like any other', () => {
    let plan = addPlace('1,1', 'town').apply(w10());
    plan = addPlace('4,4', 'town').apply(plan);
    expect(plan.places.map((p) => p.numbers)).toEqual([[0], [1]]);
    plan = changeNumber(plan.places[0]!.id, 0, 99).apply(plan);
    plan = addNumber(plan.places[1]!.id, 0).apply(plan);
    expect(plan.places.map((p) => p.numbers)).toEqual([[99], [0, 1]]);
    plan = renumberPlaces().apply(plan);
    // Each town gets its own region: 00 to 09, then 10 to 19.
    expect(plan.places.map((p) => p.numbers)).toEqual([[0], [10, 11]]);
  });

  test('numbers of other dice cannot be given', () => {
    let plan = addPlace('1,1', 'town').apply(createPlan(9, 9));
    expect(addNumber(plan.places[0]!.id, 17).apply(plan)).toBe(plan);
    plan = { ...plan, dice: [8, 8] };
    expect(addNumber(plan.places[0]!.id, 17).apply(plan).places[0]!.numbers).toEqual([11, 17]);
  });
});

test('up to one city in nine numbers gets two', () => {
  const spot = (i: number) => ({
    settlement: {
      name: `${i}`,
      kind: i < 12 ? ('city' as const) : ('town' as const),
      rank: i < 12 ? 3 : 12,
      detail: 0,
      capital: false,
      at: { x: 0, y: 0 },
    },
    field: i,
    value: 0,
  });
  const towns = Array.from({ length: 100 }, (_, i) => spot(i));
  const doubles = (numbers: number) => shareNumbers(towns.slice(0, numbers), numbers).filter((s) => s.count === 2).length;
  // Twelve equal cities go together or not at all.
  expect([doubles(36), doubles(64), doubles(100)]).toEqual([0, 0, 0]);
  const ranked = towns.map((t, i) => ({ ...t, settlement: { ...t.settlement, rank: i < 12 ? i : 12 } }));
  const count = (numbers: number) => shareNumbers(ranked.slice(0, numbers), numbers).filter((s) => s.count > 1).length;
  expect(count(36)).toBeLessThanOrEqual(5);
  expect(count(64)).toBeGreaterThan(4);
});
