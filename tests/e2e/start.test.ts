import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { fieldCenter } from '../../src/core/hex.ts';
import { startApp, type App } from './helper.ts';
import { mockServices } from './kartenmodus-helfer.ts';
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
/** Jeder Test beginnt wie beim ersten Besuch, ohne Sicherung im Browser. */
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

test('Startseite lädt auf Deutsch und ohne Konsolenfehler', async () => {
  await app.page.getByRole('heading', { name: 'Dampfross Map-Editor' }).waitFor();
  expect(await app.page.title()).toBe('Dampfross Map-Editor');
  expect(await app.page.locator('html').getAttribute('lang')).toBe('de');
  await app.screenshot('start');
  expect(app.errors).toEqual([]);
});

test('Chromium stellt WebGL bereit', async () => {
  const webgl = await app.page.evaluate(() =>
    Boolean(document.createElement('canvas').getContext('webgl2')),
  );
  expect(webgl).toBe(true);
});

test('Leerer Plan führt zur Karte, danach ist die Startansicht vorbei', async () => {
  const { page } = app;
  // Ohne Plan gibt es nichts zu speichern.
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

test('Landschaft, Beispiel und Datei sind von der Startansicht aus erreichbar', async () => {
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
  // Zurück am leeren Plan bleibt die Karte offen.
  expect(await start().count()).toBe(0);
});

test('eingepasst: Der Eigenschaftenbereich verdeckt die Auswahl nicht und die Karte springt nicht', async () => {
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
