/** Other dice against the real map services, needs network: `npm run test:live`. */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { cachedServices } from '../../scripts/node-services.ts';
import { allLands } from '../../scripts/vorschau-daten.ts';
import { diceFromSides, townNumbers } from '../../src/core/dice.ts';
import { countriesIn } from '../../src/geo/borders.ts';
import { generatePlan } from '../../src/geo/generate/index.ts';
import { DEFAULT_OPTIONS } from '../../src/geo/generate/types.ts';
import { loadGeoData } from '../../src/geo/load.ts';

let cache = '';
beforeAll(async () => {
  cache = await mkdtemp(join(tmpdir(), 'dampfross-wuerfel-'));
});
afterAll(async () => {
  await rm(cache, { recursive: true, force: true });
});

test.each([
  ['A2 landscape', 46, 34, 31_000],
  ['A2 portrait', 31, 51, 22_000],
])('%s of Germany as home country gets all 64 numbers of two W8', async (_, cols, rows, metersPerField) => {
  const frame = { lat: 51.2, lon: 10.3, metersPerField, cols, rows };
  const home = ['276'];
  const data = await loadGeoData(frame, cachedServices(cache), { countries: countriesIn(allLands(), frame), home });
  const dice = diceFromSides([8, 8])!;
  const { plan, stats } = generatePlan(data, { ...DEFAULT_OPTIONS, home, dice, numbers: townNumbers(dice).length });
  console.log(`${cols} × ${rows}: ${stats.towns} Orte, ${stats.numbers} Nummern`);
  expect(stats.numbers).toBe(64);
  expect(plan.places.filter((p) => p.kind === 'town').flatMap((p) => p.numbers).sort()).toEqual(townNumbers(dice));
});
