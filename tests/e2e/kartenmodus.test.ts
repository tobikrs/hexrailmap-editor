/** Der Kartenmodus im Ablauf: öffnen, suchen, übernehmen, zurücknehmen, wieder öffnen. */
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { serializePlan } from '../../src/core/file.ts';
import { createPlan } from '../../src/core/plan.ts';
import { expectSamePlace, mapMode, region, startMapApp, unexpected, type MapApp } from './kartenmodus-helfer.ts';
import { clickField, savedPlan } from './map.ts';
import { patient } from './helper.ts';

// Jeder Schritt wartet auf einen berechneten Plan; ohne Grafikkarte und neben anderen Tests dauert das.
vi.setConfig({ testTimeout: patient(90_000) });

let app: MapApp;
const { shown, ready, moved, open, closed } = mapMode(() => app);

beforeAll(async () => {
  app = await startMapApp();
});
afterAll(async () => {
  expect(unexpected(app)).toEqual([]);
  await app?.close();
});

test('Von der Startansicht: öffnen und abbrechen', async () => {
  const { page } = app;
  await page.getByRole('button', { name: /^Plan aus echter Landschaft/ }).click();
  await ready();
  // Ohne Plan mit Kartenbezug beginnt es über Deutschland.
  const germany = await shown();
  expect(germany.geo.lat).toBeCloseTo(51.2, 0);
  expect(germany.geo.lon).toBeCloseTo(10.3, 0);
  await page.getByRole('button', { name: 'Abbrechen' }).click();
  await closed();
  await page.getByRole('heading', { name: /Welche Landschaft/ }).waitFor();
});

test('Ort suchen und übernehmen', async () => {
  const { page } = app;
  await page.getByRole('button', { name: /^Plan aus echter Landschaft/ }).click();
  await ready();
  const germany = await shown();
  await page.getByLabel('Ort suchen').fill('Nirgendwo');
  await page.getByRole('button', { name: 'Suchen', exact: true }).click();
  await page.getByText('Kein Ort gefunden.').waitFor();
  await page.getByLabel('Ort suchen').fill('Ostfriesland');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: /Ostfriesland/ }).click();
  const there = await moved(germany.key);
  expect(there.geo.lat).toBeCloseTo(region.lat, 1);
  expect(there.geo.lon).toBeCloseTo(region.lon, 1);
  expect(there.geo.metersPerField).toBeGreaterThan(4000);
  expect(there.geo.metersPerField).toBeLessThan(9000);

  // Unten steht nur die kurze Angabe; die vollständige Liste öffnet sich auf Klick.
  const sources = page.getByTestId('quellen');
  await page.getByText('OpenFreeMap © OpenMapTiles Data from OpenStreetMap ·').waitFor();
  expect(await sources.isVisible()).toBe(false);
  await page.getByRole('button', { name: 'Alle Quellen' }).click();
  await sources.waitFor();
  for (const text of ['OpenStreetMap', 'Höhen: Mapzen/Tilezen Terrain Tiles', 'ETOPO1', 'Photon']) {
    expect(await sources.innerText()).toContain(text);
  }
  await page.keyboard.press('Escape');
  await sources.waitFor({ state: 'hidden' });
  expect(await page.getByTestId('kartenmodus').isVisible()).toBe(true);
  await page.getByTestId('massstab').getByText('km je Feld').waitFor();
  await page.getByTestId('kartenstatus').getByText(/^Plan fertig: \d+ Orte?, /).waitFor();
  await app.screenshot('kartenmodus');

  await page.getByRole('button', { name: 'Neuen Plan anlegen' }).click();
  await closed();
  await page.getByText('Dein Plan ist da. Zurück zum Ausschnitt führt die Taste K.').waitFor();
  const plan = await savedPlan(page);
  expectSamePlace(plan.geo!, there.geo);
  expect(plan.title).toBe('Ostfriesland');
  expect([plan.cols, plan.rows]).toEqual([32, 24]);
  expect(plan.places.length).toBeGreaterThan(0);
  expect(plan.sources!.join()).toContain('Höhen: Mapzen/Tilezen');
});

test('Rückgängig und wiederholen in einem Schritt, wieder öffnen deckungsgleich', async () => {
  const { page } = app;
  const plan = await savedPlan(page);
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  expect((await savedPlan(page)).geo).toBeUndefined();
  await page.getByRole('button', { name: 'Wiederholen' }).click();
  expect(await savedPlan(page)).toEqual(plan);

  await page.keyboard.press('k');
  await ready();
  expectSamePlace((await shown()).geo, plan.geo!);
  expect(await page.getByTestId('handarbeit').count()).toBe(0);
  await page.getByRole('button', { name: 'Ausschnitt übernehmen' }).click();
  await closed();
  const again = await savedPlan(page);
  expectSamePlace(again.geo!, plan.geo!);
  expect(again.terrain).toEqual(plan.terrain);
  expect(again.places.map((p) => [p.field, p.name])).toEqual(plan.places.map((p) => [p.field, p.name]));
  expect(again.title).toBe('Ostfriesland');
});

test('Vor dem Ersetzen eines bearbeiteten Plans kommt ein Hinweis', async () => {
  const { page } = app;
  await page.keyboard.press('3');
  await clickField(page, 10, 10);
  const edited = await savedPlan(page);
  await page.reload();

  await open();
  await page.getByTestId('handarbeit').getByText(/Ersetzt deine Änderungen/).waitFor();
  const start = await shown();
  await page.keyboard.press('ArrowRight');
  await moved(start.key);
  await page.getByRole('button', { name: 'Ausschnitt übernehmen' }).click();
  await closed();
  await page.getByText(/^Dein Plan ist da/).waitFor();
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  expect((await savedPlan(page)).terrain).toEqual(edited.terrain);
});

test.each([
  ['quer', 32, 24],
  ['hoch', 22, 34],
])('Ein vorhandener Plan öffnet deckungsgleich: %s', async (name, cols, rows) => {
  const { page } = app;
  // Krummer Maßstab, wie ihn Pläne aus früheren Versionen haben.
  const geo = { lat: 53.6123, lon: 8.0457, metersPerField: 6123 };
  await page.getByTestId('datei').setInputFiles({
    name: `${name}.json`,
    mimeType: 'application/json',
    buffer: Buffer.from(serializePlan({ ...createPlan(cols, rows), title: name, geo })),
  });
  await page.getByText(`„${name}.json“ geöffnet.`).waitFor();

  await open();
  const opened = await shown();
  expectSamePlace(opened.geo, geo);
  // Der Plan beginnt genau im ersten Feld seines eigenen Gitters.
  expect([opened.col, opened.row]).toEqual([0, 0]);
  await app.screenshot(`kartenmodus-${name}`);
  await page.getByRole('button', { name: 'Ausschnitt übernehmen' }).click();
  await closed();
  const plan = await savedPlan(page);
  expectSamePlace(plan.geo!, geo);
  expect([plan.cols, plan.rows, plan.title]).toEqual([cols, rows, name]);
});
