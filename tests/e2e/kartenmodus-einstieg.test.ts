/** Alle Wege in den Kartenmodus, je nach offenem Plan. */
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { mapMode, startMapApp, unexpected, type MapApp } from './kartenmodus-helfer.ts';
import { clickField, fileMenu, savedPlan } from './map.ts';
import { patient } from './helper.ts';

vi.setConfig({ testTimeout: patient(90_000) });

let app: MapApp;
const { mode, shown, ready, closed } = mapMode(() => app);

beforeAll(async () => {
  app = await startMapApp();
});
afterAll(async () => {
  expect(unexpected(app)).toEqual([]);
  await app?.close();
});

const heading = (name: string) => app.page.getByRole('heading', { name }).waitFor();
const search = () => app.page.getByLabel('Ort suchen');
const note = () => app.page.getByTestId('gezeichnet').or(app.page.getByTestId('handarbeit'));

async function cancel(): Promise<void> {
  await app.page.getByRole('button', { name: 'Abbrechen' }).click();
  await closed();
}

test('Startansicht: drei Anfänge, ein Ort führt gleich zu den Treffern', async () => {
  const { page } = app;
  await page.locator('.choices button').first().waitFor();
  expect(await page.locator('.choices button b').allInnerTexts()).toEqual(['Plan aus echter Landschaft', 'Leerer Plan', 'Beispiel öffnen']);
  await page.getByRole('combobox', { name: 'Stichwort eingeben' }).fill('Ostfriesland');
  await page.keyboard.press('Enter');
  await mode().waitFor();
  await heading('Aus echter Landschaft');
  await page.getByRole('list', { name: 'Treffer' }).getByRole('button', { name: /Ostfriesland/ }).waitFor();
  expect(await search().inputValue()).toBe('Ostfriesland');
  await cancel();
});

test('Leerer Plan: „Echte Landschaft“ legt ohne Hinweis einen neuen Plan an', async () => {
  const { page } = app;
  await page.getByRole('button', { name: /^Leerer Plan/ }).click();
  await page.getByRole('button', { name: 'Echte Landschaft' }).click();
  await ready();
  await heading('Aus echter Landschaft');
  expect(await note().count()).toBe(0);
  await page.getByRole('button', { name: 'Neuen Plan anlegen' }).waitFor();
  // Die Messwerte nennen, wie lange der Plan gebraucht hat.
  await page.keyboard.press('m');
  await page.getByTestId('planzeit').getByText(/[\d,]+ s bei 32 × 24 Feldern/).waitFor();
  await cancel();
});

test('Gezeichneter Plan: Hinweis auf „Frühere Pläne“, K und G öffnen dasselbe', async () => {
  const { page } = app;
  await page.keyboard.press('3');
  await clickField(page, 10, 10);
  for (const key of ['k', 'g']) {
    await page.keyboard.press(key);
    await heading('Aus echter Landschaft');
    await page.getByTestId('gezeichnet').waitFor();
    await cancel();
  }
  await page.keyboard.press('k');
  await ready();
  await page.getByRole('button', { name: 'Neuen Plan anlegen' }).click();
  await closed();
});

test('Plan mit Ort: „Ausschnitt ändern“ an derselben Stelle, auch aus Menü und Befehlssuche', async () => {
  const { page } = app;
  const plan = await savedPlan(page);
  await page.getByRole('button', { name: 'Ausschnitt ändern' }).click();
  await ready();
  await heading('Ausschnitt ändern');
  expect((await shown()).geo.lat).toBeCloseTo(plan.geo!.lat, 6);
  expect(await note().count()).toBe(0);
  await page.getByRole('button', { name: 'Ausschnitt übernehmen' }).waitFor();
  await cancel();

  await fileMenu(page, 'Neuer Plan aus Landschaft');
  await heading('Ausschnitt ändern');
  await expect.poll(() => search().evaluate((field) => field === document.activeElement)).toBe(true);
  await cancel();

  for (const word of ['Regler', 'Generieren', 'Heimatland']) {
    await page.keyboard.press('/');
    await page.getByRole('combobox', { name: 'Stichwort eingeben' }).fill(word);
    await page.getByRole('option', { name: /Ausschnitt ändern/ }).waitFor();
    await page.keyboard.press('Escape');
  }
});

test('K und G wirken erst, wenn der gesicherte Plan da ist', async () => {
  const { page } = app;
  // Die Sicherung antwortet erst, wenn der Test sie freigibt.
  await page.addInitScript(() => {
    const gate = new Promise<void>((resolve) => Object.assign(window, { release: resolve }));
    const open = indexedDB.open.bind(indexedDB);
    indexedDB.open = (...args) => {
      const request = open(...args);
      Object.defineProperty(request, 'onsuccess', {
        set: (done: () => void) => request.addEventListener('success', () => void gate.then(done)),
      });
      return request;
    };
  });
  await page.reload();
  await page.getByRole('button', { name: 'Tastenkürzel' }).waitFor();
  await page.keyboard.press('k');
  await page.keyboard.press('g');
  expect(await mode().count()).toBe(0);

  await page.evaluate(() => (window as unknown as { release(): void }).release());
  await page.getByRole('button', { name: 'Ausschnitt ändern' }).waitFor();
  expect(await mode().count()).toBe(0);
  await page.keyboard.press('k');
  await heading('Ausschnitt ändern');
  await cancel();
});
