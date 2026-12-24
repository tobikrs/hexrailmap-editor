import { afterAll, beforeAll, expect, test } from 'vitest';
import { serializePlan } from '../../src/core/file.ts';
import { fieldCenter } from '../../src/core/hex.ts';
import { createPlan, type Plan } from '../../src/core/plan.ts';
import { startApp, type App } from './helper.ts';
import { clickField, newPlan, toScreen } from './map.ts';

let app: App;
beforeAll(async () => {
  app = await startApp({ width: 1440, height: 900 });
});
afterAll(async () => {
  expect(app.errors).toEqual([]);
  await app?.close();
});

/** Ein Ort mitten im Meer, weit rechts unten auf einem großen Plan. */
const wet = (): Plan => {
  const plan = createPlan(60, 40);
  const terrain = [...plan.terrain];
  terrain[35 * 60 + 55] = 'sea';
  return {
    ...plan,
    terrain,
    places: [{ id: 'o1', kind: 'town', name: 'Atlantis', numbers: [11], field: '55,35' }],
  };
};

test('zeigt Befunde, springt zur Stelle und wählt sie aus', async () => {
  const { page } = app;
  await page.getByTestId('datei').setInputFiles({
    name: 'nass.dampfross.json',
    mimeType: 'application/json',
    buffer: Buffer.from(serializePlan(wet())),
  });
  const panel = page.getByTestId('pruefung');
  await panel.getByText('1 Fehler, 2 Warnungen').waitFor();
  await panel.click();

  // Nahe an die linke obere Ecke, damit der Ort außerhalb des Bildes liegt.
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Vergrößern' }).click();
  for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowLeft');
  for (let i = 0; i < 40; i++) await page.keyboard.press('ArrowUp');
  const onScreen = async () => {
    const box = (await page.getByTestId('karte').boundingBox())!;
    const p = await toScreen(page, fieldCenter(55, 35));
    return p.x > box.x && p.y > box.y && p.x < box.x + box.width && p.y < box.y + box.height;
  };
  expect(await onScreen()).toBe(false);

  await page.getByRole('button', { name: 'Atlantis (11) liegt im Wasser.' }).click();
  await expect.poll(onScreen).toBe(true);
  expect(await page.getByLabel('Name', { exact: true }).inputValue()).toBe('Atlantis');
  await app.screenshot('pruefung');
});

test('aktualisiert sich nach Änderungen', async () => {
  const { page } = app;
  await newPlan(page);
  const panel = page.getByTestId('pruefung');
  await panel.getByText('1 Fehler, 1 Warnung').waitFor();
  await page.keyboard.press('o');
  await clickField(page, 2, 2);
  // The first number is given out, so the missing ones are only a hint; the unnamed town adds one.
  await panel.getByText('3 Warnungen').waitFor();
});
