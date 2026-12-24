/** The column with the settings: sliders, home country, and what of it stays in the plan. */
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { inGame, type Plan } from '../../src/core/plan.ts';
import { mapMode, startMapApp, unexpected, type MapApp } from './map-mode-helper.ts';
import { clickField, fileMenu, savedPlan } from './map.ts';
import { patient } from './helper.ts';

vi.setConfig({ testTimeout: patient(90_000) });

let app: MapApp;
const { mode, shown, ready, moved, open, closed } = mapMode(() => app);

beforeAll(async () => {
  app = await startMapApp();
});
afterAll(async () => {
  expect(unexpected(app)).toEqual([]);
  await app?.close();
});

const frame = () => mode().getAttribute('data-frame');
const numbersIn = (plan: Plan) => plan.places.filter(inGame).filter((p) => p.kind === 'town').flatMap((p) => p.numbers).length;
const slider = (name: string) => app.page.getByRole('slider', { name });
const status = () => app.page.getByTestId('kartenstatus').innerText();

/** Waits until the setting has reached the session and the plan for it is finished. */
async function recomputed(before: string): Promise<void> {
  await expect.poll(async () => `${await mode().getAttribute('data-state')}|${await status()}`, { timeout: patient(30_000) }).not.toBe(before);
  await ready();
}

test('sliders affect the plan, the frame stays still', async () => {
  const { page } = app;
  await page.getByRole('button', { name: /^Plan aus echter Landschaft/ }).click();
  await ready();
  await page.getByLabel('Ort suchen').fill('Ostfriesland');
  await page.keyboard.press('Enter');
  const start = await shown();
  await page.getByRole('button', { name: /Ostfriesland/ }).click();
  await moved(start.key);
  await page.getByRole('heading', { name: 'Aus echter Landschaft' }).waitFor();
  const box = await frame();

  const before = `ready|${await status()}`;
  await slider('Ortsnummern').fill('6');
  await recomputed(before);
  await slider('Hügel').fill('0');
  await slider('Flüsse').fill('0');
  // Towns without a number are an option, on at first.
  expect(await page.getByLabel('Weitere Städte als rote Punkte').isChecked()).toBe(true);
  await page.getByLabel('Weitere Städte als rote Punkte').uncheck();
  await page.getByText('keine', { exact: true }).first().waitFor();
  expect(await frame()).toBe(box);
  await page.getByRole('button', { name: 'Neuen Plan anlegen' }).click();
  await closed();

  const plan = await savedPlan(page);
  expect(plan.settings).toEqual({ hillDensity: 0, riverDensity: 0, numbers: 6, dots: false, home: null, neighbours: 'cities' });
  expect(plan.terrain).not.toContain('hill');
  expect(plan.rivers.size).toBe(0);
  expect(numbersIn(plan)).toBe(6);
  expect(plan.places.filter((p) => p.kind === 'dot')).toEqual([]);
});

test('the settings are there again; applying unchanged replaces nothing', async () => {
  const { page } = app;
  await page.keyboard.press('3');
  await clickField(page, 10, 10);
  const edited = await savedPlan(page);
  await page.reload();

  await open();
  await page.getByRole('heading', { name: 'Ausschnitt ändern' }).waitFor();
  expect(await slider('Hügel').inputValue()).toBe('0');
  expect(await slider('Ortsnummern').inputValue()).toBe('6');
  expect(await page.getByLabel('Weitere Städte als rote Punkte').isChecked()).toBe(false);
  await page.getByRole('button', { name: 'Ausschnitt übernehmen' }).click();
  await closed();
  expect(await savedPlan(page)).toEqual(edited);
});

