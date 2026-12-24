/** A plan with other dice in the app: counts, supplement and the map mode with its workers. */
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { diceFromSides } from '../../src/core/dice.ts';
import { serializePlan } from '../../src/core/file.ts';
import { createPlan, type Plan } from '../../src/core/plan.ts';
import { mapMode, region, startMapApp, unexpected, type MapApp } from './kartenmodus-helfer.ts';
import { savedPlan, showPlaces } from './map.ts';
import { patient } from './helper.ts';

vi.setConfig({ testTimeout: patient(90_000) });

let app: MapApp;
const { ready, open, closed } = mapMode(() => app);

beforeAll(async () => {
  app = await startMapApp();
});
afterAll(async () => {
  expect(unexpected(app)).toEqual([]);
  await app?.close();
});

/** An empty plan of the saved area that is played with two W8. */
const eights: Plan = {
  ...createPlan(region.cols, region.rows),
  dice: diceFromSides([8, 8])!,
  geo: { lat: region.lat, lon: region.lon, metersPerField: region.metersPerField },
  places: [{ id: 'o1', kind: 'town', name: 'Aurich', numbers: [88], field: '5,5' }],
};

test('counts the numbers of the dice and keeps them through the map mode', async () => {
  const { page } = app;
  await page.getByTestId('datei').setInputFiles({
    name: 'acht.dampfross.json',
    mimeType: 'application/json',
    buffer: Buffer.from(serializePlan(eights)),
  });
  await showPlaces(page);
  await page.getByText('1 Ort, 1 von 64 Nummern vergeben').waitFor();

  await open();
  const slider = page.getByRole('slider', { name: 'Ortsnummern' });
  expect(await slider.getAttribute('max')).toBe('64');
  expect(await slider.inputValue()).toBe('64');
  await slider.fill('50');
  await page.waitForTimeout(400);
  await ready();
  await page.getByRole('button', { name: 'Ausschnitt übernehmen' }).click();
  await closed();

  const plan = await savedPlan(page);
  expect(plan.dice).toEqual([8, 8]);
  expect(plan.settings?.numbers).toBe(50);
  const numbers = plan.places.filter((p) => p.kind === 'town').flatMap((p) => p.numbers);
  expect(numbers).toHaveLength(50);
  // Some are beyond what two W6 give, so the worker knew the dice.
  expect(numbers.some((n) => n > 66)).toBe(true);
});
