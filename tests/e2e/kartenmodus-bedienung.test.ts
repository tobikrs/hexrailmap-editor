/** Bedienung des Kartenmodus mit Maus und Tastatur, und was bei ausgefallenen Diensten passiert. */
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { mapMode, startMapApp, unexpected, type MapApp } from './kartenmodus-helfer.ts';
import { fileMenu, savedPlan } from './map.ts';
import { patient } from './helper.ts';

// Jeder Schritt wartet auf einen berechneten Plan; ohne Grafikkarte und neben anderen Tests dauert das.
vi.setConfig({ testTimeout: patient(90_000) });

let app: MapApp;
const { mode, surface, shown, ready, moved, open, closed } = mapMode(() => app);

beforeAll(async () => {
  app = await startMapApp();
  await app.page.getByRole('button', { name: /^Leerer Plan/ }).click();
});
afterAll(async () => {
  expect(unexpected(app)).toEqual([]);
  await app?.close();
});

async function drag(dx: number, dy: number): Promise<void> {
  const box = (await surface().boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await app.page.mouse.move(x, y);
  await app.page.mouse.down();
  await app.page.mouse.move(x + dx, y + dy, { steps: 8 });
  // Kurz innehalten, sonst wirft die Bewegung die Karte weiter.
  await app.page.waitForTimeout(120);
  await app.page.mouse.up();
}

test('Ziehen, Mausrad und Knöpfe', async () => {
  const { page } = app;
  const plan = await savedPlan(page);
  await open();
  const start = await shown();

  // Die Karte folgt der Maus: nach rechts gezogen rückt der Rahmen nach Westen.
  await drag(160, 0);
  const west = await moved(start.key);
  expect(west.col).toBeLessThan(start.col);
  expect(west.row).toBe(start.row);
  expect(west.lattice).toBe(start.lattice);

  const box = (await surface().boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -120);
  const near = await moved(west.key);
  expect(near.lattice).toBe(west.lattice + 1);
  expect(near.geo.metersPerField).toBeLessThan(west.geo.metersPerField);
  await page.getByRole('button', { name: 'Weiter weg' }).click();
  expect((await moved(near.key)).lattice).toBe(west.lattice);
  await page.getByRole('button', { name: 'Zurück zum Anfang' }).click();
  await expect.poll(async () => (await shown()).key).toBe(start.key);
  await page.keyboard.press('Escape');
  await closed();
  expect(await savedPlan(page)).toEqual(plan);
});

test('Tastatur und Suche; Abbrechen lässt den Plan unverändert', async () => {
  const { page } = app;
  const plan = await savedPlan(page);
  await open();
  const start = await shown();
  await surface().focus();
  await page.keyboard.press('ArrowRight');
  const east = await moved(start.key);
  expect([east.col, east.row]).toEqual([start.col + 1, start.row]);
  await page.keyboard.press('ArrowDown');
  const south = await moved(east.key);
  expect([south.col, south.row]).toEqual([start.col + 1, start.row + 2]);
  await page.keyboard.press('Shift+ArrowLeft');
  expect((await moved(south.key)).col).toBe(start.col - 7);
  await page.keyboard.press('0');
  await expect.poll(async () => (await shown()).key).toBe(start.key);
  await page.keyboard.press('-');
  expect((await moved(start.key)).lattice).toBe(start.lattice - 1);
  await page.keyboard.press('+');
  await expect.poll(async () => (await shown()).key).toBe(start.key);

  // Die Tasten des Editors wirken hier nicht.
  await page.keyboard.press('Control+z');
  await page.keyboard.press('g');
  expect(await page.getByRole('dialog').count()).toBe(1);

  await page.keyboard.press('/');
  await page.getByLabel('Ort suchen').fill('Ostfriesland');
  await page.keyboard.press('Enter');
  await page.getByRole('list', { name: 'Treffer' }).waitFor();
  // Escape schließt erst die Treffer, dann den Kartenmodus.
  await page.keyboard.press('Escape');
  await page.getByRole('list', { name: 'Treffer' }).waitFor({ state: 'detached' });
  await page.keyboard.press('ArrowRight');
  await ready();
  await page.keyboard.press('Escape');
  await closed();
  expect(await savedPlan(page)).toEqual(plan);
});

test('Übernehmen mit der Eingabetaste, auch bevor der Plan fertig ist', async () => {
  const { page } = app;
  await open();
  const start = await shown();
  await surface().focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await closed();
  const plan = await savedPlan(page);
  expect(plan.geo!.lon).toBeGreaterThan(start.geo.lon);
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  expect((await savedPlan(page)).geo).toBeUndefined();
});

test('Fällt ein Dienst aus, sagt der Kartenmodus, welcher, und holt nach', async () => {
  const { page } = app;
  const logged = app.errors.length;
  await fileMenu(page, 'Neuer leerer Plan');
  await page.getByRole('button', { name: 'Plan anlegen' }).click();
  app.down(/amazonaws/);
  await page.getByRole('button', { name: 'Echte Landschaft' }).click();
  const status = page.getByTestId('kartenstatus');
  await status.getByText('Der Höhendienst antwortet nicht. Bitte die Internetverbindung prüfen.').waitFor({ timeout: patient(20_000) });
  expect(await mode().getAttribute('data-state')).toBe('error');
  // Im Fehlerfall steht an der Stelle von „Übernehmen“ der neue Versuch, der Rahmen bleibt stehen.
  expect(await page.getByRole('button', { name: 'Neuen Plan anlegen' }).count()).toBe(0);
  const frame = await mode().getAttribute('data-frame');
  app.down(null);
  await page.getByRole('button', { name: 'Erneut versuchen' }).click();
  await ready();
  expect(await mode().getAttribute('data-frame')).toBe(frame);

  app.down(/openfreemap|amazonaws/);
  await surface().focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowRight');
  await status.getByText(/antworte[nt] nicht/).waitFor({ timeout: patient(20_000) });
  app.down(/photon/);
  // Ein neues Wort: Beantwortete Suchen merkt sich die App.
  await page.getByLabel('Ort suchen').fill('Emden');
  await page.keyboard.press('Enter');
  await page.getByRole('alert').getByText(/Die Ortssuche antwortet nicht/).waitFor();
  app.down(null);
  await page.getByRole('button', { name: 'Abbrechen' }).click();
  await closed();
  // Der Browser meldet jede gescheiterte Anfrage selbst; andere Fehler darf es nicht geben.
  expect(app.errors.slice(logged).filter((e) => !/ERR_INTERNET_DISCONNECTED/.test(e))).toEqual([]);
});

test('Der Rahmen steht in jeder Zoomstufe gleich', async () => {
  const { page } = app;
  await open();
  await surface().focus();
  const frame = await mode().getAttribute('data-frame');
  const meters = async () => (await shown()).geo.metersPerField;
  const settled = () => page.locator('[data-testid=kartenmodus]:is([data-state=ready], [data-state=error])').waitFor({ timeout: patient(30_000) });
  async function zoom(key: '+' | '-'): Promise<void> {
    const before = (await shown()).lattice;
    await page.keyboard.press(key);
    await expect.poll(async () => (await shown()).lattice, { timeout: patient(5000) }).not.toBe(before);
    await settled();
    expect(await mode().getAttribute('data-frame'), `bei ${await meters()} m je Feld`).toBe(frame);
  }

  // Erst weit weg, dann über die Stufen um 20 km hinein, wo die Quellen wechseln, und wieder hinaus.
  while ((await meters()) < 30_000) await zoom('-');
  while ((await meters()) > 15_000) await zoom('+');
  while ((await meters()) < 100_000) await zoom('-');
  await page.keyboard.press('Escape');
  await closed();
  // Zwanzig Stufen mit je einem Plan: allein rund 60 s, neben den anderen Testdateien mehr.
}, patient(180_000));
