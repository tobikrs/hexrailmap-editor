/** The generator with other dice, on saved map data, without network. */
import { beforeAll, describe, expect, test } from 'vitest';
import { offlineServices, readBundle } from '../../scripts/node-services.ts';
import { REGIONS } from '../../scripts/referenzgegenden.ts';
import { allLands } from '../../scripts/vorschau-daten.ts';
import { diceFromSides, townNumbers } from '../../src/core/dice.ts';
import { parsePlan, serializePlan } from '../../src/core/file.ts';
import { countriesIn } from '../../src/geo/borders.ts';
import { generatePlan } from '../../src/geo/generate/index.ts';
import { DEFAULT_OPTIONS, planSettings, type GeoData } from '../../src/geo/generate/types.ts';
import { loadGeoData } from '../../src/geo/load.ts';

let data: GeoData;
beforeAll(async () => {
  const region = REGIONS.find((r) => r.id === 'nordsee')!;
  const files = await readBundle(new URL('../fixtures/nordsee.kacheln.gz', import.meta.url).pathname);
  data = await loadGeoData(region, offlineServices(files), { countries: countriesIn(allLands(), region) });
});

const generate = (sides: number[], numbers?: number) => {
  const dice = diceFromSides(sides)!;
  return generatePlan(data, { ...DEFAULT_OPTIONS, dice, numbers: numbers ?? townNumbers(dice).length });
};
const numbersOf = (plan: ReturnType<typeof generate>['plan']) =>
  plan.places.filter((p) => p.kind === 'town').flatMap((p) => p.numbers).sort((a, b) => a - b);

describe('Generator with other dice', () => {
  test.each([[[4, 4]], [[6, 8]], [[8, 8]], [[6, 6, 6]]])(
    '%j fill every number where the area has enough places',
    (sides) => {
      const { plan, stats } = generate(sides);
      const dice = diceFromSides(sides)!;
      expect(plan.dice).toEqual(dice);
      expect(numbersOf(plan)).toEqual(townNumbers(dice));
      expect(stats.numbers).toBe(townNumbers(dice).length);
      expect(plan.places.filter((p) => p.kind === 'special')).toHaveLength(6);
      expect(parsePlan(serializePlan(plan))).toEqual(plan);
    },
  );

  test('two W10 start at 00, and a shortage is named', () => {
    const { plan, stats, notes } = generate([10, 10]);
    const numbers = numbersOf(plan);
    expect(numbers[0]).toBe(0);
    expect(numbers).toHaveLength(stats.numbers);
    expect(stats.numbers).toBeLessThan(100);
    expect(notes.join()).toContain(`Nur ${stats.numbers} statt 100 Nummern vergeben`);
    expect(parsePlan(serializePlan(plan))).toEqual(plan);
  });

  test('a wish above the highest count stops there', () => {
    const { plan, notes } = generate([4, 4], 36);
    expect(numbersOf(plan)).toHaveLength(16);
    expect(notes).toEqual([]);
  });

  test('the dice are not part of the settings, and two six sided ones leave no entry', () => {
    expect(planSettings(DEFAULT_OPTIONS)).not.toHaveProperty('dice');
    expect(generate([6, 6]).plan.dice).toBeUndefined();
  });
});