test('home country: the country in the middle is preselected, the choice stays when panning', async () => {
  const { page } = app;
  await open();
  const box = await frame();
  // “Alle Quellen” (all sources) names the borders only with a home country; the list is there when closed
  // too.
  const borderSource = 'Ländergrenzen: Natural Earth, faktischer Stand';
  expect(await page.getByTestId('quellen').textContent()).not.toContain(borderSource);
  await page.getByLabel('Ausland abgrenzen').check();
  const germany = page.getByRole('checkbox', { name: 'Deutschland' });
  await germany.waitFor();
  await expect.poll(() => germany.isChecked()).toBe(true);
  await page.getByText(/^Heimatland \(\d+ Länder im Rahmen\)/).waitFor();
  await ready();
  expect(await frame()).toBe(box);
  expect(await page.getByTestId('quellen').textContent()).toContain(borderSource);

  await page.getByTestId('flaeche').focus();
  const here = await shown();
  await page.keyboard.press('Shift+ArrowLeft');
  await moved(here.key);
  expect(await germany.isChecked()).toBe(true);
  await page.keyboard.press('0');
  await expect.poll(async () => (await shown()).key).toBe(here.key);

  await page.getByLabel('Nachbarländer selbst').check();
  // The choice takes effect after a short rest.
  await page.waitForTimeout(400);
  await ready();
  await page.getByRole('button', { name: 'Ausschnitt übernehmen' }).click();
  await closed();
  const plan = await savedPlan(page);
  expect(plan.settings).toMatchObject({ home: ['276'], neighbours: 'countries' });
  expect(plan.borders.size).toBeGreaterThan(0);
  expect(plan.sources!.join()).toMatch(/OpenStreetMap.*Natural Earth/);
  expect(plan.places.filter((p) => p.kind === 'special').map((p) => p.name)).toContain('Niederlande');

  // If the chosen country no longer lies in the frame, the column says so.
  await open();
  await page.getByTestId('flaeche').focus();
  const at = await shown();
  for (let i = 0; i < 16; i++) await page.keyboard.press('Shift+ArrowLeft');
  await moved(at.key);
  await page.getByText('Deutschland liegt nicht im Rahmen. Ohne Heimatland gibt es keine Grenzen.').waitFor({ timeout: patient(30_000) });
  await page.getByRole('button', { name: 'Abbrechen' }).click();
  await closed();
  expect(await savedPlan(page)).toEqual(plan);
});

test('a drawn plan is kept, the bar points this out', async () => {
  const { page } = app;
  await fileMenu(page, 'Neuer leerer Plan');
  await page.getByRole('button', { name: 'Plan anlegen' }).click();
  await page.keyboard.press('3');
  await clickField(page, 10, 10);

  await open();
  await page.getByTestId('gezeichnet').getByText('Dein gezeichneter Plan bleibt').waitFor();
  await page.getByRole('button', { name: 'Neuen Plan anlegen' }).click();
  await closed();
  expect((await savedPlan(page)).geo).toBeDefined();
  await fileMenu(page, 'Frühere Pläne');
  await page.getByRole('dialog').getByText('32 × 24').first().waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
});

test('other size: centre and scale stay, frame and plan fit together', async () => {
  const { page } = app;
  await open();
  const before = await shown();
  const box = await frame();
  await page.getByRole('radio', { name: 'Eigene' }).check();
  const columns = page.getByLabel('Spalten');
  await columns.fill('200');
  await columns.press('Enter');
  await page.getByRole('alert').getByText(/Möglich sind 3 bis 120 Spalten/).waitFor();
  expect(await frame()).toBe(box);

  await columns.fill('22');
  await columns.press('Enter');
  await page.getByLabel('Zeilen').fill('33');
  await page.getByLabel('Zeilen').press('Enter');
  await expect.poll(frame).not.toBe(box);
  // The state lags behind the switch by one frame.
  await page.waitForTimeout(300);
  await ready();
  const after = await shown();
  expect(after.lattice).toBe(before.lattice);
  expect(after.geo.lat).toBeCloseTo(before.geo.lat, 0);
  expect(after.geo.lon).toBeCloseTo(before.geo.lon, 0);
  expect(await page.getByTestId('formathinweis').textContent()).toMatch(/^Gedruckt auf \d+ × A3/);
  const size = (await frame())!.split(',').map(Number);
  expect(size[2]! / size[3]!).toBeLessThan(1);
  // Without a graphics card and beside the other browsers, the page gets to the click only slowly here.
  await page.getByRole('button', { name: 'Ausschnitt übernehmen' }).click({ timeout: patient(30_000) });
  await closed();
  const plan = await savedPlan(page);
  expect([plan.cols, plan.rows]).toEqual([22, 33]);
});
