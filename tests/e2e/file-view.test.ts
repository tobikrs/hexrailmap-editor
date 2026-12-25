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

test('open a file, autosave, reload', async () => {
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
  // With a saved copy there is no start view.
  expect(await page.getByRole('heading', { name: 'Welche Landschaft wird dein Spielplan?' }).count()).toBe(0);
});

test('file and saved copy in the browser in the old format 2 are taken over', async () => {
  const { page } = app;
  const path = FIXTURE.replace('beispiel.', 'beispiel-format2.');
  const text = await readFile(path, 'utf8');
  await page.getByTestId('datei').setInputFiles(path);
  await showPlaces(page);
  await page.getByText('36 Orte, 36 von 36 Nummern vergeben').waitFor();
  expect(await savedPlan(page)).toEqual(parsePlan(text));

  // Replace the saved copy in the browser with an old one, as it was created before the change.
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

test('damaged file: understandable message, the plan stays', async () => {
  const { page } = app;
  await page.getByTestId('datei').setInputFiles({
    name: 'kaputt.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{"format":"dampfross-plan","version":7}'),
  });
  await page.getByRole('alert').getByText('neueren Programmversion').waitFor();
  expect((await savedPlan(page)).cols).toBe(12);
});

test('mouse wheel zooms to the pointer, space bar pans, 0 fits', async () => {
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

test('operate menu and dialog with the keyboard', async () => {
  const { page } = app;
  const menu = page.getByRole('button', { name: 'Datei', exact: true });
  await menu.focus();
  await press('ArrowDown');
  const focused = () => page.evaluate(() => document.activeElement?.textContent?.trim());
  // The first entry only gets the focus with the next frame.
  await expect.poll(focused).toBe('Neuer leerer Plan');
  await press('ArrowUp');
  // The last entry is the switch for the place info.
  expect(await focused()).toMatch(/^Ortsinfo aus der Wikipedia/);
  await press('Escape');
  expect(await page.getByRole('menu').count()).toBe(0);
  expect(await focused()).toBe('Datei');

  await fileMenu(page, 'Neuer leerer Plan');
  await page.keyboard.type('Probe');
  expect(await page.getByLabel('Titel', { exact: true }).inputValue()).toBe('Probe');
  await press('Escape');
  await page.locator('dialog').waitFor({ state: 'detached' });
});

test('overview of keyboard shortcuts, no console errors', async () => {
  const { page } = app;
  await press('?');
  await page.getByRole('heading', { name: 'Tastenkürzel' }).waitFor();
  await app.screenshot('tastenkuerzel');
  await press('Escape');
  await page.locator('dialog').waitFor({ state: 'detached' });
  expect(app.errors).toEqual([]);
});
