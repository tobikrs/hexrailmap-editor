import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { fieldCenter } from '../../src/core/hex.ts';
import { startApp, type App } from './helper.ts';
import { mockServices } from './map-mode-helper.ts';
import { clickField, FIXTURE, savedPlan, toScreen } from './map.ts';

let app: App;
beforeAll(async () => {
  app = await startApp({ width: 1280, height: 720 });
  await mockServices(app);
});
afterAll(async () => {
  expect(app.errors).toEqual([]);
  await app?.close();
});
/** Every test starts as on the first visit, without a saved copy in the browser. */
beforeEach(async () => {
  await app.page.goto('about:blank');
  await app.page.goto(app.url);
  await app.page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        localStorage.clear();
        const request = indexedDB.deleteDatabase('keyval-store');
        request.onsuccess = request.onerror = request.onblocked = () => resolve();
      }),
  );
  await app.page.goto('about:blank');
  await app.page.goto(app.url);
  await start().waitFor();
});

const start = () => app.page.getByRole('heading', { name: 'Welche Landschaft wird dein Spielplan?' });

test('the start page loads in German and without console errors', async () => {
  await app.page.getByRole('heading', { name: 'HexRailMap Editor' }).waitFor();
  expect(await app.page.title()).toBe('HexRailMap Editor – für Dampfross / Railway Rivals, kein offizielles Produkt');
  expect(await app.page.locator('html').getAttribute('lang')).toBe('de');
  await app.screenshot('start');
  expect(app.errors).toEqual([]);
});

test('Chromium provides WebGL', async () => {
  const webgl = await app.page.evaluate(() =>
    Boolean(document.createElement('canvas').getContext('webgl2')),
  );
  expect(webgl).toBe(true);
});

test('an empty plan leads to the map, after that the start view is over', async () => {
  const { page } = app;
  // Without a plan there is nothing to save.
  expect(await page.getByRole('button', { name: 'Speichern' }).count()).toBe(0);
  await page.getByRole('button', { name: /^Leerer Plan/ }).click();
  await start().waitFor({ state: 'detached' });
  await clickField(page, 2, 2);
  const plan = await savedPlan(page);
  expect([plan.cols, plan.rows, plan.terrain[2 * 32 + 2]]).toEqual([32, 24, 'hill']);

  await page.getByTestId('sicherung').getByText('Im Browser gesichert').waitFor();
  await page.reload();
  await page.getByRole('button', { name: 'Rückgängig' }).waitFor();
  await page.getByRole('button', { name: 'Speichern' }).click();
  expect(await start().count()).toBe(0);
});

test('landscape, example and file are reachable from the start view', async () => {
  const { page } = app;
  await page.getByRole('button', { name: /^Plan aus echter Landschaft/ }).click();
  await page.getByRole('heading', { name: 'Aus echter Landschaft' }).waitFor();
  await page.keyboard.press('Escape');
  await start().waitFor();
  await page.getByRole('button', { name: /^Beispiel öffnen/ }).click();
  await page.getByRole('heading', { name: 'Beispiel öffnen' }).waitFor();
  await page.keyboard.press('Escape');
  await page.getByTestId('datei').setInputFiles(FIXTURE);
  await start().waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  // Back at the empty plan, the map stays open.
  expect(await start().count()).toBe(0);
});

test('fitted: the properties area does not cover the selection and the map does not jump', async () => {
  const { page } = app;
  await page.getByTestId('datei').setInputFiles(FIXTURE);
  await start().waitFor({ state: 'detached' });
  const corners = () =>
    Promise.all([toScreen(page, { x: 0, y: 0 }), toScreen(page, { x: 390, y: 252.9 })]);
  const before = await corners();
  await page.keyboard.press('v');
  await clickField(page, 17, 6);
  const panel = (await page.getByRole('complementary', { name: 'Eigenschaften' }).boundingBox())!;
  const map = (await page.getByTestId('karte').boundingBox())!;
  expect(await corners()).toEqual(before);
  expect(before[0].x).toBeGreaterThan(map.x);
  expect(before[0].y).toBeGreaterThan(map.y);
  expect(before[1].x).toBeLessThan(map.x + map.width);
  const { x } = await toScreen(page, fieldCenter(17, 6));
  expect(x < panel.x || x > panel.x + panel.width).toBe(true);
  expect(before[1].y).toBeLessThan(map.y + map.height);
});
