import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest';
import { parsePlan } from '../../src/core/file.ts';
import { fieldCenter } from '../../src/core/hex.ts';
import { startApp, type App } from './helper.ts';
import { FIXTURE, fileMenu, newPlan, savedPlan, showPlaces, toScreen } from './map.ts';

let app: App;
beforeAll(async () => {
  app = await startApp({ width: 1440, height: 900 });
});
afterAll(async () => {
  expect(app.errors).toEqual([]);
  await app?.close();
});
beforeEach(() => newPlan(app.page));

const press = (key: string) => app.page.keyboard.press(key);

test('Datei öffnen, automatisch sichern, neu laden', async () => {
  const { page } = app;
  await page.getByTestId('datei').setInputFiles(FIXTURE);
  await page.getByText('„beispiel.dampfross.json“ geöffnet.').waitFor();
  await showPlaces(page);
  await page.getByText('33 Orte, 36 von 36 Nummern vergeben').waitFor();
  await page.getByRole('button', { name: '34/35/36 Magdheim' }).waitFor();
  await page.getByTestId('sicherung').getByText('Im Browser gesichert').waitFor();
  const before = await savedPlan(page);
  await app.screenshot('editor-beispiel');
  await page.reload();
  await showPlaces(page);
  await page.getByText('33 Orte, 36 von 36 Nummern vergeben').waitFor();
  expect(await savedPlan(page)).toEqual(before);
  // Mit Sicherung gibt es keine Startansicht.
  expect(await page.getByRole('heading', { name: 'Welche Landschaft wird dein Spielplan?' }).count()).toBe(0);
});

test('Datei und Browser-Sicherung im alten Format 2 werden übernommen', async () => {
  const { page } = app;
  const path = FIXTURE.replace('beispiel.', 'beispiel-format2.');
  const text = await readFile(path, 'utf8');
  await page.getByTestId('datei').setInputFiles(path);
  await showPlaces(page);
  await page.getByText('36 Orte, 36 von 36 Nummern vergeben').waitFor();
  expect(await savedPlan(page)).toEqual(parsePlan(text));

  // Die Sicherung im Browser durch eine alte ersetzen, wie sie vor der Umstellung entstand.
  await newPlan(page);
  await page.getByTestId('sicherung').getByText('Im Browser gesichert').waitFor();
  await page.waitForTimeout(1500);
  await page.evaluate(
    (old) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('keyval-store');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const change = open.result.transaction('keyval', 'readwrite');
          change.objectStore('keyval').put(old, 'aktueller-plan');
          change.oncomplete = () => resolve();
          change.onerror = () => reject(change.error);
        };
      }),
    text,
  );
  await page.reload();
  await showPlaces(page);
  await page.getByText('36 Orte, 36 von 36 Nummern vergeben').waitFor();
  expect(await savedPlan(page)).toEqual(parsePlan(text));
});

test('beschädigte Datei: verständliche Meldung, Plan bleibt', async () => {
  const { page } = app;
  await page.getByTestId('datei').setInputFiles({
    name: 'kaputt.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"format":"dampfross-plan","version":7}'),
  });
  await page.getByRole('alert').getByText('neueren Programmversion').waitFor();
  expect((await savedPlan(page)).cols).toBe(12);
});

test('Mausrad zoomt zum Zeiger, Leertaste schiebt, 0 passt ein', async () => {
  const { page } = app;
  const p = fieldCenter(9, 6);
  const before = await toScreen(page, p);
  await page.mouse.move(before.x, before.y);
  await page.mouse.wheel(0, -120);
  await page.waitForTimeout(50);
  const near = await toScreen(page, p);
  expect(Math.hypot(near.x - before.x, near.y - before.y)).toBeLessThan(1);
  await page.keyboard.down(' ');
  await page.mouse.down();
  await page.mouse.move(before.x + 60, before.y + 20, { steps: 3 });
  await page.mouse.up();
  await page.keyboard.up(' ');
  const moved = await toScreen(page, p);
  expect(moved.x - near.x).toBeCloseTo(60, 0);
  await press('0');
  await page.waitForTimeout(50);
  const fitted = await toScreen(page, p);
  expect(Math.hypot(fitted.x - before.x, fitted.y - before.y)).toBeLessThan(1);
  expect((await savedPlan(page)).terrain.every((t) => t === 'land')).toBe(true);
});

test('Menü und Dialog mit der Tastatur bedienen', async () => {
  const { page } = app;
  const menu = page.getByRole('button', { name: 'Datei', exact: true });
  await menu.focus();
  await press('ArrowDown');
  await page.getByRole('menuitem', { name: 'Neuer leerer Plan' }).waitFor();
  await page.waitForTimeout(100);
  await press('ArrowUp');
  const focused = () => page.evaluate(() => document.activeElement?.textContent?.trim());
  expect(await focused()).toBe('Beispiel öffnen');
  await press('Escape');
  expect(await page.getByRole('menu').count()).toBe(0);
  expect(await focused()).toBe('Datei');

  await fileMenu(page, 'Neuer leerer Plan');
  await page.keyboard.type('Probe');
  expect(await page.getByLabel('Titel', { exact: true }).inputValue()).toBe('Probe');
  await press('Escape');
  await page.locator('dialog').waitFor({ state: 'detached' });
});

test('Übersicht der Tastenkürzel, keine Konsolenfehler', async () => {
  const { page } = app;
  await press('?');
  await page.getByRole('heading', { name: 'Tastenkürzel' }).waitFor();
  await app.screenshot('tastenkuerzel');
  await press('Escape');
  await page.locator('dialog').waitFor({ state: 'detached' });
  expect(app.errors).toEqual([]);
});
