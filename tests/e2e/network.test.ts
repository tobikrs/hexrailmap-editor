/** Starting, drawing, opening a file and printing ask no foreign server for anything. */
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { firstVisit, patient, startApp, type App } from './helper.ts';
import { parsePlan } from '../../src/core/file.ts';
import { fieldCenter, parseField } from '../../src/core/hex.ts';
import { clickField, fileMenu, FIXTURE, toScreen } from './map.ts';

let app: App;
const foreign: string[] = [];
beforeAll(async () => {
  app = await startApp();
  const own = new URL(app.url).host;
  const context = app.page.context();
  // Every request of the page and its workers; a foreign one is noted and cut off.
  await context.route(
    (url) => /^(https?|wss?):$/.test(url.protocol) && url.host !== own,
    (route) => route.abort(),
  );
  context.on('request', (request) => {
    const url = new URL(request.url());
    if (/^(https?|wss?):$/.test(url.protocol) && url.host !== own) foreign.push(url.href);
  });
  await firstVisit(app);
});
afterAll(() => app?.close());

test('start, drawing, opening a file and printing stay at home', async () => {
  const { page } = app;
  await page.goto(app.url);
  await page.getByRole('heading', { name: 'Welche Landschaft wird dein Spielplan?' }).waitFor();
  await page.getByRole('button', { name: /^Leerer Plan/ }).click();
  await clickField(page, 2, 2);
  await page.getByTestId('datei').setInputFiles(FIXTURE);
  await page.getByText('„beispiel.dampfross.json“ geöffnet.').waitFor();
  await page.getByRole('button', { name: 'Drucken' }).click();
  await page.getByRole('heading', { name: 'Drucken und exportieren' }).waitFor();
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: patient(20_000) }),
    page.getByRole('button', { name: 'PDF speichern' }).click(),
  ]);
  await download.path();
  expect(foreign).toEqual([]);
  expect(app.errors).toEqual([]);
});

test('a real town asks Wikimedia only when rested on, and not while the place info is off', async () => {
  const { page } = app;
  await page.getByRole('button', { name: 'Schließen', exact: true }).click();
  await page.locator('dialog').waitFor({ state: 'detached' });
  await fileMenu(page, 'Beispiel öffnen');
  await page.locator('dialog').getByRole('button', { name: 'Deutschland' }).click();
  await page.getByText('Beispiel „Deutschland“ geöffnet.').waitFor();
  await page.keyboard.press('v');
  const plan = parsePlan(readFileSync(new URL('../../beispiele/deutschland.dampfross.json', import.meta.url), 'utf8'));
  const { col, row } = parseField(plan.places.find((p) => p.name === 'Kiel')!.field);
  const kiel = await toScreen(page, fieldCenter(col, row));
  const hover = async () => {
    await page.mouse.move(kiel.x - 20, kiel.y);
    await page.mouse.move(kiel.x, kiel.y);
    await page.waitForTimeout(900);
  };
  const toggle = async () => {
    await page.getByRole('button', { name: 'Datei', exact: true }).click();
    await page.getByRole('menuitemcheckbox', { name: /Ortsinfo/ }).click();
  };

  await toggle();
  await hover();
  await page.mouse.click(kiel.x, kiel.y);
  await page.waitForTimeout(900);
  expect(foreign).toEqual([]);
  // Switched on again, the selected town is asked about.
  await toggle();
  await expect.poll(() => foreign.some((url) => url.startsWith('https://de.wikipedia.org/'))).toBe(true);
  foreign.length = 0;
  // The route above cuts the request off, which the browser notes.
  app.errors.length = 0;
});

test('the watch does see foreign requests: map mode asks the map services', async () => {
  const { page } = app;
  await page.getByRole('button', { name: /^(Echte Landschaft|Ausschnitt ändern)$/ }).click();
  await expect.poll(() => foreign.some((url) => url.includes('openfreemap')), { timeout: patient(20_000) }).toBe(true);
});
