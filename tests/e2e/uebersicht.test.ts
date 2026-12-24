/** The overview map in the map mode: only close up, can be folded away, only shows. */
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { mapMode, startMapApp, unexpected, type MapApp } from './kartenmodus-helfer.ts';
import { patient } from './helper.ts';

vi.setConfig({ testTimeout: patient(150_000) });

let app: MapApp;
const { mode, shown, ready, moved } = mapMode(() => app);

beforeAll(async () => {
  app = await startMapApp();
});
afterAll(async () => {
  expect(unexpected(app)).toEqual([]);
  await app?.close();
});

const card = () => app.page.getByTestId('uebersicht');
const boxOf = async (locator: ReturnType<typeof card>) => (await locator.boundingBox())!;
const zoom = async (name: 'Näher heran' | 'Weiter weg') => {
  const from = (await shown()).key;
  await app.page.getByRole('button', { name }).click({ timeout: patient(30_000) });
  return moved(from);
};

test('appears below 15 km per field, disappears further out and can be hidden', async () => {
  const { page } = app;
  await page.getByRole('button', { name: /^Plan aus echter Landschaft/ }).click();
  await ready();
  // Germany at 38 km per field needs no overview.
  expect((await shown()).geo.metersPerField).toBeGreaterThan(15_000);
  expect(await card().count()).toBe(0);

  await page.getByLabel('Ort suchen').fill('Ostfriesland');
  await page.keyboard.press('Enter');
  const start = await shown();
  await page.getByRole('button', { name: /Ostfriesland/ }).click();
  await moved(start.key);
  await card().waitFor({ timeout: patient(30_000) });
  await expect.poll(async () => (await card().locator('path').first().getAttribute('d'))!.length, { timeout: patient(30_000) }).toBeGreaterThan(1000);
  await app.screenshot('uebersicht-1280x800');

  // Below the column, covering neither frame, bottom bar nor attribution.
  const left = Number((await mode().getAttribute('data-frame'))!.split(',')[0]);
  const own = await boxOf(card());
  const settings = await boxOf(page.getByTestId('einstellungen'));
  const status = await boxOf(page.getByTestId('kartenstatus'));
  expect(settings.y + settings.height).toBeLessThanOrEqual(own.y);
  expect(own.x + own.width).toBeLessThan(left);
  expect(own.x + own.width).toBeLessThan(status.x);
  expect(own.width).toBeGreaterThanOrEqual(190);
  expect(own.width).toBeLessThanOrEqual(200);

  await page.getByRole('button', { name: 'Übersichtskarte ausblenden' }).click();
  expect(await card().count()).toBe(0);
  await page.getByRole('button', { name: 'Übersichtskarte', exact: true }).click();
  await card().waitFor();

  let at = await shown();
  while (at.geo.metersPerField < 15_000) at = await zoom('Weiter weg');
  await expect.poll(() => card().count(), { timeout: patient(30_000) }).toBe(0);
  expect(await page.getByRole('button', { name: 'Übersichtskarte', exact: true }).count()).toBe(0);
  await zoom('Näher heran');
  await card().waitFor({ timeout: patient(30_000) });
});

test('starts folded in a low window', async () => {
  const { page } = app;
  await page.getByRole('button', { name: 'Abbrechen' }).click();
  await mode().waitFor({ state: 'detached', timeout: patient(30_000) });
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByRole('button', { name: /^(Plan aus echter Landschaft|Echte Landschaft)/ }).click({ timeout: patient(30_000) });
  await ready();
  await page.getByRole('button', { name: 'Übersichtskarte', exact: true }).waitFor({ timeout: patient(30_000) });
  expect(await card().count()).toBe(0);
  await app.screenshot('uebersicht-1280x720-zu');

  // Opened, with the longest column: it ends above the overview and scrolls.
  await page.getByRole('button', { name: 'Übersichtskarte', exact: true }).click();
  await card().waitFor();
  await page.getByLabel('Ausland abgrenzen').check();
  await page.getByRole('checkbox', { name: 'Deutschland' }).waitFor({ timeout: patient(30_000) });
  await ready();
  const column = page.getByTestId('einstellungen');
  const [settings, own] = [await boxOf(column), await boxOf(card())];
  expect(settings.y + settings.height).toBeLessThanOrEqual(own.y);
  expect(own.y + own.height).toBeLessThanOrEqual(720);
  expect(await column.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  await page.getByLabel('Nachbarländer selbst').scrollIntoViewIfNeeded();
  await app.screenshot('uebersicht-1280x720-offen');
});
