/** No path may let unsaved work vanish without a trace. */
import { readFile } from 'node:fs/promises';
import type { BrowserContext, Page } from 'playwright-core';
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest';
import { patient, startApp, type App } from './helper.ts';
import { clickField, FIXTURE, fileMenu, newPlan, savedPlan } from './map.ts';

let app: App;
let context: BrowserContext;
let errors: string[];
beforeAll(async () => {
  app = await startApp();
});
afterAll(() => app?.close());
/** Every test has a browser storage of its own. */
beforeEach(async () => {
  errors = [];
  context = await app.page.context().browser()!.newContext({ viewport: { width: 1280, height: 800 } });
});
afterEach(async () => {
  await context.close();
  expect(errors).toEqual([]);
});

async function openApp(): Promise<Page> {
  const page = await context.newPage();
  page.setDefaultTimeout(patient(6_000));
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto(app.url);
  return page;
}
const saved = (page: Page) =>
  page.getByTestId('sicherung').getByText('Im Browser gesichert').waitFor();

async function openFixture(page: Page): Promise<void> {
  await page.getByTestId('datei').setInputFiles(FIXTURE);
  await page.getByText('„beispiel.dampfross.json“ geöffnet.').waitFor();
}

test('reloaded right after a change: the change is still there', async () => {
  const page = await openApp();
  await openFixture(page);
  await saved(page);
  await page.getByLabel('Titel des Plans').fill('Letzte Änderung');
  await page.keyboard.press('Enter');
  await page.reload();
  await page.getByRole('button', { name: 'Ortsliste' }).waitFor();
  await expect.poll(() => page.getByLabel('Titel des Plans').inputValue()).toBe('Letzte Änderung');
});

test('a replaced plan is under “Frühere Pläne” after reloading too', async () => {
  const page = await openApp();
  await openFixture(page);
  const before = await savedPlan(page);
  // Twice in quick succession, then reload right away: the worst case.
  await fileMenu(page, 'Beispiel öffnen');
  await page.locator('dialog').getByRole('button', { name: 'Schweiz' }).click();
  await page.locator('dialog').waitFor({ state: 'detached' });
  await newPlan(page);
  await page.reload();
  await expect.poll(() => page.getByRole('button', { name: 'Ortsliste' }).isEnabled()).toBe(true);

  await fileMenu(page, 'Frühere Pläne');
  const list = page.locator('dialog li button');
  await list.first().waitFor();
  expect(await list.locator('b').allInnerTexts()).toEqual(['Schweiz', before.title]);
  await list.filter({ hasText: before.title }).click();
  await page.getByText('Früherer Plan geöffnet.').waitFor();
  expect(await savedPlan(page)).toEqual(before);
});

test('unreadable saved copy: it is kept, even if drawing goes on afterwards', async () => {
  const text = (await readFile(FIXTURE, 'utf8')).replace(/"version": \d+/, '"version": 9');
  const page = await openApp();
  await openFixture(page);
  await saved(page);
  await page.waitForTimeout(600);
  await page.evaluate(
    (value) =>
      new Promise<void>((resolve) => {
        const open = indexedDB.open('keyval-store');
        open.onsuccess = () => {
          const change = open.result.transaction('keyval', 'readwrite');
          change.objectStore('keyval').put(value, 'aktueller-plan');
          change.oncomplete = () => resolve();
        };
      }),
    text,
  );
  await page.reload();
  await page.getByRole('alert').getByText(/neueren Programmversion.*Frühere Pläne/).waitFor();
  await clickField(page, 4, 4);
  await saved(page);
  await page.waitForTimeout(600);
  await page.reload();
  await fileMenu(page, 'Frühere Pläne');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /Nicht lesbar, als Datei sichern/ }).click(),
  ]);
  expect(await readFile(await download.path(), 'utf8')).toBe(text);
});

test('two windows: the displaced state is reported and kept', async () => {
  const first = await openApp();
  await openFixture(first);
  await saved(first);
  const second = await openApp();
  // Under load the second window takes longer than the usual second to load.
  await expect.poll(() => second.getByLabel('Titel des Plans').inputValue(), { timeout: patient(10_000) }).not.toBe('');
  const rename = async (page: Page, title: string) => {
    await page.bringToFront();
    await page.getByLabel('Titel des Plans').fill(title);
    await page.keyboard.press('Enter');
  };
  await rename(second, 'Zweites Fenster');
  await saved(second);
  await rename(first, 'Erstes Fenster');
  await first.getByRole('alert').getByText(/zwei Fenstern offen/).waitFor();
  await fileMenu(first, 'Frühere Pläne');
  await first.locator('dialog').getByRole('button', { name: /Zweites Fenster/ }).waitFor();
});
